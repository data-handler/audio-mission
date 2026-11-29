// uPlot draws to canvas, so it needs literal colour values, not CSS
// variables. Each colour here is a function uPlot calls on every redraw
// (series, axis and grid strokes all accept one), and it reads the current
// theme token at that moment. So when the theme changes - the Auto/Light/Dark
// switch, or the device's own setting - restyleCharts() only has to redraw
// each chart; the tools don't rebuild anything.
//
// uPlot passes its own instance as the first argument, which is how charts
// get registered here without each tool having to do it.

const charts = new Set();

const cssToken = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const live = (name) => (u) => {
  if (u) charts.add(u);
  return cssToken(name);
};

export function chartTheme() {
  return {
    accent: live('--color-accent'),
    ink: live('--color-ink'),
    inkMuted: live('--color-ink-muted'),
    border: live('--color-border'),
    fontSans: cssToken('--font-sans'),
    series: [1, 2, 3, 4].map((n) => live(`--color-series-${n}`)),
  };
}

// The CSS colour for driver/series n (0-based), for HTML elements such as
// swatches that should match the chart lines in either theme.
export const seriesCssColor = (index) => `var(--color-series-${(index % 4) + 1})`;

// uPlot only colours its legend markers when a chart is built, so recolour
// them from each series' current stroke after a redraw.
function restyleLegend(u) {
  const rows = [...u.root.querySelectorAll('.u-legend tr.u-series')];
  const offset = rows.length - (u.series.length - 1); // 1 if the x series has a row
  u.series.forEach((s, i) => {
    if (i === 0) return;
    const marker = rows[i - 1 + offset]?.querySelector('.u-marker');
    if (marker && typeof s.stroke === 'function') marker.style.borderColor = s.stroke(u, i);
  });
}

export function restyleCharts() {
  for (const u of charts) {
    if (!u.root?.isConnected) {
      charts.delete(u); // destroyed or replaced
      continue;
    }
    u.redraw(false, false);
    restyleLegend(u);
  }
}

document.addEventListener('themechange', restyleCharts);
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', restyleCharts);
