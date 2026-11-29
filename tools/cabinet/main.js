import { el, mount } from '../../vendor/redom/redom.es.min.js';
import {
  axialModesHz,
  cutList,
  grossVolumeL,
  portDisplacementL,
  portLengthMm,
  proportionWarnings,
  solveDimensions,
} from '../../src/cabinet.js';
import { loadLibrary } from '../../src/project-library.js';
import { createProjectLibraryPanel } from '../../src/project-library-panel.js';
import { defaultDiffractionProject, migrateDiffractionProject } from '../../src/diffraction-project.js';

const SCHEMA_VERSION = 1;
const KIND = 'cabinet';

const DEFAULT_PROJECT = {
  schemaVersion: SCHEMA_VERSION,
  kind: KIND,
  name: 'Example: 20 L sealed bookshelf',
  netL: 20,
  boxType: 'sealed',
  fbHz: 40,
  portDiameterMm: 70,
  portCount: 1,
  portBothEndsFlanged: false,
  driverDisplacementL: 1,
  bracingL: 0.5,
  otherL: 0,
  panelMm: 18,
  baffleMm: 18,
  fixedWidthMm: null,
  fixedHeightMm: null,
  fixedDepthMm: null,
};

const FIELD_GROUPS = [
  {
    legend: 'Volume',
    fields: [{ key: 'netL', label: 'Net internal volume (L)', min: 0.5, hint: 'What the box model asks for: the air the driver actually works against' }],
  },
  {
    legend: 'Port',
    vented: true,
    fields: [
      { key: 'fbHz', label: 'Tuning, Fb (Hz)', min: 5, hint: 'From the box model' },
      { key: 'portDiameterMm', label: 'Port inside diameter (mm)', min: 10, hint: 'Round ports. Wider ports are longer but quieter' },
      { key: 'portCount', label: 'Number of ports', min: 1, step: 1, hint: 'All the same size' },
    ],
  },
  {
    legend: 'Inside the box (displacement)',
    fields: [
      { key: 'driverDisplacementL', label: 'Driver(s) (L)', min: 0, hint: 'From the datasheet (magnet and basket inside the box)' },
      { key: 'bracingL', label: 'Bracing (L)', min: 0, hint: 'Each brace: length × width × thickness' },
      { key: 'otherL', label: 'Other (L)', min: 0, hint: 'Crossover board, terminal cup, a woofer’s own sub-enclosure…' },
    ],
  },
  {
    legend: 'Panels',
    fields: [
      { key: 'panelMm', label: 'Panel thickness (mm)', min: 3, hint: 'Sides, top, bottom and back' },
      { key: 'baffleMm', label: 'Baffle thickness (mm)', min: 3, hint: 'Front panel; double it for a doubled baffle' },
    ],
  },
  {
    legend: 'Fixed outside sizes (optional)',
    optional: true,
    fields: [
      { key: 'fixedWidthMm', label: 'Width (mm)', min: 20, hint: 'e.g. set by the widest driver. Leave blank to work it out' },
      { key: 'fixedHeightMm', label: 'Height (mm)', min: 20, hint: 'Leave blank to work it out' },
      { key: 'fixedDepthMm', label: 'Depth (mm)', min: 20, hint: 'Leave blank to work it out' },
    ],
  },
];

function loadProject() {
  try {
    const saved = localStorage.getItem('cabinet-project');
    if (!saved) return { ...DEFAULT_PROJECT };
    const parsed = JSON.parse(saved);
    if (parsed.kind !== KIND) return { ...DEFAULT_PROJECT };
    return { ...DEFAULT_PROJECT, ...parsed };
  } catch {
    return { ...DEFAULT_PROJECT };
  }
}

function saveProject(project) {
  localStorage.setItem('cabinet-project', JSON.stringify(project));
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

const mm = (v) => v.toFixed(0);
const litres = (v) => (v >= 10 ? v.toFixed(1) : v.toFixed(2));

function readoutItem(label, value, unit) {
  return el('div.readout-item', [el('span.readout-label', label), el('span.readout-value', [value, unit ? el('small', ` ${unit}`) : null])]);
}

// Box designs this browser has: the box modeller's current one and saved ones.
function boxSources() {
  const choices = [];
  try {
    const current = JSON.parse(localStorage.getItem('box-project') || 'null');
    if (current?.kind === 'box') choices.push({ key: '__current__', label: `Current design in the box modeller (${current.name || 'untitled'})`, data: current });
  } catch {
    // ignore an unreadable autosave
  }
  for (const r of loadLibrary('box')) choices.push({ key: r.id, label: r.name || 'Untitled box', data: r.data });
  return choices;
}

function App() {
  let project = loadProject();
  const inputs = {};
  let latest = null; // last good result, for the buttons that send it elsewhere

  const nameInput = el('input', { type: 'text', value: project.name, id: 'field-name' });
  const errorBox = el('p.error-text', { style: { display: 'none' } });
  const messageBox = el('p.hint', { style: { display: 'none' } });
  function showError(message) {
    errorBox.textContent = message ?? '';
    errorBox.style.display = message ? '' : 'none';
  }
  function showMessage(nodes) {
    messageBox.replaceChildren(...(nodes ?? []));
    messageBox.style.display = nodes ? '' : 'none';
  }

  const boxTypeSelect = el('select', { id: 'field-boxType' }, [
    el('option', { value: 'sealed' }, 'Sealed'),
    el('option', { value: 'vented' }, 'Vented (round port)'),
  ]);
  boxTypeSelect.addEventListener('change', recompute);
  const flangedCheckbox = el('input', { type: 'checkbox', id: 'field-portBothEndsFlanged' });
  flangedCheckbox.addEventListener('change', recompute);

  // --- Take the volume (and tuning) from a box modeller design ---
  const boxSelect = el('select', { id: 'field-fromBox' });
  let boxChoices = [];
  function refreshBoxChoices() {
    boxChoices = boxSources();
    boxSelect.replaceChildren(
      el('option', { value: '' }, boxChoices.length ? 'Choose a box design…' : 'No box designs yet'),
      ...boxChoices.map((c) => el('option', { value: c.key }, c.label))
    );
  }
  boxSelect.addEventListener('focus', refreshBoxChoices);
  boxSelect.addEventListener('change', () => {
    const choice = boxChoices.find((c) => c.key === boxSelect.value);
    boxSelect.value = '';
    if (!choice) return;
    const box = choice.data;
    inputs.netL.value = box.vbL;
    boxTypeSelect.value = box.boxType === 'vented' ? 'vented' : 'sealed';
    if (box.boxType === 'vented') inputs.fbHz.value = box.fbHz;
    recompute();
    showMessage([`Took ${box.vbL} L${box.boxType === 'vented' ? ` and ${box.fbHz} Hz tuning` : ''} from “${box.name || 'untitled'}”.`]);
  });

  const fieldsets = FIELD_GROUPS.map((group) => {
    const labels = group.fields.map(({ key, label, min, step, hint }) => {
      const input = el('input', {
        type: 'number',
        min,
        step: step ?? 'any',
        value: project[key] ?? '',
        id: `field-${key}`,
        placeholder: group.optional ? 'auto' : undefined,
      });
      input.addEventListener('input', recompute);
      inputs[key] = input;
      return el('label', [label, input, el('small.hint', hint)]);
    });
    if (group.legend === 'Volume') {
      labels.unshift(el('label', ['Box type', boxTypeSelect]));
      labels.push(el('label', ['From the box modeller', boxSelect, el('small.hint', 'Fills in the volume, box type and tuning')]));
    }
    if (group.vented) {
      labels.push(el('label.checkbox', [flangedCheckbox, ' Both port ends flanged (inner end flush with a panel or flared)']));
    }
    const fieldset = el('fieldset', [el('legend', group.legend), el('div.field-grid', labels)]);
    group.element = fieldset;
    return fieldset;
  });

  const readout = el('div.readout');
  const warningsBox = el('div');
  const cutListBody = el('tbody');
  const cutListPanel = el('div.chart-panel', [
    el('h2', 'Cut list'),
    el(
      'p.baffle-view-caption',
      'For a simple butt-jointed box: the baffle and back cover the full width and height; the sides run full height between them; the top and bottom fit between the sides. Check every size against your own joints, rebates and any veneer before cutting.'
    ),
    el('div.table-scroll', el('table.cut-list', [
      el('thead', el('tr', [el('th', 'Part'), el('th', 'Qty'), el('th', 'Length (mm)'), el('th', 'Width (mm)'), el('th', 'Thickness (mm)')])),
      cutListBody,
    ])),
  ]);

  const csvButton = el('button.secondary', { type: 'button' }, 'Download cut list (.csv)');
  csvButton.addEventListener('click', () => {
    if (!latest) return;
    const rows = [['Part', 'Qty', 'Length (mm)', 'Width (mm)', 'Thickness (mm)'], ...latest.cuts.map((c) => [c.part, c.count, mm(c.lengthMm), mm(c.widthMm), mm(c.thicknessMm)])];
    download(rows.map((r) => r.join(',')).join('\n') + '\n', `${project.name || 'cabinet'} cut list.csv`, 'text/csv');
  });

  // --- Send the baffle size to the other tools ---
  const toDiffractionButton = el('button.secondary', { type: 'button' }, 'Use this baffle in the diffraction tool');
  toDiffractionButton.addEventListener('click', () => {
    if (!latest) return;
    let design = null;
    try {
      const saved = JSON.parse(localStorage.getItem('diffraction-project') || 'null');
      if (saved?.kind === 'diffraction') design = migrateDiffractionProject(saved);
    } catch {
      design = null;
    }
    design ??= defaultDiffractionProject();
    design.baffleWidthMm = Math.round(latest.external.width);
    design.baffleHeightMm = Math.round(latest.external.height);
    localStorage.setItem('diffraction-project', JSON.stringify(design));
    showMessage([
      `Set the diffraction tool’s current design to a ${mm(latest.external.width)} × ${mm(latest.external.height)} mm baffle (its drivers are unchanged — check they still fit). `,
      el('a', { href: '../diffraction/' }, 'Open the diffraction tool'),
    ]);
  });
  const toBoxButton = el('button.secondary', { type: 'button' }, 'Use this baffle for the box modeller’s baffle step');
  toBoxButton.addEventListener('click', () => {
    if (!latest) return;
    let box;
    try {
      box = JSON.parse(localStorage.getItem('box-project') || 'null');
    } catch {
      box = null;
    }
    if (!box || box.kind !== 'box') {
      showMessage(['Open the box modeller once first, so there’s a design to update. ', el('a', { href: '../box/' }, 'Open the box modeller')]);
      return;
    }
    box.baffleStep = 'simple';
    box.baffleWidthMm = Math.round(latest.external.width);
    box.baffleHeightMm = Math.round(latest.external.height);
    box.driverFromTopMm = Math.min(box.driverFromTopMm ?? 250, box.baffleHeightMm - 20);
    localStorage.setItem('box-project', JSON.stringify(box));
    showMessage([
      `Set the box modeller’s baffle step to a simple ${mm(latest.external.width)} × ${mm(latest.external.height)} mm baffle (check the driver height there). `,
      el('a', { href: '../box/' }, 'Open the box modeller'),
    ]);
  });

  function readNumber(key, label, min) {
    const raw = inputs[key].value.trim();
    const value = Number(raw);
    if (raw === '' || !Number.isFinite(value) || value < min) throw new Error(`${label} must be a number ≥ ${min}`);
    return value;
  }

  function recompute() {
    try {
      for (const group of FIELD_GROUPS) {
        for (const { key, label, min } of group.fields) {
          if (group.optional) {
            const raw = inputs[key].value.trim();
            project[key] = raw === '' ? null : readNumber(key, label, min);
          } else {
            project[key] = readNumber(key, label, min);
          }
        }
      }
    } catch (err) {
      showError(err.message);
      return;
    }
    project.name = nameInput.value;
    project.boxType = boxTypeSelect.value;
    project.portBothEndsFlanged = flangedCheckbox.checked;
    project.portCount = Math.max(1, Math.round(project.portCount));
    const portGroup = FIELD_GROUPS.find((g) => g.vented);
    portGroup.element.style.display = project.boxType === 'vented' ? '' : 'none';
    saveProject(project);
    showError(null);

    try {
      readout.textContent = '';
      warningsBox.textContent = '';
      const warnings = [];

      let portLength = null;
      let portVolume = 0;
      if (project.boxType === 'vented') {
        portLength = portLengthMm({
          fbHz: project.fbHz,
          boxL: project.netL,
          diameterMm: project.portDiameterMm,
          count: project.portCount,
          bothEndsFlanged: project.portBothEndsFlanged,
        });
        if (portLength === null) {
          warnings.push('This tuning is too high for a port this narrow (it would need to be shorter than nothing): use a wider port.');
        } else {
          portVolume = portDisplacementL({ diameterMm: project.portDiameterMm, lengthMm: portLength, count: project.portCount });
        }
      }

      const grossL = grossVolumeL({
        netL: project.netL,
        driverDisplacementL: project.driverDisplacementL,
        bracingL: project.bracingL,
        otherL: project.otherL,
        portDisplacementL: portVolume,
      });
      const result = solveDimensions({
        grossL,
        panelMm: project.panelMm,
        baffleMm: project.baffleMm,
        fixedWidthMm: project.fixedWidthMm,
        fixedHeightMm: project.fixedHeightMm,
        fixedDepthMm: project.fixedDepthMm,
      });
      const { internal, external, actualL } = result;
      const cuts = cutList({ external, panelMm: project.panelMm, baffleMm: project.baffleMm });
      latest = { ...result, cuts };

      readout.append(
        readoutItem('Gross internal', litres(grossL), 'L'),
        readoutItem('Inside W × H × D', `${mm(internal.width)} × ${mm(internal.height)} × ${mm(internal.depth)}`, 'mm'),
        readoutItem('Outside W × H × D', `${mm(external.width)} × ${mm(external.height)} × ${mm(external.depth)}`, 'mm')
      );
      if (project.boxType === 'vented' && portLength !== null) {
        readout.append(
          readoutItem(`Port length${project.portCount > 1 ? ' (each)' : ''}`, mm(portLength), 'mm'),
          readoutItem('Port displacement', litres(portVolume), 'L')
        );
        const longest = Math.max(internal.width, internal.height, internal.depth);
        if (portLength > longest - 50) {
          warnings.push(`The port (${mm(portLength)} mm) is about as long as the box is big: it needs a bend, a slot port along a panel, or a narrower port.`);
        }
      }
      const modes = axialModesHz(internal);
      readout.append(readoutItem('Lowest standing waves', `${mm(modes.height)} / ${mm(modes.width)} / ${mm(modes.depth)}`, 'Hz (H / W / D)'));

      if (project.fixedWidthMm != null && project.fixedHeightMm != null && project.fixedDepthMm != null) {
        const diff = actualL - grossL;
        warnings.push(
          `All three outside sizes are fixed, so the volume follows from them: ${litres(actualL)} L gross inside, ${Math.abs(diff) < 0.05 ? 'which matches' : `${diff > 0 ? 'more' : 'less'} than the ${litres(grossL)} L needed`}.`
        );
      }
      warnings.push(...proportionWarnings(internal));
      for (const w of warnings) warningsBox.append(el('p.error-text', w));

      cutListBody.replaceChildren(
        ...cuts.map((c) => el('tr', [el('td', c.part), el('td', String(c.count)), el('td', mm(c.lengthMm)), el('td', mm(c.widthMm)), el('td', mm(c.thicknessMm))]))
      );
    } catch (err) {
      latest = null;
      showError(err.message);
    }
  }

  nameInput.addEventListener('input', recompute);

  const exportButton = el('button', { type: 'button' }, 'Export project (.json)');
  exportButton.addEventListener('click', () => download(JSON.stringify(project, null, 2), `${project.name || 'cabinet'}.json`, 'application/json'));

  function fillInputs() {
    nameInput.value = project.name;
    for (const group of FIELD_GROUPS) for (const { key } of group.fields) inputs[key].value = project[key] ?? '';
    boxTypeSelect.value = project.boxType;
    flangedCheckbox.checked = project.portBothEndsFlanged;
  }

  function applyProject(parsed) {
    project = { ...DEFAULT_PROJECT, ...parsed };
    fillInputs();
    recompute();
  }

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
      el('fieldset', [el('legend', 'Save or open a design'), projectLibraryPanel.element]),
      el(
        'small.hint',
        'Saved automatically in this browser as you work. Export a project file to back it up, move it to another device, or share it — clearing this browser’s site data will otherwise lose it.'
      ),
      el('div.actions', [exportButton, importButton, importInput]),
      ...fieldsets,
      errorBox,
    ]),
    el('div.chart-panel', [
      el('h2', 'Box'),
      readout,
      warningsBox,
      el(
        'p.baffle-view-caption',
        'Auto-sized dimensions keep the inside in golden-ratio proportions (depth : width : height = 0.618 : 1 : 1.618), which spreads the standing waves out. Fixed outside sizes are kept as given and the rest are worked out to suit.'
      ),
      el('div.actions', [toDiffractionButton, toBoxButton]),
      messageBox,
    ]),
    cutListPanel,
    el('div.actions', [csvButton]),
  ]);

  mount(document.getElementById('app'), root);
  refreshBoxChoices();
  fillInputs();
  recompute();
}

App();
