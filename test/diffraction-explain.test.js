import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFrequency, edgeContributions, fieldMapDb } from '../src/diffraction-explain.js';
import { baffleDiffractionResponse } from '../src/diffraction.js';

const base = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.09, driverOffsetYM: 0.14, driverDiameterM: 0.1 };
const circle = { baffleShape: 'ellipse', baffleWidthM: 0.3, baffleHeightM: 0.3, driverOffsetXM: 0.15, driverOffsetYM: 0.15 };

test('edge contributions add up exactly to the response', () => {
  for (const extra of [{}, { horizontalAngleDeg: 30, listenerAxisXM: 0.12, listenerAxisYM: 0.1 }, { edgeProfile: 'roundover', edgeProfileSizeM: 0.02 }]) {
    const params = { ...base, ...extra };
    for (const f of [150, 900, 3000]) {
      const c = edgeContributions(params, f);
      const exact = baffleDiffractionResponse([f], { ...params, binned: false });
      assert.ok(Math.abs(c.gainDb - exact.gainDb[0]) < 1e-9, `${JSON.stringify(extra)} ${f} Hz`);
      assert.ok(Math.abs(c.phaseDeg - exact.phaseDeg[0]) < 1e-9);
    }
  }
});

test('a centred source on a circle: every arc contributes the same', () => {
  const c = edgeContributions(circle, 1000);
  const first = c.arcs[0].re / c.arcs[0].weight;
  for (const arc of c.arcs) assert.ok(Math.abs(arc.re / arc.weight - first) < 1e-9);
});

test('the field map agrees with the response at the same positions', () => {
  // Point source, listener on the horizontal plane through the driver.
  const params = { ...base, driverDiameterM: 0, arcCount: 240 };
  const map = fieldMapDb(params, 1200, { xMinM: -0.5, xMaxM: 1, zMinM: 0.5, zMaxM: 2, nx: 7, nz: 4 });
  for (const [ix, iz] of [[0, 0], [3, 2], [6, 3]]) {
    const dx = map.xs[ix] - base.driverOffsetXM;
    const z = map.zs[iz];
    const r = Math.hypot(dx, z);
    const angle = (Math.atan2(dx, z) * 180) / Math.PI;
    const expected = baffleDiffractionResponse([1200], { ...params, listenDistanceM: r, horizontalAngleDeg: angle, binned: false }).gainDb[0];
    assert.ok(Math.abs(map.db[iz * map.xs.length + ix] - expected) < 1e-9, `(${ix}, ${iz})`);
  }
});

test('descriptions: baffle step low down, peaks and dips for a circle', () => {
  // Centred point source on a 0.15 m-radius circle at 2 m: edge path excess
  // delta = a + sqrt(a^2 + r^2) - r; peak where k delta = pi, dip at 2 pi.
  const params = { ...circle, listenDistanceM: 2 };
  const delta = 0.15 + Math.hypot(0.15, 2) - 2;
  const fPeak = 343 / (2 * delta);
  const describe = (f) => describeFrequency(f, edgeContributions(params, f));
  assert.equal(describe(60).kind, 'step');
  const peak = describe(fPeak);
  assert.equal(peak.kind, 'peak');
  assert.ok(Math.abs(peak.extraPathMm - delta * 1000) < 0.01);
  assert.match(peak.text, /peak of 3\.5 dB/);
  assert.equal(describe(2 * fPeak).kind, 'dip');
});
