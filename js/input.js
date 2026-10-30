// ==========================================================================
// input.js – Tastatur & Gamepad
// Liefert Menü-Aktionen (up/down/left/right/confirm/back/any) und hält den
// Tastenzustand für das Spiel (ab Schritt 02).
// ==========================================================================

// Tastenbelegung – Grundlage für die Steuerungs-Infotafel.
// '/' trennt Alternativen, alle anderen Einträge sind einzelne Tasten.
export const BINDINGS = [
  { group: 'Boden', action: 'Beschleunigen / Abfahrtsposition', keys: ['W', '/', '↑'], pad: ['LS ↑'] },
  { group: 'Boden', action: 'Bremsen', keys: ['S', '/', '↓'], pad: ['LS ↓'] },
  { group: 'Boden', action: 'Carven', keys: ['A', 'D', '/', '←', '→'], pad: ['LS ←→'] },
  { group: 'Boden', action: 'Absprung laden (halten), Pop (loslassen)', keys: ['Leertaste'], pad: ['RT', '/', 'A'] },
  { group: 'Luft', action: 'Spin links / rechts', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'Luft', action: 'Frontflip / Backflip', keys: ['W', 'S'], pad: ['LS ↑↓'] },
  { group: 'Grabs', action: 'Mute (halten)', keys: ['J'], pad: ['X'] },
  { group: 'Grabs', action: 'Safety (halten)', keys: ['K'], pad: ['B'] },
  { group: 'Grabs', action: 'Japan (halten)', keys: ['L'], pad: ['Y'] },
  { group: 'Grabs', action: 'Tail (halten)', keys: ['I'], pad: ['RB'] },
  { group: 'Rails & Boxen', action: 'Slide (halten)', keys: ['Shift'], pad: ['LB'] },
  { group: 'Rails & Boxen', action: 'Balance halten', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'System', action: 'Respawn am letzten Feature', keys: ['R'], pad: ['Select'] },
  { group: 'System', action: 'Pause', keys: ['Esc'], pad: ['Start'] },
  { group: 'Menü', action: 'Wählen / Ändern', keys: ['↑', '↓', '←', '→'], pad: ['D-Pad', '/', 'LS'] },
  { group: 'Menü', action: 'Bestätigen / Zurück', keys: ['Enter', '/', 'Esc'], pad: ['A', '/', 'B'] },
];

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
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const STICK_THRESHOLD = 0.55;
const REPEAT_DELAY = 0.38;
const REPEAT_RATE = 0.11;

class Input {
  constructor() {
    this.listeners = new Set();
    this.keys = new Set();          // aktuell gedrückte Tasten (event.code)
    this.gamepad = null;            // letzter Gamepad-Snapshot
    this._padPrev = [];
    this._padDir = null;
    this._padRepeat = 0;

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

  _onKeyDown(e) {
    this.keys.add(e.code);
    // Tab bleibt nativ (Barrierefreiheit), Modifier-Kombis ignorieren
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const action = MENU_KEYS[e.code];
    if (!action) {
      if (!e.repeat && e.code !== 'Tab') this._emit('any', 'keyboard');
      return;
    }
    e.preventDefault();
    if (e.repeat && !REPEATABLE.has(action)) return;
    this._emit(action, 'keyboard');
  }

  /** Pro Frame aufrufen – Gamepad API hat keine Events für Tasten */
  poll(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    this.gamepad = pad;
    if (!pad) return;

    const pressed = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    const edge = (i) => pressed[i] && !this._padPrev[i];

    if (edge(PAD.A) || edge(PAD.START)) this._emit('confirm', 'gamepad');
    else if (edge(PAD.B)) this._emit('back', 'gamepad');
    else if (pressed.some((p, i) => p && !this._padPrev[i] && i < 12)) this._emit('any', 'gamepad');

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
}

export const input = new Input();
