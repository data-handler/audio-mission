// One-off: bring saved designs across from the tools' old address.
//
// Until the tools moved to www.audiomission.co.uk/tools/ they lived at
// tools.audiomission.co.uk. Browsers keep localStorage per address, so designs
// saved there (each tool's autosave and its named project library) aren't
// visible here. The old address now serves a tiny page, export-saved-designs.html,
// that posts its saved designs to this page when loaded in a hidden frame. The
// two addresses are the same site, so that frame sees the old storage.
//
// Nothing is overwritten: named projects are added only if their id isn't
// already here, and a tool's autosave is copied only if this address has none.
// Once it has run successfully it doesn't run again in this browser.

const OLD_ORIGIN = 'https://tools.audiomission.co.uk';
const DONE_KEY = 'imported-from:tools.audiomission.co.uk';
const MESSAGE_TYPE = 'audio-mission-saved-designs';
const LIBRARY_PREFIX = 'project-library:';
const AUTOSAVE_KEY = /^[a-z]+-project$/;

/**
 * Merge saved designs from the old address into the current storage.
 * Pure apart from the storage object passed in, so it can be unit-tested.
 * @param {Storage|{getItem: Function, setItem: Function}} storage
 * @param {Record<string, string>} items - localStorage entries from the old address
 * @returns {number} how many designs were added
 */
export function mergeSavedDesigns(storage, items) {
  let added = 0;
  for (const [key, raw] of Object.entries(items || {})) {
    if (typeof raw !== 'string') continue;
    if (key.startsWith(LIBRARY_PREFIX)) {
      let incoming;
      try {
        incoming = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!Array.isArray(incoming) || incoming.length === 0) continue;
      let current = [];
      try {
        const parsed = JSON.parse(storage.getItem(key) || '[]');
        if (Array.isArray(parsed)) current = parsed;
      } catch {
        // Unreadable library here: leave it alone rather than replace it.
        continue;
      }
      const ids = new Set(current.map((r) => r && r.id));
      const fresh = incoming.filter((r) => r && r.id && !ids.has(r.id));
      if (fresh.length) {
        storage.setItem(key, JSON.stringify([...current, ...fresh]));
        added += fresh.length;
      }
    } else if (AUTOSAVE_KEY.test(key) && storage.getItem(key) === null) {
      storage.setItem(key, raw);
      added += 1;
    }
  }
  return added;
}

function run() {
  const host = location.hostname;
  if (host !== 'www.audiomission.co.uk' && host !== 'audiomission.co.uk') return;
  try {
    if (localStorage.getItem(DONE_KEY)) return;
  } catch {
    return; // storage blocked: nothing we could import into anyway
  }

  // Reload to show imported designs, unless the visitor has already started
  // working on this page; then offer a reload instead of throwing work away.
  let touched = false;
  const mark = () => (touched = true);
  addEventListener('pointerdown', mark, { once: true, capture: true });
  addEventListener('keydown', mark, { once: true, capture: true });

  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Import saved designs';
  frame.src = `${OLD_ORIGIN}/export-saved-designs.html`;

  const finish = () => {
    removeEventListener('message', onMessage);
    clearTimeout(timer);
    frame.remove();
  };

  function onMessage(event) {
    if (event.origin !== OLD_ORIGIN || event.data?.type !== MESSAGE_TYPE) return;
    finish();
    let added = 0;
    try {
      added = mergeSavedDesigns(localStorage, event.data.items);
      localStorage.setItem(DONE_KEY, String(Date.now()));
    } catch (err) {
      console.error('Importing saved designs from the old address failed:', err);
      return;
    }
    if (!added) return;
    if (!touched) {
      location.reload();
      return;
    }
    const note = document.createElement('p');
    note.className = 'beta-note';
    note.setAttribute('role', 'status');
    note.innerHTML =
      '<strong>Saved designs moved.</strong> Your designs from the old tools.audiomission.co.uk address are now saved here too. ';
    const reload = document.createElement('a');
    reload.href = location.href;
    reload.textContent = 'Reload to see them';
    note.append(reload);
    document.querySelector('main')?.prepend(note);
  }

  // Give up quietly if the old address doesn't answer (offline, blocked);
  // the import is tried again on the next visit.
  const timer = setTimeout(finish, 10000);
  addEventListener('message', onMessage);
  document.body.append(frame);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') run();
