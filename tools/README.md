# Speaker Design Tools

Free, browser-based loudspeaker design tools for DIY builders, inspired by the
late Jeff Bagby's Excel tools. Developed with AI assistance: much of the code was
written with Claude, an AI coding assistant, to my requirements and testing. Written from scratch from published maths and
physics — see [HANDOVER.md](HANDOVER.md) for full background, scope and the
attribution agreement this project operates under.

## Running locally

No build step. Any static file server works, e.g.:

```sh
npx serve ..   # from tools/: serve the whole site, then open /tools/
```

Service workers require a real origin (not `file://`), so always view the
site through a local server, not by opening `index.html` directly.

## Testing

Calculation code (`src/*.js`) has a `node --test` suite validating it against
known closed-form results (e.g. the -6.02 dB low-frequency baffle-diffraction
limit), not just against other tools, so regressions are caught automatically:

```sh
npm test
```

## Structure

- `index.html` — landing page / tool index
- `<tool-name>/` — one self-contained page + script per tool
- `src/<tool-name>.js` — that tool's pure calculation code, unit-tested
  independently of its UI (e.g. `src/diffraction.js`)
- `css/app.css` — the tools' own components (site-wide fonts and tokens are in `/assets/site.css`);
  not a third-party library, so it lives outside `vendor/`
- `vendor/` — vendored third-party libraries (RE:DOM, uPlot),
  committed directly so the PWA app shell works
  fully offline with no build/bundle step
- `src/register-sw.js` — shared service worker registration
- `src/chart-theme.js` — reads the CSS design tokens so uPlot's canvas-drawn
  charts match light/dark mode
- `service-worker.js` — app-shell cache-first service worker
- `manifest.json` — PWA manifest
- `test/` — `node --test` suites for the calculation code

## Stack

- [RE:DOM](https://redom.js.org/) for UI, in the classic `el`/`mount` style
- Hand-written CSS: the site-wide `/assets/site.css` (fonts, colour tokens,
  header, light/dark) plus `css/app.css` for the tools' own components
- [uPlot](https://github.com/leeoniya/uPlot) for charts
- Plain JavaScript, ES modules, no bundler
- Each tool currently persists its current design to `localStorage` and
  supports JSON export/import for backup/sharing (see `HANDOVER.md` for the
  project file schema approach); multi-project storage in IndexedDB is a
  planned follow-up once there's more than one tool to store projects for

## Deployment

Part of the Audio Mission site: served from `/tools/` on
https://www.audiomission.co.uk by the repository root's GitHub Pages site.
The old `tools.audiomission.co.uk` address redirects here (see the
data-handler/speaker-design-tools repository), and
`src/import-old-address.js` copies designs saved at the old address across
once per browser.
