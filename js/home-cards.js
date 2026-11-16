// ==========================================================================
// home-cards.js – Karten links auf der Startseite (Wunsch des Besitzers)
//
// Weekly: Zeit bis zum Reset (Sonntag 20:00 Schweizer Zeit) und Gewinne.
// Daily shop: Bild und Name des heutigen Top-Teils, Zeit bis zur neuen Auswahl.
// Level: Steez-Stand. Drop in: wie viele gerade fahren ("X riding now", auch für Gäste).
// ==========================================================================

import { auth } from './auth.js';
import { weeklyResetIn } from './boards-ui.js';
import { dailyPick, shopResetIn } from './shop.js';
import { partPreview } from './portrait.js';

const num = (v) => Math.round(v || 0).toLocaleString('en-US').replace(/,/g, ' ');

function fmtLeft(ms) {
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m % 60}m` : `${m % 60}m`;
}

export function initHomeCards() {
  const $ = (id) => document.getElementById(id);
  const week = $('hc-week-left');
  const shopLeft = $('hc-shop-left');
  if (!week) return;

  const tick = () => {
    week.textContent = fmtLeft(weeklyResetIn());
    if (shopLeft) shopLeft.textContent = shopResetIn();
  };
  tick();
  setInterval(tick, 1000);

  // heutiges Top-Teil im Shop (einmal pro Tag neu)
  let day = '';
  const loadPick = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (today === day) return;
    day = today;
    dailyPick().then((pick) => {
      if (!pick) return;
      const name = $('hc-shop-name');
      if (name) name.textContent = pick.name;
      const img = $('hc-shop-img');
      if (img) partPreview({ [pick.key]: pick.id }, `piece:${pick.key}`).then((url) => { if (url) { img.src = url; img.classList.add('is-in'); } });
    }).catch(() => {});
  };
  // erst nach dem Laden (Fahrer-Modelle), damit der Start nicht wartet
  setTimeout(loadPick, 1500);
  setInterval(loadPick, 60 * 1000);

  // Steez auf der Level-Karte, Fahrer online beim Drop in
  const steez = $('hub-steez');
  const online = $('hc-online');
  const paint = () => {
    if (steez) {
      const show = auth.signedIn && auth.steez != null;
      steez.hidden = !show;
      if (show) steez.querySelector('b').textContent = num(auth.steez);
    }
    if (online) {
      // wie viele gerade fahren (auch für Gäste sichtbar)
      const n = auth.ridingNow || 0;
      online.hidden = n < 1;
      online.querySelector('b').textContent = String(n);
    }
  };
  auth.subscribe(paint);
  auth.onPresence(paint);
  paint();
}
