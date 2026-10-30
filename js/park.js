// ==========================================================================
// park.js – Gelände und Park der gewählten Line (siehe lines.js)
//
// Koordinaten: Die Strecke läuft bergab in Richtung -Z.
// "d" = Distanz entlang der Linie in Metern (d = -z). Start bei d = 0.
// Die Geländehöhe ist eine analytische Funktion (heightAt), damit später
// die Arcade-Physik exakt dieselbe Oberfläche per Raycast/Abfrage nutzt,
// die auch gerendert wird.
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LINES, MOODS } from './lines.js';

// Palette (3D nutzt Abmischungen derselben Farben)
export const COLORS = {
  snow: 0xF2EFE8,
  ink: 0x111111,
  signal: 0xFF4F1F,
  ice: 0x9CC7D9,
  pine: 0x1F3B2E,
  sky: 0xD3E0E2, // snow + ice gemischt: Himmel & Nebel
};

// Die aktuelle Line – wird von setLine aus lines.js befüllt. Das Objekt
// bleibt dasselbe (andere Module importieren es), nur der Inhalt wechselt.
export const LINE = { id: '', name: '', alt: 0, mood: '', start: 0, finish: 0, end: 0, features: [] };

// Dunst-Farbe der Berge (= Nebelfarbe der Stimmung)
let HAZE = new THREE.Color(COLORS.sky);

// --------------------------------------------------------------------------
// Hilfsfunktionen
// --------------------------------------------------------------------------

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
/** Weiches Fenster: 0 → 1 zwischen a-rIn..a, 1 → 0 zwischen b..b+rOut */
const win = (d, a, b, rIn, rOut = rIn) => smooth(a - rIn, a, d) * (1 - smooth(b, b + rOut, d));

/** Deterministischer Zufall, damit der Park immer gleich aussieht */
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

// --------------------------------------------------------------------------
// Höhenprofil der Linie
// Gefälle (Meter Abfall pro Meter) je nach Abschnitt, dann aufintegriert.
// --------------------------------------------------------------------------

function slopeAt(d) {
  let s = 0.22;
  s = mix(s, 0.55, 1 - smooth(-90, -45, d));       // Grat oberhalb des Starts
  s = mix(s, 0.1, win(d, -25, 6, 12));             // Startplattform

  for (const f of LINE.features) {
    if (f.type === 'kicker') {
      // Anlauf (In-run): bei grossen Kickern steiler und länger – man braucht
      // Tempo, um über den Tisch zu kommen. Kurz vor dem Absprung etwas flacher.
      const inrun = 0.1 + 0.035 * f.height;
      s = mix(s, inrun, win(d, f.lip - f.length - 26 - f.height * 6, f.lip - f.length - 6, 10, 6));
      s = mix(s, 0.12, win(d, f.lip - f.length - 8, f.lip, 4, 4));
      // ... und eine steile, lange Landung hinter dem Tisch (auch weite Sprünge landen weich)
      s = mix(s, 0.5, win(d, f.lip + 2.5, f.lip + f.landing, 2.5, 14));
    } else {
      s = mix(s, 0.22, win(d, f.start - 12, f.start + f.length + 6, 6));
    }
  }

  // Wellen (Rollers) auf der Piste zwischen den Features – nicht in Anläufen,
  // Landungen oder am Start/Ziel
  let free = smooth(12, 30, d) * (1 - smooth(LINE.finish - 55, LINE.finish - 35, d));
  for (const f of LINE.features) {
    const a = f.type === 'kicker' ? f.lip - f.length - 32 - f.height * 6 : f.start - 26;
    const b = f.type === 'kicker' ? f.lip + f.landing + 10 : f.start + f.length + 12;
    free *= 1 - win(d, a, b, 8);
  }
  s += free * 0.13 * Math.sin(d * Math.PI * 2 / 18);

  s = mix(s, 0.07, smooth(LINE.finish - 25, LINE.finish + 5, d)); // Zielauslauf
  s = mix(s, 0.02, smooth(LINE.end, LINE.end + 40, d));
  s = mix(s, 0.14, smooth(LINE.end + 160, LINE.end + 320, d));   // Tal fällt weiter ab (Kulisse)
  return s;
}

const D_MIN = -240;
const D_MAX = 1000;
const STEP = 0.5;
const SAMPLES = Math.round((D_MAX - D_MIN) / STEP) + 1;
const profile = new Float32Array(SAMPLES);
let PROFILE_OFFSET = 0;

function computeProfile() {
  for (let i = 1; i < SAMPLES; i++) {
    const d = D_MIN + i * STEP;
    profile[i] = profile[i - 1] - slopeAt(d - STEP / 2) * STEP;
  }
  PROFILE_OFFSET = 0;
  PROFILE_OFFSET = sampleProfile(0);
}

/** Line wechseln: Features übernehmen, Höhenprofil neu rechnen */
export function setLine(def) {
  Object.assign(LINE, {
    id: def.id, name: def.name, alt: def.alt, mood: def.mood,
    start: 0, finish: def.finish, end: def.end,
    features: def.features.map((f) => ({ ...f })),
  });
  HAZE = new THREE.Color(MOODS[def.mood].fog.color);
  computeProfile();
}
setLine(LINES[0]);

function sampleProfile(d) {
  const f = (clamp(d, D_MIN, D_MAX) - D_MIN) / STEP;
  const i = Math.min(SAMPLES - 2, Math.floor(f));
  const t = f - i;
  return profile[i] + (profile[i + 1] - profile[i]) * t;
}

/** Höhe in der Mitte der Linie bei Distanz d */
export function baseHeight(d) {
  return sampleProfile(d) - PROFILE_OFFSET;
}

// --------------------------------------------------------------------------
// Kicker wie im echten Park: hinter der Kante ein Tisch (Table), dann die
// Knuckle (abgerundete Kante) und eine gebaute, steile Landung, die in den
// Hang übergeht. Seitenwände aus Schnee mit 45°. Wer zu kurz springt, landet
// auf dem Tisch ("casen").
// --------------------------------------------------------------------------

const TABLE_SLOPE = 0.1;   // leichtes Gefälle auf dem Tisch
const KNUCKLE = 3;         // Länge der Rundung an der Knuckle (m)
const LAND_SLOPE = 0.58;   // Neigung der gebauten Landung (~30°)
const SIDE_SLOPE = 1.1;    // Seitenwände: horizontal pro Meter Höhe

/** Tischlänge (Lip bis Knuckle) je nach Kickergrösse */
export function kickerGap(f) {
  return f.gap || Math.round((f.height * 1.45 + 2) * 2) / 2;
}

/** Form des Übergangs: grosse Kicker sind am Ende steiler (mehr Pop, mehr Airtime) */
const kickerCurve = (f) => 1.5 + 0.13 * f.height;

/** Tisch liegt tiefer als die Kante – bei grossen Kickern mehr (längerer Flug) */
const tableDrop = (f) => 0.3 + 0.22 * f.height;

/** Höhe der gebauten Kicker-Landschaft (Tisch + Landung) in der Mitte, oder -Infinity */
function kickerBuild(f, d) {
  const gap = kickerGap(f);
  if (d < f.lip || d > f.lip + f.landing + 30) return -Infinity;
  const top = baseHeight(f.lip) + f.height - tableDrop(f);
  const e = d - f.lip;
  if (e <= gap) return top - TABLE_SLOPE * e;
  // Knuckle: Gefälle wächst gleichmässig von TABLE_SLOPE auf LAND_SLOPE
  const k = e - gap;
  const dS = LAND_SLOPE - TABLE_SLOPE;
  const drop = TABLE_SLOPE * k + dS * (Math.min(k, KNUCKLE) ** 2) / (2 * KNUCKLE) + dS * Math.max(0, k - KNUCKLE);
  return top - TABLE_SLOPE * gap - drop;
}

function featureHeight(x, d, base) {
  let h = base;
  for (const f of LINE.features) {
    if (f.type !== 'kicker') continue;
    const c = kickerBuild(f, d);
    if (c === -Infinity) continue;
    // Plateau mit schrägen Seitenwänden
    const w = f.width / 2 + 0.5;
    const side = c - Math.max(0, Math.abs(x) - w) / SIDE_SLOPE;
    if (side > h) h = side;
  }
  return h;
}

/** Geländehöhe an (x, d). Die Piste (|x| < 17) ist quer flach. */
export function heightAt(x, d) {
  const ax = Math.abs(x);
  const a = Math.max(0, ax - 17);
  const base0 = baseHeight(d);
  let h = (ax < 14 ? featureHeight(x, d, base0) : base0) + a * a * 0.022 + a * 0.12;
  const n = smooth(19, 34, ax);
  if (n > 0) {
    h += n * (
      Math.sin(x * 0.13 + d * 0.047) * 1.6 +
      Math.sin(d * 0.11 - x * 0.071) * 1.1 +
      Math.sin(x * 0.37 + d * 0.29) * 0.35
    );
  }
  return h;
}

// --------------------------------------------------------------------------
// Materialien
// --------------------------------------------------------------------------

/**
 * Feines Schneekorn als Bump-Map (Canvas, kachelbar).
 * Grobe Wellen + feines Korn, damit die Oberfläche nicht wie Plastik wirkt.
 */
function snowBumpTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(99);
  // Grobe, weiche Flecken: kleines Zufallsbild hochskaliert
  const small = document.createElement('canvas');
  small.width = small.height = 32;
  const sg = small.getContext('2d');
  const img = sg.createImageData(32, 32);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + r() * 40;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, size, size);
  // Feines Korn
  const fine = g.getImageData(0, 0, size, size);
  for (let i = 0; i < fine.data.length; i += 4) {
    const n = (r() - 0.5) * 70;
    fine.data[i] = fine.data[i + 1] = fine.data[i + 2] = Math.max(0, Math.min(255, fine.data[i] + n));
  }
  g.putImageData(fine, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Schnee-Material: weich schattiert, Korn als Bump, auf der Piste
 * Kordsamt-Rillen der Pistenmaschine und ein leichtes Glitzern.
 * Rillen/Glitzern entstehen im Shader aus der Weltposition.
 */
function snowMaterial(bump, { corduroy = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0,
    vertexColors: true,
    bumpMap: bump,
    bumpScale: 1.6,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSnowWorld;
        float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 w = vSnowWorld;
          ${corduroy ? `
          // Kordsamt: feine Rillen längs der Fahrtrichtung + breite Bahnen der Pistenmaschine
          float piste = 1.0 - smoothstep(15.5, 17.5, abs(w.x));
          float ridge = 0.5 + 0.5 * sin(w.x * 210.0);
          float lane = 0.5 + 0.5 * sin(w.x * 0.78 + 1.3);
          diffuseColor.rgb *= 1.0 - piste * (0.035 * ridge + 0.025 * lane);
          ` : ''}
          // Glitzern: einzelne Kristalle, die je nach Blickwinkel aufblitzen
          vec2 cell = floor(w.xz * 34.0);
          float h = snowHash(cell);
          float tw = snowHash(cell + floor(cameraPosition.xz * 0.7));
          float sparkle = step(0.9965, h) * step(0.5, tw);
          diffuseColor.rgb += sparkle * 0.55;
        }`);
  };
  return mat;
}

function makeMaterials() {
  const bump = snowBumpTexture();
  bump.repeat.set(1, 1);
  return {
    snow: snowMaterial(bump, { corduroy: true }),
    snowPlain: snowMaterial(bump),
    feature: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, vertexColors: true, bumpMap: bump, bumpScale: 0.5 }),
    ink: new THREE.MeshStandardMaterial({ color: COLORS.ink, roughness: 0.6, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.35, metalness: 0.6 }),
    railPaint: new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.28, metalness: 0.75 }), // abgefahrener Stahl
    pine: new THREE.MeshStandardMaterial({ color: COLORS.pine, roughness: 0.9, flatShading: true }),
    signal: new THREE.MeshStandardMaterial({ color: COLORS.signal, roughness: 0.8, side: THREE.DoubleSide, flatShading: true }),
    ice: new THREE.MeshStandardMaterial({ color: COLORS.ice, roughness: 0.8, side: THREE.DoubleSide, flatShading: true }),
    tree: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true, vertexColors: true }),
    rope: new THREE.LineBasicMaterial({ color: COLORS.ink }),
  };
}

// --------------------------------------------------------------------------
// Gelände
// --------------------------------------------------------------------------

function buildTerrain(mats) {
  const W = 170;
  const dFrom = D_MIN + 20;
  const dTo = D_MAX - 20;
  const L = dTo - dFrom;
  const segX = 110;
  const segZ = Math.round(L / 1.0); // 1 m: Tischkanten und Knuckles bleiben scharf
  const geo = new THREE.PlaneGeometry(2, L, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -(dFrom + dTo) / 2);

  // x ungleichmässig verteilen: Piste (|x| < 18) fein, Seitenhänge grober
  const mapX = (u) => {
    const a = Math.abs(u);
    const x = a < 0.5 ? (a / 0.5) * 18 : 18 + ((a - 0.5) / 0.5) * (W / 2 - 18);
    return Math.sign(u) * x;
  };

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const cSnow = new THREE.Color(COLORS.snow);
  const cWhite = new THREE.Color(0xffffff);
  const cIce = new THREE.Color(COLORS.ice);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = mapX(pos.getX(i));
    const d = -pos.getZ(i);
    pos.setX(i, x);
    pos.setY(i, heightAt(x, d));
    uv.setXY(i, x / 3, d / 3); // Kachelung in Weltmetern

    // Piste: frisch präpariert, fast weiss. Hänge: leicht ins Eisblaue,
    // in Mulden etwas mehr (wirkt wie Schatten im Tiefschnee)
    const side = smooth(17, 40, Math.abs(x));
    const vary = 0.5 + 0.5 * Math.sin(x * 0.21 + d * 0.13) * Math.cos(d * 0.07);
    c.copy(cWhite).lerp(cSnow, 0.55).lerp(cIce, side * (0.1 + vary * 0.16));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mats.snow);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

// --------------------------------------------------------------------------
// Features: Rampen-Geometrie, die sich dem Gelände anschmiegt
// profileFn(t) → Höhe über Gelände, t = 0..1 entlang der Länge
// colorFn(part, i, segs) → THREE.Color für 'top' | 'side' | 'cap'
// --------------------------------------------------------------------------

function rampGeometry({ dStart, length, width, x = 0, segs, profileFn, colorFn, bury = 2, sideSlope = 0 }) {
  const xl = x - width / 2;
  const xr = x + width / 2;
  const slices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const d = dStart + length * t;
    const base = baseHeight(d);
    const top = base + profileFn(t);
    // Mit sideSlope: Seitenwände laufen schräg bis knapp unter die Schneeoberfläche
    const spread = sideSlope ? sideSlope * Math.max(0, top - base) : 0;
    slices.push({ z: -d, top, bottom: sideSlope ? base - 0.1 : base - bury, spread });
  }

  const pos = [];
  const col = [];
  const pushQuad = (a, b, c2, d2, color) => {
    for (const p of [a, b, c2, a, c2, d2]) {
      pos.push(p[0], p[1], p[2]);
      col.push(color.r, color.g, color.b);
    }
  };

  for (let i = 0; i < segs; i++) {
    const s0 = slices[i];
    const s1 = slices[i + 1];
    const TL0 = [xl, s0.top, s0.z], TR0 = [xr, s0.top, s0.z];
    const TL1 = [xl, s1.top, s1.z], TR1 = [xr, s1.top, s1.z];
    const BL0 = [xl - s0.spread, s0.bottom, s0.z], BR0 = [xr + s0.spread, s0.bottom, s0.z];
    const BL1 = [xl - s1.spread, s1.bottom, s1.z], BR1 = [xr + s1.spread, s1.bottom, s1.z];
    pushQuad(TL0, TR0, TR1, TL1, colorFn('top', i, segs));
    pushQuad(BR0, BR1, TR1, TR0, colorFn('side', i, segs));
    pushQuad(BL0, TL0, TL1, BL1, colorFn('side', i, segs));
  }
  // Rückwand (talseitig) und Stirnseite (bergseitig)
  const sN = slices[segs];
  pushQuad([xl - sN.spread, sN.bottom, sN.z], [xl, sN.top, sN.z], [xr, sN.top, sN.z], [xr + sN.spread, sN.bottom, sN.z], colorFn('cap', segs, segs));
  const s0 = slices[0];
  if (s0.top - s0.bottom > bury + 0.01) {
    pushQuad([xl, s0.bottom, s0.z], [xr, s0.bottom, s0.z], [xr, s0.top, s0.z], [xl, s0.top, s0.z], colorFn('cap', 0, segs));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gleitfläche für Rails/Boxen: gerade Linie von a nach b (Oberkante).
 * catchRadius = wie nah man seitlich sein muss, um einzurasten.
 */
function slideLine(a, b, kind, feature, catchRadius) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  dir.normalize();
  return { a: a.clone(), b: b.clone(), dir, len, kind, feature, catchRadius };
}

/** Farbstreifen quer über die Piste (z. B. Knuckle-Markierung wie Dye-Linien) */
function dyeLine(d, width, mat) {
  const geo = new THREE.PlaneGeometry(width, 0.35);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  // Am Gefälle der echten Oberfläche (inkl. Tisch/Landung) ausrichten
  const slope = (heightAt(0, d - 0.5) - heightAt(0, d + 0.5));
  m.rotation.x = Math.atan(slope) * -1;
  m.position.set(0, heightAt(0, d) + 0.04, -d);
  m.receiveShadow = true;
  return m;
}

function buildKicker(f, mats) {
  const group = new THREE.Group();
  const cSnow = new THREE.Color(COLORS.snow);
  const cSide = new THREE.Color(COLORS.snow).multiplyScalar(0.94);
  const cIce = new THREE.Color(COLORS.ice);
  const segs = 18;

  // Übergang (Transition): Kreisbogen-ähnlich (H * t^1.7), Absprung ~28° zum Hang.
  // Seitenwände schräg wie gebauter Schnee, Dye-Linie an der Kante.
  const geo = rampGeometry({
    dStart: f.lip - f.length,
    length: f.length,
    width: f.width,
    segs: 24,
    profileFn: (t) => f.height * Math.pow(t, kickerCurve(f)),
    colorFn: (part, i) => {
      if (part === 'top' && i >= 22) return cIce;
      return part === 'top' ? cSnow : cSide;
    },
    sideSlope: SIDE_SLOPE,
  });
  const mesh = new THREE.Mesh(geo, mats.feature);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.feature = f;
  group.add(mesh);

  // Dye-Linien: an der Knuckle (Ende des Tisches) und als Landezone
  const gap = kickerGap(f);
  group.add(dyeLine(f.lip + gap + KNUCKLE * 0.5, f.width + 1, mats.ice));
  group.add(dyeLine(f.lip + gap + KNUCKLE + 6, f.width * 0.7, mats.signal));
  return { group, colliders: [mesh] };
}

function buildBox(f, mats) {
  const group = new THREE.Group();
  const drop = f.drop || 0;               // Down-Box: Ende liegt tiefer
  const cPlate = new THREE.Color(0xe6eaee); // Kunststoff-Deck
  const cSide = new THREE.Color(COLORS.pine);
  const cSnow = new THREE.Color(COLORS.snow);
  const cEdge = new THREE.Color(0x2a2d31);

  // Schneerampe als Einstieg (Kicker-in)
  const ramp = new THREE.Mesh(rampGeometry({
    dStart: f.start - 2.6,
    length: 2.6,
    width: f.width + 0.9,
    segs: 5,
    profileFn: (t) => f.height * 0.92 * Math.sin(t * Math.PI * 0.5),
    colorFn: () => cSnow,
    sideSlope: SIDE_SLOPE,
  }), mats.feature);
  ramp.castShadow = true;
  ramp.receiveShadow = true;

  // Box: helles Deck, farbige Seitenwände
  const profile = (t) => f.height - drop * t;
  const box = new THREE.Mesh(rampGeometry({
    dStart: f.start,
    length: f.length,
    width: f.width,
    segs: 8,
    profileFn: profile,
    colorFn: (part) => (part === 'top' ? cPlate : cSide),
    bury: 0.6,
  }), mats.feature);
  box.castShadow = true;
  box.receiveShadow = true;
  box.userData.feature = f;
  group.add(ramp, box);

  // Stahlkanten links und rechts am Deck
  for (const sx of [-1, 1]) {
    const edge = new THREE.Mesh(rampGeometry({
      dStart: f.start,
      length: f.length,
      width: 0.035,
      x: sx * (f.width / 2),
      segs: 8,
      profileFn: (t) => profile(t) + 0.012,
      colorFn: () => cEdge,
      bury: 0.05,
    }), mats.feature);
    group.add(edge);
  }

  const a = new THREE.Vector3(0, baseHeight(f.start) + f.height, -f.start);
  const b = new THREE.Vector3(0, baseHeight(f.start + f.length) + f.height - drop, -(f.start + f.length));
  return { group, colliders: [ramp, box], rail: slideLine(a, b, 'box', f, 1.15) };
}

function buildRail(f, mats) {
  const group = new THREE.Group();
  const d0 = f.start;
  const d1 = f.start + f.length;
  const drop = f.drop || 0;               // Down-Rail: Ende liegt tiefer als der Hang
  const a = new THREE.Vector3(0, baseHeight(d0) + f.height, -d0);
  const b = new THREE.Vector3(0, baseHeight(d1) + f.height - drop, -d1);

  // Rohr + runde Endkappen
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 14), mats.railPaint);
  tube.position.copy(a).addScaledVector(dir, 0.5);
  tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  tube.castShadow = true;
  tube.userData.feature = f;
  group.add(tube);
  for (const p of [a, b]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mats.railPaint);
    cap.position.copy(p);
    group.add(cap);
  }

  // Stützen wie bei echten Park-Rails: A-Bock aus zwei Rohren auf einer breiten Fussplatte
  const legGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 8);
  const supports = f.length > 12 ? [0.1, 0.5, 0.9] : [0.12, 0.88];
  for (const t of supports) {
    const d = mix(d0, d1, t);
    const top = new THREE.Vector3(0, mix(a.y, b.y, t) - 0.04, -d);
    const ground = baseHeight(d) - 0.25;
    for (const sx of [-1, 1]) {
      const footP = new THREE.Vector3(sx * 0.45, ground, -d);
      const leg = new THREE.Mesh(legGeo, mats.ink);
      const v = new THREE.Vector3().subVectors(top, footP);
      leg.scale.y = v.length();
      leg.position.copy(footP).addScaledVector(v, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
      leg.castShadow = true;
      group.add(leg);
    }
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.3), mats.ink);
    foot.position.set(0, baseHeight(d) + 0.02, -d);
    group.add(foot);
  }

  // Kleiner Kicker vor der Rail mit Lücke: man fliegt kurz und kann
  // vorher andrehen (90 / 270 On). Ohne Eingabe rastet man trotzdem ein.
  const cSnow = new THREE.Color(COLORS.snow);
  const step = new THREE.Mesh(rampGeometry({
    dStart: d0 - 6,
    length: 3.6,
    width: 2.4,
    segs: 8,
    profileFn: (t) => (f.height - 0.12) * Math.pow(t, 1.4),
    colorFn: () => cSnow,
    sideSlope: SIDE_SLOPE,
  }), mats.feature);
  step.castShadow = true;
  step.receiveShadow = true;
  group.add(step);

  // Oberkante des Rohrs = Mitte + Radius
  const lift = new THREE.Vector3(0, 0.045, 0);
  return { group, colliders: [step], rail: slideLine(a.clone().add(lift), b.clone().add(lift), 'rail', f, 1.05) };
}

// --------------------------------------------------------------------------
// Schilder, Banner (Canvas-Texturen mit den UI-Schriften)
// --------------------------------------------------------------------------

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const HEX = (n) => `#${n.toString(16).padStart(6, '0')}`;
const DISPLAY = '"Anton", Impact, "Arial Narrow Bold", sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';

function featureSign(f) {
  return canvasTexture(512, 640, (g, w, h) => {
    g.fillStyle = HEX(COLORS.snow);
    g.fillRect(0, 0, w, h);
    g.strokeStyle = HEX(COLORS.ink);
    g.lineWidth = 16;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = HEX(COLORS.ink);
    g.font = `400 360px ${DISPLAY}`;
    g.textBaseline = 'alphabetic';
    g.fillText(f.num, 34, 380);
    g.fillRect(34, 420, w - 68, 6);
    g.font = `400 96px ${DISPLAY}`;
    g.fillText(f.name.toUpperCase(), 34, 530);
    g.font = `500 28px ${MONO}`;
    g.fillText(`${LINE.name.toUpperCase()} — ${f.type.toUpperCase()}`, 36, 590);
    g.fillStyle = HEX(COLORS.signal);
    g.fillRect(w - 96, 34, 62, 62);
  });
}

function bannerTexture(kind) {
  return canvasTexture(2048, 220, (g, w, h) => {
    if (kind === 'start') {
      g.fillStyle = HEX(COLORS.ink);
      g.fillRect(0, 0, w, h);
      g.fillStyle = HEX(COLORS.snow);
      g.font = `400 170px ${DISPLAY}`;
      g.textBaseline = 'middle';
      g.fillText('STEEZERS PARK', 50, h / 2 + 6);
      g.font = `500 42px ${MONO}`;
      g.textAlign = 'right';
      g.fillText(`START — ${LINE.name.toUpperCase()} — ${LINE.alt} M`, w - 160, h / 2);
      g.fillStyle = HEX(COLORS.signal);
      g.fillRect(w - 120, 0, 120, h);
    } else {
      g.fillStyle = HEX(COLORS.snow);
      g.fillRect(0, 0, w, h);
      g.fillStyle = HEX(COLORS.ink);
      g.font = `400 180px ${DISPLAY}`;
      g.textBaseline = 'middle';
      g.fillText('FINISH', 60, h / 2 + 8);
      // Strichcode-Streifen
      const r = rng(77);
      let x = 460;
      while (x < w - 60) {
        const bw = 6 + Math.floor(r() * 4) * 8;
        g.fillRect(x, 30, bw, h - 60);
        x += bw + 8 + Math.floor(r() * 3) * 8;
      }
      g.lineWidth = 10;
      g.strokeRect(5, 5, w - 10, h - 10);
    }
  });
}

function buildGate(d, kind, mats) {
  const group = new THREE.Group();
  const y = baseHeight(d);
  const span = 15;
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6, 0.35), mats.ink);
    post.position.set(s * span / 2, y + 3, -d);
    post.castShadow = true;
    group.add(post);
  }
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(span, span * (220 / 2048)),
    new THREE.MeshStandardMaterial({ map: bannerTexture(kind), roughness: 0.9, side: THREE.DoubleSide }),
  );
  banner.position.set(0, y + 5.2, -d);
  banner.castShadow = true;
  group.add(banner);
  return group;
}

function buildSign(f, d, side, mats) {
  const group = new THREE.Group();
  const x = side * 13;
  const y = heightAt(x, d);
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 2.375),
    new THREE.MeshStandardMaterial({ map: featureSign(f), roughness: 0.9 }),
  );
  board.position.set(x, y + 2.6, -d);
  board.rotation.y = side * -0.35;
  board.castShadow = true;
  group.add(board);
  for (const o of [-0.7, 0.7]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), mats.ink);
    post.position.set(x + o * Math.cos(board.rotation.y), y + 1.2, -d + o * Math.sin(board.rotation.y));
    group.add(post);
  }
  return group;
}

// --------------------------------------------------------------------------
// Fahnen, Netze, Tannen, Lift, Berge
// --------------------------------------------------------------------------

function buildFlag(x, d, mat, mats) {
  const group = new THREE.Group();
  const y = heightAt(x, d);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 5), mats.ink);
  pole.position.y = 1.6;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(1.1, -0.35);
  shape.lineTo(0, -0.7);
  const cloth = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
  cloth.position.y = 3.15;
  cloth.castShadow = true;
  group.add(pole, cloth);
  group.position.set(x, y, -d);
  return { group, cloth, phase: d * 0.37 + x };
}

function buildNets(mats) {
  const group = new THREE.Group();
  const postGeo = new THREE.BoxGeometry(0.06, 1.35, 0.06);
  const posts = [];
  const zones = [];
  for (const f of LINE.features) {
    const a = (f.type === 'kicker' ? f.lip - f.length : f.start) - 20;
    const b = (f.type === 'kicker' ? f.lip + f.landing : f.start + f.length) + 8;
    zones.push([a, b]);
  }
  zones.push([LINE.finish - 30, LINE.finish + 18]);

  for (const side of [-1, 1]) {
    const x = side * 18.5;
    const ropePts = [];
    for (let d = -6; d <= LINE.finish + 18; d += 5) {
      const y = heightAt(x, d);
      posts.push(new THREE.Vector3(x, y + 0.6, -d));
      ropePts.push(new THREE.Vector3(x, y + 1.1, -d));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ropePts), mats.rope));

    // Orange Sicherheitsnetze nur dort, wo Features stehen
    for (const [a, b] of zones) {
      const pos = [];
      const idx = [];
      let n = 0;
      for (let d = a; d <= b + 0.01; d += 2.5) {
        const y = heightAt(x, d);
        pos.push(x, y + 0.15, -d, x, y + 1.2, -d);
        if (n > 0) {
          const i = n * 2;
          idx.push(i - 2, i - 1, i, i - 1, i + 1, i);
        }
        n++;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const net = new THREE.Mesh(geo, mats.signal);
      net.castShadow = true;
      group.add(net);
    }
  }

  const inst = new THREE.InstancedMesh(postGeo, mats.ink, posts.length);
  const m = new THREE.Matrix4();
  posts.forEach((p, i) => inst.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  inst.castShadow = true;
  group.add(inst);
  return group;
}

function treeGeometry() {
  const parts = [];
  const pine = new THREE.Color(COLORS.pine);
  const ink = new THREE.Color(COLORS.ink);
  const paint = (geo, color) => {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([color.r, color.g, color.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  };
  const snow = new THREE.Color(0xffffff);
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 1.4, 6);
  trunk.translate(0, 0.7, 0);
  parts.push(paint(trunk, ink));
  for (const [r, h, y] of [[1.9, 2.6, 1.1], [1.45, 2.3, 2.3], [0.95, 2.1, 3.4]]) {
    const cone = new THREE.ConeGeometry(r, h, 8, 1);
    cone.translate(0, y + h / 2, 0);
    parts.push(paint(cone, pine));
    // Schneekappe: etwas kleinerer, flacher Kegel oben auf jeder Etage
    const cap = new THREE.ConeGeometry(r * 0.72, h * 0.42, 8, 1);
    cap.translate(0, y + h - h * 0.21 + 0.04, 0);
    parts.push(paint(cap, snow));
  }
  return mergeGeometries(parts);
}

function buildTrees(mats, max) {
  const geo = treeGeometry();
  const mesh = new THREE.InstancedMesh(geo, mats.tree, max);
  const r = rng(1312);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  let i = 0;
  let guard = 0;
  while (i < max && guard++ < max * 20) {
    const side = r() < 0.5 ? -1 : 1;
    // Dichter nahe der Piste, lichter weiter oben am Hang
    const x = side * (21 + Math.pow(r(), 1.6) * 62);
    const d = -120 + r() * 700;
    if (Math.abs(x + 46) < 5) continue;        // Liftschneise frei lassen
    if (Math.abs(x) < 26 && d > -20 && d < 8) continue; // Startbereich
    const sc = 0.75 + r() * 0.95;
    p.set(x, heightAt(x, d) - 0.2, -d);
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    s.set(sc, sc * (0.9 + r() * 0.4), sc);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    // Leichte Variation: manche Tannen dunkler, manche verschneiter
    const v = r();
    tint.setRGB(1, 1, 1).multiplyScalar(0.8 + v * 0.45);
    mesh.setColorAt(i, tint);
    i++;
  }
  mesh.count = i;
  mesh.userData.max = i;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Ein paar dunkle Felsen an den Hängen, halb im Schnee */
function buildRocks() {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b3f3d, roughness: 0.95, flatShading: true });
  const COUNT = 70;
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  const r = rng(777);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (24 + r() * 55);
    const d = -100 + r() * 650;
    const size = 0.6 + r() * 2.2;
    p.set(x, heightAt(x, d) - size * 0.45, -d);
    q.setFromEuler(e.set(r() * 3, r() * 3, r() * 3));
    sc.set(size * (0.8 + r() * 0.6), size * (0.5 + r() * 0.4), size * (0.8 + r() * 0.6));
    mesh.setMatrixAt(i, m.compose(p, q, sc));
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildLift(mats) {
  const group = new THREE.Group();
  const X = -46;
  const tops = [];
  for (let d = 530; d >= -70; d -= 46) {
    const y = heightAt(X, d);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 10, 6), mats.ink);
    tower.position.set(X, y + 5, -d);
    tower.castShadow = true;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.25, 0.3), mats.ink);
    bar.position.set(X, y + 10, -d);
    bar.castShadow = true;
    group.add(tower, bar);
    tops.push(new THREE.Vector3(X, y + 9.9, -d));
  }

  // Stationen
  const station = (d, w, h, l) => {
    const y = heightAt(X, d);
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mats.pine);
    body.position.set(X, y + h / 2 - 0.5, -d);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.5, l + 1), mats.ink);
    roof.position.set(X, y + h - 0.2, -d);
    body.castShadow = roof.castShadow = true;
    group.add(body, roof);
  };
  station(540, 8, 5, 10);
  station(-80, 7, 4.5, 8);

  // Seile (bergauf rechts, bergab links)
  const cables = [1.9, -1.9].map((off) => tops.map((p) => p.clone().add(new THREE.Vector3(off, 0, 0))));
  for (const pts of cables) group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mats.rope));

  // Sessel als InstancedMesh
  const parts = [
    new THREE.BoxGeometry(0.05, 1.7, 0.05).translate(0, -0.85, 0),
    new THREE.BoxGeometry(1.3, 0.1, 0.55).translate(0, -1.75, 0.1),
    new THREE.BoxGeometry(1.3, 0.6, 0.07).translate(0, -1.45, 0.38),
    new THREE.BoxGeometry(1.3, 0.05, 0.05).translate(0, -1.2, -0.25),
  ];
  const chairGeo = mergeGeometries(parts);
  const COUNT = 30;
  const chairs = new THREE.InstancedMesh(chairGeo, mats.ink, COUNT);
  chairs.castShadow = true;
  chairs.frustumCulled = false;
  group.add(chairs);

  // Polylinie für die Sesselbewegung: hoch auf einem Seil, runter auf dem anderen
  const up = [...cables[0]];
  const down = [...cables[1]].reverse();
  const path = [...up, ...down];
  const lens = [0];
  for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + path[i].distanceTo(path[i - 1]));
  const total = lens[lens.length - 1] + path[0].distanceTo(path[path.length - 1]);
  path.push(path[0]);
  lens.push(total);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const pt = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  let offset = 0;

  function update(dt) {
    offset = (offset + dt * 2.6) % total;
    for (let i = 0; i < COUNT; i++) {
      const s = (offset + (i / COUNT) * total) % total;
      let k = 1;
      while (k < lens.length - 1 && lens[k] < s) k++;
      const a = path[k - 1];
      const b = path[k];
      const t = (s - lens[k - 1]) / Math.max(0.001, lens[k] - lens[k - 1]);
      pt.lerpVectors(a, b, t);
      // Sessel schauen in Fahrtrichtung
      q.setFromAxisAngle(upAxis, b.z < a.z ? 0 : Math.PI);
      chairs.setMatrixAt(i, m.compose(pt, q, one));
    }
    chairs.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { group, update };
}

/**
 * Berge rundherum: zerklüftete Kegel (Ecken verschoben), unten Fels,
 * oben Schnee. Weiter entfernte Ketten blasser (Luftperspektive).
 */
function mountainGeometry(rad, h, r) {
  const geo = new THREE.ConeGeometry(rad, h, 9, 5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = 1 - (y + h / 2) / h; // 1 unten, 0 Spitze
    if (k > 0.02) {
      pos.setX(i, pos.getX(i) * (0.8 + r() * 0.4));
      pos.setZ(i, pos.getZ(i) * (0.8 + r() * 0.4));
      pos.setY(i, y + (r() - 0.5) * h * 0.08 * k);
    }
  }
  const geo2 = geo.toNonIndexed();
  geo2.computeVertexNormals();
  const p2 = geo2.attributes.position;
  const n2 = geo2.attributes.normal;
  const cols = new Float32Array(p2.count * 3);
  const rock = new THREE.Color(0x56605e);
  const white = new THREE.Color(0xffffff);
  const c = new THREE.Color();
  for (let f = 0; f < p2.count; f += 3) {
    // Pro Dreieck: steil = Fels, flach oder hoch = Schnee
    const yAvg = (p2.getY(f) + p2.getY(f + 1) + p2.getY(f + 2)) / 3;
    const hRel = (yAvg + h / 2) / h;
    const steep = 1 - Math.abs(n2.getY(f));
    const snowy = hRel > 0.45 + steep * 0.4 + (r() - 0.5) * 0.15 || steep < 0.35;
    c.copy(snowy ? white : rock);
    for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (f + k) * 3);
  }
  geo2.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo2;
}

function buildMountains() {
  const group = new THREE.Group();
  const r = rng(4242);
  const layers = [
    { count: 22, dist: [190, 300], haze: 0.15, fog: true },
    { count: 26, dist: [340, 560], haze: 0.45, fog: false },
  ];
  for (const L of layers) {
    // Dunst: Farben zum Himmel hin mischen (bei fog:false manuell)
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: L.fog });
    mat.color = new THREE.Color(0xffffff).lerp(HAZE, L.haze);
    mat.emissive = HAZE.clone().multiplyScalar(L.haze * 0.6);
    for (let i = 0; i < L.count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (L.dist[0] + r() * (L.dist[1] - L.dist[0]));
      const d = -350 + r() * 1600;
      const rad = 80 + r() * 120;
      const h = 130 + r() * 230;
      const m = new THREE.Mesh(mountainGeometry(rad, h, r), mat);
      m.position.set(x, baseHeight(clamp(d, D_MIN, D_MAX)) + h / 2 - 40, -d);
      m.rotation.y = r() * Math.PI;
      group.add(m);
    }
    for (let i = 0; i < 6; i++) {
      const x = -420 + i * 170 + r() * 60;
      const d = 1150 + r() * 250;
      const h = 260 + r() * 200;
      const m = new THREE.Mesh(mountainGeometry(150 + r() * 80, h, r), mat);
      m.position.set(x, baseHeight(D_MAX) + h / 2 - 60, -d);
      group.add(m);
    }
  }
  return group;
}

function buildStartHut(mats) {
  const group = new THREE.Group();
  const x = 11;
  const d = -12;
  const y = heightAt(x, d);
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 3.5), mats.pine);
  body.position.set(x, y + 1.3, -d);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.6, 4, 1), mats.ink);
  roof.position.set(x, y + 3.6, -d);
  roof.rotation.y = Math.PI / 4;
  body.castShadow = roof.castShadow = true;
  body.receiveShadow = true;
  group.add(body, roof);
  return group;
}

// --------------------------------------------------------------------------
// Park zusammensetzen
// --------------------------------------------------------------------------

/**
 * Baut den kompletten Park in die Szene.
 * @returns {{ heightAt, baseHeight, colliders, rails, update, setQuality }}
 */
// Laternen entlang der Piste (nur bei Abendstimmung): leuchtender Kopf + weicher Lichthof
function buildLamps(mats) {
  const group = new THREE.Group();
  const glowTex = canvasTexture(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,220,170,1)');
    grad.addColorStop(0.25, 'rgba(255,190,120,0.55)');
    grad.addColorStop(1, 'rgba(255,170,100,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 5, 6);
  const bulbGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const step = MOODS[LINE.mood].sky.moon ? 24 : 34; // Nachts dichteres Flutlicht
  for (let d = 10; d <= LINE.finish + 20; d += step) {
    for (const side of [-1, 1]) {
      const x = side * 20.5;
      const y = heightAt(x, d);
      const pole = new THREE.Mesh(poleGeo, mats.ink);
      pole.position.set(x, y + 2.5, -d);
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(x - side * 0.5, y + 5, -d);
      const glow = new THREE.Sprite(glowMat);
      glow.position.copy(bulb.position);
      glow.scale.set(4.5, 4.5, 1);
      group.add(pole, bulb, glow);
    }
  }
  return group;
}

/**
 * Park bauen. load(line) baut alles für eine andere Line neu; colliders und
 * rails bleiben dieselben Arrays (Spieler und Spiel halten Referenzen).
 * @returns {{ heightAt, baseHeight, colliders, rails, update, setQuality, load }}
 */
export function buildPark(scene, quality) {
  const colliders = [];
  const rails = [];
  let root = null;
  let flags = [];
  let trees = null;
  let lift = null;
  let q = quality;

  function dispose(obj) {
    obj.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        if (m.bumpMap) m.bumpMap.dispose();
        m.dispose();
      }
    });
  }

  function build() {
    const mats = makeMaterials();
    root = new THREE.Group();
    root.name = 'park';
    colliders.length = 0;
    rails.length = 0;

    root.add(buildTerrain(mats));
    root.add(buildMountains());
    root.add(buildRocks());

    for (const f of LINE.features) {
      let built;
      if (f.type === 'kicker') built = buildKicker(f, mats);
      else if (f.type === 'box') built = buildBox(f, mats);
      else built = buildRail(f, mats);
      root.add(built.group);
      colliders.push(...built.colliders);
      if (built.rail) rails.push(built.rail);

      // Nummerntafel vor jedem Feature, abwechselnd links/rechts
      const dSign = (f.type === 'kicker' ? f.lip - f.length : f.start) - 14;
      root.add(buildSign(f, dSign, Number(f.num) % 2 ? 1 : -1, mats));
    }

    // Fahnen an den Kanten der Kicker und am Ziel
    flags = [];
    for (const f of LINE.features) {
      const d = f.type === 'kicker' ? f.lip : f.start + f.length / 2;
      const w = f.type === 'kicker' ? f.width / 2 + 2.2 : 3;
      flags.push(buildFlag(-w, d, mats.signal, mats), buildFlag(w, d, mats.ice, mats));
    }
    for (const x of [-12, -4, 4, 12]) flags.push(buildFlag(x, LINE.finish + 6, x < 0 ? mats.signal : mats.ice, mats));
    for (const fl of flags) {
      fl.group.traverse((o) => { o.castShadow = true; });
      root.add(fl.group);
    }

    root.add(buildNets(mats));
    root.add(buildGate(0, 'start', mats));
    root.add(buildGate(LINE.finish, 'finish', mats));
    root.add(buildStartHut(mats));
    if (MOODS[LINE.mood].lamps) root.add(buildLamps(mats));

    trees = buildTrees(mats, 900);
    root.add(trees);

    lift = buildLift(mats);
    root.add(lift.group);

    scene.add(root);
    setQuality(q);
  }

  function setQuality(quality2) {
    q = quality2;
    trees.count = Math.min(q.trees, trees.userData.max);
  }

  function update(dt, t) {
    lift.update(dt);
    for (const fl of flags) {
      fl.cloth.rotation.y = Math.sin(t * 2.1 + fl.phase) * 0.35 + Math.sin(t * 5.3 + fl.phase) * 0.08;
    }
  }

  function load(def) {
    if (root) {
      scene.remove(root);
      dispose(root);
    }
    setLine(def);
    build();
  }

  build();
  return { get root() { return root; }, heightAt, baseHeight, colliders, rails, update, setQuality, load };
}
