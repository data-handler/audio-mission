# Celestion SL Series — drivers & T numbers

Source for https://www.audiomission.co.uk/celestion/ — a reference for the Celestion SL range
(SL6, SL60, SL600, SL6S, SL700, SL6Si, SL12Si, SL600Si, SL700SE and the System 6000 subwoofer)
and the related Celestion 100.

Static site on GitHub Pages. `index.html` renders the interactive lookup from `data/celestion.json` in the browser.

## Model pages and static HTML

So search engines (and visitors without JavaScript) can read the data, a script writes it out as plain HTML:

- one page per model at `/celestion/<id>/` (drivers, specs, crossover, spare parts, notes, photos)
- the stats, model tiles and part-number table inside `index.html`, between the `<!-- build:… -->` markers
- the model pages' entries in `/sitemap.xml`

After changing `data/celestion.json`, run it and commit what it changes:

```sh
node celestion/tools/build-pages.js
```

No dependencies. Don't edit the model pages or the marked parts of `index.html` by hand: the next run overwrites them.

## Adding data

Everything lives in `data/celestion.json`. Only add values you can back up, and say where they came
from. Leave anything unknown as `null`.

### Model

```json
{
  "id": "sl700",
  "name": "SL700",
  "t_number": "T4024",
  "years": null,
  "owned": false,
  "spec_sheet": { "pdf": "assets/spec-sheets/sl700.pdf", "preview": "assets/spec-sheets/sl700-preview.webp", "title": "…" },
  "specs": { "Impedance": "8 Ω", "Sensitivity": "82 dB SPL, 1 W at 1 m" },
  "crossover": { "hf": "…", "bass": "…", "note": "…" },
  "notes": "Anything worth knowing."
}
```

`specs` is free-form: each key/value pair becomes a row on the model card.

### Part

Every part number (T numbers, SA boards, SP components) is one entry in `parts`:

```json
{
  "number": "T4044",
  "category": "driver",
  "type": "Tweeter",
  "size": "32 mm (1¼\") aluminium dome",
  "value": null,
  "dcr": null,
  "models": [{ "model": "sl700", "role": "HF unit", "basis": "official" }],
  "notes": "Revision differences, suffixes, replacements.",
  "confirmed": true,
  "source": "SL700 spec sheet"
}
```

Each `models` entry has a `basis`: `official` when a Celestion spec sheet lists the part for that
model, or `observed` when it was only found in my own speakers. Driver cards list the other models
that officially share the part as "Same as (Celestion spec sheets)", and observed-only uses as
"Also found in".

Optionally add `links` (`[{ "label": "...", "url": "https://..." }]`) for outside sources such as forum
threads, shown under the notes. Optionally add `photos`, each `{ "full": "...webp", "thumb": "...-sm.webp", "caption": "..." }`.
They show on the model card and open in a lightbox. A model can have its own `photos` too, for things with no part number of their own
(such as a crossover whose board number isn't known).

`category` is one of `driver`, `speaker` (complete speaker T number), `crossover` (board),
`component` (individual crossover part) or `accessory` (cabinet, grille, stands).
Use `value` for component values and `dcr` for measured DC resistance.

Set `confirmed` to `true` only when the number has been read from a driver label or an original
Celestion document.

## PDF version

`assets/celestion-sl-series.pdf` is a printable copy of the page with every model card and part note
opened out, linked from the masthead. It doesn't update itself: after changing the data, rebuild it with

```sh
node celestion/tools/make-pdf.js
```

which needs Playwright with Chromium. Commit the new PDF with the data change.

## Assets

- `assets/spec-sheets/` — spec sheet scans (PDF, with a WebP preview).
- `assets/photos/` — driver labels, crossovers, cabinets. Please upload WebP or JPEG, not HEIC, and
  keep each file under about 500 KB.

## Hosting

Served from `/celestion/` by the repository root's GitHub Pages site. The old
`celestion.audiomission.co.uk` address redirects here (see the data-handler/celestion repository).
