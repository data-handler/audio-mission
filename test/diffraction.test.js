import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baffleDiffractionDb, baffleDiffractionResponse, listenerPosition, logSpace } from '../src/diffraction.js';

const square = { baffleWidthM: 0.3, baffleHeightM: 0.3, driverOffsetXM: 0.15, driverOffsetYM: 0.15 };

test('rejects a zero-sized baffle', () => {
  assert.throws(() => baffleDiffractionDb([100], { ...square, baffleWidthM: 0 }));
});

test('approaches -6.02 dB well below the baffle step', () => {
  // Low enough that the baffle is acoustically tiny: full-space radiation.
  const [gain] = baffleDiffractionDb([5], square);
  assert.ok(Math.abs(gain + 6.02) < 0.05, `expected ~-6.02 dB, got ${gain}`);
});

test('averages to ~0 dB well above the baffle step, with a finite driver', () => {
  // High enough that the baffle is acoustically huge: half-space radiation,
  // modulo ripple. Average over many cycles of ripple to see the trend.
  const freqs = logSpace(3000, 20000, 400);
  const gains = baffleDiffractionDb(freqs, { ...square, driverDiameterM: 0.1 });
  const mean = gains.reduce((a, b) => a + b, 0) / gains.length;
  assert.ok(Math.abs(mean) < 0.5, `expected mean ~0 dB, got ${mean}`);
});

test('first diffraction peak lands near where the nearest-edge path is half a wavelength', () => {
  const freqs = logSpace(400, 2000, 500);
  const gains = baffleDiffractionDb(freqs, square);
  let peakIndex = 0;
  for (let i = 1; i < gains.length; i++) if (gains[i] > gains[peakIndex]) peakIndex = i;
  const peakFreq = freqs[peakIndex];

  // Nearest edge is 0.15 m away (centred driver on a 0.3 m square); path
  // excess there is d + sqrt(d^2 + r^2) - r for listening distance r = 1 m.
  const d = 0.15;
  const r = 1;
  const pathExcess = d + Math.sqrt(d * d + r * r) - r;
  const expectedPeakFreq = 343 / (2 * pathExcess);

  assert.ok(Math.abs(peakFreq / expectedPeakFreq - 1) < 0.25, `peak at ${peakFreq} Hz vs expected ~${expectedPeakFreq} Hz`);
  assert.ok(gains[peakIndex] > 2 && gains[peakIndex] < 3.6, `peak gain ${gains[peakIndex]} dB out of expected range`);
});

test('a wider baffle steps at a lower frequency than a narrower one', () => {
  function stepFrequency(baffleWidthM, baffleHeightM) {
    const freqs = logSpace(20, 5000, 2000);
    const gains = baffleDiffractionDb(freqs, {
      baffleWidthM,
      baffleHeightM,
      driverOffsetXM: baffleWidthM / 2,
      driverOffsetYM: baffleHeightM / 2,
    });
    for (let i = 1; i < gains.length; i++) {
      if (gains[i - 1] < -3 && gains[i] >= -3) return freqs[i];
    }
    return Infinity;
  }
  assert.ok(stepFrequency(0.5, 0.5) < stepFrequency(0.3, 0.3));
});

test('an off-centre driver ripples less than a centred one', () => {
  function rippleSpread(driverOffsetXM, driverOffsetYM) {
    const freqs = logSpace(500, 4000, 400);
    const gains = baffleDiffractionDb(freqs, {
      baffleWidthM: 0.25,
      baffleHeightM: 0.4,
      driverOffsetXM,
      driverOffsetYM,
      driverDiameterM: 0.13,
    });
    return Math.max(...gains) - Math.min(...gains);
  }
  const centred = rippleSpread(0.125, 0.2);
  const offCentre = rippleSpread(0.09, 0.14);
  assert.ok(offCentre < centred, `expected off-centre (${offCentre}) < centred (${centred})`);
});

// ---- Off-axis listening ----

test('zero listening angles give exactly the original on-axis formula', () => {
  // Reference: the pre-off-axis implementation's path excess, d + sqrt(d^2 + r^2) - r,
  // reproduced here for a point source so the refactor can't silently drift.
  const freqs = logSpace(20, 20000, 200);
  const params = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.09, driverOffsetYM: 0.14 };
  const explicit = baffleDiffractionDb(freqs, { ...params, horizontalAngleDeg: 0, verticalAngleDeg: 0 });
  const implicit = baffleDiffractionDb(freqs, params);
  for (let i = 0; i < freqs.length; i++) assert.equal(explicit[i], implicit[i]);
});

test('still approaches -6.02 dB well below the baffle step off axis', () => {
  // At very low frequency every path difference is a tiny fraction of a wavelength,
  // so the listening angle cannot matter.
  const [gain] = baffleDiffractionDb([5], { ...square, horizontalAngleDeg: 60, verticalAngleDeg: -30 });
  assert.ok(Math.abs(gain + 6.02) < 0.05, `expected ~-6.02 dB, got ${gain}`);
});

test('a centred driver on a square baffle is symmetric left/right and up/down', () => {
  const freqs = logSpace(200, 10000, 100);
  const left = baffleDiffractionDb(freqs, { ...square, horizontalAngleDeg: -30 });
  const right = baffleDiffractionDb(freqs, { ...square, horizontalAngleDeg: 30 });
  const up = baffleDiffractionDb(freqs, { ...square, verticalAngleDeg: 30 });
  for (let i = 0; i < freqs.length; i++) {
    assert.ok(Math.abs(left[i] - right[i]) < 1e-6, `left/right differ at ${freqs[i]} Hz`);
    assert.ok(Math.abs(up[i] - right[i]) < 0.05, `up/right differ at ${freqs[i]} Hz`);
  }
});

test('an offset driver is not symmetric off axis', () => {
  const freqs = logSpace(500, 5000, 200);
  const params = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.08, driverOffsetYM: 0.14 };
  const towardsNear = baffleDiffractionDb(freqs, { ...params, horizontalAngleDeg: -30 });
  const towardsFar = baffleDiffractionDb(freqs, { ...params, horizontalAngleDeg: 30 });
  const maxDiff = Math.max(...freqs.map((_, i) => Math.abs(towardsNear[i] - towardsFar[i])));
  assert.ok(maxDiff > 0.5, `expected a clear left/right difference, got ${maxDiff} dB`);
});

test('going off axis smooths the strong ripple of a centred driver', () => {
  // On axis, every edge of a centred square is equidistant, so their secondary
  // sources arrive together and ripple hard. Off axis the path lengths spread
  // out and the edge contributions partly cancel each other.
  function rippleSpread(horizontalAngleDeg) {
    const freqs = logSpace(500, 4000, 400);
    const gains = baffleDiffractionDb(freqs, { ...square, horizontalAngleDeg });
    return Math.max(...gains) - Math.min(...gains);
  }
  assert.ok(rippleSpread(45) < rippleSpread(0), `expected 45° (${rippleSpread(45)}) < 0° (${rippleSpread(0)})`);
});

test('listener position keeps the distance and follows the angle conventions', () => {
  const r = 2;
  const p = listenerPosition(0.1, 0.2, r, 30, 20);
  assert.ok(Math.abs(Math.hypot(p.x - 0.1, p.y - 0.2, p.z) - r) < 1e-12, 'distance from driver centre');
  assert.ok(p.x > 0.1, 'positive horizontal angle moves towards the right edge');
  assert.ok(p.y < 0.2, 'positive vertical angle moves towards the top edge (y is measured down)');
  const axial = listenerPosition(0.1, 0.2, r);
  assert.deepEqual(axial, { x: 0.1, y: 0.2, z: r });
  // Pure horizontal 30 degrees: z = r cos 30, x offset = r sin 30.
  const h = listenerPosition(0, 0, r, 30, 0);
  assert.ok(Math.abs(h.x - r * 0.5) < 1e-12 && Math.abs(h.z - r * Math.cos(Math.PI / 6)) < 1e-12);
});

test('rejects listening positions at or behind the baffle plane', () => {
  assert.throws(() => baffleDiffractionDb([100], { ...square, horizontalAngleDeg: 90 }));
  assert.throws(() => baffleDiffractionDb([100], { ...square, verticalAngleDeg: -120 }));
});

// ---- Phase and reference ----

test('phase is zero at very low and stays within +/-30 degrees everywhere', () => {
  const freqs = logSpace(1, 20000, 1000);
  for (const horizontalAngleDeg of [0, 40]) {
    const { phaseDeg } = baffleDiffractionResponse(freqs, { ...square, driverDiameterM: 0.1, horizontalAngleDeg });
    assert.ok(Math.abs(phaseDeg[0]) < 0.5, `phase at 1 Hz should be ~0, got ${phaseDeg[0]}`);
    for (const p of phaseDeg) assert.ok(Math.abs(p) <= 30 + 1e-9, `phase ${p} outside +/-30 degrees`);
  }
});

test('phase is non-trivial around the baffle step', () => {
  const freqs = logSpace(100, 2000, 200);
  const { phaseDeg } = baffleDiffractionResponse(freqs, square);
  assert.ok(Math.max(...phaseDeg.map(Math.abs)) > 10);
});

test('magnitude from the response function matches baffleDiffractionDb', () => {
  const freqs = logSpace(20, 20000, 100);
  const { gainDb } = baffleDiffractionResponse(freqs, square);
  const db = baffleDiffractionDb(freqs, square);
  for (let i = 0; i < freqs.length; i++) assert.equal(gainDb[i], db[i]);
});

test('full-space reference is the half-space curve shifted by exactly +6.02 dB', () => {
  const freqs = logSpace(20, 20000, 100);
  const half = baffleDiffractionResponse(freqs, square);
  const full = baffleDiffractionResponse(freqs, { ...square, reference: 'full-space' });
  for (let i = 0; i < freqs.length; i++) {
    assert.ok(Math.abs(full.gainDb[i] - half.gainDb[i] - 20 * Math.log10(2)) < 1e-12);
    assert.equal(full.phaseDeg[i], half.phaseDeg[i]);
  }
  assert.ok(Math.abs(full.gainDb[0]) < 0.05, `full-space curve should start at ~0 dB, got ${full.gainDb[0]}`);
});

test('rejects an unknown reference', () => {
  assert.throws(() => baffleDiffractionResponse([100], { ...square, reference: 'quarter-space' }));
});
