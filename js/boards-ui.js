// ==========================================================================
// boards-ui.js – Seite "Rankings" (Leiste oben)
//
// Neudesign (Entwurf): oben die Parks als Reiter (dazu "Community" mit Suche),
// rechts oben This week | All time. Darunter das Podest für die Top 3 und die
// Liste, rechts daneben Weekly rewards und der eigene Bestwert mit "Ride".
// Daten: park_leaderboard / weekly (bester Run pro Fahrer).
// ==========================================================================

import { LINES, MOODS } from './lines.js';
import { cleanSpec, toLine } from './parkbuilder.js';
import { loadBest } from './tricks.js';
import { auth } from './auth.js';
import { parkPhoto } from './parkphoto.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => Math.round(v || 0).toLocaleString('en-US').replace(/,/g, ' ');
const LIMIT = 50;
// Wochen-Belohnung der offiziellen Parks (gleich wie claim_weekly_rewards in schema.sql)
const PRIZE = [1000, 500, 250];

/** Zeit bis zum nächsten Reset: Sonntag 20:00 Schweizer Zeit (ms) */
// einmal anlegen (neu anlegen kostet jedes Mal spürbar Zeit – lief jede Sekunde, auch beim Fahren)
let _zurichFmt = null;
export function weeklyResetIn(now = Date.now()) {
  if (!_zurichFmt) _zurichFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Zurich', hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const parts = Object.fromEntries(_zurichFmt.formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const sec = wd * 86400 + Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  let left = 20 * 3600 - sec;
  if (left <= 0) left += 7 * 86400;
  return left * 1000;
}
/** Zeitzone der Reset-Zeit: CET (Winter) oder CEST (Sommer) */
function resetZone() {
  try {
    const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Zurich', timeZoneName: 'shortOffset' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value;
    return off === 'GMT+2' ? 'CEST' : 'CET';
  } catch (err) { return 'CET'; }
}
function fmtLeft(ms) {
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m % 60}m` : `${m % 60}m`;
}

const state = {
  tab: 'official',        // official | community
  period: 'all',          // all | week (Wochen-Rangliste)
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
  return `<button class="lb-park${on ? ' is-on' : ''}" data-action="lb-park" data-id="${esc(id)}" style="--i:${i}" title="${esc(sub)}">${esc(def.name)}</button>`;
}

/** Parks als Reiter oben (Neudesign) */
function paintList(root) {
  const box = root.querySelector('.js-lb-list');
  if (!box) return;
  const commBtn = `<button class="lb-park lb-park--comm${state.tab === 'community' ? ' is-on' : ''}" data-action="lb-tab" data-tab="${state.tab === 'community' ? 'official' : 'community'}">${state.tab === 'community' ? '← Official parks' : 'Community'}</button>`;
  if (state.tab === 'official') {
    box.innerHTML = LINES.map((l, i) => {
      state.defs.set(l.id, l);
      return parkCard(l.id, l, `Park ${l.num} · ${l.style}`, l.photo || parkPhoto(l.id), l.id === state.park, i);
    }).join('') + commBtn;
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
  box.innerHTML = commBtn + (cards.length ? cards.join('') : `<p class="lb-empty mono">${state.query ? 'No park found.' : 'No community parks yet.'}</p>`);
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
  const week = state.period === 'week';
  const prize = week && LINES.some((l) => l.id === id);   // Belohnung nur auf offiziellen Parks
  box.style.setProperty('--a', m.ui.a);
  box.style.setProperty('--b', m.ui.b);
  const left = weeklyResetIn();
  const official = LINES.some((l) => l.id === id);
  box.innerHTML = `
    <div class="lb-main">
      <div class="lb-podium js-lb-podium"><p class="lb-empty mono">Loading …</p></div>
      <ol class="lb-rows mono js-lb-rows"></ol>
    </div>
    <aside class="lb-aside">
      <div class="lb-card">
        <span class="lb-card__tag">Weekly rewards</span>
        <b class="lb-card__t">Top 3 win Steez</b>
        <p class="lb-card__p">#1 ${num(PRIZE[0])} · #2 ${num(PRIZE[1])} · #3 ${num(PRIZE[2])}<br>Resets Sunday 20:00 ${resetZone()}</p>
        <span class="lb-card__bar"><i style="width:${Math.round((1 - left / (7 * 86400000)) * 100)}%"></i></span>
        <small class="lb-card__s">${fmtLeft(left)} left</small>
      </div>
      <div class="lb-card">
        <span class="lb-card__k">${week ? 'Your best this week' : 'Your best here'}</span>
        <footer class="lb-you js-lb-you"></footer>
        ${official ? `<button class="menu__item lb-ride" data-line="${esc(id)}">Ride ${esc(def.name)}</button>` : ''}
      </div>
    </aside>`;
  const req = ++state.req;
  const r = week ? await auth.weeklyLeaderboard(id, LIMIT) : await auth.parkLeaderboard(id, LIMIT);
  if (req !== state.req || !box.isConnected) return;
  const pod = box.querySelector('.js-lb-podium');
  const list = box.querySelector('.js-lb-rows');
  const you = box.querySelector('.js-lb-you');
  const me = auth.signedIn ? auth.user.id : null;
  const mine = loadBest(id);
  if (!r.ok) { pod.innerHTML = `<p class="lb-empty mono">${esc(r.error || 'Could not load the leaderboard.')}</p>`; return; }
  const rows = r.rows || [];
  if (!rows.length) {
    pod.innerHTML = week
      ? '<p class="lb-empty lb-empty--big">No runs this week.<span class="mono">Be the first to finish this park this week!</span></p>'
      : `<p class="lb-empty lb-empty--big">No runs yet.<span class="mono">${mine ? 'Sign in to put your best run on the board.' : 'Be the first to finish this park!'}</span></p>`;
  } else {
    // Podest: 2 – 1 – 3
    const order = [1, 0, 2].filter((i) => rows[i]);
    pod.innerHTML = order.map((i) => {
      const row = rows[i];
      return `
        <div class="lb-step lb-step--${i + 1}${row.id === me ? ' is-me' : ''}">
          ${avatar(row, true)}
          <span class="lb-step__pos">#${i + 1}</span>
          <b class="lb-step__name">${esc(row.username)}</b>
          <span class="lb-step__score">${num(row.score)}</span>
          ${prize ? `<span class="lb-step__prize mono"><span class="sz-coin" aria-hidden="true">S</span>+${num(PRIZE[i])}</span>` : ''}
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
  if (week) {
    you.innerHTML = !auth.signedIn ? 'Sign in to join the weekly board'
      : pos >= 0 ? `You are <b>#${pos + 1}</b> this week with <b>${num(rows[pos].score)}</b>`
        : 'Finish a run here this week to get on the board';
    return;
  }
  you.innerHTML = !auth.signedIn
    ? (mine ? `Your best here: <b>${num(mine)}</b> · sign in to join the leaderboard` : 'Sign in to join the leaderboard')
    : pos >= 0 ? `You are <b>#${pos + 1}</b> with <b>${num(rows[pos].score)}</b>`
      : mine ? `Your best: <b>${num(mine)}</b> · not in the top ${LIMIT} yet` : 'Finish a run here to get on the board';
}

export function renderBoards(root, { weeklyPark } = {}) {
  if (weeklyPark) {
    state.tab = 'official';
    state.park = weeklyPark;
    state.period = 'week';
  }
  const week = state.period === 'week';
  root.innerHTML = `
    <header class="lb-top">
      <div class="pg-hd"><h2 class="pg-hd__t">Rankings</h2><p class="pg-hd__s">Best run of every rider.</p></div>
      <nav class="lb-period" aria-label="Time range">
        <button class="lb-period__b${week ? ' is-on' : ''}" data-action="lb-period" data-p="week">This week</button>
        <button class="lb-period__b${week ? '' : ' is-on'}" data-action="lb-period" data-p="all">All time</button>
      </nav>
    </header>
    <div class="lb-parks">
      ${state.tab === 'community' ? `<input class="lb-search mono js-lb-search" type="search" placeholder="Search park or rider" value="${esc(state.query)}" aria-label="Search community parks">` : ''}
      <div class="lb-list js-lb-list"></div>
    </div>
    <section class="lb-board js-lb-board" aria-live="polite"></section>`;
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
  if (action === 'lb-period') {
    if (state.period === el.dataset.p) return true;
    state.period = el.dataset.p;
    for (const b of root.querySelectorAll('.lb-period__b')) b.classList.toggle('is-on', b.dataset.p === state.period);
    paintBoard(root);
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
