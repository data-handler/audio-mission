// Runs the validation comparison for every reference curve committed under
// validation/reference/. With none present (the default) it just skips, so
// the suite stays green until reference data is added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFrd } from '../src/measurement-import.js';
import { compareCurves } from '../src/validation.js';
import { computeCase, findReferences, loadCases } from '../validation/common.mjs';

const { cases, tolerance } = loadCases();
const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
const references = findReferences();

test('validation cases are well formed and all compute', () => {
  const ids = new Set();
  for (const c of cases) {
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
    const { magnitudeDb } = computeCase(c);
    assert.ok(magnitudeDb.every(Number.isFinite), c.id);
  }
});

test('reference files are named after known cases', { skip: references.length === 0 && 'no reference curves yet' }, () => {
  for (const ref of references) assert.ok(byId[ref.caseId], `${ref.path}: no case with id "${ref.caseId}"`);
});

for (const ref of references) {
  const c = byId[ref.caseId];
  if (!c?.enforce) continue;
  test(`agrees with ${ref.source} on ${c.id}`, () => {
    const result = compareCurves(computeCase(c), parseFrd(readFileSync(ref.path, 'utf8')));
    for (const band of result.bands) {
      if (!tolerance.enforcedBands.includes(band.label) || band.maxAbsDb === null) continue;
      assert.ok(band.maxAbsDb <= tolerance.maxAbsDb, `${band.label}: max difference ${band.maxAbsDb.toFixed(2)} dB`);
    }
  });
}
