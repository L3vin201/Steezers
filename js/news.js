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
    id: 'snowboard',
    date: '2026-11-28',
    tag: 'New',
    title: 'Snowboard is here!',
    text: 'Switch between skis and snowboard in the Locker (Gear), choose Regular or Goofy. Same speed, same jumps, same points – only the tricks get snowboard names: Indy, Melon, Method, Stalefish, Frontside/Backside spins. Plus a cleaner Locker with tabs and 3 outfit slots.',
  },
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
    text: 'From 1 December the village gets ready for Christmas. Open a new door every day until the 24th – log in daily so you don\'t miss one.',
    images: [
      { src: 'assets/news/advent.jpg', alt: 'The Steezers ski village at dusk with lit windows and falling snow' },
    ],
  },
];

// Patch Notes: new = neu dazugekommen, changed = verbessert/geändert
export const UPDATES = [
  {
    id: 'u-2026-11-29-new-scoring',
    date: '2026-11-29',
    title: 'New scoring, new grabs, smoother game',
    new: [
      'Brand new scoring: no more combo streak – every trick counts right away, with much bigger scores',
      'More counts: grab type, hold time, big air (height + distance), late spins, switch, both spin directions, sweet spot landings, variety',
      'Points count up live while you are in the air',
      'Landings now matter: a clean landing (forward or switch) adds a green bonus, a bad one takes points off in red – and you see why (over-rotated, backseat, flat landing …)',
      'Only real airs count: butters and small hops on the ground give no points',
      'Run bonus at the finish: Clean run and Variety',
      'New grabs: Truck Driver (both hands on the tips) and Blunt, plus a bigger Iron Cross',
      'Performance overlay: press F3 while riding',
    ],
    changed: [
      'Much smoother game: faster ground checks, less work for the graphics card, fewer stutters',
      'Safety and Tail grabs are replaced by Truck Driver and Blunt (same keys)',
      'XP and Steez per run stay the same as before',
    ],
  },
  {
    id: 'u-2026-11-28-air-feel',
    date: '2026-11-28',
    title: 'Spin boost & smoother landings',
    new: [
      'Spin boost: spins start a touch slower, then kick in hard – with a wide-angle camera punch',
      'New setting «Speed effects» (Camera) to turn the camera punch off',
    ],
    changed: [
      'Landings: less knee bend and arm flailing, skis spread a little',
      'Tuck and pop charge: not as deep in the knees, poles stay outside the legs',
      'Charging pop while steering: skis go wider, arms stay calm',
    ],
  },
  {
    id: 'u-2026-11-28-aurora-hills',
    date: '2026-11-28',
    title: 'Aurora Hills & riding feel',
    new: [
      'New map: Aurora Hills – Big Air at night under the northern lights, three snow hills, the last one huge',
      'Christmas trees with lights along the course',
      'New replay camera «Gameplay»: watch your run exactly as you played it',
      'New tuck (hold W): upper body forward, hands on the knees',
    ],
    changed: [
      'Camera at head height, closer to the rider',
      'After a crash you get up right away and keep riding, no fade to black',
      'Calmer landings: slightly over-rotated landings turn back instead of further',
      'Rider: shorter upper body and arms',
      'Rider in the menu stands still, centered and looks forward',
      'Locker: only the starter patterns left, special patterns are shop items',
    ],
  },
  {
    id: 'u-2026-11-28-new-rider',
    date: '2026-11-28',
    title: 'New rider & cleaner style',
    new: [
      'New rider model with a cleaner look',
      'New starter outfit: black & white chevron jacket, white pants, blue goggles',
      'New home wallpaper',
    ],
    changed: [
      'Upright freestyle stance, arms close to the body',
      'Shorter skis and poles, poles point straight back',
      'Riding switch: skis slightly staggered, looking over your shoulder',
      'In the air: without input you turn into a clean landing (forward or switch) and look at your landing',
      'No more baggy switch in the Locker – baggy fits are now special shop items (L3vin201, Park Rat, Kitty Lounge)',
    ],
  },
  {
    id: 'u-2026-11-18-smoother-riding',
    date: '2026-11-18',
    title: 'Smoother riding',
    changed: [
      'Your rider moves looser: arms and body swing with every turn, landing and jump',
      'Freestyle stance instead of a racing tuck',
      'Cleaner air: arms stay close to your body and swing with your spins',
      'Clean layout flips: long body, straight legs',
      'Smoother movement in the air, no more twitching',
      'Cleaner rails: no more pull onto the rail, no bump at the end',
      'New look for all popups',
    ],
  },
  {
    id: 'u-2026-11-17-city-air',
    date: '2026-11-17',
    title: 'New park: City Air',
    text: 'A big air in the middle of the city: drop in from the scaffold tower under the floodlights, hit the biggest kicker in Steezers and land in front of the crowd.',
    new: [
      'One XXXXXL kicker with a long table – no speed limit, go as big as you can',
      'A tall scaffold ramp above a Swiss city at night, lights all the way to the horizon',
      'The finish is a square full of fans, with houses all around',
      'Take the glass elevator up the scaffold to ride again',
    ],
  },
  {
    id: 'u-2026-11-17-park-map',
    date: '2026-11-17',
    title: 'New park map',
    changed: [
      'A fresh, bright map when you hit Drop in',
      'No bar at the bottom anymore – just a Back button top left',
    ],
  },
  {
    id: 'u-2026-11-15-glasshouse',
    date: '2026-11-15',
    title: 'New park: Glasshouse',
    text: 'A giant indoor ski hall with a glass roof – our first indoor park.',
    new: [
      'Long jibs in a zigzag – ride one line through the whole hall or pick your feature',
      'Sky rails, a snake rail and a gap tube – each with its own kicker',
      'Jump onto the metal ball, mega rainbow on the big hill',
      'Twin kickers M, XL and XXL – with an up tube on the first hill',
    ],
  },
  {
    id: 'u-2026-11-15-replay-cams',
    date: '2026-11-15',
    title: 'Replay: new cameras & sharper export',
    text: 'Your replays now look like a real ski edit.',
    new: [
      'Auto camera – cuts like a ski edit: tripod at the landing, side angle on rails',
      'Lens camera – rides low, right behind you, wide angle',
    ],
    changed: [
      'Video export in 60 fps, sharper and with full graphics – perfect for TikTok',
    ],
  },
  {
    id: 'u-2026-11-15-timberline-rebuilt',
    date: '2026-11-15',
    title: 'Timberline rebuilt',
    text: 'The forest run is now built into the terrain.',
    new: [
      'Jumps sit on natural edges with long landings down the slope',
      'Three lines side by side all the way – long high rails, tubes, a hip, a spine and step-ups',
      'A high rail right after the start and a long tube in the first landing',
      'Twin-kicker drops to the finish',
    ],
    changed: [
      'More realistic sounds – snow, rails, wind, and echo in the hall',
      'The parks page is now a trail map',
    ],
  },
  {
    id: 'u-2026-11-14-graphics-timberline',
    date: '2026-11-14',
    title: 'New graphics settings and Timberline tweaks',
    text: 'Smoother on every device, and better platforms in Timberline.',
    changed: [
      'Graphics settings are now Performance, Balanced and Quality – Performance is the new default',
      'Timberline: the jib platforms are a bit lower and every rail has its own takeoff',
      'Timberline: the rails and tubes on the platforms sit higher – you need a real pop to get on',
    ],
  },
  {
    id: 'u-2026-11-14-rails',
    date: '2026-11-14',
    title: 'Better rails and tubes',
    text: 'Jibbing looks and feels a lot more real.',
    changed: [
      'Your skis now move on their own on rails and tubes – they flex when you land, work for balance and shift when you load a pop or spin',
      'Smoother lock-on when you land on a rail',
      'Skis spread a little when you pop',
      'Riding switch stays upright, even when you go for speed',
    ],
  },
  {
    id: 'u-2026-11-14-jib-line',
    date: '2026-11-14',
    title: 'New jib line in Timberline',
    text: 'The Mega Box is gone – three big jibs take its place.',
    new: [
      'Three high, shaped platforms with a jib on each: a kinked gap tube, a rainbow rail and a gap rail',
      'The ramp up is the takeoff – send it straight onto the jib',
      'Ride through the gaps between the platforms if you want to skip them',
    ],
  },
  {
    id: 'u-2026-11-14-forest-kickers',
    date: '2026-11-14',
    title: 'Timberline forest and new kickers',
    text: 'A new forest and cleaner kickers.',
    new: [
      'Timberline has a new winter forest: tall bare trees with snow on the branches',
    ],
    changed: [
      'Kicker hills are narrower with sharp, shaped edges',
      'Longer tables and shorter, steeper landings',
      'The forest edge in Timberline is more natural, with gaps and groups of trees',
    ],
  },
  {
    id: 'u-2026-11-14-snow-camera',
    date: '2026-11-14',
    title: 'New snow and camera update',
    text: 'The hill looks and rides better.',
    new: [
      'Snow sparkles in the sun',
      'Deep groomer corduroy on the piste, kickers and hills – now in Timberline too',
    ],
    changed: [
      'Camera is closer, calmer and keeps you in the center',
      'Camera sits slightly to the side so you see what\'s ahead',
      'Camera pulls back a little in the air',
      'A bit more speed and a stronger pole push',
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
      'Skis: Flames and Steezers Logo',
      'Free in the Locker: Baggy jacket and Baggy pants in every color',
    ],
    changed: [],
  },
  {
    id: 'u-2026-11-12-light',
    date: '2026-11-12',
    title: 'A new light on the mountain',
    text: 'Clean white snow, soft blue shadows and real snowfall.',
    new: [
      'Snowfall rebuilt: every flake falls and drifts its own way, and they rush at you when you ride fast',
    ],
    changed: [
      'New lighting: clean white snow and light blue shadows instead of pink and dark',
      'Snow has a soft shine in the sun, rails shine silver',
      'Sunset feels like evening again',
      'Smoother on High graphics',
    ],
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
    id: 'u-2026-11-12',
    date: '2026-11-12',
    title: 'Ride feel & tricks',
    text: 'The biggest gameplay update so far: the rider moves with the whole body and there are a lot more tricks to stack.',
    new: [
      'Butters: press, nose and tail butters – the skis bend and stay on the snow',
      'Off-axis spins: cork, rodeo and misty',
      'Switch grabs mid-air and hold double grabs',
      'Lipslide and pretzel out on rails',
      'Pop on rails, boxes and tubes',
      'Levels and XP: 50 levels, XP from every run (account needed)',
    ],
    changed: [
      'Rider moves with the whole body: wind-up with the arms, balance in the air, landing flex',
      'Grabs reworked: real freeski shapes that adapt to the spin',
      'Landings are more forgiving – only landing off your skis is a crash',
      'Spins stop when you let go, less spin help on landing',
      'Rails are always ridden to the end',
      'Hold R for 2 seconds to restart the run (respawn button removed)',
      'Cleaner menus: every page in the same look',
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
      'Skating push without poles, calmer arms',
      'Collar follows the jacket colour',
    ],
  },
  {
    id: 'u-2026-11-09',
    date: '2026-11-09',
    title: 'New rider',
    text: 'A fresh rider model with a real freestyle stance.',
    new: [
      'New rider model with a removable neck gaiter and face',
      'More realistic crash animation',
    ],
    changed: [
      'Freestyle stance with a wider stance on jibs',
      'Smaller, cleaner ski boots and parallel skis',
      'Realistic rail locking',
      'Park Builder: kickers reserve the space of their real hill',
    ],
  },
  {
    id: 'u-2026-11-08',
    date: '2026-11-08',
    title: 'Kickers, replay video & Skyline',
    text: 'New kicker shape, a second park and replays you can save as video.',
    new: [
      'Skyline: a big air park',
      'Save your replay as MP4 video (9:16 for TikTok or 16:9)',
      'New start screen',
    ],
    changed: [
      'Kickers: take-off on its own hill, level table, flatter landings',
      'Realistic corduroy on the piste',
      'Smoother spins and flips in the air',
      'Clean, subtle transitions between screens',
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
    date: '2026-11-18',
    items: [
      'Replays and ghosts work again in City Air',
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
    date: '2026-11-12',
    items: [
      'Fixed dark rectangles over the mountains on High graphics',
      'Skis no longer go into the kicker while charging a pop',
      'No more sinking into a kicker during a butter',
      'Popping on a kicker ramp no longer drops you through it',
      'Rider and camera no longer jump when a butter ends',
      'Boots stay in the bindings during grabs',
      'Skis no longer go through the legs during grabs',
      'Holding a grab into the landing is a crash again',
      'Spins no longer keep going after you let go of the key',
      'No more sudden super fast spins',
      'No more hitches when a grab starts',
    ],
  },
  {
    date: '2026-11-09',
    items: [
      'Fixed a hang when starting a run',
      'Fixed a black flicker at the start',
      'Fixed respawning in the wrong spot',
      'Phone: spins and flips now match the keyboard exactly',
      'Removed the black line between goggles, face and collar',
    ],
  },
  {
    date: '2026-11-08',
    items: [
      'Boxes and tubes lock on in the air',
      'Less flicker on features',
      'Phone: spins and flips as fast as on PC',
      'No more ridges on features in Timberline',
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
