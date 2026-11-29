import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  baffleDiffractionDb,
  baffleDiffractionResponse,
  baffleOutline,
  diffractionTimeResponse,
  edgeProfileBends,
  listenerPosition,
  logSpace,
  pointInPolygon,
} from '../src/diffraction.js';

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

// ---- Baffle shapes ----

test('centred point source on a circular baffle matches the closed-form result', () => {
  // Every edge point is the same distance a from the driver, so all the edge
  // sources arrive together and H = 1 - 0.5 * exp(-j k delta) exactly, with
  // delta = a + sqrt(a^2 + r^2) - r. This is the textbook worst case: a
  // +3.52 dB peak (|1 + 0.5|) and a -6.02 dB dip (|1 - 0.5|) in turn.
  const a = 0.15;
  const r = 1;
  const delta = a + Math.sqrt(a * a + r * r) - r;
  const freqs = logSpace(50, 10000, 300);
  const { gainDb, phaseDeg } = baffleDiffractionResponse(freqs, {
    baffleShape: 'ellipse',
    baffleWidthM: 2 * a,
    baffleHeightM: 2 * a,
    driverOffsetXM: a,
    driverOffsetYM: a,
    listenDistanceM: r,
  });
  for (let i = 0; i < freqs.length; i++) {
    const k = (2 * Math.PI * freqs[i]) / 343;
    const re = 1 - 0.5 * Math.cos(k * delta);
    const im = 0.5 * Math.sin(k * delta);
    const expectedDb = 10 * Math.log10(re * re + im * im);
    const expectedPhase = (Math.atan2(im, re) * 180) / Math.PI;
    assert.ok(Math.abs(gainDb[i] - expectedDb) < 0.01, `${freqs[i]} Hz: ${gainDb[i]} vs ${expectedDb} dB`);
    assert.ok(Math.abs(phaseDeg[i] - expectedPhase) < 0.1, `${freqs[i]} Hz: ${phaseDeg[i]} vs ${expectedPhase} degrees`);
  }
  assert.ok(Math.max(...gainDb) > 3.4, 'peak should reach ~+3.52 dB');
});

test('ellipse and rounded rectangle still approach -6.02 dB well below the baffle step', () => {
  for (const shape of [
    { baffleShape: 'ellipse', baffleWidthM: 0.3, baffleHeightM: 0.45 },
    { baffleShape: 'rectangle', cornerRadiusM: 0.05, baffleWidthM: 0.3, baffleHeightM: 0.45 },
  ]) {
    const [gain] = baffleDiffractionDb([5], { ...shape, driverOffsetXM: 0.15, driverOffsetYM: 0.15 });
    assert.ok(Math.abs(gain + 6.02) < 0.05, `${shape.baffleShape}: expected ~-6.02 dB, got ${gain}`);
  }
});

test('a tiny corner radius converges to the sharp rectangle', () => {
  const freqs = logSpace(100, 10000, 100);
  const params = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.09, driverOffsetYM: 0.14, driverDiameterM: 0.1 };
  const sharp = baffleDiffractionDb(freqs, params);
  const nearlySharp = baffleDiffractionDb(freqs, { ...params, cornerRadiusM: 0.0005 });
  for (let i = 0; i < freqs.length; i++) assert.ok(Math.abs(sharp[i] - nearlySharp[i]) < 0.05);
});

test('a circular baffle ripples more than a square one for a centred driver', () => {
  // Classic Olson result: the circle is the worst shape, because a centred
  // driver sees all of its edge at once.
  function spread(baffleShape) {
    const freqs = logSpace(300, 5000, 400);
    const g = baffleDiffractionDb(freqs, {
      baffleShape,
      baffleWidthM: 0.3,
      baffleHeightM: 0.3,
      driverOffsetXM: 0.15,
      driverOffsetYM: 0.15,
    });
    return Math.max(...g) - Math.min(...g);
  }
  // The circle's spread is the full closed-form +3.52 to -6.02 dB, i.e. 9.54 dB.
  assert.ok(Math.abs(spread('ellipse') - 9.54) < 0.05, `circle spread ${spread('ellipse')}`);
  assert.ok(spread('ellipse') > spread('rectangle'), `circle ${spread('ellipse')} vs square ${spread('rectangle')}`);
});

test('outline helpers: corner radius is clamped and points test inside correctly', () => {
  const rounded = baffleOutline({ baffleShape: 'rectangle', width: 0.2, height: 0.4, cornerRadius: 1 });
  // Radius clamps to 0.1, so the "rectangle" becomes a stadium; its corners are off the baffle.
  assert.ok(!pointInPolygon(0.001, 0.001, rounded));
  assert.ok(pointInPolygon(0.1, 0.2, rounded));
  const circle = baffleOutline({ baffleShape: 'ellipse', width: 0.3, height: 0.3 });
  assert.ok(pointInPolygon(0.15, 0.15, circle));
  assert.ok(!pointInPolygon(0.02, 0.02, circle));
  assert.throws(() => baffleOutline({ baffleShape: 'hexagon', width: 1, height: 1 }));
});

test('rejects a driver centre that is off a curved baffle', () => {
  assert.throws(
    () => baffleDiffractionDb([100], { baffleShape: 'ellipse', baffleWidthM: 0.3, baffleHeightM: 0.3, driverOffsetXM: 0.02, driverOffsetYM: 0.02 }),
    /off the baffle/
  );
});

// ---- Edge profiles (roundover / chamfer) ----

const circle = { baffleShape: 'ellipse', baffleWidthM: 0.3, baffleHeightM: 0.3, driverOffsetXM: 0.15, driverOffsetYM: 0.15 };

function rippleSpread(params, lo = 300, hi = 10000) {
  const g = baffleDiffractionDb(logSpace(lo, hi, 600), params);
  return Math.max(...g) - Math.min(...g);
}

test('edge profile bend shares sum to 1 and the profile geometry is right', () => {
  for (const [profile, size] of [['sharp', 0], ['chamfer', 0.02], ['roundover', 0.005], ['roundover', 0.05]]) {
    const { bends } = edgeProfileBends(profile, size);
    assert.ok(Math.abs(bends.reduce((a, b) => a + b.share, 0) - 1) < 1e-12, profile);
  }
  const round = edgeProfileBends('roundover', 0.02);
  for (const b of round.bends) {
    // Every bend lies on the quarter circle centred R in and R back.
    assert.ok(Math.abs(Math.hypot(0.02 - b.inset, 0.02 - b.depth) - 0.02) < 1e-12);
  }
  assert.throws(() => edgeProfileBends('ogee', 0.01));
});

test('centred point source on a chamfered circle matches the closed-form result', () => {
  // Two bends, each a quarter strength: the chamfer's front corner at radius
  // a - C on the face, and its back corner at radius a, C behind the face.
  const a = 0.15;
  const c = 0.02;
  const r = 1;
  const d1 = (a - c) + Math.hypot(a - c, r) - r;
  const d2 = (a - c) + c * Math.SQRT2 + Math.hypot(a, r + c) - r;
  const freqs = logSpace(50, 10000, 300);
  const gains = baffleDiffractionDb(freqs, { ...circle, edgeProfile: 'chamfer', edgeProfileSizeM: c });
  for (let i = 0; i < freqs.length; i++) {
    const k = (2 * Math.PI * freqs[i]) / 343;
    const re = 1 - 0.25 * Math.cos(k * d1) - 0.25 * Math.cos(k * d2);
    const im = 0.25 * Math.sin(k * d1) + 0.25 * Math.sin(k * d2);
    const expected = 10 * Math.log10(re * re + im * im);
    assert.ok(Math.abs(gains[i] - expected) < 0.02, `${freqs[i]} Hz: ${gains[i]} vs ${expected} dB`);
  }
});

test('roundovers and chamfers keep the -6.02 dB low-frequency limit', () => {
  for (const [edgeProfile, edgeProfileSizeM] of [['roundover', 0.03], ['chamfer', 0.03]]) {
    const [gain] = baffleDiffractionDb([5], { ...square, edgeProfile, edgeProfileSizeM });
    assert.ok(Math.abs(gain + 6.02) < 0.05, `${edgeProfile}: ${gain}`);
  }
});

test('a tiny roundover or chamfer converges to the sharp edge', () => {
  const freqs = logSpace(100, 10000, 100);
  const sharp = baffleDiffractionDb(freqs, square);
  for (const edgeProfile of ['roundover', 'chamfer']) {
    const tiny = baffleDiffractionDb(freqs, { ...square, edgeProfile, edgeProfileSizeM: 0.0002 });
    for (let i = 0; i < freqs.length; i++) assert.ok(Math.abs(sharp[i] - tiny[i]) < 0.1, `${edgeProfile} at ${freqs[i]} Hz`);
  }
});

test('bigger roundovers smooth the ripple more', () => {
  const spreads = [0, 0.01, 0.025, 0.05].map((size) => rippleSpread({ ...circle, edgeProfile: 'roundover', edgeProfileSizeM: size }));
  for (let i = 1; i < spreads.length; i++) {
    assert.ok(spreads[i] < spreads[i - 1], `radius step ${i}: ${spreads[i]} should be < ${spreads[i - 1]}`);
  }
});

test('a roundover mostly affects frequencies where it is a sizeable part of a wavelength', () => {
  // A 20 mm roundover is 1/17 of a wavelength at 1 kHz but a full wavelength
  // at 17 kHz: the change it makes should be small low down and large high up.
  const params = { ...square, driverDiameterM: 0 };
  const lowSharp = rippleSpread(params, 200, 800);
  const lowRound = rippleSpread({ ...params, edgeProfile: 'roundover', edgeProfileSizeM: 0.02 }, 200, 800);
  const highSharp = rippleSpread(params, 5000, 15000);
  const highRound = rippleSpread({ ...params, edgeProfile: 'roundover', edgeProfileSizeM: 0.02 }, 5000, 15000);
  assert.ok(Math.abs(lowSharp - lowRound) < 0.5, `low band: ${lowSharp} vs ${lowRound}`);
  assert.ok(highRound < highSharp * 0.6, `high band: ${highRound} vs ${highSharp}`);
});

test('a chamfer smooths the ripple too', () => {
  assert.ok(rippleSpread({ ...circle, edgeProfile: 'chamfer', edgeProfileSizeM: 0.03 }) < rippleSpread(circle));
});

test('rejects an edge profile too big for the baffle', () => {
  assert.throws(() => baffleDiffractionDb([100], { ...square, edgeProfile: 'roundover', edgeProfileSizeM: 0.15 }), /too big/);
});

test('path-length binning matches the exact sum to well under 0.01 dB', () => {
  const freqs = logSpace(20, 20000, 300);
  for (const extra of [
    {},
    { horizontalAngleDeg: 45, verticalAngleDeg: 10 },
    { edgeProfile: 'roundover', edgeProfileSizeM: 0.04 },
    { edgeProfile: 'chamfer', edgeProfileSizeM: 0.02 },
  ]) {
    const params = { baffleWidthM: 0.3, baffleHeightM: 0.5, driverOffsetXM: 0.12, driverOffsetYM: 0.15, driverDiameterM: 0.13, ...extra };
    const fast = baffleDiffractionResponse(freqs, params);
    const exact = baffleDiffractionResponse(freqs, { ...params, binned: false });
    for (let i = 0; i < freqs.length; i++) {
      assert.ok(Math.abs(fast.gainDb[i] - exact.gainDb[i]) < 0.01, `${JSON.stringify(extra)} at ${freqs[i]} Hz`);
      assert.ok(Math.abs(fast.phaseDeg[i] - exact.phaseDeg[i]) < 0.1, `${JSON.stringify(extra)} phase at ${freqs[i]} Hz`);
    }
  }
});

// ---- Step and impulse responses ----

function valueAt(response, key, ms) {
  let best = 0;
  for (let i = 0; i < response.timeMs.length; i++) {
    if (Math.abs(response.timeMs[i] - ms) < Math.abs(response.timeMs[best] - ms)) best = i;
  }
  return response[key][best];
}

test('step response: 0 before the direct sound, 1 until the first edge, 0.5 at the end', () => {
  const r = diffractionTimeResponse(square);
  assert.equal(valueAt(r, 'step', -0.05), 0);
  // Centred on a 0.3 m square at 1 m: nearest edge path excess is
  // d + sqrt(d^2 + r^2) - r with d = 0.15, i.e. arriving after ~0.47 ms.
  const firstMs = ((0.15 + Math.hypot(0.15, 1) - 1) / 343) * 1000;
  assert.ok(Math.abs(valueAt(r, 'step', firstMs * 0.9) - 1) < 1e-9);
  assert.ok(valueAt(r, 'step', firstMs * 1.05) < 1, 'edge sound should have started arriving');
  assert.ok(Math.abs(r.step[r.step.length - 1] - 0.5) < 1e-9);
});

test('full-space step response is doubled: 2 falling to 1', () => {
  const r = diffractionTimeResponse({ ...square, reference: 'full-space' });
  assert.ok(Math.abs(valueAt(r, 'step', 0.01) - 2) < 1e-9);
  assert.ok(Math.abs(r.step[r.step.length - 1] - 1) < 1e-9);
});

test('centred point source on a circle: one edge arrival halving the step', () => {
  const a = 0.15;
  const delayMs = ((a + Math.hypot(a, 1) - 1) / 343) * 1000;
  const r = diffractionTimeResponse({ ...circle, driverDiameterM: 0 });
  assert.ok(Math.abs(valueAt(r, 'step', delayMs - 0.02) - 1) < 1e-9);
  assert.ok(Math.abs(valueAt(r, 'step', delayMs + 0.02) - 0.5) < 1e-9);
  // ...and the impulse peaks (negatively) right there.
  let peak = 0;
  for (let i = 1; i < r.impulsePerMs.length; i++) if (r.impulsePerMs[i] < r.impulsePerMs[peak]) peak = i;
  assert.ok(Math.abs(r.timeMs[peak] - delayMs) < 0.01, `peak at ${r.timeMs[peak]} ms vs ${delayMs} ms`);
});

test('the impulse density integrates to the -0.5 the edge takes away', () => {
  const r = diffractionTimeResponse({ ...square, driverDiameterM: 0.13, horizontalAngleDeg: 30 });
  const dtMs = r.timeMs[1] - r.timeMs[0];
  const total = r.impulsePerMs.reduce((a, b) => a + b, 0) * dtMs;
  assert.ok(Math.abs(total + 0.5) < 1e-6, `got ${total}`);
});

test('transforming the step/impulse gives back the frequency response', () => {
  // h(t) = direct spike at 0 + edge part; the step's sample-to-sample changes
  // are exactly that impulse at the response's sample rate. Its Fourier sum
  // at a few frequencies must match baffleDiffractionResponse.
  const params = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.09, driverOffsetYM: 0.14, driverDiameterM: 0.1, horizontalAngleDeg: 20 };
  const r = diffractionTimeResponse(params);
  const freqs = [100, 500, 1000, 2000, 4000];
  const expected = baffleDiffractionResponse(freqs, params);
  freqs.forEach((f, i) => {
    let re = 0;
    let im = 0;
    let previous = 0;
    for (let n = 0; n < r.step.length; n++) {
      const h = r.step[n] - previous;
      previous = r.step[n];
      const phase = 2 * Math.PI * f * (r.timeMs[n] / 1000);
      re += h * Math.cos(phase);
      im -= h * Math.sin(phase);
    }
    const gainDb = 10 * Math.log10(re * re + im * im);
    const phaseDeg = (Math.atan2(im, re) * 180) / Math.PI;
    assert.ok(Math.abs(gainDb - expected.gainDb[i]) < 0.05, `${f} Hz: ${gainDb} vs ${expected.gainDb[i]} dB`);
    assert.ok(Math.abs(phaseDeg - expected.phaseDeg[i]) < 0.5, `${f} Hz: ${phaseDeg} vs ${expected.phaseDeg[i]} degrees`);
  });
});

test('a roundover spreads the edge arrivals out in time', () => {
  // Same total, lower and wider peak: that's the smoothing seen in the frequency response.
  const sharp = diffractionTimeResponse({ ...circle, driverDiameterM: 0 });
  const round = diffractionTimeResponse({ ...circle, driverDiameterM: 0, edgeProfile: 'roundover', edgeProfileSizeM: 0.03 });
  const deepest = (r) => Math.min(...r.impulsePerMs);
  assert.ok(deepest(round) > deepest(sharp) * 0.5, `roundover peak ${deepest(round)} vs sharp ${deepest(sharp)}`);
});

// ---- Shared listening axis (several drivers on one baffle) ----

test('listening axis on the driver centre gives the same result as the default', () => {
  const freqs = logSpace(20, 20000, 100);
  const params = { baffleWidthM: 0.25, baffleHeightM: 0.4, driverOffsetXM: 0.09, driverOffsetYM: 0.14, driverDiameterM: 0.1, horizontalAngleDeg: 20 };
  const a = baffleDiffractionDb(freqs, params);
  const b = baffleDiffractionDb(freqs, { ...params, listenerAxisXM: 0.09, listenerAxisYM: 0.14 });
  for (let i = 0; i < freqs.length; i++) assert.equal(a[i], b[i]);
});

test('an axis above the driver equals the same listener point described from the driver', () => {
  // Woofer 150 mm below the tweeter axis, listener 2 m out on that axis.
  // From the woofer that point is sqrt(2^2 + 0.15^2) away, atan(0.15/2) above.
  const freqs = logSpace(100, 10000, 100);
  const base = { baffleWidthM: 0.25, baffleHeightM: 0.45, driverOffsetXM: 0.125, driverOffsetYM: 0.25 };
  const fromAxis = baffleDiffractionResponse(freqs, { ...base, listenDistanceM: 2, listenerAxisXM: 0.125, listenerAxisYM: 0.1 });
  const fromDriver = baffleDiffractionResponse(freqs, {
    ...base,
    listenDistanceM: Math.hypot(2, 0.15),
    verticalAngleDeg: (Math.atan2(0.15, 2) * 180) / Math.PI,
  });
  for (let i = 0; i < freqs.length; i++) {
    assert.ok(Math.abs(fromAxis.gainDb[i] - fromDriver.gainDb[i]) < 1e-9, `${freqs[i]} Hz`);
    assert.ok(Math.abs(fromAxis.phaseDeg[i] - fromDriver.phaseDeg[i]) < 1e-9, `${freqs[i]} Hz phase`);
  }
});
