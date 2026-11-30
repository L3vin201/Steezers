// ==========================================================================
// Concrete Plaza – erster Skatepark (Umbau zum Skate-Spiel, Wunsch des Besitzers)
//
// Einfacher Start: eine lange, leicht abfallende Beton-Plaza (man rollt von
// selbst und schiebt an), links und rechts ein niedriger Curb, dahinter Häuser
// der Stadt. Features aus den bestehenden Bausteinen (js/maps/parts.js): Ledges
// (Box), Rails, eine Funbox (kleiner Kicker), Treppe mit Handläufen, Knick-Rail.
// Später plant der Besitzer weitere Parks (Bowls, Quarterpipes, Street-Spots).
// ==========================================================================
import * as THREE from 'three';
import { kicker, rail, box, stairs, handrail, KINK_DOWN } from './parts.js';

const HALF = 17;            // halbe Breite der Plaza (m)
const SLOPE = 0.035;        // leichtes Gefälle: man rollt, schiebt an (~25–34 km/h)

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --------------------------------------------------------------------------
// Beton: grau, matt, Fugen alle 4 m (aus der Weltlage, keine Textur nötig)
// --------------------------------------------------------------------------
export function concreteMaterial(bump) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.88, metalness: 0, bumpMap: bump, bumpScale: 0.25 });
  mat.customProgramCacheKey = () => 'skate-concrete';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vConcW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvConcW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vConcW;\nfloat concHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // Platten 4 m × 4 m: jede minimal anders hell, dunkle Fugen dazwischen
          vec2 cell = floor(vConcW.xz / 4.0);
          diffuseColor.rgb *= 0.94 + 0.08 * concHash(cell);
          vec2 f = abs(fract(vConcW.xz / 4.0) - 0.5) * 4.0;   // Abstand zur Plattenmitte (m)
          float w = max(fwidth(vConcW.x), fwidth(vConcW.z)) * 0.8;
          float line = smoothstep(1.96 - w, 1.99, max(f.x, f.y));
          diffuseColor.rgb *= 1.0 - 0.28 * line;
          // feine Flecken (Gebrauchsspuren)
          float n = concHash(floor(vConcW.xz * 3.0));
          diffuseColor.rgb *= 0.97 + 0.05 * n;
        }`);
  };
  return mat;
}

// --------------------------------------------------------------------------
// Umgebung: Häuserblöcke links und rechts, Strassenlaternen am Curb
// --------------------------------------------------------------------------
function buildDecor(ctx) {
  const { heightAt, centerX, LINE, mergeGeometries } = ctx;
  const group = new THREE.Group();
  const facade = [], roof = [], win = [], metal = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const from = -40, to = LINE.end + 60;
  for (const side of [-1, 1]) {
    for (let d = from; d < to;) {
      const w = 14 + rnd() * 14;                       // Länge entlang der Plaza
      const depth = 14 + rnd() * 10;
      const h = 9 + rnd() * 22;
      const dc = d + w / 2;
      const x = centerX(dc) + side * (HALF + 16 + depth / 2 + rnd() * 6);
      const y = heightAt(centerX(dc) + side * (HALF + 14), dc) - 1;
      facade.push(new THREE.BoxGeometry(depth, h, w - 1.2).translate(x, y + h / 2, -dc));
      roof.push(new THREE.BoxGeometry(depth + 0.4, 0.5, w - 0.8).translate(x, y + h + 0.25, -dc));
      // Fensterreihen auf der Seite zur Plaza
      const fx = x - side * (depth / 2 + 0.06);
      for (let fy = y + 3.2; fy < y + h - 1.5; fy += 3.2) {
        for (let fz = dc - w / 2 + 2.2; fz < dc + w / 2 - 2; fz += 3) {
          if (rnd() < 0.15) continue;
          win.push(new THREE.BoxGeometry(0.12, 1.6, 1.4).translate(fx, fy, -fz));
        }
      }
      d += w;
    }
    // Laternen am Curb
    for (let d = 0; d < LINE.end; d += 24) {
      const x = centerX(d) + side * (HALF + 1.2);
      const y = heightAt(x, d);
      metal.push(new THREE.CylinderGeometry(0.07, 0.1, 6, 6).translate(x, y + 3, -d));
      metal.push(new THREE.BoxGeometry(1.4, 0.12, 0.25).translate(x - side * 0.6, y + 6, -d));
      metal.push(new THREE.BoxGeometry(0.5, 0.18, 0.35).translate(x - side * 1.2, y + 5.9, -d));
    }
  }
  const mats = [
    [facade, new THREE.MeshStandardMaterial({ color: 0xc9b9a3, roughness: 0.9 })],
    [roof, new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.8 })],
    [win, new THREE.MeshStandardMaterial({ color: 0x2d3a48, roughness: 0.25, metalness: 0.3, emissive: 0x18222c })],
    [metal, new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5, metalness: 0.5 })],
  ];
  for (const [list, mat] of mats) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = list !== win;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

export const skatepark = {
  id: 'skatepark',
  noStretch: true,
  skate: true,             // Beton statt Schnee (park.js, main.js, effects.js)
  num: '01',
  name: 'Concrete Plaza',
  mood: 'skate',
  style: 'Street park',
  level: 'Easy',
  alt: 420,
  desc: 'A long concrete plaza in the middle of the city. Push, roll and hit ledges, rails, a funbox and a stair set with handrails.',
  width: HALF * 2,
  slope: SLOPE,
  curve: [],
  sides: 'open',
  lift: -1,
  finish: 330,
  end: 370,
  corduroy: false,
  features: [
    box('l1', '01', 'Ledge', 55, 10, -7, { height: 0.45, width: 0.6 }),
    rail('r1', '02', 'Flat Rail', 90, 9, 6, { height: 0.6 }),
    kicker('k1', '03', 'Launch Ramp', 'XS', 135, 0, { rampOnly: true, noHill: true, keepTerrain: true }),
    stairs('st1', 188, 6, 0, { width: 14 }),
    handrail('hr1', '04', 185, 11, -4.5),
    handrail('hr2', '05', 185, 11, 4.5),
    box('l2', '06', 'Long Ledge', 235, 14, -6, { height: 0.5, width: 0.7 }),
    rail('r2', '07', 'Kink Rail', 275, 12, 5, { height: 0.8, profile: KINK_DOWN }),
  ],
  terrain: () => ({
    // Gefälle: oben flach anrollen, dann gleichmässig leicht bergab
    slope: (d) => (d < 12 ? 0.01 : SLOPE),
    startSlope: 0.01,
    // seitlich: Curb (0.45 m) am Rand der Plaza, dahinter Gehweg, weiter aussen Häuser
    height: (u) => {
      const a = Math.abs(u) - HALF;
      if (a <= 0) return 0;
      return 0.45 * smooth(0, 0.12, a) + 1.5 * smooth(8, 14, a);
    },
    segX: 72,
    snowMaterial: (bump) => concreteMaterial(bump),
    decor: buildDecor,
  }),
};
