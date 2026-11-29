// The box modeller's optional baffle step: the box response (Thiele-Small
// models predict half-space radiation, i.e. a driver in an infinite baffle)
// plus the diffraction of a real, finite baffle, which takes up to 6 dB off
// the bass once wavelengths outgrow the baffle. Pure functions, tested.

import { defaultDiffractionProject, driverDiffraction } from './diffraction-project.js';

/**
 * A one-driver diffraction design for the box tool's "simple baffle": a
 * rectangle with the driver centred left to right, its cone sized from Sd.
 */
export function simpleBaffleDesign({ widthMm, heightMm, driverFromTopMm, sdCm2 }) {
  const diameterMm = sdCm2 > 0 ? 2 * Math.sqrt((sdCm2 * 100) / Math.PI) : 0;
  const design = defaultDiffractionProject();
  return {
    ...design,
    name: 'Box modeller baffle',
    baffleWidthMm: widthMm,
    baffleHeightMm: heightMm,
    drivers: [{ name: 'Driver', offsetXMm: widthMm / 2, offsetYMm: driverFromTopMm, diameterMm }],
    selectedDriver: 0,
    listenAxisXMm: widthMm / 2,
    listenAxisYMm: driverFromTopMm,
    listenDistanceMm: 2000,
    listenAngleHDeg: 0,
    listenAngleVDeg: 0,
  };
}

/** On-axis baffle diffraction (dB, relative to an infinite baffle) for a design's driver. */
export function baffleStepDb(design, driverIndex, frequenciesHz) {
  return driverDiffraction(design, driverIndex, frequenciesHz, 0).gainDb;
}

/** Box response plus baffle step, point by point (both in dB). */
export function combineDb(boxDb, baffleDb) {
  return Float64Array.from(boxDb, (v, i) => v + baffleDb[i]);
}

/**
 * Where the baffle step is half done: the lowest frequency at which the
 * diffraction gain climbs through -3 dB, interpolated in log frequency.
 * Returns null if it never does in the range given.
 */
export function baffleStepMidpointHz(frequenciesHz, baffleDb) {
  for (let i = 1; i < frequenciesHz.length; i++) {
    if (baffleDb[i - 1] < -3 && baffleDb[i] >= -3) {
      const t = (-3 - baffleDb[i - 1]) / (baffleDb[i] - baffleDb[i - 1]);
      return Math.exp(Math.log(frequenciesHz[i - 1]) + t * (Math.log(frequenciesHz[i]) - Math.log(frequenciesHz[i - 1])));
    }
  }
  return null;
}
