// ==========================================================================
// shop.js – Shop (ENTWURF)
//
// Aufbau: oben ein grosses Featured-Set, daneben die Tagesauswahl mit
// Countdown bis zum Wechsel (00:00 UTC), darunter der ganze Katalog nach
// Kategorien. Bezahlt wird mit Steez (eigene Spiel-Währung, nur verdient:
// Runs, Level-ups). Kontostand und Käufe kommen später aus Supabase (auf dem
// Server geprüft) – hier sind Items, Preise und Kontostand noch Beispiele,
// gekauft werden kann noch nichts.
// ==========================================================================

import { OUTFIT_OPTIONS } from './outfit.js';
import { partPreview } from './portrait.js';

// Kategorien im Katalog: Schlüssel im Outfit → Anzeige
const CATS = [
  ['all', 'All'],
  ['jacketPrint', 'Jackets'],
  ['pantsPrint', 'Pants'],
  ['headwear', 'Helmets'],
  ['skis', 'Skis'],
  ['goggles', 'Goggles'],
];

// Beispiel-Preise je Kategorie (Entwurf)
const BASE_PRICE = { jacketPrint: 800, pantsPrint: 600, headwear: 500, skis: 700, goggles: 300 };

// Beispiel: so sähe ein Featured-Set aus (Bundle günstiger als einzeln)
const FEATURED = {
  name: 'Backcountry Set',
  tag: 'Featured set',
  note: 'Bundle – 20 % cheaper than single items',
  ids: { jacket: 'pine', pants: 'stone', jacketPrint: 'camo', pantsPrint: 'camo', headwear: 'helmet-sage', skis: 'sage', goggles: 'gold' },
  items: [['jacketPrint', 'camo'], ['pantsPrint', 'camo'], ['headwear', 'helmet-sage'], ['skis', 'sage']],
  price: 2080,
  was: 2600,
  leavesInDays: 3,
};

// Beispiel-Tagesauswahl (wechselt später jeden Tag)
const DAILY = [
  { key: 'jacketPrint', id: 'check', ids: { jacket: 'burgundy' } },
  { key: 'pantsPrint', id: 'stripes', ids: { pants: 'navy' } },
  { key: 'headwear', id: 'helmet-signal' },
  { key: 'skis', id: 'lilac' },
  { key: 'goggles', id: 'gold' },
  { key: 'jacketPrint', id: 'fade', ids: { jacket: 'glacier' }, limited: true },
];

const DEMO_BALANCE = 1250;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n.toLocaleString('en-US').replace(/,/g, ' ');
const opt = (key, id) => OUTFIT_OPTIONS[key].options.find((o) => o.id === id);
const priceOf = (key, o) => Math.round((BASE_PRICE[key] || 400) * (o.exclusive ? 2 : 1) / 50) * 50;

/** Steez-Zeichen: kleines "S" in einer Marke */
const coin = '<span class="sz-coin" aria-hidden="true">S</span>';

function card({ key, id, ids = {}, limited = false }) {
  const o = opt(key, id);
  if (!o) return '';
  const price = priceOf(key, o);
  const kind = CATS.find((c) => c[0] === key)?.[1] || '';
  return `
    <article class="sz-card" data-key="${key}" data-id="${esc(id)}" data-ids='${esc(JSON.stringify({ ...ids, [key]: id }))}'>
      <div class="sz-card__img">${limited ? '<span class="sz-card__flag mono">Limited</span>' : ''}<img alt="" draggable="false"></div>
      <div class="sz-card__body">
        <span class="sz-card__kind mono">${esc(kind.replace(/s$/, ''))}</span>
        <b class="sz-card__name">${esc(o.name)}</b>
        <span class="sz-card__price mono">${coin}${fmt(price)}</span>
      </div>
    </article>`;
}

/** Zeit bis zum nächsten Wechsel der Tagesauswahl (00:00 UTC) */
function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const s = Math.max(0, Math.floor((next - now.getTime()) / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Bilder der Karten nach und nach laden (gleicher Renderer wie im Locker) */
function fillImages(root) {
  for (const el of root.querySelectorAll('.sz-card, .sz-feat')) {
    const img = el.querySelector('img');
    if (!img || img.src) continue;
    let ids = {};
    try { ids = JSON.parse(el.dataset.ids || '{}'); } catch (e) { /* egal */ }
    // Shop zeigt Jacke/Hose von vorne, Helme über die Helm-Ansicht
    const VIEW = { jacketPrint: 'jacket', pantsPrint: 'pants', headwear: 'helmet' };
    const part = el.classList.contains('sz-feat') ? 'full' : VIEW[el.dataset.key] || el.dataset.key;
    partPreview(ids, part).then((url) => { if (url) { img.src = url; img.classList.add('is-in'); } });
  }
}

let timer = 0;

export function renderShop(root) {
  const f = FEATURED;
  const catalog = CATS.slice(1).flatMap(([key]) => OUTFIT_OPTIONS[key].options
    .filter((o) => !o.exclusive && !o.none)
    .map((o) => ({ key, id: o.id })));
  const cat = root.dataset.cat || 'all';
  root.innerHTML = `
    <header class="cm__head sz-head">
      <div>
        <span class="acc__eyebrow mono">Spend your Steez</span>
        <h2 class="acc__title cm__title">Shop</h2>
      </div>
      <div class="sz-wallet" title="Steez – earned by riding and leveling up">
        ${coin}<b class="mono">${fmt(DEMO_BALANCE)}</b><span class="mono">Steez</span>
      </div>
    </header>
    <p class="sz-draft">Draft – items, prices and balance are examples</p>
    <div class="sz-scroll">
      <div class="sz-top">
        <article class="sz-feat" data-ids='${esc(JSON.stringify(f.ids))}'>
          <div class="sz-feat__img"><img alt="" draggable="false"></div>
          <div class="sz-feat__body">
            <span class="sz-feat__tag mono">${esc(f.tag)} · leaves in ${f.leavesInDays}d</span>
            <h3 class="sz-feat__name">${esc(f.name)}</h3>
            <ul class="sz-feat__list mono">${f.items.map(([k, id]) => `<li>${esc(opt(k, id)?.name || id)}</li>`).join('')}</ul>
            <p class="sz-feat__note">${esc(f.note)}</p>
            <div class="sz-feat__buy">
              <span class="sz-feat__price mono">${coin}<b>${fmt(f.price)}</b><s>${fmt(f.was)}</s></span>
              <button class="sz-btn" data-action="shop-buy">Buy set</button>
            </div>
          </div>
        </article>
        <section class="sz-daily">
          <header class="sz-sec"><h3>Daily</h3><span class="mono">New items in <b class="js-sz-reset">${untilReset()}</b></span></header>
          <div class="sz-grid sz-grid--daily">${DAILY.map(card).join('')}</div>
        </section>
      </div>
      <section class="sz-cat">
        <header class="sz-sec">
          <h3>All items</h3>
          <nav class="sz-tabs">${CATS.map(([k, n]) => `<button class="sz-tab${k === cat ? ' is-on' : ''}" data-action="shop-cat" data-cat="${k}">${n}</button>`).join('')}</nav>
        </header>
        <div class="sz-grid">${catalog.filter((c) => cat === 'all' || c.key === cat).map(card).join('')}</div>
      </section>
    </div>`;
  fillImages(root);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!root.isConnected || root.closest('[hidden]')) { clearInterval(timer); return; }
    const el = root.querySelector('.js-sz-reset');
    if (el) el.textContent = untilReset();
  }, 1000);
}

/** Klicks im Shop (Kategorie wechseln). Rückgabe true = erledigt */
export function shopAction(action, el, root) {
  if (action === 'shop-cat') {
    root.dataset.cat = el.dataset.cat;
    const y = root.querySelector('.sz-scroll')?.scrollTop || 0;
    renderShop(root);
    const sc = root.querySelector('.sz-scroll');
    if (sc) sc.scrollTop = y;
    return true;
  }
  return false;
}
