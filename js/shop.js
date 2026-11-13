// ==========================================================================
// shop.js – Shop (ENTWURF)
//
// Aufbau: oben das Featured-Set als grosses Banner, darunter die
// Tagesauswahl mit Countdown bis zum Wechsel (00:00 UTC), dann der ganze
// Katalog nach Kategorien. Die Karten zeigen das Teil allein in 3D (ohne
// Körper); ein Klick öffnet die Ansicht am eigenen Fahrer – dort wird
// gekauft. Bezahlt wird mit Steez (eigene Spiel-Währung, nur verdient: Runs,
// Level-ups). Kontostand und Käufe kommen später aus Supabase (auf dem
// Server geprüft) – hier sind Items, Preise und Kontostand noch Beispiele.
// ==========================================================================

import { OUTFIT_OPTIONS, outfit } from './outfit.js';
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
const KIND = { jacketPrint: 'Jacket', pantsPrint: 'Pants', headwear: 'Helmet', skis: 'Skis', goggles: 'Goggles' };

// Seltenheit: bestimmt Farbe der Karte und (später) den Preis
const RARITY = {
  common: { name: 'Common', mult: 1 },
  rare: { name: 'Rare', mult: 1.5 },
  epic: { name: 'Epic', mult: 2.2 },
  limited: { name: 'Limited', mult: 3 },
};
function rarityOf(key, o) {
  if (o.exclusive) return 'limited';
  if (['camo', 'check', 'stripes'].includes(o.id)) return 'rare';
  if (['fade', 'logo', 'gold', 'signal'].includes(o.id)) return 'epic';
  return 'common';
}

// Beispiel-Preise je Kategorie (Entwurf)
const BASE_PRICE = { jacketPrint: 600, pantsPrint: 450, headwear: 400, skis: 500, goggles: 250 };

// Beispiel: so sähe ein Featured-Set aus (Bundle günstiger als einzeln)
const FEATURED = {
  name: 'Backcountry',
  sub: 'Set',
  tag: 'Featured set',
  note: 'Bundle – 20 % cheaper than buying single items',
  color: '#24543b',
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
  { key: 'jacketPrint', id: 'fade', ids: { jacket: 'glacier' } },
];

const DEMO_BALANCE = 1250;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n.toLocaleString('en-US').replace(/,/g, ' ');
const opt = (key, id) => OUTFIT_OPTIONS[key].options.find((o) => o.id === id);
const priceOf = (key, o) => Math.round((BASE_PRICE[key] || 400) * RARITY[rarityOf(key, o)].mult / 50) * 50;

/** Steez-Zeichen: kleines "S" in einer gelben Marke */
const coin = '<span class="sz-coin" aria-hidden="true">S</span>';

function card({ key, id, ids = {} }, i = 0) {
  const o = opt(key, id);
  if (!o) return '';
  const r = rarityOf(key, o);
  const all = { ...ids, [key]: id };
  return `
    <button class="sz-card sz-card--${r}" style="--i:${i}" data-action="shop-item" data-part="${key}" data-id="${esc(id)}" data-ids='${esc(JSON.stringify(all))}'>
      <span class="sz-card__img"><img alt="" draggable="false"></span>
      <span class="sz-card__rar mono">${RARITY[r].name}</span>
      <span class="sz-card__body">
        <span class="sz-card__kind mono">${KIND[key]}</span>
        <b class="sz-card__name">${esc(o.name)}</b>
        <span class="sz-card__price mono">${coin}${fmt(priceOf(key, o))}</span>
      </span>
    </button>`;
}

/** Zeit bis zum nächsten Wechsel der Tagesauswahl (00:00 UTC) */
function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const s = Math.max(0, Math.floor((next - now.getTime()) / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Bilder nach und nach laden: Karten = Teil allein, Featured = ganzer Fahrer */
function fillImages(root) {
  for (const el of root.querySelectorAll('[data-ids] img, .sz-feat img')) {
    if (el.src) continue;
    const host = el.closest('[data-ids]');
    let ids = {};
    try { ids = JSON.parse(host.dataset.ids || '{}'); } catch (e) { /* egal */ }
    const part = host.classList.contains('sz-feat') ? 'full' : `piece:${host.dataset.part}`;
    partPreview(ids, part).then((url) => { if (url) { el.src = url; el.classList.add('is-in'); } });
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
    <div class="sz-scroll">
      <p class="sz-draft">Draft – items, prices and balance are examples</p>
      <article class="sz-feat" style="--set:${f.color}" data-action="shop-set" data-ids='${esc(JSON.stringify(f.ids))}'>
        <span class="sz-feat__mark" aria-hidden="true">${esc(f.name)}</span>
        <div class="sz-feat__info">
          <span class="sz-feat__tag mono">${esc(f.tag)}</span>
          <h3 class="sz-feat__name">${esc(f.name)}<small>${esc(f.sub)}</small></h3>
          <div class="sz-feat__pieces">${f.items.map(([k, id]) => `<span class="sz-feat__piece" data-part="${k}" data-ids='${esc(JSON.stringify({ ...f.ids, [k]: id }))}' title="${esc(opt(k, id)?.name || id)}"><img alt="" draggable="false"></span>`).join('')}</div>
          <p class="sz-feat__note">${esc(f.note)}</p>
          <div class="sz-feat__buy">
            <span class="sz-feat__price mono">${coin}<b>${fmt(f.price)}</b><s>${fmt(f.was)}</s></span>
            <span class="sz-btn">View set</span>
          </div>
        </div>
        <div class="sz-feat__img"><img alt="" draggable="false"></div>
        <span class="sz-feat__timer mono">Leaves in ${f.leavesInDays}d</span>
      </article>
      <section class="sz-block">
        <header class="sz-sec"><h3>Daily</h3><span class="sz-chip mono">New in <b class="js-sz-reset">${untilReset()}</b></span></header>
        <div class="sz-grid">${DAILY.map(card).join('')}</div>
      </section>
      <section class="sz-block">
        <header class="sz-sec">
          <h3>All items</h3>
          <nav class="sz-tabs">${CATS.map(([k, n]) => `<button class="sz-tab${k === cat ? ' is-on' : ''}" data-action="shop-cat" data-cat="${k}">${n}</button>`).join('')}</nav>
        </header>
        <div class="sz-grid">${catalog.filter((c) => cat === 'all' || c.key === cat).map(card).join('')}</div>
      </section>
    </div>
    <div class="sz-detail" hidden>
      <div class="sz-detail__stage"><canvas id="sz-avatar" aria-label="Preview on your rider"></canvas><span class="sz-detail__hint mono">Drag to turn</span></div>
      <aside class="sz-detail__panel">
        <button class="sz-detail__back mono" data-action="shop-close">← Back</button>
        <span class="sz-detail__rar mono js-sz-rar"></span>
        <span class="sz-detail__kind mono js-sz-kind"></span>
        <h3 class="sz-detail__name js-sz-name"></h3>
        <p class="sz-detail__note js-sz-note"></p>
        <div class="sz-detail__buy">
          <span class="sz-detail__price mono">${coin}<b class="js-sz-price"></b></span>
          <button class="sz-btn sz-btn--big" data-action="shop-buy">Buy</button>
        </div>
        <p class="sz-detail__after mono js-sz-after"></p>
      </aside>
    </div>`;
  fillImages(root);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!root.isConnected || root.closest('[hidden]')) { clearInterval(timer); return; }
    const el = root.querySelector('.js-sz-reset');
    if (el) el.textContent = untilReset();
  }, 1000);
}

/** Detail öffnen: Teil am eigenen Fahrer, mit Preis und Kaufen */
function openDetail(root, { name, kind, rarity, note, price, ids }) {
  const d = root.querySelector('.sz-detail');
  d.dataset.rarity = rarity;
  d.querySelector('.js-sz-rar').textContent = RARITY[rarity] ? RARITY[rarity].name : rarity;
  d.querySelector('.js-sz-kind').textContent = kind;
  d.querySelector('.js-sz-name').textContent = name;
  d.querySelector('.js-sz-note').textContent = note;
  d.querySelector('.js-sz-price').textContent = fmt(price);
  const after = DEMO_BALANCE - price;
  d.querySelector('.js-sz-after').textContent = after >= 0 ? `After buying: ${fmt(after)} Steez` : `You need ${fmt(-after)} more Steez – keep riding`;
  d.hidden = false;
  // eigener Fahrer, nur das gezeigte Teil getauscht
  window.dispatchEvent(new CustomEvent('steezers:shop-try', { detail: { ...outfit.ids, ...ids } }));
}

/** Klicks im Shop. Rückgabe true = erledigt */
export function shopAction(action, el, root) {
  if (action === 'shop-cat') {
    root.dataset.cat = el.dataset.cat;
    const y = root.querySelector('.sz-scroll')?.scrollTop || 0;
    renderShop(root);
    const sc = root.querySelector('.sz-scroll');
    if (sc) sc.scrollTop = y;
    return true;
  }
  if (action === 'shop-item') {
    const key = el.dataset.part;
    const o = opt(key, el.dataset.id);
    let ids = {};
    try { ids = JSON.parse(el.dataset.ids || '{}'); } catch (e) { /* egal */ }
    // nur Farbe/Muster des Teils übernehmen, sonst bleibt der eigene Look
    const own = { [key]: o.id };
    if (key === 'jacketPrint' && ids.jacket) own.jacket = ids.jacket;
    if (key === 'pantsPrint' && ids.pants) own.pants = ids.pants;
    const r = rarityOf(key, o);
    openDetail(root, { name: o.name, kind: KIND[key], rarity: r, note: 'Shown on your rider – the rest of your outfit stays as it is.', price: priceOf(key, o), ids: own });
    return true;
  }
  if (action === 'shop-set') {
    const f = FEATURED;
    openDetail(root, { name: `${f.name} ${f.sub}`, kind: f.items.map(([k]) => KIND[k]).join(' · '), rarity: 'epic', note: f.note, price: f.price, ids: f.ids });
    return true;
  }
  if (action === 'shop-close') {
    root.querySelector('.sz-detail').hidden = true;
    window.dispatchEvent(new CustomEvent('steezers:shop-try', { detail: null }));
    return true;
  }
  return false;
}

/** Ist gerade ein Teil am Fahrer offen? (dann zeichnet main.js den Fahrer) */
export function shopDetailOpen(root) {
  const d = root && root.querySelector('.sz-detail');
  return !!(d && !d.hidden);
}
