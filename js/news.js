// ==========================================================================
// news.js – News-Seite: Berichte über grosse Updates (neueste zuerst)
//
// Jeder Eintrag: Datum, Titel, kurzer Text, ein oder mehrere Bilder aus
// assets/news/. Neue Einträge nur nach Rückfrage beim Besitzer des Spiels
// hinzufügen – nie selbständig etwas veröffentlichen.
// ==========================================================================

export const NEWS = [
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
    tag: 'Update',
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

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Liste in den Container schreiben (einmal reicht, die Einträge sind fest) */
export function renderNews(el) {
  if (!el || el.dataset.ready) return;
  el.dataset.ready = '1';
  el.innerHTML = NEWS.map((n) => `
    <article class="nw-post">
      <div class="nw-post__media nw-post__media--${Math.min(n.images.length, 2)}">
        ${n.images.map((im) => `<img src="${esc(im.src)}" alt="${esc(im.alt)}" loading="lazy" decoding="async">`).join('')}
      </div>
      <div class="nw-post__body">
        <span class="nw-post__meta mono"><b>${esc(n.tag)}</b>${esc(fmtDate(n.date))}</span>
        <h3 class="nw-post__title">${esc(n.title)}</h3>
        <p class="nw-post__text">${esc(n.text)}</p>
      </div>
    </article>`).join('');
}
