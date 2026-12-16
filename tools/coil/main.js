import { el, mount } from '../vendor/redom/redom.es.min.js';
import { dcrAtC, designCoil, nearestGauges, overallDiameterMm, solveForDcr, winding, WIRE_SIZES } from '../src/coil.js';
import { createProjectLibraryPanel } from '../src/project-library-panel.js';

const SCHEMA_VERSION = 1;
const KIND = 'coil';
const STORAGE_KEY = 'coil-project';

const DEFAULT_PROJECT = {
  schemaVersion: SCHEMA_VERSION,
  kind: KIND,
  name: 'Example: Celestion SL6S tweeter shunt coil',
  inductanceMh: 0.25,
  targetDcrOhm: 1.7, // null for "no target"
  wire: 'solve', // 'solve' | 'custom' | a bare diameter from WIRE_SIZES as a string
  customBareMm: 0.5,
  enamelGrade: 2,
  coreDiameterMm: 20,
  windingLengthMm: 20,
};

// Generic bobbin sizes, inside (core) diameter × winding length between the
// cheeks. Small formers suit tweeter coils; the bigger ones bass coils.
const BOBBINS = [
  { core: 12, length: 12, label: 'Small: 12 mm core, 12 mm long' },
  { core: 16, length: 16, label: '16 mm core, 16 mm long' },
  { core: 20, length: 20, label: '20 mm core, 20 mm long' },
  { core: 25, length: 25, label: '25 mm core, 25 mm long' },
  { core: 30, length: 30, label: '30 mm core, 30 mm long' },
  { core: 40, length: 20, label: 'Wide: 40 mm core, 20 mm long' },
  { core: 50, length: 25, label: 'Large: 50 mm core, 25 mm long' },
];

function loadProject() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.kind !== KIND) return { ...DEFAULT_PROJECT };
    return { ...DEFAULT_PROJECT, ...saved };
  } catch {
    return { ...DEFAULT_PROJECT };
  }
}

function saveProject(project) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  } catch {
    // storage full or blocked: the design still works, it just isn't kept
  }
}

function download(text, fileName, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: fileName });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const fmt = (v, digits) => v.toFixed(digits);
const ohms = (v) => (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3));
const mH = (h) => (h * 1000).toFixed(h < 1e-3 ? 3 : 2);

function gaugeName(bareMm) {
  const g = nearestGauges(bareMm);
  const parts = [];
  if (g.swgError < 0.03) parts.push(`${g.swg} SWG`);
  if (g.awgError < 0.03) parts.push(`${g.awg} AWG`);
  return parts.length ? `≈ ${parts.join(', ')}` : '';
}

function wireLabel(bareMm) {
  const name = gaugeName(bareMm);
  return `${bareMm} mm${name ? ` (${name})` : ''}`;
}

function readoutItem(label, value, unit) {
  return el('div.readout-item', [el('span.readout-label', label), el('span.readout-value', [value, unit ? el('small', ` ${unit}`) : null])]);
}

// A link from elsewhere on the site (e.g. a Celestion model page's crossover) can fill in a coil:
// /tools/coil/?l=0.25&dcr=1.7&name=Celestion%20SL6S%200.25%20mH  (l in mH, dcr in ohms, both optional
// except l). Returns the changes to apply, or null when the link carries no coil.
function coilFromLink(search) {
  const params = new URLSearchParams(search);
  const l = Number(params.get('l'));
  if (!params.has('l') || !(l > 0)) return null;
  const dcr = Number(params.get('dcr'));
  return {
    inductanceMh: l,
    targetDcrOhm: params.has('dcr') && dcr > 0 ? dcr : null,
    name: (params.get('name') || `${l} mH coil`).slice(0, 120),
  };
}

function App() {
  let project = loadProject();
  const fromLink = coilFromLink(location.search);
  if (fromLink) {
    project = { ...project, ...fromLink };
    // Solving for the wire needs a DCR; without one, start from a common size.
    if (fromLink.targetDcrOhm !== null) project.wire = 'solve';
    else if (project.wire === 'solve') project.wire = '0.5';
    saveProject(project);
    // Drop the query so a reload or a bookmark doesn't keep resetting the design.
    history.replaceState(null, '', location.pathname + location.hash);
  }

  const nameInput = el('input', { type: 'text', id: 'field-name' });
  const errorBox = el('p.error-text', { style: { display: 'none' } });
  const linkNote = fromLink
    ? el('p.hint', { role: 'status' }, [
        el('strong', `Filled in from the link: ${fromLink.name}`),
        ` — ${fromLink.inductanceMh} mH${fromLink.targetDcrOhm !== null ? `, ${fromLink.targetDcrOhm} Ω` : ''}. Choose your wire and bobbin below. This replaced the design you had open here; designs you saved are untouched.`,
      ])
    : null;
  function showError(message) {
    errorBox.textContent = message ?? '';
    errorBox.style.display = message ? '' : 'none';
  }

  const numberInput = (id, min, placeholder) => {
    const input = el('input', { type: 'number', min, step: 'any', id, placeholder });
    input.addEventListener('input', recompute);
    return input;
  };

  // --- Coil ---
  const inductanceInput = numberInput('field-inductanceMh', 0);
  const dcrInput = numberInput('field-targetDcrOhm', 0, 'any');

  // --- Wire ---
  const wireSelect = el('select', { id: 'field-wire' }, [
    el('option', { value: 'solve' }, 'Solve for it (needs a target DCR)'),
    el(
      'optgroup',
      { label: 'Common enamelled sizes (bare copper)' },
      WIRE_SIZES.map((w) => el('option', { value: String(w.bareMm) }, wireLabel(w.bareMm)))
    ),
    el('option', { value: 'custom' }, 'Other size…'),
  ]);
  wireSelect.addEventListener('change', recompute);
  const customBareInput = numberInput('field-customBareMm', 0.05);
  const customBareLabel = el('label', ['Bare copper diameter (mm)', customBareInput, el('small.hint', 'Measure after scraping the enamel off, or from the reel label')]);
  const gradeSelect = el('select', { id: 'field-enamelGrade' }, [
    el('option', { value: '1' }, 'Grade 1 (thin enamel)'),
    el('option', { value: '2' }, 'Grade 2 (medium, the usual stock)'),
  ]);
  gradeSelect.addEventListener('change', recompute);

  // --- Bobbin ---
  const bobbinSelect = el('select', { id: 'field-bobbin' }, [
    el('option', { value: '' }, 'Custom size'),
    ...BOBBINS.map((b, i) => el('option', { value: String(i) }, b.label)),
  ]);
  bobbinSelect.addEventListener('change', () => {
    const b = BOBBINS[Number(bobbinSelect.value)];
    if (!bobbinSelect.value || !b) return;
    coreInput.value = b.core;
    lengthInput.value = b.length;
    recompute();
  });
  const coreInput = numberInput('field-coreDiameterMm', 1);
  const lengthInput = numberInput('field-windingLengthMm', 1);
  function syncBobbinSelect() {
    const i = BOBBINS.findIndex((b) => b.core === project.coreDiameterMm && b.length === project.windingLengthMm);
    bobbinSelect.value = i >= 0 ? String(i) : '';
  }

  // --- Results ---
  const readout = el('div.readout');
  const resultNote = el('div');
  const dcrPanelBody = el('div');
  const dcrPanel = el('div.chart-panel', [el('h2', 'Matching the target DCR'), dcrPanelBody]);
  const windingPanelBody = el('div');

  function readNumber(input, label, min, { optional = false } = {}) {
    const raw = input.value.trim();
    if (optional && raw === '') return null;
    const value = Number(raw);
    if (raw === '' || !Number.isFinite(value) || value <= min) throw new Error(`${label} must be a number above ${min}`);
    return value;
  }

  function useWire(bareMm) {
    const preset = WIRE_SIZES.find((w) => w.bareMm === bareMm);
    if (preset) {
      wireSelect.value = String(bareMm);
    } else {
      wireSelect.value = 'custom';
      customBareInput.value = bareMm;
    }
    recompute();
  }

  function optionRow(label, coil, targetDcr, canUse) {
    const diff = coil.dcrOhm - targetDcr;
    const useButton = el('button.secondary', { type: 'button' }, 'Use');
    useButton.addEventListener('click', () => useWire(coil.bareMm));
    return el('tr', [
      el('td', label),
      el('td', wireLabel(coil.bareMm)),
      el('td', String(coil.turns)),
      el('td', String(coil.layers)),
      el('td', fmt(coil.outerDiameterMm, 1)),
      el('td', fmt(coil.wireLengthM, 2)),
      el('td', `${ohms(coil.dcrOhm)} (${diff >= 0 ? '+' : '−'}${ohms(Math.abs(diff))})`),
      el('td', fmt(coil.copperG, 1)),
      el('td', canUse ? useButton : ''),
    ]);
  }

  function renderDcrPanel(solved, chosenBareMm, inductanceH, targetDcr) {
    const rows = [];
    if (solved.exact) rows.push(optionRow('Exact (non-standard)', solved.exact, targetDcr, solved.exact.bareMm !== chosenBareMm));
    if (solved.thinner) rows.push(optionRow('Standard, thinner', solved.thinner, targetDcr, solved.thinner.bareMm !== chosenBareMm));
    if (solved.thicker) rows.push(optionRow('Standard, thicker', solved.thicker, targetDcr, solved.thicker.bareMm !== chosenBareMm));

    const text = [];
    if (solved.exact) {
      text.push(
        el('p', [
          'On this bobbin, ',
          el('strong', `${solved.exact.bareMm} mm`),
          ` copper wire gives both ${mH(inductanceH)} mH and ${ohms(targetDcr)} Ω. `,
          'That exact size is unlikely to be on a reel, so the nearest standard sizes either side are below: the thinner one comes out a little above the target DCR, the thicker one a little below.',
        ])
      );
    } else if (solved.tooThick) {
      text.push(
        el(
          'p.error-text',
          `Even the thinnest wire listed (${WIRE_SIZES[0].bareMm} mm) gives less than ${ohms(targetDcr)} Ω on this bobbin. Use a bigger bobbin (longer turns, more wire), or wind it in thicker wire and add a series resistor for the difference — the speaker only sees the total.`
        )
      );
    } else if (solved.tooThin) {
      text.push(
        el(
          'p.error-text',
          `Even the thickest wire that suits this bobbin gives more than ${ohms(targetDcr)} Ω. A low DCR at this inductance needs a bigger bobbin and thicker wire${
            solved.thinner ? '; the closest it gets here is shown below' : ''
          }. (A cored coil reaches low DCR more easily, but isn’t covered here.)`
        )
      );
    }
    dcrPanelBody.replaceChildren(
      ...text,
      rows.length
        ? el('div.table-scroll', el('table.cut-list', [
            el('thead', el('tr', ['', 'Wire', 'Turns', 'Layers', 'Outer Ø (mm)', 'Wire (m)', 'DCR (Ω)', 'Copper (g)', ''].map((h) => el('th', h)))),
            el('tbody', rows),
          ]))
        : null,
      el(
        'p.baffle-view-caption',
        'Each option has its own turn count for the target inductance. Standard sizes are IEC metric enamelled wire with the chosen enamel grade; SWG/AWG equivalents are shown where one is within 3%.'
      )
    );
  }

  function recompute() {
    let inductanceH;
    let targetDcr;
    let bareMm = null;
    try {
      project.inductanceMh = readNumber(inductanceInput, 'Target inductance', 0);
      project.targetDcrOhm = readNumber(dcrInput, 'Target DCR', 0, { optional: true });
      project.coreDiameterMm = readNumber(coreInput, 'Core diameter', 0);
      project.windingLengthMm = readNumber(lengthInput, 'Winding length', 0);
      project.wire = wireSelect.value;
      project.enamelGrade = Number(gradeSelect.value);
      customBareLabel.style.display = project.wire === 'custom' ? '' : 'none';
      if (project.wire === 'custom') {
        project.customBareMm = readNumber(customBareInput, 'Bare wire diameter', 0);
        bareMm = project.customBareMm;
      } else if (project.wire !== 'solve') {
        bareMm = Number(project.wire);
      }
      if (project.wire === 'solve' && project.targetDcrOhm === null) {
        throw new Error('Enter a target DCR to solve for the wire size, or pick a wire size.');
      }
    } catch (err) {
      customBareLabel.style.display = wireSelect.value === 'custom' ? '' : 'none';
      showError(err.message);
      return;
    }
    project.name = nameInput.value;
    syncBobbinSelect();
    saveProject(project);
    showError(null);

    inductanceH = project.inductanceMh / 1000;
    targetDcr = project.targetDcrOhm;
    const bobbin = { coreDiameterMm: project.coreDiameterMm, windingLengthMm: project.windingLengthMm };

    try {
      let solved = null;
      if (targetDcr !== null) {
        solved = solveForDcr({ inductanceH, dcrOhm: targetDcr, ...bobbin, grade: project.enamelGrade });
        dcrPanel.style.display = '';
        renderDcrPanel(solved, bareMm, inductanceH, targetDcr);
      } else {
        dcrPanel.style.display = 'none';
      }

      // The coil shown in the main readout: the chosen wire, or (when solving)
      // the exact match, falling back to the closer standard size.
      let coil;
      let solvedNote = null;
      if (bareMm !== null) {
        coil = designCoil({ inductanceH, bareMm, overallMm: overallDiameterMm(bareMm, project.enamelGrade), ...bobbin });
      } else {
        const pick = solved.exact ?? [solved.thinner, solved.thicker].filter(Boolean).sort((a, b) => Math.abs(a.dcrOhm - targetDcr) - Math.abs(b.dcrOhm - targetDcr))[0];
        if (!pick) throw new Error('No listed wire size fits this bobbin: make the winding length longer.');
        coil = pick;
        solvedNote = solved.exact
          ? `Shown for the exact ${coil.bareMm} mm wire. Pick a standard size from the table below to see it built in real wire.`
          : `No size hits ${ohms(targetDcr)} Ω exactly, so this is the closest standard size (${coil.bareMm} mm).`;
      }

      const overall = overallDiameterMm(coil.bareMm, project.enamelGrade);
      readout.replaceChildren(
        readoutItem('Wire', wireLabel(coil.bareMm), ''),
        readoutItem('Turns', String(coil.turns), `(${coil.turnsPerLayer} per layer)`),
        readoutItem('Layers', String(coil.layers), ''),
        readoutItem('Outer diameter', fmt(coil.outerDiameterMm, 1), `mm (winding ${fmt(coil.windingDepthMm, 1)} mm deep)`),
        readoutItem('Wire length', fmt(coil.wireLengthM, 2), 'm + leads'),
        readoutItem('DCR at 20 °C', ohms(coil.dcrOhm), 'Ω'),
        readoutItem('Copper', fmt(coil.copperG, 1), 'g'),
        readoutItem('Inductance at that many turns', mH(coil.inductanceH), 'mH')
      );

      const notes = [];
      if (solvedNote) notes.push(el('p.hint', solvedNote));
      if (targetDcr !== null && bareMm !== null) {
        const diff = coil.dcrOhm - targetDcr;
        const within = Math.abs(diff) / targetDcr < 0.03;
        notes.push(
          el(
            within ? 'p.hint' : 'p.error-text',
            within
              ? `With ${coil.bareMm} mm wire the DCR is ${ohms(coil.dcrOhm)} Ω, within 3% of the ${ohms(targetDcr)} Ω target.`
              : `With ${coil.bareMm} mm wire the DCR is ${ohms(coil.dcrOhm)} Ω, ${ohms(Math.abs(diff))} Ω ${diff > 0 ? 'above' : 'below'} the ${ohms(targetDcr)} Ω target — see “Matching the target DCR” for the wire that fits both.`
          )
        );
      }
      if (coil.layers === 1 && coil.turns < coil.turnsPerLayer) {
        notes.push(el('p.hint', 'Less than one full layer: the winding is shorter than the bobbin. Wheeler’s formula is still fine here, but a narrower bobbin would make a neater coil.'));
      }
      notes.push(el('p.hint', `Allows ${fmt(overall, 3)} mm per turn over the enamel (${project.enamelGrade === 1 ? 'grade 1' : 'grade 2'}), wound in neat layers each turn sitting directly on the one below. Hand winding is rarely that tight, so a real coil usually comes out a little fatter, with slightly less inductance per turn.`));
      resultNote.replaceChildren(...notes);

      // Winding to value.
      const perTurnUh = (coil.inductanceH - winding({ turns: Math.max(coil.turns - 1, 1), bareMm: coil.bareMm, overallMm: overall, ...bobbin }).inductanceH) * 1e6;
      const extra = Math.max(2, Math.ceil(coil.turns * 0.04));
      windingPanelBody.replaceChildren(
        el('p', [
          'Wind ',
          el('strong', `about ${coil.turns + extra} turns`),
          ` (${extra} more than calculated), then measure with an LCR meter and unwind to value. At this size each turn is worth roughly `,
          el('strong', `${fmt(Math.abs(perTurnUh), 1)} µH`),
          '. Unwinding is easy; adding turns to a finished, glued coil isn’t.',
        ]),
        el('ul', [
          el('li', 'Measure at 1 kHz (or the meter’s nearest setting), with the coil off the bench and well clear of steel tools, screws and the meter’s own case: nearby iron reads high.'),
          el('li', 'Measure with the leads cut to the length you’ll fit, and the coil in its final shape: squashing or loosening the winding changes the inductance a little.'),
          el('li', `Check the DCR the same way. It reads higher in a warm room: about 0.4% per °C above 20 °C (at 25 °C, ${ohms(coil.dcrOhm)} Ω reads ${ohms(dcrAtC(coil.dcrOhm, 25))} Ω).`),
          el('li', 'Bind or varnish the finished winding so it can’t loosen; turns that move change the value and can buzz.'),
          el('li', 'Mount coils at right angles to each other, or well apart, so they don’t couple.'),
        ])
      );
    } catch (err) {
      readout.replaceChildren();
      resultNote.replaceChildren();
      showError(err.message);
    }
  }

  nameInput.addEventListener('input', recompute);

  function fillInputs() {
    nameInput.value = project.name;
    inductanceInput.value = project.inductanceMh;
    dcrInput.value = project.targetDcrOhm ?? '';
    wireSelect.value = project.wire;
    if (wireSelect.value !== project.wire) wireSelect.value = 'solve';
    customBareInput.value = project.customBareMm;
    gradeSelect.value = String(project.enamelGrade);
    coreInput.value = project.coreDiameterMm;
    lengthInput.value = project.windingLengthMm;
    syncBobbinSelect();
  }

  function applyProject(parsed) {
    project = { ...DEFAULT_PROJECT, ...parsed };
    fillInputs();
    recompute();
  }

  const exportButton = el('button', { type: 'button' }, 'Export project (.json)');
  exportButton.addEventListener('click', () => download(JSON.stringify(project, null, 2), `${project.name || 'coil'}.json`, 'application/json'));
  const importInput = el('input', { type: 'file', accept: 'application/json', style: { display: 'none' } });
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.kind !== KIND) throw new Error(`Expected kind "${KIND}", got "${parsed.kind}"`);
      applyProject(parsed);
    } catch (err) {
      showError(`Could not load project: ${err.message}`);
    }
    importInput.value = '';
  });
  const importButton = el('button.secondary', { type: 'button' }, 'Import project…');
  importButton.addEventListener('click', () => importInput.click());

  const projectLibraryPanel = createProjectLibraryPanel({
    kind: KIND,
    nameInput,
    getProjectData: () => project,
    applyProjectData: applyProject,
    defaultProjectData: DEFAULT_PROJECT,
  });

  const root = el('div', [
    el('form', { onsubmit: (e) => e.preventDefault() }, [
      linkNote,
      el('fieldset', [el('legend', 'Save or open a design'), projectLibraryPanel.element]),
      el(
        'small.hint',
        'Saved automatically in this browser as you work. Export a project file to back it up, move it to another device, or share it — clearing this browser’s site data will otherwise lose it.'
      ),
      el('div.actions', [exportButton, importButton, importInput]),
      el('fieldset', [
        el('legend', 'Coil'),
        el('div.field-grid', [
          el('label', ['Target inductance (mH)', inductanceInput, el('small.hint', 'From the crossover design or the original parts list')]),
          el('label', [
            'Target DCR (Ω, optional)',
            dcrInput,
            el('small.hint', 'For a replica of a vintage coil whose resistance is part of the design. Leave blank for just the inductance'),
          ]),
        ]),
      ]),
      el('fieldset', [
        el('legend', 'Wire'),
        el('div.field-grid', [
          el('label', ['Wire size', wireSelect, el('small.hint', 'Enamelled copper, by bare diameter. “Solve for it” finds the size that hits the target DCR too')]),
          customBareLabel,
          el('label', ['Enamel', gradeSelect, el('small.hint', 'Sets the allowance per turn over the copper')]),
        ]),
      ]),
      el('fieldset', [
        el('legend', 'Bobbin'),
        el('div.field-grid', [
          el('label', ['Bobbin size', bobbinSelect, el('small.hint', 'A common size, or enter your own below')]),
          el('label', ['Core (inner) diameter (mm)', coreInput, el('small.hint', 'Outside of the tube the wire is wound on')]),
          el('label', ['Winding length (mm)', lengthInput, el('small.hint', 'Inside distance between the cheeks')]),
        ]),
      ]),
      errorBox,
    ]),
    el('div.chart-panel', [
      el('h2', 'Coil'),
      readout,
      resultNote,
      el(
        'p.baffle-view-caption',
        'Inductance from Wheeler’s multilayer formula (about 1% for coils of normal proportions); resistance and weight for annealed copper at 20 °C, not counting the leads. Air-core coils only: a ferrite or iron core multiplies the inductance by an amount that depends on the core, which this doesn’t model.'
      ),
    ]),
    dcrPanel,
    el('div.chart-panel', [el('h2', 'Winding to value'), windingPanelBody]),
  ]);

  mount(document.getElementById('app'), root);
  fillInputs();
  recompute();

  // Another tab (or the same tool open twice) changed the design: take it on.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue);
      if (parsed?.kind === KIND) applyProject(parsed);
    } catch {
      // ignore
    }
  });
}

App();
