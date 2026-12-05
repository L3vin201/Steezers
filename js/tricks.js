// ==========================================================================
// tricks.js – Trick-Erkennung und Punkte (neues System, Wunsch des Besitzers)
//
// - Kein Streak/Combo-Topf mehr: jeder Trick zählt sofort nach der Landung.
// - Viel höhere Punkte (~10× früher) und viel mehr, was zählt: Drehung, Flip,
//   Grab (Art, Haltedauer, Wechsel, Double), Amplitude (Höhe + Weite als Faktor), Airtime, Late Spin,
//   Switch, beide Drehrichtungen, Sweet Spot (steil gelandet), Abwechslung.
// - Landung: sauber (vorwärts oder switch) = grüner Bonus dazu, sonst roter Abzug
//   vom Trick mit Grund (over-/under-rotated, backseat, nose heavy, hard, flat landing).
//   Intern Stufen perfect/clean/sketchy/bad/washout, angezeigt werden nur ± Punkte.
// - Tricks am Boden (Butter, kleine Hüpfer) geben nichts: erst ab airMinTime Flugzeit.
// - Live: livePoints(player) – das HUD zählt die Punkte in der Luft hoch.
// - Am Ziel: Run-Boni (Clean run, Variety).
// XP und Steez rechnen mit Punkte ÷ SCORE_SCALE (gleich viel wie vorher).
// ==========================================================================

import { LINE } from './park.js';
import { outfit } from './outfit.js';
import { BOARD_GRAB_NAMES, SKATE_FLIPS, boardSpinSide } from './skateboard.js';

// --------------------------------------------------------------------------
// Punktetabellen – alles hier feintunen
// --------------------------------------------------------------------------

export const KIND_NAMES = ({ rail: 'Rail', box: 'Ledge', tube: 'Tube' });   // Skate: Box = Ledge

/** Neue Punkte sind ~10× höher: XP/Steez rechnen mit Punkte ÷ SCORE_SCALE (Wirtschaft bleibt gleich) */
export const SCORE_SCALE = 10;

const SCORING = {
  // Spin (Grad → Punkte); darüber wird linear weitergerechnet
  spin: { 0: 0, 180: 1000, 360: 2500, 540: 4500, 720: 7000, 900: 10000, 1080: 14000 },
  spinOver1080: 4500,        // je weitere 180°
  frontflip: 6000,
  backflip: 6500,
  flipSpinBonus: 1.25,       // Flip + Spin kombiniert (Backflip 180 …)
  offAxisBonus: 1.4,         // echte schräge Achse: Cork, Rodeo, Misty (ab 360 Drehung)
  // Grabs: Grundwert je Grab-Art (die starken zählen mehr), Haltedauer, Wechsel, Double
  grabBase: 1500,
  grabKind: { mute: 1, japan: 1.2, safety: 1.35, tail: 1.3, cross: 1.25 },   // safety = Truck Driver, tail = Blunt
  grabHoldMax: 3500,         // zusätzlich bei voller Haltedauer
  grabHoldFull: 1.5,         // Sekunden bis volle Haltedauer
  grabMinTime: 0.2,          // kürzer gilt nicht als Grab
  grabSwitch: 1800,          // jeder weitere Grab im selben Sprung (Mute to Japan)
  grabDouble: 2600,          // zwei Grabs gleichzeitig
  grabInSpin: 0.25,          // Grab während einer Drehung ab 360: +25 % auf den Grab
  // Sprung selbst
  straightAirMin: 0.8,       // Sekunden Airtime für "Straight Air"
  straightAir: 1000,
  airtimePerSec: 150,
  // Amplitude: grosse Sprünge machen den Trick mehr wert (Faktor), ersetzen ihn aber nicht
  ampHeight: 1 / 40,         // +2.5 % je Meter Höhe über dem Boden
  ampDist: 1 / 400,          // +0.25 % je Meter Weite
  ampMax: 0.6,               // höchstens +60 %
  switchFactor: 1.2,         // switch abgesprungen
  lateSpin: 0.15,            // Drehung erst nach 35 % der Flugzeit begonnen: +15 % auf die Drehung
  lateFrom: 0.35,
  bothWays: 2500,            // erste Drehung in die andere Richtung im Run
  sweetSpot: 0.1,            // im steilen Teil gelandet (+10 %)
  sweetSlopeY: 0.92,         // Hang steiler als ~23°
  // Butter (am Boden auf Spitze/Ende drehen)
  butterBase: 1200,
  butterSpinFactor: 0.8,
  butterPerSec: 600,
  butterTimeMax: 2,
  // Rails
  lipslideFactor: 1.6,
  pretzelFactor: 1.35,
  rail: 2200,
  box: 1500,
  slidePerSec: 1400,
  boardslideFactor: 1.4,
  railTurn: 1700,            // je 90° Drehung auf der Rail (Swap / Switch-up)
  pressPerSec: 2200,
  pressMax: 2,
  spinOnFactor: 0.9,
  spinOutFactor: 0.8,
  // Landung (Wunsch des Besitzers, keine Wörter wie Perfect/Sketchy mehr): sauber
  // gelandet (vorwärts oder switch) = grüner Bonus dazu, sonst roter Abzug vom Trick
  landing: {
    perfect: { k: 0.2 },      // sehr sauber: +20 %
    clean: { k: 0.1 },        // sauber: +10 %
    sketchy: { k: -0.3 },     // −30 %
    bad: { k: -0.6 },         // −60 %
    washout: { k: -0.8 },     // −80 % (Wunsch des Besitzers: viel Abzug möglich, aber nie alles)
  },
  airMinTime: (0.25),   // Tricks am Boden geben nichts: erst ab so viel Flugzeit (Skate: Ollie auf flachem Beton reicht)
  // Abwechslung: gleicher Trick erneut → weniger (1., 2., 3., 4.+ Mal)
  repeat: [1, 0.75, 0.5, 0.3],
  // Run-Boni im Ziel
  cleanRun: 5000,            // kein Sturz, keine Bad/Washout-Landung
  varietyPer: 1000,          // je verschiedenem Trick (ab dem zweiten)
  varietyMax: 10000,
  // Strafen
  crashPenalty: 0,           // Sturz: keine Minuspunkte (Wunsch des Besitzers), nur der Sprung zählt nicht
  railFallPenalty: 2000,
  respawnPenalty: 0,         // Respawn: keine Minuspunkte (Wunsch des Besitzers)
};

const GRAB_NAMES = { mute: 'Mute', safety: 'Truck Driver', japan: 'Japan', tail: 'Blunt', cross: 'Iron Cross' };
// Board (Locker → Gear): gleiche Punkte, Board-Namen (skateboard.js)
const onBoard = () => true;
const goofy = () => !!(outfit.ids && outfit.ids.stance === 'goofy');
function gn(slot, seconds) {
  const name = (onBoard() ? BOARD_GRAB_NAMES : GRAB_NAMES)[slot];
  const spec = SKATE_FLIPS[slot];
  const count = spec ? Math.round(seconds / spec.T) : 0;
  const prefix = count < 2 ? '' : count === 2 ? 'Double ' : count === 3 ? 'Triple ' : `${count}× `;
  return prefix + name;
}
const grabMinimum = (slot) => slot.startsWith('grab-') ? 0.12 : SCORING.grabMinTime;
const BEST_KEY = 'steezers.best.v1';

/** Punkte für eine Drehung; Zwischenwerte (90er von Rails) werden interpoliert */
function spinPoints(deg) {
  const t = SCORING.spin;
  if (deg in t) return t[deg];
  if (deg > 1080) return t[1080] + ((deg - 1080) / 180) * SCORING.spinOver1080;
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
function grabName(grabs, held) {
  if (!grabs.length) return '';
  const name = (slot) => gn(slot, held[slot]);
  if (grabs.double) return grabs.double.map(name).join(' + ');
  return grabs.map(name).join(' to ');
}

/** Name eines Sprungs, z. B. "Switch 540 Mute", "Cork 720 Mute to Japan" oder "Rodeo 540 Japan + Safety" */
function airTrickName(spin, flips, grab, isSwitch, spinDir) {
  const parts = [];
  if (isSwitch) parts.push('Switch');
  const n = Math.abs(flips);
  const off = offAxisName(spin, flips);
  // Board: Spins mit Frontside/Backside (z. B. "Backside 540", "Frontside Cork 720")
  const side = onBoard() && spin > 0 ? `${boardSpinSide(spinDir, goofy(), isSwitch)} ` : '';
  if (off) {
    parts.push(side + off);
  } else {
    if (n > 0) parts.push(`${n > 1 ? (n > 2 ? 'Triple ' : 'Double ') : ''}${flips < 0 ? 'Backflip' : 'Frontflip'}`);
    if (spin > 0) parts.push(side + String(spin));
  }
  if (grab) parts.push(grab);
  if (!spin && !n && !grab) parts.push('Straight Air');
  return parts.join(' ');
}

// ==========================================================================

const LINE_WINDOW = 3.2;   // s am Boden ohne Trick, dann wird die Line gebucht
const lineMult = (n) => Math.min(6, 1 + 0.5 * Math.max(0, n - 1));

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
    this.combo = null;       // Line-Topf fürs HUD: { pot } solange eine Line läuft
    this.line = null;        // laufende Line: { pts, n, t }
    this.spinDirs = new Set(); // Drehrichtungen im Run (Bonus «Both ways»)
    this.feed = [];          // Meldungen fürs HUD, wird vom Spiel geleert
    this.bestTrick = null;
    this.maxMult = 1;        // höchster gebuchter Combo-Multiplikator
    this.best = loadBest();  // Line kann gewechselt haben
    this.prevBest = this.best;
    this.finished = false;
  }

  /** Line-Multiplikator (Tricks ohne Sturz hintereinander): 1 Trick = ×1, jeder weitere +0.5 */
  get multiplier() { return this.line ? lineMult(this.line.n) : 1; }

  /** Restzeit der Line (0..1): läuft nur am Boden ohne Trick ab */
  get comboTimeLeft() { return this.line ? Math.max(0, this.line.t / LINE_WINDOW) : 0; }

  /** Anzahl Perfect-Landungen im Run (Anzeige statt «Max combo») */
  get perfectCount() { return this.tricks.filter((t) => t.quality === 'perfect' || t.quality === 'clean').length; }   // saubere Landungen

  // ------------------------------------------------------------------------

  /**
   * Line (Wunsch des Besitzers, Idee aus Skate-Spielen): Tricks zählen sofort,
   * dazu sammelt die Line. Am Boden ohne neuen Trick läuft die Zeit ab (Manual
   * hält sie an), dann gibt es den Line-Bonus. Ein Sturz kostet nur den Bonus.
   */
  update(dt = 0, player = null) {
    const L = this.line;
    if (!L || this.finished) return;
    const rolling = player && player.state === 'ground' && !player.butter;
    if (rolling) L.t -= dt;
    if (L.t <= 0) this._bankLine();
  }

  _bankLine() {
    const L = this.line;
    this.line = null;
    this.combo = null;
    if (!L) return;
    const mult = lineMult(L.n);
    const points = round10(L.pts * (mult - 1));
    if (L.n < 2 || points <= 0) { this.feed.push({ type: 'lineEnd' }); return; }
    this.total += points;
    this.maxMult = Math.max(this.maxMult, mult);
    this.tricks.push({ name: `Line ×${mult} · ${L.n} tricks`, points, quality: 'bonus' });
    this.feed.push({ type: 'bank', points, count: L.n, multiplier: mult });
  }

  _loseLine() {
    const L = this.line;
    this.line = null;
    this.combo = null;
    if (L && L.n >= 2) this.feed.push({ type: 'lineLost', points: round10(L.pts * (lineMult(L.n) - 1)), count: L.n });
    else if (L) this.feed.push({ type: 'lineEnd' });
  }

  onEvent(e) {
    if (this.finished) return;
    switch (e.type) {
      case 'land':
        this._onLand(e);
        break;
      case 'railOff':
        if (e.clean && e.time > 0.25) this._onRail(e);
        break;
      case 'crash':
        this._loseLine();
        this._fail(SCORING.crashPenalty, 'Crash');
        break;
      case 'respawn':
        this._loseLine();
        if (e.manual) this._fail(SCORING.respawnPenalty, 'Respawn');
        break;
      case 'butter':
        if (this.line) this.line.t = Math.max(this.line.t, LINE_WINDOW * 0.6);
        this._onButter(e);
        break;
      case 'finish':
        this._bankLine();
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
    if (e.fromRail) {
      this._onRailExit(e);
      return;
    }
    const a = this._airPoints(e, true);
    if (!a) return;
    // Flat: Trick wird gezeigt, gibt aber keine Punkte (kein Spammen auf dem Boden)
    if (e.obstacle === false) {
      this.feed.push({ type: 'flat', name: a.name });
      return;
    }
    const land = this._landing(e);
    // Sweet Spot: sauber im steilen Teil gelandet
    let base = a.base;
    if ((land.quality === 'perfect' || land.quality === 'clean') && e.slopeY != null && e.slopeY < SCORING.sweetSlopeY && e.airTime > 1) {
      base *= 1 + SCORING.sweetSpot;
      a.bonus.push('Sweet spot');
    }
    this._addTrick(a.name, base, land, { grabTime: a.holdTime, airTime: e.airTime, bonus: a.bonus, landedSwitch: !!e.switch });
  }

  /**
   * Punkte eines Sprungs ohne Landung (auch live in der Luft, siehe livePoints).
   * commit = Drehrichtung für «Both ways» merken (nur bei der echten Landung).
   */
  _airPoints(e, commit) {
    const S = SCORING;
    // Tricks am Boden / kleine Hüpfer geben nichts (Wunsch des Besitzers)
    if ((e.airTime || 0) < S.airMinTime) return null;
    const spin = Math.max(0, e.spin);
    const flips = e.flips;

    // Grabs in der Reihenfolge, in der sie kamen (nur lange genug gehaltene).
    // Längster = Haupt-Grab; weitere = Grab-Wechsel; zwei gleichzeitig = Double
    const held = e.grabs || {};
    const grabs = (e.grabOrder && e.grabOrder.length ? e.grabOrder : Object.keys(held)).filter((g) => (held[g] || 0) >= grabMinimum(g));
    const holdTime = grabs.reduce((m, g) => Math.max(m, held[g]), 0);
    const dbl = Object.entries(e.doubles || {}).filter(([slot, t]) => t >= grabMinimum(slot)).sort((x, y) => y[1] - x[1])[0];
    if (dbl) grabs.double = dbl[0].split('+').sort((x, y) => grabs.indexOf(x) - grabs.indexOf(y));
    const mainGrab = grabs.length ? grabs[0] : null;

    // Drehung + Flip
    let move = spinPoints(spin) + Math.abs(flips) * (flips < 0 ? S.backflip : S.frontflip);
    if (spin > 0 && flips !== 0) move *= offAxisName(spin, flips) ? S.offAxisBonus : S.flipSpinBonus;
    const bonus = [];
    // Late: Drehung erst spät im Sprung begonnen
    if (spin >= 360 && e.spinStart != null && e.spinStart >= S.lateFrom) {
      move *= 1 + S.lateSpin;
      bonus.push('Late');
    }
    // Grab: Art, Haltedauer, Wechsel, Double, im Spin gegriffen
    let grabPts = 0;
    if (mainGrab) {
      grabPts = S.grabBase * (S.grabKind[mainGrab] || 1) + Math.min(holdTime, S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
      grabPts += (grabs.length - 1) * S.grabSwitch;
      if (grabs.double) grabPts += S.grabDouble;
      if (spin >= 360) grabPts *= 1 + S.grabInSpin;
    }
    let base = move + grabPts;
    if (base === 0) base = S.straightAir;
    // Sprung selbst: Airtime dazu, Höhe und Weite als Faktor (Amplitude)
    base += e.airTime * S.airtimePerSec;
    const amp = Math.min(S.ampMax, (e.height || 0) * S.ampHeight + (e.dist || 0) * S.ampDist);
    base *= 1 + amp;
    if (amp > 0.35) bonus.push('Big air');
    if (e.wasSwitch) base *= S.switchFactor;
    // beide Drehrichtungen im Run gezeigt
    if (spin >= 180 && e.spinDir) {
      if (this.spinDirs.size === 1 && !this.spinDirs.has(e.spinDir)) { base += S.bothWays; bonus.push('Both ways'); }
      if (commit) this.spinDirs.add(e.spinDir);
    }
    const name = airTrickName(spin, flips, grabName(grabs, held), e.wasSwitch, e.spinDir);
    // Abwechslung: Wiederholung zählt weniger (auch live schon so angezeigt)
    const seen = this.counts.get(name) || 0;
    base *= S.repeat[Math.min(seen, S.repeat.length - 1)];
    return { base, name, bonus, holdTime };
  }

  /**
   * Live-Punkte in der Luft (HUD zählt sie hoch): was der Sprung bis jetzt
   * wert ist, ohne Landung. 0 = noch nichts (zu kurz in der Luft).
   */
  livePoints(player) {
    if (!player || player.state !== 'air' || this.finished) return 0;
    if (player._takeoffObs === false && Math.abs(player.pos.y - (player._takeoffY ?? player.pos.y)) < 0.3) return 0;   // Flat
    const spin = Math.floor(Math.abs(player.spin - (player._spinStart ?? 0)) / Math.PI + 0.15) * 180;
    const flips = Math.round((player.flip || 0) / (Math.PI * 2) - 0.3 * Math.sign(player.flip || 0));
    const grabs = { ...(player.airGrabs || {}) };
    const a = this._airPoints({
      spin,
      flips: Math.abs(flips) > 0 ? flips : 0,
      grabs,
      grabOrder: player.airGrabOrder || [],
      doubles: player.airDouble || {},
      airTime: Math.max(player.airTime, SCORING.airMinTime),   // live schon ab dem Absprung zeigen
      wasSwitch: player.switch,
      spinDir: Math.sign(player.spin) || 0,
      height: player._airMaxH || 0,
      dist: Math.hypot(player.pos.x - (player._takeoffX ?? player.pos.x), player.pos.z - (player._takeoffZ ?? player.pos.z)),
      spinStart: player._spinStartT != null && player.airTime > 0 ? player._spinStartT / player.airTime : null,
    }, false);
    return a ? round10(a.base) : 0;
  }

  /**
   * Landung bewerten (Wunsch des Besitzers: schlechte Landungen geben Abzug).
   * Grösster Fehler bestimmt die Stufe und den Grund.
   */
  _landing(e) {
    const imp = e.impact || 0;
    const parts = [
      [e.yawK ?? e.sloppiness ?? 0, e.overRot ? 'over-rotated' : 'under-rotated'],
      [e.pitchK ?? 0, e.pitchSign > 0 ? 'nose heavy' : 'backseat'],
      [(imp - 8) / 9, 'hard landing'],
    ].sort((a, b) => b[0] - a[0]);
    let [s, reason] = parts[0];
    // flach gelandet nach einem grossen Sprung (Knöchel): mindestens Sketchy, hoch = Bad
    const flat = e.slopeY != null && e.slopeY > 0.985 && e.airTime > 1 && (e.height || 0) > 2.5;
    if (flat) {
      const fs = (e.height || 0) > 4 ? 0.9 : 0.65;
      if (fs > s) { s = fs; reason = 'flat landing'; }
    }
    let quality;
    if (s < 0.25 && imp < 14.5) quality = 'perfect';
    else if (s < 0.6) quality = 'clean';
    else if (s < 0.85) quality = 'sketchy';
    else if (s < 1.1) quality = 'bad';
    else quality = 'washout';
    return { quality, reason: quality === 'perfect' || quality === 'clean' ? null : reason };
  }

  /** Butter am Boden: Drehung auf Spitze/Ende (oder länger gehaltener Press) */
  _onButter(e) {
    // Tricks am Boden geben nichts mehr (Wunsch des Besitzers)
    if (e) return;
    const S = SCORING;
    const t = Math.min(e.time, S.butterTimeMax);
    const base = S.butterBase + spinPoints(e.deg) * S.butterSpinFactor + t * S.butterPerSec;
    const end = e.end > 0 ? 'Nose' : 'Tail';
    const name = e.deg > 0 ? `${end} Butter ${e.deg}` : `${end} Press`;
    this._addTrick(name, base, e.deg > 0 ? 'clean' : 'clean', { slideTime: null });
  }


  // ------------------------------------------------------------------------
  // Rails & Boxen
  // ------------------------------------------------------------------------

  _onRail(e) {
    const S = SCORING;
    const board = e.board > e.fifty;
    const sw = !board && Math.abs(Math.abs(e.startOrient) - Math.PI) < 0.3;
    // Skate: auf der Nose = Nosegrind / Noseslide, auf dem Tail = 5-0 / Tailslide
    const press = e.nose >= e.tail ? [board ? 'Noseslide' : 'Nosegrind', e.nose] : [board ? 'Tailslide' : '5-0', e.tail];
    // meistens auf einem Ende = eigener Grind statt Zusatz
    const endGrind = press[1] > 0.25 && press[1] > e.time * 0.5;

    let base = (e.kind === 'rail' ? S.rail : S.box) + e.time * S.slidePerSec;
    if (board) base *= e.lip ? S.lipslideFactor : S.boardslideFactor;
    if (sw) base *= S.switchFactor;
    base += e.turned * S.railTurn;
    if (press[1] > 0.35) base += Math.min(press[1], S.pressMax) * S.pressPerSec;
    if (e.spinIn >= 90) base += spinPoints(e.spinIn) * S.spinOnFactor;

    // Name: "270 On Boardslide Rail · Switch-up · Nose Press"
    const grind = endGrind ? press[0] : board ? (e.lip ? 'Lipslide' : 'Boardslide') : '50-50';
    let name = `${e.spinIn >= 90 ? `${e.spinIn} On ` : ''}${sw ? 'Switch ' : ''}${grind} ${e.label || KIND_NAMES[e.kind] || 'Rail'}`;
    if (e.part > 0) name += ' · Gap';
    const swap = onBoard() ? 'Switch-up' : 'Swap';
    if (e.turned === 1) name += ` · ${swap}`;
    else if (e.turned === 2) name += ' · Switch-up';
    else if (e.turned > 2) name += ` · ${e.turned * 90} ${swap}`;
    if (!endGrind && press[1] > 0.35) name += ` · ${press[0]}`;
    // Grab im Pop auf der Rail
    const rg = Object.entries(e.grabs || {}).filter(([slot, t]) => t >= grabMinimum(slot)).sort((x, y) => y[1] - x[1])[0];
    if (rg) {
      base += S.grabBase + Math.min(rg[1], S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
      name += ` · ${gn(...rg)}`;
    }

    // Ganz durchgezogen = perfekt, kurz angetippt = wackelig
    const ratio = e.coping ? e.time / 1.4 : e.dist / e.len;   // Coping: nach Dauer
    const quality = ratio > 0.85 ? 'perfect' : ratio < 0.35 ? 'sketchy' : 'clean';
    this._addTrick(name, base, quality, { slideTime: e.time });
  }

  /** Landung nach dem Absprung von einer Rail: Spin raus (90 / 270 / 450 Out) und Grabs */
  _onRailExit(e) {
    const S = SCORING;
    const grabs = Object.entries(e.grabs || {}).filter(([slot, t]) => t >= grabMinimum(slot)).sort((a, b) => b[1] - a[1]);
    const grab = grabs.length ? grabs[0][0] : null;
    if (e.spin < 90 && !grab) return; // einfach runtergesprungen
    let base = spinPoints(e.spin) * S.spinOutFactor + e.airTime * S.airtimePerSec;
    if (e.pretzel) base *= S.pretzelFactor;
    if (grab) base += S.grabBase + Math.min(grabs[0][1], S.grabHoldFull) / S.grabHoldFull * S.grabHoldMax;
    const name = [e.pretzel ? `Pretzel ${e.spin} Out` : e.spin >= 90 ? `${e.spin} Out` : 'Pop Out', grab ? gn(...grabs[0]) : ''].filter(Boolean).join(' ');
    this._addTrick(name, base, this._landing(e), { airTime: e.airTime });
  }

  // ------------------------------------------------------------------------
  // Combo, Buchung, Strafen
  // ------------------------------------------------------------------------

  /**
   * Trick buchen: voller Trick-Wert + Landung (grün dazu oder rot ab, Wunsch des Besitzers).
   * land = { quality, reason } oder nur die Stufe als Text (Rails).
   */
  _addTrick(name, base, land, extra = {}) {
    const S = SCORING;
    const L0 = typeof land === 'string' ? { quality: land, reason: null } : land;
    const quality = L0.quality;
    const seen = this.counts.get(name) || 0;
    this.counts.set(name, seen + 1);
    const trickPts = round10(base);
    const k = (S.landing[quality] || S.landing.clean).k;
    const landPts = round10(trickPts * k);
    const points = trickPts + landPts;
    this.total += points;
    // Text der Landungszeile: grün «Clean landing» / rot mit Grund
    const good = landPts >= 0;
    const landLabel = good
      ? (extra.slideTime != null ? 'Clean slide' : extra.landedSwitch ? 'Clean switch landing' : 'Clean landing')
      : (L0.reason || (extra.slideTime != null ? 'short slide' : 'sketchy landing'));

    const trick = { name, points, trickPts, landPts, landLabel, quality, reason: good ? null : landLabel, repeat: seen, ...extra };
    this.tricks.push(trick);
    if (!this.bestTrick || points > this.bestTrick.points) this.bestTrick = trick;

    // in die Line
    const L = this.line || (this.line = { pts: 0, n: 0, t: LINE_WINDOW });
    L.pts += Math.max(0, points);
    L.n += 1;
    L.t = LINE_WINDOW;
    this.combo = { pot: L.pts };

    this.feed.push({
      type: 'trick',
      line: L.n,
      lineMult: lineMult(L.n),
      slideTime: extra.slideTime ?? null,
      airTime: extra.airTime ?? null,
      name,
      points,
      trickPts,
      landPts,
      landLabel,
      extras: (extra.bonus || []).concat(seen > 0 ? ['Repeat'] : []),
      quality,
      repeat: seen > 0,
      multiplier: 1,
    });
  }

  /** Run-Bonus im Ziel (erscheint in der Trick-Liste) */
  _bonus(name, points) {
    if (points <= 0) return;
    this.total += points;
    this.tricks.push({ name, points, quality: 'bonus' });
    this.feed.push({ type: 'bonus', name, points });
  }

  _fail(penalty, label) {
    this.total -= penalty;
    this.tricks.push({ name: label, points: -penalty, quality: 'fail', lost: 0 });
    this.feed.push({ type: 'fail', label, penalty, lost: 0 });
  }

  _finish() {
    const S = SCORING;
    if (!this.noScore) {
      const real = this.tricks.filter((t) => t.quality !== 'fail' && t.quality !== 'bonus');
      const clean = !this.tricks.some((t) => t.quality === 'fail' || t.quality === 'bad' || t.quality === 'washout');
      if (clean && real.length) this._bonus('Clean run', S.cleanRun);
      const kinds = new Set(real.map((t) => t.name)).size;
      if (kinds > 1) this._bonus(`Variety · ${kinds} tricks`, Math.min(S.varietyMax, (kinds - 1) * S.varietyPer));
    }
    this.finished = true;
    const newBest = !this.noScore && this.total > this.best;   // Admin-Teleport: zählt nicht
    if (newBest) {
      this.best = this.total;
      saveBest(this.total);
    }
    this.feed.push({ type: 'finish', total: this.total, best: this.best, newBest });
  }
}
