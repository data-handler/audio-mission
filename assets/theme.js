// Auto/Light/Dark switch, shared by every page on the site.
// "Auto" follows the device. Light or dark sets data-theme on <html>, which the
// colour tokens in site.css follow, and is remembered in this browser.
// A tiny inline script in each page's <head> applies the saved choice before
// first paint, so there's no flash of the wrong theme. A "themechange" event
// lets canvas charts (the design tools) redraw in the new colours.
// Each page's two theme-color tags (light and dark, chosen by the device setting) colour the
// browser's own bar to match the page; a manual Light or Dark choice overrides them here.
(() => {
    const root = document.documentElement;
    const buttons = document.querySelectorAll('[data-theme-set]');
    const BAR = { light: '#eef0f3', dark: '#0d1015' };
    const barTags = document.querySelectorAll('meta[name="theme-color"]');
    const paintBar = mode => barTags.forEach(m => {
        m.dataset.auto ??= m.content;
        m.content = BAR[mode] || m.dataset.auto;
    });
    const show = mode => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === mode)));
    show(root.dataset.theme || 'auto');
    paintBar(root.dataset.theme);
    buttons.forEach(b => b.addEventListener('click', () => {
        const mode = b.dataset.themeSet;
        if (mode === 'auto') delete root.dataset.theme; else root.dataset.theme = mode;
        try { mode === 'auto' ? localStorage.removeItem('theme') : localStorage.setItem('theme', mode) } catch (e) { }
        show(mode);
        paintBar(mode);
        document.dispatchEvent(new Event('themechange'));
    }));
})();
