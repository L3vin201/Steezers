// ==========================================================================
// lift.js – Vierer-Sesselbahn neben der Piste
//
// Die Bahn folgt dem Pistenrand in geraden Abschnitten (an den Knicken
// stehen Winkelmasten) von der Talstation im Zielbereich bis zur
// Bergstation direkt neben dem Start. Die Masthöhen werden aus dem Gelände
// berechnet: Seil und Sessel bleiben überall frei über dem Schnee.
// Schlankes, sauberes Design: konische Stahlmasten, schmale Querträger mit
// Rollenbatterien, Vierersessel mit Polstern in der Parkfarbe, Stationen
// mit flacher weisser Haube über dem Umlenkrad.
// Alle Sessel laufen gemeinsam am Seil. Fährt der Spieler mit, sitzt er in
// einem der Sessel: die ganze Bahn läuft dann in seinem Tempo (niemand
// überholt).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MOODS } from './lines.js';

const CABLE_OFF = 2.0;     // Abstand Seil ↔ Mastmitte (Auf- und Abseil)
const HANG = 2.5;          // Sitzfläche liegt so tief unter dem Seil
const MAX_SPAN = 46;       // grösster Abstand zwischen zwei Masten (m)
const STATION_H = 5.2;     // Seilhöhe in den Stationen
const CLEAR = 3;           // Mindestabstand Ski ↔ Schnee unter den Sesseln
const AMBIENT_SPEED = 4.5; // m/s, wenn niemand mitfährt
const SIDE_GAP = 8;        // Abstand der Bahn vom Pistenrand

// Sessel: je Material eine Geometrie (Ursprung = Klemme am Seil, Blick nach +z)
const SEATS = 4;
const SEAT_W = 0.56;
// lite = vereinfachte Sessel für die vielen Sessel am Seil (aus der Ferne sieht man
// keine Rundungen; vorher ~3800 Dreiecke pro Sessel × ~100 Sessel, auch im Schatten).
// Der eigene Sessel bei der Liftfahrt bleibt detailliert.
function chairParts(lite = false) {
  const frame = [];
  const pads = [];
  const rb = (w, h, d, r, x, y, z, rx = 0) => {
    const g = lite ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, r);
    if (rx) g.rotateX(rx);
    return g.translate(x, y, z);
  };
  const rod = (a, b, r = 0.03) => {
    const v = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.CylinderGeometry(r, r, v.length(), lite ? 5 : 8, 1, lite);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()));
    return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const width = SEATS * SEAT_W;
  const w2 = width / 2;
  const yBack = -HANG + 0.78;
  // Klemme, schlankes Gehänge (leicht nach hinten gebogen)
  frame.push(rb(0.2, 0.18, 0.46, 0.05, 0, 0, 0));
  const hanger = new THREE.CatmullRomCurve3([V(0, -0.08, 0), V(0, -0.9, -0.12), V(0, yBack, -0.42)]);
  frame.push(new THREE.TubeGeometry(hanger, lite ? 5 : 12, 0.045, lite ? 5 : 8, false));
  // Rückenrohr, Seitenbügel (L-Form) und Sitzrahmen
  frame.push(rod(V(-w2, yBack, -0.42), V(w2, yBack, -0.42), 0.035));
  for (const x of [-w2, w2]) {
    frame.push(rod(V(x, yBack, -0.42), V(x, -HANG - 0.04, -0.34)));
    frame.push(rod(V(x, -HANG - 0.04, -0.34), V(x, -HANG - 0.04, 0.34)));
    // Schutzbügel (unten) mit Fussraste
    frame.push(rod(V(x, yBack, -0.42), V(x, -HANG + 0.55, 0.6), 0.025));
  }
  frame.push(rod(V(-w2, -HANG + 0.55, 0.6), V(w2, -HANG + 0.55, 0.6), 0.025));
  for (const x of [-0.5, 0.5]) frame.push(rod(V(x, -HANG + 0.55, 0.6), V(x, -HANG - 0.5, 0.72), 0.022));
  frame.push(rb(width * 0.7, 0.035, 0.22, 0.012, 0, -HANG - 0.52, 0.76));
  frame.push(rb(width, 0.04, 0.66, 0.015, 0, -HANG - 0.06, 0));
  // Polster
  for (let i = 0; i < SEATS; i++) {
    const x = (i - (SEATS - 1) / 2) * SEAT_W;
    pads.push(rb(SEAT_W - 0.06, 0.08, 0.56, 0.035, x, -HANG, 0.02));
    pads.push(rb(SEAT_W - 0.06, 0.5, 0.07, 0.03, x, -HANG + 0.34, -0.36, -0.14));
  }
  const merge = (list) => mergeGeometries(list.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
  return { frame: merge(frame), pads: merge(pads) };
}

// Schlepplift-Bügel: Federgehäuse am Seil (frame), Seil als Einheits-Stange
// nach unten (rod, wird pro Bügel in der Länge skaliert), T-Bügel (pads)
/** Höhe des T-Bügels über dem Schnee auf der Bergfahrt (hinter den Oberschenkeln) */
export const TBAR_BAR_Y = 0.74;

function tbarParts() {
  const housing = new RoundedBoxGeometry(0.28, 0.5, 0.36, 2, 0.08).translate(0, -0.3, 0);
  const clamp = new THREE.BoxGeometry(0.12, 0.16, 0.3).translate(0, 0.02, 0);
  const rod = new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, -0.5, 0);
  const bar = new THREE.CylinderGeometry(0.045, 0.045, 1.1, 10).rotateZ(Math.PI / 2);
  const stem = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8).translate(0, 0.25, 0);
  const merge = (list) => mergeGeometries(list.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
  return { frame: merge([housing, clamp]), pads: merge([bar, stem]), rod: merge([rod]) };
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
export function buildLift({ heightAt, centerX, halfAt, LINE }) {
  if (LINE.liftType === 'elevator') return buildElevator({ heightAt, centerX, halfAt, LINE });
  const group = new THREE.Group();
  const side = LINE.lift >= 0 ? 1 : -1;
  // Schlepplift: ein Seil auf beiden Seiten eines schlanken Masts, Bügel
  // ziehen die Fahrer über den Schnee (statt Sessel in der Luft)
  const TBAR = LINE.liftType === 'tbar';
  const OFF = TBAR ? 1.3 : CABLE_OFF;
  const ridge = LINE.id === 'skyridge';
  const accent = new THREE.Color(ridge ? 0x259da6 : MOODS[LINE.mood].ui.a);

  // ------------------------------------------------------------------------
  // Trasse: Talstation am Rand des Zielplatzes, Bergstation direkt neben dem
  // Start. Dazwischen gerade Abschnitte entlang des Pistenrands; wo ein
  // Abschnitt der Piste zu nahe kommt, wird ein Winkelmast eingefügt.
  // (x, d) in Pistenkoordinaten, d = Distanz bergab.
  // ------------------------------------------------------------------------
  const dBase = LINE.finish + 58;
  const dTop = -30;
  // Wald (Timberline): Lift weiter weg, damit zwischen Piste und Lift-Schneise Bäume stehen
  const forest = LINE.sides === 'forest';
  const gap = LINE.liftGap ?? (forest ? 17 : SIDE_GAP);   // Old Town: hinter den Häusern
  const edgeX = (d) => centerX(d) + side * (halfAt(d) + gap);
  const base = new THREE.Vector2(centerX(dBase) + side * (halfAt(dBase) - 13), dBase);
  const top = new THREE.Vector2(centerX(dTop) + side * (halfAt(dTop) + (LINE.liftGap ?? (forest ? 17 : 10))), dTop);
  // Abstand einer Strecke zur Piste (negativ = zu nahe)
  const worst = (a, b) => {
    let w = { gap: 1e9, d: 0 };
    const lo = Math.max(Math.min(a.y, b.y), 15);
    const hi = Math.min(Math.max(a.y, b.y), LINE.finish - 10);
    for (let d = lo; d <= hi; d += 4) {
      const t = (d - a.y) / (b.y - a.y);
      const x = a.x + (b.x - a.x) * t;
      const gap = side * (x - centerX(d)) - (halfAt(d) + (LINE.liftGap ? LINE.liftGap - 3 : forest ? 14 : 5));
      if (gap < w.gap) w = { gap, d };
    }
    return w;
  };
  let ctrl = [base, top];
  for (let it = 0; it < 40; it++) {
    let changed = false;
    const next = [ctrl[0]];
    for (let i = 1; i < ctrl.length; i++) {
      const a = ctrl[i - 1];
      const b = ctrl[i];
      const w = worst(a, b);
      // auch kurze Abschnitte teilen: breite Pistenteile (wide) sonst angeschnitten
      if (w.gap < 0 && Math.abs(a.y - b.y) > 10) {
        next.push(new THREE.Vector2(edgeX(w.d), w.d));
        changed = true;
      }
      next.push(b);
    }
    ctrl = next;
    if (!changed) break;
  }

  // Masten entlang der Trasse (Stationen, Winkelmasten, Streckenmasten)
  const posts = []; // { p: Vector2, kind, dir2, h }
  for (let i = 0; i < ctrl.length - 1; i++) {
    const a = ctrl[i];
    const b = ctrl[i + 1];
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / MAX_SPAN));
    for (let k = 0; k < n; k++) {
      posts.push({ p: a.clone().lerp(b, k / n), kind: k === 0 ? (i === 0 ? 'station' : 'angle') : 'tower' });
    }
  }
  posts.push({ p: top.clone(), kind: 'station' });
  // Kurz vor jeder Station ein Mast, damit das Seil nicht in den Hang hängt
  for (const [i, j] of [[0, 1], [posts.length - 1, posts.length - 2]]) {
    const st = posts[i].p;
    const nb = posts[j].p;
    if (st.distanceTo(nb) > 26) {
      const p = st.clone().add(nb.clone().sub(st).setLength(13));
      posts.splice(Math.max(i, j), 0, { p, kind: 'tower' });
    }
  }
  // Richtung je Mast: Mittel aus ein- und auslaufendem Abschnitt
  for (let i = 0; i < posts.length; i++) {
    const prev = posts[Math.max(0, i - 1)].p;
    const next = posts[Math.min(posts.length - 1, i + 1)].p;
    const d2 = next.clone().sub(prev).normalize();
    posts[i].dir2 = d2;
  }
  const world = (p) => new THREE.Vector3(p.x, heightAt(p.x, p.y), -p.y);
  const dir3Of = (d2) => new THREE.Vector3(d2.x, 0, -d2.y);
  const perpOf = (d3) => new THREE.Vector3(-d3.z, 0, d3.x);
  for (const q of posts) {
    q.ground = heightAt(q.p.x, q.p.y);
    q.h = q.kind === 'station' ? STATION_H : TBAR ? 6.5 : 9;
    q.dir3 = dir3Of(q.dir2);
    q.perp = perpOf(q.dir3);
  }

  // Masthöhen aus dem Gelände: unter jedem Sessel (auf beiden Seilen) muss
  // überall genug Platz sein. Fehlt etwas, werden die Masten angehoben.
  const SAG = 0.9;
  const groundUnder = (x, d, perp) => Math.max(
    heightAt(x + perp.x * OFF, d - perp.z * OFF),
    heightAt(x - perp.x * OFF, d + perp.z * OFF),
    heightAt(x, d),
  );
  for (let it = 0; it < 12; it++) {
    let ok = true;
    for (let i = 0; i < posts.length - 1; i++) {
      const A = posts[i];
      const B = posts[i + 1];
      for (let k = 1; k < 12; k++) {
        const t = k / 12;
        // direkt an der Station hängen die Sessel tief (Ein-/Ausstieg)
        if ((A.kind === 'station' && t < 0.45) || (B.kind === 'station' && t > 0.55)) continue;
        const x = A.p.x + (B.p.x - A.p.x) * t;
        const d = A.p.y + (B.p.y - A.p.y) * t;
        const cable = (A.ground + A.h) * (1 - t) + (B.ground + B.h) * t - Math.sin(t * Math.PI) * SAG;
        const need = groundUnder(x, d, A.perp) + (TBAR ? 4.3 : CLEAR + HANG + 0.6);
        const def = need - cable;
        if (def <= 0.01) continue;
        ok = false;
        // nur Streckenmasten anheben (Stationen bleiben, wie sie sind)
        const wa = A.kind === 'station' ? 0 : 1 - t;
        const wb = B.kind === 'station' ? 0 : t;
        const sum = Math.max(0.2, wa + wb);
        if (wa) A.h = Math.min(26, A.h + def * (wa / sum) / Math.max(0.3, 1 - t) * 0.6 + 0.05);
        if (wb) B.h = Math.min(26, B.h + def * (wb / sum) / Math.max(0.3, t) * 0.6 + 0.05);
      }
    }
    if (ok) break;
  }

  // ------------------------------------------------------------------------
  // Masten: alle Masten zusammen in wenige Meshes (Stahl, Dunkel, Beton, Akzent)
  // ------------------------------------------------------------------------
  const steel = new THREE.MeshStandardMaterial({ color: ridge ? 0x758a9a : 0xc9ced4, roughness: 0.4, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.5, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb4b3ad, roughness: 0.95 });
  const parts = { steel: [], dark: [], accent: [], concrete: [] };
  const place = (geo, list, pos, yaw, x = 0, y = 0, z = 0) => {
    geo.translate(x, y, z);
    geo.rotateY(yaw);
    geo.translate(pos.x, pos.y, pos.z);
    parts[list].push(geo.index ? geo.toNonIndexed() : geo);
  };
  for (const q of posts) {
    if (q.kind === 'station') continue;
    const pos = world(q.p);
    const yaw = Math.atan2(q.dir3.x, q.dir3.z);
    const h = q.h;
    const angle = q.kind === 'angle';
    // konischer Mast, Akzentring, Querträger, Kopf
    place(new THREE.CylinderGeometry(angle ? 0.3 : 0.22, angle ? 0.46 : 0.36, h, 14), 'steel', pos, yaw, 0, h / 2, 0);
    place(new THREE.CylinderGeometry(0.39, 0.39, ridge ? 0.38 : 0.14, 14), 'accent', pos, yaw, 0, 1.0, 0);
    if (ridge) place(new THREE.BoxGeometry(OFF * 2 + 0.54, 0.12, 0.36), 'accent', pos, yaw, 0, h + 0.12, 0);
    place(new THREE.BoxGeometry(OFF * 2 + 0.5, 0.24, 0.3), 'steel', pos, yaw, 0, h, 0);
    place(new THREE.BoxGeometry(0.5, 0.42, 0.5), 'steel', pos, yaw, 0, h + 0.05, 0);
    // Rollenbatterien unter dem Seil
    for (const s2 of [-1, 1]) {
      place(new THREE.BoxGeometry(0.1, 0.14, angle ? 3.2 : 2.4), 'dark', pos, yaw, s2 * OFF, h - 0.24, 0);
      const zs = angle ? [-1.2, -0.6, 0, 0.6, 1.2] : [-0.9, -0.3, 0.3, 0.9];
      for (const z of zs) {
        const w = new THREE.CylinderGeometry(0.14, 0.14, 0.07, 12);
        w.rotateZ(Math.PI / 2);
        place(w, 'dark', pos, yaw, s2 * OFF + s2 * 0.09, h - 0.34, z);
      }
    }
    // Fundament
    place(new THREE.BoxGeometry(1.2, 0.6, 1.2), 'concrete', pos, yaw, 0, 0.0, 0);
  }
  for (const [k, mat] of [['steel', steel], ['dark', dark], ['accent', accentMat], ['concrete', concrete]]) {
    if (!parts[k].length) continue;
    const m = new THREE.Mesh(mergeGeometries(parts[k]), mat);
    m.castShadow = true;
    m.receiveShadow = k === 'concrete';
    group.add(m);
  }

  // ------------------------------------------------------------------------
  // Seile mit leichtem Durchhang
  // ------------------------------------------------------------------------
  const cablePts = (sgn) => {
    const tops = posts.map((q) => new THREE.Vector3(q.p.x, q.ground + q.h - 0.35, -q.p.y).addScaledVector(q.perp, sgn * OFF));
    const out = [tops[0]];
    for (let i = 1; i < tops.length; i++) {
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        const p = tops[i - 1].clone().lerp(tops[i], t);
        if (k < 8) p.y -= Math.sin(t * Math.PI) * SAG;
        out.push(p);
      }
    }
    return out;
  };
  const up = cablePts(side);
  const down = cablePts(-side);
  const cableMat = new THREE.LineBasicMaterial({ color: 0x1d1f24 });
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(up), cableMat));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(down), cableMat));

  // ------------------------------------------------------------------------
  // Stationen: Betonplattform, Einstiegsband, flache weisse Haube über dem
  // Umlenkrad auf zwei schlanken Stützen, kleines Glas-Kassenhäuschen
  // ------------------------------------------------------------------------
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.35, metalness: 0.1 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x9fb8cc, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.5 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.85 });
  const stationAt = (q, isTop) => {
    const pos = world(q.p);
    const sg = new THREE.Group();
    sg.position.copy(pos);
    // +z der Station zeigt auf die Strecke
    sg.rotation.y = Math.atan2(q.dir3.x, q.dir3.z) + (isTop ? Math.PI : 0);
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); sg.add(m); return m; };
    if (TBAR) {
      // Schlepplift-Station: Umlenkrad auf einem Stahlgestell, unten mit
      // Antriebshaus und Hütte für den Liftwart
      const ch = STATION_H - 0.35;
      add(new THREE.BoxGeometry(OFF * 2 + 3, 0.5, 6), concrete, 0, 0, -1.5);
      for (const sx of [-1, 1]) {
        const leg = add(new THREE.CylinderGeometry(0.16, 0.22, ch + 0.4, 10), steel, sx * 0.9, (ch + 0.4) / 2, -2.4);
        leg.rotation.z = sx * 0.12;
      }
      add(new THREE.BoxGeometry(2.4, 0.3, 0.3), steel, 0, ch + 0.3, -2.4);
      add(new THREE.CylinderGeometry(OFF + 0.05, OFF + 0.05, 0.16, 32), dark, 0, ch, -1.0);
      add(new THREE.TorusGeometry(OFF + 0.05, 0.05, 6, 32), accentMat, 0, ch + 0.09, -1.0).rotation.x = Math.PI / 2;
      if (!isTop) {
        add(new RoundedBoxGeometry(2.2, 1.6, 2.6, 2, 0.15), white, 0, ch + 1.2, -3.0);           // Antrieb
        const bx = -side * (OFF + 4.2);
        add(new THREE.BoxGeometry(3, 2.4, 2.6), new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.85 }), bx, 1.2, -2.5);
        add(new THREE.BoxGeometry(1.4, 0.9, 0.06), glassMat, bx - side * 0.2, 1.5, -1.17);
        add(new RoundedBoxGeometry(3.6, 0.22, 3.2, 2, 0.06), white, bx, 2.5, -2.5);
      }
      sg.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      group.add(sg);
      return pos;
    }
    add(new RoundedBoxGeometry(OFF * 2 + 6, 1.4, 11, 2, 0.15), concrete, 0, -0.45, -1.5);
    add(new THREE.BoxGeometry(OFF * 2 + 1.2, 0.06, 5), rubber, 0, 0.27, 2.2);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.14, 0.08, 5), accentMat, sx * (OFF + 0.62), 0.29, 2.2);
    for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.2, 0.26, 4.4, 12), dark, sx * 1.1, 2.2, -2.6);
    const ch = STATION_H - 0.35; // Seilhöhe
    add(new RoundedBoxGeometry(OFF * 2 + 1.2, 0.8, 5.4, 3, 0.35), white, 0, ch + 0.25, -0.6);
    add(new THREE.BoxGeometry(OFF * 2 + 1.24, 0.1, 5.44), accentMat, 0, ch - 0.05, -0.6);
    add(new THREE.CylinderGeometry(OFF + 0.1, OFF + 0.1, 0.12, 40), dark, 0, ch - 0.2, -0.6);
    // Häuschen auf der Pistenseite
    const bx = -side * (isTop ? -1 : 1) * (OFF + 4.6);
    add(new THREE.BoxGeometry(3.2, 2.5, 3), glassMat, bx, 1.5, -3);
    add(new THREE.BoxGeometry(3.2, 2.5, 0.2), dark, bx, 1.5, -4.5);
    add(new RoundedBoxGeometry(3.8, 0.22, 3.6, 2, 0.06), white, bx, 2.85, -3);
    sg.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    group.add(sg);
    return pos;
  };
  const basePos = stationAt(posts[0], false);
  const topPos = stationAt(posts[posts.length - 1], true);

  // ------------------------------------------------------------------------
  // Sessel: umlaufend (hoch auf dem Aufseil, runter auf dem Abseil)
  // ------------------------------------------------------------------------
  const loop = [...up, ...[...down].reverse()];
  const lens = [0];
  for (let i = 1; i < loop.length; i++) lens.push(lens[i - 1] + loop[i].distanceTo(loop[i - 1]));
  const total = lens[lens.length - 1] + loop[0].distanceTo(loop[loop.length - 1]);
  loop.push(loop[0]);
  lens.push(total);
  const upLen = lens[up.length - 1];
  let hint = 1;
  /** Punkt bei Bogenlänge s, dazu der Index des Abschnitts (für die Richtung) */
  const pointOnLoop = (s, out) => {
    let k = Math.min(Math.max(1, hint), lens.length - 1);
    while (k > 1 && lens[k - 1] > s) k--;
    while (k < lens.length - 1 && lens[k] < s) k++;
    hint = k;
    const t = (s - lens[k - 1]) / Math.max(0.001, lens[k] - lens[k - 1]);
    out.lerpVectors(loop[k - 1], loop[k], t);
    return k;
  };
  const yawAt = (k) => Math.atan2(loop[k].x - loop[k - 1].x, loop[k].z - loop[k - 1].z);

  const cparts = TBAR ? tbarParts() : chairParts();
  const liteParts = TBAR ? cparts : chairParts(true);
  const chairMats = {
    frame: new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.35, metalness: 0.6 }),
    pads: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.7 }),
    rod: new THREE.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.6 }),
  };
  const COUNT = Math.round(total / (TBAR ? 13 : 24));
  const layers = (TBAR ? ['frame', 'pads', 'rod'] : ['frame', 'pads']).map((k) => {
    const im = new THREE.InstancedMesh(liteParts[k], chairMats[k], COUNT);
    im.castShadow = true;
    im.frustumCulled = false;
    group.add(im);
    return im;
  });
  /** Ein einzelner Sessel (für die Liftfahrt des Spielers) */
  const makeChair = () => {
    const g = new THREE.Group();
    if (TBAR) return g; // beim Schlepplift hängt der Fahrer an einem der Bügel
    for (const k of ['frame', 'pads']) {
      const m = new THREE.Mesh(cparts[k], chairMats[k]);
      m.castShadow = true;
      g.add(m);
    }
    return g;
  };

  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const pt = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  let offset = 0;
  let riding = false; // Spieler sitzt in Sessel 0

  let zoneT = 0;
  function update(dt) {
    zoneT += dt;
    const zm = group.userData.zone;
    if (zm) {
      zm.ring.material.opacity = 0.55 + Math.sin(zoneT * 3) * 0.3;
      zm.fill.material.opacity = 0.38 + Math.sin(zoneT * 3) * 0.08;
      zm.arrows.material.opacity = 0.5 + Math.sin(zoneT * 3 - 1) * 0.35;
    }
    if (!riding) offset = (offset + dt * AMBIENT_SPEED) % total;
    hint = 1;
    for (let i = 0; i < COUNT; i++) {
      const s = (offset + (i / COUNT) * total) % total;
      const k = pointOnLoop(s, pt);
      q4.setFromAxisAngle(Y, yawAt(k));
      if (TBAR) {
        // Gehäuse am Seil, Seil (Stange) nach unten, Bügel auf Hüfthöhe über
        // dem Schnee (bergauf) bzw. eingezogen (zurück)
        const upSide = s < upLen;
        const len = upSide ? Math.max(0.8, pt.y - (heightAt(pt.x, -pt.z) + TBAR_BAR_Y)) : 0.9;
        one.setScalar(1);
        m4.compose(pt, q4, one);
        layers[0].setMatrixAt(i, m4);
        one.set(1, len, 1);
        m4.compose(pt, q4, one);
        layers[2].setMatrixAt(i, m4);
        tmpV.copy(pt).y -= len;
        one.setScalar(1);
        m4.compose(tmpV, q4, one);
        layers[1].setMatrixAt(i, m4);
        continue;
      }
      one.setScalar(riding && i === 0 ? 0.0001 : 1);
      m4.compose(pt, q4, one);
      for (const im of layers) im.setMatrixAt(i, m4);
    }
    for (const im of layers) im.instanceMatrix.needsUpdate = true;
  }
  update(0);

  // ------------------------------------------------------------------------
  // Liftfahrt des Spielers: er sitzt in Sessel 0, die Bahn läuft mit ihm
  // ------------------------------------------------------------------------
  const tmpFrame = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), outward: new THREE.Vector3(), yaw: 0 };
  /** Klemme, Fahrtrichtung, Aussenseite und Yaw bei Anteil u (0 = Tal, 1 = Berg) */
  function frameAt(u) {
    hint = 1;
    const s = Math.min(1, Math.max(0, u)) * upLen;
    const k = pointOnLoop(s, tmpFrame.pos);
    const yaw = yawAt(k);
    tmpFrame.yaw = yaw;
    tmpFrame.dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    // Aufseil liegt auf der Seite "side" der Mastmitte
    tmpFrame.outward.set(-tmpFrame.dir.z, 0, tmpFrame.dir.x).multiplyScalar(side);
    return tmpFrame;
  }
  function rideAt(u, out) {
    return out.copy(frameAt(u).pos);
  }
  function setRide(u) {
    riding = u !== null;
    if (riding) offset = Math.min(1, Math.max(0, u)) * upLen; // Sessel 0 = Sessel des Spielers
  }

  // Einstieg: neben der Talstation auf der Pistenseite
  const ZONE_R = 13;
  const b3 = posts[0].dir3;
  const zone = basePos.clone().addScaledVector(b3, -4).addScaledVector(posts[0].perp, side * 21);
  const zoneMesh = buildZone(zone, ZONE_R, accent, heightAt, basePos);
  // Einstiegsfläche nicht mehr nötig: der Lift startet aus der Zusammenfassung
  zoneMesh.visible = false;
  group.add(zoneMesh);
  group.userData.zone = zoneMesh.userData;

  /** Liegt (x, d) in der Liftschneise? (für Bäume) */
  function near(x, d, r) {
    const p = new THREE.Vector2(x, d);
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i].p;
      const b = posts[i + 1].p;
      const ab = b.clone().sub(a);
      const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()));
      if (a.clone().addScaledVector(ab, t).distanceTo(p) < r + OFF + 4) return true;
    }
    return false;
  }

  return {
    group,
    update,
    near,
    rideAt,
    frameAt,
    setRide,
    zone,
    zoneRadius: ZONE_R,
    basePos,
    topPos,
    rideLength: upLen,
    makeChair,
    hang: HANG,
    type: TBAR ? 'tbar' : 'chair',
    debug: { base, top, up, towers: posts.length, posts },
  };
}

// ==========================================================================
// Aufzug (City Air): Glaskabine fährt seitlich am Gerüst beim Start hoch.
// Gleiche Schnittstelle wie der Sessellift (game.js: frameAt, setRide,
// makeChair …). Die Kabine des Spielers ist der "Sessel".
// ==========================================================================
function buildElevator({ heightAt, centerX, halfAt, LINE }) {
  const group = new THREE.Group();
  group.name = 'elevator';
  const side = LINE.lift >= 0 ? 1 : -1;
  const D = 8;                                   // Lage am Gerüst (Distanz bergab)
  const x = centerX(D) + side * (halfAt(D) + 4.8);
  const z = -D;
  const yTop = heightAt(centerX(D) + side * (halfAt(D) - 1), D);
  const yBot = heightAt(x + side * 4, D);
  const H = yTop - yBot;
  const W = 3.2;                                 // Schacht innen
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.5, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4e8, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  const light = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 2.4 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(MOODS[LINE.mood].ui.a), roughness: 0.6 });
  const parts = [];
  const bx = (w, h, d, px, py, pz) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(px, py, pz); parts.push(g); };
  // Schacht: vier Eckstützen, Ringe alle 3 m, oben ein Dach
  const h2 = W / 2 + 0.15;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bx(0.24, H + 4, 0.24, x + sx * h2, yBot + (H + 4) / 2, z + sz * h2);
  for (let y = yBot + 3; y < yTop + 4; y += 3) {
    bx(W + 0.5, 0.14, 0.14, x, y, z - h2);
    bx(W + 0.5, 0.14, 0.14, x, y, z + h2);
    bx(0.14, 0.14, W + 0.5, x + side * h2, y, z);
  }
  bx(W + 0.8, 0.35, W + 0.8, x, yTop + 4.1, z);
  // Steg oben vom Schacht auf die Rampe
  bx(5, 0.25, W, x - side * (h2 + 2.4), yTop - 0.15, z);
  const frame = new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), steel);
  frame.castShadow = true;
  group.add(frame);
  // Glas aussen am Schacht (drei Seiten, zur Rampe offen)
  for (const [w, d, px, pz] of [[W + 0.3, 0.04, 0, -h2], [W + 0.3, 0.04, 0, h2], [0.04, W + 0.3, side * h2, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, H + 4, d), glass);
    m.position.set(x + px, yBot + (H + 4) / 2, z + pz);
    m.renderOrder = 2;
    group.add(m);
  }
  // Schild am Schacht
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, W), accent);
  sign.position.set(x + side * (h2 + 0.1), yTop + 2.6, z);
  group.add(sign);

  /** Kabine: Boden, Dach mit Licht, Glaswände, Geländer */
  function makeCabin() {
    const c = new THREE.Group();
    const cw = W - 0.2;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.2, cw), steel); fl.position.y = -0.1; c.add(fl);
    const rf = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.2, cw), steel); rf.position.y = 2.7; c.add(rf);
    const lt = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.6, 0.05, cw * 0.6), light); lt.position.y = 2.58; c.add(lt);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.8, 0.1), steel);
      p.position.set(sx * cw / 2, 1.3, sz * cw / 2); c.add(p);
    }
    for (const [w, d, px, pz] of [[cw, 0.03, 0, -cw / 2], [cw, 0.03, 0, cw / 2], [0.03, cw, cw / 2, 0], [0.03, cw, -cw / 2, 0]]) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(w, 2.6, d), glass);
      g.position.set(px, 1.3, pz); g.renderOrder = 3; c.add(g);
      const r = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.05), 0.06, Math.max(d, 0.05)), steel);
      r.position.set(px, 1.0, pz); c.add(r);
    }
    return c;
  }
  // geparkte Kabine (oben); beim Fahren fährt die Kabine des Spielers
  const parked = makeCabin();
  parked.position.set(x, yTop, z);
  group.add(parked);

  const floorY = (u) => yBot + 0.15 + (yTop - yBot - 0.15) * Math.min(1, Math.max(0, u));
  const frm = { pos: new THREE.Vector3(), dir: new THREE.Vector3(side, 0, 0), outward: new THREE.Vector3(0, 0, 1), yaw: side * Math.PI / 2 };
  function frameAt(u) { frm.pos.set(x, floorY(u), z); return frm; }
  function rideAt(u, out) { return out.copy(frameAt(u).pos); }
  function setRide(u) { parked.visible = u === null; }
  function near(px, d, r = 0) { return Math.hypot(px - x, d - D) < W + r; }
  const zone = new THREE.Vector3(x, yBot, z);
  const posts = [{ p: new THREE.Vector2(x, D) }, { p: new THREE.Vector2(x, D + 0.1) }];

  return {
    group,
    update() {},
    near,
    rideAt,
    frameAt,
    setRide,
    zone,
    zoneRadius: 0,
    basePos: new THREE.Vector3(x, yBot, z),
    topPos: new THREE.Vector3(x, yTop, z),
    rideLength: H,
    makeChair: makeCabin,
    hang: 0,
    type: 'elevator',
    rideTime: Math.max(8, Math.min(14, H / 3)),
    // Kamera: p/l = [entlang Blickrichtung, quer, hoch] relativ zum Fahrer
    shots: [
      { p: [-0.9, 0.5, 0.9], l: [12, -1, -3] },      // über die Schulter auf die Stadt
      { p: [7, 1.5, 0.6], l: [-1, 0, 0.2] },         // von aussen auf die Kabine
      { p: [10, -12, 6], l: [0, 0, -1] },            // weit, schräg: Schacht und Rampe
    ],
    debug: { base: null, top: null, up: [], towers: 0, posts },
  };
}
