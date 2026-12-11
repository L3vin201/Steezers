// ==========================================================================
// admin.js – kleines Admin-Panel im Pausenmenü (nur für den Besitzer):
// überall auf der Map hinteleportieren. Ein Run mit Teleport zählt nicht
// (kein Bestwert, keine XP, keine Statistik).
// ==========================================================================

import { LINE } from './park.js';
import { auth } from './auth.js';

const ADMINS = ['l3vin201'];
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Besitzer angemeldet (oder lokal beim Entwickeln)? */
export function isAdmin() {
  const host = location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return true;
  const p = auth.signedIn && auth.profile;
  return !!(p && ADMINS.includes(String(p.username || '').toLowerCase()));
}

/** Ziele: Start und jedes Feature (30 m davor, in seiner Spur) */
function targets() {
  const out = [{ label: 'Start', d: LINE.start || 2, x: 0, v: 2 }];
  const feats = LINE.features.filter((f) => f.type !== 'bank' && f.type !== 'deck');
  for (const f of feats) {
    const at = f.type === 'kicker' ? f.lip - (f.length || 6) : f.type === 'ball' ? f.d : f.start;
    out.push({ label: `${f.num ? `${f.num} · ` : ''}${f.name}`, d: Math.max(2, at - 30), x: f.x || 0, v: f.type === 'kicker' ? (f.speed || 12) * 0.95 : 11, at });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** Panel füllen (beim Öffnen der Pause) */
export function renderAdmin(root) {
  const box = root.querySelector('#adm');
  if (!box) return;
  if (!isAdmin()) { box.hidden = true; box.innerHTML = ''; return; }
  const list = targets();
  const fin = Math.round(LINE.finish || 1000);
  box.innerHTML = `
    <div class="adm__head mono"><span>Admin · Teleport</span><span>${esc(LINE.name || '')}</span></div>
    <div class="adm__list">
      ${list.map((t) => `<button class="menu__item adm__go" data-action="adm-tp" data-d="${t.d}" data-x="${t.x}" data-v="${t.v}">
        <span>${esc(t.label)}</span><i class="mono">${Math.round(t.at ?? t.d)} m</i></button>`).join('')}
    </div>
    <div class="adm__free">
      <input class="adm__range" id="adm-range" type="range" min="2" max="${fin}" step="1" value="${Math.min(fin, 100)}" aria-label="Distance">
      <b class="mono" id="adm-val">${Math.min(fin, 100)} m</b>
      <button class="menu__item chip chip--small" data-action="adm-tp-free">Go</button>
    </div>
    <p class="adm__note mono">Teleport = run doesn't count</p>`;
  const r = box.querySelector('#adm-range');
  r.addEventListener('input', () => { box.querySelector('#adm-val').textContent = `${r.value} m`; });
  box.hidden = false;
}

/** Klick im Panel. Gibt true zurück, wenn es eine Admin-Aktion war. */
export function adminAction(action, el, menu, game) {
  if (!action || !action.startsWith('adm-') || !isAdmin() || !game) return false;
  let d, x = 0, v = 8;
  if (action === 'adm-tp') { d = +el.dataset.d; x = +el.dataset.x; v = +el.dataset.v; }
  else { d = +menu.root.querySelector('#adm-range').value; }
  game.teleport(d, v, x);
  menu.resume();
  return true;
}
