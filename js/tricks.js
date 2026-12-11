// ==========================================================================
// tricks.js – Trick-Erkennung und Style-Score
//
// Prinzip (Risiko gegen Belohnung):
// - Jeder gelandete Trick bekommt Punkte: Rotation, Flip, Grab (+ Haltedauer),
//   Airtime, Switch – multipliziert mit Landequalität und Abwechslung.
// - Tricks wandern zuerst in den COMBO-TOPF. Der Topf wächst mit jedem Trick
//   und bekommt einen Multiplikator (Flow).
// - Gutgeschrieben wird der Topf erst, wenn die Combo endet: zu lange ohne
//   Trick oder Ziel. Bremsen beendet die Combo nicht (Wunsch des Besitzers:
//   mit mehr Tempo muss man öfter bremsen dürfen).
// - Sturz = Topf weg + Strafpunkte. Wer zu viel will, verliert alles.
// ==========================================================================

import { LINE } from './park.js';
import { outfit } from './outfit.js';
import { BOARD_GRAB_NAMES, boardSpinSide } from './snowboard.js';

// --------------------------------------------------------------------------
// Punktetabellen – alles hier feintunen
// --------------------------------------------------------------------------

export const KIND_NAMES = { rail: 'Rail', box: 'Box', tube: 'Tube' };

const SCORING = {
  // Spin (Grad → Punkte); darüber wird linear weitergerechnet
  spin: { 0: 0, 180: 100, 360: 250, 540: 450, 720: 700, 900: 1000, 1080: 1400 },
  frontflip: 600,
  backflip: 650,
  flipSpinBonus: 1.25,       // Flip + Spin kombiniert (Backflip 180 …)
  offAxisBonus: 1.4,         // echte schräge Achse: Cork, Rodeo, Misty (ab 360 Drehung)
  // Butter (am Boden auf Spitze/Ende drehen) – hält die Combo am Leben
  butterBase: 120,
  butterSpinFactor: 0.8,     // Anteil der Spin-Punkte
  butterPerSec: 60,          // gehaltene Zeit (Nose/Tail Press auf dem Schnee)
  butterTimeMax: 2,
  // Grabs: Wechsel und Double
  grabSwitch: 180,           // jeder weitere Grab im selben Sprung (Mute to Japan)
  grabDouble: 260,           // zwei Grabs gleichzeitig (mind. grabMinTime)
  // Rails
  lipslideFactor: 1.6,       // Lipslide (Enden zuerst über die Rail) statt Boardslide 1.4
  pretzelFactor: 1.35,       // gegen die Drehrichtung von der Rail
  grabBase: 150,
  grabHoldMax: 350,          // zusätzlich bei voller Haltedauer
  grabHoldFull: 1.5,         // Sekunden bis volle Haltedauer
  grabMinTime: 0.2,          // kürzer gilt nicht als Grab
  grabExtra: 100,            // jeder weitere, andere Grab im selben Sprung
  straightAirMin: 0.6,       // Sekunden Airtime für "Straight Air"
  straightAir: 50,
  airtimePerSec: 40,
  switchFactor: 1.2,
  // Rails & Boxen
  rail: 220,
  box: 150,
  slidePerSec: 140,
  boardslideFactor: 1.4,
  railTurn: 170,             // je 90° Drehung auf der Rail (Swap / Switch-up)
  pressPerSec: 220,          // Nose-/Tail-Press halten
  pressMax: 2,               // Sekunden, die beim Press zählen
  spinOnFactor: 0.9,         // 270 On usw.: Anteil der Spin-Punkte
  spinOutFactor: 0.8,        // 270 Out usw.
  // Landung
  landing: {
    perfect: { factor: 1.2, label: 'Perfect' },
    clean: { factor: 1.0, label: 'Clean' },
    sketchy: { factor: 0.6, label: 'Sketchy' },
  },
  // Abwechslung: gleicher Trick erneut → weniger (1., 2., 3., 4.+ Mal)
  repeat: [1, 0.7, 0.45, 0.25],
  // Combo
  comboStep: 0.5,            // +0.5x pro zusätzlichem Trick in der Combo
  comboMax: 5,
  comboWindow: 6,            // Sekunden am Boden ohne Trick → Combo wird gebucht
  brakeEndsCombo: 0.35,      // so lange bremsen → Combo wird gebucht
  // Strafen
  crashPenalty: 300,
  railFallPenalty: 200,
  respawnPenalty: 100,
};

// Slots bleiben (gespeicherte Tasten, Replays), Ski-Grabs neu (Wunsch des Besitzers): safety = Truck Driver, tail = Blunt
const GRAB_NAMES = { mute: 'Mute', safety: 'Truck Driver', japan: 'Japan', tail: 'Blunt', cross: 'Iron Cross' };
// Snowboard (Locker → Gear): gleiche Punkte, Snowboard-Namen (snowboard.js)
const onBoard = () => !!(outfit.ids && outfit.ids.gear === 'board');
const goofy = () => !!(outfit.ids && outfit.ids.stance === 'goofy');
const gn = (g) => (onBoard() ? BOARD_GRAB_NAMES : GRAB_NAMES)[g];
const BEST_KEY = 'steezers.best.v1';

/** Punkte für eine Drehung; Zwischenwerte (90er von Rails) werden interpoliert */
function spinPoints(deg) {
  const t = SCORING.spin;
  if (deg in t) return t[deg];
  if (deg > 1080) return t[1080] + ((deg - 1080) / 180) * 450;
  const lo = Math.floor(deg / 180) * 180;
  return t[lo] + (t[lo + 180] - t[lo]) * ((deg - lo) / 180);
}

const round10 = (n) => Math.round(n / 10) * 10;

// Bestwert je Line (die erste Line behält den alten Schlüssel)
const bestKey = (lineId) => (!lineId || lineId === 'grauhorn' ? BEST_KEY : `${BEST_KEY}.${lineId}`);

export function loadBest(lineId = LINE.id) {
  try {
    const v = Number(localStorage.getItem(bestKey(lineId)));
    return Number.isFinite(v) ? v : 0;
  } catch (err) {
    return 0;
  }
}

/** Bestwert lokal speichern (auch vom Account-Abgleich genutzt) */
export function storeBest(lineId, v) {
  try {
    localStorage.setItem(bestKey(lineId), String(v));
  } catch (err) {
    // Speicher nicht verfügbar – Bestwert gilt nur für diese Sitzung
  }
}

function saveBest(v) {
  storeBest(LINE.id, v);
  // Account (falls eingeloggt) hört mit und speichert online
  window.dispatchEvent(new CustomEvent('steezers:best', { detail: { lineId: LINE.id, score: v } }));
}

// --------------------------------------------------------------------------
// Trick-Namen
// --------------------------------------------------------------------------

/**
 * Schräge Achse (Flip + mind. 360 Drehung): Cork (rückwärts, landet vorwärts:
 * 360/720/1080), Rodeo (rückwärts, 540/900), Misty (vorwärts). Sonst null.
 */
export function offAxisName(spin, flips) {
  const n = Math.abs(flips);
  if (!n || spin < 360) return null;
  const mult = n > 1 ? (n > 2 ? 'Triple ' : 'Double ') : '';
  if (flips > 0) return `${mult}Misty ${spin}`;
  return `${mult}${(spin / 180) % 2 === 0 ? 'Cork' : 'Rodeo'} ${spin}`;
}

/** Grab-Teil des Namens: "Mute", "Mute to Japan" (Wechsel), "Mute + Japan" (Double) */
function grabName(grabs) {
  if (!grabs.length) return '';
  if (grabs.double) return grabs.double.map(gn).join(' + ');
  return grabs.map(gn).join(' to ');
}

/** Name eines Sprungs, z. B. "Switch 540 Mute", "Cork 720 Mute to Japan" oder "Rodeo 540 Japan + Safety" */
function airTrickName(spin, flips, grabs, isSwitch, spinDir) {
  const parts = [];
  if (isSwitch) parts.push('Switch');
  const n = Math.abs(flips);
  const off = offAxisName(spin, flips);
  // Snowboard: Spins mit Frontside/Backside (z. B. "Backside 540", "Frontside Cork 720")
  const side = onBoard() && spin > 0 ? `${boardSpinSide(spinDir, goofy(), isSwitch)} ` : '';
  if (off) {
    parts.push(side + off);
  } else {
    if (n > 0) parts.push(`${n > 1 ? (n > 2 ? 'Triple ' : 'Double ') : ''}${flips < 0 ? 'Backflip' : 'Frontflip'}`);
    if (spin > 0) parts.push(side + String(spin));
  }
  const g = grabName(grabs);
  if (g) parts.push(g);
  if (!spin && !n && !g) parts.push('Straight Air');
  return parts.join(' ');
}

// ==========================================================================

export class TrickSystem {
  constructor() {
    this.best = loadBest();
    this.reset();
  }

  reset() {
    this.total = 0;
    this.noScore = false;    // Admin-Teleport: Run zählt nicht
    this.tricks = [];        // alle Tricks + Stürze des Runs (für den Ergebnis-Screen)
    this.counts = new Map(); // wie oft welcher Trick schon kam
    this.combo = null;       // { pot, count, names[] }
    this.groundTime = 0;
    this.brakeTime = 0;
    this.feed = [];          // Meldungen fürs HUD, wird vom Spiel geleert
    this.bestTrick = null;
    this.maxMult = 1;        // höchster gebuchter Combo-Multiplikator
    this.best = loadBest();  // Line kann gewechselt haben
    this.prevBest = this.best;
    this.finished = false;
  }

  /** Aktueller Combo-Multiplikator */
  get multiplier() {
    if (!this.combo) return 1;
    return Math.min(SCORING.comboMax, 1 + (this.combo.count - 1) * SCORING.comboStep);
  }

  /** Restzeit der Combo 0..1 (für die kleine Zeitleiste im HUD) */
  get comboTimeLeft() {
    if (!this.combo) return 0;
    return Math.max(0, 1 - this.groundTime / SCORING.comboWindow);
  }

  // ------------------------------------------------------------------------

  update(dt, player, controls) {
    if (!this.combo || this.finished) return;
    if (player.state === 'ground') {
      this.groundTime += dt;
      // Bremsen beendet die Combo nicht mehr (nur noch das Zeitfenster)
      if (this.groundTime > SCORING.comboWindow) this._bank('Combo');
    } else if (player.state === 'air' || player.state === 'rail') {
      this.groundTime = 0;
    }
  }

  onEvent(e) {
    if (this.finished) return;
    switch (e.type) {
      case 'land':
        this._onLand(e);
        break;
      case 'butter':
        this._onButter(e);
        break;
      case 'railOff':
        if (e.clean && e.time > 0.25) this._onRail(e);
        break;
      case 'crash':
        this._fail(SCORING.crashPenalty, 'Crash');
        break;
      case 'respawn':
        if (e.manual) this._fail(SCORING.respawnPenalty, 'Respawn');
        break;
      case 'finish':
        this._finish();
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------------
  // Sprünge
  // ------------------------------------------------------------------------

  _onLand(e) {
    const S = SCORING;
    if (e.fromRail) {
      this._onRailExit(e);
      return;
    }
    const spin = Math.max(0, e.spin);
    const flips = e.flips;

    // Grabs in der Reihenfolge, in der sie kamen (nur lange genug gehaltene).
    // Längster = Haupt-Grab; weitere = Grab-Wechsel; zwei gleichzeitig = Double
    const held = e.grabs || {};
    const grabs = (e.grabOrder && e.grabOrder.length ? e.grabOrder : Object.keys(held)).filter((g) => (held[g] || 0) >= S.grabMinTime);
    const holdTime = grabs.reduce((m, g) => Math.max(m, held[g]), 0);
    const dbl = Object.entries(e.doubles || {}).filter(([, t]) => t >= S.grabMinTime).sort((a, b) => b[1] - a[1])[0];
    if (dbl) grabs.double = dbl[0].split('+').sort((a, b) => grabs.indexOf(a) - grabs.indexOf(b));
    const mainGrab = grabs.length ? grabs[0] : null;

    let base = spinPoints(spin);
    base += Math.abs(flips) * (flips < 0 ? S.backflip : S.frontflip);
    if (spin > 0 && flips !== 0) base *= offAxisName(spin, flips) ? S.offAxisBonus : S.flipSpinBonus;
    if (mainGrab) {
      base += S.grabBase + Math.min(holdTime, S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
      base += (grabs.length - 1) * S.grabSwitch;
      if (grabs.double) base += S.grabDouble;
    }
    if (base === 0) {
      // Kleine Hüpfer sind kein Trick (zählen aber auch nicht gegen die Combo)
      if (e.airTime < S.straightAirMin) return;
      base = S.straightAir;
    }
    base += e.airTime * S.airtimePerSec;

    const quality = this._landingQuality(e.sloppiness, e.impact);
    const name = airTrickName(spin, flips, grabs, e.wasSwitch, e.spinDir);
    this._addTrick(name, base * (e.wasSwitch ? S.switchFactor : 1), quality, {
      grabTime: holdTime,
      airTime: e.airTime,
    });
  }

  /** Butter am Boden: Drehung auf Spitze/Ende (oder länger gehaltener Press) */
  _onButter(e) {
    const S = SCORING;
    const t = Math.min(e.time, S.butterTimeMax);
    const base = S.butterBase + spinPoints(e.deg) * S.butterSpinFactor + t * S.butterPerSec;
    const end = e.end > 0 ? 'Nose' : 'Tail';
    const name = e.deg > 0 ? `${end} Butter ${e.deg}` : `${end} Press`;
    this._addTrick(name, base, e.deg > 0 ? 'clean' : 'clean', { slideTime: null });
  }

  _landingQuality(sloppiness = 0, impact = 0) {
    if (sloppiness > 0.6 || impact > 19) return 'sketchy';
    if (sloppiness < 0.25 && impact < 14.5) return 'perfect';
    return 'clean';
  }

  // ------------------------------------------------------------------------
  // Rails & Boxen
  // ------------------------------------------------------------------------

  _onRail(e) {
    const S = SCORING;
    const board = e.board > e.fifty;
    const sw = !board && Math.abs(Math.abs(e.startOrient) - Math.PI) < 0.3;
    const press = e.nose >= e.tail ? ['Nose Press', e.nose] : ['Tail Press', e.tail];

    let base = (e.kind === 'rail' ? S.rail : S.box) + e.time * S.slidePerSec;
    if (board) base *= e.lip ? S.lipslideFactor : S.boardslideFactor;
    if (sw) base *= S.switchFactor;
    base += e.turned * S.railTurn;
    if (press[1] > 0.35) base += Math.min(press[1], S.pressMax) * S.pressPerSec;
    if (e.spinIn >= 90) base += spinPoints(e.spinIn) * S.spinOnFactor;

    // Name: "270 On Boardslide Rail · Switch-up · Nose Press"
    let name = `${e.spinIn >= 90 ? `${e.spinIn} On ` : ''}${sw ? 'Switch ' : ''}${board ? (e.lip ? 'Lipslide' : 'Boardslide') : '50-50'} ${KIND_NAMES[e.kind] || 'Rail'}`;
    if (e.part > 0) name += ' · Gap';
    const swap = onBoard() ? 'Switch-up' : 'Swap';
    if (e.turned === 1) name += ` · ${swap}`;
    else if (e.turned === 2) name += ' · Switch-up';
    else if (e.turned > 2) name += ` · ${e.turned * 90} ${swap}`;
    if (press[1] > 0.35) name += ` · ${press[0]}`;
    // Grab im Pop auf der Rail
    const rg = Object.entries(e.grabs || {}).filter(([, t]) => t >= S.grabMinTime).sort((x, y) => y[1] - x[1])[0];
    if (rg) {
      base += S.grabBase + Math.min(rg[1], S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
      name += ` · ${gn(rg[0])}`;
    }

    // Ganz durchgezogen = perfekt, kurz angetippt = wackelig
    const ratio = e.dist / e.len;
    const quality = ratio > 0.85 ? 'perfect' : ratio < 0.35 ? 'sketchy' : 'clean';
    this._addTrick(name, base, quality, { slideTime: e.time });
  }

  /** Landung nach dem Absprung von einer Rail: Spin raus (90 / 270 / 450 Out) und Grabs */
  _onRailExit(e) {
    const S = SCORING;
    const grabs = Object.entries(e.grabs || {}).filter(([, t]) => t >= S.grabMinTime).sort((a, b) => b[1] - a[1]);
    const grab = grabs.length ? grabs[0][0] : null;
    if (e.spin < 90 && !grab) return; // einfach runtergesprungen
    let base = spinPoints(e.spin) * S.spinOutFactor + e.airTime * S.airtimePerSec;
    if (e.pretzel) base *= S.pretzelFactor;
    if (grab) base += S.grabBase + Math.min(grabs[0][1], S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
    const name = [e.pretzel ? `Pretzel ${e.spin} Out` : e.spin >= 90 ? `${e.spin} Out` : 'Pop Out', grab ? gn(grab) : ''].filter(Boolean).join(' ');
    this._addTrick(name, base, this._landingQuality(e.sloppiness, e.impact), { airTime: e.airTime });
  }

  // ------------------------------------------------------------------------
  // Combo, Buchung, Strafen
  // ------------------------------------------------------------------------

  _addTrick(name, base, quality, extra) {
    const S = SCORING;
    const seen = this.counts.get(name) || 0;
    this.counts.set(name, seen + 1);
    const repeatF = S.repeat[Math.min(seen, S.repeat.length - 1)];
    const landing = S.landing[quality];
    const points = round10(base * landing.factor * repeatF);

    if (!this.combo) this.combo = { pot: 0, count: 0, names: [] };
    this.combo.pot += points;
    this.combo.count += 1;
    this.combo.names.push(name);
    this.groundTime = 0;
    this.brakeTime = 0;

    const trick = { name, points, quality, repeat: seen, ...extra };
    this.tricks.push(trick);
    if (!this.bestTrick || points > this.bestTrick.points) this.bestTrick = trick;

    this.feed.push({
      type: 'trick',
      name,
      points,
      rating: landing.label,
      quality,
      repeat: seen > 0,
      multiplier: this.multiplier,
      airTime: extra.airTime,       // für die Park-Aufgaben (goals.js)
      slideTime: extra.slideTime,
    });
  }

  _bank(reason) {
    if (!this.combo) return;
    const mult = this.multiplier;
    const points = round10(this.combo.pot * mult);
    this.total += points;
    this.maxMult = Math.max(this.maxMult, mult);
    if (this.combo.count > 1) this.tricks.push({ name: `Combo ×${mult}`, points, quality: 'bank' });
    this.feed.push({ type: 'bank', points, multiplier: mult, count: this.combo.count, reason });
    this.combo = null;
    this.groundTime = 0;
    this.brakeTime = 0;
  }

  _fail(penalty, label) {
    const lost = this.combo ? round10(this.combo.pot * this.multiplier) : 0;
    this.combo = null;
    this.total -= penalty;
    this.tricks.push({ name: label, points: -penalty, quality: 'fail', lost });
    this.feed.push({ type: 'fail', label, penalty, lost });
  }

  _finish() {
    this._bank('Finish');
    this.finished = true;
    const newBest = !this.noScore && this.total > this.best;   // Admin-Teleport: zählt nicht
    if (newBest) {
      this.best = this.total;
      saveBest(this.total);
    }
    this.feed.push({ type: 'finish', total: this.total, best: this.best, newBest });
  }
}
