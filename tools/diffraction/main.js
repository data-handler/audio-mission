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
import {
  DIFFRACTION_KIND as KIND,
  defaultDiffractionProject,
  defaultDriver,
  driverModelParams,
  migrateDiffractionProject,
} from '../../src/diffraction-project.js';
import { formatFrd } from '../../src/measurement-import.js';
import { createExplainView } from './explain-view.js';
import { chartTheme, seriesCssColor } from '../../src/chart-theme.js';
import { createProjectLibraryPanel } from '../../src/project-library-panel.js';

const DEFAULT_PROJECT = defaultDiffractionProject();
const MAX_DRIVERS = 4; // one per chart series colour token (--color-series-1..4)

// Horizontal angles drawn by the "off-axis family" overlay, for the selected
// driver, in its colour with a different dash pattern each.
const FAMILY_ANGLES_DEG = [15, 30, 45, 60];
const FAMILY_DASHES = [[8, 3], [4, 3], [2, 3], [8, 3, 2, 3]];

// Numeric fields stored at the top level of the project.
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
    legend: 'Listening position',
    fields: [
      { key: 'listenDistanceMm', label: 'Distance (mm)', min: 100, hint: 'From the listening axis point on the baffle' },
      { key: 'listenAngleHDeg', label: 'Horizontal angle (°)', min: -89, max: 89, hint: 'Off axis left/right; positive is towards the right edge' },
      { key: 'listenAngleVDeg', label: 'Vertical angle (°)', min: -89, max: 89, hint: 'Off axis up/down; positive is towards the top edge' },
      { key: 'listenAxisXMm', label: 'Axis from left (mm)', min: 0, hint: 'The point on the baffle distance and angles are measured from — usually the tweeter' },
      { key: 'listenAxisYMm', label: 'Axis from top (mm)', min: 0, hint: '' },
    ],
  },
];
const FIELDS = FIELD_GROUPS.flatMap((g) => g.fields);

// Numeric fields of the selected driver.
const DRIVER_FIELDS = [
  { key: 'offsetXMm', label: 'Offset from left (mm)', min: 0, hint: 'Driver centre to the left edge' },
  { key: 'offsetYMm', label: 'Offset from top (mm)', min: 0, hint: 'Driver centre to the top edge' },
  { key: 'diameterMm', label: 'Cone diameter (mm)', min: 0, hint: 'Softens ripple vs. treating the driver as a point source (0)' },
];

function loadProject() {
  try {
    const saved = localStorage.getItem('diffraction-project');
    if (!saved) return structuredClone(DEFAULT_PROJECT);
    const parsed = JSON.parse(saved);
    if (parsed.kind !== KIND) return structuredClone(DEFAULT_PROJECT);
    return migrateDiffractionProject(parsed);
  } catch {
    return structuredClone(DEFAULT_PROJECT);
  }
}

function saveProject(project) {
  localStorage.setItem('diffraction-project', JSON.stringify(project));
}

function downloadText(text, fileName, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: fileName });
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const safeFileName = (name) => (name || 'baffle').replace(/[\\/:*?"<>|]+/g, '-');

const FREQS = logSpace(20, 20000, 400);

function computeResponse(project, driverIndex, horizontalAngleDeg = project.listenAngleHDeg) {
  const params = driverModelParams(project, driverIndex, { horizontalAngleDeg });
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

function downloadFrd(project, driverIndex) {
  const driver = project.drivers[driverIndex];
  const { gains, phases } = computeResponse(project, driverIndex);
  const angles = `${project.listenAngleHDeg}° H, ${project.listenAngleVDeg}° V`;
  const text = formatFrd(FREQS, gains, phases, [
    `Baffle diffraction: ${project.name} - ${driver.name}`,
    `Baffle: ${BAFFLE_SHAPES[project.baffleShape]} ${project.baffleWidthMm} x ${project.baffleHeightMm} mm${
      project.baffleShape === 'rectangle' && project.cornerRadiusMm > 0 ? `, ${project.cornerRadiusMm} mm corner radius` : ''
    }; edge: ${EDGE_PROFILES[project.edgeProfile]}${project.edgeProfile === 'sharp' ? '' : ` ${project.edgeProfileSizeMm} mm`}`,
    `Driver ${driver.name}: ${driver.diameterMm} mm at ${driver.offsetXMm} mm from left, ${driver.offsetYMm} mm from top`,
    `Listener ${project.listenDistanceMm} mm at ${angles} from the axis at ${project.listenAxisXMm} mm from left, ${project.listenAxisYMm} mm from top; reference: ${REFERENCES[project.reference].label}`,
    'Diffraction transfer function only (excess phase, no propagation delay): multiply onto a driver response',
    'Generated by tools.audiomission.co.uk (Vanderkooy edge-diffraction model)',
  ]);
  downloadText(
    text,
    `${safeFileName(project.name)} ${safeFileName(driver.name)} ${project.listenAngleHDeg}H ${project.listenAngleVDeg}V.frd`,
    'text/plain'
  );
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

// Whether the whole cone sits inside the outline: checks points round its
// rim, which works for any outline shape, not just rectangles.
function driverFitsInside(driver, vertices) {
  const r = driver.diameterMm / 2;
  const x = driver.offsetXMm;
  const y = driver.offsetYMm;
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

// A draggable top-down view of the baffle: every driver can be dragged or
// nudged with the arrow keys (which also selects it); the numeric fields
// stay in sync both ways. viewBox is set to the baffle's own mm dimensions,
// so SVG handles the pixel scaling and all the geometry below is just plain
// millimetres. The listening axis is drawn as a small target, with a line
// showing which way the listener is when off axis.
function createBaffleView({ onDrag }) {
  const outline = svgEl('path', { class: 'baffle-outline' });
  const profileLine = svgEl('path', { class: 'profile-start' });
  const crosshairX = svgEl('line', { class: 'driver-crosshair' });
  const crosshairY = svgEl('line', { class: 'driver-crosshair' });
  const listenerLine = svgEl('line', { class: 'listener-direction' });
  const axisMarker = svgEl('g', { class: 'listen-axis' });
  const axisRing = svgEl('circle');
  const axisH = svgEl('line');
  const axisV = svgEl('line');
  axisMarker.append(axisRing, axisH, axisV);
  const handlesGroup = svgEl('g');
  const svg = svgEl('svg', { class: 'baffle-view' });
  svg.append(outline, profileLine, crosshairX, crosshairY, listenerLine, handlesGroup, axisMarker);
  let handles = [];

  // Uses the SVG's own screen transform rather than its bounding box, so it
  // stays right when the drawing is letterboxed inside a fixed-size view
  // (the wide-screen layout gives the view a fixed height).
  function clientPointToMm(clientX, clientY) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function makeHandle(index) {
    const handle = svgEl('circle', { class: 'driver-handle', tabindex: '0', role: 'slider' });
    handle.addEventListener('pointerdown', (pointerEvent) => {
      pointerEvent.preventDefault();
      handle.setPointerCapture(pointerEvent.pointerId);
      handle.focus();
      const move = (e) => onDrag(index, clientPointToMm(e.clientX, e.clientY));
      move(pointerEvent);
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', () => handle.removeEventListener('pointermove', move), { once: true });
    });
    handle.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 5 : 1;
      const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const delta = deltas[e.key];
      if (!delta) return;
      e.preventDefault();
      onDrag(index, { x: handle._mmX + delta[0], y: handle._mmY + delta[1] });
    });
    return handle;
  }

  function update(project) {
    const widthMm = project.baffleWidthMm;
    const heightMm = project.baffleHeightMm;
    const scale = Math.max(widthMm, heightMm);
    svg.setAttribute('viewBox', `0 0 ${widthMm} ${heightMm}`);
    const vertices = projectOutlineMm(project);
    outline.setAttribute('d', pathData(vertices));
    const profileVertices = profileStartOutlineMm(project);
    profileLine.setAttribute('d', profileVertices ? pathData(profileVertices) : '');

    if (handles.length !== project.drivers.length) {
      const focusedIndex = handles.indexOf(document.activeElement);
      handles.forEach((h) => h.remove());
      handles = project.drivers.map((_, i) => makeHandle(i));
      handlesGroup.append(...handles);
      if (focusedIndex >= 0 && handles[focusedIndex]) handles[focusedIndex].focus();
    }

    const problems = [];
    project.drivers.forEach((driver, i) => {
      const handle = handles[i];
      const x = driver.offsetXMm;
      const y = driver.offsetYMm;
      handle._mmX = x;
      handle._mmY = y;
      handle.setAttribute('cx', x);
      handle.setAttribute('cy', y);
      // A point source (0 mm cone) still needs something visible to drag.
      handle.setAttribute('r', Math.max(driver.diameterMm / 2, scale * 0.015));
      handle.style.stroke = seriesCssColor(i);
      handle.classList.toggle('selected', i === project.selectedDriver);
      handle.setAttribute('aria-label', `${driver.name} position`);
      handle.setAttribute('aria-valuetext', `${x.toFixed(0)}mm from left, ${y.toFixed(0)}mm from top`);

      let problem = null;
      if (!driverFitsInside(driver, vertices)) problem = `${driver.name} overlaps the baffle edge.`;
      else if (profileVertices && !driverFitsInside(driver, profileVertices)) {
        problem = `${driver.name} overlaps the ${project.edgeProfile === 'chamfer' ? 'chamfer' : 'roundover'}, which the model can’t represent.`;
      }
      handle.setAttribute('stroke-dasharray', problem ? '3 2' : 'none');
      if (problem) problems.push(problem);
    });
    // Keep the selected driver on top so it's the one you grab where drivers overlap.
    const selectedHandle = handles[project.selectedDriver];
    if (selectedHandle && handlesGroup.lastChild !== selectedHandle) handlesGroup.append(selectedHandle);

    const selected = project.drivers[project.selectedDriver];
    crosshairX.setAttribute('x1', 0);
    crosshairX.setAttribute('x2', widthMm);
    crosshairX.setAttribute('y1', selected.offsetYMm);
    crosshairX.setAttribute('y2', selected.offsetYMm);
    crosshairY.setAttribute('x1', selected.offsetXMm);
    crosshairY.setAttribute('x2', selected.offsetXMm);
    crosshairY.setAttribute('y1', 0);
    crosshairY.setAttribute('y2', heightMm);

    const ax = project.listenAxisXMm;
    const ay = project.listenAxisYMm;
    const markerR = scale * 0.022;
    axisRing.setAttribute('cx', ax);
    axisRing.setAttribute('cy', ay);
    axisRing.setAttribute('r', markerR);
    axisH.setAttribute('x1', ax - markerR * 1.6);
    axisH.setAttribute('x2', ax + markerR * 1.6);
    axisH.setAttribute('y1', ay);
    axisH.setAttribute('y2', ay);
    axisV.setAttribute('x1', ax);
    axisV.setAttribute('x2', ax);
    axisV.setAttribute('y1', ay - markerR * 1.6);
    axisV.setAttribute('y2', ay + markerR * 1.6);

    const h = (project.listenAngleHDeg * Math.PI) / 180;
    const v = (project.listenAngleVDeg * Math.PI) / 180;
    // Fixed length, pointing the way the listener is offset from the axis,
    // so even small angles are visible.
    const dirX = Math.sin(h) * Math.cos(v);
    const dirY = -Math.sin(v);
    const dirLength = Math.hypot(dirX, dirY) || 1;
    const start = markerR * 1.6;
    const end = start + scale * 0.25;
    listenerLine.setAttribute('x1', ax + (start * dirX) / dirLength);
    listenerLine.setAttribute('y1', ay + (start * dirY) / dirLength);
    listenerLine.setAttribute('x2', ax + (end * dirX) / dirLength);
    listenerLine.setAttribute('y2', ay + (end * dirY) / dirLength);
    listenerLine.style.display = h === 0 && v === 0 ? 'none' : '';

    return problems;
  }

  return { element: svg, update };
}

function numberField({ key, label, min, max, hint }, value, onInput) {
  const input = el('input', { type: 'number', min, max, step: 'any', value, id: `field-${key}` });
  input.addEventListener('input', onInput);
  return { input, label: el('label', [label, input, hint ? el('small.hint', hint) : null].filter(Boolean)) };
}

function App() {
  let project = loadProject();
  const inputs = {};
  const driverInputs = {};

  const errorBox = el('p.error-text', { style: { display: 'none' } });
  function showError(message) {
    errorBox.textContent = message;
    errorBox.style.display = message ? '' : 'none';
  }

  const shapeSelect = el(
    'select',
    { id: 'field-baffleShape' },
    Object.entries(BAFFLE_SHAPES).map(([value, label]) => el('option', { value }, label))
  );
  shapeSelect.addEventListener('change', recompute);
  const shapeField = el('label', ['Shape', shapeSelect, el('small.hint', 'Make width and height equal for a circle')]);

  const profileSelect = el(
    'select',
    { id: 'field-edgeProfile' },
    Object.entries(EDGE_PROFILES).map(([value, label]) => el('option', { value }, label))
  );
  profileSelect.addEventListener('change', recompute);
  const profileField = el('label', [
    'Profile',
    profileSelect,
    el('small.hint', 'Applies all the way round. Approximate: an extension of the edge model, see the note below the charts'),
  ]);

  // --- Drivers: pick one to edit, add/remove, name and position it ---
  const driverSelect = el('select', { id: 'field-selectedDriver' });
  driverSelect.addEventListener('change', () => selectDriver(Number(driverSelect.value)));
  const driverSwatch = el('span.series-swatch');
  const driverNameInput = el('input', { type: 'text', id: 'field-driverName' });
  driverNameInput.addEventListener('input', () => {
    project.drivers[project.selectedDriver].name = driverNameInput.value || `Driver ${project.selectedDriver + 1}`;
    refreshDriverSelect();
    recompute();
  });
  const driverFieldLabels = DRIVER_FIELDS.map((field) => {
    const { input, label } = numberField(field, '', recompute);
    driverInputs[field.key] = input;
    return label;
  });
  const addDriverButton = el('button.secondary', { type: 'button' }, 'Add driver');
  addDriverButton.addEventListener('click', () => {
    if (project.drivers.length >= MAX_DRIVERS) return;
    // Same size and column as the last driver, just below it, kept on the
    // baffle (it can still overlap another driver: drag it where it goes).
    const last = project.drivers[project.drivers.length - 1];
    const r = last.diameterMm / 2;
    const lowest = r + 5;
    const highest = project.baffleHeightMm - r - 5;
    const wanted = last.offsetYMm + Math.max(40, last.diameterMm + 10);
    project.drivers.push(
      defaultDriver(`Driver ${project.drivers.length + 1}`, {
        offsetXMm: last.offsetXMm,
        offsetYMm: Math.round(highest >= lowest ? Math.min(highest, Math.max(lowest, wanted)) : project.baffleHeightMm / 2),
        diameterMm: last.diameterMm,
      })
    );
    selectDriver(project.drivers.length - 1);
  });
  const removeDriverButton = el('button.secondary', { type: 'button' }, 'Remove this driver');
  removeDriverButton.addEventListener('click', () => {
    if (project.drivers.length <= 1) return;
    project.drivers.splice(project.selectedDriver, 1);
    selectDriver(Math.min(project.selectedDriver, project.drivers.length - 1));
  });
  const axisToDriverButton = el('button.secondary', { type: 'button' }, 'Put the listening axis on this driver');
  axisToDriverButton.addEventListener('click', () => {
    const d = project.drivers[project.selectedDriver];
    inputs.listenAxisXMm.value = d.offsetXMm;
    inputs.listenAxisYMm.value = d.offsetYMm;
    recompute();
  });

  function refreshDriverSelect() {
    driverSelect.replaceChildren(...project.drivers.map((d, i) => el('option', { value: i }, `${i + 1}. ${d.name}`)));
    driverSelect.value = String(project.selectedDriver);
    driverSwatch.style.background = seriesCssColor(project.selectedDriver);
    addDriverButton.disabled = project.drivers.length >= MAX_DRIVERS;
    removeDriverButton.disabled = project.drivers.length <= 1;
  }

  function fillDriverInputs() {
    const d = project.drivers[project.selectedDriver];
    driverNameInput.value = d.name;
    for (const { key } of DRIVER_FIELDS) driverInputs[key].value = d[key];
  }

  function selectDriver(index) {
    project.selectedDriver = index;
    refreshDriverSelect();
    fillDriverInputs();
    recompute();
  }

  const driverFieldset = el('fieldset', [
    el('legend', 'Drivers'),
    el('div.field-grid', [
      el('label', ['Editing', el('span.driver-picker', [driverSwatch, driverSelect]), el('small.hint', `Up to ${MAX_DRIVERS} drivers on one baffle`)]),
      el('label', ['Name', driverNameInput]),
      ...driverFieldLabels,
    ]),
    el('div.actions', [addDriverButton, removeDriverButton, axisToDriverButton]),
  ]);

  const fieldsets = FIELD_GROUPS.map(({ legend, fields }) =>
    el('fieldset', [
      el('legend', legend),
      el('div.field-grid', [
        ...(legend === 'Baffle' ? [shapeField] : []),
        ...(legend === 'Front edge' ? [profileField] : []),
        ...fields.map((field) => {
          const { input, label } = numberField(field, project[field.key], recompute);
          inputs[field.key] = input;
          return label;
        }),
      ]),
    ])
  );
  // Drivers go after the baffle and its edge, before the listening position.
  fieldsets.splice(2, 0, driverFieldset);

  const familyCheckbox = el('input', { type: 'checkbox', id: 'field-showOffAxisFamily' });
  familyCheckbox.addEventListener('change', recompute);
  const familyToggle = el('label.checkbox', [familyCheckbox, ` Also show ${FAMILY_ANGLES_DEG.join('°, ')}° horizontal for the selected driver`]);
  const responseHeading = el('h2', responseTitle(project));

  const referenceSelect = el(
    'select',
    { id: 'field-reference' },
    Object.entries(REFERENCES).map(([value, { label }]) => el('option', { value }, label))
  );
  referenceSelect.addEventListener('change', recompute);
  const referenceField = el('label', [
    'Show gain relative to',
    referenceSelect,
    el('small.hint', 'Infinite baffle: 0 dB is the driver in an endless wall. Full space: 0 dB is the driver with no baffle at all (free field).'),
  ]);

  const nameInput = el('input', { type: 'text', value: project.name, id: 'field-name' });
  const edgeWarning = el('p.error-text', { style: { display: 'none' } });

  const charts = {
    gain: { container: el('div'), yLabel: 'Gain (dB)', height: 360 },
    // Diffraction phase can never leave +/-30 degrees (see src/diffraction.js),
    // so a fixed scale keeps the curve from jumping around while dragging.
    phase: { container: el('div'), yLabel: 'Phase (degrees)', height: 220, yRange: [-30, 30] },
    step: { container: el('div'), yLabel: 'Step (relative level)', height: 260, xAxis: 'time' },
    impulse: { container: el('div'), yLabel: 'Edge arrivals (per ms)', height: 220, xAxis: 'time' },
  };
  let chartsKey = null;

  // "Explain this": the frequency it's showing is marked on the frequency
  // charts, and the time it's at on the time charts.
  const explainView = createExplainView({
    onFrequencyChange: () => {
      charts.gain.u?.redraw(false, false);
      charts.phase.u?.redraw(false, false);
    },
    onTimeChange: () => {
      charts.step.u?.redraw(false, false);
      charts.impulse.u?.redraw(false, false);
    },
  });
  function markerHook(getValue) {
    return (u) => {
      const value = getValue();
      if (value === null || value === undefined) return;
      const x = Math.round(u.valToPos(value, 'x', true));
      if (x < u.bbox.left || x > u.bbox.left + u.bbox.width) return;
      const ctx = u.ctx;
      ctx.save();
      ctx.strokeStyle = theme.ink(u);
      ctx.lineWidth = 1.5 * devicePixelRatio;
      ctx.setLineDash([3 * devicePixelRatio, 3 * devicePixelRatio]);
      ctx.beginPath();
      ctx.moveTo(x, u.bbox.top);
      ctx.lineTo(x, u.bbox.top + u.bbox.height);
      ctx.stroke();
      ctx.restore();
    };
  }

  // The pinned trace is kept as a snapshot of the design, not of the curve,
  // so it is recomputed with the current reference and stays comparable.
  // It shows that snapshot's selected driver.
  let pinnedProject = null;
  const pinnedLabel = el('span', 'No trace pinned');

  const baffleView = createBaffleView({
    onDrag: (index, mm) => {
      const driver = project.drivers[index];
      const margin = driver.diameterMm / 2;
      const x = Math.max(margin, Math.min(project.baffleWidthMm - margin, mm.x));
      const y = Math.max(margin, Math.min(project.baffleHeightMm - margin, mm.y));
      // On curved outlines the box clamp above isn't enough: don't let the
      // driver centre be dragged off the baffle altogether.
      if (!pointInPolygon(x, y, projectOutlineMm(project))) return;
      // Keep the listening axis on a driver that's being dragged if it was on it.
      const axisOnDriver = project.listenAxisXMm === driver.offsetXMm && project.listenAxisYMm === driver.offsetYMm;
      if (index !== project.selectedDriver) {
        project.selectedDriver = index;
        refreshDriverSelect();
      }
      driver.offsetXMm = Math.round(x);
      driver.offsetYMm = Math.round(y);
      if (axisOnDriver) {
        inputs.listenAxisXMm.value = driver.offsetXMm;
        inputs.listenAxisYMm.value = driver.offsetYMm;
      }
      fillDriverInputs();
      recompute();
    },
  });

  function readNumber({ label, min, max }, input) {
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < (min ?? -Infinity) || value > (max ?? Infinity)) {
      throw new Error(max === undefined ? `${label} must be a number ≥ ${min}` : `${label} must be between ${min} and ${max}`);
    }
    return value;
  }

  const theme = chartTheme();
  function seriesConfig(selected) {
    return [
      {},
      ...project.drivers.map((d, i) => ({ label: d.name, stroke: theme.series[i], width: i === selected ? 2.5 : 1.5 })),
      { label: 'Pinned', stroke: theme.inkMuted, width: 1, dash: [4, 3] },
      ...(project.showOffAxisFamily
        ? FAMILY_ANGLES_DEG.map((angle, i) => ({ label: `${angle}° H`, stroke: theme.series[selected], width: 1, dash: FAMILY_DASHES[i] }))
        : []),
    ];
  }

  // Charts are rebuilt when their series change (drivers added, removed,
  // renamed or reselected, or the off-axis family toggled); otherwise only
  // their data is updated.
  function ensureCharts() {
    const key = JSON.stringify([project.drivers.map((d) => d.name), project.selectedDriver, project.showOffAxisFamily]);
    if (key === chartsKey) return;
    chartsKey = key;
    const series = seriesConfig(project.selectedDriver);
    for (const [name, chart] of Object.entries(charts)) {
      chart.u?.destroy();
      const isTime = chart.xAxis === 'time';
      chart.u = new uPlot(
        {
          width: chart.container.clientWidth || 600,
          height: chart.height,
          scales: {
            x: isTime ? { time: false } : { time: false, distr: 3 /* log */ },
            ...(chart.yRange ? { y: { range: chart.yRange } } : {}),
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
              label: chart.yLabel,
              stroke: theme.inkMuted,
              grid: { stroke: theme.border, width: 1 },
              font: `12px ${theme.fontSans}`,
            },
          ],
          series: series.map((s) => ({ ...s })),
          hooks: {
            draw: [markerHook(() => (chart.xAxis === 'time' ? explainView.timeMs : explainView.frequencyHz))],
            // Clicking the response chart picks the frequency to explain.
            ready:
              name === 'gain'
                ? [
                    (u) =>
                      u.over.addEventListener('click', () => {
                        if (u.cursor.idx != null) explainView.setFrequency(u.data[0][u.cursor.idx]);
                      }),
                  ]
                : [],
          },
        },
        series.map(() => [1, 2]).map((pair, i) => (i === 0 ? pair : [null, null])),
        chart.container
      );
      if (!chart.observer) {
        chart.observer = new ResizeObserver(([entry]) => chart.u?.setSize({ width: entry.contentRect.width, height: chart.height }));
        chart.observer.observe(chart.container);
      }
    }
  }

  function recompute() {
    try {
      for (const field of FIELDS) project[field.key] = readNumber(field, inputs[field.key]);
      const driver = project.drivers[project.selectedDriver];
      for (const field of DRIVER_FIELDS) driver[field.key] = readNumber(field, driverInputs[field.key]);
    } catch (err) {
      showError(err.message);
      return;
    }
    project.name = nameInput.value;
    project.showOffAxisFamily = familyCheckbox.checked;
    project.reference = referenceSelect.value;
    project.baffleShape = shapeSelect.value;
    inputs.cornerRadiusMm.disabled = project.baffleShape !== 'rectangle';
    project.edgeProfile = profileSelect.value;
    inputs.edgeProfileSizeMm.disabled = project.edgeProfile === 'sharp';
    showError(null);

    saveProject(project);
    try {
      if (!pointInPolygon(project.listenAxisXMm, project.listenAxisYMm, projectOutlineMm(project))) {
        throw new Error('The listening axis is off the baffle');
      }
      const problems = baffleView.update(project);
      edgeWarning.textContent = problems.join(' ');
      edgeWarning.style.display = problems.length ? '' : 'none';
      responseHeading.textContent = responseTitle(project);

      const freqs = Array.from(FREQS);
      const drivers = project.drivers.map((_, i) => computeResponse(project, i));
      const empty = { gains: freqs.map(() => null), phases: freqs.map(() => null), time: null };
      let pinned = empty;
      if (pinnedProject) {
        const snapshot = { ...pinnedProject, reference: project.reference };
        pinned = computeResponse(snapshot, snapshot.selectedDriver);
      }
      const family = project.showOffAxisFamily ? FAMILY_ANGLES_DEG.map((angle) => computeResponse(project, project.selectedDriver, angle)) : [];
      const curves = [...drivers, pinned, ...family];

      ensureCharts();
      charts.gain.u.setData([freqs, ...curves.map((c) => c.gains)]);
      charts.phase.u.setData([freqs, ...curves.map((c) => c.phases)]);
      const { timeMs, steps, impulses } = alignTimeResponses(curves.map((c) => c.time));
      charts.step.u.setData([timeMs, ...steps]);
      charts.impulse.u.setData([timeMs, ...impulses]);
      explainView.update(driverModelParams(project, project.selectedDriver));
    } catch (err) {
      showError(err.message);
    }
  }

  nameInput.addEventListener('input', recompute);

  const pinButton = el('button.secondary', { type: 'button' }, 'Pin selected driver');
  pinButton.addEventListener('click', () => {
    pinnedProject = structuredClone(project);
    pinnedLabel.textContent = `Pinned: ${project.drivers[project.selectedDriver].name}, ${responseTitle(project).toLowerCase()}`;
    recompute();
  });
  const clearPinButton = el('button.secondary', { type: 'button' }, 'Clear pinned trace');
  clearPinButton.addEventListener('click', () => {
    pinnedProject = null;
    pinnedLabel.textContent = 'No trace pinned';
    recompute();
  });

  const frdButton = el('button.secondary', { type: 'button' }, 'Export selected driver (.frd)');
  frdButton.addEventListener('click', () => downloadFrd(project, project.selectedDriver));

  const exportButton = el('button', { type: 'button' }, 'Export project (.json)');
  exportButton.addEventListener('click', () => downloadText(JSON.stringify(project, null, 2), `${project.name || 'baffle'}.json`, 'application/json'));

  function fillAllInputs() {
    nameInput.value = project.name;
    for (const { key } of FIELDS) inputs[key].value = project[key];
    familyCheckbox.checked = project.showOffAxisFamily;
    referenceSelect.value = project.reference;
    shapeSelect.value = project.baffleShape;
    profileSelect.value = project.edgeProfile;
    refreshDriverSelect();
    fillDriverInputs();
  }

  function applyProject(parsed) {
    project = migrateDiffractionProject(parsed);
    fillAllInputs();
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
          el(
            'p.baffle-view-caption',
            'Drag any driver to move it (that also selects it), or use the arrow keys once it has focus (Shift moves faster). The target marks the listening axis.'
          ),
          edgeWarning,
        ]),
        el('div.chart-panel', [
          responseHeading,
          referenceField,
          charts.gain.container,
          el(
            'p.baffle-view-caption',
            'One curve per driver: the diffraction each driver gets from this baffle, heard from the same listening position. The drivers’ own responses and the delay between them aren’t included — that’s for the crossover tool, which can apply these curves to your drivers.'
          ),
          familyToggle,
          el('div.actions', [pinButton, clearPinButton, pinnedLabel]),
        ]),
      ]),
    ]),
    explainView.element,
    el('div.chart-panel', [
      el('h2', 'Phase'),
      el(
        'p.baffle-view-caption',
        'The extra phase diffraction adds on top of the direct sound. Export it with the magnitude as an .frd file to multiply onto a driver response in VituixCAD or XSim, or pick this design in the crossover tool.'
      ),
      charts.phase.container,
      el('div.actions', [frdButton]),
    ]),
    el('div.chart-panel', [
      el('h2', 'Step and impulse response'),
      el(
        'p.baffle-view-caption',
        'Time 0 is when the direct sound arrives. The step response jumps to full level, then drops as sound from the edge arrives, inverted and at half strength, settling at half level (−6 dB): the baffle step, seen in time. A smooth slope means edge sound spread out in time; sharp drops mean lots of edge arriving at once, which is what causes strong ripple.'
      ),
      charts.step.container,
      el('h3', 'Impulse response: edge arrivals'),
      el(
        'p.baffle-view-caption',
        'When the edge sound arrives and how strongly. The direct sound’s spike at 0 ms is left off so the edge part is visible; it is lightly smoothed (about a 15 kHz bandwidth).'
      ),
      charts.impulse.container,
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
  fillAllInputs();
  recompute();

  // Another tab changed this tool's design (e.g. the cabinet designer's
  // "use this baffle" button, or this tool open twice): take it on, rather
  // than overwriting it with this tab's older copy on the next edit.
  window.addEventListener('storage', (event) => {
    if (event.key !== 'diffraction-project' || !event.newValue || event.newValue === JSON.stringify(project)) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (parsed.kind === KIND) applyProject(parsed);
    } catch {
      // ignore an unreadable value; this tab keeps its own design
    }
  });
}

App();
