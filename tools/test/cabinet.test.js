import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  axialModesHz,
  cutList,
  grossVolumeL,
  portDisplacementL,
  portLengthMm,
  portTuningHz,
  proportionWarnings,
  solveDimensions,
} from '../src/cabinet.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('gross volume adds everything inside the box to the net volume', () => {
  assert.equal(grossVolumeL({ netL: 20, driverDisplacementL: 1, bracingL: 0.5, otherL: 0.25, portDisplacementL: 0.75 }), 22.5);
  assert.equal(grossVolumeL({ netL: 20 }), 20);
});

test('port length and tuning are inverses of each other', () => {
  for (const p of [
    { fbHz: 35, boxL: 40, diameterMm: 75 },
    { fbHz: 50, boxL: 15, diameterMm: 50, count: 2 },
    { fbHz: 28, boxL: 100, diameterMm: 100, bothEndsFlanged: true },
  ]) {
    const lengthMm = portLengthMm(p);
    close(portTuningHz({ ...p, lengthMm }), p.fbHz, 1e-9, JSON.stringify(p));
  }
});

test('port length agrees with the classic cm/litre port formula', () => {
  // Widely used: Lv(cm) = 23562.5 * D^2 * N / (Fb^2 * Vb) - k * D, with k = 0.732
  // for one flanged and one free end (c = 344 m/s in that formula). Our c is 343
  // and k = (0.85 + 0.61) / 2 = 0.73, so expect agreement within a few mm.
  const D = 7.5; // cm
  const classicCm = (23562.5 * D * D) / (35 * 35 * 40) - 0.732 * D;
  close(portLengthMm({ fbHz: 35, boxL: 40, diameterMm: 75 }) / 10, classicCm, 0.5);
});

test('a port too short to be real comes back null', () => {
  assert.equal(portLengthMm({ fbHz: 200, boxL: 200, diameterMm: 150 }), null);
});

test('port displacement counts the tube wall', () => {
  close(portDisplacementL({ diameterMm: 70, lengthMm: 200, wallMm: 0 }), (Math.PI * 35 * 35 * 200) / 1e6, 1e-12);
  assert.ok(portDisplacementL({ diameterMm: 70, lengthMm: 200, wallMm: 3 }) > portDisplacementL({ diameterMm: 70, lengthMm: 200, wallMm: 0 }));
});

test('auto-sized box has the requested volume in golden-ratio proportions', () => {
  const { internal, external, actualL } = solveDimensions({ grossL: 30, panelMm: 18, baffleMm: 25 });
  close(actualL, 30, 1e-9);
  close(internal.height / internal.width, 1.618, 1e-9);
  close(internal.depth / internal.width, 0.618, 1e-9);
  close(external.width - internal.width, 36, 1e-9);
  close(external.depth - internal.depth, 43, 1e-9);
});

test('fixed external sizes are kept and the free ones are solved', () => {
  const one = solveDimensions({ grossL: 30, panelMm: 18, baffleMm: 18, fixedWidthMm: 220 });
  close(one.external.width, 220, 1e-9);
  close(one.actualL, 30, 1e-9);
  close(one.internal.height / one.internal.depth, 1.618 / 0.618, 1e-9);

  const two = solveDimensions({ grossL: 30, panelMm: 18, baffleMm: 18, fixedWidthMm: 220, fixedHeightMm: 450 });
  close(two.external.height, 450, 1e-9);
  close(two.actualL, 30, 1e-9);

  const three = solveDimensions({ grossL: 30, panelMm: 18, baffleMm: 18, fixedWidthMm: 220, fixedHeightMm: 450, fixedDepthMm: 300 });
  close(three.actualL, (184 * 414 * 264) / 1e6, 1e-9, 'all fixed: volume follows from the sizes');
  assert.throws(() => solveDimensions({ grossL: 30, panelMm: 18, baffleMm: 18, fixedWidthMm: 30 }), /no room inside/);
});

test('proportion warnings flag dimensions within 10%', () => {
  assert.equal(proportionWarnings({ width: 200, height: 324, depth: 124 }).length, 0);
  const w = proportionWarnings({ width: 200, height: 210, depth: 120 });
  assert.equal(w.length, 1);
  assert.match(w[0], /width and height/);
});

test('axial modes: half a wavelength across each dimension', () => {
  close(axialModesHz({ width: 343, height: 686, depth: 171.5 }).width, 500, 1e-9);
});

test('cut list panels add up to exactly the wood in the box', () => {
  const panelMm = 18;
  const baffleMm = 25;
  const { external, internal } = solveDimensions({ grossL: 25, panelMm, baffleMm, fixedWidthMm: 230 });
  const wood = cutList({ external, panelMm, baffleMm }).reduce((a, p) => a + p.count * p.lengthMm * p.widthMm * p.thicknessMm, 0);
  const shell = external.width * external.height * external.depth - internal.width * internal.height * internal.depth;
  close(wood, shell, 1e-6);
});

// ---- Slot ports ----
import { slotEquivalentDiameterMm, slotPortDisplacementL } from '../src/cabinet.js';

test('a slot is tuned as the round port of the same area', () => {
  const d = slotEquivalentDiameterMm(200, 25);
  close((Math.PI * d * d) / 4, 200 * 25, 1e-9);
  // Same area, same tuning maths: a 200 x 25 mm slot needs the same length as that round port.
  close(portLengthMm({ fbHz: 38, boxL: 35, diameterMm: d }), portLengthMm({ fbHz: 38, boxL: 35, diameterMm: slotEquivalentDiameterMm(25, 200) }), 1e-9);
});

test('slot displacement counts the channel and one divider panel', () => {
  close(slotPortDisplacementL({ widthMm: 200, heightMm: 25, lengthMm: 300, dividerMm: 18 }), (200 * 43 * 300) / 1e6, 1e-12);
});
