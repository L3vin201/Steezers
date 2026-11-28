// ==========================================================================
// fastray.js – schnelle Strahl-Tests nach unten für die Feature-Modelle
// (Kicker, Boxen, Rails …), Leistung (Wunsch des Besitzers: viel mehr FPS).
//
// Der Fahrer fragt mehrmals pro Physikschritt «was liegt unter mir?». Three.js
// prüft dabei jedes Dreieck des Modells. Hier bekommt jedes Collider-Mesh ein
// Raster in seinen eigenen Koordinaten (x/z): ein senkrechter Strahl prüft nur
// die Dreiecke seiner Zelle. Schräge Strahlen laufen wie bisher über Three.js.
// Ergebnis (Abstand, Punkt, Fläche) ist genau gleich wie bei Three.js.
// ==========================================================================
import * as THREE from 'three';

const _inv = new THREE.Matrix4();
const _ray = new THREE.Ray();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _p = new THREE.Vector3();
const _w = new THREE.Vector3();
const CELL_TARGET = 6;   // Dreiecke pro Zelle im Mittel

function buildGrid(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const sx = Math.max(1e-3, bb.max.x - bb.min.x);
  const sz = Math.max(1e-3, bb.max.z - bb.min.z);
  // Zellgrösse so, dass im Mittel wenige Dreiecke pro Zelle liegen
  const cells = Math.max(1, Math.min(4096, Math.round(triCount / CELL_TARGET)));
  const cs = Math.sqrt((sx * sz) / cells) || 1;
  const nx = Math.max(1, Math.min(256, Math.ceil(sx / cs)));
  const nz = Math.max(1, Math.min(256, Math.ceil(sz / cs)));
  const lists = Array.from({ length: nx * nz }, () => []);
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  for (let t = 0; t < triCount; t++) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const i = vi(t, k);
      const x = pos.getX(i), z = pos.getZ(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const i0 = Math.max(0, Math.floor(((x0 - bb.min.x) / sx) * nx));
    const i1 = Math.min(nx - 1, Math.floor(((x1 - bb.min.x) / sx) * nx));
    const j0 = Math.max(0, Math.floor(((z0 - bb.min.z) / sz) * nz));
    const j1 = Math.min(nz - 1, Math.floor(((z1 - bb.min.z) / sz) * nz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[j * nx + i].push(t);
  }
  return { bb, sx, sz, nx, nz, lists, vi };
}

/**
 * Collider-Mesh beschleunigen: senkrechte Strahlen nur noch gegen die
 * Dreiecke der Rasterzelle. Mehrfach-Aufruf ist harmlos.
 */
export function accelerateCollider(mesh) {
  if (!mesh || !mesh.isMesh || mesh.userData._fastRay) return;
  const geo = mesh.geometry;
  if (!geo || !geo.attributes.position || Array.isArray(mesh.material) || mesh.isSkinnedMesh || mesh.isInstancedMesh || geo.morphAttributes.position) return;
  mesh.userData._fastRay = true;
  const orig = mesh.raycast.bind(mesh);
  mesh.userData._slowRaycast = orig;   // zum Vergleichen im Test
  let grid = null;
  mesh.raycast = function (raycaster, intersects) {
    const mw = this.matrixWorld;
    _inv.copy(mw).invert();
    _ray.copy(raycaster.ray).applyMatrix4(_inv);
    // nur fast senkrecht nach unten (Bodenabfrage); sonst wie bisher
    if (_ray.direction.y > -0.999) { orig(raycaster, intersects); return; }
    if (!grid) grid = buildGrid(geo);
    const g = grid;
    const fx = (_ray.origin.x - g.bb.min.x) / g.sx;
    const fz = (_ray.origin.z - g.bb.min.z) / g.sz;
    if (fx < 0 || fx > 1 || fz < 0 || fz > 1) return;
    // ganz über/unter dem Modell? Strahl endet vor dem Modell
    const i = Math.min(g.nx - 1, Math.floor(fx * g.nx));
    const j = Math.min(g.nz - 1, Math.floor(fz * g.nz));
    const list = g.lists[j * g.nx + i];
    if (!list.length) return;
    const pos = geo.attributes.position;
    const side = this.material.side;
    for (let n = 0; n < list.length; n++) {
      const t = list[n];
      const ia = g.vi(t, 0), ib = g.vi(t, 1), ic = g.vi(t, 2);
      _a.fromBufferAttribute(pos, ia);
      _b.fromBufferAttribute(pos, ib);
      _c.fromBufferAttribute(pos, ic);
      const hit = side === THREE.BackSide
        ? _ray.intersectTriangle(_c, _b, _a, true, _p)
        : _ray.intersectTriangle(_a, _b, _c, side === THREE.FrontSide, _p);
      if (!hit) continue;
      _w.copy(_p).applyMatrix4(mw);
      const distance = raycaster.ray.origin.distanceTo(_w);
      if (distance < raycaster.near || distance > raycaster.far) continue;
      const normal = new THREE.Vector3();
      THREE.Triangle.getNormal(_a, _b, _c, normal);
      intersects.push({
        distance,
        point: _w.clone(),
        object: this,
        face: { a: ia, b: ib, c: ic, normal, materialIndex: 0 },
        faceIndex: t,
      });
    }
  };
}
