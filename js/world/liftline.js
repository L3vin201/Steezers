// ==========================================================================
// liftline.js – die Lifte am offenen Berg
//
// Ein Lift ist ein Datenobjekt in js/world/mountain.js (LIFTS): Talstation,
// Bergstation, Stützenzahl. Hier wird daraus die Anlage gebaut: zwei
// Stationen mit Dach, Stützen mit Traverse, zwei Seile und die Sessel.
// Fahren (einsteigen, hochfahren, aussteigen) kommt im nächsten Schritt –
// die Angaben dafür (Bahnlänge, Basis/Punkt oben, Sessel) liegen schon in
// userData.lifts.
//
// Alles statisch: Stützen und Seile werden zusammengefasst, die Sessel sind
// EIN InstancedMesh pro Lift (wenige Zeichnbefehle).
// ==========================================================================

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/** Punkt auf der Bahn: t = 0 Tal, 1 Berg (Weltkoordinaten) */
function pointOn(a, b, t, heightAt, lift) {
  const x = a.x + (b.x - a.x) * t;
  const d = a.d + (b.d - a.d) * t;
  const ground = heightAt(x, d);
  // Seil hängt zwischen den Stützen leicht durch (nur Optik)
  const sag = Math.sin(t * Math.PI) * (lift.sag || 0.6);
  return new THREE.Vector3(x, ground + lift.clearance + sag, -d);
}

function station(w, hgt, len, dark, accent) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, len), dark);
  body.position.y = hgt / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // Dach: flaches Satteldach aus zwei Platten
  const roofMat = accent;
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.28, len * 1.06), roofMat);
    p.position.set(s * w * 0.26, hgt + 0.5, 0);
    p.rotation.z = s * 0.22;
    p.castShadow = true;
    g.add(p);
  }
  // offene Vorderseite (Tor) andeuten
  const gate = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, hgt * 0.72, 0.2), accent);
  gate.position.set(0, hgt * 0.38, len / 2 + 0.05);
  g.add(gate);
  return g;
}

/** Ein Lift: Stationen, Stützen, Seile, Sessel */
export function buildLiftLine(def, { heightAt, mats }) {
  const group = new THREE.Group();
  group.name = `lift-${def.id}`;
  const dark = mats.liftDark || new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.85 });
  const metal = mats.liftMetal || new THREE.MeshStandardMaterial({ color: 0x8f98a6, roughness: 0.55, metalness: 0.35 });
  const accent = mats.liftAccent || new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.8 });
  const seatMat = mats.liftSeat || new THREE.MeshStandardMaterial({ color: 0x1d2a38, roughness: 0.9 });

  const lift = { clearance: def.clearance ?? 9.5, sag: def.sag ?? 0.5 };
  const base = pointOn(def.base, def.top, 0, heightAt, lift);
  const top = pointOn(def.base, def.top, 1, heightAt, lift);
  const dir = new THREE.Vector3().subVectors(top, base);
  const len = dir.length();
  const yaw = Math.atan2(dir.x, dir.z);

  // ---- Stationen ----
  const stBase = station(11, 7.2, 15, dark, accent);
  stBase.position.set(def.base.x, heightAt(def.base.x, def.base.d), -def.base.d);
  stBase.rotation.y = yaw;
  group.add(stBase);

  const stTop = station(11, 7.2, 15, dark, accent);
  stTop.position.set(def.top.x, heightAt(def.top.x, def.top.d), -def.top.d);
  stTop.rotation.y = yaw;
  group.add(stTop);

  // ---- Stützen ----
  const towers = Math.max(2, def.towers || 8);
  const postGeo = new THREE.CylinderGeometry(0.34, 0.46, 1, 6);
  const armGeo = new THREE.BoxGeometry(4.6, 0.28, 0.34);
  const posts = new THREE.InstancedMesh(postGeo, metal, towers);
  const arms = new THREE.InstancedMesh(armGeo, metal, towers);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  const scl = new THREE.Vector3();
  for (let i = 0; i < towers; i++) {
    const t = (i + 1) / (towers + 1);
    const x = def.base.x + (def.top.x - def.base.x) * t;
    const d = def.base.d + (def.top.d - def.base.d) * t;
    const gy = heightAt(x, d);
    const cableY = base.y + (top.y - base.y) * t;
    const h = cableY - gy + 1.2;
    scl.set(1, h, 1);
    m.compose(new THREE.Vector3(x, gy + h / 2, -d), q, scl);
    posts.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, cableY + 0.4, -d), q, new THREE.Vector3(1, 1, 1));
    arms.setMatrixAt(i, m);
  }
  posts.castShadow = true;
  arms.castShadow = true;
  group.add(posts, arms);

  // ---- Seile (zwei Linien: hin und zurück) ----
  const pts = [];
  for (const side of [-1, 1]) {
    const off = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(side * 1.15);
    for (let i = 0; i < 24; i++) {
      const t0 = i / 24;
      const t1 = (i + 1) / 24;
      const a = pointOn(def.base, def.top, t0, heightAt, lift).add(off);
      const b = pointOn(def.base, def.top, t1, heightAt, lift).add(off);
      pts.push(a.x, a.y, b.x, b.y, a.z, b.z);
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: 0x2a3038, transparent: true, opacity: 0.75 })));

  // ---- Sessel (ein InstancedMesh, ruhig am Seil verteilt) ----
  const chairs = Math.max(6, Math.round(len / 22));
  const chairGeo = (() => {
    const parts = [];
    const seat = new THREE.BoxGeometry(1.9, 0.16, 0.9);
    seat.translate(0, -2.5, 0);
    parts.push(seat);
    const back = new THREE.BoxGeometry(1.9, 0.9, 0.14);
    back.translate(0, -2.0, -0.38);
    parts.push(back);
    const hanger = new THREE.BoxGeometry(0.12, 2.4, 0.12);
    hanger.translate(0, -1.1, 0);
    parts.push(hanger);
    const merged = new THREE.BufferGeometry();
    // kleine Helfer: alle Teile in eine Geometrie (Position/Normal/UV)
    const pos = [];
    const nor = [];
    for (const g of parts) {
      const p = g.index ? g.toNonIndexed() : g;
      pos.push(...p.attributes.position.array);
      nor.push(...p.attributes.normal.array);
    }
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return merged;
  })();
  const seatMesh = new THREE.InstancedMesh(chairGeo, seatMat, chairs);
  seatMesh.castShadow = true;
  const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  for (let i = 0; i < chairs; i++) {
    const t = (i + 0.5) / chairs;
    const p = pointOn(def.base, def.top, t, heightAt, lift).addScaledVector(side, (i % 2 ? -1 : 1) * 1.15);
    m.compose(p, q, new THREE.Vector3(1, 1, 1));
    seatMesh.setMatrixAt(i, m);
  }
  group.add(seatMesh);

  const data = {
    id: def.id,
    name: def.name,
    base: new THREE.Vector3(def.base.x, heightAt(def.base.x, def.base.d), -def.base.d),
    top: new THREE.Vector3(def.top.x, heightAt(def.top.x, def.top.d), -def.top.d),
    board: new THREE.Vector3(def.base.x, heightAt(def.base.x, def.base.d), -def.base.d),
    exit: new THREE.Vector3(def.top.x, heightAt(def.top.x, def.top.d), -def.top.d),
    length: len,
    yaw,
    group,
  };
  // Schnittstelle wie beim Band-Lift (game.js: frameAt, setRide, makeChair …)
  const sideV = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const dirV = new THREE.Vector3().subVectors(top, base).setY(0).normalize();
  data.type = 'chair';
  data.mountain = true;
  data.rideLength = len;
  data.rideTime = Math.min(36, Math.max(16, len / 5.2));
  data.zone = data.base;
  data.zoneRadius = 10;
  data.makeChair = () => {
    const m = new THREE.Mesh(chairGeo, seatMat);
    m.castShadow = true;
    return m;
  };
  data.frameAt = (u) => {
    const t = Math.min(1, Math.max(0, u));
    return {
      pos: pointOn(def.base, def.top, t, heightAt, lift),
      yaw,
      dir: dirV,
      outward: sideV,
    };
  };
  data.setRide = () => {};
  data.near = (x, d, r) => {
    const px = x; const pd = d;
    const ax = def.base.x; const ad = def.base.d;
    const bx = def.top.x; const bd = def.top.d;
    const vx = bx - ax; const vd = bd - ad;
    const t = Math.min(1, Math.max(0, ((px - ax) * vx + (pd - ad) * vd) / (vx * vx + vd * vd)));
    return Math.hypot(px - (ax + vx * t), pd - (ad + vd * t)) < r + 3;
  };
  // Ausstieg: zwei Meter talwärts neben der Bergstation
  data.exit = data.top.clone().addScaledVector(dirV, -6);
  return data;
}

/** Alle Lifte des Berges (Daten aus mountain.js) */
export function buildMountainLifts(ctx, LIFTS) {
  const g = new THREE.Group();
  g.name = 'lifts';
  const lifts = [];
  for (const def of LIFTS) lifts.push(buildLiftLine(def, ctx));
  for (const l of lifts) g.add(l.group);
  g.userData.lifts = lifts;
  return g;
}
