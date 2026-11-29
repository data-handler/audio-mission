// The diffraction tool's "Explain this" panel: a picture of the edge-source
// model for the selected driver, at one frequency (which parts of the edge
// add to or cancel the direct sound, and the interference pattern in the
// room seen from above) and in time (where the edge sound is coming from as
// it arrives). The maths is in src/diffraction-explain.js; this file only
// draws it.
import { el } from '../../vendor/redom/redom.es.min.js';
import { baffleOutline } from '../../src/diffraction.js';
import { describeFrequency, edgeContributions, fieldMapDb } from '../../src/diffraction-explain.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

const MIN_HZ = 50;
const MAX_HZ = 10000;
const MAP_DB_RANGE = [-9, 4]; // colour scale for the room map, around 0 dB

const cssToken = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const formatHz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 2)} kHz` : `${f.toFixed(0)} Hz`);

/**
 * @param {{onTimeChange: (timeMs: number|null) => void, onFrequencyChange: (hz: number) => void}} callbacks
 *   so the main charts can draw their markers.
 */
export function createExplainView({ onTimeChange, onFrequencyChange }) {
  const state = { frequencyHz: 1000, timeMs: null, params: null, widthM: 0, heightM: 0, contributions: null, lastArrivalMs: 1, frame: 0 };

  // --- Controls ---
  const slider = el('input', { type: 'range', min: 0, max: 1000, step: 1, id: 'explain-frequency', 'aria-label': 'Frequency' });
  const frequencyLabel = el('strong.explain-frequency');
  const timeSlider = el('input', { type: 'range', min: 0, max: 1000, step: 1, id: 'explain-time', 'aria-label': 'Time after the direct sound' });
  const timeLabel = el('span.hint');
  const playButton = el('button.secondary', { type: 'button' }, 'Play the edge arriving');
  const description = el('p.explain-text');

  const toSlider = (hz) => Math.round((1000 * Math.log(hz / MIN_HZ)) / Math.log(MAX_HZ / MIN_HZ));
  const fromSlider = (v) => MIN_HZ * (MAX_HZ / MIN_HZ) ** (v / 1000);

  slider.addEventListener('input', () => setFrequency(fromSlider(Number(slider.value))));
  timeSlider.addEventListener('input', () => {
    stopPlaying();
    setTime((Number(timeSlider.value) / 1000) * state.lastArrivalMs * 1.1);
  });
  playButton.addEventListener('click', () => (state.playing ? stopPlaying() : play()));
  const showAllButton = el('button.secondary', { type: 'button' }, 'Show all edge sound');
  showAllButton.addEventListener('click', () => stopPlaying(true));

  // --- Edge drawing: the baffle with its edge coloured by contribution ---
  const edgeSvg = svgEl('svg', { class: 'explain-edges', role: 'img' });
  const edgeOutline = svgEl('path', { class: 'explain-outline' });
  const edgeGroup = svgEl('g');
  const driverDot = svgEl('circle', { class: 'explain-driver' });
  edgeSvg.append(edgeOutline, edgeGroup, driverDot);

  // --- Room map: response on a horizontal plane in front of the baffle ---
  const canvas = el('canvas.explain-map', { width: 480, height: 300, role: 'img' });
  const legend = el('div.explain-legend', [
    el('span.explain-swatch.cancel'),
    'quieter than an infinite baffle',
    el('span.explain-swatch.neutral'),
    'the same',
    el('span.explain-swatch.add'),
    'louder',
  ]);

  const element = el('div.chart-panel.explain-panel', [
    el('h2', 'Explain this'),
    el(
      'p.baffle-view-caption',
      'A picture of the edge-source model for the selected driver — not a full simulation of the sound field (it ignores the cabinet’s sides and depth, and treats roundovers approximately). Pick a frequency with the slider or by clicking the response chart.'
    ),
    el('div.explain-controls', [el('label', ['Frequency ', frequencyLabel, slider])]),
    description,
    el('div.explain-views', [
      el('figure', [
        edgeSvg,
        el(
          'figcaption.baffle-view-caption',
          'The baffle edge, coloured by what each part does to the sound you hear: orange adds to the direct sound, blue cancels it; thicker means more effect. With the time slider, only the parts whose sound has reached you yet are shown.'
        ),
      ]),
      el('figure', [
        canvas,
        legend,
        el(
          'figcaption.baffle-view-caption',
          'Seen from above: how loud the driver is at this frequency at each spot in front of the baffle (bar at the bottom), on a level with the listening axis, compared with the same driver in an endless wall. Bands of louder and quieter are where the edge sound and the direct sound add and cancel — at higher frequencies they get narrower and more numerous. The cone is treated as a point here.'
        ),
      ]),
    ]),
    el('div.explain-controls', [playButton, showAllButton, el('label', ['Time ', timeLabel, timeSlider])]),
  ]);

  function setFrequency(hz) {
    state.frequencyHz = Math.min(MAX_HZ, Math.max(MIN_HZ, hz));
    slider.value = String(toSlider(state.frequencyHz));
    onFrequencyChange(state.frequencyHz);
    render();
  }

  function setTime(ms) {
    state.timeMs = ms;
    timeSlider.value = ms === null ? '0' : String(Math.round((1000 * ms) / (state.lastArrivalMs * 1.1)));
    timeLabel.textContent = ms === null ? 'all edge sound shown' : `${ms.toFixed(2)} ms after the direct sound`;
    onTimeChange(ms);
    drawEdges();
  }

  function play() {
    state.playing = true;
    playButton.textContent = 'Stop';
    const durationMs = 2500; // real time for the whole arrival
    const start = performance.now();
    const step = (now) => {
      if (!state.playing) return;
      const t = Math.min(1, (now - start) / durationMs);
      setTime(t * state.lastArrivalMs * 1.1);
      if (t < 1) state.frame = requestAnimationFrame(step);
      else stopPlaying(false);
    };
    state.frame = requestAnimationFrame(step);
  }

  function stopPlaying(clear = false) {
    state.playing = false;
    cancelAnimationFrame(state.frame);
    playButton.textContent = 'Play the edge arriving';
    if (clear) setTime(null);
  }

  function drawEdges() {
    const c = state.contributions;
    if (!c) return;
    const w = state.widthM * 1000;
    const h = state.heightM * 1000;
    const pad = Math.max(w, h) * 0.04;
    edgeSvg.setAttribute('viewBox', `${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`);
    edgeSvg.setAttribute('aria-label', `Baffle edge contributions at ${formatHz(state.frequencyHz)}`);
    const outline = baffleOutline({
      baffleShape: state.params.baffleShape,
      width: w,
      height: h,
      cornerRadius: (state.params.cornerRadiusM ?? 0) * 1000,
    });
    edgeOutline.setAttribute('d', `M${outline.map(([x, y]) => `${x},${y}`).join('L')}Z`);
    driverDot.setAttribute('cx', state.params.driverOffsetXM * 1000);
    driverDot.setAttribute('cy', state.params.driverOffsetYM * 1000);
    driverDot.setAttribute('r', Math.max((state.params.driverDiameterM ?? 0) * 500, Math.max(w, h) * 0.015));

    // Strength per unit of edge: re / weight runs from -0.5 (all cancelling) to +0.5 (all adding).
    const maxAbs = Math.max(...c.arcs.map((a) => Math.abs(a.re))) || 1;
    const segments = [];
    const n = c.arcs.length;
    for (let i = 0; i < n; i++) {
      const a = c.arcs[i];
      const b = c.arcs[(i + 1) % n];
      const arrived = state.timeMs === null || (a.extraPathM / 343) * 1000 <= state.timeMs;
      const strength = Math.abs(a.re) / maxAbs;
      segments.push(
        svgEl('line', {
          x1: a.x * 1000,
          y1: a.y * 1000,
          x2: b.x * 1000,
          y2: b.y * 1000,
          class: `explain-edge ${a.re >= 0 ? 'add' : 'cancel'}${arrived ? '' : ' pending'}`,
          'stroke-width': 1 + 7 * strength,
        })
      );
    }
    edgeGroup.replaceChildren(...segments);
  }

  function drawMap() {
    const p = state.params;
    if (!p) return;
    const widthM = state.widthM;
    const margin = Math.max(0.6, widthM * 2);
    const xMinM = -margin;
    const xMaxM = widthM + margin;
    const zMinM = 0.02;
    // Same scale across and outwards (the canvas is 8:5), so angles look right.
    const zMaxM = zMinM + ((xMaxM - xMinM) * 5) / 8;
    // Roundovers multiply the work; keep the map quick to redraw while dragging.
    const heavy = (p.edgeProfile ?? 'sharp') === 'roundover' && (p.edgeProfileSizeM ?? 0) > 0;
    const nx = heavy ? 56 : 80;
    const nz = Math.round(nx * 0.6);
    const map = fieldMapDb(p, state.frequencyHz, { xMinM, xMaxM, zMinM, zMaxM, nx, nz });

    const ctx = canvas.getContext('2d');
    const cw = canvas.width;
    const ch = canvas.height;
    const add = hexToRgb(cssToken('--color-series-2') || '#eb6834');
    const cancel = hexToRgb(cssToken('--color-series-1') || '#2a78d6');
    const neutral = hexToRgb(cssToken('--color-panel') || '#f5f6f0');
    const image = ctx.createImageData(nx, nz);
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const db = map.db[iz * nx + ix];
        const rgb = db >= 0 ? mix(neutral, add, Math.min(1, db / MAP_DB_RANGE[1])) : mix(neutral, cancel, Math.min(1, db / MAP_DB_RANGE[0]));
        // Row 0 of the image is the far side of the room (top of the canvas).
        const o = ((nz - 1 - iz) * nx + ix) * 4;
        image.data[o] = rgb[0];
        image.data[o + 1] = rgb[1];
        image.data[o + 2] = rgb[2];
        image.data[o + 3] = 255;
      }
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = nx;
    offscreen.height = nz;
    offscreen.getContext('2d').putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(offscreen, 0, 0, cw, ch);

    // Baffle bar and driver along the bottom edge, listener direction line.
    const toX = (xm) => ((xm - xMinM) / (xMaxM - xMinM)) * cw;
    const toY = (zm) => ch - ((zm - zMinM) / (zMaxM - zMinM)) * ch;
    ctx.fillStyle = cssToken('--color-ink') || '#2b2a26';
    ctx.fillRect(toX(0), ch - 6, toX(widthM) - toX(0), 6);
    ctx.beginPath();
    ctx.arc(toX(p.driverOffsetXM), ch - 6, 4, 0, 2 * Math.PI);
    ctx.fill();
    const angle = ((p.horizontalAngleDeg ?? 0) * Math.PI) / 180;
    const ax = p.listenerAxisXM ?? p.driverOffsetXM;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(toX(ax), ch - 6);
    ctx.lineTo(toX(ax + Math.sin(angle) * zMaxM), toY(Math.cos(angle) * zMaxM));
    ctx.stroke();
    ctx.setLineDash([]);
    canvas.setAttribute('aria-label', `Map of the level in front of the baffle at ${formatHz(state.frequencyHz)}`);
  }

  // The room map is the slow part, so while things are changing (dragging a
  // driver, moving the slider) it waits until they've settled for a moment;
  // the edge colouring and the description keep up live.
  let mapTimer = 0;
  function scheduleMap() {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(() => {
      try {
        drawMap();
      } catch {
        // the description already shows the model's error message
      }
    }, 120);
  }

  function render() {
    if (!state.params) return;
    frequencyLabel.textContent = formatHz(state.frequencyHz);
    try {
      state.contributions = edgeContributions(state.params, state.frequencyHz);
      state.lastArrivalMs = (Math.max(...state.contributions.arcs.map((a) => a.extraPathM)) / 343) * 1000;
      description.textContent = describeFrequency(state.frequencyHz, state.contributions).text;
      drawEdges();
      scheduleMap();
    } catch (err) {
      description.textContent = err.message;
    }
  }

  // Coalesce redraws while dragging: at most one per animation frame.
  let pending = 0;
  function update(params) {
    state.params = params;
    state.widthM = params.baffleWidthM;
    state.heightM = params.baffleHeightM;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(render);
  }

  document.addEventListener('themechange', render);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', render);

  slider.value = String(toSlider(state.frequencyHz));
  setTime(null);

  return {
    element,
    update,
    setFrequency,
    get frequencyHz() {
      return state.frequencyHz;
    },
    get timeMs() {
      return state.timeMs;
    },
  };
}
