// ==========================================================================
// menu.js – Hauptmenü, Untermenüs, Intro, Wipe-Übergänge
// Bedienung: Maus, Tastatur (Pfeile/Enter/Esc) und Gamepad.
// Es gibt immer genau einen aktiven Punkt = das fokussierte DOM-Element.
// Maus-Hover setzt den Fokus, damit Tastatur und Maus sich nie streiten.
// ==========================================================================

import { audio } from './audio.js';
import { input, BINDINGS } from './input.js';
import { settings, SETTINGS_SCHEMA } from './settings.js';

const INTRO_MS = 1500;
const pad2 = (n) => String(n).padStart(2, '0');
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Beschriftung der Wipe-Fläche je Ziel
const WIPE_LABELS = {
  main: 'Hauptmenü',
  settings: 'Einstellungen',
  controls: 'Steuerung',
};

export class Menu {
  /**
   * @param {HTMLElement} root  #ui
   * @param {{ onStartGame?: () => void, onExitGame?: () => void, isTouch?: boolean }} opts
   */
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.wipeEl = document.querySelector('.wipe');
    this.screens = {};
    for (const el of root.querySelectorAll('[data-screen]')) this.screens[el.dataset.screen] = el;

    this.stack = ['main'];
    this.busy = false;
    this.introRunning = false;
    this.inGame = false;
    this.silent = false;
    this.lastMainFocus = null;

    this._buildSettings();
    this._buildControls();
    this._buildBarcodes();
    this._bindPointer();
    input.onMenu((action) => this._onAction(action));
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  // ------------------------------------------------------------------------
  // Intro
  // ------------------------------------------------------------------------

  startIntro() {
    this.root.classList.add('is-ready', 'is-intro');
    this.introRunning = true;
    this._introTimer = setTimeout(() => this._endIntro(), INTRO_MS);
    // Klick überspringt ebenfalls
    this._skipOnPointer = () => this.introRunning && this._endIntro();
    window.addEventListener('pointerdown', this._skipOnPointer, { once: true });
  }

  _endIntro() {
    if (!this.introRunning) return;
    this.introRunning = false;
    clearTimeout(this._introTimer);
    window.removeEventListener('pointerdown', this._skipOnPointer);
    this.root.classList.remove('is-intro');
    this._focusFirst('main');
  }

  // ------------------------------------------------------------------------
  // Fokus & Navigation
  // ------------------------------------------------------------------------

  _focusables(name = this.current) {
    const screen = this.screens[name];
    return [...screen.querySelectorAll('.menu__item, .row')];
  }

  _focus(el, silent = false) {
    if (!el) return;
    this.silent = silent;
    el.focus({ preventScroll: false });
    this.silent = false;
  }

  _focusFirst(name) {
    const items = this._focusables(name);
    const target = name === 'main' && this.lastMainFocus ? this.lastMainFocus : items[0];
    this._focus(target, true);
  }

  _onAction(action) {
    if (this.introRunning) {
      this._endIntro();
      return;
    }
    if (this.inGame || this.busy || action === 'any') return;

    if (action === 'back') {
      if (this.stack.length > 1) this.back();
      return;
    }

    const items = this._focusables();
    const idx = items.indexOf(document.activeElement);

    if (action === 'up' || action === 'down') {
      // Steuerung: Tafeln scrollen statt springen
      if (this.current === 'controls') {
        const boards = this.screens.controls.querySelector('.boards');
        boards.scrollBy({ top: action === 'down' ? 90 : -90, behavior: 'smooth' });
        if (idx < 0) this._focus(items[0]);
        return;
      }
      const dir = action === 'down' ? 1 : -1;
      const next = idx < 0 ? 0 : (idx + dir + items.length) % items.length;
      this._focus(items[next]);
      return;
    }

    if (action === 'left' || action === 'right') {
      const el = document.activeElement;
      if (el && el.dataset.key) this._changeSetting(el.dataset.key, action === 'right' ? 1 : -1);
      return;
    }

    if (action === 'confirm') {
      if (idx < 0) {
        this._focus(items[0]);
        return;
      }
      this._activate(items[idx]);
    }
  }

  _activate(el) {
    const action = el.dataset.action;
    const key = el.dataset.key;

    if (key) {
      const schema = SETTINGS_SCHEMA.find((s) => s.key === key);
      if (schema.type === 'toggle' || schema.type === 'choice') this._changeSetting(key, 1, true);
      return;
    }

    switch (action) {
      case 'drive':
        if (this.opts.isTouch) {
          this._deny(el);
          const note = this.screens.main.querySelector('.touch-note');
          note.classList.remove('is-flash');
          void note.offsetWidth; // Animation neu starten
          note.classList.add('is-flash');
          return;
        }
        this.startGame();
        break;
      case 'build':
      case 'community':
        this._deny(el);
        break;
      case 'settings':
      case 'controls':
        this.open(action);
        break;
      case 'reset':
        settings.reset();
        audio.play('confirm');
        break;
      case 'back':
        this.back();
        break;
      default:
        break;
    }
  }

  _deny(el) {
    audio.play('deny');
    el.classList.remove('is-denied');
    void el.offsetWidth;
    el.classList.add('is-denied');
    el.addEventListener('animationend', () => el.classList.remove('is-denied'), { once: true });
  }

  // ------------------------------------------------------------------------
  // Screens wechseln
  // ------------------------------------------------------------------------

  async open(name) {
    if (this.busy || !this.screens[name]) return;
    if (this.current === 'main') this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._transition(WIPE_LABELS[name], () => {
      this.stack.push(name);
      this._show(name);
    });
  }

  /** Menü per Wipe ausblenden und den Run starten */
  async startGame() {
    if (this.busy) return;
    this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._transition('Fahren', () => {
      this.inGame = true;
      this.root.classList.add('is-playing');
      if (document.activeElement) document.activeElement.blur();
      if (this.opts.onStartGame) this.opts.onStartGame();
    });
  }

  /** Aus dem Spiel zurück ins Hauptmenü */
  async exitGame() {
    if (this.busy || !this.inGame) return;
    audio.play('back');
    await this._transition(WIPE_LABELS.main, () => {
      if (this.opts.onExitGame) this.opts.onExitGame();
      this.inGame = false;
      this.root.classList.remove('is-playing');
      this.stack = ['main'];
      this._show('main');
    });
  }

  async back() {
    if (this.busy || this.stack.length < 2) return;
    audio.play('back');
    const target = this.stack[this.stack.length - 2];
    await this._transition(WIPE_LABELS[target], () => {
      this.stack.pop();
      this._show(target);
    });
  }

  _show(name) {
    for (const [key, el] of Object.entries(this.screens)) {
      el.hidden = key !== name;
    }
    const el = this.screens[name];
    if (name !== 'main') {
      el.classList.remove('is-entering');
      void el.offsetWidth;
      el.classList.add('is-entering');
      clearTimeout(this._enterTimer);
      this._enterTimer = setTimeout(() => el.classList.remove('is-entering'), 1000);
    }
    const boards = el.querySelector('.boards');
    if (boards) boards.scrollTop = 0;
    this._focusFirst(name);
  }

  /** Wipe: Fläche wischt rein, Screen wechselt, Fläche wischt raus */
  async _transition(label, swap) {
    this.busy = true;
    const w = this.wipeEl;

    if (reducedMotion() || !w.animate) {
      swap();
      this.busy = false;
      return;
    }

    w.querySelector('.wipe__label').textContent = label;
    w.style.visibility = 'visible';
    audio.play('wipe');

    const easing = 'cubic-bezier(.76,0,.24,1)';
    const inAnim = w.animate(
      [{ transform: 'translateX(-101%)' }, { transform: 'translateX(0)' }],
      { duration: 230, easing, fill: 'forwards' },
    );
    await inAnim.finished;
    swap();
    await new Promise((r) => setTimeout(r, 60));
    const outAnim = w.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(102%)' }],
      { duration: 260, easing, fill: 'forwards' },
    );
    await outAnim.finished;
    w.style.visibility = 'hidden';
    inAnim.cancel();
    outAnim.cancel();
    this.busy = false;
  }

  // ------------------------------------------------------------------------
  // Maus
  // ------------------------------------------------------------------------

  _bindPointer() {
    // Fokus-Sound für alle Wege (Maus, Tastatur, Gamepad)
    this.root.addEventListener('focusin', (e) => {
      if (e.target.matches('.menu__item, .row') && !this.silent) audio.play('hover');
    });

    this.root.addEventListener('pointerover', (e) => {
      if (this.busy || this.introRunning || this.inGame) return;
      const el = e.target.closest('.menu__item, .row');
      if (el && document.activeElement !== el) this._focus(el);
    });

    this.root.addEventListener('click', (e) => {
      // Tastatur-Klicks (detail === 0) laufen über input.js
      if (e.detail === 0 || this.busy || this.introRunning || this.inGame) return;

      const cell = e.target.closest('[data-value]');
      const row = e.target.closest('.row');
      if (cell && row && row.dataset.key) {
        this._setSettingFromCell(row.dataset.key, cell.dataset.value);
        return;
      }
      const el = e.target.closest('.menu__item, .row');
      if (el) this._activate(el);
    });
  }

  // ------------------------------------------------------------------------
  // Einstellungen
  // ------------------------------------------------------------------------

  _buildSettings() {
    const wrap = this.screens.settings.querySelector('#settings-rows');
    wrap.innerHTML = '';
    SETTINGS_SCHEMA.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.tabIndex = 0;
      row.dataset.key = s.key;
      row.style.setProperty('--i', i);
      row.setAttribute('role', s.type === 'range' ? 'slider' : 'group');
      row.setAttribute('aria-label', s.label);
      row.innerHTML = `
        <span class="row__num">${pad2(i + 1)}</span>
        <span class="row__label">${s.label}</span>
        <span class="row__ctrl"></span>
        <span class="row__value"></span>`;
      wrap.appendChild(row);
    });

    const extra = [
      { action: 'reset', label: 'Zurücksetzen', num: pad2(SETTINGS_SCHEMA.length + 1), minor: true },
      { action: 'back', label: 'Zurück', num: '←' },
    ];
    extra.forEach((x, j) => {
      const btn = document.createElement('button');
      btn.className = `row row--action${x.minor ? ' row--minor' : ''}`;
      btn.dataset.action = x.action;
      btn.style.setProperty('--i', SETTINGS_SCHEMA.length + j);
      btn.innerHTML = `<span class="row__num">${x.num}</span><span class="row__label">${x.label}</span>`;
      wrap.appendChild(btn);
    });

    this._renderSettings();
    settings.subscribe(() => this._renderSettings());
  }

  _renderSettings() {
    const rows = this.screens.settings.querySelectorAll('.row[data-key]');
    for (const row of rows) {
      const s = SETTINGS_SCHEMA.find((x) => x.key === row.dataset.key);
      const v = settings.get(s.key);
      const ctrl = row.querySelector('.row__ctrl');
      const val = row.querySelector('.row__value');

      if (s.type === 'range') {
        const on = Math.round(v * s.steps);
        let html = '<span class="gauge">';
        for (let i = 1; i <= s.steps; i++) {
          const cls = i <= on ? ` is-on${i === on ? ' is-last' : ''}` : '';
          html += `<span class="gauge__cell${cls}" data-value="${i / s.steps}"></span>`;
        }
        ctrl.innerHTML = `${html}</span>`;
        val.textContent = s.format(v);
        row.setAttribute('aria-valuenow', String(Math.round(v * 100)));
      } else if (s.type === 'choice') {
        ctrl.innerHTML = `<span class="choice">${s.options
          .map(([k, label]) => `<span class="choice__opt${k === v ? ' is-on' : ''}" data-value="${k}">${label}</span>`)
          .join('')}</span>`;
        val.textContent = pad2(s.options.findIndex(([k]) => k === v) + 1) + '/' + pad2(s.options.length);
      } else {
        ctrl.innerHTML = `<span class="choice">
          <span class="choice__opt${v ? ' is-on' : ''}" data-value="true">An</span>
          <span class="choice__opt${!v ? ' is-on' : ''}" data-value="false">Aus</span></span>`;
        val.textContent = v ? 'AN' : 'AUS';
      }
    }
  }

  /** dir: +1 / -1. wrap: bei Auswahl am Ende wieder vorne beginnen */
  _changeSetting(key, dir, wrap = false) {
    const s = SETTINGS_SCHEMA.find((x) => x.key === key);
    const v = settings.get(key);
    let next = v;
    if (s.type === 'range') {
      const step = Math.round(v * s.steps) + dir;
      next = Math.min(s.steps, Math.max(0, step)) / s.steps;
    } else if (s.type === 'choice') {
      const i = s.options.findIndex(([k]) => k === v);
      let j = i + dir;
      if (wrap) j = (j + s.options.length) % s.options.length;
      j = Math.min(s.options.length - 1, Math.max(0, j));
      next = s.options[j][0];
    } else {
      next = !v;
    }
    if (next !== v) {
      settings.set(key, next);
      audio.play('tick');
    } else {
      audio.play('deny');
    }
  }

  _setSettingFromCell(key, raw) {
    const s = SETTINGS_SCHEMA.find((x) => x.key === key);
    let value;
    if (s.type === 'range') {
      value = Number(raw);
      // Klick auf die einzige volle Zelle → auf 0
      if (Math.abs(value - settings.get(key)) < 1e-6 && value <= 1 / s.steps + 1e-6) value = 0;
    } else if (s.type === 'toggle') {
      value = raw === 'true';
    } else {
      value = raw;
    }
    if (value !== settings.get(key)) {
      settings.set(key, value);
      audio.play('tick');
    }
  }

  // ------------------------------------------------------------------------
  // Steuerung – Infotafeln aus input.js generieren
  // ------------------------------------------------------------------------

  _buildControls() {
    const boards = this.screens.controls.querySelector('#boards');
    const groups = [...new Set(BINDINGS.map((b) => b.group))];

    const keycaps = (list, padStyle) => list
      .map((k) => (k === '/' ? '<span class="key-sep">/</span>' : `<span class="key${padStyle ? ' key--pad' : ''}">${k}</span>`))
      .join('');

    const board = (title, tag, field, padStyle, i) => {
      let html = `<div class="board" style="--i:${i}">
        <div class="board__head"><span class="board__title">${title}</span><span class="mono">${tag}</span></div>`;
      groups.forEach((g, gi) => {
        html += `<div class="board__group mono"><span>${g}</span><span>${pad2(gi + 1)}</span></div>`;
        for (const b of BINDINGS.filter((x) => x.group === g)) {
          html += `<div class="bind mono"><span class="bind__action">${b.action}</span><span class="bind__keys">${keycaps(b[field], padStyle)}</span></div>`;
        }
      });
      return `${html}</div>`;
    };

    boards.innerHTML = board('Tastatur', 'Tafel A', 'keys', false, 0) + board('Controller', 'Tafel B', 'pad', true, 1);
  }

  // ------------------------------------------------------------------------
  // Fake-Barcode fürs Lift-Ticket (deterministisch aus dem Code)
  // ------------------------------------------------------------------------

  _buildBarcodes() {
    for (const el of document.querySelectorAll('[data-barcode]')) {
      const code = el.dataset.barcode;
      let seed = 0;
      for (const ch of code) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      let x = 0;
      let rects = '';
      // Start- und Endmuster wie bei echten Codes
      const bars = [1, 1, 1, 1];
      let width = 4;
      while (width < 150) {
        const bar = 1 + Math.floor(rand() * 3);
        const gap = 1 + Math.floor(rand() * 2);
        bars.push(bar, gap);
        width += bar + gap;
      }
      bars.push(1, 1, 1);
      bars.forEach((w, i) => {
        if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="40"/>`;
        x += w;
      });
      el.innerHTML = `<svg viewBox="0 0 ${x} 40" preserveAspectRatio="none" aria-hidden="true" fill="#111111">${rects}</svg>`;
    }
  }
}
