// Air-core crossover coil maths: turns, layers, wire length, DCR and copper
// weight for a multilayer coil wound on a bobbin, and the wire size that
// hits a target DCR as well as a target inductance.
// Pure functions, tested. Lengths in mm unless a name says otherwise.
//
// Air core only: a ferrite or laminated iron core multiplies the inductance
// by a factor that depends on the core material and gap, which this doesn't
// model.

// Annealed copper at 20 C (IACS: 1/58 ohm mm^2/m) and its density.
export const COPPER_RESISTIVITY_OHM_M = 1.7241e-8;
export const COPPER_DENSITY_KG_M3 = 8890;
// Resistance rises about 0.393% per degree C above 20 C, for comparing a
// DCR measured in a warm or cold room.
export const COPPER_TEMPCO_PER_C = 0.00393;

// Common enamelled copper wire sizes (bare diameter, mm) with typical
// maximum overall diameters over the enamel for grade 1 (thin) and grade 2
// (medium, the usual stock) insulation, after IEC 60317-0-1. Real wire
// varies a little between makers; measure yours with a micrometer if the
// fit on the bobbin is tight.
export const WIRE_SIZES = [
  { bareMm: 0.2, grade1Mm: 0.226, grade2Mm: 0.239 },
  { bareMm: 0.25, grade1Mm: 0.281, grade2Mm: 0.297 },
  { bareMm: 0.28, grade1Mm: 0.312, grade2Mm: 0.329 },
  { bareMm: 0.3, grade1Mm: 0.334, grade2Mm: 0.351 },
  { bareMm: 0.315, grade1Mm: 0.352, grade2Mm: 0.367 },
  { bareMm: 0.355, grade1Mm: 0.392, grade2Mm: 0.411 },
  { bareMm: 0.4, grade1Mm: 0.439, grade2Mm: 0.459 },
  { bareMm: 0.45, grade1Mm: 0.49, grade2Mm: 0.513 },
  { bareMm: 0.5, grade1Mm: 0.544, grade2Mm: 0.566 },
  { bareMm: 0.56, grade1Mm: 0.606, grade2Mm: 0.63 },
  { bareMm: 0.6, grade1Mm: 0.649, grade2Mm: 0.674 },
  { bareMm: 0.63, grade1Mm: 0.679, grade2Mm: 0.704 },
  { bareMm: 0.71, grade1Mm: 0.762, grade2Mm: 0.789 },
  { bareMm: 0.75, grade1Mm: 0.805, grade2Mm: 0.832 },
  { bareMm: 0.8, grade1Mm: 0.855, grade2Mm: 0.884 },
  { bareMm: 0.9, grade1Mm: 0.959, grade2Mm: 0.987 },
  { bareMm: 1.0, grade1Mm: 1.062, grade2Mm: 1.093 },
  { bareMm: 1.12, grade1Mm: 1.184, grade2Mm: 1.217 },
  { bareMm: 1.25, grade1Mm: 1.316, grade2Mm: 1.349 },
  { bareMm: 1.4, grade1Mm: 1.468, grade2Mm: 1.502 },
  { bareMm: 1.5, grade1Mm: 1.57, grade2Mm: 1.606 },
  { bareMm: 1.6, grade1Mm: 1.67, grade2Mm: 1.71 },
  { bareMm: 1.8, grade1Mm: 1.872, grade2Mm: 1.914 },
  { bareMm: 2.0, grade1Mm: 2.074, grade2Mm: 2.12 },
];

// British Standard Wire Gauge, for naming a size the way older UK parts
// lists and vintage service sheets do.
const SWG_MM = {
  14: 2.032, 15: 1.829, 16: 1.626, 17: 1.422, 18: 1.219, 19: 1.016, 20: 0.914, 21: 0.813, 22: 0.711, 23: 0.61, 24: 0.559,
  25: 0.508, 26: 0.457, 27: 0.417, 28: 0.376, 29: 0.345, 30: 0.315, 31: 0.295, 32: 0.274, 33: 0.254, 34: 0.234, 35: 0.213, 36: 0.193,
};

/** AWG diameter (mm) from the standard definition: 36 AWG = 0.005 in, 0000 = 0.46 in, 39 steps between. */
export const awgDiameterMm = (gauge) => 0.127 * 92 ** ((36 - gauge) / 39);

/** Nearest AWG and SWG to a bare diameter, each with how far off it is (fraction of the diameter). */
export function nearestGauges(bareMm) {
  const awg = Math.round(36 - 39 * Math.log(bareMm / 0.127) / Math.log(92));
  let swg = null;
  for (const [g, d] of Object.entries(SWG_MM)) {
    if (swg === null || Math.abs(d - bareMm) < Math.abs(SWG_MM[swg] - bareMm)) swg = Number(g);
  }
  return {
    awg,
    awgError: Math.abs(awgDiameterMm(awg) - bareMm) / bareMm,
    swg,
    swgError: Math.abs(SWG_MM[swg] - bareMm) / bareMm,
  };
}

/**
 * Overall diameter over the enamel for any bare diameter, interpolating the
 * enamel build (overall minus bare) from WIRE_SIZES, so a solved, in-between
 * size gets a realistic allowance too. Clamped to the table's ends.
 */
export function overallDiameterMm(bareMm, grade = 2) {
  const key = grade === 1 ? 'grade1Mm' : 'grade2Mm';
  const build = (w) => w[key] - w.bareMm;
  const first = WIRE_SIZES[0];
  const last = WIRE_SIZES[WIRE_SIZES.length - 1];
  if (bareMm <= first.bareMm) return bareMm + build(first);
  if (bareMm >= last.bareMm) return bareMm + build(last);
  const exact = WIRE_SIZES.find((w) => Math.abs(w.bareMm - bareMm) < 1e-9);
  if (exact) return exact[key];
  const i = WIRE_SIZES.findIndex((w) => w.bareMm > bareMm);
  const lo = WIRE_SIZES[i - 1];
  const hi = WIRE_SIZES[i];
  const t = (bareMm - lo.bareMm) / (hi.bareMm - lo.bareMm);
  return bareMm + build(lo) + t * (build(hi) - build(lo));
}

/**
 * Wheeler's multilayer formula (H. A. Wheeler, "Simple Inductance Formulas
 * for Radio Coils", Proc. IRE, 1928): L(uH) = 0.8 a^2 N^2 / (6a + 9b + 10c)
 * with a = mean radius of the winding, b = its length, c = its depth, all in
 * inches. About 1% when the three denominator terms are of similar size,
 * which crossover coils usually are. Here in mm, returning henries.
 */
export function wheelerInductanceH({ meanRadiusMm, lengthMm, depthMm, turns }) {
  const a = meanRadiusMm / 25.4;
  const b = lengthMm / 25.4;
  const c = depthMm / 25.4;
  return (0.8 * a * a * turns * turns) / (6 * a + 9 * b + 10 * c) * 1e-6;
}

/**
 * The winding for a number of turns of wire on a bobbin, wound in neat
 * layers one wire-width apart (each turn sits on the one below, not in the
 * groove between them: the realistic case for hand winding).
 * @param {{turns: number, bareMm: number, overallMm: number, coreDiameterMm: number, windingLengthMm: number}} p
 */
export function winding({ turns, bareMm, overallMm, coreDiameterMm, windingLengthMm }) {
  const turnsPerLayer = Math.floor(windingLengthMm / overallMm + 1e-9);
  if (turnsPerLayer < 1) throw new Error('The wire is wider than the bobbin’s winding length');
  const layers = Math.max(1, Math.ceil(turns / turnsPerLayer - 1e-9));
  // For the inductance, spread the turns evenly over the wound cross-section
  // (Wheeler's formula assumes a uniform winding); a part-filled top layer is
  // counted as that fraction of a layer. This also makes L a smooth function
  // of the turns, so it can be solved for.
  const occupiedLengthMm = Math.min(turns, turnsPerLayer) * overallMm;
  const depthMm = (Math.max(turns, 1e-9) * overallMm * overallMm) / occupiedLengthMm;
  const inductanceH = wheelerInductanceH({
    meanRadiusMm: coreDiameterMm / 2 + depthMm / 2,
    lengthMm: occupiedLengthMm,
    depthMm,
    turns,
  });
  // Wire length layer by layer, each turn at its own layer's centre radius.
  const whole = Math.round(turns);
  let lengthMm = 0;
  for (let k = 0, left = whole; left > 0; k++) {
    const n = Math.min(left, turnsPerLayer);
    lengthMm += n * 2 * Math.PI * (coreDiameterMm / 2 + (k + 0.5) * overallMm);
    left -= n;
  }
  const areaM2 = (Math.PI * (bareMm / 1000) ** 2) / 4;
  const wireLengthM = lengthMm / 1000;
  return {
    turns,
    turnsPerLayer,
    layers,
    windingDepthMm: layers * overallMm,
    outerDiameterMm: coreDiameterMm + 2 * layers * overallMm,
    inductanceH,
    wireLengthM,
    dcrOhm: (COPPER_RESISTIVITY_OHM_M * wireLengthM) / areaM2,
    copperG: COPPER_DENSITY_KG_M3 * areaM2 * wireLengthM * 1000,
  };
}

/**
 * The coil for a target inductance: the whole number of turns closest to it
 * on this bobbin with this wire, and everything that follows from that.
 * @param {{inductanceH: number, bareMm: number, overallMm: number, coreDiameterMm: number, windingLengthMm: number}} p
 */
export function designCoil({ inductanceH, bareMm, overallMm, coreDiameterMm, windingLengthMm }) {
  if (!(inductanceH > 0)) throw new Error('Inductance must be more than 0');
  const geometry = { bareMm, overallMm, coreDiameterMm, windingLengthMm };
  const at = (turns) => winding({ ...geometry, turns }).inductanceH;
  // L rises steadily with the turns: bracket, then bisect.
  let hi = 1;
  while (at(hi) < inductanceH) {
    hi *= 2;
    if (hi > 1e7) throw new Error('No sensible number of turns reaches that inductance');
  }
  let lo = hi / 2;
  if (hi === 1) lo = 0;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < inductanceH) lo = mid;
    else hi = mid;
  }
  const exact = (lo + hi) / 2;
  // Nearest whole turn by inductance, never fewer than one.
  const down = Math.max(1, Math.floor(exact));
  const up = Math.max(1, Math.ceil(exact));
  const turns = Math.abs(at(down) - inductanceH) <= Math.abs(at(up) - inductanceH) ? down : up;
  return { ...winding({ ...geometry, turns }), exactTurns: exact, bareMm, overallMm };
}

/**
 * The wire for both a target inductance and a target DCR on a bobbin: the
 * exact (usually non-standard) diameter, plus the nearest standard sizes
 * that come out above and below the target DCR.
 * Thinner wire means more ohms per metre and (on the same bobbin) a
 * smaller, tighter coil, so DCR falls as the wire gets thicker; scanned
 * finely rather than bisected because the whole-turn and whole-layer steps
 * make it slightly lumpy.
 * @returns {{exact: object|null, thinner: object|null, thicker: object|null, tooThick: boolean, tooThin: boolean}}
 *   thinner: the thickest standard size with DCR at or above the target;
 *   thicker: the thinnest standard size with DCR below it; tooThin/tooThick
 *   say the target is out of reach of the whole standard range.
 */
export function solveForDcr({ inductanceH, dcrOhm, coreDiameterMm, windingLengthMm, grade = 2 }) {
  if (!(dcrOhm > 0)) throw new Error('Target DCR must be more than 0');
  const make = (bareMm) => {
    try {
      return designCoil({ inductanceH, bareMm, overallMm: overallDiameterMm(bareMm, grade), coreDiameterMm, windingLengthMm });
    } catch {
      return null; // wire too thick for this bobbin's length
    }
  };
  const standard = WIRE_SIZES.map((w) => make(w.bareMm)).filter(Boolean);
  let thinner = null;
  let thicker = null;
  for (const c of standard) {
    if (c.dcrOhm >= dcrOhm) thinner = c; // keeps the thickest that's still at or above
    else if (!thicker) thicker = c;
  }
  // Exact diameter: the closest DCR on a fine scan over the table's range.
  let exact = null;
  const min = WIRE_SIZES[0].bareMm;
  const max = WIRE_SIZES[WIRE_SIZES.length - 1].bareMm;
  for (let d = min; d <= max + 1e-9; d += 0.001) {
    const c = make(Math.round(d * 1000) / 1000);
    if (c && (!exact || Math.abs(c.dcrOhm - dcrOhm) < Math.abs(exact.dcrOhm - dcrOhm))) exact = c;
  }
  const inReach = exact && Math.abs(exact.dcrOhm - dcrOhm) / dcrOhm < 0.02;
  return {
    exact: inReach ? exact : null,
    thinner,
    thicker,
    tooThick: !thinner, // even the thinnest wire gives less than the target
    tooThin: !thicker, // even the thickest that fits gives more than the target
  };
}

/** DCR measured at another temperature, from its value at 20 C. */
export const dcrAtC = (dcr20Ohm, tempC) => dcr20Ohm * (1 + COPPER_TEMPCO_PER_C * (tempC - 20));
