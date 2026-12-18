// Ideal acoustic target responses for the crossover tool: the textbook
// roll-off shapes a driver's *acoustic* output (its measured response
// through its crossover network) is meant to end up matching. Designing to
// an acoustic target, rather than to an electrical filter, is the usual
// passive-crossover workflow: pick the shapes you want the drivers to
// integrate with, then adjust components until each driver's curve sits on
// its target.
//
// Each target is the standard all-pole transfer function for its alignment,
// written as a product of normalised factors in s = jf/fc:
//
//   1st order        (s + 1)
//   Butterworth 2    (s^2 + sqrt(2) s + 1)                    Q 0.707, -3.01 dB at fc
//   Linkwitz-Riley 2 (s + 1)^2                                Q 0.5,   -6.02 dB at fc
//   Bessel 2         (s^2 + sqrt(3) s + 1)                    Q 0.577 (the crossover-design form, w0 = fc)
//   Butterworth 3    (s + 1)(s^2 + s + 1)                     -3.01 dB at fc
//   Linkwitz-Riley 4 (s^2 + sqrt(2) s + 1)^2                  -6.02 dB at fc
//   Butterworth 4    (s^2 + 2sin(22.5°) s + 1)(s^2 + 2sin(67.5°) s + 1)
//   Linkwitz-Riley 8 Butterworth 4 squared                    -6.02 dB at fc
//
// Low-pass is 1/D(s); high-pass is the same with s replaced by 1/s (the
// standard low-pass to high-pass transform), so it has the matching slope
// and the phase a real high-pass section of that alignment would have.
// Band-pass (a mid-range) is a high-pass at the lower corner times a
// low-pass at the upper corner, each of its own alignment.
//
// Polarity: a pair of matching targets only sums flat with the right
// relative polarity, which POLARITY_NOTE gives for each alignment.

import { complexAdd, complexDiv, complexMul, complexMagnitude, fromPolarDb, real } from './complex.js';

const SQRT2 = Math.SQRT2;
const BW4_A = 2 * Math.sin(Math.PI / 8);
const BW4_B = 2 * Math.sin((3 * Math.PI) / 8);

// Factors as [a0, a1, a2] for a2 s^2 + a1 s + a0.
export const ALIGNMENTS = {
  first: { label: '1st order (6 dB/oct)', factors: [[1, 1, 0]] },
  bw2: { label: 'Butterworth 2nd order', factors: [[1, SQRT2, 1]] },
  lr2: { label: 'Linkwitz-Riley 2nd order', factors: [[1, 1, 0], [1, 1, 0]] },
  bessel2: { label: 'Bessel 2nd order', factors: [[1, Math.sqrt(3), 1]] },
  bw3: { label: 'Butterworth 3rd order', factors: [[1, 1, 0], [1, 1, 1]] },
  lr4: { label: 'Linkwitz-Riley 4th order', factors: [[1, SQRT2, 1], [1, SQRT2, 1]] },
  bw4: { label: 'Butterworth 4th order', factors: [[1, BW4_A, 1], [1, BW4_B, 1]] },
  lr8: { label: 'Linkwitz-Riley 8th order', factors: [[1, BW4_A, 1], [1, BW4_B, 1], [1, BW4_A, 1], [1, BW4_B, 1]] },
};

export const POLARITY_NOTE = {
  first: 'A 1st-order pair sums flat with both drivers in the same polarity.',
  bw2: 'A Butterworth 2nd-order pair sums with a +3 dB bump at the crossover with the tweeter inverted (a deep notch if not).',
  lr2: 'A Linkwitz-Riley 2nd-order pair sums flat with the tweeter inverted (a deep notch if not).',
  bessel2: 'A Bessel 2nd-order pair is normally used with the tweeter inverted.',
  bw3: 'A Butterworth 3rd-order pair sums flat in either polarity; which is better depends on the off-axis lobing.',
  lr4: 'A Linkwitz-Riley 4th-order pair sums flat with both drivers in the same polarity.',
  bw4: 'A Butterworth 4th-order pair sums with a dip at the crossover in the same polarity.',
  lr8: 'A Linkwitz-Riley 8th-order pair sums flat with both drivers in the same polarity.',
};

export const TARGET_TYPES = {
  lowpass: 'Low-pass',
  highpass: 'High-pass',
  bandpass: 'Band-pass (mid-range)',
};

function denominator(factors, s) {
  let d = real(1);
  for (const [a0, a1, a2] of factors) {
    const s2 = complexMul(s, s);
    const factor = complexAdd(complexAdd(real(a0), complexMul(real(a1), s)), complexMul(real(a2), s2));
    d = complexMul(d, factor);
  }
  return d;
}

function lowPassAt(alignment, fHz, fcHz) {
  const s = [0, fHz / fcHz];
  return complexDiv(real(1), denominator(ALIGNMENTS[alignment].factors, s));
}

function highPassAt(alignment, fHz, fcHz) {
  // s -> 1/s: 1/(j f/fc) = -j fc/f
  const s = [0, -fcHz / fHz];
  return complexDiv(real(1), denominator(ALIGNMENTS[alignment].factors, s));
}

/**
 * A target's complex response at each frequency, including its level.
 *
 * @param {number[]|Float64Array} frequenciesHz
 * @param {{type: 'lowpass'|'highpass'|'bandpass', alignment: string, frequencyHz: number,
 *   highFrequencyHz?: number, highAlignment?: string, levelDb: number}} target
 *   For band-pass, frequencyHz/alignment are the lower (high-pass) corner and
 *   highFrequencyHz/highAlignment the upper (low-pass) one.
 * @returns {[number, number][]}
 */
export function targetResponse(frequenciesHz, target) {
  const { type, alignment, frequencyHz, levelDb = 0 } = target;
  if (!ALIGNMENTS[alignment]) throw new Error(`Unknown target alignment: ${alignment}`);
  const gain = fromPolarDb(levelDb, 0);
  return Array.from(frequenciesHz, (f) => {
    let h;
    if (type === 'lowpass') h = lowPassAt(alignment, f, frequencyHz);
    else if (type === 'highpass') h = highPassAt(alignment, f, frequencyHz);
    else if (type === 'bandpass') {
      const upperAlignment = target.highAlignment || alignment;
      if (!ALIGNMENTS[upperAlignment]) throw new Error(`Unknown target alignment: ${upperAlignment}`);
      h = complexMul(highPassAt(alignment, f, frequencyHz), lowPassAt(upperAlignment, f, target.highFrequencyHz));
    } else throw new Error(`Unknown target type: ${type}`);
    return complexMul(h, gain);
  });
}

export const toDb = (response) => Array.from(response, (c) => 20 * Math.log10(complexMagnitude(c)));

/**
 * The frequency range a driver's fit to its target is judged over: the
 * target's corner frequencies and two octaves either side, kept to the
 * part of the band where the target is no more than `floorDb` below its
 * own level (below that, a few dB either way doesn't change the sum).
 */
export function fitMask(frequenciesHz, target, targetDb, floorDb = 24) {
  const corners = target.type === 'bandpass' ? [target.frequencyHz, target.highFrequencyHz] : [target.frequencyHz];
  return Array.from(frequenciesHz, (f, i) => {
    const nearCorner = corners.some((fc) => f >= fc / 4 && f <= fc * 4);
    return nearCorner && targetDb[i] >= target.levelDb - floorDb;
  });
}

/**
 * How closely a driver's response (dB) follows its target (dB) over the
 * mask: RMS and largest deviation in dB, and where the largest one is.
 * Returns null if the mask is empty or the driver has no data there.
 */
export function deviationFromTarget(frequenciesHz, driverDb, targetDb, mask) {
  let sumSquares = 0;
  let count = 0;
  let maxAbs = 0;
  let maxAtHz = null;
  let maxSigned = 0;
  for (let i = 0; i < frequenciesHz.length; i++) {
    if (!mask[i] || !Number.isFinite(driverDb[i])) continue;
    const diff = driverDb[i] - targetDb[i];
    sumSquares += diff * diff;
    count++;
    if (Math.abs(diff) > maxAbs) {
      maxAbs = Math.abs(diff);
      maxSigned = diff;
      maxAtHz = frequenciesHz[i];
    }
  }
  if (count === 0) return null;
  return { rmsDb: Math.sqrt(sumSquares / count), maxDb: maxSigned, maxAtHz, points: count };
}

/**
 * A level for the target that lines it up with the driver: the median of
 * the driver's response minus the unity-level target shape, over the
 * target's passband (where the shape is within 3 dB of its level). Median
 * rather than mean so a single peak or dip in the driver doesn't drag it.
 * Returns null if the driver has no data in the passband.
 */
export function fitTargetLevel(frequenciesHz, driverDb, target) {
  const shapeDb = toDb(targetResponse(frequenciesHz, { ...target, levelDb: 0 }));
  const offsets = [];
  for (let i = 0; i < frequenciesHz.length; i++) {
    if (shapeDb[i] < -3 || !Number.isFinite(driverDb[i])) continue;
    offsets.push(driverDb[i] - shapeDb[i]);
  }
  if (offsets.length === 0) return null;
  offsets.sort((a, b) => a - b);
  const mid = offsets.length >> 1;
  return offsets.length % 2 ? offsets[mid] : (offsets[mid - 1] + offsets[mid]) / 2;
}
