import { el, mount } from '../../vendor/redom/redom.es.min.js';
import uPlot from '../../vendor/uplot/uPlot.esm.js';
import { logSpace } from '../../src/diffraction.js';
import { sealedBoxAlignment, sealedBoxResponseDb, sealedBoxExcursionMm } from '../../src/sealed-box.js';
import { ventedBoxAlignment, ventedBoxResponseDb, ventedBoxExcursionMm } from '../../src/vented-box.js';
import { chartTheme } from '../../src/chart-theme.js';
import { baffleStepDb, baffleStepMidpointHz, combineDb, simpleBaffleDesign } from '../../src/box-baffle.js';
import { diffractionChoices, isCopyLink, makeLink, resolveLink } from '../../src/diffraction-link.js';
import { loadDiffractionSources } from '../../src/diffraction-sources.js';
import { createProjectLibraryPanel } from '../../src/project-library-panel.js';

const SCHEMA_VERSION = 1;
const KIND = 'box';

const DEFAULT_PROJECT = {
  schemaVersion: SCHEMA_VERSION,
  kind: KIND,
  name: 'Example: 6.5" woofer, sealed',
  boxType: 'sealed',
  fsHz: 30,
  qts: 0.35,
  vasL: 60,
  vbL: 20,
  fbHz: 32,
  blTm: 7,
  reOhm: 6,
  mmsGrams: 15,
  sdCm2: 133,
  voltageV: 2.83,
  // Optional baffle step (see src/box-baffle.js). Additive fields, so no
  // schemaVersion bump: older projects just get 'none'.
  baffleStep: 'none', // 'none' | 'simple' | 'design'
  baffleWidthMm: 220,
  baffleHeightMm: 380,
  driverFromTopMm: 250,
  diffraction: null, // link to a diffraction-tool design when baffleStep is 'design' (src/diffraction-link.js)
};

const BAFFLE_STEP_MODES = {
  none: 'None (infinite baffle)',
  simple: 'Simple baffle',
  design: 'From a diffraction tool design',
};

const SD_FIELD = { key: 'sdCm2', label: 'Sd - effective piston area (cm²)', min: 1, hint: 'From the datasheet; sets the cone size on the baffle' };

const SIMPLE_BAFFLE_FIELDS = [
  { key: 'baffleWidthMm', label: 'Baffle width (mm)', min: 50, hint: 'Front panel, edge to edge' },
  { key: 'baffleHeightMm', label: 'Baffle height (mm)', min: 50, hint: '' },
  { key: 'driverFromTopMm', label: 'Driver centre from top (mm)', min: 1, hint: 'Driver is centred left to right; its cone size comes from Sd' },
];

const DRIVER_FIELDS = [
  { key: 'fsHz', label: 'Fs - free-air resonance (Hz)', min: 1, hint: 'From the driver’s datasheet' },
  { key: 'qts', label: 'Qts - total Q', min: 0.05, hint: 'From the datasheet; typically 0.2–0.6' },
  { key: 'vasL', label: 'Vas - compliance volume (L)', min: 0.1, hint: 'From the datasheet' },
];

const BOX_FIELDS = {
  sealed: [{ key: 'vbL', label: 'Vb - net box volume (L)', min: 0.1, hint: 'After driver, bracing and port displacement' }],
  vented: [
    { key: 'vbL', label: 'Vb - net box volume (L)', min: 0.1, hint: 'After driver, bracing and port displacement' },
    { key: 'fbHz', label: 'Fb - port tuning frequency (Hz)', min: 1, hint: 'The Helmholtz resonance of box + port' },
  ],
};

const EXCURSION_FIELDS = {
  sealed: [
    { key: 'blTm', label: 'Bl - force factor (T·m)', min: 0.1, hint: 'From the datasheet' },
    { key: 'reOhm', label: 'Re - DC resistance (Ω)', min: 0.1, hint: 'From the datasheet' },
    { key: 'mmsGrams', label: 'Mms - moving mass (g)', min: 0.1, hint: 'Cone + voice coil + air load' },
    { key: 'voltageV', label: 'Drive voltage (Vrms)', min: 0.01, hint: 'e.g. 2.83V ≈ 1W into 8Ω' },
  ],
  vented: [
    { key: 'blTm', label: 'Bl - force factor (T·m)', min: 0.1, hint: 'From the datasheet' },
    { key: 'reOhm', label: 'Re - DC resistance (Ω)', min: 0.1, hint: 'From the datasheet' },
    { key: 'sdCm2', label: 'Sd - effective piston area (cm²)', min: 1, hint: 'From the datasheet' },
    { key: 'voltageV', label: 'Drive voltage (Vrms)', min: 0.01, hint: 'e.g. 2.83V ≈ 1W into 8Ω' },
  ],
};

function fieldGroups(project) {
  return [
    { legend: 'Driver (Thiele-Small)', fields: DRIVER_FIELDS },
    { legend: 'Enclosure', fields: BOX_FIELDS[project.boxType] },
    { legend: 'Drive signal (for excursion)', fields: EXCURSION_FIELDS[project.boxType] },
    ...(project.baffleStep === 'simple'
      ? [
          {
            legend: 'Baffle (for the baffle step)',
            // Sd sizes the cone; vented boxes already ask for it under the drive signal.
            fields: project.boxType === 'sealed' ? [...SIMPLE_BAFFLE_FIELDS, SD_FIELD] : SIMPLE_BAFFLE_FIELDS,
          },
        ]
      : []),
  ];
}

function loadProject() {
  try {
    const saved = localStorage.getItem('box-project');
    if (!saved) return { ...DEFAULT_PROJECT };
    const parsed = JSON.parse(saved);
    if (parsed.kind !== KIND) return { ...DEFAULT_PROJECT };
    // No migrations exist yet; add one per schemaVersion bump when needed.
    return { ...DEFAULT_PROJECT, ...parsed };
  } catch {
    return { ...DEFAULT_PROJECT };
  }
}

function saveProject(project) {
  localStorage.setItem('box-project', JSON.stringify(project));
}

function downloadJson(project) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `${project.name || 'box'}.json` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function readoutItem(label, value, unit) {
  return el('div.readout-item', [
    el('span.readout-label', label),
    el('span.readout-value', [value, unit ? el('small', ` ${unit}`) : null]),
  ]);
}

function App() {
  let project = loadProject();
  const inputs = {};

  const nameInput = el('input', { type: 'text', value: project.name, id: 'field-name' });
  const boxTypeSelect = el('select', { id: 'field-boxType' }, [
    el('option', { value: 'sealed' }, 'Sealed (closed box)'),
    el('option', { value: 'vented' }, 'Vented (reflex, port)'),
  ]);
  boxTypeSelect.value = project.boxType;

  // --- Baffle step ---
  const baffleStepSelect = el(
    'select',
    { id: 'field-baffleStep' },
    Object.entries(BAFFLE_STEP_MODES).map(([value, label]) => el('option', { value }, label))
  );
  baffleStepSelect.value = project.baffleStep;
  const designSelect = el('select', { id: 'field-diffractionDesign' });
  const designStatus = el('small.hint');
  const designField = el('label', ['Design and driver', designSelect, designStatus]);
  let designChoices = [];
  function refreshDesignChoices() {
    const { records, current } = loadDiffractionSources();
    designChoices = diffractionChoices(records, current);
    const options = [el('option', { value: '' }, designChoices.length ? 'Choose…' : 'No designs yet — open the diffraction tool first')];
    for (const c of designChoices) options.push(el('option', { value: c.key }, `${c.designName} — ${c.driverName}`));
    const link = project.diffraction;
    const key = link ? `${link.sourceId}#${link.driverIndex}` : '';
    if (link && !designChoices.some((c) => c.key === key)) {
      const suffix = isCopyLink(link) ? '' : ' (copy stored in this project)';
      options.push(el('option', { value: key }, `${link.designName} — ${link.driverName}${suffix}`));
    }
    designSelect.replaceChildren(...options);
    designSelect.value = key;
    designStatus.textContent = !link
      ? 'Lets you include roundovers, chamfers and other baffle shapes. Saved designs stay in step with later saves; the current design is copied as it is now.'
      : isCopyLink(link)
        ? `Uses a fixed copy of “${link.design.name || 'an untitled design'}”, taken when you picked it — later changes in the diffraction tool don’t affect it. To keep them in step, save the design there and pick the saved one here.`
        : 'Uses this driver’s position, the baffle’s shape and edge from that saved design. Changes you save to it are picked up when you come back to this tab.';
  }
  designSelect.addEventListener('focus', refreshDesignChoices);
  designSelect.addEventListener('change', () => {
    const choice = designChoices.find((c) => c.key === designSelect.value);
    project.diffraction = choice ? makeLink(choice) : designSelect.value ? project.diffraction : null;
    refreshDesignChoices();
    recompute();
  });
  const baffleStepFieldset = el('fieldset', [
    el('legend', 'Baffle step'),
    el('div.field-grid', [
      el('label', [
        'Include',
        baffleStepSelect,
        el(
          'small.hint',
          'Box models assume an infinite baffle. A real cabinet loses up to 6 dB of bass relative to the treble once the wavelength outgrows its front panel.'
        ),
      ]),
      designField,
    ]),
  ]);

  const fieldsetsContainer = el('div');
  const errorBox = el('p.error-text', { style: { display: 'none' } });
  const readout = el('div.readout');

  const responseChartContainer = el('div');
  const excursionChartContainer = el('div');
  const excursionPanel = el('div.chart-panel', [
    el('h2', 'Cone excursion (peak, for the given drive voltage — compare with the driver’s Xmax)'),
    excursionChartContainer,
  ]);
  let responseChart;
  let excursionChart;

  function rebuildFields() {
    fieldsetsContainer.textContent = '';
    for (const key of Object.keys(inputs)) delete inputs[key];
    for (const { legend, fields } of fieldGroups(project)) {
      fieldsetsContainer.appendChild(
        el('fieldset', [
          el('legend', legend),
          el(
            'div.field-grid',
            fields.map(({ key, label, min, hint }) => {
              const input = el('input', { type: 'number', min, step: 'any', value: project[key], id: `field-${key}` });
              input.addEventListener('input', recompute);
              inputs[key] = input;
              return el('label', [label, input, el('small.hint', hint)]);
            })
          ),
        ])
      );
    }
  }

  function recompute() {
    for (const { fields } of fieldGroups(project)) {
      for (const { key, min } of fields) {
        const value = Number(inputs[key].value);
        if (!Number.isFinite(value) || value < (min ?? -Infinity)) {
          errorBox.textContent = `${inputs[key].id} must be a number ≥ ${min}`;
          errorBox.style.display = '';
          return;
        }
        project[key] = value;
      }
    }
    project.name = nameInput.value;
    project.boxType = boxTypeSelect.value;
    project.baffleStep = baffleStepSelect.value;
    designField.style.display = project.baffleStep === 'design' ? '' : 'none';
    errorBox.style.display = 'none';

    // Keep a linked design's stored copy up to date with this browser's latest.
    let baffleDesign = null;
    let baffleDriverIndex = 0;
    if (project.baffleStep === 'simple') {
      baffleDesign = simpleBaffleDesign({
        widthMm: project.baffleWidthMm,
        heightMm: project.baffleHeightMm,
        driverFromTopMm: project.driverFromTopMm,
        sdCm2: project.sdCm2,
      });
    } else if (project.baffleStep === 'design' && project.diffraction) {
      const { records, current } = loadDiffractionSources();
      const resolved = resolveLink(project.diffraction, records, current);
      if (resolved) {
        if (resolved.from !== 'stored') project.diffraction.design = resolved.design;
        baffleDesign = resolved.design;
        baffleDriverIndex = project.diffraction.driverIndex;
      }
    }
    saveProject(project);

    try {
      // Up to 5 kHz so the whole baffle step (and the edge ripple after it) shows.
      const freqs = logSpace(10, 5000, 600);
      let applyBaffle = (gains) => {
        responseChart.setData([Array.from(freqs), Array.from(gains), freqs.map(() => null), freqs.map(() => null)]);
        responseChart.setSeries(2, { show: false });
        responseChart.setSeries(3, { show: false });
      };
      if (baffleDesign) {
        const step = baffleStepDb(baffleDesign, baffleDriverIndex, freqs);
        const midpoint = baffleStepMidpointHz(freqs, step);
        const ruleOfThumb = 115 / (baffleDesign.baffleWidthMm / 1000);
        applyBaffle = (gains) => {
          responseChart.setData([Array.from(freqs), Array.from(gains), Array.from(step), Array.from(combineDb(gains, step))]);
          responseChart.setSeries(2, { show: true });
          responseChart.setSeries(3, { show: true });
          readout.appendChild(readoutItem('Baffle step −3 dB', midpoint ? midpoint.toFixed(0) : '–', 'Hz'));
          readout.appendChild(readoutItem('Rule of thumb 115/W', ruleOfThumb.toFixed(0), 'Hz'));
        };
      }
      const sealedParams = { fsHz: project.fsHz, qts: project.qts, vasL: project.vasL, vbL: project.vbL };
      readout.textContent = '';

      if (project.boxType === 'vented') {
        const ventedParams = { ...sealedParams, fbHz: project.fbHz };
        const { h, alpha } = ventedBoxAlignment(ventedParams);
        readout.appendChild(readoutItem('h (Fb/Fs)', h.toFixed(3)));
        readout.appendChild(readoutItem('α (Vas/Vb)', alpha.toFixed(3)));
        const gains = ventedBoxResponseDb(freqs, ventedParams);
        applyBaffle(gains);

        const excursionParams = {
          ...ventedParams,
          blTm: project.blTm,
          reOhm: project.reOhm,
          sdM2: project.sdCm2 / 10000,
          voltageV: project.voltageV,
        };
        const excursion = ventedBoxExcursionMm(freqs, excursionParams);
        excursionChart.setData([Array.from(freqs), Array.from(excursion)]);
      } else {
        const { fcHz, qtc } = sealedBoxAlignment(sealedParams);
        readout.appendChild(readoutItem('Fc', fcHz.toFixed(1), 'Hz'));
        readout.appendChild(readoutItem('Qtc', qtc.toFixed(3)));
        const gains = sealedBoxResponseDb(freqs, sealedParams);
        applyBaffle(gains);

        const excursionParams = {
          ...sealedParams,
          blTm: project.blTm,
          reOhm: project.reOhm,
          mmsKg: project.mmsGrams / 1000,
          voltageV: project.voltageV,
        };
        const excursion = sealedBoxExcursionMm(freqs, excursionParams);
        excursionChart.setData([Array.from(freqs), Array.from(excursion)]);
      }
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.style.display = '';
    }
  }

  boxTypeSelect.addEventListener('change', () => {
    project.boxType = boxTypeSelect.value;
    rebuildFields();
    recompute();
  });
  nameInput.addEventListener('input', recompute);
  baffleStepSelect.addEventListener('change', () => {
    project.baffleStep = baffleStepSelect.value;
    if (project.baffleStep === 'design') refreshDesignChoices();
    rebuildFields();
    recompute();
  });
  // Coming back from the diffraction tool with a design changed.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && project.baffleStep === 'design') {
      refreshDesignChoices();
      recompute();
    }
  });

  const exportButton = el('button', { type: 'button' }, 'Export project (.json)');
  exportButton.addEventListener('click', () => downloadJson(project));

  function applyProject(parsed) {
    project = { ...DEFAULT_PROJECT, ...parsed };
    nameInput.value = project.name;
    boxTypeSelect.value = project.boxType;
    baffleStepSelect.value = project.baffleStep;
    refreshDesignChoices();
    rebuildFields();
    for (const { fields } of fieldGroups(project)) for (const { key } of fields) inputs[key].value = project[key];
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
      errorBox.textContent = `Could not load project: ${err.message}`;
      errorBox.style.display = '';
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
      el('label', ['Box type', boxTypeSelect]),
      fieldsetsContainer,
      baffleStepFieldset,
      errorBox,
      readout,
    ]),
    el('div.chart-panel', [
      el('h2', 'On-axis response'),
      responseChartContainer,
      el(
        'p.baffle-view-caption',
        'With a baffle step included: the box on its own (as if in an infinite baffle), the baffle step on its own, and the two together — what you’d measure outdoors, far from any wall. In a room, placement near a wall wins some of that bass back, which is why baffle step compensation is often set to 3–4 dB rather than the full 6.'
      ),
    ]),
    excursionPanel,
  ]);

  refreshDesignChoices();
  rebuildFields();
  mount(document.getElementById('app'), root);

  const theme = chartTheme();
  const chartOptionsFor = (yLabel) => ({
    width: responseChartContainer.clientWidth,
    height: 320,
    scales: { x: { time: false, distr: 3 /* log */ } },
    axes: [
      {
        label: 'Frequency (Hz)',
        values: (_u, vals) => vals.map((v) => (v >= 1000 ? `${v / 1000}k` : v)),
        stroke: theme.inkMuted,
        grid: { stroke: theme.border, width: 1 },
        font: `12px ${theme.fontSans}`,
      },
      { label: yLabel, stroke: theme.inkMuted, grid: { stroke: theme.border, width: 1 }, font: `12px ${theme.fontSans}` },
    ],
    series: [{}, { label: yLabel, stroke: theme.accent, width: 2 }],
  });

  responseChart = new uPlot(
    {
      ...chartOptionsFor('Gain relative to infinite baffle (dB)'),
      series: [
        {},
        { label: 'Box', stroke: theme.accent, width: 2 },
        { label: 'Baffle step', stroke: theme.series[0], width: 1.5, dash: [4, 3] },
        { label: 'Box + baffle step', stroke: theme.series[1], width: 2.5 },
      ],
    },
    [[1, 2], [0, 0], [null, null], [null, null]],
    responseChartContainer
  );
  excursionChart = new uPlot(
    { ...chartOptionsFor('Excursion (mm)'), width: excursionChartContainer.clientWidth },
    [[1, 2], [0, 0]],
    excursionChartContainer
  );

  new ResizeObserver(([entry]) => responseChart.setSize({ width: entry.contentRect.width, height: 320 })).observe(
    responseChartContainer
  );
  new ResizeObserver(([entry]) => excursionChart.setSize({ width: entry.contentRect.width, height: 320 })).observe(
    excursionChartContainer
  );

  recompute();

  // Another tab changed this tool's design (e.g. the cabinet designer's
  // "use this baffle" button, or this tool open twice): take it on, rather
  // than overwriting it with this tab's older copy on the next edit.
  window.addEventListener('storage', (event) => {
    if (event.key !== 'box-project' || !event.newValue || event.newValue === JSON.stringify(project)) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (parsed.kind === KIND) applyProject(parsed);
    } catch {
      // ignore an unreadable value; this tab keeps its own design
    }
  });
}

App();
