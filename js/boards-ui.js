// ==========================================================================
// boards-ui.js – Seite "Leaderboards" (untere Leiste, zwischen Party und News)
//
// Links die Parks zum Auswählen: offizielle Parks als Foto-Karten, im Reiter
// "Community" die Community-Parks mit Suche (Name oder Ersteller). Rechts die
// Rangliste des gewählten Parks: Podest für die Top 3, darunter die Liste,
// unten die eigene Platzierung. Daten: park_leaderboard (bester Run pro
// Fahrer, gleich wie bisher in der Parkauswahl).
// ==========================================================================

import { LINES, MOODS } from './lines.js';
import { cleanSpec, toLine } from './parkbuilder.js';
import { loadBest } from './tricks.js';
import { auth } from './auth.js';
import { parkPhoto } from './parkphoto.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => Math.round(v || 0).toLocaleString('en-US').replace(/,/g, ' ');
const LIMIT = 50;

const state = {
  tab: 'official',        // official | community
  park: LINES[0].id,      // gewählter Park
  query: '',
  community: null,        // geladene Community-Parks (null = noch nicht geladen)
  defs: new Map(),        // Park-ID → Park-Definition (für Name/Stimmung)
  req: 0,                 // laufende Anfrage (alte Antworten verwerfen)
};

/** Community-Parks laden (einmal, bzw. bei neuer Suche) */
async function loadCommunity(root) {
  state.community = null;
  paintList(root);
  const r = await auth.communityParks(60, state.query);
  state.community = r.ok ? r.parks : [];
  state.communityError = r.ok ? '' : r.error;
  paintList(root);
}

function parkCard(id, def, sub, photo, on, i) {
  const m = MOODS[def.mood] || MOODS.day;
  const best = loadBest(id);
  return `
    <button class="lb-park${on ? ' is-on' : ''}" data-action="lb-park" data-id="${esc(id)}" style="--a:${m.ui.a};--b:${m.ui.b};--i:${i}">
      <span class="lb-park__img">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : '<i aria-hidden="true"></i>'}</span>
      <span class="lb-park__txt">
        <b>${esc(def.name)}</b>
        <span class="mono">${esc(sub)}</span>
        ${best ? `<em class="mono">Your best ${num(best)}</em>` : ''}
      </span>
    </button>`;
}

/** linke Spalte: Parks */
function paintList(root) {
  const box = root.querySelector('.js-lb-list');
  if (!box) return;
  if (state.tab === 'official') {
    box.innerHTML = LINES.map((l, i) => {
      state.defs.set(l.id, l);
      return parkCard(l.id, l, `Park ${l.num} · ${l.style}`, l.photo || parkPhoto(l.id), l.id === state.park, i);
    }).join('');
    return;
  }
  if (state.community === null) { box.innerHTML = '<p class="lb-empty mono">Loading parks …</p>'; return; }
  if (state.communityError) { box.innerHTML = `<p class="lb-empty mono">${esc(state.communityError)}</p>`; return; }
  const cards = [];
  state.community.forEach((r, i) => {
    const spec = cleanSpec({ ...r.spec, id: r.id, author: r.author || '' });
    if (!spec) return;
    const def = toLine(spec);
    state.defs.set(def.id, def);
    cards.push(parkCard(def.id, def, `by ${r.author || '—'}`, parkPhoto(def.id), def.id === state.park, i));
  });
  box.innerHTML = cards.length ? cards.join('') : `<p class="lb-empty mono">${state.query ? 'No park found.' : 'No community parks yet.'}</p>`;
}

function avatar(row, big = false) {
  return `<span class="fr-avatar lb-av${big ? ' lb-av--big' : ''}" data-outfit="${esc(JSON.stringify(row.outfit || {}))}">${esc((row.username || '?')[0])}</span>`;
}

/** rechte Seite: Rangliste des gewählten Parks */
async function paintBoard(root) {
  const box = root.querySelector('.js-lb-board');
  if (!box) return;
  const id = state.park;
  if (!id) { box.innerHTML = '<p class="lb-empty lb-empty--big">Pick a park<span class="mono">Choose a community park on the left.</span></p>'; return; }
  const def = state.defs.get(id) || LINES.find((l) => l.id === id) || LINES[0];
  const m = MOODS[def.mood] || MOODS.day;
  box.style.setProperty('--a', m.ui.a);
  box.style.setProperty('--b', m.ui.b);
  box.innerHTML = `
    <header class="lb-head">
      <span class="lb-head__kicker mono">${state.tab === 'official' ? `Park ${esc(def.num || '')}` : 'Community park'} · best run per rider</span>
      <h3 class="lb-head__title">${esc(def.name)}</h3>
    </header>
    <div class="lb-podium js-lb-podium"><p class="lb-empty mono">Loading …</p></div>
    <ol class="lb-rows mono js-lb-rows"></ol>
    <footer class="lb-you mono js-lb-you"></footer>`;
  const req = ++state.req;
  const r = await auth.parkLeaderboard(id, LIMIT);
  if (req !== state.req || !box.isConnected) return;
  const pod = box.querySelector('.js-lb-podium');
  const list = box.querySelector('.js-lb-rows');
  const you = box.querySelector('.js-lb-you');
  const me = auth.signedIn ? auth.user.id : null;
  const mine = loadBest(id);
  if (!r.ok) { pod.innerHTML = `<p class="lb-empty mono">${esc(r.error || 'Could not load the leaderboard.')}</p>`; return; }
  const rows = r.rows || [];
  if (!rows.length) {
    pod.innerHTML = `<p class="lb-empty lb-empty--big">No runs yet.<span class="mono">${mine ? 'Sign in to put your best run on the board.' : 'Be the first to finish this park!'}</span></p>`;
  } else {
    // Podest: 2 – 1 – 3
    const order = [1, 0, 2].filter((i) => rows[i]);
    pod.innerHTML = order.map((i) => {
      const row = rows[i];
      return `
        <div class="lb-step lb-step--${i + 1}${row.id === me ? ' is-me' : ''}">
          ${avatar(row, true)}
          <b class="lb-step__name">${esc(row.username)}</b>
          <span class="lb-step__score mono">${num(row.score)}</span>
          <span class="lb-step__block"><i>${i + 1}</i></span>
        </div>`;
    }).join('');
    list.innerHTML = rows.slice(3).map((row, k) => `
      <li class="${row.id === me ? 'is-me' : ''}" style="--i:${Math.min(k, 14)}">
        <span class="lb-rows__pos">${k + 4}</span>
        <span class="lb-rows__name">${avatar(row)}${esc(row.username)}</span>
        <b>${num(row.score)}</b>
      </li>`).join('');
  }
  const pos = me ? rows.findIndex((row) => row.id === me) : -1;
  you.innerHTML = !auth.signedIn
    ? (mine ? `Your best here: <b>${num(mine)}</b> · sign in to join the leaderboard` : 'Sign in to join the leaderboard')
    : pos >= 0 ? `You are <b>#${pos + 1}</b> with <b>${num(rows[pos].score)}</b>`
      : mine ? `Your best: <b>${num(mine)}</b> · not in the top ${LIMIT} yet` : 'Finish a run here to get on the board';
}

export function renderBoards(root) {
  root.innerHTML = `
    <header class="cm__head lb-top">
      <div>
        <span class="acc__eyebrow mono">Who rides it best</span>
        <h2 class="acc__title cm__title">Leaderboards</h2>
      </div>
      <nav class="sz-tabs lb-tabs">
        <button class="sz-tab${state.tab === 'official' ? ' is-on' : ''}" data-action="lb-tab" data-tab="official">Official parks</button>
        <button class="sz-tab${state.tab === 'community' ? ' is-on' : ''}" data-action="lb-tab" data-tab="community">Community</button>
      </nav>
    </header>
    <div class="lb">
      <aside class="lb-side">
        ${state.tab === 'community' ? `<input class="lb-search mono js-lb-search" type="search" placeholder="Search park or rider" value="${esc(state.query)}" aria-label="Search community parks">` : ''}
        <div class="lb-list js-lb-list"></div>
      </aside>
      <section class="lb-board js-lb-board" aria-live="polite"></section>
    </div>`;
  paintList(root);
  if (state.tab === 'community' && state.community === null) loadCommunity(root);
  paintBoard(root);
  const s = root.querySelector('.js-lb-search');
  if (s) {
    let t = 0;
    s.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => { state.query = s.value.trim(); loadCommunity(root); }, 350);
    });
  }
}

/** Klicks auf der Seite. Rückgabe true = erledigt */
export function boardsAction(action, el, root) {
  if (action === 'lb-tab') {
    if (state.tab === el.dataset.tab) return true;
    state.tab = el.dataset.tab;
    if (state.tab === 'official') state.park = LINES[0].id;
    else state.park = null;
    renderBoards(root);
    if (state.tab === 'community') {
      // ersten Community-Park wählen, sobald geladen
      const wait = setInterval(() => {
        if (state.community === null) return;
        clearInterval(wait);
        if (!state.park && state.community.length) {
          const first = root.querySelector('.lb-park');
          if (first) boardsAction('lb-park', first, root);
        } else if (!state.community.length) {
          const b = root.querySelector('.js-lb-board');
          if (b) b.innerHTML = '<p class="lb-empty lb-empty--big">Pick a park<span class="mono">Community parks show up here once riders publish them.</span></p>';
        }
      }, 100);
    }
    return true;
  }
  if (action === 'lb-park') {
    state.park = el.dataset.id;
    for (const b of root.querySelectorAll('.lb-park')) b.classList.toggle('is-on', b === el);
    paintBoard(root);
    return true;
  }
  return false;
}
