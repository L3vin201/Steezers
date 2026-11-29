// ==========================================================================
// replays-ui.js – Seite „Replays“: deine fünf Clips (nur für dich)
//
// Das Spiel nimmt immer die letzten 20 Sekunden auf. Gespeichert wird im
// Pausenmenü; hier siehst du Vorschaubild, Datum und Länge, kannst abspielen
// (im Spiel, dort auch als Video exportieren) oder löschen.
// Die Clips liegen lokal in IndexedDB (js/clips.js), nicht in der Datenbank.
// ==========================================================================

import { listClips, MAX_CLIPS } from './clips.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const ago = (at) => {
  if (!at) return '';
  const mins = Math.floor((Date.now() - at) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const d = Math.floor(mins / 1440);
  return d <= 0 ? `${Math.floor(mins / 60)} h ago` : d === 1 ? 'yesterday' : `${d} days ago`;
};

let req = 0;

export async function renderReplays(root) {
  if (!root) return;
  const my = ++req;
  const clips = await listClips();
  if (my !== req) return;

  const cards = clips.map((c, i) => `
      <article class="rp-card has-replay" style="--i:${i}">
        <div class="rp-card__img">
          ${c.thumb ? `<img src="${c.thumb}" alt="" loading="lazy">` : ''}
          <button class="menu__item rp-play" data-action="clip-play" data-id="${esc(c.id)}" aria-label="Play clip"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg></button>
        </div>
        <div class="rp-card__body">
          <span class="rp-card__park">Clip ${i + 1} · ${(c.dur || 0).toFixed(1)} s</span>
          <h3 class="rp-card__name">${c.score ? num(c.score) : 'Free ride'}</h3>
          <div class="rp-card__best"><span>${esc(ago(c.at))}</span></div>
          <div class="rp-btns">
            <button class="menu__item rp-btn" data-action="clip-play" data-id="${esc(c.id)}">▶ Play &amp; export</button>
            <button class="menu__item rp-btn rp-btn--ghost" data-action="clip-del" data-id="${esc(c.id)}">Delete</button>
          </div>
        </div>
      </article>`).join('');

  const free = Math.max(0, MAX_CLIPS - clips.length);
  const empty = Array.from({ length: free }, (_, i) => `
      <article class="rp-card" style="--i:${clips.length + i}">
        <div class="rp-card__img rp-card__img--empty"></div>
        <div class="rp-card__body">
          <span class="rp-card__park">Free slot</span>
          <h3 class="rp-card__name">Empty</h3>
          <div class="rp-card__best"><span>Save the last 20 seconds in the pause menu.</span></div>
        </div>
      </article>`).join('');

  root.innerHTML = `
    <header class="pg-hd rp-head">
      <h2 class="pg-hd__t">Clips</h2>
      <p class="pg-hd__s">The last 20 seconds are always recorded. Save a clip in the pause menu, then watch it here${free ? '' : ' – all 5 slots are full'}. Clips stay on this device.</p>
    </header>
    <div class="rp-grid">${cards}${empty}</div>`;
}
