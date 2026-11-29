// Baffle-step / edge-diffraction response for a driver on a flat rectangular
// baffle, on or off axis, relative to an infinite baffle (half-space)
// reference at the same listening position.
//
// Model: J. Vanderkooy, "A Simple Theory of Cabinet Edge Diffraction",
// J. Audio Eng. Soc. 39(12), 1991. Sound radiated towards the baffle edge is
// re-radiated from the edge with half the driver's strength and inverted
// polarity, delayed by the extra distance travelled via the edge rather than
// straight to the listener. Splitting the perimeter into small arcs and
// weighting each arc by the fraction of the driver's radiated angle it
// subtends gives a discretised version of the edge source:
//
//   H(f) = 1 - (1/2) * sum_i( w_i * exp(-j * k * pathExcess_i) )
//
// where w_i sums to 1 around the full perimeter, k = 2*pi*f/c, and
// pathExcess_i is how much further sound travels via that arc of the edge
// than straight from the driver to the listener:
//
//   pathExcess_i = |E_i - S| + |L - E_i| - |L - S|
//
// for source point S and edge point E_i on the baffle plane and listener L
// in front of it. On axis (L straight in front of S at distance r) this
// reduces to d_i + sqrt(d_i^2 + r^2) - r, with d_i the source-to-edge
// distance. Off axis, edges on the listener's side get shorter paths and
// edges on the far side longer ones, which is what moves and reshapes the
// ripple as you walk round the speaker.
//
// Limitations of this simple model off axis: the edge source strength is the
// same in every direction (no angle-dependent diffraction coefficient as in
// full Biot-Tolstoy-Medwin models), cabinet sides and depth are ignored, and
// only the front hemisphere is valid (listener angles under 90 degrees). |H(f)|, in dB, is -6.02 dB
// well below the baffle step (cabinet radiating into full space) rising to
// 0 dB well above it (driver radiating into the half-space of a baffle
// that's acoustically infinite at that wavelength), with diffraction ripple
// in between from the interference of direct and edge-delayed sound.
//
// A finite driver is approximated by averaging this over a small ring of
// source points across the cone, which softens the ripple a real (non-point)
// driver would not produce at full amplitude.

const SPEED_OF_SOUND = 343; // m/s, 20C dry air

// Full space (free field, 4*pi) is exactly twice the pressure of the
// low-frequency limit above, so changing reference is a flat +6.02 dB shift:
// the curve then starts at 0 dB and rises to +6.02 dB above the baffle step.
export const REFERENCES = {
  'half-space': { label: 'Infinite baffle (half space)', offsetDb: 0 },
  'full-space': { label: 'Full space (free field)', offsetDb: 20 * Math.log10(2) },
};

/**
 * Perimeter arcs of a rectangular baffle as seen from a source point inside it.
 * @returns {{weight: number, distance: number}[]} weights sum to 1
 */
function baffleEdgeArcs(width, height, sourceX, sourceY, arcCount) {
  const perimeter = 2 * (width + height);
  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];

  function pointAtPerimeterDistance(s) {
    let remaining = s;
    for (let side = 0; side < 4; side++) {
      const [x0, y0] = corners[side];
      const [x1, y1] = corners[(side + 1) % 4];
      const sideLength = Math.hypot(x1 - x0, y1 - y0);
      if (remaining <= sideLength) {
        const t = remaining / sideLength;
        return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
      }
      remaining -= sideLength;
    }
    return corners[0];
  }

  const boundaryPoints = [];
  for (let i = 0; i < arcCount; i++) {
    boundaryPoints.push(pointAtPerimeterDistance((i / arcCount) * perimeter));
  }

  const arcs = [];
  let totalWeight = 0;
  for (let i = 0; i < arcCount; i++) {
    const [ax, ay] = boundaryPoints[i];
    const [bx, by] = boundaryPoints[(i + 1) % arcCount];
    const angleA = Math.atan2(ay - sourceY, ax - sourceX);
    const angleB = Math.atan2(by - sourceY, bx - sourceX);
    let deltaAngle = angleB - angleA;
    while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
    while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

    const midX = (ax + bx) / 2 - sourceX;
    const midY = (ay + by) / 2 - sourceY;
    const weight = Math.abs(deltaAngle);
    totalWeight += weight;
    arcs.push({ weight, distance: Math.hypot(midX, midY), x: midX + sourceX, y: midY + sourceY });
  }

  for (const arc of arcs) arc.weight /= totalWeight;
  return arcs;
}

/**
 * Source points approximating a finite driver cone: the centre plus a ring
 * at 0.7x the cone radius (an area-weighted compromise between the centre
 * and the rim, commonly used to tame point-source ripple exaggeration).
 */
function driverSourcePoints(centerX, centerY, coneDiameterM) {
  if (!(coneDiameterM > 0)) return [[centerX, centerY]];
  const ringRadius = 0.7 * (coneDiameterM / 2);
  const points = [[centerX, centerY]];
  const ringPointCount = 6;
  for (let i = 0; i < ringPointCount; i++) {
    const angle = (i / ringPointCount) * 2 * Math.PI;
    points.push([centerX + ringRadius * Math.cos(angle), centerY + ringRadius * Math.sin(angle)]);
  }
  return points;
}

/**
 * Magnitude and phase of the diffraction transfer function, across the given
 * frequencies. Phase is the excess phase diffraction adds on top of the direct
 * sound (no propagation delay), so it can be multiplied straight onto a
 * driver's own response. Because the edge term is at most half the direct
 * sound, the real part never drops below 0.5 and the phase stays within
 * +/-30 degrees: it never wraps, so no unwrapping is needed.
 *
 * Takes the same params as baffleDiffractionDb, plus
 * @param {'half-space'|'full-space'} [params.reference='half-space']
 * @returns {{gainDb: Float64Array, phaseDeg: Float64Array}}
 */
export function baffleDiffractionResponse(frequenciesHz, params) {
  const reference = REFERENCES[params.reference ?? 'half-space'];
  if (!reference) throw new Error(`Unknown reference "${params.reference}"`);
  const { real, imag } = diffractionTransferFunction(frequenciesHz, params);
  const gainDb = new Float64Array(frequenciesHz.length);
  const phaseDeg = new Float64Array(frequenciesHz.length);
  for (let i = 0; i < frequenciesHz.length; i++) {
    gainDb[i] = 10 * Math.log10(real[i] * real[i] + imag[i] * imag[i]) + reference.offsetDb;
    phaseDeg[i] = (Math.atan2(imag[i], real[i]) * 180) / Math.PI;
  }
  return { gainDb, phaseDeg };
}

/**
 * Gain in dB relative to an infinite baffle, across the given frequencies,
 * for a driver mounted on a flat rectangular baffle, heard from a listening
 * position given as a distance and angles from the driver centre.
 *
 * @param {number[]|Float64Array} frequenciesHz
 * @param {object} params
 * @param {number} params.baffleWidthM
 * @param {number} params.baffleHeightM
 * @param {number} params.driverOffsetXM - from the baffle's left edge
 * @param {number} params.driverOffsetYM - from the baffle's top edge
 * @param {number} [params.driverDiameterM] - cone diameter, for finite-source averaging
 * @param {number} [params.listenDistanceM=1] - listening/measurement distance from the driver centre
 * @param {number} [params.horizontalAngleDeg=0] - listener angle off axis horizontally; positive towards the baffle's right edge
 * @param {number} [params.verticalAngleDeg=0] - listener angle off axis vertically; positive towards the baffle's top edge
 * @param {number} [params.speedOfSoundMps=343]
 * @param {number} [params.arcCount=360] - perimeter discretisation; higher is more accurate, slower
 * @returns {Float64Array} gain in dB, same length as frequenciesHz
 */
export function baffleDiffractionDb(frequenciesHz, params) {
  return baffleDiffractionResponse(frequenciesHz, params).gainDb;
}

function diffractionTransferFunction(frequenciesHz, params) {
  const {
    baffleWidthM,
    baffleHeightM,
    driverOffsetXM,
    driverOffsetYM,
    driverDiameterM = 0,
    listenDistanceM = 1,
    speedOfSoundMps = SPEED_OF_SOUND,
    arcCount = 360,
    horizontalAngleDeg = 0,
    verticalAngleDeg = 0,
  } = params;

  if (!(baffleWidthM > 0) || !(baffleHeightM > 0)) {
    throw new Error('Baffle width and height must be positive');
  }
  const listener = listenerPosition(driverOffsetXM, driverOffsetYM, listenDistanceM, horizontalAngleDeg, verticalAngleDeg);

  const margin = 1e-4;
  const sources = driverSourcePoints(driverOffsetXM, driverOffsetYM, driverDiameterM).map(([x, y]) => {
    const clampedX = Math.min(baffleWidthM - margin, Math.max(margin, x));
    const clampedY = Math.min(baffleHeightM - margin, Math.max(margin, y));
    const arcs = baffleEdgeArcs(baffleWidthM, baffleHeightM, clampedX, clampedY, arcCount);
    const direct = Math.hypot(listener.x - clampedX, listener.y - clampedY, listener.z);
    return arcs.map((arc) => ({
      weight: arc.weight,
      pathExcess: arc.distance + Math.hypot(listener.x - arc.x, listener.y - arc.y, listener.z) - direct,
    }));
  });

  const real = new Float64Array(frequenciesHz.length);
  const imag = new Float64Array(frequenciesHz.length);
  for (let i = 0; i < frequenciesHz.length; i++) {
    const wavenumber = (2 * Math.PI * frequenciesHz[i]) / speedOfSoundMps;

    let realSum = 0;
    let imagSum = 0;
    for (const arcs of sources) {
      let edgeReal = 0;
      let edgeImag = 0;
      for (const { weight, pathExcess } of arcs) {
        const phase = wavenumber * pathExcess;
        edgeReal += weight * Math.cos(phase);
        edgeImag -= weight * Math.sin(phase);
      }
      realSum += 1 - 0.5 * edgeReal;
      imagSum += -0.5 * edgeImag;
    }
    real[i] = realSum / sources.length;
    imag[i] = imagSum / sources.length;
  }

  return { real, imag };
}

/**
 * Listener position in baffle coordinates (x right from the left edge, y down
 * from the top edge, z out of the front of the baffle), from a distance and
 * horizontal/vertical angles measured at the driver centre.
 */
export function listenerPosition(centerX, centerY, distanceM, horizontalAngleDeg = 0, verticalAngleDeg = 0) {
  if (!(Math.abs(horizontalAngleDeg) < 90) || !(Math.abs(verticalAngleDeg) < 90)) {
    throw new Error('Listening angles must be between -90 and 90 degrees (front of the baffle only)');
  }
  const h = (horizontalAngleDeg * Math.PI) / 180;
  const v = (verticalAngleDeg * Math.PI) / 180;
  return {
    x: centerX + distanceM * Math.sin(h) * Math.cos(v),
    y: centerY - distanceM * Math.sin(v),
    z: distanceM * Math.cos(h) * Math.cos(v),
  };
}

/** Generates count frequencies log-spaced from minHz to maxHz, inclusive. */
export function logSpace(minHz, maxHz, count) {
  const result = new Float64Array(count);
  const logMin = Math.log(minHz);
  const logMax = Math.log(maxHz);
  for (let i = 0; i < count; i++) {
    result[i] = Math.exp(logMin + ((logMax - logMin) * i) / (count - 1));
  }
  return result;
}
