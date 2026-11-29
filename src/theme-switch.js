// Auto/Light/Dark switch, matching the other Audio Mission sites.
// "Auto" follows the device. Light or dark sets data-theme on <html>, which
// the stylesheet's tokens follow, and is remembered in this browser.
// A small inline script in each page's <head> applies the saved choice
// before first paint, so there's no flash of the wrong theme.

const root = document.documentElement;

const icons = {
  auto: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  light:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  dark: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
};

const choices = [
  { mode: 'auto', label: 'Auto', title: 'Match device theme' },
  { mode: 'light', label: 'Light', title: 'Light theme' },
  { mode: 'dark', label: 'Dark', title: 'Dark theme' },
];

function setMode(mode) {
  if (mode === 'auto') delete root.dataset.theme;
  else root.dataset.theme = mode;
  try {
    if (mode === 'auto') localStorage.removeItem('theme');
    else localStorage.setItem('theme', mode);
  } catch {
    // Storage blocked (private window etc.): the choice lasts for this page only.
  }
  document.dispatchEvent(new Event('themechange'));
}

function buildSwitch() {
  const group = document.createElement('div');
  group.className = 'theme-switch';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Colour theme');

  const buttons = choices.map(({ mode, label, title }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.themeSet = mode;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[mode]}</svg><span class="lbl">${label}</span>`;
    b.addEventListener('click', () => {
      setMode(mode);
      show(mode);
    });
    group.appendChild(b);
    return b;
  });

  const show = (mode) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === mode)));
  show(root.dataset.theme || 'auto');
  return group;
}

// Sits beside the site name; the stylesheet moves the nav to its own row below.
const brand = document.querySelector('.site-header .brand');
if (brand) {
  brand.after(buildSwitch());
  brand.closest('.site-header')?.classList.add('has-theme-switch');
}
