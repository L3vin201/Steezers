// ==========================================================================
// builder-ui.js – Park Builder: Name → Stimmung → Hang → Bauen
//
// Bauen: Draufsicht der Piste (oben Start, unten Ziel) mit drei Spuren.
// Feature in der Palette wählen, auf die Piste klicken – Absprung, Rampe
// und Landung sind automatisch dabei. Rot = passt hier nicht (mit Grund),
// beim Absetzen rutscht es auf die nächste freie Stelle.
// Gewähltes Feature: ziehen, Pfeiltasten (↑↓ 5 m, ←→ Spur), Länge ±, Entf.
// ==========================================================================

import { MOODS, lineById } from './lines.js';
import {
  SHAPES, SHAPE_KEYS, CATALOG, GROUPS, laneX, footprint, fit, nearestFree, snap,
  toLine, newSpec, saveMyPark, loadMyParks, deleteMyPark, rememberSelected, centerOf,
} from './parkbuilder.js';
import { K } from './lines.js';
import { auth } from './auth.js';
import { drawRun, drawFeature } from './featuredraw.js';
import { audio } from './audio.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isKicker = (k) => k.startsWith('kicker');

export class BuilderView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.spec = null;
    this.step = 'start';
    this.group = 'Kickers';
    this.tool = null;          // Katalog-Schlüssel beim Platzieren
    this.sel = null;           // gewähltes Feature
    this.ghost = null;         // Vorschau beim Platzieren / Ziehen
    this.drag = null;
    this.msg = '';
    this._msgTimer = 0;
  }

  $(sel) { return this.el.querySelector(sel); }

  /** Beim Öffnen des Screens */
  refresh() {
    if (!this.spec || this.step === 'start') this._goStart();
    else this.render();
  }

  _goStart() {
    this.step = loadMyParks().length ? 'start' : 'name';
    if (this.step === 'name') this.spec = newSpec('');
    this.render();
  }

  // ------------------------------------------------------------------------
  // Darstellung je Schritt
  // ------------------------------------------------------------------------

  render() {
    const body = this.$('#pb-body');
    this.el.dataset.step = this.step;
    const steps = ['name', 'mood', 'shape', 'build'];
    const si = steps.indexOf(this.step);
    this.$('#pb-steps').innerHTML = steps.map((s, i) => `<span class="pb-step${i === si ? ' is-on' : ''}${i < si ? ' is-done' : ''}">${i + 1} ${['Name', 'Mood', 'Slope', 'Build'][i]}</span>`).join('');
    this.$('#pb-steps').hidden = si < 0;

    if (this.step === 'start') body.innerHTML = this._startHtml();
    else if (this.step === 'name') body.innerHTML = this._nameHtml();
    else if (this.step === 'mood') body.innerHTML = this._moodHtml();
    else if (this.step === 'shape') body.innerHTML = this._shapeHtml();
    else body.innerHTML = this._buildHtml();

    if (this.step === 'name') {
      const inp = this.$('#pb-name');
      inp.focus();
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.action('pb-name-next'); } });
    }
    if (this.step === 'build') this._setupCanvas();
  }

  _startHtml() {
    const parks = loadMyParks();
    return `
      <div class="pb-panel">
        <span class="acc__eyebrow mono">Park Builder</span>
        <h2 class="acc__title">Your parks</h2>
        <button class="menu__item card card--ride card--small" data-action="pb-new">
          <span class="card__title">New park</span><span class="card__meta mono">Name · mood · slope · build</span>
        </button>
        <ul class="pb-list">
          ${parks.map((p) => `
          <li class="pb-row">
            <span class="pb-row__dot" style="--a:${MOODS[p.mood].ui.a};--b:${MOODS[p.mood].ui.b}"></span>
            <span><b class="pb-row__name">${esc(p.name)}</b><span class="pb-row__meta mono">${SHAPES[p.shape].label} · ${MOODS[p.mood].label} · ${p.features.length} features</span></span>
            <span class="pb-row__btns">
              <button class="menu__item chip chip--small chip--ok" data-action="pb-edit" data-id="${esc(p.id)}">Edit</button>
              <button class="menu__item chip chip--small" data-action="pb-ride" data-id="${esc(p.id)}">Ride</button>
              <button class="menu__item chip chip--small" data-action="pb-delete" data-id="${esc(p.id)}">✕</button>
            </span>
          </li>`).join('')}
        </ul>
      </div>`;
  }

  _nameHtml() {
    return `
      <div class="pb-panel pb-panel--narrow">
        <span class="acc__eyebrow mono">Step 1 of 4</span>
        <h2 class="acc__title">Name your park</h2>
        <input class="pb-input" id="pb-name" maxlength="28" placeholder="e.g. Sunset Laps" value="${esc(this.spec.name)}" autocomplete="off" spellcheck="false">
        <p class="pb-msg mono" id="pb-msg">${esc(this.msg)}</p>
        <div class="pb-nav">
          <button class="menu__item chip" data-action="pb-cancel">Cancel</button>
          <button class="menu__item chip chip--ok" data-action="pb-name-next">Next</button>
        </div>
      </div>`;
  }

  _moodHtml() {
    return `
      <div class="pb-panel">
        <span class="acc__eyebrow mono">Step 2 of 4</span>
        <h2 class="acc__title">Pick the mood</h2>
        <div class="pb-cards">
          ${Object.entries(MOODS).map(([k, m]) => `
          <button class="menu__item pb-card${this.spec.mood === k ? ' is-on' : ''}" data-action="pb-mood" data-key="${k}"
            style="--a:${m.ui.a};--b:${m.ui.b};--c:${m.ui.c};--ink:${m.ui.ink}">
            <span class="pb-card__sky"><i></i></span><b>${m.label}</b>
          </button>`).join('')}
        </div>
        <div class="pb-nav">
          <button class="menu__item chip" data-action="pb-back">Back</button>
          <button class="menu__item chip chip--ok" data-action="pb-next">Next</button>
        </div>
      </div>`;
  }

  _shapeHtml() {
    const svg = (key) => {
      const s = SHAPES[key];
      const H = 120;
      const W = 70;
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const d = (i / 40) * s.length;
        pts.push([W / 2 + centerOf(s, d) * 0.55, (d / s.length) * H]);
      }
      const half = s.width * 0.55 / 2;
      const left = pts.map(([x, y]) => `${(x - half).toFixed(1)},${y.toFixed(1)}`).join(' ');
      const right = pts.slice().reverse().map(([x, y]) => `${(x + half).toFixed(1)},${y.toFixed(1)}`).join(' ');
      return `<svg viewBox="-20 -4 110 128" aria-hidden="true"><polygon points="${left} ${right}" /><polyline points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" /></svg>`;
    };
    return `
      <div class="pb-panel">
        <span class="acc__eyebrow mono">Step 3 of 4</span>
        <h2 class="acc__title">Choose the slope</h2>
        <div class="pb-cards pb-cards--shape">
          ${SHAPE_KEYS.map((k) => {
    const s = SHAPES[k];
    return `
          <button class="menu__item pb-card pb-card--shape${this.spec.shape === k ? ' is-on' : ''}" data-action="pb-shape" data-key="${k}">
            ${svg(k)}<b>${s.label}</b><span class="mono">${s.length} m · ${s.width} m wide · ${Math.round(Math.atan(s.slope) * 180 / Math.PI)}°</span><span class="pb-card__desc">${s.desc}</span>
          </button>`;
  }).join('')}
        </div>
        ${this.spec.features.length ? '<p class="pb-msg mono">Features that no longer fit on the new slope are removed.</p>' : ''}
        <div class="pb-nav">
          <button class="menu__item chip" data-action="pb-back">Back</button>
          <button class="menu__item chip chip--ok" data-action="pb-next">Start building</button>
        </div>
      </div>`;
  }

  _buildHtml() {
    const items = Object.entries(CATALOG).filter(([, c]) => c.group === this.group);
    const sel = this.sel;
    const c = sel ? CATALOG[sel.k] : null;
    const shape = SHAPES[this.spec.shape];
    return `
      <div class="pb-build">
        <aside class="pb-palette">
          <div class="pb-tabs">${GROUPS.map((g) => `<button class="menu__item pb-tab${g === this.group ? ' is-on' : ''}" data-action="pb-group" data-key="${g}">${g}</button>`).join('')}</div>
          <div class="pb-tools">
            ${items.map(([k, it]) => `<button class="menu__item pb-tool${this.tool === k ? ' is-on' : ''}" data-action="pb-tool" data-key="${k}">${this._icon(k)}<span>${it.label}</span></button>`).join('')}
          </div>
          <p class="pb-hint mono">${this.tool ? 'Click on the run to place it. Esc to stop.' : 'Pick a feature, then click on the run. Kickers, ramps and landings are built in.'}</p>
        </aside>
        <div class="pb-canvas-wrap" id="pb-wrap"><canvas id="pb-canvas"></canvas></div>
        <aside class="pb-side">
          <div class="pb-head">
            <b class="pb-head__name">${esc(this.spec.name)}</b>
            <span class="mono">${MOODS[this.spec.mood].label} · ${shape.label} · ${shape.length} m</span>
            <button class="menu__item chip chip--small" data-action="pb-setup">Change name / mood / slope</button>
          </div>
          <div class="pb-selected">
            ${sel ? `
              <b>${c.label}</b>
              <span class="mono">${['Left', 'Center', 'Right'][sel.lane + 1]} lane · at ${sel.d} m${isKicker(sel.k) ? '' : ` · ${sel.len} m long`}</span>
              <div class="pb-row__btns">
                <button class="menu__item chip chip--small" data-action="pb-lane" data-key="-1">Left lane</button>
                <button class="menu__item chip chip--small" data-action="pb-lane" data-key="1">Right lane</button>
                ${isKicker(sel.k) ? '' : `<button class="menu__item chip chip--small" data-action="pb-len" data-key="-2">Shorter</button><button class="menu__item chip chip--small" data-action="pb-len" data-key="2">Longer</button>`}
                <button class="menu__item chip chip--small" data-action="pb-remove">Delete</button>
              </div>
              <span class="pb-hint mono">Drag it, or use the arrow keys · Del</span>`
    : `<span class="pb-hint mono">${this.spec.features.length} features placed. Click one to move, resize or delete it.</span>`}
          </div>
          <p class="pb-msg mono" id="pb-msg">${esc(this.msg)}</p>
          <div class="pb-actions">
            <button class="menu__item card card--ride card--small" data-action="pb-test"${this.spec.features.length ? '' : ' disabled'}>
              <span class="card__title">Test ride</span><span class="card__meta mono">Drop in and try it</span>
            </button>
            <button class="menu__item chip chip--ok" data-action="pb-save">Save</button>
            <button class="menu__item chip" data-action="pb-publish">Share with community</button>
            <button class="menu__item chip" data-action="pb-done">Done</button>
          </div>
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
      this.spec.features.push(placed);
      this.sel = placed;
      audio.play('confirm');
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
      if (target) { it.d = target.d; it.lane = target.lane; audio.play('tick'); }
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
    if (e.key === 'Escape' && (this.tool || this.sel)) {
      this.tool = null; this.ghost = null; this.sel = null; this.render(); return true;
    }
    const s = this.sel;
    if (!s) return false;
    let next = null;
    if (e.key === 'ArrowUp') next = { ...s, d: s.d - 5 };
    else if (e.key === 'ArrowDown') next = { ...s, d: s.d + 5 };
    else if (e.key === 'ArrowLeft') next = { ...s, lane: Math.max(-1, s.lane - 1) };
    else if (e.key === 'ArrowRight') next = { ...s, lane: Math.min(1, s.lane + 1) };
    else if (e.key === 'Delete' || e.key === 'Backspace') { this.action('pb-remove'); return true; }
    else return false;
    const why = fit(this.spec, next, s);
    if (why) { this._say(why); audio.play('deny'); } else { Object.assign(s, next); audio.play('tick'); this.render(); }
    return true;
  }

  // ------------------------------------------------------------------------
  // Aktionen (data-action beginnt mit pb-)
  // ------------------------------------------------------------------------
  async action(action, el) {
    const key = el && el.dataset.key;
    const id = el && el.dataset.id;
    switch (action) {
      case 'pb-new':
        this.spec = newSpec('');
        this.step = 'name'; this.sel = null; this.tool = null; this._scroll = 0;
        break;
      case 'pb-edit':
        this.spec = loadMyParks().find((p) => p.id === id) || newSpec('');
        this.step = 'build'; this.sel = null; this.tool = null; this._scroll = 0;
        break;
      case 'pb-delete': {
        const park = loadMyParks().find((p) => p.id === id);
        const ok = await this.menu.confirm(`Delete "${park ? park.name : 'this park'}"?`, { sub: 'It is also removed from the community. This cannot be undone.' });
        if (!ok) return;
        deleteMyPark(id);
        if (auth.signedIn) auth.unpublishPark(id);
        break;
      }
      case 'pb-ride': {
        const spec = loadMyParks().find((p) => p.id === id);
        if (spec) this._ride(spec, false);
        return;
      }
      case 'pb-cancel':
        this.menu.back();
        return;
      case 'pb-name-next': {
        const name = (this.$('#pb-name').value || '').trim();
        if (name.length < 2) { this.msg = 'Give your park a name (at least 2 letters).'; break; }
        this.spec.name = name.slice(0, 28);
        this.msg = '';
        this.step = 'mood';
        break;
      }
      case 'pb-mood': this.spec.mood = key; break;
      case 'pb-shape': {
        this.spec.shape = key;
        // Features, die auf dem neuen Hang nicht mehr passen, fallen weg
        const keep = [];
        const tmp = { ...this.spec, features: keep };
        for (const f of this.spec.features) if (!fit(tmp, f)) keep.push(f);
        this.spec.features = keep;
        break;
      }
      case 'pb-next': this.step = this.step === 'mood' ? 'shape' : 'build'; break;
      case 'pb-back': this.step = this.step === 'shape' ? 'mood' : 'name'; break;
      case 'pb-setup': this.step = 'name'; this.tool = null; this.sel = null; break;
      case 'pb-group': this.group = key; this.tool = null; break;
      case 'pb-tool': this.tool = this.tool === key ? null : key; this.sel = null; break;
      case 'pb-lane': {
        const s = this.sel;
        if (!s) return;
        const next = { ...s, lane: Math.max(-1, Math.min(1, s.lane + Number(key))) };
        const why = fit(this.spec, next, s);
        if (why) { this._say(why); audio.play('deny'); return; }
        s.lane = next.lane;
        break;
      }
      case 'pb-len': {
        const s = this.sel;
        if (!s) return;
        const c = CATALOG[s.k];
        const next = { ...s, len: Math.max(c.min, Math.min(c.max, s.len + Number(key))) };
        const why = fit(this.spec, next, s);
        if (why) { this._say(why); audio.play('deny'); return; }
        s.len = next.len;
        break;
      }
      case 'pb-remove':
        if (this.sel) this.spec.features = this.spec.features.filter((f) => f !== this.sel);
        this.sel = null;
        break;
      case 'pb-save':
        saveMyPark(this.spec);
        toLine(this.spec);
        this._say('Saved.');
        return;
      case 'pb-publish': {
        saveMyPark(this.spec);
        if (!auth.signedIn) { this._say('Sign in (Account) to share your park with everyone.'); return; }
        if (this.spec.features.length < 3) { this._say('Place at least 3 features before sharing.'); return; }
        this._say('Sharing …');
        const r = await auth.publishPark(this.spec);
        this._say(r.ok ? 'Shared! Everyone can ride it under Community parks.' : r.error);
        return;
      }
      case 'pb-test':
        if (!this.spec.features.length) return;
        saveMyPark(this.spec);
        this._ride(this.spec, true);
        return;
      case 'pb-done':
        saveMyPark(this.spec);
        this.step = 'start';
        this.spec = null;
        this._goStart();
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
