# Audio Mission

Source for https://www.audiomission.co.uk: DIY loudspeaker projects in one site.

| Path | Section |
| --- | --- |
| `/` | Home page linking the three sections |
| `/ax2-clone/` | Audio Note AX-2 clone build log |
| `/celestion/` | Celestion SL series reference (data in `celestion/data/celestion.json`) |
| `/tools/` | Browser-based speaker design tools (has its own `package.json` and tests) |

Static files on GitHub Pages, no build step. Every page loads `/assets/site.css`
(self-hosted fonts, colour tokens, site header and footer) and `/assets/theme.js`
(the Auto/Light/Dark switch), then its own page styles. Links between sections use
root-relative paths, so preview from the repository root:

```sh
python3 -m http.server   # then open http://localhost:8000/
cd tools && npm test     # design tools' calculation tests
```

The Celestion reference and the design tools used to be separate sites at
`celestion.audiomission.co.uk` and `tools.audiomission.co.uk`. Their history was merged
in here, and those two repositories now only hold redirects to the new paths.
