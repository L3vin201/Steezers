// ==========================================================================
// skivillage.js – das Skidorf im Kessel (Open World, Plan des Besitzers)
//
// Das Dorf liegt rund im Kessel (js/world/mountain.js, VILLAGE): in der Mitte
// das runde Gebäude (Lodge) auf einem runden Platz, darum eine Ringstrasse mit
// Laternen und Lichterketten, dahinter zwei Ringe Chalets, die zur Mitte
// schauen. Nach vorne (bergwärts) bleibt der Kessel offen – dort stehen die
// Liftstationen (js/world/liftline.js) und kommen die Pisten herunter.
//
// Alles statisch und in wenige Meshes zusammengefasst (ein Zeichnen-Aufruf je
// Material). Fenster, Laternen und Lichterketten leuchten nachts (setNight
// ändert nur Werte – keine neuen Shader).
// Kollision: Chalets als gedrehte Kästen, die Lodge als Kreis (villageCollide).
// ==========================================================================

import * as THREE from 'three';
import { VILLAGE } from './mountain.js';

const UNIT = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4();
const _h = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

/** Kollision: gedrehte Kästen { cx, cz, c, s, hw, hd } und Kreise { cx, cz, r } */
const BOXES = [];
const CIRCLES = [];

// Lage im Dorf: Winkel a (0 = bergwärts/vorne, +x = rechts), Abstand r zur Mitte
const CX = VILLAGE.x;
const CZ = -VILLAGE.d;
const at = (a, r) => ({ x: CX + Math.sin(a) * r, z: CZ - Math.cos(a) * r });
const DEG = Math.PI / 180;

// --------------------------------------------------------------------------
// Chalets (Daten): Winkel (Grad), Abstand, Breite, Tiefe, Höhe, Stil
// Vorne (bergwärts, ±70°) bleibt frei.
// --------------------------------------------------------------------------
const CHALETS = [
  // innerer Ring
  [78, 100, 17, 15, 9, 'wood'], [100, 102, 20, 16, 11, 'plaster'], [122, 100, 16, 14, 8, 'wood'],
  [144, 103, 19, 16, 10, 'wood'], [166, 100, 17, 15, 9, 'plaster'], [194, 100, 17, 15, 9, 'wood'],
  [216, 103, 19, 16, 10, 'plaster'], [238, 100, 16, 14, 8, 'wood'], [260, 102, 20, 16, 11, 'wood'],
  [282, 100, 17, 15, 9, 'plaster'],
  // äusserer Ring (versetzt, grösser: Hotels)
  [88, 142, 24, 18, 13, 'hotel'], [110, 145, 20, 16, 10, 'wood'], [131, 142, 24, 18, 12, 'plaster'],
  [152, 146, 20, 16, 10, 'wood'], [180, 142, 28, 18, 14, 'hotel'], [208, 146, 20, 16, 10, 'wood'],
  [229, 142, 24, 18, 12, 'plaster'], [250, 145, 20, 16, 10, 'wood'], [272, 142, 24, 18, 13, 'hotel'],
];

export function buildSkiVillage(ctx) {
  const { heightAt, mergeGeometries } = ctx;
  BOXES.length = 0;
  CIRCLES.length = 0;
  const group = new THREE.Group();
  group.name = 'skivillage';

  const parts = {
    stone: [], wood: [], woodDark: [], plaster: [], roof: [], trim: [], snow: [], paving: [],
    win: [], glass: [], metal: [], dark: [], lamp: [], jacketA: [], jacketB: [], jacketC: [], skin: [],
  };
  const lamps = [];       // Laternen-Köpfe (Glow)
  const bulbPts = [];     // Lichterketten
  const bulbCol = [];
  const spots = [];       // Lichtflecken auf dem Schnee (park.js)
  const rndState = { s: 20261129 };
  const rnd = () => { rndState.s = (rndState.s * 16807) % 2147483647; return rndState.s / 2147483647; };
  const ground = (x, z) => heightAt(x, -z);

  // Teil in lokalen Koordinaten eines Hauses (Matrix _h) einfügen
  const put = (list, geo, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
    _q.setFromEuler(_e.set(rx, ry, rz));
    const g = geo.clone().applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz))).applyMatrix4(_h);
    parts[list].push(g);
    return g;
  };
  const box = (list, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) => put(list, UNIT, x, y, z, w, h, d, rx, ry, rz);
  const frame = (x, y, z, ry) => _h.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(1, 1, 1));
  const world = () => _h.identity();

  // Giebel-Dreieck (Wand unter dem Dach), Dicke t, mit Spitze oben
  const gableGeo = (w, h, t) => {
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
    g.translate(0, 0, -t / 2);
    return g;
  };

  // ---- ein Chalet (lokal: Giebel/Front zeigt nach +z, First längs z) -------
  function chalet(a, r, w, d, h, style) {
    const p = at(a, r);
    const base = ground(p.x, p.z);
    // Front (+z lokal) zur Dorfmitte drehen
    const ry = Math.atan2(CX - p.x, CZ - p.z);
    frame(p.x, base, p.z, ry);
    const hotel = style === 'hotel';
    const stoneH = hotel ? 4.2 : 3.2;
    const bodyMat = style === 'plaster' || hotel ? 'plaster' : 'wood';
    // Sockel aus Stein (reicht in den Schnee), Obergeschosse
    box('stone', 0, stoneH / 2 - 0.7, 0, w + 0.5, stoneH + 1.4, d + 0.5);
    const upH = h - stoneH;
    box(bodyMat, 0, stoneH + upH / 2, 0, w, upH, d);
    // Holz oben bei Putz-Häusern (typisch: unten Putz, oben Holz)
    if (bodyMat === 'plaster') box('wood', 0, h - upH * 0.18, 0, w + 0.06, upH * 0.36, d + 0.06);
    // Eckbalken und Stockwerkband
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('woodDark', sx * (w / 2 - 0.08), stoneH + upH / 2, sz * (d / 2 - 0.08), 0.3, upH, 0.3);
    box('woodDark', 0, stoneH + 0.12, 0, w + 0.2, 0.24, d + 0.2);
    // Satteldach, First längs z, mit Schnee und Giebeln
    const over = 1.1;
    const halfW = w / 2 + over;
    const rh = Math.min(hotel ? 6.5 : 5.2, w * 0.36);
    const slope = Math.atan2(rh, halfW);
    const len = Math.hypot(halfW, rh);
    for (const sx of [-1, 1]) {
      box('roof', sx * halfW / 2, h + rh / 2, 0, len, 0.3, d + over * 2.2, 0, 0, -sx * slope);
      box('snow', sx * halfW / 2 * 0.96, h + rh / 2 + 0.32, 0, len * 0.97, 0.42, d + over * 2.2 - 0.2, 0, 0, -sx * slope);
    }
    box('woodDark', 0, h + rh + 0.05, 0, 0.42, 0.36, d + over * 2.2);   // First
    const gab = gableGeo(w, rh * (w / 2) / halfW, 0.3);
    for (const sz of [-1, 1]) put('wood', gab, 0, h, sz * (d / 2 - 0.12));
    // Fenster im Giebel (Front) – warm in der Nacht
    put('win', UNIT, 0, h + rh * 0.38, d / 2 + 0.05, 1.6, 1.3, 0.14);
    // Fensterreihen: Front und Seiten
    const floors = Math.max(1, Math.round(upH / 3));
    const fh = upH / floors;
    for (let f = 0; f < floors; f++) {
      const y = stoneH + fh * (f + 0.55);
      const nf = Math.max(2, Math.round(w / 4.2));
      for (let i = 0; i < nf; i++) {
        const x = -w / 2 + (w * (i + 0.5)) / nf;
        for (const sz of [-1, 1]) {
          box(rnd() > 0.2 ? 'win' : 'glass', x, y, sz * (d / 2 + 0.04), 1.2, 1.35, 0.14);
          box('woodDark', x, y, sz * (d / 2 + 0.06), 1.5, 1.6, 0.06);   // Rahmen
        }
      }
      const ns = Math.max(2, Math.round(d / 4.2));
      for (let i = 0; i < ns; i++) {
        const z = -d / 2 + (d * (i + 0.5)) / ns;
        for (const sx of [-1, 1]) {
          box(rnd() > 0.2 ? 'win' : 'glass', sx * (w / 2 + 0.04), y, z, 0.14, 1.35, 1.2);
          box('woodDark', sx * (w / 2 + 0.06), y, z, 0.06, 1.6, 1.5);
        }
      }
      // Balkon an der Front (jedes Stockwerk ausser dem obersten bei kleinen Häusern)
      if (f < floors - (hotel ? 0 : 1) || floors === 1) {
        const by = stoneH + fh * f + 0.1;
        box('woodDark', 0, by, d / 2 + 0.85, w * 0.86, 0.2, 1.7);
        box('wood', 0, by + 1.0, d / 2 + 1.65, w * 0.86, 0.12, 0.12);
        const n = Math.round(w * 0.86 / 0.55);
        for (let i = 0; i <= n; i++) box('wood', -w * 0.43 + i * (w * 0.86 / n), by + 0.5, d / 2 + 1.65, 0.12, 0.9, 0.08);
        for (const sx of [-1, 1]) box('woodDark', sx * w * 0.43, by - 0.9, d / 2 + 1.5, 0.22, 1.8, 0.22);   // Stützen
      }
    }
    // Tür (Front, mit Vordach) und Kamin
    box('woodDark', 0, 1.25, d / 2 + 0.1, 1.6, 2.5, 0.2);
    box('trim', 0, 2.75, d / 2 + 0.7, 2.6, 0.16, 1.4);
    box('stone', w * 0.24, h + rh * 0.7, -d * 0.2, 1.1, rh * 0.9 + 1.4, 1.1);
    box('snow', w * 0.24, h + rh * 1.18, -d * 0.2, 1.25, 0.25, 1.25);
    // Schneehaufen an der Hauswand (wirkt eingeschneit)
    for (const sx of [-1, 1]) box('snow', sx * (w / 2 + 0.6), 0.25, 0, 1.6, 0.7, d * 0.9);
    BOXES.push({ cx: p.x, cz: p.z, c: Math.cos(ry), s: Math.sin(ry), hw: w / 2 + 0.6, hd: d / 2 + 1.9 });
  }

  for (const c of CHALETS) chalet(c[0] * DEG, c[1], c[2], c[3], c[4], c[5]);

  // ---- das runde Gebäude in der Mitte (Lodge) -----------------------------
  {
    const base = ground(CX, CZ);
    frame(CX, base, CZ, 0);
    const R = 15;
    const seg = 28;
    const cyl = (r0, r1, h, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
    put('stone', cyl(R + 0.5, R + 0.7, 5.4), 0, 2.0, 0);                 // Sockel
    put('wood', cyl(R, R, 7.2), 0, 8.3, 0);                               // Holzgeschoss
    put('woodDark', cyl(R + 0.15, R + 0.15, 0.3), 0, 4.75, 0);            // Band
    put('woodDark', cyl(R + 0.15, R + 0.15, 0.3), 0, 11.85, 0);
    // Terrassen-Ring mit Geländer (rundum)
    put('woodDark', cyl(R + 3.2, R + 3.2, 0.3), 0, 4.9, 0);
    put('wood', cyl(R + 3.15, R + 3.15, 0.12, true), 0, 5.95, 0);
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      box('wood', Math.sin(a) * (R + 3.1), 5.45, Math.cos(a) * (R + 3.1), 0.1, 1.0, 0.1);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      box('woodDark', Math.sin(a) * (R + 2.9), 2.4, Math.cos(a) * (R + 2.9), 0.32, 4.9, 0.32);   // Stützen
    }
    // Fenster rundum (zwei Reihen) und grosse Fenster unten
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 20; i++) {
        const a = ((i + row * 0.5) / 20) * Math.PI * 2;
        const x = Math.sin(a) * (R + 0.04), z = Math.cos(a) * (R + 0.04);
        box(rnd() > 0.15 ? 'win' : 'glass', x, 7.0 + row * 3.0, z, 1.4, 1.6, 0.14, 0, a, 0);
        box('woodDark', Math.sin(a) * (R + 0.07), 7.0 + row * 3.0, Math.cos(a) * (R + 0.07), 1.75, 1.9, 0.06, 0, a, 0);
      }
    }
    for (let i = 0; i < 14; i++) {
      const a = ((i + 0.5) / 14) * Math.PI * 2;
      box('win', Math.sin(a) * (R + 0.55), 2.3, Math.cos(a) * (R + 0.55), 2.8, 2.6, 0.14, 0, a, 0);
    }
    // Kegeldach mit Schnee, Dachrand dunkel sichtbar
    put('roof', new THREE.ConeGeometry(R + 3.6, 8.6, seg, 1), 0, 12 + 4.3, 0);
    put('snow', new THREE.ConeGeometry(R + 3.1, 8.0, seg, 1), 0, 12 + 4.6, 0);
    // Laterne (Türmchen) mit Fenstern und kleinem Dach
    put('wood', cyl(2.4, 2.4, 2.6), 0, 20.8, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      box('win', Math.sin(a) * 2.42, 20.9, Math.cos(a) * 2.42, 1.0, 1.2, 0.1, 0, a, 0);
    }
    put('roof', new THREE.ConeGeometry(3.2, 3.0, 12, 1), 0, 23.6, 0);
    put('snow', new THREE.ConeGeometry(2.8, 2.6, 12, 1), 0, 23.8, 0);
    box('metal', 0, 26.5, 0, 0.12, 3.2, 0.12);
    // Eingänge (vier Seiten) mit Vordach
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      box('woodDark', Math.sin(a) * (R + 0.7), 1.4, Math.cos(a) * (R + 0.7), 2.4, 2.8, 0.25, 0, a, 0);
    }
    CIRCLES.push({ cx: CX, cz: CZ, r: R + 3.4 });
    world();
  }

  // ---- runder Platz (gepflastert, leicht eingeschneit) ----------------------
  {
    const disc = new THREE.RingGeometry(18.6, 36, 48, 1);
    disc.rotateX(-Math.PI / 2);
    disc.translate(CX, ground(CX, CZ) + 0.04, CZ);
    parts.paving.push(disc);
  }

  // ---- Laternen an der Ringstrasse und um den Platz ------------------------
  const lampPosts = [];
  const lampAt = (x, z) => {
    const y = ground(x, z);
    frame(x, y, z, 0);
    box('metal', 0, 2.1, 0, 0.16, 4.2, 0.16);
    box('metal', 0, 0.2, 0, 0.42, 0.4, 0.42);
    box('dark', 0, 4.25, 0, 0.62, 0.12, 0.62);        // Deckel
    box('lamp', 0, 3.9, 0, 0.44, 0.56, 0.44);         // Glas (leuchtet)
    box('dark', 0, 4.42, 0, 0.18, 0.22, 0.18);
    world();
    lamps.push({ x, y: y + 3.9, z });
    spots.push(new THREE.Vector3(x, y + 0.05, z));
    lampPosts.push({ x, y: y + 4.2, z });
  };
  // Ring um den Platz
  for (let i = 0; i < 12; i++) { const p = at((i / 12) * Math.PI * 2 + 0.26, 37.5); lampAt(p.x, p.z); }
  // Ringstrasse (nur wo Häuser stehen) + Weg nach vorne zu den Liften
  const ring = [];
  for (let a = 70; a <= 290; a += 14) { const p = at(a * DEG, 70); lampAt(p.x, p.z); ring.push(lampPosts[lampPosts.length - 1]); }
  for (const sx of [-1, 1]) for (let r = 52; r <= 128; r += 19) { const p = at(sx * 9 * DEG, r); lampAt(p.x + sx * 3, p.z); }

  // ---- Lichterketten zwischen den Laternen der Ringstrasse -----------------
  for (let i = 0; i < ring.length - 1; i++) {
    const A = ring[i], B = ring[i + 1];
    const n = 9;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      bulbPts.push(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t - 1.1 * 4 * t * (1 - t), A.z + (B.z - A.z) * t);
      bulbCol.push(k % 3 === 0 ? 0xffb36b : 0xfff0d0);
    }
  }
  // Lichterkette an der Lodge-Terrasse (rundum)
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const sag = 0.25 * Math.abs(Math.sin(a * 6));
    bulbPts.push(CX + Math.sin(a) * 18.3, ground(CX, CZ) + 6.3 - sag, CZ + Math.cos(a) * 18.3);
    bulbCol.push(i % 4 === 0 ? 0xffb36b : 0xfff0d0);
  }

  // ---- geschmückte Tanne vorne auf dem Platz -------------------------------
  {
    const p = at(-32 * DEG, 27);
    const ty = ground(p.x, p.z);
    const tree = makeTree(ctx);
    tree.position.set(p.x, ty - 0.25, p.z);
    tree.scale.setScalar(1.6);
    group.add(tree);
    const H = 5.6, R = 2.0;
    for (let i = 0; i < 80; i++) {
      const f = (i + 0.5) / 80;
      const r = R * (1 - f) * 1.35 + 0.15;
      const a = f * Math.PI * 2 * 6;
      bulbPts.push(p.x + Math.cos(a) * r, ty + f * H * 1.4, p.z + Math.sin(a) * r);
      bulbCol.push(i % 6 === 0 ? 0xff9d5c : 0xfff0c8);
    }
  }

  // ---- Bänke um den Platz, Leute (Deko) ------------------------------------
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.6;
    const p = at(a, 33);
    frame(p.x, ground(p.x, p.z), p.z, a);
    box('wood', 0, 0.48, 0, 2.2, 0.1, 0.5);
    box('wood', 0, 0.8, -0.24, 2.2, 0.5, 0.1);
    for (const sx of [-0.9, 0.9]) box('metal', sx, 0.24, 0, 0.1, 0.48, 0.42);
    world();
  }
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    if (Math.cos(a) > 0.75) continue;
    const p = at(a, 22 + rnd() * 50);
    const y = ground(p.x, p.z);
    const hh = 0.92 + rnd() * 0.2;
    const list = i % 3 === 0 ? 'jacketA' : i % 3 === 1 ? 'jacketB' : 'jacketC';
    frame(p.x, y, p.z, rnd() * 6.28);
    box(list, 0, hh * 0.58, 0, 0.46, hh * 0.6, 0.3);
    box('dark', 0, hh * 0.2, 0, 0.4, hh * 0.4, 0.26);
    box('skin', 0, hh * 0.98, 0, 0.24, 0.26, 0.24);
    box(list, 0, hh * 1.15, 0, 0.28, 0.12, 0.26);
    world();
  }

  // ---- Willkommens-Schild am Platz (Richtung Lifte) ------------------------
  {
    const p = at(0, 48);
    const y = ground(p.x, p.z);
    frame(p.x, y, p.z, Math.PI);
    for (const sx of [-1, 1]) box('woodDark', sx * 5.2, 2.4, 0, 0.36, 4.8, 0.36);
    box('woodDark', 0, 4.6, 0, 11.8, 2.3, 0.3);
    box('snow', 0, 5.85, 0, 12.2, 0.25, 0.6);
    world();
    const plane = new THREE.PlaneGeometry(11.3, 2.0);
    plane.translate(0, 0, 0.17);
    plane.rotateY(Math.PI);
    plane.translate(p.x, y + 4.6, p.z);
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: makeSign('STEEZERS', 'SKI VILLAGE'), transparent: true }));
    mesh.userData.noAO = true;
    group.add(mesh);
    // Rückseite (vom Platz aus lesbar)
    const back = plane.clone();
    back.translate(-p.x, -(y + 4.6), -p.z);
    back.rotateY(Math.PI);
    back.translate(p.x, y + 4.6, p.z - 0.0);
    group.add(new THREE.Mesh(back, mesh.material));
  }

  // ---- Meshes zusammenfassen (Leistung) ------------------------------------
  const mats = {
    stone: new THREE.MeshStandardMaterial({ color: 0x8d877d, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a5436, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3d2b1f, roughness: 0.8 }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xece5d8, roughness: 0.92 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.8 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x5b4030, roughness: 0.8 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf6f9fd, roughness: 0.82 }),
    paving: new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.9, side: THREE.DoubleSide }),
    metal: new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.5, metalness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd7b195, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1a2430, roughness: 0.25, metalness: 0.2 }),
    jacketA: new THREE.MeshStandardMaterial({ color: 0xc8453c, roughness: 0.85 }),
    jacketB: new THREE.MeshStandardMaterial({ color: 0x2f6ea8, roughness: 0.85 }),
    jacketC: new THREE.MeshStandardMaterial({ color: 0xd8b23f, roughness: 0.85 }),
    win: new THREE.MeshStandardMaterial({ color: 0x2c2a28, emissive: 0xffa54f, emissiveIntensity: 0.15, roughness: 0.35 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0x3a3026, emissive: 0xffc178, emissiveIntensity: 0.3, roughness: 0.4 }),
  };
  const draw = (list, shadow = true) => {
    if (!parts[list].length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts[list].map((g) => (g.index ? g.toNonIndexed() : g))), mats[list]);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const k of Object.keys(parts)) draw(k, !['snow', 'paving', 'win', 'lamp', 'glass'].includes(k));

  // ---- Glow-Punkte für Laternen und Lichterketten (1 Objekt) ---------------
  const allPts = [];
  const allCol = [];
  const c = new THREE.Color();
  for (const l of lamps) { allPts.push(l.x, l.y, l.z); c.set(0xffd39a); allCol.push(c.r, c.g, c.b); }
  for (let i = 0; i < bulbPts.length; i += 3) { allPts.push(bulbPts[i], bulbPts[i + 1], bulbPts[i + 2]); c.set(bulbCol[i / 3]); allCol.push(c.r, c.g, c.b); }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(allPts, 3));
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(allCol, 3));
  const glowMat = new THREE.PointsMaterial({
    map: canvasGlow(), size: 1.5, sizeAttenuation: true, blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true, opacity: 0, vertexColors: true, fog: true,
  });
  const glows = new THREE.Points(glowGeo, glowMat);
  glows.userData.noAO = true;
  glows.renderOrder = 2;
  group.add(glows);

  // ---- Nacht: nur Werte ändern (keine neuen Shader) ------------------------
  const lights = [[0, 9, 0, 70], [-60, 7, 0, 55], [60, 7, 0, 55], [0, 7, 60, 55]].map(([x, y, dz, r]) => {
    const l = new THREE.PointLight(0xffc98f, 0, r, 1.6);
    l.position.set(CX + x, ground(CX + x, CZ + dz) + y, CZ + dz);
    group.add(l);
    return l;
  });
  const setNight = (k) => {
    const n = Math.max(0, Math.min(1, k));
    mats.win.emissiveIntensity = 0.15 + n * 1.6;
    mats.lamp.emissiveIntensity = 0.3 + n * 3.0;
    glowMat.opacity = n * 0.9;
    glows.visible = n > 0.02;
    lights.forEach((l, i) => { l.intensity = n * (i ? 16 : 30); });
  };
  setNight(0);

  group.userData.setNight = setNight;
  group.userData.lampSpots = spots;
  return group;
}

// --------------------------------------------------------------------------
// Kollision mit den Häusern: schiebt den Fahrer hinaus, gibt das
// Aufpralltempo in Richtung Wand zurück (0 = frei).
// --------------------------------------------------------------------------
export function villageCollide(pos, vel) {
  const rr = 0.45;
  let impact = 0;
  for (let i = 0; i < CIRCLES.length; i++) {
    const k = CIRCLES[i];
    const dx = pos.x - k.cx, dz = pos.z - k.cz;
    const dist = Math.hypot(dx, dz);
    const lim = k.r + rr;
    if (dist >= lim || dist < 1e-6) continue;
    const nx = dx / dist, nz = dz / dist;
    pos.x = k.cx + nx * lim;
    pos.z = k.cz + nz * lim;
    const vn = vel.x * nx + vel.z * nz;
    if (vn < 0) { impact = Math.max(impact, -vn); vel.x -= vn * nx; vel.z -= vn * nz; }
  }
  for (let i = 0; i < BOXES.length; i++) {
    const b = BOXES[i];
    const dx = pos.x - b.cx, dz = pos.z - b.cz;
    if (dx * dx + dz * dz > (b.hw + b.hd + 2) ** 2) continue;
    // in lokale Koordinaten des Hauses (Drehung ry: lokal x = c·dx − s·dz, z = s·dx + c·dz)
    const lx = b.c * dx - b.s * dz;
    const lz = b.s * dx + b.c * dz;
    const hw = b.hw + rr, hd = b.hd + rr;
    if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) continue;
    const px = hw - Math.abs(lx), pz = hd - Math.abs(lz);
    let nlx = 0, nlz = 0;
    if (px < pz) nlx = Math.sign(lx) || 1; else nlz = Math.sign(lz) || 1;
    // Normale zurück in die Welt
    const nx = b.c * nlx + b.s * nlz;
    const nz = -b.s * nlx + b.c * nlz;
    const push = px < pz ? px : pz;
    pos.x += nx * push;
    pos.z += nz * push;
    const vn = vel.x * nx + vel.z * nz;
    if (vn < 0) { impact = Math.max(impact, -vn); vel.x -= vn * nx; vel.z -= vn * nz; }
  }
  return impact;
}

// --------------------------------------------------------------------------
// Kleine Helfer: Schild, Glow-Textur, geschmückte Tanne
// --------------------------------------------------------------------------
function makeSign(title, sub) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 92;
  const g = c.getContext('2d');
  g.fillStyle = '#2a1f18';
  g.fillRect(0, 0, 512, 92);
  g.fillStyle = '#f7f8fa';
  g.font = 'italic 900 46px Inter, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(title, 22, 46);
  g.fillStyle = '#ffb066';
  g.font = '600 20px Inter, Arial, sans-serif';
  g.fillText(sub, 330, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function canvasGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,245,225,1)');
  grad.addColorStop(0.2, 'rgba(255,225,180,0.45)');
  grad.addColorStop(1, 'rgba(255,215,165,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTree(ctx) {
  const { treeGeometry, treeMaterials, TREE_VARIANTS } = ctx;
  const g = new THREE.Group();
  if (!TREE_VARIANTS || !TREE_VARIANTS.length) return g;
  const v = TREE_VARIANTS.find((x) => x.snow) || TREE_VARIANTS[0];
  const geo = treeGeometry(v);
  const mats = treeMaterials();
  const tm = mats[v.snow] || mats[Object.keys(mats)[0]];
  const mesh = new THREE.Mesh(geo, tm.mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}
