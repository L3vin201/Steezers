// ==========================================================================
// input.js – Tastatur & Gamepad
// Liefert Menü-Aktionen (up/down/left/right/confirm/back/any) und den
// Steuerzustand fürs Fahren (gameControls).
// ==========================================================================

// Tastenbelegung – Grundlage für die Steuerungs-Infotafel.
// '/' trennt Alternativen, alle anderen Einträge sind einzelne Tasten.
export const BINDINGS = [
  { group: 'Ground', action: 'Accelerate / tuck (pole push when slow)', keys: ['W', '/', '↑'], pad: ['LS ↑'] },
  { group: 'Ground', action: 'Brake (skis sideways)', keys: ['S', '/', '↓'], pad: ['LS ↓'] },
  { group: 'Ground', action: 'Carve', keys: ['A', 'D', '/', '←', '→'], pad: ['LS ←→'] },
  { group: 'Ground', action: 'Charge jump (hold), pop (release)', keys: ['Space'], pad: ['RT', '/', 'A'] },
  { group: 'Air', action: 'Spin (hold) – release to stop clean', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'Air', action: 'Frontflip / backflip (hold) – release to stop', keys: ['W', 'S'], pad: ['LS ↑↓'] },
  { group: 'Grabs', action: 'Mute (hold)', keys: ['Q'], pad: ['X'] },
  { group: 'Grabs', action: 'Safety (hold)', keys: ['E'], pad: ['B'] },
  { group: 'Grabs', action: 'Japan (hold)', keys: ['F'], pad: ['Y'] },
  { group: 'Grabs', action: 'Tail (hold)', keys: ['C'], pad: ['RB'] },
  { group: 'Grabs', action: 'Iron Cross – tips crossed (hold)', keys: ['V'], pad: ['LT'] },
  { group: 'Rails & Boxes', action: 'Lock on: automatic – spin in the air for 270 On', keys: ['—'], pad: ['—'] },
  { group: 'Rails & Boxes', action: 'Swap 90° (tap twice = switch-up)', keys: ['A', 'D'], pad: ['LS ←→'] },
  { group: 'Rails & Boxes', action: 'Nose press / tail press (hold)', keys: ['W', 'S'], pad: ['LS ↑↓'] },
  { group: 'Rails & Boxes', action: 'Pop off – hold A/D for 270 Out', keys: ['Space'], pad: ['RT', '/', 'A'] },
  { group: 'System', action: 'Respawn at last feature', keys: ['R'], pad: ['Select'] },
  { group: 'System', action: 'Restart the run (hold 3 s)', keys: ['R'], pad: ['Select'] },
  { group: 'System', action: 'Take the lift after the finish / skip the ride', keys: ['E', '/', 'Space'], pad: ['D-Pad ↑', '/', 'A'] },
  { group: 'System', action: 'Change the camera on the lift', keys: ['C'], pad: ['Y'] },
  { group: 'System', action: 'Look around (hold) – let go to snap back', keys: ['Right mouse'], pad: ['RS'] },
  { group: 'System', action: 'Pause', keys: ['Esc'], pad: ['Start'] },
  { group: 'Menu', action: 'Select / change', keys: ['↑', '↓', '←', '→'], pad: ['D-Pad', '/', 'LS'] },
  { group: 'Menu', action: 'Confirm / back', keys: ['Enter', '/', 'Esc'], pad: ['A', '/', 'B'] },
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
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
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
    const k = (...codes) => codes.some((c) => this.keys.has(c));
    // Kurz angetippt (zwischen zwei Frames gedrückt und losgelassen) zählt
    // trotzdem einen Frame lang – wichtig für Swaps auf der Rail
    const kt = (...codes) => codes.some((c) => this.keys.has(c) || this.pressed.has(c));
    let steer = (kt('KeyD', 'ArrowRight') ? 1 : 0) - (kt('KeyA', 'ArrowLeft') ? 1 : 0);
    let pitch = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
    let jump = k('Space');
    let slide = k('ShiftLeft', 'ShiftRight');
    // Grabs links bei WASD: einhändig spielbar (rechte Hand an der Maus)
    let grab = k('KeyQ') ? 'mute' : k('KeyE') ? 'safety' : k('KeyF') ? 'japan' : k('KeyC') ? 'tail' : k('KeyV') ? 'cross' : null;
    let respawn = this.pressed.has('KeyR');
    let restartHold = k('KeyR');
    let lift = this.pressed.has('KeyE') || this.pressed.has('Enter') || this.pressed.has('NumpadEnter');
    // Überspringen (Liftfahrt): jeder dieser Tastendrücke, auch ganz kurz angetippt
    let skip = lift || this.pressed.has('Space');
    let pause = this.pressed.has('Escape');
    let cam = this.pressed.has('KeyC');
    let lookX = 0;
    let lookY = 0;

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
      slide = slide || b[PAD.LB];
      if (!grab) grab = b[PAD.X] ? 'mute' : b[PAD.B] ? 'safety' : b[PAD.Y] ? 'japan' : b[PAD.RB] ? 'tail' : b[PAD.LT] ? 'cross' : null;
      respawn = respawn || this.padEdges[PAD.SELECT];
      restartHold = restartHold || !!b[PAD.SELECT];
      lift = lift || this.padEdges[PAD.UP];
      skip = skip || lift || this.padEdges[PAD.A];
      pause = pause || this.padEdges[PAD.START];
      cam = cam || this.padEdges[PAD.Y];
      // rechter Stick: umschauen (losgelassen → Kamera zurück)
      lookX = dz(pad.axes[2] || 0);
      lookY = dz(pad.axes[3] || 0);
    }
    return { steer, pitch, jump: !!jump, slide: !!slide, grab, respawn: !!respawn, restartHold: !!restartHold, pause: !!pause, lift: !!lift, skip: !!skip, cam: !!cam, lookX, lookY };
  }
}

export const input = new Input();
