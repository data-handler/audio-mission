// Shared by generate.mjs, compare.mjs and test/validation-reference.test.js.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baffleDiffractionResponse, logSpace } from '../src/diffraction.js';

export const VALIDATION_DIR = dirname(fileURLToPath(import.meta.url));
export const REFERENCE_DIR = join(VALIDATION_DIR, 'reference');
export const FREQS = logSpace(20, 20000, 400);

export function loadCases() {
  return JSON.parse(readFileSync(join(VALIDATION_DIR, 'cases.json'), 'utf8'));
}

/** This tool's response for a case, relative to an infinite baffle (half space). */
export function computeCase(c) {
  const { gainDb, phaseDeg } = baffleDiffractionResponse(FREQS, {
    baffleShape: c.baffleShape,
    baffleWidthM: c.baffleWidthMm / 1000,
    baffleHeightM: c.baffleHeightMm / 1000,
    cornerRadiusM: c.cornerRadiusMm / 1000,
    edgeProfile: c.edgeProfile,
    edgeProfileSizeM: c.edgeProfileSizeMm / 1000,
    driverOffsetXM: c.driverOffsetXMm / 1000,
    driverOffsetYM: c.driverOffsetYMm / 1000,
    driverDiameterM: c.driverDiameterMm / 1000,
    listenDistanceM: c.listenDistanceMm / 1000,
    horizontalAngleDeg: c.listenAngleHDeg,
    verticalAngleDeg: c.listenAngleVDeg,
  });
  return { frequenciesHz: FREQS, magnitudeDb: gainDb, phaseDeg };
}

/** Every reference file present: validation/reference/<source>/<case id>.frd */
export function findReferences() {
  if (!existsSync(REFERENCE_DIR)) return [];
  const found = [];
  for (const source of readdirSync(REFERENCE_DIR, { withFileTypes: true })) {
    if (!source.isDirectory()) continue;
    for (const file of readdirSync(join(REFERENCE_DIR, source.name))) {
      if (file.toLowerCase().endsWith('.frd')) {
        found.push({ source: source.name, caseId: file.replace(/\.frd$/i, ''), path: join(REFERENCE_DIR, source.name, file) });
      }
    }
  }
  return found;
}
