#!/usr/bin/env node
// Checks the whole static site for the things that have drifted before, so a change can't quietly
// break them. No dependencies; run from anywhere:  node scripts/check-site.mjs
//
//   - links and images: every root-relative or relative href/src points at a file that exists, and
//     every #anchor at an id on that page
//   - images have alt text, and a width and height (so pages don't jump as they load)
//   - nothing is loaded from another site (scripts and stylesheets are kept in the repo)
//   - every indexable page has a title, description, canonical URL (its own address), link-preview
//     tags and a sitemap entry, and every sitemap entry is a real page
//   - every page has the standard footer links, and the light and dark theme-color tags
//   - structured data (JSON-LD) parses, and article dates carry a time and timezone
//
// Prints every problem found and exits 1 if there are any.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.audiomission.co.uk';
const SKIP_DIRS = new Set(['.git', 'node_modules', 'validation']);
const FOOTER = ['/', '/builds/', '/celestion/', '/restorations/', '/tools/', '/privacy/'];

const problems = [];
const report = (page, message) => problems.push(`${page}: ${message}`);

function findPages(dir) {
  const pages = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) pages.push(...findPages(full));
    else if (entry.name.endsWith('.html')) pages.push(full);
  }
  return pages;
}

// Site address of a page file: /restorations/rogers-ls7/index.html -> /restorations/rogers-ls7/
const urlOf = (file) => {
  const rel = '/' + path.relative(ROOT, file).split(path.sep).join('/');
  return rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
};
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'))?.[1];
const meta = (html, re) => html.match(re)?.[1];

// A link target on disk: a file, or a directory's index.html.
function resolveTarget(fromFile, url) {
  const clean = decodeURIComponent(url.split('#')[0].split('?')[0]);
  const target = clean.startsWith('/') ? path.join(ROOT, clean) : path.resolve(path.dirname(fromFile), clean);
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) return path.join(target, 'index.html');
  return target;
}

const pages = findPages(ROOT).sort();
const html = new Map(pages.map((p) => [p, fs.readFileSync(p, 'utf8')]));
// Ids on each page, for checking #anchors. Strip <script> bodies so template strings don't count.
const ids = new Map(
  pages.map((p) => [p, new Set([...html.get(p).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))])
);

const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const sitemapUrls = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));

for (const file of pages) {
  const page = urlOf(file);
  const src = html.get(file);
  // Markup only: leave out inline scripts (they build HTML from template strings) and comments.
  const markup = src.replace(/<script\b(?![^>]*\ssrc=)[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const noindex = /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(src);

  // --- links, images, anchors ---
  for (const m of markup.matchAll(/<(a|link|script|img|source|iframe)\b[^>]*>/gi)) {
    const tag = m[0];
    const name = m[1].toLowerCase();
    for (const which of ['href', 'src']) {
      const raw = attr(tag, which);
      if (raw === undefined || raw === '') continue;
      const url = decode(raw);
      if (/^(mailto:|tel:|data:|javascript:)/i.test(url)) continue;
      if (/^(https?:)?\/\//i.test(url)) {
        const loads = name === 'script' || name === 'img' || name === 'iframe' || name === 'source' || (name === 'link' && /stylesheet|preload|icon|manifest/i.test(attr(tag, 'rel') ?? ''));
        const host = new URL(url, SITE).host;
        if (loads && host !== 'www.audiomission.co.uk') report(page, `loads ${url} from another site; keep a copy in the repo instead`);
        continue;
      }
      const [pathPart, anchor] = url.split('#');
      const target = pathPart ? resolveTarget(file, pathPart) : file;
      if (pathPart && !fs.existsSync(target)) {
        report(page, `${which}="${url}" points at a file that doesn't exist`);
        continue;
      }
      if (anchor && anchor !== 'top' && target.endsWith('.html') && !ids.get(target)?.has(anchor)) {
        report(page, `link to #${anchor} on ${urlOf(target)}, which has no element with that id`);
      }
    }
    if (name === 'img') {
      if (attr(tag, 'alt') === undefined) report(page, `image without alt text: ${attr(tag, 'src')}`);
      if (attr(tag, 'width') === undefined || attr(tag, 'height') === undefined) report(page, `image without width and height: ${attr(tag, 'src')}`);
    }
  }

  // --- footer ---
  const footer = markup.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0];
  const footerNav = footer?.match(/<nav aria-label="Footer">([\s\S]*?)<\/nav>/)?.[1];
  const footerLinks = [...(footerNav ?? '').matchAll(/href="([^"]+)"/g)].map((x) => x[1]);
  if (footerLinks.join(' ') !== FOOTER.join(' ')) report(page, `footer links are [${footerLinks.join(' ')}], expected [${FOOTER.join(' ')}]`);

  // --- head, link previews, sitemap ---
  if (!meta(src, /<title>([^<]+)<\/title>/)) report(page, 'no <title>');
  for (const [scheme, colour] of [['light', '#eef0f3'], ['dark', '#0d1015']]) {
    if (!src.includes(`<meta name="theme-color" content="${colour}" media="(prefers-color-scheme: ${scheme})">`)) {
      report(page, `no ${scheme} theme-color tag (content="${colour}" media="(prefers-color-scheme: ${scheme})")`);
    }
  }
  if (!noindex) {
    const canonical = meta(src, /<link\s+rel="canonical"\s+href="([^"]+)"/);
    if (!meta(src, /<meta\s+name="description"\s+content="([^"]+)"/)) report(page, 'no meta description');
    if (canonical !== SITE + page) report(page, `canonical is ${canonical ?? 'missing'}, expected ${SITE + page}`);
    for (const tag of ['og:title', 'og:description', 'og:url', 'og:site_name']) {
      if (!new RegExp(`<meta\\s+property="${tag}"\\s+content="[^"]+"`).test(src)) report(page, `no ${tag} link-preview tag`);
    }
    if (!sitemapUrls.has(SITE + page)) report(page, 'not listed in sitemap.xml');
  }

  // --- structured data ---
  for (const block of src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data;
    try {
      data = JSON.parse(block[1]);
    } catch (err) {
      report(page, `structured data isn't valid JSON: ${err.message}`);
      continue;
    }
    for (const node of data['@graph'] ?? [data]) {
      if (node['@type'] !== 'Article') continue;
      for (const key of ['headline', 'image', 'datePublished', 'dateModified', 'author']) {
        if (!node[key]) report(page, `structured data Article has no ${key}`);
      }
      for (const key of ['datePublished', 'dateModified']) {
        if (node[key] && !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(node[key])) {
          report(page, `structured data ${key} "${node[key]}" needs a time and timezone, e.g. 2026-12-16T09:00:00+00:00`);
        }
      }
    }
  }
}

// --- sitemap entries that aren't pages ---
for (const url of sitemapUrls) {
  if (!url.startsWith(SITE)) {
    problems.push(`sitemap.xml: ${url} isn't on ${SITE}`);
    continue;
  }
  if (!fs.existsSync(resolveTarget(path.join(ROOT, 'sitemap.xml'), url.slice(SITE.length)))) problems.push(`sitemap.xml: ${url} has no page`);
}

if (problems.length) {
  console.error(`${problems.length} problem${problems.length === 1 ? '' : 's'} found:\n`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`Checked ${pages.length} pages and ${sitemapUrls.size} sitemap entries: no problems.`);
