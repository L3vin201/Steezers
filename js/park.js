// ==========================================================================
// park.js – Gelände und Park der gewählten Line (siehe lines.js)
//
// Koordinaten: Die Strecke läuft bergab in Richtung -Z.
// "d" = Distanz entlang der Linie in Metern (d = -z). Start bei d = 0.
// Die Geländehöhe ist eine analytische Funktion (heightAt), damit später
// die Arcade-Physik exakt dieselbe Oberfläche per Raycast/Abfrage nutzt,
// die auch gerendert wird.
// ==========================================================================

import { accelerateCollider } from './fastray.js';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LINES, MOODS } from './lines.js';
import { concreteMaterial } from './maps/materials.js';
import { buildFinishArena } from './finish.js';

// Palette (3D nutzt Abmischungen derselben Farben)
// Boden der Features: gleiche Farbe wie die Piste (siehe buildTerrain)
const FEATURE_CONCRETE = new THREE.Color(0xffffff).lerp(new THREE.Color(0xF2EFE8), 0.15);
const DYE = 0x2f7fd6; // Markierungsfarbe der Shaper (Lip, Kanten, Knuckle)
export const COLORS = {
  concrete: 0xF2EFE8,
  ink: 0x111111,
  signal: 0xFF4F1F,
  ice: 0x9CC7D9,
  pine: 0x1F3B2E,
  sky: 0xD3E0E2, // snow + ice gemischt: Himmel & Nebel
};

// Die aktuelle Line – wird von setLine aus lines.js befüllt. Das Objekt
// bleibt dasselbe (andere Module importieren es), nur der Inhalt wechselt.
export const LINE = {
  id: '', name: '', alt: 0, mood: '', start: 0, finish: 0, end: 0, features: [], inrun: null, dividers: null,
  half: 20, slope: 0.22, curve: [], sides: 'trees',
};

// Dunst-Farbe der Berge (= Nebelfarbe der Stimmung)

// --------------------------------------------------------------------------
// Hilfsfunktionen
// --------------------------------------------------------------------------

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
/** Weiches Fenster: 0 → 1 zwischen a-rIn..a, 1 → 0 zwischen b..b+rOut */
const win = (d, a, b, rIn, rOut = rIn) => smooth(a - rIn, a, d) * (1 - smooth(b, b + rOut, d));

/** Deterministischer Zufall, damit der Park immer gleich aussieht */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --------------------------------------------------------------------------
// Pistenmitte (Kurven) und Breite. Start- und Zielbereich laufen gerade.
// --------------------------------------------------------------------------

// Pistenmitte als Tabelle (1 m), wird in setLine berechnet
const CX_FROM = -80;
let cxTable = new Float32Array(1);

/** Polylinie durch LINE.path (linear, ausserhalb in der letzten Richtung weiter) */
function polyX(d) {
  const P = LINE.path;
  if (d <= P[0][0]) return P[0][1];
  let i = 0;
  while (i < P.length - 2 && d > P[i + 1][0]) i++;
  const [da, xa] = P[i], [db, xb] = P[i + 1];
  return xa + (xb - xa) * (d - da) / (db - da);
}

/** path: [[d, x], …] – Pistenmitte durch diese Punkte (weich, Catmull-Rom) */
function pathX(d) {
  if (LINE.tight) {
    // Polylinie, Ecken auf ±R m abgerundet (Mittelwert): gerade Abschnitte bleiben exakt
    const R = 5, N = 10;
    let sum = 0;
    for (let i = 0; i <= N; i++) sum += polyX(d - R + (2 * R * i) / N);
    return sum / (N + 1);
  }
  const P = LINE.path;
  if (d <= P[0][0]) return P[0][1];
  const n = P.length;
  if (d >= P[n - 1][0]) {
    const [da, xa] = P[n - 2], [db, xb] = P[n - 1];
    return xb + (xb - xa) / (db - da) * (d - db);   // in der letzten Richtung weiter
  }
  let i = 0;
  while (d > P[i + 1][0]) i++;
  const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n - 1, i + 2)];
  const h = p2[0] - p1[0];
  const t = (d - p1[0]) / h;
  const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0] || 1) * h;
  const m2 = (p3[1] - p1[1]) / (p3[0] - p1[0] || 1) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}

/** Kurven ohne Begradigung */
function rawCenter(d) {
  if (LINE.path) return pathX(d);
  let x = 0;
  for (const [amp, len, phase] of LINE.curve) x += amp * (Math.sin((d / len) * Math.PI * 2 + phase) - Math.sin(phase));
  return x * smooth(-20, 80, d); // aus dem Start gerade heraus
}

/**
 * Pistenmitte berechnen: Kurven, aber im Bereich jedes Features (Anlauf bis
 * Tisch bzw. Rail) ein gerader Abschnitt – wie in echten Parks. Weiche
 * Übergänge über 14 m. Im Zielbereich läuft die Piste gerade aus.
 */
function computeCenter() {
  if (LINE.tight && LINE.path) {
    const n = Math.ceil(LINE.end + 400 - CX_FROM) + 2;
    cxTable = new Float32Array(n);
    for (let i = 0; i < n; i++) cxTable[i] = pathX(CX_FROM + i);
    return;
  }
  // Banks liegen bewusst in Kurven, Baumstämme dürfen dem Weg folgen
  // straightLandings: gerade bis ans Ende der Landung (Wunsch des Besitzers:
  // in den Kurven darf nichts sein), sonst nur bis hinter den Tisch
  const zones = LINE.features.filter((f) => f.type !== 'bank' && f.type !== 'wall' && !f.log).map((f) => (f.type === 'kicker'
    ? [f.lip - f.length - (LINE.tight ? 14 : 48 + f.height * 6), f.lip + Math.max(kickerGap(f) + (LINE.tight ? 4 : 10), LINE.straightLandings ? (f.landing || 0) * 1.15 + 8 : 0)]
    : [f.start - (LINE.tight ? 8 : 42), f.start + f.length + (LINE.tight ? 3 : 8)]));
  zones.push([LINE.finish - 30, LINE.end + 400]);
  if (LINE.straightTo != null) zones.push([-400, LINE.straightTo]);
  zones.sort((a, b) => a[0] - b[0]);
  // Zonen mit kurzer Lücke zusammenlegen: für eine Kurve braucht es Platz
  const GAP = LINE.tight ? 8 : 34;   // tight (Old Town): enge Kurven direkt zwischen den Features
  const merged = [];
  for (const z of zones) {
    const last = merged[merged.length - 1];
    if (last && z[0] <= last[1] + GAP) last[1] = Math.max(last[1], z[1]);
    else merged.push([...z]);
  }
  // Jede Zone ist eine Gerade (Sehne der Kurve); der Zielbereich läuft gerade aus
  let segs = merged.map(([a, b]) => {
    const xa = rawCenter(a);
    const xb = b > LINE.finish ? xa : rawCenter(b);
    return { a, b, xa, m: (xb - xa) / (b - a) };
  });
  if (LINE.zigzag) {
    // zigzag (Wunsch des Besitzers: sichtbare Kurven): jeder gerade Abschnitt
    // läuft abwechselnd schräg nach links / rechts (Neigung ±zigzag, bei langen
    // Abschnitten weniger, damit die Piste nicht weit abdriftet). Dazwischen
    // biegt die Piste in den freien Stücken sichtbar ab. Erster Abschnitt und
    // Zielbereich gerade.
    let prev = null;
    segs = merged.map(([a, b], k) => {
      const len = b - a;
      const m = b > LINE.finish || k === 0 ? 0 : (k % 2 ? 1 : -1) * LINE.zigzag * Math.min(1, 180 / len);
      const xa = prev ? prev.xa + prev.m * (prev.b - prev.a) + (a - prev.b) * (prev.m + m) / 2 : 0;
      prev = { a, b, xa, m };
      return prev;
    });
  }
  const lineAt = (sg, d) => sg.xa + sg.m * (d - sg.a);
  // Hermite-Übergang (Lage + Richtung stimmen an beiden Enden)
  const hermite = (d0, x0, m0, d1, x1, m1, d) => {
    const h = d1 - d0;
    const t = (d - d0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * x1 + (t3 - t2) * h * m1;
  };
  const rawSlope = (d) => rawCenter(d + 0.5) - rawCenter(d - 0.5);

  const n = Math.ceil(LINE.end + 400 - CX_FROM) + 2;
  cxTable = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = CX_FROM + i;
    let x;
    const k = segs.findIndex((sg) => d < sg.b);
    if (k < 0) {
      x = lineAt(segs[segs.length - 1], d);
    } else if (d >= segs[k].a) {
      x = lineAt(segs[k], d);
    } else if (k > 0) {
      const p = segs[k - 1];
      const q = segs[k];
      x = hermite(p.b, lineAt(p, p.b), p.m, q.a, q.xa, q.m, d);
    } else {
      // vor der ersten Zone: aus der freien Kurve sanft in die Gerade
      const q = segs[0];
      const d0 = Math.max(CX_FROM, q.a - 40);
      x = d <= d0 ? rawCenter(d) : hermite(d0, rawCenter(d0), rawSlope(d0), q.a, q.xa, q.m, d);
    }
    cxTable[i] = x;
  }
}

/** x der Pistenmitte bei Distanz d */
export function centerX(d) {
  const f = clamp(d - CX_FROM, 0, cxTable.length - 1.001);
  const i = Math.floor(f);
  return cxTable[i] + (cxTable[Math.min(i + 1, cxTable.length - 1)] - cxTable[i]) * (f - i);
}

/** Richtung der Pistenmitte (dx/dd) */
export function centerSlope(d) {
  return (centerX(d + 0.5) - centerX(d - 0.5));
}

/** Halbe Pistenbreite – im Zielbereich wird es weit (Platz für den Lift) */
export function halfAt(d) {
  let h = LINE.half;
  if (LINE.tight) { const m = centerSlope(d); h *= Math.sqrt(1 + m * m); }
  return h + 26 * smooth(LINE.finish - 10, LINE.finish + 40, d) + 6 * (1 - smooth(-30, 10, d));
}

// --------------------------------------------------------------------------
// Höhenprofil der Linie
// Gefälle (Meter Abfall pro Meter) je nach Abschnitt, dann aufintegriert.
// --------------------------------------------------------------------------

function slopeAt(d) {
  let s = LINE.terrain ? LINE.terrain.slope(d) : LINE.slopeFn ? LINE.slopeFn(d) : LINE.slope;   // Map mit eigenem Gelände / eigenem Gefälle je Abschnitt
         // Grat oberhalb des Starts (Skate: flach, Stadt)
  s = mix(s, LINE.terrain?.startSlope ?? 0.1, win(d, -25, 6, 12)); // Startplattform
  // Schanze: langer, steiler Anlauf vom Startturm
  if (LINE.inrun) s = mix(s, LINE.inrun[2], win(d, LINE.inrun[0], LINE.inrun[1], 12, 18));

  for (const f of LINE.features) {
    // keepTerrain: Absprung im Hang (z. B. Sunset Hills) – das Gelände der Map bleibt, wie es ist
    if (f.keepTerrain) continue;
    if (f.type === 'kicker') {
      // Anlauf (In-run): bei grossen Kickern steiler und länger – man braucht
      // Tempo, um über den Tisch zu kommen. Kurz vor dem Absprung etwas flacher.
      const inrun = f.approachSlope ?? 0.1 + 0.035 * f.height;
      s = mix(s, inrun, win(d, f.lip - f.length - 26 - f.height * 6, f.lip - f.length - 6, 10, 6));
      s = mix(s, 0.12, win(d, f.lip - f.length - 8, f.lip, 4, 4));
      // ... und eine steile, lange Landung hinter dem Tisch (auch weite Sprünge landen weich)
      if (f.landSlope) {
        // Schanze: steile Landung, die über eine lange Strecke weich in den
        // Auslauf übergeht (bei hohem Tempo kein Knick)
        s = mix(s, f.landSlope, win(d, f.lip + 2.5, f.lip + f.landing * 0.45, 2.5, f.landing * 0.55));
      } else if (!f.stepUp) {
        s = mix(s, 0.5, win(d, f.lip + 2.5, f.lip + f.landing, 2.5, 14));
      }
      // Step-up: man landet auf der Plattform – kein steiler Hang dahinter
      // (sonst steht die Plattform am Ende hoch über dem Hang und braucht
      // eine riesige Landung; Wunsch des Besitzers)
    } else if (f.type === 'wall') {
      // Wallride liegt in der Kurve: Gefälle bleibt wie es ist
    } else if (f.type === 'pillow') {
      // Powder: Gelände-Feature, das Gefälle bleibt
    } else if (f.type === 'drop') {
      // Drop: Kante, dahinter kurz sehr steil hinunter (man fliegt mit Tempo darüber)
      s = mix(s, f.height / f.length, win(d, f.start, f.start + f.length, 0.4, 2));
    } else if (f.type === 'stairs') {
      // Treppe: steiles, gerades Stück (kurze Übergänge = klare Kante oben und unten)
      s = mix(s, f.slope, win(d, f.start, f.start + f.length, 1.2, 1.2));
    } else if (!f.keepSlope) {
      // Jibs: Gelände darum herum ruhig (ausser keepSlope: z. B. Tube in einer Landung)
      s = mix(s, Math.min(LINE.slope, 0.22), win(d, f.start - 12, f.start + f.length + 6, 6));
    }
  }

  if (LINE.tight && d > 0 && d < LINE.finish - 20) {
    // Querfahrt (Strecke läuft schräg/seitlich): Gefälle pro m Strecke bleibt gleich
    const m = centerSlope(d);
    s *= Math.sqrt(1 + m * m);
  }
  s = mix(s, 0.07, smooth(LINE.finish - 25, LINE.finish + 5, d)); // Zielauslauf
  s = mix(s, 0.025, smooth(LINE.finish + 10, LINE.finish + 40, d)); // flacher Platz vor der Talstation
  s = mix(s, 0.02, smooth(LINE.end, LINE.end + 40, d));
  s = mix(s, 0.14, smooth(LINE.end + 160, LINE.end + 320, d));   // Tal fällt weiter ab (Kulisse)
  return s;
}

const D_MIN = -240;
const D_MAX = 2200;
const STEP = 0.5;
const SAMPLES = Math.round((D_MAX - D_MIN) / STEP) + 1;
const profile = new Float32Array(SAMPLES);
let PROFILE_OFFSET = 0;

function computeProfile() {
  for (let i = 1; i < SAMPLES; i++) {
    const d = D_MIN + i * STEP;
    profile[i] = profile[i - 1] - slopeAt(d - STEP / 2) * STEP;
  }
  PROFILE_OFFSET = 0;
  PROFILE_OFFSET = sampleProfile(0);
}

/**
 * Mehr Tempo = weniger Zeit auf der Rail: Rails, Tubes und Boxen werden länger
 * (bis JIB_STRETCH), aber nur so weit, dass vor dem nächsten Feature in der
 * gleichen Spur Platz bleibt. Transfers (B direkt hinter A) bleiben, Jibs auf
 * Erhöhungen oder auf Landungen auch.
 */
const JIB_STRETCH = 1.25;   // nur gerade Jibs
function stretchJibs() {
  const F = LINE.features;
  for (const f of F) {
    if (!['rail', 'tube', 'box'].includes(f.type) || f.fixed || f.padH || f.onDeck || f.followGround || f.log || f.stairs || f.bend || f.profile) continue;   // Knick/Bogen bleiben wie gebaut
    const end = f.start + f.length;
    let limit = Infinity;
    for (const g of F) {
      if (g === f || g.type === 'bank') continue;
      if (Math.abs((g.x || 0) - (f.x || 0)) > (g.width || 3) / 2 + (f.width || 1) / 2 + 1.5) continue;
      const gs = g.type === 'kicker' ? g.lip - (g.length || 6) - 6
        : g.type === 'deck' ? g.start - (g.ramp || 7)
        : g.start - (g.launch ? g.launch.len * 1.4 + g.launch.gap : g.noStep || g.onDeck || g.padH ? 0 : 7.5);
      if (gs >= end - 0.1 && gs < limit) limit = gs;
    }
    const newEnd = Math.min(f.start + f.length * JIB_STRETCH, limit - 4);
    if (newEnd > end + 0.5) f.length = newEnd - f.start;
  }
}

/** Line wechseln: Features übernehmen, Höhenprofil neu rechnen */
export function setLine(def) {
  Object.assign(LINE, {
    id: def.id, name: def.name, alt: def.alt, mood: def.mood,
    start: def.start ?? 0, finish: def.finish, end: def.end,
    features: def.features.map((f) => ({ x: 0, ...f })),
    half: def.width / 2, slope: def.slope, curve: def.curve || [], sides: def.sides || 'trees',
    path: def.path || null, bareFinish: !!def.bareFinish, tight: !!def.tight, lampStep: def.lampStep || null, lampH: def.lampH || null, lampOff: def.lampOff ?? null, noArch: !!def.noArch, lampStrength: def.lampStrength ?? null,
    crisp: !!def.crispWalls,
    roundTables: !!def.roundTables,
    straightTo: def.straightTo ?? null,
    straightLandings: !!def.straightLandings,
    loopAt: def.loopAt ?? null,   // Line bergab: unten (stehen bleiben) zurück nach oben
    goal: def.goal ?? null,       // Ziel der Line (Session endet dort, game.js)
    goalReturn: def.goalReturn ?? null,   // Free Skate: s nach dem Ziel zurück nach oben
    sharpLips: !!def.sharpLips,   // Kanten: sofort abheben (player.js)
    zigzag: def.zigzag || 0,   // sichtbare Kurven: gerade Abschnitte abwechselnd schräg (Neigung)   // ganze Landung eines Kickers gerade (keine Kurve in der Landung)   // bis hier (m) keine Kurven, z. B. Kurven nur im Finale
  });
  LINE.terrain = def.terrain ? def.terrain(def) : null;   // eigenes Gelände der Map (js/maps/…), sonst Pistenband
  LINE.slopeFn = def.slopeAt || null;
  LINE.dragK = def.dragK ?? 1;      // Luftwiderstand je Map (kleiner = schneller)   // Pistenband-Map mit eigener Deko (z. B. Contest-Banden)   // Pistenband mit Gefälle je Abschnitt (z. B. Test Run: flache Stücke)
  stretchJibs();
  computeCenter();   // zuerst: das Gefälle braucht die Richtung (tight: Querfahrten)
  computeProfile();
}
setLine(LINES[0]);

function sampleProfile(d) {
  const f = (clamp(d, D_MIN, D_MAX) - D_MIN) / STEP;
  const i = Math.min(SAMPLES - 2, Math.floor(f));
  const t = f - i;
  return profile[i] + (profile[i + 1] - profile[i]) * t;
}

/** Höhe in der Mitte der Linie bei Distanz d */
export function baseHeight(d) {
  return sampleProfile(d) - PROFILE_OFFSET;
}

// --------------------------------------------------------------------------
// Kicker wie im echten Park: hinter der Kante ein Tisch (Table), dann die
// Knuckle (abgerundete Kante) und eine gebaute, steile Landung, die in den
// Hang übergeht. Seitenwände aus Boden mit 45°. Wer zu kurz springt, landet
// auf dem Tisch ("casen").
// --------------------------------------------------------------------------

const TABLE_SLOPE = 0.1;   // leichtes Gefälle auf dem Tisch
const KNUCKLE = 3;         // Länge der Rundung an der Knuckle (m)
const LAND_SLOPE = 0.58;   // Neigung der gebauten Landung (~30°)
const SIDE_SLOPE = 0.6;    // Seitenwände: horizontal pro Meter Höhe (steil geschnitten wie echte Kicker)
// Der Kicker steht auf einem breiten Schneehügel (wie in echten Parks):
// Tisch und Landung sind deutlich breiter als der Kicker, mit schrägen
// Flanken; neben dem Kicker fällt die Front des Hügels steil zur Anfahrt ab.
const MOUND_SLOPE = 1.5;   // Flanken von Tisch und Landung (horizontal pro m) – weich, wie geshapt
const KICKER_HILL_SLOPE = 0.35; // Kicker-Hügel: steile, kantige Seitenwände (Wunsch des Besitzers), kein langer Auslauf
// crispWalls (Wunsch des Besitzers): Wände bis ganz unten kantig – fast senkrecht,
// kleine scharfe Kante oben, unten kein Fuss (statt runder Schulter und Auslauf)
const CRISP_SLOPE = 0.1;   // Wand: horizontal pro m Höhe
const wallSlope = (s0) => (LINE.crisp ? CRISP_SLOPE : s0);
const kickerApron = () => 0.1; // Tisch so breit wie die Rampe (neben der Rampe nichts)
const KICKER_FLANK = 0.12; // Wände des Absprungs und des Tisches: fast senkrecht, kantig (horizontal pro m)

/** Tischlänge (Lip bis Knuckle) je nach Kickergrösse */
export function kickerGap(f) {
  return f.gap || Math.round((f.height * 1.45 + 2) * 2) / 2;
}

/** Form des Übergangs: grosse Kicker sind am Ende steiler (mehr Pop, mehr Airtime) */
const kickerCurve = (f) => f.curve || 1.5 + 0.13 * f.height;

/** Tisch liegt tiefer als die Kante – bei grossen Kickern mehr (längerer Flug) */
const tableDrop = (f) => 0.3 + 0.22 * f.height;
/** Höhe des Tisches direkt hinter der Lip */
const kickerTop = (f) => baseHeight(f.lip) + f.height - tableDrop(f);

/** Höhe der gebauten Kicker-Landschaft (Tisch + Landung) in der Mitte, oder -Infinity */
function kickerBuild(f, d) {
  const gap = kickerGap(f);
  if (d < f.lip || d > f.lip + f.landing + 30) return -Infinity;
  const top = kickerTop(f);
  const e = d - f.lip;
  // direkt hinter der Lip weich vom Lip-Niveau auf den Tisch (keine Stufe)
  const B = Math.max(1.2, tableDrop(f) * 1.6);
  const roll = e < B ? tableDrop(f) * (1 - e / B) ** 2 : 0;
  if (e <= gap) return top - TABLE_SLOPE * e + roll;
  // Knuckle: Gefälle wächst gleichmässig von TABLE_SLOPE auf LAND_SLOPE
  const k = e - gap;
  const land = f.landSlope || LAND_SLOPE;
  const kn = f.knuckle || KNUCKLE;
  const dS = land - TABLE_SLOPE;
  const drop = TABLE_SLOPE * k + dS * (Math.min(k, kn) ** 2) / (2 * kn) + dS * Math.max(0, k - kn);
  return top - TABLE_SLOPE * gap - drop;
}

/** Stufenhöhe einer Treppe (≈ 0.3 m pro Stufe) */
const stairSteps = (f) => Math.max(2, Math.round((f.length * f.slope) / 0.3));
const stairRiser = (f) => (f.length * f.slope) / stairSteps(f);
/**
 * Wallride: am Rand (Seite f.side) biegt die Piste auf f.width Metern steil zur
 * Wand hoch (bis f.height), weich ein- und auslaufend über die Länge.
 */
function wallHeight(f, u, d) {
  const t = (d - f.start) / f.length;
  if (t <= 0 || t >= 1) return 0;
  const w = smooth(0, 0.18, t) * (1 - smooth(0.82, 1, t));
  const k = (u * f.side - (halfAt(d) - f.width)) / f.width;
  if (k <= 0) return 0;
  return f.height * w * Math.min(1.2, k) ** 2;
}
/**
 * Klippe (Powder): über run m steigt das Gelände an (Kuppe), an der Kante
 * (f.start) fällt es auf 0.7 m um f.height ab – darunter geht der Hang weiter.
 * Seitlich (x0..x1) mit weichen Enden, Kante leicht unregelmässig.
 */
let TERRAIN_VIS = false;   // true nur beim Bauen des sichtbaren Geländes
function featureHeight(x, d, base) {
  let h = base;
  for (const f of LINE.features) {
    if (f.type === 'wall') {
      h += wallHeight(f, x, d);
      continue;
    }
    if (f.type === 'pillow') {
      const q = Math.hypot(x - f.x, d - f.d) / f.r;
      if (q < 1) h += f.height * Math.cos(q * Math.PI / 2) ** 1.5;
      continue;
    }
    if (f.type === 'stairs') {
      const onSteps = Math.abs(x - f.x) < f.width / 2 && d > f.start && d < f.start + f.length;
      const underMesh = TERRAIN_VIS && Math.abs(x - f.x) < f.width / 2 + 0.3 && d > f.start - 0.5 && d < f.start + f.length + 0.5;
      if (underMesh || ((onSteps))) h -= stairRiser(f) + 0.15;
      continue;
    }
    if (f.type !== 'kicker' || f.customMesh) continue;
    if (f.noHill && KICKER_MOUND) continue;   // steht auf dem Hügel eines Nachbar-Kickers
    let ax = Math.abs(x - (f.hillX ?? f.x));
    let dk = d;          // Lage entlang des Kickers (beim Hip im gedrehten Rahmen)
    let lift = 0;        // Hip: Höhenunterschied gerader Rahmen → Welt
    if (f.hip && KICKER_MOUND) {
      const L = hipLocal(f, x, d);
      ax = Math.abs(L.v);
      dk = f.lip + L.s;
      lift = base - baseHeight(dk);
    }
    if (KICKER_MOUND) {
      // Kicker mit Modell: Hügel (Tisch waagrecht + Landung) gehört zum Gelände
      let c = kickerHill(f, dk);
      if (c === -Infinity) continue;
      c += lift;
      // Seitenwand genau wie das sichtbare Modell (scharfe Kante, dann Flanke)
      const hr = Math.max(0, c - base);
      const out = Math.max(hr * wallSlope(KICKER_HILL_SLOPE), 0.06);
      // sichtbares Gelände (TERRAIN_VIS) etwas nach innen und tiefer: das grobe
      // Raster sticht sonst als Zacken durch die steile Wand des Hügel-Modells
      const inset = TERRAIN_VIS ? 0.8 : 0;
      const side = c - edgeDrop(LINE.crisp ? CRISP_EDGE : SHARP_EDGE, Math.max(0, ax + inset - kickerHillHalf(f, dk)) / out) * (hr + 0.1) - (TERRAIN_VIS ? 0.08 : 0);
      if (side > h) h = side;
      continue;
    }
    const c = kickerBuild(f, d);
    if (c === -Infinity) continue;      // vor der Lip: nur die Rampe (eigenes Modell), daneben nichts
    // Tisch und Landung so breit wie die Rampe, kantige Wände
    const w = f.width / 2 + kickerApron(f) + kickerLandingWiden(f, d, f.lip + kickerGap(f), f.lip + f.landing);
    const side = c - Math.max(0, ax - w) / KICKER_FLANK;
    if (side > h) h = side;
  }
  return h;
}

/** Geländehöhe an (x, d). Die Piste (|x| < 17) ist quer flach. */
// Seitenränder je nach Charakter der Line: [quadratisch, linear]
// Gelände neben der Piste: sanft ansteigende, wellige Hänge statt Wände.
// rise: Anstieg pro Meter, far: zusätzlicher Anstieg weit draussen,
// hill: Höhe der Hügel und Mulden
const SIDES = {
  trees: { rise: 0.1, far: 30, hill: 4.5 },
  bowl: { rise: 0.2, far: 55, hill: 3.5 },
  open: { rise: 0.05, far: 22, hill: 5.5 },
  town: { rise: 0, far: 0, hill: 0 },   // Old Town: Strassen flach, Häuser stehen davor
};

export function heightAt(x, d) {
  const u = x - centerX(d);            // seitlich relativ zur Pistenmitte
  const ax = Math.abs(u);
  const half = halfAt(d);
  const a = Math.max(0, ax - half);
  const base0 = baseHeight(d);
  if (LINE.terrain) return featureHeight(u, d, base0) + LINE.terrain.height(u, d);   // Map mit eigenem Gelände (js/maps/…)
  const S = SIDES[LINE.sides] || SIDES.trees;
  let h = (ax < half ? featureHeight(u, d, base0) : base0);

  if (a > 0) {
    // Gefräster Pistenrand: kleiner Schneewall, dann sanft wellig ansteigend
    const berm = 0.55 * smooth(0, 1.8, a) * (1 - smooth(3.5, 9, a));
    const rise = a * S.rise + S.far * smooth(30, 220, a);
    const k = smooth(3, 45, a);
    const hills = k * S.hill * (
      Math.sin(x * 0.034 + d * 0.021) * 0.6 +
      Math.sin(d * 0.043 - x * 0.027 + 1.3) * 0.45 +
      Math.sin(x * 0.091 + d * 0.067) * 0.18
    );
    h += berm + rise + hills + k * S.hill * 0.5;
  }
  return h;
}

// --------------------------------------------------------------------------
// Materialien
// --------------------------------------------------------------------------

/**
 * Feines Schneekorn als Bump-Map (Canvas, kachelbar).
 * Grobe Wellen + feines Korn, damit die Oberfläche nicht wie Plastik wirkt.
 */
const LAMP_N = 10;
const lampUniforms = {
  lampPos: { value: Array.from({ length: LAMP_N }, () => new THREE.Vector4(0, -9999, 0, 0)) },
  lampColor: { value: new THREE.Color(0xffe9cc) },
  lampOn: { value: 0 },
};
let lampSpots = [];

/** Lichtkegel in ein Material einbauen (behält vorhandene Shader-Anpassungen) */
/**
 * Abgefahrener Lack: wo die Fläche nach oben zeigt (Gleitfläche), ist der Lack
 * weg und blanker Stahl glänzt durch; der Rand ist leicht ausgefranst.
 */
function wornPaint(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWornP;\nvarying vec3 vWornN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWornP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWornN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWornP;\nvarying vec3 vWornN;')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        {
          // Kratzer: weiche Wellen statt Blöcke (keine Treppen am Rand)
          float h1 = 0.5 + 0.25 * sin(dot(vWornP.xz, vec2(17.0, 23.0))) + 0.25 * sin(dot(vWornP.xz, vec2(-31.0, 7.0)) + vWornP.y * 9.0);
          float bare = smoothstep(0.5, 0.8, normalize(vWornN).y + (h1 - 0.5) * 0.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.9) * (0.9 + h1 * 0.1), bare);
          roughnessFactor = mix(roughnessFactor, 0.26 + h1 * 0.12, bare);
          metalnessFactor = mix(metalnessFactor, 0.55, bare);
        }`);
  };
  mat.customProgramCacheKey = () => 'worn';
  return mat;
}

/**
 * Rail-Modell (assets/models/rail.glb, Meshy): gerades Rohr mit zwei geraden
 * Stützen. Daraus werden eine Stütze und eine Endkappe ausgeschnitten und auf
 * Einheitsmass gebracht (Dicke = Rohrradius 1). Im Park wird die Stütze genau
 * von der Rohrmitte bis in den Boden gestreckt, das Rohr selbst wird in der
 * richtigen Länge (mit Knicks) gebaut. Ohne Modell: gebaute Ständer.
 */
let RAIL_PARTS = null;
let TUBE_PARTS = null;   // gleiches Prinzip mit assets/models/tube.glb (dicke Ränder)
export async function loadRailModel() {
  const load = (url) => loadJibParts(url).catch((err) => { console.warn('Jib model not loaded', url, err); return null; });
  [RAIL_PARTS, TUBE_PARTS, KICKER_MOUND] = await Promise.all([
    load('assets/models/rail.glb'),
    load('assets/models/tube.glb'),
    loadKickerMound('assets/models/kicker.glb').catch((err) => { console.warn('Kicker model not loaded', err); return null; }),
  ]);
}

/**
 * Kicker aus assets/models/kicker.glb (Meshy): Absprung vor einem runden
 * Schneehügel, 1:1 wie modelliert (Form; Oberfläche = eigener Boden). Gemessen werden Boden,
 * Lip (höchster Punkt des Absprungs) und die Mitte des Absprungs – im Park wird
 * das Modell gleichmässig auf die Kickerhöhe skaliert und so verschoben, dass
 * der Absprung in der Mitte der Spur liegt.
 */
let KICKER_MOUND = null;
const KICKER_RAMP_STRETCH = 3.5;   // Absprung länger: zusammen mit dem Hügel (steigt bis zur Kante) ~33° an der Kante
async function loadKickerMound(url) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh) return null;
  const geo = mesh.geometry.clone();
  geo.applyMatrix4(mesh.matrixWorld);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const P = geo.attributes.position;
  const y0 = bb.min.y;
  const L = bb.max.z - bb.min.z;
  // Absprung = vorderer Teil (+z): Lip = höchster Punkt dort, Mitte aus der Breite ganz vorne
  let lipY = -Infinity;
  let lipZ = 0;
  let xa = Infinity;
  let xb = -Infinity;
  for (let i = 0; i < P.count; i++) {
    const z = P.getZ(i);
    const y = P.getY(i);
    if (z > bb.max.z - L * 0.4 && y > lipY) { lipY = y; lipZ = z; }
    if (z > bb.max.z - L * 0.12 && y > y0 + (bb.max.y - y0) * 0.05) { xa = Math.min(xa, P.getX(i)); xb = Math.max(xb, P.getX(i)); }
  }
  // Mitte des Absprungs an der Kante selbst messen (vorne ist die Rampe leicht schief)
  let la = Infinity;
  let lb = -Infinity;
  for (let i = 0; i < P.count; i++) {
    if (Math.abs(P.getZ(i) - lipZ) < L * 0.03 && P.getY(i) > lipY - (lipY - y0) * 0.08) {
      la = Math.min(la, P.getX(i));
      lb = Math.max(lb, P.getX(i));
    }
  }
  const cx = Number.isFinite(la) ? (la + lb) / 2 : (xa + xb) / 2;
  // Kuppe des Hügels (hinter dem Absprung) und Ende der Landung
  let peakY = -Infinity;
  let peakZ = 0;
  let zEnd = Infinity;
  for (let i = 0; i < P.count; i++) {
    const z = P.getZ(i);
    zEnd = Math.min(zEnd, z);
    if (z < lipZ - L * 0.15 && P.getY(i) > peakY) { peakY = P.getY(i); peakZ = z; }
  }
  // flaches Stück oben am Absprung (Plateau): vorne und hinten messen – es wird
  // im Park weggelassen, sonst springt man flach ab
  let lipFrontZ = lipZ;
  let lipBackZ = lipZ;
  for (let i = 0; i < P.count; i++) {
    const z = P.getZ(i);
    if (z > bb.max.z - L * 0.4 && Math.abs(P.getX(i) - cx) < (lb - la) / 2 && P.getY(i) > lipY - (lipY - y0) * 0.015) {
      lipFrontZ = Math.max(lipFrontZ, z);
      lipBackZ = Math.min(lipBackZ, z);
    }
  }
  return {
    geo, y0, lipY, lipZ: lipBackZ, lipFrontZ, cx, zEnd, L, rampStartZ: bb.max.z,
    tableZ: peakZ,                                 // hier wird der Tisch verlängert (Kuppe, flach)
    rampHalf: Number.isFinite(la) ? (lb - la) / 2 : (xb - xa) / 2,
    hillL: cx - bb.min.x, hillR: bb.max.x - cx,   // Hügel links/rechts vom Absprung (ungleich)
  };
}
async function loadJibParts(url) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh) return null;
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  g.applyMatrix4(mesh.matrixWorld);
  const P = g.attributes.position;
  g.computeBoundingBox();
  const bb = g.boundingBox;
  // Rohr liegt entlang der längsten Achse (x im Modell), oben
  const rp = (bb.max.z - bb.min.z) / 2;               // Rohrradius
  const yc = bb.max.y - rp;                          // Rohrmitte
  const legTris = [];
  const capTris = [];
  const capX = bb.max.x - rp * 2.5;
  // linke Stütze: Lage aus den Punkten deutlich unter dem Rohr bestimmen,
  // dann nur Dreiecke nehmen, die ganz in dieser Säule liegen (sonst kommen
  // lange Dreiecke der Rohr-Unterseite mit und werden zu langen Strichen)
  let sx = 0;
  let n = 0;
  for (let i = 0; i < P.count; i++) {
    if (P.getX(i) < 0 && P.getY(i) < yc - rp * 3) { sx += P.getX(i); n++; }
  }
  const colX = n ? sx / n : -0.3;
  let colW = 0;
  for (let i = 0; i < P.count; i++) {
    if (P.getX(i) < 0 && P.getY(i) < yc - rp * 3) colW = Math.max(colW, Math.abs(P.getX(i) - colX));
  }
  const inCol = (x) => Math.abs(x - colX) <= colW * 1.25 + 1e-4;
  for (let i = 0; i < P.count; i += 3) {
    let cx = 0;
    let cy = 0;
    let col = true;
    for (let k = 0; k < 3; k++) { cx += P.getX(i + k) / 3; cy += P.getY(i + k) / 3; col = col && inCol(P.getX(i + k)); }
    if (cy < yc - rp * 0.9 && col) legTris.push(i);              // linke Stütze
    else if (cy > yc - rp * 1.05 && cx > capX) capTris.push(i); // rechtes Rohrende
  }
  const part = (tris, fn) => {
    const pos = new Float32Array(tris.length * 9);
    tris.forEach((i, t) => {
      for (let k = 0; k < 3; k++) {
        const v = fn(P.getX(i + k), P.getY(i + k), P.getZ(i + k));
        pos.set(v, t * 9 + k * 3);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = mergeVertices(geo, 1e-5);
    m.computeVertexNormals();
    return m;
  };
  // Stütze: Mitte auf x/z = 0, oben (Rohrmitte) y = 0, unten y = -1
  let lx = 0;
  let lz = 0;
  let lyMin = Infinity;
  for (const i of legTris) for (let k = 0; k < 3; k++) { lx += P.getX(i + k); lz += P.getZ(i + k); lyMin = Math.min(lyMin, P.getY(i + k)); }
  lx /= legTris.length * 3;
  lz /= legTris.length * 3;
  const legH = yc - lyMin;
  const leg = part(legTris, (x, y, z) => [(x - lx) / rp, Math.min(0, (y - yc) / legH), (z - lz) / rp]);
  // Endkappe: Schnittebene bei x = capX → 0, Rohrachse = +y (wie CylinderGeometry)
  const cap = part(capTris, (x, y, z) => [(y - yc) / rp, (x - capX) / rp, (z - (bb.max.z + bb.min.z) / 2) / rp]);
  return { leg, cap, capLen: (bb.max.x - capX) / rp };
}

/** Ständer einer Park-Rail: Pfosten, Streben, Querträger und zwei Kufen im Schnee */
let STAND_GEO = null;
function railStand(mats, cx, groundY, topY, d, yaw, r) {
  if (!STAND_GEO) {
    STAND_GEO = {
      post: new THREE.BoxGeometry(0.09, 1, 0.09),
      saddle: new THREE.BoxGeometry(0.2, 0.035, 0.14),
      cross: new THREE.BoxGeometry(1.3, 0.07, 0.07),
      skid: new THREE.BoxGeometry(0.08, 0.06, 1.1),
      brace: new THREE.CylinderGeometry(0.022, 0.022, 1, 6),
    };
  }
  const G = STAND_GEO;
  const m = mats.railStand;
  const st = new THREE.Group();
  st.position.set(cx, groundY, -d);
  st.rotation.y = yaw;
  const h = Math.max(0.15, topY - groundY);
  const baseY = 0.03;                              // Kufen stecken knapp im Boden
  const post = new THREE.Mesh(G.post, m);
  post.scale.y = h - baseY;
  post.scale.x = post.scale.z = Math.max(1, r / 0.12);
  post.position.y = baseY + (h - baseY) / 2;
  st.add(post);
  const sad = new THREE.Mesh(G.saddle, m);
  sad.position.y = h - 0.02;
  sad.scale.x = Math.max(1, r / 0.1);
  st.add(sad);
  const cross = new THREE.Mesh(G.cross, m);
  cross.position.y = baseY + 0.05;
  st.add(cross);
  for (const sx of [-1, 1]) {
    const skid = new THREE.Mesh(G.skid, m);
    skid.position.set(sx * 0.62, baseY, 0);
    st.add(skid);
    // Strebe vom Pfosten schräg zum Querträger
    const a = new THREE.Vector3(0, baseY + (h - baseY) * 0.55, 0);
    const b = new THREE.Vector3(sx * 0.55, baseY + 0.07, 0);
    const v = b.clone().sub(a);
    const br = new THREE.Mesh(G.brace, m);
    br.scale.y = v.length();
    br.position.copy(a).addScaledVector(v, 0.5);
    br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
    st.add(br);
  }
  st.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return st;
}

function addLampPools(mat) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey && mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
    ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, lampUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLampWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 lampPos[${LAMP_N}];
        uniform vec3 lampColor;
        uniform float lampOn;
        varying vec3 vLampWorld;`)
      .replace('#include <opaque_fragment>', `
        if (lampOn > 0.0) {
          float L = 0.0;
          for (int i = 0; i < ${LAMP_N}; i++) {
            vec3 dv = vLampWorld - lampPos[i].xyz;
            float dd = dot(dv.xz, dv.xz);
            L += lampPos[i].w * exp(-dd / 520.0) * (1.0 - smoothstep(4.0, 12.0, abs(dv.y)));
          }
          outgoingLight += diffuseColor.rgb * lampColor * L * lampOn;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => prevKey() + '-lamps';
  return mat;
}

/** Sprühfarbe auf Schnee: fleckig, mit Sprenkeln und durchscheinendem Schnee */
function dyeMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.9,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.customProgramCacheKey = () => 'dye';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDyeWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDyeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vDyeWorld;
        float dyeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float dyeNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(dyeHash(i), dyeHash(i + vec2(1.0, 0.0)), f.x), mix(dyeHash(i + vec2(0.0, 1.0)), dyeHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 q = vDyeWorld.xz + vDyeWorld.y * 0.7;
          float n = dyeNoise(q * 6.0) * 0.6 + dyeNoise(q * 19.0) * 0.4;
          float a = 0.55 + 0.4 * smoothstep(0.2, 0.65, n);
          diffuseColor.a *= a;
          diffuseColor.rgb = mix(vec3(0.9, 0.94, 1.0), diffuseColor.rgb, 0.7 + 0.3 * n);
        }`);
  };
  return mat;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function concreteBumpTexture() {

  // Pixel-Rauschen: das harte Einzelpixel-Korn gab im Licht dunkle Sprenkel
  // ("schwarze Partikel"), vor allem neben der Piste und in der Sonne.
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(99);
  const h = new Float32Array(size * size);
  const octave = (cells, amp) => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = r() * 2 - 1;
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const fy = y / step;
      const y0 = Math.floor(fy) % cells;
      const y1 = (y0 + 1) % cells;
      let ty = fy - Math.floor(fy);
      ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = x / step;
        const x0 = Math.floor(fx) % cells;
        const x1 = (x0 + 1) % cells;
        let tx = fx - Math.floor(fx);
        tx = tx * tx * (3 - 2 * tx);
        const a = grid[y0 * cells + x0] + (grid[y0 * cells + x1] - grid[y0 * cells + x0]) * tx;
        const b = grid[y1 * cells + x0] + (grid[y1 * cells + x1] - grid[y1 * cells + x0]) * tx;
        h[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
  };
  octave(8, 22);     // grobe, weiche Wellen
  octave(32, 9);
  octave(64, 5);
  octave(128, 3);    // feines Korn, aber weich (kein Pixel-Rauschen)
  const img = g.createImageData(size, size);
  for (let i = 0; i < h.length; i++) {
    const v = Math.max(0, Math.min(255, 128 + h[i]));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function makeMaterials() {
  const makeGround = LINE.terrain?.groundMaterial ?? concreteMaterial;
  const bump = concreteBumpTexture();
  const ground = makeGround(bump);
  const hill = makeGround(bump);
  hill.polygonOffset = true;
  hill.polygonOffsetFactor = -1;
  hill.polygonOffsetUnits = -1;
  return {
    ground,
    shaped: ground,
    hill,
    dye: addLampPools(dyeMaterial()),
    // Box: Kunststoffdeck oben, lackierte Stahlwanne an den Seiten
    boxBody: addLampPools(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: true })),
    steel: addLampPools(new THREE.MeshStandardMaterial({ color: 0xb4bac0, roughness: 0.26, metalness: 0.9 })),
    tubeSteel: addLampPools(new THREE.MeshStandardMaterial({ color: 0x8e969e, roughness: 0.46, metalness: 0.8 })),
    ink: new THREE.MeshStandardMaterial({ color: COLORS.ink, roughness: 0.6, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.35, metalness: 0.6 }),
    // Rail: dunkel lackiert, oben (wo gerutscht wird) blank geschliffener Stahl
    railPaint: addLampPools(wornPaint(new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.55, metalness: 0.35 }))),
    railStand: addLampPools(new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.62, metalness: 0.3 })),
    // Tube: rot lackiert, oben abgefahren; Ränder im gleichen Lack
    tubePaint: addLampPools(wornPaint(new THREE.MeshStandardMaterial({ color: 0xa8302a, roughness: 0.42, metalness: 0.25 }))),
    tubeRim: addLampPools(new THREE.MeshStandardMaterial({ color: 0x9a2b26, roughness: 0.5, metalness: 0.25 })),
    logWood: new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.9 }),                                // Baumstamm
    logEnd: new THREE.MeshStandardMaterial({ color: 0xc89a66, roughness: 0.85 }),                                // Schnittfläche
    pine: new THREE.MeshStandardMaterial({ color: COLORS.pine, roughness: 0.9, flatShading: true }),
    signal: new THREE.MeshStandardMaterial({ color: COLORS.signal, roughness: 0.8, side: THREE.DoubleSide, flatShading: true }),
    ice: new THREE.MeshStandardMaterial({ color: COLORS.ice, roughness: 0.8, side: THREE.DoubleSide, flatShading: true }),
    tree: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, vertexColors: true }),
    rope: new THREE.LineBasicMaterial({ color: COLORS.ink }),
  };
}

// --------------------------------------------------------------------------
// Gelände
// --------------------------------------------------------------------------

function buildTerrain(mats) {
  // Raster in Pistenkoordinaten (u quer, d längs), dann auf die Pistenmitte gelegt
  const side = LINE.half + 260;
  // eigenes Gelände: Bereich vor dem Start / nach dem Ende und Zeilenabstand wählbar
  // (Hill Street: Zeilen genau auf den Treppenkanten, rowStep 0.5)
  const dFrom = LINE.terrain?.head != null ? -LINE.terrain.head : -150;
  const dTo = LINE.end + (LINE.terrain?.tail ?? 300);
  const L = dTo - dFrom;
  const segX = (LINE.terrain && LINE.terrain.segX) || 168;
  const segZ = Math.round(L / (LINE.terrain?.rowStep || 1.1)); // ~1 m: Tischkanten und Knuckles bleiben scharf
  const geo = new THREE.PlaneGeometry(2, L, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -(dFrom + dTo) / 2);

  // u ungleichmässig verteilen: Piste fein, Hänge grober
  const inner = LINE.half + 30;
  const mapU = (v) => {
    const a = Math.abs(v);
    const u = a < 0.55 ? (a / 0.55) * inner : inner + ((a - 0.55) / 0.45) * (side - inner);
    return Math.sign(v) * u;
  };

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const pisteMask = new Float32Array(pos.count);
  const pisteU = new Float32Array(pos.count);   // seitliche Lage zur Pistenmitte (Rillen folgen den Kurven)
  const cConcrete = new THREE.Color(COLORS.concrete);
  const cWhite = new THREE.Color(0xffffff);
  const cIce = new THREE.Color(COLORS.ice);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const u = mapU(pos.getX(i));
    const d = -pos.getZ(i);
    const x = centerX(d) + u;
    pos.setX(i, x);
    TERRAIN_VIS = true;
    pos.setY(i, heightAt(x, d));
    TERRAIN_VIS = false;
    uv.setXY(i, x / 3, d / 3); // Kachelung in Weltmetern

    // Piste: frisch präpariert, fast weiss. Hänge: leicht ins Eisblaue,
    // in Mulden etwas mehr (wirkt wie Schatten im Boden)
    const half = halfAt(d);
    const offPiste = smooth(half, half + 20, Math.abs(u));
    pisteMask[i] = 1 - smooth(half - 1.5, half + 0.5, Math.abs(u));
    pisteU[i] = u;
    const vary = 0.5 + 0.5 * Math.sin(x * 0.21 + d * 0.13) * Math.cos(d * 0.07);
    c.copy(cWhite).lerp(cConcrete, 0.15).lerp(cIce, offPiste * (0.08 + vary * 0.12));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('pisteMask', new THREE.BufferAttribute(pisteMask, 1));
  geo.setAttribute('pisteU', new THREE.BufferAttribute(pisteU, 1));
  geo.computeVertexNormals();
  // Relief sichtbar machen: Hänge, Wellen und Mulden leicht kühler/dunkler
  // (wie Streulicht vom blauen Himmel), Kuppen heller
  {
    const nrm = geo.attributes.normal;
    const cShade = new THREE.Color(0xa9bcd9);
    const cc = new THREE.Color();
    const eps = 1;
    for (let i = 0; i < pos.count; i++) {
      const ny = nrm.getY(i);
      const d = -pos.getZ(i);
      // Normale des Grundhangs an dieser Stelle (ohne Wellen/Wälle/Flanken)
      const sl = (baseHeight(d - eps) - baseHeight(d + eps)) / (2 * eps);
      const ny0 = 1 / Math.sqrt(1 + sl * sl);
      const dev = Math.min(1, Math.max(0, (ny0 - ny) / 0.07));
      const rel = pos.getY(i) - baseHeight(d);
      const dip = Math.min(1, Math.max(0, -rel / 0.5));
      const k = Math.min(0.6, dev * 0.5 + dip * 0.3);
      cc.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]).lerp(cShade, k);
      colors[i * 3] = cc.r;
      colors[i * 3 + 1] = cc.g;
      colors[i * 3 + 2] = cc.b;
    }
  }
  // City Air: neben der Rampe Strasse (Asphalt) statt Boden, auch die
  // Seitenwand des Gerüsts dunkel

  // Eigenes Gelände (z. B. Powder): steile Abbrüche zeigen Fels (Boden hält dort nicht)
  if (LINE.terrain && LINE.terrain.rockFaces) {
    const nrm = geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const k = 0.85 * smooth(0.72, 0.42, nrm.getY(i));
      if (!k) continue;
      colors[i * 3] += (0.33 - colors[i * 3]) * k;
      colors[i * 3 + 1] += (0.345 - colors[i * 3 + 1]) * k;
      colors[i * 3 + 2] += (0.37 - colors[i * 3 + 2]) * k;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // In Stücke von ~100 m teilen (gleiche Vertex-Daten, eigener Index-Bereich):
  // so fallen Stücke hinter der Kamera aus dem Bild (Frustum Culling). Als ein
  // einziges Mesh wurden immer alle ~470k Dreiecke gezeichnet.
  const group = new THREE.Group();
  group.name = 'terrain';
  const index = geo.index.array;
  const rowTris = segX * 6;
  const CH = 90;
  const p = geo.attributes.position;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  // Detailstufen je Stück (gleiche Vertices, gröberer Index): nah jeder
  // Rasterpunkt, ab 140 m jeder zweite, ab 320 m jeder vierte. Spart in der
  // Ferne den Grossteil der Dreiecke; die Ränder der Stücke bleiben gleich.
  const W = segX + 1;
  const coarseIndex = (r0, r1, step) => {
    const out = [];
    for (let r = r0; r < r1; r += step) {
      const rn = Math.min(r1, r + step);
      for (let c = 0; c < segX; c += step) {
        const cn = Math.min(segX, c + step);
        const a = r * W + c;
        const b = rn * W + c;
        const c1 = rn * W + cn;
        const d1 = r * W + cn;
        out.push(a, b, d1, b, c1, d1);
      }
    }
    return out;
  };
  const LOD_DIST = [0, 140, 320];
  const detailSteps = LINE.terrain?.lod === false ? [1] : [1, 2, 4];
  for (let r0 = 0; r0 < segZ; r0 += CH) {
    const r1 = Math.min(segZ, r0 + CH);
    // Hülle nur aus den Zeilen dieses Stücks (sonst wäre sie so gross wie das ganze Gelände)
    box.makeEmpty();
    for (let iy = r0; iy <= r1; iy++) {
      for (let ix = 0; ix <= segX; ix++) box.expandByPoint(v.fromBufferAttribute(p, iy * (segX + 1) + ix));
    }
    const center = box.getCenter(new THREE.Vector3());
    const lod = new THREE.LOD();
    lod.position.copy(center);
    detailSteps.forEach((step, li) => {
      const part = new THREE.BufferGeometry();
      for (const [k, attr] of Object.entries(geo.attributes)) part.setAttribute(k, attr);
      if (step === 1) part.setIndex(new THREE.BufferAttribute(index.slice(r0 * rowTris, r1 * rowTris), 1));
      else part.setIndex(coarseIndex(r0, r1, step));
      part.boundingBox = box.clone();               // Geometrie liegt in Weltkoordinaten
      part.boundingSphere = part.boundingBox.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(part, mats.ground);
      mesh.position.copy(center).negate();   // Vertices sind in Weltkoordinaten
      mesh.receiveShadow = true;
      lod.addLevel(mesh, LOD_DIST[li]);
    });
    group.add(lod);
  }
  return group;
}

// --------------------------------------------------------------------------
// Features: Rampen-Geometrie, die sich dem Gelände anschmiegt
// profileFn(t) → Höhe über Gelände, t = 0..1 entlang der Länge
// colorFn(part, i, segs) → THREE.Color für 'top' | 'side' | 'cap'
// --------------------------------------------------------------------------

// Profil der Seitenwände gebauter Features: [nach aussen (× spread), nach unten (× Höhe)]
const SHARP_EDGE = [[0, 0], [0.15, 0.012], [0.3, 0.05], [0.55, 0.3], [0.8, 0.6], [1, 0.88], [1.4, 1.0], [2.2, 1.04]];
const CRISP_EDGE = [[0, 0], [0.12, 0.03], [0.3, 0.16], [1, 1.0], [1.5, 1.02]];
const SOFT_EDGE = [[0, 0], [0.05, 0.015], [0.14, 0.06], [0.28, 0.16], [0.5, 0.36], [0.78, 0.66], [1.02, 0.88], [1.28, 0.98], [1.6, 1.03]];
/** Höhe der Seitenwand: wie viel (Anteil der Höhe) ist man out × spread neben der Kante gefallen */
function edgeDrop(P, x) {
  if (x <= 0) return 0;
  for (let i = 1; i < P.length; i++) {
    if (x <= P[i][0]) {
      const [x0, y0] = P[i - 1];
      const [x1, y1] = P[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return 2;
}

function rampGeometry({ dStart, length, width, x = 0, segs, profileFn, colorFn, bury = 2, sideSlope = 0, sharp = false, crisp = false }) {
  // x: fester Wert oder Funktion von d (folgt der Pistenmitte)
  const xAt = typeof x === 'function' ? x : () => x;
  const halfWidthAt = typeof width === 'function' ? (d) => width(d) / 2 : () => width / 2;
  const slices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const d = dStart + length * t;
    const base = baseHeight(d);
    const top = base + profileFn(t);
    // Mit sideSlope: Seitenwände laufen schräg bis knapp unter die Schneeoberfläche
    const spread = sideSlope ? sideSlope * Math.max(0, top - base) : 0;
    const xc = xAt(d);
    const half = halfWidthAt(d);
    slices.push({ z: -d, top, bottom: sideSlope ? base - 0.1 : base - bury, spread, xl: xc - half, xr: xc + half });
  }

  const pos = [];
  const col = [];
  const uvs = [];
  const pushQuad = (a, b, c2, d2, color, planar = false) => {
    // Kachelung in Weltmetern wie beim Gelände (Schneekorn als Bump);
    // steile Flächen nach Höhe, flache nach Grundriss
    const steep = !planar && Math.abs(a[1] - c2[1]) > Math.abs(a[2] - c2[2]) + Math.abs(a[0] - c2[0]) * 0.5;
    for (const p of [a, b, c2, a, c2, d2]) {
      pos.push(p[0], p[1], p[2]);
      col.push(color.r, color.g, color.b);
      if (steep) uvs.push((p[0] + p[2]) / 3, p[1] / 3);
      else uvs.push(p[0] / 3, p[2] / 3);
    }
  };

  for (let i = 0; i < segs; i++) {
    const s0 = slices[i];
    const s1 = slices[i + 1];
    const TL0 = [s0.xl, s0.top, s0.z], TR0 = [s0.xr, s0.top, s0.z];
    const TL1 = [s1.xl, s1.top, s1.z], TR1 = [s1.xr, s1.top, s1.z];
    const BL0 = [s0.xl - s0.spread, s0.bottom, s0.z], BR0 = [s0.xr + s0.spread, s0.bottom, s0.z];
    const BL1 = [s1.xl - s1.spread, s1.bottom, s1.z], BR1 = [s1.xr + s1.spread, s1.bottom, s1.z];
    if (sideSlope) {
      // Oberseite in Streifen: die weichen Kanten-Normalen wirken nur am Rand
      const e0 = Math.min(0.3, (s0.xr - s0.xl) * 0.06);
      const e1 = Math.min(0.3, (s1.xr - s1.xl) * 0.06);
      const xs0 = [s0.xl, s0.xl + e0, s0.xr - e0, s0.xr];
      const xs1 = [s1.xl, s1.xl + e1, s1.xr - e1, s1.xr];
      for (let q = 0; q < 3; q++) {
        pushQuad([xs0[q], s0.top, s0.z], [xs0[q + 1], s0.top, s0.z], [xs1[q + 1], s1.top, s1.z], [xs1[q], s1.top, s1.z], colorFn('top', i, segs), true);
      }
    } else {
      pushQuad(TL0, TR0, TR1, TL1, colorFn('top', i, segs));
    }
    if (sideSlope) {
      // gebauter Boden: abgerundete Schulter oben, schräge Wand, unten
      // weich in den Boden auslaufend (Profil: [nach aussen, nach unten])
      // knappe, saubere Kante oben (wie frisch geshapt), gerade Wand, unten
      // eine kleine Rundung in den Boden
      // runde Schulter, flachere Flanke, langer weicher Fuss ins Gelände
      // sharp: kantig geschnitten (Park-Kicker) – schmale Kante oben, gerade Wand, kurzer Fuss
      const P = crisp ? CRISP_EDGE : sharp ? SHARP_EDGE : SOFT_EDGE;
      const at = (sl, side, k) => {
        const h = sl.top - sl.bottom;
        const out = Math.max(sl.spread, crisp ? 0.03 : sharp ? 0.06 : 0.25);
        return side < 0
          ? [sl.xl - P[k][0] * out, sl.top - P[k][1] * h, sl.z]
          : [sl.xr + P[k][0] * out, sl.top - P[k][1] * h, sl.z];
      };
      for (let k = 0; k < P.length - 1; k++) {
        pushQuad(at(s0, 1, k + 1), at(s1, 1, k + 1), at(s1, 1, k), at(s0, 1, k), colorFn('side', i, segs));
        pushQuad(at(s0, -1, k + 1), at(s0, -1, k), at(s1, -1, k), at(s1, -1, k + 1), colorFn('side', i, segs));
      }
    } else {
      pushQuad(BR0, BR1, TR1, TR0, colorFn('side', i, segs));
      pushQuad(BL0, TL0, TL1, BL1, colorFn('side', i, segs));
    }
  }
  // Rückwand (talseitig) und Stirnseite (bergseitig)
  const sN = slices[segs];
  pushQuad([sN.xl - sN.spread, sN.bottom, sN.z], [sN.xl, sN.top, sN.z], [sN.xr, sN.top, sN.z], [sN.xr + sN.spread, sN.bottom, sN.z], colorFn('cap', segs, segs));
  const s0 = slices[0];
  if (s0.top - s0.bottom > bury + 0.01) {
    pushQuad([s0.xl, s0.bottom, s0.z], [s0.xr, s0.bottom, s0.z], [s0.xr, s0.top, s0.z], [s0.xl, s0.top, s0.z], colorFn('cap', 0, segs));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (sideSlope) {
    // gemeinsame Punkte zusammenlegen: weiche Kanten statt harter Flächen
    const merged = mergeVertices(geo, 1e-3);
    merged.computeVertexNormals();
    return merged;
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gleitfläche für Rails/Boxen: gerade Linie von a nach b (Oberkante).
 * catchRadius = wie nah man seitlich sein muss, um einzurasten.
 */
function slideLine(a, b, kind, feature, catchRadius) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  dir.normalize();
  return { a: a.clone(), b: b.clone(), dir, len, kind, feature, catchRadius };
}

// Die Markierung folgt dem vorhandenen Mesh, auch auf der gekrümmten Rampe.
function setKickerCue(geometry, f, widthAt, reference, section, xOffset = f.x) {
  if (LINE.id !== 'skyridge') return;
  const p = geometry.attributes.position;
  const cue = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const d = -p.getZ(i);
    cue[i * 3] = d - reference;
    cue[i * 3 + 1] = (p.getX(i) - centerX(d) - xOffset) / widthAt(d);
    cue[i * 3 + 2] = section;
  }
  geometry.setAttribute('parkCue', new THREE.BufferAttribute(cue, 3));
}

function buildKicker(f, mats) {
  const group = new THREE.Group();
  if (KICKER_MOUND) {
    // Kicker-Modell 1:1 (Absprung + Hügel), auch als feste Fläche
    const colliders = [];
    group.add(hipped(f, kickerMound(f, mats, colliders)));
    return { group, colliders };
  }
  const cConcrete = FEATURE_CONCRETE.clone();
  const cSide = cConcrete;
  // Übergang (Transition): Kreisbogen-ähnlich, Absprung ~28° zum Hang.
  // Seitenwände schräg wie gebauter Boden.
  const geo = rampGeometry({
    dStart: f.lip - f.length,
    length: f.length,
    width: f.width,
    x: (d) => centerX(d) + f.x,
    segs: 24,
    profileFn: (t) => f.height * Math.pow(t, kickerCurve(f)),
    colorFn: (part) => (part === 'top' ? cConcrete : cSide),
    // kantige, fast senkrechte Seitenwände wie ein geshapter Park-Kicker
    sideSlope: KICKER_FLANK,
    sharp: true,
  });
  setKickerCue(geo, f, () => f.width / 2, f.lip, 1);
  const mesh = new THREE.Mesh(geo, mats.shaped);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.feature = f;
  group.add(mesh);
  const colliders = [mesh];

  // Tisch, Knuckle und Landung als sauber geformter Boden (die Physik
  // nutzt weiterhin das Gelände, siehe kickerBuild – gleiche Form)
  {
    const gap = kickerGap(f);
    let end = f.lip + gap + 2;
    while (end < f.lip + f.landing + 30 && kickerBuild(f, end) - baseHeight(end) > 0.06) end += 0.5;
    const strip = (start, width, xOff, prof, sharp) => {
      const L = end - start;
      const geometry = rampGeometry({
        dStart: start,
        length: L,
        width,
        x: (d) => centerX(d) + f.x + xOff,
        segs: Math.max(16, Math.ceil(L * 1.4)),
        // knapp über dem Gelände (kein Flimmern), am Ende unter den Boden
        profileFn: (t) => {
          const d = start + t * L;
          return Math.max(0, prof(d) - baseHeight(d)) + 0.05 * (1 - smooth(0.82, 1, t)) - 0.08 * smooth(0.9, 1, t);
        },
        colorFn: () => cConcrete,
        sideSlope: sharp ? KICKER_FLANK : MOUND_SLOPE,
        sharp,
      });
      setKickerCue(geometry, f, (d) => width(d) / 2, f.lip + gap, 2, f.x + xOff);
      const m = new THREE.Mesh(geometry, mats.shaped);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.feature = f;
      group.add(m);
      colliders.push(m);
    };
    if (KICKER_MOUND) {
      group.add(hipped(f, kickerMound(f, mats, colliders)));
    } else {
      // Mitte: Tisch ab der Lip (nahtlos an den Absprung, kantig), Knuckle, Landung
      const width = (d) => f.width + 2 * (kickerApron(f) + kickerLandingWiden(f, d, f.lip + gap, f.lip + f.landing));
      strip(f.lip, width, 0, (d) => kickerBuild(f, d), true);
    }
    // Shaper-Farbe: Linie an der Lip, an beiden Kanten des Absprungs und am Knuckle
    rampDye(group, f, mats, f.lip - f.length, f.length, f.width, (t) => f.height * Math.pow(t, kickerCurve(f)));
    const kd = f.lip + gap;
    const knuckle = new THREE.Mesh(rampGeometry({
      dStart: kd - 0.18, length: 0.36, width: f.width - 0.3, segs: 2,
      x: (d) => centerX(d) + f.x,
      profileFn: (t) => kickerBuild(f, kd - 0.18 + 0.36 * t) - baseHeight(kd - 0.18 + 0.36 * t) + 0.07,
      colorFn: () => new THREE.Color(DYE), bury: 0.02,
    }), mats.dye);
    knuckle.receiveShadow = true;
    if (!KICKER_MOUND) group.add(knuckle);
  }
  return { group, colliders };
}

/**
 * Kicker-Modell auf diesen Kicker setzen: gleichmässig skaliert (Lip = Kickerhöhe),
 * Lip genau bei f.lip, Absprung in der Spurmitte; folgt Gelände und Pistenkurve.
 * Das Modell ist auch die feste Fläche für die Physik.
 */
const KICKER_RAMP_WIDE = 1.4;   // Absprung etwas breiter (der Hügel bleibt gleich breit, Platz daneben bleibt)
// pro Kicker noch breiter: f.rampWide (z. B. 1.3) – nur Breite, Form bleibt (erlaubt laut Besitzer)
const rampWide = (f) => KICKER_RAMP_WIDE * (f.rampWide || 1);
const KICKER_HILL_H = 0.5;   // Hügel (Tisch) = halbe Kickerhöhe, der Absprung steht ganz darauf
const KICKER_TABLE_K = 1.3;   // Tischlänge (Faktor): länger = man landet weiter oben in der Landung
const TABLE_ROUND = 0.4;      // hinterer Anteil des Tisches, der sich rund zur Landung neigt
const TABLE_EDGE = 0.07;      // Neigung am Tischende (dort beginnt der Knuckle)
const kickerTableEnd = (f) => f.lip + Math.max(f.hip ? 0 : kickerGap(f), (8.5 + f.height * 1.5) * KICKER_TABLE_K * (f.hip ? 0.55 : 1));
/** Skalierung des Absprung-Modells: er bildet die obere Hälfte der Kickerhöhe */
function kickerRampScale(f) {
  const K = KICKER_MOUND;
  // rampOnly: nur der Absprung, direkt auf dem Boden – er macht die ganze Höhe
  // (gleiche Form, nur grösser); sonst steht er auf dem Hügel (halbe Höhe)
  return (f.height * (f.rampOnly ? 1 : 1 - KICKER_HILL_H)) / (K.lipY - K.y0);
}
/** Länge des Absprungs aus dem Modell auf diesem Kicker (m) */
function kickerRampLen(f) {
  const K = KICKER_MOUND;
  return (K.rampStartZ - K.lipFrontZ) * kickerRampScale(f) * KICKER_RAMP_STRETCH;
}
/** Oberfläche des Hügels in der Mitte (Boden unter dem Absprung) */
function kickerHillY(f, d) {
  if (f.rampOnly) return baseHeight(d);   // nur Absprung: steht auf dem Boden
  const c = kickerHill(f, d);
  return c === -Infinity ? baseHeight(d) : Math.max(baseHeight(d), c);
}

/**
 * Hügel unter und hinter dem Absprung (Skizze des Besitzers): beginnt mit dem
 * Absprung und steigt mit ihm an, oben ein WAAGRECHTER Tisch (egal wie das
 * Gelände darunter ist), etwas tiefer als die Kante; am Ende des Tisches die
 * Landung bis aufs Gelände. Absolute Höhe in der Mitte, oder -Infinity.
 */
function kickerHill(f, d) {
  const d0 = f.lip - kickerRampLen(f);
  if (d < d0) return -Infinity;
  const yT = baseHeight(f.lip) + f.height * KICKER_HILL_H;           // Tisch (waagrecht)
  if (d <= f.lip) {
    // Hügel steigt mit dem Absprung an und wird genau an der Kante flach
    // (Kante von Ansteigen zu Flach = Lip des Absprungs)
    const t = (d - d0) / (f.lip - d0);
    const b = baseHeight(d);
    return b + (yT - b) * Math.pow(t, 1.8);
  }
  if (f.spine) {
    // SPINE: kein Tisch – gleich hinter der Kante beginnt die Landung, auf
    // Kantenhöhe (Grat). Man springt über den Grat in die Landung.
    // knapp unter der Kante und gleich steil: der Grat ist eine scharfe
    // Kante, sonst klebt man drüber statt abzuheben
    const yS = baseHeight(f.lip) + f.height * 0.97 - 0.35;
    const k = d - f.lip;
    const kn = 0.4;
    const sl = Math.max(0, baseHeight(f.lip) - baseHeight(f.lip + 1));
    const land = Math.max(0.55, sl + 0.36);
    const y = yS - land * (Math.min(k, kn) ** 2) / (2 * kn) - land * Math.max(0, k - kn);
    return y > baseHeight(d) ? y : -Infinity;
  }
  if (f.stepUp) {
    // STEP-UP: hinter der Kante eine Lücke, dann eine HÖHERE Plattform zum
    // Landen (über der Kante), danach runter wie eine normale Landung
    const S = stepUpShape(f);
    if (d < f.lip + S.gap) return -Infinity;
    const yU = baseHeight(f.lip) + f.height + S.up;
    const e = d - (f.lip + S.gap);
    // Plattform fällt etwa wie die Piste: man landet nicht flach (Tempo bleibt)
    const ds0 = Math.max(0.12, Math.min(0.3, baseHeight(f.lip + S.gap) - baseHeight(f.lip + S.gap + 1)));
    if (e <= S.deck) return yU - ds0 * e;
    const k = e - S.deck;
    const kn = 2 + f.height * 0.6;
    const sl = Math.max(0, baseHeight(f.lip) - baseHeight(f.lip + 1));
    const land = Math.max(0.52, sl + 0.34);
    const y0 = yU - ds0 * S.deck;
    const y = y0 - ds0 * k - (land - ds0) * (Math.min(k, kn) ** 2) / (2 * kn) - (land - ds0) * Math.max(0, k - kn);
    return y > baseHeight(d) ? y : -Infinity;
  }
  // ---- TISCH ----
  // endet ein Stück vor der Landestelle mit normalem Tempo; die Luftbremse im
  // Fahrer hilft nur, wenn man sonst über die Landung hinaus fliegen würde
  // Hip: kurzer Tisch (man springt seitlich weg, landet früh)
  const dT = kickerTableEnd(f);
  // hinterer Teil des Tisches leicht rund (Wölbung), damit er ohne Knick in
  // die Landung übergeht: flach bis r0, dann sanft bis zur Neigung TABLE_EDGE
  if (LINE.roundTables) {
    // Wunsch des Besitzers: Tisch und Landung als EIN glatter Hügel – hinter der
    // Kante steigt der Tisch leicht an (Kuppe), dann wird es stetig steiler bis
    // zur Landeneigung, ohne Knick. Neigung s(k) = -RISE + (land + RISE)·(k/K)³
    // (k = Abstand zur Kante), Höhe = Integral davon; danach gerade Landung.
    // Hoch 3: lange fast eben, die Rundung liegt hinten – die Landung bleibt
    // ungefähr dort, wo sie mit dem flachen Tisch war.
    const RISE = 0.08;
    const kn = f.knuckle || Math.max(KNUCKLE, 1.5 + f.height * 0.9);
    const sl = Math.max(0, baseHeight(dT) - baseHeight(dT + 1));
    const land = Math.max(0.52, sl + 0.34);
    const K = (dT - f.lip) + kn;
    const k = d - f.lip;
    const y = k <= K
      ? yT + RISE * k - (land + RISE) * (k ** 4) / (4 * K ** 3)
      : yT + RISE * K - (land + RISE) * K / 4 - land * (k - K);
    return y > baseHeight(d) ? y : -Infinity;
  }
  const r0 = f.lip + (dT - f.lip) * (1 - TABLE_ROUND);
  const rl = Math.max(0.1, dT - r0);
  if (d <= r0) return yT;
  if (d <= dT) return yT - TABLE_EDGE * (d - r0) ** 2 / (2 * rl);
  const yE = yT - TABLE_EDGE * rl / 2;   // Höhe am Tischende
  // ---- LANDUNG ----
  // Knuckle: runder Übergang von der Tischneigung zur Landeneigung, dann
  // gerade bis aufs Gelände – immer steiler als die Piste darunter
  const k = d - dT;
  const kn = f.knuckle || Math.max(KNUCKLE, 1.5 + f.height * 0.9);
  const s = Math.max(0, baseHeight(dT) - baseHeight(dT + 1));
  const land = Math.max(0.52, s + 0.34);   // deutlich steiler als die Piste: kurze Landung
  const ds = land - TABLE_EDGE;
  const y = yE - TABLE_EDGE * k - ds * (Math.min(k, kn) ** 2) / (2 * kn) - ds * Math.max(0, k - kn);
  return y > baseHeight(d) ? y : -Infinity;
}

/** Hip: alle Teile des gebauten Kickers drehen (Modell, Rückwand, Hügel) */
function hipped(f, group) {
  if (f.hip) group.traverse((m) => { if (m.isMesh) hipRemap(f, m.geometry); });
  return group;
}

/**
 * HIP: der ganze Kicker (Absprung, Hügel, Landung) ist um f.hip Grad zur
 * Fallinie gedreht (+ = Richtung +x). Lokale Lage: s entlang des Kickers ab
 * der Kante, v quer dazu. x ist relativ zur Pistenmitte.
 */
function hipLocal(f, x, d) {
  const a = (f.hip * Math.PI) / 180;
  const dx = x - (f.x || 0), dd = d - f.lip;
  return { s: dx * Math.sin(a) + dd * Math.cos(a), v: dx * Math.cos(a) - dd * Math.sin(a) };
}
/** Hip: Modell, das gerade gebaut wurde, in die gedrehte Lage bringen */
function hipRemap(f, geo) {
  const a = (f.hip * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const d = -P.getZ(i);
    const v = P.getX(i) - centerX(d) - (f.x || 0);
    const s = d - f.lip;
    const yrel = P.getY(i) - baseHeight(d);
    const xr = (f.x || 0) + v * ca + s * sa;
    const d2 = f.lip + s * ca - v * sa;
    P.setXYZ(i, centerX(d2) + xr, baseHeight(d2) + yrel, -d2);
  }
  P.needsUpdate = true;
  geo.computeVertexNormals();
  if (geo.attributes.pn) physicsNormals(geo);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
}

/** Step-up: Lücke, Höhe der Plattform über der Kante, Länge der Plattform */
function stepUpShape(f) {
  const o = f.stepUp === true ? {} : f.stepUp;
  return { gap: o.gap ?? 4 + f.height * 0.9, up: o.up ?? 0.8, deck: o.deck ?? 7 + f.height };
}

/** Ende der Landung (Distanz), wo der Hügel aufs Gelände trifft */
export function kickerLandEnd(f) {
  // Absprung im Hang (keepTerrain): Landezone = Rückseite des Hügels bis f.landing
  if (f.keepTerrain && f.landing) return f.lip + f.landing;
  if (f._landEnd == null) {
    let dE = f.stepUp ? f.lip + stepUpShape(f).gap + 0.5 : f.lip + 5;
    while (dE < f.lip + 200 && kickerHill(f, dE) !== -Infinity) dE += 0.5;
    f._landEnd = dE;
  }
  return f._landEnd;
}

/** Die optionale Mehrbreite pro Seite beginnt erst hinter dem Tisch. */
function kickerLandingWiden(f, d, start, end) {
  return f.landingWiden && d > start && end > start ? f.landingWiden * smooth(start, end, d) : 0;
}

/** Halbe Breite des Hügels entlang der Linie, gemeinsam für Mesh und Physik. */
function kickerHillHalf(f, d) {
  const K = KICKER_MOUND;
  const rampHalf = K.rampHalf * kickerRampScale(f) * rampWide(f);   // Absprung, wie gebaut
  const base = rampHalf * 1.5 + 1.8 + (f.hillWiden || 0);
  return f.landingWiden ? base + kickerLandingWiden(f, d, kickerTableEnd(f), kickerLandEnd(f)) : base;
}

/**
 * Kicker mit dem Modell des Besitzers: Absprung aus dem Modell (Form wie
 * modelliert, Kante abgeflacht wie abgemacht), gleichmässig auf die
 * Kickerhöhe skaliert, steht auf der Piste. Der Hügel (kickerHill) ist eigener
 * Boden mit weichen Flanken und gehört zum Gelände (Physik).
 */
/**
 * Weiche Normalen nur für die Physik (Attribut 'pn'): Flächennormalen an
 * gleichen Punkten gemittelt. Der Fahrer fährt so über einen runden Radius
 * statt über einzelne Dreiecke (kein Rattern), Form und Aussehen bleiben gleich.
 */
function physicsNormals(g) {
  const P = g.attributes.position;
  const key = (i) => `${Math.round(P.getX(i) * 200)},${Math.round(P.getY(i) * 200)},${Math.round(P.getZ(i) * 200)}`;
  const acc = new Map();
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3(); const fn = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    fn.subVectors(c, b).cross(a.clone().sub(b));   // Länge ~ Fläche: grosse Flächen zählen mehr
    for (let k = 0; k < 3; k++) {
      const kk = key(i + k);
      const v = acc.get(kk) || acc.set(kk, new THREE.Vector3()).get(kk);
      v.add(fn);
    }
  }
  const out = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const v = acc.get(key(i)).clone().normalize();
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  g.setAttribute('pn', new THREE.BufferAttribute(out, 3));
}

function kickerMound(f, mats, colliders) {
  const K = KICKER_MOUND;
  const sc = kickerRampScale(f);
  const group = new THREE.Group();
  // --- Absprung: nur die Dreiecke der Rampe aus dem Modell
  const src = K.geo.index ? K.geo.toNonIndexed() : K.geo;
  const SP = src.attributes.position;
  const inRamp = (i) => SP.getZ(i) >= K.lipZ - K.L * 0.02 && Math.abs(SP.getX(i) - K.cx) <= K.rampHalf * 1.05;
  const pos = [];
  for (let i = 0; i < SP.count; i += 3) {
    if (!(inRamp(i) && inRamp(i + 1) && inRamp(i + 2))) continue;
    for (let k = 0; k < 3; k++) {
      const z = SP.getZ(i + k);
      // flaches Stück an der Kante weg, Rampe länger (flachere Kante)
      const d = z < K.lipFrontZ ? f.lip : f.lip + (K.lipFrontZ - z) * sc * KICKER_RAMP_STRETCH;
      const x = centerX(d) + f.x + (SP.getX(i + k) - K.cx) * sc * rampWide(f);
      const y = kickerHillY(f, d) + (SP.getY(i + k) - K.y0) * sc - 0.03;   // steht ganz auf dem Hügel
      pos.push(x, y, -d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = pos.length / 3;
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    uv[i * 2] = pos[i * 3] / 3;
    uv[i * 2 + 1] = pos[i * 3 + 2] / 3;
    col[i * 3] = FEATURE_CONCRETE.r; col[i * 3 + 1] = FEATURE_CONCRETE.g; col[i * 3 + 2] = FEATURE_CONCRETE.b;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  physicsNormals(g);
  g.computeBoundingSphere();
  setKickerCue(g, f, () => K.rampHalf * sc * rampWide(f), f.lip, 1);
  const ramp = new THREE.Mesh(g, mats.shaped);
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  ramp.userData.feature = f;
  group.add(ramp);
  colliders.push(ramp);
  // --- Rückseite des Absprungs (Wunsch des Besitzers): senkrechte, gefüllte

  // Oberkante folgt genau der Kante des Modells, die Form des Absprungs bleibt.
  {
    const top = new Map();   // x (gerundet) → höchster Punkt an der Kante
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(-pos[i + 2] - f.lip) > 0.02) continue;
      const kx = Math.round(pos[i] * 200) / 200;
      if (!top.has(kx) || top.get(kx) < pos[i + 1]) top.set(kx, pos[i + 1]);
    }
    // obere Hülle: tiefe Punkte des Modells an der Kante (Unterseite) weglassen
    const xs = [];
    for (const x of [...top.keys()].sort((a, b) => a - b)) {
      while (xs.length >= 2) {
        const x1 = xs[xs.length - 2], x2 = xs[xs.length - 1];
        const cr = (x2 - x1) * (top.get(x) - top.get(x1)) - (top.get(x2) - top.get(x1)) * (x - x1);
        if (cr >= 0) xs.pop(); else break;
      }
      xs.push(x);
    }
    if (xs.length >= 2) {
      const yB = kickerHillY(f, f.lip) - 0.05;   // knapp in den Tisch hinein
      const z = -(f.lip + 0.005);
      const wp = [];
      for (let i = 0; i < xs.length - 1; i++) {
        const xa = xs[i], xb = xs[i + 1], ya = top.get(xa), yb = top.get(xb);
        // beidseitig (die Kante des Modells verläuft nicht überall gleich herum)
        wp.push(xa, yB, z, xb, yb, z, xb, yB, z, xa, yB, z, xa, ya, z, xb, yb, z);
        wp.push(xa, yB, z, xb, yB, z, xb, yb, z, xa, yB, z, xb, yb, z, xa, ya, z);
      }
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
      const wn = wp.length / 3;
      const wuv = new Float32Array(wn * 2);
      const wc = new Float32Array(wn * 3);
      for (let i = 0; i < wn; i++) {
        wuv[i * 2] = wp[i * 3] / 3; wuv[i * 2 + 1] = wp[i * 3 + 1] / 3;
        wc[i * 3] = FEATURE_CONCRETE.r; wc[i * 3 + 1] = FEATURE_CONCRETE.g; wc[i * 3 + 2] = FEATURE_CONCRETE.b;
      }
      wg.setAttribute('uv', new THREE.BufferAttribute(wuv, 2));
      wg.setAttribute('color', new THREE.BufferAttribute(wc, 3));
      wg.computeVertexNormals();
      const back = new THREE.Mesh(wg, mats.shaped);
      back.castShadow = true;
      back.receiveShadow = true;
      back.userData.feature = f;
      group.add(back);
    }
  }
  // --- Hügel: Tisch waagrecht, Landung bis aufs Gelände (gleiche Form wie die Physik)
  // (noHill: steht auf dem gemeinsamen Hügel des Nachbarn, siehe hillX/hillWiden;
  // terrain: Gelände-Kicker, die Landung ist der Hang selbst)
  if (f.noHill) return group;
  const d0 = f.lip - kickerRampLen(f);
  const dE = kickerLandEnd(f);
  const L = dE - d0;
  const hillGeometry = rampGeometry({
    dStart: d0,
    length: L,
    width: (d) => kickerHillHalf(f, d) * 2,
    x: (d) => centerX(d) + (f.hillX ?? f.x),
    segs: Math.max(24, Math.ceil(L * 1.4)),
    profileFn: (t) => {
      const d = d0 + t * L;
      const c = kickerHill(f, d);

      return c === -Infinity ? 0 : Math.max(0, c - baseHeight(d)) + 0.01;
    },
    colorFn: () => FEATURE_CONCRETE,
    sideSlope: wallSlope(KICKER_HILL_SLOPE),
    sharp: true,          // saubere, scharfe Kante oben am Tisch (nicht abgerundet)
    crisp: LINE.crisp,
  });
  setKickerCue(hillGeometry, f, (d) => kickerHillHalf(f, d), kickerTableEnd(f), 2, f.hillX ?? f.x);
  const hill = new THREE.Mesh(hillGeometry, mats.hill);
  hill.castShadow = true;
  hill.receiveShadow = true;
  group.add(hill);
  return group;
}

// --------------------------------------------------------------------------
// Jibs: Rails, Boxen, Tubes – mit Knicks (profile) und Lücken (parts/gap)
// --------------------------------------------------------------------------

/**
 * Teilstücke eines Jibs. Jedes Teilstück ist eine Liste von Knickpunkten
 * { d, h } (h = Höhe der Oberkante über dem Hang). Ohne profile läuft das
 * Feature gerade von height auf height - drop.
 */
/**
 * Treppe aus Stein: Stufen mit Boden auf den Trittflächen, seitliche Wangen.
 * Die Stufenkanten liegen auf der Linie, auf der man fährt.
 */
function buildStairsSet(f) {
  const group = new THREE.Group();
  const n = stairSteps(f);
  const tread = f.length / n;
  const rise = stairRiser(f);
  const w = f.width;
  const stone = new THREE.MeshStandardMaterial({ color: 0x9a948b, roughness: 0.9 });
  const treadMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.85 });
  const sg = [], ng = [];
  for (let i = 0; i < n; i++) {
    const dFront = f.start + (i + 1) * tread;          // Kante (bergab)
    const top = baseHeight(dFront);                     // Trittfläche auf Kantenhöhe
    const cx = centerX(dFront - tread / 2) + f.x;
    const g = new THREE.BoxGeometry(w, rise + 0.6, tread + 0.02);
    g.translate(cx, top - (rise + 0.6) / 2, -(dFront - tread / 2));
    sg.push(g);
    const sn = new THREE.BoxGeometry(w - 0.3, 0.06, tread * 0.72);
    sn.translate(cx, top + 0.02, -(dFront - tread * 0.62));
    ng.push(sn);
  }
  // Wangen links und rechts (Mauer, oben flach mit der Treppe)
  for (const s of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const d0 = f.start + i * tread, d1 = d0 + tread;
      const yTop = Math.max(baseHeight(d0), baseHeight(d1)) + 0.25;
      const yBot = Math.min(baseHeight(d0), baseHeight(d1)) - rise - 0.8;
      const g = new THREE.BoxGeometry(0.45, yTop - yBot, tread + 0.02);
      g.translate(centerX((d0 + d1) / 2) + f.x + s * (w / 2 + 0.22), (yTop + yBot) / 2, -(d0 + d1) / 2);
      sg.push(g);
    }
  }
  const m1 = new THREE.Mesh(mergeGeometries(sg), stone);
  const m2 = new THREE.Mesh(mergeGeometries(ng), treadMaterial);
  for (const m of [m1, m2]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  m1.userData.feature = f;
  return { group, colliders: ([m1]) };
}

function jibPieces(f) {
  // Jibs auf Erhöhungen (padH) stehen höher auf ihren Stützen (padLift, Wunsch des Besitzers)
  const lift = f.padH ? (f.padLift ?? 0.75) : 0;
  const prof = (f.profile || [[0, f.height], [1, f.height - (f.drop || 0)]]).map(([t, h]) => [t, h + lift]);
  const hAt = (t) => {
    for (let i = 1; i < prof.length; i++) {
      if (t <= prof[i][0] || i === prof.length - 1) {
        const [t0, h0] = prof[i - 1];
        const [t1, h1] = prof[i];
        return h0 + (h1 - h0) * clamp((t - t0) / Math.max(1e-6, t1 - t0), 0, 1);
      }
    }
    return f.height;
  };
  const parts = f.parts || 1;
  const gap = f.gap || 0;
  const partLen = (f.length - gap * (parts - 1)) / parts;
  const pieces = [];
  for (let k = 0; k < parts; k++) {
    const t0 = (k * (partLen + gap)) / f.length;
    const t1 = (k * (partLen + gap) + partLen) / f.length;
    let ts = [t0, ...prof.map((p) => p[0]).filter((t) => t > t0 + 1e-4 && t < t1 - 1e-4), t1];
    if (f.bend) {
      // C-Rail: in kurzen Stücken dem Bogen folgen
      const extra = [];
      const nb = 12 * Math.max(1, f.waves || 1);   // Schlangen-Rail: mehrere Bögen
      for (let i = 1; i < nb; i++) extra.push(t0 + (t1 - t0) * (i / nb));
      ts = [...new Set([...ts, ...extra])].sort((a, b) => a - b);
    }
    // Gelände macht eine Kurve (Steilstück, Kicker-Anlauf)? Dann das gerade
    // Stück teilen, sonst taucht das Rohr in den Boden oder schwebt
    for (let it = 0; it < 6; it++) {
      const out = [ts[0]];
      let split = false;
      for (let i = 1; i < ts.length; i++) {
        const a = f.start + ts[i - 1] * f.length;
        const b = f.start + ts[i] * f.length;
        const ha = baseHeight(a);
        const hb = baseHeight(b);
        let dev = 0;
        for (let k = 1; k < 8; k++) {
          const d = a + (b - a) * (k / 8);
          dev = Math.max(dev, Math.abs(baseHeight(d) - (ha + (hb - ha) * (k / 8))));
        }
        if (dev > 0.025 && b - a > 0.8) {
          out.push((ts[i - 1] + ts[i]) / 2);
          split = true;
        }
        out.push(ts[i]);
      }
      ts = out;
      if (!split) break;
    }
    if (f.followGround) {
      // liegt auf gebautem Boden (z. B. Tube auf einer Kicker-Landung): dicht
      // abtasten und die Höhe der Oberfläche darunter dazurechnen
      const n = Math.max(2, Math.ceil(((t1 - t0) * f.length) / 0.8));
      ts = Array.from({ length: n + 1 }, (_, i) => t0 + (t1 - t0) * (i / n));
      pieces.push(ts.map((t) => {
        const d = f.start + t * f.length;
        return { d, h: hAt(t) + Math.max(0, heightAt(jibX(f, d), d) - baseHeight(d)) };
      }));
      continue;
    }
    pieces.push(ts.map((t) => ({ d: f.start + t * f.length, h: hAt(t) })));
  }
  return pieces;
}

/** Seitliche Lage des Jibs bei d (mit Bogen: C-Rail) */
function jibX(f, d) {
  // waves: Schlangen-Rail mit mehreren Bögen (Standard: ein Bogen, C-Rail)
  // lead: die ersten Meter gerade (dort landet man vom Absprung), dann die Bögen
  const lead = f.lead || 0;
  const tb = clamp((d - f.start - lead) / (f.length - lead), 0, 1);
  let bend = f.bend ? f.bend * Math.sin(Math.PI * (f.waves || 1) * tb) : 0;
  // straightEnd: letzter Bogen läuft weich aus, die Rail endet gerade (nicht schräg);
  // straightStart: beginnt gerade (vom Absprung trifft man sie sonst nicht)
  const ease = (k) => k * k * (3 - 2 * k);
  if (f.bend && f.straightEnd) bend *= 1 - ease(clamp((tb - 0.82) / 0.18, 0, 1));
  if (f.bend && f.straightStart) bend *= ease(clamp(tb / 0.15, 0, 1));
  return centerX(d) + f.x + bend;
}

/** Weltpunkt der Oberkante an einem Knickpunkt */
function jibPoint(f, k, lift = 0) {
  return new THREE.Vector3(jibX(f, k.d), baseHeight(k.d) + k.h + lift, -k.d);
}

/** Gleitlinien eines Teilstücks, verkettet (next), mit Gesamtlänge fürs Scoring */
function pieceLines(f, piece, kind, catchRadius, lift, index) {
  const lines = [];
  for (let i = 1; i < piece.length; i++) {
    lines.push(slideLine(jibPoint(f, piece[i - 1], lift), jibPoint(f, piece[i], lift), kind, f, catchRadius));
  }
  let s0 = 0;
  for (let i = 0; i < lines.length; i++) {
    lines[i].s0 = s0;
    lines[i].next = lines[i + 1] || null;
    lines[i].part = index;
    s0 += lines[i].len;
  }
  for (const l of lines) l.total = s0;
  return lines;
}

/** Höhe der Oberkante eines Teilstücks über dem Hang an d */
function prof0(f, piece, d) {
  for (let i = 1; i < piece.length; i++) {
    if (d <= piece[i].d || i === piece.length - 1) {
      const a = piece[i - 1];
      const b = piece[i];
      return a.h + (b.h - a.h) * clamp((d - a.d) / Math.max(1e-6, b.d - a.d), 0, 1);
    }
  }
  return piece[0].h;
}

/** Profilfunktion (t über ein Teilstück) für rampGeometry */
function pieceProfile(piece) {
  const d0 = piece[0].d;
  const len = piece[piece.length - 1].d - d0;
  return (t) => {
    const d = d0 + t * len;
    for (let i = 1; i < piece.length; i++) {
      if (d <= piece[i].d || i === piece.length - 1) {
        const a = piece[i - 1];
        const b = piece[i];
        return a.h + (b.h - a.h) * clamp((d - a.d) / Math.max(1e-6, b.d - a.d), 0, 1);
      }
    }
    return piece[0].h;
  };
}

/** Blaue Linien auf einer kleinen Rampe: beide Kanten und quer über die Kante */
function rampDye(group, f, mats, dStart, length, width, profileFn) {
  const dye = new THREE.Color(DYE);
  const mk = (ds, len, w, xOff, prof) => {
    const m = new THREE.Mesh(rampGeometry({
      dStart: ds, length: len, width: w, segs: Math.max(6, Math.ceil(len * 2)),
      x: (d) => centerX(d) + f.x + xOff,
      profileFn: prof, colorFn: () => dye, bury: 0.02,
    }), mats.dye);
    m.receiveShadow = true;
    group.add(m);
  };
  for (const sx of [-1, 1]) mk(dStart + length * 0.1, length * 0.9, 0.12, sx * (width / 2 - 0.12), (t) => profileFn(0.1 + 0.9 * t) + 0.02);
  mk(dStart + length - 0.3, 0.28, width - 0.2, 0, (t) => profileFn((length - 0.3 + 0.28 * t) / length) + 0.02);
}

/** Schneerampe vor dem Feature (Kicker-in) */
function jibRamp(f, mats, d0, h, width) {
  const ramp = new THREE.Mesh(rampGeometry({
    dStart: d0 - 2.6,
    length: 2.6,
    width,
    x: (d) => centerX(d) + f.x,
    segs: 5,
    profileFn: (t) => h * 0.92 * Math.sin(t * Math.PI * 0.5),
    colorFn: () => FEATURE_CONCRETE,
    sideSlope: SIDE_SLOPE,
  }), mats.shaped);
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  return ramp;
}

/**
 * Absprunghügel mit Lücke vor einer Rail (90 / 270 On möglich).
 * f.launch = { h, len, gap }: eigener kleiner Kicker, der auf eine hohe Rail
 * führt (Kicker-to-Rail); sonst ein flacher Hügel knapp unter Railhöhe.
 */
/** Boden unter einem Jib: Hang, auf einer Erhöhung (padH) entsprechend höher */
function padBase(f, d) {
  return baseHeight(d) + (f.padH || 0);
}
function stepShape(f, h) {
  const L = f.launch;
  // auf einer Erhöhung (padH): Step weiter unten in der Auffahrt (stepBack m früher)
  // flacher (Wunsch des Besitzers): länger und weniger steil an der Kante –
  // man kommt gut auf die Rail, fliegt aber nicht mehr so hoch
  return L ? { len: L.len * 1.4, gap: L.gap, h: L.h, pow: 1.45 } : { len: f.padH ? 3.6 : 4.8, gap: 2.4 + (f.padH ? (f.stepBack ?? 4.6) : 0), h: h - 0.12 - (f.padH || 0) - (f.padH ? (f.padLift ?? 0.75) : 0), pow: f.padH ? 1.4 : 1.3 };   // Step bleibt gleich hoch, wenn die Rail angehoben ist
}
/** Höhe des Steps über dem Hang: auf einer Erhöhung wächst er aus der Auffahrt bis zur Kante */
function stepTop(f, S, d0s, t) {
  if (!f.padH) return S.h * Math.pow(t, S.pow);
  const d = d0s + t * S.len;
  const x = centerX(d) + f.x;
  const surf = Math.max(0, heightAt(x, d) - baseHeight(d));
  const lip = f.padH + S.h;
  return surf + (lip - surf) * Math.pow(t, S.pow);
}
function jibStep(f, mats, d0, h) {
  const S = stepShape(f, h);
  const step = new THREE.Mesh(rampGeometry({
    dStart: d0 - S.gap - S.len,
    length: S.len,
    width: f.launch ? 3.2 : 2.4,
    x: (d) => centerX(d) + f.x,
    segs: f.launch ? 14 : 8,
    profileFn: (t) => stepTop(f, S, d0 - S.gap - S.len, t),   // auf einer Erhöhung: wächst aus der Auffahrt
    colorFn: () => FEATURE_CONCRETE,
    // auf Erhöhungen: steile, gekantete Seiten (nicht so breit, Wunsch des Besitzers)
    sideSlope: f.padH ? 0.2 : SIDE_SLOPE,
    sharp: !!f.padH,
  }), mats.shaped);
  step.castShadow = true;
  step.receiveShadow = true;
  return step;
}

function buildBox(f, mats) {
  const group = new THREE.Group();
  // Skate-Spiel: Ledge aus Beton mit Metallkante (Coping) statt Boden-Box
  const cPlate = new THREE.Color((0xb3b0aa)); // Kunststoff-Deck (abgefahren) / Beton oben
  const cSide = new THREE.Color((0x9c9993)); // lackierte Stahlwanne / Beton-Seite
  const cEdge = new THREE.Color((0xc9cdd2));
  const pieces = jibPieces(f);
  const colliders = [];
  const lines = [];
  pieces.forEach((piece, k) => {
    const d0 = piece[0].d;
    const len = piece[piece.length - 1].d - d0;
    const profile = pieceProfile(piece);
    // Vor jedem Teilstück eine Schneerampe (bei Gap-Boxen nur vor dem ersten)
    if (k === 0 && f.launch) {
      // Kicker-to-Box: mehrere kleine Absprünge nebeneinander vor einer breiten Box
      for (const dx of f.launches || [0]) {
        const g = { ...f, x: f.x + dx };
        const step = jibStep(g, mats, d0, piece[0].h);
        group.add(step);
        colliders.push(step);
        const S = stepShape(g, piece[0].h);
        rampDye(group, g, mats, d0 - S.gap - S.len, S.len, 3.2, (t) => S.h * Math.pow(t, S.pow));
      }
    } else if (k === 0 && !f.onDeck && !f.log && false) {   // Skate: kein Anlauf-Keil, Ollie drauf
      const ramp = jibRamp(f, mats, d0, piece[0].h, f.width + 0.9);
      group.add(ramp);
      colliders.push(ramp);
      rampDye(group, f, mats, d0 - 2.6, 2.6, f.width + 0.9, (t) => piece[0].h * 0.92 * Math.sin(t * Math.PI * 0.5));
    }
    const segs = Math.max(8, Math.round(len * 1.2));
    const box = new THREE.Mesh(rampGeometry({
      dStart: d0,
      length: len,
      width: f.width,
      x: (d) => centerX(d) + f.x,
      segs,
      profileFn: profile,
      colorFn: (part) => (part === 'top' ? cPlate : cSide),
      bury: 0.6,
    }), mats.boxBody);
    box.castShadow = true;
    box.receiveShadow = true;
    box.userData.feature = f;
    box.userData.skateBoxSurface = { start: d0, end: d0 + len, x: f.x, width: f.width };
    group.add(box);
    colliders.push(box);
    // Stahlkanten links und rechts am Deck
    for (const sx of [-1, 1]) {
      group.add(new THREE.Mesh(rampGeometry({
        dStart: d0,
        length: len,
        width: (0.06),   // Skate: breitere Metallkante (Winkelstahl)
        x: (d) => centerX(d) + f.x + sx * (f.width / 2 - ((0.02))),
        segs,
        profileFn: (t) => profile(t) + ((0.006)),
        colorFn: () => cEdge,
        bury: 0.05,
      }), mats.steel));
    }
    {
      for (const side of [-1, 1]) {
        const edge = { ...f, x: f.x + side * (f.width / 2 - 0.02) };
        for (const line of pieceLines(edge, piece, 'box', 0.14, 0.006, k)) {
          line.feature = f;
          lines.push(line);
        }
      }
    }
  });
  return { group, colliders, rails: lines };
}

/** Rohr von a nach b */
function pipe(a, b, r, mat, radial = 14) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), radial), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  return m;
}

function buildRail(f, mats) {
  const group = new THREE.Group();
  const tube = f.type === 'tube';
  const r = f.radius || (tube ? 0.32 : 0.045);
  const log = !!f.log;
  const parts = tube ? TUBE_PARTS : log ? null : RAIL_PARTS;
  const mat = log ? mats.logWood : tube ? (parts ? mats.tubePaint : mats.tubeSteel) : mats.railPaint;
  const pieces = jibPieces(f);
  const colliders = [];
  const lines = [];
  const legR = tube ? 0.06 : Math.max(0.03, r * 0.4);   // dicke Rails: kräftigere Stützen
  const legGeo = new THREE.CylinderGeometry(legR, legR, 1, 8);
  pieces.forEach((piece, k) => {
    // Rohrmitte liegt um den Radius unter der Oberkante
    const pts = piece.map((kp) => jibPoint(f, kp, -r));
    for (let i = 1; i < pts.length; i++) {
      const seg = pipe(pts[i - 1], pts[i], r, mat, tube ? 24 : 14);
      seg.userData.feature = f;
      group.add(seg);
    }
    pts.forEach((p, pi) => {
      const end = pi === 0 || pi === pts.length - 1;
      if (end && parts) {
        // Endkappe / Rand aus dem Modell (überlappt das Rohrende)
        const q = pts[pi === 0 ? 1 : pi - 1];
        const dir = new THREE.Vector3().subVectors(p, q).normalize();
        const cap = new THREE.Mesh(parts.cap, tube ? mats.tubeRim : mats.railStand);
        cap.scale.setScalar(r);
        cap.position.copy(p).addScaledVector(dir, -parts.capLen * r);
        cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        cap.castShadow = true;
        group.add(cap);
        return;
      }
      if (!tube && !log && end) {
        // flache Endkappe mit leicht grösserem Rand (geschweisster Deckel)
        const q = pts[pi === 0 ? 1 : pi - 1];
        const dir = new THREE.Vector3().subVectors(p, q).normalize();
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.03, 16), mats.railStand);
        cap.position.copy(p).addScaledVector(dir, 0.012);
        cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        group.add(cap);
        return;
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * (tube ? 1 : 1.02), tube ? 20 : 14, tube ? 12 : 10), mat);
      cap.position.copy(p);
      group.add(cap);
    });
    if (tube && !parts) {
      // Schweissringe an den Enden des Stahlrohrs
      const ringMat = mats.ink;
      for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.05, 8, 24), ringMat);
        const dir = new THREE.Vector3().subVectors(q, p).normalize();
        ring.position.copy(p).addScaledVector(dir, 0.35);
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        group.add(ring);
      }
    }
    // Baumstamm: Rinde mit dunklen Ringen an den Enden, kurze Aststümpfe,
    // liegt auf zwei kleinen Holzklötzen (statt Stahlböcken)
    if (log) {
      const endMat = mats.logEnd;
      for (const [p0, q0] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
        const dir = new THREE.Vector3().subVectors(p0, q0).normalize();
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 16), endMat);
        disc.position.copy(p0).addScaledVector(dir, r * 0.02);
        disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        group.add(disc);
      }
      const dd0 = piece[0].d;
      const dd1 = piece[piece.length - 1].d;
      for (const t of [0.22, 0.78]) {
        const d = mix(dd0, dd1, t);
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.35), mats.logWood);
        blk.position.set(jibX(f, d), baseHeight(d) + 0.05, -d);
        blk.castShadow = true;
        group.add(blk);
      }
      for (let i = 0; i < 3; i++) {
        const d = mix(dd0, dd1, 0.25 + i * 0.25);
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.28, 6), mats.logWood);
        stub.position.set(jibX(f, d) + (i % 2 ? 1 : -1) * r * 0.9, baseHeight(d) + prof0(f, piece, d) - r * 0.3, -d);
        stub.rotation.z = (i % 2 ? -1 : 1) * 1.1;
        group.add(stub);
      }
    }
    // Stützen: A-Böcke auf breiten Fussplatten, über die Länge verteilt (nicht beim Baumstamm)
    const d0 = piece[0].d;
    const d1 = piece[piece.length - 1].d;
    const n = log ? 0 : Math.max(2, Math.round((d1 - d0) / 6) + 1);
    const prof = pieceProfile(piece);
    for (let i = 0; i < n; i++) {
      const t = 0.08 + 0.84 * (i / (n - 1));
      const d = mix(d0, d1, t);
      const cx = jibX(f, d);
      if (parts) {
        // Stütze aus dem Modell: Oberkante genau im Rohr, Fuss 20 cm im Boden.
        // Das Modell beginnt unter dem Rohr (Oberkante bei legTop < 0): beim
        // Strecken darf diese Lücke nicht mitwachsen (sonst hängt der Ständer)
        const dx = jibX(f, d + 0.5) - jibX(f, d - 0.5);
        const pc = baseHeight(d) + prof(t) - r;
        if (!parts.leg.boundingBox) parts.leg.computeBoundingBox();
        const lb = parts.leg.boundingBox;
        const topW = pc - r * 0.6;                                              // im Rohr
        const botW = Math.min(padBase(f, d), heightAt(cx, d)) - 0.2;            // im Boden, auch in Mulden
        const sy = Math.max(0.05, topW - botW) / Math.max(1e-3, lb.max.y - lb.min.y);
        const leg = new THREE.Mesh(parts.leg, mats.railStand);
        leg.position.set(cx, topW - lb.max.y * sy, -d);
        leg.scale.set(r, sy, r);
        leg.rotation.y = Math.atan2(1, dx);
        leg.castShadow = true;
        leg.receiveShadow = true;
        group.add(leg);
        continue;
      }
      if (!tube) {
        // Park-Rail: Ständer mit Kufen, quer zur Fahrtrichtung ausgerichtet
        const yaw = Math.atan2(-(jibX(f, d + 0.5) - jibX(f, d - 0.5)), 1);
        group.add(railStand(mats, cx, padBase(f, d), baseHeight(d) + prof(t) - r * 2, d, yaw, r));
        continue;
      }
      const top = new THREE.Vector3(cx, baseHeight(d) + prof(t) - r * (tube ? 1.6 : 1.8), -d);
      const ground = padBase(f, d) - 0.25;
      const spread = tube ? 0.35 : 0.45;
      for (const sx of [-1, 1]) {
        const footP = new THREE.Vector3(cx + sx * spread, ground, -d);
        const leg = new THREE.Mesh(legGeo, mats.ink);
        const v = new THREE.Vector3().subVectors(top, footP);
        leg.scale.y = v.length();
        leg.position.copy(footP).addScaledVector(v, 0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
        leg.castShadow = true;
        group.add(leg);
      }
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.3), mats.ink);
      foot.position.set(cx, padBase(f, d) + 0.02, -d);
      group.add(foot);
    }
    if (k === 0 && !f.onDeck && !f.log && !f.noStep) {
      const step = jibStep(f, mats, d0, piece[0].h);
      group.add(step);
      colliders.push(step);
      const S = stepShape(f, piece[0].h);
      rampDye(group, f, mats, d0 - S.gap - S.len, S.len, f.launch ? 3.2 : 2.4, (t) => stepTop(f, S, d0 - S.gap - S.len, t));
    }
    // seitlicher Fangbereich: die Füsse müssen wirklich über der Rail sein
    // Einrasten nur, wenn man wirklich über der Rail ist (sonst wirkt es wie ein Magnet)
    lines.push(...pieceLines(f, piece, tube ? 'tube' : 'rail', tube ? 0.62 : 0.42, 0, k));
  });
  return { group, colliders, rails: lines };
}

// --------------------------------------------------------------------------
// Kulisse: Wald, Felsen, Berge, Laternen. Keine Schilder, Fahnen oder Netze –
// die Piste wird vom Wald und den Schneewänden begrenzt.
// --------------------------------------------------------------------------

function buildRocks() {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b3f3d, roughness: 0.95, flatShading: true });
  const COUNT = 70;
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  const r = rng(777);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  for (let i = 0; i < COUNT * 4 && placed < COUNT; i++) {
    const d = -100 + r() * (LINE.end + 200);
    const u = (r() < 0.5 ? -1 : 1) * (halfAt(d) + 8 + r() * 60);
    const x = centerX(d) + u;
    const size = 0.6 + r() * 2.4;
    p.set(x, heightAt(x, d) - size * 0.6, -d);
    q.setFromEuler(e.set(r() * 3, r() * 3, r() * 3));
    sc.set(size * (0.8 + r() * 0.6), size * (0.5 + r() * 0.4), size * (0.8 + r() * 0.6));
    mesh.setMatrixAt(placed++, m.compose(p, q, sc));
  }
  mesh.count = placed;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildLamps(mats) {
  const group = new THREE.Group();
  const night = MOODS[LINE.mood].sky.moon;
  const step = LINE.lampStep || (night ? 46 : 58);
  const H = LINE.lampH || 12;
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.5 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.4, metalness: 0.5 });
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1d8).multiplyScalar(2.2) }); // hell genug für Bloom
  const glowTex = canvasTexture(64, 64, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,240,215,0.9)');
    grad.addColorStop(0.3, 'rgba(255,225,180,0.25)');
    grad.addColorStop(1, 'rgba(255,220,170,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const parts = { pole: [], head: [], lens: [] };
  const glowPts = [];   // Leistung: alle Leuchten als EIN Points-Objekt statt je ein Sprite
  lampSpots = [];
  let k = 0;
  for (let d = 15; d <= LINE.end + 20; d += step) {
    const side = k++ % 2 === 0 ? -1 : 1; // abwechselnd links und rechts
    const half = halfAt(d);
    const x = centerX(d) + side * (half + (LINE.lampOff ?? 4.5));
    const y = heightAt(x, d);
    const pole = new THREE.CylinderGeometry(0.11, 0.18, H, 8);
    pole.translate(x, y + H / 2, -d);
    parts.pole.push(pole);
    const bar = new THREE.BoxGeometry(0.12, 0.12, 2.2);
    bar.translate(x, y + H - 0.2, -d);
    parts.pole.push(bar);
    for (const dz of [-0.8, 0.8]) {
      // Strahler: Gehäuse nach innen geneigt, helle Scheibe unten
      const head = new THREE.BoxGeometry(0.7, 0.32, 0.55);
      head.rotateZ(side * 0.55);
      head.translate(x - side * 0.35, y + H - 0.45, -d + dz);
      parts.head.push(head);
      const lens = new THREE.PlaneGeometry(0.58, 0.45);
      lens.rotateX(Math.PI / 2);
      lens.rotateZ(side * 0.55);
      lens.translate(x - side * 0.42, y + H - 0.62, -d + dz);
      parts.lens.push(lens);
    }
    glowPts.push(x - side * 0.4, y + H - 0.7, -d);
    // Lichtkegel auf der Piste, etwas zur Mitte hin
    const sx = centerX(d) + side * half * 0.35;
    lampSpots.push(new THREE.Vector3(sx, heightAt(sx, d), -d));
  }
  if (glowPts.length) {
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(glowPts, 3));
    // Grösse wie vorher das Sprite (2.6 m): Points rechnen ohne tan(fov/2) → 2.6 / tan(24°) ≈ 5.8
    const pm = new THREE.PointsMaterial({ map: glowTex, size: 5.8, sizeAttenuation: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true, opacity: 0.8 });
    const glows = new THREE.Points(gg, pm);
    glows.userData.noAO = true;
    group.add(glows);
  }
  for (const [kk, mat] of [['pole', poleMat], ['head', headMat], ['lens', lensMat]]) {
    const m = new THREE.Mesh(mergeGeometries(parts[kk]), mat);
    m.castShadow = kk !== 'lens';
    group.add(m);
  }
  return group;
}

// Ein echtes Licht über der Kamera, so hell wie das Flutlicht an dieser Stelle:
// beleuchtet Fahrer, Rails und Bäume, ohne von Mast zu Mast zu springen
const lampLight = new THREE.PointLight(0xffe9cc, 0, 30, 1.6);
const LAMP_FADE = [130, 190]; // Lichtkegel blenden mit der Entfernung weich aus (m)
const POOL_R2 = 520;          // Grösse eines Lichtkegels (wie im Shader)

let _lampSorted = [];
const _byD = (a, b) => a.d - b.d;
/** Nächste Lichtkegel zur Kamera in die Uniforms (weich ein- und ausgeblendet) */
function updateLampPools(cam) {
  if (!lampSpots.length || !cam) return;
  const strength = LINE.lampStrength ?? (MOODS[LINE.mood].sky.moon ? 0.2 : 0.16);
  // ohne neue Objekte pro Bild (Leistung: weniger Speicher-Aufräumen)
  if (_lampSorted.length !== lampSpots.length) _lampSorted = lampSpots.map((p) => ({ p, d: 0 }));
  for (const e of _lampSorted) e.d = Math.sqrt((e.p.x - cam.x) ** 2 + (e.p.z - cam.z) ** 2);
  _lampSorted.sort(_byD);
  const sorted = _lampSorted;
  let here = 0;
  for (let i = 0; i < LAMP_N; i++) {
    const v = lampUniforms.lampPos.value[i];
    const e = sorted[i];
    if (!e) { v.set(0, -9999, 0, 0); continue; }
    // Wer neu dazukommt oder rausfällt, ist so weit weg, dass sein Gewicht ~0 ist
    const w = strength * (1 - smooth(LAMP_FADE[0], LAMP_FADE[1], e.d));
    v.set(e.p.x, e.p.y, e.p.z, w);
    here += w * Math.exp(-(e.d * e.d) / POOL_R2);
  }
  lampLight.position.set(cam.x, cam.y + 7, cam.z);
  lampLight.intensity += (Math.min(1, here / strength) * 8 - lampLight.intensity) * 0.05;
}

/**
 * Park bauen. load(line) baut alles für eine andere Line neu; colliders und
 * rails bleiben dieselben Arrays (Spieler und Spiel halten Referenzen).
 */
export function buildPark(scene, quality, { defer = false } = {}) {
  const colliders = [];
  const rails = [];
  let root = null;
  let q = quality;
  const park = {};

  function dispose(obj) {
    obj.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        if (m.bumpMap) m.bumpMap.dispose();
        m.dispose();
      }
    });
  }

  function build() {
    const mats = makeMaterials();
    root = new THREE.Group();
    root.name = 'park';
    colliders.length = 0;
    rails.length = 0;

    root.add(buildTerrain(mats));
       // Skate-Spiel: Stadt statt Schneeberge

    for (const f of LINE.features) {
      if (f.customMesh) continue;
      let built;
      if (f.type === 'kicker') built = buildKicker(f, mats);
      else if (f.type === 'box') built = buildBox(f, mats);
      else if (f.type === 'rail' || f.type === 'tube') built = buildRail(f, mats);
      else if (f.type === 'stairs') built = buildStairsSet(f);
      else continue;   // alte Feature-Typen (Deck, Bank, Kugel …) gibt es nicht mehr
      root.add(built.group);
      colliders.push(...built.colliders);
      if (built.rails) rails.push(...built.rails);
    }


    // Zielbereich: Bogen, Ziellinie, Netze, Fahnen, Anzeigetafel
    // Map mit eigenem Gelände: eigene Umgebung (Fels, Steine, Bäume …)
    const decorFn = LINE.terrain?.decor;
    if (decorFn) {
      const dg = decorFn({ mats, rampGeometry, baseHeight, heightAt, centerX, LINE, mergeGeometries });
      root.add(dg);
      if (dg.userData.colliders) colliders.push(...dg.userData.colliders);   // feste Teile der Map (z. B. Kugel)
      if (dg.userData.rails) rails.push(...dg.userData.rails);               // Grind-Kanten der Map (z. B. Coping)
    }
    // Bodenabfrage schnell: senkrechte Strahlen nur gegen die Dreiecke darunter (js/fastray.js)
    for (const c of colliders) accelerateCollider(c);
    if (!LINE.bareFinish) root.add(buildFinishArena({ LINE, heightAt, centerX, halfAt }));   // Powder: kein Zielbogen

    if ((!LINE.terrain)) root.add(buildRocks());
       // eigenes Gelände: keine Pistenstangen
    lampSpots = [];
    if (MOODS[LINE.mood].lamps) root.add(buildLamps(mats));
    // City Air: Lichtkegel der Flutlichtmasten auf der Rampe
    lampUniforms.lampOn.value = MOODS[LINE.mood].lamps ? 1 : 0;
    lampLight.intensity = 0;
    if (MOODS[LINE.mood].lamps) root.add(lampLight);

    // Leistung (konstant 60 FPS): Gelände, Berge, Features, Deko, Ziel und Masten
    // bewegen sich nie – Lage einmal rechnen, dann überspringt Three.js diese
    // Äste beim Aktualisieren pro Bild (vorher ~600 Objekte jedes Bild).
    // Lift, Dorf und das Licht über der Kamera bleiben beweglich.
    const moving = new Set([lampLight]);
    for (const c of root.children) {
      if (moving.has(c)) continue;
      c.updateMatrixWorld(true);
      c.traverse((o) => { o.matrixAutoUpdate = false; });
      c.matrixWorldAutoUpdate = false;
    }

    scene.add(root);
    setQuality(q);
  }

  function setQuality(quality2) {
    q = quality2;
  }

  function update(dt, elapsed, camPos) {
    if (!root) return;
    if (lampUniforms.lampOn.value) updateLampPools(camPos);
  }

  function load(def) {
    if (root) {
      scene.remove(root);
      dispose(root);
    }
    setLine(def);
    build();
  }

  // defer: erst mit load() bauen (schwache Geräte: Seite schneller im Menü,
  // der Park wird erst beim Drop in hinter dem Ladebildschirm gebraucht)
  if (!defer) build();
  /** Fahrer gegen Gebäude (Aufpralltempo in m/s, 0 = frei) */
  // root als echter Getter (Object.assign würde nur den Wert beim Bauen kopieren)
  Object.defineProperty(park, 'root', { get: () => root, enumerable: true });
  Object.assign(park, { heightAt, deckHeightAt, surfaceHeightAt, baseHeight, centerX, centerSlope, halfAt, colliders, rails, update, setQuality, load });
  return park;
}

function deckHeightAt(x, d) {
  return LINE.terrain?.deckHeight?.(x - centerX(d), d) ?? null;
}

function surfaceHeightAt(x, d) {
  return Math.max(heightAt(x, d), deckHeightAt(x, d) ?? -Infinity);
}
