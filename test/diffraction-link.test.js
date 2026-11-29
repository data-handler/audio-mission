import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_DESIGN_ID,
  addDiffraction,
  cachedDriverDiffraction,
  diffractionChoices,
  makeLink,
  resolveLink,
} from '../src/diffraction-link.js';
import { defaultDiffractionProject, driverDiffraction } from '../src/diffraction-project.js';
import { logSpace } from '../src/diffraction.js';

const twoWay = defaultDiffractionProject();
const records = [{ id: 'abc', name: 'Bookshelf', updatedAt: 1, data: twoWay }];

test('choices list every driver of every design, current design first', () => {
  const choices = diffractionChoices(records, { ...twoWay, name: 'Unsaved' });
  assert.deepEqual(
    choices.map((c) => [c.sourceId, c.driverName]),
    [
      [CURRENT_DESIGN_ID, 'Tweeter'],
      [CURRENT_DESIGN_ID, 'Woofer'],
      ['abc', 'Tweeter'],
      ['abc', 'Woofer'],
    ]
  );
  assert.equal(choices[2].designName, 'Bookshelf');
});

test('old one-driver designs are offered too', () => {
  const v1 = { schemaVersion: 1, kind: 'diffraction', driverOffsetXMm: 90, driverOffsetYMm: 140 };
  const choices = diffractionChoices([{ id: 'old', name: 'Old', updatedAt: 1, data: v1 }], null);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].design.drivers[0].offsetXMm, 90);
});

test('a link follows the latest saved version, and falls back to its stored copy', () => {
  const link = makeLink(diffractionChoices(records, null)[1]); // Bookshelf / Woofer
  const edited = structuredClone(twoWay);
  edited.drivers[1].offsetYMm = 300;
  const fromLibrary = resolveLink(link, [{ ...records[0], data: edited }], null);
  assert.equal(fromLibrary.from, 'library');
  assert.equal(fromLibrary.design.drivers[1].offsetYMm, 300);

  const deleted = resolveLink(link, [], null);
  assert.equal(deleted.from, 'stored');
  assert.equal(deleted.design.drivers[1].offsetYMm, twoWay.drivers[1].offsetYMm);

  const shrunk = structuredClone(twoWay);
  shrunk.drivers = [shrunk.drivers[0]];
  assert.equal(resolveLink(link, [{ ...records[0], data: shrunk }], null).from, 'stored');
  assert.equal(resolveLink(null, records, null), null);
});

test('the current-design link uses the diffraction tool’s autosave when present', () => {
  const link = makeLink(diffractionChoices([], twoWay)[0]);
  const moved = structuredClone(twoWay);
  moved.baffleWidthMm = 260;
  assert.equal(resolveLink(link, [], moved).design.baffleWidthMm, 260);
  assert.equal(resolveLink(link, [], null).from, 'stored');
});

test('adding diffraction adds dB and phase point by point', () => {
  const out = addDiffraction([80, 85], [10, -20], { gainDb: [-6, 1.5], phaseDeg: [5, -3] });
  assert.deepEqual(Array.from(out.magnitudeDb), [74, 86.5]);
  assert.deepEqual(Array.from(out.phaseDeg), [15, -23]);
});

test('cached diffraction matches the direct calculation and is reused', () => {
  const freqs = logSpace(20, 20000, 50);
  const a = cachedDriverDiffraction(twoWay, 1, freqs, 30);
  const b = cachedDriverDiffraction(structuredClone(twoWay), 1, freqs, 30);
  assert.equal(a, b, 'same inputs should hit the cache');
  const direct = driverDiffraction(twoWay, 1, freqs, 30);
  assert.deepEqual(Array.from(a.gainDb), Array.from(direct.gainDb));
});
