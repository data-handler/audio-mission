import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultDiffractionProject,
  driverDiffraction,
  driverModelParams,
  migrateDiffractionProject,
} from '../src/diffraction-project.js';
import { baffleDiffractionResponse, logSpace } from '../src/diffraction.js';

const v1 = {
  schemaVersion: 1,
  kind: 'diffraction',
  name: 'Old design',
  baffleWidthMm: 250,
  baffleHeightMm: 400,
  driverOffsetXMm: 90,
  driverOffsetYMm: 140,
  driverDiameterMm: 100,
  listenDistanceMm: 1500,
  listenAngleHDeg: 20,
  listenAngleVDeg: 0,
  reference: 'half-space',
  baffleShape: 'rectangle',
  cornerRadiusMm: 0,
  edgeProfile: 'roundover',
  edgeProfileSizeMm: 15,
};

test('a v1 project becomes a one-driver v2 project with the axis on that driver', () => {
  const p = migrateDiffractionProject(structuredClone(v1));
  assert.equal(p.schemaVersion, 2);
  assert.equal(p.drivers.length, 1);
  assert.deepEqual(
    { x: p.drivers[0].offsetXMm, y: p.drivers[0].offsetYMm, d: p.drivers[0].diameterMm },
    { x: 90, y: 140, d: 100 }
  );
  assert.equal(p.listenAxisXMm, 90);
  assert.equal(p.listenAxisYMm, 140);
  assert.equal(p.name, 'Old design');
  assert.equal(p.driverOffsetXMm, undefined, 'old top-level driver fields are dropped');
});

test('a migrated v1 project gives exactly the curves v1 did', () => {
  const freqs = logSpace(20, 20000, 100);
  const before = baffleDiffractionResponse(freqs, {
    baffleWidthM: 0.25,
    baffleHeightM: 0.4,
    driverOffsetXM: 0.09,
    driverOffsetYM: 0.14,
    driverDiameterM: 0.1,
    listenDistanceM: 1.5,
    horizontalAngleDeg: 20,
    edgeProfile: 'roundover',
    edgeProfileSizeM: 0.015,
  });
  const after = baffleDiffractionResponse(freqs, driverModelParams(migrateDiffractionProject(structuredClone(v1)), 0));
  for (let i = 0; i < freqs.length; i++) {
    assert.ok(Math.abs(before.gainDb[i] - after.gainDb[i]) < 1e-12);
    assert.ok(Math.abs(before.phaseDeg[i] - after.phaseDeg[i]) < 1e-12);
  }
});

test('a v1 project with fields missing still uses v1 defaults', () => {
  const p = migrateDiffractionProject({ kind: 'diffraction' });
  assert.equal(p.drivers[0].offsetXMm, 150);
  assert.equal(p.baffleWidthMm, 300);
});

test('a v2 project round-trips unchanged, and bad selections are clamped', () => {
  const d = defaultDiffractionProject();
  assert.deepEqual(migrateDiffractionProject(structuredClone(d)), d);
  assert.equal(migrateDiffractionProject({ ...d, selectedDriver: 7 }).selectedDriver, 1);
  assert.equal(migrateDiffractionProject({ ...d, drivers: [] }).drivers.length, 1);
});

test('each driver of a design is modelled from the shared listening axis', () => {
  const d = defaultDiffractionProject();
  const tweeter = driverModelParams(d, 0);
  const woofer = driverModelParams(d, 1);
  assert.equal(tweeter.listenerAxisYM, woofer.listenerAxisYM);
  assert.notEqual(tweeter.driverOffsetYM, woofer.driverOffsetYM);
  assert.throws(() => driverModelParams(d, 5), /no driver 6/);
});

test('driverDiffraction is always relative to an infinite baffle and follows the angle', () => {
  const d = { ...defaultDiffractionProject(), reference: 'full-space' };
  const [low] = driverDiffraction(d, 1, [5]).gainDb;
  assert.ok(Math.abs(low + 6.02) < 0.05, `expected ~-6.02 dB, got ${low}`);
  const freqs = logSpace(500, 5000, 50);
  const onAxis = driverDiffraction(d, 1, freqs, 0).gainDb;
  const offAxis = driverDiffraction(d, 1, freqs, 40).gainDb;
  assert.ok(onAxis.some((v, i) => Math.abs(v - offAxis[i]) > 0.3));
});
