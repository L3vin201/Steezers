// ==========================================================================
// lift.js – moderne Sechser-Sesselbahn neben der Piste
//
// Gerade Liftschneise von der Talstation (im Zielbereich) zur Bergstation
// (neben dem Start). Helle, konische Rohrmasten mit runden Querträgern und
// Rollenbatterien, Seil mit Durchhang, Sessel mit Polstern in der Parkfarbe,
// geschwungenem Gehänge und getönter Haube (Bubble). Stationen mit weisser
// Haube über dem Umlenkrad, Betonplattform und Glasgebäude.
// Für die Liftfahrt des Spielers liefert der Lift die Bahn (rideAt).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MOODS } from './lines.js';

const CABLE_OFF = 2.3;     // Abstand Seil ↔ Mastmitte (Auf- und Abseil)
const HANG = 2.5;          // Sitzfläche liegt so tief unter dem Seil
const TOWER_STEP = 52;     // Abstand der Masten (m)
const AMBIENT_SPEED = 4.5; // m/s der leeren Sessel

// Bauteile eines Sessels, je Material eine Geometrie (Ursprung = Klemme am
// Seil, Blick nach +z). Sitze und Lehnen bekommen die Farbe des Parks.
const SEATS = 6;
const SEAT_W = 0.5;
function chairParts() {
  const frame = [];
  const pads = [];
  const glass = [];
  const rb = (w, h, d, r, x, y, z, rx = 0) => {
    const g = new RoundedBoxGeometry(w, h, d, 2, r).toNonIndexed();
    if (rx) g.rotateX(rx);
    return g.translate(x, y, z);
  };
  // Klemme und geschwungenes Gehänge (Rohr hinter der Lehne nach unten)
  frame.push(rb(0.42, 0.34, 0.75, 0.08, 0, 0, 0));
  const hanger = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.1, 0),
    new THREE.Vector3(0, -0.8, -0.2),
    new THREE.Vector3(0, -1.7, -0.62),
    new THREE.Vector3(0, -HANG + 0.55, -0.55),
  ]);
  frame.push(new THREE.TubeGeometry(hanger, 16, 0.07, 8, false).toNonIndexed());
  const width = SEATS * SEAT_W + 0.2;
  // Rahmen: Querrohr hinter den Lehnen, Seitenteile, Bügel, Fussraste
  frame.push(new THREE.CylinderGeometry(0.05, 0.05, width, 8).toNonIndexed().rotateZ(Math.PI / 2).translate(0, -HANG + 0.55, -0.5));
  for (const x of [-width / 2, width / 2]) {
    frame.push(rb(0.08, 0.7, 0.75, 0.03, x, -HANG + 0.25, 0.05));
    frame.push(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 6).toNonIndexed().translate(x, -HANG + 0.4, 0.78));
  }
  frame.push(new THREE.CylinderGeometry(0.04, 0.04, width, 8).toNonIndexed().rotateZ(Math.PI / 2).translate(0, -HANG + 1.02, 0.78));
  frame.push(rb(width - 0.1, 0.06, 0.4, 0.02, 0, -HANG - 0.55, 0.85));
  // Gepolsterte Einzelsitze und Lehnen
  for (let i = 0; i < SEATS; i++) {
    const x = (i - (SEATS - 1) / 2) * SEAT_W;
    pads.push(rb(SEAT_W - 0.05, 0.14, 0.58, 0.05, x, -HANG, 0.2));
    pads.push(rb(SEAT_W - 0.07, 0.6, 0.12, 0.05, x, -HANG + 0.38, -0.32, -0.18));
  }
  // Wetterschutzhaube: halbe Röhre über den Sitzen (hochgeklappt)
  const bubble = new THREE.CylinderGeometry(1.15, 1.15, width + 0.15, 28, 1, true, -Math.PI * 0.15, Math.PI * 0.95);
  bubble.rotateZ(Math.PI / 2);
  bubble.translate(0, -HANG + 0.5, 0.05);
  glass.push(bubble.toNonIndexed());
  const merge = (list) => mergeGeometries(list.map((g) => { g.deleteAttribute('uv'); return g; }));
  return { frame: merge(frame), pads: merge(pads), glass: merge(glass) };
}

/**
 * Einstiegsbereich vor der Talstation: farbige Fläche auf dem Schnee mit
 * pulsierendem Rand und Pfeilen. Wer hineinfährt, sitzt im Lift.
 * Die Fläche folgt dem Gelände (Ecken aus heightAt).
 */
function buildZone(center, R, accent, heightAt, toward) {
  const g = new THREE.Group();
  const lay = (geo, lift) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = center.x + p.getX(i);
      const z = center.z + p.getZ(i);
      p.setY(i, heightAt(x, -z) + lift - center.y);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const mat = (opacity) => new THREE.MeshBasicMaterial({
    color: accent, transparent: true, opacity, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const fillGeo = new THREE.CircleGeometry(R, 64, 0, Math.PI * 2);
  fillGeo.rotateX(-Math.PI / 2);
  const fill = new THREE.Mesh(lay(fillGeo, 0.06), mat(0.26));
  const ringGeo = new THREE.RingGeometry(R - 0.7, R, 96, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(lay(ringGeo, 0.08), mat(0.7));
  // Pfeile (Chevrons) Richtung Station
  const shapes = [];
  for (let i = 0; i < 3; i++) {
    const sh = new THREE.Shape();
    const z = 3 - i * 3.2;
    sh.moveTo(-2.4, z + 1.2);
    sh.lineTo(0, z - 1.2);
    sh.lineTo(2.4, z + 1.2);
    sh.lineTo(2.4, z + 2.2);
    sh.lineTo(0, z - 0.2);
    sh.lineTo(-2.4, z + 2.2);
    shapes.push(sh);
  }
  const arrowGeo = new THREE.ShapeGeometry(shapes);
  arrowGeo.rotateX(-Math.PI / 2);
  arrowGeo.rotateY(Math.atan2(toward.x - center.x, toward.z - center.z)); // Spitzen zur Station
  const arrows = new THREE.Mesh(lay(arrowGeo, 0.1), mat(0.6));
  arrows.material.color = new THREE.Color(0xffffff).lerp(accent, 0.25);
  g.add(fill, ring, arrows);
  for (const m of [fill, ring, arrows]) m.renderOrder = 2;
  g.position.copy(center);
  g.userData = { fill, ring, arrows };
  return g;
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

  // --- Masten: helle, konische Rohre mit rundem Querträger und Rollenbatterien
  const steel = new THREE.MeshStandardMaterial({ color: 0xd7dade, roughness: 0.35, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.45, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b8b2, roughness: 0.95 });
  const towers = Math.max(4, Math.ceil(horiz / TOWER_STEP));
  const upPts = [];
  const downPts = [];
  for (let i = 0; i <= towers; i++) {
    const u = i / towers;
    const p = at(u);
    const ground = heightAt(p.x, p.y);
    const station = i === 0 || i === towers;
    const h = station ? 5.2 : 11 + 2 * Math.sin(i * 1.7);
    const pos = new THREE.Vector3(p.x, ground, -p.y);
    if (!station) {
      const tg = new THREE.Group();
      tg.position.copy(pos);
      tg.rotation.y = yaw;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.62, h, 16), steel);
      pole.position.y = h / 2;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.35, 16), accentMat);
      collar.position.y = 1.2;
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, CABLE_OFF * 2 + 0.4, 6, 12), steel);
      arm.rotation.z = Math.PI / 2;
      arm.position.y = h;
      const head = new THREE.Mesh(new RoundedBoxGeometry(1.1, 1.0, 1.1, 2, 0.2), steel);
      head.position.y = h - 0.1;
      tg.add(pole, collar, arm, head);
      // Rollenbatterien: Träger + sichtbare Rollen
      for (const s2 of [-1, 1]) {
        const beam = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.32, 3.2, 2, 0.1), dark);
        beam.position.set(s2 * CABLE_OFF, h - 0.32, 0);
        tg.add(beam);
        for (const z of [-1.2, -0.4, 0.4, 1.2]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 12), dark);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(s2 * CABLE_OFF + s2 * 0.2, h - 0.42, z);
          tg.add(wheel);
        }
      }
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.45, 0.8, 16), concrete);
      foot.position.y = 0.1;
      tg.add(foot);
      tg.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      group.add(tg);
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

  // --- Stationen: weisse Haube über dem Umlenkrad auf zwei Stützen,
  // Betonplattform mit Einstieg, Glasgebäude mit Holzwand und flachem Dach
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.35, metalness: 0.1 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x9fb8cc, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.55, clearcoat: 1 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.8 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.85 });
  const stationAt = (u, big) => {
    const p = at(u);
    const g = heightAt(p.x, p.y);
    const pos = new THREE.Vector3(p.x, g, -p.y);
    const sg = new THREE.Group();
    sg.position.copy(pos);
    // +z der Station zeigt auf die Strecke
    sg.rotation.y = yaw + (u > 0.5 ? Math.PI : 0);
    const sc = big ? 1 : 0.85;
    // Betonplattform (unten etwas eingegraben, damit sie am Hang nicht schwebt)
    const plinth = new THREE.Mesh(new RoundedBoxGeometry(CABLE_OFF * 2 + 9, 1.6, 15, 2, 0.2), concrete);
    plinth.position.set(0, -0.5, -2);
    // Einstiegsband zwischen den Seilen
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(CABLE_OFF * 2 + 1.5, 0.08, 6), rubber);
    carpet.position.set(0, 0.34, 2.5);
    // Leuchtende Kanten in der Parkfarbe markieren das Band
    for (const sx of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 6), accentMat);
      edge.position.set(sx * (CABLE_OFF + 0.75), 0.35, 2.5);
      carpet.add(edge);
      edge.position.sub(carpet.position);
    }
    // Zwei Stützen + aerodynamische Haube über dem Umlenkrad
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 5, 12), dark);
      col.position.set(sx * 1.6, 2.5, -3.2);
      sg.add(col);
    }
    const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), white);
    hood.scale.set(CABLE_OFF + 1.6, 1.25, 4.6);
    hood.position.set(0, 5.6, -0.8);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 40), accentMat);
    stripe.rotation.x = Math.PI / 2;
    stripe.scale.set(CABLE_OFF + 1.62, 4.62, 1);
    stripe.position.set(0, 5.45, -0.8);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(CABLE_OFF + 0.6, CABLE_OFF + 0.6, 0.5, 32), dark);
    skirt.scale.set(1, 1, 1.6);
    skirt.position.set(0, 4.65, -0.8);
    // Gebäude: Glasfront, Holzwand, flaches Dach mit Schnee
    const bx = -(CABLE_OFF + 6.5) * side * (u > 0.5 ? -1 : 1);
    const house = new THREE.Group();
    house.position.set(bx, 0.3, -3);
    house.scale.setScalar(sc);
    const glassBox = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 6), glassMat);
    glassBox.position.y = 1.7;
    const back = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 0.4), wood);
    back.position.set(0, 1.7, -3);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.2, 6.2), dark);
    frameTop.position.y = 3.45;
    for (const [x, z] of [[-3.5, 3], [3.5, 3], [-3.5, -3], [3.5, -3], [0, 3]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.4, 0.15), dark);
      post.position.set(x, 1.7, z);
      house.add(post);
    }
    const roof = new THREE.Mesh(new RoundedBoxGeometry(9, 0.4, 8, 2, 0.12), white);
    roof.position.set(0, 3.75, 0.3);
    const snowCap = new THREE.Mesh(new RoundedBoxGeometry(8.6, 0.25, 7.6, 2, 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
    snowCap.position.set(0, 4.05, 0.3);
    house.add(glassBox, back, frameTop, roof, snowCap);
    sg.add(plinth, carpet, hood, stripe, skirt, house);
    sg.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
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
  const parts = chairParts();
  const chairMats = {
    frame: new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.35, metalness: 0.6 }),
    pads: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.7 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x7fa6d6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }),
  };
  const COUNT = Math.round(total / 26);
  const layers = ['frame', 'pads', 'glass'].map((k) => {
    const im = new THREE.InstancedMesh(parts[k], chairMats[k], COUNT);
    im.castShadow = k !== 'glass';
    im.frustumCulled = false;
    group.add(im);
    return im;
  });
  /** Ein einzelner Sessel (für die Liftfahrt des Spielers) */
  const makeChair = () => {
    const g = new THREE.Group();
    for (const k of ['frame', 'pads', 'glass']) {
      const m = new THREE.Mesh(parts[k], chairMats[k]);
      m.castShadow = k !== 'glass';
      g.add(m);
    }
    return g;
  };

  const m4 = new THREE.Matrix4();
  const qUp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const qDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI);
  const one = new THREE.Vector3(1, 1, 1);
  const pt = new THREE.Vector3();
  const upLen = lens[up.length - 1];
  let offset = 0;
  let hideNear = null; // Sessel, in dem der Spieler sitzt, ausblenden

  let zoneT = 0;
  function update(dt) {
    zoneT += dt;
    const zm = group.userData.zone;
    if (zm) {
      zm.ring.material.opacity = 0.55 + Math.sin(zoneT * 3) * 0.3;
      zm.fill.material.opacity = 0.38 + Math.sin(zoneT * 3) * 0.08;
      zm.arrows.material.opacity = 0.5 + Math.sin(zoneT * 3 - 1) * 0.35;
    }
    offset = (offset + dt * AMBIENT_SPEED) % total;
    for (let i = 0; i < COUNT; i++) {
      const s = (offset + (i / COUNT) * total) % total;
      pointOnLoop(s, pt);
      const scale = hideNear && pt.distanceToSquared(hideNear) < 36 ? 0.0001 : 1;
      one.setScalar(scale);
      m4.compose(pt, s < upLen ? qUp : qDown, one);
      for (const im of layers) im.setMatrixAt(i, m4);
    }
    for (const im of layers) im.instanceMatrix.needsUpdate = true;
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
  const ZONE_R = 13;
  const zone = basePos.clone().addScaledVector(dir3, -4).addScaledVector(perp, side * 21);
  const zoneMesh = buildZone(zone, ZONE_R, accent, heightAt, basePos);
  group.add(zoneMesh);
  group.userData.zone = zoneMesh.userData;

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
    zoneRadius: ZONE_R,
    basePos,
    topPos,
    yaw,
    dir: dir3,
    outward: perp.clone().multiplyScalar(side), // Seite des Aufseils (weg von der Mastmitte)
    rideLength: upTotal,
    makeChair,
    hang: HANG,
    setHidden(p) { hideNear = p; },
  };
}
