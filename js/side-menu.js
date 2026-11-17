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
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'side' }));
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
  const toggle = () => { if (panel.hidden) open(); else close(); };
  window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'side') close(); });
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); btn.blur(); });
  // Handy: Menü-Knopf auf den anderen Seiten (#mnav) öffnet dasselbe Menü
  window.addEventListener('steezers:side-toggle', toggle);
  const mnav = document.getElementById('mnav');
  panel.querySelector('.side__x').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  // Kachel gewählt → Menü öffnet die Seite, Leiste zu (nach dem Menü-Klick)
  panel.addEventListener('click', (e) => { if (e.target.closest('.side__tile, .side__link, .side__social')) setTimeout(close, 0); });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target) && !(mnav && mnav.contains(e.target))) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);
  // Fahrt beginnt (Drop in) → zu
  const ui = panel.closest('.ui');
  if (ui) new MutationObserver(() => { if (ui.classList.contains('is-playing')) close(); }).observe(ui, { attributes: true, attributeFilter: ['class'] });
}
