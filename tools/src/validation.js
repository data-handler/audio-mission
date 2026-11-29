// Comparing this tool's diffraction curves against another tool's exported
// .frd curves (VituixCAD, The Edge, ...) or against gated measurements.
//
// Two things differ between tools that aren't disagreements about the
// physics, so they are taken out before comparing:
//  - the level reference (half space, full space, absolute SPL...), which is
//    a constant dB offset. We estimate it as the median difference and
//    report it; an offset near +/-6.02 dB just means the other tool uses the
//    other reference.
//  - the frequency grid: the reference is interpolated onto ours (in dB,
//    against log frequency), and only the range both cover is compared.
// Magnitude only: tools disagree on whether exported phase includes the
// propagation delay, so phase is not a fair like-for-like comparison.

import { resampleMagnitudePhase } from './resample.js';

export const DEFAULT_BANDS = [
  { label: '20 Hz–200 Hz', minHz: 20, maxHz: 200 },
  { label: '200 Hz–1 kHz', minHz: 200, maxHz: 1000 },
  { label: '1 kHz–5 kHz', minHz: 1000, maxHz: 5000 },
  { label: '5 kHz–20 kHz', minHz: 5000, maxHz: 20000 },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * @param {{frequenciesHz: ArrayLike<number>, magnitudeDb: ArrayLike<number>}} ours
 * @param {{frequenciesHz: ArrayLike<number>, magnitudeDb: ArrayLike<number>, phaseDeg: ArrayLike<number>}} reference - e.g. from parseFrd
 * @param {object} [options]
 * @param {boolean} [options.removeOffset=true]
 * @param {{label: string, minHz: number, maxHz: number}[]} [options.bands]
 * @returns {{offsetDb: number, referenceNote: string|null, points: number,
 *   bands: {label: string, minHz: number, maxHz: number, points: number, maxAbsDb: number|null, rmsDb: number|null}[],
 *   frequenciesHz: number[], differenceDb: number[]}}
 *   differenceDb is ours minus reference (after removing the offset)
 */
export function compareCurves(ours, reference, { removeOffset = true, bands = DEFAULT_BANDS } = {}) {
  const refMin = reference.frequenciesHz[0];
  const refMax = reference.frequenciesHz[reference.frequenciesHz.length - 1];
  const frequenciesHz = [];
  const oursDb = [];
  for (let i = 0; i < ours.frequenciesHz.length; i++) {
    const f = ours.frequenciesHz[i];
    if (f >= refMin && f <= refMax) {
      frequenciesHz.push(f);
      oursDb.push(ours.magnitudeDb[i]);
    }
  }
  if (frequenciesHz.length < 2) throw new Error('The two curves have no frequency range in common');

  const referenceDb = resampleMagnitudePhase(
    { frequenciesHz: reference.frequenciesHz, magnitudeDb: reference.magnitudeDb, phaseDeg: reference.phaseDeg ?? new Float64Array(reference.frequenciesHz.length) },
    frequenciesHz
  ).magnitudeDb;

  const raw = oursDb.map((v, i) => v - referenceDb[i]);
  const offsetDb = removeOffset ? median(raw) : 0;
  const differenceDb = raw.map((d) => d - offsetDb);

  let referenceNote = null;
  if (removeOffset && Math.abs(Math.abs(offsetDb) - 6.02) < 0.5) {
    referenceNote = 'Offset is ~6 dB: the other curve probably uses the other reference (full space vs infinite baffle).';
  } else if (removeOffset && Math.abs(offsetDb) > 0.5) {
    referenceNote = 'Offset is not ~0 or ~6 dB: check the other curve’s level reference or normalisation.';
  }

  return {
    offsetDb,
    referenceNote,
    points: frequenciesHz.length,
    bands: bands.map(({ label, minHz, maxHz }) => {
      const inBand = differenceDb.filter((_, i) => frequenciesHz[i] >= minHz && frequenciesHz[i] <= maxHz);
      if (inBand.length === 0) return { label, minHz, maxHz, points: 0, maxAbsDb: null, rmsDb: null };
      return {
        label,
        minHz,
        maxHz,
        points: inBand.length,
        maxAbsDb: Math.max(...inBand.map(Math.abs)),
        rmsDb: Math.sqrt(inBand.reduce((a, d) => a + d * d, 0) / inBand.length),
      };
    }),
    frequenciesHz,
    differenceDb,
  };
}
