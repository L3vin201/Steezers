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
  bigair: { base: null, top: 'tower' },          // City Air: Ziel ist ein Platz mit Zuschauern rundum (city.js)
  timberline: { base: 'cabins', top: 'hut' },   // Wald-Run: Holzhütten im Ziel, Hütte am Start
  skyline: { base: 'stands', top: 'tower' },     // Big-Air-Park: Tribüne im Ziel, Startturm mit Startbogen
  glasshouse: { base: null, top: null },          // Skihalle: alles steht in der Halle (hall.js)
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


/** Oberflächen-Struktur per Shader (Weltkoordinaten): Bretter, Putz, Stein */
function surface(mat, kind) {
  mat.customProgramCacheKey = () => `vsurf-${kind}`;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfW;\nvarying vec3 vSurfN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSurfN = normalize(mat3(modelMatrix) * objectNormal);');
    const body = {
      boards: `
        float row = vSurfW.y * 5.0;                       // Bretter ca. 20 cm
        float id = floor(row);
        float f = fract(row);
        float gap = smoothstep(0.0, 0.06, f) * smoothstep(1.0, 0.94, f);
        float along = abs(vSurfN.x) > abs(vSurfN.z) ? vSurfW.z : vSurfW.x;
        float grain = sh_n(vec2(along * 1.3, row * 9.0)) * 0.5 + sh_n(vec2(along * 7.0, row * 30.0)) * 0.5;
        float tone = 0.82 + 0.3 * sh_h(vec2(id, floor(along / 3.1)));
        // Dächer/Böden (waagrecht): keine Brettfugen, nur Maserung
        float wall = 1.0 - step(0.7, abs(vSurfN.y));
        diffuseColor.rgb *= mix(1.0, tone * (0.68 + 0.32 * gap), wall) * (0.9 + 0.22 * grain);`,
      boardsV: `
        float along = abs(vSurfN.x) > abs(vSurfN.z) ? vSurfW.z : vSurfW.x;
        float f = fract(along * 8.0);
        diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 0.12, f) * smoothstep(1.0, 0.88, f);`,
      plaster: `
        float n = sh_n(vSurfW.xz * 1.7 + vSurfW.y * 2.3) * 0.6 + sh_n(vSurfW.xy * 6.0 + vSurfW.z) * 0.4;
        float stain = smoothstep(0.6, 1.0, sh_n(vec2(vSurfW.x + vSurfW.z, vSurfW.y * 4.0) * 0.6));
        diffuseColor.rgb *= (0.9 + 0.12 * n) * (1.0 - 0.08 * stain);`,
      stone: `
        vec2 q = vec2(vSurfW.x + vSurfW.z, vSurfW.y) * vec2(2.2, 3.4);
        q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
        vec2 g = fract(q);
        float joint = smoothstep(0.0, 0.08, g.x) * smoothstep(1.0, 0.92, g.x) * smoothstep(0.0, 0.1, g.y) * smoothstep(1.0, 0.9, g.y);
        diffuseColor.rgb *= (0.7 + 0.35 * sh_h(floor(q))) * (0.6 + 0.4 * joint);`,
    }[kind];
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurfW; varying vec3 vSurfN;
        float sh_h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sh_n(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sh_h(i), sh_h(i + vec2(1.0, 0.0)), f.x), mix(sh_h(i + vec2(0.0, 1.0)), sh_h(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {${body}
        }`);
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
    wood: new THREE.MeshStandardMaterial({ color: 0x9a6740, roughness: 0.85 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4e321f, roughness: 0.9 }),
    woodLight: new THREE.MeshStandardMaterial({ color: 0xb98a5c, roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.95, flatShading: true }),
    plaster: new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.9 }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3d4450, roughness: 0.6, metalness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.6, metalness: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb8bdc4, roughness: 0.4, metalness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2f4152, roughness: 0.08, metalness: 0.7 }),
    // warmes Licht hinter Vorhängen: deutlich gedämpft, sonst überstrahlt es im Dunkeln
    window: new THREE.MeshStandardMaterial({ color: lit ? 0x8a6a48 : 0x3a4a5a, emissive: 0xffa94d, emissiveIntensity: lit ? 0.9 : 0, roughness: 0.4 }),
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
  // Holz als Bretter (waagrecht, mit Fugen und Maserung), Putz und Stein leicht
  // fleckig – berechnet aus der Weltposition, die Geometrie hat keine UVs
  surface(M.wood, 'boards');
  surface(M.woodDark, 'boards');
  surface(M.woodLight, 'boards');
  surface(M.plaster, 'plaster');
  surface(M.stone, 'stone');
  M.shutterGreen = new THREE.MeshStandardMaterial({ color: 0x2f5a3c, roughness: 0.7 });
  M.shutterRed = new THREE.MeshStandardMaterial({ color: 0x8a2a22, roughness: 0.7 });
  M.frame = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.6 });
  // Fensterglas ohne Licht: dunkel, spiegelt Himmel und Umgebung
  M.pane = new THREE.MeshStandardMaterial({ color: 0x1a2229, roughness: 0.08, metalness: 0.85 });
  M.pane.userData.keepEnv = true;
  M.pane.envMapIntensity = 1.2;
  M.track = new THREE.MeshStandardMaterial({ color: 0xd9dde4, roughness: 0.95 });
  M.rut = new THREE.MeshStandardMaterial({ color: 0xb4bac4, roughness: 0.9 });
  surface(M.shutterGreen, 'boardsV');
  surface(M.shutterRed, 'boardsV');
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
  if (L.base === 'square' || !L.base) {
    // Dorfstrasse: wird weiter unten gebaut (braucht die Chalet-Bausteine); ohne base: nichts (Skihalle)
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
  // Dorfstrasse (entlang z, Blick von +z nach -z): beidseitig grosse
  // Alpenchalets, Giebel zur Strasse, am Ende Platz und Kirche vor den Bergen.

  /** Fenster mit Rahmen, Sprossen und Fensterläden (Wand bei zw, Blick nach sz) */
  const alpineWindow = (f, x, y, zw, sz, ww, wh, shutter) => {
    const z = zw + sz * 0.04;
    box(f, 'frame', ww + 0.24, wh + 0.24, 0.1, x, y, zw + sz * 0.02);
    // am Tag spiegelndes Glas; abends brennt nicht überall Licht
    box(f, lit && r() < 0.72 ? 'window' : 'pane', ww, wh, 0.06, x, y, z);
    box(f, 'frame', 0.07, wh, 0.08, x, y, z + sz * 0.02);
    box(f, 'frame', ww, 0.07, 0.08, x, y + wh * 0.12, z + sz * 0.02);
    box(f, 'woodDark', ww + 0.4, 0.1, 0.24, x, y - wh / 2 - 0.14, zw + sz * 0.1);
    if (shutter) for (const s2 of [-1, 1]) box(f, shutter, ww * 0.52, wh + 0.1, 0.06, x + s2 * (ww * 0.78 + 0.08), y, zw + sz * 0.05);
  };

  /**
   * Alpenchalet: Steinsockel, Erdgeschoss verputzt (oder Laden mit grossen
   * Fenstern), darüber Holzgeschosse mit Balkonen über die ganze Front,
   * tief heruntergezogenes Satteldach mit dicker Schneeschicht.
   * Lokal +z = Front (Giebel zur Strasse).
   */
  const alpine = (x, d, yaw, w, dep, floors, { shop = false, shutter = 'shutterGreen' } = {}) => {
    const s = site(x, d, w, dep, yaw);
    const f = obj(x, 0, -d, yaw);
    const sock = Math.max(0.7, s.y - s.lo + 0.5);
    box(f, 'stone', w + 0.25, sock, dep + 0.25, 0, s.y - sock / 2 + 0.35, 0);
    const g0 = s.y + 0.35;
    const gh = 3.3;
    const fh = 2.9;
    // Erdgeschoss
    box(f, shop ? 'stone' : 'plaster', w, gh, dep, 0, g0 + gh / 2, 0);
    if (shop) {
      for (const sx of [-1, 1]) {
        box(f, 'woodDark', w * 0.36 + 0.2, 2.3, 0.12, sx * w * 0.24, g0 + 1.5, dep / 2 + 0.03);
        box(f, 'window', w * 0.36, 2.1, 0.06, sx * w * 0.24, g0 + 1.5, dep / 2 + 0.1);
      }
      box(f, 'woodDark', 1.2, 2.4, 0.14, 0, g0 + 1.2, dep / 2 + 0.06);
      box(f, 'accent', w + 0.4, 0.12, 1.4, 0, g0 + 2.95, dep / 2 + 0.6, 0.25, 0, 0);   // Vordach
      box(f, 'snow', w + 0.3, 0.14, 1.3, 0, g0 + 3.08, dep / 2 + 0.58, 0.25, 0, 0);
    } else {
      const n = Math.max(2, Math.round(w / 3));
      for (let i = 0; i < n; i++) alpineWindow(f, (i - (n - 1) / 2) * (w / n), g0 + 1.7, dep / 2, 1, 0.95, 1.2, shutter);
      box(f, 'woodDark', 1.1, 2.2, 0.12, w / 2 - 1.2, g0 + 1.1, dep / 2 + 0.06);
    }
    // Seitenfenster Erdgeschoss
    for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) box(f, 'window', 0.06, 1.1, 0.9, sx * (w / 2 + 0.03), g0 + 1.7, -dep * 0.25 + k * dep * 0.4);
    // Holzgeschosse
    let top = g0 + gh;
    for (let k = 0; k < floors - 1; k++) {
      const y0 = top;
      box(f, k % 2 ? 'woodDark' : 'wood', w + 0.1, fh, dep + 0.1, 0, y0 + fh / 2, 0);
      box(f, 'woodDark', w + 0.3, 0.22, dep + 0.3, 0, y0 + 0.05, 0);   // Gesims
      const n = Math.max(2, Math.round(w / 2.7));
      for (let i = 0; i < n; i++) {
        alpineWindow(f, (i - (n - 1) / 2) * (w / n), y0 + 1.5, dep / 2 + 0.05, 1, 0.85, 1.15, shutter);
        alpineWindow(f, (i - (n - 1) / 2) * (w / n), y0 + 1.5, -dep / 2 - 0.05, -1, 0.85, 1.15, null);
      }
      for (const sx of [-1, 1]) for (let j = 0; j < 3; j++) box(f, 'window', 0.06, 1.0, 0.8, sx * (w / 2 + 0.08), y0 + 1.5, -dep * 0.3 + j * dep * 0.3);
      // Balkon über die ganze Front
      const by = y0 + 0.25;
      box(f, 'woodLight', w + 0.6, 0.16, 1.5, 0, by, dep / 2 + 0.8);
      box(f, 'woodDark', w + 0.6, 0.12, 0.12, 0, by + 1.05, dep / 2 + 1.5);
      const posts = Math.round((w + 0.6) / 0.16);
      for (let i = 0; i <= posts; i += 1) box(f, 'woodLight', 0.08, 0.95, 0.03, -w / 2 - 0.3 + (i / posts) * (w + 0.6), by + 0.55, dep / 2 + 1.5);
      box(f, 'snow', w + 0.5, 0.1, 0.12, 0, by + 1.14, dep / 2 + 1.5);
      for (const sx of [-1, 1]) box(f, 'woodDark', 0.14, 0.5, 1.3, sx * (w / 2 + 0.2), by - 0.3, dep / 2 + 0.7, 0.4, 0, 0); // Konsolen
      top += fh;
    }
    // Dach: First senkrecht zur Strasse, Giebel vorne, weit überstehend
    const rise = w * 0.36;
    const over = 1.4;
    const fr = obj(x, 0, -d, yaw + Math.PI / 2);
    const half = w / 2 + over;
    const len = Math.hypot(half, rise);
    const ang = Math.atan2(rise, half);
    for (const sd of [-1, 1]) {
      box(fr, 'woodDark', dep + over * 2, 0.3, len, 0, top + rise / 2, sd * half / 2, sd * ang, 0, 0);
      box(fr, 'snow', dep + over * 2 - 0.1, 0.45, len - 0.15, 0, top + rise / 2 + 0.36, sd * half / 2 - sd * 0.05, sd * ang, 0, 0);
      box(fr, 'snow', dep + over * 2, 0.35, 0.5, 0, top - 0.05, sd * (half - 0.2), 0, 0, 0);  // Schneewulst an der Traufe
    }
    // Giebelfeld vorne/hinten (Holz) mit Fenster
    const tri = new THREE.Shape();
    tri.moveTo(-w / 2, 0);
    tri.lineTo(w / 2, 0);
    tri.lineTo(0, rise);
    const tg = new THREE.ExtrudeGeometry(tri, { depth: dep, bevelEnabled: false });
    put(f, 'wood', tg, 0, top, -dep / 2);
    alpineWindow(f, 0, top + rise * 0.35, dep / 2 + 0.02, 1, 0.8, 1.0, shutter);
    // Kamin mit Rauch
    box(f, 'stone', 0.8, 2.6, 0.8, w * 0.22, top + rise * 0.55 + 0.9, -dep * 0.2);
    box(f, 'snow', 0.95, 0.2, 0.95, w * 0.22, top + rise * 0.55 + 2.25, -dep * 0.2);
    smoke.push(new THREE.Vector3(w * 0.22, top + rise * 0.55 + 2.5, -dep * 0.2).applyMatrix4(f));
    // Schneehaufen an der Hauswand
    for (const sx of [-1, 1]) put(f, 'snow', new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), sx * (w / 2 + 0.3), s.y - 0.2, dep * 0.1, 0, 0, 0);
    return { f, y: g0 };
  };

  function buildSquare() {
    const W = obj(0, 0, 0, 0);
    const gy = (x, d) => heightAt(x, d);
    // Häuser links/rechts der Strasse (Strasse ca. 12 m breit, x = 0)
    const lots = [
      // [x, z, Breite, Tiefe, Geschosse, Laden]
      [-14, 12, 11, 12, 4, true], [14, 16, 12, 12, 4, false], [-15, -6, 12, 13, 3, false], [15, -4, 11, 12, 3, true],
      [-14, -24, 11, 12, 4, false], [15, -23, 12, 13, 4, false], [-15, -43, 12, 12, 3, true], [14, -42, 11, 12, 3, false],
      [-28, 6, 10, 10, 3, false], [29, 2, 10, 10, 3, false], [-30, -28, 10, 11, 3, false], [31, -32, 11, 10, 3, false],
      [-16, 32, 12, 12, 4, false], [16, 36, 12, 12, 3, false],
    ];
    lots.forEach(([x, z, w, dep, fl, shop], i) => {
      const yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2;     // Front zur Strasse
      alpine(x, -z, yaw + (r() - 0.5) * 0.06, w, dep, fl, { shop, shutter: i % 3 === 1 ? 'shutterRed' : 'shutterGreen' });
    });
    // Platz am Ende mit Kirche (Turm zur Strasse)
    {
      const x = 0;
      const d = 74;
      const s = site(x, d, 10, 18, 0);
      const f = obj(x, 0, -d, 0);
      box(f, 'stone', 10.4, 1.4, 18.4, 0, s.y - 0.1, 0);
      box(f, 'plaster', 10, 8, 18, 0, s.y + 4.6, 0);
      const fr = obj(x, 0, -d, Math.PI / 2);
      gableRoof(fr, 18, 10, s.y + 8.6, 4.2, 0.7, 'roof');
      for (const z of [-5, 0, 5]) for (const sx of [-1, 1]) box(f, 'window', 0.08, 3.2, 1.1, sx * 5.02, s.y + 5, z);
      box(f, 'plaster', 4.4, 22, 4.4, 0, s.y + 11.4, 10.6);
      box(f, 'woodDark', 1.8, 3.2, 0.15, 0, s.y + 2.1, 12.85);
      put(f, 'white', new THREE.CylinderGeometry(1.1, 1.1, 0.12, 20), 0, s.y + 17, 12.86, Math.PI / 2, 0, 0);
      for (const [ax, az] of [[0, 2.22], [2.22, 0], [-2.22, 0]]) box(f, 'dark', az ? 1.2 : 0.06, 2, az ? 0.06 : 1.2, ax, s.y + 19.6, 10.6 + az);
      put(f, 'roof', new THREE.ConeGeometry(3.3, 9, 4), 0, s.y + 22.4 + 4.5, 10.6, 0, Math.PI / 4, 0);
      put(f, 'snow', new THREE.ConeGeometry(3.15, 3, 4), 0, s.y + 22.6 + 1.5, 10.6, 0, Math.PI / 4, 0);
      box(f, 'yellow', 0.1, 1.6, 0.1, 0, s.y + 31.8, 10.6);
      box(f, 'yellow', 0.8, 0.1, 0.1, 0, s.y + 32.1, 10.6);
      if (lit) glows.push({ p: new THREE.Vector3(0, s.y + 3, 13.5).applyMatrix4(f), s: 3 });
    }
    // Strasse: festgefahrene Fahrbahn mit zwei Fahrspuren, flache Schneewälle am Rand
    for (let z = 46; z > -66; z -= 3) {
      const d = -z;
      box(W, 'track', 9, 0.06, 3.05, 0, gy(0, d) + 0.03, z);
      for (const tx of [-1.6, 1.6]) box(W, 'rut', 0.35, 0.02, 3.05, tx, gy(tx, d) + 0.065, z);
      for (const sx of [-1, 1]) {
        const bank = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
        bank.scale(1.1 + r() * 0.3, 0.45 + r() * 0.2, 2.3);
        put(W, 'snow', bank, sx * (5.4 + r() * 0.3), gy(sx * 5.4, d) - 0.05, z + (r() - 0.5) * 0.6);
      }
    }
    // Laternen entlang der Strasse
    for (let z = 34; z > -62; z -= 14) {
      for (const sx of [-1, 1]) {
        const x = sx * 7.6;
        const zz = z + (sx > 0 ? 7 : 0);
        const y = gy(x, -zz);
        put(W, 'dark', new THREE.CylinderGeometry(0.07, 0.1, 4.2, 6), x, y + 2.1, zz);
        box(W, 'dark', 0.9, 0.08, 0.08, x - sx * 0.4, y + 4.15, zz);
        box(W, 'dark', 0.42, 0.42, 0.42, x - sx * 0.8, y + 3.9, zz);
        put(W, lit ? 'bulb' : 'white', new THREE.SphereGeometry(0.16, 8, 6), x - sx * 0.8, y + 3.85, zz);
        glows.push({ p: new THREE.Vector3(x - sx * 0.8, y + 3.85, zz), s: 3.4 });
      }
    }
    // Lichterketten quer über die Strasse
    for (const z of [26, 2, -20, -40]) {
      const y = gy(0, -z) + 6.6;
      stringLights(W, new THREE.Vector3(-8.4, y, z), new THREE.Vector3(8.4, y, z + 1), 18);
    }
    // Details: Skiständer, Bänke, Schneemobil, Feuer auf dem Platz
    skiRack(W, -8.2, gy(-8.2, -10), 10);
    skiRack(W, 8.2, gy(8.2, 18), -18);
    bench(W, -8, gy(-8, 30), -30, Math.PI / 2);
    snowmobile(W, 9, gy(9, 2), -2, 0.3, 'red');
    firePit(W, 6, gy(6, 58), -58);
    table(W, -7, gy(-7, 56), -56, 'red');
    table(W, -4, gy(-4, 60), -60, 'white');
  }

  if (L.base === 'square') buildSquare();

  // --- Dorf entlang der Strecke (LINE.street) -----------------------------------
  // Häuser mit der Front zur Piste, Laternen am Pistenrand, Lichterketten
  // quer über die Piste, Dorfstrasse quer über die Piste, Details am Rand.
  function buildStreet() {
    const S = LINE.street;
    const W = obj(0, 0, 0, 0);
    const step = S.step || 18;
    let n = 0;
    for (let d = S.from; d < S.to; d += step) {
      for (const sd of [-1, 1]) {
        const dd = d + (sd > 0 ? step / 2 : 0) + (r() - 0.5) * 4;
        // Lücken: an der Strasse und ab und zu ein Platz ohne Haus
        if ((S.roads || []).some((rd) => Math.abs(rd - dd) < 10) || r() < 0.12) continue;
        const w = 9 + r() * 4;
        const dep = 9 + r() * 3;
        let off = edge(dd) + 4 + dep / 2 + r() * 2.5;
        // Liftschneise: Haus hinter den Lift stellen statt weglassen
        if (lift && lift.near) {
          let tries = 0;
          while (tries < 4 && lift.near(at(dd, sd * off), dd, Math.max(w, dep) / 2 + 4)) { off += 8; tries++; }
          if (tries >= 4) continue;
        }
        const x = at(dd, sd * off);
        const yaw = faceCenter(x, dd) + (r() - 0.5) * 0.08;
        if (n % 3 === 2) chalet(x, dd, yaw, w, dep, 3.6, { balcony: true, storeys: 2 });
        else alpine(x, dd, yaw, w, dep, 2 + Math.floor(r() * 2), { shop: r() < 0.45, shutter: n % 2 ? 'shutterRed' : 'shutterGreen' });
        n++;
      }
    }
    // Laternen am Pistenrand
    for (let d = S.from; d < S.to; d += 15) {
      for (const sd of [-1, 1]) {
        const dd = d + (sd > 0 ? 7 : 0);
        const x = at(dd, sd * (edge(dd) + 1.8));
        const y = heightAt(x, dd);
        const z = -dd;
        put(W, 'dark', new THREE.CylinderGeometry(0.07, 0.1, 4.2, 6), x, y + 2.1, z);
        box(W, 'dark', 0.9, 0.08, 0.08, x - sd * 0.4, y + 4.15, z);
        box(W, 'dark', 0.42, 0.42, 0.42, x - sd * 0.8, y + 3.9, z);
        put(W, lit ? 'bulb' : 'white', new THREE.SphereGeometry(0.16, 8, 6), x - sd * 0.8, y + 3.85, z);
        glows.push({ p: new THREE.Vector3(x - sd * 0.8, y + 3.85, z), s: 3.4 });
      }
    }
    // Lichterketten quer über die Piste
    for (const d of S.lights || []) {
      const xa = at(d, -edge(d) - 2.5);
      const xb = at(d, edge(d) + 2.5);
      const y = Math.max(heightAt(xa, d), heightAt(xb, d)) + 7.5;
      for (const xx of [xa, xb]) put(W, 'woodDark', new THREE.CylinderGeometry(0.12, 0.14, y - heightAt(xx, d) + 0.4, 6), xx, heightAt(xx, d) + (y - heightAt(xx, d)) / 2, -d);
      stringLights(W, new THREE.Vector3(xa, y, -d), new THREE.Vector3(xb, y, -d - 1), 26);
    }
    // Dorfstrasse quer über die Piste: festgefahrene Fahrbahn mit Spuren
    for (const d of S.roads || []) {
      const ext = edge(d) + 14;
      for (let u = -ext; u <= ext; u += 3) {
        const x = at(d, u);
        const y = heightAt(x, d);
        box(W, 'track', 3.05, 0.06, 6.5, x, y + 0.03, -d);
        for (const tz of [-1.5, 1.5]) box(W, 'rut', 3.05, 0.02, 0.35, x, y + 0.065, -d + tz);
      }
    }
    // Details am Pistenrand: Skiständer, Bänke, Schneemobil
    for (let d = S.from + 9; d < S.to; d += 41) {
      const sd = r() < 0.5 ? -1 : 1;
      const x = at(d, sd * (edge(d) + 3));
      const y = heightAt(x, d);
      if (r() < 0.5) skiRack(W, x, y, -d);
      else bench(W, x, y, -d, sd > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    const ds = (S.from + S.to) / 2;
    const xs = at(ds, (edge(ds) + 3.5));
    snowmobile(W, xs, heightAt(xs, ds), -ds, 0.4, 'red');
  }
  if (LINE.street) buildStreet();

  // --- Contest-Stimmung entlang der Strecke (LINE.contest) ----------------------
  // Absperrung am Pistenrand (mit Lücken), hohe Fahnen, Zuschauergruppen mit Zelt
  function buildContest() {
    const C = LINE.contest;
    const W = obj(0, 0, 0, 0);
    const jackets = ['red', 'blue', 'yellow', 'orange', 'green', 'accent', 'white'];
    // Absperrung: Pfosten alle 3 m, Banden dazwischen; ab und zu eine Lücke
    for (const sd of [-1, 1]) {
      let gap = 0;
      for (let d = C.from; d < C.to; d += 3) {
        if (gap > 0) { gap--; continue; }
        if (r() < 0.04) { gap = 2 + Math.floor(r() * 3); continue; }
        const xa = at(d, sd * (edge(d) + 1.4));
        const xb = at(d + 3, sd * (edge(d + 3) + 1.4));
        const ya = heightAt(xa, d);
        const yb = heightAt(xb, d + 3);
        put(W, 'dark', new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), xa, ya + 0.6, -d);
        const dir = new THREE.Vector3(xb - xa, yb - ya, -3);
        const len = dir.length();
        const g = new THREE.BoxGeometry(0.04, 0.75, len);
        // lange Seite (z) von Pfosten zu Pfosten, Brett bleibt senkrecht
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize())));
        g.translate((xa + xb) / 2, (ya + yb) / 2 + 0.62, -(d + 1.5));
        g.deleteAttribute('uv');
        parts[Math.floor(d / 3) % 4 === 0 ? 'white' : 'blue'].push(g.toNonIndexed());   // wie put(): ohne Index, sonst passt das Zusammenführen nicht
      }
    }
    // Fahnen: hoher, schmaler Stoff an einem gebogenen Mast
    let k = 0;
    for (let d = C.from + 6; d < C.to; d += 23) {
      for (const sd of [-1, 1]) {
        const dd = d + (sd > 0 ? 11 : 0);
        const x = at(dd, sd * (edge(dd) + 2.6));
        const y = heightAt(x, dd);
        put(W, 'dark', new THREE.CylinderGeometry(0.035, 0.05, 4.6, 6), x, y + 2.3, -dd);
        box(W, ['red', 'yellow', 'accent', 'blue'][k++ % 4], 0.03, 2.8, 0.75, x, y + 3.0, -dd + 0.4);
      }
    }
    // Zuschauer und Zelt neben den Landungen
    for (const dc of C.crowds || []) {
      for (const sd of [-1, 1]) {
        const n = 9 + Math.floor(r() * 7);
        for (let i = 0; i < n; i++) {
          const dd = dc + (r() - 0.5) * 14;
          const u = edge(dd) + 2.2 + r() * 3.5;
          const x = at(dd, sd * u);
          const y = heightAt(x, dd);
          const hgt = 0.85 + r() * 0.2;
          put(W, jackets[Math.floor(r() * jackets.length)], new THREE.CapsuleGeometry(0.22, 0.5 * hgt, 3, 8), x, y + 0.55 * hgt + 0.2, -dd);
          put(W, 'plaster', new THREE.SphereGeometry(0.15, 8, 6), x, y + 1.25 * hgt + 0.2, -dd);
          put(W, jackets[Math.floor(r() * jackets.length)], new THREE.SphereGeometry(0.16, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), x, y + 1.3 * hgt + 0.2, -dd);  // Mütze
          if (r() < 0.3) {   // Arm hoch (jubelt)
            const g = new THREE.CapsuleGeometry(0.06, 0.45, 2, 6);
            put(W, jackets[Math.floor(r() * jackets.length)], g, x + (r() < 0.5 ? -0.22 : 0.22), y + 1.45 * hgt + 0.2, -dd);
          }
        }
        // Pop-up-Zelt hinter der Gruppe
        const dt = dc + (sd > 0 ? 6 : -6);
        const xt = at(dt, sd * (edge(dt) + 8));
        const yt = heightAt(xt, dt);
        const tf = obj(xt, 0, -dt, faceCenter(xt, dt));
        for (const [lx, lz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) box(tf, 'steel', 0.06, 2.2, 0.06, lx, yt + 1.1, lz);
        put(tf, sd > 0 ? 'red' : 'accent', new THREE.ConeGeometry(2.2, 0.9, 4), 0, yt + 2.6, 0, 0, Math.PI / 4, 0);
        box(tf, sd > 0 ? 'red' : 'accent', 2.9, 0.3, 0.04, 0, yt + 2.05, 1.45);
        table(tf, 0, yt, 0, null);
      }
    }
  }
  if (LINE.contest) buildContest();

  // --- Snow-Festival neben der Piste (LINE.festival) ----------------------------
  // Die Piste bleibt Piste (Absperrung, Rillen); daneben: Truss-Tore über der
  // Piste, Bühne mit Publikum, Lautsprechertürme, Zelte und Food-Trucks,
  // Festival-Weg quer über die Piste, Riesenrad im Hintergrund.
  function buildFestival() {
    const F = LINE.festival;
    const UPv = new THREE.Vector3(0, 1, 0);
    const jackets = ['red', 'blue', 'yellow', 'orange', 'green', 'accent', 'white'];
    // Balken zwischen zwei Weltpunkten (für Truss, Masten, Speichen)
    const beam = (mat, a, b, t = 0.06) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      if (len < 1e-3) return;
      const g = new THREE.BoxGeometry(t, t, len);
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize())));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      g.deleteAttribute('uv');
      parts[mat].push(g.toNonIndexed());
    };
    // Truss (Alu-Gitterträger): vier Gurte, Sprossen und Diagonalen
    const truss = (a, b, w = 0.42) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      dir.normalize();
      const s1 = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(dir, UPv).normalize();
      const s2 = new THREE.Vector3().crossVectors(s1, dir).normalize();
      const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([p, q]) => s1.clone().multiplyScalar(p * w / 2).addScaledVector(s2, q * w / 2));
      for (const o of c) beam('steel', a.clone().add(o), b.clone().add(o), 0.05);
      const n = Math.max(1, Math.round(len / 0.9));
      for (let i = 0; i <= n; i++) {
        const p = a.clone().addScaledVector(dir, (len * i) / n);
        for (let k = 0; k < 4; k++) beam('steel', p.clone().add(c[k]), p.clone().add(c[(k + 1) % 4]), 0.03);
        if (i < n) {
          const q = a.clone().addScaledVector(dir, (len * (i + 1)) / n);
          for (let k = 0; k < 4; k++) beam('steel', p.clone().add(c[k]), q.clone().add(c[(k + 1) % 4]), 0.025);
        }
      }
    };
    const P = (d, u, h) => { const x = at(d, u); return new THREE.Vector3(x, heightAt(x, d) + h, -d); };
    const person = (x, y, z) => {
      const hgt = 0.85 + r() * 0.2;
      const W = obj(0, 0, 0, 0);
      put(W, jackets[Math.floor(r() * jackets.length)], new THREE.CapsuleGeometry(0.22, 0.5 * hgt, 3, 8), x, y + 0.55 * hgt + 0.2, z);
      put(W, 'plaster', new THREE.SphereGeometry(0.15, 8, 6), x, y + 1.25 * hgt + 0.2, z);
      put(W, jackets[Math.floor(r() * jackets.length)], new THREE.SphereGeometry(0.16, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), x, y + 1.3 * hgt + 0.2, z);
      if (r() < 0.35) put(W, jackets[Math.floor(r() * jackets.length)], new THREE.CapsuleGeometry(0.06, 0.45, 2, 6), x + (r() < 0.5 ? -0.22 : 0.22), y + 1.45 * hgt + 0.2, z);
    };
    const crowd = (d0, d1, u0, u1, n) => {
      for (let i = 0; i < n; i++) {
        const d = d0 + r() * (d1 - d0);
        const u = u0 + r() * (u1 - u0);
        const x = at(d, u);
        person(x, heightAt(x, d), -d);
      }
    };
    const lift1 = LINE.lift >= 0 ? 1 : -1;
    const free = -lift1;                              // Seite ohne Lift: dort steht das Grosse

    // 1) Truss-Tore über der Piste: Türme, Querträger, Banner, Scheinwerfer
    for (const d of F.arches || []) {
      const e = edge(d) + 1.6;
      const H = 8.5;
      const aL = P(d, -e, -0.3), aR = P(d, e, -0.3);
      const top = Math.max(aL.y, aR.y) + H;
      const tL = new THREE.Vector3(aL.x, top, aL.z), tR = new THREE.Vector3(aR.x, top, aR.z);
      truss(aL, tL);
      truss(aR, tR);
      truss(tL, tR);
      for (const t of [aL, aR]) box(obj(0, 0, 0, 0), 'dark', 1.2, 0.3, 1.2, t.x, t.y + 0.45, t.z);   // Ballast-Füsse
      // Banner unter dem Querträger
      const mid = tL.clone().lerp(tR, 0.5);
      const bw = tL.distanceTo(tR) * 0.62;
      const yaw = Math.atan2(tR.x - tL.x, tR.z - tL.z) - Math.PI / 2;
      const bf = obj(mid.x, 0, mid.z, yaw);
      box(bf, 'accent', bw, 1.3, 0.08, 0, top - 1.1, 0);
      box(bf, 'white', bw * 0.9, 0.18, 0.1, 0, top - 1.1, 0);
      // Scheinwerfer hängen am Träger
      for (let i = 0; i < 6; i++) {
        const p = tL.clone().lerp(tR, 0.1 + i * 0.16);
        box(obj(0, 0, 0, 0), 'dark', 0.35, 0.45, 0.35, p.x, p.y - 0.5, p.z);
      }
    }

    // 2) Hauptbühne neben der Piste (Seite ohne Lift), Publikum davor
    if (F.stage) {
      const d = F.stage;
      const u = free * (edge(d) + 15);
      const x = at(d, u);
      const yaw = faceCenter(x, d);
      const s = site(x, d, 20, 12, yaw);
      const f = obj(x, 0, -d, yaw);
      const y = s.y;
      box(f, 'dark', 20, Math.max(1.4, y - s.lo + 1.4), 12, 0, y - (y - s.lo) / 2 + 0.7, 0);    // Podest
      box(f, 'woodDark', 19.6, 0.1, 11.6, 0, y + 1.42, 0);                                          // Bühnenboden
      box(f, 'dark', 20, 8, 0.4, 0, y + 1.4 + 4, -5.8);                                             // Rückwand
      box(f, 'accent', 12, 4.2, 0.12, 0, y + 1.4 + 4.6, -5.55);                                     // LED-Wand
      box(f, 'white', 10, 0.5, 0.14, 0, y + 1.4 + 7.2, -5.5);
      // Dach: Truss-Rahmen auf vier Türmen
      const corners = [[-10, -6], [10, -6], [10, 6], [-10, 6]].map(([lx, lz]) => new THREE.Vector3(lx, 0, lz).applyMatrix4(f));
      const H = y + 11;
      for (const c of corners) truss(new THREE.Vector3(c.x, y + 1.4, c.z), new THREE.Vector3(c.x, H, c.z));
      for (let i = 0; i < 4; i++) truss(new THREE.Vector3(corners[i].x, H, corners[i].z), new THREE.Vector3(corners[(i + 1) % 4].x, H, corners[(i + 1) % 4].z));
      box(f, 'white', 21, 0.25, 13, 0, H + 0.6, 0, 0.06, 0, 0);
      box(f, 'snow', 20.6, 0.15, 12.6, 0, H + 0.78, 0, 0.06, 0, 0);
      // Boxen-Türme links und rechts der Bühne, DJ-Pult
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 4; k++) box(f, 'dark', 1.6, 1.3, 1.4, sx * 11.6, y + 0.65 + k * 1.32, 3);
        box(f, 'steel', 0.08, 0.08, 1.45, sx * 11.6, y + 5.9, 3);
      }
      box(f, 'dark', 3.2, 1.1, 1.2, 0, y + 1.95, 2);
      box(f, 'red', 3.3, 0.12, 1.3, 0, y + 2.55, 2);
      // Lichtstrahler am Dach
      for (let i = 0; i < 8; i++) box(f, 'dark', 0.4, 0.5, 0.4, -8.75 + i * 2.5, H - 0.6, 5.6);
      // Publikum zwischen Bühne und Piste
      crowd(d - 9, d + 9, free * (edge(d) + 3), free * (edge(d) + 8.5), 70);
    }

    // 2b) Kleine DJ-Bühnen (Truss-Dach, Pult, Boxen) mit Publikum
    for (const d of F.booths || []) {
      const x = at(d, free * (edge(d) + 9));
      const yaw = faceCenter(x, d);
      const s2 = site(x, d, 9, 6, yaw);
      const f = obj(x, 0, -d, yaw);
      const y = s2.y;
      box(f, 'dark', 9, Math.max(1, y - s2.lo + 1), 6, 0, y - (y - s2.lo) / 2 + 0.5, 0);
      box(f, 'woodDark', 8.8, 0.08, 5.8, 0, y + 1.02, 0);
      box(f, 'accent', 7, 2.6, 0.12, 0, y + 1 + 2.4, -2.8);
      const cs = [[-4.3, -2.8], [4.3, -2.8], [4.3, 2.8], [-4.3, 2.8]].map(([lx, lz]) => new THREE.Vector3(lx, 0, lz).applyMatrix4(f));
      const H = y + 6.5;
      for (const c of cs) truss(new THREE.Vector3(c.x, y + 1, c.z), new THREE.Vector3(c.x, H, c.z), 0.32);
      for (let i = 0; i < 4; i++) truss(new THREE.Vector3(cs[i].x, H, cs[i].z), new THREE.Vector3(cs[(i + 1) % 4].x, H, cs[(i + 1) % 4].z), 0.32);
      box(f, 'dark', 2.6, 1.0, 1, 0, y + 1.5, 0.8);
      for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) box(f, 'dark', 1.2, 1.1, 1, sx * 5.3, y + 0.55 + k * 1.12, 1.6);
      for (let i = 0; i < 4; i++) box(f, 'dark', 0.35, 0.45, 0.35, -3 + i * 2, H - 0.5, 2.8);
      crowd(d - 6, d + 6, free * (edge(d) + 2.5), free * (edge(d) + 5.5), 30);
    }

    // 3) Lautsprechertürme am Pistenrand (Truss mit Boxen oben)
    for (const d of F.speakers || []) {
      for (const sd of [-1, 1]) {
        const a = P(d + (sd > 0 ? 9 : 0), sd * (edge(d) + 2.6), -0.3);
        const top = a.clone(); top.y += 6.5;
        truss(a, top, 0.36);
        const sf = obj(a.x, 0, a.z, faceCenter(a.x, d));
        box(sf, 'dark', 1.1, 1.6, 0.9, 0, top.y + 0.2, 0.2);
        box(sf, 'dark', 1.0, 1.2, 0.85, 0, top.y - 1.3, 0.25, -0.2, 0, 0);
        box(sf, 'dark', 1.4, 0.3, 1.4, 0, a.y + 0.45, 0);
      }
    }

    // 4) Zelte und Food-Trucks in Gruppen neben der Piste
    for (const [d, sd] of F.camps || []) {
      for (let i = 0; i < 3; i++) {
        const dd = d + i * 7 + (r() - 0.5) * 2;
        const xt = at(dd, sd * (edge(dd) + 7 + r() * 3));
        if (lift && lift.near && lift.near(xt, dd, 5)) continue;   // nicht in die Liftschneise
        const yt = heightAt(xt, dd);
        const tf = obj(xt, 0, -dd, faceCenter(xt, dd) + (r() - 0.5) * 0.3);
        if (i === 1) {
          // Food-Truck mit Klappe und Theke
          box(tf, ['yellow', 'red', 'blue'][Math.floor(r() * 3)], 5.5, 2.6, 2.4, 0, yt + 1.6, 0);
          box(tf, 'window', 2.6, 0.9, 0.06, 0.4, yt + 2.0, 1.22);
          box(tf, 'white', 3, 0.08, 1.0, 0.4, yt + 2.75, 1.6, -0.3, 0, 0);
          for (const sx of [-1.8, 1.8]) for (const sz of [-1.2, 1.2]) put(tf, 'dark', new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10), sx, yt + 0.4, sz, Math.PI / 2, 0, 0);
          table(tf, -1, yt, 4, null);
          table(tf, 2.5, yt, 4.5, null);
        } else {
          // Pop-up-Zelt mit Tisch
          for (const [lx, lz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) box(tf, 'steel', 0.06, 2.3, 0.06, lx, yt + 1.15, lz);
          const m = ['red', 'accent', 'orange', 'green'][Math.floor(r() * 4)];
          put(tf, m, new THREE.ConeGeometry(2.3, 0.9, 4), 0, yt + 2.75, 0, 0, Math.PI / 4, 0);
          box(tf, m, 3.05, 0.32, 0.04, 0, yt + 2.15, 1.52);
          table(tf, 0, yt, 0, null);
        }
      }
      crowd(d - 2, d + 16, sd * (edge(d) + 3), sd * (edge(d) + 11), 14);
    }

    // 5) Festival-Weg quer über die Piste, Besucher warten an beiden Seiten
    for (const d of F.paths || []) {
      const ext = edge(d) + 16;
      const W = obj(0, 0, 0, 0);
      for (let u = -ext; u <= ext; u += 3) {
        const x = at(d, u);
        box(W, 'track', 3.05, 0.06, 4.2, x, heightAt(x, d) + 0.03, -d);
      }
      for (const sd of [-1, 1]) crowd(d - 3, d + 3, sd * (edge(d) + 2.5), sd * (edge(d) + 14), 26);
    }

    // 6) Riesenrad im Hintergrund
    if (F.wheel) {
      const d = F.wheel;
      const x = at(d, free * (edge(d) + 30));
      const y = heightAt(x, d);
      const R = 14;
      const c = new THREE.Vector3(x, y + R + 3, -d);
      const f = obj(x, 0, -d, faceCenter(x, d) + Math.PI / 2);
      put(f, 'white', new THREE.TorusGeometry(R, 0.22, 6, 48), 0, c.y, 0.7);
      put(f, 'white', new THREE.TorusGeometry(R, 0.22, 6, 48), 0, c.y, -0.7);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        for (const z of [0.7, -0.7]) beam('steel', new THREE.Vector3(0, c.y, z).applyMatrix4(f), new THREE.Vector3(Math.cos(a) * R, c.y + Math.sin(a) * R, z).applyMatrix4(f), 0.12);
        const gp = new THREE.Vector3(Math.cos(a) * R, c.y + Math.sin(a) * R - 1.3, 0).applyMatrix4(f);
        box(obj(gp.x, 0, gp.z, faceCenter(x, d)), jackets[i % jackets.length], 1.4, 1.3, 1.4, 0, gp.y, 0);
      }
      for (const z of [2.6, -2.6]) for (const sx of [-1, 1]) beam('steel', new THREE.Vector3(sx * 6, y, z).applyMatrix4(f), new THREE.Vector3(0, c.y, z * 0.3).applyMatrix4(f), 0.3);
    }
  }
  if (LINE.festival) buildFestival();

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
    const gm = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 });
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
