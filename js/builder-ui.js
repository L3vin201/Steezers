// ==========================================================================
// builder-ui.js – Park Builder (neu, Wunsch des Besitzers: cleaner, mehr Spass)
//
// 1. Your parks: Karten mit Vorschau, Edit / Ride / Löschen, „+ New park“
// 2. Setup (eine Seite): Name, Stimmung, Hang – Vorschau live daneben
// 3. Bauen: Draufsicht der Piste, Palette links, Auswahl rechts.
//    Alles wird automatisch gespeichert (Browser + Backend, Tabelle my_parks),
//    Rückgängig/Wiederholen (Ctrl+Z / Ctrl+Y), „Surprise me“ füllt den Park,
//    „Test ride“ fährt ihn sofort.
// Feature wählen, auf die Piste klicken – Absprung, Rampe und Landung sind
// dabei. Rot = passt hier nicht (mit Grund), beim Absetzen rutscht es auf die
// nächste freie Stelle. Gewählt: ziehen, Pfeiltasten, Länge ±, D = Kopie, Entf.
// ==========================================================================

import { MOODS, lineById, K } from './lines.js';
import {
  SHAPES, SHAPE_KEYS, CATALOG, GROUPS, laneX, footprint, fit, nearestFree, snap,
  toLine, newSpec, saveMyPark, loadMyParks, deleteMyPark, rememberSelected, centerOf,
  mergeMyParks, drawPreview, MY_MAX, setParksOwner,
} from './parkbuilder.js';
import { auth } from './auth.js';
import { drawRun, drawFeature } from './featuredraw.js';
import { audio } from './audio.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isKicker = (k) => k.startsWith('kicker');
const ago = (at) => {
  if (!at) return '';
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
const GROUP_ICON = {
  Kickers: '<path d="M2 20 Q 10 20 13 9 L 17 9 L 22 20 Z"/>',
  Rails: '<path d="M3 10 L 21 10 M 7 10 L 6 20 M 17 10 L 18 20" fill="none" stroke-width="2.4"/>',
  Boxes: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M7 13 L 6 20 M 17 13 L 18 20" fill="none" stroke-width="2"/>',
  Tubes: '<rect x="2" y="8" width="20" height="7" rx="3.5"/>',
};
const UNDO_MAX = 60;

/* ---------- Backend: eigene Parks (Tabelle my_parks) ---------- */
const remote = {
  ok: () => !!(auth.signedIn && auth.client && auth.user),
  async list() {
    if (!remote.ok()) return null;
    try {
      const { data, error } = await auth.client.from('my_parks').select('id, spec, updated_at').eq('owner', auth.user.id).limit(MY_MAX);
      if (error) return null;
      return (data || []).map((r) => ({ ...r.spec, id: r.id, at: (r.spec && r.spec.at) || Date.parse(r.updated_at) || 0 }));
    } catch (err) { return null; }
  },
  async save(spec) {
    if (!remote.ok()) return false;
    try {
      const { error } = await auth.client.from('my_parks').upsert({ owner: auth.user.id, id: spec.id, spec, updated_at: new Date().toISOString() });
      return !error;
    } catch (err) { return false; }
  },
  async remove(id) {
    if (!remote.ok()) return;
    try { await auth.client.from('my_parks').delete().eq('owner', auth.user.id).eq('id', id); } catch (err) { /* */ }
  },
};

export class BuilderView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.spec = null;
    this.step = 'start';      // start | setup | build
    this.group = 'Kickers';
    this.tool = null;
    this.sel = null;
    this.ghost = null;
    this.drag = null;
    this.msg = '';
    this._msgTimer = 0;
    this.undo = [];
    this.redo = [];
    this.saveState = 'saved'; // saved | saving | local
    this._saveT = 0;
    this._synced = false;
    // eigene Parks gehören dem angemeldeten Konto (auch für „My parks“ in der Parkliste)
    auth.subscribe(() => setParksOwner(auth.user ? auth.user.id : null));
  }

  $(sel) { return this.el.querySelector(sel); }

  /** Beim Öffnen des Screens */
  refresh() {
    const st = this.$('#pb-steps');
    if (st) st.hidden = true;
    if (!this.spec || this.step === 'start') this._goStart();
    else this.render();
  }

  async _goStart() {
    setParksOwner(auth.user ? auth.user.id : null);
    this.step = 'start';
    this.spec = null;
    this.sel = null;
    this.tool = null;
    this.render();
    // einmal pro Besuch: Parks aus dem Backend holen und zusammenführen
    const list = await remote.list();
    if (list) {
      const local = loadMyParks();
      mergeMyParks(list);
      // nur lokal vorhandene (z. B. vor dem Anmelden gebaut) nach oben laden
      for (const p of local) if (!list.some((r) => r.id === p.id)) remote.save(p);
      if (this.step === 'start') this.render();
    }
  }

  // ------------------------------------------------------------------------
  // Speichern: automatisch nach jeder Änderung (kurz verzögert)
  // ------------------------------------------------------------------------
  _changed() {
    if (!this.spec) return;
    saveMyPark(this.spec);   // sofort im Browser – nichts geht verloren
    toLine(this.spec);
    this.saveState = 'saving';
    this._paintSave();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(async () => {
      const ok = await remote.save(this.spec);
      this.saveState = ok ? 'saved' : remote.ok() ? 'local' : 'local';
      this._paintSave();
    }, 700);
  }

  _paintSave() {
    const el = this.$('#pb-save');
    if (!el) return;
    const t = this.saveState === 'saving' ? 'Saving …' : this.saveState === 'saved' && remote.ok() ? 'Saved to your account' : 'Saved on this device';
    el.textContent = t;
    el.dataset.state = this.saveState;
  }

  /** Zustand für Rückgängig merken (vor einer Änderung) */
  _snap() {
    this.undo.push(JSON.stringify(this.spec.features));
    if (this.undo.length > UNDO_MAX) this.undo.shift();
    this.redo = [];
  }

  _undo(back = true) {
    const from = back ? this.undo : this.redo;
    const to = back ? this.redo : this.undo;
    if (!from.length) return;
    to.push(JSON.stringify(this.spec.features));
    this.spec.features = JSON.parse(from.pop());
    this.sel = null;
    audio.play('tick');
    this._changed();
    this.render();
  }

  // ------------------------------------------------------------------------
  // Darstellung
  // ------------------------------------------------------------------------
  render() {
    const body = this.$('#pb-body');
    this.el.dataset.step = this.step;
    if (this.step === 'start') body.innerHTML = this._startHtml();
    else if (this.step === 'setup') body.innerHTML = this._setupHtml();
    else body.innerHTML = this._buildHtml();
    if (this.step === 'start') this._previews();
    if (this.step === 'setup') {
      const inp = this.$('#pb-name');
      inp.addEventListener('input', () => { this.spec.name = inp.value.slice(0, 28); this._setupPreview(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.action('pb-go'); } });
      if (!this.spec.name) setTimeout(() => inp.focus(), 30);
      this._setupPreview();
    }
    if (this.step === 'build') { this._setupCanvas(); this._paintSave(); }
  }

  _startHtml() {
    const parks = loadMyParks();
    return `
      <div class="pbx">
        <header class="pbx-head">
          <div><h2 class="pbx-title">Park Builder</h2>
          <p class="pbx-sub">Build your own line, ride it, share it. Everything saves on its own${remote.ok() ? ' – in your account' : ''}.</p></div>
        </header>
        <div class="pbx-grid">
          <button class="menu__item pbx-new" data-action="pb-new">
            <span class="pbx-new__plus"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><b>New park</b><span>Pick a slope and start building</span>
          </button>
          ${parks.map((p, i) => {
    const m = MOODS[p.mood] || MOODS.day;
    return `
          <article class="pbx-card" style="--a:${m.ui.a};--b:${m.ui.b};--i:${i}">
            <button class="menu__item pbx-card__pic" data-action="pb-edit" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.name)}"><canvas data-prev="${esc(p.id)}"></canvas>${p.shared ? '<span class="pbx-chip">Shared</span>' : ''}</button>
            <div class="pbx-card__body">
              <b class="pbx-card__name">${esc(p.name)}</b>
              <span class="pbx-card__meta">${SHAPES[p.shape].label} · ${m.label} · ${p.features.length} feature${p.features.length === 1 ? '' : 's'}${p.at ? ` · ${ago(p.at)}` : ''}</span>
              <div class="pbx-card__btns">
                <button class="menu__item pbx-btn" data-action="pb-edit" data-id="${esc(p.id)}">Edit</button>
                <button class="menu__item pbx-btn pbx-btn--line" data-action="pb-ride" data-id="${esc(p.id)}"${p.features.length ? '' : ' disabled'}>Ride</button>
                <button class="menu__item pbx-btn pbx-btn--icon" data-action="pb-delete" data-id="${esc(p.id)}" title="Delete" aria-label="Delete ${esc(p.name)}">✕</button>
              </div>
            </div>
          </article>`;
  }).join('')}
        </div>
      </div>`;
  }

  _previews() {
    const parks = loadMyParks();
    for (const cv of this.el.querySelectorAll('canvas[data-prev]')) {
      const p = parks.find((x) => x.id === cv.dataset.prev);
      if (p) drawPreview(cv, p, MOODS[p.mood] || MOODS.day).catch(() => {});
    }
  }

  _setupHtml() {
    const s = this.spec;
    const svg = (key) => {
      const sh = SHAPES[key];
      const H = 120;
      const W = 70;
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const d = (i / 40) * sh.length;
        pts.push([W / 2 + centerOf(sh, d) * 0.55, (d / sh.length) * H]);
      }
      const half = sh.width * 0.55 / 2;
      const left = pts.map(([x, y]) => `${(x - half).toFixed(1)},${y.toFixed(1)}`).join(' ');
      const right = pts.slice().reverse().map(([x, y]) => `${(x + half).toFixed(1)},${y.toFixed(1)}`).join(' ');
      return `<svg viewBox="-20 -4 110 128" aria-hidden="true"><polygon points="${left} ${right}" /></svg>`;
    };
    return `
      <div class="pbx pbx-setup">
        <div class="pbx-setup__form">
          <button class="menu__item pbx-back" data-action="${this._fromBuild ? 'pb-tobuild' : 'pb-home'}">← ${this._fromBuild ? 'Back to building' : 'Your parks'}</button>
          <h2 class="pbx-title">${this._fromBuild ? 'Park settings' : 'New park'}</h2>
          <label class="pbx-label">Name</label>
          <input class="pbx-input" id="pb-name" maxlength="28" placeholder="e.g. Sunset Laps" value="${esc(s.name)}" autocomplete="off" spellcheck="false">
          <label class="pbx-label">Mood</label>
          <div class="pbx-moods">${Object.entries(MOODS).map(([k, m]) => `
            <button class="menu__item pbx-mood${s.mood === k ? ' is-on' : ''}" data-action="pb-mood" data-key="${k}" style="--a:${m.ui.a};--b:${m.ui.b}" title="${m.label}"><i></i><span>${m.label}</span></button>`).join('')}
          </div>
          <label class="pbx-label">Slope</label>
          <div class="pbx-shapes">${SHAPE_KEYS.map((k) => {
    const sh = SHAPES[k];
    return `
            <button class="menu__item pbx-shape${s.shape === k ? ' is-on' : ''}" data-action="pb-shape" data-key="${k}" title="${esc(sh.desc)}">
              ${svg(k)}<b>${sh.label}</b><span>${sh.length} m · ${Math.round(Math.atan(sh.slope) * 180 / Math.PI)}°</span>
            </button>`;
  }).join('')}
          </div>
          <p class="pbx-desc">${esc(SHAPES[s.shape].desc)}${s.features.length && this._fromBuild ? ' Features that no longer fit on a new slope are removed.' : ''}</p>
          <p class="pbx-msg" id="pb-msg">${esc(this.msg)}</p>
          <button class="menu__item pbx-cta" data-action="pb-go">${this._fromBuild ? 'Save & keep building' : 'Start building'} →</button>
        </div>
        <div class="pbx-setup__prev"><canvas id="pb-setup-prev"></canvas><span class="pbx-setup__name">${esc(s.name || 'Your park')}</span></div>
      </div>`;
  }

  _setupPreview() {
    const cv = this.$('#pb-setup-prev');
    if (cv) drawPreview(cv, this.spec, MOODS[this.spec.mood] || MOODS.day).catch(() => {});
    const n = this.$('.pbx-setup__name');
    if (n) n.textContent = this.spec.name || 'Your park';
  }

  _buildHtml() {
    const items = Object.entries(CATALOG).filter(([, c]) => c.group === this.group);
    const sel = this.sel;
    const c = sel ? CATALOG[sel.k] : null;
    const shape = SHAPES[this.spec.shape];
    const counts = { Kickers: 0, Rails: 0, Boxes: 0, Tubes: 0 };
    for (const f of this.spec.features) counts[CATALOG[f.k].group]++;
    return `
      <div class="pbx-build">
        <header class="pbx-bar">
          <button class="menu__item pbx-back" data-action="pb-home">← Your parks</button>
          <button class="menu__item pbx-bar__name" data-action="pb-setup" title="Name, mood and slope">${esc(this.spec.name)} <i>✎</i></button>
          <span class="pbx-bar__meta">${MOODS[this.spec.mood].label} · ${shape.label} · ${shape.length} m</span>
          <span class="pbx-save" id="pb-save" data-state="saved"></span>
          <span class="pbx-bar__sp"></span>
          <button class="menu__item pbx-ico" data-action="pb-undo" title="Undo (Ctrl+Z)"${this.undo.length ? '' : ' disabled'}>↶</button>
          <button class="menu__item pbx-ico" data-action="pb-redo" title="Redo (Ctrl+Y)"${this.redo.length ? '' : ' disabled'}>↷</button>
          <button class="menu__item pbx-btn pbx-btn--line" data-action="pb-surprise" title="Fill the park with random features">🎲 Surprise me</button>
          <button class="menu__item pbx-btn pbx-btn--line" data-action="pb-publish">${this.spec.shared ? 'Update shared' : 'Share'}</button>
          <button class="menu__item pbx-cta pbx-cta--sm" data-action="pb-test"${this.spec.features.length ? '' : ' disabled'}>▶ Test ride</button>
        </header>
        <aside class="pbx-palette">
          <div class="pbx-groups">${GROUPS.map((g) => `
            <button class="menu__item pbx-group${g === this.group ? ' is-on' : ''}" data-action="pb-group" data-key="${g}"><svg viewBox="0 0 24 24" aria-hidden="true">${GROUP_ICON[g]}</svg><span>${g}</span><em>${counts[g] || ''}</em></button>`).join('')}
          </div>
          <div class="pbx-tools">
            ${items.map(([k, it]) => `<button class="menu__item pbx-tool${this.tool === k ? ' is-on' : ''}" data-action="pb-tool" data-key="${k}">${this._icon(k)}<span>${it.label}</span></button>`).join('')}
          </div>
          <p class="pbx-hint">${this.tool ? 'Click on the run to place it · Esc to stop' : 'Pick a feature, then click on the run. Ramps and landings are built in.'}</p>
        </aside>
        <div class="pbx-canvas" id="pb-wrap"><canvas id="pb-canvas"></canvas></div>
        <aside class="pbx-side">
          ${sel ? `
          <div class="pbx-sel">
            <span class="pbx-label">Selected</span>
            <b class="pbx-sel__name">${c.label}</b>
            <span class="pbx-sel__meta">${['Left', 'Center', 'Right'][sel.lane + 1]} lane · ${sel.d} m${isKicker(sel.k) ? '' : ` · ${sel.len} m long`}</span>
            <div class="pbx-sel__row"><span>Lane</span>
              <button class="menu__item pbx-ico" data-action="pb-lane" data-key="-1" title="Left (←)">◀</button>
              <button class="menu__item pbx-ico" data-action="pb-lane" data-key="1" title="Right (→)">▶</button></div>
            ${isKicker(sel.k) ? '' : `<div class="pbx-sel__row"><span>Length</span>
              <button class="menu__item pbx-ico" data-action="pb-len" data-key="-2" title="Shorter">−</button>
              <button class="menu__item pbx-ico" data-action="pb-len" data-key="2" title="Longer">+</button></div>`}
            <div class="pbx-sel__row">
              <button class="menu__item pbx-btn pbx-btn--line" data-action="pb-dup" title="Duplicate (D)">Duplicate</button>
              <button class="menu__item pbx-btn pbx-btn--danger" data-action="pb-remove" title="Delete (Del)">Delete</button>
            </div>
            <p class="pbx-hint">Drag it on the run · ↑↓ move · ←→ lane</p>
          </div>` : `
          <div class="pbx-stats">
            <span class="pbx-label">Your park</span>
            <b class="pbx-stats__n">${this.spec.features.length}<span> features</span></b>
            <ul>${GROUPS.map((g) => `<li><span>${g}</span><b>${counts[g]}</b></li>`).join('')}</ul>
            <p class="pbx-hint">${this.spec.features.length ? 'Click a feature to move, resize or delete it.' : 'Empty run – place your first kicker, or hit 🎲 Surprise me.'}</p>
          </div>`}
          <p class="pbx-msg" id="pb-msg">${esc(this.msg)}</p>
        </aside>
      </div>`;
  }

  /** Kleines Symbol für die Palette */
  _icon(k) {
    const kick = isKicker(k);
    if (kick) {
      const h = { XS: 6, S: 8, M: 11, L: 14, XL: 16, XXL: 18, MEGA: 21 }[k.split('-')[1]];
      return `<svg viewBox="0 0 40 24" class="pb-ico"><path d="M2 22 Q ${20 - h * 0.3} 22 22 ${22 - h} L 28 ${22 - h} L 38 22 Z"/></svg>`;
    }
    const tube = k.startsWith('tube');
    const boxy = k.startsWith('box');
    const launch = k === 'rail-launch' || k === 'rail-mega' || k === 'rail-round';
    const shape = k.includes('round') || k.includes('rainbow') ? 'M10 14 Q 24 2 38 14'
      : k.includes('kink') ? 'M10 9 L 24 9 L 38 16' : k.includes('down') ? 'M10 7 L 38 15'
        : k.includes('aframe') ? 'M10 15 L 24 7 L 38 15' : k === 'rail-c' ? 'M10 12 Q 24 4 38 12' : 'M10 10 L 38 10';
    return `<svg viewBox="0 0 40 24" class="pb-ico">${launch ? '<path d="M0 22 Q 6 22 8 15 L 8 22 Z"/>' : ''}<path d="${shape}" fill="none" stroke-width="${tube ? 6 : boxy ? 4 : 2.2}" stroke-linecap="round"/><path d="M14 22 L 16 12 M 32 22 L 30 12" fill="none" stroke-width="1.4"/></svg>`;
  }

  // ------------------------------------------------------------------------
  // Draufsicht (Canvas)
  // ------------------------------------------------------------------------

  _setupCanvas() {
    const wrap = this.$('#pb-wrap');
    const cv = this.$('#pb-canvas');
    const shape = SHAPES[this.spec.shape];
    // Massstab: Breite füllen (Kurven + Piste), Länge scrollt
    let maxX = 0;
    for (let d = 0; d <= shape.length; d += 10) maxX = Math.max(maxX, Math.abs(centerOf(shape, d)));
    const W = Math.max(280, wrap.clientWidth - 8);
    this.sx = Math.min(9, (W - 40) / (2 * (maxX + shape.width / 2 + 4)));
    this.sy = 3.2;
    this.W = W;
    this.H = Math.round((shape.length + 40) * this.sy);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(this.H * dpr);
    cv.style.width = `${W}px`;
    cv.style.height = `${this.H}px`;
    this.ctx = cv.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cv = cv;
    if (this._scroll != null) wrap.scrollTop = this._scroll;
    wrap.onscroll = () => { this._scroll = wrap.scrollTop; };

    cv.onpointermove = (e) => this._move(e);
    cv.onpointerdown = (e) => this._down(e);
    cv.onpointerup = () => this._up();
    cv.onpointerleave = () => { if (!this.drag) { this.ghost = null; this.draw(); } };
    this.draw();
  }

  _toWorld(e) {
    const r = this.cv.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const shape = SHAPES[this.spec.shape];
    const d = Math.max(0, Math.min(shape.length, (py - 20) / this.sy));
    const x = (px - this.W / 2) / this.sx - centerOf(shape, d);
    const L = laneX(this.spec.shape, 1);
    const lane = Math.max(-1, Math.min(1, Math.round(x / L)));
    return { d: snap(d), lane, x };
  }

  _toScreen(d, x) {
    const shape = SHAPES[this.spec.shape];
    return [this.W / 2 + (centerOf(shape, d) + x) * this.sx, 20 + d * this.sy];
  }

  _hit(w) {
    // Feature unter dem Zeiger (Körper, nicht Freiraum)
    let best = null;
    for (const f of this.spec.features) {
      const fp = footprint(this.spec, f);
      const body0 = isKicker(f.k) ? f.d - K[f.k.split('-')[1]].length - 4 : f.d - 8;
      const body1 = isKicker(f.k) ? f.d + 16 : f.d + f.len + 2;
      const lx = laneX(this.spec.shape, f.lane);
      if (w.d >= body0 && w.d <= body1 && Math.abs(w.x - lx) <= Math.max(4, (fp.body[0].x1 - fp.body[0].x0) / 2)) best = f;
    }
    return best;
  }

  _move(e) {
    const w = this._toWorld(e);
    if (this.drag) {
      const item = { ...this.drag.item, d: snap(w.d - this.drag.off), lane: w.lane };
      this.ghost = { item, why: fit(this.spec, item, this.drag.item) };
      this.draw();
      return;
    }
    if (this.tool) {
      const c = CATALOG[this.tool];
      const item = { k: this.tool, d: w.d, lane: w.lane, ...(isKicker(this.tool) ? {} : { len: c.len }) };
      // Kicker: Zeiger zeigt auf den Tisch, Kante liegt etwas oberhalb
      this.ghost = { item, why: fit(this.spec, item) };
      this.draw();
      return;
    }
    const hov = this._hit(w);
    this.cv.style.cursor = hov ? 'grab' : 'default';
  }

  _down(e) {
    const w = this._toWorld(e);
    if (this.tool) {
      const c = CATALOG[this.tool];
      const item = { k: this.tool, d: w.d, lane: w.lane, ...(isKicker(this.tool) ? {} : { len: c.len }) };
      let placed = item;
      if (fit(this.spec, item)) {
        placed = nearestFree(this.spec, item);
        if (!placed) { this._say(`${fit(this.spec, item)} – no free spot in this lane.`); audio.play('deny'); return; }
        this._say('Moved to the nearest free spot.');
      }
      this._snap();
      this.spec.features.push(placed);
      this.sel = placed;
      audio.play('confirm');
      this._changed();
      this.render();
      return;
    }
    const hit = this._hit(w);
    this.sel = hit;
    if (hit) {
      this.drag = { item: hit, off: w.d - hit.d };
      this.cv.setPointerCapture(e.pointerId);
      this.cv.style.cursor = 'grabbing';
    }
    this.render();
  }

  _up() {
    if (!this.drag) return;
    const g = this.ghost;
    const it = this.drag.item;
    this.drag = null;
    this.ghost = null;
    if (g) {
      let target = g.item;
      if (g.why) target = nearestFree(this.spec, g.item, it);
      if (target && (target.d !== it.d || target.lane !== it.lane)) { this._snap(); it.d = target.d; it.lane = target.lane; audio.play('tick'); this._changed(); }
      else { this._say('No free spot there.'); audio.play('deny'); }
    }
    this.render();
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const shape = SHAPES[this.spec.shape];
    const mood = MOODS[this.spec.mood];
    const P = (d, x) => this._toScreen(d, x);
    ctx.clearRect(0, 0, this.W, this.H);
    // Gelände: Schnee mit leichtem Verlauf in der Stimmungsfarbe
    const g = ctx.createLinearGradient(0, 0, this.W, 0);
    g.addColorStop(0, '#d9e0ea');
    g.addColorStop(0.5, '#e6ebf2');
    g.addColorStop(1, '#d9e0ea');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
    drawRun(ctx, P, this.spec, mood, { lanes: true, trees: Math.round(shape.length / 4), treeSize: Math.max(3.5, this.sx * 0.9), markerSize: 2.4 });
    // Meter-Marken
    ctx.font = '10px monospace';
    for (let d = 100; d < shape.length; d += 100) {
      const [, y] = P(d, 0);
      ctx.fillStyle = 'rgba(30,40,60,.5)';
      ctx.fillText(`${d} m`, 6, y + 3);
      ctx.fillRect(40, y, 10, 1);
    }
    const opts = { railWidth: Math.max(3.5, this.sx * 0.7), legWidth: 2, lipWidth: 3, accent: mood.ui.a };
    const dragged = this.drag && this.drag.item;
    // Freiraum des gewählten / platzierten Features zart zeigen
    const zone = (it, color) => {
      // Freiraum (beim Kicker: Anlauf + ganzer Hügel)
      for (const r of footprint(this.spec, it).zone) {
        ctx.beginPath();
        ctx.moveTo(...P(r.d0, r.x0)); ctx.lineTo(...P(r.d0, r.x1)); ctx.lineTo(...P(r.d1, r.x1)); ctx.lineTo(...P(r.d1, r.x0)); ctx.closePath();
        ctx.fillStyle = color + '14';
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = color + '88';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    };
    if (this.sel && this.sel !== dragged) zone(this.sel, '#ff5a1f');
    if (this.ghost) zone(this.ghost.item, this.ghost.why ? '#e0352b' : '#22a05a');
    for (const f of this.spec.features) {
      if (f === dragged) continue;
      drawFeature(ctx, P, this.spec, f, f === this.sel ? 'sel' : 'ok', opts);
    }
    if (this.ghost) drawFeature(ctx, P, this.spec, this.ghost.item, this.ghost.why ? 'bad' : 'ghost', opts);
    // Namen
    ctx.font = 'bold 11px sans-serif';
    for (const f of this.spec.features) {
      if (f === dragged) continue;
      const fp = footprint(this.spec, f);
      const [tx, ty] = P(isKicker(f.k) ? f.d - 2 : f.d + f.len / 2, fp.body[0].x1);
      const label = CATALOG[f.k].label;
      const w = ctx.measureText(label).width + 8;
      ctx.fillStyle = f === this.sel ? '#ff5a1f' : 'rgba(255,255,255,.85)';
      ctx.fillRect(tx + 2, ty - 8, w, 15);
      ctx.fillStyle = f === this.sel ? '#fff' : '#1b2233';
      ctx.fillText(label, tx + 6, ty + 3);
    }
    if (this.ghost && this.ghost.why) {
      const [x, y] = P(this.ghost.item.d, laneX(this.spec.shape, this.ghost.item.lane));
      const w = ctx.measureText(this.ghost.why).width + 12;
      const bx = Math.min(this.W - w - 4, x + 18);
      ctx.fillStyle = '#d6352b';
      ctx.fillRect(bx, y - 26, w, 18);
      ctx.fillStyle = '#fff';
      ctx.fillText(this.ghost.why, bx + 6, y - 13);
    }
  }

  _say(text) {
    this.msg = text;
    const m = this.$('#pb-msg');
    if (m) m.textContent = text;
    clearTimeout(this._msgTimer);
    this._msgTimer = setTimeout(() => { this.msg = ''; const mm = this.$('#pb-msg'); if (mm) mm.textContent = ''; }, 3500);
  }

  // ------------------------------------------------------------------------
  // Tastatur im Bau-Modus (vom Menü weitergereicht). true = verbraucht
  // ------------------------------------------------------------------------
  key(e) {
    if (this.el.hidden || this.step !== 'build') return false;
    const t = document.activeElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return false;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { this._undo(!e.shiftKey); return true; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) { this._undo(false); return true; }
    if (e.key === 'Escape' && (this.tool || this.sel)) {
      this.tool = null; this.ghost = null; this.sel = null; this.render(); return true;
    }
    const s = this.sel;
    if (!s) return false;
    if (e.key === 'd' || e.key === 'D') { this.action('pb-dup'); return true; }
    let next = null;
    if (e.key === 'ArrowUp') next = { ...s, d: s.d - 5 };
    else if (e.key === 'ArrowDown') next = { ...s, d: s.d + 5 };
    else if (e.key === 'ArrowLeft') next = { ...s, lane: Math.max(-1, s.lane - 1) };
    else if (e.key === 'ArrowRight') next = { ...s, lane: Math.min(1, s.lane + 1) };
    else if (e.key === 'Delete' || e.key === 'Backspace') { this.action('pb-remove'); return true; }
    else return false;
    const why = fit(this.spec, next, s);
    if (why) { this._say(why); audio.play('deny'); } else { this._snap(); Object.assign(s, next); audio.play('tick'); this._changed(); this.render(); }
    return true;
  }

  /** Zufällige Features verteilen (bestehende bleiben) */
  _surprise() {
    const shape = SHAPES[this.spec.shape];
    const keys = Object.keys(CATALOG);
    let placed = 0;
    let d = 70;
    while (d < shape.length - 80) {
      const lanes = [-1, 0, 1].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 2));
      for (const lane of lanes) {
        const k = keys[Math.floor(Math.random() * keys.length)];
        const c = CATALOG[k];
        const item = { k, d: snap(d + Math.random() * 10), lane, ...(isKicker(k) ? {} : { len: c.len }) };
        if (!fit(this.spec, item)) { this.spec.features.push(item); placed++; }
      }
      d += 45 + Math.random() * 40;
    }
    return placed;
  }

  // ------------------------------------------------------------------------
  // Aktionen (data-action beginnt mit pb-)
  // ------------------------------------------------------------------------
  async action(action, el) {
    const key = el && el.dataset.key;
    const id = el && el.dataset.id;
    switch (action) {
      case 'pb-new': {
        const n = loadMyParks().length + 1;
        if (n > MY_MAX) { this.menu.confirm('Park limit reached', { sub: `You can keep up to ${MY_MAX} parks. Delete one to build a new one.`, ok: 'OK', no: 'Close' }); return; }
        this.spec = newSpec(`My park ${n}`);
        this._fromBuild = false;
        this.step = 'setup'; this.sel = null; this.tool = null; this._scroll = 0; this.undo = []; this.redo = [];
        break;
      }
      case 'pb-edit':
        this.spec = loadMyParks().find((p) => p.id === id) || null;
        if (!this.spec) return;
        this.step = 'build'; this.sel = null; this.tool = null; this._scroll = 0; this.undo = []; this.redo = [];
        this.saveState = 'saved';
        break;
      case 'pb-delete': {
        const park = loadMyParks().find((p) => p.id === id);
        const ok = await this.menu.confirm(`Delete "${park ? park.name : 'this park'}"?`, { sub: park && park.shared ? 'It is also removed from the community. This cannot be undone.' : 'This cannot be undone.' });
        if (!ok) return;
        deleteMyPark(id);
        remote.remove(id);
        if (auth.signedIn) auth.unpublishPark(id);
        break;
      }
      case 'pb-ride': {
        const spec = loadMyParks().find((p) => p.id === id);
        if (spec && spec.features.length) this._ride(spec, false);
        return;
      }
      case 'pb-home':
        if (this.spec && this.step !== 'start' && (this.step === 'build' || this._fromBuild)) this._changed();
        this._goStart();
        return;
      case 'pb-mood': this.spec.mood = key; if (this._fromBuild) this._changed(); break;
      case 'pb-shape': {
        if (this.spec.shape === key) return;
        this._snap();
        this.spec.shape = key;
        const keep = [];
        const tmp = { ...this.spec, features: keep };
        for (const f of this.spec.features) if (!fit(tmp, f)) keep.push(f);
        this.spec.features = keep;
        if (this._fromBuild) this._changed();
        break;
      }
      case 'pb-go': {
        const inp = this.$('#pb-name');
        const name = ((inp && inp.value) || this.spec.name || '').trim();
        if (name.length < 2) { this.msg = 'Give your park a name (at least 2 letters).'; break; }
        this.spec.name = name.slice(0, 28);
        this.msg = '';
        this.step = 'build';
        this._changed();
        break;
      }
      case 'pb-tobuild': this.step = 'build'; break;
      case 'pb-setup': this._fromBuild = true; this.step = 'setup'; this.tool = null; this.sel = null; break;
      case 'pb-group': this.group = key; this.tool = null; break;
      case 'pb-tool': this.tool = this.tool === key ? null : key; this.sel = null; break;
      case 'pb-undo': this._undo(true); return;
      case 'pb-redo': this._undo(false); return;
      case 'pb-lane': {
        const s = this.sel;
        if (!s) return;
        const next = { ...s, lane: Math.max(-1, Math.min(1, s.lane + Number(key))) };
        if (next.lane === s.lane) return;
        const why = fit(this.spec, next, s);
        if (why) { this._say(why); audio.play('deny'); return; }
        this._snap(); s.lane = next.lane; this._changed();
        break;
      }
      case 'pb-len': {
        const s = this.sel;
        if (!s) return;
        const c = CATALOG[s.k];
        const next = { ...s, len: Math.max(c.min, Math.min(c.max, s.len + Number(key))) };
        if (next.len === s.len) return;
        const why = fit(this.spec, next, s);
        if (why) { this._say(why); audio.play('deny'); return; }
        this._snap(); s.len = next.len; this._changed();
        break;
      }
      case 'pb-dup': {
        const s = this.sel;
        if (!s) return;
        const copy = nearestFree(this.spec, { ...s, d: snap(s.d + (isKicker(s.k) ? 60 : s.len + 20)) });
        if (!copy) { this._say('No free spot for a copy.'); audio.play('deny'); return; }
        this._snap(); this.spec.features.push(copy); this.sel = copy; audio.play('confirm'); this._changed();
        break;
      }
      case 'pb-remove':
        if (!this.sel) return;
        this._snap();
        this.spec.features = this.spec.features.filter((f) => f !== this.sel);
        this.sel = null;
        this._changed();
        break;
      case 'pb-surprise': {
        this._snap();
        const n = this._surprise();
        if (!n) { this.undo.pop(); this._say('The run is already full.'); audio.play('deny'); return; }
        audio.play('confirm');
        this._say(`Added ${n} feature${n === 1 ? '' : 's'} – Ctrl+Z to undo.`);
        this._changed();
        break;
      }
      case 'pb-publish': {
        if (this.menu.needLogin && this.menu.needLogin()) return;
        if (this.spec.features.length < 3) { this._say('Place at least 3 features before sharing.'); return; }
        this._say('Sharing …');
        const r = await auth.publishPark(this.spec);
        if (r.ok) { this.spec.shared = true; this._changed(); }
        this._say(r.ok ? 'Shared! Everyone can ride it under Community parks.' : r.error);
        break;
      }
      case 'pb-test':
        if (!this.spec.features.length) return;
        this._changed();
        this._ride(this.spec, true);
        return;
      default:
        return;
    }
    this.render();
  }

  /** Park fahren: registrieren, auswählen, los (nach dem Run zurück in den Builder) */
  _ride(spec, backToBuilder) {
    const def = toLine(spec);
    rememberSelected(spec);
    this.menu.selectLine(def.id, true);
    this.menu.returnTo = backToBuilder ? 'builder' : null;
    this.menu.startGame();
  }
}

export { lineById };
