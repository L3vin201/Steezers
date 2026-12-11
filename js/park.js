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
import { buildLift } from './lift.js';
import { buildVillage } from './village.js';
import { buildFinishArena } from './finish.js';
import { DECID_VARIANTS, decidGeometry, decidLowGeometry, decidMaterials } from './decidtrees.js';
import { buildHall } from './hall.js';
import { buildCity, cityGround, cityShelf } from './city.js';
import { buildTown } from './town.js';

// Palette (3D nutzt Abmischungen derselben Farben)
// Schnee der Features: gleiche Farbe wie die Piste (siehe buildTerrain)
const FEATURE_SNOW = new THREE.Color(0xffffff).lerp(new THREE.Color(0xF2EFE8), 0.15);
const DYE = 0x2f7fd6; // Markierungsfarbe der Shaper (Lip, Kanten, Knuckle)
export const COLORS = {
  snow: 0xF2EFE8,
  ink: 0x111111,
  signal: 0xFF4F1F,
  ice: 0x9CC7D9,
  pine: 0x1F3B2E,
  sky: 0xD3E0E2, // snow + ice gemischt: Himmel & Nebel
};

// Die aktuelle Line – wird von setLine aus lines.js befüllt. Das Objekt
// bleibt dasselbe (andere Module importieren es), nur der Inhalt wechselt.
export const LINE = {
  id: '', name: '', alt: 0, mood: '', start: 0, finish: 0, end: 0, features: [], liftType: 'chair', inrun: null, dividers: null,
  half: 20, slope: 0.22, curve: [], sides: 'trees', lift: -1,
};

// Dunst-Farbe der Berge (= Nebelfarbe der Stimmung)
let HAZE = new THREE.Color(COLORS.sky);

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
  // breitere Abschnitte [von, bis, halbe Breite, Übergang]
  for (const [a, b, w, e = 15] of LINE.wide || []) h = mix(h, w, win(d, a, b, e, e));
  return h + 26 * smooth(LINE.finish - 10, LINE.finish + 40, d) + 6 * (1 - smooth(-30, 10, d));
}

// --------------------------------------------------------------------------
// Höhenprofil der Linie
// Gefälle (Meter Abfall pro Meter) je nach Abschnitt, dann aufintegriert.
// --------------------------------------------------------------------------

function slopeAt(d) {
  let s = LINE.terrain ? LINE.terrain.slope(d) : LINE.slopeFn ? LINE.slopeFn(d) : LINE.slope;   // Map mit eigenem Gelände / eigenem Gefälle je Abschnitt
  s = mix(s, 0.55, 1 - smooth(-90, -45, d));       // Grat oberhalb des Starts
  s = mix(s, LINE.terrain?.startSlope ?? 0.1, win(d, -25, 6, 12)); // Startplattform
  // Schanze: langer, steiler Anlauf vom Startturm
  if (LINE.inrun) s = mix(s, LINE.inrun[2], win(d, LINE.inrun[0], LINE.inrun[1], 12, 18));
  // eigene Abschnitte: flacher oder steiler (Drops), weich ein- und auslaufend
  for (const [a, b, sl, e = 10] of LINE.steeps || []) s = mix(s, sl, win(d, a, b, e, e));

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
      if (f.terrain) {
        // Gelände-Kicker: die Kante ist eine natürliche Geländekante, dahinter
        // ein langer, steiler Hang als Landung (über die ganze Pistenbreite)
        // (grössere Kicker: steilerer Hang – sonst schlägt man bei hohem Tempo hart auf)
        s = mix(s, f.landSlope || Math.min(0.8, 0.5 + 0.055 * f.height), win(d, f.lip + 0.8, f.lip + f.landing * 1.15, 1.2, 16));
      } else if (f.landSlope) {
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
    if (!['rail', 'tube', 'box'].includes(f.type) || f.padH || f.onDeck || f.followGround || f.log || f.stairs || f.bend || f.profile) continue;   // Knick/Bogen bleiben wie gebaut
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
    start: 0, finish: def.finish, end: def.end,
    features: def.features.map((f) => ({ x: 0, ...f })),
    half: def.width / 2, slope: def.slope, curve: def.curve || [], sides: def.sides || 'trees', lift: def.lift || -1,
    liftType: def.liftType || 'chair', inrun: def.inrun || null,
    path: def.path || null, bareFinish: !!def.bareFinish, tight: !!def.tight, lampStep: def.lampStep || null, lampH: def.lampH || null, lampOff: def.lampOff ?? null, town: def.town || null, liftGap: def.liftGap ?? null, city: def.city || null, noArch: !!def.noArch, lampStrength: def.lampStrength ?? null,
    dividers: def.dividers || null, steeps: def.steeps || null, islands: def.islands || null, wide: def.wide || null, laneSigns: def.laneSigns || null,
    street: def.street || null, contest: def.contest || null, festival: def.festival || null,
    treeDensity: def.treeDensity ?? 1, treeNear: def.treeNear ?? null, hall: def.hall || null,
    corduroy: def.corduroy !== false,
    crisp: !!def.crispWalls,
    roundTables: !!def.roundTables,
    straightTo: def.straightTo ?? null,
    straightLandings: !!def.straightLandings,
    zigzag: def.zigzag || 0,   // sichtbare Kurven: gerade Abschnitte abwechselnd schräg (Neigung)   // ganze Landung eines Kickers gerade (keine Kurve in der Landung)   // bis hier (m) keine Kurven, z. B. Kurven nur im Finale
    treeKind: def.treeKind || null,       // 'spruce': hohe, schmale grüne Fichten (Timberline)   // Tisch + Landung als ein glatter Hügel (zuerst im Shape Lab)   // Wände von Hügeln/Erhöhungen bis zum Boden kantig (zuerst im Shape Lab)
    treeScale: def.treeScale || 1,   // längere Map (stretchLine): gleich dichter Wald, also mehr Bäume
    ridges: def.featureRidges ?? def.corduroy !== false,   // Rillen auch auf Kickern/Hügeln
  });
  LINE.terrain = def.terrain ? def.terrain(def) : null;   // eigenes Gelände der Map (js/maps/…), sonst Pistenband
  LINE.slopeFn = def.slopeAt || null;
  LINE.decorFn = def.decor || null;
  LINE.dragK = def.dragK ?? 1;      // Luftwiderstand je Map (kleiner = schneller)   // Pistenband-Map mit eigener Deko (z. B. Contest-Banden)   // Pistenband mit Gefälle je Abschnitt (z. B. Test Run: flache Stücke)
  stretchJibs();
  HAZE = new THREE.Color(MOODS[def.mood].fog.color);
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
// Hang übergeht. Seitenwände aus Schnee mit 45°. Wer zu kurz springt, landet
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
/**
 * Deck: erhöhte Schneeplattform. Rampe hoch (DECK_RAMP m), flache Oberseite,
 * hinten steile Kante. Höhe über dem Hang an (u, d), sonst -Infinity.
 */
const DECK_RAMP = 7;
const PAD_WALL = 0.3;   // gekantete Erhöhung (sharp): Wände horizontal pro m Höhe – steil, kein weicher Auslauf
/** Kicker in der Auffahrt einer Erhöhung (deck.kick): sitzt kickAt m vor der
 * Oberkante, kickW breit, kickLen lang; Kante lipUp über der Auffahrt */
const padKickW = (f) => f.kickW || 2.5;
const padKickL = (f) => f.kickLen || 4.5;
export const padKickLip = (f) => f.start - (f.kickAt ?? 4);
function padKick(f, u, d) {
  if (!f.kick) return 0;
  const lipUp = f.lipUp || 0.6;
  const w = padKickW(f) / 2;
  const side = 1 - smooth(w - 0.05, w + 0.2, Math.abs(u - f.x));   // fast senkrechte Seiten
  if (side <= 0) return 0;
  const L = padKickL(f);
  const lip = padKickLip(f);
  let k = 0;
  if (d < lip) k = lipUp * Math.pow(Math.max(0, (d - (lip - L)) / L), 1.8);
  else k = lipUp * Math.max(0, 1 - (d - lip) / 0.7);   // kurze Stufe hinter der Kante
  return k * side;
}

/** Länge der Kante hinten (m); backLand: schräge Landung statt Wand */
const deckBack = (f) => (f.backLand ? f.height / 0.5 : f.height * (f.sharp ? PAD_WALL : 1.2));
function deckTop(f, u, d) {
  const d0 = f.start - (f.ramp || DECK_RAMP);
  const d1 = f.start + f.length;
  if (d < d0 - 0.5 || d > d1 + deckBack(f) + 0.5) return -Infinity;
  let t;
  // kick: Auffahrt = Absprung (unten flach, an der Kante steil wie ein Kicker)
  // Auffahrt über die ganze Breite normal befahrbar; mit kick sitzt oben in der
  // Mitte ein kleiner, schmaler Kicker (Breite kickW, Länge kickLen), dessen
  // Kante lipUp über der Fläche dahinter liegt – auf die Jibs braucht es Pop
  const kick = padKick(f, u, d);
  if (d < f.start) t = f.height * smooth(d0, f.start, d) + kick;
  else if (d <= d1) t = f.height + kick;

  else t = f.height - (d - d1) * f.height / deckBack(f);   // steile Kante hinten
  // crisp: das grobe sichtbare Gelände bleibt innerhalb der Wände (sonst zieht
  // das ~1-m-Raster einen schrägen Auslauf nach aussen)
  const inset = LINE.crisp && f.sharp && TERRAIN_VIS ? 0.8 : 0;
  const side = Math.max(0, Math.abs(u - f.x) - f.width / 2 + inset);
  return t - side / (f.sharp ? wallSlope(PAD_WALL) : MOUND_SLOPE) - (inset ? 0.08 : 0);
}

/**
 * Bank (Steilkurve): die Piste neigt sich zur Aussenseite hoch (side = Seite,
 * auf der die Wand steht), weich ein- und auslaufend über die Länge.
 */
function bankHeight(f, u, d) {
  const t = (d - f.start) / f.length;
  if (t <= 0 || t >= 1) return 0;
  const w = Math.sin(Math.PI * t);                  // ein- und auslaufen
  const half = halfAt(d);
  // side 'auto': Wand auf der Aussenseite der Kurve (aus der Krümmung)
  let side = f.side;
  if (side === 'auto') {
    if (f._side == null || f._cx !== cxTable) {
      const m = f.start + f.length / 2;
      const c = centerX(m + 12) - 2 * centerX(m) + centerX(m - 12);
      f._side = c > 0 ? -1 : 1;
      f._cx = cxTable;
    }
    side = f._side;
  }
  const k = Math.max(0, (u * side) / half + 0.35) / 1.35;   // 0 innen … 1 aussen
  return f.height * w * k * k;
}

let TERRAIN_VIS = false;   // true nur beim Bauen des sichtbaren Geländes
let NO_BALL = false;       // true: Gelände ohne Metallkugeln (Lage der Kugel selbst)
function featureHeight(x, d, base) {
  let h = base;
  for (const f of LINE.features) {
    if (f.type === 'bank') {
      h += bankHeight(f, x, d);
      continue;
    }
    if (f.type === 'deck') {
      const t = deckTop(f, x, d);
      if (t > 0) h = Math.max(h, base + t);
      continue;
    }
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
      if (TERRAIN_VIS && Math.abs(x - f.x) < f.width / 2 + 0.3 && d > f.start - 0.5 && d < f.start + f.length + 0.5) h -= stairRiser(f) + 0.15;
      continue;
    }
    if (f.type !== 'kicker') continue;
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

/**
 * Roller: sanfte Wellen in der Piste zwischen den Features (macht die
 * Strecke lebendig, man kann sie pumpen oder für kleine Pops nutzen).
 * Rund um jedes Feature (Anlauf, Landung, Jib) bleibt es flach.
 */
const ROLLER_A = 0;        // Wellen aus (Wunsch des Besitzers: Piste glatt)
const ROLLER_L = 24;       // Wellenlänge entlang der Piste (m)
/** 0 = direkt bei einem Feature (Anlauf, Landung, Jib), 1 = frei; m = Startwert */
function freeOfFeatures(u, d, m = 1, pad = 0, tight = false) {
  for (const f of LINE.features) {
    let d0;
    let d1;
    let hw;
    if (f.type === 'kicker') {
      d0 = f.lip - f.length - 22;
      d1 = f.lip + f.landing + 12;
      hw = tight ? f.width / 2 + 1.5 : f.width / 2 + kickerApron(f) + 4;
    } else {
      d0 = f.start - (f.launch ? f.launch.len * 1.4 + f.launch.gap + 6 : 0) - 14;
      d1 = f.start + (f.length || 10) + 10;
      hw = (f.width || 1) / 2 + (tight ? 1.5 : 3);
    }
    const ed = Math.max(d0 - d, d - d1, 0);
    const eu = Math.max(Math.abs(u - (f.x || 0)) - hw - pad, 0);
    m = Math.min(m, smooth(0, 8, Math.max(ed, eu)));
    if (m <= 0) return 0;
  }
  return m;
}

function rollerHeight(u, d) {
  if (d < 30 || d > LINE.finish - 45) return 0;
  const m = freeOfFeatures(u, d, smooth(30, 45, d) * (1 - smooth(LINE.finish - 70, LINE.finish - 45, d)));
  return m ? ROLLER_A * m * Math.sin((d / ROLLER_L) * Math.PI * 2 + u * 0.07) : 0;
}

/**
 * Lane-Wälle: niedrige Schneewälle zwischen den Lines (LINE.dividers =
 * seitliche Positionen), überfahrbar, neben Features unterbrochen.
 */
const DIVIDER_H = 0.5;
const DIVIDER_W = 1.3;     // halbe Breite (m)
function dividerHeight(u, d) {
  const list = LINE.dividers;
  if (!list || d < 35 || d > LINE.finish - 50) return 0;
  let best = 0;
  for (const x of list) {
    const k = Math.abs(u - x) / DIVIDER_W;
    if (k < 1.6) best = Math.max(best, Math.exp(-k * k * 1.6));
  }
  if (!best) return 0;
  const m = freeOfFeatures(u, d, smooth(35, 55, d) * (1 - smooth(LINE.finish - 80, LINE.finish - 50, d)), 0, true);
  return m ? DIVIDER_H * best * m : 0;
}

export function heightAt(x, d) {
  const u = x - centerX(d);            // seitlich relativ zur Pistenmitte
  const ax = Math.abs(u);
  const half = halfAt(d);
  const a = Math.max(0, ax - half);
  const base0 = baseHeight(d);
  if (LINE.terrain) return featureHeight(u, d, base0) + LINE.terrain.height(u, d);   // Map mit eigenem Gelände (js/maps/…)
  const S = SIDES[LINE.sides] || SIDES.trees;
  let h = (ax < half ? featureHeight(u, d, base0) : base0);
  // Roller nur auf der Piste, zum Rand hin auslaufend
  if (ax < half && LINE.sides !== 'open') h += rollerHeight(u, d) * (1 - smooth(half - 6, half, ax));
  if (ax < half) h = Math.max(h, base0 + dividerHeight(u, d));
  // Bauminsel: kleiner Schneehügel unter den Bäumen
  for (const is of LINE.islands || []) {
    const dist = Math.hypot(u - is.x, d - is.d);
    if (dist < is.r + 3) h = Math.max(h, base0 + 0.9 * (1 - smooth(is.r - 1, is.r + 3, dist)));
  }
  if (LINE.city && d > LINE.end + 8) {
    // City Air: hinter dem Zielplatz geht es auf Strassenhöhe weiter
    const g = Math.min(base0, cityGround(LINE, baseHeight, d));
    const near = a > 0 ? base0 + (g - base0) * smooth(0, 1.2, a) : h;
    return near + (g - near) * smooth(LINE.end + 8, LINE.end + 12, d);
  }
  if (a > 0 && LINE.town && LINE.town.decks) {
    // Holzstege/Gerüst (Start-Turm, Brücken): neben dem Steg geht es tief hinunter
    for (const [b0, b1, drop] of LINE.town.decks) {
      const k = smooth(b0 - 4, b0, d) * (1 - smooth(b1, b1 + 4, d));
      if (k > 0) return h - drop * k * smooth(0, 1, a);
    }
  }
  if (a > 0 && LINE.city && d > (LINE.city.from ?? -60) && d < (LINE.city.to ?? LINE.end + 60)) {
    // City Air: die Rampe steht auf einem Gerüst, daneben (tief unten) die Stadt;
    // auf der Lift-Seite ein Deck auf Rampenhöhe für den Lift
    const sh = cityShelf(LINE, Math.sign(u) || 1);
    if (a <= sh) return base0;
    return base0 + (Math.min(base0, cityGround(LINE, baseHeight, d)) - base0) * smooth(sh, sh + 1.2, a);
  }
  if (a > 0 && LINE.hall) {
    // Skihalle: neben der Piste flacher Boden bis zur Wand (keine Hügel), weit
    // draussen (ausserhalb der Halle) wieder Gelände
    const out = smooth(30, 60, a);
    if (out < 1) h += 0.15 * smooth(0, 1.5, a) * (1 - out);
    if (out <= 0) return h;
  }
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
    const hw = LINE.hall ? smooth(30, 60, a) : 1;   // Halle: Gelände erst ausserhalb
    h += (berm + rise + hills + k * S.hill * 0.5) * hw;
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
export function snowBumpTexture() {
  // Weiche, kachelbare Wertrauschen-Oktaven (vom Wind geformter Schnee) statt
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

/**
 * Schnee-Material: weich schattiert, Korn als Bump, auf der Piste
 * Kordsamt-Rillen der Pistenmaschine und ein leichtes Glitzern.
 * Rillen/Glitzern entstehen im Shader aus der Weltposition.
 */
export function snowMaterial(bump, { corduroy = false, shaped = false, ridges = true, parkContrast = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: corduroy || shaped ? 0.5 : 0.62,   // gepresster Schnee glänzt in der Sonne, nicht nass
    metalness: 0,
    vertexColors: true,
    bumpMap: bump,
    bumpScale: 0.9,
  });
  // Eigener Cache-Schlüssel: mit/ohne Kordsamt sind verschiedene Shader
  const materialKey = corduroy ? 'snow-corduroy' : shaped ? (ridges ? 'snow-shaped' : 'snow-shaped-flat') : 'snow-plain';
  mat.customProgramCacheKey = () => parkContrast ? materialKey + '-park' : materialKey;
  const painted = shaped && parkContrast;
  if (painted) mat.defaultAttributeValues = { parkCue: [0, 0, 0] };
  // Rillen-Relief: auf der präparierten Piste und – genau gleich – auf
  // gebautem Schnee (Kicker, Hügel, Rampen), sofern die Line Rillen hat
  const cord = corduroy || (shaped && ridges);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;\nattribute float pisteMask;\nattribute float pisteU;\nvarying float vPiste;\nvarying float vPisteU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPiste = pisteMask;\nvPisteU = pisteU;');
    if (painted) {
      shader.vertexShader = 'attribute vec3 parkCue;\nvarying vec3 vParkCue;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvParkCue = parkCue;',
      );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${painted ? 'varying vec3 vParkCue;' : ''}
        varying vec3 vSnowWorld;
        varying float vPiste;
        varying float vPisteU;
        float cordShade = 1.0;
        float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 w = vSnowWorld;
          ${corduroy ? `
          // Kordsamt: Bahnen der Pistenmaschine (~4.8 m, folgen der Piste),
          // jede Bahn minimal anders hell, an der Naht ein feiner Wulst.
          // Die Rillen selbst entstehen über die Normale (unten): Licht auf den
          // Kämmen, Schatten in den Furchen – je nach Sonnenstand anders.
          float piste = vPiste;
          float lane = floor(vPisteU / 4.8);
          float laneV = fract(sin(lane * 91.7) * 4375.85);
          float lp = fract(vPisteU / 4.8);
          diffuseColor.rgb *= 1.0 - piste * (0.025 * laneV - 0.012);
          ${parkContrast ? `
          // Breite Pistenraupenbahnen bleiben auch hinter den feinen Rillen lesbar.
          float overlap = 1.0 - smoothstep(0.01, 0.09, min(lp, 1.0 - lp));
          diffuseColor.rgb *= 1.0 - piste * (0.10 * laneV + 0.06 * overlap);
          ` : ''}
          ` : ''}
          ${shaped ? `
          // gebauter Schnee: feine Rillen der Pistenmaschine (längs der Fahrt),
          // weich und leicht unregelmässig, keine Fahrspuren
          // (die Rillen selbst kommen als Relief, gleich wie auf der Piste)
          float mottle = 0.5 + 0.25 * sin(w.x * 1.7 + w.z * 0.9) + 0.25 * sin(w.z * 2.3 - w.x * 0.6 + w.y);
          diffuseColor.rgb *= 0.975 + 0.025 * mottle;
          ` : ''}
          // Glitzern: einzelne Kristalle, die je nach Blickwinkel aufblitzen
          vec2 cell = floor(w.xz * 34.0);
          float h = snowHash(cell);
          float tw = snowHash(cell + floor(cameraPosition.xz * 0.7));
          float sparkle = step(0.9965, h) * step(0.5, tw);
          diffuseColor.rgb += sparkle * ${parkContrast ? '0.11' : '0.3'};
        }`)
      .replace('#include <normal_fragment_maps>', `${cord || painted ? 'vec3 cordBase = normal;' : ''}
        #include <normal_fragment_maps>
        ${cord ? `
        {
          // Kordsamt der Pistenmaschine (wie auf echten präparierten Pisten):
          // sehr feine, regelmässige Kämme ~2.8 cm, heller Grat, dunkle Furche.
          // Jede Bahn (~4.8 m) ist leicht anders versetzt und minimal schräg,
          // an der Naht ein flacher Wulst. Gepresster Schnee ist glatt: das
          // grobe Korn wird auf der Piste stark zurückgenommen.
          // Piste: Lage quer zur Pistenmitte; gebauter Schnee: Weltposition quer zur Fahrt
          vec3 side = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          // gebauter Schnee: Rillen nur oben (Absprung, Tisch, Landung), an den
          // Seitenwänden sauberer glatter Schnee (Wunsch des Besitzers)
          float piste = ${corduroy ? 'vPiste' : '(1.0 - smoothstep(0.2, 0.42, abs(dot(cordBase, side)))) * smoothstep(0.35, 0.55, dot(cordBase, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)))'};
          float pu = ${corduroy ? 'vPisteU' : 'vSnowWorld.x'};
          normal = normalize(mix(normal, cordBase, piste * 0.7));
          float along = -vSnowWorld.z;
          float lane = floor(pu / 4.8);
          float laneV = fract(sin(lane * 91.7) * 4375.85);
          float u = pu + along * (laneV - 0.5) * 0.004 + sin(along * 0.05 + lane * 1.7) * 0.012;
          // Rillen ~8 cm breit (gut lesbar, auch weiter vorne noch sichtbar)
          float ph = (u / 0.08 + laneV) * 6.2832;
          float fade = 1.0 - smoothstep(1.2, 3.2, fwidth(ph));
          // Profil: breite runde Kämme, schmale tiefe Furchen (V-förmig)
          float c = 0.5 + 0.5 * cos(ph);
          float slope = -0.55 * pow(max(c, 0.03), -0.45) * 0.5 * sin(ph);
          // Naht zwischen zwei Bahnen: flacher, weicher Wulst (beidseitig)
          // (Nähte nur auf der Piste; auf Kickern wäre das eine Linie mitten im Absprung)
          float lp = fract(pu / 4.8 + 0.5) - 0.5;
          float seamS = ${corduroy ? '-lp / 0.02 * exp(-(lp * lp) / (0.02 * 0.02))' : '0.0'};
          float k = piste * (0.62 * slope * fade + 0.06 * seamS);
          normal = normalize(normal - side * k);
          // Furchen deutlich dunkler (Schatten im Kordsamt), in der Ferne gemittelt
          float furrow = (1.0 - c) * (1.0 - c);
          cordShade = 1.0 - piste * (0.24 * furrow * fade + 0.05 * (1.0 - fade));   // Rillen etwas ruhiger
        }
        ` : ''}`)
      .replace('#include <opaque_fragment>', `${cord ? 'outgoingLight *= cordShade;' : ''}
        ${painted ? `
        {
          vec3 worldUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float up = max(0.0, dot(cordBase, worldUp));
          float wall = (1.0 - smoothstep(0.35, 0.9, up)) * step(0.5, vParkCue.z);
          outgoingLight *= mix(vec3(1.0), vec3(0.62, 0.77, 0.92), wall);
          float d = vParkCue.x;
          float edge = abs(vParkCue.y);
          float rw = clamp(fwidth(d) * 0.5, 0.09, 0.4);
          float lip = (1.0 - smoothstep(0.31, 0.31 + rw, abs(d + 0.44))) * (1.0 - smoothstep(0.91, 0.98, edge));
          float rampSides = (1.0 - smoothstep(0.022, 0.047, abs(edge - 0.92))) * smoothstep(-12.0, -3.0, d);
          float landSides = (1.0 - smoothstep(0.038, 0.075, abs(edge - 0.79))) * smoothstep(-5.0, -2.0, d) * (1.0 - smoothstep(9.0, 22.0, d));
          // Kurze Striche am Knuckle sind schon vor Beginn des Gefälles zu sehen.
          float dash = 1.0 - smoothstep(0.24, 0.37, abs(fract(vParkCue.y * 4.0) - 0.5));
          float crest = (1.0 - smoothstep(0.38, 0.38 + rw, abs(d + 1.35))) * dash * (1.0 - smoothstep(0.62, 0.76, edge));
          float cue = vParkCue.z < 1.5 ? max(lip * 0.67, rampSides * 0.44) : max(landSides * 0.60, crest * 0.48);
          cue *= step(0.5, vParkCue.z) * smoothstep(0.46, 0.75, up);
          outgoingLight *= mix(vec3(1.0), vec3(0.39, 0.67, 0.77), cue);
        }
        ` : ''}
        #if NUM_DIR_LIGHTS > 0
        {
          // Glitzern in der Sonne: jeder Kristall (~4 cm) hat eine zufällige
          // Lage; er blitzt auf, wenn er die Sonne genau zur Kamera spiegelt.
          // Nur wo die Sonne hinscheint (direktes Licht inkl. Schatten).
          vec3 Hs = normalize(directionalLights[0].direction + normalize(vViewPosition));
          vec3 lit = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.05));
          float sunLit = clamp(dot(lit, vec3(0.333)) * 0.6, 0.0, 1.0);
          float glint = 0.0;
          // zwei Grössen: feine Kristalle nah, gröbere für die mittlere Distanz
          for (int L = 0; L < 2; L++) {
            float sc = L == 0 ? 24.0 : 7.0;
            vec2 gp = vSnowWorld.xz * sc + float(L) * 13.7;
            vec2 gc = floor(gp);
            float gh = snowHash(gc + 17.3);
            vec3 rn = normalize(vec3(snowHash(gc + 3.1) - 0.5, 0.28, snowHash(gc + 7.7) - 0.5));
            vec3 fn = normalize((viewMatrix * vec4(rn, 0.0)).xyz);
            float g = pow(max(dot(fn, Hs), 0.0), 140.0);
            // nur solange ein Kristall grösser als ~1 Pixel ist (sonst flimmert es)
            float fw = max(fwidth(gp.x), fwidth(gp.y));
            float near = L == 0 ? 1.0 - smoothstep(0.45, 1.1, fw) : smoothstep(0.08, 0.2, fw) * (1.0 - smoothstep(0.5, 1.2, fw));
            vec2 cf = fract(gp) - 0.5 + (vec2(snowHash(gc + 1.3), snowHash(gc + 5.9)) - 0.5) * 0.4;
            float dotM = 1.0 - smoothstep(L == 0 ? 0.22 : 0.06, L == 0 ? 0.38 : 0.13, length(cf));
            glint += g * step(L == 0 ? 0.55 : 0.4, gh) * dotM * near * (L == 0 ? 14.0 : 10.0);
          }
          outgoingLight += directionalLights[0].color * glint * sunLit;
        }
        #endif
        #include <opaque_fragment>`);
  };
  return mat;
}

// Flutlicht: weiche Lichtkegel auf Schnee und Features. Die nächsten Masten
// zur Kamera werden jedes Frame in die Uniforms geschrieben.
const LAMP_N = 10;
const lampUniforms = {
  lampPos: { value: Array.from({ length: LAMP_N }, () => new THREE.Vector4(0, -9999, 0, 0)) },
  lampColor: { value: new THREE.Color(0xffe9cc) },
  lampOn: { value: 0 },
};
let lampSpots = [];
let village = null; // Gebäude im Start-/Zielbereich (siehe village.js)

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
 * von der Rohrmitte bis in den Schnee gestreckt, das Rohr selbst wird in der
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
 * Schneehügel, 1:1 wie modelliert (Form; Oberfläche = eigener Schnee). Gemessen werden Boden,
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
  const baseY = 0.03;                              // Kufen stecken knapp im Schnee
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

function makeMaterials() {
  const bump = snowBumpTexture();
  bump.repeat.set(1, 1);
  const parkContrast = LINE.id === 'skyridge';
  return {
    snow: LINE.terrain && LINE.terrain.snowMaterial ? LINE.terrain.snowMaterial(bump)   // Map mit eigenem Schnee (z. B. Pulverschnee)
      : addLampPools(snowMaterial(bump, { corduroy: LINE.corduroy !== false, parkContrast })),   // corduroy: false = ohne Rillen
    snowPlain: addLampPools(snowMaterial(bump)),
    feature: addLampPools(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, vertexColors: true, bumpMap: bump, bumpScale: 0.5 })),
    // Kicker, Rampen und Absprünge: gebauter Schnee (wie das Gelände)
    shaped: addLampPools(snowMaterial(bump, { shaped: true, ridges: LINE.ridges !== false, parkContrast })),   // featureRidges: false = Kicker ohne Rillen
    // Kicker-Hügel: liegt fast genau auf dem Gelände (Physik), gewinnt aber
    // den Tiefentest dank Polygon-Offset (kein Flimmern, Spuren bleiben sichtbar)
    hill: (() => {
      const m = addLampPools(snowMaterial(bump, { shaped: true, ridges: LINE.ridges !== false, parkContrast }));
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
      return m;
    })(),
    // Markierungen der Shaper: Farbe in den Schnee gesprayt
    dye: addLampPools(dyeMaterial()),
    // Box: Kunststoffdeck oben, lackierte Stahlwanne an den Seiten
    boxBody: addLampPools(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.25, vertexColors: true })),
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
  const dFrom = -150;
  const dTo = LINE.end + 300;
  const L = dTo - dFrom;
  const segX = (LINE.terrain && LINE.terrain.segX) || 168;
  const segZ = Math.round(L / 1.1); // ~1 m: Tischkanten und Knuckles bleiben scharf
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
  const cSnow = new THREE.Color(COLORS.snow);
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
    // in Mulden etwas mehr (wirkt wie Schatten im Tiefschnee)
    const half = halfAt(d);
    const offPiste = smooth(half, half + 20, Math.abs(u));
    pisteMask[i] = 1 - smooth(half - 1.5, half + 0.5, Math.abs(u));
    pisteU[i] = u;
    const vary = 0.5 + 0.5 * Math.sin(x * 0.21 + d * 0.13) * Math.cos(d * 0.07);
    c.copy(cWhite).lerp(cSnow, 0.15).lerp(cIce, offPiste * (0.08 + vary * 0.12));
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
  // City Air: neben der Rampe Strasse (Asphalt) statt Schnee, auch die
  // Seitenwand des Gerüsts dunkel
  if (LINE.city) {
    for (let i = 0; i < pos.count; i++) {
      const d = -pos.getZ(i);
      if (Math.abs(pos.getX(i) - centerX(d)) < halfAt(d) && d < LINE.end + 1) continue;   // hinter dem Ziel: Strassen
      const k = smooth(0.2, 1.2, baseHeight(d) - pos.getY(i));
      if (!k) continue;
      colors[i * 3] += (0.075 - colors[i * 3]) * k;
      colors[i * 3 + 1] += (0.08 - colors[i * 3 + 1]) * k;
      colors[i * 3 + 2] += (0.095 - colors[i * 3 + 2]) * k;
      pisteMask[i] = 0;
    }
  }
  // Eigenes Gelände (z. B. Powder): steile Abbrüche zeigen Fels (Schnee hält dort nicht)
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
    [1, 2, 4].forEach((step, li) => {
      const part = new THREE.BufferGeometry();
      for (const [k, attr] of Object.entries(geo.attributes)) part.setAttribute(k, attr);
      if (step === 1) part.setIndex(new THREE.BufferAttribute(index.slice(r0 * rowTris, r1 * rowTris), 1));
      else part.setIndex(coarseIndex(r0, r1, step));
      part.boundingBox = box.clone();               // Geometrie liegt in Weltkoordinaten
      part.boundingSphere = part.boundingBox.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(part, mats.snow);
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
      // gebauter Schnee: abgerundete Schulter oben, schräge Wand, unten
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
  const cSnow = FEATURE_SNOW.clone();
  const cSide = cSnow;
  // Übergang (Transition): Kreisbogen-ähnlich, Absprung ~28° zum Hang.
  // Seitenwände schräg wie gebauter Schnee.
  const geo = rampGeometry({
    dStart: f.lip - f.length,
    length: f.length,
    width: f.width,
    x: (d) => centerX(d) + f.x,
    segs: 24,
    profileFn: (t) => f.height * Math.pow(t, kickerCurve(f)),
    colorFn: (part) => (part === 'top' ? cSnow : cSide),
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

  // Tisch, Knuckle und Landung als sauber geformter Schnee (die Physik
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
        // knapp über dem Gelände (kein Flimmern), am Ende unter den Schnee
        profileFn: (t) => {
          const d = start + t * L;
          return Math.max(0, prof(d) - baseHeight(d)) + 0.05 * (1 - smooth(0.82, 1, t)) - 0.08 * smooth(0.9, 1, t);
        },
        colorFn: () => cSnow,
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
  // rampOnly: nur der Absprung, direkt auf dem Schnee – er macht die ganze Höhe
  // (gleiche Form, nur grösser); sonst steht er auf dem Hügel (halbe Höhe)
  return (f.height * (f.rampOnly || f.terrain ? 1 : 1 - KICKER_HILL_H)) / (K.lipY - K.y0);
}
/** Länge des Absprungs aus dem Modell auf diesem Kicker (m) */
function kickerRampLen(f) {
  const K = KICKER_MOUND;
  return (K.rampStartZ - K.lipFrontZ) * kickerRampScale(f) * KICKER_RAMP_STRETCH;
}
/** Oberfläche des Hügels in der Mitte (Boden unter dem Absprung) */
function kickerHillY(f, d) {
  if (f.rampOnly) return baseHeight(d);   // nur Absprung: steht auf dem Schnee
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
  if (f.terrain) return -Infinity;   // Gelände-Kicker: kein Hügel, Landung ist der Hang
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
  if (f._landEnd == null && f.terrain) {
    // Gelände-Kicker: Landung = steiler Hang hinter der Kante, bis er flacher wird
    let dE = f.lip + 6;
    while (dE < f.lip + 160 && baseHeight(dE) - baseHeight(dE + 1) > 0.3) dE += 0.5;
    f._landEnd = dE;
  }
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
 * Schnee mit weichen Flanken und gehört zum Gelände (Physik).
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
    col[i * 3] = FEATURE_SNOW.r; col[i * 3 + 1] = FEATURE_SNOW.g; col[i * 3 + 2] = FEATURE_SNOW.b;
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
  // Schneewand von der Kante hinunter auf den Tisch (statt einer offenen Platte).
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
        wc[i * 3] = FEATURE_SNOW.r; wc[i * 3 + 1] = FEATURE_SNOW.g; wc[i * 3 + 2] = FEATURE_SNOW.b;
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
  if (f.noHill || f.terrain) return group;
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
      // nur 1 cm über der Physik: sonst stecken Ski und Spuren im Hügel
      return c === -Infinity ? 0 : Math.max(0, c - baseHeight(d)) + 0.01;
    },
    colorFn: () => FEATURE_SNOW,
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

/**
 * Farbige Tore über dem Eingang jeder Line (Schwierigkeit wie im Skigebiet:
 * blau, rot, schwarz). Zwei Pfosten, oben ein Banner in der Farbe mit weissem
 * Rand – keine Schrift. Man fährt darunter durch (keine Kollision).
 */
function buildLaneSigns(signs) {
  const group = new THREE.Group();
  const post = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.6, metalness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.7 });
  for (const sg of signs) {
    const col = new THREE.MeshStandardMaterial({ color: sg.color, roughness: 0.55 });
    const d = sg.d;
    const cx = centerX(d) + sg.x;
    const w = sg.w || 8;
    const yb = baseHeight(d);
    const H = 4.2;
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, H + 0.5, 10), post);
      p.position.set(cx + sx * w / 2, yb + (H + 0.5) / 2 - 0.5, -d);
      p.castShadow = true;
      group.add(p);
    }
    // Banner: weisser Rahmen, farbige Fläche (beidseitig sichtbar)
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 1.25, 0.12), white);
    frame.position.set(cx, yb + H - 0.55, -d);
    frame.castShadow = true;
    group.add(frame);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.95, 0.16), col);
    panel.position.copy(frame.position);
    group.add(panel);
  }
  return group;
}

/**
 * Metallkugel (Wunsch des Besitzers): ein Bonk – wer sie berührt (in der Luft
 * oder vom Boden), wird mit vollem Tempo leicht nach oben darüber gelenkt
 * (kleiner Zusatz-Sprung), kein Einrasten. Liegt etwas eingesunken im Schnee.
 */
function buildBall(f) {
  const group = new THREE.Group();
  const r = f.radius || 1;
  const x = centerX(f.d) + (f.x || 0);
  NO_BALL = true;
  const y = heightAt(x, f.d) + r - (f.sink ?? 0.25);
  NO_BALL = false;
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.22, metalness: 0.85, envMapIntensity: 1.2 });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), mat);
  ball.position.set(x, y, -f.d);
  ball.castShadow = true;
  ball.receiveShadow = true;
  ball.userData.feature = f;
  ball.updateMatrixWorld(true);
  group.add(ball);
  // kein Collider und kein Boden: der Fahrer prallt in player.js (_ballBonk)
  // mit vollem Tempo leicht nach oben ab – wie ein Bonk im Freestyle
  return { group, colliders: [] };
}

/** Deck: Schneeplattform (gleiche Form wie im Gelände) mit Geländern an den Seiten */
function buildDeck(f, mats) {
  const group = new THREE.Group();
  const d0 = f.start - (f.ramp || DECK_RAMP);
  const d1 = f.start + f.length + deckBack(f);
  const L = d1 - d0;
  const deck = new THREE.Mesh(rampGeometry({
    dStart: d0,
    length: L,
    width: f.width,
    x: (d) => centerX(d) + f.x,
    segs: Math.max(16, Math.ceil(L * 1.5)),
    profileFn: (t) => Math.max(0, deckTop(f, f.x, d0 + t * L)) + 0.04,
    colorFn: () => FEATURE_SNOW,
    // sharp: gekantete Erhöhung (steile Wände, scharfe Kante oben)
    sideSlope: f.sharp ? wallSlope(PAD_WALL) : MOUND_SLOPE,
    sharp: !!f.sharp,
    crisp: LINE.crisp && !!f.sharp,
  }), mats.shaped);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  // Absprung-Kante: blaue Shaper-Linie wie bei den Kickern
  // (über der Schneefläche der Erhöhung, die selbst 4 cm über dem Gelände liegt – sonst verschwindet die Linie aus der Nähe)
  if (f.kick) {
    // der kleine Kicker: eigene Fläche (scharf gekantet) und blaue Linie
    const L = padKickL(f);
    const k0 = padKickLip(f) - L;
    const km = new THREE.Mesh(rampGeometry({
      dStart: k0, length: L + 0.7, width: padKickW(f), x: (d) => centerX(d) + f.x, segs: 14,
      profileFn: (t) => Math.max(0, deckTop(f, f.x, k0 + t * (L + 0.7))) + 0.05,
      colorFn: () => FEATURE_SNOW, sideSlope: PAD_WALL * 0.4, sharp: true,
    }), mats.shaped);
    km.castShadow = true;
    km.receiveShadow = true;
    group.add(km);
    rampDye(group, f, mats, k0, L, padKickW(f), (t) => Math.max(0, deckTop(f, f.x, k0 + t * L)) + 0.07);
  }
  if (f.noFence) return { group, colliders: [] };
  // Geländer: Pfosten alle ~1.6 m, Handlauf und Mittelstange, an beiden Kanten
  const parts = [];
  const post = (x, y, z, h) => { const g = new THREE.CylinderGeometry(0.035, 0.035, h, 6); g.translate(x, y + h / 2, z); parts.push(g); };
  const bar = (a, b) => {
    const v = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.CylinderGeometry(0.03, 0.03, v.length(), 6);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())));
    const m = a.clone().addScaledVector(v, 0.5);
    g.translate(m.x, m.y, m.z);
    parts.push(g);
  };
  const H = 0.95;
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let d = f.start + 0.4; d <= f.start + f.length - 0.2; d += 1.6) pts.push(d);
    let prevTop = null;
    let prevMid = null;
    for (const d of pts) {
      const x = centerX(d) + f.x + sx * (f.width / 2 - 0.25);
      const y = baseHeight(d) + f.height;
      post(x, y - 0.1, -d, H + 0.1);
      const top = new THREE.Vector3(x, y + H, -d);
      const mid = new THREE.Vector3(x, y + H * 0.5, -d);
      if (prevTop) { bar(prevTop, top); bar(prevMid, mid); }
      prevTop = top;
      prevMid = mid;
    }
  }
  if (parts.length) {
    const fence = new THREE.Mesh(mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; })), mats.ink);
    fence.castShadow = true;
    group.add(fence);
  }
  return { group, colliders: [] };
}

/**
 * Holztreppe neben einer Treppen-Rail (f.stairs): Stufen folgen dem Handlauf
 * (gut 0.9 m darunter), oben bündig mit der Erhöhung. Seite: zur Pistenmitte hin.
 */
let STAIR_MATS = null;
function buildStairs(f, mats) {
  if (!STAIR_MATS) {
    STAIR_MATS = {
      wood: mats.logWood,
      snow: new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.85 }),
    };
  }
  const prof = f.profile || [[0, f.height], [1, f.height - (f.drop || 0)]];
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
  const side = f.x > 0 ? -1 : 1;                 // Treppe auf der Seite zur Pistenmitte
  const off = side * 1.35;
  const W = 2.1;
  const STEP = 0.42;
  const wood = [];
  const snow = [];
  for (let s = 0; s < f.length; s += STEP) {
    const d = f.start + s + STEP / 2;
    const top = Math.max(0.04, hAt((s + STEP / 2) / f.length) - 0.92);
    const base = baseHeight(d);
    const x = centerX(d) + f.x + off;
    const h = top + 0.3;
    const g = new THREE.BoxGeometry(W, h, STEP);
    g.translate(x, base + top - h / 2, -d);
    wood.push(g);
    const t = new THREE.BoxGeometry(W - 0.06, 0.05, STEP - 0.04);
    t.translate(x, base + top + 0.02, -d);
    snow.push(t);
  }
  const group = new THREE.Mesh(mergeGeometries(wood), STAIR_MATS.wood);
  group.castShadow = true;
  group.receiveShadow = true;
  const cap = new THREE.Mesh(mergeGeometries(snow), STAIR_MATS.snow);
  cap.receiveShadow = true;
  group.add(cap);
  group.userData.feature = f;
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
 * Treppe aus Stein: Stufen mit Schnee auf den Trittflächen, seitliche Wangen.
 * Die Stufenkanten liegen auf der Linie, auf der man fährt.
 */
function buildStairsSet(f) {
  const group = new THREE.Group();
  const n = stairSteps(f);
  const tread = f.length / n;
  const rise = stairRiser(f);
  const w = f.width;
  const stone = new THREE.MeshStandardMaterial({ color: 0x9a948b, roughness: 0.9 });
  const snow = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.85 });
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
  const m2 = new THREE.Mesh(mergeGeometries(ng), snow);
  for (const m of [m1, m2]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  return { group, colliders: [] };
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
    // Stück teilen, sonst taucht das Rohr in den Schnee oder schwebt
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
      // liegt auf gebautem Schnee (z. B. Tube auf einer Kicker-Landung): dicht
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
    colorFn: () => FEATURE_SNOW,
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
    colorFn: () => FEATURE_SNOW,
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
  const cPlate = new THREE.Color(0xd9dde1); // Kunststoff-Deck (abgefahren)
  const cSide = new THREE.Color(f.color || 0x2b3036); // lackierte Stahlwanne
  const cEdge = new THREE.Color(0xffffff);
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
    } else if (k === 0 && !f.onDeck && !f.log) {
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
    group.add(box);
    colliders.push(box);
    // Stahlkanten links und rechts am Deck
    for (const sx of [-1, 1]) {
      group.add(new THREE.Mesh(rampGeometry({
        dStart: d0,
        length: len,
        width: 0.035,
        x: (d) => centerX(d) + f.x + sx * (f.width / 2),
        segs,
        profileFn: (t) => profile(t) + 0.012,
        colorFn: () => cEdge,
        bury: 0.05,
      }), mats.steel));
    }
    lines.push(...pieceLines(f, piece, 'box', Math.max(0.75, f.width / 2 + 0.35), 0, k));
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
        // Stütze aus dem Modell: Oberkante genau im Rohr, Fuss 20 cm im Schnee.
        // Das Modell beginnt unter dem Rohr (Oberkante bei legTop < 0): beim
        // Strecken darf diese Lücke nicht mitwachsen (sonst hängt der Ständer)
        const dx = jibX(f, d + 0.5) - jibX(f, d - 0.5);
        const pc = baseHeight(d) + prof(t) - r;
        if (!parts.leg.boundingBox) parts.leg.computeBoundingBox();
        const lb = parts.leg.boundingBox;
        const topW = pc - r * 0.6;                                              // im Rohr
        const botW = Math.min(padBase(f, d), heightAt(cx, d)) - 0.2;            // im Schnee, auch in Mulden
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

/**
 * Fichten aus Ast-Karten: jede Etage besteht aus mehreren schräg hängenden
 * Flächen mit einer gezeichneten Ast-Textur (Nadeln, Zweige, Schnee oben).
 * Ein dunkler Kern füllt die Mitte, damit der Baum von weitem dicht wirkt.
 * Drei Varianten (schlank, voll, stark verschneit).
 */
// Hohe, schmale Fichten (Timberline, Wunsch des Besitzers: grüne Waldbäume, nicht breit, aber hoch)
export const SPRUCE_VARIANTS = [
  { seed: 211, tiers: 17, rad: 1.15, step: 0.6, spike: 1.15, snow: 0 },   // schlanke Fichte
  { seed: 233, tiers: 15, rad: 1.3, step: 0.62, spike: 1.0, snow: 0 },    // etwas vollere Fichte
  { seed: 257, tiers: 16, rad: 1.2, step: 0.6, spike: 1.05, snow: 1 },    // leicht verschneit
];

export const TREE_VARIANTS = [
  { seed: 77, tiers: 12, rad: 1.6, step: 0.56, spike: 1.0, snow: 0 },   // schlanke Fichte
  { seed: 91, tiers: 10, rad: 2.05, step: 0.62, spike: 0.8, snow: 0 },  // volle Tanne
  { seed: 133, tiers: 11, rad: 1.8, step: 0.6, spike: 0.9, snow: 1 },   // stark verschneit
];

// Bereiche in der Textur (u, v): Rinde und dunkler Kern
const TREE_UV_BARK = [4 / 256, 1 - 4 / 128];
const TREE_UV_CORE = [5 / 256, 0.5];

/** Ast-Textur: Zweig von links (Stamm) nach rechts (Spitze), Nadeln, Schnee oben */
function branchTexture(snowAmt, seed) {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const r = rng(seed);
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#3b2c22';
  g.fillRect(0, 0, 9, 9);
  g.fillStyle = '#18291d';
  g.fillRect(0, 14, 11, 100);
  const greens = ['#1b3323', '#22402b', '#2b4b33', '#33573b', '#1e3828', '#284631'];
  const stemY = (x) => 58 + 16 * Math.pow(x / 250, 1.5);
  const subs = [];
  for (let x = 12; x < 240; x += 4 + r() * 4) {
    const t = x / 250;
    const len = (1 - t * 0.72) * 50 * (0.7 + r() * 0.5);
    for (const side of [-1, 1]) {
      const ang = side * (0.7 + r() * 0.45);
      const ex = x + Math.cos(ang) * len * 0.85;
      const ey = stemY(x) + Math.sin(ang) * len * 0.6 + len * 0.22;
      subs.push({ x, y: stemY(x), ex, ey, side, len });
    }
  }
  // Grundform: weiche, dichte Nadelbüschel entlang jedes Zweigs
  for (const sb of subs) {
    const n = Math.max(3, Math.round(sb.len / 5));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const px = sb.x + (sb.ex - sb.x) * t;
      const py = sb.y + (sb.ey - sb.y) * t;
      g.fillStyle = greens[Math.floor(r() * 3)];
      g.beginPath();
      g.ellipse(px, py + 2, (7 - t * 3) * (0.8 + r() * 0.4), (5 - t * 2) * (0.8 + r() * 0.4), 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Nadeln: viele kurze Striche entlang der Zweige
  g.lineCap = 'round';
  for (const sb of subs) {
    const n = Math.max(4, Math.round(sb.len / 2.2));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const px = sb.x + (sb.ex - sb.x) * t;
      const py = sb.y + (sb.ey - sb.y) * t;
      for (const k of [-1, 1]) {
        g.strokeStyle = greens[Math.floor(r() * greens.length)];
        g.lineWidth = 2 + r() * 1.8;
        const nl = (6 + r() * 5) * (1 - t * 0.35);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + nl * 0.75, py + k * nl * 0.7 + nl * 0.3);
        g.stroke();
      }
    }
  }
  // Zweige und Hauptast (braun, dünn)
  g.strokeStyle = 'rgba(60, 44, 32, 0.9)';
  g.lineWidth = 1.2;
  for (const sb of subs) { g.beginPath(); g.moveTo(sb.x, sb.y); g.lineTo(sb.ex, sb.ey); g.stroke(); }
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(4, stemY(4));
  for (let x = 4; x <= 250; x += 6) g.lineTo(x, stemY(x));
  g.stroke();
  // Schnee: weiche Klumpen auf der Oberseite der Zweige
  const amount = 0.35 + snowAmt * 0.5;
  for (const sb of subs) {
    if (sb.side > 0 && r() > amount * 0.5) continue;
    const n = Math.round(sb.len / 7);
    for (let j = 0; j < n; j++) {
      if (r() > amount) continue;
      const t = (j + 0.5) / n;
      const px = sb.x + (sb.ex - sb.x) * t;
      const py = sb.y + (sb.ey - sb.y) * t - 2;
      g.fillStyle = r() < 0.7 ? '#eef3f8' : '#d6e0ea';
      g.beginPath();
      g.ellipse(px, py - 2, 5 + r() * 5, 2.5 + r() * 2.5, Math.atan2(sb.ey - sb.y, sb.ex - sb.x), 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

let treeMats = null;
export function treeMaterials() {
  if (treeMats) return treeMats;
  treeMats = [0, 1].map((snow) => {
    const map = branchTexture(snow, 501 + snow * 17);
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4 });
    return { mat, depth };
  });
  return treeMats;
}

export function treeGeometry(v = TREE_VARIANTS[0]) {
  const r = rng(v.seed);
  const pos = [];
  const nrm = [];
  const uv = [];
  const up = new THREE.Vector3(0, 1, 0);
  const quad = (A, B, C, D, uvs, n) => {
    for (const [p, t] of [[A, uvs[0]], [B, uvs[1]], [C, uvs[2]], [A, uvs[0]], [C, uvs[2]], [D, uvs[3]]]) {
      pos.push(p.x, p.y, p.z);
      nrm.push(n.x, n.y, n.z);
      uv.push(t[0], t[1]);
    }
  };
  const top = 0.9 + (v.tiers - 1) * v.step;
  // Stamm und dunkler Kern (ein Farbfleck der Textur)
  const solid = (geo, uvAt) => {
    const g = geo.toNonIndexed();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(uvAt[0], uvAt[1]);
    }
  };
  const trunk = new THREE.CylinderGeometry(0.08, 0.17, top * 0.8, 6, 1, true);
  trunk.translate(0, top * 0.4, 0);
  solid(trunk, TREE_UV_BARK);
  const core = new THREE.ConeGeometry(v.rad * 0.22, top - 0.8, 8, 1, true);
  core.translate(0, 1.0 + (top - 0.6) / 2, 0);
  solid(core, TREE_UV_CORE);
  // Ast-Etagen
  const B = new THREE.Vector3();
  const T = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const side = new THREE.Vector3();
  const n = new THREE.Vector3();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < v.tiers; i++) {
    const k = i / (v.tiers - 1);
    const y = 0.9 + i * v.step + (r() - 0.5) * 0.12;
    const L0 = v.rad * (1 - k * 0.86);
    const count = Math.max(5, Math.round(11 - k * 5));
    for (let b = 0; b < count; b++) {
      const L = L0 * (0.82 + r() * 0.36);
      const ang = (b / count) * Math.PI * 2 + i * 0.73 + (r() - 0.5) * 0.5;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      B.set(dx * 0.06, y, dz * 0.06);
      T.set(dx * L, y - L * (0.28 + r() * 0.18), dz * L);
      ax.subVectors(T, B).normalize();
      side.crossVectors(ax, up).normalize();
      side.applyAxisAngle(ax, (b % 2 ? 1 : -1) * (0.45 + r() * 0.35));
      const w = L * 0.95;
      corners[0].copy(B).addScaledVector(side, -w * 0.5);
      corners[1].copy(B).addScaledVector(side, w * 0.5);
      corners[2].copy(T).addScaledVector(side, w * 0.5);
      corners[3].copy(T).addScaledVector(side, -w * 0.5);
      // Normale halb nach oben, halb nach aussen: weiches Licht wie bei echtem Nadelwerk
      n.set(dx * 0.45, 0.9, dz * 0.45).normalize();
      quad(corners[0], corners[3], corners[2], corners[1], [[0, 0], [1, 0], [1, 1], [0, 1]], n);
    }
  }
  // Wipfel: zwei gekreuzte, senkrechte Karten
  for (let j = 0; j < 2; j++) {
    const a = j * Math.PI / 2;
    side.set(Math.cos(a), 0, Math.sin(a));
    const w = 0.55;
    corners[0].set(0, top - 0.4, 0).addScaledVector(side, -w / 2);
    corners[1].set(0, top - 0.4, 0).addScaledVector(side, w / 2);
    corners[2].set(0, top + v.spike, 0).addScaledVector(side, w / 2);
    corners[3].set(0, top + v.spike, 0).addScaledVector(side, -w / 2);
    n.set(0, 1, 0);
    quad(corners[0], corners[3], corners[2], corners[1], [[0, 0], [1, 0], [1, 1], [0, 1]], n);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

/**
 * Wald entlang der Piste. Bei 'trees' steht er dicht am Rand (Waldschneise),
 * bei 'bowl' etwas weiter oben an den Schneewänden, bei 'open' nur vereinzelt.
 * Lift-Schneise, Start und Zielbereich bleiben frei.
 */
function buildTrees(mats, max, lift) {
  if (LINE.sides === 'forest') max = Math.round(max * 4.5);   // Wald: viel mehr Bäume
  max = Math.round(max * (LINE.treeScale || 1));
  // Keine Baumwände: einzelne Gruppen (3–14 Bäume) und ein paar Einzelbäume
  // auf den Hügeln neben der Piste. Bei 'trees' mehr und näher, bei 'open'
  // nur wenige. Lift-Schneise, Start und Zielbereich bleiben frei.
  // Wald (Timberline): kahle Laubbäume statt Tannen (Wunsch des Besitzers)
  // treeKind 'spruce': hohe, schmale Fichten statt kahler Laubbäume (Timberline neu)
  const spruce = LINE.treeKind === 'spruce';
  const decid = LINE.sides === 'forest' && !spruce;
  const VARS = decid ? DECID_VARIANTS : spruce ? SPRUCE_VARIANTS : TREE_VARIANTS;
  const geos = decid ? DECID_VARIANTS.map((v) => decidGeometry(v)) : VARS.map((v) => treeGeometry(v));
  const geo = geos[0];
  const variant = new Uint8Array(max);
  const tier = new Float32Array(max);   // Reihenfolge bei weniger Bäumen (Qualität): kleiner = wichtiger
  const mesh = new THREE.InstancedMesh(geo, mats.tree, max);
  const r = rng(1312);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  const style = LINE.sides;
  const forest = style === 'forest';
  // LINE.treeDensity / treeNear: mehr Baumgruppen bzw. näher an der Piste (z. B. Festival-Run)
  const groups = Math.round((forest ? 260 : style === 'trees' ? 120 : style === 'bowl' ? 55 : 40) * (LINE.treeDensity || 1) * (LINE.treeScale || 1));
  const near = LINE.treeNear ?? (forest ? 2.8 : style === 'trees' ? 6 : 14);             // nächster Abstand zum Pistenrand (Wald: Kronen ragen nicht über die Piste)
  const treeLine = style === 'bowl' ? 22 : forest ? 48 : 30;                        // m über der Piste
  const onIsland = (x, d) => (LINE.islands || []).some((is) => Math.hypot(x - (centerX(is.d) + is.x), d - is.d) < is.r);
  const okAt = (x, d, island = false) => {
    const half = halfAt(d);
    const u = x - centerX(d);
    if (!island && Math.abs(u) < half + near) return false;
    if (island) return true;
    if (lift && lift.near(x, d, 7)) return false;
    if (lift && Math.hypot(x - lift.zone.x, -d - lift.zone.z) < lift.zoneRadius + 4) return false;
    if (village && village.occupied(x, d, 3)) return false;
    if (d > -45 && d < 15 && Math.abs(u) < half + (forest ? 6 : 20)) return false;
    if (d > LINE.finish - 5 && d < LINE.end + 40 && Math.abs(u) < half + 8) return false;
    const rise = heightAt(x, d) - baseHeight(d);
    if (rise > treeLine) return false;
    const steep = Math.abs(heightAt(x + 1.5, d) - heightAt(x - 1.5, d)) / 3;
    return steep < 0.55;
  };
  let i = 0;
  const plant = (x, d, sc, island = false, t = 3) => {
    if (i >= max || !okAt(x, d, island)) return;
    tier[i] = t + r() * (t >= 2 && t < 3 ? 0.08 : 0.999);   // Wald: nach Abstand zur Piste, kaum gemischt
    p.set(x, heightAt(x, d) - 0.15, -d);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    // Fichten: schmal und hoch
    if (spruce) s.set(sc * 0.85, sc * (1.2 + r() * 0.45), sc * 0.85);
    else s.set(sc, sc * (0.85 + r() * 0.4), sc);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    // leicht unterschiedliches Grün je Baum (kühler/wärmer, heller/dunkler)
    tint.setRGB(0.95 + r() * 0.1, 1, 0.92 + r() * 0.12).multiplyScalar(0.86 + r() * 0.24);
    mesh.setColorAt(i, tint);
    // hoch oben eher verschneite Bäume, unten mehr volle Tannen
    const rise = heightAt(x, d) - baseHeight(d);
    variant[i] = spruce ? (r() < 0.12 + rise / 120 ? 2 : r() < 0.55 ? 0 : 1) : r() < 0.25 + rise / 60 ? 2 : r() < 0.55 ? 0 : 1;   // Fichten: meist grün
    i++;
  };
  // Bauminseln auf der Strecke (man fährt links oder rechts vorbei)
  for (const is of LINE.islands || []) {
    const cx = centerX(is.d) + is.x;
    plant(cx, is.d, 1.25, true, 0);
    const n = Math.round(is.r * 1.6);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r() * 0.4;
      const rr = is.r * (0.45 + r() * 0.45);
      plant(cx + Math.cos(a) * rr, is.d + Math.sin(a) * rr, 0.75 + r() * 0.5, true, 0);
    }
  }
  // Wald: Bäume an beiden Wegrändern – unregelmässig wie gewachsen: Gruppen,
  // Lücken, Buchten nach hinten und ab und zu ein junger Baum weiter vorne
  if (forest) {
    const nBig = noise2(77);
    const nSmall = noise2(78);
    const nEdge = noise2(79);
    const edgeDens = (side, d) => nEdge(side * 7.3, d / 26);          // 0..1 entlang des Randes
    const bay = (side, d) => smooth(0.25, 0.75, nEdge(side * 3.1 + 40, d / 17)) * 7;   // Bucht nach hinten (m)
    for (let d = 10; d < LINE.finish + 30; d += 1.8 + r() * 4.2) {
      for (const side of [-1, 1]) {
        const dens = edgeDens(side, d);
        if (r() > 0.15 + dens * 0.9) continue;                         // Lücken, wo es dünn ist
        const back = bay(side, d);
        const big = 0.6 + r() * 0.9;
        plant(centerX(d) + side * (halfAt(d) + near + back + r() * 3), d + (r() - 0.5) * 3, big, false, 0);
        // Gruppe: wo es dicht ist, stehen 1–2 Bäume eng daneben
        if (dens > 0.55 && r() < 0.7) {
          for (let k = 0; k < 1 + Math.floor(r() * 2); k++) {
            plant(centerX(d) + side * (halfAt(d) + near + back + 1 + r() * 3.5), d + (r() - 0.5) * 4.5, 0.5 + r() * 0.6, false, 0);
          }
        }
        // einzelner junger Baum etwas weiter vorne (klein: Krone ragt nicht über die Piste)
        if (r() < 0.07) plant(centerX(d) + side * (halfAt(d) + near - 1.3), d + (r() - 0.5) * 2, 0.45 + r() * 0.2, false, 0);
        if (r() < 0.5) plant(centerX(d) + side * (halfAt(d) + near + back + 4 + r() * 9), d + (r() - 0.5) * 3, 0.7 + r() * 0.9, false, 1);
      }
    }
    // Wald dahinter wie gewachsen: dichte Waldstücke und Lichtungen (Rauschen),
    // nahe am Rand meist geschlossen. Auf einem Raster mit Zufallsversatz, damit
    // die Bäume nie zu eng und nie gleichmässig verstreut stehen.
    const STEP = 4.2;
    for (let d = 10; d < LINE.finish + 30; d += STEP) {
      for (const side of [-1, 1]) {
        const edge = halfAt(d) + near + 8;
        for (let o = 0; o < 140; o += STEP) {
          const dd = d + (r() - 0.5) * STEP * 0.9;
          const x = centerX(dd) + side * (edge + o + (r() - 0.5) * STEP * 0.9);
          const dens = nBig(x / 38, dd / 38) * 0.7 + nSmall(x / 11, dd / 11) * 0.3;
          // Rand (erste ~18 m) meist Wald (dünner, wo auch der Rand Lücken hat), weiter draussen Waldstücke mit Lichtungen
          const want = o < 18 ? 0.5 + edgeDens(side, dd) * 0.45 : smooth(0.4, 0.62, dens);
          if (r() > want) continue;
          // im dichten Wald grosse, alte Bäume; am Rand der Waldstücke junge, kleine
          const age = o < 18 ? 0.8 + r() * 0.5 : 0.55 + smooth(0.4, 0.75, dens) * 0.7 + r() * 0.35;
          plant(x, dd, age, false, 2 + (o / 140) * 0.9);
        }
      }
    }
  }
  for (let g = 0; g < groups; g++) {
    const d = -120 + r() * (LINE.end + 220);
    const side = r() < 0.5 ? -1 : 1;
    // Wald: Gruppen nur ausserhalb des Waldgürtels (Start, Ziel, weit draussen)
    const cx = centerX(d) + side * (halfAt(d) + near + 4 + (forest && d > 10 && d < LINE.finish + 30 ? 150 + r() * 60 : Math.pow(r(), 1.4) * 150));
    const n = 3 + Math.floor(r() * 12);
    const R = 5 + n * 1.3;
    // grosser Baum in der Mitte, kleinere aussen
    for (let k = 0; k < n; k++) {
      const ang = r() * Math.PI * 2;
      const dist = Math.sqrt(r()) * R;
      plant(cx + Math.cos(ang) * dist, d + Math.sin(ang) * dist, (1.15 - dist / R * 0.5) * (0.75 + r() * 0.6));
    }
  }
  // vereinzelte Bäume
  for (let k = 0; k < (forest ? 0 : groups * 1.5); k++) {
    const d = -120 + r() * (LINE.end + 220);
    const side = r() < 0.5 ? -1 : 1;
    plant(centerX(d) + side * (halfAt(d) + near + r() * 170), d, 0.6 + r() * 0.8);
  }
  // In Abschnitte entlang der Piste aufteilen (je ~120 m ein InstancedMesh):
  // Abschnitte ausserhalb des Bildes und ausserhalb der Schattenkamera fallen weg.
  // Vorher wurden immer alle Bäume gezeichnet, im Schattendurchgang gleich nochmal.
  const group = new THREE.Group();
  const BIN = 120;
  const bins = new Map();
  const mi = new THREE.Matrix4();
  const ci = new THREE.Color();
  // Rang je Baum: wichtige (Rand, Inseln) zuerst, sonst zufällig über die ganze
  // Strecke verteilt – so fehlt bei tiefer Qualität nie ein ganzer Abschnitt
  const byTier = Array.from({ length: i }, (_, k) => k).sort((a, b) => tier[a] - tier[b]);
  const rank = new Uint32Array(i);
  byTier.forEach((k, j) => { rank[k] = j; });
  for (let k = 0; k < i; k++) {
    mesh.getMatrixAt(k, mi);
    // Abschnitte längs (120 m) und quer (80 m): so werden auch Bäume weit neben der Piste früh vereinfacht
    const key = `${Math.floor(-mi.elements[14] / BIN)}_${Math.floor(mi.elements[12] / 80)}_${variant[k]}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(k);
  }
  // nach Rang: die ersten N Bäume bleiben bei jeder Qualität dieselben
  for (const list of bins.values()) list.sort((a, b) => rank[a] - rank[b]);
  const parts = [];
  const lows = [];
  // Ferne Bäume: einfache Tannenform (zwei Kegel, ~28 Dreiecke statt ~236),
  // ohne Schatten – im Dunst nicht zu unterscheiden, spart den Grossteil
  const lowGeos = decid ? DECID_VARIANTS.map((v) => decidLowGeometry(v)) : geos.map((g0) => {
    g0.computeBoundingBox();
    const bb = g0.boundingBox;
    const H = bb.max.y - Math.max(0, bb.min.y);
    const R = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2;
    const lower = new THREE.ConeGeometry(R * 0.82, H * 0.62, 7, 1, true);
    lower.translate(0, H * 0.12 + H * 0.31, 0);
    const upper = new THREE.ConeGeometry(R * 0.55, H * 0.55, 7, 1, true);
    upper.translate(0, H * 0.45 + H * 0.275, 0);
    const trunk = new THREE.CylinderGeometry(R * 0.06, R * 0.08, H * 0.16, 5, 1, true);
    trunk.translate(0, H * 0.08, 0);
    const m = mergeGeometries([lower, upper, trunk].map((q) => { q.deleteAttribute('uv'); return q.toNonIndexed(); }));
    m.computeVertexNormals();
    return m;
  });
  const lowMats = [
    new THREE.MeshStandardMaterial({ color: 0x6d857c, roughness: 1, side: THREE.DoubleSide }),   // Mischung aus Nadeln und Schnee (wie die nahen Bäume aus der Ferne)
    new THREE.MeshStandardMaterial({ color: 0xc3d0cd, roughness: 1, side: THREE.DoubleSide }),
  ];
  for (const list of bins.values()) {
    const vi = variant[list[0]];
    const tm = (decid ? decidMaterials() : treeMaterials())[VARS[vi].snow];
    const part = new THREE.InstancedMesh(geos[vi], tm.mat, list.length);
    part.customDepthMaterial = tm.depth;
    part.userData.noAO = true; // Ast-Karten: Umgebungsverdeckung würde sie als volle Flächen sehen
    list.forEach((k, j) => {
      mesh.getMatrixAt(k, mi);
      part.setMatrixAt(j, mi);
      mesh.getColorAt(k, ci);
      part.setColorAt(j, ci);
    });
    part.computeBoundingSphere();
    part.castShadow = true;
    part.receiveShadow = true;
    part.userData.order = list.map((k) => rank[k]);
    group.add(part);
    parts.push(part);
    // gleiche Bäume als einfache Form für die Ferne
    const low = new THREE.InstancedMesh(lowGeos[vi], decid ? tm.mat : lowMats[VARS[vi].snow], list.length);
    low.instanceMatrix = part.instanceMatrix;
    low.instanceColor = part.instanceColor;
    low.boundingSphere = part.boundingSphere;
    low.castShadow = false;
    low.receiveShadow = true;
    low.visible = false;
    low.userData.order = part.userData.order;
    group.add(low);
    lows.push(low);
  }
  /** Je Abschnitt: nah = volle Bäume (mit Schatten), fern = einfache Form */
  const LOD_D = 85;
  group.userData.lod = (camPos) => {
    for (let k = 0; k < parts.length; k++) {
      const bs = parts[k].boundingSphere;
      const far = bs.center.distanceTo(camPos) - bs.radius > LOD_D;
      parts[k].visible = !far;
      lows[k].visible = far;
    }
  };
  mesh.dispose();
  group.userData.max = i;
  /** Qualität: nur die ersten n Bäume (gleiche Auswahl wie früher mit mesh.count) */
  group.userData.setLimit = (n) => {
    parts.forEach((part, k) => {
      const order = part.userData.order;
      let c = 0;
      while (c < order.length && order[c] < n) c++;
      part.count = c;
      lows[k].count = c;
    });
  };
  return group;
}

/**
 * Pistenstangen: schlanke orange Stangen mit schwarzem Band am Pistenrand,
 * paarweise etwa alle 32 m (wie die Markierung echter Pisten).
 */
function buildPoles(lift) {
  const geo = new THREE.CylinderGeometry(0.035, 0.04, 1.7, 6).toNonIndexed();
  geo.translate(0, 0.85, 0);
  const col = new Float32Array(geo.attributes.position.count * 3);
  const orange = new THREE.Color(0xff5a1f);
  const black = new THREE.Color(0x15161a);
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const y = geo.attributes.position.getY(i);
    const c = y > 1.25 && y < 1.5 ? black : orange;
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const spots = [];
  for (let d = 8; d < LINE.finish - 5; d += 32) {
    for (const side of [-1, 1]) {
      const x = centerX(d) + side * (halfAt(d) + 1.4);
      if (lift && lift.near(x, d, 0)) continue;
      if (village && village.occupied(x, d)) continue;
      spots.push([x, d]);
    }
  }
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  spots.forEach(([x, d], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), (Math.sin(d * 1.7 + x) * 0.05));
    m.compose(new THREE.Vector3(x, heightAt(x, d) - 0.15, -d), q, new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  return mesh;
}

/** Dunkle Felsen an den Hängen, halb im Schnee */
function buildRocks(lift) {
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
    if (lift && (lift.near(x, d, 10) || Math.hypot(x - lift.zone.x, -d - lift.zone.z) < lift.zoneRadius + 6)) continue;
    if (village && village.occupied(x, d, 4)) continue;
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

/**
 * Berge rundherum: zerklüftete Kegel (Ecken verschoben), unten Fels,
 * oben Schnee. Weiter entfernte Ketten blasser (Luftperspektive).
 */
function mountainGeometry(rad, h, r) {
  const geo = new THREE.ConeGeometry(rad, h, 13, 7);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = 1 - (y + h / 2) / h; // 1 unten, 0 Spitze
    if (k > 0.02) {
      pos.setX(i, pos.getX(i) * (0.8 + r() * 0.4));
      pos.setZ(i, pos.getZ(i) * (0.8 + r() * 0.4));
      pos.setY(i, y + (r() - 0.5) * h * 0.08 * k);
    }
  }
  const geo2 = geo.toNonIndexed();
  geo2.computeVertexNormals();
  const p2 = geo2.attributes.position;
  const n2 = geo2.attributes.normal;
  const cols = new Float32Array(p2.count * 3);
  const rock = new THREE.Color(0x56605e);
  const white = new THREE.Color(0xffffff);
  const c = new THREE.Color();
  for (let f = 0; f < p2.count; f += 3) {
    // Pro Dreieck: steil = Fels, flach oder hoch = Schnee
    const yAvg = (p2.getY(f) + p2.getY(f + 1) + p2.getY(f + 2)) / 3;
    const hRel = (yAvg + h / 2) / h;
    const steep = 1 - Math.abs(n2.getY(f));
    const snowy = hRel > 0.32 + steep * 0.35 + (r() - 0.5) * 0.15 || steep < 0.45;
    c.copy(snowy ? white : rock);
    for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (f + k) * 3);
  }
  geo2.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo2;
}

// Weiches 1D-Rauschen (für Gratlinien)
function noise1(seed) {
  const r = rng(seed);
  const tab = Array.from({ length: 512 }, () => r());
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    const a = tab[((i % 512) + 512) % 512];
    const b = tab[(((i + 1) % 512) + 512) % 512];
    return a + (b - a) * u;
  };
}

/** 2D-Wertrauschen (0..1), kachelt nicht sichtbar */
export function noise2(seed) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y) => val[perm[(perm[x & 255] + y) & 255]];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi);
    const b = h(xi + 1, yi);
    const c = h(xi, yi + 1);
    const d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/**
 * Gebirgsrelief: geripptes Mehrlagen-Rauschen mit verzerrten Koordinaten
 * (Domain Warp). Ergibt scharfe Grate, Gipfel, Sättel und Rinnen in beide
 * Richtungen – keine senkrechten "Vorhang"-Streifen. 0..~1
 */
export function alpineRelief(n, x, y) {
  const wx = x + (n(x * 0.4 + 3.1, y * 0.4 + 9.7) - 0.5) * 1.2;
  const wy = y + (n(x * 0.4 + 21.4, y * 0.4 + 1.3) - 0.5) * 1.2;
  // grobe Form: breite Massive (weiches Rauschen)
  let massif = 0;
  let amp = 0.5;
  let f = 0.45;
  for (let o = 0; o < 3; o++) { massif += amp * n(wx * f + o * 31.7, wy * f + o * 13.3); f *= 2.0; amp *= 0.5; }
  massif = clamp((massif - 0.08) / 0.55, 0, 1);
  // Grate und Rinnen: geripptes Rauschen, nur auf den Massiven
  let ridge = 0;
  amp = 0.5;
  f = 1.1;
  let weight = 1;
  for (let o = 0; o < 4; o++) {
    let v = 1 - Math.abs(n(wx * f + o * 17.3, wy * f + o * 5.1) * 2 - 1);
    v = v * v * weight;
    weight = clamp(v * 1.8, 0, 1);
    ridge += v * amp;
    f *= 2.15;
    amp *= 0.45;
  }
  const v = massif * (0.62 + 0.55 * ridge);
  return Math.pow(v, 1.25);
}

/**
 * Bergkette als Höhenfeld neben der Piste (eine Seite). aAlt = Höhe über dem
 * Fuss relativ zur Kette (0..1), der Shader legt damit Schnee und Dunst fest.
 */
function rangeGeometry(side, opt, seed) {
  const n = noise2(seed);
  const n1 = noise1(seed + 7);
  const d0 = -420;
  const d1 = LINE.end + 780;
  const stepD = opt.step;
  const nd = Math.ceil((d1 - d0) / stepD) + 1;
  const nt = 36;
  const pos = new Float32Array(nd * nt * 3);
  const alt = new Float32Array(nd * nt);
  let k = 0;
  for (let i = 0; i < nd; i++) {
    const d = d0 + i * stepD;
    const dc = clamp(d, D_MIN, D_MAX);
    const base = baseHeight(dc) - 50;
    const cx = centerX(dc);
    const massif = 0.5 + 0.5 * n1(d / opt.wave * 0.33);
    for (let j = 0; j < nt; j++) {
      const t = j / (nt - 1);
      const lat = opt.off + t * opt.depth;
      // Querschnitt: vorne aus dem Tal, Hauptkamm bei ~40 %, hinten abfallend
      const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.75);
      const rel = alpineRelief(n, d / opt.wave, lat / opt.wave);
      const hgt = (opt.h[0] * 0.45 + opt.h[1] * massif * rel * 1.55) * env;
      const x = cx + side * (LINE.half + lat + (n1(d / 90 + t * 3) - 0.5) * 40);
      pos[k] = x; pos[k + 1] = base + hgt; pos[k + 2] = -d;
      alt[i * nt + j] = clamp(hgt / opt.h[1], 0, 1);
      k += 3;
    }
  }
  const idx = [];
  for (let i = 0; i < nd - 1; i++) {
    for (let j = 0; j < nt - 1; j++) {
      const a = i * nt + j;
      const b = a + nt;
      if (side < 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlt', new THREE.BufferAttribute(alt, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.grid = { nd, nt };
  return geo;
}

/**
 * Eine lange Bergkette in Abschnitte teilen (gleiche Punkte und Normalen,
 * nur je ein Teil der Dreiecke): so zeichnet der Renderer nur, was die Kamera
 * sieht – die Kette ist sonst immer ganz im Bild (auch hinter der Kamera).
 */
function rangeChunks(geo, rowsPer = 56) {
  const { nd, nt } = geo.userData.grid;
  const idxAll = geo.index.array;
  const quadsPerRow = (nt - 1) * 6;
  const pos = geo.attributes.position;
  const out = [];
  for (let i0 = 0; i0 < nd - 1; i0 += rowsPer) {
    const i1 = Math.min(nd - 1, i0 + rowsPer);
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
    g.setIndex(new THREE.BufferAttribute(idxAll.slice(i0 * quadsPerRow, i1 * quadsPerRow), 1));
    // Hülle nur aus den Punkten dieses Abschnitts (sonst wäre sie so gross wie die ganze Kette)
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = i0; i <= i1; i++) for (let j = 0; j < nt; j++) box.expandByPoint(v.fromBufferAttribute(pos, i * nt + j));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    out.push(g);
  }
  return out;
}

/**
 * Material der Berge: Fels und Schnee pro Pixel (Schnee auf flacheren
 * Stellen, ausgefranste Grenze, Felsschichten), dazu Luftperspektive nach
 * Entfernung in der Nebelfarbe der Stimmung. foot: unten in den Hang davor
 * überblenden (Querkette am Talende).
 */
export function mountainMaterial({ rock = 0x6c7179, foot = 0, haze = null, hazeK = 0.00024, basinMist = 0 } = {}) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false });
  const uniforms = {
    uRock: { value: new THREE.Color(rock) },
    uSnow: { value: new THREE.Color(0xf2f5f9) },
    uHaze: { value: (haze || HAZE).clone() },
    uHazeK: { value: hazeK },
    uBasinMist: { value: basinMist },
    uFoot: { value: veilColor() },
    uFootAmt: { value: foot },
  };
  mat.customProgramCacheKey = () => 'mountain';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlt;\nvarying float vAlt;\nvarying vec3 vMW;\nvarying vec3 vMN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvAlt = aAlt;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvMN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uRock; uniform vec3 uSnow; uniform vec3 uHaze; uniform float uHazeK; uniform float uBasinMist;
        uniform vec3 uFoot; uniform float uFootAmt;
        varying float vAlt; varying vec3 vMW; varying vec3 vMN;
        float mhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float mnoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mhash(i), mhash(i + vec2(1.0, 0.0)), f.x), mix(mhash(i + vec2(0.0, 1.0)), mhash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float mfbm(vec2 p) {
          float v = 0.0; float a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * mnoise(p); p = p * 2.07 + vec2(5.3, 1.7); a *= 0.5; }
          return v;
        }`)
      .replace('#include <color_fragment>', `
        {
          vec3 N = normalize(vMN);
          vec2 q = vMW.xz;
          float big = mfbm(q * 0.005);
          float mid = mfbm(q * 0.028 + vec2(0.0, vMW.y * 0.03));
          float fine = mnoise(q * 0.14 + vMW.y * 0.09);
          // Schnee hält auf flacheren Stellen, oben etwas mehr; Grenze ausgefranst
          float sn = smoothstep(0.42, 0.6, N.y + (big - 0.5) * 0.28 + (mid - 0.5) * 0.36 + vAlt * 0.12);
          // auch in steilen Wänden: Schneebänder auf Felsstufen und Schnee in Rinnen
          float ledge = smoothstep(0.66, 0.88, 0.5 + 0.5 * sin(vMW.y * 0.13 + mid * 9.0 + big * 5.0)) * smoothstep(0.42, 0.68, mfbm(q * 0.045 + 3.7));
          float gully = smoothstep(0.58, 0.76, mfbm(vec2(vMW.x + vMW.z, vMW.y * 0.35) * 0.02 + big));
          sn = max(sn, max(ledge * 0.85, gully * 0.9) * smoothstep(0.08, 0.3, N.y));
          // Fels: Gesteinsschichten, Flecken, leicht warm getönt
          float strata = 0.5 + 0.5 * sin(vMW.y * 0.11 + mid * 6.0);
          vec3 rock = uRock * (0.8 + 0.2 * strata) * (0.9 + 0.2 * fine);   // ruhig: wenig Schichten/Flecken
          rock = mix(rock, rock * vec3(1.08, 1.0, 0.9), big);
          vec3 snow = uSnow * (0.92 + 0.08 * fine);
          vec3 col = mix(rock, snow, sn);
          diffuseColor.rgb = col;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Feinrelief pro Pixel: Rippen und Rinnen fangen das Licht ein
          vec2 q = vMW.xz * 0.04 + vec2(vMW.y * 0.025, -vMW.y * 0.015);
          float e = 0.3;
          float h0 = mfbm(q);
          float hx = mfbm(q + vec2(e, 0.0));
          float hz = mfbm(q + vec2(0.0, e));
          vec3 dW = vec3(h0 - hx, 0.0, h0 - hz) * 1.1;   // Feinrelief sanft (sonst wirkt es von weitem wie Rauschen)
          normal = normalize(normal + (viewMatrix * vec4(dW, 0.0)).xyz);
        }`)
      .replace('#include <tonemapping_fragment>', `
        {
          float dist = length(vMW - cameraPosition);
          // Luftperspektive: je weiter weg, desto mehr verschwindet der Berg im Dunst
          float air = 1.0 - exp(-dist * uHazeK);
          float basin = (1.0 - smoothstep(0.05, 0.56, vAlt)) * uBasinMist;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, mix(air, 1.0, basin));
          // Fuss der Querkette: nach dem Licht in den Hang davor überblenden
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uFoot, (1.0 - smoothstep(0.0, 0.22, vAlt)) * uFootAmt);
        }
        #include <tonemapping_fragment>`);
  };
  return mat;
}

/** Querkette am Talende (von links nach rechts über das Tal), als Höhenfeld */
function endRangeGeometry() {
  const n = noise2(5150);
  const n1 = noise1(5157);
  const dEnd = LINE.end + 620;
  const dc = clamp(dEnd, D_MIN, D_MAX);
  const cx = centerX(dc);
  const base = baseHeight(dc) - 60;
  const nx = 240;
  const nt = 34;
  const w = 3000;
  const depth = 650;
  const hMax = 430;
  const wave = 270;
  const pos = new Float32Array(nx * nt * 3);
  const alt = new Float32Array(nx * nt);
  let k = 0;
  for (let i = 0; i < nx; i++) {
    const x = cx - w / 2 + (i / (nx - 1)) * w;
    const massif = 0.55 + 0.45 * n1(x / wave * 0.35 + 4);
    for (let j = 0; j < nt; j++) {
      const t = j / (nt - 1);
      const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.7);
      const rel = alpineRelief(n, x / wave, (t * depth) / wave + 7);
      const hgt = (70 + hMax * massif * rel * 1.35) * env;
      pos[k] = x;
      pos[k + 1] = base + hgt;
      pos[k + 2] = -(dEnd + t * depth);
      alt[i * nt + j] = clamp(hgt / hMax, 0, 1);
      k += 3;
    }
  }
  const idx = [];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < nt - 1; j++) {
    const a = i * nt + j; const b = a + nt;
    // Reihenfolge so, dass die Normalen nach oben/zum Tal zeigen
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlt', new THREE.BufferAttribute(alt, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Farbe für Dunst und Bergfuss: bei hellem Nebel (Tag) etwas heller als der
 * Nebel, bei dunklem Nebel (Abend, Nacht) fast genau die Nebelfarbe.
 */
function veilColor() {
  const lum = 0.2126 * HAZE.r + 0.7152 * HAZE.g + 0.0722 * HAZE.b; // linear
  return HAZE.clone().lerp(new THREE.Color(0xf3f5f8), clamp(lum, 0, 1) * 0.45);
}

/**
 * Vorgelände zwischen Pistenende und Bergkette: das Gelände hört bei
 * LINE.end + 300 auf, die Kette beginnt weiter hinten. Ohne diesen
 * Schneehang sieht man dazwischen den Himmel durch.
 */
function foothillGeometry() {
  const n1 = noise1(6011);
  const d0 = LINE.end + 240;
  const d1 = LINE.end + 700;
  const nx = 64;
  const nd = 28;
  const w = 3200;
  const dc = clamp(LINE.end + 620, D_MIN, D_MAX);
  const rangeBase = baseHeight(dc) - 60;
  const pos = new Float32Array(nx * nd * 3);
  let k = 0;
  for (let j = 0; j < nd; j++) {
    const t = j / (nd - 1);
    const d = d0 + (d1 - d0) * t;
    const cx = centerX(clamp(d, D_MIN, D_MAX));
    for (let i = 0; i < nx; i++) {
      const u = (i / (nx - 1) - 0.5) * w;
      const x = cx + u;
      // vorne knapp unter dem Gelände, hinten in den Fuss der Kette hinein
      const ground = Math.abs(u) < LINE.half + 250 ? heightAt(x, clamp(d, D_MIN, LINE.end + 299)) : baseHeight(clamp(d, D_MIN, D_MAX));
      const hill = (n1(i * 0.21 + j * 0.13) - 0.5) * 18 * t + Math.abs(u) * 0.05 * t;
      pos[k] = x;
      pos[k + 1] = mix(ground - 1.5, rangeBase + 75, smooth(0.2, 1, t)) + hill;
      pos[k + 2] = -d;
      k += 3;
    }
  }
  const idx = [];
  for (let j = 0; j < nd - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i; const b = a + nx;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildMountains() {
  const group = new THREE.Group();
  {
    const mat = new THREE.MeshLambertMaterial({ color: 0xf3f5f8, side: THREE.DoubleSide });
    const foot = new THREE.Mesh(foothillGeometry(), mat);
    foot.frustumCulled = false;
    foot.receiveShadow = false;
    group.add(foot);
    // weicher Schleier am Fuss der Kette: Schnee blendet nach oben in die Berge aus
    {
      const c = document.createElement('canvas');
      c.width = 4;
      c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 128, 0, 0);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.3, 'rgba(255,255,255,0.85)');
      grad.addColorStop(0.65, 'rgba(255,255,255,0.3)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 4, 128);
      const tex = new THREE.CanvasTexture(c);
      const dc = clamp(LINE.end + 620, D_MIN, D_MAX);
      const rangeBase = baseHeight(dc) - 60;
      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(3400, 170),
        new THREE.MeshBasicMaterial({ map: tex, color: veilColor(), transparent: true, depthWrite: false, fog: false }),
      );
      veil.position.set(centerX(dc), rangeBase + 35 + 85, -(LINE.end + 750));
      veil.frustumCulled = false;
      veil.renderOrder = 1;
      group.add(veil);
    }
    // ein paar Baumgruppen auf dem Hang vor der Kette, damit er nicht leer wirkt
    const fp = foot.geometry.attributes.position;
    const tr = rng(777);
    const NX = 64;
    const geos = TREE_VARIANTS.map((v) => treeGeometry(v));
    const lists = TREE_VARIANTS.map(() => []);
    const m4 = new THREE.Matrix4();
    const qq = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pp = new THREE.Vector3();
    for (let g = 0; g < 70; g++) {
      const j = 2 + Math.floor(Math.pow(tr(), 1.2) * 18);   // eher vorne am Hang
      const i = 4 + Math.floor(tr() * (NX - 8));
      const n = 3 + Math.floor(tr() * 9);
      for (let k = 0; k < n; k++) {
        const vi = j * NX + i + Math.round((tr() - 0.5) * 2);
        const ang = tr() * Math.PI * 2;
        const dist = Math.sqrt(tr()) * 22;
        pp.set(fp.getX(vi) + Math.cos(ang) * dist, fp.getY(vi) - 0.8, fp.getZ(vi) + Math.sin(ang) * dist);
        qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr() * Math.PI * 2);
        const s0 = 1.7 + tr() * 1.1;
        sc.set(s0, s0 * (0.9 + tr() * 0.3), s0);
        const v = tr() < 0.35 ? 2 : tr() < 0.5 ? 0 : 1;
        lists[v].push(m4.compose(pp, qq, sc).clone());
      }
    }
    lists.forEach((list, v) => {
      if (!list.length) return;
      // weit weg: kein Nebel (der würde sie weiss machen), dafür leichter Dunst
      const far = treeMaterials()[TREE_VARIANTS[v].snow].mat.clone();
      far.fog = false;
      far.color = new THREE.Color(0xffffff).lerp(HAZE, 0.3);
      far.emissive = HAZE.clone().multiplyScalar(0.08);
      const inst = new THREE.InstancedMesh(geos[v], far, list.length);
      list.forEach((mm, k) => inst.setMatrixAt(k, mm));
      inst.frustumCulled = false;
      group.add(inst);
    });
  }
  {
    // Grosse Schneefläche unter allem: wo zwischen Gelände und Bergen sonst
    // der Himmel durchscheint, liegt jetzt Schnee im Dunst (Nebel färbt ihn ein)
    const mid = clamp(LINE.end / 2, D_MIN, D_MAX);
    const low = Math.min(baseHeight(clamp(LINE.end + 600, D_MIN, D_MAX)), baseHeight(mid)) - 90;
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(2400, 48).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0xeef1f5 }),
    );
    disc.position.set(centerX(mid), low, -mid);
    disc.frustumCulled = false;
    group.add(disc);
  }
  const r = rng(4242);
  // drei Ketten hintereinander, hinten höher und blasser (Luftperspektive)
  const layers = [
    { off: 260, depth: 300, h: [40, 170], wave: 120, step: 7, haze: 0.16, fog: true, rock: 0x5a5f68, hazeK: 0.0011 },
    { off: 560, depth: 420, h: [140, 380], wave: 190, step: 10, haze: 0.42, fog: false, rock: 0x60656e, hazeK: 0.0013 },
    { off: 1000, depth: 600, h: [320, 660], wave: 280, step: 14, haze: 0.66, fog: false, rock: 0x666b74, hazeK: 0.0015 },
  ];
  const len = LINE.end + 600;
  layers.forEach((L, li) => {
    // Fels/Schnee pro Pixel, Dunst nach Entfernung (siehe mountainMaterial)
    const ridgeAtmosphere = LINE.id === 'skyridge';
    const mat = mountainMaterial({
      rock: L.rock,
      hazeK: ridgeAtmosphere ? [0.00073, 0.00105, 0.00155][li] : L.hazeK,
      haze: ridgeAtmosphere ? new THREE.Color([0x97afc4, 0xa7bfd3, 0xc5d6e5][li]) : null,
      basinMist: ridgeAtmosphere ? 0.34 : 0,
    });
    for (const side of [-1, 1]) {
      for (const g of rangeChunks(rangeGeometry(side, L, 900 + li * 31 + (side > 0 ? 17 : 0)))) {
        group.add(new THREE.Mesh(g, mat));
      }
    }
    // Wolkenbänder zwischen den Ketten (weiche, breite, ausgefranste Schleier):
    // vorne tief im Tal, weiter hinten höher am Fuss der nächsten Kette
    {
      // weiche, flache Ellipse, Alpha pro Pixel gesetzt
      const fogTex = canvasTexture(256, 64, (g, w, h) => {
        const img = g.createImageData(w, h);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dx = (x / (w - 1) - 0.5) * 2;
            const dy = (y / (h - 1) - 0.5) * 2;
            const rr = Math.min(1, Math.sqrt(dx * dx + dy * dy));
            // ausgefranst: weiche Wolkenkante statt glatter Ellipse
            const n = 0.5 + 0.25 * Math.sin(x * 0.11 + Math.sin(y * 0.3) * 2) + 0.25 * Math.sin(x * 0.043 - y * 0.2 + 1.7);
            const a = Math.pow(Math.max(0, 1 - rr), 1.4) * (0.55 + 0.45 * n);
            const i = (y * w + x) * 4;
            img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
            img.data[i + 3] = Math.round(a * 200);
          }
        }
        g.putImageData(img, 0, 0);
      });
      const night = MOODS[LINE.mood].sky.moon;
      // Leistung (konstant 60 FPS): alle Nebelbänke einer Schicht in EINEM Mesh statt
      // je ein Sprite (vorher ~78 Draw-Calls). Die Flächen schauen fest zur Strecke
      // (ein Stück bergauf), nicht pro Bild zur Kamera – von der Piste aus gleich.
      const fogMat = new THREE.MeshBasicMaterial({ map: fogTex, color: HAZE.clone().lerp(new THREE.Color(0xffffff), 0.6), transparent: true, opacity: night ? 0.14 : [0.32, 0.42, 0.5][li], depthWrite: false, fog: false, side: THREE.DoubleSide });
      const count = [30, 26, 22][li];
      const quads = [];
      const q = new THREE.Quaternion();
      const m4 = new THREE.Matrix4();
      const UPV = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const d = -300 + r() * (len + 400);
        const out = LINE.half + L.off - 40 + r() * (L.depth * 0.5);
        const x = centerX(clamp(d, D_MIN, D_MAX)) + side * out;
        const dd = clamp(d, D_MIN, D_MAX);
        const ground = li === 0 ? heightAt(x, dd) : baseHeight(dd) - 60;
        const y = ground + [18, 60, 140][li] + r() * [20, 50, 90][li];
        const w = [300, 520, 800][li] * (0.7 + r() * 0.6);
        const h = w * (0.14 + r() * 0.08);
        // zur Strecke 200 m bergauf drehen (dort ist die Kamera meistens)
        const tx = centerX(clamp(d - 200, D_MIN, D_MAX)) - x;
        const tz = 200;
        q.setFromAxisAngle(UPV, Math.atan2(tx, tz));
        const g = new THREE.PlaneGeometry(1, 1);
        g.applyMatrix4(m4.compose(new THREE.Vector3(x, y, -d), q, new THREE.Vector3(w, h, 1)));
        quads.push(g);
      }
      const fog = new THREE.Mesh(mergeGeometries(quads), fogMat);
      fog.renderOrder = -1;
      fog.userData.noAO = true;
      group.add(fog);
    }
  });
  // Abschluss hinten im Tal: eine Querkette (gedreht), damit das Tal zu ist
  {
    const mat = mountainMaterial({ rock: 0x60656e, foot: 0.9, hazeK: 0.0014 });
    const end = new THREE.Mesh(endRangeGeometry(), mat);
    end.frustumCulled = false;
    group.add(end);
  }
  // Berge sind weit weg: Umgebungsverdeckung ergibt dort nur schwarze Flecken
  group.traverse((o) => { o.userData.noAO = true; });
  return group;
}

// Flutlichtmasten entlang der Piste (Abend/Nacht): schlanker Mast, Querträger
// mit zwei Strahlern, die schräg auf die Piste zeigen. Das Licht selbst sind
// weiche Kegel auf dem Schnee (siehe addLampPools), keine schwebenden Kugeln.
function buildLamps(mats, lift) {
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
    if (lift && lift.near(x, d, 2)) continue;
    if (village && village.occupied(x, d, 1)) continue;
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
  let trees = null;
  let lift = null;
  let hall = null;
  let city = null;
  let town = null;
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
    if (!LINE.city) root.add(buildMountains());

    for (const f of LINE.features) {
      let built;
      if (f.type === 'bank') continue;   // nur Gelände (featureHeight)
      if (f.type === 'kicker') built = buildKicker(f, mats);
      else if (f.type === 'deck') built = buildDeck(f, mats);
      else if (f.type === 'box') built = buildBox(f, mats);
      else if (f.type === 'rail' || f.type === 'tube') built = buildRail(f, mats);
      else if (f.type === 'stairs') built = buildStairsSet(f);
      else if (f.type === 'ball') built = buildBall(f);
      else continue;
      root.add(built.group);
      colliders.push(...built.colliders);
      if (built.rails) rails.push(...built.rails);
      // Treppen-Rail: Holztreppe neben dem Handlauf (man kann sie auch hinunterfahren)
      if (f.stairs) {
        const st = buildStairs(f, mats);
        root.add(st);
        colliders.push(st);
      }
    }


    lift = buildLift({ heightAt, centerX, halfAt, LINE, mats });
    root.add(lift.group);
    park.lift = lift;

    village = buildVillage({ heightAt, centerX, halfAt, LINE, lift });
    root.add(village.group);
    // Skihalle um die Piste (LINE.hall)
    hall = LINE.hall ? buildHall({ heightAt, baseHeight, centerX, halfAt, LINE }) : null;
    if (hall) root.add(hall.group);
    // City Air: Stadt, Gerüst, Flutlicht, Tribünen (LINE.city)
    city = LINE.city ? buildCity({ heightAt, baseHeight, centerX, halfAt, LINE }) : null;
    if (city) root.add(city.group);
    // Old Town: Häuser, Brücke, Wallride-Wand, Lichter, Videowand (LINE.town)
    town = LINE.town ? buildTown({ heightAt, baseHeight, centerX, halfAt, LINE }) : null;
    if (town) root.add(town.group);
    // Zielbereich: Bogen, Ziellinie, Netze, Fahnen, Anzeigetafel
    // Map mit eigenem Gelände: eigene Umgebung (Fels, Steine, Bäume …)
    const decorFn = (LINE.terrain && LINE.terrain.decor) || LINE.decorFn;
    if (decorFn) {
      const dg = decorFn({ mats, rampGeometry, FEATURE_SNOW, baseHeight, heightAt, centerX, LINE, treeGeometry, treeMaterials, TREE_VARIANTS, mergeGeometries });
      root.add(dg);
      if (dg.userData.colliders) colliders.push(...dg.userData.colliders);   // feste Teile der Map (z. B. Kugel)
    }
    // Bodenabfrage schnell: senkrechte Strahlen nur gegen die Dreiecke darunter (js/fastray.js)
    for (const c of colliders) accelerateCollider(c);
    if (!LINE.bareFinish) root.add(buildFinishArena({ LINE, heightAt, centerX, halfAt }));   // Powder: kein Zielbogen

    // Bäume am Pistenrand nur für Maps ohne eigenes Gelände (Timberline, Glasshouse …)
    if (!LINE.city && !LINE.terrain && !LINE.town) {
      trees = buildTrees(mats, 3200, lift);
      root.add(trees);
    }
    if (!LINE.city && !LINE.terrain) root.add(buildRocks(lift));
    if (!LINE.city && !LINE.terrain) root.add(buildPoles(lift));   // eigenes Gelände: keine Pistenstangen
    if (LINE.laneSigns) root.add(buildLaneSigns(LINE.laneSigns));
    lampSpots = [];
    if (MOODS[LINE.mood].lamps && !city) root.add(buildLamps(mats, lift));
    // City Air: Lichtkegel der Flutlichtmasten auf der Rampe
    if (city) lampSpots = city.spots;
    lampUniforms.lampOn.value = MOODS[LINE.mood].lamps ? 1 : 0;
    lampLight.intensity = 0;
    if (MOODS[LINE.mood].lamps) root.add(lampLight);

    // Leistung (konstant 60 FPS): Gelände, Berge, Features, Deko, Ziel und Masten
    // bewegen sich nie – Lage einmal rechnen, dann überspringt Three.js diese
    // Äste beim Aktualisieren pro Bild (vorher ~600 Objekte jedes Bild).
    // Lift, Dorf und das Licht über der Kamera bleiben beweglich.
    const moving = new Set([lift.group, village && village.group, lampLight, city && city.group, town && town.group]);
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
    if (!trees) return;   // noch nicht gebaut (defer): beim Bauen gesetzt
    trees.userData.setLimit(Math.min(Math.round(q.trees * (LINE.sides === 'forest' ? 9 : 3.5) * (LINE.treeScale || 1)), trees.userData.max));
  }

  function update(dt, elapsed, camPos) {
    if (!root) return;
    if (trees && trees.userData.lod) trees.userData.lod(camPos);
    lift.update(dt);
    if (village) village.update(dt);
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
  const collide = (pos, vel) => Math.max(village ? village.collide(pos, vel) : 0, hall ? hall.collide(pos, vel) : 0, city ? city.collide(pos, vel) : 0, town ? town.collide(pos, vel) : 0);
  // root als echter Getter (Object.assign würde nur den Wert beim Bauen kopieren)
  Object.defineProperty(park, 'root', { get: () => root, enumerable: true });
  Object.assign(park, { heightAt, baseHeight, centerX, centerSlope, halfAt, colliders, rails, update, setQuality, load, collide });
  return park;
}
