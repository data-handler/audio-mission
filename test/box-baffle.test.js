import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baffleStepDb, baffleStepMidpointHz, combineDb, simpleBaffleDesign } from '../src/box-baffle.js';
import { logSpace } from '../src/diffraction.js';
import { sealedBoxResponseDb } from '../src/sealed-box.js';

const freqs = logSpace(10, 5000, 800);

test('simple baffle: driver centred left to right, cone sized from Sd', () => {
  const d = simpleBaffleDesign({ widthMm: 220, heightMm: 380, driverFromTopMm: 250, sdCm2: 133 });
  assert.equal(d.drivers.length, 1);
  assert.equal(d.drivers[0].offsetXMm, 110);
  assert.equal(d.drivers[0].offsetYMm, 250);
  assert.ok(Math.abs(d.drivers[0].diameterMm - 130.1) < 0.1, `diameter ${d.drivers[0].diameterMm}`);
  assert.equal(d.listenAxisXMm, 110);
});

test('baffle step: -6.02 dB in the deep bass, about 0 dB well above it', () => {
  const d = simpleBaffleDesign({ widthMm: 220, heightMm: 380, driverFromTopMm: 190, sdCm2: 133 });
  const db = baffleStepDb(d, 0, freqs);
  assert.ok(Math.abs(db[0] + 6.02) < 0.05);
  const high = db.filter((_, i) => freqs[i] > 2500);
  const mean = high.reduce((a, b) => a + b, 0) / high.length;
  assert.ok(Math.abs(mean) < 0.75, `mean above 2.5 kHz ${mean}`);
});

test('combining adds the baffle step to the box response', () => {
  const box = sealedBoxResponseDb(freqs, { fsHz: 30, qts: 0.35, vasL: 60, vbL: 20 });
  const d = simpleBaffleDesign({ widthMm: 220, heightMm: 380, driverFromTopMm: 190, sdCm2: 133 });
  const step = baffleStepDb(d, 0, freqs);
  const both = combineDb(box, step);
  for (let i = 0; i < freqs.length; i += 50) assert.ok(Math.abs(both[i] - box[i] - step[i]) < 1e-12);
});

test('midpoint: interpolated -3 dB crossing, or null', () => {
  assert.equal(baffleStepMidpointHz([100, 1000], [-6, -4]), null);
  const f = baffleStepMidpointHz([100, 1000], [-5, -1]);
  // halfway in dB is halfway in log frequency: sqrt(100 * 1000)
  assert.ok(Math.abs(f - Math.sqrt(100 * 1000)) < 1e-9);
});

test('midpoint matches the closed form for a centred point source on a circle', () => {
  // |1 - 0.5 exp(-j k D)|^2 = 0.5 when cos(kD) = 0.75, with D the path
  // excess to the (equidistant) edge. Checks the readout against the model's
  // own exact case rather than a rule of thumb.
  const a = 0.15;
  const r = 2;
  const delta = a + Math.hypot(a, r) - r;
  const expected = (Math.acos(0.75) * 343) / (2 * Math.PI * delta);
  const design = { ...simpleBaffleDesign({ widthMm: 300, heightMm: 300, driverFromTopMm: 150, sdCm2: 0 }), baffleShape: 'ellipse' };
  const got = baffleStepMidpointHz(logSpace(50, 2000, 4000), baffleStepDb(design, 0, logSpace(50, 2000, 4000)));
  assert.ok(Math.abs(got / expected - 1) < 0.005, `${got} vs ${expected} Hz`);
});

test('a wider baffle steps lower', () => {
  const mid = (w) => baffleStepMidpointHz(freqs, baffleStepDb(simpleBaffleDesign({ widthMm: w, heightMm: 400, driverFromTopMm: 200, sdCm2: 133 }), 0, freqs));
  assert.ok(mid(350) < mid(200));
});
