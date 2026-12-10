// ==========================================================================
// advent.js – Countdown bis zum Adventskalender (1. Dezember)
// Nach der Uhrzeit des Spielers (lokale Zeit). Ab dem 1. Dezember: "Coming soon",
// nach dem 24. Dezember ausgeblendet. Der Kalender selbst kommt später.
// ==========================================================================

export function daysUntilDec1(now = new Date()) {
  const target = new Date(now.getFullYear(), 11, 1);                       // 1. Dez., 00:00 lokal
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

export function initAdvent() {
  const el = document.getElementById('advent');
  const out = document.getElementById('advent-count');
  const fallback = document.getElementById('hm-feature-fallback');
  if (!el || !out) return;
  const update = () => {
    const now = new Date();
    const m = now.getMonth();
    const d = daysUntilDec1(now);
    // nur im Herbst/Advent zeigen (Oktober bis 24. Dezember)
    const show = (m >= 9 && m <= 10) || (m === 11 && now.getDate() <= 24);
    el.hidden = !show;
    if (fallback) fallback.hidden = show;
    if (!show) return;
    out.textContent = adventLabel(d);
  };
  update();
  setInterval(update, 60 * 1000);   // um Mitternacht weiterzählen
}

/** Text zum Countdown (Startseite und News) */
export function adventLabel(d = daysUntilDec1()) {
  return d > 1 ? `in ${d} days` : d === 1 ? 'opens tomorrow' : 'coming soon';
}
