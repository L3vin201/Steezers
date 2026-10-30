// ==========================================================================
// menu.js – Hauptmenü, Untermenüs, Pause, Ladebildschirm, Intro, Wipes
// Bedienung: Maus, Tastatur (Pfeile/Enter/Esc) und Gamepad.
// Es gibt immer genau einen aktiven Punkt = das fokussierte DOM-Element.
// Maus-Hover setzt den Fokus, damit Tastatur und Maus sich nie streiten.
// ==========================================================================

import { audio } from './audio.js';
import { input, BINDINGS } from './input.js';
import { settings, SETTINGS_SCHEMA } from './settings.js';
import { loadBest } from './tricks.js';
import { outfit, OUTFIT_OPTIONS, OUTFIT_KEYS } from './outfit.js';

const INTRO_MS = 1500;
const pad2 = (n) => String(n).padStart(2, '0');
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Beschriftung der Wipe-Fläche je Ziel
const WIPE_LABELS = {
  main: 'Home',
  settings: 'Settings',
  controls: 'Controls',
  pause: 'Paused',
  results: 'Results',
  locker: 'Locker',
};

// Ladebildschirm: Schritte und Tipps
const LOAD_STEPS = ['Grooming the slope …', 'Shaping the kickers …', 'Lining up box and rail …', 'Starting the lift …', 'Bib 001 ready'];
const TIPS = [
  'Hold A/D or W/S in the air to spin or flip. Let go and you stop clean.',
  'Too fast for the kicker? Tap S: skis sideways, speed out.',
  'Rails and boxes lock on by themselves. Keep your balance with A/D.',
  'Mixing up your tricks scores more than repeating the same one.',
  'A crash costs your whole combo. Sometimes clean beats big.',
  'Hold grabs longer for more style, but let go before you land.',
];
const LOAD_MS = 2400;

export class Menu {
  /**
   * @param {HTMLElement} root  #ui
   * @param {{ onStartGame?, onExitGame?, onResume?, onRestart?, touchState?: { on: boolean } }} opts
   */
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.wipeEl = document.querySelector('.wipe');
    this.loaderEl = document.querySelector('.loader');
    this.sceneEl = document.getElementById('scene');
    this.screens = {};
    for (const el of root.querySelectorAll('[data-screen]')) this.screens[el.dataset.screen] = el;

    this.stack = ['main'];
    this.busy = false;
    this.introRunning = false;
    this.inGame = false;
    this.silent = false;
    this.lastMainFocus = null;

    this._buildSettings();
    this._buildLocker();
    this._buildControls();
    this._buildBarcodes();
    this._bindPointer();
    this.updateRecord();
    input.onMenu((action) => this._onAction(action));
  }

  /** Rekord auf dem Lift-Ticket aktualisieren */
  updateRecord() {
    const el = this.root.querySelector('#record');
    if (el) el.textContent = loadBest().toLocaleString('en-US');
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
      else if (this.current === 'pause') this.resume();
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
      if (el && el.dataset.outfit) {
        outfit.cycle(el.dataset.outfit, action === 'right' ? 1 : -1);
        audio.play('tick');
      }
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

    if (el.dataset.outfit) {
      outfit.cycle(el.dataset.outfit, 1);
      audio.play('tick');
      return;
    }

    if (key) {
      const schema = SETTINGS_SCHEMA.find((s) => s.key === key);
      if (schema.type === 'toggle' || schema.type === 'choice') this._changeSetting(key, 1, true);
      return;
    }

    switch (action) {
      case 'drive':
        if (this.opts.touchState && this.opts.touchState.on) {
          this._deny(el);
          const note = this.screens.main.querySelector('.touch-note');
          note.classList.remove('is-flash');
          void note.offsetWidth; // Animation neu starten
          note.classList.add('is-flash');
          return;
        }
        this.startGame();
        break;
      case 'locked':
        this._deny(el);
        break;
      case 'home':
        this.openTab('main');
        break;
      case 'resume':
        this.resume();
        break;
      case 'restart':
      case 'again':
        this.resume(true);
        break;
      case 'main':
        this.exitGame();
        break;
      case 'settings':
      case 'controls':
      case 'locker':
        // Aus der unteren Leiste: Tab wechseln statt Screens zu stapeln
        if (el && el.classList.contains('dock__tab')) this.openTab(action);
        else this.open(action);
        break;
      case 'random':
        outfit.randomize();
        audio.play('confirm');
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

  /** Tab der unteren Leiste öffnen: Home, Locker oder Settings liegen direkt über dem Hauptmenü */
  async openTab(name) {
    if (this.busy || this.inGame || this.current === name || !this.screens[name]) return;
    if (this.current === 'main') this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._transition(WIPE_LABELS[name], () => {
      this.stack = name === 'main' ? ['main'] : ['main', name];
      this._show(name);
    });
  }

  /** Wipe → Ladebildschirm → Run starten */
  async startGame() {
    if (this.busy) return;
    this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._transition('Fahren', () => {
      if (document.activeElement) document.activeElement.blur();
      this.loaderEl.hidden = false;
    });
    this.busy = true;
    // Spiel schon hinter dem Ladebildschirm starten, damit alles bereit ist
    this.inGame = true;
    this.root.classList.add('is-playing');
    if (this.opts.onStartGame) this.opts.onStartGame();
    await this._runLoader();
    // Ladebildschirm nach oben wegziehen
    const anim = this.loaderEl.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(-101%)' }],
      { duration: 420, easing: 'cubic-bezier(.76,0,.24,1)', fill: 'forwards' },
    );
    audio.play('wipe');
    await anim.finished;
    this.loaderEl.hidden = true;
    anim.cancel();
    this.busy = false;
  }

  /** Fortschritt, Schritte und Feature-Liste animieren */
  _runLoader() {
    const fill = this.loaderEl.querySelector('#loader-fill');
    const pct = this.loaderEl.querySelector('#loader-pct');
    const step = this.loaderEl.querySelector('#loader-step');
    const items = [...this.loaderEl.querySelectorAll('.loader__list li')];
    this.loaderEl.querySelector('#loader-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    items.forEach((li) => li.classList.remove('is-done'));
    const duration = reducedMotion() ? 600 : LOAD_MS;
    return new Promise((resolve) => {
      const t0 = performance.now();
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / duration);
        // Nicht linear: ruckelt wie ein echter Ladebalken
        const shown = k < 1 ? Math.min(1, k + Math.sin(k * 9) * 0.03) : 1;
        fill.style.transform = `scaleX(${shown.toFixed(3)})`;
        pct.textContent = `${String(Math.round(shown * 100)).padStart(2, '0')} %`;
        step.textContent = LOAD_STEPS[Math.min(LOAD_STEPS.length - 1, Math.floor(k * LOAD_STEPS.length))];
        items.forEach((li, i) => li.classList.toggle('is-done', k > (i + 1) / (items.length + 1)));
        if (k < 1) requestAnimationFrame(tick);
        else setTimeout(resolve, 180);
      };
      requestAnimationFrame(tick);
    });
  }

  /** Pause öffnen (vom Spiel aufgerufen). stats: Werte für die Run-Karte */
  openPause(stats) {
    if (this.busy) return;
    this.inGame = false;
    this.root.classList.remove('is-playing');
    this.root.classList.add('is-paused');
    this.sceneEl.classList.add('is-paused');
    audio.ride(null);
    this._fillRunCard(stats);
    this.stack = ['pause'];
    this._show('pause');
    audio.play('back');
  }

  /** Ergebnis-Screen nach dem Ziel */
  openResults(r) {
    this.inGame = false;
    this.root.classList.remove('is-playing');
    this.root.classList.add('is-paused');
    this.sceneEl.classList.add('is-paused');
    audio.ride(null);
    const q = (id) => this.root.querySelector(`#${id}`);
    const n = (v) => Math.round(v).toLocaleString('en-US');
    const min = Math.floor(r.time / 60);
    q('res-time').textContent = `${min}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    q('res-score').textContent = n(r.score);
    q('res-badge').hidden = !r.newBest;
    q('res-tricks').textContent = String(r.trickCount);
    q('res-falls').textContent = String(r.falls);
    q('res-combo').textContent = `×${r.maxMult}`;
    q('res-best').textContent = n(r.best);
    q('res-besttrick').textContent = r.bestTrick || '—';
    q('res-count').textContent = String(r.tricks.length);
    q('res-total').textContent = n(r.score);
    const labels = { perfect: 'perfect', clean: 'clean', sketchy: 'sketchy' };
    q('res-list').innerHTML = r.tricks.length
      ? r.tricks.map((t) => {
        const cls = t.quality === 'fail' ? 'is-fail' : t.quality === 'bank' ? 'is-bank' : '';
        const tag = labels[t.quality] ? `<small>${labels[t.quality]}</small>` : '';
        const pts = t.points > 0 ? `+${n(t.points)}` : `−${n(-t.points)}`;
        return `<li class="${cls}"><span>${t.name}${tag}</span><b>${pts}</b></li>`;
      }).join('')
      : '<li><span>No tricks this run</span><b>0</b></li>';
    this.stack = ['results'];
    this._show('results');
  }

  _fillRunCard(s) {
    const set = (id, v) => { this.root.querySelector(`#${id}`).textContent = v; };
    const n = (v) => Math.round(v).toLocaleString('en-US');
    set('run-score', n(s.score));
    set('run-combo', s.combo ? `${n(s.combo)} ×${s.mult}` : '—');
    set('run-tricks', String(s.tricks));
    set('run-falls', String(s.falls));
    set('run-best', n(s.best));
    set('run-besttrick', s.bestTrick || '—');
  }

  /** Pause schliessen; restart = Run neu starten */
  resume(restart = false) {
    if (this.busy) return;
    this.screens.pause.hidden = true;
    for (const el of Object.values(this.screens)) el.hidden = true;
    this.root.classList.remove('is-paused');
    this.root.classList.add('is-playing');
    this.sceneEl.classList.remove('is-paused');
    this.inGame = true;
    if (document.activeElement) document.activeElement.blur();
    input.consume(); // dieselbe Esc-Taste soll die Pause nicht gleich wieder öffnen
    audio.play('confirm');
    if (restart && this.opts.onRestart) this.opts.onRestart();
    if (this.opts.onResume) this.opts.onResume();
  }

  /** Aus dem Spiel (bzw. der Pause) zurück ins Hauptmenü */
  async exitGame() {
    if (this.busy) return;
    audio.play('back');
    await this._transition(WIPE_LABELS.main, () => {
      if (this.opts.onExitGame) this.opts.onExitGame();
      this.inGame = false;
      this.root.classList.remove('is-playing', 'is-paused');
      this.sceneEl.classList.remove('is-paused');
      this.stack = ['main'];
      this.updateRecord();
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
    // Dock: aktiver Tab folgt dem Screen
    const tab = name === 'locker' || name === 'settings' ? name : 'home';
    for (const t of document.querySelectorAll('.dock__tab')) t.classList.toggle('is-current', t.dataset.action === tab);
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
      if (cell && row && row.dataset.outfit) {
        outfit.set(row.dataset.outfit, cell.dataset.value);
        audio.play('tick');
        return;
      }
      if (cell && row && row.dataset.key) {
        this._setSettingFromCell(row.dataset.key, cell.dataset.value);
        return;
      }
      const el = e.target.closest('.menu__item, .row, .dock__tab');
      if (el) this._activate(el);
    });
  }

  // ------------------------------------------------------------------------
  // Einstellungen
  // ------------------------------------------------------------------------

  // ------------------------------------------------------------------------
  // Locker – Ausrüstung
  // ------------------------------------------------------------------------

  _buildLocker() {
    const wrap = this.screens.locker.querySelector('#locker-rows');
    wrap.innerHTML = '';
    OUTFIT_KEYS.forEach((k, i) => {
      const row = document.createElement('div');
      row.className = 'row row--locker';
      row.tabIndex = 0;
      row.dataset.outfit = k;
      row.style.setProperty('--i', i);
      row.setAttribute('aria-label', OUTFIT_OPTIONS[k].label);
      row.innerHTML = `
        <span class="row__num">${pad2(i + 1)}</span>
        <span class="row__label">${OUTFIT_OPTIONS[k].label}<small class="row__sub mono"></small></span>
        <span class="row__ctrl"></span>
        <span class="row__value"></span>`;
      wrap.appendChild(row);
    });
    const extra = [
      { action: 'random', label: 'Randomize', num: pad2(OUTFIT_KEYS.length + 1), minor: true },
      { action: 'back', label: 'Back', num: '←' },
    ];
    extra.forEach((x, j) => {
      const btn = document.createElement('button');
      btn.className = `row row--action${x.minor ? ' row--minor' : ''}`;
      btn.dataset.action = x.action;
      btn.style.setProperty('--i', OUTFIT_KEYS.length + j);
      btn.innerHTML = `<span class="row__num">${x.num}</span><span class="row__label">${x.label}</span>`;
      wrap.appendChild(btn);
    });
    this._renderLocker();
    outfit.subscribe(() => this._renderLocker());
  }

  _renderLocker() {
    const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
    for (const row of this.screens.locker.querySelectorAll('.row[data-outfit]')) {
      const k = row.dataset.outfit;
      const opts = OUTFIT_OPTIONS[k].options;
      const cur = outfit.index(k);
      row.querySelector('.row__sub').textContent = opts[cur].name;
      row.querySelector('.row__value').textContent = `${pad2(cur + 1)}/${pad2(opts.length)}`;
      row.querySelector('.row__ctrl').innerHTML = `<span class="swatches">${opts.map((o, i) => {
        const cls = ['swatch'];
        if (i === cur) cls.push('is-on');
        if (o.type) cls.push(`swatch--${o.type}`);
        if (o.accent !== undefined) cls.push('swatch--split');
        if (o.color == null) cls.push('swatch--none');
        const accent = o.accent !== undefined ? `--accent:${hex(o.accent)};` : '';
        return `<span class="${cls.join(' ')}" data-value="${o.id}" title="${o.name}" style="${o.color == null ? '' : `background-color:${hex(o.color)};`}${accent}"></span>`;
      }).join('')}</span>`;
    }
  }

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
      { action: 'reset', label: 'Reset to default', num: pad2(SETTINGS_SCHEMA.length + 1), minor: true },
      { action: 'back', label: 'Back', num: '←' },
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
          <span class="choice__opt${v ? ' is-on' : ''}" data-value="true">On</span>
          <span class="choice__opt${!v ? ' is-on' : ''}" data-value="false">Off</span></span>`;
        val.textContent = v ? 'ON' : 'OFF';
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

    boards.innerHTML = board('Keyboard', 'Board A', 'keys', false, 0) + board('Controller', 'Board B', 'pad', true, 1);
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
