// ==========================================================================
// replays-ui.js – Seite „Replays“ (Wunsch des Besitzers)
//
// Pro offiziellem Park: dein bester Run (Punkte aus dem Konto bzw. Browser)
// und ob dein Ghost bereit ist (Backend: Bucket "ghosts", sonst Browser).
// „Ride vs ghost“ startet den Park, dein Bestwert fährt als Ghost mit.
// Unten: was beim Replay noch kommt (Soon).
// ==========================================================================

import { LINES, MOODS } from './lines.js';
import { loadBest } from './tricks.js';
import { auth } from './auth.js';
import { parkPhoto } from './parkphoto.js';
import { ghost } from './ghost.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const ago = (at) => {
  if (!at) return '';
  const d = Math.floor((Date.now() - at) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

const SOON = [
  ['Watch full replays', 'Every best run with all cameras, slow-mo and video export.'],
  ['Save your clips', 'Keep your favourite runs, not only the best one.'],
  ['Race friends', 'Ride against the ghost of a friend.'],
  ['Chase #1', 'Take on the ghost of the top rider of each park.'],
];

let req = 0;

export async function renderReplays(root) {
  if (!root) return;
  const my = ++req;
  const parks = LINES.filter((l) => !l.testOnly);
  const info = await ghost.overview(parks.map((l) => l.id));
  if (my !== req) return;
  const bests = (auth.profile && auth.profile.bests) || {};
  const cards = parks.map((l, i) => {
    const m = MOODS[l.mood] || MOODS.day;
    const g = info.get(l.id);
    const best = Math.max(bests[l.id] || 0, loadBest(l.id) || 0, (g && g.score) || 0);
    const photo = l.photo || parkPhoto(l.id);
    return `
      <article class="rp-card" style="--a:${m.ui.a};--b:${m.ui.b};--i:${i}">
        <div class="rp-card__img">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : ''}
          <span class="rp-chip${g ? ' is-on' : ''}">${g ? 'Ghost ready' : 'No ghost yet'}</span>
        </div>
        <div class="rp-card__body">
          <span class="rp-card__park">Park ${l.num} · ${esc(l.style)}</span>
          <h3 class="rp-card__name">${esc(l.name)}</h3>
          <div class="rp-card__best">${best ? `<b>${num(best)}</b>` : ''}<span>${best ? `Your best${g && g.at ? ` · ${ago(g.at)}` : ''}` : 'No finished run yet'}</span></div>
          <button class="menu__item rp-btn${g ? '' : ' rp-btn--ghost'}" data-action="rp-ride" data-id="${esc(l.id)}">${g ? 'Ride vs ghost' : 'Ride now'}</button>
        </div>
      </article>`;
  }).join('');
  root.innerHTML = `
    <header class="rp-head">
      <h2 class="rp-title">Replays</h2>
      <p class="rp-sub">Your best run in every park. Beat it and your new best becomes the ghost${auth.signedIn ? ' – saved to your account' : ' – sign in to keep it on every device'}.</p>
    </header>
    <div class="rp-grid">${cards}</div>
    <section class="rp-soon">
      <h3 class="rp-soon__title">More replay features <em>coming soon</em></h3>
      <ul>${SOON.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span><em>Soon</em></li>`).join('')}</ul>
    </section>`;
}
