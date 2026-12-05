// ==========================================================================
// news.js – News-Seite mit drei Bereichen (neueste zuerst):
//   Announcements – grosse Neuigkeiten mit Bildern aus assets/news/
//   Updates       – Patch Notes: was neu ist und was sich geändert hat
//   Bug fixes     – kurze Liste, was repariert wurde
//
// Neue Einträge nur nach Rückfrage beim Besitzer des Spiels hinzufügen –
// nie selbständig etwas veröffentlichen.
// ==========================================================================

import { daysUntilDec1, adventLabel } from './advent.js';

// Offizielles Release (Ende der Beta). Zeitpunkt in UTC: 18:00 Schweizer Zeit.
export const RELEASE_AT = '2026-11-28T17:00:00Z';

export const ANNOUNCEMENTS = [
  {
    id: 'release-1-0',
    kind: 'release',
    tag: 'Official release',
    title: 'Steezers 1.0',
    text: 'The beta is almost over. On release day Steezers leaves the beta – be there when it drops.',
  },
  {
    id: 'advent-2026',
    kind: 'advent',
    date: '2026-11-12',
    tag: 'Coming soon',
    title: 'Advent calendar',
    text: 'Open a new door every day from 1 to 24 December.',
    images: [
      { src: 'assets/bg/default/home.jpg', alt: 'The Steezers skatepark at sunset' },
    ],
  },
];

// Patch Notes: new = neu dazugekommen, changed = verbessert/geändert
export const UPDATES = [
  {
    id: 'u-2026-12-05-backyard-bowl',
    date: '2026-12-05',
    title: 'Backyard bowl, coping grinds & new menus',
    new: [
      'Grind the coping of the Backyard bowl: 50-50, boardslide, nosegrind, 5-0 and more',
      'All parks: Shift when landing on a rail = boardslide, W/S on the rail = nose or tail',
      'Ollie out: hold W and ollie up the wall to pop out onto the deck',
      'New How to play page (bottom left on Home)',
    ],
    changed: [
      'Backyard: smoother drop-ins, stronger pumping, airs fly back into the wall, cleaner landings',
      'Backyard: you can ride on the sand around the park, fewer small bumps in the bowl',
      'New Home: weekly, challenges and daily shop at a glance, pick your game mode in a popup',
      'New Locker: your rider in the middle, all parts and outfits around',
      'New pause menu',
    ],
  },
  {
    id: 'u-2026-11-29-new-scoring',
    date: '2026-11-29',
    title: 'New scoring and smoother riding',
    new: [
      'Brand new scoring: no more combo streak – every trick counts right away, with much bigger scores',
      'More counts: grab type, hold time, big air (height + distance), late spins, switch, both spin directions, sweet spot landings, variety',
      'Points count up live while you are in the air',
      'Landings now matter: a clean landing (forward or switch) adds a green bonus, a bad one takes points off in red – and you see why (over-rotated, backseat, flat landing …)',
      'Run bonus at the finish: Clean run and Variety',
      'Performance overlay: press F3 while riding',
    ],
    changed: [
      'Much smoother game: faster ground checks, less work for the graphics card, fewer stutters',
      'XP and Steez per run stay the same as before',
    ],
  },
  {
    id: 'u-2026-11-18-smoother-riding',
    date: '2026-11-18',
    title: 'Smoother riding',
    changed: [
      'Your rider moves looser: arms and body swing with every turn, landing and jump',
      'Cleaner air: arms stay close to your body and swing with your spins',
      'Smoother movement in the air, no more twitching',
      'Cleaner rails: no more pull onto the rail, no bump at the end',
      'New look for all popups',
    ],
  },
  {
    id: 'u-2026-11-15-replay-cams',
    date: '2026-11-15',
    title: 'Replay: new cameras & sharper export',
    text: 'Automatic cuts and multiple replay camera angles.',
    new: [
      'Auto camera – switches between a landing view and a side angle on rails',
      'Lens camera – rides low, right behind you, wide angle',
    ],
    changed: [
      'Video export in 60 fps, sharper and with full graphics – perfect for TikTok',
    ],
  },
  {
    id: 'u-2026-11-13-crew',
    date: '2026-11-13',
    title: 'Crew instead of Party',
    text: 'Riding with friends is now much simpler.',
    new: [
      'Invite friends in your friends list with "+ Crew"',
      'On Home you see where your crew is riding right now',
      'Everyone drops in on their own – pick the same park and you ride together',
      'Friends window now has tabs: Friends, Requests, Invites',
    ],
    changed: ['The Party tab is gone – the crew replaces it'],
  },
  {
    id: 'u-2026-11-13-shop',
    date: '2026-11-13',
    title: 'Shop & Steez',
    text: 'A new currency, a new Shop and new gear.',
    new: [
      'Steez: earn them with every run and every level up, see them after each run',
      'Shop with daily items – look at every piece in 3D, try it on your rider, buy it',
      'First sets: Park Rat (oversize hoodie, low baggy pants, beanie helmet) and Night Glow (neon stripes that glow at night)',
      'Free in the Locker: Baggy jacket and Baggy pants in every color',
    ],
    changed: [],
  },
  {
    id: 'u-2026-11-12-domain',
    date: '2026-11-12',
    title: 'New home: steezers.app',
    text: 'Steezers has its own address now. Bookmark steezers.app – the old link still works and takes you over.',
    new: [
      'New address: steezers.app – your outfit, settings and stats come with you',
      'News page with announcements, updates and bug fixes',
    ],
    changed: [
      'Friends, party and account pages in the same clean look as the rest',
    ],
  },
  {
    id: 'u-2026-11-10',
    date: '2026-11-10',
    title: 'Friends & crew',
    text: 'The friends page got a redesign and your rider looks better than ever.',
    new: [
      'Crew wall with a compare popup for you and your friends',
      'See which friends are online',
      'Friends page works without an account',
    ],
    changed: [
      'Collar follows the jacket colour',
    ],
  },
];

export const FIXES = [
  {
    date: '2026-11-28',
    items: [
      'Hands no longer glitch',
      'Sleeves no longer stick to the body',
      'Clean edges on helmet, goggles, face and collar',
      'Pants legs no longer touch at the bottom',
    ],
  },
  {
    date: '2026-11-17',
    items: [
      'A worse run no longer replaces your best run replay',
    ],
  },
  {
    date: '2026-11-15',
    items: [
      'Riding sideways into the wall of a platform or kicker no longer teleports you on top',
    ],
  },
  {
    date: '2026-11-14',
    items: [
      'Fixed a jitter when hopping over a kink on a rail',
    ],
  },
  {
    date: '2026-11-13',
    items: [
      'Crew online: other riders show up with much less delay, and no more stutter when someone pauses or finishes',
      'Smoother menus and faster Drop in on slower laptops',
      'Fixed black flickering boxes while riding on some laptops',
      'Crew invites and friend requests now arrive instantly',
    ],
  },
  {
    date: '2026-11-09',
    items: [
      'Fixed a hang when starting a run',
      'Fixed a black flicker at the start',
      'Fixed respawning in the wrong spot',
      'Removed the black line between goggles, face and collar',
    ],
  },
];

const TABS = [
  ['announcements', 'Announcements'],
  ['updates', 'Updates'],
  ['fixes', 'Bug fixes'],
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const list = (cls, label, items) => (items && items.length ? `
  <div class="nw-notes__group nw-notes__group--${cls}">
    <span class="nw-notes__label mono">${label}</span>
    <ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  </div>` : '');

// Release: grosser Countdown (Tage, Stunden, Minuten, Sekunden), tickt live
const pad = (v) => String(v).padStart(2, '0');
function releaseParts(now = Date.now()) {
  const left = Math.max(0, Date.parse(RELEASE_AT) - now);
  const s = Math.floor(left / 1000);
  return { left, d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
function releaseWhen() {
  const d = new Date(RELEASE_AT);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}
function release(n) {
  const t = releaseParts();
  const out = t.left <= 0;
  const cell = (k, v, label) => `<div class="nw-rel__cell"><b data-k="${k}">${pad(v)}</b><span class="mono">${label}</span></div>`;
  return `
    <article class="nw-rel${out ? ' is-out' : ''}" data-release>
      <div class="nw-rel__glow" aria-hidden="true"></div>
      <div class="nw-rel__top">
        <span class="nw-post__meta mono"><b>${esc(n.tag)}</b>${esc(releaseWhen())}</span>
        <span class="nw-rel__beta mono">${out ? 'Out now' : 'Beta ends in'}</span>
      </div>
      <h3 class="nw-rel__title">${esc(n.title)}</h3>
      <div class="nw-rel__clock" role="timer" aria-live="off">
        ${cell('d', t.d, 'Days')}<i>:</i>${cell('h', t.h, 'Hours')}<i>:</i>${cell('m', t.m, 'Minutes')}<i>:</i>${cell('s', t.s, 'Seconds')}
      </div>
      <p class="nw-rel__text">${esc(out ? 'Steezers 1.0 is out. Drop in!' : n.text)}</p>
    </article>`;
}
let releaseTimer = 0;
function tickRelease() {
  const el = document.querySelector('[data-release]');
  if (!el || !el.isConnected || el.offsetParent === null) { clearInterval(releaseTimer); releaseTimer = 0; return; }
  const t = releaseParts();
  for (const k of ['d', 'h', 'm', 's']) {
    const b = el.querySelector(`[data-k="${k}"]`);
    const v = pad(t[k]);
    if (b && b.textContent !== v) {
      b.textContent = v;
      b.classList.remove('is-tick');
      void b.offsetWidth;
      b.classList.add('is-tick');
    }
  }
  if (t.left <= 0 && !el.classList.contains('is-out')) { clearInterval(releaseTimer); releaseTimer = 0; paintCurrent(); }
}
function startReleaseTimer() {
  clearInterval(releaseTimer);
  releaseTimer = document.querySelector('[data-release]') ? setInterval(tickRelease, 1000) : 0;
}

// Adventskalender: Bild links, rechts Countdown und die 24 Türchen
function advent(n) {
  const d = daysUntilDec1();
  const im = n.images[0];
  const doors = Array.from({ length: 24 }, (_, i) => `<span class="nw-advent__door"><i>${i + 1}</i></span>`).join('');
  return `
    <article class="nw-advent">
      <div class="nw-advent__media">
        <img src="${esc(im.src)}" alt="${esc(im.alt)}" decoding="async">
        <span class="nw-advent__ribbon mono">Opens 1 Dec</span>
      </div>
      <div class="nw-advent__body">
        <span class="nw-post__meta mono"><b>${esc(n.tag)}</b>${esc(fmtDate(n.date))}</span>
        <h3 class="nw-advent__title">${esc(n.title)}</h3>
        <p class="nw-advent__text">${esc(n.text)}</p>
        <div class="nw-advent__count">
          <span class="mono">Doors open</span>
          <b>${esc(d > 0 ? adventLabel(d) : 'now')}</b>
        </div>
        <div class="nw-advent__doors" aria-hidden="true">${doors}</div>
      </div>
    </article>`;
}

const VIEWS = {
  announcements: () => ANNOUNCEMENTS.map((n) => (n.kind === 'release' ? release(n) : n.kind === 'advent' ? advent(n) : `
    <article class="nw-post${n.images && n.images.length ? '' : ' nw-post--text'}">
      ${n.images && n.images.length ? `<div class="nw-post__media nw-post__media--${Math.min(n.images.length, 2)}">
        ${n.images.map((im) => `<img src="${esc(im.src)}" alt="${esc(im.alt)}" loading="lazy" decoding="async">`).join('')}
      </div>` : ''}
      <div class="nw-post__body">
        <span class="nw-post__meta mono"><b>${esc(n.tag)}</b>${esc(fmtDate(n.date))}</span>
        <h3 class="nw-post__title">${esc(n.title)}</h3>
        <p class="nw-post__text">${esc(n.text)}</p>
      </div>
    </article>`)).join(''),

  updates: () => UPDATES.map((u, i) => `
    <article class="nw-notes${i === 0 ? ' is-latest' : ''}">
      <header class="nw-notes__head">
        <span class="nw-post__meta mono">${i === 0 ? '<b>Latest</b>' : ''}${esc(fmtDate(u.date))}</span>
        <h3 class="nw-notes__title">${esc(u.title)}</h3>
        ${u.text ? `<p class="nw-notes__text">${esc(u.text)}</p>` : ''}
      </header>
      <div class="nw-notes__cols">
        ${list('new', 'New', u.new)}
        ${list('changed', 'Improved', u.changed)}
      </div>
    </article>`).join(''),

  fixes: () => FIXES.map((f) => `
    <article class="nw-fixes">
      <span class="nw-fixes__date mono">${esc(fmtDate(f.date))}<i>${f.items.length} fix${f.items.length === 1 ? '' : 'es'}</i></span>
      <ul>${f.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </article>`).join(''),
};

let current = 'announcements';

function paint(root) {
  lastRoot = root;
  const feed = root.querySelector('#nw-feed');
  for (const b of root.querySelectorAll('[data-action="nw-tab"]')) {
    const on = b.dataset.key === current;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  feed.dataset.view = current;
  feed.innerHTML = VIEWS[current]();
  feed.scrollTop = 0;
  startReleaseTimer();
}

let lastRoot = null;
function paintCurrent() { if (lastRoot) paint(lastRoot); }

/** News-Seite zeichnen (beim Öffnen) */
export function renderNews(feed, view) {
  if (!feed) return;
  const root = feed.closest('.nw') || feed.parentElement;
  if (!root.querySelector('.nw__tabs')) {
    const head = root.querySelector('.cm__head');
    const tabs = document.createElement('div');
    tabs.className = 'seg pk__seg nw__tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'News');
    tabs.innerHTML = TABS.map(([k, label]) => `<button class="menu__item seg__btn" data-action="nw-tab" data-key="${k}" role="tab">${label}</button>`).join('');
    head.appendChild(tabs);
  }
  if (view) current = view;
  if (feed.dataset.view !== current) paint(root);
  else startReleaseTimer();
}

/** Tab wechseln (Aktion aus dem Menü) */
export function newsAction(action, el) {
  if (action !== 'nw-tab' || !el.dataset.key || el.dataset.key === current) return;
  current = el.dataset.key;
  paint(el.closest('.nw'));
}
