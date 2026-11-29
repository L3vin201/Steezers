// ==========================================================================
// home-cards.js – Eventkarten und Spielstatus auf der Startseite
//
// Weekly: Zeit bis zum Reset (Sonntag 20:00 Schweizer Zeit) und Gewinne.
// Daily shop: Bild und Name des heutigen Top-Teils, Zeit bis zur neuen Auswahl.
// Auf den Moduskarten steht die Zahl der aktiven Fahrer, einschliesslich Gästen.
// ==========================================================================

import { auth } from './auth.js';
import { weeklyResetIn } from './boards-ui.js';
import { dailyPick, shopResetIn } from './shop.js';
import { partPreview } from './portrait.js';
import { party } from './party.js';
import { lineById, loadLineId } from './lines.js';
import { OUTFIT_OPTIONS } from './outfit.js';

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

  // Steez in der Leiste, aktive Fahrer pro Modus.
  const steez = $('hub-steez');
  const riding = $('hm-riding');
  const soloCount = $('hm-solo-count');
  const multiplayerCount = $('hm-multiplayer-count');
  const paint = () => {
    if (steez) {
      const show = auth.signedIn && auth.steez != null;
      steez.hidden = !show;
      if (show) steez.querySelector('b').textContent = num(auth.steez);
    }
    const counts = auth.ridingCounts;
    soloCount.textContent = counts ? `${num(counts.solo)} playing` : '— playing';
    multiplayerCount.textContent = counts ? `${num(counts.multiplayer)} playing` : '— playing';
    if (!paintCrew() && riding && !riding.closest('button').hasAttribute('aria-busy')) riding.textContent = '';
  };
  // In einer Crew (Wunsch des Besitzers): statt Solo | Multiplayer eine Crew-Zeile
  // mit Köpfen, wer wo fährt und einem Knopf: "Join <Name>" (fährt in seinen Park)
  // oder "Lodge" (Chat, Crew game). Drop in fährt den eigenen Park – gleicher
  // Park = zusammen auf der Piste.
  const crewRow = $('hm-crew');
  const modeRow = $('hm-mode');
  const jacket = (o) => {
    const it = OUTFIT_OPTIONS.jacket.options.find((x) => x.id === (o && o.jacket));
    return it && typeof it.color === 'number' ? `#${it.color.toString(16).padStart(6, '0')}` : '#8a93a8';
  };
  const parkName = (id) => { const l = lineById(id); return l && l.id === id ? l.name : 'a community park'; };
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  function paintCrew() {
    if (!crewRow || !modeRow) return;
    const on = auth.signedIn && party.isCrew;
    crewRow.hidden = !on;
    modeRow.hidden = on;
    if (!on) return;
    const me = party.myId;
    const others = party.members.filter((m) => m.id !== me);
    const ridingM = others.filter((m) => m.park && m.state !== 'lobby' && !m.away);
    $('hm-crew-faces').innerHTML = party.members.slice(0, 5).map((m) => `<i style="--c:${jacket(m.outfit)}"${m.away ? ' class="is-away"' : ''}>${esc((m.name || '?')[0].toUpperCase())}</i>`).join('');
    const mine = loadLineId();   // im Menü gewählter Park
    const lead = ridingM[0];
    $('hm-crew-sub').textContent = `${party.members.length} riders · ${lead
      ? `${lead.name}${ridingM.length > 1 ? ` +${ridingM.length - 1}` : ''} riding ${parkName(lead.park)}`
      : 'everyone in the menu'}`;
    const btn = $('hm-crew-btn');
    if (lead && lead.park !== mine) {
      btn.dataset.action = 'cr-ride';
      btn.dataset.park = lead.park;
      btn.textContent = `Join ${lead.name}`;
      btn.hidden = false;
    } else {
      // Chat ist in der Lodge: hier nur «Join», wenn jemand woanders fährt
      btn.dataset.action = 'cr-lodge';
      delete btn.dataset.park;
      btn.hidden = true;
    }
    if (riding) {
      const same = ridingM.filter((m) => m.park === mine).length;
      riding.textContent = same ? `With ${same} from your crew` : 'Ride with your crew';
    }
    return true;
  }
  party.subscribe(paint);
  window.addEventListener('steezers:line', paint);
  auth.subscribe(paint);
  auth.onPresence(paint);
  paint();
}
