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

  const M = {
    wall: new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.85, side: THREE.DoubleSide }),
    panel: new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xf3f5f7, roughness: 0.35, metalness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6, metalness: 0.3 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x8c8f93, roughness: 0.8, side: THREE.DoubleSide }),
    shop: new THREE.MeshStandardMaterial({ color: 0x3b4a58, roughness: 0.1, metalness: 0.6, emissive: 0xfff1d8, emissiveIntensity: 0.18, side: THREE.DoubleSide }),
    light: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfffaf0).multiplyScalar(2.2) }),
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe0f5, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    rail: new THREE.MeshStandardMaterial({ color: 0xd8eef8, roughness: 0.05, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
    red: new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.7 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2f6fb8, roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0b23a, roughness: 0.6 }),
    green: new THREE.MeshStandardMaterial({ color: 0x3f7a4e, roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.5, side: THREE.DoubleSide }),
    skin: new THREE.MeshStandardMaterial({ color: 0xe0c3a8, roughness: 0.8 }),
    wood: new THREE.MeshStandardMaterial({ color: 0xb98a5c, roughness: 0.8 }),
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

  // --- Galerien an den Wänden: zwei Etagen mit Shops, Café, Glasgeländer -------
  const jackets = ['red', 'blue', 'yellow', 'green', 'white'];
  const person = (p) => {
    const g = new THREE.CapsuleGeometry(0.22, 0.5, 3, 8);
    g.translate(p.x, p.y + 0.55, p.z);
    add(jackets[Math.floor(r() * jackets.length)], g);
    const h = new THREE.SphereGeometry(0.15, 8, 6);
    h.translate(p.x, p.y + 1.25, p.z);
    add('skin', h);
  };
  const LEVELS = H.levels || [6.5, 12.5];
  for (let d = from + BAY; d < to - BAY; d += BAY) {
    for (const side of [-1, 1]) {
      for (const [li, lv] of LEVELS.entries()) {
        const DEPTH = 3.2;
        // Boden der Galerie (ragt in die Halle)
        const w0 = P(d, side, lv), w1 = P(d + BAY, side, lv);
        const inward = new THREE.Vector3(-side, 0, 0);
        const e0 = w0.clone().addScaledVector(inward, DEPTH), e1 = w1.clone().addScaledVector(inward, DEPTH);
        quad('floor', w0, w1, e1, e0);
        const t0 = w0.clone(); t0.y -= 0.35;
        const t1 = w1.clone(); t1.y -= 0.35;
        const f0 = e0.clone(); f0.y -= 0.35;
        const f1 = e1.clone(); f1.y -= 0.35;
        quad('floor', t0, f0, f1, t1);   // Unterseite
        quad('white', e0, e1, f1, f0);   // Stirnkante
        // Glasgeländer an der Kante
        const g0 = e0.clone(); g0.y += 1.05;
        const g1 = e1.clone(); g1.y += 1.05;
        quad('rail', e0, e1, g1, g0);
        beam('steel', g0, g1, 0.07, 0.07);
        // Shop- oder Café-Front an der Wand (leuchtet leicht)
        const s0 = w0.clone().addScaledVector(inward, 0.05); s0.y += 0.2;
        const s1 = w1.clone().addScaledVector(inward, 0.05); s1.y += 0.2;
        const s2 = s1.clone(); s2.y += 3.3;
        const s3 = s0.clone(); s3.y += 3.3;
        quad('shop', s0, s1, s2, s3);
        for (const k of [0.33, 0.66]) {
          const m0 = s0.clone().lerp(s1, k);
          const m1 = m0.clone(); m1.y += 3.3;
          beam('dark', m0, m1, 0.12, 0.12);
        }
        // farbiges Schild über dem Shop
        const sg = s3.clone().lerp(s2, 0.5);
        boxAt(['red', 'blue', 'yellow', 'green'][Math.floor(r() * 4)], 0.12, 0.6, BAY * 0.45, sg.x - side * 0.1, sg.y + 0.45, sg.z);
        // Café-Tische (untere Etage) und Zuschauer am Geländer
        if (li === 0 && r() < 0.45) {
          for (let k = 0; k < 3; k++) {
            const tp = w0.clone().lerp(w1, 0.2 + k * 0.3).addScaledVector(inward, 1.6);
            boxAt('wood', 0.9, 0.06, 0.9, tp.x, tp.y + 0.75, tp.z);
            boxAt('dark', 0.08, 0.75, 0.08, tp.x, tp.y + 0.37, tp.z);
          }
        }
        const n = Math.floor(r() * 5);
        for (let k = 0; k < n; k++) person(e0.clone().lerp(e1, r()).addScaledVector(inward, -0.5));
      }
    }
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
