// ==========================================================================
// menu.js – Hauptmenü, Untermenüs, Pause, Ladebildschirm, Intro, Wipes
// Bedienung: Maus, Tastatur (Pfeile/Enter/Esc) und Gamepad.
// Es gibt immer genau einen aktiven Punkt = das fokussierte DOM-Element.
// Maus-Hover setzt den Fokus, damit Tastatur und Maus sich nie streiten.
// ==========================================================================

import { renderNews, newsAction } from './news.js';
import { renderShop, shopAction, shopBuy } from './shop.js';
import { renderBoards, boardsAction } from './boards-ui.js';
import { renderReplays } from './replays-ui.js';
import { parkPhoto } from './parkphoto.js';
import { parkPicker } from './park-picker.js';
import { PauseMenu } from './pause-menu.js';
import { lodge } from './lodge.js';
import { audio } from './audio.js';
import { input, BINDINGS, KEY_ACTIONS, keyLabel } from './input.js';
import { settings, SETTINGS_SCHEMA, SETTINGS_CATS } from './settings.js';
import { loadBest, SCORE_SCALE } from './tricks.js';
import { outfit, OUTFIT_OPTIONS, OUTFIT_KEYS } from './outfit.js';
import { LINES, MOODS, lineById, loadLineId, saveLineId } from './lines.js';
import { auth, USERNAME_RE } from './auth.js';
import { BuilderView } from './builder-ui.js';
import { ParksView } from './parks-ui.js';
import { FriendsView } from './friends-ui.js';
import { initSideMenu } from './side-menu.js';
import { PartyView } from './party-ui.js';
import { CrewBar } from './crew-ui.js';
import { setPortrait, clearPortrait, partPreview } from './portrait.js';
import './scrollfade.js';
import { party, publicRide } from './party.js';
import { MULTIPLAYER_URL } from './config.js';
import { stats, favouritePark } from './stats.js';
import { renderAdmin, adminAction } from './admin.js';
import { levelInfo, runXp, fmtXp, xpAtLevel } from './xp.js';

const INTRO_MS = 1500;
const pad2 = (n) => String(n).padStart(2, '0');

// Locker: Teile und ihre Abschnitte [Outfit-Schlüssel, Titel, Bildausschnitt]
const LOCKER_PARTS = {
  helmet: { label: 'Helmet', frame: 'helmet', sections: [['headwear', 'Color', 'helmet']] },
  goggles: { label: 'Goggles', frame: 'goggles', sections: [['goggles', 'Lens', 'goggles']] },
  skin: { label: 'Face', frame: 'skin', sections: [['skin', 'Skin tone', 'skin']] },
  gaiter: { label: 'Gaiter', frame: 'gaiter', sections: [['gaiter', 'Color', 'gaiter'], ['skin', 'Skin tone', 'gaiter']] },
  jacket: { label: 'Jacket', frame: 'jacket', sections: [['jacket', 'Color', 'jacket'], ['jacketPrint', 'Style', 'jacketPrint']] },
  gloves: { label: 'Gloves', frame: 'gloves', sections: [['gloves', 'Color', 'gloves']] },
  pants: { label: 'Pants', frame: 'pants', sections: [['pants', 'Color', 'pants'], ['pantsPrint', 'Style', 'pants']] },
  boots: { label: 'Boots', frame: 'boots', sections: [['boots', 'Color', 'boots']] },
  // Gear (Wunsch des Besitzers: ein Fenster): Ski oder Snowboard, Stand, Farbe/Muster
  skis: { label: 'Gear', frame: 'skis', sections: [['gear', 'Ski or snowboard', 'skis'], ['stance', 'Snowboard stance', 'skis'], ['skis', 'Color & pattern', 'skis']] },
  poles: { label: 'Poles', frame: 'poles', sections: [['poles', 'Poles', 'poles']] },
};
// Locker-Tabs (Wunsch des Besitzers): wenige Karten pro Tab, Farben direkt darunter
const LOCKER_TABS = [
  { id: 'head', label: 'Head', parts: ['helmet', 'goggles', 'gaiter'] },
  { id: 'body', label: 'Body', parts: ['jacket', 'gloves', 'pants'] },
  { id: 'gear', label: 'Gear', parts: ['skis', 'boots', 'poles'] },
];
// Outfit-Presets: 3 Plätze, im Browser und (eingeloggt) im Konto (auth.savePresets)
const PRESET_KEY = 'steezers.outfitPresets.v1';
function loadPresets() {
  try { const a = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (err) { return []; }
}
function savePresets(a) {
  try { localStorage.setItem(PRESET_KEY, JSON.stringify(a.slice(0, 3))); } catch (err) { /* privat / voll */ }
  auth.savePresets(a);
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Beschriftung der Wipe-Fläche je Ziel
const WIPE_LABELS = {
  main: 'Home',
  settings: 'Settings',
  controls: 'Controls',
  pause: 'Paused',
  results: 'Results',
  locker: 'Locker',
  parks: 'Parks',
  account: 'Account',
  friends: 'Friends',
  builder: 'Park Builder',
  community: 'Community',
  party: 'Party',
};

// Ladebildschirm: Schritte und Tipps
const TIPS = [
  'Hold A/D or W/S in the air to spin or flip. Let go and you stop clean.',
  'Too fast for the kicker? Tap S: skis sideways, speed out.',
  'Rails and boxes lock on by themselves. Keep your balance with A/D.',
  'Mixing up your tricks scores more than repeating the same one.',
  'A crash costs your whole combo. Sometimes clean beats big.',
  'Hold grabs longer for more style, but let go before you land.',
];
// Tipps für Handy/Tablet (ohne Tastatur)
const TOUCH_TIPS = [
  'Push the stick left or right in the air to spin, up or down to flip. Let go and you stop clean.',
  'Too fast for the kicker? Pull the stick back to brake.',
  'Rails and boxes lock on by themselves. Tap Pop to hop and stay on the rail.',
  'Mixing up your tricks scores more than repeating the same one.',
  'A crash costs your whole combo. Sometimes clean beats big.',
  'Hold a grab button longer for more style, but let go before you land.',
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
    this.friendsView = new FriendsView(this.screens.profile, this);
    this.pauseMenu = new PauseMenu(this.screens.pause, this.friendsView);
    this.builderView = new BuilderView(this.screens.builder, this);
    this.parksView = new ParksView(this.screens.parks, this);
    this.partyView = new PartyView(this.screens.party, this);
    this.crewBar = new CrewBar(this);
    // ein anderes Popup geht auf (Lodge, Friends, Menü, Musik) → Account-Popup zu
    window.addEventListener('steezers:popup', (e) => {
      if (e.detail !== 'account' && this.screens.account && !this.screens.account.hidden && this.screens.account.classList.contains('is-pop')) this.closeAccount();
    });
    this.sideMenu = initSideMenu(root);
    const muteButtons = root.querySelectorAll('[data-action="quick-mute"]');
    const fullscreenButtons = root.querySelectorAll('[data-action="quick-fullscreen"]');
    const syncMute = () => {
      const muted = settings.get('muted');
      for (const button of muteButtons) {
        button.classList.toggle('is-on', muted);
        button.querySelector('span').textContent = muted ? 'Unmute audio' : 'Mute audio';
      }
    };
    const syncFullscreen = () => {
      const fullscreen = Boolean(document.fullscreenElement);
      for (const button of fullscreenButtons) {
        button.hidden = !document.fullscreenEnabled;
        button.classList.toggle('is-on', fullscreen);
        button.querySelector('span').textContent = fullscreen ? 'Exit fullscreen' : 'Fullscreen';
      }
    };
    settings.subscribe(syncMute);
    document.addEventListener('fullscreenchange', syncFullscreen);
    syncMute();
    syncFullscreen();
    this.returnTo = null;          // nach dem Run zurück in den Builder (Test ride)
    this.partyRide = false;        // Run gestartet über "Ride" in der Party-Lobby
    this.rideMode = 'solo';
    // Builder: Pfeiltasten / Entf / Esc bewegen das gewählte Feature (vor der Menü-Navigation)
    window.addEventListener('keydown', (e) => {
      if (this.current === 'builder' && !this.busy && !this.inGame && this.builderView.key(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    // Shop: im Set mit ← / → durch die Teile blättern
    window.addEventListener('keydown', (e) => {
      if (this.current !== 'shop' || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const sz = this.root.querySelector('#sz-root');
      const step = sz && sz.querySelector('.sz-detail:not([hidden]) .sz-step:not([hidden])');
      if (!step) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      audio.play('tick');
      shopAction('shop-step', { dataset: { dir: e.key === 'ArrowLeft' ? '-1' : '1' } }, sz);
    }, true);
    // Steez eines Runs vom Server: im Ergebnis-Screen zeigen
    window.addEventListener('steezers:steez', (e) => {
      this._steezLast = { ...e.detail, at: Date.now() };
      if (this.current === 'results') this._steezShow(this._steezLast);
    });
    // XP eines Runs vom Server: im Ergebnis-Screen zeigen (falls offen)
    window.addEventListener('steezers:xp', (e) => {
      this._xpLast = { ...e.detail, at: Date.now() };
      if (e.detail.finished && this.current === 'results' && !e.detail.guest) this._xpAnimate(e.detail);
    });

    this.stack = ['main'];
    this.busy = false;
    this.introRunning = false;
    this.inGame = false;
    this.silent = false;
    this.lastMainFocus = null;
    this.lineId = loadLineId();     // gewählte Line
    this.sceneLineId = this.lineId; // Line, die gerade in der 3D-Szene steht

    this._renderLine();
    this._buildSettings();
    this._buildLocker();
    this._buildControls();
    input.onKeys((keys, fromAccount) => { if (fromAccount) this._buildControls(); });
    this._buildBarcodes();
    this._bindAccount();
    this._bindPointer();
    input.onMenu((action) => this._onAction(action));
  }

  // ------------------------------------------------------------------------
  // Parks: Auswahl, Karte, Stimmungsfarben
  // ------------------------------------------------------------------------

  /** Line wählen (Karte) – die 3D-Szene wechselt erst beim Verlassen der Karte */
  selectLine(id, force = false) {
    if (id === this.lineId && !force) return;
    this.lineId = id;
    saveLineId(id);
    audio.play('tick');
    this._renderLine();
    window.dispatchEvent(new CustomEvent('steezers:line'));
  }

  /** Alle Stellen, die die gewählte Line zeigen */
  _renderLine() {
    const line = lineById(this.lineId);
    const mood = MOODS[line.mood];
    // Stimmungsfarben für Menüs und Ladebildschirm
    const st = document.documentElement.style;
    st.setProperty('--mood-a', mood.ui.a);
    st.setProperty('--mood-b', mood.ui.b);
    st.setProperty('--mood-c', mood.ui.c);
    st.setProperty('--mood-ink', mood.ui.ink);
    for (const el of this.root.querySelectorAll('.js-line-name')) el.textContent = line.name;
  }

  /** Beim Verlassen der Karte: 3D-Szene auf die gewählte Line umbauen (hinter dem Wipe) */
  _syncScene() {
    if (this.sceneLineId === this.lineId) return;
    this.sceneLineId = this.lineId;
    if (this.opts.onSelectLine) this.opts.onSelectLine(this.lineId);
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
    let screen = this.screens[name];
    // Park-Seite: Detailansicht/Rangliste offen → nur darin navigieren
    if (name === 'parks' && this.parksView && this.parksView.popupOpen) screen = screen.querySelector(this.parksView.board ? '#pk-board' : '#pk-detail');
    // Freundesliste offen: Tastatur/Gamepad bleiben in der Liste
    if (this.friendsView?.isOpen && !this.friendsView.embedded) screen = this.root.querySelector('#crew-panel');
    // Popup offen: Tastatur/Gamepad bleiben im Popup
    if (name === 'party' && this.partyView && this.partyView.pickerOpen) screen = screen.querySelector('#pt-picker');
    if (!this.sideMenu.panel.hidden) screen = this.sideMenu.panel;
    // Nur sichtbare Elemente (Account-Seite blendet Teile aus)
    return [...screen.querySelectorAll('.menu__item, .row, .pin, .field__input, .lk-card, .lk-random, .lk-back, .lk-opt, .lk__redeem-input')].filter((el) => el.offsetParent !== null || el.closest('.dock'));
  }

  _focus(el, silent = false) {
    if (!el) return;
    this.silent = silent;
    el.focus({ preventScroll: false });
    this.silent = false;
  }

  _focusFirst(name) {
    const items = this._focusables(name);
    let target = items[0];
    if (name === 'main') target = this.lastMainFocus || this.screens.main.querySelector('.hm-drop');
    if (name === 'pause') target = this.screens.pause.querySelector('[data-action="resume"]');
    if (name === 'parks') {
      const sc = this.screens.parks;
      target = sc.querySelector('.pkc.is-on .pkc__open') || sc.querySelector('.pkc__open') || target;
    }
    this._focus(target, true);
  }

  _onAction(action) {
    if (this.replaying) return;
    if (this.introRunning) {
      this._endIntro();
      return;
    }
    if (this.inGame || this.busy || action === 'any') return;
    if (parkPicker.isOpen) {
      parkPicker.navigate(action);
      return;
    }

    if (action === 'back') {
      if (!this.sideMenu.panel.hidden) { this.sideMenu.close(true); return; }
      if (this._modesOpen()) { audio.play('back'); this._modePop(false); return; }
      if (this.friendsView.isOpen && !this.friendsView.embedded) { audio.play('back'); this.friendsView.close(true); return; }
      // Park-Seite: Detailansicht / Rangliste offen → nur das Popup schliessen
      if (this.current === 'parks' && this.parksView.popupOpen) { this.parksView.closePopup(); return; }
      // Park-Auswahl der Party offen: nur das Popup schliessen
      if (this.current === 'party' && this.partyView.pickerOpen) { this.partyView.closePicker(); return; }
      // Locker: offenes Teil schliessen, zurück zur Übersicht
      if (this.current === 'locker' && this._lkEdit) { audio.play('back'); this._lockerClose(); return; }
      if (this.current === 'shop') {
        const sz = this.root.querySelector('#sz-root');
        const d = sz && sz.querySelector('.sz-detail');
        if (d && !d.hidden) { audio.play('back'); shopAction('shop-close', null, sz); return; }
      }
      if (this.stack.length > 1) this.back();
      else if (this.current === 'pause') this.resume();
      else if (this.current === 'main') this.sideMenu.open();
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
      if (this.current === 'pause' && this.pauseMenu.tabs.includes(el)) {
        const tabs = this.pauseMenu.tabs;
        const step = action === 'right' ? 1 : -1;
        this._focus(tabs[(tabs.indexOf(el) + step + tabs.length) % tabs.length]);
        return;
      }
      if (el && el.dataset.key) this._changeSetting(el.dataset.key, action === 'right' ? 1 : -1);
      // Locker: ←/→ ändert nichts mehr (Teil öffnen und Kachel wählen)
      if (el && el.dataset.outfit && !el.matches('.lk-card, .lk-opt')) {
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

    if (action === 'quick-close') { this.sideMenu.close(true); return; }
    if (action === 'quick-mute') { settings.set('muted', !settings.get('muted')); return; }
    if (action === 'quick-fullscreen') { this._toggleFullscreen(); return; }
    if (this.sideMenu.panel.contains(el)) this.sideMenu.close(true);

    // Admin-Panel (Pause, nur Besitzer): teleportieren
    if (action && action.startsWith('adm-')) {
      audio.play('confirm');
      adminAction(action, el, this, window.steezers && window.steezers.game);
      return;
    }

    // Park-Seite
    if (action && action.startsWith('pk-')) {
      audio.play('tick');
      this.parksView.action(action, el);
      return;
    }

    // News-Seite: Tabs
    if (action && action.startsWith('nw-')) {
      audio.play('tick');
      newsAction(action, el);
      return;
    }

    // Party-Seite
    if (action && action.startsWith('pt-')) {
      audio.play('tick');
      this.partyView.action(action, el);
      return;
    }

    // Park Builder hat eigene Aktionen
    if (action && action.startsWith('pb-')) {
      audio.play('tick');
      this.builderView.action(action, el);
      return;
    }

    // Crew-Karte auf Home
    if (action && action.startsWith('cr-')) {
      audio.play('tick');
      this.crewBar.action(action, el);
      return;
    }

    // Freunde-Seite hat eigene Aktionen
    if (action && action.startsWith('fr-')) {
      audio.play('tick');
      this.friendsView.action(action, el);
      return;
    }

    // Park-Schild: Enter fährt los
    if (el.dataset.line) {
      this.selectLine(el.dataset.line);
      this.startGame();
      return;
    }

    // Locker: Teil öffnen / Option wählen / zurück
    if (el.classList.contains('lk-card')) {
      audio.play('confirm');
      this._lockerOpen(el.dataset.part);
      return;
    }
    if (el.classList.contains('lk-opt')) {
      if (el.dataset.fixed) { audio.play('tick'); return; }
      outfit.set(el.dataset.key, el.dataset.value);
      audio.play('tick');
      return;
    }
    if (action === 'lk-grp') {
      if (this._lkGroup === el.dataset.key) return;
      this._lkGroup = el.dataset.key;
      audio.play('tick');
      this._lockerOpen(el.dataset.key === 'gear' ? 'skis' : 'jacket');
      return;
    }
    if (action === 'lk-tab') {
      const t = LOCKER_TABS.find((x) => x.id === el.dataset.key);
      if (!t) return;
      this._lkTab = t.id;
      const first = t.parts.find((pt) => { const c = this.screens.locker.querySelector(`.lk-card[data-part="${pt}"]`); return c && !c.hidden; }) || t.parts[0];
      audio.play('tick');
      this._lockerOpen(first);
      return;
    }
    if (action === 'lk-preset' || action === 'lk-preset-save') {
      const P = loadPresets();
      if (action === 'lk-preset') this._lkSlot = +el.dataset.slot;
      const i = this._lkSlot;
      if (action === 'lk-preset-save' || !P[i]) {
        P[i] = { ...outfit.ids };
        savePresets(P);
        audio.play('confirm');
        this._renderLocker();
        const sv = this.screens.locker.querySelector('#lk-saved');
        if (sv) { sv.textContent = `Saved to ${i + 1}`; setTimeout(() => { sv.textContent = 'Saved'; }, 1600); }
      } else {
        outfit.replace(P[i]);
        audio.play('confirm');
        this._renderLocker();
      }
      return;
    }
    if (action === 'lk-cut') {
      outfit.set(el.dataset.key, el.dataset.value);
      audio.play('tick');
      return;
    }
    if (action === 'lk-redeem') {
      audio.play('tick');
      if (this.needLogin()) return;
      this._lockerRedeemToggle();
      return;
    }
    if (el.classList.contains('lk-back')) {
      audio.play('back');
      this._lockerClose();
      return;
    }
    if (el.dataset.outfit) {
      outfit.cycle(el.dataset.outfit, 1);
      audio.play('tick');
      return;
    }
    if (action === 'random' && el.classList.contains('lk-random')) {
      outfit.randomize();
      audio.play('confirm');
      return;
    }

    if (key) {
      const schema = SETTINGS_SCHEMA.find((s) => s.key === key);
      if (schema.type === 'toggle' || schema.type === 'choice') this._changeSetting(key, 1, true);
      return;
    }

    switch (action) {
      case 'drive':
        parkPicker.open(el);
        break;
      case 'ride-mode':
        // Popup zuerst zu, damit eine Anmelde-/Offline-Meldung sichtbar ist
        this._modePop(false);
        this._selectRideMode(el.dataset.mode);
        break;
      case 'mode-pop':
        this._modePop(true);
        break;
      case 'mode-close':
        this._modePop(false);
        break;
      case 'mode-crew':
        // Crew = Freunde einladen (Freundesliste, «+ Crew»)
        this._modePop(false);
        this.friendsView.action('fr-toggle', this.root.querySelector('#crew-btn'));
        break;
      case 'mode-park':
        this._modePop(false);
        parkPicker.open(this.root.querySelector('.hm-drop'));
        break;
      case 'noop':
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
      case 'pause-page':
        this.pauseMenu.toggle(el.dataset.page);
        break;
      case 'pause-park':
        this.pauseMenu.pick(el.dataset.park);
        audio.play('tick');
        break;
      case 'pause-zoom':
        this.pauseMenu.zoomBy(Number(el.dataset.step));
        break;
      case 'pause-lodge':
        lodge.toggle();
        break;
      case 'pause-weekly':
        this.open('boards', { weeklyPark: this.pauseMenu.weeklyPark.id });
        break;
      case 'change-park':
        this._changeRunPark();
        break;
      case 'replay':
        this.openReplay();
        break;
      case 'restart':
      case 'again':
        // Ergebnis «Ride again»: mit dem Lift hoch (main.js onRestart), sonst neu am Start
        this.resume(true);
        break;
      case 'main':
        this.exitGame();
        break;
      case 'acc-mode':
        this._setAccMode(el.dataset.mode);
        break;
      case 'acc-submit':
        this.screens.account.querySelector('#acc-form').requestSubmit();
        break;
      case 'acc-signout':
        audio.play('back');
        auth.signOut();
        break;
      case 'acc-delete':
        // dreimal bestätigen (Wunsch des Besitzers): nichts aus Versehen löschen
        (async () => {
          const steps = [
            ['Delete your account?', 'Your profile, stats, friends, parks and unlocked gear are deleted for good.'],
            ['Are you sure?', 'Your Steez, levels and everything you bought will be gone. This cannot be undone.'],
            ['Last chance', 'Press Delete one more time to delete your account forever.'],
          ];
          for (const [t, sub] of steps) {
            if (!(await this.confirm(t, { sub, ok: 'Delete', no: 'Keep my account' }))) return false;
          }
          return true;
        })().then(async (yes) => {
          if (!yes) return;
          const ok = await auth.deleteAccount();
          if (!ok) this.confirm('Could not delete right now', { sub: 'Please try again in a moment.', ok: 'OK' });
        });
        break;
      case 'builder':
        // Parks bauen nur mit Konto (Parks gehören dir und lassen sich teilen)
        if (this.needLogin()) break;
        this.open('builder');
        break;
      case 'community':
        this.openParks({ tab: 'community' });
        break;
      case 'parks':
        this.openParks();
        break;
      case 'shop-cat':
      case 'shop-view':
      case 'shop-step':
      case 'shop-item':
      case 'shop-set':
      case 'shop-close':
        audio.play(action === 'shop-close' ? 'back' : action === 'shop-cat' ? 'tick' : 'confirm');
        shopAction(action, el, this.root.querySelector('#sz-root'));
        break;
      case 'shop-signin':
        this.openTab('account');
        break;
      case 'shop-buy':
        shopBuy(this.root.querySelector('#sz-root'), this, audio);
        break;
      case 'lb-tab':
      case 'lb-park':
      case 'lb-period':
        audio.play('tick');
        boardsAction(action, el, this.root.querySelector('#lb-root'));
        break;
      case 'acc-close':
        this.closeAccount();
        break;
      case 'account':
        // Kreis oben rechts: auf/zu
        if (this.screens.account && !this.screens.account.hidden) this.closeAccount(); else this.openAccount();
        break;
      case 'rp-watch':
        if (el && el.dataset.id) window.dispatchEvent(new CustomEvent('steezers:watch', { detail: el.dataset.id }));
        break;
      case 'rp-ride':
        // Replays: Park starten, der Ghost fährt mit
        if (el && el.dataset.id) { this.selectLine(el.dataset.id, true); this.startGame(); }
        break;
      case 'boards':
      case 'replays':
      case 'shop':
      case 'news':
      case 'party':
      case 'settings':
      case 'controls':
      case 'locker':
        // Beide Hauptnavigationen wechseln zwischen denselben Seiten.
        if (el?.closest('.dock__nav, #side-panel .side__nav')) this.openTab(action);
        else this.open(action);
        break;
      case 'key-edit': {
        // Taste neu belegen: Feld markieren, nächste Taste abfangen
        const { id, slot } = el.dataset;
        for (const b of this.screens.controls.querySelectorAll('.key-edit.is-listening')) b.classList.remove('is-listening');
        el.classList.add('is-listening');
        el.textContent = 'Press a key';
        audio.play('tick');
        input.captureKey((code, how) => {
          if (how === 'set') input.setKey(id, Number(slot), code);
          else if (how === 'clear') input.setKey(id, Number(slot), null);
          audio.play(how === 'cancel' ? 'back' : 'confirm');
          this._buildControls();
          const again = this.screens.controls.querySelector(`.key-edit[data-id="${id}"][data-slot="${slot}"]`);
          if (again) again.focus({ preventScroll: true });
        });
        break;
      }
      case 'set-cat':
        this._setCat(el.dataset.cat);
        audio.play('tick');
        break;
      case 'keys-reset':
        this.confirm('Reset all keys?', { sub: 'Every key goes back to the default layout.', ok: 'Reset' }).then((yes) => {
          if (!yes) return;
          input.resetKeys();
          this._buildControls();
        });
        break;
      case 'random':
        outfit.randomize();
        audio.play('confirm');
        break;
      case 'reset':
        this.confirm('Reset all settings?', { sub: 'Volume, graphics and camera go back to default.', ok: 'Reset' }).then((yes) => {
          if (yes) settings.reset();
        });
        break;
      case 'back':
        this.back();
        break;
      default:
        break;
    }
  }

  /** Modus-Popup der Home (Neudesign Dez 2026) */
  _modesOpen() { const el = this.root.querySelector('#hm-modes'); return !!el && !el.hidden; }
  _modePop(open) {
    const el = this.root.querySelector('#hm-modes');
    if (!el || open === !el.hidden) return;
    el.hidden = !open;
    if (open) {
      this._modeOpener = document.activeElement;
      (el.querySelector('.hm-modes__opt[aria-pressed="true"]') || el.querySelector('.hm-modes__opt')).focus();
    } else if (this._modeOpener && this._modeOpener.isConnected) {
      this._modeOpener.focus();
    }
  }

  _selectRideMode(mode) {
    if (mode === 'public') {
      if (!MULTIPLAYER_URL) { this.confirm('Multiplayer is offline', { ok: 'OK', no: 'Close' }); return; }
      if (this.needLogin()) return;
    }
    this.rideMode = mode;
    for (const button of this.root.querySelectorAll('[data-action="ride-mode"]')) {
      const selected = button.dataset.mode === mode;
      button.classList.toggle('is-on', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    window.dispatchEvent(new CustomEvent('steezers:mode'));
  }

  async _toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      this.confirm('Fullscreen unavailable', { ok: 'OK', no: 'Close' });
    }
  }

  async _changeRunPark() {
    const { selected, current, lines } = this.pauseMenu;
    if (this.busy || this.current !== 'pause' || this.returnTo === 'builder'
      || selected === current || !lines.some((line) => line.id === selected)) return;
    await this.exitGame();
    this.selectLine(selected);
    await this.startGame();
  }

  /**
   * Nachfrage vor Löschen / Entfernen. Promise<boolean>.
   * Enter = bestätigen, Esc = abbrechen; Fokus liegt auf "Abbrechen".
   */
  confirm(text, { sub = '', ok = 'Delete', no = 'Cancel', steez = 0 } = {}) {
    const box = document.getElementById('confirm');
    box.querySelector('#confirm-text').textContent = text;
    // Steez bekommen: grosses Steez-Logo mit hochzählender Zahl
    const rw = box.querySelector('#confirm-reward');
    if (rw) {
      rw.hidden = !steez;
      clearInterval(this._rwCount);
      if (steez) {
        const n = rw.querySelector('#confirm-reward-n');
        const fmt = (v) => `+${Math.round(v).toLocaleString('en-US').replace(/,/g, ' ')}`;
        const t0 = performance.now();
        n.textContent = fmt(0);
        this._rwCount = setInterval(() => {
          const k = Math.min(1, (performance.now() - t0) / 1100);
          n.textContent = fmt(steez * (1 - Math.pow(1 - k, 3)));
          if (k >= 1) clearInterval(this._rwCount);
        }, 30);
      }
    }
    box.querySelector('#confirm-sub').textContent = sub;
    box.querySelector('.confirm__btn--yes').textContent = ok;
    box.querySelector('[data-confirm="no"]').textContent = no;
    box.hidden = false;
    const back = document.activeElement;
    box.querySelector('[data-confirm="no"]').focus();
    audio.play('tick');
    return new Promise((resolve) => {
      const done = (yes) => {
        box.hidden = true;
        box.removeEventListener('click', onClick);
        window.removeEventListener('keydown', onKey, true);
        if (back && back.focus) back.focus();
        audio.play(yes ? 'confirm' : 'back');
        resolve(yes);
      };
      const onClick = (e) => {
        const b = e.target.closest('[data-confirm]');
        if (b) done(b.dataset.confirm === 'yes');
        else if (e.target === box) done(false);
      };
      const onKey = (e) => {
        // Dialog schluckt alle Tasten, solange er offen ist
        e.stopImmediatePropagation();
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Enter') { e.preventDefault(); done(document.activeElement && document.activeElement.dataset.confirm === 'yes'); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
          e.preventDefault();
          const btns = [...box.querySelectorAll('[data-confirm]')];
          btns[(btns.indexOf(document.activeElement) + 1) % btns.length].focus();
        }
      };
      box.addEventListener('click', onClick);
      window.addEventListener('keydown', onKey, true);
    });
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

  async open(name, { newsTab, weeklyPark } = {}) {
    if (name === 'account') { this.openAccount(); return; }
    if (this.busy || !this.screens[name]) return;
    if (this.current === 'main') this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._switch(() => {
      this.stack.push(name);
      this._show(name, { newsTab, weeklyPark });
    });
  }

  /** Park-Seite öffnen. opts.tab = parks|community|mine, opts.pick = Auswahl-Modus (Party) */
  openParks(opts = {}) {
    this.parksView.setup(opts);
    return this.open('parks');
  }

  /** Account als Popup (Kreis oben rechts): liegt über der aktuellen Seite */
  openAccount() {
    const el = this.screens.account;
    if (!el || this.inGame) return;
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'account' }));
    if (this.friendsView && !this.friendsView.embedded) this.friendsView.close();
    this._bindAccPop();
    el.classList.add('is-pop');
    el.hidden = false;
    this._accOpen = true;
    audio.play('confirm');
    this._renderAccount();
    const f = el.querySelector('#acc-member:not([hidden]) .acc__close, input[name="username"], .acc__close');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 50);
  }

  /** Popup-Bedienung einmal verbinden (✕, Klick daneben, Esc) – direkt, nicht über die Menü-Logik */
  _bindAccPop() {
    const el = this.screens.account;
    if (!el || this._accBound) return;
    this._accBound = true;
    el.addEventListener('pointerdown', (e) => { if (e.target === el) this.closeAccount(); });
    const x = el.querySelector('.acc__close');
    if (x) x.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.closeAccount(); });
    window.addEventListener('keydown', (e) => {
      if (!el.hidden && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.closeAccount(); }
    }, true);
  }

  closeAccount() {
    const el = this.screens.account;
    if (!el || el.hidden) return;
    this._accOpen = false;
    el.hidden = true;
    // falls die Seite über den alten Weg als eigener Screen offen war: zurück nach Home
    if (this.current === 'account') { this.stack = ['main']; this._show('main'); }
    audio.play('back');
  }

  /** Tab der unteren Leiste öffnen: Home, Locker oder Settings liegen direkt über dem Hauptmenü */
  async openTab(name) {
    if (name === 'account') { this.openAccount(); return; }
    if (this.busy || this.inGame || this.current === name || !this.screens[name]) return;
    if (this.current === 'main') this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._switch(() => {
      this.stack = name === 'main' ? ['main'] : ['main', name];
      // Party-Seite zeigt den Park der Session (stellt sie selbst ein)
      if (!(name === 'party' && party.session)) this._syncScene();
      this._show(name);
    });
  }

  /**
   * Wipe → Ladebildschirm → Run starten.
   * withParty = aus der Party-Lobby: fährt den Party-Park mit den anderen.
   * Sonst immer der eigene gewählte Park, solo (auch während einer Party).
   */
  async startGame(withParty = false, { watchingReplay = false } = {}) {
    if (this.busy || this.opts.canStartGame?.() === false) return;
    const lineId = this.lineId;
    const online = this.rideMode === 'public' && !party.isCrew && !withParty && this.current === 'main';
    if (online) {
      if (this.needLogin()) return;
      if (lineById(lineId).custom) {
        this.confirm('Choose an official park', { sub: 'Public multiplayer is available on the official parks.', ok: 'OK', no: 'Close' });
        return;
      }
      this.busy = true;
      const drop = this.screens.main.querySelector('[data-action="drive"]');
      const status = drop.querySelector('#hm-riding');
      const previous = status.textContent;
      status.textContent = 'Connecting…';
      drop.setAttribute('aria-busy', 'true');
      const connected = await publicRide.connectPublic(lineId).catch(() => false);
      status.textContent = previous;
      drop.removeAttribute('aria-busy');
      this.busy = false;
      if (!connected || this.opts.canStartGame?.() === false) {
        await publicRide.leave();
        this.confirm('Could not join multiplayer', { sub: 'The park may be full or the connection interrupted. Try again or select Solo.', ok: 'OK', no: 'Close' });
        return;
      }
    }
    this.sideMenu.close();
    this.friendsView.close();
    // Crew: jeder wählt seinen Park selbst (kein Party-Park mehr)
    this.partyRide = false;
    this.rideLineId = lineId;
    for (const el of this.root.querySelectorAll('.js-line-name')) el.textContent = lineById(lineId).name;
    this.lastMainFocus = document.activeElement;
    audio.play('confirm');
    await this._fade(() => {
      if (document.activeElement) document.activeElement.blur();
      this._fillLoader(lineId);
      this.loaderEl.hidden = false;
    });
    this.busy = true;
    // Ladebildschirm zuerst wirklich zeichnen lassen, erst dann die schwere
    // Arbeit (Park bauen, Shader) – sonst bleibt auf schwachen Geräten das
    // alte Bild sekundenlang stehen, bevor der Ladebildschirm erscheint
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
    // Spiel schon hinter dem Ladebildschirm starten, damit alles bereit ist
    this.inGame = true;
    this.root.classList.add('is-playing');
    this.sceneLineId = lineId;
    const ready = this.opts.onStartGame ? this.opts.onStartGame(lineId, watchingReplay) : null;
    await this._runLoader(ready);
    // Ladebildschirm weich ausblenden (das Spiel erscheint darunter)
    const anim = this.loaderEl.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: reducedMotion() ? 1 : 380, easing: 'ease-in-out', fill: 'forwards' },
    );
    await anim.finished;
    this.loaderEl.hidden = true;
    anim.cancel();
    this.busy = false;
  }

  /** Ladebildschirm mit der gewählten Line beschriften */
  _fillLoader(lineId = this.lineId) {
    const line = lineById(lineId);
    this.loaderEl.querySelector('#loader-name').textContent = line.name;
    this.loaderEl.querySelector('#loader-line').textContent = `${line.custom ? (line.author ? `By ${line.author}` : 'Your park') : `Park ${line.num}`} · ${line.features.length} feature${line.features.length === 1 ? '' : 's'}`;
    // Tipp gleich mit (vor der schweren Arbeit sichtbar);
    // jedes Mal ein anderer Tipp (nie zweimal derselbe hintereinander)
    const tips = document.body.classList.contains('has-touch-ui') ? TOUCH_TIPS : TIPS;
    let ti = Math.floor(Math.random() * tips.length);
    if (ti === this._lastTip) ti = (ti + 1) % tips.length;
    this._lastTip = ti;
    this.loaderEl.querySelector('#loader-tip').textContent = tips[ti];
    // Balken von vorne kriechen lassen – jetzt, bevor die schwere Arbeit beginnt
    // (sonst stünde er vom letzten Mal noch fast voll da)
    this._loaderAt = performance.now();
    const fill = this.loaderEl.querySelector('#loader-fill');
    fill.style.transition = 'none';
    fill.style.transform = '';
    fill.style.animation = 'none';
    void fill.offsetWidth;
    fill.style.animation = '';
  }

  /**
   * Ladebalken (Wunsch des Besitzers: darf nie einfrieren). Er kriecht als
   * CSS-Animation (transform läuft auf dem Grafik-Thread weiter, auch wenn das
   * Spiel gerade den Park baut) bis kurz vor das Ende. Ist das Spiel bereit und
   * die Mindestzeit um, läuft er von dort zügig voll.
   */
  _runLoader(ready = null) {
    const fill = this.loaderEl.querySelector('#loader-fill');
    const reduce = reducedMotion();
    const minMs = reduce ? 1200 : LOAD_MS;
    return Promise.all([
      Promise.resolve(ready).catch(() => {}),
      // Mindestzeit ab dem Erscheinen des Ladebildschirms (nicht erst ab hier)
      new Promise((r) => setTimeout(r, Math.max(0, minMs - (performance.now() - (this._loaderAt || 0))))),
    ]).then(() => new Promise((resolve) => {
      // von der aktuellen Stelle voll laufen lassen
      const now = getComputedStyle(fill).transform;
      fill.style.animation = 'none';
      fill.style.transform = now && now !== 'none' ? now : 'scaleX(0)';
      void fill.offsetWidth;
      fill.style.transition = reduce ? 'none' : 'transform .3s ease-out';
      fill.style.transform = 'scaleX(1)';
      setTimeout(resolve, reduce ? 0 : 320);
    }));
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
    this._partyLabels();
    this.pauseMenu.reset(this.rideLineId || this.lineId, {
      testRide: this.returnTo === 'builder',
      online: publicRide.active || party.isCrew,
    });
    renderAdmin(this.root);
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
    q('res-time').textContent = `${String(min).padStart(2, '0')}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    q('res-score').textContent = n(r.score);
    q('res-badge').hidden = !r.newBest;
    q('res-tricks').textContent = String(r.trickCount);
    q('res-falls').textContent = String(r.falls);
    q('res-combo').textContent = String(r.perfect || 0);   // Perfect-Landungen (statt Max combo)
    q('res-best').textContent = n(r.best);
    q('res-besttrick').textContent = r.bestTrickName || '—';
    q('res-bestpts').textContent = r.bestTrickPoints ? `+${n(r.bestTrickPoints)}` : '';
    q('res-speed').textContent = String(Math.round(r.topSpeed || 0));
    q('res-air').textContent = (r.airTime || 0).toFixed(1);
    q('res-jumps').textContent = String(r.jumps || 0);
    // Aufschlüsselung der Punkte (Stürze nur, wenn es welche gab)
    const sign = (v) => (v < 0 ? `−${n(-v)}` : `+${n(v)}`);
    const rows = [
      ['Tricks & airtime', r.air || 0, `${r.clean || 0} clean landings`],
      ['Rails & boxes', r.rails || 0, ''],
      ['Run bonus', r.bonus || 0, 'Clean run · variety'],
    ];
    if (r.penalty) rows.push(['Crashes', r.penalty, `${r.falls} crash${r.falls === 1 ? '' : 'es'}`]);
    q('res-break').innerHTML = rows.map(([label, v, sub]) => `<li class="${v < 0 ? 'is-minus' : ''}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${sign(v)}</b></li>`).join('');
    q('res-count').textContent = String(r.tricks.length);
    q('res-total').textContent = n(r.score);
    q('res-list').innerHTML = r.tricks.length
      ? r.tricks.map((t) => {
        const cls = t.quality === 'fail' || t.quality === 'bad' || t.quality === 'washout' ? 'is-fail' : t.quality === 'bank' || t.quality === 'bonus' ? 'is-bank' : '';
        // Landung: grün dazu / rot ab (wie im HUD)
        const tag = t.landPts != null ? `<small class="${t.landPts >= 0 ? 'is-plus' : 'is-minus'}">${t.landPts >= 0 ? '+' : '−'}${n(Math.abs(t.landPts))} ${t.landLabel}</small>` : '';
        const pts = t.points > 0 ? `+${n(t.points)}` : t.points < 0 ? `−${n(-t.points)}` : '0';
        return `<li class="${cls}"><span>${t.name}${tag}</span><b>${pts}</b></li>`;
      }).join('')
      : '<li><span>No tricks this run</span><b>0</b></li>';
    q('rx-mult').textContent = `×${(r.maxMult || 1).toFixed(1).replace(/\.0$/, '')}`;
    q('rx-xp').textContent = `+${fmtXp(runXp({ score: r.score / SCORE_SCALE, finished: true, newBest: r.newBest }).total)}`;
    q('res-mode').textContent = 'Run complete';
    this._xpRender(r);
    this._partyLabels();
    this.stack = ['results'];
    this._show('results');
    // Keine Punkte mehr (Wunsch des Besitzers): gross steht die Fahrzeit, darunter echte Werte
    q('res-score').textContent = `${Math.floor(r.time / 60)}:${(r.time % 60).toFixed(1).padStart(4, '0')}`;
    q('res-badge').hidden = true;
    q('rx-stick').hidden = true;
    q('rx-speed').textContent = String(Math.round(r.topSpeed || 0));
    q('rx-air').textContent = (r.airTime || 0).toFixed(1);
    q('rx-jumps').textContent = String(r.jumps || 0);
    q('rx-falls').textContent = String(r.falls || 0);
  }

  /**
   * Rang-Sticker (Entwurf B): Platz der Woche auf diesem Park. Wartet auf das
   * Eintragen des Runs (auth._weeklyP), dann Wochen-Rangliste laden.
   * Gast: nur «New best», wenn es einer ist.
   */
  async _rsSticker(r) {
    const q = (id) => this.root.querySelector(`#${id}`);
    const box = q('rx-stick');
    const tok = this._rsTok = (this._rsTok || 0) + 1;
    const show = (t, n, sub) => {
      q('rx-stick-t').textContent = t; q('rx-stick-n').textContent = n; q('rx-stick-s').textContent = sub;
      box.hidden = false; box.classList.remove('is-in'); void box.offsetWidth; box.classList.add('is-in');
    };
    box.hidden = true;
    const park = this.rideLineId || this.lineId;
    if (!auth.signedIn) {
      if (r.newBest) setTimeout(() => { if (tok === this._rsTok) show('Personal', 'Best', 'New record'); }, 1500);
      return;
    }
    try {
      if (auth._weeklyP) await auth._weeklyP;
      const res = await auth.weeklyLeaderboard(park, 100);
      if (tok !== this._rsTok || this.current !== 'results') return;
      const i = res.ok ? res.rows.findIndex((x) => x.id === auth.user.id) : -1;
      if (i >= 0) show('This week', `#${i + 1}`, r.newBest ? 'New best' : `of ${res.rows.length}${res.rows.length >= 100 ? '+' : ''} riders`);
      else if (r.newBest) show('Personal', 'Best', 'New record');
    } catch { /* offline: kein Sticker */ }
  }

  /** Sponsorenwand hinter dem Fahrer (wie bei einem Contest) */
  _rsWall(park) {
    const wall = this.root.querySelector('#rs-wall');
    if (!wall) return;
    const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const items = [
      '<img src="assets/logo/mark-white.png?v=20261210-ski" alt="">',
      '<b>STEEZERS</b>',
      '<span>Style Open</span>',
      `<b>${esc(park)}</b>`,
      '<span>Season 26/27</span>',
      '<img src="assets/logo/mark-white.png?v=20261210-ski" alt="">',
      '<b>STEEZERS</b>',
    ];
    let html = '';
    for (let r = 0; r < 9; r++) {
      html += `<div class="rs__wall-row${r % 2 ? ' is-odd' : ''}">`;
      for (let c = 0; c < 9; c++) html += `<i>${items[(r * 3 + c) % items.length]}</i>`;
      html += '</div>';
    }
    wall.innerHTML = html;
  }

  /** Punkte zählen hoch (Spannung wie beim Warten auf die Wertung) */
  _rsCount(el, score, badge, newBest) {
    cancelAnimationFrame(this._rsRaf);
    const n = (v) => Math.round(v).toLocaleString('en-US');
    const target = Math.max(0, Math.round(score || 0));
    const t0 = performance.now() + 450;
    const dur = Math.min(1600, 500 + target / 25);
    if (badge) badge.hidden = true;
    el.textContent = '0';
    el.classList.remove('is-done');
    const step = (now) => {
      const k = Math.max(0, Math.min(1, (now - t0) / dur));
      el.textContent = n(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) this._rsRaf = requestAnimationFrame(step);
      else { el.classList.add('is-done'); if (badge) badge.hidden = !newBest; }
    };
    this._rsRaf = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------------
  // Level & XP im Ergebnis: erst der Stand vor dem Run, dann füllt sich der
  // Balken mit den neuen XP (bei Level-up bis voll, Banner, dann weiter).
  // ------------------------------------------------------------------------

  _xpRender(r) {
    const q = (id) => this.root.querySelector(`#${id}`);
    clearTimeout(this._xpTimer);
    clearInterval(this._xpCount);
    q('res-lvup').hidden = true;
    const gain = q('res-xp-gain');
    gain.classList.remove('is-dim');
    const fill = q('res-xp-fill');
    const preview = runXp({ score: r.score / SCORE_SCALE, finished: true, newBest: r.newBest });   // XP wie früher
    q('res-xp-parts').textContent = preview.parts.filter(([, v]) => v > 0).map(([k, v]) => `${k} +${fmtXp(v)}`).join(' · ');
    if (!auth.signedIn) {
      // Gast: Level/XP gibt es nur mit Account
      q('res-xp-lv').textContent = '—';
      gain.textContent = `+${fmtXp(preview.total)} XP with an account`;
      gain.classList.add('is-dim');
      q('res-xp-next').textContent = 'Sign in to level up';
      fill.classList.add('is-instant');
      fill.style.width = '0%';
      return;
    }
    // Steez: kommt kurz nach den XP; ist es schon da, gleich zeigen
    const sz = this._steezLast && Date.now() - this._steezLast.at < 8000 ? this._steezLast : null;
    this._steezShow(sz);
    // Stand vor dem Run zeigen; die echten XP kommen vom Server ('steezers:xp')
    const xpNow = auth.profile ? auth.profile.xp || 0 : 0;
    const res = this._xpLast && Date.now() - this._xpLast.at < 8000 && this._xpLast.finished ? this._xpLast : null;
    const start = levelInfo(res ? res.before : xpNow);
    this._xpSetBar(start, true);
    gain.textContent = res ? '' : 'Saving XP …';
    gain.classList.toggle('is-dim', !res);
    if (res) this._xpAnimate(res);
  }

  /** "+120 Steez" unter den XP (mit Aufschlüsselung: Run, Tagesbonus, Level) */
  _steezShow(res) {
    const box = this.root.querySelector('#res-steez');
    if (!box) return;
    if (!res || res.error || res.guest) { box.hidden = true; return; }
    box.hidden = false;
    const parts = [];
    if (res.daily) parts.push(`+${res.daily} first run today`);
    if (res.level) parts.push(`+${res.level} level up`);
    if (!res.gained && res.reason === 'too_soon') parts.push('too soon after the last run');
    this.root.querySelector('#res-steez-parts').textContent = parts.length ? ` · ${parts.join(' · ')}` : '';
    const n = this.root.querySelector('#res-steez-n');
    const t0 = performance.now();
    clearInterval(this._steezCount);
    this._steezCount = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 900);
      n.textContent = `+${Math.round((res.gained || 0) * (1 - Math.pow(1 - k, 3)))}`;
      if (k >= 1) clearInterval(this._steezCount);
    }, 30);
  }

  _xpSetBar(info, instant) {
    const q = (id) => this.root.querySelector(`#${id}`);
    const fill = q('res-xp-fill');
    fill.classList.toggle('is-instant', !!instant);
    if (instant) void fill.offsetWidth;   // Übergang sicher aus
    fill.style.width = `${(info.max ? 1 : info.progress) * 100}%`;
    q('res-xp-lv').textContent = String(info.level);
    q('res-xp-next').textContent = info.max ? 'Max level' : `${fmtXp(info.need - info.into)} XP to level ${info.level + 1}`;
  }

  /** Ergebnis vom Server: Balken füllen, bei Level-up Banner und Sound */
  _xpAnimate(res) {
    const q = (id) => this.root.querySelector(`#${id}`);
    const gain = q('res-xp-gain');
    if (res.error) { gain.textContent = 'XP could not be saved'; gain.classList.add('is-dim'); return; }
    if (!res.gained) {
      gain.textContent = res.reason === 'too_soon' ? '+0 XP · too soon after the last run' : '+0 XP';
      gain.classList.add('is-dim');
      return;
    }
    gain.classList.remove('is-dim');
    // Zahl hochzählen
    const t0 = performance.now();
    clearInterval(this._xpCount);
    this._xpCount = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / 900);
      gain.textContent = `+${fmtXp(res.gained * (1 - Math.pow(1 - k, 3)))} XP`;
      if (k >= 1) clearInterval(this._xpCount);
    }, 30);
    const a = levelInfo(res.before);
    const b = levelInfo(res.after);
    let lv = a.level;
    const step = () => {
      if (lv < b.level) {
        // bis voll, dann Level-up und von vorne
        q('res-xp-fill').classList.remove('is-instant');
        q('res-xp-fill').style.width = '100%';
        this._xpTimer = setTimeout(() => {
          lv++;
          q('res-lvup-n').textContent = String(lv);
          const banner = q('res-lvup');
          banner.hidden = true; void banner.offsetWidth; banner.hidden = false;
          audio.play('finish');
          this._xpSetBar(levelInfo(xpAtLevel(lv)), true);   // Anfang des neuen Levels
          this._xpTimer = setTimeout(step, 250);
        }, 950);
      } else {
        this._xpSetBar(b, false);
      }
    };
    this._xpTimer = setTimeout(step, 350);
  }

  /** In einer Party führt "Main Menu" zurück in die Lobby */
  _partyLabels() {
    for (const b of this.root.querySelectorAll('[data-screen="pause"] [data-action="main"] .row__label, [data-screen="results"] [data-action="main"] .row__label')) {
      b.textContent = party.session && this.partyRide ? 'Party lobby'
        : this.returnTo === 'builder' ? 'Back to Builder' : b.closest('#pause-menu') ? 'Back to Home' : 'Home';
    }
  }

  _fillRunCard(s) {
    const set = (id, v) => { this.root.querySelector(`#${id}`).textContent = v; };
    const n = (v) => Math.round(v).toLocaleString('en-US');
    set('run-score', n(s.score));
    set('run-combo', String(s.perfect || 0));   // Perfect-Landungen (statt Combo)
    set('run-tricks', String(s.tricks));
    set('run-falls', String(s.falls));
    set('run-best', n(s.best));
    set('run-besttrick', s.bestTrick || '—');
  }

  /** Replay der letzten Sekunden (aus Pause oder Ergebnis) */
  openReplay() {
    if (this.busy || !this.opts.onReplay) return;
    const origin = this.current === 'results' ? 'results' : 'pause';
    for (const el of Object.values(this.screens)) el.hidden = true;
    this.root.classList.remove('is-paused');
    this.sceneEl.classList.remove('is-paused');
    if (document.activeElement) document.activeElement.blur();
    this.replaying = true;
    audio.play('confirm');
    const ok = this.opts.onReplay(origin);
    if (!ok) {
      this.replaying = false;
      if (origin === 'results') { this.root.classList.add('is-paused'); this.sceneEl.classList.add('is-paused'); this._show('results'); }
      else this.openPause(this.opts.stats ? this.opts.stats() : {});
      this.confirm('Nothing to replay yet', { sub: 'Ride a few seconds first, then open the replay.', ok: 'OK' });
    }
  }

  /** Pause schliessen; restart = Run neu starten */
  resume(restart = false) {
    if (this.busy) return;
    this.friendsView.close();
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

  /**
   * Braucht ein Konto (Wunsch des Besitzers): Gast kommt direkt auf die
   * Anmelde-Seite statt auf einen Hinweis. Rückgabe true = umgeleitet.
   */
  needLogin() {
    if (auth.signedIn) return false;
    if (!auth.configured) { this.confirm('Accounts are switching on soon', { ok: 'OK', no: 'Close' }); return true; }
    if (this.friendsView && this.friendsView.isOpen) this.friendsView.close();
    this.openTab('account');
    return true;
  }

  /** Aus dem Spiel (bzw. der Pause) zurück ins Hauptmenü */
  async exitGame() {
    if (this.busy) return;
    audio.play('back');
    await this._fade(() => {
      if (this.opts.onExitGame) this.opts.onExitGame();
      this.inGame = false;
      this.root.classList.remove('is-playing', 'is-paused');
      this.sceneEl.classList.remove('is-paused');
      this.stack = ['main'];
      if (this.returnTo === 'builder') {
        // nach der Testfahrt direkt zurück in den Builder
        this.returnTo = null;
        this.stack = ['main', 'builder'];
        this._show('builder');
      } else {
        this._show('main');
      }
    });
  }

  async back() {
    if (this.busy || this.stack.length < 2) return;
    audio.play('back');
    const target = this.stack[this.stack.length - 2];
    await this._switch(() => {
      this.stack.pop();
      if (target !== 'parks') this._syncScene();
      this._show(target);
    });
  }

  _show(name, { newsTab, weeklyPark } = {}) {
    this.sideMenu.close();
    for (const [key, el] of Object.entries(this.screens)) {
      el.hidden = key !== name;
    }
    const el = this.screens[name];
    // Dock: aktiver Tab folgt dem Screen
    // Leiste oben: nur die eigenen Seiten markieren (Einstellungen, Builder … ohne Markierung)
    const tab = ['locker', 'account', 'party', 'news', 'shop', 'boards', 'replays'].includes(name) ? name : name === 'main' ? 'home' : '';
    if (name === 'news') renderNews(el.querySelector('#nw-feed'), newsTab);
    if (name === 'shop') renderShop(el.querySelector('#sz-root'));
    if (name === 'boards') renderBoards(el.querySelector('#lb-root'), { weeklyPark });
    if (name === 'replays') renderReplays(el.querySelector('#rp-root'));
    if (name === 'party') this.partyView.refresh();
    if (this.friendsView) this.friendsView.close();
    if (name === 'pause') this.pauseMenu.show(this.pauseMenu.page);
    if (name === 'builder') this.builderView.refresh();
    if (name === 'parks') this.parksView.refresh();
    for (const button of this.root.querySelectorAll('.dock__nav .dock__tab, #side-panel .side__link')) {
      const active = button.dataset.action === tab;
      button.classList.toggle('is-current', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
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

  /** Menü-Seiten: wechseln und die neue Seite dezent einblenden (kurz, ruhig) */
  async _switch(swap) {
    swap();
    const el = this.screens[this.current];
    if (el && el.animate && !reducedMotion()) {
      el.animate(
        [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' },
      );
    }
  }

  /**
   * Spielstart / zurück ins Menü: kurz ins Dunkle abblenden, wechseln,
   * weich wieder aufblenden (statt Wisch-Fläche)
   */
  async _fade(swap) {
    this.busy = true;
    if (reducedMotion() || !document.body.animate) {
      swap();
      this.busy = false;
      return;
    }
    if (!this._fadeEl) {
      this._fadeEl = document.createElement('div');
      this._fadeEl.className = 'menu-fade';
      document.body.appendChild(this._fadeEl);
    }
    const f = this._fadeEl;
    const opts = { duration: 200, easing: 'ease-out', fill: 'forwards' };
    await f.animate([{ opacity: 0 }, { opacity: 1 }], opts).finished;
    swap();
    await new Promise((r) => setTimeout(r, 40));
    await f.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: 320, easing: 'ease-in-out' }).finished;
    this.busy = false;
  }

  /** Wipe: Fläche wischt rein, Screen wechselt, Fläche wischt raus (nur Spielstart/-ende) */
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
      if (e.target.matches('.menu__item, .row, .pin, .lk-card, .lk-opt') && !this.silent) audio.play('hover');
      // Park-Schild mit Tastatur/Maus fokussiert: gleich auswählen
      if (e.target.matches('.pin')) this.selectLine(e.target.dataset.line);
    });

    this.root.addEventListener('pointerover', (e) => {
      if (this.busy || this.introRunning || this.inGame || parkPicker.restoringFocus) return;
      const el = e.target.closest('.menu__item, .row, .pin, .lk-random, .lk-card, .lk-opt, .lk-back');
      if (el && !el.matches('.pause-map__pin') && document.activeElement !== el) this._focus(el);
    });
    // Maus verlässt den Knopf: Fokus (und damit der weisse Rand) wieder weg
    this.root.addEventListener('pointerout', (e) => {
      if (e.pointerType !== 'mouse' || parkPicker.restoringFocus) return;
      const el = e.target.closest('.menu__item, .row, .pin, .lk-random, .lk-card, .lk-opt, .lk-back');
      if (el && document.activeElement === el && !el.contains(e.relatedTarget)) el.blur();
    });

    this.root.addEventListener('click', (e) => {
      // Tastatur-Klicks (detail === 0) laufen über input.js
      if ((e.detail === 0 && !e.target.closest('#pause-menu')) || this.busy || this.introRunning || this.inGame) return;

      const cell = e.target.closest('[data-value]');
      const row = e.target.closest('.row, .lk__pick');
      // Locker-Karte anklicken: aktiv setzen (Farben erscheinen darunter)
      const lkEl = e.target.closest('.lk-card, .lk-opt, .lk-back, .lk-random:not(.lk__redeem-go)');
      if (lkEl) {
        this._activate(lkEl);
        return;
      }
      if (cell && row && row.dataset.outfit) {
        outfit.set(row.dataset.outfit, cell.dataset.value);
        audio.play('tick');
        return;
      }
      if (cell && row && row.dataset.key) {
        this._setSettingFromCell(row.dataset.key, cell.dataset.value);
        return;
      }
      // Park-Schild anklicken: nur auswählen (losfahren mit "Drop in")
      const pin = e.target.closest('.pin');
      if (pin) {
        this.selectLine(pin.dataset.line);
        this._focus(pin);
        return;
      }
      if (e.target.id === 'hm-modes') { this._modePop(false); return; }
      const el = e.target.closest('.menu__item, .hm-modes__opt, .hm-modes__x, .row, .dock__tab, [data-action^="shop-"], [data-action^="lb-"]');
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
    // Neudesign (Entwurf A des Besitzers, Dez 2026): Fahrer gross in der Mitte, links Karten
    // Clothing / Head / Board mit den Teilen als Kacheln, rechts Outfits und Extras.
    // Ein Teil öffnet rechts eine Fläche mit allen Farben/Stilen (× = zurück).
    const wrap = this.screens.locker.querySelector('#locker-rows');
    wrap.className = 'lk lkx';
    const ICON = {
      jacket: '<path d="M8.5 4.5 5 6.5 3.5 10l3 1.2V19.5h11V11.2l3-1.2L19 6.5l-3.5-2c-.6 1.4-1.9 2.2-3.5 2.2S9.1 5.9 8.5 4.5z"/>',
      pants: '<path d="M7 4h10l1 16h-4l-2-10-2 10H6z"/>',
      boots: '<path d="M3.5 16.5V12l5-1 3 3h4.5c2 0 4.5 1 4.5 2.5v1z"/><path d="M3.5 18.5h17"/>',
      helmet: '<path d="M4.5 15a7.5 7.5 0 0 1 15 0z"/><path d="M3.5 15h17v2.5h-17z"/>',
      skin: '<circle cx="12" cy="9" r="4"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
      skis: '<path d="M7 21.5 9.5 3.5c.2-1 1.6-1 1.6 0L9.6 21.5zM14.4 21.5 12.9 3.5c0-1 1.4-1 1.6 0L17 21.5z"/>',
      poles: '<path d="M8 3v18M16 3v18"/><circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/>',
      goggles: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M12 10.5v3"/>',
      gaiter: '<path d="M6 7h12v10H6z"/><path d="M6 11h12"/>',
      gloves: '<path d="M7 20v-7.5L5 9.5l1.5-1 2.5 3V4.5c0-1 2-1 2 0V10V3.5c0-1 2-1 2 0V10V4.5c0-1 2-1 2 0V13c0 4-2 7-5.5 7z"/>',
    };
    const GROUPS = [
      { title: 'Clothing', parts: ['jacket', 'gloves', 'pants', 'boots'] },
      { title: 'Head', parts: ['helmet', 'goggles', 'gaiter'] },
      { title: 'Gear', parts: ['skis', 'poles'] },
    ];
    wrap.innerHTML = `
      <div class="lkx__col lkx__col--l">
        ${GROUPS.map((g) => `
        <section class="lkx-card" data-group="${g.title}">
          <h3 class="lkx-card__t">${g.title}</h3>
          <p class="lkx-card__s"></p>
          <div class="lkx-card__parts"></div>
        </section>`).join('')}
      </div>
      <div class="lkx__col lkx__col--r">
        <div class="lk__home">
          <section class="lkx-card lk__presets">
            <h3 class="lkx-card__t">Outfits</h3>
            <p class="lkx-card__s"><span class="lk__presets-label">Pick a slot to wear it, Save to keep your look</span> <span class="lk__saved" id="lk-saved">Saved</span></p>
            <div class="lkx-card__parts">
              ${[0, 1, 2].map((i) => `<button class="lk-random lk-preset" type="button" data-action="lk-preset" data-slot="${i}" title="Empty: save your outfit · Saved: put it on">${i + 1}</button>`).join('')}
              <button class="lk-random lk-preset-save" type="button" data-action="lk-preset-save" title="Save your outfit to the selected slot">Save</button>
            </div>
          </section>
          <section class="lkx-card">
            <h3 class="lkx-card__t">Extras</h3>
            <p class="lkx-card__s">Random look · exclusive gear codes</p>
            <div class="lkx-card__parts lk__actions">
              <button class="lk-random" type="button" data-action="random">Randomize</button>
              <button class="lk-random lk-redeem-btn" type="button" data-action="lk-redeem">Redeem code</button>
            </div>
            <form class="lk__redeem" id="lk-redeem" hidden novalidate>
              <input class="lk__redeem-input mono" name="code" maxlength="32" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX" aria-label="Code">
              <button class="lk-random lk__redeem-go" type="submit">Unlock</button>
              <p class="lk__redeem-msg mono" aria-live="polite"></p>
            </form>
          </section>
        </div>
        <div class="lk__edit lkx-card" hidden>
          <div class="lk__edit-head">
            <div class="lk__edit-title"><h3 class="lkx-card__t lk__edit-label"></h3><p class="lkx-card__s lk__edit-name"></p></div>
            <button class="lk-back" type="button" aria-label="Close">✕</button>
          </div>
          <div class="lk__edit-body"></div>
        </div>
      </div>`;
    const card = (part) => {
      const c = LOCKER_PARTS[part];
      const el = document.createElement('button');
      el.className = 'lk-card';
      el.type = 'button';
      el.dataset.part = part;
      el.dataset.outfit = c.sections[0][0];
      el.title = c.label;
      el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[part] || ''}</svg><span class="lk-card__dot"></span><span class="lk-card__label">${c.label}</span><span class="lk-card__name" hidden></span>`;
      return el;
    };
    for (const g of GROUPS) {
      const sec = wrap.querySelector(`.lkx-card[data-group="${g.title}"]`);
      for (const part of g.parts) sec.querySelector('.lkx-card__parts').appendChild(card(part));
    }
    this._lkTab = LOCKER_TABS[0].id;
    this._lkGroup = 'rider';
    this._lkEdit = null;   // Neudesign: zuerst nichts offen, rechts Outfits/Extras
    this._lkSlot = 0;
    this._renderLocker();
    outfit.subscribe(() => this._renderLocker(true));
  }

  /** Code-Feld unter Randomize/Redeem ein- und ausblenden */
  _lockerRedeemToggle(open) {
    const form = this.screens.locker.querySelector('#lk-redeem');
    const show = open ?? form.hidden;
    form.hidden = !show;
    const msg = form.querySelector('.lk__redeem-msg');
    if (show) {
      msg.textContent = auth.signedIn ? 'Enter your code to unlock exclusive gear.' : 'Sign in to redeem codes. Exclusive gear belongs to your account.';
      msg.className = 'lk__redeem-msg mono';
      const input = form.querySelector('input');
      input.disabled = !auth.signedIn;
      if (auth.signedIn) setTimeout(() => input.focus(), 30);
    }
    if (!form._bound) {
      form._bound = true;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = form.querySelector('input');
        if (!input.value.trim() || form._busy) return;
        form._busy = true;
        msg.textContent = 'Checking …';
        msg.className = 'lk__redeem-msg mono';
        const res = await auth.redeem(input.value);
        form._busy = false;
        if (res.ok) {
          // alles gleich anziehen
          const names = [];
          for (const it of res.items) {
            const [k, id] = it.split(':');
            if (!OUTFIT_OPTIONS[k]) continue;
            outfit.set(k, id);
            const o = OUTFIT_OPTIONS[k].options.find((x) => x.id === id);
            if (o) names.push(o.name);
          }
          msg.textContent = names.length ? `Unlocked: ${names.join(', ')}` : 'Unlocked.';
          msg.className = 'lk__redeem-msg mono is-ok';
          input.value = '';
          audio.play('confirm');
        } else {
          msg.textContent = { guest: 'Sign in to redeem codes.', invalid: 'This code does not exist.', used: 'This code was already used.' }[res.reason] || 'Could not redeem right now. Try again.';
          msg.className = 'lk__redeem-msg mono is-err';
          audio.play('deny');
        }
      });
      form.querySelector('input').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); });
    }
  }

  /** Teil öffnen: jede Option als eigenes 3D-Bild */
  _lockerOpen(part) {
    this._lkEdit = part;
    this._lkBuilt = null;
    this._renderLocker();
    const first = this.screens.locker.querySelector('.lk-opt.is-on') || this.screens.locker.querySelector('.lk-opt');
    this._focus(first, true);
    // Details beginnen oben (mit „← All“ sichtbar)
    const lk = this.screens.locker.querySelector('.lk');
    if (lk) requestAnimationFrame(() => { lk.scrollTop = 0; });
  }

  _lockerClose() {
    const part = this._lkEdit;
    this._lkEdit = null;
    this._renderLocker();
    this._focus(this.screens.locker.querySelector(`.lk-card[data-part="${part}"]`), true);
  }

  _lkImg(img, ids, frame) {
    const want = `${frame}:${JSON.stringify(ids)}`;
    if (img.dataset.want === want) return;
    img.dataset.want = want;
    partPreview(ids, frame).then((url) => {
      if (!url || img.dataset.want !== want) return;
      img.onload = () => { if (img.dataset.want === want) img.classList.add('is-on'); };
      img.src = url;
    }).catch((err) => console.warn('Locker preview', err));
  }

  _renderLocker(changed = false) {
    const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
    const scr = this.screens.locker;
    const ids = { ...outfit.ids };
    const home = scr.querySelector('.lk__home');
    const edit = scr.querySelector('.lk__edit');
    // Teil offen: Übersicht weg, Details an derselben Stelle (Zurück mit „← All“)
    // Neudesign: Reiter (Rider | Gear, darunter die Teile) bleiben, das offene Teil steht darunter
    home.hidden = !!this._lkEdit;
    edit.hidden = !this._lkEdit;
    for (const b of scr.querySelectorAll('.lk-grp')) b.classList.toggle('is-on', b.dataset.key === this._lkGroup);
    for (const st of scr.querySelectorAll('.lk__pills')) st.hidden = st.id !== (this._lkGroup === 'gear' ? 'lk-strip-gear' : 'lk-strip-rider');
    for (const b of scr.querySelectorAll('[data-action="lk-tab"]')) b.classList.toggle('is-on', b.dataset.key === this._lkTab);
    for (const c of scr.querySelectorAll('.lk-card')) c.classList.toggle('is-active', c.dataset.part === this._lkEdit);
    // Outfit-Presets: belegt / gerade an
    {
      const P = loadPresets();
      const now = JSON.stringify(outfit.ids);
      for (const b of scr.querySelectorAll('.lk-preset')) {
        const i = +b.dataset.slot;
        b.classList.toggle('is-full', !!P[i]);
        b.classList.toggle('is-sel', i === this._lkSlot);
        b.classList.toggle('is-wearing', !!P[i] && JSON.stringify(P[i]) === now);
      }
    }

    // Übersicht: Karten mit Bild, Name und Farbpunkt
    for (const card of scr.querySelectorAll('.lk-card')) {
      const c = LOCKER_PARTS[card.dataset.part];
      const k = c.sections[0][0];
      const opt = OUTFIT_OPTIONS[k].options[outfit.index(k)];
      let name = opt.name.replace(/^Helmet /, '');
      const style = c.sections.find(([sk]) => /Print$/.test(sk));
      if (style) {
        const so = OUTFIT_OPTIONS[style[0]].options[outfit.index(style[0])];
        if (so.exclusive) name = so.name;
        else if (so.kind) name = `${so.name} · ${name}`;
        if (!so.exclusive && c.cut && outfit.ids[c.cut] === 'baggy') name = `Baggy · ${name}`;
      }
      if (card.dataset.part === 'skis') {
        // Gear: Ski oder Snowboard (Karte heisst wie das gewählte Gerät)
        card.querySelector('.lk-card__label').textContent = outfit.ids.gear === 'board' ? 'Snowboard' : 'Skis';
        const so = OUTFIT_OPTIONS.skis.options[outfit.index('skis')];
        name = so ? so.name : name;
      }
      // Stöcke nur mit Ski
      card.hidden = card.dataset.part === 'poles' && outfit.ids.gear === 'board';
      card.querySelector('.lk-card__name').textContent = name;
      card.title = `${card.querySelector('.lk-card__label').textContent}: ${name}`;
      const styleOpt = style ? OUTFIT_OPTIONS[style[0]].options[outfit.index(style[0])] : null;
      card.querySelector('.lk-card__dot').style.background = styleOpt && styleOpt.exclusive ? 'linear-gradient(135deg, #141414 0 55%, #f2efe8 55%)'
        : opt.accent !== undefined ? `linear-gradient(135deg, ${hex(opt.color)} 0 55%, ${hex(opt.accent)} 55%)` : hex(opt.color);
    }

    // Karten links: Untertitel = was man trägt, Karte mit dem offenen Teil dunkel
    for (const sec of scr.querySelectorAll('.lkx__col--l .lkx-card')) {
      const cards = [...sec.querySelectorAll('.lk-card')];
      sec.querySelector('.lkx-card__s').textContent = cards.map((c) => c.querySelector('.lk-card__name').textContent).join(' · ');
      sec.classList.toggle('is-active', cards.some((c) => c.dataset.part === this._lkEdit));
    }

    // Teil offen: je Abschnitt (Farbe, Stil …) alle Optionen als 3D-Kacheln
    if (this._lkEdit) {
      const c = LOCKER_PARTS[this._lkEdit];
      edit.querySelector('.lk__edit-label').textContent = c.label;
      const body = edit.querySelector('.lk__edit-body');
      // Stil mit festen Farben (Miuch): Farbwahl zeigt nur eine Variante
      const fixedBy = (k) => {
        const style = c.sections.find(([sk]) => /Print$/.test(sk));
        if (!style || style[0] === k) return null;
        const so = OUTFIT_OPTIONS[style[0]].options[outfit.index(style[0])];
        return so.exclusive ? so : null;
      };
      if (this._lkEdit === 'poles' && ids.gear === 'board') { this._lkEdit = null; this._renderLocker(); return; }
      const builtKey = `${this._lkEdit}|${ids.gear}|${[...outfit.owned].join(',')}|${c.sections.map(([k]) => (fixedBy(k) ? 'fixed' : '')).join(',')}`;
      if (this._lkBuilt !== builtKey) {
        this._lkBuilt = builtKey;
        // Kein Schalter Normal | Baggy mehr (Wunsch des Besitzers): im Locker ist alles
        // normal geschnitten, baggy sind nur bestimmte Shop-Teile (fester Schnitt)
        const cutSw = c.cut ? `
          <div class="seg pk__seg lk__cut" role="tablist" aria-label="Cut">${OUTFIT_OPTIONS[c.cut].options.map((o) => `
            <button class="menu__item seg__btn" type="button" data-action="lk-cut" data-key="${c.cut}" data-value="${o.id}" role="tab">${o.name}</button>`).join('')}
          </div>` : '';
        // Snowboard-Stand nur, wenn Snowboard gewählt ist
        body.innerHTML = cutSw + c.sections.filter(([k]) => k !== 'stance' || ids.gear === 'board').map(([k, title, frame]) => {
          const fixed = fixedBy(k);
          if (fixed) {
            return `
          <div class="lk__opts-head mono">${title}</div>
          <div class="lk__opts">
            <button class="lk-opt is-on is-fixed" type="button" data-fixed="1" data-key="${k}" data-value="${ids[k]}" data-frame="${frame}" title="${fixed.name}">
              <span class="lk-opt__img"><span class="lk-opt__sw swatch swatch--${fixed.type}"></span><img alt="" draggable="false"></span>
              <span class="lk-opt__name">Black / White</span>
            </button>
          </div>`;
          }
          return `
          <div class="lk__opts-head mono">${title}</div>
          <div class="lk__opts">${outfit.available(k).map((o) => `
            <button class="lk-opt${o.exclusive ? ' is-exclusive' : ''}" type="button" data-key="${k}" data-value="${o.id}" data-frame="${frame}" title="${o.name}">
              <span class="lk-opt__img"><span class="lk-opt__sw swatch${o.type ? ` swatch--${o.type}` : ''}${o.accent !== undefined ? ' swatch--split' : ''}" style="${o.color != null ? `background-color:#${o.color.toString(16).padStart(6, '0')};` : ''}${o.accent !== undefined ? `--accent:#${o.accent.toString(16).padStart(6, '0')};` : ''}"></span><img alt="" draggable="false"></span>
              <span class="lk-opt__name">${o.name.replace(/^Helmet /, '')}</span>
            </button>`).join('')}</div>`;
        }).join('');
      }
      for (const b of body.querySelectorAll('[data-action="lk-cut"]')) b.classList.toggle('is-on', ids[b.dataset.key] === b.dataset.value);
      for (const btn of body.querySelectorAll('.lk-opt')) {
        const k = btn.dataset.key;
        const on = btn.dataset.fixed ? true : ids[k] === btn.dataset.value;
        btn.classList.toggle('is-on', on);
        this._lkImg(btn.querySelector('img'), { ...ids, [k]: btn.dataset.value }, btn.dataset.frame);
      }
      const k0 = c.sections[0][0];
      const f0 = fixedBy(k0);
      edit.querySelector('.lk__edit-name').textContent = `Wearing: ${f0 ? f0.name : OUTFIT_OPTIONS[k0].options[outfit.index(k0)].name.replace(/^Helmet /, '')}`;
    }
    if (changed) {
      const saved = scr.querySelector('#lk-saved');
      if (saved) { saved.classList.remove('is-flash'); void saved.offsetWidth; saved.classList.add('is-flash'); }
    }
  }

  // ------------------------------------------------------------------------
  // Account
  // ------------------------------------------------------------------------

  _bindAccount() {
    const scr = this.screens.account;
    this.accMode = 'signup';
    this._accBusy = false;
    const form = scr.querySelector('#acc-form');
    const nameInput = form.elements.username;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitAccount();
    });

    // Name live auf den Rider Pass schreiben, Verfügbarkeit prüfen
    let checkTimer = 0;
    nameInput.addEventListener('input', () => {
      nameInput.value = nameInput.value.replace(/[^A-Za-z0-9_]/g, '');
      this._renderPassName(nameInput.value);
      const hint = scr.querySelector('#acc-name-hint');
      hint.className = 'field__hint mono';
      hint.textContent = '3–16 letters, numbers or _';
      clearTimeout(checkTimer);
      const name = nameInput.value;
      if (!USERNAME_RE.test(name) || !auth.client) return;
      checkTimer = setTimeout(async () => {
        const free = await auth.nameAvailable(name);
        if (nameInput.value !== name || free === null) return;
        hint.className = `field__hint mono ${free ? 'is-ok' : 'is-bad'}`;
        hint.textContent = free ? `${name} is free` : `${name} is taken`;
      }, 400);
    });

    auth.subscribe(() => this._renderAccount());
    stats.subscribe(() => this._renderAccount());
    // Presets vom Konto geladen: Locker neu zeichnen, falls offen
    window.addEventListener('steezers:presets', () => { if (this.current === 'locker') this._renderLocker(); });
    // neues Outfit → Profilbild im Dock gleich mitziehen
    outfit.subscribe(() => { if (auth.signedIn) setPortrait(this.root.querySelector('#dock-avatar'), outfit.ids); });
    this._renderAccount();
  }

  _setAccMode(mode) {
    this.accMode = mode;
    const scr = this.screens.account;
    for (const b of scr.querySelectorAll('.seg__btn')) b.classList.toggle('is-on', b.dataset.mode === mode);
    scr.querySelector('[data-only="signup"]').hidden = mode !== 'signup';
    scr.querySelector('input[name="password"]').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    scr.querySelector('#acc-submit-label').textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    scr.querySelector('#acc-submit-sub').textContent = mode === 'signup' ? 'Free' : 'Welcome back';
    this._accMsg('');
    audio.play('tick');
  }

  _accMsg(text, kind = '') {
    const el = this.screens.account.querySelector('#acc-msg');
    el.textContent = text;
    el.className = `acc__msg mono${kind ? ` is-${kind}` : ''}`;
  }

  async _submitAccount() {
    if (this._accBusy) return;
    const form = this.screens.account.querySelector('#acc-form');
    const username = form.elements.username.value.trim();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!auth.configured) {
      this._accMsg('Accounts are not switched on yet.', 'bad');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      this._accMsg('Enter a valid email.', 'bad');
      return;
    }
    if (this.accMode === 'signup' ? password.length < 6 : !password) {
      this._accMsg(this.accMode === 'signup' ? 'Password needs at least 6 characters.' : 'Enter your password.', 'bad');
      return;
    }
    const btn = form.querySelector('.acc__submit');
    this._accBusy = true;
    btn.classList.add('is-busy');
    this._accMsg(this.accMode === 'signup' ? 'Creating your rider …' : 'Signing in …');
    const res = this.accMode === 'signup'
      ? await auth.signUp({ username, email, password })
      : await auth.signIn({ email, password });
    this._accBusy = false;
    btn.classList.remove('is-busy');
    if (!res.ok) {
      this._accMsg(res.error, 'bad');
      audio.play('deny');
      return;
    }
    audio.play('confirm');
    form.elements.password.value = '';
    if (res.confirm) {
      this._accMsg('Check your email and click the link, then sign in.', 'ok');
      this._setAccMode('signin');
      this._accMsg('Check your email and click the link, then sign in.', 'ok');
    } else {
      this._accMsg('');
    }
  }

  _renderPassName(name) {
    const el = this.screens.account.querySelector('#pass-name');
    el.textContent = name || 'Your name';
    el.classList.toggle('is-empty', !name);
  }

  /** Statistiken als Einträge für die Account-Seite */
  _statsHtml() {
    const s = stats.data;
    const n = (v) => Math.round(v || 0).toLocaleString('en-US');
    const rows = [
      ['Runs', n(s.runs)],
      ['Best run', n(s.bestRun)],
      ['Tricks landed', n(s.tricks)],
      ['Biggest combo', `×${n(s.bestCombo)}`],
      ['Airtime', `${n(s.airTime)} s`],
      ['Top speed', `${n(s.topSpeed)} km/h`],
      ['Rails & boxes', n(s.rails)],
      ['Distance', `${((s.distance || 0) / 1000).toFixed(1)} km`],
    ];
    return rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  }

  /** Alles, was vom Account abhängt: Leiste, Avatar-Schild, Account-Seite */
  _renderAccount() {
    const scr = this.screens.account;
    this._bindAccPop();
    const p = auth.signedIn ? auth.profile : null;
    const set = (sel, text) => { const el = this.root.querySelector(sel); if (el) el.textContent = text; };

    // Level-Box auf Home
    {
      const L = levelInfo(p ? p.xp : 0);
      set('#hub-level-num', String(p ? L.level : 1));
      set('#hub-level-xp', !p ? 'Sign in' : `Level ${L.level}`);
      const lvBox = this.root.querySelector('#hub-level');
      if (lvBox) lvBox.hidden = !p;
      if (lvBox) lvBox.title = !p ? 'Sign in to level up' : L.max ? 'Max level' : `${fmtXp(L.need - L.into)} XP to level ${L.level + 1}`;
      const fill = this.root.querySelector('#hub-level-fill');
      if (fill) fill.style.width = `${Math.round((p ? L.progress : 0) * 100)}%`;
    }

    // In der Leiste ist das Konto am Fahrerportrait erkennbar.
    const dockBtn = this.root.querySelector('.dock__account');
    dockBtn.classList.toggle('is-in', Boolean(p));
    dockBtn.setAttribute('aria-label', p ? `Account: ${p.username}` : 'Sign in');
    set('#dock-account', auth.status === 'loading' ? '…' : 'Sign in');
    // Dock: eigener Kopf im aktuellen Skin
    if (p) setPortrait(this.root.querySelector('#dock-avatar'), outfit.ids);
    else clearPortrait(this.root.querySelector('#dock-avatar'));

    // Schild unter dem Avatar im Hauptmenü
    set('.avatar__name', p ? p.username : 'Guest');

    // Account-Seite
    scr.querySelector('#acc-guest').hidden = Boolean(p);
    scr.querySelector('#acc-member').hidden = !p;
    scr.querySelector('#acc-pass').classList.toggle('is-member', Boolean(p));
    scr.classList.toggle('is-member', Boolean(p));
    set('#pass-stamp', p ? 'Member' : 'Guest');
    if (p) {
      set('#acc-eyebrow', 'Your account');
      set('#acc-title', `Hey ${p.username}`);
      set('#acc-lead', 'Your outfit, best runs, stats and level are saved. Every run earns XP. Add friends to compare, build your own parks and share them.');
      this._renderPassName(p.username);
      const lv = levelInfo(p.xp);
      set('#pass-level', String(lv.level));
      set('#pass-xptext', lv.max ? `Max level · ${fmtXp(lv.xp)} XP` : `${fmtXp(lv.into)} / ${fmtXp(lv.need)} XP to level ${lv.level + 1}`);
      set('#pass-since', new Date(p.created_at).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }));
      scr.querySelector('#pass-xp').style.width = `${Math.max(3, lv.progress * 100)}%`;
      const email = String(auth.user.email || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      const n = (v) => Math.round(v || 0).toLocaleString('en-US').replace(/,/g, ' ');
      const favId = favouritePark(stats.data);
      const fav = favId ? (lineById(favId) || {}).name || '' : '';
      const since = p.created_at ? new Date(p.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';
      // Kopf: Level, Steez, Mitglied seit, E-Mail klein
      scr.querySelector('#acc-chips').innerHTML = `
        <span class="acc__chip acc__chip--lv">Level <b>${lv.level}</b></span>
        <span class="acc__chip"><span class="sz-coin" aria-hidden="true">S</span><b>${auth.steez == null ? '—' : n(auth.steez)}</b></span>
        ${since ? `<span class="acc__chip mono">Since ${since}</span>` : ''}
        ${fav ? `<span class="hand acc__note">fav park: ${fav}</span>` : ''}
        <span class="acc__mail mono">${email}</span>`;
      // grosse Stat-Kacheln
      // nur ein paar Stats (Wunsch des Besitzers: einfache Seite)
      const sd = stats.data;
      scr.querySelector('#acc-stats').innerHTML = [
        ['Runs', n(sd.runs)], ['Best run', n(sd.bestRun)], ['Top speed', `${n(sd.topSpeed)} km/h`], ['Airtime', `${n(sd.airTime)} s`],
      ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
      // Bestwert pro Park, mit Foto
      scr.querySelector('#acc-parks').innerHTML = `<span class="acc__sub mono">Best runs</span><div class="acc__parkgrid">${LINES.map((l) => {
        const photo = l.photo || parkPhoto(l.id);
        const best = p.bests[l.id] || 0;
        return `<div class="acc__park">${photo ? `<img src="${photo}" alt="" loading="lazy">` : ''}<span><i class="mono">Park ${l.num}</i><b>${l.name}</b><em>${best ? n(best) : '—'}</em></span></div>`;
      }).join('')}</div>`;
    } else {
      set('#acc-eyebrow', 'Steezers account');
      set('#acc-title', 'Join the park');
      set('#acc-lead', auth.configured
        ? 'Sign in to keep your outfit, best runs and stats, add friends and ride in parties.'
        : 'Accounts are switching on soon.');

      set('#pass-level', '1');
      set('#pass-since', '—');
      set('#pass-xptext', 'Sign in to earn XP and level up');
      scr.querySelector('#pass-xp').style.width = '3%';
      this._renderPassName(scr.querySelector('input[name="username"]').value);
    }
  }

  _buildSettings() {
    const wrap = this.screens.settings.querySelector('#settings-rows');
    const nav = this.screens.settings.querySelector('#settings-nav');
    wrap.innerHTML = '';
    // Kategorien links (Controls ist ein Link auf die eigene Seite)
    const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    if (nav) {
      nav.innerHTML = SETTINGS_CATS.map((c) => `
        <button class="menu__item sp__tab" data-action="set-cat" data-cat="${c.id}">${icon(c.icon)}<b>${c.label}</b><span class="mono">${c.sub}</span></button>`).join('')
        + `<button class="menu__item sp__tab sp__tab--link" data-action="controls">${icon('<rect x="3" y="7" width="18" height="11" rx="3"/><path d="M7.5 10.5v4M5.5 12.5h4"/><circle cx="15.5" cy="11.5" r=".9"/><circle cx="17.8" cy="13.8" r=".9"/>')}<b>Controls</b><span class="mono">Keys · pad · touch</span><i aria-hidden="true">→</i></button>`;
    }
    SETTINGS_SCHEMA.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'row sp__row';
      row.tabIndex = 0;
      row.dataset.key = s.key;
      row.dataset.cat = s.cat || 'graphics';
      row.style.setProperty('--i', i);
      row.setAttribute('role', s.type === 'range' ? 'slider' : 'group');
      row.setAttribute('aria-label', s.label);
      row.innerHTML = `
        <span class="row__text"><span class="row__label">${s.label}</span>${s.desc ? `<span class="row__desc mono">${s.desc}</span>` : ''}</span>
        <span class="row__ctrl"></span>
        <span class="row__value mono"></span>`;
      wrap.appendChild(row);
    });
    this._setCat(this._settingsCat || SETTINGS_CATS[0].id);
    this._renderSettings();
    settings.subscribe(() => this._renderSettings());
  }

  /** Einstellungs-Kategorie zeigen (nur deren Zeilen sind sichtbar) */
  _setCat(id) {
    this._settingsCat = id;
    const scr = this.screens.settings;
    for (const r of scr.querySelectorAll('.sp__row')) r.hidden = r.dataset.cat !== id;
    for (const t of scr.querySelectorAll('.sp__tab[data-cat]')) t.classList.toggle('is-on', t.dataset.cat === id);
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
      .map((k) => (k === '/' || k === '+' ? `<span class="key-sep">${k}</span>` : `<span class="key${padStyle ? ' key--pad' : ''}">${k}</span>`))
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

    // Tastatur: frei belegbar (zwei Plätze je Aktion), darunter feste Tasten
    const kbActions = KEY_ACTIONS.filter((action) => action.ctx === 'ride');
    const kbGroups = [...new Set(kbActions.map((a) => a.group))];
    let kb = `<div class="board board--keys" style="--i:0">
      <div class="board__head"><span class="board__title">Keyboard</span><span class="mono">Click a key to change it</span></div>`;
    kbGroups.forEach((g, gi) => {
      kb += `<div class="board__group mono"><span>${g}</span><span>${pad2(gi + 1)}</span></div>`;
      for (const a of kbActions.filter((x) => x.group === g)) {
        const slots = input.keymap[a.id].map((code, i) => `<button class="key-edit menu__item${code ? '' : ' is-empty'}" data-action="key-edit" data-id="${a.id}" data-slot="${i}" aria-label="${a.label}, key ${i + 1}: ${keyLabel(code)}">${keyLabel(code)}</button>`).join('');
        kb += `<div class="bind mono"><span class="bind__action">${a.label}</span><span class="bind__keys">${slots}</span></div>`;
      }
    });
    kb += `<div class="board__group mono"><span>Fixed</span><span>${pad2(kbGroups.length + 1)}</span></div>
      <div class="bind mono"><span class="bind__action">Pause</span><span class="bind__keys">${keycaps(['Esc'], false)}</span></div>
      <div class="bind mono"><span class="bind__action">Look around (hold)</span><span class="bind__keys">${keycaps(['Right mouse'], false)}</span></div>
      <p class="keys-note mono">In the air, hold Push for a frontflip or Brake for a backflip. Tap a trick key to pop and flip the board, or hold it to keep flipping. Hold the Manual key plus a trick key in the air to grab the deck. Esc cancels a key edit, Delete clears it.</p>
    </div>`;
    // Touch (Handy/Tablet): eigene Tafel statt Tastatur
    const touch = `<div class="board" style="--i:0">
      <div class="board__head"><span class="board__title">Touch</span><span class="mono">Phone · tablet</span></div>
      ${[['Ground', [['Steer, push and brake', 'Left stick'], ['Charge (hold), ollie (release)', 'Ollie'], ['Pop and flip', 'Trick buttons']]],
        ['Air', [['Spin', 'Stick ←→'], ['Hold to frontflip or backflip', 'Stick ↑↓'], ['Hold to keep flipping the board', 'Trick buttons'], ['Switch the trick buttons to deck grabs', 'Grab']]],
        ['Rails & Ledges', [['Boardslide: hold while landing on it', 'LB'], ['Nose / tail grind', 'Stick ↑↓'], ['Lean sideways to drop off', 'Stick ←→'], ['Hop on the obstacle, ollie off at the end', 'Ollie']]],
        ['System', [['Pause', 'II'], ['Restart the run', '↺']]]]
        .map(([g, list], gi) => `<div class="board__group mono"><span>${g}</span><span>${pad2(gi + 1)}</span></div>${list.map(([a, k]) => `<div class="bind mono"><span class="bind__action">${a}</span><span class="bind__keys"><span class="key">${k}</span></span></div>`).join('')}`).join('')}
    </div>`;
    const isTouch = document.body.classList.contains('has-touch-ui');
    boards.innerHTML = isTouch ? touch + board('Controller', 'Board B', 'pad', true, 1) : kb + board('Controller', 'Board B', 'pad', true, 1);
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
