import { el, mount } from '../../vendor/redom/redom.es.min.js';
import {
  axialModesHz,
  cutList,
  grossVolumeL,
  portDisplacementL,
  portLengthMm,
  proportionWarnings,
  slotEquivalentDiameterMm,
  slotPortDisplacementL,
  solveDimensions,
} from '../../src/cabinet.js';
import { ventedPortAirSpeed } from '../../src/vented-box.js';
import { logSpace } from '../../src/diffraction.js';
import { layoutSheets, partsByThickness } from '../../src/sheet-layout.js';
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
  portShape: 'round', // 'round' | 'slot'
  portDiameterMm: 70,
  slotWidthMm: 200,
  slotHeightMm: 25,
  portCount: 1,
  // Driver and drive level from an imported vented box modeller design, for
  // the port air speed (null until one is imported).
  driverParams: null,
  portBothEndsFlanged: false,
  driverDisplacementL: 1,
  bracingL: 0.5,
  otherL: 0,
  panelMm: 18,
  baffleMm: 18,
  fixedWidthMm: null,
  fixedHeightMm: null,
  fixedDepthMm: null,
  // Sheet layout (additive fields; older projects get these defaults).
  cabinetCount: 2,
  sheetLengthMm: 2440,
  sheetWidthMm: 1220,
  kerfMm: 3,
  trimMm: 10,
  allowRotation: true,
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
      { key: 'portDiameterMm', label: 'Port inside diameter (mm)', min: 10, shape: 'round', hint: 'Wider ports are longer but quieter' },
      { key: 'slotWidthMm', label: 'Slot width (mm)', min: 10, shape: 'slot', hint: 'Across the box, usually the full inside width' },
      { key: 'slotHeightMm', label: 'Slot height (mm)', min: 5, shape: 'slot', hint: 'The gap between the box wall and the divider panel' },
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
  {
    legend: 'Sheets',
    sheets: true,
    fields: [
      { key: 'cabinetCount', label: 'Number of cabinets', min: 1, step: 1, hint: 'Usually 2 for a stereo pair' },
      { key: 'sheetLengthMm', label: 'Sheet length (mm)', min: 100, hint: '2440 × 1220 (8 × 4 ft) is common; 2500 × 1250 or 1830 × 610 elsewhere' },
      { key: 'sheetWidthMm', label: 'Sheet width (mm)', min: 100, hint: '' },
      { key: 'kerfMm', label: 'Saw kerf (mm)', min: 0, hint: 'Width of the cut, about 3 mm for most blades' },
      { key: 'trimMm', label: 'Edge trim (mm)', min: 0, hint: 'Taken off every sheet edge first; factory edges are often damaged' },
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

// A common rough guide: keep the peak air speed in a port under about 5% of
// the speed of sound (~17 m/s), above which port noise (chuffing) tends to
// become audible. Flared ports tolerate more, plain tubes less.
const PORT_SPEED_LIMIT_MPS = 17;

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};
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
  const portShapeSelect = el('select', { id: 'field-portShape' }, [
    el('option', { value: 'round' }, 'Round (tube)'),
    el('option', { value: 'slot' }, 'Slot (along a panel)'),
  ]);
  portShapeSelect.addEventListener('change', recompute);
  const fieldLabels = {};
  const rotationCheckbox = el('input', { type: 'checkbox', id: 'field-allowRotation' });
  rotationCheckbox.addEventListener('change', recompute);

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
    project.driverParams =
      box.boxType === 'vented'
        ? {
            source: box.name || 'untitled',
            fsHz: box.fsHz,
            qts: box.qts,
            vasL: box.vasL,
            blTm: box.blTm,
            reOhm: box.reOhm,
            sdCm2: box.sdCm2,
            voltageV: box.voltageV,
          }
        : null;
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
      fieldLabels[key] = el('label', [label, input, el('small.hint', hint)]);
      return fieldLabels[key];
    });
    if (group.legend === 'Volume') {
      labels.unshift(el('label', ['Box type', boxTypeSelect]));
      labels.push(el('label', ['From the box modeller', boxSelect, el('small.hint', 'Fills in the volume, box type and tuning')]));
    }
    if (group.sheets) {
      labels.push(el('label.checkbox', [rotationCheckbox, ' Panels may be turned sideways (no grain to follow, e.g. MDF)']));
    }
    if (group.vented) {
      labels.unshift(el('label', ['Port shape', portShapeSelect]));
      labels.push(el('label.checkbox', [flangedCheckbox, ' Both port ends flanged (inner end flush with a panel or flared)']));
    }
    const fieldset = el('fieldset', [el('legend', group.legend), el('div.field-grid', labels)]);
    group.element = fieldset;
    return fieldset;
  });

  const readout = el('div.readout');
  const warningsBox = el('div');
  const cutListBody = el('tbody');
  const cutListTotalHeading = el('th', 'Total');
  const sheetsBox = el('div');
  const sheetsPanel = el('div.chart-panel', [
    el('h2', 'Sheet layout'),
    el(
      'p.baffle-view-caption',
      'Every panel for all the cabinets, laid out on your sheets with straight cuts right across (as on a table saw or with a track saw), allowing for the saw kerf and edge trim. The sheet’s length runs left to right; sizes are length × width as in the cut list, and ↻ marks a panel turned sideways on the sheet. Not guaranteed to be the fewest sheets possible, but realistic to cut — check it against your own offcuts and grain before cutting.'
    ),
    sheetsBox,
  ]);
  const cutListPanel = el('div.chart-panel', [
    el('h2', 'Cut list'),
    el(
      'p.baffle-view-caption',
      'For a simple butt-jointed box: the baffle and back cover the full width and height; the sides run full height between them; the top and bottom fit between the sides. Check every size against your own joints, rebates and any veneer before cutting.'
    ),
    el('div.table-scroll', el('table.cut-list', [
      el('thead', el('tr', [el('th', 'Part'), el('th', 'Per cabinet'), cutListTotalHeading, el('th', 'Length (mm)'), el('th', 'Width (mm)'), el('th', 'Thickness (mm)')])),
      cutListBody,
    ])),
  ]);

  const csvButton = el('button.secondary', { type: 'button' }, 'Download cut list (.csv)');
  csvButton.addEventListener('click', () => {
    if (!latest) return;
    const rows = [
      ['Part', 'Per cabinet', 'Total', 'Length (mm)', 'Width (mm)', 'Thickness (mm)'],
      ...latest.cuts.map((c) => [c.part, c.count, c.count * project.cabinetCount, mm(c.lengthMm), mm(c.widthMm), mm(c.thicknessMm)]),
    ];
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
      `Set the diffraction tool’s current design to a ${mm(latest.external.width)} × ${mm(latest.external.height)} mm baffle (its drivers are unchanged — check they still fit). If it’s already open in another tab it updates there too. `,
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

  // One drawing per sheet, grouped by panel thickness (each thickness is a
  // different sheet material). Parts of the same name share a colour.
  const PART_COLOURS = ['var(--color-series-1)', 'var(--color-series-2)', 'var(--color-series-3)', 'var(--color-series-4)'];
  function renderSheets(cuts) {
    sheetsBox.textContent = '';
    const partNames = [...new Set(cuts.map((c) => c.part))];
    for (const { thicknessMm, parts } of partsByThickness(cuts, project.cabinetCount)) {
      let layout;
      try {
        layout = layoutSheets(parts, {
          sheetLengthMm: project.sheetLengthMm,
          sheetWidthMm: project.sheetWidthMm,
          kerfMm: project.kerfMm,
          trimMm: project.trimMm,
          allowRotation: project.allowRotation,
        });
      } catch (err) {
        sheetsBox.append(el('h3', `${thicknessMm} mm`), el('p.error-text', err.message));
        continue;
      }
      const used = layout.sheets.reduce((a, sheet) => a + sheet.usedAreaMm2, 0);
      const share = used / (layout.sheets.length * layout.sheetAreaMm2);
      sheetsBox.append(
        el(
          'h3',
          `${thicknessMm} mm: ${layout.sheets.length} sheet${layout.sheets.length === 1 ? '' : 's'} of ${project.sheetLengthMm} × ${project.sheetWidthMm} mm (${Math.round(share * 100)}% used)`
        )
      );
      layout.sheets.forEach((sheet, i) => sheetsBox.append(sheetDrawing(sheet, i, layout, partNames)));
    }
  }

  function sheetDrawing(sheet, index, layout, partNames) {
    const L = project.sheetLengthMm;
    const W = project.sheetWidthMm;
    const t = project.trimMm;
    const svg = svgEl('svg', {
      class: 'sheet-drawing',
      viewBox: `0 0 ${L} ${W}`,
      role: 'img',
      'aria-label': `Sheet ${index + 1}: ${sheet.placements.map((p) => `${p.part} ${mm(p.lengthMm)} × ${mm(p.widthMm)}`).join(', ')}`,
    });
    svg.append(svgEl('rect', { class: 'sheet-stock', x: 0, y: 0, width: L, height: W }));
    if (t > 0) svg.append(svgEl('rect', { class: 'sheet-trim', x: t, y: t, width: layout.usableLengthMm, height: layout.usableWidthMm }));
    for (const p of sheet.placements) {
      const colour = PART_COLOURS[partNames.indexOf(p.part) % PART_COLOURS.length];
      const g = svgEl('g');
      const rect = svgEl('rect', { class: 'sheet-part', x: t + p.x, y: t + p.y, width: p.lengthMm, height: p.widthMm });
      rect.style.fill = colour;
      rect.style.stroke = colour;
      g.append(rect);
      // Label inside the panel with its cut-list size (whichever way it's
      // been turned on the sheet), running along the panel's longer side and
      // sized to fit; skipped on slivers.
      const cx = t + p.x + p.lengthMm / 2;
      const cy = t + p.y + p.widthMm / 2;
      const upright = p.widthMm > p.lengthMm * 1.2;
      const along = upright ? p.widthMm : p.lengthMm;
      const across = upright ? p.lengthMm : p.widthMm;
      const size = Math.min(across * 0.22, along * 0.09, 60);
      if (size >= 14) {
        const [partLength, partWidth] = p.rotated ? [p.widthMm, p.lengthMm] : [p.lengthMm, p.widthMm];
        const label = svgEl('text', { class: 'sheet-label', x: cx, y: cy, 'font-size': size, transform: upright ? `rotate(-90 ${cx} ${cy})` : '' });
        label.append(
          Object.assign(svgEl('tspan', { x: cx, dy: '-0.2em' }), { textContent: p.part }),
          Object.assign(svgEl('tspan', { x: cx, dy: '1.2em' }), { textContent: `${mm(partLength)} × ${mm(partWidth)}${p.rotated ? ' ↻' : ''}` })
        );
        g.append(label);
      }
      svg.append(g);
    }
    return el('figure.sheet-figure', [svg, el('figcaption.baffle-view-caption', `Sheet ${index + 1}: ${sheet.placements.length} panels, ${Math.round((100 * sheet.usedAreaMm2) / layout.sheetAreaMm2)}% used`)]);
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
    project.allowRotation = rotationCheckbox.checked;
    project.cabinetCount = Math.max(1, Math.round(project.cabinetCount));
    project.portCount = Math.max(1, Math.round(project.portCount));
    project.portShape = portShapeSelect.value;
    for (const { key, shape } of FIELD_GROUPS.find((g) => g.vented).fields) {
      if (shape) fieldLabels[key].style.display = shape === project.portShape ? '' : 'none';
    }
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
      let airSpeed = null;
      if (project.boxType === 'vented') {
        const slot = project.portShape === 'slot';
        // A slot is tuned as the round port of the same area (see src/cabinet.js).
        const diameterMm = slot ? slotEquivalentDiameterMm(project.slotWidthMm, project.slotHeightMm) : project.portDiameterMm;
        portLength = portLengthMm({
          fbHz: project.fbHz,
          boxL: project.netL,
          diameterMm,
          count: project.portCount,
          bothEndsFlanged: project.portBothEndsFlanged,
        });
        if (portLength === null) {
          warnings.push(`This tuning is too high for a port this ${slot ? 'small' : 'narrow'} (it would need to be shorter than nothing): use a bigger port.`);
        } else {
          portVolume = slot
            ? project.portCount *
              slotPortDisplacementL({ widthMm: project.slotWidthMm, heightMm: project.slotHeightMm, lengthMm: portLength, dividerMm: project.panelMm })
            : portDisplacementL({ diameterMm: project.portDiameterMm, lengthMm: portLength, count: project.portCount });
        }
        const d = project.driverParams;
        if (d) {
          const freqs = logSpace(10, 300, 400);
          const portAreaM2 = (project.portCount * Math.PI * (diameterMm / 1000) ** 2) / 4;
          const speeds = ventedPortAirSpeed(freqs, {
            fsHz: d.fsHz,
            qts: d.qts,
            vasL: d.vasL,
            vbL: project.netL,
            fbHz: project.fbHz,
            blTm: d.blTm,
            reOhm: d.reOhm,
            sdM2: d.sdCm2 / 10000,
            voltageV: d.voltageV,
            portAreaM2,
          });
          let peak = 0;
          for (let i = 1; i < speeds.length; i++) if (speeds[i] > speeds[peak]) peak = i;
          airSpeed = { peakMps: speeds[peak], atHz: freqs[peak], voltageV: d.voltageV, limitVoltageV: (d.voltageV * PORT_SPEED_LIMIT_MPS) / speeds[peak] };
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
        if (project.portShape === 'slot') {
          warnings.push('Slot ports are tuned here as a round port of the same area. A slot running along a panel tunes a little lower in practice, so it may end up a little shorter than this: build it, measure the tuning, and shorten it if the tuning comes out low.');
        }
        const longest = Math.max(internal.width, internal.height, internal.depth);
        if (portLength > longest - 50) {
          warnings.push(`The port (${mm(portLength)} mm) is about as long as the box is big: it needs a bend, a slot port along a panel, or a narrower port.`);
        }
      }
      if (airSpeed) {
        readout.append(
          readoutItem(`Peak port air speed at ${airSpeed.voltageV} V`, airSpeed.peakMps.toFixed(1), `m/s (${airSpeed.atHz.toFixed(0)} Hz)`),
          readoutItem(`Reaches ${PORT_SPEED_LIMIT_MPS} m/s at`, airSpeed.limitVoltageV.toFixed(1), 'V')
        );
        if (airSpeed.peakMps > PORT_SPEED_LIMIT_MPS) {
          warnings.push(
            `At ${airSpeed.voltageV} V the air in the port peaks at ${airSpeed.peakMps.toFixed(1)} m/s, above the ~${PORT_SPEED_LIMIT_MPS} m/s where port noise (chuffing) usually becomes audible: use a bigger port (or more ports), or flare the ends.`
          );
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
      if (project.boxType === 'vented' && !project.driverParams) {
        warningsBox.append(el('p.hint', 'To see the port air speed, take the volume from a vented box modeller design (it brings the driver’s parameters and drive voltage with it).'));
      } else if (project.boxType === 'vented') {
        warningsBox.append(el('p.hint', `Port air speed uses the driver and ${project.driverParams.voltageV} V drive level from “${project.driverParams.source}” in the box modeller, with this net volume and tuning.`));
      }

      cutListTotalHeading.textContent = `Total (${project.cabinetCount} cabinet${project.cabinetCount === 1 ? '' : 's'})`;
      cutListBody.replaceChildren(
        ...cuts.map((c) =>
          el('tr', [
            el('td', c.part),
            el('td', String(c.count)),
            el('td', String(c.count * project.cabinetCount)),
            el('td', mm(c.lengthMm)),
            el('td', mm(c.widthMm)),
            el('td', mm(c.thicknessMm)),
          ])
        )
      );
      renderSheets(cuts);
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
    portShapeSelect.value = project.portShape;
    rotationCheckbox.checked = project.allowRotation;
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
    sheetsPanel,
  ]);

  mount(document.getElementById('app'), root);
  refreshBoxChoices();
  fillInputs();
  recompute();
}

App();
