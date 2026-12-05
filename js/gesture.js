// ==========================================================================
// gesture.js – Tricks mit Gesten (Wunsch des Besitzers, Idee aus Skate-Spielen)
//
// Linke Maustaste gedrückt halten und ziehen, oder rechter Stick am Controller:
//   runter ziehen           = in die Knie (Ollie laden)
//   dann nach oben          = Ollie
//   nach oben-links/-rechts = Kickflip / Heelflip
//   nach links/rechts       = Pop Shove-it
//   Halbkreis über links    = 360 Flip, über rechts = Varial Flip
// Die Tasten (Leertaste, Q/E/F/C/V) bleiben wie sie sind.
// ==========================================================================

const DOWN = -0.55;     // Stick-y unter diesem Wert = geladen
const FLICK = 0.6;      // Auslenkung für eine Richtung
const MOUSE_R = 70;     // px Ziehweg = voller Ausschlag

class Gesture {
  constructor() {
    this.x = 0;
    this.y = 0;          // +1 = oben
    this.loaded = false;
    this.path = 0;       // durchlaufene Seite beim Halbkreis: -1 links, 1 rechts
    this.side = 0;
    this.out = null;     // fertige Geste für dieses Bild: { slot|null }
    this._mouse = null;
    this.enabled = () => false;
  }

  /** Maus anschliessen (canvas = Spielfläche, enabled() = gerade am Fahren) */
  attach(canvas, enabled) {
    this.enabled = enabled;
    // am Fenster: das HUD liegt über der Spielfläche; Klicks auf Knöpfe/Lodge zählen nicht
    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.enabled()) return;
      if (e.target && e.target.closest && e.target.closest('button, a, input, textarea, select, [role="dialog"], .lx, .cchat')) return;
      this._mouse = { x0: e.clientX, y0: e.clientY, x: 0, y: 0 };
    });
    window.addEventListener('mousemove', (e) => {
      const m = this._mouse;
      if (!m) return;
      const dx = (e.clientX - m.x0) / MOUSE_R;
      const dy = -(e.clientY - m.y0) / MOUSE_R;
      const len = Math.hypot(dx, dy);
      // Mauszeiger bleibt am Rand hängen: Startpunkt mitziehen (wie ein Stick)
      if (len > 1) { m.x0 += (dx - dx / len) * MOUSE_R; m.y0 -= (dy - dy / len) * MOUSE_R; }
      m.x = len > 1 ? dx / len : dx;
      m.y = len > 1 ? dy / len : dy;
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this._mouse = null; });
    window.addEventListener('blur', () => { this._mouse = null; });
  }

  /**
   * Einmal pro Bild: Stick (x, y oben +) des Controllers. Liefert
   * { jump, release, slot }: jump = gerade geladen, release = Pop in diesem Bild.
   */
  update(padX = 0, padY = 0) {
    const m = this._mouse;
    let x = padX, y = padY;
    if (m && Math.hypot(m.x, m.y) > Math.hypot(x, y)) { x = m.x; y = m.y; }
    this.x = x; this.y = y;
    const r = Math.hypot(x, y);
    const res = { jump: false, release: false, slot: null };
    if (!this.loaded) {
      if (y < DOWN && Math.abs(x) < 0.6) { this.loaded = true; this.side = 0; this._centerT = null; }
      return Object.assign(res, { jump: this.loaded });
    }
    // geladen: unterwegs merken, ob die Bewegung über eine Seite geht (Halbkreis)
    if (r > FLICK && Math.abs(x) > 0.7 && y < 0.35) this.side = this.side || Math.sign(x);
    const ang = Math.atan2(x, y) * 180 / Math.PI;   // 0 = oben, + = rechts
    // über eine Seite gekommen: erst oben (Halbkreis fertig) auslösen
    if (r > FLICK && y > (this.side ? 0.7 : 0.3)) {
      this.loaded = false;
      res.release = true;
      if (this.side) res.slot = this.side < 0 ? 'tail' : 'cross';   // 360 Flip / Varial Flip
      else if (ang < -22) res.slot = 'mute';      // Kickflip
      else if (ang > 22) res.slot = 'japan';      // Heelflip
      return res;
    }
    // Mitte nur, wenn man dort kurz bleibt (auf dem Weg nach oben streift man sie)
    const now = performance.now();
    if (r < 0.3) this._centerT ??= now;
    else this._centerT = null;
    const rested = this._centerT != null && now - this._centerT > 110;
    // seitlich geschnippt und zurück zur Mitte (nicht weiter nach oben): Shove-it
    if (this.side && rested) {
      this.loaded = false;
      res.release = true;
      res.slot = 'safety';
      return res;
    }
    // losgelassen ohne Richtung: einfacher Ollie (verzeiht ungenaue Gesten)
    if (rested && !this.side) {
      this.loaded = false;
      res.release = true;
      return res;
    }
    res.jump = true;
    return res;
  }

  get active() { return this.loaded || !!this._mouse; }
}

export const gesture = new Gesture();
