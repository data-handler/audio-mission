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

export const BAFFLE_SHAPES = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse / circle',
};

/**
 * Outline of the baffle as a closed polygon, in the same units as the
 * inputs, with x right from the left of its bounding box and y down from the
 * top. Curves (rounded corners, ellipses) are approximated by many short
 * straight sides, finely enough that the perimeter sampling below can't tell.
 *
 * @param {object} shape
 * @param {'rectangle'|'ellipse'} [shape.baffleShape='rectangle']
 * @param {number} shape.width
 * @param {number} shape.height
 * @param {number} [shape.cornerRadius=0] - rectangle only; clamped to half the shorter side
 * @returns {[number, number][]} vertices, clockwise on screen (y down)
 */
export function baffleOutline({ baffleShape = 'rectangle', width, height, cornerRadius = 0 }) {
  if (baffleShape === 'ellipse') {
    const vertexCount = 720;
    const vertices = [];
    for (let i = 0; i < vertexCount; i++) {
      // Start at the top and go clockwise, like the rectangle.
      const angle = -Math.PI / 2 + (i / vertexCount) * 2 * Math.PI;
      vertices.push([width / 2 + (width / 2) * Math.cos(angle), height / 2 + (height / 2) * Math.sin(angle)]);
    }
    return vertices;
  }
  if (baffleShape !== 'rectangle') throw new Error(`Unknown baffle shape "${baffleShape}"`);

  const r = Math.min(Math.max(0, cornerRadius), width / 2, height / 2);
  if (r === 0) {
    return [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ];
  }
  // Each rounded corner is a quarter circle about a centre inset by r.
  const stepsPerCorner = 24;
  const corners = [
    [width - r, r, -Math.PI / 2], // top right
    [width - r, height - r, 0], // bottom right
    [r, height - r, Math.PI / 2], // bottom left
    [r, r, Math.PI], // top left
  ];
  const vertices = [];
  for (const [cx, cy, startAngle] of corners) {
    for (let i = 0; i <= stepsPerCorner; i++) {
      const angle = startAngle + (i / stepsPerCorner) * (Math.PI / 2);
      vertices.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
  }
  return vertices;
}

/** Whether point (x, y) is inside the polygon (even-odd ray casting). */
export function pointInPolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [xi, yi] = vertices[i];
    const [xj, yj] = vertices[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const EDGE_PROFILES = {
  sharp: 'Sharp (square) edge',
  roundover: 'Roundover',
  chamfer: '45° chamfer',
};

/**
 * Splits the front edge's diffraction into the bends of its profile.
 *
 * This is an extension of Vanderkooy's model, not part of it, so treat it as
 * an approximation to check against other tools. A sharp 90 degree edge is
 * one edge source of half strength. A shaped edge turns through the same
 * 90 degrees in stages, so the half strength is shared between its bends in
 * proportion to how far each one turns: a 45 degree chamfer is two 45 degree
 * bends of a quarter strength each, and a roundover is many small bends
 * spread round the curve. The total stays the same, so the low-frequency
 * baffle step (-6.02 dB) is unchanged; above the frequency where the profile
 * is a sizeable fraction of a wavelength, the spread-out sources arrive at
 * different times and partly cancel, which is what smooths the ripple.
 *
 * Each bend is described in the plane at right angles to the edge:
 *   inset - how far in from the outline (towards the driver) it sits
 *   depth - how far behind the front face it sits
 *   along - surface path from where the profile starts on the front face
 *   share - its fraction of the edge source's strength (shares sum to 1)
 * The profile starts on the front face at `width` in from the outline.
 *
 * @param {'sharp'|'roundover'|'chamfer'} profile
 * @param {number} size - roundover radius, or chamfer leg length (same units out)
 * @returns {{width: number, bends: {inset: number, depth: number, along: number, share: number}[]}}
 */
export function edgeProfileBends(profile = 'sharp', size = 0) {
  if (!EDGE_PROFILES[profile]) throw new Error(`Unknown edge profile "${profile}"`);
  if (profile === 'sharp' || !(size > 0)) {
    return { width: 0, bends: [{ inset: 0, depth: 0, along: 0, share: 1 }] };
  }
  if (profile === 'chamfer') {
    return {
      width: size,
      bends: [
        { inset: size, depth: 0, along: 0, share: 0.5 },
        { inset: 0, depth: size, along: size * Math.SQRT2, share: 0.5 },
      ],
    };
  }
  // Roundover of radius R: the curve leaves the front face R in from the
  // outline and meets the side wall R behind the front face. Bends sit at
  // the middle of equal slices of the 90 degree turn, at most ~4 mm apart
  // (well under a wavelength at 20 kHz) and never fewer than 3.
  const r = size;
  const count = Math.min(16, Math.max(3, Math.ceil((Math.PI / 2) * r / 0.004)));
  const bends = [];
  for (let i = 0; i < count; i++) {
    const phi = ((i + 0.5) / count) * (Math.PI / 2);
    bends.push({ inset: r - r * Math.sin(phi), depth: r - r * Math.cos(phi), along: r * phi, share: 1 / count });
  }
  return { width: r, bends };
}

/**
 * Perimeter arcs of a baffle outline as seen from a source point inside it.
 * @param {[number, number][]} corners - closed polygon from baffleOutline
 * @returns {{weight: number, distance: number, x: number, y: number, nx: number, ny: number}[]}
 *   weights sum to 1; (nx, ny) is the unit normal pointing into the baffle
 */
function baffleEdgeArcs(corners, sourceX, sourceY, arcCount) {
  let perimeter = 0;
  for (let side = 0; side < corners.length; side++) {
    const [x0, y0] = corners[side];
    const [x1, y1] = corners[(side + 1) % corners.length];
    perimeter += Math.hypot(x1 - x0, y1 - y0);
  }

  function pointAtPerimeterDistance(s) {
    let remaining = s;
    for (let side = 0; side < corners.length; side++) {
      const [x0, y0] = corners[side];
      const [x1, y1] = corners[(side + 1) % corners.length];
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
    // baffleOutline runs clockwise on screen (y down), so turning the
    // direction of travel (dx, dy) to (-dy, dx) points into the baffle.
    const chord = Math.hypot(bx - ax, by - ay) || 1;
    arcs.push({
      weight,
      distance: Math.hypot(midX, midY),
      x: midX + sourceX,
      y: midY + sourceY,
      nx: -(by - ay) / chord,
      ny: (bx - ax) / chord,
    });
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
export function baffleDiffractionResponse(frequenciesHz, params, arrivals = edgeArrivals(params)) {
  const reference = REFERENCES[params.reference ?? 'half-space'];
  if (!reference) throw new Error(`Unknown reference "${params.reference}"`);
  const { real, imag } = diffractionTransferFunction(frequenciesHz, params, arrivals);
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
 * for a driver mounted on a flat baffle, heard from a listening
 * position given as a distance and angles from the driver centre.
 *
 * @param {number[]|Float64Array} frequenciesHz
 * @param {object} params
 * @param {number} params.baffleWidthM - overall width (of the bounding box, for non-rectangular shapes)
 * @param {number} params.baffleHeightM - overall height
 * @param {'rectangle'|'ellipse'} [params.baffleShape='rectangle']
 * @param {number} [params.cornerRadiusM=0] - rounded outline corners, rectangle only
 * @param {'sharp'|'roundover'|'chamfer'} [params.edgeProfile='sharp'] - shape of the front edge all round the baffle
 * @param {number} [params.edgeProfileSizeM=0] - roundover radius or chamfer leg length
 * @param {number} params.driverOffsetXM - from the left of the baffle's bounding box
 * @param {number} params.driverOffsetYM - from the top of the baffle's bounding box
 * @param {number} [params.driverDiameterM] - cone diameter, for finite-source averaging
 * @param {number} [params.listenDistanceM=1] - listening/measurement distance from the driver centre
 * @param {number} [params.horizontalAngleDeg=0] - listener angle off axis horizontally; positive towards the baffle's right edge
 * @param {number} [params.verticalAngleDeg=0] - listener angle off axis vertically; positive towards the baffle's top edge
 * @param {number} [params.listenerAxisXM] - where on the baffle the listening distance and angles are
 *   measured from (from the left); defaults to the driver centre. Set it to share one listening
 *   position between several drivers on the same baffle, e.g. on the tweeter's axis.
 * @param {number} [params.listenerAxisYM] - as listenerAxisXM, from the top
 * @param {number} [params.speedOfSoundMps=343]
 * @param {number} [params.arcCount=360] - perimeter discretisation; higher is more accurate, slower
 * @returns {Float64Array} gain in dB, same length as frequenciesHz
 */
export function baffleDiffractionDb(frequenciesHz, params) {
  return baffleDiffractionResponse(frequenciesHz, params).gainDb;
}

/**
 * Every piece of edge (each arc, each profile bend, from each point on the
 * cone) as a weight and a path excess, pooled so the weights sum to 1. The
 * whole model is H = 1 - (1/2) * sum(weight * exp(-j k pathExcess)): the
 * direct sound plus inverted half-strength copies at these delays. This is
 * the expensive geometric part; compute it once and pass it to both
 * baffleDiffractionResponse and diffractionTimeResponse when you need both.
 */
export function edgeArrivals(params) {
  const { sources, listener } = edgeGeometry(params);
  // Every source point gets an equal share, so all the (weight, path) pairs
  // can be pooled.
  const sourceShare = 1 / sources.length;
  const pairs = [];
  for (const source of sources) {
    const direct = Math.hypot(listener.x - source.x, listener.y - source.y, listener.z);
    for (const arc of source.arcs) {
      for (const term of arc.terms) {
        pairs.push({
          weight: term.weight * sourceShare,
          pathExcess: term.face + Math.hypot(listener.x - term.x, listener.y - term.y, listener.z + term.depth) - direct,
        });
      }
    }
  }
  return pairs;
}

/**
 * The listener-independent part of the model: for each point on the cone,
 * each arc of the edge with its weight, and each bend of the edge profile
 * on that arc with its position, depth behind the face, and the path
 * across the face (and round the profile) to reach it. edgeArrivals turns
 * this into path excesses for the listener in params; the "explain" view
 * reuses it for many listener positions at once.
 * @returns {{listener: {x: number, y: number, z: number}, sources: {x: number, y: number,
 *   arcs: {x: number, y: number, weight: number, terms: {weight: number, face: number, x: number, y: number, depth: number}[]}[]}[]}}
 */
export function edgeGeometry(params) {
  const {
    baffleWidthM,
    baffleHeightM,
    driverOffsetXM,
    driverOffsetYM,
    driverDiameterM = 0,
    listenDistanceM = 1,
    arcCount = 360,
    horizontalAngleDeg = 0,
    verticalAngleDeg = 0,
    listenerAxisXM = driverOffsetXM,
    listenerAxisYM = driverOffsetYM,
    baffleShape = 'rectangle',
    cornerRadiusM = 0,
    edgeProfile = 'sharp',
    edgeProfileSizeM = 0,
  } = params;

  if (!(baffleWidthM > 0) || !(baffleHeightM > 0)) {
    throw new Error('Baffle width and height must be positive');
  }
  const outline = baffleOutline({ baffleShape, width: baffleWidthM, height: baffleHeightM, cornerRadius: cornerRadiusM });
  const profile = edgeProfileBends(edgeProfile, edgeProfileSizeM);
  if (profile.width * 2 >= Math.min(baffleWidthM, baffleHeightM)) {
    throw new Error('The edge profile is too big for this baffle');
  }
  if (!pointInPolygon(driverOffsetXM, driverOffsetYM, outline)) {
    throw new Error('The driver centre is off the baffle');
  }
  const listener = listenerPosition(listenerAxisXM, listenerAxisYM, listenDistanceM, horizontalAngleDeg, verticalAngleDeg);

  const margin = 1e-4;
  // Points of the cone that hang over the edge are pulled back inside the
  // bounding box; for curved outlines any that are still off the baffle
  // (e.g. past a rounded corner) are dropped rather than modelled wrongly.
  const sourcePoints = driverSourcePoints(driverOffsetXM, driverOffsetYM, driverDiameterM)
    .map(([x, y]) => [Math.min(baffleWidthM - margin, Math.max(margin, x)), Math.min(baffleHeightM - margin, Math.max(margin, y))])
    .filter(([x, y]) => pointInPolygon(x, y, outline));
  const sources = sourcePoints.map(([sx, sy]) => ({
    x: sx,
    y: sy,
    arcs: baffleEdgeArcs(outline, sx, sy, arcCount).map((arc) => {
      // Sound runs across the front face to where the profile starts, then
      // round the profile to each bend.
      const toProfile =
        profile.width === 0 ? arc.distance : Math.hypot(arc.x + profile.width * arc.nx - sx, arc.y + profile.width * arc.ny - sy);
      return {
        x: arc.x,
        y: arc.y,
        weight: arc.weight,
        terms: profile.bends.map((bend) => ({
          weight: arc.weight * bend.share,
          face: toProfile + bend.along,
          x: arc.x + bend.inset * arc.nx,
          y: arc.y + bend.inset * arc.ny,
          depth: bend.depth,
        })),
      };
    }),
  }));
  return { listener, sources };
}

function diffractionTransferFunction(frequenciesHz, params, arrivals) {
  const { speedOfSoundMps = SPEED_OF_SOUND } = params;
  const binned = params.binned ?? true; // internal: lets the tests compare against the exact sum
  let pairs = arrivals;

  // With roundovers there can be tens of thousands of pairs. Binning them by
  // path length (each weight split linearly between its two nearest bins)
  // makes the cost depend on the spread of path lengths instead. Bins are
  // 1/64 of the shortest wavelength computed, which keeps the error far
  // below 0.1 dB (tested against the unbinned sum).
  const maxFrequencyHz = Math.max(...frequenciesHz);
  const binWidth = speedOfSoundMps / maxFrequencyHz / 64;
  if (binned && Number.isFinite(binWidth) && binWidth > 0) {
    let minPath = Infinity;
    let maxPath = -Infinity;
    for (const { pathExcess } of pairs) {
      if (pathExcess < minPath) minPath = pathExcess;
      if (pathExcess > maxPath) maxPath = pathExcess;
    }
    const binCount = Math.floor((maxPath - minPath) / binWidth) + 2;
    if (binCount < pairs.length) {
      const bins = new Float64Array(binCount);
      for (const { weight, pathExcess } of pairs) {
        const position = (pathExcess - minPath) / binWidth;
        const lower = Math.floor(position);
        const fraction = position - lower;
        bins[lower] += weight * (1 - fraction);
        bins[lower + 1] += weight * fraction;
      }
      pairs = [];
      for (let i = 0; i < binCount; i++) {
        if (bins[i] !== 0) pairs.push({ weight: bins[i], pathExcess: minPath + i * binWidth });
      }
    }
  }
  const weights = Float64Array.from(pairs, (p) => p.weight);
  const paths = Float64Array.from(pairs, (p) => p.pathExcess);

  const real = new Float64Array(frequenciesHz.length);
  const imag = new Float64Array(frequenciesHz.length);
  for (let i = 0; i < frequenciesHz.length; i++) {
    const wavenumber = (2 * Math.PI * frequenciesHz[i]) / speedOfSoundMps;
    let edgeReal = 0;
    let edgeImag = 0;
    for (let j = 0; j < weights.length; j++) {
      const phase = wavenumber * paths[j];
      edgeReal += weights[j] * Math.cos(phase);
      edgeImag -= weights[j] * Math.sin(phase);
    }
    real[i] = 1 - 0.5 * edgeReal;
    imag[i] = -0.5 * edgeImag;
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

/**
 * Step and impulse responses of the diffraction model, worked out directly
 * in the time domain (no FFT): the direct sound arrives at t = 0, and each
 * piece of edge adds an inverted, half-strength copy at its own delay. So
 * the step response jumps to 1 at t = 0 and falls to 0.5 (0 dB to -6 dB) as
 * the edge arrivals come in; with the full-space reference everything is
 * doubled (2 falling to 1). These are exactly the time-domain counterparts
 * of baffleDiffractionResponse: transform them and you get the same curve.
 *
 * The impulse leaves out the direct sound's spike at t = 0 (height 1, which
 * would dwarf everything else) and shows the edge arrivals as a density per
 * millisecond, lightly smoothed with a Gaussian (sigma ~10 microseconds,
 * roughly a 15 kHz bandwidth) so the shape doesn't depend on the sample grid.
 *
 * @param {object} params - as for baffleDiffractionResponse
 * @param {object} [options]
 * @param {number} [options.durationS] - default: just past the last edge arrival
 * @param {number} [options.preRollS=0.0001] - time shown before the direct sound
 * @param {number} [options.sampleRateHz=192000]
 * @returns {{timeMs: Float64Array, step: Float64Array, impulsePerMs: Float64Array, lastArrivalS: number}}
 */
export function diffractionTimeResponse(params, options = {}, arrivals = edgeArrivals(params)) {
  const { speedOfSoundMps = SPEED_OF_SOUND } = params;
  const reference = REFERENCES[params.reference ?? 'half-space'];
  if (!reference) throw new Error(`Unknown reference "${params.reference}"`);
  const scale = 10 ** (reference.offsetDb / 20);
  const pairs = arrivals;
  let lastArrivalS = 0;
  for (const { pathExcess } of pairs) lastArrivalS = Math.max(lastArrivalS, pathExcess / speedOfSoundMps);

  const { sampleRateHz = 192000, preRollS = 0.0001, durationS = lastArrivalS * 1.1 + 0.0002 } = options;
  const dt = 1 / sampleRateHz;
  const preRoll = Math.round(preRollS / dt);
  const count = preRoll + Math.ceil(durationS / dt) + 1;

  // Edge weight landing in each sample, split linearly between the two
  // samples either side of its exact arrival time.
  const edge = new Float64Array(count + 1);
  for (const { weight, pathExcess } of pairs) {
    const position = preRoll + pathExcess / speedOfSoundMps / dt;
    const lower = Math.floor(position);
    if (lower >= count) continue;
    const fraction = position - lower;
    edge[lower] += weight * (1 - fraction);
    edge[lower + 1] += weight * fraction;
  }

  const timeMs = new Float64Array(count);
  const step = new Float64Array(count);
  let arrived = 0;
  for (let n = 0; n < count; n++) {
    timeMs[n] = (n - preRoll) * dt * 1000;
    arrived += edge[n];
    step[n] = n < preRoll ? 0 : scale * (1 - 0.5 * arrived);
  }

  const sigma = 2; // samples
  const kernelHalf = 4 * sigma;
  const kernel = [];
  let kernelSum = 0;
  for (let k = -kernelHalf; k <= kernelHalf; k++) {
    const value = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(value);
    kernelSum += value;
  }
  const impulsePerMs = new Float64Array(count);
  const perMs = sampleRateHz / 1000;
  for (let n = 0; n < count; n++) {
    let sum = 0;
    for (let k = -kernelHalf; k <= kernelHalf; k++) {
      const m = n + k;
      if (m >= 0 && m < count) sum += edge[m] * kernel[k + kernelHalf];
    }
    impulsePerMs[n] = (-0.5 * scale * sum * perMs) / kernelSum;
  }

  return { timeMs, step, impulsePerMs, lastArrivalS };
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
