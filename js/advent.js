// ==========================================================================
// advent.js – Datum und Countdown der Advent-Ankündigung in den News.
// ==========================================================================

export function daysUntilDec1(now = new Date()) {
  const target = new Date(now.getFullYear(), 11, 1);                       // 1. Dez., 00:00 lokal
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

/** Text zum Countdown in den News */
export function adventLabel(d = daysUntilDec1()) {
  return d > 1 ? `in ${d} days` : d === 1 ? 'opens tomorrow' : 'coming soon';
}
