import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSheets, partsByThickness } from '../src/sheet-layout.js';
import { cutList, solveDimensions } from '../src/cabinet.js';

const SHEET = { sheetLengthMm: 2440, sheetWidthMm: 1220 };

// Every placement inside the usable sheet, and no two closer than one kerf.
function assertValid(layout, kerfMm) {
  for (const sheet of layout.sheets) {
    const rects = sheet.placements;
    for (const r of rects) {
      assert.ok(r.x >= -1e-9 && r.y >= -1e-9, 'inside the trimmed corner');
      assert.ok(r.x + r.lengthMm <= layout.usableLengthMm + 1e-9, `${r.part} past the sheet length`);
      assert.ok(r.y + r.widthMm <= layout.usableWidthMm + 1e-9, `${r.part} past the sheet width`);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const apart =
          a.x + a.lengthMm + kerfMm <= b.x + 1e-9 ||
          b.x + b.lengthMm + kerfMm <= a.x + 1e-9 ||
          a.y + a.widthMm + kerfMm <= b.y + 1e-9 ||
          b.y + b.widthMm + kerfMm <= a.y + 1e-9;
        assert.ok(apart, `${a.part} ${a.index} and ${b.part} ${b.index} overlap or are closer than a kerf`);
      }
    }
  }
}

const pair = (() => {
  const { external } = solveDimensions({ grossL: 21.5, panelMm: 18, baffleMm: 18 });
  return cutList({ external, panelMm: 18, baffleMm: 18 });
})();

test('a pair of 20 L boxes: every panel placed, none overlapping, on one sheet', () => {
  const [{ parts }] = partsByThickness(pair, 2);
  const layout = layoutSheets(parts, { ...SHEET, kerfMm: 3, trimMm: 10 });
  assertValid(layout, 3);
  const placed = layout.sheets.flatMap((s) => s.placements).length;
  assert.equal(placed, 12);
  assert.equal(layout.sheets.length, 1);
});

test('many panels: valid, and no more sheets than area needs plus slack', () => {
  const parts = [
    { part: 'A', count: 9, lengthMm: 800, widthMm: 350 },
    { part: 'B', count: 14, lengthMm: 420, widthMm: 260 },
    { part: 'C', count: 6, lengthMm: 1100, widthMm: 180 },
  ];
  const layout = layoutSheets(parts, { ...SHEET, kerfMm: 4, trimMm: 5 });
  assertValid(layout, 4);
  assert.equal(layout.sheets.flatMap((s) => s.placements).length, 29);
  const area = parts.reduce((a, p) => a + p.count * p.lengthMm * p.widthMm, 0);
  const lowerBound = Math.ceil(area / (2430 * 1210));
  assert.ok(layout.sheets.length <= lowerBound + 1, `${layout.sheets.length} sheets for a lower bound of ${lowerBound}`);
  const used = layout.sheets.reduce((a, s) => a + s.usedAreaMm2, 0);
  assert.equal(used, area);
});

test('without rotation every panel keeps its length along the sheet', () => {
  const parts = [{ part: 'Side', count: 6, lengthMm: 300, widthMm: 900 }];
  const layout = layoutSheets(parts, { ...SHEET, kerfMm: 3, allowRotation: false });
  assertValid(layout, 3);
  for (const p of layout.sheets.flatMap((s) => s.placements)) {
    assert.equal(p.rotated, false);
    assert.equal(p.lengthMm, 300);
  }
});

test('a panel that only fits rotated is rotated, or rejected when rotation is off', () => {
  const parts = [{ part: 'Tall', count: 1, lengthMm: 1200, widthMm: 2000 }];
  const layout = layoutSheets(parts, { ...SHEET, kerfMm: 3 });
  assert.equal(layout.sheets[0].placements[0].rotated, true);
  assert.throws(() => layoutSheets(parts, { ...SHEET, kerfMm: 3, allowRotation: false }), /won’t fit.*grain/);
  assert.throws(() => layoutSheets([{ part: 'Huge', count: 1, lengthMm: 3000, widthMm: 200 }], SHEET), /Huge .* won’t fit/);
});

test('a panel exactly the usable sheet size fits (no kerf needed at the edges)', () => {
  const layout = layoutSheets([{ part: 'Whole', count: 2, lengthMm: 2420, widthMm: 1200 }], { ...SHEET, kerfMm: 3, trimMm: 10 });
  assert.equal(layout.sheets.length, 2);
  assertValid(layout, 3);
});

test('parts are grouped by thickness and multiplied by the number of cabinets', () => {
  const cuts = cutList({ external: { width: 250, height: 400, depth: 300 }, panelMm: 18, baffleMm: 25 });
  const groups = partsByThickness(cuts, 2);
  assert.deepEqual(groups.map((g) => g.thicknessMm), [18, 25]);
  assert.equal(groups[1].parts.length, 1);
  assert.equal(groups[1].parts[0].count, 2);
  assert.equal(groups[0].parts.reduce((a, p) => a + p.count, 0), 10);
});
