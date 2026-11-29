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
const CABLE_GAP = 2.3;     // halber Abstand der beiden Seile (m)

/**
 * Seilführung eines Lifts: Stationen und Stützen als Stützpunkte, das Seil
 * hängt dazwischen leicht durch. Die Stützen sind normal hoch (≥ 8 m) und
 * nur dort höher, wo das Gelände sonst zu nah ans Seil kommt.
 * path(t) gibt den Seilpunkt bei t (0 = Tal, 1 = Berg) in Weltkoordinaten.
 */
function makePath(def, heightAt, towers) {
  const a = def.base, b = def.top;
  const n = towers + 2;
  const sup = [];   // { t, x, d, g (Boden), y (Seil) }
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = a.x + (b.x - a.x) * t;
    const d = a.d + (b.d - a.d) * t;
    const g = heightAt(x, d);
    const end = i === 0 || i === n - 1;
    sup.push({ t, x, d, g, y: g + (end ? STATION_CABLE : TOWER_MIN) });
  }
  const minClear = def.clearance ?? 7;
  // Stützen anheben, bis das Seil überall genug Abstand zum Boden hat
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < n - 1; i++) {
      const A = sup[i], B = sup[i + 1];
      for (let k = 1; k < 12; k++) {
        const f = k / 12;
        const x = A.x + (B.x - A.x) * f, d = A.d + (B.d - A.d) * f;
        const y = A.y + (B.y - A.y) * f - SAG * 4 * f * (1 - f);
        const need = heightAt(x, d) + minClear - y;
        if (need > 0.05) {
          // beide Enden anheben (Stationen nicht)
          if (i > 0) { A.y += need * (1 - f) + 0.2; changed = true; }
          if (i + 1 < n - 1) { B.y += need * f + 0.2; changed = true; }
        }
      }
    }
    if (!changed) break;
  }
  const out = new THREE.Vector3();
  const path = (t, target = out) => {
    const tt = Math.min(1, Math.max(0, t)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(tt));
    const f = tt - i;
    const A = sup[i], B = sup[i + 1];
    return target.set(A.x + (B.x - A.x) * f, A.y + (B.y - A.y) * f - SAG * 4 * f * (1 - f), -(A.d + (B.d - A.d) * f));
  };
  return { path, sup };
}
const TOWER_MIN = 8.5;      // Seil über dem Boden an einer Stütze (m)
const STATION_CABLE = 5.2;  // Seil-Höhe in der Station
const SAG = 0.9;            // Durchhang zwischen zwei Stützen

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

  const towers = Math.max(2, def.towers || 8);
  const { path, sup } = makePath(def, heightAt, towers);
  const base = path(0, new THREE.Vector3());
  const top = path(1, new THREE.Vector3());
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

  // ---- Stützen (Mast, Traverse, Rollen) ----
  const postGeo = new THREE.CylinderGeometry(0.3, 0.42, 1, 8);
  const armGeo = new THREE.BoxGeometry(5.2, 0.3, 0.36);
  const wheelGeo = new THREE.BoxGeometry(0.5, 0.36, 2.2);
  const posts = new THREE.InstancedMesh(postGeo, metal, towers);
  const arms = new THREE.InstancedMesh(armGeo, metal, towers);
  const wheels = new THREE.InstancedMesh(wheelGeo, dark, towers * 2);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
  const one = new THREE.Vector3(1, 1, 1);
  const sideW = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  for (let i = 0; i < towers; i++) {
    const S = sup[i + 1];
    const h = S.y - S.g + 0.7;
    m.compose(new THREE.Vector3(S.x, S.g - 0.5 + (h + 0.5) / 2, -S.d), q, new THREE.Vector3(1, h + 0.5, 1));
    posts.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(S.x, S.y + 0.55, -S.d), q, one);
    arms.setMatrixAt(i, m);
    for (const sd of [-1, 1]) {
      m.compose(new THREE.Vector3(S.x, S.y + 0.15, -S.d).addScaledVector(sideW, sd * CABLE_GAP), q, one);
      wheels.setMatrixAt(i * 2 + (sd > 0 ? 1 : 0), m);
    }
  }
  for (const im of [posts, arms, wheels]) { im.castShadow = true; im.receiveShadow = true; group.add(im); }

  // ---- Seile (hin und zurück) als dünne Linien ----
  const pts = [];
  const pa = new THREE.Vector3(), pb = new THREE.Vector3();
  const SEG = (towers + 1) * 8;
  for (const sd of [-1, 1]) {
    for (let i = 0; i < SEG; i++) {
      path(i / SEG, pa).addScaledVector(sideW, sd * CABLE_GAP);
      path((i + 1) / SEG, pb).addScaledVector(sideW, sd * CABLE_GAP);
      pts.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: 0x1e232a })));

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
    const p = path(t, new THREE.Vector3()).addScaledVector(side, (i % 2 ? -1 : 1) * CABLE_GAP);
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
      pos: path(t, new THREE.Vector3()).addScaledVector(sideV, -CABLE_GAP),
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
