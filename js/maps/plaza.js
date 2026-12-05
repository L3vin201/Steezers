// ==========================================================================
// Plaza – Stadt-Spot in Kerbside (Plan des Besitzers, Dez 2026: einfacher,
// cooler Street-Spot mit Treppen, kleinen Drops, Rails, Ledges – alles
// befahrbar und grindbar, sofort Spass)
//
// Drei Ebenen (Fahrrichtung d = −z, x = quer):
//   Terrasse  (oben, 1.6 m)  Start, lange Granit-Ledge, Planters
//      ↓ Treppe 5 Stufen + Handrail (Mitte), Drop (links), Bank (rechts)
//   Platz     (0.6 m)        Bank-Ledge, Flat Rail, hohe Ledge, Manual-Pad, Brunnen-Rand
//      ↓ 3 Stufen + Kink-Rail (Mitte), Drop 0.6 m, Bank (links, wieder hoch)
//   Strasse   (0 m)          Curb zum Grinden, Quarterpipe vor der Garage
// Ebenen und Hindernisse sind Collider (gerade Kanten, steile Wände);
// Grind-Linien in userData.rails (wie das Coping im alten Backyard).
// ==========================================================================
import * as THREE from 'three';
import { plazaPavingMaterial, plazaGround, facadeMaterial, skateConcreteMaterial } from './materials.js';
import { quarterpipe } from './transition.js';

// Höhen und Masse (m)
const T = 1.6;          // Terrasse
const P = 0.6;          // Platz
const X0 = -30, X1 = 30;   // Breite der Fläche
const D_BACK = -26;     // Hinterkante Terrasse (Fassade)
const D_PLAZA = 0;      // Terrasse → Platz
const D_STREET = 40;    // Platz → Strasse
const ROAD = [46, 56];  // Fahrbahn (d)
const D_END = 63;       // Ende (Garage)

// Treppe oben (5 Stufen) und unten (3 Stufen)
const STAIRS_TOP = { x0: -6, x1: 6, d0: D_PLAZA, n: 5, rise: (T - P) / 5, tread: 0.8, yTop: T };
const STAIRS_LOW = { x0: -5, x1: 5, d0: D_STREET, n: 3, rise: P / 3, tread: 0.6, yTop: P };

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const _c = new THREE.Color();

/** Quader von (x0, y0, d0) bis (x1, y1, d1) – d nach vorne (z = −d) */
function slab(x0, x1, y0, y1, d0, d1) {
  return new THREE.BoxGeometry(x1 - x0, y1 - y0, d1 - d0).translate((x0 + x1) / 2, (y0 + y1) / 2, -(d0 + d1) / 2);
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
function clean(g, keepColor = false) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && !(keepColor && k === 'color')) out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}
function merged(ctx, list, mat, { shadow = true, receive = true, color = false } = {}) {
  if (!list.length) return null;
  const m = new THREE.Mesh(ctx.mergeGeometries(list.map((g) => clean(g, color))), mat);
  m.castShadow = shadow;
  m.receiveShadow = receive;
  return m;
}

/** Grind-Linien als Kette (a → b → c …), wie park.js pieceLines */
function lineChain(points, kind, feature, catchRadius = 0.15) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1].clone(), b = points[i].clone();
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    dir.normalize();
    out.push({ a, b, dir, len, kind, feature, catchRadius, part: 0 });
  }
  let s0 = 0;
  out.forEach((l, i) => { l.s0 = s0; l.next = out[i + 1] || null; s0 += l.len; });
  for (const l of out) l.total = s0;
  return out;
}
/** geschlossener Ring (Brunnen-Rand): eine Kette pro Richtung */
function ringChains(cx, cd, r, y, feature) {
  const n = 40, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(new THREE.Vector3(cx + Math.cos(a) * r, y, -(cd + Math.sin(a) * r)));
  }
  const chain = (list, part) => {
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
  return [...chain(pts, 0), ...chain([...pts].reverse(), 1)];
}

// --------------------------------------------------------------------------
// Ebenen, Treppen, Banks
// --------------------------------------------------------------------------

/**
 * Treppe: sichtbare Stufen + unsichtbare Rampe genau über die Stufenkanten
 * (das Brett liegt auf den Kanten auf – rollt sauber hinunter, Ollie drüber).
 */
function stairs(s, stone, colliders, group, ctx) {
  const geo = [];
  for (let k = 0; k < s.n; k++) {
    const top = s.yTop - (k + 1) * s.rise;
    geo.push(slab(s.x0, s.x1, 0, top, s.d0 + k * s.tread, s.d0 + (k + 1) * s.tread + (k === s.n - 1 ? 0 : 0.001)));
  }
  // Wangen links und rechts (Granit, oben schräg wie die Treppe)
  const len = s.n * s.tread;
  const yBot = s.yTop - s.n * s.rise;
  for (const x of [s.x0 - 0.35, s.x1]) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(0, s.yTop + 0.06); sh.lineTo(len, yBot + 0.06); sh.lineTo(len, 0); sh.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: false });
    // Shape: x = d, y = Höhe, z = quer
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
    g.translate(x, 0, -s.d0);
    geo.push(g);
  }
  const m = merged(ctx, geo, stone);
  group.add(m);
  // Rampe über die Kanten (unsichtbar): Länge len, von yTop auf yBot
  const w = s.x1 - s.x0;
  const ramp = new THREE.Mesh(new THREE.PlaneGeometry(w, Math.hypot(len, s.yTop - yBot)).rotateX(-Math.PI / 2 - Math.atan2(s.yTop - yBot, len))
    .translate((s.x0 + s.x1) / 2, (s.yTop + yBot) / 2, -(s.d0 + len / 2)));
  ramp.visible = false;
  group.add(ramp);
  colliders.push(ramp);
  // Wangen sind fest (man fährt nicht hindurch)
  for (const x of [s.x0 - 0.35, s.x1]) {
    const c = new THREE.Mesh(slab(x, x + 0.35, 0, (s.yTop + yBot) / 2 + 0.05, s.d0, s.d0 + len));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
}

/** Bank (Keil): von hoch (d0) auf tief (d1), steile Seitenwände */
function bank(x0, x1, d0, d1, yHi, yLo, mat, colliders, group) {
  const sh = new THREE.Shape();
  const L = d1 - d0;
  sh.moveTo(0, 0); sh.lineTo(0, yHi); sh.lineTo(L, yLo); sh.lineTo(L, 0); sh.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: x1 - x0, bevelEnabled: false });
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
  g.translate(x0, 0, -d0);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  group.add(m);
  colliders.push(m);
}

// --------------------------------------------------------------------------
// Hindernisse
// --------------------------------------------------------------------------

/** Ledge (Granit, Stahlkante) von (xa, da) nach (xb, db) auf Höhe y0, h hoch, w breit */
function ledge(name, xa, da, xb, db, y0, h, w, mats, colliders, group, rails) {
  const dx = xb - xa, dd = db - da;
  const L = Math.hypot(dx, dd);
  const ang = Math.atan2(dx, dd);     // Drehung um y (d-Achse → Richtung)
  const cx = (xa + xb) / 2, cd = (da + db) / 2;
  const body = new THREE.BoxGeometry(w, h, L).rotateY(-ang).translate(cx, y0 + h / 2, -cd);
  const m = new THREE.Mesh(body, mats.stone);
  m.castShadow = true; m.receiveShadow = true;
  group.add(m);
  colliders.push(m);
  // Stahlkanten
  const feature = { id: 'ledge-' + name, type: 'box', label: 'Ledge', name };
  const ux = Math.cos(ang), uz = Math.sin(ang);    // quer zur Ledge (x, z)
  const steel = [];
  for (const s of [-1, 1]) {
    const ox = ux * s * (w / 2 - 0.02), oz = uz * s * (w / 2 - 0.02);
    steel.push(new THREE.BoxGeometry(0.05, 0.05, L).rotateY(-ang).translate(cx + ox, y0 + h - 0.02, -cd + oz));
    const a = new THREE.Vector3(xa + ox, y0 + h + 0.006, -da + oz);
    const b = new THREE.Vector3(xb + ox, y0 + h + 0.006, -db + oz);
    rails.push(...lineChain([a, b], 'box', feature, 0.14));
  }
  const sm = new THREE.Mesh(mergeList(steel), mats.steel);
  sm.castShadow = true;
  group.add(sm);
}

/** Rail (Rohr auf Pfosten): Punkte [x, y, d] (Knick = mehrere Punkte) */
function railPipe(name, label, pts, mats, group, rails, postBase) {
  const v = pts.map(([x, y, d]) => new THREE.Vector3(x, y, -d));
  const parts = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1], b = v[i];
    const dir = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.CylinderGeometry(0.035, 0.035, dir.length() + 0.02, 12);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(g);
  }
  // Pfosten: an den Enden und alle ~2.5 m
  const posts = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1], b = v[i];
    const n = Math.max(1, Math.round(a.distanceTo(b) / 2.5));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const p = a.clone().lerp(b, t);
      if (i === 1 && k === 0) p.lerp(b, 0.25 / a.distanceTo(b));
      if (i === v.length - 1 && k === n) p.lerp(a, 0.25 / a.distanceTo(b));
      const y0 = postBase(p.x, -p.z);
      posts.push(new THREE.CylinderGeometry(0.03, 0.03, p.y - y0, 8).translate(p.x, (p.y + y0) / 2, p.z));
    }
  }
  const m = new THREE.Mesh(mergeList([...parts, ...posts]), mats.steel);
  m.castShadow = true;
  group.add(m);
  const top = v.map((p) => p.clone().add(new THREE.Vector3(0, 0.035, 0)));
  rails.push(...lineChain(top, 'rail', { id: 'rail-' + name, type: 'rail', label, name }));
}

let _merge = null;
const mergeList = (list) => _merge(list.map((g) => clean(g)));

// --------------------------------------------------------------------------
// Park bauen
// --------------------------------------------------------------------------
function buildSpot(ctx) {
  const group = new THREE.Group();
  const colliders = [], rails = [];
  const paving = plazaPavingMaterial();
  const conc = skateConcreteMaterial();
  const mats = {
    stone: new THREE.MeshStandardMaterial({ color: 0x8d8b86, roughness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xa8adb2, roughness: 0.35, metalness: 0.8 }),
  };

  // Ebenen (Collider): Terrasse, Platz (mit Aussparung für die Treppen/Bank ist nicht nötig –
  // die Treppen liegen auf dem Platz)
  const levels = [
    slab(X0, X1, 0, T, D_BACK, D_PLAZA),
    slab(X0, X1, 0, P, D_PLAZA, D_STREET),
  ];
  for (const g of levels) {
    const m = new THREE.Mesh(g, paving);
    m.receiveShadow = true; m.castShadow = true;
    group.add(m);
    colliders.push(m);
  }

  // Kanten der Ebenen: dunkler Granit-Streifen (klar erkennbare Kante, Wunsch des Besitzers: gekantet)
  {
    const edge = [];
    const strip = (x0, x1, y, d) => {
      edge.push(slab(x0, x1, y - 0.3, y + 0.004, d - 0.4, d + 0.012));
    };
    strip(X0, STAIRS_TOP.x0 - 0.35, T, D_PLAZA);
    strip(STAIRS_TOP.x1 + 0.35, 9, T, D_PLAZA);
    strip(21, X1, T, D_PLAZA);
    strip(X0, -26, P, D_STREET);
    strip(-16, STAIRS_LOW.x0 - 0.35, P, D_STREET);
    strip(STAIRS_LOW.x1 + 0.35, X1, P, D_STREET);
    // Seitenränder der Ebenen
    for (const [x, y, d0, d1] of [[X0, T, D_BACK, D_PLAZA], [X1, T, D_BACK, D_PLAZA], [X0, P, D_PLAZA, D_STREET], [X1, P, D_PLAZA, D_STREET]]) {
      const s = Math.sign(x);
      edge.push(slab(s < 0 ? x - 0.012 : x - 0.4, s < 0 ? x + 0.4 : x + 0.012, y - 0.3, y + 0.004, d0, d1));
    }
    group.add(merged(ctx, edge, new THREE.MeshStandardMaterial({ color: 0x6f6d69, roughness: 0.6 })));
  }

  // Terrasse → Platz: Treppe mit Handrail (Mitte), Drop (links), Bank (rechts)
  stairs(STAIRS_TOP, mats.stone, colliders, group, ctx);
  bank(9, 21, D_PLAZA, D_PLAZA + 6.5, T, P, conc, colliders, group);
  {
    const s = STAIRS_TOP, len = s.n * s.tread;
    const yAt = (d) => s.yTop - ((d - s.d0) / len) * (s.yTop - P);
    railPipe('hubba', 'Handrail', [[0, yAt(-0.5) + 0.85, -0.5], [0, yAt(len + 0.5) + 0.85, len + 0.5]], mats, group, rails,
      (x, d) => (d < s.d0 ? T : d > s.d0 + len ? P : Math.max(P, s.yTop - Math.ceil((d - s.d0) / s.tread) * s.rise)));
  }
  // lange Granit-Ledge auf der Terrasse (links) und kurze Ledge rechts
  ledge('terrace', -16, -21, -16, -6, T, 0.45, 0.7, mats, colliders, group, rails);
  ledge('terrace2', 15, -18, 15, -9, T, 0.4, 0.6, mats, colliders, group, rails);

  // Platz: Bank-Ledge, Flat Rail, hohe Ledge (schräg), Manual-Pad, Brunnen
  ledge('bench', -14, 9, -14, 17, P, 0.45, 0.6, mats, colliders, group, rails);
  railPipe('flat', 'Flat Rail', [[-5, P + 0.42, 11], [-5, P + 0.42, 20]], mats, group, rails, () => P);
  ledge('high', 13, 11, 16, 20, P, 0.6, 0.7, mats, colliders, group, rails);
  {
    // Manual-Pad: tief und breit, Kanten grindbar
    const x = 5, d0 = 24, d1 = 31, w = 3, h = 0.22;
    ledge('pad', x, d0, x, d1, P, h, w, mats, colliders, group, rails);
  }
  {
    // Brunnen: runder Rand (grindbar), Wasser innen
    const cx = -13, cd = 29, r = 3.2, h = 0.45, rim = 0.4;
    const wall = new THREE.Mesh(mergeList([
      new THREE.CylinderGeometry(r, r, h, 48, 1, true).translate(cx, P + h / 2, -cd),
      new THREE.CylinderGeometry(r - rim, r - rim, h, 48, 1, true).translate(cx, P + h / 2, -cd),
      new THREE.RingGeometry(r - rim, r, 48).rotateX(-Math.PI / 2).translate(cx, P + h, -cd),
    ]), mats.stone);
    wall.material = wall.material.clone();
    wall.material.side = THREE.DoubleSide;
    wall.castShadow = true; wall.receiveShadow = true;
    group.add(wall);
    const water = new THREE.Mesh(new THREE.CircleGeometry(r - rim, 40).rotateX(-Math.PI / 2).translate(cx, P + 0.25, -cd),
      new THREE.MeshStandardMaterial({ color: 0x3f6f7a, roughness: 0.08, metalness: 0.3 }));
    group.add(water);
    // Collider: voller Zylinder bis zum Rand (Wasser zählt als Boden auf Randhöhe – kein Hineinfallen)
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32).translate(cx, P + h / 2, -cd));
    c.visible = false;
    group.add(c);
    colliders.push(c);
    rails.push(...ringChains(cx, cd, r - 0.03, P + h + 0.006, { id: 'fountain', type: 'box', label: 'Fountain', name: 'Fountain' }));
  }

  // Platz → Strasse: 3 Stufen + Kink-Rail (Mitte), Drop 0.6 m, Bank links (wieder hoch)
  stairs(STAIRS_LOW, mats.stone, colliders, group, ctx);
  {
    const s = STAIRS_LOW, len = s.n * s.tread;
    const yAt = (d) => s.yTop - ((d - s.d0) / len) * s.yTop;
    railPipe('kink', 'Kink Rail', [[0, P + 0.75, D_STREET - 5], [0, P + 0.75, D_STREET], [0, yAt(s.d0 + len + 0.6) + 0.75, s.d0 + len + 0.6]], mats, group, rails,
      (x, d) => (d < s.d0 ? P : d > s.d0 + len ? 0 : Math.max(0, s.yTop - Math.ceil((d - s.d0) / s.tread) * s.rise)));
  }
  bank(-26, -16, D_STREET, D_STREET + 5, P, 0, conc, colliders, group);   // von der Strasse wieder hoch

  // Strasse: Curb auf beiden Seiten der Fahrbahn (grindbar), Quarterpipe vor der Garage
  ledge('curb', X0 + 1, ROAD[0], X1 - 1, ROAD[0], 0, 0.14, 0.3, mats, colliders, group, rails);
  ledge('curb2', X0 + 1, ROAD[1], -9, ROAD[1], 0, 0.14, 0.3, mats, colliders, group, rails);
  ledge('curb3', 9, ROAD[1], X1 - 1, ROAD[1], 0, 0.14, 0.3, mats, colliders, group, rails);
  const qp = quarterpipe({ x: 0, z: -(ROAD[1] + 1), ox: 0, oz: -1, w: 16, r: 3.2, h: 1.9, deck: 1.6, copingR: 0.05,
    mats: { face: conc, deck: conc, coping: mats.steel, side: conc } });
  group.add(qp.group);
  colliders.push(...qp.colliders);
  rails.push(...lineChain([new THREE.Vector3(-8, 1.9 + 0.05, -(ROAD[1] + 1 + qp.run)), new THREE.Vector3(8, 1.9 + 0.05, -(ROAD[1] + 1 + qp.run))],
    'rail', { id: 'qp-coping', type: 'rail', label: 'Coping', name: 'Coping' }));

  // Unsichtbare Wände rundherum
  const walls = [
    [X0 - 1, X0, 0, 4, D_BACK, D_END], [X1, X1 + 1, 0, 4, D_BACK, D_END],
    [X0, X1, 0, 6, D_BACK - 1, D_BACK], [X0, X1, 0, 4, D_END, D_END + 1],
  ];
  for (const w of walls) {
    const c = new THREE.Mesh(slab(...w));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
  return { group, colliders, rails };
}

// --------------------------------------------------------------------------
// Deko: Bäume in Töpfen, Lampen, Bänke, Häuser, Autos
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

function buildDecor(ctx) {
  _merge = ctx.mergeGeometries;
  const spot = buildSpot(ctx);
  const group = spot.group;
  const colliders = spot.colliders;

  // Bäume in Betontöpfen (fest)
  const pots = [], trunks = [], crowns = [];
  const trees = [[-24, -20, T], [24, -21, T], [-4, -19, T], [-27, 12, P], [25, 9, P], [-25, 35, P], [25, 35, P], [24, 24, P]];
  for (const [x, d, y] of trees) {
    pots.push(slab(x - 1.1, x + 1.1, y, y + 0.55, d - 1.1, d + 1.1));
    trunks.push(new THREE.CylinderGeometry(0.12, 0.16, 3.2, 8).translate(x, y + 1.9, -d));
    for (let k = 0; k < 3; k++) crowns.push(tint(blob(1.6 + rnd() * 0.5, 0.85).translate(x + (rnd() - 0.5) * 1.2, y + 4 + rnd() * 1.2, -d + (rnd() - 0.5) * 1.2), 0x4f6b32, 0.25));
    const c = new THREE.Mesh(slab(x - 1.1, x + 1.1, y, y + 0.55, d - 1.1, d + 1.1));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
  group.add(merged(ctx, pots, new THREE.MeshStandardMaterial({ color: 0x9c9890, roughness: 0.85 })));
  group.add(merged(ctx, trunks, new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 1 })));
  group.add(merged(ctx, crowns, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }), { color: true }));

  // Lampen am Rand (fest)
  const poles = [], heads = [];
  const lamps = [[-28.5, -12, T], [28.5, -12, T], [-28.5, 21, P], [28.5, 18, P], [-28.5, 30, P], [-28.5, 52, 0], [28.5, 52, 0]];
  for (const [x, d, y] of lamps) {
    const s = Math.sign(x);
    poles.push(new THREE.CylinderGeometry(0.07, 0.1, 6.5, 8).translate(x, y + 3.25, -d));
    poles.push(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6).rotateZ(Math.PI / 2).translate(x - s * 0.55, y + 6.4, -d));
    heads.push(new THREE.BoxGeometry(0.6, 0.14, 0.3).translate(x - s * 1.15, y + 6.33, -d));
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 3, 8).translate(x, y + 1.5, -d));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
  group.add(merged(ctx, poles, new THREE.MeshStandardMaterial({ color: 0x3e4449, roughness: 0.5, metalness: 0.6 })));
  group.add(merged(ctx, heads, new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.5, emissive: 0xfff1d0, emissiveIntensity: 0.2 })));

  // Häuser: Bürohaus hinter der Terrasse, Blöcke links/rechts, Garage hinten
  const facade = facadeMaterial();
  const houses = [];
  const roofs = [];
  const house = (x0, x1, d0, d1, h, col) => {
    houses.push(tint(slab(x0, x1, 0, h, d0, d1), col, 0.08));
    roofs.push(slab(x0 - 0.3, x1 + 0.3, h, h + 0.5, d0 - 0.3, d1 + 0.3));
  };
  house(-48, 48, -46, D_BACK - 1.2, 22, 0xd7d2c8);                    // Bürohaus (Front = Terrasse)
  house(-14, 14, D_BACK - 1.2, D_BACK - 0.4, 4.2, 0x2c3238);          // Eingang (dunkles Glas)
  const cols = [0xc9b8a2, 0xb7a58f, 0xd9cdb9, 0xa89c8c, 0xc2b29b, 0xb9b1a6, 0xcfc0a8];
  let i = 0;
  for (const side of [-1, 1]) {
    for (let d = -40; d < 100; d += 16 + rnd() * 6) {
      const w = 12 + rnd() * 8;
      const x0 = side < 0 ? -46 - w : 46, x1 = side < 0 ? -46 : 46 + w;
      house(x0, x1, d, d + 14 + rnd() * 4, 9 + rnd() * 16, cols[i++ % cols.length]);
    }
  }
  house(-40, 40, D_END + 1.5, D_END + 22, 7, 0xb4aea4);                 // Garage hinter der Quarterpipe
  for (let x = -60; x < 60; x += 22) house(x, x + 18, D_END + 30, D_END + 46, 12 + rnd() * 14, cols[i++ % cols.length]);
  group.add(merged(ctx, houses, facade, { color: true }));
  group.add(merged(ctx, roofs, new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.9 })));

  // Autos an den Seitenstrassen (Kulisse, ausserhalb der Wände)
  const bodies = [], glass = [];
  const carCols = [0x8a1f1f, 0x2b4d7a, 0xd8d6d0, 0x2a2d31, 0x6f7b59, 0xb8862f];
  for (const [x, d, rot] of [[36.2, -8, 0], [36.2, 4, 0], [36.2, 22, 0], [-36.2, -2, 0], [-36.2, 14, 0], [-36.2, 30, 0], [14, 54.6, 1], [-18, 54.6, 1]]) {
    const body = tint(new THREE.BoxGeometry(1.8, 0.75, 4.3).translate(0, 0.55, 0), carCols[Math.floor(rnd() * carCols.length)], 0.1);
    const cab = new THREE.BoxGeometry(1.6, 0.55, 2.2).translate(0, 1.2, 0.2);
    const m = new THREE.Matrix4().makeRotationY(rot ? Math.PI / 2 : 0).setPosition(x, 0, -d);
    bodies.push(body.applyMatrix4(m));
    glass.push(cab.applyMatrix4(m));
  }
  group.add(merged(ctx, bodies, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.4, vertexColors: true }), { color: true }));
  group.add(merged(ctx, glass, new THREE.MeshStandardMaterial({ color: 0x1d2329, roughness: 0.15, metalness: 0.6 })));
  // Autos auf der Strasse im Spielbereich sind fest
  for (const [x, d] of [[14, 54.6], [-18, 54.6]]) {
    const c = new THREE.Mesh(slab(x - 2.2, x + 2.2, 0, 1.5, d - 0.9, d + 0.9));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }

  group.userData.colliders = colliders;
  group.userData.rails = spot.rails;
  return group;
}

/** Strassen als GLSL (Boden-Shader): plRoad < 0 = Fahrbahn, plLane = Markierung */
const ROADS_GLSL = `
  float plRoad(vec2 p) {
    float main = abs(-p.y - ${((ROAD[0] + ROAD[1]) / 2).toFixed(1)}) - ${((ROAD[1] - ROAD[0]) / 2).toFixed(1)};
    float side = abs(abs(p.x) - 39.0) - 5.0;
    return min(main, side);
  }
  float plLane(vec2 p, float fw) {
    float w = 0.07 + fw;
    float main = (1.0 - smoothstep(w - fw, w, abs(-p.y - ${((ROAD[0] + ROAD[1]) / 2).toFixed(1)}))) * step(fract(p.x / 4.0), 0.5) * step(44.0, abs(p.x) + 100.0 * step(abs(p.x), 34.0));
    float side = (1.0 - smoothstep(w - fw, w, abs(abs(p.x) - 39.0))) * step(fract(p.y / 4.0), 0.5) * step(abs(-p.y - ${((ROAD[0] + ROAD[1]) / 2).toFixed(1)}), 5.0) * 0.0
      + (1.0 - smoothstep(w - fw, w, abs(abs(p.x) - 39.0))) * step(fract(p.y / 4.0), 0.5) * step(5.0, abs(-p.y - ${((ROAD[0] + ROAD[1]) / 2).toFixed(1)}));
    return max(main, side);
  }
`;

export const plaza = {
  id: 'plaza',
  noStretch: true,
  num: '01',
  name: 'Plaza',
  city: 'Kerbside',
  mood: 'skate',
  style: 'Street spot',
  level: 'Easy',
  alt: 20,
  desc: 'A city plaza in Kerbside: stairs with a handrail, small drops, ledges, a flat rail, a manual pad, a fountain to grind, a kink rail down to the street, a curb and a quarterpipe.',
  width: 80,
  slope: 0,
  curve: [],
  sides: 'open',
  start: -14,             // oben auf der Terrasse, Blick zur Treppe
  finish: 2000,           // freies Fahren: kein Ziel (unsichtbare Wände rundherum)
  end: 80,
  bareFinish: true,
  noArch: true,
  features: [],
  terrain: () => ({
    slope: () => 0,
    startSlope: 0,
    height: () => 0,
    maxSurfaceHeight: 6,
    segX: 120,
    groundMaterial: (bump) => plazaGround(bump, ROADS_GLSL),
    decor: buildDecor,
  }),
};
