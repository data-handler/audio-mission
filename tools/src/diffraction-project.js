// The diffraction tool's project format, shared with the crossover tool
// (which reads saved diffraction designs to apply their baffle diffraction
// to a driver). Kept free of any DOM code so both tools and the tests can
// use it.
//
// Schema v2 (current): any number of drivers on one baffle, all heard from
// one listening position. The listening distance and angles are measured
// from a point on the baffle (the listening axis), usually the tweeter.
//
// Schema v1 had a single driver with its fields at the top level and the
// listener measured from that driver's centre. migrateDiffractionProject
// turns it into a one-driver v2 project with the axis on that driver, which
// gives identical curves.

import { baffleDiffractionResponse } from './diffraction.js';

export const DIFFRACTION_SCHEMA_VERSION = 2;
export const DIFFRACTION_KIND = 'diffraction';

export function defaultDriver(name = 'Driver', overrides = {}) {
  return { name, offsetXMm: 110, offsetYMm: 150, diameterMm: 130, ...overrides };
}

export function defaultDiffractionProject() {
  return {
    schemaVersion: DIFFRACTION_SCHEMA_VERSION,
    kind: DIFFRACTION_KIND,
    name: 'Example: 6.5" two-way baffle',
    baffleShape: 'rectangle',
    baffleWidthMm: 220,
    baffleHeightMm: 380,
    cornerRadiusMm: 0,
    edgeProfile: 'sharp',
    edgeProfileSizeMm: 0,
    drivers: [
      defaultDriver('Tweeter', { offsetXMm: 110, offsetYMm: 90, diameterMm: 25 }),
      defaultDriver('Woofer', { offsetXMm: 110, offsetYMm: 240, diameterMm: 130 }),
    ],
    selectedDriver: 0,
    listenAxisXMm: 110,
    listenAxisYMm: 90,
    listenDistanceMm: 1000,
    listenAngleHDeg: 0,
    listenAngleVDeg: 0,
    showOffAxisFamily: false,
    reference: 'half-space',
  };
}

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** Any saved diffraction project (v1 or v2, possibly partial) as a complete v2 project. */
export function migrateDiffractionProject(parsed) {
  const defaults = defaultDiffractionProject();
  const source = parsed && typeof parsed === 'object' ? parsed : {};
  let drivers = Array.isArray(source.drivers) ? source.drivers : null;
  let axisX = source.listenAxisXMm;
  let axisY = source.listenAxisYMm;

  if (!drivers) {
    // v1: one driver at the top level (v1's own defaults where missing), listener on its axis.
    const v1Driver = defaultDriver('Driver', {
      offsetXMm: finiteOr(source.driverOffsetXMm, 150),
      offsetYMm: finiteOr(source.driverOffsetYMm, 150),
      diameterMm: finiteOr(source.driverDiameterMm, 130),
    });
    drivers = [v1Driver];
    axisX = v1Driver.offsetXMm;
    axisY = v1Driver.offsetYMm;
    if (source.baffleWidthMm === undefined) source.baffleWidthMm = 300;
    if (source.baffleHeightMm === undefined) source.baffleHeightMm = 500;
  }

  const { driverOffsetXMm, driverOffsetYMm, driverDiameterMm, ...rest } = source;
  const project = {
    ...defaults,
    ...rest,
    schemaVersion: DIFFRACTION_SCHEMA_VERSION,
    kind: DIFFRACTION_KIND,
    drivers: drivers.map((d, i) => ({ ...defaultDriver(`Driver ${i + 1}`), ...d })),
  };
  if (project.drivers.length === 0) project.drivers = [defaultDriver('Driver 1')];
  project.listenAxisXMm = finiteOr(axisX, project.drivers[0].offsetXMm);
  project.listenAxisYMm = finiteOr(axisY, project.drivers[0].offsetYMm);
  project.selectedDriver = Math.min(Math.max(0, Math.trunc(finiteOr(project.selectedDriver, 0))), project.drivers.length - 1);
  return project;
}

/**
 * Inputs for src/diffraction.js for one driver of a project.
 * @param {object} project - a v2 project
 * @param {number} driverIndex
 * @param {{horizontalAngleDeg?: number, verticalAngleDeg?: number, reference?: string}} [overrides]
 */
export function driverModelParams(project, driverIndex, overrides = {}) {
  const driver = project.drivers[driverIndex];
  if (!driver) throw new Error(`This design has no driver ${driverIndex + 1}`);
  return {
    baffleWidthM: project.baffleWidthMm / 1000,
    baffleHeightM: project.baffleHeightMm / 1000,
    baffleShape: project.baffleShape,
    cornerRadiusM: project.cornerRadiusMm / 1000,
    edgeProfile: project.edgeProfile,
    edgeProfileSizeM: project.edgeProfileSizeMm / 1000,
    driverOffsetXM: driver.offsetXMm / 1000,
    driverOffsetYM: driver.offsetYMm / 1000,
    driverDiameterM: driver.diameterMm / 1000,
    listenerAxisXM: project.listenAxisXMm / 1000,
    listenerAxisYM: project.listenAxisYMm / 1000,
    listenDistanceM: project.listenDistanceMm / 1000,
    horizontalAngleDeg: overrides.horizontalAngleDeg ?? project.listenAngleHDeg,
    verticalAngleDeg: overrides.verticalAngleDeg ?? project.listenAngleVDeg,
    reference: overrides.reference ?? project.reference,
  };
}

/**
 * The diffraction (gain and excess phase) one driver of a saved design adds,
 * at the given frequencies and listening angles from the design's listening
 * axis - what the crossover tool multiplies onto a driver's response.
 * Always relative to an infinite baffle (half space), which is what an
 * "infinite baffle" driver response expects.
 * @param {number|{horizontalAngleDeg?: number, verticalAngleDeg?: number}} [angles] - a bare
 *   number is a horizontal angle (positive towards the baffle's right edge)
 */
export function driverDiffraction(project, driverIndex, frequenciesHz, angles = {}) {
  const { horizontalAngleDeg = 0, verticalAngleDeg = 0 } = typeof angles === 'number' ? { horizontalAngleDeg: angles } : angles;
  const params = driverModelParams(migrateDiffractionProject(project), driverIndex, {
    horizontalAngleDeg,
    verticalAngleDeg,
    reference: 'half-space',
  });
  return baffleDiffractionResponse(frequenciesHz, params);
}
