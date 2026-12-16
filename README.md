# Audio Mission

Source for https://www.audiomission.co.uk: DIY loudspeaker projects in one site.

| Path | Section |
| --- | --- |
| `/` | Home page linking the three sections |
| `/ax2-clone/` | Audio Note AX-2 clone build log |
| `/celestion/` | Celestion SL series reference (data in `celestion/data/celestion.json`) |
| `/tools/` | Browser-based speaker design tools (has its own `package.json` and tests) |
| `/privacy/` | What the site records (visitor statistics, hosting) |

Static files on GitHub Pages, no build step (except the Celestion pages, see `celestion/README.md`). Every page loads `/assets/site.css`
(self-hosted fonts, colour tokens, site header and footer) and `/assets/theme.js`
(the Auto/Light/Dark switch) and `/assets/stats.js` (visitor statistics), then its own page styles (restoration pages share `/restorations/restoration.css`, Celestion model pages `/celestion/assets/model-page.css`). Links between sections use
root-relative paths, so preview from the repository root:

```sh
python3 -m http.server          # then open http://localhost:8000/
cd tools && npm test            # design tools' calculation tests
node scripts/check-site.mjs     # links, images, previews, sitemap, footer, structured data
```

The same checks run automatically on every pull request and every push to `main`
(`.github/workflows/checks.yml`): the tools' tests, `scripts/check-site.mjs`, and a check that the
Celestion pages match `celestion/data/celestion.json` (run `node celestion/tools/build-pages.js` and
commit the result if it fails). A red cross on a pull request means one of them found a problem;
its log lists each one. They don't stop anything being published: GitHub Pages publishes `main` as before.

The Celestion reference and the design tools used to be separate sites at
`celestion.audiomission.co.uk` and `tools.audiomission.co.uk`. Their history was merged
in here, and those two repositories now only hold redirects to the new paths.

Third-party code the pages use is kept in the repository rather than loaded from a CDN: the photo
viewer is [GLightbox](https://github.com/biati-digital/glightbox) 3.3.0 (MIT) in
`/assets/vendor/glightbox/3.3.0/`, and the design tools keep theirs in `/tools/vendor/`. To upgrade,
add a new version folder and point the pages (and `celestion/tools/build-pages.js`) at it, so no
browser keeps a stale copy.

## Structured data

Build and restoration pages carry a `<script type="application/ld+json">` block in their `<head>`
(an `Article` plus breadcrumbs), and the Builds and Restorations index pages a `CollectionPage`
listing them, so search engines can show them as articles with dates and a breadcrumb trail.
When you change what one of those pages says, set its `dateModified` to that date and time with a
timezone (e.g. `2026-12-16T09:00:00+00:00`; Google flags a date on its own); a new build or
restoration page needs its own block (copy a sibling's and change the URLs, text, image and dates)
and an entry in its section's `ItemList`. Check a page with Google's Rich Results Test after editing.

## Visitor statistics

`/assets/stats.js` loads [GoatCounter](https://www.goatcounter.com/): no cookies, no personal
data stored. Set `CODE` in that file to the GoatCounter site code; while it's empty, nothing loads.
It only counts on audiomission.co.uk, so local previews aren't counted. A new page should load it
after `theme.js` and link to `/privacy/` from its footer. If what's collected changes, update
`/privacy/`.
