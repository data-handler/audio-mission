// Lets the crossover tool apply a saved diffraction design's baffle
// diffraction to one of its drivers. Pure functions (no DOM, no storage):
// the crossover tool passes in the saved-designs library records and the
// diffraction tool's current autosaved design.
//
// A crossover driver stores a link: which design (by library id), which of
// its drivers, and a copy of the design itself. The copy keeps an exported
// crossover project self-contained (it still works on another device, or if
// the saved design is deleted); whenever a linked *saved* design is
// available in this browser its latest saved version is used and the copy
// refreshed.
//
// The diffraction tool's current (unsaved) design is offered too, but taking
// it makes a fixed copy: "current" is whatever happens to be open in the
// diffraction tool, so following it would silently switch the crossover to a
// different design as soon as another one is opened there.

import { driverDiffraction, migrateDiffractionProject } from './diffraction-project.js';

export const CURRENT_DESIGN_ID = '__current__';

/**
 * Which way a driver's off-axis measurements were taken, as seen from the
 * front, and how their (positive) angles map onto the diffraction model's
 * listening angles.
 */
export const OFF_AXIS_PLANES = {
  right: { label: 'Horizontal, towards the baffle’s right edge', toAngles: (a) => ({ horizontalAngleDeg: a, verticalAngleDeg: 0 }) },
  left: { label: 'Horizontal, towards the baffle’s left edge', toAngles: (a) => ({ horizontalAngleDeg: -a, verticalAngleDeg: 0 }) },
  up: { label: 'Vertical, upwards', toAngles: (a) => ({ horizontalAngleDeg: 0, verticalAngleDeg: a }) },
  down: { label: 'Vertical, downwards', toAngles: (a) => ({ horizontalAngleDeg: 0, verticalAngleDeg: -a }) },
};

/** Model listening angles for a measurement taken at angleDeg in the given plane (default: horizontal, right). */
export function measurementAngles(plane, angleDeg) {
  return (OFF_AXIS_PLANES[plane] ?? OFF_AXIS_PLANES.right).toAngles(angleDeg);
}

/**
 * Every (design, driver) pair the user can pick, current design first.
 * @param {Array<{id: string, name: string, updatedAt: number, data: object}>} records - saved diffraction designs
 * @param {object|null} currentDesign - the diffraction tool's autosaved design, if any
 */
export function diffractionChoices(records, currentDesign) {
  const designs = [];
  if (currentDesign) {
    designs.push({ sourceId: CURRENT_DESIGN_ID, label: `Copy of the diffraction tool’s current design (${currentDesign.name || 'untitled'})`, data: currentDesign });
  }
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
export function makeLink(choice, plane = 'right') {
  return {
    // A copy of the current design gets an id of its own, so it never
    // matches (or follows) whatever is current in the diffraction tool later.
    sourceId: choice.sourceId === CURRENT_DESIGN_ID ? `copy-${Date.now().toString(36)}` : choice.sourceId,
    designName: choice.sourceId === CURRENT_DESIGN_ID ? `copy of ${choice.design.name || 'an untitled design'}` : choice.designName,
    driverIndex: choice.driverIndex,
    driverName: choice.driverName,
    design: choice.design,
    plane,
  };
}

/** Whether a link is a fixed copy (of the diffraction tool's current design at the time) rather than a saved design. */
export function isCopyLink(link) {
  return Boolean(link) && (link.sourceId === CURRENT_DESIGN_ID || String(link.sourceId).startsWith('copy-'));
}

/**
 * The design a link should use right now, and where it came from: the
 * latest saved version ('library'), or the link's own copy ('stored') - for
 * a copy of the diffraction tool's current design, or when the saved design
 * isn't in this browser.
 * @returns {{design: object, from: 'library'|'stored', driverName: string}|null}
 */
export function resolveLink(link, records, currentDesign) {
  if (!link) return null;
  let design = null;
  let from = 'stored';
  if (!isCopyLink(link)) {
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

/**
 * driverDiffraction, memoised on everything that affects the result.
 * @param {{horizontalAngleDeg?: number, verticalAngleDeg?: number}} [angles]
 */
export function cachedDriverDiffraction(design, driverIndex, frequenciesHz, angles = {}) {
  const { horizontalAngleDeg = 0, verticalAngleDeg = 0 } = typeof angles === 'number' ? { horizontalAngleDeg: angles } : angles;
  const key = JSON.stringify([design, driverIndex, horizontalAngleDeg, verticalAngleDeg, frequenciesHz.length, frequenciesHz[0], frequenciesHz[frequenciesHz.length - 1]]);
  let result = cache.get(key);
  if (!result) {
    result = driverDiffraction(design, driverIndex, frequenciesHz, { horizontalAngleDeg, verticalAngleDeg });
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(key, result);
  }
  return result;
}
