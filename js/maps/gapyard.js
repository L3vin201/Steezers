// ==========================================================================
// Gap Yard – zweiter Spot in Kerbside (Plan des Besitzers, Dez 2026):
// drei grosse, breite Treppen mit je drei verschiedenen Rails, vor zwei davon
// ein Kicker über eine grosse Lücke auf eine Rail. Danach droppt man in eine
// Holzrampe mit drei grossen Sprüngen (viel Airtime, saubere Landungen) bis
// ins Ziel. Gut für Ranked: eine Line von oben bis ins Ziel.
//
// d = Meter bergab, x quer, z = −d.
//   Start-Platz
//   ↓  Fourteen      14 Stufen: Hubba, Handrail, Flat-Down Rail, Gap Rail (Kicker)
//   ↓  Twenty        20 Stufen: Hubba, Long Rail, Down Box, Gap Rail (Kicker)
//   ↓  Twenty-Six    26 Stufen: Hubba, Gnarly Rail, Snake Down
//   Holzrampe (Deck auf Gerüst): Drop-in, drei Tables (Kicker, Tisch, Landung)
//   Auslauf, Ziel (GOAL)
//
// Die Sprünge sind so abgestimmt (Simulation mit den Werten aus player.js), dass
// jeder Kicker mit 12.5–13.2 m/s abhebt (Tempo-Fenster an der Lippe, player.js):
// Flug ~2.4 s, ~25 m weit, Landung immer auf der Schräge (auch mit Ollie). Ollie auf den
// Kickern gedämpft (popScale), Kanten scharf (LINE.sharpLips).
// Boden = Gelände (Profil); auf Treppen die unsichtbare Rampe über die
// Stufenkanten, in der Holzrampe ist der Boden ausgeschnitten (Holzdeck darüber).
// ==========================================================================
import * as THREE from 'three';
import { hillGround, townFacadeMaterial, skateConcreteMaterial } from './materials.js';
import { goalGate } from './goal.js';

const STAIR = 0.34;            // Treppen: 17 cm Stufe auf 50 cm Tritt
const TREAD = 0.5;

// Gefälle bis zur Holzrampe [von d, bis d, Gefälle]
const PROFILE = [
  [-1e9, -8, 0],
  [-8, 40, 0.1],
  [40, 46, 0.05],
  [46, 53, STAIR],               // Fourteen
  [53, 90, 0.08],
  [90, 98, 0.05],
  [98, 108, STAIR],              // Twenty
  [108, 150, 0.08],
  [150, 163, STAIR],             // Twenty-Six
  [163, 190, 0.02],              // flacher Auslauf: ~12 m/s an der Drop-in-Kante
];
// Holzrampe: Gefälle linear zwischen Stützstellen [d, Gefälle] (negativ = bergauf).
// Per Simulation abgestimmt (Dez 2026): Kicker 35° (0.7), Lippe mit Tempo-Fenster
// 12.5–13.2 m/s (player.js), Tisch 12 m, Landung 0.8 über 20 m → Flug ~2.4 s,
// ~25 m weit, Landung immer auf der Schräge (auch mit Ollie, bis ~33 m).
const WOOD = [190, 409.5];
const KNOTS = [
  [190, 0], [196, 0], [212, 0.85], [217, 0.85], [224, 0.05],                // Drop-in (16 m gerundet: folgt bis ~13 m/s)
  [228, 0.05], [232, -0.7], [234.5, -0.7], [234.51, 0], [246.5, 0],         // Kicker 1, Tisch
  [248.5, 0.8], [268.5, 0.8], [276.5, -0.25], [288.5, -0.25],               // Landung 1, Anlauf bergauf (bremst)
  [292.5, -0.7], [295, -0.7], [295.01, 0], [307, 0],                        // Kicker 2
  [309, 0.8], [329, 0.8], [337, -0.25], [349, -0.25],                       // Landung 2
  [353, -0.7], [355.5, -0.7], [355.51, 0], [367.5, 0],                      // Kicker 3
  [369.5, 0.8], [389.5, 0.8], [397.5, 0.05], [409.5, 0.05], [415.5, -0.06], [700, -0.06], // Landung 3, Auslauf leicht bergauf
];
const LIPS = [234.5, 295, 355.5];
const KNUCKLES = [246.5, 307, 367.5];
const DROP = WOOD[0] + 6;      // Drop-in-Kante (Coping)
const DECK = 8;                // halbe Breite der Holzrampe
// Kicker auf die Gap-Rails (Lippe d, Spur x): vor Fourteen und Twenty
const GAP_KICKS = [{ x: 4.5, lip: 38 }, { x: 4.5, lip: 90 }];

const STAIRS = [
  { name: 'Fourteen', d0: 46, n: 14, x0: -11.1, x1: 8.5 },
  { name: 'Twenty', d0: 98, n: 20, x0: -11.1, x1: 8.5 },
  { name: 'Twenty-Six', d0: 150, n: 26, x0: -11.1, x1: 8.5 },
];
const D_TOP = -14;
const GOAL = 424;
const D_END = 482;
// Wände (unsichtbar): [bis d, links x, rechts x]
const WALLS = [
  [WOOD[0], -12, 12],
  [WOOD[1], -DECK - 0.2, DECK + 0.2],
  [D_END + 2, -12, 12],
];

let seed = 23;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const _c = new THREE.Color();
let B = (d) => 0;            // baseHeight (aus dem Park, beim Bauen gesetzt)
let _merge = null;

function slopeAt(d) {
  if (d < WOOD[0]) {
    for (const [a, b, s] of PROFILE) if (d >= a && d < b) return s;
    return 0;
  }
  for (let i = 1; i < KNOTS.length; i++) {
    const [a, sa] = KNOTS[i - 1], [b, sb] = KNOTS[i];
    if (d <= b) return sa + (sb - sa) * (d - a) / (b - a);
  }
  return 0;
}
/** Sichtbare Bodenhöhe: auf einer Treppe die Trittfläche, sonst der Boden */
function treadY(x, d) {
  for (const s of STAIRS) {
    const len = s.n * TREAD;
    if (d > s.d0 && d < s.d0 + len && x >= s.x0 - 0.01 && x <= s.x1 + 0.01) {
      const k = Math.min(s.n, Math.ceil((d - s.d0) / TREAD - 1e-6));
      return B(s.d0 + k * TREAD);
    }
  }
  return B(d);
}

// --------------------------------------------------------------------------
// Geometrie-Helfer (wie Hill Street)
// --------------------------------------------------------------------------
function clean(g, keep = []) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && !keep.includes(k)) out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}
const mergeList = (list, keep) => _merge(list.map((g) => clean(g, keep)));
function mesh(list, mat, { shadow = true, keep = [] } = {}) {
  if (!list.length) return new THREE.Group();
  const m = new THREE.Mesh(mergeList(list, keep), mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}
function tint(g, hex, jitter = 0) {
  const n = g.attributes.position.count;
  _c.setHex(hex);
  const k = 1 + (rnd() - 0.5) * jitter;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function slab(x0, x1, y0, y1, d0, d1) {
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, d1 - d0).translate((x0 + x1) / 2, (y0 + y1) / 2, -(d0 + d1) / 2);
}
/** d-Stützstellen zwischen d0 und d1: Knicke des Profils + alle step m */
function dSamples(d0, d1, step = 2) {
  const set = new Set([d0, d1]);
  for (const [a, b] of PROFILE) { if (a > d0 && a < d1) set.add(a); if (b > d0 && b < d1) set.add(b); }
  for (let d = Math.ceil(d0 / step) * step; d < d1; d += step) if (d > d0) set.add(d);
  if (d0 < 20) for (let d = Math.max(d0, 4); d < Math.min(d1, 20); d += 0.5) set.add(d);
  return [...set].sort((a, b) => a - b);
}
/** Körper entlang des Profils: quer x0..x1, längs d0..d1, Oberkante top(d), Unterkante bottom(d) */
function profileBody(x0, x1, d0, d1, top, bottom, step = 2) {
  const ds = dSamples(d0, d1, step);
  const pos = [];
  const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
  for (let i = 0; i < ds.length - 1; i++) {
    const da = ds[i], db = ds[i + 1];
    const ta = top(da), tb = top(db), ba = bottom(da), bb = bottom(db);
    quad([x0, ta, -da], [x1, ta, -da], [x1, tb, -db], [x0, tb, -db]);
    quad([x0, ba, -da], [x0, ta, -da], [x0, tb, -db], [x0, bb, -db]);
    quad([x1, ta, -da], [x1, ba, -da], [x1, bb, -db], [x1, tb, -db]);
    quad([x0, bb, -db], [x1, bb, -db], [x1, ba, -da], [x0, ba, -da]);
  }
  const t0 = top(d0), b0 = bottom(d0), t1 = top(d1), b1 = bottom(d1);
  quad([x0, b0, -d0], [x1, b0, -d0], [x1, t0, -d0], [x0, t0, -d0]);
  quad([x1, b1, -d1], [x0, b1, -d1], [x0, t1, -d1], [x1, t1, -d1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** Grind-Kette durch Punkte (wie park.js) */
function lineChain(points, kind, feature, catchRadius = 0.15) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1].clone(), b = points[i].clone();
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) continue;
    dir.normalize();
    out.push({ a, b, dir, len, kind, feature, catchRadius, part: 0 });
  }
  let s0 = 0;
  out.forEach((l, i) => { l.s0 = s0; l.next = out[i + 1] || null; s0 += l.len; });
  for (const l of out) l.total = s0;
  return out;
}
/** Stab zwischen zwei Punkten (für Gerüst und Kanten) */
function bar(a, b, r, sides = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

// --------------------------------------------------------------------------
// Hindernisse
// --------------------------------------------------------------------------
/** Ledge/Box entlang des Bodens: Mitte x, Breite w, Höhe h (Zahl oder Funktion von d) */
function ledge(S, name, label, x, w, d0, d1, h, { edges = [-1, 1], mat = S.mats.stone, steel = true, step = 2 } = {}) {
  const hf = typeof h === 'function' ? h : () => h;
  const top = (d) => B(d) + hf(d);
  const g = profileBody(x - w / 2, x + w / 2, d0, d1, top, (d) => Math.min(B(d), treadY(x, d)) - 1.2, step);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  S.group.add(m);
  S.colliders.push(m);
  const feature = { id: 'ledge-' + name, type: 'box', label, name: label };
  const ds = dSamples(d0, d1, step);
  for (const s of edges) {
    const ex = x + s * (w / 2 - 0.02);
    const pts = ds.map((d) => new THREE.Vector3(ex, top(d) + 0.006, -d));
    S.rails.push(...lineChain(pts, 'box', feature, 0.14));
    if (steel) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dir = new THREE.Vector3().subVectors(b, a);
        const c = new THREE.BoxGeometry(0.05, 0.05, dir.length() + 0.01);
        c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize()));
        c.translate((a.x + b.x) / 2 - s * 0.005, (a.y + b.y) / 2 - 0.028, (a.z + b.z) / 2);
        S.steelParts.push(c);
      }
    }
  }
  return m;
}

/** Rail (Rohr auf Pfosten) durch Punkte [x, y, d] */
function rail(S, name, label, pts, { r = 0.035, postEvery = 2.4, paint = false } = {}) {
  const v = pts.map(([x, y, d]) => new THREE.Vector3(x, y, -d));
  const parts = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1], b = v[i];
    const dir = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.CylinderGeometry(r, r, dir.length() + 0.015, 12);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(g);
  }
  let total = 0;
  for (let i = 1; i < v.length; i++) total += v[i].distanceTo(v[i - 1]);
  const n = Math.max(1, Math.round(total / postEvery));
  const at = (s) => {
    for (let i = 1; i < v.length; i++) {
      const l = v[i].distanceTo(v[i - 1]);
      if (s <= l || i === v.length - 1) return v[i - 1].clone().lerp(v[i], Math.min(1, s / l));
      s -= l;
    }
    return v[v.length - 1].clone();
  };
  for (let k = 0; k <= n; k++) {
    const p = at(0.3 + (total - 0.6) * (k / n));
    const y0 = treadY(p.x, -p.z) - 0.05;
    if (p.y - y0 < 0.08) continue;
    parts.push(new THREE.CylinderGeometry(0.028, 0.032, p.y - y0, 8).translate(p.x, (p.y + y0) / 2, p.z));
    parts.push(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10).translate(p.x, y0 + 0.06, p.z));
  }
  (paint ? S.paintParts : S.steelParts).push(...parts);
  const top = v.map((p) => p.clone().add(new THREE.Vector3(0, r, 0)));
  S.rails.push(...lineChain(top, 'rail', { id: 'rail-' + name, type: 'rail', label, name: label }));
}

/** Rail über eine Treppe (auch mehrere Läufe): oben/unten flat m waagrecht, Höhe h über den Kanten */
function stairRail(S, name, label, x, sets, h = 0.6, flat = 1.5, opts = {}) {
  const a = sets[0], z = sets[sets.length - 1];
  const pts = [[x, B(a.d0 - flat) + h, a.d0 - flat]];
  for (const s of sets) pts.push([x, B(s.d0) + h, s.d0], [x, B(s.d0 + s.n * TREAD) + h, s.d0 + s.n * TREAD]);
  const e = z.d0 + z.n * TREAD + flat;
  pts.push([x, B(e) + h, e]);
  rail(S, name, label, pts, opts);
}

/** Treppe: sichtbare Stufen (unter der Rampe), helle Kanten, Wange zur Bank */
function stairSet(S, st) {
  const len = st.n * TREAD;
  const steps = [], noses = [];
  for (let k = 0; k < st.n; k++) {
    const da = st.d0 + k * TREAD, db = da + TREAD;
    const top = B(db);
    steps.push(slab(st.x0, st.x1, top - 1.6, top, da, db + 0.001));
    noses.push(slab(st.x0, st.x1, top - 0.05, top + 0.004, db - 0.07, db + 0.004));
  }
  noses.push(slab(st.x0, st.x1, B(st.d0) - 0.3, B(st.d0) + 0.006, st.d0 - 0.4, st.d0 + 0.002));
  S.group.add(mesh(steps, S.mats.step));
  S.group.add(mesh(noses, S.mats.nose));
  const cheek = profileBody(st.x1, st.x1 + 0.3, st.d0 - 0.3, st.d0 + len + 0.3, (d) => B(d) + 0.04, (d) => B(d) - 1.6, 0.5);
  const cm = new THREE.Mesh(cheek, S.mats.stone);
  cm.castShadow = true; cm.receiveShadow = true;
  S.group.add(cm);
}

/**
 * Kicker auf eine Gap-Rail (Wunsch des Besitzers): Betonkeil (0.7 m, steile
 * Seiten, Rückwand senkrecht), 1.8 m Lücke, dann die Rail (0.75 m) über die Treppe.
 */
function gapRail(S, name, x, lip, sets) {
  const len = 2.4, h = 0.7;
  ledge(S, 'kick-' + name, 'Kicker', x, 1.6, lip - len, lip, (d) => h * Math.max(0, d - (lip - len)) / len,
    { edges: [], mat: S.mats.conc, steel: false, step: 0.5 });
  // Farbstreifen an der Kante
  S.paintParts.push(profileBody(x - 0.8, x + 0.8, lip - 0.12, lip, (d) => B(d) + h * (d - (lip - len)) / len + 0.004, (d) => B(d) + h * (d - (lip - len)) / len - 0.02, 0.5));
  const rs = lip + 1.8;               // Lücke 1.8 m
  const z = sets[sets.length - 1];
  const H = 0.75;                     // vom Kicker aus
  const pts = [[x, B(rs) + H, rs]];
  for (const s of sets) pts.push([x, B(s.d0) + H, s.d0], [x, B(s.d0 + s.n * TREAD) + H, s.d0 + s.n * TREAD]);
  const e = z.d0 + z.n * TREAD + 1.5;
  pts.push([x, B(e) + H, e]);
  rail(S, 'gap-' + name, 'Gap Rail', pts, { paint: true, postEvery: 2.2 });
}

// --------------------------------------------------------------------------
// Holzrampe
// --------------------------------------------------------------------------
function plywoodTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c19160';
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 2) {
    g.fillStyle = `rgba(110,70,40,${0.03 + 0.05 * Math.sin(x * 0.29) ** 2})`;
    g.fillRect(x, 0, 1, 256);
  }
  // Fugen zwischen den Platten und Schrauben
  g.fillStyle = '#8a6440';
  g.fillRect(0, 0, 256, 2);
  g.fillRect(0, 0, 2, 256);
  g.fillStyle = '#5e4632';
  for (const x of [8, 128, 248]) for (const y of [8, 128, 248]) { g.beginPath(); g.arc(x, y, 1.4, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Hof-Boden neben und unter der Rampe: unter dem Deck, am Ende auf Bodenhöhe */
function makeYard() {
  const d0 = WOOD[0] - 2, d1 = WOOD[1], step = 0.5;
  const n = Math.round((d1 - d0) / step) + 1;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = d0 + i * step;
    let m = Infinity;
    for (let k = -24; k <= 24; k++) m = Math.min(m, B(d + k * step));
    raw[i] = m - 1.6;
  }
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = -12; k <= 12; k++) { const j = i + k; if (j >= 0 && j < n) { s += raw[j]; c++; } }
    sm[i] = s / c;
  }
  return (d) => {
    const f = THREE.MathUtils.clamp((d - d0) / step, 0, n - 1.001);
    const i = Math.floor(f);
    const e = sm[i] + (sm[i + 1] - sm[i]) * (f - i);
    const k = THREE.MathUtils.smoothstep(d, d1 - 12, d1);
    return e + (B(d) - 0.02 - e) * k;
  };
}

function buildRamp(S) {
  const group = S.group;
  const env = S.env;
  const [w0, w1] = WOOD;
  // Deck: Fläche genau auf dem Gelände (Zeilen alle 0.5 m wie das Gelände)
  {
    const ds = [];
    for (let d = w0; d <= w1 + 1e-6; d += 0.5) ds.push(d);
    const pos = [], uv = [], idx = [];
    const xs = [-DECK, -DECK / 2, 0, DECK / 2, DECK];
    ds.forEach((d) => xs.forEach((x) => { pos.push(x, B(d) + 0.003, -d); uv.push(x / 1.22, d / 2.44); }));
    const W = xs.length;
    for (let i = 0; i < ds.length - 1; i++) for (let j = 0; j < W - 1; j++) {
      const a = i * W + j, b = a + 1, c = a + W, e = c + 1;
      idx.push(a, b, e, a, e, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: plywoodTexture(), roughness: 0.78 }));
    m.receiveShadow = true;
    group.add(m);
  }
  // Seitenblenden (Holz, kantig) und Stahlkante oben
  const fascia = [], steel = [], frame = [], paint = [];
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -DECK - 0.14 : DECK, x1 = s < 0 ? -DECK : DECK + 0.14;
    fascia.push(profileBody(x0, x1, w0, w1, (d) => B(d) + 0.05, (d) => Math.max(env(d), B(d) - 0.7), 0.5));
    steel.push(profileBody(x0 - 0.01, x1 + 0.01, w0, w1, (d) => B(d) + 0.08, (d) => B(d) + 0.03, 0.5));
  }
  // Gerüst: Stützen, Querträger, Diagonalen (nur wo das Deck über dem Hof steht)
  for (let d = w0 + 1.5; d < w1 - 0.5; d += 3) {
    const top = B(d) - 0.08, bot = env(d);
    if (top - bot < 0.6) continue;
    for (const x of [-DECK + 0.2, -DECK / 3, DECK / 3, DECK - 0.2]) frame.push(slab(x - 0.09, x + 0.09, bot, top, d - 0.09, d + 0.09));
    frame.push(slab(-DECK + 0.1, DECK - 0.1, top - 0.22, top, d - 0.1, d + 0.1));
    for (let y = bot + 2.5; y < top - 1; y += 2.5) frame.push(slab(-DECK + 0.1, DECK - 0.1, y - 0.06, y + 0.06, d - 0.06, d + 0.06));
    const dn = d + 3;
    const topN = B(dn) - 0.3, botN = env(dn);
    if (dn < w1 && topN - botN > 0.6) for (const x of [-DECK + 0.2, DECK - 0.2]) {
      frame.push(bar(new THREE.Vector3(x, bot + 0.2, -d), new THREE.Vector3(x, topN, -dn), 0.05));
      frame.push(bar(new THREE.Vector3(x, Math.max(bot, botN) + 0.2, -dn), new THREE.Vector3(x, top - 0.2, -d), 0.05));
    }
  }
  // Drop-in-Kante: Stahlrohr quer (Coping, nur Optik), Kanten der Kicker und Knuckles
  steel.push(bar(new THREE.Vector3(-DECK, B(DROP) - 0.02, -DROP), new THREE.Vector3(DECK, B(DROP) - 0.02, -DROP), 0.045, 10));
  const stripe = (dA, dB) => paint.push(profileBody(-DECK, DECK, dA, dB, (d) => B(d) + 0.008, (d) => B(d) - 0.02, 0.5));
  for (const l of LIPS) stripe(l - 0.5, l);
  for (const k of KNUCKLES) stripe(k - 0.25, k + 0.25);
  group.add(mesh(fascia, new THREE.MeshStandardMaterial({ color: 0x7a5636, roughness: 0.8 })));
  group.add(mesh(steel, S.mats.steel));
  group.add(mesh(frame, new THREE.MeshStandardMaterial({ color: 0x55606a, roughness: 0.5, metalness: 0.6 })));
  group.add(mesh(paint, new THREE.MeshStandardMaterial({ color: 0xf7f8fa, roughness: 0.6 }), { shadow: false }));

  // Hof: Boden (eigenes Mesh, kein Collider) und Terrassenmauer am Anfang
  {
    const ds = [];
    for (let d = w0 - 0.5; d <= w1 + 1e-6; d += 1) ds.push(d);
    const xs = [-160, -60, -30, -14, -DECK, 0, DECK, 14, 30, 60, 160];
    const pos = [], col = [], idx = [];
    const cG = new THREE.Color(0x6f7d52), cC = new THREE.Color(0x8d8a83);
    ds.forEach((d) => xs.forEach((x) => {
      pos.push(x, env(d), -d);
      const grass = THREE.MathUtils.smoothstep(Math.abs(x), 16, 30);
      _c.copy(cC).lerp(cG, grass).multiplyScalar(0.92 + 0.12 * Math.sin(x * 0.13 + d * 0.21) * Math.cos(d * 0.07));
      col.push(_c.r, _c.g, _c.b);
    }));
    const W = xs.length;
    for (let i = 0; i < ds.length - 1; i++) for (let j = 0; j < W - 1; j++) {
      const a = i * W + j, b = a + 1, c = a + W, e = c + 1;
      idx.push(a, b, e, a, e, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }));
    m.receiveShadow = true;
    group.add(m);
    // Terrasse: Mauer vom Strassenende hinunter in den Hof, Geländer oben
    const yT = B(w0), yB = env(w0 - 0.5) - 0.3;
    const wall = [slab(-160, -DECK - 0.14, yB, yT, w0 - 0.6, w0), slab(DECK + 0.14, 160, yB, yT, w0 - 0.6, w0)];
    group.add(mesh(wall, S.mats.stone));
    const fence = [];
    for (const s of [-1, 1]) {
      const xa = s * (DECK + 0.3), xb = s * 40;
      fence.push(bar(new THREE.Vector3(xa, yT + 1.0, -(w0 - 0.3)), new THREE.Vector3(xb, yT + 1.0, -(w0 - 0.3)), 0.035));
      for (let x = Math.abs(xa); x <= 40; x += 2) fence.push(new THREE.CylinderGeometry(0.03, 0.03, 1, 6).translate(s * x, yT + 0.5, -(w0 - 0.3)));
    }
    group.add(mesh(fence, new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.5, metalness: 0.6 })));
    // Querwand (unsichtbar): Strasse endet an der Terrasse neben dem Deck
    for (const [xa, xb] of [[-13, -DECK - 0.2], [DECK + 0.2, 13]]) {
      const c = new THREE.Mesh(slab(xa, xb, yT - 2, yT + 3, w0 - 0.6, w0));
      c.visible = false;
      group.add(c);
      S.colliders.push(c);
    }
  }
}

// --------------------------------------------------------------------------
// Spot bauen
// --------------------------------------------------------------------------
function buildLine() {
  const group = new THREE.Group();
  const conc = skateConcreteMaterial();
  const S = {
    group, colliders: [], rails: [], steelParts: [], paintParts: [], trees: [],
    mats: {
      stone: new THREE.MeshStandardMaterial({ color: 0x8f8c86, roughness: 0.72 }),
      granite: new THREE.MeshStandardMaterial({ color: 0x5e5f62, roughness: 0.55 }),
      step: new THREE.MeshStandardMaterial({ color: 0x77736d, roughness: 0.8 }),
      nose: new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.6 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xaab0b6, roughness: 0.32, metalness: 0.85 }),
      box: new THREE.MeshStandardMaterial({ color: 0x3b4a5a, roughness: 0.5, metalness: 0.4 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x7a5a3e, roughness: 0.8 }),
      conc,
    },
  };
  S.env = makeYard();
  const [T1, T2, T3] = STAIRS;

  // ---- Start-Platz -----------------------------------------------------------
  ledge(S, 'bench1', 'Bench', -8.5, 0.55, 12, 18, 0.45, { mat: S.mats.wood });
  ledge(S, 'bench2', 'Bench', 8.5, 0.55, 22, 28, 0.45, { mat: S.mats.wood });
  for (const [x, d] of [[-10.6, 6], [10.6, 6], [-10.6, 30], [10.6, 34]]) {
    ledge(S, 'tree' + x + d, 'Planter', x, 1.4, d - 0.7, d + 0.7, 0.5, { mat: S.mats.granite, edges: [] });
    S.trees.push([x, d, B(d) + 0.5]);
  }

  // ---- Fourteen ----------------------------------------------------------------
  stairSet(S, T1);
  ledge(S, 'hubba1', 'Hubba', -11.55, 0.9, T1.d0 - 2, T1.d0 + T1.n * TREAD + 1.5, 0.55, { edges: [1], step: 0.5 });
  stairRail(S, 'hand1', 'Handrail', -7, [T1], 0.58, 1.5);
  stairRail(S, 'flatdown', 'Flat-Down Rail', -2, [T1], 0.5, 4);
  gapRail(S, 'one', GAP_KICKS[0].x, GAP_KICKS[0].lip, [T1]);

  // ---- Twenty ----------------------------------------------------------------------
  stairSet(S, T2);
  ledge(S, 'hubba2', 'Hubba', -11.55, 0.9, T2.d0 - 2, T2.d0 + T2.n * TREAD + 1.5, 0.6, { edges: [1], step: 0.5 });
  stairRail(S, 'long', 'Long Rail', -6.5, [T2], 0.6, 2);
  ledge(S, 'downbox', 'Down Box', -1.5, 0.6, T2.d0 - 2.5, T2.d0 + T2.n * TREAD + 1.5, 0.42, { mat: S.mats.box, step: 0.5 });
  gapRail(S, 'two', GAP_KICKS[1].x, GAP_KICKS[1].lip, [T2]);

  // ---- Twenty-Six ----------------------------------------------------------------
  stairSet(S, T3);
  ledge(S, 'hubba3', 'Hubba', -11.55, 0.9, T3.d0 - 2, T3.d0 + T3.n * TREAD + 1.5, 0.6, { edges: [1], step: 0.5 });
  stairRail(S, 'gnarly', 'Gnarly Rail', -6.5, [T3], 0.62, 2.5);
  {
    const len = T3.n * TREAD, h = 0.6;
    const pts = [[-1, B(T3.d0 - 2.5) + h, T3.d0 - 2.5]];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, d = T3.d0 + len * t;
      pts.push([-1 + 1.1 * Math.sin(t * Math.PI * 2), B(d) + h, d]);
    }
    pts.push([-1, B(T3.d0 + len + 1.5) + h, T3.d0 + len + 1.5]);
    rail(S, 'snake', 'Snake Down', pts, { paint: true, postEvery: 2 });
  }
  for (const [x, d] of [[-10.6, 168], [10.6, 175]]) {
    ledge(S, 'tree' + x + d, 'Planter', x, 1.4, d - 0.7, d + 0.7, 0.5, { mat: S.mats.granite, edges: [] });
    S.trees.push([x, d, B(d) + 0.5]);
  }

  // ---- Holzrampe ---------------------------------------------------------------
  buildRamp(S);

  // ---- Wände (unsichtbar) --------------------------------------------------------
  let dPrev = D_TOP;
  for (const [dTo, xl, xr] of WALLS) {
    for (const [xa, xb] of [[xl - 1, xl], [xr, xr + 1]]) {
      const m = new THREE.Mesh(profileBody(xa, xb, dPrev, dTo, (d) => B(d) + 3, (d) => B(d) - 3, 2));
      m.visible = false;
      group.add(m);
      S.colliders.push(m);
    }
    dPrev = dTo;
  }
  for (const [d0, d1] of [[D_TOP - 1, D_TOP], [D_END, D_END + 1]]) {
    const m = new THREE.Mesh(slab(-14, 14, B(d0) - 2, B(d0) + 5, d0, d1));
    m.visible = false;
    group.add(m);
    S.colliders.push(m);
  }

  group.add(mesh(S.steelParts, S.mats.steel));
  group.add(mesh(S.paintParts, new THREE.MeshStandardMaterial({ color: 0xd8b02a, roughness: 0.45, metalness: 0.2 })));
  return S;
}

// --------------------------------------------------------------------------
// Stadt: Häuser an der Treppenstrasse und am Auslauf, Skyline, Bäume, Lampen
// --------------------------------------------------------------------------
function blob(r, sy = 1) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position;
  const s = rnd() * 10;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.16 * Math.sin(x * 3.1 + s) * Math.cos(z * 2.7 + s);
    p.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function buildCity(S) {
  const group = S.group;
  const env = S.env;
  const houses = [], roofs = [], awn = [];
  const cols = [0xd8c7ab, 0xc4ab8f, 0xe2d6c2, 0xb39c86, 0xcdb89a, 0xbfb6aa, 0xd9c09a, 0xa8b0b0, 0xc79f86, 0xe0cfb4];
  const awnCols = [0x2f5d50, 0x8c2f2a, 0x2c4466, 0xb9873a, 0x4a4a4a];
  const ground = (d) => (d > WOOD[0] && d < WOOD[1] ? env(d) : B(d));
  const house = (x0, x1, d0, d1, h, front, sink = 3) => {
    const lo = Math.min(ground(d0), ground(d1), ground((d0 + d1) / 2));
    const hi = Math.max(ground(d0), ground(d1));
    const top = hi + h;
    const g = tint(slab(x0, x1, lo - sink, top, d0, d1), cols[Math.floor(rnd() * cols.length)], 0.06);
    const n = g.attributes.position.count;
    g.setAttribute('base', new THREE.BufferAttribute(new Float32Array(n).fill(hi), 1));
    houses.push(g);
    roofs.push(slab(x0 - 0.25, x1 + 0.25, top, top + 0.45, d0 - 0.25, d1 + 0.25));
    if (rnd() < 0.5) roofs.push(slab(x0 + 1.5, x1 - 1.5, top + 0.45, top + 1.6 + rnd() * 1.5, d0 + 1.5, d1 - 1.5));
    if (front && rnd() < 0.6) {
      const fx = front > 0 ? x1 : x0;
      awn.push(tint(new THREE.BoxGeometry(1.1, 0.08, (d1 - d0) - 2).rotateZ(-front * 0.32).translate(fx + front * 0.5, hi + 2.9, -(d0 + d1) / 2), awnCols[Math.floor(rnd() * awnCols.length)], 0.1));
    }
  };
  // Häuserzeilen an der Treppenstrasse und am Auslauf
  for (const side of [-1, 1]) {
    for (const [from, to] of [[D_TOP - 20, WOOD[0] - 0.6], [WOOD[1], D_END + 30]]) {
      let d = from;
      while (d < to - 3) {
        const dd = Math.min(to, d + 9 + rnd() * 9);
        const depth = 12 + rnd() * 6;
        const fx = side * 12.5;
        house(side < 0 ? fx - depth : fx, side < 0 ? fx : fx + depth, d, dd, 9 + rnd() * 15, -side);
        d = dd;
      }
    }
  }
  // Rückwand oben, Hof-Ränder (Lagerhallen), Skyline hinten
  house(-20, 20, D_TOP - 18, D_TOP - 0.6, 18, 0);
  for (const side of [-1, 1]) {
    for (let d = WOOD[0] + 4; d < WOOD[1] - 6; d += 22 + rnd() * 8) {
      const x = side * (42 + rnd() * 10);
      house(side < 0 ? x - 18 : x, side < 0 ? x : x + 18, d, d + 16 + rnd() * 4, 6 + rnd() * 6, 0);
    }
  }
  for (let x = -110; x < 110; x += 16 + rnd() * 10) {
    const dd = D_END + 45 + rnd() * 120;
    house(x, x + 10 + rnd() * 8, dd, dd + 14, 22 + rnd() * 50, 0, 80);   // Skyline: Fuss tief, steht nie in der Luft
  }
  group.add(mesh(houses, townFacadeMaterial(), { keep: ['color', 'base'] }));
  group.add(mesh(roofs, new THREE.MeshStandardMaterial({ color: 0x5b5d60, roughness: 0.9 })));
  group.add(mesh(awn, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }), { keep: ['color'] }));

  // Strassenlampen an der Treppenstrasse und am Auslauf
  const poles = [], heads = [];
  for (let d = 4; d < D_END - 6; d += 17) {
    if (d > WOOD[0] - 3 && d < WOOD[1] + 2) continue;
    if (STAIRS.some((s) => d > s.d0 - 3 && d < s.d0 + s.n * TREAD + 3)) continue;
    if (Math.abs(d - GOAL) < 3) continue;
    for (const side of [-1, 1]) {
      const x = side * 11.55, y = B(d);
      poles.push(new THREE.CylinderGeometry(0.06, 0.09, 5.6, 8).translate(x, y + 2.8, -d));
      poles.push(new THREE.CylinderGeometry(0.035, 0.035, 1.0, 6).rotateZ(Math.PI / 2).translate(x - side * 0.45, y + 5.5, -d));
      heads.push(new THREE.BoxGeometry(0.5, 0.12, 0.26).translate(x - side * 0.95, y + 5.44, -d));
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3, 8).translate(x, y + 1.5, -d));
      c.visible = false;
      group.add(c);
      S.colliders.push(c);
    }
  }
  group.add(mesh(poles, new THREE.MeshStandardMaterial({ color: 0x353b40, roughness: 0.5, metalness: 0.6 })));
  group.add(mesh(heads, new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.5, emissive: 0xffd6e4, emissiveIntensity: 1.6 })));

  // Bäume: Planter an der Strasse, Baumgruppen im Hof neben der Rampe
  for (let d = WOOD[0] + 6; d < WOOD[1] - 4; d += 9 + rnd() * 6) {
    for (const side of [-1, 1]) if (rnd() < 0.75) S.trees.push([side * (18 + rnd() * 16), d, env(d)]);
  }
  const trunks = [], crowns = [];
  for (const [x, d, y] of S.trees) {
    trunks.push(new THREE.CylinderGeometry(0.1, 0.14, 2.8, 8).translate(x, y + 1.4, -d));
    for (let k = 0; k < 3; k++) crowns.push(tint(blob(1.3 + rnd() * 0.4, 0.85).translate(x + (rnd() - 0.5), y + 3.4 + rnd(), -d + (rnd() - 0.5)), 0x56713a, 0.25));
  }
  group.add(mesh(trunks, new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 1 })));
  group.add(mesh(crowns, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }), { keep: ['color'] }));
}

function buildDecor(ctx) {
  _merge = ctx.mergeGeometries;
  B = ctx.baseHeight;
  seed = 23;
  const S = buildLine();
  buildCity(S);
  S.group.add(goalGate({ d: GOAL, x0: -11.3, x1: 11.3, ground: (x, d) => B(d), sub: 'Gap Yard' }));
  S.group.userData.colliders = S.colliders;
  S.group.userData.rails = S.rails;
  return S.group;
}

// Treppen-Löcher und Holzrampe (Gelände dort ausgeschnitten) für den Boden-Shader
const f2 = (v) => v.toFixed(2);
const GROUND_GLSL = `
  float hsHole(vec2 p) {
    float h = 0.0;
    ${STAIRS.map((s) => `h = max(h, step(${f2(s.x0)}, p.x) * step(p.x, ${f2(s.x1)}) * step(${f2(s.d0)}, p.y) * step(p.y, ${f2(s.d0 + s.n * TREAD)}));`).join('\n    ')}
    h = max(h, step(${f2(WOOD[0])}, p.y) * step(p.y, ${f2(WOOD[1])}));
    return h;
  }
  float hsRoad(vec2 p) { return 1.0; }
  float hsLane(vec2 p, float fw) { return 0.0; }
`;

export const gapyard = {
  id: 'gapyard',
  noStretch: true,
  num: '02',
  name: 'Gap Yard',
  city: 'Kerbside',
  mood: 'pinkdusk',
  style: 'Stairs & big air',
  level: 'Hard',
  alt: 40,
  desc: 'Three wide stair sets with three rails each, kicker-to-rail gaps, then a drop-in into a wooden ramp with three big jumps and a finish at the bottom.',
  width: 24,
  slope: 0.04,
  curve: [],
  sides: 'open',
  start: -6,
  finish: 2000,           // (alter Ski-Zielbereich aus)
  goal: GOAL,             // Ziel: Session endet hier (Ranked), Free Skate zeigt die Zeit
  end: D_END,
  loopAt: D_END - 12,     // unten stehen bleiben = zurück nach oben
  goalReturn: 3,          // Free Skate: 3 s nach dem Ziel zurück nach oben
  bareFinish: true,
  noArch: true,
  sharpLips: true,        // Kicker-Kanten: sofort abheben (player.js)
  features: [],
  terrain: () => ({
    slope: slopeAt,
    startSlope: 0.07,
    height: () => 0,
    maxSurfaceHeight: 8,
    segX: 90,
    rowStep: 0.5,          // Zeilen genau auf Treppenkanten und Kicker-Lippen (alle auf 0.5 m)
    lips: LIPS.map((d) => ({ d, slope: 0.7, vmin: 12.5, vmax: 13.2, face: 5 })),   // Absprungkanten + Tempo-Fenster (player.js)
    head: 40,
    tail: 220,
    // Ollie auf den Holz-Kickern gedämpft: sonst fliegt man über die Landung hinaus
    // Betonkeile: halber Ollie – flacher Flug, man kommt nahe am höchsten Punkt auf die Gap-Rail
    // (zu steil von oben rastet keine Rail ein)
    popScale: (u, d) => (LIPS.some((l) => d > l - 7 && d < l + 0.5) ? 0.15
      : GAP_KICKS.some((k) => Math.abs(u - k.x) < 1.2 && d > k.lip - 2.8 && d < k.lip + 0.4) ? 0.55 : 1),
    groundMaterial: (bump) => hillGround(bump, GROUND_GLSL, 'gapyard-ground'),
    decor: buildDecor,
  }),
};
