// ==========================================================================
// shop.js – Shop
//
// Bezahlt wird mit Steez (eigene Spiel-Währung, nur verdient: Runs,
// Level-ups, Startguthaben). Kontostand, Preise und Käufe kommen aus
// Supabase und werden dort geprüft (supabase/schema.sql: my_steez, buy_item,
// buy_set). Gekaufte Teile landen in den Freischaltungen und im Locker.
//
// Aufbau: Sets (grosse Karten) – Daily (alle Teile, Reihenfolge wechselt
// jeden Tag um 00:00 UTC) – alle Teile nach Kategorien. Die Karten zeigen
// das Teil allein in 3D (ohne Körper); ein Klick zeigt es am eigenen Fahrer,
// dort wird gekauft (oder angezogen, wenn man es schon hat).
// Was es heute gratis im Locker gibt, bleibt gratis und ist nicht im Shop.
// ==========================================================================

import { OUTFIT_OPTIONS, outfit } from './outfit.js';
import { partPreview, PIECES } from './portrait.js';
import { auth } from './auth.js';
import { SKATE } from './snowboard.js';

const CATS = SKATE ? [
  ['all', 'All'],
  ['jacketPrint', 'Hoodies'],
  ['pantsPrint', 'Pants'],
  ['headwear', 'Beanies'],
  ['skis', 'Decks'],
] : [
  ['all', 'All'],
  ['jacketPrint', 'Jackets'],
  ['pantsPrint', 'Pants'],
  ['headwear', 'Helmets'],
  ['skis', 'Skis'],
];
const KIND = SKATE
  ? { jacketPrint: 'Hoodie', pantsPrint: 'Pants', headwear: 'Beanie', skis: 'Deck', goggles: 'Goggles' }
  : { jacketPrint: 'Jacket', pantsPrint: 'Pants', headwear: 'Helmet', skis: 'Skis', goggles: 'Goggles' };
const RARITY = { common: 'Common', rare: 'Rare', epic: 'Epic', limited: 'Limited' };

// Sortiment, falls der Server nicht erreichbar ist (gleich wie in schema.sql).
// Kaufen geht dann nicht, aber man sieht, was es gibt.
const FALLBACK = {
  items: [
    { item: 'jacketPrint:parkrat', price: 1000, rarity: 'epic', set_id: 'parkrat' },
    { item: 'pantsPrint:parkrat', price: 600, rarity: 'rare', set_id: 'parkrat' },
    { item: 'headwear:parkrat', price: 600, rarity: 'rare', set_id: 'parkrat' },
    { item: 'jacketPrint:nightglow', price: 1000, rarity: 'epic', set_id: 'nightglow' },
    { item: 'pantsPrint:nightglow', price: 1000, rarity: 'epic', set_id: 'nightglow' },
    { item: 'pantsPrint:kitty', price: 400, rarity: 'rare', set_id: null },
    { item: 'skis:flames', price: 600, rarity: 'rare', set_id: null },
    { item: 'skis:logo', price: 600, rarity: 'rare', set_id: null },
  ],
  sets: [
    { id: 'parkrat', name: 'Park Rat', price: 1760 },
    { id: 'nightglow', name: 'Night Glow', price: 1600 },
  ],
};
// Kurzer Text je Set (nur Anzeige)
const SET_NOTE = {
  parkrat: 'Oversize hoodie, low baggy pants, knit beanie',
  nightglow: 'Dark tech fit with neon stripes that glow at night',
};

let catalog = null;        // { items, sets, live }
let loading = null;
let timer = 0;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, ' ');
const split = (item) => { const i = item.indexOf(':'); return [item.slice(0, i), item.slice(i + 1)]; };
const opt = (key, id) => (OUTFIT_OPTIONS[key] ? OUTFIT_OPTIONS[key].options.find((o) => o.id === id) : null);
const owns = (item) => outfit.owned.has(item);
const coin = '<span class="sz-coin" aria-hidden="true">S</span>';

/** Sortiment laden (einmal), danach neu zeichnen */
function ensureCatalog(root) {
  // offline geladen: beim nächsten Öffnen nochmal versuchen (höchstens alle 5 s)
  if (catalog && !catalog.live && Date.now() - catalog.at > 5000 && !loading) catalog.retry = true;
  if ((catalog && !catalog.retry) || loading) return;
  loading = auth.ready.then(() => auth.loadShop()).then((data) => {
    catalog = data && data.items.length ? { ...data, live: true, at: Date.now() } : { ...FALLBACK, live: false, at: Date.now() };
    loading = null;
    if (root.isConnected && !root.closest('[hidden]')) renderShop(root);
  });
}

/** Preis eines Sets für mich: fehlende Teile anteilig (wie buy_set auf dem Server) */
function setPrice(set) {
  const items = catalog.items.filter((i) => i.set_id === set.id);
  const full = items.reduce((a, i) => a + i.price, 0);
  const miss = items.filter((i) => !owns(i.item));
  const missSum = miss.reduce((a, i) => a + i.price, 0);
  return { items, missing: miss, price: Math.ceil(set.price * missSum / Math.max(1, full)), was: missSum };
}

/** Reihenfolge der Tagesauswahl: für alle gleich, wechselt jeden Tag (UTC) */
function dailyOrder(list) {
  const day = new Date().toISOString().slice(0, 10);
  let h = 2166136261;
  for (const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const r = () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; };
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const s = Math.max(0, Math.floor((next - now.getTime()) / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

function card(row, i = 0, size = '') {
  const [key, id] = split(row.item);
  const o = opt(key, id);
  if (!o) return '';
  const own = owns(row.item);
  return `
    <button class="sz-card sz-card--${row.rarity}${size ? ` sz-card--${size}` : ''}${own ? ' is-owned' : ''}" style="--i:${i}" data-action="shop-item" data-item="${esc(row.item)}" data-part="${key}" data-ids='${esc(JSON.stringify({ [key]: id }))}'>
      <span class="sz-card__img"><img alt="" draggable="false"></span>
      <span class="sz-card__rar mono">${RARITY[row.rarity] || row.rarity}</span>
      <span class="sz-card__body">
        <span class="sz-card__kind mono">${KIND[key] || ''}</span>
        <b class="sz-card__name">${esc(o.name)}</b>
        ${own ? '<span class="sz-card__own mono">✓ Owned</span>' : `<span class="sz-card__price mono">${coin}${fmt(row.price)}</span>`}
      </span>
    </button>`;
}

/** Grosses Set oben im Shop (Entwurf): links Name, Preis, Knöpfe – rechts die Teile */
function heroCard(set, small = false) {
  const p = setPrice(set);
  const done = !p.missing.length;
  // Einzelteile des Sets nebeneinander (Wunsch des Besitzers: nicht der ganze Fahrer)
  const pieces = p.items.map((it) => {
    const [k, id] = split(it.item);
    const o = opt(k, id);
    return `<span class="sz-hero__piece" data-part="${k}" data-ids='${esc(JSON.stringify({ [k]: id }))}'><img alt="" draggable="false"><small>${esc(o ? o.name : '')}</small></span>`;
  }).join('');
  const names = p.items.map((it) => { const [k, id] = split(it.item); return opt(k, id)?.name || it.item; }).join(' · ');
  const save = p.was > p.price ? Math.round((1 - p.price / p.was) * 100) : 0;
  return `
    <section class="sz-hero${small ? ' sz-hero--small' : ''}">
      <div class="sz-hero__body">
        <span class="sz-hero__tag">${small ? `Set · ${p.items.length} items` : 'Featured set'}</span>
        <h3 class="sz-hero__name">${esc(set.name)}</h3>
        <p class="sz-hero__note">${esc(SET_NOTE[set.id] || names)}${save ? ` · save ${save}% as a set` : ''}</p>
        <div class="sz-hero__buy">
          ${done ? '<span class="sz-card__own mono">✓ Owned</span>'
            : `<span class="sz-hero__price">${coin}<b>${fmt(p.price)}</b>${p.was > p.price ? `<s>${fmt(p.was)}</s>` : ''}</span>`}
          <button class="sz-hero__btn" data-action="shop-set" data-set="${esc(set.id)}">${done ? 'Look' : 'Buy set'}</button>
          <button class="sz-hero__btn sz-hero__btn--ghost" data-action="shop-set" data-set="${esc(set.id)}">Try on</button>
        </div>
      </div>
      <div class="sz-hero__pieces">${pieces}</div>
    </section>`;
}

function fillImages(root) {
  for (const el of root.querySelectorAll('[data-ids] img')) {
    if (el.src) continue;
    const host = el.closest('[data-ids]');
    let ids = {};
    try { ids = JSON.parse(host.dataset.ids || '{}'); } catch (e) { /* egal */ }
    partPreview(ids, host.dataset.frame || `piece:${host.dataset.part}`).then((url) => { if (url) { el.src = url; el.classList.add('is-in'); } });
  }
}

function walletHtml() {
  if (!auth.signedIn) {
    return `<button class="sz-wallet sz-wallet--guest" data-action="shop-signin" title="Sign in to earn Steez">${coin}<span class="mono">Sign in to earn Steez</span></button>`;
  }
  return `<div class="sz-wallet" title="Steez – earned by riding and leveling up">${coin}<b class="mono js-sz-bal">${auth.steez == null ? '…' : fmt(auth.steez)}</b><span class="mono">Steez</span></div>`;
}

/** Startseite: das heutige Top-Teil im Shop (erstes der Tagesauswahl, für alle gleich) */
export async function dailyPick() {
  if (!catalog) {
    const data = await auth.ready.then(() => auth.loadShop()).catch(() => null);
    if (!catalog) catalog = data && data.items.length ? { ...data, live: true, at: Date.now() } : { ...FALLBACK, live: false, at: Date.now() };
  }
  const r = dailyOrder(catalog.items.filter((i) => opt(...split(i.item))))[0];
  if (!r) return null;
  const [key, id] = split(r.item);
  return { item: r.item, key, id, name: opt(key, id).name, price: r.price, rarity: r.rarity };
}

/** Zeit bis zur neuen Tagesauswahl (hh:mm:ss) */
export { untilReset as shopResetIn };

export function renderShop(root) {
  ensureCatalog(root);
  subscribeOnce(root);
  const cat = root.dataset.cat || 'all';
  if (!catalog) {
    root.innerHTML = `<header class="cm__head sz-head"><div><span class="acc__eyebrow mono">Spend your Steez</span><h2 class="acc__title cm__title">Shop</h2></div>${walletHtml()}</header><p class="sz-loading mono">Loading the shop …</p>`;
    return;
  }
  const items = catalog.items.filter((i) => opt(...split(i.item)));
  const daily = dailyOrder(items);
  // Detail (mit dem 3D-Fahrer) bleibt stehen, nur der Rest wird neu gezeichnet
  if (!root.querySelector(':scope > .sz-main') || !root.querySelector(':scope > .sz-detail')) {
    root.innerHTML = `<div class="sz-main"></div>${detailHtml()}`;
  }
  const main = root.querySelector(':scope > .sz-main');
  // Neudesign (Entwurf): Titel, grosses Set oben, darunter "Today" und alle Teile
  const [hero, ...moreSets] = catalog.sets;
  main.innerHTML = `
    <header class="sz-top">
      <div class="pg-hd"><h2 class="pg-hd__t">Shop</h2><p class="pg-hd__s">Earn Steez by riding – no real money.</p></div>
      <div class="sz-top__end">
        <span class="sz-chip sz-reset">Daily items refresh in <b class="js-sz-reset">${untilReset()}</b></span>
        ${walletHtml()}
      </div>
    </header>
    <div class="sz-scroll">
      ${catalog.live ? '' : '<p class="sz-draft">Shop is offline right now – you can look, but not buy</p>'}
      ${hero ? heroCard(hero) : ''}
      ${moreSets.length ? `<section class="sz-block">
        <header class="sz-sec"><h3>More sets</h3><span class="sz-sec__s">Cheaper as a bundle</span></header>
        <div class="sz-row">${moreSets.map((st) => heroCard(st, true)).join('')}</div>
      </section>` : ''}
      <section class="sz-block">
        <header class="sz-sec"><h3>Today</h3><span class="sz-sec__s">New items every day</span></header>
        <div class="sz-grid sz-grid--today">${daily.map((r, i) => card(r, i)).join('')}</div>
      </section>
      <section class="sz-block">
        <header class="sz-sec">
          <h3>All items</h3>
          <nav class="sz-tabs">${CATS.map(([k, n]) => `<button class="sz-tab${k === cat ? ' is-on' : ''}" data-action="shop-cat" data-cat="${k}">${n}</button>`).join('')}</nav>
        </header>
        <div class="sz-grid">${items.filter((r) => cat === 'all' || split(r.item)[0] === cat).map((r, i) => card(r, i)).join('')}</div>
      </section>
      <p class="sz-earn mono">Earn Steez with every run: up to 120 for your style points, +20 at the finish, +50 for your first run of the day, +100 for every level up.</p>
    </div>`;
  fillImages(root);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!root.isConnected || root.closest('[hidden]')) { clearInterval(timer); return; }
    const el = root.querySelector('.js-sz-reset');
    if (el) el.textContent = untilReset();
  }, 1000);
}

function detailHtml() {
  return `
    <div class="sz-detail" hidden>
      <div class="sz-detail__stage">
        <canvas id="sz-avatar" aria-label="Preview"></canvas>
        <nav class="sz-view" aria-label="View">
          <button class="sz-tab js-sz-view" data-action="shop-view" data-view="item">Item</button>
          <button class="sz-tab js-sz-view" data-action="shop-view" data-view="rider">On your rider</button>
        </nav>
        <div class="sz-step" hidden>
          <button class="sz-step__btn sz-step__btn--prev" data-action="shop-step" data-dir="-1" aria-label="Previous item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg></button>
          <button class="sz-step__btn sz-step__btn--next" data-action="shop-step" data-dir="1" aria-label="Next item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
          <div class="sz-step__info">
            <span class="sz-step__label js-sz-step"></span>
            <span class="sz-step__dots js-sz-dots"></span>
          </div>
        </div>
        <span class="sz-detail__hint mono">Drag to turn</span>
      </div>
      <aside class="sz-detail__panel">
        <button class="sz-detail__back mono" data-action="shop-close">← Back</button>
        <span class="sz-detail__rar mono js-sz-rar"></span>
        <span class="sz-detail__kind mono js-sz-kind"></span>
        <h3 class="sz-detail__name js-sz-name"></h3>
        <p class="sz-detail__note js-sz-note"></p>
        <div class="sz-detail__buy">
          <span class="sz-detail__price mono js-sz-pricebox">${coin}<b class="js-sz-price"></b></span>
          <button class="sz-btn sz-btn--big js-sz-buy" data-action="shop-buy">Buy</button>
        </div>
        <p class="sz-detail__after mono js-sz-after"></p>
      </aside>
    </div>`;
}

/** Was im Detail gerade offen ist: { kind: 'item'|'set', id, name, price, items } */
let current = null;

function fillDetail(root) {
  const d = root.querySelector('.sz-detail');
  if (!d || !current) return;
  const c = current;
  const ownedAll = c.items.every(owns);
  d.dataset.rarity = c.rarity;
  d.querySelector('.js-sz-rar').textContent = c.kind === 'set' ? `Set · ${c.items.length} items` : RARITY[c.rarity] || c.rarity;
  d.querySelector('.js-sz-kind').textContent = c.sub;
  d.querySelector('.js-sz-name').textContent = c.name;
  d.querySelector('.js-sz-note').textContent = ownedAll ? 'You own this – it is in your Locker.' : c.note;
  const btn = d.querySelector('.js-sz-buy');
  const box = d.querySelector('.js-sz-pricebox');
  box.hidden = ownedAll;
  d.querySelector('.js-sz-price').textContent = fmt(c.price);
  const after = d.querySelector('.js-sz-after');
  if (ownedAll) {
    btn.textContent = 'Wear';
    btn.dataset.mode = 'wear';
    after.textContent = '';
  } else if (!auth.signedIn) {
    btn.textContent = 'Sign in';
    btn.dataset.mode = 'signin';
    after.textContent = 'Steez are saved with your account';
  } else {
    btn.textContent = 'Buy';
    btn.dataset.mode = 'buy';
    const bal = auth.steez;
    after.textContent = bal == null ? '' : bal >= c.price ? `After buying: ${fmt(bal - c.price)} Steez` : `You need ${fmt(c.price - bal)} more Steez – keep riding`;
    btn.classList.toggle('is-off', bal != null && bal < c.price);
  }
}

function openDetail(root, c) {
  current = c;
  const d = root.querySelector('.sz-detail');
  d.hidden = false;
  fillDetail(root);
  c.view = c.view || 'rider';
  sendView(root);
}

/** Teil-Ansicht für den Fahrer im Detail: ein Teil (nah) oder ein Set (ganz) */
function pieceOf(items) {
  const keys = items.map((it) => split(it)[0]).filter((k) => PIECES[k]);
  if (keys.length === 1) return PIECES[keys[0]];
  const slots = [];
  for (const k of keys) for (const sl of PIECES[k].slots) if (sl !== 99 && !slots.includes(sl) && slots.length < 4) slots.push(sl);
  const cutX = keys.includes('jacketPrint') ? PIECES.jacketPrint.cut[0] : 0;
  const cutY = keys.includes('pantsPrint') ? PIECES.pantsPrint.cut[1] : 0;
  return { slots: slots.length ? slots : [99], cut: [cutX, cutY], extra: keys.includes('skis') ? 'skis' : null };
}

/** Fahrer im Detail: eigener Look mit den gezeigten Teilen, als Teil allein oder am Fahrer */
function sendView(root) {
  const c = current;
  if (!c) return;
  for (const b of root.querySelectorAll('.js-sz-view')) b.classList.toggle('is-on', b.dataset.view === c.view);
  const ids = { ...outfit.ids };
  for (const it of c.items) { const [k, id] = split(it); ids[k] = id; }
  // Set als Teil-Ansicht: jedes Teil einzeln, mit Pfeilen durchblättern
  const many = c.view === 'item' && c.items.length > 1;
  const step = root.querySelector('.sz-step');
  if (step) step.hidden = !many;
  c.idx = ((c.idx || 0) % c.items.length + c.items.length) % c.items.length;
  const shown = many ? [c.items[c.idx]] : c.items;
  if (many) {
    const [k, id] = split(shown[0]);
    root.querySelector('.js-sz-step').textContent = opt(k, id)?.name || KIND[k];
    root.querySelector('.js-sz-dots').innerHTML = c.items.map((_, i) => `<i class="${i === c.idx ? 'is-on' : ''}"></i>`).join('');
  }
  window.dispatchEvent(new CustomEvent('steezers:shop-try', { detail: { ids, piece: c.view === 'item' ? pieceOf(shown) : null } }));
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
    const row = catalog && catalog.items.find((r) => r.item === el.dataset.item);
    if (!row) return true;
    const [key, id] = split(row.item);
    const o = opt(key, id);
    openDetail(root, {
      kind: 'item', id: row.item, name: o.name, sub: KIND[key] || '', rarity: row.rarity, price: row.price,
      note: 'Shown on your rider – the rest of your outfit stays as it is.', items: [row.item],
    });
    return true;
  }
  if (action === 'shop-set') {
    const set = catalog && catalog.sets.find((s) => s.id === el.dataset.set);
    if (!set) return true;
    const p = setPrice(set);
    openDetail(root, {
      kind: 'set', id: set.id, name: `${set.name} Set`, sub: p.items.map((i) => KIND[split(i.item)[0]]).join(' · '), rarity: 'epic',
      price: p.price, note: SET_NOTE[set.id] || '', items: p.items.map((i) => i.item),
    });
    return true;
  }
  if (action === 'shop-step') {
    if (current) { current.idx = (current.idx || 0) + Number(el.dataset.dir || 1); sendView(root); }
    return true;
  }
  if (action === 'shop-view') {
    if (current) { current.view = el.dataset.view; sendView(root); }
    return true;
  }
  if (action === 'shop-close') {
    const d = root.querySelector('.sz-detail');
    if (d) d.hidden = true;
    current = null;
    window.dispatchEvent(new CustomEvent('steezers:shop-try', { detail: null }));
    return true;
  }
  return false;
}

/**
 * Kaufen-Knopf im Detail. menu: für Bestätigung, Konto-Seite und Töne.
 * Rückgabe: Promise (erledigt, wenn fertig)
 */
export async function shopBuy(root, menu, audio) {
  if (!current) return;
  const c = current;
  const btn = root.querySelector('.js-sz-buy');
  const mode = btn ? btn.dataset.mode : 'buy';
  const after = root.querySelector('.js-sz-after');
  // Kaufen braucht ein Konto: Gast direkt zur Anmeldung
  if (mode !== 'wear' && menu.needLogin && menu.needLogin()) return;
  if (mode === 'wear') {
    for (const it of c.items) { const [k, id] = split(it); outfit.set(k, id); }
    audio.play('confirm');
    after.textContent = 'You are wearing it now';
    return;
  }
  if (mode === 'signin') { menu.openTab('account'); return; }
  if (!catalog || !catalog.live) { audio.play('deny'); after.textContent = 'Shop is offline right now – try again later'; return; }
  if (auth.steez != null && auth.steez < c.price) { audio.play('deny'); fillDetail(root); return; }
  const yes = await menu.confirm(`Buy ${c.name}?`, { sub: `${fmt(c.price)} Steez`, ok: 'Buy' });
  if (!yes) return;
  btn.disabled = true;
  after.textContent = 'Buying …';
  const res = await auth.buy(c.kind, c.id);
  btn.disabled = false;
  if (res.ok) {
    audio.play('finish');
    renderShop(root);   // Karten zeigen "Owned", Detail bleibt offen
    fillDetail(root);
    const a = root.querySelector('.js-sz-after');
    if (a) a.textContent = 'Bought! It is in your Locker now.';
  } else {
    audio.play('deny');
    after.textContent = res.reason === 'steez' ? 'Not enough Steez' : res.reason === 'owned' ? 'You already own this' : res.reason === 'guest' ? 'Sign in to buy' : 'Could not buy right now – try again';
    if (res.reason === 'owned') auth.loadSteez();
  }
}

/** Kontostand/Besitz geändert: Shop neu zeichnen (wenn sichtbar) */
let subscribed = false;
function subscribeOnce(root) {
  if (subscribed) return;
  subscribed = true;
  auth.subscribe(() => {
    if (!root.isConnected || root.closest('[hidden]')) return;
    const bal = root.querySelector('.js-sz-bal');
    if (bal && auth.steez != null) bal.textContent = fmt(auth.steez);
    else if (!root.querySelector('.sz-detail:not([hidden])')) renderShop(root);
    if (current) fillDetail(root);
  });
}

/** Ist gerade ein Teil am Fahrer offen? */
export function shopDetailOpen(root) {
  const d = root && root.querySelector('.sz-detail');
  return !!(d && !d.hidden);
}
