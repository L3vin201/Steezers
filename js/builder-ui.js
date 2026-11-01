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
  toLine, newSpec, saveMyPark, loadMyParks, deleteMyPark, rememberSelected,
} from './parkbuilder.js';
import { K } from './lines.js';
import { auth } from './auth.js';
import { audio } from './audio.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isKicker = (k) => k.startsWith('kicker');

/** Pistenmitte wie im Spiel (park.js: rawCenter), ohne Glättung */
function centerOf(shape, d) {
  let x = 0;
  for (const [amp, len, phase] of shape.curve) x += amp * (Math.sin((d / len) * Math.PI * 2 + phase) - Math.sin(phase));
  return x;
}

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
          <span class="card__title">New park</span><span class="card__meta mono">Name · mood · slope · build</span><span class="card__arrow" aria-hidden="true">+</span>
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
          <button class="menu__item chip chip--ok" data-action="pb-name-next">Next →</button>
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
          <button class="menu__item chip" data-action="pb-back">← Back</button>
          <button class="menu__item chip chip--ok" data-action="pb-next">Next →</button>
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
          <button class="menu__item chip" data-action="pb-back">← Back</button>
          <button class="menu__item chip chip--ok" data-action="pb-next">Start building →</button>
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
                <button class="menu__item chip chip--small" data-action="pb-lane" data-key="-1">← Lane</button>
                <button class="menu__item chip chip--small" data-action="pb-lane" data-key="1">Lane →</button>
                ${isKicker(sel.k) ? '' : `<button class="menu__item chip chip--small" data-action="pb-len" data-key="-2">Shorter</button><button class="menu__item chip chip--small" data-action="pb-len" data-key="2">Longer</button>`}
                <button class="menu__item chip chip--small" data-action="pb-remove">Delete</button>
              </div>
              <span class="pb-hint mono">Drag it, or use ↑↓ ←→ · Del</span>`
    : `<span class="pb-hint mono">${this.spec.features.length} features placed. Click one to move, resize or delete it.</span>`}
          </div>
          <p class="pb-msg mono" id="pb-msg">${esc(this.msg)}</p>
          <div class="pb-actions">
            <button class="menu__item card card--ride card--small" data-action="pb-test"${this.spec.features.length ? '' : ' disabled'}>
              <span class="card__title">Test ride</span><span class="card__meta mono">Drop in and try it</span><span class="card__arrow" aria-hidden="true">↗</span>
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
    this.sy = 1.6;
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
      if (w.d >= body0 && w.d <= body1 && Math.abs(w.x - lx) <= Math.max(4, (fp.x1 - fp.x0) / 2)) best = f;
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
    const H = this.H;
    ctx.clearRect(0, 0, this.W, H);
    // Gelände
    ctx.fillStyle = '#dfe4ea';
    ctx.fillRect(0, 0, this.W, H);
    // Piste
    const edge = (side) => {
      const pts = [];
      for (let d = 0; d <= shape.length + 20; d += 5) pts.push(this._toScreen(d, side * shape.width / 2));
      return pts;
    };
    const L = edge(-1);
    const R = edge(1).reverse();
    ctx.beginPath();
    [...L, ...R].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = mood.ui.a;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Spuren
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = 'rgba(30, 40, 60, .18)';
    ctx.lineWidth = 1;
    for (const lane of [-1, 0, 1]) {
      ctx.beginPath();
      for (let d = 0; d <= shape.length; d += 10) {
        const [x, y] = this._toScreen(d, laneX(this.spec.shape, lane));
        if (d) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Meter-Marken
    ctx.fillStyle = 'rgba(30,40,60,.45)';
    ctx.font = '10px monospace';
    for (let d = 100; d < shape.length; d += 100) {
      const [, y] = this._toScreen(d, 0);
      ctx.fillText(`${d} m`, 6, y + 3);
      ctx.fillRect(40, y, 10, 1);
    }
    // Start / Ziel
    const bar = (d, label) => {
      const [x0, y] = this._toScreen(d, -shape.width / 2);
      const [x1] = this._toScreen(d, shape.width / 2);
      ctx.fillStyle = mood.ui.ink;
      ctx.fillRect(x0, y - 3, x1 - x0, 6);
      ctx.fillStyle = mood.ui.ink;
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(label, x1 + 6, y + 4);
    };
    bar(4, 'START');
    bar(shape.length, 'FINISH');

    for (const f of this.spec.features) this._drawFeature(f, f === this.sel ? 'sel' : 'ok', f === (this.drag && this.drag.item));
    if (this.ghost) this._drawFeature(this.ghost.item, this.ghost.why ? 'bad' : 'ghost');
    if (this.ghost && this.ghost.why) {
      const [x, y] = this._toScreen(this.ghost.item.d, laneX(this.spec.shape, this.ghost.item.lane));
      ctx.font = 'bold 11px sans-serif';
      const w = ctx.measureText(this.ghost.why).width + 12;
      ctx.fillStyle = '#d6352b';
      ctx.fillRect(Math.min(this.W - w - 4, x + 18), y - 26, w, 18);
      ctx.fillStyle = '#fff';
      ctx.fillText(this.ghost.why, Math.min(this.W - w - 4, x + 18) + 6, y - 13);
    }
  }

  _drawFeature(f, state, dim = false) {
    const ctx = this.ctx;
    const fp = footprint(this.spec, f);
    const lx = laneX(this.spec.shape, f.lane);
    const col = state === 'bad' ? '#d6352b' : state === 'sel' ? '#ff5a1f' : state === 'ghost' ? '#2b8a4b' : '#2b5fd9';
    ctx.globalAlpha = dim ? 0.3 : 1;
    // Freiraum (Anlauf, Landung) als zarte Fläche
    const poly = (d0, d1, x0, x1) => {
      const a = this._toScreen(d0, x0); const b = this._toScreen(d0, x1);
      const c = this._toScreen(d1, x1); const e = this._toScreen(d1, x0);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.lineTo(...e); ctx.closePath();
    };
    poly(fp.d0, fp.d1, fp.x0 - lx + lx, fp.x1);
    ctx.fillStyle = state === 'bad' ? 'rgba(214,53,43,.12)' : state === 'sel' ? 'rgba(255,90,31,.10)' : 'rgba(43,95,217,.06)';
    ctx.fill();
    ctx.strokeStyle = state === 'bad' ? 'rgba(214,53,43,.6)' : 'rgba(43,95,217,.18)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);

    if (isKicker(f.k)) {
      const s = K[f.k.split('-')[1]];
      const gap = Math.round((s.height * 1.45 + 2) * 2) / 2;
      const w2 = s.width / 2;
      // Rampe
      poly(f.d - s.length, f.d, lx - w2, lx + w2);
      ctx.fillStyle = col; ctx.fill();
      // Tisch
      poly(f.d, f.d + gap, lx - w2, lx + w2);
      ctx.fillStyle = state === 'bad' ? 'rgba(214,53,43,.35)' : 'rgba(43,95,217,.28)'; ctx.fill();
      // Landung
      poly(f.d + gap, f.d + gap + s.landing * 0.6, lx - w2 - 1, lx + w2 + 1);
      ctx.fillStyle = state === 'bad' ? 'rgba(214,53,43,.18)' : 'rgba(43,95,217,.14)'; ctx.fill();
      // Kante
      const [ax, ay] = this._toScreen(f.d, lx - w2);
      const [bx] = this._toScreen(f.d, lx + w2);
      ctx.fillStyle = '#111'; ctx.fillRect(ax, ay - 1.5, bx - ax, 3);
    } else {
      const c = CATALOG[f.k].make(f.d, lx, f.len);
      if (c.launch || true) {
        const ramp = c.launch ? c.launch.len : 3.6;
        const gap = c.launch ? c.launch.gap : 2.4;
        poly(f.d - gap - ramp, f.d - gap, lx - 1.6, lx + 1.6);
        ctx.fillStyle = state === 'bad' ? 'rgba(214,53,43,.4)' : 'rgba(43,95,217,.35)'; ctx.fill();
      }
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const d = f.d + (f.len * i) / 12;
        const bend = c.bend ? c.bend * Math.sin(Math.PI * (i / 12)) : 0;
        const [x, y] = this._toScreen(d, lx + bend);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineCap = 'round';
      ctx.lineWidth = f.k.startsWith('tube') ? 9 : f.k.startsWith('box') ? 7 : 4;
      ctx.stroke();
    }
    // Name
    const [tx, ty] = this._toScreen(isKicker(f.k) ? f.d - 2 : f.d + f.len / 2, fp.x1);
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = state === 'bad' ? '#d6352b' : '#1b2233';
    ctx.fillText(CATALOG[f.k].label, tx + 4, ty + 4);
    ctx.globalAlpha = 1;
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
      case 'pb-delete':
        deleteMyPark(id);
        if (auth.signedIn) auth.unpublishPark(id);
        break;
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
