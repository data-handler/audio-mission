import { el, mount } from '../../vendor/redom/redom.es.min.js';
import uPlot from '../../vendor/uplot/uPlot.esm.js';
import {
  BAFFLE_SHAPES,
  EDGE_PROFILES,
  baffleDiffractionResponse,
  baffleOutline,
  diffractionTimeResponse,
  edgeArrivals,
  logSpace,
  pointInPolygon,
  REFERENCES,
} from '../../src/diffraction.js';
import { formatFrd } from '../../src/measurement-import.js';
import { chartTheme } from '../../src/chart-theme.js';
import { createProjectLibraryPanel } from '../../src/project-library-panel.js';

const SCHEMA_VERSION = 1;
const KIND = 'diffraction';

const DEFAULT_PROJECT = {
  schemaVersion: SCHEMA_VERSION,
  kind: KIND,
  name: 'Example: 6.5" two-way baffle',
  baffleWidthMm: 300,
  baffleHeightMm: 500,
  driverOffsetXMm: 150,
  driverOffsetYMm: 150,
  driverDiameterMm: 130,
  listenDistanceMm: 1000,
  listenAngleHDeg: 0,
  listenAngleVDeg: 0,
  showOffAxisFamily: false,
  reference: 'half-space',
  baffleShape: 'rectangle',
  cornerRadiusMm: 0,
  edgeProfile: 'sharp',
  edgeProfileSizeMm: 0,
};

// Horizontal angles drawn by the "off-axis family" overlay, one per chart
// series colour token (--color-series-1..4).
const FAMILY_ANGLES_DEG = [15, 30, 45, 60];

const FIELD_GROUPS = [
  {
    legend: 'Baffle',
    fields: [
      { key: 'baffleWidthMm', label: 'Width (mm)', min: 50, hint: 'Edge to edge across the front panel' },
      { key: 'baffleHeightMm', label: 'Height (mm)', min: 50, hint: 'Edge to edge, top to bottom' },
      { key: 'cornerRadiusMm', label: 'Corner radius (mm)', min: 0, hint: 'Rounds the outline’s corners seen from the front (not an edge roundover). Rectangle only' },
    ],
  },
  {
    legend: 'Front edge',
    fields: [
      { key: 'edgeProfileSizeMm', label: 'Size (mm)', min: 0, hint: 'Roundover radius, or how far the chamfer runs across the face (and down the side)' },
    ],
  },
  {
    legend: 'Driver position',
    fields: [
      { key: 'driverOffsetXMm', label: 'Offset from left (mm)', min: 0, hint: 'Driver centre to the nearest side edge' },
      { key: 'driverOffsetYMm', label: 'Offset from top (mm)', min: 0, hint: 'Driver centre to the top edge' },
      { key: 'driverDiameterMm', label: 'Cone diameter (mm)', min: 0, hint: 'Softens ripple vs. treating the driver as a point source' },
    ],
  },
  {
    legend: 'Listening position',
    fields: [
      { key: 'listenDistanceMm', label: 'Distance (mm)', min: 100, hint: 'Measurement/listening distance from the driver centre' },
      { key: 'listenAngleHDeg', label: 'Horizontal angle (°)', min: -89, max: 89, hint: 'Off axis left/right; positive is towards the right edge' },
      { key: 'listenAngleVDeg', label: 'Vertical angle (°)', min: -89, max: 89, hint: 'Off axis up/down; positive is towards the top edge' },
    ],
  },
];
const FIELDS = FIELD_GROUPS.flatMap((g) => g.fields);

function loadProject() {
  try {
    const saved = localStorage.getItem('diffraction-project');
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
  localStorage.setItem('diffraction-project', JSON.stringify(project));
}

function downloadJson(project) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `${project.name || 'baffle'}.json` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const FREQS = logSpace(20, 20000, 400);

function modelParams(project, horizontalAngleDeg) {
  return {
    baffleWidthM: project.baffleWidthMm / 1000,
    baffleHeightM: project.baffleHeightMm / 1000,
    baffleShape: project.baffleShape,
    cornerRadiusM: project.cornerRadiusMm / 1000,
    edgeProfile: project.edgeProfile,
    edgeProfileSizeM: project.edgeProfileSizeMm / 1000,
    driverOffsetXM: project.driverOffsetXMm / 1000,
    driverOffsetYM: project.driverOffsetYMm / 1000,
    driverDiameterM: project.driverDiameterMm / 1000,
    listenDistanceM: project.listenDistanceMm / 1000,
    horizontalAngleDeg,
    verticalAngleDeg: project.listenAngleVDeg,
    reference: project.reference,
  };
}

function computeResponse(project, horizontalAngleDeg = project.listenAngleHDeg) {
  const params = modelParams(project, horizontalAngleDeg);
  const arrivals = edgeArrivals(params);
  const { gainDb, phaseDeg } = baffleDiffractionResponse(FREQS, params, arrivals);
  return { gains: Array.from(gainDb), phases: Array.from(phaseDeg), time: diffractionTimeResponse(params, {}, arrivals) };
}

// Each curve's time response runs until its own last edge arrival, on the
// same sample grid. To draw them together, extend the shorter ones: after
// the last arrival the step is constant and the impulse is zero, so this is
// exact rather than an approximation.
function alignTimeResponses(times) {
  const longest = times.reduce((a, t) => (t && (!a || t.timeMs.length > a.timeMs.length) ? t : a), null);
  const length = longest.timeMs.length;
  const pad = (t, key, fill) => {
    if (!t) return new Array(length).fill(null);
    const out = Array.from(t[key]);
    while (out.length < length) out.push(fill(t));
    return out;
  };
  return {
    timeMs: Array.from(longest.timeMs),
    steps: times.map((t) => pad(t, 'step', (r) => r.step[r.step.length - 1])),
    impulses: times.map((t) => pad(t, 'impulsePerMs', () => 0)),
  };
}

function downloadFrd(project) {
  const { gains, phases } = computeResponse(project);
  const angles = `${project.listenAngleHDeg}° H, ${project.listenAngleVDeg}° V`;
  const text = formatFrd(FREQS, gains, phases, [
    `Baffle diffraction: ${project.name}`,
    `Baffle: ${BAFFLE_SHAPES[project.baffleShape]} ${project.baffleWidthMm} x ${project.baffleHeightMm} mm${
      project.baffleShape === 'rectangle' && project.cornerRadiusMm > 0 ? `, ${project.cornerRadiusMm} mm corner radius` : ''
    }; edge: ${EDGE_PROFILES[project.edgeProfile]}${project.edgeProfile === 'sharp' ? '' : ` ${project.edgeProfileSizeMm} mm`}; driver ${project.driverDiameterMm} mm at ${project.driverOffsetXMm} mm from left, ${project.driverOffsetYMm} mm from top`,
    `Listener ${project.listenDistanceMm} mm at ${angles}; reference: ${REFERENCES[project.reference].label}`,
    'Diffraction transfer function only (excess phase, no propagation delay): multiply onto a driver response',
    'Generated by tools.audiomission.co.uk (Vanderkooy edge-diffraction model)',
  ]);
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const safeName = (project.name || 'baffle').replace(/[\\/:*?"<>|]+/g, '-');
  const link = el('a', { href: url, download: `${safeName} ${project.listenAngleHDeg}H ${project.listenAngleVDeg}V.frd` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function responseTitle(project) {
  const h = project.listenAngleHDeg;
  const v = project.listenAngleVDeg;
  if (h === 0 && v === 0) return 'On-axis response';
  return `Response at ${h}° horizontal, ${v}° vertical`;
}

function projectOutlineMm(project) {
  return baffleOutline({
    baffleShape: project.baffleShape,
    width: project.baffleWidthMm,
    height: project.baffleHeightMm,
    cornerRadius: project.cornerRadiusMm,
  });
}

// Where a roundover/chamfer starts on the front face: the outline shrunk by
// the profile size all round (exact for rectangles and rounded rectangles,
// close enough to draw for ellipses). Null for a sharp edge.
function profileStartOutlineMm(project) {
  const inset = project.edgeProfile === 'sharp' ? 0 : project.edgeProfileSizeMm;
  if (!(inset > 0)) return null;
  const width = project.baffleWidthMm - 2 * inset;
  const height = project.baffleHeightMm - 2 * inset;
  if (!(width > 0) || !(height > 0)) return null;
  return baffleOutline({
    baffleShape: project.baffleShape,
    width,
    height,
    cornerRadius: Math.max(0, project.cornerRadiusMm - inset),
  }).map(([x, y]) => [x + inset, y + inset]);
}

function pathData(vertices) {
  return `M${vertices.map(([vx, vy]) => `${vx},${vy}`).join('L')}Z`;
}

// Whether the whole cone sits on the baffle: checks points round its rim,
// which works for any outline shape, not just rectangles.
function driverFitsOnBaffle(project, vertices = projectOutlineMm(project)) {
  const r = project.driverDiameterMm / 2;
  const x = project.driverOffsetXMm;
  const y = project.driverOffsetYMm;
  if (!pointInPolygon(x, y, vertices)) return false;
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * 2 * Math.PI;
    if (!pointInPolygon(x + r * Math.cos(angle), y + r * Math.sin(angle), vertices)) return false;
  }
  return true;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) node.setAttribute(key, value);
  return node;
}

// A draggable top-down view of the baffle: lets you reposition the driver by
// dragging, nudging with arrow keys, or typing in the numeric fields (both
// directions stay in sync). viewBox is set to the baffle's own mm
// dimensions, so SVG handles the pixel scaling and all the geometry below is
// just plain millimetres.
function createBaffleView({ onDrag }) {
  const outline = svgEl('path', { class: 'baffle-outline' });
  const crosshairX = svgEl('line', { class: 'driver-crosshair' });
  const crosshairY = svgEl('line', { class: 'driver-crosshair' });
  const handle = svgEl('circle', { class: 'driver-handle', tabindex: '0', role: 'slider', 'aria-label': 'Driver position' });
  // Shows which way the listener is when off axis: the listener's position
  // projected onto the baffle plane, drawn as a line from the driver centre.
  const listenerLine = svgEl('line', { class: 'listener-direction' });
  const svg = svgEl('svg', { class: 'baffle-view' });
  const profileLine = svgEl('path', { class: 'profile-start' });
  svg.append(outline, profileLine, crosshairX, crosshairY, listenerLine, handle);

  let widthMm = 1;
  let heightMm = 1;
  let radiusMm = 1;

  // Uses the SVG's own screen transform rather than its bounding box, so it
  // stays right when the drawing is letterboxed inside a fixed-size view
  // (the wide-screen layout gives the view a fixed height).
  function clientPointToMm(clientX, clientY) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function startDrag(pointerEvent) {
    pointerEvent.preventDefault();
    handle.setPointerCapture(pointerEvent.pointerId);
    handle.focus();
    const move = (e) => onDrag(clientPointToMm(e.clientX, e.clientY));
    move(pointerEvent);
    handle.addEventListener('pointermove', move);
    handle.addEventListener(
      'pointerup',
      () => handle.removeEventListener('pointermove', move),
      { once: true }
    );
  }
  handle.addEventListener('pointerdown', startDrag);

  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 5 : 1;
    const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const delta = deltas[e.key];
    if (!delta) return;
    e.preventDefault();
    onDrag({ x: handle._mmX + delta[0], y: handle._mmY + delta[1] });
  });

  function update(project) {
    widthMm = project.baffleWidthMm;
    heightMm = project.baffleHeightMm;
    radiusMm = project.driverDiameterMm / 2;
    svg.setAttribute('viewBox', `0 0 ${widthMm} ${heightMm}`);
    const vertices = projectOutlineMm(project);
    outline.setAttribute('d', pathData(vertices));
    const profileVertices = profileStartOutlineMm(project);
    profileLine.setAttribute('d', profileVertices ? pathData(profileVertices) : '');

    const x = project.driverOffsetXMm;
    const y = project.driverOffsetYMm;
    handle._mmX = x;
    handle._mmY = y;
    handle.setAttribute('cx', x);
    handle.setAttribute('cy', y);
    // A point source (0 mm cone) still needs something visible to drag.
    handle.setAttribute('r', Math.max(radiusMm, Math.max(widthMm, heightMm) * 0.015));
    handle.setAttribute('aria-valuetext', `${x.toFixed(0)}mm from left, ${y.toFixed(0)}mm from top`);
    crosshairX.setAttribute('x1', 0);
    crosshairX.setAttribute('x2', widthMm);
    crosshairX.setAttribute('y1', y);
    crosshairX.setAttribute('y2', y);
    crosshairY.setAttribute('x1', x);
    crosshairY.setAttribute('x2', x);
    crosshairY.setAttribute('y1', 0);
    crosshairY.setAttribute('y2', heightMm);

    const h = (project.listenAngleHDeg * Math.PI) / 180;
    const v = (project.listenAngleVDeg * Math.PI) / 180;
    // Fixed length outside the cone, pointing the way the listener is
    // offset, so even small angles are visible beyond the driver outline.
    const dirX = Math.sin(h) * Math.cos(v);
    const dirY = -Math.sin(v);
    const dirLength = Math.hypot(dirX, dirY) || 1;
    const start = radiusMm;
    const end = radiusMm + Math.max(widthMm, heightMm) * 0.25;
    listenerLine.setAttribute('x1', x + (start * dirX) / dirLength);
    listenerLine.setAttribute('y1', y + (start * dirY) / dirLength);
    listenerLine.setAttribute('x2', x + (end * dirX) / dirLength);
    listenerLine.setAttribute('y2', y + (end * dirY) / dirLength);
    listenerLine.style.display = h === 0 && v === 0 ? 'none' : '';

    let warning = null;
    if (!driverFitsOnBaffle(project, vertices)) warning = 'The driver overlaps the baffle edge.';
    else if (profileVertices && !driverFitsOnBaffle(project, profileVertices)) {
      warning = `The driver overlaps the ${project.edgeProfile === 'chamfer' ? 'chamfer' : 'roundover'}, which the model can’t represent.`;
    }
    handle.setAttribute('stroke-dasharray', warning ? '3 2' : 'none');
    return warning;
  }

  return { element: svg, update };
}

function App() {
  let project = loadProject();
  const inputs = {};

  const shapeSelect = el(
    'select',
    { id: 'field-baffleShape' },
    Object.entries(BAFFLE_SHAPES).map(([value, label]) => el('option', { value }, label))
  );
  shapeSelect.value = project.baffleShape;
  shapeSelect.addEventListener('change', recompute);
  const shapeField = el('label', [
    'Shape',
    shapeSelect,
    el('small.hint', 'Make width and height equal for a circle'),
  ]);

  const profileSelect = el(
    'select',
    { id: 'field-edgeProfile' },
    Object.entries(EDGE_PROFILES).map(([value, label]) => el('option', { value }, label))
  );
  profileSelect.value = project.edgeProfile;
  profileSelect.addEventListener('change', recompute);
  const profileField = el('label', [
    'Profile',
    profileSelect,
    el('small.hint', 'Applies all the way round. Approximate: an extension of the edge model, see the note below the charts'),
  ]);

  const fieldsets = FIELD_GROUPS.map(({ legend, fields }) =>
    el('fieldset', [
      el('legend', legend),
      el('div.field-grid', [
        ...(legend === 'Baffle' ? [shapeField] : []),
        ...(legend === 'Front edge' ? [profileField] : []),
        ...fields.map(({ key, label, min, max, hint }) => {
          const input = el('input', { type: 'number', min, max, step: 'any', value: project[key], id: `field-${key}` });
          input.addEventListener('input', recompute);
          inputs[key] = input;
          return el('label', [label, input, el('small.hint', hint)]);
        }),
      ]),
    ])
  );

  const familyCheckbox = el('input', { type: 'checkbox', checked: project.showOffAxisFamily, id: 'field-showOffAxisFamily' });
  familyCheckbox.addEventListener('change', recompute);
  const familyToggle = el('label.checkbox', [
    familyCheckbox,
    ` Also show ${FAMILY_ANGLES_DEG.join('°, ')}° horizontal`,
  ]);
  const responseHeading = el('h2', responseTitle(project));

  const referenceSelect = el(
    'select',
    { id: 'field-reference' },
    Object.entries(REFERENCES).map(([value, { label }]) => el('option', { value }, label))
  );
  referenceSelect.value = project.reference;
  referenceSelect.addEventListener('change', recompute);
  const referenceField = el('label', [
    'Show gain relative to',
    referenceSelect,
    el('small.hint', 'Infinite baffle: 0 dB is the driver in an endless wall. Full space: 0 dB is the driver with no baffle at all (free field).'),
  ]);

  const nameInput = el('input', { type: 'text', value: project.name, id: 'field-name' });
  const errorBox = el('p.error-text', { style: { display: 'none' } });
  const edgeWarning = el('p.error-text', { style: { display: 'none' } }, 'The driver overlaps the baffle edge.');

  const chartContainer = el('div');
  const phaseChartContainer = el('div');
  let chart;
  let phaseChart;
  const stepChartContainer = el('div');
  const impulseChartContainer = el('div');
  let stepChart;
  let impulseChart;
  // The pinned trace is kept as a snapshot of the design, not of the curve,
  // so it is recomputed with the current reference and stays comparable.
  let pinnedProject = null;
  let pinnedLabel = el('span', 'No trace pinned');

  const baffleView = createBaffleView({
    onDrag: (mm) => {
      const margin = project.driverDiameterMm / 2;
      const x = Math.max(margin, Math.min(project.baffleWidthMm - margin, mm.x));
      const y = Math.max(margin, Math.min(project.baffleHeightMm - margin, mm.y));
      // On curved outlines the box clamp above isn't enough: don't let the
      // driver centre be dragged off the baffle altogether.
      if (!pointInPolygon(x, y, projectOutlineMm(project))) return;
      inputs.driverOffsetXMm.value = x.toFixed(0);
      inputs.driverOffsetYMm.value = y.toFixed(0);
      recompute();
    },
  });

  function recompute() {
    for (const { key, label, min, max } of FIELDS) {
      const value = Number(inputs[key].value);
      if (!Number.isFinite(value) || value < (min ?? -Infinity) || value > (max ?? Infinity)) {
        errorBox.textContent =
          max === undefined ? `${label} must be a number ≥ ${min}` : `${label} must be between ${min} and ${max}`;
        errorBox.style.display = '';
        return;
      }
      project[key] = value;
    }
    project.name = nameInput.value;
    project.showOffAxisFamily = familyCheckbox.checked;
    project.reference = referenceSelect.value;
    project.baffleShape = shapeSelect.value;
    inputs.cornerRadiusMm.disabled = project.baffleShape !== 'rectangle';
    project.edgeProfile = profileSelect.value;
    inputs.edgeProfileSizeMm.disabled = project.edgeProfile === 'sharp';
    errorBox.style.display = 'none';

    saveProject(project);
    try {
      const freqs = Array.from(FREQS);
      const empty = { gains: freqs.map(() => null), phases: freqs.map(() => null), time: null };
      const main = computeResponse(project);
      const warning = baffleView.update(project);
      edgeWarning.textContent = warning ?? '';
      edgeWarning.style.display = warning ? '' : 'none';
      responseHeading.textContent = responseTitle(project);
      const pinned = pinnedProject ? computeResponse({ ...pinnedProject, reference: project.reference }) : empty;
      const family = FAMILY_ANGLES_DEG.map((angle) => (project.showOffAxisFamily ? computeResponse(project, angle) : empty));
      chart.setData([freqs, main.gains, pinned.gains, ...family.map((f) => f.gains)]);
      phaseChart.setData([freqs, main.phases, pinned.phases, ...family.map((f) => f.phases)]);
      const { timeMs, steps, impulses } = alignTimeResponses([main.time, pinned.time, ...family.map((f) => f.time)]);
      stepChart.setData([timeMs, ...steps]);
      impulseChart.setData([timeMs, ...impulses]);
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.style.display = '';
    }
  }

  nameInput.addEventListener('input', recompute);

  const pinButton = el('button.secondary', { type: 'button' }, 'Pin this trace');
  pinButton.addEventListener('click', () => {
    pinnedProject = { ...project };
    pinnedLabel.textContent = `Pinned: ${project.name}`;
    recompute();
  });
  const clearPinButton = el('button.secondary', { type: 'button' }, 'Clear pinned trace');
  clearPinButton.addEventListener('click', () => {
    pinnedProject = null;
    pinnedLabel.textContent = 'No trace pinned';
    recompute();
  });

  const frdButton = el('button.secondary', { type: 'button' }, 'Export response (.frd)');
  frdButton.addEventListener('click', () => downloadFrd(project));

  const exportButton = el('button', { type: 'button' }, 'Export project (.json)');
  exportButton.addEventListener('click', () => downloadJson(project));

  function applyProject(parsed) {
    project = { ...DEFAULT_PROJECT, ...parsed };
    nameInput.value = project.name;
    for (const { key } of FIELDS) inputs[key].value = project[key];
    familyCheckbox.checked = project.showOffAxisFamily;
    referenceSelect.value = project.reference;
    shapeSelect.value = project.baffleShape;
    profileSelect.value = project.edgeProfile;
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

  // On wide screens (see .diffraction-top in app.css) the inputs sit in a
  // left column and the baffle view + response chart stay in view beside
  // them while you scroll; phase, step/impulse and notes go full width below.
  const root = el('div', [
    el('div.diffraction-top', [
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
      el('div.diffraction-live', [
        el('div.chart-panel', [
          el('h2', 'Baffle layout'),
          baffleView.element,
          el('p.baffle-view-caption', 'Drag the driver to reposition it, or use arrow keys (hold Shift to move faster) once it has focus.'),
          edgeWarning,
        ]),
        el('div.chart-panel', [
          responseHeading,
          referenceField,
          chartContainer,
          familyToggle,
          el('div.actions', [pinButton, clearPinButton, pinnedLabel]),
        ]),
      ]),
    ]),
    el('div.chart-panel', [
      el('h2', 'Phase'),
      el(
        'p.baffle-view-caption',
        'The extra phase diffraction adds on top of the direct sound. Export it with the magnitude as an .frd file to multiply onto a driver response in VituixCAD, XSim or the crossover tool.'
      ),
      phaseChartContainer,
      el('div.actions', [frdButton]),
    ]),
    el('div.chart-panel', [
      el('h2', 'Step and impulse response'),
      el(
        'p.baffle-view-caption',
        'Time 0 is when the direct sound arrives. The step response jumps to full level, then drops as sound from the edge arrives, inverted and at half strength, settling at half level (−6 dB): the baffle step, seen in time. A smooth slope means edge sound spread out in time; sharp drops mean lots of edge arriving at once, which is what causes strong ripple.'
      ),
      stepChartContainer,
      el('h3', 'Impulse response: edge arrivals'),
      el(
        'p.baffle-view-caption',
        'When the edge sound arrives and how strongly. The direct sound’s spike at 0 ms is left off so the edge part is visible; it is lightly smoothed (about a 15 kHz bandwidth).'
      ),
      impulseChartContainer,
    ]),
    el('div.chart-panel', [
      el('h3', 'About the model'),
      el(
        'p.baffle-view-caption',
        'Edge diffraction uses Vanderkooy’s simple edge-source model: the baffle edge re-radiates at half strength with inverted polarity. It ignores the cabinet’s sides and depth, and the edge radiates equally in all directions, so curves far off axis are less reliable than on axis.'
      ),
      el(
        'p.baffle-view-caption',
        'Roundovers and chamfers are an extension of that model, not part of it: the edge’s half-strength source is shared between the bends of the profile in proportion to how far each one turns (two equal bends for a 45° chamfer, many small ones round a roundover). It keeps the full baffle step at low frequencies and smooths the ripple once the profile is a sizeable part of a wavelength, as real roundovers do, but treat the exact amount as an estimate and compare with measurements or VituixCAD.'
      ),
    ]),
  ]);

  mount(document.getElementById('app'), root);

  const theme = chartTheme();
  function makeChart(container, yLabel, height, yRange, xAxis = 'frequency') {
    const isTime = xAxis === 'time';
    const u = new uPlot(
      {
        width: container.clientWidth,
        height,
        scales: {
          x: isTime ? { time: false } : { time: false, distr: 3 /* log */ },
          ...(yRange ? { y: { range: yRange } } : {}),
        },
        axes: [
          {
            label: isTime ? 'Time after the direct sound (ms)' : 'Frequency (Hz)',
            ...(isTime ? {} : { values: (_u, vals) => vals.map((v) => (v >= 1000 ? `${v / 1000}k` : v)) }),
            stroke: theme.inkMuted,
            grid: { stroke: theme.border, width: 1 },
            font: `12px ${theme.fontSans}`,
          },
          {
            label: yLabel,
            stroke: theme.inkMuted,
            grid: { stroke: theme.border, width: 1 },
            font: `12px ${theme.fontSans}`,
          },
        ],
        series: [
          {},
          { label: 'Response', stroke: theme.accent, width: 2 },
          { label: 'Pinned', stroke: theme.inkMuted, width: 1, dash: [4, 3] },
          ...FAMILY_ANGLES_DEG.map((angle, i) => ({ label: `${angle}° H`, stroke: theme.series[i], width: 1.5 })),
        ],
      },
      [[1, 2], [0, 0], [null, null], ...FAMILY_ANGLES_DEG.map(() => [null, null])],
      container
    );
    new ResizeObserver(([entry]) => u.setSize({ width: entry.contentRect.width, height })).observe(container);
    return u;
  }
  chart = makeChart(chartContainer, 'Gain (dB)', 360);
  // Diffraction phase can never leave +/-30 degrees (see src/diffraction.js),
  // so a fixed scale keeps the curve from jumping around while dragging.
  phaseChart = makeChart(phaseChartContainer, 'Phase (degrees)', 220, [-30, 30]);
  stepChart = makeChart(stepChartContainer, 'Step (relative level)', 260, null, 'time');
  impulseChart = makeChart(impulseChartContainer, 'Edge arrivals (per ms)', 220, null, 'time');

  recompute();
}

App();
