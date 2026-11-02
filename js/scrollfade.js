// ==========================================================================
// scrollfade.js – Listen blenden am Rand weich aus, statt hart abzuschneiden
//
// Gilt für alle scrollbaren Listen (Freunde, Party, Ranglisten, Parks …).
// Die Kante wird nur dort ausgeblendet, wo noch Inhalt folgt: ganz oben
// bleibt der obere Rand scharf, ganz unten der untere. CSS: .is-fade-up /
// .is-fade-down (menu.css).
// ==========================================================================

export const FADE_SELECTOR = '.lk, .fr__list, .fr__results, .pt__body, .pk__grid, .pk-pop__body, .pk-rank--big, .boards, .receipt__list';

function update(el) {
  const up = el.scrollTop > 2;
  const down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
  if (el.classList.contains('is-fade-up') !== up) el.classList.toggle('is-fade-up', up);
  if (el.classList.contains('is-fade-down') !== down) el.classList.toggle('is-fade-down', down);
}

let pending = false;
function updateAll() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    for (const el of document.querySelectorAll(FADE_SELECTOR)) update(el);
  });
}

// Scrollen (scroll-Ereignisse steigen nicht auf → Capture)
document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (el && el.nodeType === 1 && el.matches(FADE_SELECTOR)) update(el);
}, true);
// Inhalt ändert sich (Listen werden neu gezeichnet), Screens werden sichtbar
new MutationObserver(updateAll).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
window.addEventListener('resize', updateAll);
updateAll();
