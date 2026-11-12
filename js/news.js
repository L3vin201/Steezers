// ==========================================================================
// news.js – News-Seite mit drei Bereichen (neueste zuerst):
//   Announcements – grosse Neuigkeiten mit Bildern aus assets/news/
//   Updates       – Patch Notes: was neu ist und was sich geändert hat
//   Bug fixes     – kurze Liste, was repariert wurde
//
// Neue Einträge nur nach Rückfrage beim Besitzer des Spiels hinzufügen –
// nie selbständig etwas veröffentlichen.
// ==========================================================================

export const ANNOUNCEMENTS = [
  {
    id: 'mobile-2026-11',
    date: '2026-11-07',
    tag: 'New',
    title: 'Now on phones and tablets',
    text: 'Steezers now runs on your phone and tablet. Turn your device sideways, steer with the thumb stick on the left and pop and grab with the buttons on the right. The home screen also got a new look: a small ski village that follows the time of day of your park, with the lights coming on at dusk.',
    images: [
      { src: 'assets/news/mobile-touch.jpg', alt: 'Touch controls on a phone: thumb stick and pop button with grabs' },
      { src: 'assets/news/mobile-village.jpg', alt: 'The ski village on the home screen at night with lit windows' },
    ],
  },
  {
    id: 'graphics-2026-11',
    date: '2026-11-02',
    tag: 'Big update',
    title: 'A new look on the mountain',
    text: 'The parks got a full visual overhaul. A real blue sky with sun and high clouds, white snow with fresh corduroy, kickers shaped from snow, sprayed dye lines, and rails, boxes and tubes made of steel that catch the sun.',
    images: [
      { src: 'assets/news/graphics-park.jpg', alt: 'Grauhorn park under a blue sky with snowy peaks' },
      { src: 'assets/news/graphics-kicker.jpg', alt: 'Close-up of a snow kicker with blue dye lines' },
    ],
  },
  {
    id: 'replay-2026-11',
    date: '2026-11-01',
    tag: 'New',
    title: 'Replay mode',
    text: 'Watch your run again from the pause menu or after the finish. Switch between follow, TV and orbit cameras, slow it down to 0.5× or 0.25× and hide the UI for clean clips.',
    images: [
      { src: 'assets/news/replay.jpg', alt: 'Replay of a run with the replay controls' },
    ],
  },
];

// Patch Notes: new = neu dazugekommen, changed = verbessert/geändert
export const UPDATES = [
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
    date: '2026-11-12',
    items: [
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

const VIEWS = {
  announcements: () => ANNOUNCEMENTS.map((n) => `
    <article class="nw-post">
      <div class="nw-post__media nw-post__media--${Math.min(n.images.length, 2)}">
        ${n.images.map((im) => `<img src="${esc(im.src)}" alt="${esc(im.alt)}" loading="lazy" decoding="async">`).join('')}
      </div>
      <div class="nw-post__body">
        <span class="nw-post__meta mono"><b>${esc(n.tag)}</b>${esc(fmtDate(n.date))}</span>
        <h3 class="nw-post__title">${esc(n.title)}</h3>
        <p class="nw-post__text">${esc(n.text)}</p>
      </div>
    </article>`).join(''),

  updates: () => UPDATES.map((u, i) => `
    <article class="nw-notes${i === 0 ? ' is-latest' : ''}">
      <header class="nw-notes__head">
        <span class="nw-post__meta mono">${i === 0 ? '<b>Latest</b>' : ''}${esc(fmtDate(u.date))}</span>
        <h3 class="nw-notes__title">${esc(u.title)}</h3>
        <p class="nw-notes__text">${esc(u.text)}</p>
      </header>
      <div class="nw-notes__cols">
        ${list('new', 'New', u.new)}
        ${list('changed', 'Improved', u.changed)}
      </div>
    </article>`).join(''),

  fixes: () => FIXES.map((f) => `
    <article class="nw-fixes">
      <span class="nw-fixes__date mono">${esc(fmtDate(f.date))}<i>${f.items.length} fixes</i></span>
      <ul>${f.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </article>`).join(''),
};

let current = 'announcements';

function paint(root) {
  const feed = root.querySelector('#nw-feed');
  for (const b of root.querySelectorAll('[data-action="nw-tab"]')) {
    const on = b.dataset.key === current;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  feed.dataset.view = current;
  feed.innerHTML = VIEWS[current]();
  feed.scrollTop = 0;
}

/** News-Seite zeichnen (beim Öffnen) */
export function renderNews(feed) {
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
  if (!feed.dataset.view) paint(root);
}

/** Tab wechseln (Aktion aus dem Menü) */
export function newsAction(action, el) {
  if (action !== 'nw-tab' || !el.dataset.key || el.dataset.key === current) return;
  current = el.dataset.key;
  paint(el.closest('.nw'));
}
