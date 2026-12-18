import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALIGNMENTS,
  targetResponse,
  toDb,
  fitMask,
  deviationFromTarget,
  fitTargetLevel,
} from '../src/crossover-targets.js';
import { complexAdd, complexMagnitude, complexMul, real } from '../src/complex.js';
import { logSpace } from '../src/diffraction.js';

const FC = 2000;
const freqs = logSpace(20, 20000, 400);
const dbAt = (target, f) => toDb(targetResponse([f], target))[0];
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: got ${a}, expected ${b}`);

test('level at fc matches each alignment’s defining value', () => {
  const expected = { first: -3.0103, bw2: -3.0103, lr2: -6.0206, bw3: -3.0103, lr4: -6.0206, bw4: -3.0103, lr8: -6.0206 };
  for (const [alignment, db] of Object.entries(expected)) {
    for (const type of ['lowpass', 'highpass']) {
      near(dbAt({ type, alignment, frequencyHz: FC, levelDb: 0 }, FC), db, 1e-3, `${type} ${alignment} at fc`);
    }
  }
  // Bessel (Q = 1/sqrt(3), w0 = fc): |H(fc)| = Q, i.e. -4.77 dB
  near(dbAt({ type: 'lowpass', alignment: 'bessel2', frequencyHz: FC, levelDb: 0 }, FC), 20 * Math.log10(1 / Math.sqrt(3)), 1e-6, 'bessel2 at fc');
});

test('Butterworth magnitudes match 1/sqrt(1+(f/fc)^2n) across the band', () => {
  for (const [alignment, n] of [['first', 1], ['bw2', 2], ['bw3', 3], ['bw4', 4]]) {
    const lp = toDb(targetResponse(freqs, { type: 'lowpass', alignment, frequencyHz: FC, levelDb: 0 }));
    const hp = toDb(targetResponse(freqs, { type: 'highpass', alignment, frequencyHz: FC, levelDb: 0 }));
    freqs.forEach((f, i) => {
      near(lp[i], -10 * Math.log10(1 + (f / FC) ** (2 * n)), 1e-9, `LP ${alignment} at ${f}`);
      near(hp[i], -10 * Math.log10(1 + (FC / f) ** (2 * n)), 1e-9, `HP ${alignment} at ${f}`);
    });
  }
});

test('Linkwitz-Riley is the square of the half-order Butterworth', () => {
  for (const [lr, bw] of [['lr2', 'first'], ['lr4', 'bw2'], ['lr8', 'bw4']]) {
    const a = toDb(targetResponse(freqs, { type: 'lowpass', alignment: lr, frequencyHz: FC, levelDb: 0 }));
    const b = toDb(targetResponse(freqs, { type: 'lowpass', alignment: bw, frequencyHz: FC, levelDb: 0 }));
    a.forEach((v, i) => near(v, 2 * b[i], 1e-9, `${lr} at ${freqs[i]}`));
  }
});

test('textbook pairs sum flat with the right polarity', () => {
  const sumDb = (alignment, invertHigh) => {
    const lp = targetResponse(freqs, { type: 'lowpass', alignment, frequencyHz: FC, levelDb: 0 });
    const hp = targetResponse(freqs, { type: 'highpass', alignment, frequencyHz: FC, levelDb: 0 });
    return lp.map((c, i) => 20 * Math.log10(complexMagnitude(complexAdd(c, complexMul(hp[i], real(invertHigh ? -1 : 1))))));
  };
  const flat = (db, msg) => db.forEach((v, i) => near(v, 0, 1e-9, `${msg} at ${freqs[i]}`));
  flat(sumDb('first', false), '1st order, same polarity');
  flat(sumDb('lr2', true), 'LR2, tweeter inverted');
  flat(sumDb('lr4', false), 'LR4, same polarity');
  flat(sumDb('lr8', false), 'LR8, same polarity');
  flat(sumDb('bw3', false), 'BW3, same polarity');
  flat(sumDb('bw3', true), 'BW3, inverted');
  // and the wrong polarity notches LR2 and LR4 out at fc
  const idx = freqs.reduce((best, f, i) => (Math.abs(f - FC) < Math.abs(freqs[best] - FC) ? i : best), 0);
  assert.ok(sumDb('lr2', false)[idx] < -20, 'LR2 same polarity notches');
  assert.ok(sumDb('lr4', true)[idx] < -20, 'LR4 inverted notches');
});

test('slopes: 6n dB/octave well outside the passband', () => {
  const order = { first: 1, bw2: 2, lr2: 2, bw3: 3, lr4: 4, bw4: 4, lr8: 8 };
  for (const [alignment, n] of Object.entries(order)) {
    const a = dbAt({ type: 'lowpass', alignment, frequencyHz: 100, levelDb: 0 }, 16000);
    const b = dbAt({ type: 'lowpass', alignment, frequencyHz: 100, levelDb: 0 }, 32000);
    near(a - b, 6.0206 * n, 0.01, `${alignment} slope`);
  }
});

test('band-pass is the high-pass times the low-pass, flat mid-band, and level shifts everything', () => {
  const target = { type: 'bandpass', alignment: 'lr4', frequencyHz: 300, highAlignment: 'lr2', highFrequencyHz: 3000, levelDb: 87 };
  const bp = toDb(targetResponse(freqs, target));
  const hp = toDb(targetResponse(freqs, { type: 'highpass', alignment: 'lr4', frequencyHz: 300, levelDb: 0 }));
  const lp = toDb(targetResponse(freqs, { type: 'lowpass', alignment: 'lr2', frequencyHz: 3000, levelDb: 0 }));
  bp.forEach((v, i) => near(v, 87 + hp[i] + lp[i], 1e-9, `at ${freqs[i]}`));
  near(dbAt(target, Math.sqrt(300 * 3000)), 87, 1, 'mid-band');
});

test('unknown alignment or type is an error', () => {
  assert.throws(() => targetResponse([1000], { type: 'lowpass', alignment: 'nope', frequencyHz: FC }));
  assert.throws(() => targetResponse([1000], { type: 'sideways', alignment: 'bw2', frequencyHz: FC }));
});

test('every alignment has a label', () => {
  for (const a of Object.values(ALIGNMENTS)) assert.ok(a.label);
});

test('deviation is zero against itself and tracks a known offset and bump', () => {
  const target = { type: 'highpass', alignment: 'lr4', frequencyHz: FC, levelDb: 85 };
  const targetDb = toDb(targetResponse(freqs, target));
  const mask = fitMask(freqs, target, targetDb);
  assert.ok(mask.some(Boolean));
  // only near fc and only down to 24 dB below the level
  freqs.forEach((f, i) => {
    if (mask[i]) assert.ok(f >= FC / 4 && f <= FC * 4 && targetDb[i] >= 85 - 24);
  });

  assert.equal(deviationFromTarget(freqs, targetDb, targetDb, mask).rmsDb, 0);

  const shifted = targetDb.map((v) => v + 2);
  const dev = deviationFromTarget(freqs, shifted, targetDb, mask);
  near(dev.rmsDb, 2, 1e-9, 'rms of a flat 2 dB offset');
  near(dev.maxDb, 2, 1e-9, 'max of a flat 2 dB offset');

  const bumped = targetDb.map((v, i) => (Math.abs(freqs[i] - 3000) < 100 ? v + 5 : v));
  const bump = deviationFromTarget(freqs, bumped, targetDb, mask);
  near(bump.maxDb, 5, 1e-9, 'bump size');
  assert.ok(Math.abs(bump.maxAtHz - 3000) < 100);

  assert.equal(deviationFromTarget(freqs, targetDb, targetDb, mask.map(() => false)), null);
});

test('fitTargetLevel recovers the level a driver sits at, ignoring a narrow peak', () => {
  const target = { type: 'lowpass', alignment: 'bw2', frequencyHz: FC, levelDb: 0 };
  const driverDb = toDb(targetResponse(freqs, { ...target, levelDb: 88.5 })).map((v, i) => (Math.abs(freqs[i] - 500) < 30 ? v + 8 : v));
  near(fitTargetLevel(freqs, driverDb, target), 88.5, 1e-9, 'fitted level');
  assert.equal(fitTargetLevel(freqs, freqs.map(() => NaN), target), null);
});
