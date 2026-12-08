// Builds assets/celestion-sl-series.pdf from the Celestion page, with every model card and part note opened out.
// Run from anywhere after changing data/celestion.json:  node celestion/tools/make-pdf.js
// Needs Playwright with Chromium (require('playwright')). No web server needed: files are served from disk.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');           // repository root (the site root)
const OUT = path.resolve(__dirname, '..', 'assets', 'celestion-sl-series.pdf');
const ORIGIN = 'http://site.local';
const types = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json',
    '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.pdf': 'application/pdf',
};

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ colorScheme: 'light' });
    page.on('pageerror', e => console.error('Page error:', e.message));

    await page.route(ORIGIN + '/**', route => {
        let p = decodeURIComponent(new URL(route.request().url()).pathname);
        if (p.endsWith('/')) p += 'index.html';
        const file = path.join(ROOT, p);
        if (!file.startsWith(ROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    });

    await page.goto(ORIGIN + '/celestion/', { waitUntil: 'networkidle' });
    await page.waitForSelector('#model-list .tile');

    // The page shows one model panel at a time: open each in turn and keep a copy.
    const ids = await page.$$eval('#model-list .tile', tiles => tiles.map(t => t.dataset.model));
    const panels = [];
    for (const id of ids) {
        await page.click(`#tile-${id}`);
        await page.waitForTimeout(150);
        panels.push(await page.$eval('#panel', p => p.innerHTML));
    }

    const made = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    await page.evaluate(panels => {
        document.getElementById('panel')?.remove();
        const wrap = document.createElement('div');
        wrap.id = 'print-panels';
        wrap.innerHTML = panels.map(h => `<div class="panel" style="display:block;margin:0 0 1.2rem">${h}</div>`).join('');
        wrap.querySelectorAll('[data-close], .panel-actions a').forEach(x => x.remove());
        document.getElementById('model-list').after(wrap);
        document.querySelectorAll('tr.details').forEach(r => { r.hidden = false; });
        document.querySelectorAll('img[loading=lazy]').forEach(i => { i.loading = 'eager'; });
        const style = document.createElement('style');
        style.textContent = `@media print {
            .theme, .more-cell, .filters, #q, #model-list, .pdf-link { display: none !important }
            header, nav { position: static !important }
            tr, .plist li, .block, .photos { break-inside: avoid }
            #print-panels .panel-head { break-after: avoid }
        }`;
        document.head.append(style);
    }, panels);
    await page.waitForLoadState('networkidle');

    // Chromium embeds WebP images uncompressed; redraw them as JPEG to keep the PDF small.
    await page.evaluate(async () => {
        const imgs = [...document.images].filter(i => /\.webp($|\?)/i.test(i.currentSrc || i.src));
        await Promise.all(imgs.map(async img => {
            await img.decode().catch(() => {});
            if (!img.naturalWidth) return;
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0);
            img.src = c.toDataURL('image/jpeg', 0.82);
            await img.decode().catch(() => {});
        }));
    });

    await page.pdf({
        path: OUT, format: 'A4', printBackground: true, scale: 0.62,
        margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' },
        displayHeaderFooter: true, headerTemplate: '<span></span>',
        footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#888">Celestion SL Series · audiomission.co.uk/celestion · made ${made} · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
    });
    await browser.close();
    console.log(`Wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
})();
