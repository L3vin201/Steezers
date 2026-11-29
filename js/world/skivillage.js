// ==========================================================================
// skivillage.js – das Skidorf am Bergfuss (Open World, Etappe 2)
//
// Flache Terrasse, Hotels und Chalets aus Holz/Stein, Lodge, Laternen mit
// warmem Licht, Lichterketten über der Strasse, Leute-Deko. Alles ist
// statisch und wird in wenige Meshes zusammengefasst (ein Zeichnen-Aufruf je
// Material). Fenster und Laternen leuchten in der Nacht (setNight am Ende).
//
// Die Häuser sind feste Kästen für die Kollision (villageCollide) – man kann
// nicht durch die Wände fahren.
// ==========================================================================

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Feste Kästen für die Kollision (Weltkoordinaten) */
const SOLIDS = [];

// --------------------------------------------------------------------------
// Die Häuser (Daten): x/z = Mitte, w/d = Grundfläche, h = Höhe, style
// --------------------------------------------------------------------------
const BUILDINGS = [
  // untere Häuserzeile (Dorfrand, z > 0)
  [-60, 26, 22, 20, 9, 'wood'],
  [62, 30, 20, 20, 8, 'plaster'],
  [-152, 34, 24, 26, 11, 'wood'],
  [158, 40, 26, 24, 10, 'plaster'],
  // Strasse links
  [-64, -14, 20, 18, 10, 'plaster'],
  [-68, -54, 24, 20, 8, 'wood'],
  [-72, -96, 20, 22, 11, 'wood'],
  [-80, -146, 26, 24, 9, 'plaster'],
  // Strasse rechts
  [64, -8, 22, 18, 9, 'wood'],
  [68, -48, 20, 20, 10, 'wood'],
  [74, -90, 24, 22, 8, 'plaster'],
  [80, -142, 26, 24, 11, 'wood'],
  // zweite Reihe (hinter der Strasse)
  [-190, -60, 24, 30, 11, 'wood'],
  [-196, -138, 22, 26, 10, 'wood'],
  [190, -34, 24, 26, 10, 'wood'],
  [196, -116, 26, 28, 12, 'plaster'],
  // Lodge (gross, links am oberen Dorfrand) – die Strasse bergwärts bleibt frei
  [-136, -200, 60, 30, 15, 'lodge'],
  // Ski-Schule / Verleih rechts oben
  [126, -188, 30, 22, 8, 'plaster'],
];

// --------------------------------------------------------------------------
// Bauen
// --------------------------------------------------------------------------
export function buildSkiVillage(ctx) {
  const { heightAt, mergeGeometries } = ctx;
  SOLIDS.length = 0;
  const group = new THREE.Group();
  group.name = 'skivillage';

  const parts = {
    stone: [], wood: [], woodDark: [], plaster: [], roof: [], trim: [],
    win: [], glass: [], metal: [], snow: [], dark: [], jacketA: [], jacketB: [], jacketC: [], skin: [],
  };
  const lamps = [];       // { x, y, z } Laternen-Köpfe
  const bulbPts = [];     // Lichterketten und Baum-Lämpchen
  const bulbCol = [];
  const spots = [];       // Lichtpflocken auf dem Schnee (park.js)
  const rndState = { s: 20261129 };
  const rnd = () => { rndState.s = (rndState.s * 16807) % 2147483647; return rndState.s / 2147483647; };

  const box = (list, x, y, z, w, h, d, ry = 0) => {
    const g = UNIT.clone();
    _q.setFromAxisAngle(UP, ry);
    g.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(w, h, d)));
    parts[list].push(g);
    return g;
  };
  // Kasten um eine Achse kippen (Dächer)
  const slab = (list, x, y, z, w, h, d, rz) => {
    const g = UNIT.clone();
    _q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz);
    g.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(w, h, d)));
    parts[list].push(g);
  };

  // ---- ein Haus ---------------------------------------------------------
  function house(cx, cz, w, d, h, style) {
    const base = heightAt(cx, -cz);   // heightAt rechnet mit d = -z
    const stoneH = style === 'lodge' ? h * 0.42 : Math.min(4.2, h * 0.45);
    // Sockel (Stein) – reicht 1.5 m in den Schnee, damit nichts schwebt
    box('stone', cx, base + stoneH / 2 - 0.6, cz, w + 0.5, stoneH + 1.5, d + 0.5);
    // Obergeschosse
    const woodH = h - stoneH;
    box(style === 'plaster' ? 'plaster' : 'wood', cx, base + stoneH + woodH / 2, cz, w, woodH, d);
    // Eckbalken (Holz) und Stockwerk-Trennband
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) box('woodDark', cx + sx * (w / 2 - 0.1), base + stoneH + woodH / 2, cz + sz * (d / 2 - 0.1), 0.34, woodH, 0.34);
    }
    box('woodDark', cx, base + stoneH + 0.12, cz, w + 0.22, 0.26, d + 0.22);
    // Dach (Satteldach, First längs z) mit Schnee
    const rh = Math.max(2.2, Math.min(style === 'lodge' ? 6.5 : 4.6, d * 0.34));
    const over = 0.9;
    const top = base + h;
    const halfW = w / 2 + over;
    const slope = Math.atan2(rh, halfW);
    const len = Math.hypot(halfW, rh);
    for (const sx of [-1, 1]) {
      const midX = sx * halfW / 2;
      const midY = top + rh / 2;
      slab('roof', cx + midX, midY, cz, len, 0.26, d + over * 2, -sx * slope);
      slab('snow', cx + midX, midY + 0.3, cz, len * 0.995, 0.34, d + over * 2 - 0.1, -sx * slope);
    }
    box('woodDark', cx, top + rh + 0.12, cz, 0.4, 0.34, d + over * 2);   // First
    // Kamin
    if (style !== 'lodge') box('stone', cx + w * 0.24, top + rh * 0.8, cz - d * 0.22, 1.1, rh * 0.9 + 1.2, 1.1);
    // Fenster (warm, in der Nacht hell) und ein paar dunkle
    const floors = Math.max(1, Math.round(woodH / 3.1));
    const fh = woodH / floors;
    for (let f = 0; f < floors; f++) {
      const y = base + stoneH + fh * (f + 0.55);
      const nx = Math.max(1, Math.round(w / 5.2));
      const nz = Math.max(1, Math.round(d / 5.2));
      for (let i = 0; i < nx; i++) {
        const x = cx - w / 2 + (w * (i + 0.5)) / nx;
        for (const sz of [-1, 1]) {
          const lit = rnd() > 0.22;
          box(lit ? 'win' : 'glass', x, y, cz + sz * (d / 2), 1.15, 1.25, 0.14);
          box('trim', x, y + 0.78, cz + sz * (d / 2), 1.45, 0.14, 0.2);
        }
      }
      for (let i = 0; i < nz; i++) {
        const z = cz - d / 2 + (d * (i + 0.5)) / nz;
        for (const sx of [-1, 1]) {
          const lit = rnd() > 0.22;
          box(lit ? 'win' : 'glass', cx + sx * (w / 2), y, z, 0.14, 1.25, 1.15);
        }
      }
    }
    // Balkon zur Strasse (Seite mit kleinerem |x|)
    const side = cx <= 0 ? 1 : -1;
    const by = base + stoneH + fh * 0.55;
    box('woodDark', cx + side * (w / 2 + 0.7), by - 0.55, cz, 1.6, 0.18, d * 0.82);
    box('wood', cx + side * (w / 2 + 1.45), by + 0.4, cz, 0.12, 0.12, d * 0.82);
    for (let i = 0; i < Math.round(d / 1.6); i++) {
      box('wood', cx + side * (w / 2 + 1.45), by + 0.05, cz - d * 0.41 + i * 1.6, 0.1, 0.9, 0.1);
    }
    // Tür (zur Strasse)
    box('woodDark', cx + side * (w / 2 + 0.02), base + stoneH * 0.55, cz + d * 0.2, 0.16, stoneH * 0.8, 1.5);
    SOLIDS.push({ x0: cx - w / 2 - 0.4, x1: cx + w / 2 + 0.4, z0: cz - d / 2 - 0.4, z1: cz + d / 2 + 0.4 });
  }

  for (const b of BUILDINGS) house(b[0], b[1], b[2], b[3], b[4], b[5]);

  // ---- Laternen entlang der Strasse -----------------------------------
  const lampGeo = new THREE.CylinderGeometry(0.1, 0.15, 4.4, 6);
  for (let z = 44; z >= -186; z -= 26) {
    for (const side of [-1, 1]) {
      const x = side * 44;
      const y = heightAt(x, -z);
      const g = lampGeo.clone();
      g.translate(x, y + 2.2, z);
      parts.metal.push(g);
      box('metal', x - side * 0.55, y + 4.3, z, 1.2, 0.12, 0.12);          // Arm
      box('dark', x - side * 0.95, y + 4.42, z, 0.66, 0.1, 0.66);          // Deckel
      lamps.push({ x: x - side * 0.95, y: y + 4.05, z });
      // park.js erwartet Vektoren (Lichtpflocken auf dem Schnee)
      spots.push(new THREE.Vector3(x - side * 1.4, y + 0.05, z));
    }
  }

  // ---- Lichterketten quer über die Strasse -----------------------------
  {
    const CSR = 7;
    for (let z = 30; z >= -180; z -= CSR) {
      const y0 = heightAt(-44, -z) + 4.35;
      const y1 = heightAt(44, -z) + 4.35;
      const sag = 1.5;
      for (let i = 1; i < CSR; i++) {
        const t = i / CSR;
        const x = -44 + 88 * t;
        const y = y0 + (y1 - y0) * t - sag * 4 * t * (1 - t);
        bulbPts.push(x, y, z);
        bulbCol.push(i % 2 ? 0xffd9a0 : 0xfff3dc);
      }
    }
  }

  // ---- Leute (Deko) ----------------------------------------------------
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (28 + rnd() * 16);
    const z = -170 + rnd() * 210;
    const y = heightAt(x, z);
    const hh = 0.92 + rnd() * 0.2;
    const list = i % 3 === 0 ? 'jacketA' : i % 3 === 1 ? 'jacketB' : 'jacketC';
    box(list, x, y + hh * 0.55, z, 0.46, hh * 0.62, 0.3);
    box('dark', x, y + hh * 0.2, z, 0.4, hh * 0.4, 0.26);
    box('skin', x, y + hh * 0.95, z, 0.24, 0.26, 0.24);
    box(list, x, y + hh * 1.12, z, 0.3, 0.12, 0.28);   // Mütze
  }

  // ---- Schneewälle am Strassenrand ------------------------------------
  for (let z = 48; z > -200; z -= 7) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.35) continue;
      const x = side * (41 + rnd() * 1.6);
      box('snow', x, heightAt(x, -z) + 0.22, z, 1.4 + rnd(), 0.45, 5.6);
    }
  }

  // ---- Willkommens-Schild am Dorfeingang ------------------------------
  {
    const sign = makeSign('STEEZERS', 'SKI VILLAGE');
    const y = heightAt(0, -56);
    for (const sx of [-1, 1]) box('woodDark', sx * 5.4, y + 2.4, 56, 0.4, 4.8, 0.4);
    box('woodDark', 0, y + 4.6, 56, 12.2, 2.4, 0.35);
    const plane = new THREE.PlaneGeometry(11.6, 2.1);
    plane.translate(0, y + 4.6, 56 + 0.2);
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: sign, transparent: true }));
    mesh.userData.noAO = true;
    group.add(mesh);
  }

  // ---- grosse Tanne auf dem Platz (geschmückt) -------------------------
  {
    const tx = -26, tz = -112;
    const ty = heightAt(tx, -tz);
    const tree = makeTree(ctx);
    tree.position.set(tx, ty - 0.25, tz);
    tree.scale.setScalar(1.5);
    group.add(tree);
    // Lämpchen als Spirale
    const H = 5.2, R = 1.9;
    for (let i = 0; i < 70; i++) {
      const f = (i + 0.5) / 70;
      const y = ty + f * H * 1.4;
      const r = R * (1 - f) * 1.35 + 0.15;
      const a = f * Math.PI * 2 * 6;
      bulbPts.push(tx + Math.cos(a) * r, y, tz + Math.sin(a) * r);
      bulbCol.push(i % 6 === 0 ? 0xffb070 : 0xfff0c8);
    }
  }

  // ---- Bänke und Fähnchen ----------------------------------------------
  for (let i = 0; i < 6; i++) {
    const z = -40 - i * 26;
    for (const side of [-1, 1]) {
      const x = side * 39;
      const y = heightAt(x, -z);
      box('wood', x, y + 0.48, z, 0.5, 0.1, 2.2);
      box('wood', x + side * 0.24, y + 0.78, z, 0.1, 0.5, 2.2);
      for (const dz of [-0.9, 0.9]) box('metal', x, y + 0.24, z + dz, 0.1, 0.48, 0.1);
    }
  }

  // ---- Meshes zusammenfassen (Leistung) -------------------------------
  const mats = {
    stone: new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.92 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6d4c34, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.8 }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x2f353d, roughness: 0.72, metalness: 0.15 }),
    trim: new THREE.MeshStandardMaterial({ color: 0xd9d2c4, roughness: 0.8 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf6f9fd, roughness: 0.8 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5, metalness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.8 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd7b195, roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1a2430, roughness: 0.25, metalness: 0.2 }),
    jacketA: new THREE.MeshStandardMaterial({ color: 0xc8453c, roughness: 0.85 }),
    jacketB: new THREE.MeshStandardMaterial({ color: 0x2f6ea8, roughness: 0.85 }),
    jacketC: new THREE.MeshStandardMaterial({ color: 0xd8b23f, roughness: 0.85 }),
    // Fenster: leuchten in der Nacht (setNight ändert nur die Stärke – kein Ruckler)
    win: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xffb066, emissiveIntensity: 0.12, roughness: 0.35 }),
    // Laternen: warmes Glas, in der Nacht sehr hell
    lamp: new THREE.MeshStandardMaterial({ color: 0x3a3026, emissive: 0xffc178, emissiveIntensity: 0.3, roughness: 0.4 }),
  };
  const draw = (list, mat, shadow = true) => {
    if (!parts[list].length) return;
    const mesh = new THREE.Mesh(mergeGeometries(parts[list]), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const k of ['stone', 'wood', 'woodDark', 'plaster', 'roof', 'trim', 'snow', 'metal', 'dark', 'skin', 'glass', 'jacketA', 'jacketB', 'jacketC']) draw(k, mats[k], k !== 'snow');
  draw('win', mats.win, false);

  // Laternen-Glas als eigenes Mesh (gleiches Material wie die Fenster? nein: eigene Farbe)
  {
    const geo = new THREE.BoxGeometry(0.5, 0.6, 0.5);
    const merged = [];
    for (const l of lamps) merged.push(geo.clone().translate(l.x, l.y, l.z));
    const mesh = new THREE.Mesh(mergeGeometries(merged), mats.lamp);
    mesh.userData.noAO = true;
    group.add(mesh);
  }

  // ---- Glow-Punkte für Laternen und Lichterketten (1 Objekt) -----------
  const glowTex = canvasGlow();
  const glowGeo = new THREE.BufferGeometry();
  const allPts = [];
  const allCol = [];
  for (const l of lamps) { allPts.push(l.x, l.y, l.z); allCol.push(0xffd39a); }
  for (let i = 0; i < bulbPts.length; i += 3) { allPts.push(bulbPts[i], bulbPts[i + 1], bulbPts[i + 2]); allCol.push(bulbCol[i / 3]); }
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(allPts, 3));
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(allCol, 3));
  const glowMat = new THREE.PointsMaterial({
    map: glowTex, size: 5.4, sizeAttenuation: true, blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true, opacity: 0, vertexColors: true, fog: true,
  });
  const glows = new THREE.Points(glowGeo, glowMat);
  glows.userData.noAO = true;
  glows.renderOrder = 2;
  group.add(glows);

  // ---- Nacht: nur Werte ändern (keine neuen Shader) --------------------
  const lampLight = new THREE.PointLight(0xffc98f, 0, 60, 1.7);
  lampLight.position.set(0, 7, -70);
  group.add(lampLight);
  const lampLight2 = new THREE.PointLight(0xffc98f, 0, 55, 1.7);
  lampLight2.position.set(-30, 7, -170);
  group.add(lampLight2);

  const setNight = (k) => {
    const n = Math.max(0, Math.min(1, k));
    mats.win.emissiveIntensity = 0.12 + n * 1.5;
    mats.lamp.emissiveIntensity = 0.3 + n * 2.6;
    glowMat.opacity = n * 0.85;
    glows.visible = n > 0.02;
    lampLight.intensity = n * 26;
    lampLight2.intensity = n * 18;
  };
  setNight(0);

  // Lichtpflocken auf dem Schnee (park.js schreibt sie in die Uniforms)
  group.userData.setNight = setNight;
  group.userData.lampSpots = spots;
  return group;
}

// --------------------------------------------------------------------------
// Kollision mit Häusern: schiebt den Fahrer aus dem Kasten, gibt das
// Aufpralltempo in Richtung Wand zurück (0 = frei).
// --------------------------------------------------------------------------
export function villageCollide(pos, vel) {
  const r = 0.45;
  let impact = 0;
  for (let i = 0; i < SOLIDS.length; i++) {
    const b = SOLIDS[i];
    if (pos.x <= b.x0 - r || pos.x >= b.x1 + r || pos.z <= b.z0 - r || pos.z >= b.z1 + r) continue;
    const dl = pos.x - (b.x0 - r);
    const dr = (b.x1 + r) - pos.x;
    const dn = pos.z - (b.z0 - r);
    const df = (b.z1 + r) - pos.z;
    const m = Math.min(dl, dr, dn, df);
    if (m === dl) { pos.x = b.x0 - r; if (vel.x > 0) { impact = Math.max(impact, vel.x); vel.x = 0; } }
    else if (m === dr) { pos.x = b.x1 + r; if (vel.x < 0) { impact = Math.max(impact, -vel.x); vel.x = 0; } }
    else if (m === dn) { pos.z = b.z0 - r; if (vel.z > 0) { impact = Math.max(impact, vel.z); vel.z = 0; } }
    else { pos.z = b.z1 + r; if (vel.z < 0) { impact = Math.max(impact, -vel.z); vel.z = 0; } }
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
  g.fillStyle = '#16181d';
  g.fillRect(0, 0, 512, 92);
  g.fillStyle = '#f7f8fa';
  g.font = 'italic 900 46px Inter, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(title, 22, 46);
  g.fillStyle = '#ff7a3c';
  g.font = '600 20px Inter, Arial, sans-serif';
  g.fillText(sub, 326, 50);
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
  grad.addColorStop(0, 'rgba(255,245,225,0.95)');
  grad.addColorStop(0.28, 'rgba(255,225,180,0.35)');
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
