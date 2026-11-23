// ==========================================================================
// Powder Face (Plan des Besitzers, Nov 2026)
//
// Offene, sehr breite Flanke im Tiefschnee: keine Piste, keine feste Line,
// überall Möglichkeiten. Eigenes Gelände (nicht das Pistenband von park.js):
//   – Abschnitte mit eigener Steilheit (steil, Bank, wieder steil, Auslauf)
//   – Rinnen und Rippen in Falllinie, Wellen, Buckel
//   – Klippen als echte Abbrüche: Kante, dahinter steil weiter, unten flacher.
//     Jede Klippe anders (hoch & schmal, breit & tief, gebogen, schräg, gestuft)
//   – kleine natürliche Kicker (Windkanten, verschneite Steine)
//   – Felsen und Steine im Hang (man fährt darüber), Fels an den Rändern
//   – einzelne Bäume und kleine Gruppen
// Bewölkt mit Schneefall, eigener Pulverschnee, unten riesiger Auslauf ohne
// Zielbogen.
// ==========================================================================
import * as THREE from 'three';
import { pillow } from './parts.js';

// ---- Stimmung: bewölkt, Schneefall -----------------------------------------
export const snowfall = {
  label: 'Snowfall',
  sky: { top: 0x7d8896, mid: 0xa7b0bb, horizon: 0xcdd3da, bottom: 0xe3e6ea, glow: 0xe6e9ee, stars: 0, moon: 0, clouds: 1 },
  // flaches, aber gerichtetes Licht: Relief (Kanten, Rinnen) bleibt lesbar
  sun: { dir: [-30, 45, 25], color: 0xeef1f6, intensity: 1.6 },
  hemi: { sky: 0xd2dae4, ground: 0xb5bdc8, intensity: 1.0 },
  fog: { color: 0xc9cfd6, near: 40, far: 330 },
  exposure: 1.0,
  lamps: false,
  snow: 2,
  ui: { a: '#8FA6C2', b: '#3E4C60', c: '#E2E8F0', ink: '#1A2230' },
};

// ---- Hilfen ----------------------------------------------------------------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function valueNoise(seed) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = r() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y) => val[perm[(perm[x & 255] + y) & 255]];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// ---- Plan der Map ----------------------------------------------------------
const HALF = 120;          // Fahrbereich ±120 m
const FINISH = 900;

// Steilheit je Abschnitt [d, Gefälle m/m]: wie am Berg nie lange gleich
const SLOPES = [[0, 0.38], [90, 0.5], [150, 0.36], [200, 0.55], [260, 0.27], [330, 0.33], [380, 0.24],
  [440, 0.42], [500, 0.56], [580, 0.38], [640, 0.47], [700, 0.3], [770, 0.22], [840, 0.1]];

// Klippen [d, von u, bis u, Höhe, Form]. Jede anders:
//   curve: Kante gebogen (m), tilt: schräg zum Hang, a: Anteil senkrecht,
//   rock: false = Schneewechte, a: 0 = Steilstufe ohne Kante (Gelände bricht ab)
const CLIFFS = [
  // Steilstufen: der Hang bricht über eine Breite ab (keine Kante, steil)
  [180, -120, -10, 7, { a: 0, land: 26, rock: false }],
  [470, 0, 120, 8, { a: 0, land: 30, rock: false }],
  [690, -120, 30, 5, { a: 0, land: 22, rock: false }],
  // oben
  [48, 40, 110, 1.5, { rock: false, curve: 6, a: 0.85 }],       // lange Windkante
  [62, -104, -60, 2.2, { curve: -4 }],
  [96, 18, 26, 6.5, { curve: 1, a: 0.8 }],                      // Felsturm: hoch und schmal
  [118, -40, -22, 3.8, { tilt: 0.25 }],
  [138, -14, 6, 3, { curve: 5 }],
  [152, 58, 96, 2.4, { tilt: 0.35 }],                           // schräges Band
  [166, 100, 114, 4.5, {}],
  // Highlight 1: Felswand mit Türmen
  [228, -62, -30, 11, { curve: 4, a: 0.78 }],                   // grosse Klippe
  [236, -24, -12, 6, { a: 0.8 }],
  [244, -6, 2, 4, { a: 0.8 }],
  [214, 40, 47, 8, { curve: 0.5, a: 0.8 }],                     // zweiter Turm rechts
  [222, 64, 90, 3.5, { curve: -3 }],
  // Mitte (flacher, mit Rinnen)
  [300, -100, -70, 3.2, { tilt: -0.2 }],
  [336, 8, 92, 2.4, { curve: -9, a: 0.8 }],                     // breites Band, zur Mitte hin gebogen
  [352, -50, -30, 5, { a: 0.75 }],
  [398, 50, 76, 7, { tilt: -0.2, a: 0.75 }],
  [420, -76, -56, 2.8, {}],                                     // gestuft: erste Stufe …
  [433, -74, -58, 3.4, {}],                                     // … zweite Stufe
  [446, -72, -60, 3, {}],                                       // … dritte Stufe
  [410, -10, 4, 2.2, { rock: false, curve: 3 }],
  // Highlight 2: die grösste, daneben ein Felsband mit Lücken
  [548, -8, 20, 13, { curve: 5, a: 0.75 }],
  [556, -64, -48, 6, { a: 0.8 }],
  [560, -40, -22, 3.6, {}],
  [540, 34, 50, 4.5, { tilt: 0.2 }],
  [536, 74, 108, 2.8, { curve: 4 }],
  // unten
  [612, -110, -80, 3.5, {}],
  [628, -44, -18, 4.5, { tilt: -0.4 }],
  [646, 60, 96, 6, { curve: 4, a: 0.75 }],
  [668, 4, 11, 6, { a: 0.85 }],                                 // Felsnadel
  [706, -98, -62, 2.6, {}],
  [724, 60, 102, 1.8, { rock: false, curve: 5 }],               // Wechte
  [742, -30, -6, 3, { curve: 3 }],
];

// Rinnen (-) und Rippen (+) in Falllinie: [u, von d, bis d, Breite, Tiefe, Schlängeln]
const GULLIES = [
  [-88, 20, 360, 18, 7, 8],
  [96, 240, 580, 16, 6, 6],
  [34, 420, 720, 20, 8, 9],
  [-24, 60, 200, 12, 4, 5],
  [-60, 720, 880, 22, 3, 5],
];
const RIDGES = [
  [-2, 250, 420, 16, 5, 5],
  [-84, 560, 720, 14, 4.5, 6],
  [66, 30, 170, 13, 4, 4],
  [104, 620, 760, 12, 3.5, 3],
];

// Natürliche Kicker (Windkanten, verschneite Steine) [d, u, Breite, Höhe]
const HITS = [
  [40, 30, 5, 1.1], [75, -20, 7, 1.4], [118, 80, 5, 1.2], [180, -2, 8, 1.6],
  [188, 92, 4, 1.0], [270, -46, 6, 1.5], [300, 44, 5, 1.2], [356, -30, 9, 1.8],
  [372, 104, 5, 1.1], [470, -100, 6, 1.3], [480, 24, 5, 1.6], [600, 52, 7, 1.4],
  [612, -100, 5, 1.0], [650, -70, 6, 1.7], [690, 86, 5, 1.2], [760, 10, 8, 1.5], [778, -60, 5, 1.1],
];

// Grössere Felsen im Hang (man fährt darüber oder daneben) [d, u, Radius, Höhe]
const OUTCROPS = [
  [50, -60, 3.5, 1.6], [110, 50, 2.5, 1.2], [170, -78, 4, 2.0], [260, 20, 3, 1.4],
  [290, -100, 4.5, 2.2], [318, 72, 2.8, 1.3], [380, -12, 3.2, 1.5], [460, 86, 3.6, 1.8],
  [505, -36, 2.6, 1.2], [585, 30, 3, 1.4], [620, 100, 4, 2.0], [660, -100, 3.4, 1.6],
  [745, 40, 3, 1.3], [790, -96, 4, 1.8],
];

// ---- Formen ----------------------------------------------------------------
function makeCliff([d, u0, u1, H, o = {}], r) {
  const a = o.a ?? (H >= 4 ? 0.75 : 0.7);
  return {
    d, u0, u1, H, a,
    mid: (u0 + u1) / 2, hw: Math.max(2, (u1 - u0) / 2),
    land: o.land ?? Math.max(3.5, H * 1.4),     // steile Landung (Rest der Höhe)
    rejoin: o.rejoin ?? 45 + H * 8,             // weiter unten flacher, bis es wieder anschliesst
    wide: o.wide ?? 14 + H * 2.5,               // auch neben der Klippe fällt der Hang ab (keine Mulde)
    side: 1.5,                                  // Übergang Felskante → steile Rampe daneben
    lip: o.lip ?? (a > 0 ? Math.min(0.8, 0.12 + H * 0.06) : 0),
    curve: o.curve ?? 0,
    tilt: o.tilt ?? 0,
    jag: o.jag ?? (a > 0 ? 0.3 + Math.min(H, 8) * 0.1 : 1.5),
    ph: r() * 10,
    rock: o.rock ?? true,
  };
}
const edgeD = (k, u) => {
  const q = clamp((u - k.mid) / k.hw, -1.4, 1.4);
  return k.d + k.tilt * (clamp(u, k.u0 - k.wide, k.u1 + k.wide) - k.mid) + k.curve * q * q
    + Math.sin(u * 0.7 + k.ph) * k.jag * 0.6 + Math.sin(u * 2.1 + k.ph * 2) * k.jag * 0.35;
};
// Kern = Felskante (senkrecht), daneben über "wide" eine immer flachere Rampe
const cliffLat = (k, u) => smooth(k.u0 - k.side, k.u0 + 1, u) * (1 - smooth(k.u1 - 1, k.u1 + k.side, u));
function cliffHeight(k, u, d) {
  const out = u < k.u0 ? k.u0 - u : u > k.u1 ? u - k.u1 : 0;   // Abstand neben der Kante
  if (out >= k.wide) return 0;
  const t = d - edgeD(k, u);
  if (t < -10) return 0;
  const latD = 1 - smooth(k.wide * 0.35, k.wide, out);          // wie viel der Höhe hier abfällt
  const hard = cliffLat(k, u);                                    // 1 = Felskante
  const lip = k.lip * hard * smooth(-10, -0.6, t) * (1 - smooth(-0.2, 0.35, t));
  if (t < 0) return lip;
  const rampL = k.land + out * 1.6 + 2;                           // neben der Kante: steile Rampe
  const vert = k.a * k.H * (hard * smooth(0, 0.45, t) + (1 - hard) * smooth(0, rampL, t));
  const land = (1 - k.a) * k.H * smooth(0, k.land + out * 0.8, t);
  const back = k.H * smooth(k.land * 0.7 + out * 0.5, k.land * 0.7 + out * 0.5 + k.rejoin, t);
  return lip + latD * (back - vert - land);
}
const cliffReach = (k) => {
  const sp = Math.abs(k.curve) * 2 + Math.abs(k.tilt) * (k.hw + k.wide) * 2 + 3;
  return [k.d - 12 - sp, k.d + sp + k.land * 0.7 + k.wide * 0.5 + k.rejoin + 2];
};

function hitHeight(k, u, d) {
  const q = Math.abs(u - k.u) / k.w;
  if (q >= 1) return 0;
  const t = d - k.d;
  if (t < -k.len || t > k.fall) return 0;
  const lat = 1 - smooth(0.35, 1, q);
  if (t <= 0) {
    const s = 1 + t / k.len;
    return lat * k.H * Math.pow(s, 1.8);
  }
  return lat * k.H * (1 - smooth(0, k.fall, t));
}

function rockHeight(k, u, d) {
  const q = Math.hypot((u - k.u) / k.rx, (d - k.d) / k.rz);
  if (q >= 1) return 0;
  return k.h * Math.pow(1 - q * q, 0.6);
}

function bandHeight([u, d0, d1, w, depth, wav], uu, d, sign) {
  const win = smooth(d0 - 25, d0 + 15, d) * (1 - smooth(d1 - 15, d1 + 25, d));
  if (win <= 0) return 0;
  const uc = u + wav * Math.sin(d / 47 + u) + wav * 0.5 * Math.sin(d / 19 + u * 2);
  const x = Math.abs(uu - uc) / w;
  if (x >= 1) return 0;
  return sign * depth * win * (Math.cos(x * Math.PI) + 1) / 2;
}

// ---- Gelände ---------------------------------------------------------------
const BUCKET = 10;
function bucketize(items, reach) {
  const out = new Map();
  items.forEach((k, i) => {
    const [a, b] = reach(k);
    for (let n = Math.floor(a / BUCKET); n <= Math.floor(b / BUCKET); n++) {
      if (!out.has(n)) out.set(n, []);
      out.get(n).push(i);
    }
  });
  return out;
}

function powderTerrain() {
  const r = rng(11);
  const cliffs = CLIFFS.map((c) => makeCliff(c, r));
  const busy = (d, u, pad = 6) => cliffs.some((k) => {
    if (k.a === 0) return false;   // Steilstufen: dort darf es weitere Features haben
    const [a, b] = [k.d - 14, k.d + k.land + 14];
    return d > a && d < b && u > k.u0 - 3 - pad && u < k.u1 + 3 + pad;
  });
  // ein paar kleine Abschwünge zusätzlich, jeder anders
  for (let n = 0, tries = 0; n < 30 && tries < 1200; tries++) {
    const d = 30 + r() * 740, w = 3 + r() * r() * 30, u = (r() * 2 - 1) * (HALF - 10), H = 0.9 + r() * r() * 3.2;
    if (busy(d, u, w / 2 + 8)) continue;
    cliffs.push(makeCliff([d, u - w / 2, u + w / 2, H, { rock: r() < 0.6, curve: (r() - 0.5) * 8, tilt: (r() - 0.5) * 0.5 }], r));
    n++;
  }
  const hits = HITS.filter(([d, u]) => !busy(d, u, 3)).map(([d, u, w, H]) => ({ d, u, w, H, len: 4 + H * 3, fall: 2.5 + H * 2.2 }));
  const rocks = OUTCROPS.filter(([d, u]) => !busy(d, u, 4)).map(([d, u, rr, h]) => ({ d, u, rx: rr, rz: rr * (0.8 + r() * 0.5), h, big: true }));
  // Steine überall verstreut (klein, halb im Schnee)
  for (let n = 0, tries = 0; n < 120 && tries < 2000; tries++) {
    const d = 20 + r() * 790, u = (r() * 2 - 1) * (HALF - 4);
    if (busy(d, u, 2) || hits.some((k) => Math.abs(d - k.d) < k.len + 4 && Math.abs(u - k.u) < k.w + 2)) continue;
    const rr = 0.5 + r() * r() * 1.6;
    rocks.push({ d, u, rx: rr, rz: rr * (0.7 + r() * 0.6), h: rr * (0.35 + r() * 0.3) });
    n++;
  }
  const cB = bucketize(cliffs, cliffReach);
  const hB = bucketize(hits, (k) => [k.d - k.len, k.d + k.fall]);
  const rB = bucketize(rocks, (k) => [k.d - k.rz, k.d + k.rz]);
  const n1 = valueNoise(71), n2 = valueNoise(72), n3 = valueNoise(73), n4 = valueNoise(74);

  const T = {
    half: HALF,
    segX: 300,           // feines Raster quer (breiter Hang)
    rockFaces: true,     // steile Flächen im Gelände zeigen Fels
    noPoles: true,
    cliffs, hits, rocks,
    slope(d) {
      if (d <= SLOPES[0][0]) return SLOPES[0][1];
      for (let i = 1; i < SLOPES.length; i++) {
        if (d <= SLOPES[i][0]) return SLOPES[i - 1][1] + (SLOPES[i][1] - SLOPES[i - 1][1]) * smooth(SLOPES[i - 1][0], SLOPES[i][0], d);
      }
      return SLOPES[SLOPES.length - 1][1];
    },
    /** Höhe relativ zum Grundhang */
    height(u, d) {
      const a = Math.abs(u);
      let h = 0;
      // Relief: Stärke wechselt (glatte Hänge, buckelige Zonen)
      const on = smooth(8, 45, d) * (1 - 0.8 * smooth(FINISH - 70, FINISH, d));
      if (on > 0) {
        const rough = 0.35 + 1.1 * smooth(-0.2, 0.5, n4(u / 110, d / 150));
        const macro = n1(u / 170 + 9, d / 230) * 10 + n2(u / 75, d / 95) * 4.5;   // grosse Geländeformen
        const lean = u * 0.1 * n3(7.3, d / 170);                         // Hang neigt sich mal nach links, mal nach rechts
        const big = n1(u / 40, d / 55) * 2.2;
        const roll = n2(u / 140, d / 38) * 1.6;                          // Wellen quer zum Hang
        const bump = (n3(u / 10, d / 9) * 0.6 + n1(u / 4.5 + 40, d / 4.5) * 0.15) * rough;
        h += on * (macro + lean + big + roll * (0.5 + 0.5 * rough) + bump);
      }
      for (const g of GULLIES) h += bandHeight(g, u, d, -1);
      for (const g of RIDGES) h += bandHeight(g, u, d, 1);
      const b = Math.floor(d / BUCKET);
      const cl = cB.get(b);
      if (cl) for (const i of cl) h += cliffHeight(cliffs[i], u, d);
      const hl = hB.get(b);
      if (hl) for (const i of hl) h += hitHeight(hits[i], u, d);
      const rl = rB.get(b);
      if (rl) for (const i of rl) h += rockHeight(rocks[i], u, d);
      // Ränder: steigt zu felsigen Graten an
      const e = a - HALF;
      if (e > -25) {
        const k = smooth(-25, 40, e);
        h += k * Math.max(0, e) * 0.5 + smooth(10, 130, e) * 45 + k * n1(u / 28 + 50, d / 36) * 7;
      }
      return h;
    },
    decor: (ctx) => buildDecor(T, ctx),
    snowMaterial: powderSnow,
  };
  return T;
}

// ---- Fels, Steine, Bäume ---------------------------------------------------
function buildDecor(T, { heightAt, centerX, LINE, treeGeometry, treeMaterials, TREE_VARIANTS, mergeGeometries }) {
  const group = new THREE.Group();
  const r = rng(905);
  const geos = [];
  // Fels: unregelmässig verbeulte Blöcke, oben verschneit (Farbe je Fläche)
  const nR = valueNoise(906);
  const cRock = new THREE.Color(), cSnow = new THREE.Color(0xf3f5f8);
  const rock = (x, y, z, sx, sy, sz, tilt = 0.3) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const P = g.attributes.position;
    const seed = r() * 50;
    for (let i = 0; i < P.count; i++) {
      const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
      const k = 1 + 0.32 * nR(px * 1.3 + seed, pz * 1.3 + py * 0.7) + 0.12 * nR(px * 3 + seed, py * 3 - pz);
      P.setXYZ(i, px * k, Math.max(py * k, -0.6), pz * k);   // unten flacher (liegt im Schnee)
    }
    g.scale(sx, sy, sz);
    g.rotateX((r() - 0.5) * tilt);
    g.rotateZ((r() - 0.5) * tilt);
    g.rotateY(r() * Math.PI);
    g.translate(x, y, z);
    g.computeVertexNormals();
    const N = g.attributes.normal;
    const col = new Float32Array(P.count * 3);
    const base = 0.055 + r() * 0.035;   // linear: dunkler Fels
    for (let i = 0; i < P.count; i += 3) {
      // Flächennormale (nicht indiziert: 3 Ecken je Fläche)
      const ny = (N.getY(i) + N.getY(i + 1) + N.getY(i + 2)) / 3;
      const v = base + (r() - 0.5) * 0.05;
      cRock.setRGB(v, v * 1.03, v * 1.08);
      if (ny > 0.62) cRock.lerp(cSnow, smooth(0.62, 0.8, ny));
      for (let j = 0; j < 3; j++) col.set([cRock.r, cRock.g, cRock.b], (i + j) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  };
  const X = (u, d) => centerX(d) + u;
  // Felswände: grosse und kleine Blöcke, überlappend, verschieden tief und hoch
  for (const k of T.cliffs) {
    if (!k.rock) continue;
    for (let u = k.u0 - k.side * 0.2; u <= k.u1 + k.side * 0.2;) {
      const w = 0.8 + r() * r() * (k.H > 5 ? 4.5 : 2.2);
      if (cliffLat(k, u) > 0.6) {
        const e = edgeD(k, u);
        const x = X(u, e);
        const yTop = heightAt(x, e - 0.4);
        const yBot = heightAt(x, e + 0.8);
        const hh = yTop - yBot;
        if (hh > 0.5) {
          const f = 0.55 + r() * 0.5;                       // nicht jeder Block reicht bis oben
          const sy = hh * f * 0.55;
          rock(x, yBot + sy * 0.9 - 0.2, -(e + 0.2 + r() * 0.9), w, sy, 0.9 + r() * 1.1, 0.4);
          if (hh > 3 && r() < 0.6) rock(x + (r() - 0.5) * w, yBot + r() * 0.4, -(e + 0.9 + r() * 1.2), w * (0.5 + r() * 0.4), hh * (0.15 + r() * 0.15), 0.8 + r() * 0.6, 0.8);
        }
      }
      u += w * (0.5 + r() * 0.5);
    }
  }
  // Felsen und Steine im Hang: der Fels schaut aus dem Schneebuckel
  for (const k of T.rocks) {
    const x = X(k.u, k.d);
    const y = heightAt(x, k.d) - k.h;
    rock(x, y + k.h * 0.15, -k.d, k.rx * (0.85 + r() * 0.2), k.h * (1.0 + r() * 0.15), k.rz * (0.85 + r() * 0.2), 0.5);
    if (k.big) for (let i = 0; i < 2; i++) {
      const a = r() * 6.28;
      const xx = x + Math.cos(a) * k.rx * 0.6, dd = k.d + Math.sin(a) * k.rz * 0.6;
      rock(xx, heightAt(xx, dd) - k.h * 0.45, -dd, k.rx * 0.45, k.h * 0.6, k.rz * 0.45, 0.8);
    }
  }
  // Fels an den Rändern (ausserhalb des Fahrbereichs)
  for (let i = 0; i < 170; i++) {
    const d = -40 + r() * (LINE.finish + 60);
    const u = (r() < 0.5 ? -1 : 1) * (T.half + 2 + r() * 60);
    const sz = 1 + r() * 3.5;
    const x = X(u, d);
    rock(x, heightAt(x, d) - sz * 0.35, -d, sz * (0.9 + r() * 0.6), sz * (0.45 + r() * 0.45), sz * (0.8 + r() * 0.5), 0.9);
  }
  if (geos.length) {
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, flatShading: true }));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  // Bäume: einzeln und in kleinen Gruppen, nie an Kanten, in Landungen oder auf Kickern
  const blocked = (u, d) => T.cliffs.some((k) => u > k.u0 - k.side - 3 && u < k.u1 + k.side + 3 && d > k.d - 12 && d < k.d + k.land + 12 + k.H * 3)
    || T.hits.some((k) => Math.abs(u - k.u) < k.w + 3 && d > k.d - k.len - 4 && d < k.d + k.fall + 10)
    || T.rocks.some((k) => Math.hypot(u - k.u, d - k.d) < k.rx + 2)
    || LINE.features.some((f) => f.type === 'pillow' && Math.hypot(u - f.x, d - f.d) < f.r + 4);
  const per = TREE_VARIANTS.map(() => []);
  const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let g = 0; g < 80; g++) {
    const d0 = 25 + r() * (LINE.finish - 30);
    const u0 = (r() * 2 - 1) * (T.half + 15);
    const n = r() < 0.4 ? 1 : 2 + Math.floor(r() * r() * 7);
    for (let i = 0; i < n; i++) {
      const u = u0 + (r() - 0.5) * (4 + n * 2), d = d0 + (r() - 0.5) * (4 + n * 2);
      if (blocked(u, d)) continue;
      const sc = 0.6 + r() * 0.9;
      const x = X(u, d);
      mm.compose(new THREE.Vector3(x, heightAt(x, d) - 0.25, -d), q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(sc, sc * (0.8 + r() * 0.5), sc));
      per[Math.floor(r() * per.length)].push(mm.clone());
    }
  }
  const tint = new THREE.Color();
  per.forEach((list, vi) => {
    if (!list.length) return;
    const tm = treeMaterials()[TREE_VARIANTS[vi].snow];
    const mesh = new THREE.InstancedMesh(treeGeometry(TREE_VARIANTS[vi]), tm.mat, list.length);
    mesh.customDepthMaterial = tm.depth;
    list.forEach((m4, i) => {
      mesh.setMatrixAt(i, m4);
      tint.setRGB(0.95 + r() * 0.1, 1, 0.92 + r() * 0.12).multiplyScalar(0.86 + r() * 0.24);
      mesh.setColorAt(i, tint);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  return group;
}

// ---- Pulverschnee ----------------------------------------------------------
// Unberührter Tiefschnee statt Piste: matt und weich, vom Wind leicht gewellt
// (Wellen nur stellenweise), in Mulden und im Schatten kühl bläulich, feines
// Glitzern auch ohne Sonne. Keine Rillen.
function powderSnow(bump) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.9, metalness: 0, vertexColors: true, bumpMap: bump, bumpScale: 0.55,
  });
  mat.customProgramCacheKey = () => 'snow-powder';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPW;
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // grosse, weiche Helligkeitsflecken (frisch verwehter Schnee)
          float m = pNoise(vPW.xz * 0.045) * 0.6 + pNoise(vPW.xz * 0.21) * 0.4;
          diffuseColor.rgb *= 0.965 + 0.05 * m;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Windwellen: weiche, leicht geschwungene Rippen (~1.4 m), nur in Zonen
          vec2 p = vPW.xz;
          vec2 dir = normalize(vec2(0.82, 0.57) + (vec2(pNoise(p * 0.02), pNoise(p * 0.02 + 5.0)) - 0.5) * 0.9);
          float warp = pNoise(p * 0.03) * 6.0 + pNoise(p * 0.11) * 1.2;
          float ph = (dot(p, dir) / (1.1 + pNoise(p * 0.05) * 1.2) + warp) * 6.2832;
          float zone = smoothstep(0.55, 0.85, pNoise(p * 0.018 + 7.0));
          float fade = 1.0 - smoothstep(0.8, 2.6, fwidth(ph));
          float s = sin(ph) + 0.35 * sin(ph * 2.0 + 1.3);
          vec3 t = normalize((viewMatrix * vec4(dir.x, 0.0, -dir.y, 0.0)).xyz);
          normal = normalize(normal - t * s * 0.09 * zone * fade);
          // weiche Pulver-Buckel (Fussstapfen-gross), überall ganz leicht
          float bx = pNoise(p * 1.7 + 3.0) - pNoise(p * 1.7 + vec2(3.3, 3.0));
          float bz = pNoise(p * 1.7 + 3.0) - pNoise(p * 1.7 + vec2(3.0, 3.3));
          float bf = 1.0 - smoothstep(0.3, 1.0, fwidth(p.x * 1.7));
          vec3 tx = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          vec3 tz = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
          normal = normalize(normal + (tx * bx + tz * bz) * 0.35 * bf);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          // Schatten und Mulden kühl bläulich (Streulicht vom Himmel)
          float lum = dot(outgoingLight, vec3(0.333));
          float shade = 1.0 - smoothstep(0.55, 0.95, lum);
          outgoingLight *= mix(vec3(1.0), vec3(0.9, 0.95, 1.07), shade * 0.8);
          // Glitzern: einzelne Kristalle blitzen je nach Blickwinkel auf
          vec2 gp = vPW.xz * 22.0;
          vec2 gc = floor(gp);
          float gh = pHash(gc + 9.1);
          float tw = pHash(gc + floor(cameraPosition.xz * 1.3) * 0.37);
          float fw = max(fwidth(gp.x), fwidth(gp.y));
          float near = 1.0 - smoothstep(0.4, 1.0, fw);
          float dotM = 1.0 - smoothstep(0.18, 0.32, length(fract(gp) - 0.5));
          outgoingLight += vec3(0.55) * step(0.993, gh) * step(0.55, tw) * dotM * near;
        }
        #include <opaque_fragment>`);
  };
  return mat;
}

// ---- Map -------------------------------------------------------------------
export const powder = {
  id: 'powder',
  noStretch: true,
  num: '01',
  name: 'Powder Face',
  corduroy: false,
  mood: 'snowfall',
  style: 'Freeride',
  level: 'Medium',
  alt: 2300,
  desc: 'A huge open face in fresh powder: no line, pick your own way over cliffs, drops, rocks and natural hits down to the run-out.',
  width: HALF * 2,
  slope: 0.36,
  curve: [],
  bareFinish: true,      // kein Zielbogen
  liftGap: 45,           // Lift neben dem Hang, hinter dem Grat
  finish: FINISH,
  end: 980,
  terrain: powderTerrain,
  features: [
    // Pillow-Felder (runde Schneehügel)
    pillow('p1', 150, -12, 4, 1.4), pillow('p2', 161, -4, 3.5, 1.2), pillow('p3', 170, -14, 4.5, 1.6),
    pillow('p5', 300, 14, 5, 1.8), pillow('p6', 313, 22, 4, 1.5), pillow('p7', 322, 10, 3.2, 1.2),
    pillow('p8', 590, 76, 4, 1.6), pillow('p9', 601, 84, 3.5, 1.4), pillow('p10', 612, 72, 4.5, 1.9),
    pillow('p12', 700, -40, 4, 1.5), pillow('p13', 711, -32, 3.5, 1.3),
  ],
};
