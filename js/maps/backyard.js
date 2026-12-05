// ==========================================================================
// Backyard – erster Spot in Kerbside (Plan des Besitzers: grosser Beton-Park
// mit riesigen organischen Mulden und Hügeln, nach seinem Referenzbild eines
// Strandparks – eigenes Layout, Formen in backyard-layout.js)
//
//   – eine riesige zusammenhängende Mulde (3 m tief, ~58 × 54 m)
//   – darin: geschwungener Rücken (Spine), Vulkan, Tisch, Buckel verschiedener Grösse
//   – vorne eine flache Fläche mit Ledge und Flat Rail
// Rundherum Sand (befahrbar, unsichtbare Wand 3 m draussen), Palmen in Betontrögen, Lampen; dahinter Häuser,
// Strassen, Strand und Meer, goldene Hügel, die Stadt.
// Koordinaten: u = x (quer), d = −z (nach hinten). Start vorne in der Mitte.
// ==========================================================================
import * as THREE from 'three';
import { box, rail } from './parts.js';
import { kerbsideGround, skateConcreteMaterial, stuccoMaterial, roofTileMaterial } from './materials.js';
import { organicBowl } from './transition.js';
import { PARK_CIRCLES, PARK_K, parkSdf, parkOutline, BOWLS, bowlDepthAt, parkHeight, moundAt } from './backyard-layout.js';

const SEA = 100;            // Strand/Meer ab hier (x)
const WATER_Y = -1.1;
const PARK = { circles: PARK_CIRCLES, k: PARK_K };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Landschaft: Stadt flach, hinten goldene Hügel, rechts Strand und Meer */
function landHeight(u, d) {
  const town = smooth(150, 260, Math.hypot(u * 0.9, d - 20));
  const back = 34 * smooth(120, 330, d) + 10 * smooth(-90, -230, u) * smooth(20, 160, d);
  const roll = (Math.sin(u * 0.031 + d * 0.017) * 0.6 + Math.sin(d * 0.043 - u * 0.022 + 1.3) * 0.4) * 6 * smooth(100, 220, d);
  let h = town * 4 + back + roll;
  // Strand und Meer
  h -= (h + 4.2) * smooth(SEA - 10, SEA + 22, u + Math.sin(d * 0.05) * 5);
  return h;
}

// --------------------------------------------------------------------------
// Kleine Helfer für Geometrie
// --------------------------------------------------------------------------
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const _c = new THREE.Color();

/** Farbe als Vertex-Farbe (mit leichter Streuung) */
function tint(g, hex, jitter = 0) {
  const n = g.attributes.position.count;
  _c.setHex(hex);
  const k = 1 + (rnd() - 0.5) * jitter;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** nur Position + Normale (+ Farbe), damit Geometrien zusammenpassen */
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
/** Klumpen (Busch, Baumkrone): Kugel mit verbeulter Oberfläche */
function blob(r, sy = 1, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const P = g.attributes.position;
  const s = rnd() * 10;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const k = 1 + 0.18 * Math.sin(x * 3.1 + s) * Math.cos(z * 2.7 + s) + 0.08 * Math.sin(y * 5 + s);
    P.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Viele gleiche Dinge: InstancedMesh in Abschnitten (120 m, Leistung – siehe CLAUDE.md) */
function chunkedInstances(geo, mat, items, cell = 120) {
  const group = new THREE.Group();
  const cells = new Map();
  for (const it of items) {
    const k = `${Math.floor(it.x / cell)},${Math.floor(it.z / cell)}`;
    (cells.get(k) || cells.set(k, []).get(k)).push(it);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const list of cells.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, it.rot || 0);
      s.setScalar(it.s || 1);
      if (it.sy) s.y = it.sy;
      im.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q, s));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}

// --------------------------------------------------------------------------
// Park: Mulde, unsichtbare Wand, Tröge mit Palmen, Lampen
// --------------------------------------------------------------------------
function buildPark(ctx, pl) {
  const group = new THREE.Group();
  const colliders = [], rails = [];
  const concrete = skateConcreteMaterial();
  const deck = kerbsideGround(null, PARK, SEA);
  const coping = new THREE.MeshStandardMaterial({ color: 0xd2cec5, roughness: 0.65, metalness: 0.05 });
  for (const b of BOWLS) {
    const o = organicBowl({ outline: b.outline, r: b.r, depth: b.depth, deck: 2, y0: 0.004, copingR: 0.07,
      mats: { face: concrete, deck, coping } });
    group.add(o.group);
    colliders.push(...o.colliders);
    rails.push(...copingRails(b));
  }

  // Parkrand mit Richtung nach innen (für Tröge und Lampen)
  const edge = parkOutline();
  const rail = edge.map((p, i) => {
    const a = edge[(i - 2 + edge.length) % edge.length], b = edge[(i + 2) % edge.length];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1;
    let nx = -tz / l, nz = tx / l;
    if (parkSdf(p.x + nx * 0.5, p.z + nz * 0.5) > parkSdf(p.x, p.z)) { nx = -nx; nz = -nz; }
    return { x: p.x + nx * 0.25, z: p.z + nz * 0.25, nx, nz };
  });
  let acc = 0;

  // Unsichtbare Wand 3 m ausserhalb des Betons, vor Häusern und Strassen
  // (Wunsch des Besitzers: neben dem Park auf dem Sand fahren, aber nicht ins Quartier)
  const wall = parkOutline(3);
  for (let i = 0; i < wall.length; i += 6) {
    const p = wall[i], q = wall[(i + 6) % wall.length];
    const len = Math.hypot(q.x - p.x, q.z - p.z) + 0.4;
    const c = new THREE.Mesh(new THREE.BoxGeometry(len, 3, 0.4)
      .applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(-(q.z - p.z), q.x - p.x)).setPosition((p.x + q.x) / 2, 1.5, (p.z + q.z) / 2)));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }

  // Tröge mit Palmen am Rand (rund, Beton), nur wo frei
  const trough = [], soil = [];
  const spots = [];
  for (let i = 0; i < rail.length; i += 4) {
    const p = rail[i];
    const x = p.x + p.nx * 2.2, z = p.z + p.nz * 2.2;
    if (bowlDepthAt(x, z, 3.6) || moundAt(x, z) > 0 || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 14)) continue;
    if (Math.abs(x - 8) < 3 && z < 8 && z > -2) continue;      // Ledge
    if (Math.abs(x + 9) < 3 && z < 8 && z > -1) continue;      // Rail
    if (Math.abs(x) < 3.5 && z > 2) continue;                  // Start
    spots.push([x, z]);
  }
  for (const [x, z] of spots) {
    trough.push(new THREE.CylinderGeometry(1.15, 1.2, 0.55, 28, 1, true).translate(x, 0.275, z));
    trough.push(new THREE.RingGeometry(0.98, 1.15, 28).rotateX(-Math.PI / 2).translate(x, 0.55, z));
    trough.push(new THREE.CylinderGeometry(0.98, 0.98, 0.5, 28, 1, true).translate(x, 0.3, z));
    soil.push(new THREE.CircleGeometry(0.98, 20).rotateX(-Math.PI / 2).translate(x, 0.47, z));
    pl.palm(x, z, 8 + rnd() * 3.5);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.55, 12).translate(x, 0.275, z));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
  const troughMat = skateConcreteMaterial();
  troughMat.side = THREE.DoubleSide;
  group.add(merged(ctx, trough, troughMat));
  group.add(merged(ctx, soil, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), { shadow: false }));

  // Lampen knapp ausserhalb des Betons (fest: man fährt nicht durch)
  const poles = [], heads = [];
  acc = 0;
  for (let i = 0; i < rail.length; i++) {
    const p = rail[i], q = rail[(i + 1) % rail.length];
    acc += Math.hypot(q.x - p.x, q.z - p.z);
    if (acc < 17) continue;
    acc = 0;
    const x = p.x - p.nx * 1.0, z = p.z - p.nz * 1.0;
    poles.push(new THREE.CylinderGeometry(0.07, 0.11, 7.5, 8).translate(x, 3.75, z));
    poles.push(new THREE.CylinderGeometry(0.045, 0.045, 1.4, 6).rotateZ(Math.PI / 2).rotateY(Math.atan2(-p.nz, p.nx)).translate(x + p.nx * 0.65, 7.4, z + p.nz * 0.65));
    heads.push(new THREE.BoxGeometry(0.55, 0.14, 0.28).rotateY(Math.atan2(-p.nz, p.nx)).translate(x + p.nx * 1.3, 7.33, z + p.nz * 1.3));
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 3, 8).translate(x, 1.5, z));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }
  group.add(merged(ctx, poles, new THREE.MeshStandardMaterial({ color: 0x5d646a, roughness: 0.5, metalness: 0.6 })));
  group.add(merged(ctx, heads, new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.5, emissive: 0xfff1d0, emissiveIntensity: 0.15 })));
  return { group, colliders, rails };
}

/**
 * Coping als Grind-Kante (Wunsch des Besitzers): geschlossene Kette aus ~1-m-Stücken,
 * je eine pro Richtung. `coping` = Einrasten auch schräg von der Wand, `inward` = ins Becken.
 */
function copingRails(b) {
  const feature = { id: 'coping-' + b.id, type: 'rail', label: 'Coping' };
  const pts = [];
  for (let i = 0; i < b.outline.length; i += 4) {
    const p = b.outline[i];
    pts.push({ v: new THREE.Vector3(p.x + p.ox * 0.01, 0.062, p.z + p.oz * 0.01), ox: p.ox, oz: p.oz });
  }
  const chain = (list, part) => {
    const out = list.map((p, i) => {
      const q = list[(i + 1) % list.length];
      const dir = new THREE.Vector3().subVectors(q.v, p.v);
      const len = dir.length();
      dir.normalize();
      return { a: p.v.clone(), b: q.v.clone(), dir, len, kind: 'rail', feature, catchRadius: 0.5, coping: true,
        inward: new THREE.Vector3(-p.ox, 0, -p.oz), part, s0: 0, total: 1e9 };
    });
    out.forEach((r, i) => { r.next = out[(i + 1) % out.length]; });
    return out;
  };
  return [...chain(pts, 0), ...chain([...pts].reverse(), 1)];
}

// --------------------------------------------------------------------------
// Pflanzen
// --------------------------------------------------------------------------
function plants(ctx) {
  const trunks = [], fronds = [], leaves = [], pots = [], agave = [], bloom = [];
  /** Palme: gebogener, geringelter Stamm, Krone aus hängenden Wedeln */
  const palm = (x, z, h) => {
    const y0 = ctx.heightAt(x, -z);
    const lean = (rnd() - 0.5) * 0.6, leanZ = (rnd() - 0.5) * 0.6;
    const segs = 9;
    let px = x, pz = z;
    for (let i = 0; i < segs; i++) {
      const t = i / segs, t2 = (i + 1) / segs;
      const ya = y0 + t * h, yb = y0 + t2 * h;
      const nx = x + lean * t2 * t2 * h * 0.35, nz = z + leanZ * t2 * t2 * h * 0.35;
      const seg = new THREE.CylinderGeometry(0.2 - t2 * 0.06, 0.23 - t * 0.06, yb - ya + 0.06, 8);
      const dir = new THREE.Vector3(nx - px, yb - ya, nz - pz).normalize();
      seg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir)).translate((px + nx) / 2, (ya + yb) / 2, (pz + nz) / 2);
      trunks.push(tint(seg, i % 2 ? 0x8a7458 : 0x6f5c47, 0.08));
      px = nx; pz = nz;
    }
    const top = y0 + h;
    // abgestorbene Wedel unter der Krone (braun, hängend)
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rnd();
      const g = new THREE.PlaneGeometry(1.4, 0.35, 3, 1);
      const P = g.attributes.position;
      for (let i = 0; i < P.count; i++) { const u = (P.getX(i) + 0.7) / 1.4; P.setXYZ(i, u * 0.5, -u * 1.3, P.getY(i)); }
      g.rotateY(-a).translate(px, top - 0.3, pz);
      fronds.push(tint(g, 0x7a6038, 0.15));
    }
    const n = 15;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.3;
      const len = 2.6 + rnd() * 1.0;
      const up = k % 3 === 0 ? 0.5 : 0.15;
      // Wedel: Mittelrippe als Bogen, Fiederblätter als gefaltete Fläche
      const g = new THREE.PlaneGeometry(len, 1.0, 10, 2);
      const P = g.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const u = (P.getX(i) + len / 2) / len;
        const v = P.getY(i);
        const wdt = Math.sin(Math.min(1, u * 1.25) * Math.PI) * (1 - u * 0.35);
        P.setXYZ(i, u * len, up * u * 2 - u * u * (1.5 + up) - Math.abs(v) * 0.35, v * wdt);
      }
      g.computeVertexNormals();
      g.rotateY(-a).translate(px, top, pz);
      fronds.push(tint(g, [0x6c8a2c, 0x7d9932, 0x5c7a26][k % 3], 0.12));
    }
    leaves.push(tint(blob(0.32, 0.8, 0).translate(px, top - 0.15, pz), 0x5a4a2a));
  };
  /** runder Baum (Eiche/Olive) */
  const tree = (x, z, s = 1) => {
    const y0 = ctx.heightAt(x, -z);
    trunks.push(tint(new THREE.CylinderGeometry(0.16 * s, 0.24 * s, 2.4 * s, 7).translate(x, y0 + 1.2 * s, z), 0x5d4a38));
    const k = 4 + Math.floor(rnd() * 3);
    for (let i = 0; i < k; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 1.1 * s;
      leaves.push(tint(blob((1.1 + rnd() * 0.6) * s, 0.8).translate(x + Math.cos(a) * r, y0 + (2.6 + rnd() * 1.2) * s, z + Math.sin(a) * r),
        [0x4d6b2a, 0x5a7a30, 0x435f24][i % 3], 0.15));
    }
  };
  const bush = (x, z, s = 1, hex = null) => {
    const y0 = ctx.heightAt(x, -z);
    leaves.push(tint(blob(0.7 * s, 0.75).translate(x, y0 + 0.45 * s, z), hex ?? [0x4f6e2c, 0x5f7f34, 0x47662a][Math.floor(rnd() * 3)], 0.15));
  };
  const bougain = (x, z, s = 1) => {
    const y0 = ctx.heightAt(x, -z);
    leaves.push(tint(blob(0.8 * s, 0.8).translate(x, y0 + 0.6 * s, z), 0x4b6a2a, 0.1));
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2;
      bloom.push(tint(blob(0.38 * s, 0.8, 0).translate(x + Math.cos(a) * 0.5 * s, y0 + (0.6 + rnd() * 0.6) * s, z + Math.sin(a) * 0.5 * s), [0xd2307e, 0xe04f95, 0xb8266c][i % 3], 0.1));
    }
  };
  /** Topfpflanze: Terrakotta-Topf, Busch oder Agave */
  const potPlant = (x, z, kind) => {
    const pot = new THREE.CylinderGeometry(0.34, 0.25, 0.55, 12).translate(x, 0.275, z);
    pots.push(tint(pot, 0xb2603b, 0.1));
    if (kind === 'agave') {
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const l = new THREE.ConeGeometry(0.07, 0.8, 4).scale(1, 1, 0.35).rotateX(0.75 + rnd() * 0.25).rotateY(-a).translate(x, 0.75, z);
        agave.push(tint(l, 0x7e9c84, 0.12));
      }
    } else leaves.push(tint(blob(0.5, 0.9).translate(x, 0.9, z), [0x4f6e2c, 0x5b7c33][Math.floor(rnd() * 2)], 0.12));
  };
  return { palm, tree, bush, bougain, potPlant, trunks, fronds, leaves, pots, agave, bloom };
}

// --------------------------------------------------------------------------
// Häuser (spanischer Stil: Verputz, Ziegel-Walmdach oder Flachdach)
// --------------------------------------------------------------------------
const WALLS = [0xf0e4cc, 0xeadbbf, 0xf3ead8, 0xe7cfae, 0xf1dcc2, 0xe9e2d2];
const ROOFS = [0xb5573a, 0xc0643f, 0xa94f35, 0xc76f48];

/** Walmdach über w × dp, Höhe h, Überstand o (lokal, Mitte auf 0) */
function hipRoof(w, dp, h, o = 0.5) {
  const W = w + 2 * o, D = dp + 2 * o;
  const along = W >= D;
  const L = (along ? W - D : D - W) / 2;
  const c = [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]];
  const r0 = along ? [-L, 0] : [0, -L], r1 = along ? [L, 0] : [0, L];
  const v = (p, y = 0) => [p[0], y, p[1]];
  const tris = along
    ? [[c[3], c[2], r1, 0, 0, 1], [c[3], r1, r0, 0, 0, 2], [c[1], c[0], r0, 0, 0, 1], [c[1], r0, r1, 0, 0, 2], [c[0], c[3], r0], [c[2], c[1], r1]]
    : [[c[0], c[3], r1], [c[0], r1, r0], [c[2], c[1], r0], [c[2], r0, r1], [c[1], c[0], r0], [c[3], c[2], r1]];
  const pos = [];
  for (const t of tris) {
    const [a, b, e] = t;
    pos.push(...v(a), ...v(b, b === r0 || b === r1 ? h : 0), ...v(e, h));
  }
  // Untersicht (Traufe)
  pos.push(...v(c[0]), ...v(c[1]), ...v(c[2]), ...v(c[0]), ...v(c[2]), ...v(c[3]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Dachflächen zeigen nach oben, die Untersicht nach unten
  const P = g.attributes.position;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); e.fromBufferAttribute(P, i + 2);
    n.subVectors(b, a).cross(e.clone().sub(a));
    const soffit = i >= P.count - 6;
    if ((n.y < 0) !== soffit) { P.setXYZ(i + 1, e.x, e.y, e.z); P.setXYZ(i + 2, b.x, b.y, b.z); }
  }
  g.computeVertexNormals();
  return g;
}

function houseBuilder(ctx) {
  const L = { wall: [], roof: [], trim: [], glass: [], wood: [], metal: [] };
  /**
   * Haus: Mitte (x, z), Breite w (Front), Tiefe dp, Höhe h (Wand), rot = Blickrichtung
   * der Front, flat = Flachdach mit Brüstung und Klimageräten, detail = Fenster
   */
  const house = (x, z, w, dp, h, rot, { flat = false, detail = true, pergola = false } = {}) => {
    const y0 = ctx.heightAt(x, -z) - 0.2;
    const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y0, z);
    const put = (list, g, hex, j = 0.06) => list.push(tint(g.applyMatrix4(m), hex, j));
    const wallHex = WALLS[Math.floor(rnd() * WALLS.length)];
    put(L.wall, new THREE.BoxGeometry(w, h, dp).translate(0, h / 2, 0), wallHex, 0.05);
    // Anbau (L-Form) bei grösseren Häusern
    if (w > 11 && rnd() < 0.6) {
      const aw = w * 0.4, ad = dp * 0.5, ah = h * (rnd() < 0.5 ? 1 : 0.62);
      const ax = (rnd() < 0.5 ? -1 : 1) * (w / 2 - aw / 2);
      put(L.wall, new THREE.BoxGeometry(aw, ah, ad).translate(ax, ah / 2, dp / 2 + ad / 2), wallHex, 0.05);
      if (!flat) put(L.roof, hipRoof(aw, ad, 1.1, 0.45).translate(ax, ah, dp / 2 + ad / 2), ROOFS[Math.floor(rnd() * ROOFS.length)], 0.08);
      else put(L.trim, new THREE.BoxGeometry(aw + 0.1, 0.35, ad + 0.1).translate(ax, ah + 0.17, dp / 2 + ad / 2), 0xf4eee2);
    }
    if (flat) {
      // Brüstung und Klimageräte auf dem Dach
      for (const [bw, bd, bx, bz] of [[w, 0.2, 0, dp / 2], [w, 0.2, 0, -dp / 2], [0.2, dp, w / 2, 0], [0.2, dp, -w / 2, 0]]) {
        put(L.wall, new THREE.BoxGeometry(bw + 0.2, 0.5, bd + 0.1).translate(bx, h + 0.25, bz), wallHex, 0.04);
      }
      put(L.trim, new THREE.BoxGeometry(w - 0.2, 0.05, dp - 0.2).translate(0, h + 0.03, 0), 0xb9b1a3);
      for (let i = 0; i < 2; i++) put(L.metal, new THREE.BoxGeometry(1.1, 0.75, 0.9).translate((i - 0.5) * 2.2 + (rnd() - 0.5), h + 0.4, (rnd() - 0.5) * dp * 0.4), 0xc9cbcc);
    } else {
      const roofH = Math.min(w, dp) * 0.28;
      put(L.roof, hipRoof(w, dp, roofH, 0.55).translate(0, h, 0), ROOFS[Math.floor(rnd() * ROOFS.length)], 0.08);
      if (rnd() < 0.6) put(L.wall, new THREE.BoxGeometry(0.7, 1.6, 0.7).translate(w * 0.25, h + roofH * 0.6, -dp * 0.15), wallHex, 0.05);
    }
    if (!detail) return;
    // Fenster mit weissen Rahmen und Läden, Tür
    for (const side of [1, -1]) {
      const z0 = side * (dp / 2 + 0.02);
      for (let fy = 1.4; fy < h - 0.8; fy += 2.9) {
        for (let fx = -w / 2 + 1.5; fx < w / 2 - 1.2; fx += 2.6) {
          if (side === 1 && fy < 2 && Math.abs(fx) < 1.3) continue;
          put(L.trim, new THREE.BoxGeometry(1.35, 1.6, 0.08).translate(fx, fy, z0), 0xf7f3ea, 0);
          put(L.glass, new THREE.BoxGeometry(1.05, 1.3, 0.1).translate(fx, fy, z0 + side * 0.01), 0x2c3a44, 0);
          if (rnd() < 0.35) for (const sx of [-0.85, 0.85]) put(L.wood, new THREE.BoxGeometry(0.4, 1.5, 0.06).translate(fx + sx, fy, z0 + side * 0.02), 0x5d7c78, 0.1);
        }
      }
    }
    for (const side of [1, -1]) {
      const x0 = side * (w / 2 + 0.02);
      for (let fy = 1.4; fy < h - 0.8; fy += 2.9) {
        for (let fz = -dp / 2 + 1.6; fz < dp / 2 - 1.2; fz += 3.2) {
          put(L.trim, new THREE.BoxGeometry(0.08, 1.6, 1.3).translate(x0, fy, fz), 0xf7f3ea, 0);
          put(L.glass, new THREE.BoxGeometry(0.1, 1.3, 1.0).translate(x0 + side * 0.01, fy, fz), 0x2c3a44, 0);
        }
      }
    }
    put(L.wood, new THREE.BoxGeometry(1.1, 2.2, 0.1).translate(0, 1.1, dp / 2 + 0.03), 0x6b4630, 0.1);
    put(L.trim, new THREE.BoxGeometry(1.5, 0.15, 0.4).translate(0, 2.4, dp / 2 + 0.2), 0xf7f3ea, 0);
    if (pergola) {
      // Pergola mit Bougainvillea vor der Front
      const pw = Math.min(6, w * 0.6), pd = 3.2;
      for (const [px, pz] of [[-pw / 2, dp / 2 + pd], [pw / 2, dp / 2 + pd], [-pw / 2, dp / 2 + 0.2], [pw / 2, dp / 2 + 0.2]]) {
        put(L.wood, new THREE.BoxGeometry(0.16, 2.7, 0.16).translate(px, 1.35, pz), 0x7a5a3e, 0.05);
      }
      for (let i = 0; i <= 6; i++) put(L.wood, new THREE.BoxGeometry(0.1, 0.16, pd + 0.6).translate(-pw / 2 + (pw * i) / 6, 2.78, dp / 2 + pd / 2 + 0.1), 0x7a5a3e, 0.05);
      for (const pz of [dp / 2 + 0.2, dp / 2 + pd]) put(L.wood, new THREE.BoxGeometry(pw + 0.6, 0.18, 0.14).translate(0, 2.65, pz), 0x7a5a3e, 0.05);
    }
  };
  return { house, L };
}

// --------------------------------------------------------------------------
// Strassen: Asphalt-Band mit Mittellinie und Gehsteigen
// --------------------------------------------------------------------------
function roadGeometry(ctx, pts, width, lift, closedSide = 0) {
  const pos = [], idx = [];
  const P = pts.map(([x, z]) => new THREE.Vector2(x, z));
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    const t = new THREE.Vector2().subVectors(b, a).normalize();
    const n = new THREE.Vector2(-t.y, t.x);
    for (const s of [-1, 1]) {
      const x = P[i].x + n.x * s * width / 2 + n.x * closedSide, z = P[i].y + n.y * s * width / 2 + n.y * closedSide;
      pos.push(x, ctx.heightAt(x, -z) + lift, z);
    }
  }
  for (let i = 0; i < P.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { const I = g.index; for (let t = 0; t < I.count; t += 3) { const k = I.getX(t + 1); I.setX(t + 1, I.getX(t + 2)); I.setX(t + 2, k); } g.computeVertexNormals(); }
  return g;
}
/** Polyline gleichmässig unterteilen (alle step m) */
function densify(pts, step = 3) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  out.push(pts[pts.length - 1]);
  // Ecken leicht abrunden
  for (let r = 0; r < 3; r++) for (let i = 1; i < out.length - 1; i++) out[i] = [(out[i - 1][0] + out[i][0] * 2 + out[i + 1][0]) / 4, (out[i - 1][1] + out[i][1] * 2 + out[i + 1][1]) / 4];
  return out;
}

// Strassen (Welt x, z) – vorne quer, rechts zum Meer hinunter, hinten quer, links
const ROADS = [
  [[-260, 22], [-50, 22], [30, 22], [52, 10], [60, -30], [62, -90], [70, -150], [74, -220], [76, -320]],
  [[-260, -74], [-50, -74], [61, -74]],
  [[-50, 120], [-50, 22], [-50, -74], [-56, -160], [-76, -260]],
];
const ROAD_W = 7.5;
function nearRoad(x, z, pad) {
  for (const r of ROADS) {
    for (let i = 0; i < r.length - 1; i++) {
      const [ax, az] = r[i], [bx, bz] = r[i + 1];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < pad) return true;
    }
  }
  return false;
}


// --------------------------------------------------------------------------
// Alles zusammen
// --------------------------------------------------------------------------
function buildDecor(ctx) {
  const group = new THREE.Group();
  const colliders = [];
  const pl = plants(ctx);
  const park = buildPark(ctx, pl);
  group.add(park.group);
  colliders.push(...park.colliders);
  group.userData.rails = park.rails;

  // --- Häuser: zuerst die Nachbarn rund um den Hof, dann das Quartier
  const hb = houseBuilder(ctx);
  const H = hb.house;
  H(-43, 4, 16, 10, 3.4, Math.PI / 2, { pergola: true });         // links vorne (Pergola)
  H(-43, -24, 13, 10, 3.2, Math.PI / 2);
  H(-43, -50, 12, 10, 6.2, Math.PI / 2, { flat: true });
  H(45, -20, 13, 10, 6.0, -Math.PI / 2, { flat: true });
  H(46, -48, 12, 10, 3.3, -Math.PI / 2);
  // Gartenpflanzen rund um die Nachbarhäuser und am Zaun aussen
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2, r = 27 + rnd() * 20;
    const x = Math.cos(a) * r, z = -19 + Math.sin(a) * r * 1.05;
    if (parkSdf(x, z) < 3) continue;
    if (nearRoad(x, z, ROAD_W / 2 + 2.5)) continue;
    if (rnd() < 0.12) pl.bougain(x, z, 1 + rnd() * 0.5);
    else pl.bush(x, z, 0.8 + rnd() * 0.9);
  }
  for (const [x, z, s] of [[-40, -12, 1.3], [-40, -38, 1.1], [38, -58, 1.2], [-30, -66, 1], [40, 4, 1.1], [0, -68, 1.2]]) if (parkSdf(x, z) > 4) pl.tree(x, z, s);
  for (const [x, z, k] of [[-38, 13, 1.4], [-44, 12, 1.2], [36, 12, 1.1]]) if (parkSdf(x, z) > 3) pl.bougain(x, z, k);
  for (const [x, z, h] of [[-30, 18, 9], [30, 18, 9.5], [-36, -58, 8], [34, -60, 9], [44, -4, 10], [-47, -36, 8.5]]) if (parkSdf(x, z) > 3) pl.palm(x, z, h);

  // Quartier: Häuser auf einem lockeren Raster, nicht auf Strassen, Hof, Meer
  const far = [];
  for (let gx = -250; gx <= 90; gx += 21) {
    for (let gz = -260; gz <= 90; gz += 19) {
      const x = gx + (rnd() - 0.5) * 8, z = gz + (rnd() - 0.5) * 6;
      if (Math.abs(x) < 52 && z > -80 && z < 30) continue;          // Hof + Nachbarn
      if (x > SEA - 18 + Math.sin(-z * 0.05) * 5) continue;           // Strand
      if (nearRoad(x, z, ROAD_W / 2 + 6)) continue;
      const dist = Math.hypot(x, z + 20);
      const h0 = ctx.heightAt(x, -z);
      if (h0 > 14) continue;                                          // nur unten im Tal
      if (rnd() < 0.18) { far.push([x, z]); continue; }               // Garten mit Baum
      const big = rnd() < 0.35;
      H(x, z, big ? 13 + rnd() * 3 : 9 + rnd() * 3, 8 + rnd() * 3, rnd() < 0.3 ? 6 : 3.3, Math.round(rnd() * 4) * Math.PI / 2,
        { flat: rnd() < 0.3, detail: dist < 130 });
      if (dist < 160) { pl.bush(x + 6 + rnd() * 2, z + 4, 0.9); if (rnd() < 0.4) pl.palm(x - 7, z + 5, 7 + rnd() * 4); }
    }
  }
  for (const [x, z] of far) pl.tree(x, z, 1 + rnd() * 0.4);

  // Stadt hinten links: höhere Häuser und ein paar Türme
  for (let i = 0; i < 26; i++) {
    const x = -330 + rnd() * 200, z = -170 - rnd() * 150;
    if (nearRoad(x, z, 12)) continue;
    const tall = rnd() < 0.25;
    H(x, z, 14 + rnd() * 10, 12 + rnd() * 8, tall ? 22 + rnd() * 18 : 8 + rnd() * 6, Math.round(rnd() * 2) * Math.PI / 2, { flat: true, detail: false });
  }

  // Strassen, Gehsteige, Mittellinie, Laternen
  const asphalt = [], walk = [], lines = [], lamps = [];
  for (const r of ROADS) {
    const pts = densify(r, 3);
    asphalt.push(roadGeometry(ctx, pts, ROAD_W, 0.05));
    for (const s of [-1, 1]) walk.push(roadGeometry(ctx, pts, 2.2, 0.16, s * (ROAD_W / 2 + 1.1)));
    for (let i = 0; i < pts.length - 2; i += 2) lines.push(roadGeometry(ctx, [pts[i], pts[i + 1]], 0.14, 0.07));
    for (let i = 0; i < pts.length - 1; i += 9) {
      const [x, z] = pts[i], [x2, z2] = pts[i + 1];
      const t = Math.hypot(x2 - x, z2 - z) || 1;
      const lx = x - (z2 - z) / t * (ROAD_W / 2 + 0.8), lz = z + (x2 - x) / t * (ROAD_W / 2 + 0.8);
      const y = ctx.heightAt(lx, -lz);
      lamps.push(new THREE.CylinderGeometry(0.06, 0.09, 5, 6).translate(lx, y + 2.5, lz));
      lamps.push(new THREE.BoxGeometry(0.5, 0.18, 0.28).translate(lx, y + 5, lz));
    }
  }
  group.add(merged(ctx, asphalt, new THREE.MeshStandardMaterial({ color: 0x45474b, roughness: 0.95 }), { shadow: false }));
  group.add(merged(ctx, walk, new THREE.MeshStandardMaterial({ color: 0xc9c2b3, roughness: 0.9 }), { shadow: false }));
  group.add(merged(ctx, lines, new THREE.MeshStandardMaterial({ color: 0xe8c23a, roughness: 0.7 }), { shadow: false }));
  group.add(merged(ctx, lamps, new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.5 })));
  // Palmen entlang der Strasse zum Meer
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const z = 10 - t * 300, x = 62 + t * 14 + 7;
    pl.palm(x + (rnd() - 0.5) * 2, z, 9 + rnd() * 4);
  }

  // Häuser zeichnen
  const L = hb.L;
  group.add(merged(ctx, L.wall, stuccoMaterial(), { color: true }));
  group.add(merged(ctx, L.roof, roofTileMaterial(), { color: true }));
  group.add(merged(ctx, L.trim, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true }), { color: true }));
  group.add(merged(ctx, L.glass, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.4, vertexColors: true }), { color: true, shadow: false }));
  group.add(merged(ctx, L.wood, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true }), { color: true }));
  group.add(merged(ctx, L.metal, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.4, vertexColors: true }), { color: true }));

  // Pflanzen zeichnen
  const vc = (o = {}) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true, ...o });
  group.add(merged(ctx, pl.trunks, vc({ roughness: 0.95 }), { color: true }));
  group.add(merged(ctx, pl.fronds, vc({ side: THREE.DoubleSide, roughness: 0.75 }), { color: true }));
  group.add(merged(ctx, pl.leaves, vc({ roughness: 0.9 }), { color: true }));
  group.add(merged(ctx, pl.bloom, vc({ roughness: 0.8 }), { color: true }));
  for (const m of [merged(ctx, pl.pots, vc({ roughness: 0.85 }), { color: true }), merged(ctx, pl.agave, vc({ roughness: 0.6 }), { color: true })]) if (m) group.add(m);

  // --- Hügel: Föhren (Instanzen in Abschnitten)
  const pine = clean(new THREE.ConeGeometry(2.2, 6.5, 7).translate(0, 5.2, 0));
  const pineTrunk = clean(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 5).translate(0, 1.1, 0));
  const pineGeo = ctx.mergeGeometries([tint(pine, 0x3c5a2c), tint(pineTrunk, 0x5a4532)]);
  const pines = [];
  for (let i = 0; i < 1400; i++) {
    const x = -280 + rnd() * 560, z = -100 - rnd() * 270;
    const h = ctx.heightAt(x, -z);
    if (h < 3 || x > SEA - 20) continue;
    if (kbN(x * 0.012, z * 0.012) < 0.42) continue;   // in Gruppen, dazwischen Wiese
    pines.push({ x, y: h - 0.2, z, s: 0.7 + rnd() * 0.7, rot: rnd() * 6.3 });
  }
  group.add(chunkedInstances(pineGeo, vc({ roughness: 0.9 }), pines));

  // --- Meer, Schaum, Felsen, Rettungsturm
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x1f8aa5, roughness: 0.18, metalness: 0.1 });
  seaMat.customProgramCacheKey = () => 'kerbside-sea';
  seaMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeaW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeaW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeaW;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float shore = smoothstep(${(SEA + 40).toFixed(1)}, ${(SEA + 6).toFixed(1)}, vSeaW.x + sin(vSeaW.z * 0.05) * 5.0);
        diffuseColor.rgb = mix(vec3(0.10, 0.42, 0.58), vec3(0.22, 0.74, 0.76), shore);
        float wv = sin(vSeaW.x * 0.35 + vSeaW.z * 0.08) * sin(vSeaW.z * 0.21 - vSeaW.x * 0.05);
        diffuseColor.rgb *= 0.95 + 0.07 * wv;`);
  };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1600, 2000).rotateX(-Math.PI / 2).translate(SEA + 800, WATER_Y, -200), seaMat);
  sea.receiveShadow = true;
  group.add(sea);
  const foam = [], rocks = [];
  for (let z = 120; z > -420; z -= 4) {
    // Uferlinie: wo das Gelände unter die Wasserhöhe fällt
    let x = SEA - 15;
    while (x < SEA + 40 && ctx.heightAt(x, -z) > WATER_Y + 0.05) x += 0.5;
    foam.push([x, z]);
    if (rnd() < 0.22) rocks.push(tint(blob(0.8 + rnd() * 2, 0.6, 0).translate(x - 2 + rnd() * 6, WATER_Y + 0.2, z), [0x8a7a68, 0x7b6c5c, 0x9a8a76][Math.floor(rnd() * 3)], 0.1));
  }
  const fg = roadGeometry({ heightAt: () => WATER_Y + 0.03 }, foam, 2.2, 0);
  group.add(merged(ctx, [fg], new THREE.MeshStandardMaterial({ color: 0xf4f6f2, roughness: 0.6, transparent: true, opacity: 0.85 }), { shadow: false }));
  group.add(merged(ctx, rocks, vc({ roughness: 0.95 }), { color: true }));
  {
    const z = -120, x = foam.find((f) => f[1] <= z)[0] - 14, y = ctx.heightAt(x, -z);
    const t = [];
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) t.push(new THREE.BoxGeometry(0.15, 2.4, 0.15).translate(x + a, y + 1.2, z + b));
    t.push(new THREE.BoxGeometry(2.6, 1.8, 2.6).translate(x, y + 3.3, z));
    t.push(new THREE.BoxGeometry(3.0, 0.2, 3.0).translate(x, y + 4.3, z));
    group.add(merged(ctx, t.map((g) => tint(g, 0xf1ece0)), vc()));
  }

  // --- ferne Berge (Dunst)
  // Hügelkette: ein Band mit weichen Kämmen statt einzelner Kegel
  const rg = new THREE.PlaneGeometry(1500, 420, 120, 24).rotateX(-Math.PI / 2);
  const RP = rg.attributes.position;
  for (let k = 0; k < RP.count; k++) {
    const x = RP.getX(k), z = RP.getZ(k);
    const back = (210 - z) / 420;   // 0 vorne … 1 hinten
    const ridge = 0.55 + 0.25 * Math.sin(x * 0.006 + 1.3) + 0.14 * Math.sin(x * 0.017 + 0.4) + 0.06 * Math.sin(x * 0.045);
    RP.setY(k, Math.pow(Math.sin(Math.min(1, back * 1.15) * Math.PI * 0.5), 1.6) * ridge * 170 * (0.75 + 0.25 * kbN(x * 0.02, z * 0.02)));
  }
  rg.translate(-250, 4, -680);
  rg.computeVertexNormals();
  group.add(merged(ctx, [tint(rg, 0x8c8a58, 0.06)], vc({ roughness: 1 }), { color: true, shadow: false }));

  group.userData.colliders = colliders;
  return group;
}

/** gleiche Rauschfunktion wie im Boden-Shader (für Baumgruppen) */
function kbN(x, y) {
  const h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy;
}

export const backyard = {
  id: 'backyard',
  noStretch: true,
  num: '01',
  name: 'Backyard',
  city: 'Kerbside',
  mood: 'skate',
  style: 'Backyard park',
  level: 'Easy',
  alt: 40,
  desc: 'A huge concrete park in Kerbside by the sea: one giant connected bowl full of humps, a spine, a volcano and a table – plus ledge and rail up top.',
  width: 80,
  slope: 0,
  curve: [],
  sides: 'open',
  start: -8,              // Startpunkt vorne auf der Fläche, Blick ins Becken
  finish: 2000,           // freies Fahren: kein Ziel (unsichtbare Wand rundherum)
  end: 80,
  bareFinish: true,
  noArch: true,
  features: [
    box('l1', '01', 'Ledge', -6, 6, 8, { height: 0.45, width: 0.7, fixed: true }),
    rail('r1', '02', 'Flat Rail', -6, 4.5, -9, { height: 0.42, noStep: true, fixed: true }),
  ],
  terrain: () => ({
    slope: () => 0,
    startSlope: 0,
    // Park: Mulden tiefer (die Stufe liegt unter dem Deck-Streifen am Coping),
    // Hügel als Gelände. Draussen: Hügel, Strand, Meer (Kulisse, die unsichtbare Wand hält den Fahrer drin)
    height: (u, d) => {
      const z = -d;
      const sd = parkSdf(u, z);
      if (sd < 1) {
        return parkHeight(u, z);
      }
      return landHeight(u, d) * smooth(6, 40, sd);
    },
    segX: 400,
    groundMaterial: (bump) => kerbsideGround(bump, PARK, SEA),
    decor: buildDecor,
  }),
};
