import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSavedDesigns } from '../src/import-old-address.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    dump: () => Object.fromEntries(data),
  };
}

const rec = (id, name) => ({ id, name, updatedAt: 1, data: { kind: 'box' } });

test('copies a library and an autosave into empty storage', () => {
  const s = memoryStorage();
  const added = mergeSavedDesigns(s, {
    'project-library:box': JSON.stringify([rec('a', 'A'), rec('b', 'B')]),
    'box-project': '{"kind":"box"}',
  });
  assert.equal(added, 3);
  assert.equal(JSON.parse(s.getItem('project-library:box')).length, 2);
  assert.equal(s.getItem('box-project'), '{"kind":"box"}');
});

test('adds only library records whose id is new, keeping existing ones', () => {
  const s = memoryStorage({ 'project-library:box': JSON.stringify([rec('a', 'Mine')]) });
  const added = mergeSavedDesigns(s, { 'project-library:box': JSON.stringify([rec('a', 'Old'), rec('c', 'C')]) });
  assert.equal(added, 1);
  const lib = JSON.parse(s.getItem('project-library:box'));
  assert.deepEqual(lib.map((r) => [r.id, r.name]), [['a', 'Mine'], ['c', 'C']]);
});

test('never overwrites an autosave that already exists here', () => {
  const s = memoryStorage({ 'crossover-project': 'current' });
  assert.equal(mergeSavedDesigns(s, { 'crossover-project': 'old' }), 0);
  assert.equal(s.getItem('crossover-project'), 'current');
});

test('ignores unrelated keys and unreadable data', () => {
  const s = memoryStorage({ 'project-library:diffraction': 'not json' });
  const added = mergeSavedDesigns(s, {
    theme: 'dark',
    'project-library:box': 'not json',
    'project-library:diffraction': JSON.stringify([rec('x', 'X')]),
    'project-library:cabinet': JSON.stringify({ not: 'an array' }),
  });
  assert.equal(added, 0);
  assert.equal(s.getItem('theme'), null);
  assert.equal(s.getItem('project-library:diffraction'), 'not json');
});
