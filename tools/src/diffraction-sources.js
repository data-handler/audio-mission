// The diffraction designs this browser has: the saved-designs library plus
// the diffraction tool's current (autosaved) design. Used by the tools that
// can borrow a design's baffle diffraction (crossover, box modeller); the
// pure link logic is in diffraction-link.js.
import { loadLibrary } from './project-library.js';

export function loadDiffractionSources() {
  let current = null;
  try {
    const saved = localStorage.getItem('diffraction-project');
    if (saved) current = JSON.parse(saved);
  } catch {
    current = null;
  }
  return { records: loadLibrary('diffraction'), current };
}
