// ==========================================================================
// side-menu.js – Seitenmenü auf Home (Wunsch des Besitzers)
//
// Knopf ganz oben rechts (neben Account) öffnet eine Leiste rechts mit
// Settings, Controls, Park Builder, Community und unten TikTok. Die Kacheln
// laufen über die normalen data-action des Menüs; danach geht die Leiste zu.
// ==========================================================================

export function initSideMenu() {
  const btn = document.getElementById('side-btn');
  const panel = document.getElementById('side-panel');
  if (!btn || !panel) return;
  const open = () => {
    panel.hidden = false;
    panel.classList.remove('is-in'); void panel.offsetWidth; panel.classList.add('is-in');
    btn.setAttribute('aria-expanded', 'true');
    const first = panel.querySelector('.side__tile');
    if (first) first.focus({ preventScroll: true });
  };
  const close = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); if (panel.hidden) open(); else close(); btn.blur(); });
  panel.querySelector('.side__x').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  // Kachel gewählt → Menü öffnet die Seite, Leiste zu (nach dem Menü-Klick)
  panel.addEventListener('click', (e) => { if (e.target.closest('.side__tile, .side__link, .side__social')) setTimeout(close, 0); });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);
  // Home verlassen (z. B. Drop in) → zu
  const home = panel.closest('[data-screen]');
  if (home) new MutationObserver(() => { if (home.hidden) close(); }).observe(home, { attributes: true, attributeFilter: ['hidden'] });
}
