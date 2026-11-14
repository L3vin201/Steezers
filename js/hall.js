// ==========================================================================
// hall.js – riesige Skihalle um die Piste (Wunsch des Besitzers, Variante A)
//
// Moderne Halle mit Glasdach und Tageslicht: Seitenwände folgen der Piste,
// Stahlbögen tragen das Glasdach, an den Wänden Galerien mit Glasfronten
// (Shops, Café) und Zuschauern. Der Fahrer prallt an den Wänden ab.
//   LINE.hall = { from, to, off, height, bay }
//     off    Abstand der Wand vom Pistenrand (m)
//     height Höhe der Wand über dem Hang (m), darüber der Dachbogen
//     bay    Abstand der Dachbögen (m)
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildHall({ heightAt, baseHeight, centerX, halfAt, LINE }) {
  const H = LINE.hall;
  const group = new THREE.Group();
  group.name = 'hall';
  const r = rng(4242);
  const off = H.off ?? 9;
  const WALL = H.height ?? 24;
  const RISE = H.rise ?? 9;             // Bogenhöhe über der Wandkrone
  const BAY = H.bay ?? 12;
  const from = H.from ?? -40;
  const to = H.to ?? LINE.end + 20;

  // Abendstimmung, erwachsen: Beton, dunkler Stahl, Holz, schwarzes Glas mit
  // warmem Licht – keine bunten Farben (Wunsch des Besitzers)
  const D = THREE.DoubleSide;
  const M = {
    wall: new THREE.MeshStandardMaterial({ color: 0x8d9094, roughness: 0.9, side: D }),      // Sichtbeton
    panel: new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.8, side: D }),     // dunkle Wandfläche
    steel: new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.45, metalness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.6, metalness: 0.3 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x3a3d41, roughness: 0.8, side: D }),
    shop: new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.15, metalness: 0.5, emissive: 0xffbf7a, emissiveIntensity: 0.55, side: D }),
    shopDim: new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.15, metalness: 0.6, emissive: 0xffc890, emissiveIntensity: 0.22, side: D }),
    light: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd6a0).multiplyScalar(2.4) }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fb4c8, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.14, side: D, depthWrite: false }),
    rail: new THREE.MeshStandardMaterial({ color: 0xb7c8d4, roughness: 0.05, transparent: true, opacity: 0.3, side: D, depthWrite: false }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6f4c34, roughness: 0.75, side: D }),
    woodLight: new THREE.MeshStandardMaterial({ color: 0x9a7352, roughness: 0.75 }),
    white: new THREE.MeshStandardMaterial({ color: 0xc9c6c0, roughness: 0.6, side: D }),
    skin: new THREE.MeshStandardMaterial({ color: 0xcfb39a, roughness: 0.8 }),
    p1: new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 }),
    p2: new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.8 }),
    p3: new THREE.MeshStandardMaterial({ color: 0x7b6a57, roughness: 0.8 }),
    p4: new THREE.MeshStandardMaterial({ color: 0x3f4b5b, roughness: 0.8 }),
    p5: new THREE.MeshStandardMaterial({ color: 0xa39f96, roughness: 0.8 }),
  };

  const parts = {};
  for (const k of Object.keys(M)) parts[k] = [];
  const add = (mat, g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n.attributes.uv) n.deleteAttribute('uv');
    parts[mat].push(n);
  };
  // Balken zwischen zwei Punkten
  const beam = (mat, a, b, w = 0.3, h = w) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-3) return;
    const g = new THREE.BoxGeometry(w, h, len);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize())));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(mat, g);
  };
  // Viereck aus vier Punkten (zwei Dreiecke)
  const quad = (mat, a, b, c, d) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray()], 3));
    g.computeVertexNormals();
    add(mat, g);
  };
  const boxAt = (mat, w, h, d, x, y, z, yaw = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (yaw) g.rotateY(yaw);
    g.translate(x, y, z);
    add(mat, g);
  };

  // Wandlinie (seitlicher Abstand zur Pistenmitte) und Höhe der Wandkrone
  // Lift-Seite: Wand weiter aussen, damit der Schlepplift in der Halle Platz hat
  const liftSide = LINE.lift >= 0 ? 1 : -1;
  const wallU = (d, side) => halfAt(d) + (side === liftSide ? (H.offLift ?? off + 5) : off);
  const P = (d, side, h) => {
    const x = centerX(d) + side * wallU(d, side);
    return new THREE.Vector3(x, baseHeight(d) + h, -d);
  };
  const crown = (d) => baseHeight(d) + WALL;

  // --- Seitenwände: Fassade innen hell, unten Sockel, Pfeiler je Feld ---------
  for (let d = from; d < to; d += BAY) {
    const d1 = Math.min(to, d + BAY);
    for (const side of [-1, 1]) {
      const a0 = P(d, side, -4), a1 = P(d1, side, -4);
      const b0 = P(d, side, WALL), b1 = P(d1, side, WALL);
      quad('wall', a0, a1, b1, b0);
      // Pfeiler (Stahl) und Querriegel
      beam('steel', P(d, side, -2), P(d, side, WALL + 0.4), 0.7, 0.7);
      for (const hh of [WALL * 0.5, WALL - 0.3]) beam('steel', P(d, side, hh), P(d1, side, hh), 0.35, 0.35);
    }
  }

  // --- Galerien an den Wänden: Abschnitte wechseln sich ab ------------------
  //   shops  zwei Etagen Shops (warmes Licht hinter schwarzem Glas)
  //   cafe   unten eine tiefe Café-Terrasse mit Tischen und Leuten, oben Shops
  //   wood   geschlossene Holzwand mit Lichtfugen (keine Galerie)
  //   stairs Galerien mit Treppe zwischen den Etagen
  //   gap    nur Beton mit hohen, schmalen Fenstern (Pause fürs Auge)
  const coats = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const person = (p) => {
    const g = new THREE.CapsuleGeometry(0.22, 0.5, 3, 8);
    g.translate(p.x, p.y + 0.55, p.z);
    add(coats[Math.floor(r() * coats.length)], g);
    const h = new THREE.SphereGeometry(0.15, 8, 6);
    h.translate(p.x, p.y + 1.25, p.z);
    add('skin', h);
  };
  const LEVELS = H.levels || [6.5, 12.5];
  const inwardOf = (side) => new THREE.Vector3(-side, 0, 0);
  // eine Galerie-Etage zwischen d0 und d1 (Boden, Stirn, Glasgeländer, Front)
  const gallery = (side, d0, d1, lv, depth, front, people) => {
    const inward = inwardOf(side);
    const w0 = P(d0, side, lv), w1 = P(d1, side, lv);
    const e0 = w0.clone().addScaledVector(inward, depth), e1 = w1.clone().addScaledVector(inward, depth);
    quad('floor', w0, w1, e1, e0);
    const f0 = e0.clone(); f0.y -= 0.45;
    const f1 = e1.clone(); f1.y -= 0.45;
    const t0 = w0.clone(); t0.y -= 0.45;
    const t1 = w1.clone(); t1.y -= 0.45;
    quad('floor', t0, f0, f1, t1);
    quad('dark', e0, e1, f1, f0);
    // Lichtband unter der Galerie (warm)
    const l0 = f0.clone().addScaledVector(inward, -0.4), l1 = f1.clone().addScaledVector(inward, -0.4);
    beam('light', l0, l1, 0.12, 0.05);
    const g0 = e0.clone(); g0.y += 1.05;
    const g1 = e1.clone(); g1.y += 1.05;
    quad('rail', e0, e1, g1, g0);
    beam('steel', g0, g1, 0.06, 0.06);
    if (front) {
      const s0 = w0.clone().addScaledVector(inward, 0.05); s0.y += 0.15;
      const s1 = w1.clone().addScaledVector(inward, 0.05); s1.y += 0.15;
      const s2 = s1.clone(); s2.y += 3.4;
      const s3 = s0.clone(); s3.y += 3.4;
      quad(front, s0, s1, s2, s3);
      const n = Math.max(2, Math.round((d1 - d0) / 4));
      for (let k = 1; k < n; k++) {
        const m0 = s0.clone().lerp(s1, k / n);
        const m1 = m0.clone(); m1.y += 3.4;
        beam('steel', m0, m1, 0.1, 0.1);
      }
      beam('steel', s3, s2, 0.12, 0.3);   // Sturz
    }
    for (let k = 0; k < people; k++) person(e0.clone().lerp(e1, r()).addScaledVector(inward, -0.55 - r() * 0.8));
  };
  // Abschnitte je Seite: Typ und Länge (Felder) zufällig, nie zweimal gleich nacheinander
  const TYPES = ['shops', 'cafe', 'wood', 'stairs', 'gap', 'shops', 'wood'];
  for (const side of [-1, 1]) {
    let d = from + BAY;
    let last = '';
    while (d < to - BAY * 2) {
      let type = TYPES[Math.floor(r() * TYPES.length)];
      if (type === last) type = TYPES[(TYPES.indexOf(type) + 2) % TYPES.length];
      last = type;
      const n = type === 'gap' ? 1 : 2 + Math.floor(r() * 3);
      const d0 = d;
      const d1 = Math.min(to - BAY, d + n * BAY);
      const inward = inwardOf(side);
      if (type === 'shops' || type === 'stairs') {
        for (const lv of LEVELS) gallery(side, d0, d1, lv, 3.2, r() < 0.7 ? 'shop' : 'shopDim', Math.floor(r() * 6));
        if (type === 'stairs') {
          // Treppe zwischen den Etagen, schräg an der Wand
          const a = P(d0 + 2, side, LEVELS[0]).addScaledVector(inward, 1.6);
          const b = P(d0 + 2 + (LEVELS[1] - LEVELS[0]) * 1.4, side, LEVELS[1]).addScaledVector(inward, 1.6);
          const steps = 16;
          for (let k = 0; k < steps; k++) {
            const p = a.clone().lerp(b, (k + 0.5) / steps);
            const g = new THREE.BoxGeometry(1.4, 0.12, Math.abs(b.z - a.z) / steps);
            g.translate(p.x, p.y, p.z);
            add('woodLight', g);
          }
          beam('steel', a.clone().addScaledVector(inward, 0.75).setY(a.y + 1), b.clone().addScaledVector(inward, 0.75).setY(b.y + 1), 0.05, 0.05);
        }
      } else if (type === 'cafe') {
        gallery(side, d0, d1, LEVELS[0], 6.5, 'shop', 4);
        gallery(side, d0, d1, LEVELS[1], 3.2, 'shopDim', Math.floor(r() * 4));
        // Tische, Stühle, Hängeleuchten und Gäste auf der Terrasse
        for (let dd = d0 + 2; dd < d1 - 1; dd += 3.2) {
          const tp = P(dd, side, LEVELS[0]).addScaledVector(inward, 2.4 + r() * 2.6);
          const g = new THREE.CylinderGeometry(0.45, 0.45, 0.05, 12); g.translate(tp.x, tp.y + 0.75, tp.z); add('woodLight', g);
          const lg = new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6); lg.translate(tp.x, tp.y + 0.37, tp.z); add('dark', lg);
          const lamp = new THREE.SphereGeometry(0.18, 8, 6); lamp.translate(tp.x, tp.y + 2.6, tp.z); add('light', lamp);
          beam('dark', new THREE.Vector3(tp.x, tp.y + 2.75, tp.z), new THREE.Vector3(tp.x, tp.y + 5.6, tp.z), 0.02, 0.02);
          for (let k = 0; k < 2; k++) if (r() < 0.75) person(tp.clone().add(new THREE.Vector3((k ? 0.8 : -0.8), 0, (r() - 0.5) * 0.6)));
        }
      } else if (type === 'wood') {
        // Holzverkleidung mit schmalen Lichtfugen, über zwei Etagen
        const a0 = P(d0, side, 1).addScaledVector(inward, 0.08), a1 = P(d1, side, 1).addScaledVector(inward, 0.08);
        const b0 = P(d0, side, LEVELS[1] + 3.5).addScaledVector(inward, 0.08), b1 = P(d1, side, LEVELS[1] + 3.5).addScaledVector(inward, 0.08);
        quad('wood', a0, a1, b1, b0);
        const n = Math.round((d1 - d0) / 1.5);
        for (let k = 1; k < n; k++) {
          const m0 = a0.clone().lerp(a1, k / n).addScaledVector(inward, 0.04);
          const m1 = b0.clone().lerp(b1, k / n).addScaledVector(inward, 0.04);
          beam(k % 4 === 0 ? 'light' : 'dark', m0, m1, 0.05, 0.05);
        }
      } else {
        // gap: hohe, schmale Fenster in der Betonwand (Abendlicht von aussen)
        for (let k = 0; k < 3; k++) {
          const dd = d0 + 2 + k * 3.5;
          const a = P(dd, side, 2).addScaledVector(inward, 0.06), b = P(dd + 1.2, side, 2).addScaledVector(inward, 0.06);
          const c = b.clone(); c.y += 14;
          const e = a.clone(); e.y += 14;
          quad('shopDim', a, b, c, e);
        }
      }
      d = d1;
    }
  }

  // --- Glasbrücke quer über die Piste (obere Etage) ------------------------------
  for (const db of H.bridges || []) {
    const lv = LEVELS[1];
    const L0 = P(db, -1, lv), R0 = P(db, 1, lv);
    const L1 = P(db + 4, -1, lv), R1 = P(db + 4, 1, lv);
    quad('glass', L0, R0, R1, L1);
    for (const [a, b] of [[L0, R0], [L1, R1]]) {
      const a2 = a.clone(); a2.y += 1.1;
      const b2 = b.clone(); b2.y += 1.1;
      beam('steel', a, b, 0.25, 0.4);
      beam('steel', a2, b2, 0.08, 0.08);
      quad('rail', a, b, b2, a2);
      beam('light', a.clone().setY(a.y - 0.25), b.clone().setY(b.y - 0.25), 0.08, 0.05);
    }
    for (let k = 0; k < 9; k++) person(L0.clone().lerp(R1, 0.1 + r() * 0.8).setZ(-(db + 0.8 + r() * 2.4)));
  }

  // --- Glasdach: Stahlbögen je Feld, Pfetten längs, Glasflächen dazwischen ----
  const ARC = 10;
  const arcPt = (d, i) => {
    const t = i / ARC;
    const L = P(d, -1, WALL);
    const R = P(d, 1, WALL);
    const p = L.clone().lerp(R, t);
    p.y = crown(d) + Math.sin(t * Math.PI) * RISE;
    return p;
  };
  for (let d = from; d <= to; d += BAY) {
    for (let i = 0; i < ARC; i++) beam('steel', arcPt(d, i), arcPt(d, i + 1), 0.5, 0.8);
    // Lichtband am Bogen
    for (let i = 2; i < ARC - 1; i += 2) {
      const p = arcPt(d, i);
      boxAt('light', 1.6, 0.12, 0.5, p.x, p.y - 0.55, p.z);
    }
    if (d + BAY > to) break;
    for (let i = 0; i <= ARC; i++) beam('steel', arcPt(d, i), arcPt(d + BAY, i), 0.18, 0.18);
    for (let i = 0; i < ARC; i++) quad('glass', arcPt(d, i), arcPt(d + BAY, i), arcPt(d + BAY, i + 1), arcPt(d, i + 1));
  }

  // --- Start: Plattform im obersten Stock über dem Drop-in ------------------
  // Holzdeck auf Stahlstützen hinter dem Start, Startbogen aus dunklem Stahl
  // mit Lichtband, Starthäuschen, Zuschauer am Geländer
  {
    const d0 = from + 2;
    const d1 = -6;
    const lv = 7;
    const W2 = halfAt(0) + off - 1;
    const yAt = (d) => baseHeight(d) + lv;
    const c = (d, u) => new THREE.Vector3(centerX(d) + u, yAt(d1), -d);
    quad('wood', c(d1, -W2), c(d1, W2), c(d0, W2), c(d0, -W2));
    const u0 = c(d1, -W2), u1 = c(d1, W2);
    const b0 = u0.clone(); b0.y -= 0.6;
    const b1 = u1.clone(); b1.y -= 0.6;
    quad('dark', u0, u1, b1, b0);
    beam('light', b0.clone().setY(b0.y + 0.1), b1.clone().setY(b1.y + 0.1), 0.08, 0.06);
    // Stützen bis auf den Schnee
    for (let u = -W2 + 2; u <= W2 - 2; u += 6) for (const d of [d1 + 0.5, d0 + 2]) {
      const top = c(d, u);
      beam('steel', top, new THREE.Vector3(top.x, baseHeight(d) - 1, top.z), 0.4, 0.4);
    }
    // Glasgeländer an der Kante (Tribüne über dem Start)
    for (const [ua, ub] of [[-W2, W2]]) {
      const a = c(d1, ua), bb = c(d1, ub);
      const a2 = a.clone(); a2.y += 1.1;
      const b2 = bb.clone(); b2.y += 1.1;
      quad('rail', a, bb, b2, a2);
      beam('steel', a2, b2, 0.06, 0.06);
      for (let k = 0; k < 8; k++) person(a.clone().lerp(bb, r()).add(new THREE.Vector3(0, 0, -0.8 - r())));
    }
    // Startbogen auf der Piste, direkt beim Start
    const gs = (u) => new THREE.Vector3(centerX(2) + u, baseHeight(2) - 0.2, -2);
    const gL = gs(-5.5), gR = gs(5.5);
    const tL = gL.clone(); tL.y += 5;
    const tR = gR.clone(); tR.y += 5;
    beam('dark', gL, tL, 0.5, 0.5);
    beam('dark', gR, tR, 0.5, 0.5);
    beam('dark', tL, tR, 0.6, 0.9);
    beam('light', tL.clone().setY(tL.y - 0.5), tR.clone().setY(tR.y - 0.5), 0.1, 0.08);
    // Starthäuschen (Glas, Licht) seitlich auf der Plattform
    const hs = c(d0 + 6, -W2 + 4);
    boxAt('dark', 5, 3, 4, hs.x, hs.y + 1.5, hs.z);
    boxAt('shop', 4.6, 2, 0.05, hs.x, hs.y + 1.7, hs.z + 2.03);
  }

  // --- Ziel: Lobby an der unteren Stirnwand -------------------------------------
  // Glasfront über zwei Etagen mit warmem Licht, Eingang, Empfang, Sitzbänke,
  // Ski-Ständer und Leute
  {
    const d = to - 0.3;
    const L = P(d, -1, 0), R = P(d, 1, 0);
    const y0 = baseHeight(d);
    const fr = (u, h) => new THREE.Vector3(centerX(d) + u, y0 + h, -d);
    const W3 = Math.min(Math.abs(R.x - L.x) / 2 - 6, 26);
    quad('shop', fr(-W3, 0), fr(W3, 0), fr(W3, 11), fr(-W3, 11));
    for (let u = -W3; u <= W3 + 0.01; u += 4) beam('steel', fr(u, 0), fr(u, 11), 0.18, 0.18);
    for (const h of [0.05, 5.5, 11]) beam('dark', fr(-W3, h), fr(W3, h), 0.3, 0.35);
    beam('light', fr(-W3, 5.2), fr(W3, 5.2), 0.1, 0.06);
    // Vordach über dem Eingang
    const cv = (u, h, dd) => new THREE.Vector3(centerX(d) + u, y0 + h, -(d - dd));
    quad('dark', cv(-7, 3.6, 0), cv(7, 3.6, 0), cv(7, 3.6, 4), cv(-7, 3.6, 4));
    beam('light', cv(-7, 3.5, 3.9), cv(7, 3.5, 3.9), 0.08, 0.05);
    // Empfang, Bänke, Ski-Ständer, Leute vor der Lobby
    boxAt('woodLight', 6, 1.1, 1, centerX(d), y0 + 0.55, -(d - 2));
    for (const u of [-12, 12]) boxAt('wood', 4, 0.45, 0.9, centerX(d) + u, y0 + 0.23, -(d - 5));
    for (const u of [-17, 17]) {
      boxAt('steel', 4, 0.08, 0.1, centerX(d) + u, y0 + 1.1, -(d - 3));
      for (let k = 0; k < 6; k++) boxAt('dark', 0.08, 1.7, 0.1, centerX(d) + u - 1.6 + k * 0.6, y0 + 0.85, -(d - 3));
    }
    for (let k = 0; k < 22; k++) person(new THREE.Vector3(centerX(d) + (r() - 0.5) * W3 * 1.6, y0, -(d - 3 - r() * 9)));
    // obere Etage hinter dem Glas: Leute schauen auf die Piste
    for (let k = 0; k < 14; k++) person(new THREE.Vector3(centerX(d) + (r() - 0.5) * W3 * 1.6, y0 + 5.6, -(d + 0.6)));
  }

  // --- Stirnwände oben und unten: unten massiv, oben Glas ------------------
  for (const d of [from, to]) {
    for (let i = 0; i < ARC; i++) {
      const a = arcPt(d, i), b = arcPt(d, i + 1);
      const a0 = a.clone(); a0.y = baseHeight(d) + WALL;
      const b0 = b.clone(); b0.y = baseHeight(d) + WALL;
      quad('glass', a0, b0, b, a);
    }
    quad('wall', P(d, -1, -4), P(d, 1, -4), P(d, 1, WALL), P(d, -1, WALL));
  }

  // --- Zusammenführen ---------------------------------------------------------
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), M[k]);
    mesh.castShadow = k !== 'glass' && k !== 'rail' && k !== 'light' && k !== 'shop';
    mesh.receiveShadow = k !== 'light';
    if (k === 'glass' || k === 'rail') mesh.renderOrder = 2;
    mesh.userData.noAO = true;
    group.add(mesh);
  }

  /** Fahrer an den Hallenwänden: zurück in die Halle, Tempo zur Wand weg */
  function collide(pos, vel) {
    const d = -pos.z;
    if (d < from || d > to) return 0;
    const u = pos.x - centerX(d);
    const s = Math.sign(u) || 1;
    const lim = wallU(d, s) - 0.6;
    if (Math.abs(u) <= lim) return 0;
    pos.x = centerX(d) + s * lim;
    const vn = vel.x * s;
    if (vn > 0) {
      vel.x -= s * vn;
      vel.z *= 0.9;
      return vn;
    }
    return 0;
  }

  return { group, collide };
}
