// Visitor statistics with GoatCounter: no cookies, no personal data stored. See /privacy/.
// Put the site code from your GoatCounter account below (the "audiomission" in audiomission.goatcounter.com).
// While it is empty, nothing loads and nothing is counted.
(() => {
    const CODE = 'audiomission';
    // Count only the live site: not local copies, previews or the PDF builder.
    if (!CODE || !/(^|\.)audiomission\.co\.uk$/.test(location.hostname)) return;
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://gc.zgo.at/count.js';
    s.dataset.goatcounter = `https://${CODE}.goatcounter.com/count`;
    document.head.append(s);
})();
