// ==========================================================================
// Hill Street – erste Line in Kerbside (Wunsch des Besitzers, Dez 2026: eine
// lange Line, die durch die Stadt konstant leicht bergab geht, mit langen und
// speziellen Rails, Treppen, Ledges – man fährt sie von oben bis unten durch).
//
// Gerade Fussgängerstrasse, ~400 m, ~20 m Höhenunterschied (d = Meter bergab,
// x quer, z = −d). Gefälle 3–4.5 % → ~25 km/h ohne Anschieben.
//   Start-Platz (flach)
//   A  Upper Lane     lange Curb-Ledge, Flat Bar, Planter, Manual-Pad
//   ↓  Seven Stair    7 Stufen, Handrail, Hubba, Bank daneben
//   B  Market Street  Rainbow-Rail, Bänke, lange Market Rail, Ledge-Wand
//   ↓  Big Twelve     12 Stufen, zwei lange Handrails, Hubba, Bank
//   C  Canal Walk     76 m Kanal-Ledge, Snake Rail, Laderampe (Dock)
//   ↓  Double Set     2 × 5 Stufen mit Absatz, Double-Kink-Rail
//   D  Lower Square   Brunnen-Ring, Granitblöcke, Bank auf Sockel, lange Flat Bar
//   ↓  Last Set       16 Stufen, zwei Handrails, Hubba, Bank
//   E  Street end     Querstrasse mit Curbs, Quarterpipe am Ende
// Ziel (GOAL) nach der Querstrasse: Session endet dort (Ranked). Free Skate: unten
// stehen bleiben oder R = zurück nach oben.
//
// Boden = Gelände (baseHeight): auf Treppen ist es die Rampe über die
// Stufenkanten (im Boden-Shader ausgeschnitten, darunter die sichtbaren Stufen).
// Hindernisse sind Collider mit Grind-Ketten in userData.rails.
// ==========================================================================
import * as THREE from 'three';
import { hillGround, townFacadeMaterial, skateConcreteMaterial } from './materials.js';
import { quarterpipe } from './transition.js';
import { goalGate } from './goal.js';

const GOAL = 364;          // Ziel: nach der Querstrasse, vor der Quarterpipe

const STAIR = 0.34;            // Treppen: 17 cm Stufe auf 50 cm Tritt
const TREAD = 0.5;

// Gefälle-Profil [von d, bis d, Gefälle]
const PROFILE = [
  [-1e9, 8, 0],
  [8, 60, 0.045],
  [60, 63.5, STAIR],
  [63.5, 140, 0.04],
  [140, 146, STAIR],
  [146, 236, 0.04],
  [236, 238.5, STAIR],
  [238.5, 241.5, 0.04],
  [241.5, 244, STAIR],
  [244, 330, 0.03],
  [330, 338, STAIR],
  [338, 358, 0.012],
  [358, 1e9, 0],
];

// Treppen: Stufen von x0 bis x1, Bank (Rampe, sichtbarer Boden) von x1 bis zur Wand
const STAIRS = [
  { name: 'Seven Stair', d0: 60, n: 7, x0: -8, x1: 2.5 },
  { name: 'Big Twelve', d0: 140, n: 12, x0: -9, x1: 4 },
  { name: 'Double Set', d0: 236, n: 5, x0: -6, x1: 2 },
  { name: 'Double Set', d0: 241.5, n: 5, x0: -6, x1: 2 },
  { name: 'Last Set', d0: 330, n: 16, x0: -10, x1: 4 },
];

// Strassenbreite (Hauswände) je Abschnitt: [bis d, links x, rechts x]
const WALLS = [
  [-14, -8, 8],
  [63.5, -8, 8],
  [146, -9, 9],
  [244, -6, 6.4],     // rechts Kanal (Geländer)
  [338, -12, 12],
  [410, -10, 10],
];
const D_TOP = -14;
const D_END = 404;
const ROAD = [346, 356];   // Querstrasse (Asphalt)
const CANAL = [146, 244];

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const _c = new THREE.Color();
let B = (d) => 0;            // baseHeight (aus dem Park, beim Bauen gesetzt)
let _merge = null;

function slopeAt(d) {
  for (const [a, b, s] of PROFILE) if (d >= a && d < b) return s;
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
function wallAt(d) {
  for (const w of WALLS) if (d < w[0]) return w;
  return WALLS[WALLS.length - 1];
}

// --------------------------------------------------------------------------
// Geometrie-Helfer
// --------------------------------------------------------------------------
function clean(g, keep = []) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && !keep.includes(k)) out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}
const mergeList = (list, keep) => _merge(list.map((g) => clean(g, keep)));
function mesh(list, mat, { shadow = true, keep = [] } = {}) {
  if (!list.length) return null;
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
/** Quader (x0..x1, y0..y1, d0..d1) */
function slab(x0, x1, y0, y1, d0, d1) {
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, d1 - d0).translate((x0 + x1) / 2, (y0 + y1) / 2, -(d0 + d1) / 2);
}
/** d-Stützstellen zwischen d0 und d1: Knicke des Profils + alle step m */
function dSamples(d0, d1, step = 2) {
  const set = new Set([d0, d1]);
  for (const [a, b] of PROFILE) { if (a > d0 && a < d1) set.add(a); if (b > d0 && b < d1) set.add(b); }
  for (let d = d0 + step; d < d1; d += step) set.add(d);
  // Startbereich: Profil ist dort weich (Mischung zur Startplattform)
  if (d0 < 20) for (let d = Math.max(d0, 4); d < Math.min(d1, 20); d += 0.5) set.add(d);
  return [...set].sort((a, b) => a - b);
}
/**
 * Körper entlang des Profils: quer von x0 bis x1, längs d0..d1, Oberkante
 * top(d), Unterkante bottom(d). Gerade Seitenwände (gekantet).
 */
function profileBody(x0, x1, d0, d1, top, bottom, step = 2) {
  const ds = dSamples(d0, d1, step);
  const n = ds.length;
  const pos = [];
  const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
  for (let i = 0; i < n - 1; i++) {
    const da = ds[i], db = ds[i + 1];
    const ta = top(da), tb = top(db), ba = bottom(da), bb = bottom(db);
    quad([x0, ta, -da], [x1, ta, -da], [x1, tb, -db], [x0, tb, -db]);       // oben
    quad([x0, ba, -da], [x0, ta, -da], [x0, tb, -db], [x0, bb, -db]);       // links
    quad([x1, ta, -da], [x1, ba, -da], [x1, bb, -db], [x1, tb, -db]);       // rechts
    quad([x0, bb, -db], [x1, bb, -db], [x1, ba, -da], [x0, ba, -da]);       // unten
  }
  const t0 = top(d0), b0 = bottom(d0), t1 = top(d1), b1 = bottom(d1);
  quad([x0, b0, -d0], [x1, b0, -d0], [x1, t0, -d0], [x0, t0, -d0]);         // Stirn oben (bergauf)
  quad([x1, b1, -d1], [x0, b1, -d1], [x0, t1, -d1], [x1, t1, -d1]);         // Stirn unten
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Grind-Kette a → b → c (wie park.js) */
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

// --------------------------------------------------------------------------
// Hindernisse
// --------------------------------------------------------------------------
/**
 * Ledge entlang der Strasse (folgt dem Gefälle): x-Mitte, Breite w, Höhe h über
 * dem Boden (Zahl oder Funktion von d). edges: welche Längskanten grindbar sind.
 */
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

/** Rail (Rohr auf Pfosten) durch Punkte [x, y, d]; Pfosten bis zur sichtbaren Bodenhöhe */
function rail(S, name, label, pts, { r = 0.035, postEvery = 2.6, paint = false } = {}) {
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
  // Pfosten: gleichmässig über die ganze Länge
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
    const s = 0.3 + (total - 0.6) * (k / n);
    const p = at(s);
    const y0 = treadY(p.x, -p.z) - 0.05;
    if (p.y - y0 < 0.08) continue;
    parts.push(new THREE.CylinderGeometry(0.028, 0.032, p.y - y0, 8).translate(p.x, (p.y + y0) / 2, p.z));
    parts.push(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10).translate(p.x, y0 + 0.06, p.z));
  }
  (paint ? S.paintParts : S.steelParts).push(...parts);
  const top = v.map((p) => p.clone().add(new THREE.Vector3(0, r, 0)));
  S.rails.push(...lineChain(top, 'rail', { id: 'rail-' + name, type: 'rail', label, name: label }));
}

/** Handrail einer Treppe: oben und unten je flat m waagrecht (Knick), Höhe h über den Kanten */
function handrail(S, name, label, x, st, h = 0.6, flat = 1.5) {
  const len = st.n * TREAD;
  const pts = [[x, B(st.d0 - flat) + h, st.d0 - flat], [x, B(st.d0) + h, st.d0], [x, B(st.d0 + len) + h, st.d0 + len], [x, B(st.d0 + len + flat) + h, st.d0 + len + flat]];
  rail(S, name, label, pts, { postEvery: 2.2 });
}

/** Treppe: sichtbare Stufen (unter der Rampe), Kanten-Streifen, Wange zur Bank */
function stairSet(S, st) {
  const len = st.n * TREAD;
  const steps = [], noses = [];
  for (let k = 0; k < st.n; k++) {
    const da = st.d0 + k * TREAD, db = da + TREAD;
    const top = B(db);
    steps.push(slab(st.x0, st.x1, top - 1.6, top, da, db + 0.001));
    noses.push(slab(st.x0, st.x1, top - 0.05, top + 0.004, db - 0.07, db + 0.004));   // helle Stufenkante
  }
  // Kante oben (Granit) und Wange zur Bank (flach, nur Abschluss)
  noses.push(slab(st.x0, st.x1, B(st.d0) - 0.3, B(st.d0) + 0.006, st.d0 - 0.4, st.d0 + 0.002));
  S.group.add(mesh(steps, S.mats.step));
  S.group.add(mesh(noses, S.mats.nose));
  const cheek = profileBody(st.x1, st.x1 + 0.3, st.d0 - 0.3, st.d0 + len + 0.3, (d) => B(d) + 0.04, (d) => B(d) - 1.6, 0.5);
  const cm = new THREE.Mesh(cheek, S.mats.stone);
  cm.castShadow = true; cm.receiveShadow = true;
  S.group.add(cm);
}

/** Bogen-Rail (Rainbow): Enden h0, Mitte h1 über dem Boden */
function rainbow(S, name, x, d0, d1, h0, h1) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, d = d0 + (d1 - d0) * t;
    pts.push([x, B(d) + h0 + (h1 - h0) * Math.sin(Math.PI * t), d]);
  }
  rail(S, name, 'Rainbow Rail', pts, { paint: true, postEvery: 3.5 });
}

// --------------------------------------------------------------------------
// Spot bauen
// --------------------------------------------------------------------------
function buildLine(ctx) {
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
      paint: new THREE.MeshStandardMaterial({ color: 0xc8402e, roughness: 0.45, metalness: 0.3 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x7a5a3e, roughness: 0.8 }),
      conc,
    },
  };
  const ST = STAIRS;

  // ---- A Upper Lane --------------------------------------------------------
  ledge(S, 'curb', 'Long Curb', -6.9, 0.4, 13, 55, 0.32, { edges: [1] });
  rail(S, 'flatbar', 'Flat Bar', [[-2.5, B(21) + 0.42, 21], [-2.5, B(34) + 0.42, 34]]);
  for (const [d0, d1] of [[23, 29], [38, 44]]) {
    ledge(S, 'planter' + d0, 'Planter', 5.6, 1.5, d0, d1, 0.5, { mat: S.mats.granite });
    S.trees.push([5.6, (d0 + d1) / 2, B((d0 + d1) / 2) + 0.5]);
  }
  ledge(S, 'pad', 'Manual Pad', 1.2, 2.6, 45, 52, 0.2, { mat: S.mats.granite });

  // ---- Seven Stair ---------------------------------------------------------
  stairSet(S, ST[0]);
  handrail(S, 'seven', 'Handrail', -2.2, ST[0]);
  ledge(S, 'hubba7', 'Hubba', -7.55, 0.9, ST[0].d0 - 2, ST[0].d0 + ST[0].n * TREAD + 1.5, 0.55, { edges: [1], step: 0.5 });

  // ---- B Market Street -----------------------------------------------------
  rainbow(S, 'rainbow', 0, 76, 88, 0.3, 0.95);
  ledge(S, 'bench1', 'Bench', -6.2, 0.55, 95, 101, 0.45, { mat: S.mats.wood });
  ledge(S, 'bench2', 'Bench', 6.2, 0.55, 101, 107, 0.45, { mat: S.mats.wood });
  rail(S, 'market', 'Market Rail', [[3.2, B(112) + 0.45, 112], [3.2, B(136) + 0.45, 136]]);
  ledge(S, 'wall', 'Ledge Wall', -8.25, 1.1, 115, 138, 0.55, { edges: [1], mat: S.mats.granite });

  // ---- Big Twelve ----------------------------------------------------------
  stairSet(S, ST[1]);
  handrail(S, 'twelve', 'Big Rail', -3, ST[1], 0.62, 2.5);
  handrail(S, 'twelve2', 'Handrail', 1.4, ST[1], 0.58, 1.5);
  ledge(S, 'hubba12', 'Hubba', -8.55, 0.9, ST[1].d0 - 2, ST[1].d0 + ST[1].n * TREAD + 1.5, 0.6, { edges: [1], step: 0.5 });

  // ---- C Canal Walk --------------------------------------------------------
  ledge(S, 'canal', 'Canal Ledge', 5.95, 0.5, 150, 230, 0.35, { edges: [-1, 1], mat: S.mats.granite });
  {
    const pts = [];
    pts.push([-0.5, B(158) + 0.45, 158]);   // gerades Stück zum Aufspringen
    for (let i = 0; i <= 30; i++) {
      const t = i / 30, d = 161 + 32 * t;
      pts.push([-0.5 + 1.3 * Math.sin(t * Math.PI * 2), B(d) + 0.45, d]);
    }
    rail(S, 'snake', 'Snake Rail', pts, { paint: true, postEvery: 2.4 });
  }
  // Laderampe: Bank hoch, oben flach (Kante grindbar), am Ende 0.8 m Drop
  {
    const rampH = (d) => (d < 203 ? 0.8 * (d - 200) / 3 : 0.8);
    ledge(S, 'dock', 'Dock', -4.6, 2.8, 200, 218, rampH, { edges: [], mat: conc, steel: false, step: 0.5 });
    const top = (d) => B(d) + 0.8;
    const pts = dSamples(203, 218, 2).map((d) => new THREE.Vector3(-3.22, top(d) + 0.006, -d));
    S.rails.push(...lineChain(pts, 'box', { id: 'dock-edge', type: 'box', label: 'Dock', name: 'Dock' }, 0.14));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dir = new THREE.Vector3().subVectors(b, a);
      const c = new THREE.BoxGeometry(0.06, 0.06, dir.length() + 0.01);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize()));
      c.translate(-3.23, (a.y + b.y) / 2 - 0.03, (a.z + b.z) / 2);
      S.steelParts.push(c);
    }
  }

  // ---- Double Set ----------------------------------------------------------
  stairSet(S, ST[2]);
  stairSet(S, ST[3]);
  {
    const a = ST[2], b = ST[3], f = 2, h = 0.6, la = a.n * TREAD, lb = b.n * TREAD;
    rail(S, 'dkink', 'Double Kink', [[-2, B(a.d0 - f) + h, a.d0 - f], [-2, B(a.d0) + h, a.d0], [-2, B(a.d0 + la) + h, a.d0 + la],
      [-2, B(b.d0) + h, b.d0], [-2, B(b.d0 + lb) + h, b.d0 + lb], [-2, B(b.d0 + lb + f) + h, b.d0 + lb + f]], { postEvery: 2 });
  }
  ledge(S, 'hubbaD', 'Hubba', -5.55, 0.9, ST[2].d0 - 1.5, ST[3].d0 + ST[3].n * TREAD + 1.2, 0.55, { edges: [1], step: 0.5 });

  // ---- D Lower Square ------------------------------------------------------
  {
    // Brunnen: runder Rand (grindbar in beide Richtungen), Wasser innen
    const cx = -6, cd = 262, r = 3.2, hh = 0.45, rim = 0.4;
    const y0 = B(cd + r) - 0.3, yT = B(cd) + hh;
    const wall = new THREE.Mesh(mergeList([
      new THREE.CylinderGeometry(r, r, yT - y0, 48, 1, true).translate(cx, (yT + y0) / 2, -cd),
      new THREE.CylinderGeometry(r - rim, r - rim, yT - y0, 48, 1, true).translate(cx, (yT + y0) / 2, -cd),
      new THREE.RingGeometry(r - rim, r, 48).rotateX(-Math.PI / 2).translate(cx, yT, -cd),
    ]), S.mats.stone.clone());
    wall.material.side = THREE.DoubleSide;
    wall.castShadow = true; wall.receiveShadow = true;
    group.add(wall);
    group.add(new THREE.Mesh(new THREE.CircleGeometry(r - rim, 40).rotateX(-Math.PI / 2).translate(cx, yT - 0.18, -cd),
      new THREE.MeshStandardMaterial({ color: 0x3d6b78, roughness: 0.06, metalness: 0.35 })));
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, yT - y0, 32).translate(cx, (yT + y0) / 2, -cd));
    c.visible = false;
    group.add(c);
    S.colliders.push(c);
    const n = 40, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * (r - 0.03), yT + 0.006, -(cd + Math.sin(a) * (r - 0.03))));
    }
    const feature = { id: 'fountain', type: 'box', label: 'Fountain', name: 'Fountain' };
    const ring = (list, part) => {
      const out = list.map((p, i) => {
        const q = list[(i + 1) % list.length];
        const dir = new THREE.Vector3().subVectors(q, p);
        const len = dir.length();
        dir.normalize();
        return { a: p.clone(), b: q.clone(), dir, len, kind: 'box', feature, catchRadius: 0.16, part, s0: 0, total: 1e9 };
      });
      out.forEach((l, i) => { l.next = out[(i + 1) % out.length]; });
      return out;
    };
    S.rails.push(...ring(pts, 0), ...ring([...pts].reverse(), 1));
  }
  for (const d0 of [252, 258.5, 265]) ledge(S, 'block' + d0, 'Granite Block', 6, 1.2, d0, d0 + 4.5, 0.5, { mat: S.mats.granite });
  // Bank auf einen Sockel, oben Kante, am Ende Drop
  {
    const h = (d) => (d < 287 ? 0.85 * (d - 283) / 4 : 0.85);
    ledge(S, 'plinth', 'Plinth', 7.5, 7, 283, 302, h, { edges: [], mat: conc, steel: false, step: 0.5 });
    const pts = dSamples(287, 302, 2).map((d) => new THREE.Vector3(4.03, B(d) + 0.856, -d));
    S.rails.push(...lineChain(pts, 'box', { id: 'plinth-edge', type: 'box', label: 'Plinth', name: 'Plinth' }, 0.14));
  }
  rail(S, 'kerbside', 'Kerbside Rail', [[-3.5, B(288) + 0.4, 288], [-3.5, B(318) + 0.4, 318]]);
  for (const [x, d] of [[-9.5, 280], [9.8, 314], [-9.5, 322]]) S.trees.push([x, d, B(d) + 0.5]);
  for (const [x, d] of [[-9.5, 280], [9.8, 314], [-9.5, 322]]) ledge(S, 'tree' + d, 'Planter', x, 1.6, d - 0.8, d + 0.8, 0.5, { mat: S.mats.granite });

  // ---- Last Set ------------------------------------------------------------
  stairSet(S, ST[4]);
  handrail(S, 'last', 'Gnarly Rail', -2.5, ST[4], 0.62, 2.5);
  handrail(S, 'last2', 'Handrail', 1.8, ST[4], 0.58, 1.5);
  ledge(S, 'hubbaL', 'Hubba', -9.55, 0.9, ST[4].d0 - 2, ST[4].d0 + ST[4].n * TREAD + 1.5, 0.6, { edges: [1], step: 0.5 });

  // ---- E Street end --------------------------------------------------------
  ledge(S, 'curbN', 'Curb', 0, 19.4, ROAD[0] - 0.35, ROAD[0], 0.12, { edges: [], mat: S.mats.granite, steel: false });
  ledge(S, 'curbS', 'Curb', 0, 19.4, ROAD[1], ROAD[1] + 0.35, 0.12, { edges: [], mat: S.mats.granite, steel: false });
  for (const d of [ROAD[0] - 0.33, ROAD[1] + 0.33]) {
    const y = B(d) + 0.126;
    S.rails.push(...lineChain([new THREE.Vector3(-9.6, y, -d), new THREE.Vector3(9.6, y, -d)], 'box', { id: 'curb-' + d, type: 'box', label: 'Curb', name: 'Curb' }, 0.16));
  }
  {
    const yq = B(D_END - 6);
    const qp = quarterpipe({ x: 0, z: -(D_END - 6), ox: 0, oz: -1, w: 19, r: 3.2, h: 2.1, deck: 2, y0: yq, copingR: 0.05,
      mats: { face: conc, deck: conc, coping: S.mats.steel, side: conc } });
    group.add(qp.group);
    S.colliders.push(...qp.colliders);
    const yc = yq + 2.1 + 0.05;
    S.rails.push(...lineChain([new THREE.Vector3(-9.4, yc, -(D_END - 6 + qp.run)), new THREE.Vector3(9.4, yc, -(D_END - 6 + qp.run))],
      'rail', { id: 'qp-coping', type: 'rail', label: 'Coping', name: 'Coping' }));
  }

  // ---- Wände (unsichtbar) entlang der Häuser -------------------------------
  let dPrev = D_TOP;
  for (const [dTo, xl, xr] of WALLS) {
    if (dTo <= dPrev) continue;
    for (const [xa, xb] of [[xl - 1, xl], [xr, xr + 1]]) {
      const g = profileBody(xa, xb, dPrev, dTo, (d) => B(d) + 3, (d) => B(d) - 2, 4);
      const m = new THREE.Mesh(g);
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
  group.add(mesh(S.paintParts, S.mats.paint));
  return S;
}

// --------------------------------------------------------------------------
// Stadt: Häuser, Läden, Kanal, Lampen, Bäume, Fernsicht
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
  const houses = [], roofs = [], awn = [], frames = [];
  const cols = [0xd8c7ab, 0xc4ab8f, 0xe2d6c2, 0xb39c86, 0xcdb89a, 0xbfb6aa, 0xd9c09a, 0xa8b0b0, 0xc79f86, 0xe0cfb4];
  const awnCols = [0x2f5d50, 0x8c2f2a, 0x2c4466, 0xb9873a, 0x4a4a4a];
  const withBase = (g, base) => {
    const n = g.attributes.position.count;
    g.setAttribute('base', new THREE.BufferAttribute(new Float32Array(n).fill(base), 1));
    return g;
  };
  const house = (x0, x1, d0, d1, h, front) => {
    const base = Math.min(B(d0), B(d1), B((d0 + d1) / 2));
    const top = Math.max(B(d0), B(d1)) + h;
    const g = tint(slab(x0, x1, base - 3, top, d0, d1), cols[Math.floor(rnd() * cols.length)], 0.06);
    houses.push(withBase(g, Math.max(B(d0), B(d1))));
    // Dachgesims
    roofs.push(slab(x0 - 0.25, x1 + 0.25, top, top + 0.45, d0 - 0.25, d1 + 0.25));
    if (rnd() < 0.5) roofs.push(slab(x0 + 1.5, x1 - 1.5, top + 0.45, top + 1.6 + rnd() * 1.5, d0 + 1.5, d1 - 1.5));
    // Markise über dem Laden (zur Strasse)
    if (front && rnd() < 0.65) {
      const yb = Math.max(B(d0), B(d1)) + 2.9;
      const fx = front > 0 ? x1 : x0;
      const g2 = tint(new THREE.BoxGeometry(1.1, 0.08, (d1 - d0) - 2).rotateZ(-front * 0.32).translate(fx + front * 0.5, yb, -(d0 + d1) / 2), awnCols[Math.floor(rnd() * awnCols.length)], 0.1);
      awn.push(g2);
    }
  };
  // Häuserzeilen links und rechts, Front = Strassenwand
  for (const side of [-1, 1]) {
    let d = D_TOP - 20;
    while (d < D_END + 30) {
      const w = wallAt(d);
      const len = 9 + rnd() * 9;
      const dEnd = Math.min(d + len, d + 40);
      // nicht über einen Wechsel der Strassenbreite bauen
      const w2 = wallAt(dEnd - 0.01);
      const dd = w2 !== w ? w[0] : dEnd;
      const fx = side < 0 ? w[1] - 0.5 : w[2] + 0.5;
      const depth = 12 + rnd() * 6;
      if (!(side > 0 && dd > CANAL[0] && d < CANAL[1])) {
        const x0 = side < 0 ? fx - depth : fx, x1 = side < 0 ? fx : fx + depth;
        house(x0, x1, d, dd, 9 + rnd() * 15, -side);
      }
      d = dd;
    }
  }
  // Rückwand oben (altes Rathaus) und Fernsicht unten (Hochhäuser)
  house(-20, 20, D_TOP - 18, D_TOP - 0.6, 18, 0);
  for (let x = -90; x < 90; x += 16 + rnd() * 10) {
    const dd = D_END + 40 + rnd() * 120;
    house(x, x + 10 + rnd() * 8, dd, dd + 14, 20 + rnd() * 50, 0);
  }
  // Kanal-Gegenseite: Häuser jenseits des Wassers
  for (let d = CANAL[0] - 2; d < CANAL[1] + 4; d += 14 + rnd() * 5) house(21, 34, d, d + 12 + rnd() * 2, 8 + rnd() * 10, -1);

  const facade = townFacadeMaterial();
  group.add(mesh(houses, facade, { keep: ['color', 'base'] }));
  group.add(mesh(roofs, new THREE.MeshStandardMaterial({ color: 0x5b5d60, roughness: 0.9 })));
  group.add(mesh(awn, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }), { keep: ['color'] }));

  // Kanal: Ufermauer, Geländer, Wasser
  {
    const [c0, c1] = CANAL;
    const wall = [profileBody(6.4, 7.0, c0, c1, (d) => B(d) + 0.05, (d) => B(d) - 3.2, 4)];
    wall.push(profileBody(20, 20.6, c0, c1, (d) => B(d) + 0.05, (d) => B(d) - 3.2, 4));
    group.add(mesh(wall, S.mats.stone));
    const railing = [];
    for (let d = c0; d <= c1; d += 2) railing.push(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6).translate(6.7, B(d) + 0.5, -d));
    const ds = dSamples(c0, c1, 4);
    for (let i = 1; i < ds.length; i++) {
      const a = new THREE.Vector3(6.7, B(ds[i - 1]) + 1.0, -ds[i - 1]), b = new THREE.Vector3(6.7, B(ds[i]) + 1.0, -ds[i]);
      const dir = new THREE.Vector3().subVectors(b, a);
      const g = new THREE.CylinderGeometry(0.035, 0.035, dir.length(), 8);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      railing.push(g);
    }
    group.add(mesh(railing, new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.5, metalness: 0.6 })));
    // Wasser: in Stücken (folgt dem Gefälle in Stufen, wie Schleusen)
    const water = [];
    for (let d = c0; d < c1; d += 16) {
      const e = Math.min(c1, d + 16);
      water.push(slab(7.0, 20, B(e) - 2.4, B(e) - 2.2, d, e));
    }
    group.add(mesh(water, new THREE.MeshStandardMaterial({ color: 0x35606b, roughness: 0.08, metalness: 0.4 }), { shadow: false }));
  }

  // Strassenlampen (fest) an beiden Wänden
  const poles = [], heads = [];
  for (let d = 4; d < D_END - 10; d += 17) {
    for (const side of [-1, 1]) {
      const w = wallAt(d);
      const x = side < 0 ? w[1] + 0.45 : w[2] - 0.45;
      if (side > 0 && d > CANAL[0] && d < CANAL[1]) continue;
      if (STAIRS.some((s) => d > s.d0 - 3 && d < s.d0 + s.n * TREAD + 3)) continue;
      if (d > ROAD[0] - 2 && d < ROAD[1] + 2) continue;
      if (side < 0 && ((d > 112 && d < 141) || (d > 197 && d < 221))) continue;   // Ledge-Wand, Dock
      const y = B(d);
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
  group.add(mesh(heads, new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.5, emissive: 0xfff1d0, emissiveIntensity: 0.25 })));

  // Bäume (in den Planters)
  const trunks = [], crowns = [];
  for (const [x, d, y] of S.trees) {
    trunks.push(new THREE.CylinderGeometry(0.1, 0.14, 2.8, 8).translate(x, y + 1.4, -d));
    for (let k = 0; k < 3; k++) crowns.push(tint(blob(1.3 + rnd() * 0.4, 0.85).translate(x + (rnd() - 0.5), y + 3.4 + rnd(), -d + (rnd() - 0.5)), 0x56713a, 0.25));
  }
  group.add(mesh(trunks, new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 1 })));
  group.add(mesh(crowns, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }), { keep: ['color'] }));

  // Querstrasse: parkierte Autos ausserhalb der Wände (Kulisse)
  const bodies = [], glass = [];
  const carCols = [0x8a1f1f, 0x2b4d7a, 0xd8d6d0, 0x2a2d31, 0x6f7b59, 0xb8862f];
  for (const x of [-16, -22, 15, 23]) {
    const d = (ROAD[0] + ROAD[1]) / 2 + (x < 0 ? -2.3 : 2.3);
    const y = B(d);
    bodies.push(tint(new THREE.BoxGeometry(4.3, 0.75, 1.8).translate(x, y + 0.55, -d), carCols[Math.floor(rnd() * carCols.length)], 0.1));
    glass.push(new THREE.BoxGeometry(2.2, 0.55, 1.6).translate(x + 0.2, y + 1.2, -d));
  }
  group.add(mesh(bodies, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.4, vertexColors: true }), { keep: ['color'] }));
  group.add(mesh(glass, new THREE.MeshStandardMaterial({ color: 0x1d2329, roughness: 0.15, metalness: 0.6 })));
}

function buildDecor(ctx) {
  _merge = ctx.mergeGeometries;
  B = ctx.baseHeight;
  seed = 11;
  const S = buildLine(ctx);
  buildCity(S);
  S.group.add(goalGate({ d: GOAL, x0: -10.3, x1: 10.3, ground: (x, d) => B(d), sub: 'Hill Street' }));
  S.group.userData.colliders = S.colliders;
  S.group.userData.rails = S.rails;
  return S.group;
}

// Treppen-Löcher und Strasse für den Boden-Shader
const f2 = (v) => v.toFixed(2);
const GROUND_GLSL = `
  float hsHole(vec2 p) {
    float h = 0.0;
    ${STAIRS.map((s) => `h = max(h, step(${f2(s.x0)}, p.x) * step(p.x, ${f2(s.x1)}) * step(${f2(s.d0)}, p.y) * step(p.y, ${f2(s.d0 + s.n * TREAD)}));`).join('\n    ')}
    // Kanal: Boden ausgeschnitten (Wasser liegt tiefer)
    h = max(h, step(7.0, p.x) * step(p.x, 20.0) * step(${f2(CANAL[0])}, p.y) * step(p.y, ${f2(CANAL[1])}));
    return h;
  }
  float hsRoad(vec2 p) { return abs(p.y - ${f2((ROAD[0] + ROAD[1]) / 2)}) - ${f2((ROAD[1] - ROAD[0]) / 2)}; }
  float hsLane(vec2 p, float fw) {
    float w = 0.07 + fw;
    return (1.0 - smoothstep(w - fw, w, abs(p.y - ${f2((ROAD[0] + ROAD[1]) / 2)}))) * step(fract(p.x / 4.0), 0.5);
  }
`;

export const hillstreet = {
  id: 'hillstreet',
  noStretch: true,
  num: '01',
  name: 'Hill Street',
  city: 'Kerbside',
  mood: 'street',
  style: 'Street line',
  level: 'Medium',
  alt: 40,
  desc: 'A long line down through Kerbside: four stair sets with handrails and hubbas, a rainbow rail, a snake rail, a 76 m canal ledge, a fountain, and a quarterpipe at the bottom.',
  width: 24,
  slope: 0.04,
  curve: [],
  sides: 'open',
  start: -6,
  finish: 2000,           // (alter Ski-Zielbereich aus)
  goal: GOAL,             // Ziel: Session endet hier (Ranked), Free Skate zeigt die Zeit
  end: D_END,
  loopAt: D_END - 30,     // unten stehen bleiben = zurück nach oben
  bareFinish: true,
  noArch: true,
  features: [],
  terrain: () => ({
    slope: slopeAt,
    startSlope: 0,
    height: () => 0,
    maxSurfaceHeight: 8,
    segX: 90,
    rowStep: 0.5,          // Zeilen genau auf den Treppenkanten (alle auf 0.5 m)
    head: 40,
    tail: 80,
    groundMaterial: (bump) => hillGround(bump, GROUND_GLSL),
    decor: buildDecor,
  }),
};
