// ==========================================================================
// transition.js – Rundungen für die Spots: Quarterpipe, Mini-Ramp, Bowl
//
// Eine Rundung ist ein Kreisbogen (Radius r), der flach am Boden beginnt und
// bis zur Höhe h steigt. Oben sitzt das Coping (Stahlrohr), dahinter das Deck.
// Die Fläche ist ein Collider mit userData.transition = true und weichen
// Normalen (Attribut pn, genau aus dem Kreis) – der Fahrer folgt ihr bis
// senkrecht (player.js: _probeSurface). Deck und Rückwand sind normale Collider.
//
// Pfad = Linie am Fuss der Rundung mit der Richtung «hinauf» (out) je Punkt:
// gerade für eine Quarterpipe, eine abgerundete Form für einen Bowl.
// ==========================================================================
import * as THREE from 'three';

const ARC_SEGS = 20;

/** Bogen: Winkel oben, Länge am Boden bis zur Oberkante */
export function arc(r, h) {
  const phi = Math.acos(Math.max(-1, Math.min(1, 1 - h / r)));
  return { phi, run: r * Math.sin(phi) };
}

/**
 * Fläche entlang des Pfads. pts: [{ x, z, ox, oz }] (Fuss + Richtung hinauf).
 * Gibt die Geometrie (Index, Normale = pn) zurück.
 */
function faceGeometry(pts, r, h, y0, closed) {
  const { phi } = arc(r, h);
  const cols = ARC_SEGS + 1;
  const pos = [], nrm = [], uv = [], idx = [];
  let along = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) along += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    for (let j = 0; j < cols; j++) {
      const a = (phi * j) / ARC_SEGS;
      const s = r * Math.sin(a), y = r - r * Math.cos(a);
      pos.push(p.x + p.ox * s, y0 + y, p.z + p.oz * s);
      // zur Kreismitte: −out·sin + up·cos
      nrm.push(-p.ox * Math.sin(a), Math.cos(a), -p.oz * Math.sin(a));
      uv.push(along / 2, (r * a) / 2);
    }
  }
  const rows = pts.length;
  const last = closed ? rows : rows - 1;
  for (let i = 0; i < last; i++) {
    const i2 = (i + 1) % rows;
    for (let j = 0; j < ARC_SEGS; j++) {
      const a = i * cols + j, b = i2 * cols + j, c = i2 * cols + j + 1, d = i * cols + j + 1;
      idx.push(a, d, b, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('pn', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Dreiecke so drehen, dass die Flächennormale zur Rampe hin zeigt
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Streifen auf Höhe y vom Abstand s0 bis s1 hinter dem Fuss (Deck, Rand) */
function stripGeometry(pts, s0, s1, y, closed) {
  const pos = [], idx = [], uv = [];
  for (const p of pts) {
    pos.push(p.x + p.ox * s0, y, p.z + p.oz * s0, p.x + p.ox * s1, y, p.z + p.oz * s1);
    uv.push(p.x / 2, p.z / 2, (p.x + p.ox * s1) / 2, (p.z + p.oz * s1) / 2);
  }
  const rows = pts.length;
  const last = closed ? rows : rows - 1;
  for (let i = 0; i < last; i++) {
    const i2 = (i + 1) % rows;
    const a = i * 2, b = i2 * 2, c = i2 * 2 + 1, d = i * 2 + 1;
    idx.push(a, d, b, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Dreiecke so ausrichten, dass sie nach oben (bzw. zur Rampe) zeigen */
function faceUp(g, byNormal = true) {
  const P = g.attributes.position, N = byNormal ? g.attributes.normal : null, I = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < I.count; t += 3) {
    a.fromBufferAttribute(P, I.getX(t)); b.fromBufferAttribute(P, I.getX(t + 1)); c.fromBufferAttribute(P, I.getX(t + 2));
    n.subVectors(c, b).cross(a.clone().sub(b));
    const ref = N ? new THREE.Vector3().fromBufferAttribute(N, I.getX(t)) : new THREE.Vector3(0, 1, 0);
    if (n.dot(ref) < 0) { const k = I.getX(t + 1); I.setX(t + 1, I.getX(t + 2)); I.setX(t + 2, k); }
  }
  I.needsUpdate = true;
  if (!byNormal) g.computeVertexNormals();
  return g;
}

/** Coping: Stahlrohr entlang der Oberkante */
function copingGeometry(pts, run, y, closed, radius = 0.035) {
  const pp = pts.map((p) => new THREE.Vector3(p.x + p.ox * (run + 0.01), y - 0.012, p.z + p.oz * (run + 0.01)));
  const curve = new THREE.CatmullRomCurve3(pp, closed, 'centripetal');
  const segs = Math.max(8, Math.round(curve.getLength() * 3));
  return new THREE.TubeGeometry(curve, segs, radius, 8, closed);
}

function mesh(geo, mat, shadows = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadows;
  m.receiveShadow = true;
  return m;
}

/**
 * Rundung entlang eines Pfads mit Coping und Deck.
 * o: { r, h, y0, deck, closed, mats: { face, deck, coping, side }, sides }
 * Rückgabe: { group, colliders }
 */
export function transitionRun(pts, o) {
  const { r, h, y0 = 0, deck = 1.6, closed = false } = o;
  const { run } = arc(r, h);
  const group = new THREE.Group();
  const colliders = [];

  const face = faceUp(faceGeometry(pts, r, h, y0, closed));
  const fm = mesh(face, o.mats.face);
  fm.userData.transition = true;
  group.add(fm);
  colliders.push(fm);

  // Deck oben (Collider: man rollt drüber, landet darauf)
  const dk = faceUp(stripGeometry(pts, run, run + deck, y0 + h, closed), false);
  const dm = mesh(dk, o.mats.deck || o.mats.face);
  group.add(dm);
  colliders.push(dm);

  group.add(mesh(copingGeometry(pts, run, y0 + h, closed, o.copingR), o.mats.coping));

  // freistehend (Quarterpipe/Mini-Ramp): Rückwand und Seitenteile
  if (o.sides) {
    const p0 = pts[0], p1 = pts[pts.length - 1];
    const back = stripWall(pts, run + deck, y0, y0 + h);
    group.add(mesh(back, o.mats.side));
    for (const [p, sgn] of [[p0, -1], [p1, 1]]) group.add(mesh(sidePanel(p, r, h, run + deck, y0, sgn, pts), o.mats.side));
  }
  return { group, colliders, run };
}

/** senkrechte Wand am Abstand s hinter dem Fuss */
function stripWall(pts, s, ya, yb) {
  const pos = [], idx = [];
  for (const p of pts) pos.push(p.x + p.ox * s, ya, p.z + p.oz * s, p.x + p.ox * s, yb, p.z + p.oz * s);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 2, b = a + 2;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Seitenteil (Profil der Rundung, gefüllt) am Ende eines geraden Pfads */
function sidePanel(p, r, h, len, y0, sgn, pts) {
  const { phi } = arc(r, h);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (let j = 0; j <= ARC_SEGS; j++) {
    const a = (phi * j) / ARC_SEGS;
    shape.lineTo(r * Math.sin(a), r - r * Math.cos(a));
  }
  shape.lineTo(len, h);
  shape.lineTo(len, 0);
  shape.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
  // Shape-Ebene (x = hinauf, y = Höhe), z = quer → in die Welt
  const tx = -p.oz, tz = p.ox;   // quer zum Pfad
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(p.ox, 0, p.oz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(tx, 0, tz),
  );
  m.setPosition(p.x + tx * (sgn > 0 ? 0 : -0.05) * 1, y0, p.z + tz * (sgn > 0 ? 0 : -0.05));
  g.applyMatrix4(m);
  g.computeVertexNormals();
  return g;
}

// --------------------------------------------------------------------------
// Pfade
// --------------------------------------------------------------------------

/** Gerade: Fuss-Mitte (x, z), Richtung hinauf (ox, oz), Breite w */
export function straightPath(x, z, ox, oz, w, n = 6) {
  const l = Math.hypot(ox, oz); ox /= l; oz /= l;
  const tx = -oz, tz = ox;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const k = (i / n - 0.5) * w;
    pts.push({ x: x + tx * k, z: z + tz * k, ox, oz });
  }
  return pts;
}

/**
 * Abgerundetes Rechteck (Boden eines Bowls): Mitte (x, z), halbe Masse ax/az,
 * Eckradius c. out zeigt nach aussen (dort steigt die Wand).
 */
export function roundedRectPath(x, z, ax, az, c, cornerSegs = 8) {
  const pts = [];
  const ix = ax - c, iz = az - c;
  const corners = [[ix, iz, 0], [-ix, iz, Math.PI / 2], [-ix, -iz, Math.PI], [ix, -iz, Math.PI * 1.5]];
  for (const [cx, cz, a0] of corners) {
    for (let k = 0; k <= cornerSegs; k++) {
      const a = a0 + (k / cornerSegs) * (Math.PI / 2);
      const ox = Math.cos(a), oz = Math.sin(a);
      pts.push({ x: x + cx + ox * c, z: z + cz + oz * c, ox, oz });
    }
  }
  return pts;
}

// --------------------------------------------------------------------------
// Fertige Teile
// --------------------------------------------------------------------------

/** Quarterpipe: Fuss-Mitte (x, z), Richtung hinauf (ox, oz) */
export function quarterpipe({ x, z, ox, oz, w = 6, r = 3, h = 2.2, deck = 1.8, y0 = 0, mats, copingR }) {
  return transitionRun(straightPath(x, z, ox, oz, w), { r, h, y0, deck, mats, sides: true, copingR });
}

/** Mini-Ramp: zwei Quarterpipes gegenüber, flacher Boden dazwischen (Länge flat) */
export function miniRamp({ x, z, ox, oz, w = 6, r = 2.2, h = 1.2, flat = 3, deck = 1.6, y0 = 0, mats }) {
  const l = Math.hypot(ox, oz); ox /= l; oz /= l;
  const a = quarterpipe({ x: x + ox * flat / 2, z: z + oz * flat / 2, ox, oz, w, r, h, deck, y0, mats });
  const b = quarterpipe({ x: x - ox * flat / 2, z: z - oz * flat / 2, ox: -ox, oz: -oz, w, r, h, deck, y0, mats });
  const group = new THREE.Group();
  group.add(a.group, b.group);
  return { group, colliders: [...a.colliders, ...b.colliders], run: a.run, len: flat + 2 * (a.run + deck) };
}

/**
 * Bowl im Boden: Boden auf y0 − depth, Wand bis y0 (Coping), Deck rundherum.
 * Gibt zusätzlich inside(x, z) → Abstand hinter dem Fuss (für das Gelände).
 */
export function bowl({ x, z, ax, az, c = 2.5, r = 2.6, depth = 2.4, deck = 2.6, y0 = 0, mats, copingR }) {
  const pts = roundedRectPath(x, z, ax, az, c);
  const out = transitionRun(pts, { r, h: depth, y0: y0 - depth, deck, closed: true, mats, copingR });
  // Abstand eines Punkts vom Bowl-Boden (0 = im flachen Boden, >0 = so weit draussen)
  out.dist = (px, pz) => {
    const qx = Math.max(0, Math.abs(px - x) - (ax - c));
    const qz = Math.max(0, Math.abs(pz - z) - (az - c));
    return Math.max(0, Math.hypot(qx, qz) - c);
  };
  return out;
}

/**
 * Organische Mulde: outline = Oberkante (Coping) mit Richtung nach aussen
 * (outline.js withNormals). Die Wand geht um run nach innen hinunter, der Boden
 * (y0 − depth) ist Gelände. Konvexe Stellen brauchen Krümmungsradius > run.
 */
export function organicBowl({ outline, r, depth, deck = 2, y0 = 0, mats, copingR }) {
  const { run } = arc(r, depth);
  const pts = outline.map((p) => ({ x: p.x - p.ox * run, z: p.z - p.oz * run, ox: p.ox, oz: p.oz }));
  return transitionRun(pts, { r, h: depth, y0: y0 - depth, deck, closed: true, mats, copingR });
}
