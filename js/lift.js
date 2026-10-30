// ==========================================================================
// lift.js – Vierer-Sessellift neben der Piste
//
// Gerade Liftschneise von der Talstation (im Zielbereich) zur Bergstation
// (neben dem Start). Stahlmasten mit Querträger und Rollenbatterien, Auf- und
// Abseil mit leichtem Durchhang, Sessel mit Rückenlehne, Bügel und Fussraste,
// die ständig fahren. Die Stationen haben ein grosses Umlenkrad.
// Für die Liftfahrt des Spielers liefert der Lift die Bahn (rideAt).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOODS } from './lines.js';

const CABLE_OFF = 2.3;     // Abstand Seil ↔ Mastmitte (Auf- und Abseil)
const HANG = 2.5;          // Sitzfläche liegt so tief unter dem Seil
const TOWER_STEP = 52;     // Abstand der Masten (m)
const AMBIENT_SPEED = 4.5; // m/s der leeren Sessel

/** Ein Vierer-Sessel als eine Geometrie (Ursprung = Klemme am Seil, Blick nach +z) */
function chairGeometry() {
  const parts = [];
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  parts.push(box(0.35, 0.3, 0.5, 0, 0, 0));                 // Klemme
  parts.push(box(0.09, HANG - 0.2, 0.09, 0, -HANG / 2, 0));  // Gehänge
  parts.push(box(2.5, 0.09, 0.09, 0, -HANG + 0.95, -0.05));  // Querstange oben
  for (const x of [-1.2, 1.2]) parts.push(box(0.08, 1.0, 0.08, x, -HANG + 0.45, -0.05)); // Seitenrohre
  parts.push(box(2.5, 0.12, 0.62, 0, -HANG, 0.18));          // Sitzbank
  parts.push(box(2.5, 0.7, 0.1, 0, -HANG + 0.42, -0.12));    // Rückenlehne
  for (const x of [-1.2, 1.2]) parts.push(box(0.08, 0.08, 0.7, x, -HANG + 0.28, 0.2)); // Armlehnen
  parts.push(box(2.4, 0.06, 0.06, 0, -HANG + 1.0, 0.75));    // Bügel vorne oben
  for (const x of [-1.15, 1.15]) parts.push(box(0.06, 1.1, 0.06, x, -HANG + 0.45, 0.75)); // Bügelrohre
  parts.push(box(2.2, 0.06, 0.35, 0, -HANG - 0.55, 0.75));   // Fussraste
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

/**
 * @param {{ heightAt, centerX, halfAt, LINE, mats }} ctx
 */
export function buildLift({ heightAt, centerX, halfAt, LINE, mats }) {
  const group = new THREE.Group();
  const side = LINE.lift >= 0 ? 1 : -1;
  const accent = new THREE.Color(MOODS[LINE.mood].ui.a);

  // --- Lage: Talstation am Rand des Zielplatzes, Bergstation neben dem Start
  const dBase = LINE.finish + 58;
  const dTop = -34;
  const base = new THREE.Vector2(centerX(dBase) + side * (halfAt(dBase) - 13), dBase);
  const top = new THREE.Vector2(centerX(dTop) + side * (halfAt(dTop) + 9), dTop);
  // Schneise darf die Piste nicht schneiden: oberes Ende nach aussen schieben, bis frei
  const lineX = (d) => base.x + (top.x - base.x) * ((d - base.y) / (top.y - base.y));
  for (let k = 0; k < 300; k++) {
    let worst = 0;
    for (let d = 20; d < LINE.finish - 20; d += 6) worst = Math.max(worst, halfAt(d) + 9 - side * (lineX(d) - centerX(d)));
    if (worst <= 0) break;
    top.x += side * Math.min(worst, 3);
  }
  const at = (u) => new THREE.Vector2(base.x + (top.x - base.x) * u, base.y + (top.y - base.y) * u);
  const horiz = base.distanceTo(top);
  const dir2 = new THREE.Vector2(top.x - base.x, top.y - base.y).normalize(); // bergauf (in x/d)
  const dir3 = new THREE.Vector3(dir2.x, 0, -dir2.y);                          // in Weltkoordinaten
  const perp = new THREE.Vector3(-dir3.z, 0, dir3.x);                          // quer zur Schneise
  const yaw = Math.atan2(dir3.x, dir3.z);

  // --- Masten
  const steel = new THREE.MeshStandardMaterial({ color: 0x5b6068, roughness: 0.45, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.5, metalness: 0.4 });
  const towers = Math.max(4, Math.ceil(horiz / TOWER_STEP));
  const upPts = [];
  const downPts = [];
  for (let i = 0; i <= towers; i++) {
    const u = i / towers;
    const p = at(u);
    const ground = heightAt(p.x, p.y);
    const station = i === 0 || i === towers;
    const h = station ? 5.2 : 10 + 2 * Math.sin(i * 1.7);
    const pos = new THREE.Vector3(p.x, ground, -p.y);
    if (!station) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, h, 10), steel);
      pole.position.copy(pos).add(new THREE.Vector3(0, h / 2, 0));
      pole.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(CABLE_OFF * 2 + 1.2, 0.35, 0.45), steel);
      arm.position.copy(pos).add(new THREE.Vector3(0, h, 0));
      arm.rotation.y = yaw + Math.PI / 2;
      arm.castShadow = true;
      group.add(pole, arm);
      // Rollenbatterien an beiden Enden des Querträgers
      for (const s of [-1, 1]) {
        const sheave = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 2.4), dark);
        sheave.position.copy(pos).addScaledVector(perp, s * CABLE_OFF).add(new THREE.Vector3(0, h - 0.25, 0));
        sheave.rotation.y = yaw;
        group.add(sheave);
      }
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.6, 10), new THREE.MeshStandardMaterial({ color: 0x9a9a96, roughness: 0.9 }));
      foot.position.copy(pos).add(new THREE.Vector3(0, 0.1, 0));
      group.add(foot);
    }
    const cableY = ground + h - 0.35;
    upPts.push(new THREE.Vector3(p.x, cableY, -p.y).addScaledVector(perp, side * CABLE_OFF));
    downPts.push(new THREE.Vector3(p.x, cableY, -p.y).addScaledVector(perp, -side * CABLE_OFF));
  }

  // Seile mit leichtem Durchhang zwischen den Masten
  const sag = (pts) => {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let k = 0; k < 8; k++) {
        const t = k / 8;
        out.push(a.clone().lerp(b, t).add(new THREE.Vector3(0, -Math.sin(t * Math.PI) * 0.9, 0)));
      }
    }
    out.push(pts[pts.length - 1].clone());
    return out;
  };
  const up = sag(upPts);
  const down = sag(downPts);
  const cableMat = new THREE.LineBasicMaterial({ color: 0x1d1f24 });
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(up), cableMat));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(down), cableMat));

  // --- Stationen: Haus mit Satteldach, Umlenkrad, Einstiegsplattform
  const stationAt = (u, big) => {
    const p = at(u);
    const g = heightAt(p.x, p.y);
    const pos = new THREE.Vector3(p.x, g, -p.y);
    const sg = new THREE.Group();
    sg.position.copy(pos);
    sg.rotation.y = yaw + (u > 0.5 ? Math.PI : 0);
    const w = big ? 9 : 7;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 4.2, 7), mats.pine);
    body.position.set(0, 2.1, -7);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, w * 0.62, 2.4, 4, 1), mats.ink);
    roof.position.set(0, 5.4, -7);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 1.2);
    const snowRoof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.3, 7.6), new THREE.MeshStandardMaterial({ color: 0xf5f6fa, roughness: 0.9 }));
    snowRoof.position.set(0, 4.35, -7);
    // Terminal: Dach über dem Einstieg, Umlenkrad
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(CABLE_OFF * 2 + 3, 0.4, 6), dark);
    canopy.position.set(0, 6.2, 0.5);
    for (const s of [-1, 1]) for (const z of [-2, 2.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6.2, 0.3), steel);
      post.position.set(s * (CABLE_OFF + 1.3), 3.1, z);
      sg.add(post);
    }
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(CABLE_OFF, 0.18, 8, 32), dark);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(0, 4.85, 1.2);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.6, 12), new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 }));
    hub.position.set(0, 4.85, 1.2);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(CABLE_OFF * 2 + 4, 0.3, 7), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.85 }));
    deck.position.set(0, 0.12, 1.5);
    for (const m of [body, roof, canopy, wheel, deck]) { m.castShadow = true; m.receiveShadow = true; }
    sg.add(body, roof, snowRoof, canopy, wheel, hub, deck);
    group.add(sg);
    return pos;
  };
  const basePos = stationAt(0, true);
  const topPos = stationAt(1, false);

  // --- Sessel: umlaufend (hoch auf dem Aufseil, runter auf dem Abseil)
  const loop = [...up, ...[...down].reverse()];
  const lens = [0];
  for (let i = 1; i < loop.length; i++) lens.push(lens[i - 1] + loop[i].distanceTo(loop[i - 1]));
  const total = lens[lens.length - 1] + loop[0].distanceTo(loop[loop.length - 1]);
  loop.push(loop[0]);
  lens.push(total);
  const pointOnLoop = (s, out) => {
    let k = 1;
    while (k < lens.length - 1 && lens[k] < s) k++;
    const t = (s - lens[k - 1]) / Math.max(0.001, lens[k] - lens[k - 1]);
    return out.lerpVectors(loop[k - 1], loop[k], t);
  };
  const chairGeo = chairGeometry();
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.5, metalness: 0.3 });
  const COUNT = Math.round(total / 24);
  const chairs = new THREE.InstancedMesh(chairGeo, chairMat, COUNT);
  chairs.castShadow = true;
  chairs.frustumCulled = false;
  group.add(chairs);

  const m4 = new THREE.Matrix4();
  const qUp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const qDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI);
  const one = new THREE.Vector3(1, 1, 1);
  const pt = new THREE.Vector3();
  const upLen = lens[up.length - 1];
  let offset = 0;
  let hideNear = null; // Sessel, in dem der Spieler sitzt, ausblenden

  function update(dt) {
    offset = (offset + dt * AMBIENT_SPEED) % total;
    for (let i = 0; i < COUNT; i++) {
      const s = (offset + (i / COUNT) * total) % total;
      pointOnLoop(s, pt);
      const scale = hideNear && pt.distanceToSquared(hideNear) < 36 ? 0.0001 : 1;
      one.setScalar(scale);
      chairs.setMatrixAt(i, m4.compose(pt, s < upLen ? qUp : qDown, one));
    }
    chairs.instanceMatrix.needsUpdate = true;
  }
  update(0);

  // --- Liftfahrt des Spielers: auf dem Aufseil von der Tal- zur Bergstation
  const upCurveLens = [0];
  for (let i = 1; i < up.length; i++) upCurveLens.push(upCurveLens[i - 1] + up[i].distanceTo(up[i - 1]));
  const upTotal = upCurveLens[upCurveLens.length - 1];
  /** Klemme des eigenen Sessels bei Anteil u (0 = Tal, 1 = Berg) */
  function rideAt(u, out) {
    const s = Math.min(1, Math.max(0, u)) * upTotal;
    let k = 1;
    while (k < up.length - 1 && upCurveLens[k] < s) k++;
    const t = (s - upCurveLens[k - 1]) / Math.max(0.001, upCurveLens[k] - upCurveLens[k - 1]);
    return out.lerpVectors(up[k - 1], up[k], t);
  }

  // Einstieg: vor der Talstation, auf der Pistenseite
  const zone = basePos.clone().addScaledVector(dir3, -9).addScaledVector(perp, -side * 3);

  /** Liegt (x, d) in der Liftschneise? (für Bäume) */
  function near(x, d, r) {
    const p = new THREE.Vector2(x, d);
    const rel = p.clone().sub(base);
    const along = rel.dot(dir2);
    if (along < -20 || along > horiz + 20) return false;
    const off = Math.abs(rel.x * dir2.y - rel.y * dir2.x);
    return off < r + CABLE_OFF + 4;
  }

  return {
    group,
    update,
    near,
    rideAt,
    zone,
    zoneRadius: 9,
    basePos,
    topPos,
    yaw,
    dir: dir3,
    rideLength: upTotal,
    chairGeo,
    chairMat,
    setHidden(p) { hideNear = p; },
  };
}
