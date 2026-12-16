// Builds the plain-HTML parts of the Celestion reference from data/celestion.json, so search engines
// (and visitors without JavaScript) see the models and part numbers without running any script:
//   - one page per model at /celestion/<id>/ (drivers, specs, crossover, spare parts, notes, photos)
//   - the masthead stats, model tiles and part-number table inside celestion/index.html, between the
//     <!-- build:… --> markers. The page's own script still replaces them with the interactive version.
//   - the model pages' entries in /sitemap.xml
// Run after changing the data:  node celestion/tools/build-pages.js   (no dependencies)
const fs = require('fs');
const crypto = require('crypto');
// Version the model-page stylesheet by its content so phones don't keep a stale copy.
const cssVer = crypto.createHash('sha1').update(fs.readFileSync(require('path').join(__dirname, '../assets/model-page.css'))).digest('hex').slice(0, 8);
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'celestion');
const SITE = 'https://www.audiomission.co.uk';
const data = JSON.parse(fs.readFileSync(path.join(DIR, 'data', 'celestion.json'), 'utf8'));
const today = new Date().toISOString().slice(0, 10);

// Pixel size of a WebP image (VP8, VP8L or VP8X header), so <img> tags can carry a width and height
// and the page doesn't jump about as images load. No dependencies, like the rest of this script.
function webpSize(file) {
    const b = fs.readFileSync(file);
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    throw new Error(`Not a WebP image: ${file}`);
}
// Width and height attributes for an image in the data (path relative to /celestion/), scaled to a display width if given.
function sizeAttrs(p, displayWidth) {
    const { w, h } = webpSize(path.join(ROOT, asset(p)));
    return displayWidth ? `width="${displayWidth}" height="${Math.round((displayWidth * h) / w)}"` : `width="${w}" height="${h}"`;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Paths in the data are relative to /celestion/; model pages sit one level down, so make them absolute.
const asset = p => (/^(https?:|\/)/.test(p) ? p : '/celestion/' + p);
const byId = Object.fromEntries(data.models.map(m => [m.id, m]));
const modelName = id => byId[id]?.name ?? id;
const fullName = m => (m.name.startsWith('Celestion') ? m.name : 'Celestion ' + m.name);
const modelUrl = id => `/celestion/${id}/`;

const isT = n => /^(T|\d)/i.test(n);
const parts = [...data.parts].sort((a, b) =>
    (isT(b.number) - isT(a.number)) || a.number.replace(/^T/i, '').localeCompare(b.number.replace(/^T/i, ''), 'en', { numeric: true }));
const partsFor = id => parts.filter(p => (p.models || []).some(u => u.model === id));
const roleIn = (p, id) => p.models.find(x => x.model === id)?.role || p.type;
const status = p => p.confirmed ? '<span class="status ok">Confirmed</span>' : '<span class="status warn">Unconfirmed</span>';
const tbc = '<span class="tbc">tbc</span>';
const chev = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

// ---------- Shared page furniture (matches the rest of the site) ----------
const head = ({ title, description, canonical, image }) => `<!doctype html>
<html lang="en">

<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}">
    <meta name="author" content="Nick Adkinson">
    <meta name="color-scheme" content="light dark">
    <meta name="theme-color" content="#eef0f3" media="(prefers-color-scheme: light)">
    <meta name="theme-color" content="#0d1015" media="(prefers-color-scheme: dark)">
    <link rel="canonical" href="${esc(canonical)}">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="Audio Mission">
    <meta property="og:title" content="${esc(title.replace(/ · Audio Mission$/, ''))}">
    <meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${esc(canonical)}">${image ? `
    <meta property="og:image" content="${esc(SITE + asset(image))}">` : ''}
    <script>
        // Apply a saved theme before first paint so there's no flash.
        try {
            const t = localStorage.getItem('theme');
            if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
        } catch (e) { }
    </script>
    <link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/assets/site.css">
    <link rel="stylesheet" href="/celestion/assets/model-page.css?v=${cssVer}">
    <link rel="stylesheet" href="/assets/vendor/glightbox/3.3.0/glightbox.min.css">
</head>`;

const bar = `    <header class="bar">
        <div class="wrap">
            <div class="bar-top">
                <a class="brand" href="/">Audio <span>Mission</span></a>
                <nav class="sections" aria-label="Site sections">
                    <a href="/builds/" title="Speakers I've built">Builds</a>
                    <a href="/celestion/" title="Celestion SL series: drivers, T numbers and spare parts" aria-current="page">Celestion SL</a>
                    <a href="/restorations/" title="Vintage speakers brought back to life">Restorations</a>
                    <a href="/tools/" title="Free browser-based speaker design tools">Design tools</a>
                </nav>
                <div class="theme" role="group" aria-label="Colour theme">
                    <button type="button" data-theme-set="auto" aria-label="Match device theme" aria-pressed="true" title="Match device theme">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg><span class="lbl">Auto</span></button>
                    <button type="button" data-theme-set="light" aria-label="Light theme" aria-pressed="false" title="Light theme">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><span class="lbl">Light</span></button>
                    <button type="button" data-theme-set="dark" aria-label="Dark theme" aria-pressed="false" title="Dark theme">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg><span class="lbl">Dark</span></button>
                </div>
            </div>
        </div>
    </header>`;

const footer = `    <footer class="site-footer">
        <div class="wrap">
            <div>© 2026 Audio Mission · a side project by <a href="https://datahandler.co.uk/">Nick Adkinson</a></div>
            <nav aria-label="Footer">
                <a href="/">Home</a>
                <a href="/builds/">Builds</a>
                <a href="/celestion/">Celestion SL series</a>
                <a href="/restorations/">Restorations</a>
                <a href="/tools/">Speaker design tools</a>
                <a href="/privacy/">Privacy</a>
            </nav>
        </div>
    </footer>

    <script src="/assets/theme.js"></script>
    <script src="/assets/stats.js" defer></script>
    <script src="/assets/vendor/glightbox/3.3.0/glightbox.min.js"></script>
    <script>window.GLightbox && GLightbox({ selector: '.glightbox', touchNavigation: true, loop: true });</script>
</body>

</html>
`;

// ---------- Model pages ----------
const subline = m => [
    m.t_number && `<span class="tnum" title="Speaker type T number">${esc(m.t_number)}</span>`,
    m.years && `<span>${esc(m.years)}</span>`,
    m.related && '<span>Related model</span>',
    m.owned && '<span>Pair owned</span>',
].filter(Boolean).join('');

const partLinks = p => (p.links || []).map(l => l.url.startsWith('/')
    ? `<a href="${esc(l.url)}">${esc(l.label)} →</a>`
    : `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('');

// Each coil value in a crossover description ("0.25 mH", or "0.25 mH (1.7 Ω)" with its DCR) becomes a
// link that opens the coil calculator already filled in. Takes escaped text. Skips the ends of a range
// ("0.021–0.023 mH", an adjustable coil) and a tapping on another coil ("0.25 mH tapping").
const coilLinks = (escaped, m, section) => escaped.replace(
    /(?<![\d.–-])(\d+(?:\.\d+)?) mH(?! tapping)(?: \((\d+(?:\.\d+)?) Ω\))?/g,
    (text, l, dcr) => {
        const name = `${fullName(m)} ${section} ${l} mH coil`;
        const query = new URLSearchParams({ l, ...(dcr ? { dcr } : {}), name }).toString();
        return `<a href="/tools/coil/?${esc(query)}" title="Work out an air-core coil for this value">${text}</a>`;
    });

function modelPage(m) {
    const mine = partsFor(m.id);
    const isRepl = p => /replacement/i.test(roleIn(p, m.id));
    const drivers = mine.filter(p => p.category === 'driver').sort((a, b) => isRepl(a) - isRepl(b));
    const spares = mine.filter(p => p.category !== 'driver');
    const specs = Object.entries(m.specs || {});
    const x = m.crossover;
    const photos = [...(m.photos || []).map(ph => ({ part: null, ph })),
        ...mine.flatMap(part => (part.photos || []).map(ph => ({ part, ph })))];

    const others = p => {
        const rest = (p.models || []).filter(u => u.model !== m.id);
        const official = rest.filter(u => u.basis === 'official');
        const seen = rest.filter(u => u.basis === 'observed' && !official.some(o => o.model === u.model));
        const list = us => us.map(u => `<a href="${modelUrl(u.model)}">${esc(modelName(u.model))}</a>`).join(', ');
        return (official.length ? `<p class="same">Same as (Celestion spec sheets): ${list(official)}</p>` : '')
            + (seen.length ? `<p class="same">Also found in: ${list(seen)}</p>` : '');
    };
    const partEntry = p => `<li class="part">
                        <div class="part-head"><span class="num${isT(p.number) ? ' t' : ''}">${esc(p.number)}</span>
                            <span class="part-role">${esc(roleIn(p, m.id))}</span>${status(p)}</div>
                        ${[p.size, p.value, p.dcr && `DCR ${p.dcr}`].filter(Boolean).length ? `<p class="part-size">${[p.size, p.value, p.dcr && `DCR ${p.dcr}`].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
                        ${others(p)}
                        ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
                        ${p.links?.length ? `<p class="links">${partLinks(p)}</p>` : ''}
                        <p class="src">Source: ${esc(p.source)}</p>
                    </li>`;

    const driverNums = drivers.map(p => p.number);
    const title = `${fullName(m)}${m.t_number ? ` (${m.t_number})` : ''} ${x ? 'Crossover, Drivers' : 'Drivers'} & Spare Parts · Audio Mission`;
    const description = [
        `${fullName(m)} loudspeaker reference`,
        x ? `: crossover ${x.diagram ? 'circuit diagram and component values' : 'component values'}` : '',
        driverNums.length ? `${x ? ', ' : ': '}driver part numbers ${driverNums.slice(0, 4).join(', ')}` : '',
        specs.length ? ', specifications' : '',
        m.spec_sheet ? ' and the original Celestion spec sheet' : '',
        m.owned ? ', with notes and photos from a pair I own.' : '.',
    ].join('');

    const sections = [];
    if (drivers.length) sections.push(`<section id="drivers"><h2>Drivers</h2><ul class="parts">${drivers.map(partEntry).join('')}</ul></section>`);
    if (specs.length || m.spec_sheet) sections.push(`<section id="specs"><h2>Specifications</h2>
                    ${specs.length ? `<dl>${specs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
                    ${m.spec_sheet ? `<a class="sheet" href="${esc(asset(m.spec_sheet.pdf))}" target="_blank" rel="noopener"><img src="${esc(asset(m.spec_sheet.preview))}" alt="" loading="lazy" ${sizeAttrs(m.spec_sheet.preview, 46)}><span>${esc(m.spec_sheet.title)}<small>Original Celestion document · PDF</small></span></a>` : ''}</section>`);
    if (x) sections.push(`<section id="crossover"><h2>Crossover</h2>
                    ${x.diagram ? `<figure class="diagram" style="margin:0 0 1rem"><a href="${esc(asset(x.diagram.full))}" class="glightbox" data-title="${esc(fullName(m))} crossover circuit diagram"><img src="${esc(asset(x.diagram.thumb))}" alt="${esc(fullName(m))} crossover circuit diagram from the original Celestion spec sheet" loading="lazy" ${sizeAttrs(x.diagram.thumb)} style="display:block;width:100%;max-width:640px;height:auto;margin:0 auto"></a><figcaption>${esc(fullName(m))} crossover circuit diagram, from the original Celestion spec sheet. Tap to enlarge.</figcaption></figure>` : ''}
                    <p><strong>High-frequency (tweeter):</strong> ${coilLinks(esc(x.hf), m, 'tweeter')}</p>
                    <p><strong>Bass:</strong> ${coilLinks(esc(x.bass), m, 'bass')}</p>
                    ${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}
                    ${m.spec_sheet ? `<p>The ${esc(fullName(m))} crossover circuit diagram is drawn on the <a href="${esc(asset(m.spec_sheet.pdf))}" target="_blank" rel="noopener">original Celestion spec sheet (PDF) ↗</a>.</p>` : ''}
                    <p>Rewinding or replacing a coil? Each coil value above opens the <a href="/tools/coil/">crossover coil calculator</a> with that value (and its DCR, where the spec sheet gives one) filled in, to work out turns, layers and wire gauge. It covers air-core coils only, so check the original isn’t wound on a ferrite or iron core first.</p></section>`);
    if (spares.length) sections.push(`<section id="parts"><h2>Spare parts</h2><ul class="parts">${spares.map(partEntry).join('')}</ul></section>`);
    if (photos.length) sections.push(`<section id="photos"><h2>Photos</h2><div class="photos">${photos.map(({ part, ph }) => {
        const cap = part ? `${part.number} · ${ph.caption}` : ph.caption;
        return `<figure><a href="${esc(asset(ph.full))}" class="glightbox" data-gallery="${esc(m.id)}" data-title="${esc(cap)}"><img src="${esc(asset(ph.thumb))}" alt="${esc(cap)}" loading="lazy" width="120" height="160"></a><figcaption>${esc(cap)}</figcaption></figure>`;
    }).join('')}</div></section>`);
    if (m.notes || m.restoration) sections.push(`<section id="notes"><h2>Notes</h2>
                    ${m.notes ? `<p>${esc(m.notes)}</p>` : ''}
                    ${m.restoration ? `<p><a href="${esc(m.restoration.url)}">${esc(m.restoration.label)} →</a></p>` : ''}</section>`);
    if (!sections.length) sections.push(`<section><p class="tbc">Nothing recorded yet. ${m.owned
        ? `Driver T numbers and photos for the ${esc(m.name)} will come from the pair I own.`
        : `Details will be added from Celestion documents or readers' contributions.`}</p></section>`);

    const siblings = data.models.map(o => o.id === m.id
        ? `<span aria-current="page">${esc(o.name)}</span>`
        : `<a href="${modelUrl(o.id)}">${esc(o.name)}</a>`).join('');

    return `${head({ title, description, canonical: SITE + modelUrl(m.id), image: x?.diagram?.full ?? photos[0]?.ph.full ?? m.spec_sheet?.preview })}

<body>
${bar}

    <main id="top">
        <div class="mast">
            <div class="wrap">
                <nav class="crumbs" aria-label="Breadcrumb"><a href="/celestion/">Celestion SL series</a> <span aria-hidden="true">/</span> ${esc(m.name)}</nav>
                <h1>${esc(fullName(m))} <em>${x ? 'crossover, drivers &amp; parts' : 'drivers &amp; parts'}</em></h1>
                <div class="tile-sub">${subline(m)}</div>
                <p class="lede">${x ? 'Crossover values, driver' : 'Driver'} T numbers, spare parts${m.spec_sheet ? ' and the original spec sheet' : ''} for the ${esc(fullName(m))}, from Celestion's own documents${m.owned ? ' and the pair on my bench' : ''}.</p>
            </div>
        </div>
        <div class="wrap body">
            ${sections.join('\n            ')}
            <section class="others">
                <h2>Other models</h2>
                <nav class="model-links" aria-label="Celestion models">${siblings}</nav>
                <p><a href="/celestion/#lookup">Search every part number →</a></p>
                <p class="aside">This is an independent enthusiast site, not affiliated with or endorsed by Celestion. Have a T number, a spec sheet or a correction? Open an issue on the <a href="https://github.com/data-handler/audio-mission/issues">GitHub repo</a>.</p>
            </section>
        </div>
    </main>

${footer}`;
}

// Sitemap dates should say when a page last changed, not when this script last ran: keep each page's
// existing date unless what's written for it is different.
const smFile = path.join(ROOT, 'sitemap.xml');
let sm = fs.readFileSync(smFile, 'utf8');
const lastmod = Object.fromEntries([...sm.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map(([, loc, date]) => [loc, date]));
const changed = (file, html) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html;
const dateFor = (url, isChanged) => (isChanged || !lastmod[SITE + url] ? today : lastmod[SITE + url]);
const modelDates = {};

for (const m of data.models) {
    const out = path.join(DIR, m.id);
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, 'index.html');
    const html = modelPage(m);
    modelDates[m.id] = dateFor(modelUrl(m.id), changed(file, html));
    fs.writeFileSync(file, html);
}

// ---------- Static content inside celestion/index.html ----------
const driverCount = parts.filter(p => p.category === 'driver').length;
const stats = `<li><b>${data.models.length}</b> models</li><li><b>${driverCount}</b> driver T numbers</li><li><b>${parts.length}</b> part numbers in all</li>`;

const tiles = data.models.map(m => `<a class="tile" href="${modelUrl(m.id)}">
                    <span class="tile-top"><span class="tile-name">${esc(m.name)}</span>${chev}</span>
                    <span class="tile-sub">${subline(m) || '<span>Details to come</span>'}</span>
                </a>`).join('\n                ');

const rows = parts.map(p => {
    const used = (p.models || []).map(u =>
        `<a class="chip" href="${modelUrl(u.model)}"><b>${esc(modelName(u.model))}</b>${u.role ? ' · ' + esc(u.role) : ''}</a>`).join('');
    const size = [p.size, p.value, p.dcr && `DCR ${p.dcr}`].filter(Boolean).map(esc).join('<br>');
    return `<tr><td class="num${isT(p.number) ? ' t' : ''}" data-label="Part no.">${esc(p.number)}</td><td data-label="Type">${esc(p.type) || tbc}</td><td data-label="Size / value">${size}</td><td data-label="Used in"><div class="used">${used || tbc}</div></td><td data-label="Status">${status(p)}</td><td class="more-cell"></td></tr>`;
}).join('\n                            ');

const indexFile = path.join(DIR, 'index.html');
let index = fs.readFileSync(indexFile, 'utf8');
const fill = (name, html) => {
    const re = new RegExp(`(<!-- build:${name} -->)[\\s\\S]*?(<!-- /build:${name} -->)`);
    if (!re.test(index)) throw new Error(`Marker build:${name} missing from celestion/index.html`);
    index = index.replace(re, `$1${html}$2`);
};
fill('stats', stats);
fill('models', `\n                ${tiles}\n                `);
fill('parts', `\n                            ${rows}\n                            `);
fill('count', `Showing ${parts.length} of ${parts.length} part numbers`);
const indexDate = dateFor('/celestion/', changed(indexFile, index));
fs.writeFileSync(indexFile, index);

// ---------- Sitemap: one entry per model page, after the Celestion index ----------
sm = sm.replace(/\n {2}<url><loc>https:\/\/www\.audiomission\.co\.uk\/celestion\/[^<]+\/<\/loc>.*?<\/url>/g, '');
const entries = data.models.map(m => `\n  <url><loc>${SITE}${modelUrl(m.id)}</loc><lastmod>${modelDates[m.id]}</lastmod><priority>0.8</priority></url>`).join('');
sm = sm.replace(/(<url><loc>https:\/\/www\.audiomission\.co\.uk\/celestion\/<\/loc>)<lastmod>[^<]*<\/lastmod>(.*?<\/url>)/,
    `$1<lastmod>${indexDate}</lastmod>$2${entries}`);
fs.writeFileSync(smFile, sm);

console.log(`Built ${data.models.length} model pages, ${parts.length} table rows, sitemap updated.`);
