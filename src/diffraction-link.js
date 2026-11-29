// Lets the crossover tool apply a saved diffraction design's baffle
// diffraction to one of its drivers. Pure functions (no DOM, no storage):
// the crossover tool passes in the saved-designs library records and the
// diffraction tool's current autosaved design.
//
// A crossover driver stores a link: which design (by library id, or the
// diffraction tool's current unsaved design), which of its drivers, and a
// copy of the design itself. The copy keeps an exported crossover project
// self-contained (it still works on another device, or if the saved design
// is deleted); whenever the linked design is available in this browser its
// latest version is used and the copy refreshed.

import { driverDiffraction, migrateDiffractionProject } from './diffraction-project.js';

export const CURRENT_DESIGN_ID = '__current__';

/**
 * Every (design, driver) pair the user can pick, current design first.
 * @param {Array<{id: string, name: string, updatedAt: number, data: object}>} records - saved diffraction designs
 * @param {object|null} currentDesign - the diffraction tool's autosaved design, if any
 */
export function diffractionChoices(records, currentDesign) {
  const designs = [];
  if (currentDesign) designs.push({ sourceId: CURRENT_DESIGN_ID, label: 'Current design in the diffraction tool', data: currentDesign });
  for (const r of records) designs.push({ sourceId: r.id, label: r.name || 'Untitled design', data: r.data });
  return designs.flatMap(({ sourceId, label, data }) => {
    const design = migrateDiffractionProject(structuredClone(data));
    return design.drivers.map((d, driverIndex) => ({
      key: `${sourceId}#${driverIndex}`,
      sourceId,
      designName: label,
      driverIndex,
      driverName: d.name,
      design,
    }));
  });
}

/** The link a crossover driver stores for a chosen pair. */
export function makeLink(choice) {
  return {
    sourceId: choice.sourceId,
    designName: choice.designName,
    driverIndex: choice.driverIndex,
    driverName: choice.driverName,
    design: choice.design,
  };
}

/**
 * The design a link should use right now, and where it came from.
 * @returns {{design: object, from: 'library'|'current'|'stored', driverName: string}|null}
 */
export function resolveLink(link, records, currentDesign) {
  if (!link) return null;
  let design = null;
  let from = 'stored';
  if (link.sourceId === CURRENT_DESIGN_ID && currentDesign) {
    design = currentDesign;
    from = 'current';
  } else {
    const record = records.find((r) => r.id === link.sourceId);
    if (record) {
      design = record.data;
      from = 'library';
    }
  }
  design = migrateDiffractionProject(structuredClone(design ?? link.design));
  // A design edited down to fewer drivers falls back to the stored copy.
  if (!design.drivers[link.driverIndex]) {
    design = migrateDiffractionProject(structuredClone(link.design));
    from = 'stored';
  }
  if (!design.drivers[link.driverIndex]) return null;
  return { design, from, driverName: design.drivers[link.driverIndex].name };
}

/**
 * Adds a driver's baffle diffraction to a response (dB and degrees, same
 * frequencies): multiplying complex responses is adding dB and phase.
 */
export function addDiffraction(magnitudeDb, phaseDeg, diffraction) {
  return {
    magnitudeDb: Float64Array.from(magnitudeDb, (v, i) => v + diffraction.gainDb[i]),
    phaseDeg: Float64Array.from(phaseDeg, (v, i) => v + diffraction.phaseDeg[i]),
  };
}

// Diffraction takes tens of milliseconds per curve; the crossover tool
// recomputes on every keystroke, so remember recent results.
const cache = new Map();
const CACHE_LIMIT = 64;

/** driverDiffraction, memoised on everything that affects the result. */
export function cachedDriverDiffraction(design, driverIndex, frequenciesHz, horizontalAngleDeg = 0) {
  const key = JSON.stringify([design, driverIndex, horizontalAngleDeg, frequenciesHz.length, frequenciesHz[0], frequenciesHz[frequenciesHz.length - 1]]);
  let result = cache.get(key);
  if (!result) {
    result = driverDiffraction(design, driverIndex, frequenciesHz, horizontalAngleDeg);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(key, result);
  }
  return result;
}
