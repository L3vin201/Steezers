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
import { ghost } from './ghost.js';
const parkImage = (line) => line.photo || 'assets/news/graphics-kicker.jpg';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const ago = (at) => {
  if (!at) return '';
  const d = Math.floor((Date.now() - at) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

const SOON = [
  ['Your top 3', 'Keep your three best runs in every park, not only the best one.'],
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
    const photo = parkImage(l);
    return `
      <article class="rp-card${g ? ' has-replay' : ''}" style="--a:${m.ui.a};--b:${m.ui.b};--i:${i}">
        <div class="rp-card__img">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : ''}
          ${g ? `<button class="menu__item rp-play" data-action="rp-watch" data-id="${esc(l.id)}" aria-label="Watch replay"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></button>` : ''}
        </div>
        <div class="rp-card__body">
          <span class="rp-card__park">${esc(l.name)} · ${g ? 'Best run' : 'No replay yet'}</span>
          <h3 class="rp-card__name">${best ? num(best) : 'No run yet'}</h3>
          <div class="rp-card__best"><span>${best ? `Your best${g && g.at ? ` · ${ago(g.at)}` : ''}` : 'Finish a run to save your replay.'}</span></div>
          <div class="rp-btns">
            ${g ? `<button class="menu__item rp-btn" data-action="rp-watch" data-id="${esc(l.id)}">▶ Watch replay</button>` : ''}
            ${g ? '' : `<button class="menu__item rp-btn rp-btn--ghost" data-action="rp-ride" data-id="${esc(l.id)}">Ride ${esc(l.name)}</button>`}
          </div>
        </div>
      </article>`;
  }).join('');
  root.innerHTML = `
    <header class="pg-hd rp-head">
      <h2 class="pg-hd__t">Replays</h2>
      <p class="pg-hd__s">Your best run in every park. Watch it, beat it, race your ghost${auth.signedIn ? '' : ' – sign in to keep it on every device'}.</p>
    </header>
    <div class="rp-grid">${cards}</div>
    <section class="rp-soon">
      <h3 class="rp-soon__title">More replay features <em>coming soon</em></h3>
      <ul>${SOON.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span><em>Soon</em></li>`).join('')}</ul>
    </section>`;
}
