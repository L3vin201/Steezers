// ==========================================================================
// parks-ui.js – Park-Seite: alle Parks als Karten
//
// Reiter: Parks (offiziell) · Community · My parks, Suche.
// Jede Karte: Vorschau (Draufsicht), Name, Infos, Rangliste-Knopf,
// Select / Ride. Klick auf die Karte öffnet die Detailansicht mit grosser
// Vorschau, Höhenprofil, Features, Bestwert und Top 5.
// Auswahl-Modus (z. B. Party): statt Select/Ride gibt es "Pick".
// ==========================================================================

import { LINES, LOCKED_LINES, MOODS, lineById } from './lines.js';
import { PARK_MAP } from './parkmap.js';
import { cleanSpec, toLine, loadMyParks, rememberSelected } from './parkbuilder.js';
import { drawParkPreview, drawProfile, featureCounts } from './parkpreview.js';
import { loadBest } from './tricks.js';
import { auth } from './auth.js';
import { parkPhoto } from './parkphoto.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!iso || !isFinite(s)) return '';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
// Pokal-Symbol (Rangliste)
const TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.7V7Zm10 0v2.7A2 2 0 0 0 18 8V7h-1Z" fill="currentColor"/></svg>';

export class ParksView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.tab = 'parks';
    this.view = 'map';      // 'map' = Pistenkarte (Drop in), 'list' = Karten mit Reitern
    this.query = '';
    this.rows = null;       // Community-Zeilen (null = lädt)
    this.error = '';
    this.items = new Map(); // id → Karte
    this.pick = null;       // Auswahl-Modus: { title, onPick(lineId) }
    this.detail = null;     // offene Detailansicht (id)
    this.board = null;      // offene Rangliste (id)
    this._seq = 0;
    const q = screen.querySelector('#pk-query');
    q.addEventListener('input', () => {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => { this.query = q.value.trim(); this.load(); }, 280);
    });
    // Klick neben ein Popup schliesst es
    for (const id of ['#pk-detail', '#pk-board']) {
      const box = screen.querySelector(id);
      box.addEventListener('click', (e) => { if (e.target === box) this.closePopup(); });
    }
    window.addEventListener('resize', () => { if (!this.el.hidden) { this._drawPreviews(); this._layoutMap(); } });
    this._initMapZoom();
  }


  $(sel) { return this.el.querySelector(sel); }

  /** Seite öffnen (vom Menü). opts.tab, opts.pick = { title, onPick } */
  setup({ tab, pick = null } = {}) {
    this.pick = pick;
    const cur = lineById(pick && pick.current ? pick.current : this.menu.lineId);
    // offizielle Parks nur noch auf der Pistenkarte; die Liste hat Community und eigene Parks
    const listTab = tab === 'community' || tab === 'mine';
    this.tab = listTab ? tab : cur.custom ? (cur.author ? 'community' : 'mine') : 'community';
    this.view = listTab || cur.custom ? 'list' : 'map';
    this.zoom = null;   // Karte beim Öffnen neu einpassen
    this.mapSel = null;
    this.query = '';
    this.$('#pk-query').value = '';
    this.closePopup(true);
  }

  refresh() {
    this._showView();
    if (this.view === 'map') { this.renderMap(); return; }
    this.$('#pk-title').textContent = this.pick ? this.pick.title : 'Community';
    this.$('#pk-eyebrow').textContent = this.pick ? 'Party · choose the park' : 'Built by riders';
    const note = this.$('#pk-notice');
    if (note) note.hidden = this.tab !== 'parks';
    this.load();
  }

  _showView() {
    const map = this.view === 'map';
    this.el.classList.toggle('is-map', map);
    this.$('#pk-map').hidden = !map;
    this.$('.cm.pk').hidden = map;
    this.$('#pk-map-title').textContent = this.pick ? this.pick.title : 'Parks';
  }

  // ------------------------------------------------------------------------
  // Pistenkarte
  // ------------------------------------------------------------------------

  /** Kästchen der offiziellen Parks auf der Karte (gesperrte mit Schloss) */
  renderMap() {
    this.items.clear();
    for (const l of LINES) this.items.set(l.id, { id: l.id, def: l, official: true });
    const cur = this.currentId;
    const all = [...LINES.map((d) => ({ d, locked: false })), ...LOCKED_LINES.map((d) => ({ d, locked: true }))];
    const html = [];
    for (const { d, locked } of all) {
      const p = PARK_MAP.spots[d.id];
      if (!p) continue;
      const best = locked ? 0 : loadBest(d.id);
      const lv = String(d.level || '').toLowerCase();
      const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
      const box = `
          <span class="pkm-spot__num mono">Park ${esc(d.num)}</span>
          <b class="pkm-spot__name">${esc(d.name)}</b>
          <span class="pkm-spot__meta mono"><i style="background:${dot}"></i>${esc(d.style)} · ${d.finish} m</span>
          ${locked ? `<span class="pkm-spot__lock mono"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Z" fill="currentColor"/></svg>Coming soon</span>`
    : best ? `<span class="pkm-spot__best mono">Best ${num(best)}</span>` : ''}`;
      html.push(`
      <div class="pkm-spot${p.below ? ' is-below' : ''}${locked ? ' is-locked' : ''}${!locked && d.id === (this.mapSel || cur) ? ' is-on' : ''}" style="left:${p.x}%;top:${p.y}%">
        <div class="pkm-spot__card">
          <button class="menu__item pkm-spot__box" data-action="${locked ? 'locked' : 'pk-mapsel'}" data-id="${esc(d.id)}" aria-label="${esc(d.name)}${locked ? ' (coming soon)' : ''}">${box}</button>
        </div>
        <span class="pkm-spot__dot" aria-hidden="true"></span>
      </div>`);
    }
    this.$('#pk-map-spots').innerHTML = html.join('');
    this._renderMapPanel();
    // Karte einpassen (erstes Öffnen: gewählter Park in der Mitte)
    requestAnimationFrame(() => {
      if (!this.zoom) {
        this.zoom = { z: 1, x: 0, y: 0 };
        const p = PARK_MAP.spots[cur] || { x: 50, y: 50 };
        this._layoutMap(p.x / 100, p.y / 100);
      } else this._layoutMap();
    });
  }

  /** Fenster unten links: gewählter Park mit Ride (erst nach Klick auf einen Park) */
  _renderMapPanel() {
    const box = this.$('#pk-map-panel');
    const it = this.mapSel && this.items.get(this.mapSel);
    if (!it) { box.hidden = true; box.innerHTML = ''; return; }
    const d = it.def;
    const m = MOODS[d.mood] || MOODS.day;
    const c = featureCounts(d);
    const best = loadBest(d.id);
    const lv = String(d.level || '').toLowerCase();
    const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
    const feats = [c.kickers && plural(c.kickers, 'kicker'), (c.rails + c.tubes) && plural(c.rails + c.tubes, 'rail'), c.boxes && plural(c.boxes, 'box').replace('boxs', 'boxes')].filter(Boolean).join(' · ');
    box.innerHTML = `
      <button class="menu__item pkm-panel__close" data-action="pk-mapclose" aria-label="Close">✕</button>
      <span class="pkm-panel__kind mono">Park ${esc(d.num)} · ${esc(m.label)}</span>
      <h3 class="pkm-panel__name">${esc(d.name)}</h3>
      ${d.desc ? `<p class="pkm-panel__desc">${esc(d.desc)}</p>` : ''}
      <ul class="pkm-panel__facts mono">
        <li><i style="background:${dot}"></i>${esc(d.level || '—')}</li>
        <li>${esc(d.style)}</li>
        <li>${d.finish} m</li>
        ${feats ? `<li>${feats}</li>` : ''}
        ${best ? `<li class="pkm-panel__best">Best ${num(best)}</li>` : ''}
      </ul>
      <div class="pkm-panel__btns">
        ${this.pick
    ? (d.id === this.currentId ? '<span class="pkm-panel__cur mono">Current park</span>' : `<button class="menu__item chip pkm-panel__ride" data-action="pk-pick" data-id="${esc(d.id)}">Pick</button>`)
    : `<button class="menu__item chip pkm-panel__ride" data-action="pk-ride" data-id="${esc(d.id)}">Ride</button>`}
        <button class="menu__item chip chip--small pkm-panel__board" data-action="pk-board" data-id="${esc(d.id)}">Leaderboard</button>
      </div>`;
    box.hidden = false;
  }

  // ------------------------------------------------------------------------
  // Zoom und Verschieben der Karte (Mausrad, zwei Finger, ziehen, + / −)
  // ------------------------------------------------------------------------

  /**
   * Bühne so gross und so verschoben, dass das Bild die Fläche immer ganz
   * füllt (z = 1: wie "cover"). fx/fy: diesen Punkt des Bildes (0..1) mittig.
   */
  _layoutMap(fx, fy) {
    const sc = this.$('#pk-map-scroll');
    const st = this.$('#pk-map-stage');
    if (!sc || !st || !this.zoom || this.view !== 'map') return;
    const W = sc.clientWidth, H = sc.clientHeight;
    if (!W || !H) return;
    const zm = this.zoom;
    const s = Math.max(W / PARK_MAP.w, H / PARK_MAP.h) * zm.z;
    const sw = PARK_MAP.w * s, sh = PARK_MAP.h * s;
    if (fx != null) { zm.x = W / 2 - fx * sw; zm.y = H / 2 - fy * sh; }
    zm.x = Math.min(0, Math.max(W - sw, zm.x));
    zm.y = Math.min(0, Math.max(H - sh, zm.y));
    st.style.width = `${sw}px`;
    st.style.height = `${sh}px`;
    st.style.transform = `translate(${zm.x}px, ${zm.y}px)`;
    this.el.classList.toggle('is-zoomed', zm.z > 1.01);
  }

  /** um den Punkt (px, py) der Fläche zoomen */
  _zoomAt(z, px, py) {
    const zm = this.zoom;
    if (!zm) return;
    const sc = this.$('#pk-map-scroll');
    const W = sc.clientWidth, H = sc.clientHeight;
    const nz = Math.min(3, Math.max(1, z));
    const s0 = Math.max(W / PARK_MAP.w, H / PARK_MAP.h) * zm.z;
    const s1 = Math.max(W / PARK_MAP.w, H / PARK_MAP.h) * nz;
    zm.x = px - (px - zm.x) * s1 / s0;
    zm.y = py - (py - zm.y) * s1 / s0;
    zm.z = nz;
    this._layoutMap();
  }

  _initMapZoom() {
    const sc = this.$('#pk-map-scroll');
    if (!sc) return;
    const pts = new Map();
    let drag = null;      // { x, y, zx, zy, moved }
    let pinch = null;     // { d, z, cx, cy }
    let swallow = false;  // Klick nach dem Ziehen nicht als Klick werten
    const rel = (e) => { const r = sc.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    sc.addEventListener('wheel', (e) => {
      if (!this.zoom) return;
      e.preventDefault();
      const [px, py] = rel(e);
      this._zoomAt(this.zoom.z * Math.exp(-e.deltaY * 0.0015), px, py);
    }, { passive: false });
    sc.addEventListener('pointerdown', (e) => {
      if (!this.zoom || e.button > 0) return;
      pts.set(e.pointerId, rel(e));
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, zx: this.zoom.x, zy: this.zoom.y, moved: false };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.zoom.z };
        drag = null;
      }
    });
    sc.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !this.zoom) return;
      pts.set(e.pointerId, rel(e));
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        this._zoomAt(pinch.z * d / Math.max(1, pinch.d), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        swallow = true;
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      if (!drag.moved) { drag.moved = true; sc.setPointerCapture(e.pointerId); sc.classList.add('is-dragging'); }
      this.zoom.x = drag.zx + dx;
      this.zoom.y = drag.zy + dy;
      this._layoutMap();
      swallow = true;
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) { drag = null; sc.classList.remove('is-dragging'); setTimeout(() => { swallow = false; }, 0); }
    };
    sc.addEventListener('pointerup', up);
    sc.addEventListener('pointercancel', up);
    sc.addEventListener('click', (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); swallow = false; } }, true);
  }

  get popupOpen() { return !!(this.detail || this.board); }

  /** Aktuell gewählter Park (Party-Auswahl: der Party-Park) */
  get currentId() { return this.pick && this.pick.current ? this.pick.current : this.menu.lineId; }

  async load() {
    this._renderTabs();
    if (this.tab !== 'community') { this.render(); return; }
    const seq = ++this._seq;
    this.rows = null;
    this.render();
    const r = await auth.communityParks(60, this.query);
    if (seq !== this._seq) return;
    this.error = r.ok ? '' : r.error;
    this.rows = r.parks || [];
    this.render();
  }

  _renderTabs() {
    for (const b of this.el.querySelectorAll('[data-action="pk-tab"]')) b.classList.toggle('is-on', b.dataset.key === this.tab);
    const nt = this.$('#pk-notice');
    if (nt) nt.hidden = this.tab !== 'parks';
    this.$('#pk-query').placeholder = this.tab === 'parks' ? 'Search park' : 'Search park or rider';
  }

  /** Karten des aktuellen Reiters: { id, def, author, mine, created_at, spec } */
  _list() {
    const q = this.query.toLowerCase();
    if (this.tab === 'parks') {
      return LINES.filter((l) => !q || l.name.toLowerCase().includes(q) || l.style.toLowerCase().includes(q))
        .map((l) => ({ id: l.id, def: l, official: true }));
    }
    const out = [];
    const src = this.tab === 'mine'
      ? loadMyParks().filter((s) => !q || s.name.toLowerCase().includes(q)).map((s) => ({ id: s.id, spec: s, author: '', mine: true }))
      : (this.rows || []).map((r) => ({ id: r.id, spec: r.spec, author: r.author || '', created_at: r.created_at, mine: !!(auth.user && r.owner === auth.user.id) }));
    for (const it of src) {
      const spec = cleanSpec({ ...it.spec, id: it.id, author: it.mine && !it.author ? '' : it.author });
      if (!spec) continue;
      out.push({ ...it, spec, def: toLine(spec) });
    }
    return out;
  }

  render() {
    const grid = this.$('#pk-grid');
    if (this.tab === 'community' && this.rows === null) {
      grid.innerHTML = '<p class="cm-empty mono">Loading parks …</p>';
      return;
    }
    const items = this._list();
    this.items.clear();
    for (const it of items) this.items.set(it.id, it);
    if (!items.length) {
      const msg = this.tab === 'mine'
        ? (this.query ? 'None of your parks match.' : 'No parks of your own yet.')
        : this.tab === 'parks' ? 'No park matches.'
          : this.error || (this.query ? `No park found for “${this.query}”.` : 'No community parks yet.');
      // leer und nicht gesucht: direkt zum Park Builder (sonst nur eine leere Fläche)
      const build = !this.query && !this.error && this.tab !== 'parks' && !this.pick;
      grid.innerHTML = `<div class="cm-empty pk-empty">
        <p class="mono">${esc(msg)}</p>
        ${build ? `<p class="pk-empty__sub">${this.tab === 'mine' ? 'Lay out kickers, rails and boxes on your own run, then ride it or share it.' : 'Build a park and share it, it shows up here for everyone.'}</p>
        <button class="menu__item card card--ride card--small pk-empty__go" data-action="builder"><span class="card__title">Park Builder</span><span class="card__meta mono">Build your own run</span></button>` : ''}
      </div>`;
      return;
    }
    const cur = this.currentId;
    grid.innerHTML = items.map((it, i) => this._cardHtml(it, it.id === cur, i)).join('');
    this._drawPreviews();
  }

  _kind(it) {
    const d = it.def;
    if (it.official) return `Park ${d.num}`;
    if (it.mine && !it.author) return 'Your park';
    return `by ${esc(it.author || '—')}`;
  }

  _cardHtml(it, on, i) {
    const d = it.def;
    const best = loadBest(d.id);
    const lv = String(d.level || '').toLowerCase();
    const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
    const m = MOODS[d.mood] || MOODS.day;
    const ph = d.photo || this._photoOf(d.id);
    const img = ph
      ? `<img class="pkc__img" src="${esc(ph)}" alt="" loading="lazy" decoding="async">`
      : `<canvas class="pkc__img" data-id="${esc(it.id)}" aria-hidden="true"></canvas>`;
    const btn = this.pick
      ? (on ? '<span class="pkc__cur mono">Current</span>' : `<button class="menu__item chip chip--small" data-action="pk-pick" data-id="${esc(it.id)}">Pick</button>`)
      : `<button class="menu__item chip chip--small" data-action="pk-ride" data-id="${esc(it.id)}">Ride</button>`;
    const by = it.mine && !it.author ? 'Your park' : `by ${esc(it.author || '—')}`;
    return `
      <article class="pkc${on ? ' is-on' : ''}" style="--i:${Math.min(i, 12)}">
        <button class="menu__item pkc__open" data-action="pk-detail" data-id="${esc(it.id)}" aria-label="Details: ${esc(d.name)}">${img}</button>
        <div class="pkc__body">
          <span class="pkc__kind mono">${by}${it.created_at ? ` · ${ago(it.created_at)}` : ''}</span>
          <b class="pkc__name">${esc(d.name)}</b>
          <span class="pkc__meta mono"><i style="background:${dot}"></i>${esc(d.style)} · ${d.finish} m · ${esc(m.label)}</span>
        </div>
        <div class="pkc__foot">
          ${best ? `<span class="pkc__best mono">Best ${num(best)}</span>` : '<span></span>'}
          ${btn}
        </div>
      </article>`;
  }

  _photoOf(id) { return parkPhoto(id); }

  _drawPreviews() {
    for (const cv of this.el.querySelectorAll('#pk-grid canvas[data-id]')) {
      const it = this.items.get(cv.dataset.id);
      if (it) drawParkPreview(cv, it.def);
    }
  }

  // ------------------------------------------------------------------------
  // Detailansicht
  // ------------------------------------------------------------------------

  openDetail(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.board = null;
    this.$('#pk-board').hidden = true;
    this.detail = id;
    const d = it.def;
    const m = MOODS[d.mood] || MOODS.day;
    const c = featureCounts(d);
    const best = loadBest(d.id);
    const on = id === this.currentId;
    const box = this.$('#pk-detail');
    box.style.setProperty('--a', m.ui.a);
    box.style.setProperty('--b', m.ui.b);
    const btns = this.pick
      ? (on ? '<span class="pkd__cur mono">Current park</span>' : `<button class="menu__item chip pk-go" data-action="pk-pick" data-id="${esc(id)}">Pick</button>`)
      : `<button class="menu__item chip pk-go" data-action="pk-ride" data-id="${esc(id)}">Ride</button>`;
    const lv = String(d.level || '').toLowerCase();
    const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
    const photo = d.photo || this._photoOf(d.id);
    const feats = [c.kickers && plural(c.kickers, 'kicker'), (c.rails + c.tubes) && plural(c.rails + c.tubes, 'rail'), c.boxes && plural(c.boxes, 'box').replace('boxs', 'boxes'), c.pipes && 'superpipe'].filter(Boolean).join(' · ');
    box.querySelector('.pk-pop__body').innerHTML = `
      <button class="menu__item pkd__close" data-action="pk-close" aria-label="Close">✕</button>
      <div class="pkd__cols">
        ${photo ? `<img class="pkd__img" src="${esc(photo)}" alt="">` : '<canvas class="pkd__img" id="pk-detail-map" aria-hidden="true"></canvas>'}
        <section class="pkd__info">
          <span class="pkd__kind mono">${this._kind(it)} · ${esc(m.label)}</span>
          <h3 class="pkd__name">${esc(d.name)}</h3>
          ${d.desc ? `<p class="pkd__desc">${esc(d.desc)}</p>` : ''}
          <ul class="pkd__facts mono">
            <li><span>Level</span><b><i style="background:${dot}"></i>${esc(d.level || '—')}</b></li>
            <li><span>Style</span><b>${esc(d.style)}</b></li>
            <li><span>Length</span><b>${d.finish} m</b></li>
            ${feats ? `<li><span>Features</span><b>${feats}</b></li>` : ''}
            ${best ? `<li><span>Your best</span><b>${num(best)}</b></li>` : ''}
          </ul>
          <div class="pkd__btns">${btns}<button class="menu__item chip chip--small" data-action="pk-board" data-id="${esc(id)}">Leaderboard</button></div>
        </section>
      </div>`;
    box.hidden = false;
    if (!photo) requestAnimationFrame(() => { const cv = this.$('#pk-detail-map'); if (cv) drawParkPreview(cv, d); });
    const first = box.querySelector('.pk-go, [data-action="pk-close"]');
    if (first) first.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------------
  // Rangliste
  // ------------------------------------------------------------------------

  openBoard(id) {
    const it = this.items.get(id);
    const d = it ? it.def : lineById(id);
    this.board = id;
    const m = MOODS[d.mood] || MOODS.day;
    const box = this.$('#pk-board');
    box.style.setProperty('--a', m.ui.a);
    box.style.setProperty('--b', m.ui.b);
    box.querySelector('.pk-pop__body').innerHTML = `
      <header class="pk-pop__head">
        <div>
          <span class="pk-pop__kicker mono"><i>Leaderboard</i>Best run per rider</span>
          <h3 class="pk-pop__title">${esc(d.name)}</h3>
        </div>
        <button class="menu__item chip chip--small" data-action="pk-close">Close</button>
      </header>
      <ol class="pk-rank pk-rank--big mono" id="pk-board-list"><li class="pk-rank__empty">Loading …</li></ol>
      <p class="pk-pop__you mono" id="pk-board-you"></p>`;
    box.hidden = false;
    this._loadTop(d.id, this.$('#pk-board-list'), 50, this.$('#pk-board-you'));
    const close = box.querySelector('[data-action="pk-close"]');
    if (close) close.focus({ preventScroll: true });
  }

  async _loadTop(parkId, ol, limit, youEl = null) {
    const me = auth.signedIn ? auth.user.id : null;
    const mine = loadBest(parkId);
    const r = await auth.parkLeaderboard(parkId, limit);
    if (!ol.isConnected) return;
    if (!r.ok) {
      ol.innerHTML = `<li class="pk-rank__empty">${esc(r.error || 'Could not load the leaderboard.')}</li>`;
      return;
    }
    const rows = r.rows;
    if (!rows.length) {
      ol.innerHTML = `<li class="pk-rank__empty">No runs yet. ${mine ? 'Sign in to put your best run on the board.' : 'Be the first to finish this park!'}</li>`;
    } else {
      ol.innerHTML = rows.map((row, i) => `
        <li class="${row.id === me ? 'is-me' : ''}${i < 3 ? ` is-top is-top${i + 1}` : ''}">
          <span class="pk-rank__pos">${i + 1}</span>
          <span class="pk-rank__name"><span class="fr-avatar pk-rank__av" data-outfit="${esc(JSON.stringify(row.outfit || {}))}">${esc((row.username || '?')[0])}</span>${esc(row.username)}</span>
          <b>${num(row.score)}</b>
        </li>`).join('');
    }
    if (youEl) {
      const pos = me ? rows.findIndex((row) => row.id === me) : -1;
      youEl.textContent = !auth.signedIn
        ? (mine ? `Your best here: ${num(mine)} · sign in to join the leaderboard` : 'Sign in to join the leaderboard')
        : pos >= 0 ? `You are #${pos + 1} with ${num(rows[pos].score)}`
          : mine ? `Your best: ${num(mine)} · not in the top ${limit} yet` : 'Finish a run here to get on the board';
    }
  }

  closePopup(silent = false) {
    const had = this.popupOpen;
    // Rangliste über der Detailansicht: zurück zur Detailansicht
    if (this.board && this.detail && !silent) {
      this.board = null;
      this.$('#pk-board').hidden = true;
      const back = this.$('#pk-detail [data-action="pk-board"]');
      if (back) back.focus({ preventScroll: true });
      return;
    }
    this.detail = null;
    this.board = null;
    this.$('#pk-detail').hidden = true;
    this.$('#pk-board').hidden = true;
    if (had && !silent) {
      const first = this.view === 'map'
        ? this.$('.pkm-spot.is-on .pkm-spot__box') || this.$('.pkm-spot__box')
        : this.$('#pk-grid .pkc.is-on .pkc__open') || this.$('#pk-grid .pkc__open');
      if (first) first.focus({ preventScroll: true });
    }
  }

  // ------------------------------------------------------------------------
  // Aktionen (data-action beginnt mit pk-)
  // ------------------------------------------------------------------------

  /** Park registrieren und als Line-ID zurückgeben */
  _use(id) {
    const it = this.items.get(id);
    if (!it) return null;
    if (!it.official) rememberSelected(it.spec);
    return it.def.id;
  }

  action(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'pk-zoom': {
        const sc = this.$('#pk-map-scroll');
        if (this.zoom && sc) this._zoomAt(this.zoom.z * (el.dataset.key === 'in' ? 1.35 : 1 / 1.35), sc.clientWidth / 2, sc.clientHeight / 2);
        break;
      }
      case 'pk-mapsel':
        this.mapSel = id;
        this.menu.selectLine(id, true);
        this.renderMap();
        { const b = this.$('.pkm-panel__ride') || this.$('.pkm-panel__board'); if (b) b.focus({ preventScroll: true }); }
        break;
      case 'pk-mapclose': {
        const was = this.mapSel;
        this.mapSel = null;
        this._renderMapPanel();
        const b = this.$(`.pkm-spot__box[data-id="${was}"]`) || this.$('.pkm-spot__box');
        if (b) b.focus({ preventScroll: true });
        break;
      }
      case 'pk-list':
        this.view = 'list';
        this.tab = this.tab === 'mine' ? 'mine' : 'community';
        this.refresh();
        { const b = this.$('[data-action="pk-tab"].is-on'); if (b) b.focus({ preventScroll: true }); }
        break;
      case 'pk-map':
        this.view = 'map';
        this.query = '';
        this.$('#pk-query').value = '';
        this.refresh();
        { const b = this.$('.pkm-spot.is-on .pkm-spot__box') || this.$('.pkm-spot__box'); if (b) b.focus({ preventScroll: true }); }
        break;
      case 'pk-tab':
        if (this.tab === el.dataset.key) return;
        this.tab = el.dataset.key;
        this.load();
        break;
      case 'pk-detail':
        this.openDetail(id);
        break;
      case 'pk-board':
        this.openBoard(id);
        break;
      case 'pk-close':
        this.closePopup();
        break;
      case 'pk-select': {
        const lid = this._use(id);
        if (!lid) return;
        this.menu.selectLine(lid, true);
        this.render();
        if (this.detail) this.openDetail(id);
        break;
      }
      case 'pk-ride': {
        const lid = this._use(id);
        if (!lid) return;
        this.closePopup(true);
        this.menu.selectLine(lid, true);
        this.menu.startGame();
        break;
      }
      case 'pk-pick': {
        const lid = this._use(id);
        if (!lid || !this.pick) return;
        const done = this.pick.onPick;
        this.closePopup(true);
        this.pick = null;
        this.menu.back();
        if (done) done(lid);
        break;
      }
      default:
        break;
    }
  }
}
