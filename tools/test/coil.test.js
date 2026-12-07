import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  awgDiameterMm,
  dcrAtC,
  designCoil,
  nearestGauges,
  overallDiameterMm,
  solveForDcr,
  wheelerInductanceH,
  winding,
  WIRE_SIZES,
} from '../src/coil.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test("Wheeler's formula reproduces its own worked case in inches", () => {
  // a = b = c = 1 in, N = 100: 0.8 * 1 * 10000 / (6 + 9 + 10) = 320 uH.
  close(wheelerInductanceH({ meanRadiusMm: 25.4, lengthMm: 25.4, depthMm: 25.4, turns: 100 }), 320e-6, 1e-12);
  // L goes as N^2.
  const one = wheelerInductanceH({ meanRadiusMm: 10, lengthMm: 15, depthMm: 5, turns: 50 });
  const two = wheelerInductanceH({ meanRadiusMm: 10, lengthMm: 15, depthMm: 5, turns: 100 });
  close(two / one, 4, 1e-12);
});

test('DCR per metre matches copper wire tables at 20 C', () => {
  // Published values for annealed copper: 0.5 mm 0.0878 ohm/m, 1.0 mm 0.02195 ohm/m.
  for (const [bareMm, ohmPerM] of [
    [0.5, 0.0878],
    [1.0, 0.02195],
  ]) {
    const w = winding({ turns: 10, bareMm, overallMm: bareMm + 0.05, coreDiameterMm: 20, windingLengthMm: 30 });
    close(w.dcrOhm / w.wireLengthM, ohmPerM, ohmPerM * 0.002, `${bareMm} mm`);
  }
});

test('copper weight is density times volume', () => {
  // 1 m of 1 mm wire: pi/4 mm^2 * 1000 mm = 785.4 mm^3 -> 6.98 g at 8.89 g/cm^3.
  const w = winding({ turns: 1, bareMm: 1, overallMm: 1.06, coreDiameterMm: 1000 / Math.PI - 1.06, windingLengthMm: 5 });
  close(w.wireLengthM, 1, 1e-9);
  close(w.copperG, 6.982, 0.001);
});

test('layers and outer diameter follow from the winding length and overall wire diameter', () => {
  // 20 mm winding length, 1 mm overall: 20 turns per layer; 50 turns -> 3 layers.
  const w = winding({ turns: 50, bareMm: 0.95, overallMm: 1, coreDiameterMm: 20, windingLengthMm: 20.5 });
  assert.equal(w.turnsPerLayer, 20);
  assert.equal(w.layers, 3);
  close(w.outerDiameterMm, 26, 1e-9);
  // Wire length: 20 turns at r = 10.5, 20 at 11.5, 10 at 12.5 mm.
  close(w.wireLengthM, (2 * Math.PI * (20 * 10.5 + 20 * 11.5 + 10 * 12.5)) / 1000, 1e-9);
  // Exactly full layers don't add an empty one.
  assert.equal(winding({ turns: 40, bareMm: 0.95, overallMm: 1, coreDiameterMm: 20, windingLengthMm: 20.5 }).layers, 2);
});

test('enamel allowance: table sizes exact, in-between sizes interpolated, grade 2 thicker', () => {
  for (const w of WIRE_SIZES) {
    assert.equal(overallDiameterMm(w.bareMm, 1), w.grade1Mm);
    assert.equal(overallDiameterMm(w.bareMm, 2), w.grade2Mm);
    assert.ok(w.grade2Mm > w.grade1Mm && w.grade1Mm > w.bareMm);
  }
  const mid = overallDiameterMm(0.33, 2);
  assert.ok(mid > 0.33 + 0.351 - 0.3 - 1e-9 && mid < 0.33 + 0.367 - 0.315 + 0.02);
});

test('designCoil lands on the whole number of turns nearest the target', () => {
  const p = { inductanceH: 1e-3, bareMm: 0.8, overallMm: 0.884, coreDiameterMm: 25, windingLengthMm: 25 };
  const c = designCoil(p);
  const geometry = { bareMm: p.bareMm, overallMm: p.overallMm, coreDiameterMm: p.coreDiameterMm, windingLengthMm: p.windingLengthMm };
  const err = (n) => Math.abs(winding({ ...geometry, turns: n }).inductanceH - p.inductanceH);
  assert.ok(Number.isInteger(c.turns));
  assert.ok(err(c.turns) <= err(c.turns - 1) && err(c.turns) <= err(c.turns + 1));
  close(c.inductanceH, 1e-3, 1e-3 * 0.01);
});

test('thicker wire lowers the DCR for the same inductance on the same bobbin', () => {
  // (A bigger bobbin doesn't always: fewer turns, but each one is longer.)
  const base = { inductanceH: 0.5e-3, coreDiameterMm: 20, windingLengthMm: 20 };
  const thin = designCoil({ ...base, bareMm: 0.5, overallMm: 0.566 });
  const thick = designCoil({ ...base, bareMm: 0.8, overallMm: 0.884 });
  assert.ok(thick.dcrOhm < thin.dcrOhm);
});

test('Celestion SL6S tweeter shunt coil: 0.25 mH at 1.7 ohm needs about 0.3-0.35 mm wire', () => {
  for (const [core, len] of [
    [16, 16],
    [20, 20],
  ]) {
    const s = solveForDcr({ inductanceH: 0.25e-3, dcrOhm: 1.7, coreDiameterMm: core, windingLengthMm: len });
    assert.ok(s.exact, `${core} x ${len}: solved`);
    assert.ok(s.exact.bareMm >= 0.3 && s.exact.bareMm <= 0.35, `${core} x ${len}: ${s.exact.bareMm} mm`);
    close(s.exact.dcrOhm, 1.7, 1.7 * 0.02);
    close(s.exact.inductanceH, 0.25e-3, 0.25e-3 * 0.01);
    // Standard sizes either side of the target.
    assert.ok(s.thinner.dcrOhm >= 1.7 && s.thicker.dcrOhm < 1.7);
    assert.ok(s.thinner.bareMm < s.thicker.bareMm);
  }
});

test('an unreachable DCR target says which way it is out of reach', () => {
  // Tiny bobbin, very low DCR: even the thickest wire that fits is too resistive.
  const low = solveForDcr({ inductanceH: 2e-3, dcrOhm: 0.01, coreDiameterMm: 12, windingLengthMm: 12 });
  assert.equal(low.exact, null);
  assert.ok(low.tooThin && !low.tooThick);
  // Huge DCR: even the thinnest wire is below it.
  const high = solveForDcr({ inductanceH: 0.1e-3, dcrOhm: 500, coreDiameterMm: 20, windingLengthMm: 20 });
  assert.equal(high.exact, null);
  assert.ok(high.tooThick && !high.tooThin);
});

test('gauge names and temperature correction', () => {
  close(awgDiameterMm(36), 0.127, 1e-12);
  close(awgDiameterMm(0), 8.252, 0.001);
  assert.deepEqual([nearestGauges(0.315).swg, nearestGauges(1.0).awg], [30, 18]);
  close(dcrAtC(1, 30), 1.0393, 1e-9);
});
