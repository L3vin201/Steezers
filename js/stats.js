import { GATE } from './gate.js';
// ==========================================================================
// stats.js – Statistiken des Fahrers
//
// Wird beim Fahren mitgezählt (Events aus Spieler und Trick-Wertung),
// lokal gespeichert und – wenn eingeloggt – mit dem Account abgeglichen
// (Tabelle profile_stats, nur für dich und deine Freunde sichtbar).
// ==========================================================================

const KEY = 'steezers.stats.v1';

export const EMPTY_STATS = {
  runs: 0,          // fertige Runs (bis ins Ziel)
  points: 0,        // Punkte über alle Runs
  bestRun: 0,       // bester Run (Punkte)
  tricks: 0,        // gestandene Tricks
  bestTrick: null,  // { name, points }
  bestCombo: 0,     // meiste Tricks in einer Combo
  airTime: 0,       // Sekunden in der Luft
  longestAir: 0,    // längster Sprung (s)
  flips: 0,         // Flips (Anzahl Umdrehungen)
  spins: 0,         // Spin-Grad gesamt
  rails: 0,         // Rails/Boxen/Tubes gefahren
  railTime: 0,      // Sekunden auf Rails
  crashes: 0,
  distance: 0,      // gefahrene Meter
  topSpeed: 0,      // km/h
  playTime: 0,      // Sekunden im Spiel
  parks: {},        // Runs je Park
  since: 0,         // Zeitstempel erste Fahrt
};

function load() {
  try {
    return { ...EMPTY_STATS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch (err) {
    return { ...EMPTY_STATS };
  }
}

/** Zwei Stände zusammenführen: Zähler und Bestwerte → jeweils der grössere */
export function mergeStats(a, b) {
  const out = { ...EMPTY_STATS };
  for (const k of Object.keys(EMPTY_STATS)) {
    const x = a ? a[k] : undefined;
    const y = b ? b[k] : undefined;
    if (k === 'bestTrick') out[k] = !x ? y || null : !y ? x : (y.points > x.points ? y : x);
    else if (k === 'parks') {
      out.parks = { ...(x || {}) };
      for (const [id, n] of Object.entries(y || {})) out.parks[id] = Math.max(out.parks[id] || 0, n);
    } else if (k === 'since') out[k] = Math.min(x || Infinity, y || Infinity) === Infinity ? 0 : Math.min(x || Infinity, y || Infinity);
    else out[k] = Math.max(Number(x) || 0, Number(y) || 0);
  }
  return out;
}

class Stats {
  constructor() {
    this.data = load();
    this.listeners = new Set();
    this._saveTimer = 0;
    this._lastD = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _changed() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      // Grosses Update (gate.js): nichts speichern
      if (!GATE) try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (err) { /* nur diese Sitzung */ }
      for (const fn of this.listeners) fn(this.data);
    }, 1500);
  }

  /** Vom Account übernommen (zusammengeführt) */
  replace(data) {
    this.data = mergeStats(this.data, data);
    this._changed();
  }

  /** Pro Frame im Spiel: Distanz, Spielzeit, Topspeed */
  frame(dt, player) {
    const s = this.data;
    if (!s.since) s.since = Date.now();
    s.playTime += dt;
    if (player.state !== 'crash') {
      if (this._lastD !== null) {
        const dd = player.d - this._lastD;
        if (dd > 0 && dd < 5) s.distance += dd;
      }
      s.topSpeed = Math.max(s.topSpeed, player.speed * 3.6);
    }
    this._lastD = player.d;
  }

  /** Neuer Run / Respawn: Distanz nicht über den Sprung hinweg zählen */
  jump() {
    this._lastD = null;
  }

  /** Spieler-Events */
  event(e) {
    const s = this.data;
    switch (e.type) {
      case 'land':
        s.airTime += e.airTime || 0;
        s.longestAir = Math.max(s.longestAir, e.airTime || 0);
        s.flips += Math.abs(e.flips || 0);
        s.spins += Math.round(Math.abs(e.spin || 0) / 90) * 90;
        break;
      case 'railOff':
        s.rails += 1;
        s.railTime += e.time || 0;
        break;
      case 'crash':
        s.crashes += 1;
        break;
      default:
        return;
    }
    this._changed();
  }

  /** Feed der Trick-Wertung (gestandene Tricks, Combos) */
  trick(f) {
    const s = this.data;
    if (f.type === 'trick') {
      s.tricks += 1;
      if (!s.bestTrick || f.points > s.bestTrick.points) s.bestTrick = { name: f.name, points: f.points };
    } else if (f.type === 'bank') {
      s.bestCombo = Math.max(s.bestCombo, f.count || 0);
    } else {
      return;
    }
    this._changed();
  }

  /** Run im Ziel */
  finishRun(lineId, score) {
    const s = this.data;
    s.runs += 1;
    s.points += Math.max(0, score);
    s.bestRun = Math.max(s.bestRun, score);
    s.parks = { ...s.parks, [lineId]: (s.parks[lineId] || 0) + 1 };
    this._changed();
  }
}

export const stats = new Stats();

/** Lieblingspark (meiste Runs) */
export function favouritePark(s) {
  let best = null;
  for (const [id, n] of Object.entries(s.parks || {})) if (!best || n > best[1]) best = [id, n];
  return best ? best[0] : null;
}
