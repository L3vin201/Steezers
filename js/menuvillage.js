// ==========================================================================
// menuvillage.js – Skidorf als Hintergrund der Startseite
//
// Immer dasselbe Dorf (Dorfplatz, Hotel, Kirche, Chalets, Skischule) in
// einem Talkessel mit Bergkranz und Tannen, weit weg vom Park. Licht und
// Himmel kommen von der Tageszeit des gewählten Parks; bei Sonnenaufgang,
// Sonnenuntergang und Nacht brennen die Lichter in den Häusern.
// Die Kamera kreist langsam um den Platz.
// ==========================================================================

import * as THREE from 'three';
import { buildVillage } from './village.js';
import { MOODS, canonicalMood } from './lines.js';
import {
  snowMaterial, snowBumpTexture, treeGeometry, treeMaterials, TREE_VARIANTS,
  noise2, alpineRelief, mountainMaterial,
} from './park.js';

// weit weg vom Park, damit sich nichts überlappt
const ORIGIN = new THREE.Vector3(9000, 0, 0);

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Gelände (lokal): flacher Dorfboden, sanft ansteigende Hänge zum Bergkranz
const gn = noise2(4411);
function ground(x, z) {
  const r = Math.hypot(x, z);
  const bowl = smooth(90, 700, r) ** 1.5 * 110;
  const rolls = (gn(x * 0.012, z * 0.012) - 0.5) * 6 * smooth(40, 120, r);
  // leichtes Gefälle durchs Dorf (wirkt natürlicher als ganz flach)
  return bowl + rolls + z * 0.025;
}

function buildGround() {
  const size = 1700;
  const seg = 190;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const col = new Float32Array(p.count * 3).fill(1);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, snowMaterial(snowBumpTexture()));
  mesh.receiveShadow = true;
  return mesh;
}

/** Bergkranz als Ring-Höhenfeld (gleicher Shader wie die Berge im Park) */
function buildRange(haze) {
  const n = noise2(9031);
  const R0 = 520;
  const R1 = 1700;
  const segA = 360;
  const segR = 46;
  const H = 440;
  const pos = [];
  const alt = [];
  const idx = [];
  for (let j = 0; j <= segR; j++) {
    const k = j / segR;
    const r = R0 + (R1 - R0) * k * k;
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const rise = smooth(R0 + 40, R0 + 320, r);
      const rel = alpineRelief(n, x * 0.0032 + 40, z * 0.0032 + 40);
      const h = ground(x, z) - 4 + rel * H * rise + rise * 40;
      pos.push(x, h, z);
      alt.push(Math.min(1, rel * rise));
    }
  }
  for (let j = 0; j < segR; j++) {
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const b = a + segA + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);   // nach oben zeigend
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aAlt', new THREE.Float32BufferAttribute(alt, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mountainMaterial({ haze }));
  mesh.frustumCulled = false;
  return mesh;
}

/** Tannen ums Dorf (nicht auf Häusern, nicht auf dem Platz) */
function buildTrees(village) {
  const group = new THREE.Group();
  const r = rng(707);
  const per = TREE_VARIANTS.map(() => []);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // Gruppen am Dorfrand und an den Hängen, ein paar Einzelbäume
  for (let g = 0; g < 70; g++) {
    const a = r() * Math.PI * 2;
    const rad = 78 + r() * 380;
    const cx = Math.cos(a) * rad;
    const cz = Math.sin(a) * rad;
    const count = 3 + Math.floor(r() * 10);
    for (let k = 0; k < count; k++) {
      const x = cx + (r() - 0.5) * 26;
      const z = cz + (r() - 0.5) * 26;
      if (Math.hypot(x, z) < 64) continue;
      if (village.occupied(x, -z, 4)) continue;
      const sc = 0.8 + r() * 0.7;
      m.compose(new THREE.Vector3(x, ground(x, z) - 0.2, z), q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(sc, sc * (0.85 + r() * 0.4), sc));
      per[Math.floor(r() * per.length)].push(m.clone());
    }
  }
  const tint = new THREE.Color();
  per.forEach((list, vi) => {
    if (!list.length) return;
    const tm = treeMaterials()[TREE_VARIANTS[vi].snow];
    const mesh = new THREE.InstancedMesh(treeGeometry(TREE_VARIANTS[vi]), tm.mat, list.length);
    mesh.customDepthMaterial = tm.depth;
    mesh.userData.noAO = true;
    list.forEach((mm, i) => {
      mesh.setMatrixAt(i, mm);
      tint.setRGB(0.95 + r() * 0.1, 1, 0.92 + r() * 0.12).multiplyScalar(0.86 + r() * 0.24);
      mesh.setColorAt(i, tint);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  return group;
}

export class MenuVillage {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'menu-village';
    this.group.position.copy(ORIGIN);
    this.group.visible = false;
    scene.add(this.group);
    this.group.add(buildGround());
    this.focus = new THREE.Vector3();
    this.fade = 0;
    this.t = 0;
    this._mood = null;
    this._lit = null;
    this.village = null;
    this.range = null;
    this.trees = null;
  }

  /** Tageszeit des gewählten Parks übernehmen (Lichter an ab Dämmerung) */
  setMood(key) {
    key = canonicalMood(key);
    if (key === this._mood) return;
    this._mood = key;
    const mood = MOODS[key];
    const lit = key !== 'day';
    // Häuser neu bauen, wenn die Lichter an- oder ausgehen
    if (lit !== this._lit) {
      this._lit = lit;
      if (this.village) {
        this.group.remove(this.village.group);
        disposeTree(this.village.group);
      }
      this.village = buildVillage({
        heightAt: (x, d) => ground(x, -d),
        centerX: () => 0,
        halfAt: () => 12,
        LINE: { id: 'menu-village', mood: key, lift: 1, finish: 0, end: 0 },
        lift: null,
        layout: { base: 'square', top: null },
        lights: lit,
      });
      this.group.add(this.village.group);
      if (!this.trees) {
        this.trees = buildTrees(this.village);
        this.group.add(this.trees);
      }
    }
    // Berge: Dunst in der Nebelfarbe der Stimmung
    if (this.range) {
      this.group.remove(this.range);
      this.range.geometry.dispose();
      this.range.material.dispose();
    }
    this.range = buildRange(new THREE.Color(mood.fog.color));
    this.group.add(this.range);
  }

  setActive(on) {
    this.group.visible = on;
  }

  update(dt, camera) {
    this.t += dt;
    if (this.village) this.village.update(dt);
    // langsam um den Platz kreisen, leicht auf und ab
    const t = this.t;
    const a = 0.9 + t * 0.022;
    const rad = 96 + Math.sin(t * 0.045) * 8;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    const y = ground(x, z) + 9 + Math.sin(t * 0.06) * 2;
    camera.position.set(x, y, z).add(ORIGIN);
    this.focus.set(0, ground(0, 0) + 4, 0).add(ORIGIN);
    // fast waagrecht: Dorf im unteren Drittel, Berge und Himmel darüber
    camera.lookAt(this.focus.x, this.focus.y + 9, this.focus.z);
  }
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}
