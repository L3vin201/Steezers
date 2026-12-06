// ==========================================================================
// input.js – Tastatur & Gamepad
// Liefert Menü-Aktionen (up/down/left/right/confirm/back/any) und den
// Steuerzustand fürs Fahren (gameControls).
// ==========================================================================

import { touch } from './touch.js';
import { gesture } from './gesture.js';

// Tastenbelegung – Grundlage für die Steuerungs-Infotafel.
// '/' trennt Alternativen, alle anderen Einträge sind einzelne Tasten.
export const BINDINGS = [
  { group: 'Ground', action: 'Push (kick push to get speed)', keys: ['W', '/', '↑'], pad: ['LS ↑'] },
  { group: 'Ground', action: 'Brake (powerslide)', keys: ['S', '/', '↓'], pad: ['LS ↓'] },
  { group: 'Ground', action: 'Turn', keys: ['A', 'D', '/', '←', '→'], pad: ['LS ←→'] },
  { group: 'Ground', action: 'Ollie: crouch (hold), pop (release)', keys: ['Space'], pad: ['RT', '/', 'A'] },
  { group: 'Ground', action: 'Hold for manuals: forward = nose, back = rear. Steer once to pivot 180°.', keys: ['Shift'], pad: ['LB'] },
  { group: 'Ground', action: 'In a bowl: hold forward while you ollie up the wall to pop out onto the deck', keys: ['W', '+', 'Space'], pad: ['LS ↑', '+', 'RT'] },
  { group: 'Ground', action: 'Step off and carry the board · drop it and ride on', keys: ['G'], pad: ['LS click'] },
  { group: 'Walking', action: 'Walk (hold Shift to run), turn with A / D', keys: ['W', '+', 'Shift'], pad: ['LS', '+', 'LB'] },
  { group: 'Air', action: 'Wind up before the ollie, steer to spin', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'Air', action: 'Hold to frontflip or backflip', keys: ['W', '/', 'S'], pad: ['LS ↑↓'] },
  { group: 'Flip tricks', action: 'Tap to pop and flip, hold to keep flipping', keys: ['—'], pad: ['—'] },
  { group: 'Flick tricks', action: 'Hold left mouse / right stick: pull down to crouch, flick up = ollie', keys: ['Left mouse'], pad: ['RS'] },
  { group: 'Flick tricks', action: 'Down, then up-left = kickflip, up-right = heelflip', keys: ['Left mouse'], pad: ['RS'] },
  { group: 'Flick tricks', action: 'Down, then left or right and back = pop shove-it', keys: ['Left mouse'], pad: ['RS'] },
  { group: 'Flick tricks', action: 'Half circle over left = 360 flip, over right = varial flip', keys: ['Left mouse'], pad: ['RS'] },
  { group: 'Flip tricks', action: 'Kickflip', keys: ['Q'], pad: ['X'] },
  { group: 'Flip tricks', action: 'Pop Shove-it', keys: ['E'], pad: ['B'] },
  { group: 'Flip tricks', action: 'Heelflip', keys: ['F'], pad: ['Y'] },
  { group: 'Flip tricks', action: '360 Flip', keys: ['C'], pad: ['RB'] },
  { group: 'Flip tricks', action: 'Varial Flip', keys: ['V'], pad: ['LT'] },
  { group: 'Grabs', action: 'Hold Shift or LB + a trick button in the air (Indy, Melon, Method, Tail Grab, Stalefish)', keys: ['Shift', '+', 'Q / E / F / C / V'], pad: ['LB', '+', 'X / B / Y / RB / LT'] },
  { group: 'Rails & Ledges', action: 'Ollie onto the rail or ledge edge, straight for a grind or sideways for a slide', keys: ['—'], pad: ['—'] },
  { group: 'Rails & Ledges', action: 'Hold while landing on it: slide with the long side of the board (boardslide)', keys: ['Shift'], pad: ['LB'] },
  { group: 'Rails & Ledges', action: 'On the obstacle: forward = nose (nosegrind / noseslide), back = tail (5-0 / tailslide)', keys: ['W', '/', 'S'], pad: ['LS ↑↓'] },
  { group: 'Rails & Ledges', action: 'Lean sideways to drop off', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'Rails & Ledges', action: 'Hop on the obstacle (release), ollie off at the end', keys: ['Space'], pad: ['RT', '/', 'A'] },
  { group: 'System', action: 'Restart the run', keys: ['R'], pad: ['Select'] },
  { group: 'System', action: 'Look around (hold, let go to snap back)', keys: ['Right mouse'], pad: ['RS press + move'] },
  { group: 'System', action: 'Pause', keys: ['Esc'], pad: ['Start'] },
  { group: 'Menu', action: 'Select / change', keys: ['↑', '↓', '←', '→'], pad: ['D-Pad', '/', 'LS'] },
  { group: 'Menu', action: 'Confirm / back', keys: ['Enter', '/', 'Esc'], pad: ['A', '/', 'B'] },
];

// --------------------------------------------------------------------------
// Frei belegbare Tasten (Tastatur). Je Aktion zwei Plätze; gespeichert im
// Browser. Gruppe 'ride' und 'base' sind getrennt: dieselbe Taste darf in
// beiden vorkommen (z. B. E = Safety-Grab beim Fahren, Lift im Ziel).
// --------------------------------------------------------------------------
export const KEY_ACTIONS = [
  { id: 'forward', group: 'Riding', ctx: 'ride', label: 'Push', def: ['KeyW', 'ArrowUp'] },
  { id: 'back', group: 'Riding', ctx: 'ride', label: 'Brake', def: ['KeyS', 'ArrowDown'] },
  { id: 'left', group: 'Riding', ctx: 'ride', label: 'Turn / spin / swap left', def: ['KeyA', 'ArrowLeft'] },
  { id: 'right', group: 'Riding', ctx: 'ride', label: 'Turn / spin / swap right', def: ['KeyD', 'ArrowRight'] },
  { id: 'jump', group: 'Riding', ctx: 'ride', label: 'Ollie: crouch (hold), pop (release)', def: ['Space', null] },
  { id: 'butter', group: 'Riding', ctx: 'ride', label: 'Manual on ground · grab modifier in air', def: ['ShiftLeft', 'ShiftRight'] },
  { id: 'mute', group: 'Flip tricks', ctx: 'ride', label: 'Kickflip', def: ['KeyQ', null] },
  { id: 'safety', group: 'Flip tricks', ctx: 'ride', label: 'Pop Shove-it', def: ['KeyE', null] },
  { id: 'japan', group: 'Flip tricks', ctx: 'ride', label: 'Heelflip', def: ['KeyF', null] },
  { id: 'tail', group: 'Flip tricks', ctx: 'ride', label: '360 Flip', def: ['KeyC', null] },
  { id: 'cross', group: 'Flip tricks', ctx: 'ride', label: 'Varial Flip', def: ['KeyV', null] },
  { id: 'carry', group: 'Riding', ctx: 'ride', label: 'Step off · carry board / put it down', def: ['KeyG', null] },
  { id: 'respawn', group: 'System', ctx: 'ride', label: 'Restart run', def: ['KeyR', null] },
];
// fest belegt (nicht änderbar)
const RESERVED = new Set(['Escape', 'Tab', 'MetaLeft', 'MetaRight']);
const KEYMAP_STORAGE = 'steezers.keys.v1';
const GRAB_IDS = ['mute', 'safety', 'japan', 'tail', 'cross'];

/** Lesbarer Name einer Taste (event.code) */
export function keyLabel(code) {
  if (!code) return '—';
  const named = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Num Enter',
    ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
    Backspace: 'Backspace', CapsLock: 'Caps', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
    BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', IntlBackslash: '<',
  };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

function defaultKeymap() {
  const m = {};
  for (const a of KEY_ACTIONS) m[a.id] = [...a.def];
  return m;
}

/** Gespeicherte Belegung prüfen (unbekannte Aktionen/Werte fallen weg) */
function cleanKeymap(raw) {
  const m = defaultKeymap();
  if (raw && typeof raw === 'object') {
    for (const a of KEY_ACTIONS) {
      const v = raw[a.id];
      if (Array.isArray(v) && v.length === 2) m[a.id] = v.map((c) => (typeof c === 'string' && c && c.length < 32 ? c : null));
    }
  }
  return m;
}

function loadKeymap() {
  try {
    return cleanKeymap(JSON.parse(localStorage.getItem(KEYMAP_STORAGE) || 'null'));
  } catch (err) {
    return defaultKeymap(); // Speicher gesperrt oder kaputt: Standard
  }
}

// Tastatur → Menü-Aktion
const MENU_KEYS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Enter: 'confirm', NumpadEnter: 'confirm', Space: 'confirm',
  Escape: 'back', Backspace: 'back',
};

const REPEATABLE = new Set(['up', 'down', 'left', 'right']);

// Standard-Gamepad-Layout (W3C "standard" mapping)
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD_TRICKS = [[PAD.X, 'mute'], [PAD.B, 'safety'], [PAD.Y, 'japan'], [PAD.RB, 'tail'], [PAD.LT, 'cross']];
const STICK_THRESHOLD = 0.55;
const STICK_DEADZONE = 0.26; // grosszügig: alte Controller driften oft um 0.2
const REPEAT_DELAY = 0.38;
const REPEAT_RATE = 0.11;

class Input {
  constructor() {
    this.listeners = new Set();
    this.keys = new Set();          // aktuell gedrückte Tasten (event.code)
    this.pressed = new Set();       // in diesem Frame neu gedrückt
    this.gamepad = null;            // letzter Gamepad-Snapshot
    this.padButtons = [];           // gedrückt (bool je Taste)
    this.padEdges = [];             // in diesem Frame neu gedrückt
    this._padPrev = [];
    this._padDir = null;
    this._padRepeat = 0;
    this.keymap = loadKeymap();
    this._capture = null;           // wartet auf eine neue Taste (Steuerung belegen)
    this._keyListeners = new Set();  // Belegung geändert (Konto speichert sie)

    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Menü-Aktionen abonnieren. fn(action, source) */
  onMenu(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  isDown(code) {
    return this.keys.has(code);
  }

  _emit(action, source) {
    for (const fn of this.listeners) fn(action, source);
  }

  // ----- Tastenbelegung --------------------------------------------------

  /** Codes einer Aktion */
  codes(id) { return (this.keymap[id] || []).filter(Boolean); }

  _saveKeymap(fromAccount = false) {
    try { localStorage.setItem(KEYMAP_STORAGE, JSON.stringify(this.keymap)); } catch (err) { /* egal */ }
    for (const fn of this._keyListeners) fn(this.keymap, fromAccount);
  }

  /** Änderungen der Belegung abonnieren: fn(keymap, fromAccount) */
  onKeys(fn) {
    this._keyListeners.add(fn);
    return () => this._keyListeners.delete(fn);
  }

  /** Belegung vom Konto übernehmen (beim Anmelden auf einem anderen Gerät) */
  applyKeymap(raw) {
    this.keymap = cleanKeymap(raw);
    this._saveKeymap(true);
  }

  /** Ist es noch die Standardbelegung? */
  get keysAreDefault() {
    const d = defaultKeymap();
    return KEY_ACTIONS.every((a) => this.keymap[a.id][0] === d[a.id][0] && this.keymap[a.id][1] === d[a.id][1]);
  }

  /** Taste auf Platz slot (0/1) einer Aktion legen; null = leeren */
  setKey(id, slot, code) {
    const act = KEY_ACTIONS.find((a) => a.id === id);
    if (!act) return;
    if (code) {
      // dieselbe Taste im selben Zusammenhang nur einmal: anderswo entfernen
      for (const a of KEY_ACTIONS) {
        if (a.ctx !== act.ctx) continue;
        this.keymap[a.id] = this.keymap[a.id].map((c, i) => (c === code && !(a.id === id && i === slot) ? null : c));
      }
    }
    this.keymap[id][slot] = code || null;
    this._saveKeymap();
  }

  resetKeys() {
    this.keymap = defaultKeymap();
    this._saveKeymap();
  }

  /** Nächste gedrückte Taste abfangen: fn(code) – null bei Esc (abbrechen) */
  captureKey(fn) { this._capture = fn; }
  cancelCapture() { this._capture = null; }

  _onKeyDown(e) {
    if (this._capture) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const fn = this._capture;
      this._capture = null;
      if (e.code === 'Escape') fn(null, 'cancel');
      else if (e.code === 'Delete') fn(null, 'clear');
      else if (RESERVED.has(e.code)) fn(null, 'cancel');
      else fn(e.code, 'set');
      return;
    }
    // In Textfeldern (Account-Formular) tippt man – keine Menü-/Spieltasten.
    // Nur Esc bleibt "zurück".
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && e.code !== 'Escape') return;
    this.keys.add(e.code);
    if (!e.repeat) this.pressed.add(e.code);
    // Tab bleibt nativ (Barrierefreiheit), Modifier-Kombis ignorieren
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Shift/Leertaste/Pfeile sollen die Seite nie scrollen
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    const action = MENU_KEYS[e.code];
    if (!action) {
      if (!e.repeat && e.code !== 'Tab') this._emit('any', 'keyboard');
      return;
    }
    e.preventDefault();
    if (e.repeat && !REPEATABLE.has(action)) return;
    this._emit(action, 'keyboard');
  }

  /** Am Anfang jedes Frames aufrufen – Gamepad API hat keine Events */
  poll(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    this.gamepad = pad;
    if (!pad) {
      this.padButtons = [];
      this.padEdges = [];
      return;
    }

    const pressed = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    this.padButtons = pressed;
    this.padEdges = pressed.map((p, i) => p && !this._padPrev[i]);
    const edge = (i) => this.padEdges[i];

    if (edge(PAD.A) || edge(PAD.START)) this._emit('confirm', 'gamepad');
    else if (edge(PAD.B)) this._emit('back', 'gamepad');
    else if (this.padEdges.some((p, i) => p && i < 12)) this._emit('any', 'gamepad');

    // Richtung: D-Pad oder linker Stick, mit Tasten-Wiederholung
    const lx = pad.axes[0] || 0;
    const ly = pad.axes[1] || 0;
    let dir = null;
    if (pressed[PAD.UP] || ly < -STICK_THRESHOLD) dir = 'up';
    else if (pressed[PAD.DOWN] || ly > STICK_THRESHOLD) dir = 'down';
    else if (pressed[PAD.LEFT] || lx < -STICK_THRESHOLD) dir = 'left';
    else if (pressed[PAD.RIGHT] || lx > STICK_THRESHOLD) dir = 'right';

    if (dir !== this._padDir) {
      this._padDir = dir;
      this._padRepeat = REPEAT_DELAY;
      if (dir) this._emit(dir, 'gamepad');
    } else if (dir) {
      this._padRepeat -= dt;
      if (this._padRepeat <= 0) {
        this._padRepeat = REPEAT_RATE;
        this._emit(dir, 'gamepad');
      }
    }

    this._padPrev = pressed;
  }

  /** Am Ende jedes Frames aufrufen */
  endFrame() {
    this.pressed.clear();
  }

  /** Alle "gerade gedrückt"-Zustände verwerfen (z. B. nach dem Schliessen der Pause) */
  consume() {
    this.pressed.clear();
    this.padEdges = this.padEdges.map(() => false);
  }

  /**
   * Steuerzustand fürs Fahren – Tastatur und Controller zusammengeführt.
   * steer: -1 (links) .. 1 (rechts), pitch: -1 (zurück/bremsen) .. 1 (vor/Hocke)
   */
  gameControls() {
    // Belegung aus der Steuerung (frei änderbar)
    const held = (id) => this.codes(id).some((c) => this.keys.has(c));
    // Kurz angetippt (zwischen zwei Frames gedrückt und losgelassen) zählt
    // trotzdem einen Frame lang – wichtig für Swaps auf der Rail
    const tapped = (id) => this.codes(id).some((c) => this.keys.has(c) || this.pressed.has(c));
    const hit = (id) => this.codes(id).some((c) => this.pressed.has(c));
    let steer = (tapped('right') ? 1 : 0) - (tapped('left') ? 1 : 0);
    let pitch = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0);
    let jump = held('jump');
    let jumpTap = hit('jump');
    let slide = held('butter');
    // Grabs: welche gehalten werden (Tastatur + Controller), in der Reihenfolge
    // des Drückens – der erste ist der Haupt-Grab, ein zweiter = Double Grab
    const grabHeld = new Set(GRAB_IDS.filter(tapped));
    let flipTap = GRAB_IDS.find(hit) ?? null;
    let restartTap = hit('respawn');
    let carryTap = hit('carry');
    // Überspringen (Liftfahrt): jeder dieser Tastendrücke, auch ganz kurz angetippt
    let pause = this.pressed.has('Escape');
    let lookX = 0;
    let lookY = 0;
    let padGX = 0;
    let padGY = 0;

    const pad = this.gamepad;
    if (pad) {
      const dz = (v) => (Math.abs(v) < STICK_DEADZONE ? 0 : (v - Math.sign(v) * STICK_DEADZONE) / (1 - STICK_DEADZONE));
      const lx = dz(pad.axes[0] || 0);
      const ly = dz(pad.axes[1] || 0);
      const b = this.padButtons;
      if (b[PAD.LEFT]) steer = -1;
      if (b[PAD.RIGHT]) steer = 1;
      if (Math.abs(lx) > Math.abs(steer)) steer = lx;
      if (Math.abs(ly) > Math.abs(pitch)) pitch = -ly;
      jump = jump || b[PAD.A] || b[PAD.RT];
      jumpTap = jumpTap || this.padEdges[PAD.A] || this.padEdges[PAD.RT];
      slide = slide || b[PAD.LB];
      for (const [button, slot] of PAD_TRICKS) {
        if (b[button] || this.padEdges[button]) grabHeld.add(slot);
        if (this.padEdges[button]) flipTap ??= slot;
      }
      restartTap = restartTap || this.padEdges[PAD.SELECT];
      carryTap = carryTap || this.padEdges[10];   // linken Stick drücken (L3)
      pause = pause || this.padEdges[PAD.START];
      // rechter Stick: Trick-Gesten (gesture.js); umschauen nur mit gedrücktem Stick (R3)
      if (b[11]) {
        lookX = dz(pad.axes[2] || 0);
        lookY = dz(pad.axes[3] || 0);
      } else {
        padGX = dz(pad.axes[2] || 0);
        padGY = -dz(pad.axes[3] || 0);
      }
    }
    // Gesten (Maus links ziehen / rechter Stick): laden = Hocke, Schnipp = Pop + Flip
    const g = gesture.update(padGX, padGY);
    if (g.jump) jump = true;
    if (g.release) {
      jump = false;
      if (g.slot) flipTap = g.slot;
    }
    // Touch (Handy/Tablet): Stick wie der linke Controller-Stick
    if (touch.on) {
      if (Math.abs(touch.steer) > Math.abs(steer)) steer = touch.steer;
      if (Math.abs(touch.pitch) > Math.abs(pitch)) pitch = touch.pitch;
      jump = jump || touch.jump;
      if (touch.grab) grabHeld.add(touch.grab);
      const e = touch.edges;
      jumpTap = jumpTap || e.has('jump');
      for (const slot of GRAB_IDS) if (e.has(slot)) grabHeld.add(slot);
      flipTap ??= GRAB_IDS.find((slot) => e.has(slot)) ?? null;
      restartTap = restartTap || e.has('restart');
      carryTap = carryTap || e.has('carry');
      pause = pause || e.has('pause');
    }
    // Reihenfolge merken: neu gedrückte hinten anhängen, losgelassene raus
    this._grabSeq = (this._grabSeq || []).filter((g) => grabHeld.has(g));
    for (const g of grabHeld) if (!this._grabSeq.includes(g)) this._grabSeq.push(g);
    const grab = this._grabSeq[0] || null;
    const grab2 = this._grabSeq[1] || null;
    return { steer, pitch, jump: !!jump, jumpTap: !jump && !!jumpTap, slide: !!slide, grabMode: !!(slide || (touch.on && touch.grabMode)), grab, grab2, flipTap, restartTap: !!restartTap, carryTap: !!carryTap, pause: !!pause, lookX, lookY };
  }
}

export const input = new Input();
