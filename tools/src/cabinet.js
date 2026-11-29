// Cabinet designer maths: from a net internal volume to panel sizes.
// Pure functions, tested. All lengths in mm and volumes in litres unless a
// name says otherwise (1 L = 1,000,000 mm^3).

const MM3_PER_L = 1e6;
const SPEED_OF_SOUND = 343; // m/s, 20C dry air

// Proportions for an auto-sized box, internal depth : width : height. The
// golden ratio (0.618 : 1 : 1.618) keeps all three dimensions well apart,
// so their standing waves don't pile up at the same frequencies. Their
// product is 1, so for a volume V the width is just the cube root of V.
export const GOLDEN = { depth: 0.618, width: 1, height: 1.618 };

/** Gross internal volume: what the box must hold before anything is put in it. */
export function grossVolumeL({ netL, driverDisplacementL = 0, bracingL = 0, otherL = 0, portDisplacementL = 0 }) {
  return netL + driverDisplacementL + bracingL + otherL + portDisplacementL;
}

// End corrections for a round port, as multiples of its radius: about 0.85
// for an end flush with a panel (flanged) and 0.61 for a free end inside
// the box (Rayleigh / Levine-Schwinger). They make the air plug act longer
// than the tube itself.
export const END_CORRECTION = { flanged: 0.85, free: 0.61 };

/**
 * Physical length of a round port (mm) that tunes a box to fbHz, from the
 * Helmholtz resonator equation fb = c/(2 pi) * sqrt(S / (V * Leff)), minus
 * the end corrections. Null if the port would be too short to be real
 * (the area is too small for that tuning in that volume).
 * @param {{fbHz: number, boxL: number, diameterMm: number, count?: number, bothEndsFlanged?: boolean}} p
 *   boxL is the volume the port tunes - the net volume.
 */
export function portLengthMm({ fbHz, boxL, diameterMm, count = 1, bothEndsFlanged = false }) {
  const radiusM = diameterMm / 2000;
  const areaM2 = count * Math.PI * radiusM * radiusM;
  const volumeM3 = boxL / 1000;
  const effectiveM = (SPEED_OF_SOUND * SPEED_OF_SOUND * areaM2) / (4 * Math.PI * Math.PI * fbHz * fbHz * volumeM3) / count;
  const endCorrectionM = radiusM * (END_CORRECTION.flanged + (bothEndsFlanged ? END_CORRECTION.flanged : END_CORRECTION.free));
  const lengthM = effectiveM - endCorrectionM;
  return lengthM > 0 ? lengthM * 1000 : null;
}

/** Tuning (Hz) of a box with round port(s) of the given physical length - the inverse of portLengthMm. */
export function portTuningHz({ boxL, diameterMm, lengthMm, count = 1, bothEndsFlanged = false }) {
  const radiusM = diameterMm / 2000;
  const areaM2 = count * Math.PI * radiusM * radiusM;
  const effectiveM = lengthMm / 1000 + radiusM * (END_CORRECTION.flanged + (bothEndsFlanged ? END_CORRECTION.flanged : END_CORRECTION.free));
  return (SPEED_OF_SOUND / (2 * Math.PI)) * Math.sqrt(areaM2 / ((boxL / 1000) * effectiveM * count));
}

/** Volume (L) taken up inside the box by round port tube(s), counting the tube wall. */
export function portDisplacementL({ diameterMm, lengthMm, count = 1, wallMm = 3 }) {
  const outerRadius = diameterMm / 2 + wallMm;
  return (count * Math.PI * outerRadius * outerRadius * lengthMm) / MM3_PER_L;
}

/**
 * Internal and external dimensions for a gross internal volume.
 * Any of the external width/height/depth can be fixed (e.g. width set by the
 * driver); the rest are solved for, keeping the golden-ratio proportions
 * between the free ones.
 * @param {object} p
 * @param {number} p.grossL - gross internal volume
 * @param {number} p.panelMm - sides, top, bottom and back
 * @param {number} p.baffleMm - front panel (often thicker, or doubled)
 * @param {number|null} [p.fixedWidthMm] - external
 * @param {number|null} [p.fixedHeightMm] - external
 * @param {number|null} [p.fixedDepthMm] - external
 */
export function solveDimensions({ grossL, panelMm, baffleMm, fixedWidthMm = null, fixedHeightMm = null, fixedDepthMm = null }) {
  const allowance = { width: 2 * panelMm, height: 2 * panelMm, depth: panelMm + baffleMm };
  const fixedExternal = { width: fixedWidthMm, height: fixedHeightMm, depth: fixedDepthMm };
  const internal = {};
  for (const dim of ['width', 'height', 'depth']) {
    if (fixedExternal[dim] != null) {
      internal[dim] = fixedExternal[dim] - allowance[dim];
      if (!(internal[dim] > 0)) throw new Error(`The fixed ${dim} leaves no room inside once the panels are allowed for`);
    }
  }
  const volumeMm3 = grossL * MM3_PER_L;
  const free = ['width', 'height', 'depth'].filter((d) => internal[d] === undefined);
  if (free.length > 0) {
    const fixedProduct = ['width', 'height', 'depth'].filter((d) => !free.includes(d)).reduce((a, d) => a * internal[d], 1);
    const ratioProduct = free.reduce((a, d) => a * GOLDEN[d], 1);
    const scale = (volumeMm3 / (fixedProduct * ratioProduct)) ** (1 / free.length);
    for (const d of free) internal[d] = GOLDEN[d] * scale;
  }
  const external = {
    width: internal.width + allowance.width,
    height: internal.height + allowance.height,
    depth: internal.depth + allowance.depth,
  };
  const actualL = (internal.width * internal.height * internal.depth) / MM3_PER_L;
  return { internal, external, actualL };
}

/**
 * Warnings about the internal proportions: two dimensions within 10% of
 * each other share standing-wave frequencies, which then reinforce.
 */
export function proportionWarnings(internal) {
  const names = ['width', 'height', 'depth'];
  const warnings = [];
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const a = internal[names[i]];
      const b = internal[names[j]];
      if (Math.max(a, b) / Math.min(a, b) < 1.1) {
        warnings.push(`Internal ${names[i]} and ${names[j]} are within 10% of each other, so their standing waves line up. Change one, or brace and damp well.`);
      }
    }
  }
  return warnings;
}

/** Lowest internal standing-wave frequency along each dimension (Hz): half a wavelength fits. */
export function axialModesHz(internal) {
  return Object.fromEntries(Object.entries(internal).map(([d, mm]) => [d, SPEED_OF_SOUND / (2 * (mm / 1000))]));
}

/**
 * Cut list for a common butt-jointed build: front (baffle) and back cover
 * the full width and height; the sides run full height between them; top
 * and bottom fit between the sides and between front and back.
 */
export function cutList({ external, panelMm, baffleMm }) {
  const between = external.depth - baffleMm - panelMm;
  return [
    { part: 'Front (baffle)', count: 1, lengthMm: external.height, widthMm: external.width, thicknessMm: baffleMm },
    { part: 'Back', count: 1, lengthMm: external.height, widthMm: external.width, thicknessMm: panelMm },
    { part: 'Sides', count: 2, lengthMm: external.height, widthMm: between, thicknessMm: panelMm },
    { part: 'Top and bottom', count: 2, lengthMm: external.width - 2 * panelMm, widthMm: between, thicknessMm: panelMm },
  ];
}

/**
 * Diameter of the round port with the same cross-section as a slot port.
 * Slot ports are tuned here as that round port - the same air mass per unit
 * length - with round-port end corrections. That's a common approximation;
 * a slot running along a panel has slightly larger end corrections in
 * reality, so it tunes a little lower: measure the built port and shorten it if the tuning is low.
 */
export function slotEquivalentDiameterMm(widthMm, heightMm) {
  return 2 * Math.sqrt((widthMm * heightMm) / Math.PI);
}

/**
 * Volume (L) a slot port takes inside the box: the air channel plus one
 * divider panel (the box wall forms its other side).
 */
export function slotPortDisplacementL({ widthMm, heightMm, lengthMm, dividerMm }) {
  return (widthMm * (heightMm + dividerMm) * lengthMm) / MM3_PER_L;
}
