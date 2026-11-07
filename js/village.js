// ==========================================================================
// village.js – Leben im Start- und Zielbereich
//
// Jeder Park hat unten (Zielbereich) und oben (Start) eigene Gebäude und
// Details: Restaurants, Hütten, Terrassen, Container-Bar, Lodge, Kabinen …
// Alles wird nach Material zusammengeführt (wenige Draw-Calls). Fenster
// leuchten abends und nachts, Kamine rauchen.
// Gebäude stehen ausserhalb der Piste; occupied() sagt Bäumen, Felsen und
// Laternen, wo sie nicht hin sollen.
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOODS } from './lines.js';

// Was in welchem Park steht (unten / oben)
const LAYOUTS = {
  grauhorn: { base: 'chalets', top: 'hut' },
  eisbach: { base: 'containers', top: 'shack' },
  bigsky: { base: 'lodge', top: 'deck' },
  mondhorn: { base: 'cabins', top: 'observatory' },
  bigair: { base: 'stands', top: 'tower' },
};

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

/**
 * @param {{ heightAt, centerX, halfAt, LINE, lift }} ctx
 */
export function buildVillage({ heightAt, centerX, halfAt, LINE, lift, layout = null, lights = null }) {
  const group = new THREE.Group();
  const mood = MOODS[LINE.mood];
  // Fenster leuchten abends/nachts (lights: von aussen vorgegeben, z. B. Dorf im Menü)
  const lit = lights != null ? (lights ? 1 : 0) : mood.lamps ? 1 : 0;
  const accent = new THREE.Color(mood.ui.a);
  const r = rng(LINE.id.length * 97 + 13);
  const spots = [];                               // belegte Flächen { x, d, rad }

  // --- Materialien ------------------------------------------------------
  const M = {
    wood: new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4e321f, roughness: 0.9 }),
    woodLight: new THREE.MeshStandardMaterial({ color: 0xb98a5c, roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.95, flatShading: true }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.9 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3d4450, roughness: 0.6, metalness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.6, metalness: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb8bdc4, roughness: 0.4, metalness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2f4152, roughness: 0.08, metalness: 0.7 }),
    window: new THREE.MeshStandardMaterial({ color: lit ? 0xffd9a0 : 0x3a4a5a, emissive: 0xffb860, emissiveIntensity: lit ? 2.6 : 0, roughness: 0.3 }),
    accent: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.7 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.5 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xe8692a, roughness: 0.6 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2f6fb8, roughness: 0.6 }),
    green: new THREE.MeshStandardMaterial({ color: 0x3f7a4e, roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0b23a, roughness: 0.6 }),
    fire: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(3) }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe0a0).multiplyScalar(3.5) }),
  };
  const parts = {};
  for (const k of Object.keys(M)) parts[k] = [];

  // Geometrie lokal bauen, dann in ein Weltkoordinatensystem (Objekt) setzen
  const obj = (x, y, z, yaw) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
    m.yaw = yaw;
    return m;
  };
  // Feste Grundflächen (gedrehte Rechtecke), gegen die der Fahrer prallt
  const solids = [];
  const solid = (f, cx, cz, w, dep, top) => {
    const c = new THREE.Vector3(cx, 0, cz).applyMatrix4(f);
    solids.push({ x: c.x, z: c.z, yaw: f.yaw, hw: w / 2, hd: dep / 2, top });
  };
  const put = (frame, mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    g.applyMatrix4(frame);
    parts[mat].push(g);
  };
  const box = (frame, mat, w, h, d, x, y, z, rx, ry, rz) => put(frame, mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const cyl = (frame, mat, r1, r2, h, x, y, z, seg = 10) => put(frame, mat, new THREE.CylinderGeometry(r1, r2, h, seg), x, y + h / 2, z);

  // Gebäudeplatz: höchster Punkt unter der Grundfläche, Sockel bis zum tiefsten
  const site = (x, d, w, dep, yaw) => {
    let lo = 1e9;
    let hi = -1e9;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      const lx = (a * w) / 2;
      const lz = (b * dep) / 2;
      const wx = x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
      const wd = d - (-lx * Math.sin(yaw) + lz * Math.cos(yaw));
      const h = heightAt(wx, wd);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    spots.push({ x, d, rad: Math.hypot(w, dep) / 2 + 3 });
    solids.push({ x, z: -d, yaw, hw: w / 2 + 0.2, hd: dep / 2 + 0.2, top: hi + 60 });
    return { y: hi + 0.15, lo };
  };
  // Blickrichtung zur Pistenmitte (lokal +z schaut dorthin)
  const faceCenter = (x, d) => Math.atan2(centerX(d) - x, 0.0001) ;

  // --- Bausteine ---------------------------------------------------------

  /** Satteldach mit Schnee, First entlang x */
  const gableRoof = (f, w, dep, y, rise, over = 0.7, roofMat = 'roof') => {
    const half = dep / 2 + over;
    const len = Math.hypot(half, rise);
    const ang = Math.atan2(rise, half);
    for (const s of [-1, 1]) {
      box(f, roofMat, w + over * 2, 0.22, len, 0, y + rise / 2, s * half / 2, s * ang, 0, 0);
      box(f, 'snow', w + over * 2 - 0.2, 0.16, len - 0.25, 0, y + rise / 2 + 0.19, s * half / 2 - s * 0.03, s * ang, 0, 0);
    }
    // Giebel
    const tri = new THREE.Shape();
    tri.moveTo(-dep / 2, 0);
    tri.lineTo(dep / 2, 0);
    tri.lineTo(0, rise);
    const tg = new THREE.ExtrudeGeometry(tri, { depth: w - 0.02, bevelEnabled: false });
    tg.rotateY(Math.PI / 2);
    put(f, 'wood', tg, -w / 2 + 0.01, y, 0);
  };

  /** Fensterreihe auf einer Wand (lokal: Wand bei z = zw, Blick nach aussen sz) */
  const windows = (f, n, w, y, zw, sz, size = 0.9) => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (w / n);
      box(f, 'window', size, size * 1.1, 0.08, x, y, zw + sz * 0.03);
      box(f, 'woodDark', size + 0.2, 0.12, 0.14, x, y - size * 0.6, zw + sz * 0.06);
    }
  };

  /** Chalet: Steinsockel, Holzwände, Satteldach mit Schnee, Fenster, Kamin */
  const chalet = (x, d, yaw, w, dep, h, { balcony = false, chimney = true, wood = 'wood', storeys = 1 } = {}) => {
    const s = site(x, d, w, dep, yaw);
    const f = obj(x, 0, -d, yaw);
    const sock = Math.max(0.6, s.y - s.lo + 0.4);
    box(f, 'stone', w + 0.3, sock, dep + 0.3, 0, s.y - sock / 2 + 0.4, 0);
    box(f, wood, w, h, dep, 0, s.y + 0.4 + h / 2, 0);
    gableRoof(f, w, dep, s.y + 0.4 + h, Math.min(3.4, dep * 0.32));
    for (let k = 0; k < storeys; k++) {
      const wy = s.y + 0.4 + (h / storeys) * (k + 0.55);
      windows(f, Math.max(2, Math.round(w / 2.6)), w, wy, dep / 2, 1);
      windows(f, Math.max(2, Math.round(w / 2.6)), w, wy, -dep / 2, -1);
    }
    box(f, 'woodDark', 1.1, 2.1, 0.12, w * 0.3, s.y + 0.4 + 1.05, dep / 2 + 0.06); // Tür
    if (balcony) {
      const by = s.y + 0.4 + h * 0.55;
      box(f, 'woodLight', w + 0.6, 0.15, 1.6, 0, by, dep / 2 + 0.8);
      for (let i = 0; i <= 8; i++) box(f, 'woodLight', 0.08, 0.9, 0.08, -w / 2 - 0.3 + (i / 8) * (w + 0.6), by + 0.5, dep / 2 + 1.55);
      box(f, 'woodLight', w + 0.6, 0.1, 0.1, 0, by + 0.95, dep / 2 + 1.55);
    }
    if (chimney) {
      const cy = s.y + 0.4 + h;
      box(f, 'stone', 0.7, 2.4, 0.7, w * 0.25, cy + 1.6, -dep * 0.15);
      smoke.push(new THREE.Vector3(w * 0.25, cy + 2.9, -dep * 0.15).applyMatrix4(f));
    }
    return { f, y: s.y + 0.4 };
  };

  /** Moderner Bau: Betonsockel, Glasfront, Holzverkleidung, Flachdach mit Schnee */
  const modern = (x, d, yaw, w, dep, h, floors = 2) => {
    const s = site(x, d, w, dep, yaw);
    const f = obj(x, 0, -d, yaw);
    const sock = Math.max(0.8, s.y - s.lo + 0.5);
    box(f, 'stone', w + 0.4, sock, dep + 0.4, 0, s.y - sock / 2 + 0.3, 0);
    for (let k = 0; k < floors; k++) {
      const fy = s.y + 0.3 + k * h;
      const ww = w - k * 3;
      box(f, 'woodLight', ww, h, dep - k * 1.5, -k * 1.5, fy + h / 2, -k * 0.75);
      box(f, 'glass', ww - 0.6, h - 0.7, 0.1, -k * 1.5, fy + h / 2, (dep - k * 1.5) / 2 - k * 0.75 + 0.02);
      if (lit) box(f, 'window', ww - 0.8, h - 0.9, 0.05, -k * 1.5, fy + h / 2, (dep - k * 1.5) / 2 - k * 0.75 - 0.03);
      for (let i = 0; i <= 6; i++) box(f, 'dark', 0.1, h - 0.6, 0.14, -k * 1.5 - ww / 2 + 0.3 + (i / 6) * (ww - 0.6), fy + h / 2, (dep - k * 1.5) / 2 - k * 0.75 + 0.06);
      box(f, 'white', ww + 1.2, 0.35, dep - k * 1.5 + 1.2, -k * 1.5, fy + h + 0.15, -k * 0.75);
      box(f, 'snow', ww + 1, 0.2, dep - k * 1.5 + 1, -k * 1.5, fy + h + 0.42, -k * 0.75);
    }
    return { f, y: s.y + 0.3 };
  };

  /** Holzterrasse vor einem Gebäude (lokal vor der Front) */
  const deck = (f, y, w, dep, z0) => {
    solid(f, 0, z0 + dep / 2, w, dep, y + 1);
    box(f, 'woodLight', w, 0.2, dep, 0, y - 0.1, z0 + dep / 2);
    for (const sx of [-1, 1]) for (const sz of [0, 1]) box(f, 'woodDark', 0.2, 1.4, 0.2, sx * (w / 2 - 0.2), y - 0.8, z0 + sz * (dep - 0.2));
    for (let i = 0; i <= 10; i++) box(f, 'woodLight', 0.08, 0.9, 0.08, -w / 2 + (i / 10) * w, y + 0.45, z0 + dep - 0.05);
    box(f, 'woodLight', w, 0.1, 0.1, 0, y + 0.9, z0 + dep - 0.05);
  };

  /** Tisch mit Bänken und Sonnenschirm */
  const table = (f, x, y, z, umbrella = 'red') => {
    box(f, 'woodLight', 1.8, 0.08, 0.8, x, y + 0.75, z);
    box(f, 'woodDark', 0.1, 0.75, 0.6, x - 0.7, y + 0.37, z);
    box(f, 'woodDark', 0.1, 0.75, 0.6, x + 0.7, y + 0.37, z);
    for (const s of [-1, 1]) box(f, 'woodLight', 1.8, 0.07, 0.3, x, y + 0.45, z + s * 0.65);
    if (umbrella) {
      put(f, 'steel', new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), x, y + 1.2, z);
      put(f, umbrella, new THREE.ConeGeometry(1.5, 0.6, 8, 1, true), x, y + 2.4, z);
    }
  };

  /** Liegestuhl */
  const lounger = (f, x, y, z, rot, mat = 'blue') => {
    box(f, mat, 0.65, 0.08, 1.2, x, y + 0.35, z, 0, rot, 0);
    const back = new THREE.BoxGeometry(0.65, 0.08, 0.7);
    put(f, mat, back, x - Math.sin(rot) * 0.8, y + 0.6, z - Math.cos(rot) * 0.8, -0.8, rot, 0);
  };

  /** Skiständer mit ein paar Paar Ski */
  const skiRack = (f, x, y, z) => {
    box(f, 'woodDark', 3, 0.1, 0.1, x, y + 1.0, z);
    for (const sx of [-1.4, 1.4]) box(f, 'woodDark', 0.1, 1.05, 0.1, sx + x, y + 0.5, z);
    const cols = ['orange', 'blue', 'white', 'accent', 'yellow', 'red'];
    for (let i = 0; i < 7; i++) {
      const mat = cols[Math.floor(r() * cols.length)];
      box(f, mat, 0.09, 1.7, 0.03, x - 1.2 + i * 0.4, y + 0.85, z + 0.12, -0.25, 0, (r() - 0.5) * 0.1);
    }
  };

  /** Bank */
  const bench = (f, x, y, z, rot = 0) => {
    box(f, 'woodLight', 1.8, 0.08, 0.4, x, y + 0.45, z, 0, rot, 0);
    box(f, 'woodDark', 1.6, 0.45, 0.08, x, y + 0.22, z, 0, rot, 0);
  };

  /** Schneemobil */
  const snowmobile = (f, x, y, z, rot, mat) => {
    box(f, mat, 0.9, 0.5, 2.0, x, y + 0.55, z, 0, rot, 0);
    box(f, 'dark', 0.7, 0.25, 1.0, x + Math.sin(rot) * 0.4, y + 0.9, z + Math.cos(rot) * 0.4, 0, rot, 0);
    box(f, 'glass', 0.7, 0.35, 0.1, x - Math.sin(rot) * 0.5, y + 1.0, z - Math.cos(rot) * 0.5, -0.4, rot, 0);
    for (const s of [-1, 1]) box(f, 'dark', 0.12, 0.08, 1.4, x + Math.cos(rot) * s * 0.45, y + 0.12, z - Math.sin(rot) * s * 0.45 - Math.cos(rot) * 0.4, 0, rot, 0);
  };

  /** Lichterkette zwischen zwei Punkten (lokal), mit Durchhang */
  const stringLights = (f, a, b, n = 12) => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = a.clone().lerp(b, t);
      p.y -= Math.sin(t * Math.PI) * 0.6;
      put(f, lit ? 'bulb' : 'white', new THREE.SphereGeometry(0.07, 6, 4), p.x, p.y, p.z);
    }
  };

  /** Feuerstelle mit Glut (und Rauch) */
  const firePit = (f, x, y, z) => {
    put(f, 'stone', new THREE.TorusGeometry(0.7, 0.18, 6, 12), x, y + 0.15, z, Math.PI / 2, 0, 0);
    put(f, 'fire', new THREE.ConeGeometry(0.35, 0.8, 7), x, y + 0.45, z);
    for (let i = 0; i < 4; i++) bench(f, x + Math.sin(i * 1.57) * 2, y, z + Math.cos(i * 1.57) * 2, i * 1.57);
    glows.push({ p: new THREE.Vector3(x, y + 0.7, z).applyMatrix4(f), s: 2.4 });
    smoke.push(new THREE.Vector3(x, y + 1.1, z).applyMatrix4(f));
  };

  /** Container (Bar/Shop), optional mit Fensteröffnung */
  const container = (f, x, y, z, mat, rot = 0, open = false) => {
    box(f, mat, 6.06, 2.6, 2.44, x, y + 1.3, z, 0, rot, 0);
    for (let i = 0; i < 9; i++) {
      const lx = -2.8 + i * 0.7;
      box(f, mat, 0.08, 2.4, 2.5, x + Math.cos(rot) * lx, y + 1.3, z - Math.sin(rot) * lx, 0, rot, 0);
    }
    if (open) {
      box(f, 'window', 3.6, 1.0, 0.06, x + Math.sin(rot) * 1.24, y + 1.6, z + Math.cos(rot) * 1.24, 0, rot, 0);
      box(f, mat, 3.8, 0.08, 1.1, x + Math.sin(rot) * 1.7, y + 2.25, z + Math.cos(rot) * 1.7, -0.35, rot, 0); // Klappe
      box(f, 'woodLight', 3.6, 0.08, 0.5, x + Math.sin(rot) * 1.45, y + 1.05, z + Math.cos(rot) * 1.45, 0, rot, 0); // Theke
    }
    box(f, 'snow', 6.0, 0.15, 2.4, x, y + 2.68, z, 0, rot, 0);
  };

  // Laternen- und Feuerschein, Rauchquellen
  const glows = [];
  const smoke = [];

  // --- Plätze ----------------------------------------------------------------
  const side = LINE.lift >= 0 ? 1 : -1;            // Lift steht auf dieser Seite
  const other = -side;
  const finish = LINE.finish;
  const end = LINE.end;
  const at = (d, u) => centerX(d) + u;             // Pistenkoordinaten → x
  const edge = (d) => halfAt(d);
  // eigene Parks: Häuser passend zur Stimmung
  const BY_MOOD = { day: 'bigsky', sunrise: 'grauhorn', sunset: 'eisbach', night: 'mondhorn' };
  const L = layout || LAYOUTS[LINE.id] || LAYOUTS[BY_MOOD[LINE.mood]] || LAYOUTS.grauhorn;

  // ===== Unten (Zielbereich) ================================================
  if (L.base === 'square') {
    buildSquare();
  } else if (L.base === 'chalets') {
    // Bergrestaurant mit grosser Sonnenterrasse, dahinter kleine Chalets
    const d0 = finish + 40;
    const x0 = at(d0, other * (edge(d0) + 9));
    const yaw = faceCenter(x0, d0);
    const c = chalet(x0, d0, yaw, 14, 10, 5.5, { balcony: true, storeys: 2 });
    deck(c.f, c.y, 14, 7, 5);
    for (let i = 0; i < 4; i++) table(c.f, -5 + i * 3.4, c.y, 8.2, i % 2 ? 'red' : 'white');
    skiRack(c.f, 8.5, c.y - 0.4, 6);
    skiRack(c.f, -8.5, c.y - 0.4, 6);
    for (const [dd, uu, w, dp] of [[finish + 8, 14, 7, 6], [finish + 70, 12, 8, 7], [finish + 92, 20, 6, 6], [finish + 18, 26, 6, 5]]) {
      const x = at(dd, other * (edge(dd) + uu));
      chalet(x, dd, faceCenter(x, dd) + (r() - 0.5) * 0.4, w, dp, 3.4, { balcony: r() < 0.5 });
    }
  } else if (L.base === 'containers') {
    // Container-Bar (zwei Ebenen), Food-Truck, DJ-Pult, Lichterketten, Bänke
    const d0 = finish + 34;
    const x0 = at(d0, other * (edge(d0) + 7));
    const yaw = faceCenter(x0, d0);
    const s = site(x0, d0, 14, 8, yaw);
    const f = obj(x0, 0, -d0, yaw);
    box(f, 'woodDark', 15, Math.max(0.6, s.y - s.lo + 0.3), 9, 0, s.y - (s.y - s.lo + 0.3) / 2 + 0.15, 0);
    const y = s.y + 0.15;
    container(f, -3.2, y, -1.5, 'orange', 0, true);
    container(f, 3.2, y, -1.5, 'blue', 0, true);
    container(f, 0, y + 2.75, -1.6, 'accent', 0, false);
    container(f, -6.5, y, 2.5, 'green', Math.PI / 2, false);
    // Dachterrasse auf dem oberen Container: Geländer
    for (let i = 0; i <= 6; i++) box(f, 'steel', 0.06, 0.9, 0.06, -3 + i, y + 5.9, -0.4);
    stringLights(f, new THREE.Vector3(-6, y + 3.3, 1.2), new THREE.Vector3(6, y + 3.3, 6));
    stringLights(f, new THREE.Vector3(6, y + 3.3, 1.2), new THREE.Vector3(-6, y + 3.3, 6));
    for (let i = 0; i < 3; i++) table(f, -3 + i * 3, y, 4.5, null);
    // DJ-Pult mit Boxen
    box(f, 'dark', 2.2, 1.0, 0.9, 6.2, y + 0.5, 4.2);
    for (const sx of [-1, 1]) box(f, 'dark', 0.6, 1.6, 0.6, 6.2 + sx * 1.6, y + 0.8, 4.2);
    // Food-Truck daneben
    const d1 = finish + 62;
    const x1 = at(d1, other * (edge(d1) + 6));
    const s1 = site(x1, d1, 6, 3, faceCenter(x1, d1));
    const f1 = obj(x1, 0, -d1, faceCenter(x1, d1));
    box(f1, 'yellow', 5.5, 2.6, 2.4, 0, s1.y + 1.6, 0);
    box(f1, 'window', 2.6, 0.9, 0.06, 0.4, s1.y + 2.0, 1.22);
    box(f1, 'red', 3, 0.08, 1.0, 0.4, s1.y + 2.75, 1.6, -0.3, 0, 0);
    for (const sx of [-1.8, 1.8]) put(f1, 'dark', new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10), sx, s1.y + 0.4, 1.2, Math.PI / 2, 0, 0);
    for (const sx of [-1.8, 1.8]) put(f1, 'dark', new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10), sx, s1.y + 0.4, -1.2, Math.PI / 2, 0, 0);
  } else if (L.base === 'lodge') {
    // Moderne Glas-Lodge, grosse Sonnenterrasse mit Liegestühlen, Schneemobile
    const d0 = finish + 46;
    const x0 = at(d0, other * (edge(d0) + 12));
    const yaw = faceCenter(x0, d0);
    const m = modern(x0, d0, yaw, 22, 12, 4.2, 2);
    deck(m.f, m.y, 22, 8, 6);
    for (let i = 0; i < 6; i++) lounger(m.f, -9 + i * 3.6, m.y, 10.5, 0, i % 2 ? 'blue' : 'white');
    for (let i = 0; i < 3; i++) table(m.f, -6 + i * 6, m.y, 7.6, 'blue');
    skiRack(m.f, 12.5, m.y - 0.3, 3);
    const d1 = finish + 78;
    const x1 = at(d1, other * (edge(d1) + 8));
    const s1 = site(x1, d1, 8, 5, faceCenter(x1, d1));
    const f1 = obj(x1, 0, -d1, faceCenter(x1, d1));
    snowmobile(f1, -2.4, s1.y - 0.15, 0, 0.3, 'red');
    snowmobile(f1, 0, s1.y - 0.15, 0.3, 0.3, 'blue');
    snowmobile(f1, 2.4, s1.y - 0.15, 0, 0.3, 'yellow');
  } else if (L.base === 'stands') {
    // Tribüne mit Zuschauern neben dem Auslauf, Videowand, Imbiss-Hütte
    const d0 = finish - 40;
    const x0 = at(d0, other * (edge(d0) + 10));
    const yaw = faceCenter(x0, d0);
    const s0 = site(x0, d0, 26, 9, yaw);
    const f = obj(x0, 0, -d0, yaw);
    const sock = Math.max(0.6, s0.y - s0.lo + 0.4);
    box(f, 'stone', 26.4, sock, 9.4, 0, s0.y - sock / 2 + 0.2, 0);
    for (let r2 = 0; r2 < 6; r2++) {
      const y = s0.y + 0.2 + r2 * 0.6;
      const z = 3.6 - r2 * 1.3;
      box(f, 'white', 26, 0.6, 1.3, 0, y + 0.3, z);                  // Stufe
      for (let i = 0; i < 24; i++) box(f, i % 2 ? 'accent' : 'red', 0.8, 0.12, 0.5, -11.5 + i * 1.0, y + 0.66, z - 0.2); // Sitze
    }
    // Dach auf Stützen
    for (const sx of [-12.5, 0, 12.5]) box(f, 'steel', 0.2, 6.5, 0.2, sx, s0.y + 3.4, -4.2);
    box(f, 'white', 27, 0.3, 6, 0, s0.y + 6.8, -1.6, 0.12, 0, 0);
    box(f, 'snow', 26.6, 0.18, 5.6, 0, s0.y + 7.0, -1.6, 0.12, 0, 0);
    // Zuschauer: einfache Figuren in bunten Jacken
    const jackets = ['red', 'blue', 'yellow', 'orange', 'green', 'accent', 'white'];
    for (let i = 0; i < 46; i++) {
      const r2 = Math.floor(r() * 6);
      const y = s0.y + 0.2 + r2 * 0.6 + 0.72;
      const z = 3.4 - r2 * 1.3;
      const x = -11.5 + Math.floor(r() * 24) * 1.0;
      put(f, jackets[Math.floor(r() * jackets.length)], new THREE.CapsuleGeometry(0.22, 0.45, 3, 8), x, y + 0.45, z);
      put(f, 'plaster', new THREE.SphereGeometry(0.15, 8, 6), x, y + 1.05, z);
    }
    // Videowand neben der Tribüne
    const dW = finish - 8;
    const xW = at(dW, other * (edge(dW) + 8));
    const fW = obj(xW, 0, -dW, faceCenter(xW, dW));
    const sW = site(xW, dW, 7, 1.5, faceCenter(xW, dW));
    for (const sx of [-2.6, 2.6]) box(fW, 'steel', 0.25, 6, 0.25, sx, sW.y + 3, 0);
    box(fW, 'dark', 7, 4, 0.3, 0, sW.y + 5.5, 0);
    box(fW, 'window', 6.6, 3.6, 0.05, 0, sW.y + 5.5, 0.17);
    // Imbiss-Hütte im Zielbereich
    const dH = finish + 40;
    const xH = at(dH, other * (edge(dH) + 8));
    const c = chalet(xH, dH, faceCenter(xH, dH), 8, 6, 3.2, { balcony: false });
    for (let i = 0; i < 2; i++) table(c.f, -2 + i * 4, c.y, 5, 'red');
  } else {
    // Kleine Blockhütten mit Licht, Laternen und Feuerstelle
    const cabins = [[finish + 14, 8], [finish + 34, 16], [finish + 52, 9], [finish + 74, 18], [finish + 90, 10]];
    for (const [dd, uu] of cabins) {
      const x = at(dd, other * (edge(dd) + uu));
      chalet(x, dd, faceCenter(x, dd) + (r() - 0.5) * 0.5, 6, 5, 3, { wood: 'woodDark' });
      glows.push({ p: new THREE.Vector3(x + other * -3, heightAt(x, dd) + 2.2, -dd + 3), s: 2 });
    }
    const dF = finish + 44;
    const xF = at(dF, other * (edge(dF) + 4));
    const sF = site(xF, dF, 6, 6, 0);
    firePit(obj(xF, 0, -dF, 0), 0, sF.y - 0.15, 0);
  }

  // ===== Oben (Start) =========================================================
  const dT = -22;
  if (!L.top) {
    // kein Startbereich (Dorf im Menü)
  } else if (L.top === 'hut') {
    const x = at(dT, other * (edge(dT) + 9));
    const c = chalet(x, dT, faceCenter(x, dT), 8, 6, 3.2, { balcony: false });
    for (let i = 0; i < 2; i++) bench(c.f, -2 + i * 4, c.y - 0.4, 4.2);
    skiRack(c.f, 5.5, c.y - 0.4, 2.5);
  } else if (L.top === 'shack') {
    const x = at(dT, other * (edge(dT) + 7));
    const c = chalet(x, dT, faceCenter(x, dT), 5, 4, 2.6, { wood: 'woodLight', chimney: false });
    firePit(c.f, 0, c.y - 0.4, 6);
    stringLights(c.f, new THREE.Vector3(-2.5, c.y + 2.4, 2.1), new THREE.Vector3(2.5, c.y + 2.2, 8));
  } else if (L.top === 'deck') {
    // Aussichtsplattform auf Stelzen mit Fernrohr, daneben eine Iglu-Bar
    const x = at(dT, other * (edge(dT) + 10));
    const yaw = faceCenter(x, dT) + Math.PI; // Blick ins Tal (weg von der Piste)
    const s = site(x, dT, 9, 6, yaw);
    const f = obj(x, 0, -dT, yaw);
    deck(f, s.y + 1.2, 9, 6, -3);
    put(f, 'dark', new THREE.CylinderGeometry(0.05, 0.08, 1.2, 6), 0, s.y + 1.8, 2);
    put(f, 'steel', new THREE.CylinderGeometry(0.1, 0.13, 0.7, 8), 0, s.y + 2.5, 2.2, Math.PI / 2.4, 0, 0);
    const xi = at(dT - 14, other * (edge(dT - 14) + 9));
    const si = site(xi, dT - 14, 6, 6, 0);
    const fi = obj(xi, 0, -(dT - 14), faceCenter(xi, dT - 14));
    put(fi, 'snow', new THREE.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, si.y - 0.2, 0);
    put(fi, 'snow', new THREE.CylinderGeometry(1, 1, 1.8, 10, 1, false, 0, Math.PI), 0, si.y + 0.7, 3, Math.PI / 2, 0, 0);
    box(fi, 'window', 1.2, 1.2, 0.05, 0, si.y + 0.6, 3.8);
  } else if (L.top === 'tower') {
    // Startturm: Stahlgerüst mit Glaskabine, Treppe; Startbogen über dem
    // Anlauf und eine Holz-Startplattform
    const x = at(dT, other * (edge(dT) + 7));
    const s0 = site(x, dT, 6, 6, 0);
    const f = obj(x, 0, -dT, faceCenter(x, dT));
    const H = 13;
    for (const [sx, sz] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) {
      box(f, 'steel', 0.3, H, 0.3, sx, s0.y + H / 2, sz);
      box(f, 'stone', 0.8, 0.6, 0.8, sx, s0.y + 0.1, sz);
    }
    for (let k = 1; k <= 4; k++) {
      const y = s0.y + (k * H) / 4.6;
      for (const [w, d, zz, xx] of [[4.8, 0.14, -2.4, 0], [4.8, 0.14, 2.4, 0], [0.14, 4.8, 0, -2.4], [0.14, 4.8, 0, 2.4]]) box(f, 'steel', w, 0.14, d, xx, y, zz);
      // Diagonalen
      box(f, 'steel', 0.1, 3.4, 0.1, -2.4, y - 1.2, 0, 0.9, 0, 0);
      box(f, 'steel', 0.1, 3.4, 0.1, 2.4, y - 1.2, 0, -0.9, 0, 0);
    }
    // Kabine oben
    box(f, 'white', 6.4, 0.4, 6.4, 0, s0.y + H + 0.2, 0);
    box(f, 'glass', 6, 2.6, 6, 0, s0.y + H + 1.7, 0);
    if (lit) box(f, 'window', 5.8, 2.2, 5.8, 0, s0.y + H + 1.7, 0);
    box(f, 'accent', 6.6, 0.5, 6.6, 0, s0.y + H + 3.2, 0);
    box(f, 'white', 7.2, 0.3, 7.2, 0, s0.y + H + 3.6, 0);
    box(f, 'snow', 7, 0.18, 7, 0, s0.y + H + 3.85, 0);
    // Treppe aussen (Zickzack)
    for (let i = 0; i < 12; i++) {
      const y = s0.y + 0.6 + i * (H / 12);
      const dir = Math.floor(i / 3) % 2 ? 1 : -1;
      box(f, 'woodLight', 1.1, 0.12, 1.4, 3.2, y, dir * (1.6 - (i % 3) * 1.1));
    }
    for (const sz of [-2, 0, 2]) box(f, 'steel', 0.08, H, 0.08, 3.8, s0.y + H / 2, sz);
    // Startbogen über dem Anlauf (zwei Gitterstützen, Querträger in Parkfarbe)
    const dG = -4;
    const cG = centerX(dG);
    const gy = heightAt(cG, dG);
    const fG = obj(cG, 0, -dG, 0);
    for (const sx of [-6.5, 6.5]) {
      box(fG, 'dark', 0.6, 6.5, 0.6, sx, gy + 3.25, 0);
      for (let k = 0; k < 6; k++) box(fG, 'steel', 0.65, 0.08, 0.08, sx, gy + 0.6 + k * 1.05, 0.31);
      solids.push({ x: cG + sx, z: -dG, yaw: 0, hw: 0.4, hd: 0.4, top: gy + 7 });
    }
    box(fG, 'dark', 13.6, 1.1, 0.7, 0, gy + 6.7, 0);
    box(fG, 'accent', 12.6, 0.8, 0.05, 0, gy + 6.7, 0.37);
    box(fG, 'accent', 12.6, 0.8, 0.05, 0, gy + 6.7, -0.37);
    // Holz-Startplattform hinter dem Bogen mit Geländer
    const dP = -14;
    const fP = obj(centerX(dP), 0, -dP, 0);
    const py = heightAt(centerX(dP), dP);
    box(fP, 'woodLight', 12, 0.25, 16, 0, py + 0.05, 0);
    for (const sx of [-6, 6]) {
      for (let i = 0; i <= 8; i++) box(fP, 'woodDark', 0.1, 1, 0.1, sx, py + 0.6, -8 + i * 2);
      box(fP, 'woodDark', 0.1, 0.1, 16, sx, py + 1.1, 0);
    }
  } else {
    // Sternwarte: runder Bau mit Kuppel und Spalt, warmes Fenster
    const x = at(dT, other * (edge(dT) + 10));
    const s = site(x, dT, 7, 7, 0);
    const f = obj(x, 0, -dT, faceCenter(x, dT));
    put(f, 'stone', new THREE.CylinderGeometry(3.4, 3.6, 3.2, 20), 0, s.y + 1.4, 0);
    put(f, 'white', new THREE.SphereGeometry(3.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, s.y + 3.0, 0);
    box(f, 'dark', 0.9, 3.2, 3.4, 0, s.y + 4.4, 0, 0.5, 0, 0);
    box(f, 'window', 1.0, 1.1, 0.06, 0, s.y + 1.6, 3.5);
    box(f, 'woodDark', 1.0, 2.0, 0.06, 2.0, s.y + 1.0, 2.9, 0, 0.6, 0);
    bench(f, -2.5, s.y - 0.2, 5);
    glows.push({ p: new THREE.Vector3(0, s.y + 1.6, 4).applyMatrix4(f), s: 2.2 });
  }


  // ===== Skidorf (Hintergrund im Menü) =======================================
  // Dorfplatz in der Mitte (0, 0) mit Feuerstelle und Laternen, ringsum
  // Chalets, Hotel mit Terrasse, Kirche mit Turm, Skischule. Alle Häuser
  // schauen zum Platz; Lichterketten über dem Platz.
  function buildSquare() {
    const faceTo = (x, d) => Math.atan2(-x, d);
    const W = obj(0, 0, 0, 0);
    const gy = (x, d) => heightAt(x, d);

    // Hotel (Nordseite), grosse Terrasse mit Tischen, Skiständer
    const hotel = chalet(0, 32, faceTo(0, 32), 17, 11, 7, { balcony: true, storeys: 2 });
    deck(hotel.f, hotel.y, 17, 6, 5.5);
    for (let i = 0; i < 4; i++) table(hotel.f, -6 + i * 4, hotel.y, 8.4, i % 2 ? 'red' : 'white');
    skiRack(hotel.f, 10, hotel.y - 0.4, 7);
    skiRack(hotel.f, -10, hotel.y - 0.4, 7);

    // Kirche mit Turm (Westseite)
    {
      const x = -30;
      const d = 18;
      const yaw = faceTo(x, d);
      const s = site(x, d, 8, 14, yaw);
      const f = obj(x, 0, -d, yaw);
      box(f, 'stone', 8.3, 1.2, 14.3, 0, s.y - 0.2, 0);
      box(f, 'plaster', 8, 6, 14, 0, s.y + 3.4, 0);
      // Satteldach längs (First entlang z): Dach um 90° gedreht
      const fr = obj(x, 0, -d, yaw + Math.PI / 2);
      gableRoof(fr, 14, 8, s.y + 6.4, 3.2, 0.6, 'roof');
      for (const z of [-4, 0, 4]) for (const sx of [-1, 1]) box(f, 'window', 0.08, 2.2, 0.9, sx * 4.02, s.y + 3.8, z);
      box(f, 'woodDark', 1.6, 2.8, 0.15, 0, s.y + 1.8, 7.05);       // Portal
      // Turm vorne
      box(f, 'plaster', 3.4, 15, 3.4, 0, s.y + 7.5 + 0.4, 8.6);
      box(f, 'woodDark', 3.5, 0.3, 3.5, 0, s.y + 12.6, 8.6);
      for (const [ax, az] of [[0, 1.72], [0, -1.72], [1.72, 0], [-1.72, 0]]) box(f, 'dark', az ? 1.1 : 0.06, 1.6, az ? 0.06 : 1.1, ax, s.y + 13.6, 8.6 + az); // Schallöffnungen
      put(f, 'white', new THREE.CylinderGeometry(0.9, 0.9, 0.1, 16), 0, s.y + 11.2, 10.33, Math.PI / 2, 0, 0); // Uhr
      put(f, 'roof', new THREE.ConeGeometry(2.6, 6.5, 4), 0, s.y + 15.4 + 3.25, 8.6, 0, Math.PI / 4, 0);
      put(f, 'snow', new THREE.ConeGeometry(2.45, 2.2, 4), 0, s.y + 15.6 + 1.1, 8.6, 0, Math.PI / 4, 0);
      box(f, 'yellow', 0.08, 1.2, 0.08, 0, s.y + 22.3, 8.6);
      box(f, 'yellow', 0.6, 0.08, 0.08, 0, s.y + 22.5, 8.6);
    }

    // Skischule / Verleih (moderner Bau, Ostseite)
    const school = modern(30, 14, faceTo(30, 14), 13, 8, 3.2, 2);
    skiRack(school.f, -4, school.y - 0.3, 5.5);
    skiRack(school.f, 0, school.y - 0.3, 5.5);
    snowmobile(school.f, 5, school.y - 0.3, 6, 0.4, 'orange');

    // Chalets im Ring um den Platz
    const ring = [
      [22, 34, 8, 7, 3.6], [-20, 38, 7, 6, 3.4], [38, -8, 8, 7, 3.6], [-40, -6, 9, 7, 3.8],
      [26, -32, 7, 6, 3.4], [-26, -34, 8, 6, 3.4], [44, 34, 7, 6, 3.4], [-48, 36, 8, 7, 3.6],
      [56, 10, 7, 6, 3.2], [-60, 14, 7, 6, 3.4], [10, 58, 8, 7, 3.6], [-10, 62, 7, 6, 3.2],
    ];
    for (const [x, d, w, dp, h] of ring) {
      chalet(x, d, faceTo(x, d) + (r() - 0.5) * 0.35, w, dp, h, { balcony: r() < 0.6, wood: r() < 0.3 ? 'woodDark' : 'wood' });
    }

    // Platz: Feuerstelle, Bänke, Brunnen-Tanne mit Lichterkette, Laternen
    firePit(W, -6, gy(-6, -4), 4);
    {
      // geschmückte Tanne in der Platzmitte
      const tx = 7;
      const tz = -3;
      const ty = gy(tx, -tz);
      for (let k = 0; k < 5; k++) put(W, 'green', new THREE.ConeGeometry(2.6 - k * 0.45, 2.2, 9), tx, ty + 1.2 + k * 1.3, tz);
      put(W, 'yellow', new THREE.OctahedronGeometry(0.35), tx, ty + 8.1, tz);
      for (let i = 0; i < 26; i++) {
        const k = i / 26;
        const a = i * 2.4;
        const rad = 2.5 * (1 - k * 0.85);
        put(W, lit ? 'bulb' : 'red', new THREE.SphereGeometry(0.1, 6, 4), tx + Math.cos(a) * rad, ty + 1.0 + k * 6.6, tz + Math.sin(a) * rad);
      }
      if (lit) glows.push({ p: new THREE.Vector3(tx, ty + 4, tz), s: 7 });
    }
    // Laternen rund um den Platz
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.3;
      const x = Math.cos(a) * 16;
      const z = Math.sin(a) * 16;
      const y = gy(x, -z);
      put(W, 'dark', new THREE.CylinderGeometry(0.07, 0.1, 3.4, 6), x, y + 1.7, z);
      box(W, 'dark', 0.45, 0.12, 0.45, x, y + 3.45, z);
      put(W, lit ? 'bulb' : 'white', new THREE.SphereGeometry(0.17, 8, 6), x, y + 3.25, z);
      glows.push({ p: new THREE.Vector3(x, y + 3.25, z), s: 3.2 });
    }
    // Lichterketten quer über den Platz
    const hy = gy(0, 0) + 5.2;
    stringLights(W, new THREE.Vector3(-16, hy, -14), new THREE.Vector3(16, hy, 14), 20);
    stringLights(W, new THREE.Vector3(-16, hy, 14), new THREE.Vector3(16, hy, -14), 20);
    for (const [x, z] of [[-16, -14], [16, 14], [-16, 14], [16, -14]]) put(W, 'woodDark', new THREE.CylinderGeometry(0.1, 0.12, 5.4, 6), x, gy(x, -z) + 2.7, z);
    // Bänke und Skiständer am Platzrand
    for (const [x, z, rot] of [[-12, 8, 0.6], [12, 9, -0.6], [-13, -8, 2.5], [13, -9, -2.5]]) bench(W, x, gy(x, -z), z, rot);
    skiRack(W, -2, gy(-2, 12), -12);
  }

  // --- Zusammenführen ---------------------------------------------------------
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), M[k]);
    mesh.castShadow = k !== 'window' && k !== 'bulb' && k !== 'fire';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Lichtschein (nur abends/nachts) an Fenstern, Laternen und Feuer
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,210,150,0.9)');
    grad.addColorStop(0.35, 'rgba(255,180,110,0.3)');
    grad.addColorStop(1, 'rgba(255,170,100,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  if (lit) {
    const gm = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const g of glows) {
      const sp = new THREE.Sprite(gm);
      sp.position.copy(g.p);
      sp.scale.set(g.s, g.s, 1);
      group.add(sp);
    }
  }

  // Rauch aus Kaminen und Feuerstellen: aufsteigende, verblassende Wölkchen
  const puffMat = new THREE.SpriteMaterial({ map: glowTex, color: lit ? 0x9aa0b4 : 0xd8dce6, transparent: true, opacity: 0.5, depthWrite: false });
  puffMat.blending = THREE.NormalBlending;
  const puffs = [];
  for (const p of smoke) {
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(puffMat.clone());
      group.add(sp);
      puffs.push({ sp, base: p, t: i / 6 });
    }
  }
  function update(dt) {
    for (const q of puffs) {
      q.t = (q.t + dt * 0.18) % 1;
      const k = q.t;
      q.sp.position.set(q.base.x + k * 1.6, q.base.y + k * 6, q.base.z - k * 0.8);
      const s = 0.8 + k * 3.2;
      q.sp.scale.set(s, s, 1);
      q.sp.material.opacity = 0.42 * Math.sin(k * Math.PI);
    }
  }

  /** Steht an (x, d) schon etwas? (für Bäume, Felsen, Laternen) */
  function occupied(x, d, pad = 0) {
    return spots.some((s) => Math.hypot(x - s.x, d - s.d) < s.rad + pad);
  }

  /**
   * Fahrer gegen Gebäude: aus der Grundfläche schieben, Tempo in die Wand
   * wegnehmen. Rückgabe: Aufpralltempo (m/s) in die Wand, 0 = kein Kontakt.
   */
  function collide(pos, vel, rad = 0.45) {
    let hit = 0;
    for (const b of solids) {
      if (pos.y > b.top) continue;
      const dx = pos.x - b.x;
      const dz = pos.z - b.z;
      if (Math.abs(dx) > b.hw + b.hd + 2 || Math.abs(dz) > b.hw + b.hd + 2) continue;
      const c = Math.cos(b.yaw);
      const sn = Math.sin(b.yaw);
      const lx = dx * c - dz * sn;
      const lz = dx * sn + dz * c;
      const px = b.hw + rad - Math.abs(lx);
      const pz = b.hd + rad - Math.abs(lz);
      if (px <= 0 || pz <= 0) continue;
      const nlx = px < pz ? Math.sign(lx) || 1 : 0;
      const nlz = px < pz ? 0 : Math.sign(lz) || 1;
      const nx = nlx * c + nlz * sn;
      const nz = -nlx * sn + nlz * c;
      const pen = Math.min(px, pz);
      pos.x += nx * pen;
      pos.z += nz * pen;
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        hit = Math.max(hit, -vn);
        vel.x -= nx * vn;
        vel.z -= nz * vn;
        vel.x *= 0.85;
        vel.z *= 0.85;
      }
    }
    return hit;
  }

  return { group, update, occupied, collide };
}
