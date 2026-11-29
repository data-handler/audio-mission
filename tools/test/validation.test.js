import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCurves } from '../src/validation.js';
import { logSpace } from '../src/diffraction.js';

const freqs = Array.from(logSpace(20, 20000, 300));
const curve = freqs.map((f) => -6 + 6 / (1 + (300 / f) ** 2) + Math.sin(f / 500));

test('identical curves compare as zero difference', () => {
  const r = compareCurves({ frequenciesHz: freqs, magnitudeDb: curve }, { frequenciesHz: freqs, magnitudeDb: curve, phaseDeg: freqs.map(() => 0) });
  assert.equal(r.offsetDb, 0);
  for (const band of r.bands) assert.ok(band.maxAbsDb < 1e-9);
  assert.equal(r.referenceNote, null);
});

test('a +6.02 dB reference offset is removed and flagged', () => {
  const ref = { frequenciesHz: freqs, magnitudeDb: curve.map((v) => v + 6.02), phaseDeg: freqs.map(() => 0) };
  const r = compareCurves({ frequenciesHz: freqs, magnitudeDb: curve }, ref);
  assert.ok(Math.abs(r.offsetDb + 6.02) < 1e-9);
  assert.match(r.referenceNote, /other reference/);
  for (const band of r.bands) assert.ok(band.maxAbsDb < 1e-9);
});

test('differences land in the right band, on a different reference grid', () => {
  const refFreqs = Array.from(logSpace(10, 30000, 1000));
  const shape = (f) => -6 + 6 / (1 + (300 / f) ** 2) + Math.sin(f / 500);
  // Reference has an extra 2 dB bump only between 2 and 3 kHz.
  const ref = { frequenciesHz: refFreqs, magnitudeDb: refFreqs.map((f) => shape(f) + (f > 2000 && f < 3000 ? 2 : 0)), phaseDeg: refFreqs.map(() => 0) };
  const r = compareCurves({ frequenciesHz: freqs, magnitudeDb: curve }, ref);
  const byLabel = Object.fromEntries(r.bands.map((b) => [b.label, b]));
  assert.ok(byLabel['200 Hz–1 kHz'].maxAbsDb < 0.01);
  assert.ok(Math.abs(byLabel['1 kHz–5 kHz'].maxAbsDb - 2) < 0.1);
});

test('only the shared frequency range is compared', () => {
  const ref = { frequenciesHz: [100, 1000], magnitudeDb: [0, 0], phaseDeg: [0, 0] };
  const r = compareCurves({ frequenciesHz: freqs, magnitudeDb: freqs.map(() => 0) }, ref);
  assert.ok(r.frequenciesHz[0] >= 100 && r.frequenciesHz.at(-1) <= 1000);
  assert.equal(r.bands[3].points, 0);
  assert.throws(() => compareCurves({ frequenciesHz: [1, 2], magnitudeDb: [0, 0] }, ref), /no frequency range in common/);
});
