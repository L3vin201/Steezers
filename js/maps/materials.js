// ==========================================================================
// materials.js – gemeinsame Materialien der Spots (Beton, Holz, Metall)
// ==========================================================================
import * as THREE from 'three';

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
// Kerbside (Wunsch des Besitzers: so echt wie das Kartenbild)
// Alles aus der Weltlage gerechnet, keine Texturen nötig.
// --------------------------------------------------------------------------
const GLSL_NOISE = `
  float kbHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float kbNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(kbHash(i), kbHash(i + vec2(1, 0)), u.x), mix(kbHash(i + vec2(0, 1)), kbHash(i + vec2(1, 1)), u.x), u.y);
  }
  float kbFbm(vec2 p) { return kbNoise(p) * 0.55 + kbNoise(p * 2.1) * 0.28 + kbNoise(p * 4.3) * 0.17; }
`;

/** Weltlage an den Fragment-Shader weitergeben, dann Farbcode einsetzen */
function worldShader(mat, key, colorCode, extra = '', normalCode = '') {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKbW;\nvarying vec3 vKbN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKbW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvKbN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vKbW;\nvarying vec3 vKbN;\n${GLSL_NOISE}\n${extra}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n{\n${colorCode}\n}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{\n${normalCode}\n}`);
  };
  return mat;
}

/** Parkfläche (Kreise, weich vereinigt) als GLSL-Funktion kbPark(p) – gleiche Formel wie backyard-layout.js */
function parkGlsl(park) {
  const f = (v) => v.toFixed(2);
  const [c0, ...rest] = park.circles;
  let code = `float kbPark(vec2 p) {\n  float d = length(p - vec2(${f(c0[0])}, ${f(c0[1])})) - ${f(c0[2])};\n  float e, h;\n`;
  for (const [x, z, r] of rest) {
    code += `  e = length(p - vec2(${f(x)}, ${f(z)})) - ${f(r)};\n  h = clamp(0.5 + 0.5 * (e - d) / ${f(park.k)}, 0.0, 1.0);\n  d = mix(e, d, h) - ${f(park.k)} * h * (1.0 - h);\n`;
  }
  return code + '  return d;\n}\n';
}

/** Glatter Skatepark-Beton (Boden, Mulden, Wände): Flecken, Kellenspuren, Fugen, Gummispuren */
const GLSL_CONCRETE = `
  vec3 kbConcrete(vec3 P, vec3 N, float fw) {
    vec2 q = P.xz + vec2(P.y * 0.7);
    vec3 c = vec3(0.43, 0.42, 0.395);
    c *= 0.88 + 0.16 * kbFbm(q * 0.22);
    c *= 0.95 + 0.07 * kbFbm(q * 1.6 + 5.0);
    float fine = 1.0 - smoothstep(0.01, 0.05, fw);
    c *= mix(1.0, 0.95 + 0.08 * kbNoise(q * 40.0), fine);
    // Kellenspuren (weiche Bögen)
    c *= 0.975 + 0.05 * smoothstep(0.3, 0.7, kbNoise(vec2(q.x * 0.9 + sin(q.y * 1.3) * 0.8, q.y * 3.0)));
    // Fugen nur auf flachem Boden (Felder 5 m)
    float flr = smoothstep(0.96, 0.99, N.y);
    vec2 g = abs(fract(P.xz / 5.0) - 0.5) * 5.0;
    float w = fw * 0.9 + 0.006;
    float joint = smoothstep(2.5 - w - 0.012, 2.5 - 0.002, max(g.x, g.y));
    c *= 1.0 - 0.38 * joint * flr;
    // Gummispuren der Räder in den Wänden
    float wall = 1.0 - smoothstep(0.5, 0.95, N.y);
    float marks = smoothstep(0.62, 0.8, kbFbm(vec2(dot(P.xz, vec2(0.7, 0.7)) * 0.9, P.y * 2.2)));
    c *= 1.0 - 0.28 * marks * wall;
    // unten in den Mulden etwas staubiger
    c *= 1.0 - 0.2 * smoothstep(-0.3, -3.0, P.y);
    c = mix(c, c * vec3(1.05, 1.02, 0.95), smoothstep(-1.0, -3.0, P.y) * 0.5);
    // Flecken
    c *= 1.0 - 0.18 * smoothstep(0.7, 0.85, kbFbm(P.xz * 0.45 + 17.0));
    return c;
  }
`;

/**
 * Boden um den Spot: im Park glatter Beton, rundherum Sand, weiter draussen
 * Rasen in den Gärten, trockenes goldenes Gras, Erde an Hängen, Sand am Meer.
 * park = { circles: [[x, z, r]], k } (Weltkoordinaten)
 */
export function kerbsideGround(bump, park, sea) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, bumpMap: bump, bumpScale: 0.12 });
  return worldShader(mat, 'kerbside-ground-park', `
    vec3 P = vKbW;
    float fw = max(fwidth(P.x), fwidth(P.z));
    float sd = kbPark(P.xz);
    vec3 conc = kbConcrete(P, vKbN, fw);
    // Randstein: schmales helleres Band am Parkrand
    conc = mix(conc, vec3(0.52, 0.505, 0.48) * (0.95 + 0.08 * kbNoise(P.xz * 3.0)), smoothstep(-0.45, -0.35, sd));
    // draussen: Gras (grün in Gärten, golden auf den Hügeln), Erde an Hängen
    float n = kbFbm(P.xz * 0.045);
    float n2 = kbFbm(P.xz * 0.6);
    vec3 lawn = mix(vec3(0.30, 0.42, 0.16), vec3(0.42, 0.50, 0.20), n2);
    vec3 dry = mix(vec3(0.66, 0.55, 0.30), vec3(0.55, 0.50, 0.26), n);
    dry = mix(dry, vec3(0.45, 0.44, 0.22), smoothstep(0.55, 0.8, kbFbm(P.xz * 0.12)) * 0.6);
    float town = 1.0 - smoothstep(70.0, 140.0, length(P.xz - vec2(0.0, -20.0)));
    float garden = town * smoothstep(0.42, 0.6, kbFbm(P.xz * 0.08 + 3.1));
    vec3 grass = mix(dry, lawn, garden * 0.85);
    grass *= 0.9 + 0.16 * n2;
    float steep = 1.0 - smoothstep(0.75, 0.92, vKbN.y);
    grass = mix(grass, vec3(0.56, 0.44, 0.30) * (0.85 + 0.2 * n2), steep);
    // Sand: am Meer und als Ring um den Park (Spuren, Wellen vom Wind)
    vec3 sandC = vec3(0.86, 0.77, 0.59) * (0.93 + 0.09 * n2) * (0.97 + 0.04 * sin(dot(P.xz, vec2(1.7, 2.3)) + n * 8.0));
    float sand = smoothstep(${(sea - 14).toFixed(1)}, ${(sea - 4).toFixed(1)}, P.x + (n - 0.5) * 10.0) * (1.0 - smoothstep(3.0, 6.0, P.y));
    sand = max(sand, 1.0 - smoothstep(5.0, 11.0, sd + (n2 - 0.5) * 4.0));
    grass = mix(grass, sandC, sand);
    diffuseColor.rgb = mix(grass, conc, 1.0 - smoothstep(-0.04, 0.02, sd));
  `, parkGlsl(park) + GLSL_CONCRETE);
}

/** Wände der Mulden: gleicher Beton wie der Parkboden */
export function skateConcreteMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  return worldShader(mat, 'kerbside-skate-concrete', `
    diffuseColor.rgb = kbConcrete(vKbW, normalize(vKbN), max(fwidth(vKbW.x), fwidth(vKbW.z)));
  `, GLSL_CONCRETE);
}

/** Pool-Bowl: hellblauer Beton, oben ein Band blauer Fliesen unter dem Coping */
export function poolMaterial(topY) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
  return worldShader(mat, 'kerbside-pool', `
    vec3 P = vKbW;
    vec3 c = vec3(0.74, 0.82, 0.85) * (0.94 + 0.08 * kbFbm(P.xz * 0.9 + P.y));
    float d = ${topY.toFixed(2)} - P.y;
    // Fliesenband (15 cm Fliesen, helle Fugen)
    float band = 1.0 - smoothstep(0.30, 0.32, d);
    vec2 t = vec2((P.x + P.z) / 0.15, P.y / 0.15);
    vec2 g = abs(fract(t) - 0.5);
    float grout = smoothstep(0.42, 0.48, max(g.x, g.y));
    vec3 tile = mix(vec3(0.10, 0.36, 0.55) * (0.9 + 0.2 * kbHash(floor(t))), vec3(0.85, 0.88, 0.88), grout);
    // Abrieb der Räder in der Mitte der Wand (dunkler)
    c *= 1.0 - 0.06 * smoothstep(0.6, 1.4, d) * (1.0 - smoothstep(1.6, 2.2, d));
    diffuseColor.rgb = mix(c, tile, band);
  `);
}

/** Sperrholz (Rampen): Platten 1.22 × 2.44 m, Maserung, Fugen, je Platte anders */
export function plywoodMaterial(base = [0.80, 0.64, 0.42], key = 'ply') {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0 });
  return worldShader(mat, `kerbside-${key}`, `
    vec3 P = vKbW;
    vec2 q = vec2(P.x + P.z * 0.0001, P.y + P.z);
    vec2 sheet = floor(vec2((P.x + P.z) / 1.22, P.y / 2.44 + (P.x - P.z) * 0.0));
    vec3 c = vec3(${base.map((v) => v.toFixed(3)).join(', ')}) * (0.9 + 0.16 * kbHash(sheet));
    float grain = kbNoise(vec2((P.x + P.z) * 0.6, P.y * 9.0 + kbNoise(vec2((P.x + P.z) * 0.8, P.y)) * 3.0));
    c *= 0.9 + 0.14 * grain;
    vec2 fs = abs(fract(vec2((P.x + P.z) / 1.22, P.y / 2.44)) - 0.5);
    c *= 1.0 - 0.25 * smoothstep(0.492, 0.499, max(fs.x, fs.y * 0.0));
    diffuseColor.rgb = c;
  `);
}

/** Verputzte Hauswand (Stucco): leicht wolkig, unten etwas schmutziger */
export function stuccoMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, vertexColors: true });
  return worldShader(mat, 'kerbside-stucco', `
    vec3 P = vKbW;
    diffuseColor.rgb *= 0.93 + 0.1 * kbFbm(P.xz * 1.3 + P.y * 1.7);
    diffuseColor.rgb *= 1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.8, P.y - ${'0.0'}));
  `);
}

/** Ziegeldach: Reihen von Mönch-Nonne-Ziegeln (Rillen), Farbe je Ziegel leicht anders */
export function roofTileMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, vertexColors: true });
  return worldShader(mat, 'kerbside-roof', `
    vec3 P = vKbW;
    // Rillen senkrecht zur Traufe: entlang der Richtung des Gefälles
    vec2 dir = normalize(vKbN.xz + vec2(1e-4));
    float across = dot(P.xz, vec2(-dir.y, dir.x));
    float along = dot(P.xz, dir) + P.y * 1.2;
    float ridge = 0.5 + 0.5 * cos(across / 0.17 * 6.2831);
    float row = fract(along / 0.38);
    vec2 id = floor(vec2(across / 0.17, along / 0.38));
    vec3 c = diffuseColor.rgb * (0.86 + 0.22 * kbHash(id));
    c *= 0.82 + 0.22 * ridge;
    c *= 1.0 - 0.18 * smoothstep(0.85, 1.0, row);
    c = mix(c, c * vec3(0.8, 0.82, 0.7), smoothstep(0.6, 0.9, kbFbm(P.xz * 0.5)) * 0.4);
    diffuseColor.rgb = c;
  `);
}

// --------------------------------------------------------------------------
// Plaza (Stadt-Spot): Platten, Asphalt, Fassaden
// --------------------------------------------------------------------------

/** Steinplatten oben (1 × 1 m, helle Fugen), an den Seiten glatter Beton */
export function plazaPavingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0 });
  return worldShader(mat, 'plaza-paving', `
    vec3 P = vKbW;
    float fw = max(fwidth(P.x), fwidth(P.z));
    vec3 conc = kbConcrete(P, normalize(vKbN), fw);
    vec2 cell = floor(P.xz);
    vec3 tile = vec3(0.60, 0.585, 0.55) * (0.92 + 0.1 * kbHash(cell)) * (0.95 + 0.07 * kbFbm(P.xz * 0.7));
    vec2 g = abs(fract(P.xz) - 0.5);
    float joint = smoothstep(0.5 - fw - 0.012, 0.5 - 0.002, max(g.x, g.y));
    tile *= 1.0 - 0.3 * joint;
    tile *= 1.0 - 0.14 * smoothstep(0.72, 0.86, kbFbm(P.xz * 0.5 + 9.0));
    diffuseColor.rgb = mix(conc, tile, smoothstep(0.9, 0.97, normalize(vKbN).y));
  `, GLSL_CONCRETE);
}

/**
 * Boden der Plaza: Gehweg-Platten, Strassen aus Asphalt mit Markierung.
 * roads(p) < 0 = Strasse (GLSL aus plaza.js), lines = Mittellinien.
 */
export function plazaGround(bump, roadsGlsl) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, bumpMap: bump, bumpScale: 0.08 });
  return worldShader(mat, 'plaza-ground', `
    vec3 P = vKbW;
    float fw = max(fwidth(P.x), fwidth(P.z));
    vec2 cell = floor(P.xz / 0.6);
    vec3 walk = vec3(0.55, 0.54, 0.51) * (0.93 + 0.08 * kbHash(cell)) * (0.94 + 0.08 * kbFbm(P.xz * 0.5));
    vec2 g = abs(fract(P.xz / 0.6) - 0.5) * 0.6;
    walk *= 1.0 - 0.22 * smoothstep(0.3 - fw - 0.01, 0.3 - 0.002, max(g.x, g.y));
    vec3 asph = vec3(0.21, 0.215, 0.225) * (0.86 + 0.2 * kbFbm(P.xz * 0.8)) * (0.95 + 0.08 * kbNoise(P.xz * 30.0));
    asph *= 1.0 - 0.15 * smoothstep(0.65, 0.85, kbFbm(P.xz * 0.2 + 3.0));
    float road = plRoad(P.xz);
    float lane = plLane(P.xz, fw);
    asph = mix(asph, vec3(0.85, 0.83, 0.74), lane);
    diffuseColor.rgb = mix(walk, asph, 1.0 - smoothstep(-0.03, 0.03, road));
  `, roadsGlsl);
}

/** Fassaden: Putz/Stein in Vertex-Farbe, Fensterraster aus der Weltlage (nur an Wänden) */
export function facadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true });
  return worldShader(mat, 'plaza-facade', `
    vec3 P = vKbW;
    vec3 N = normalize(vKbN);
    float wall = 1.0 - smoothstep(0.3, 0.6, abs(N.y));
    float u = abs(N.x) > abs(N.z) ? P.z : P.x;
    vec2 q = vec2(u / 3.2, (P.y - 1.0) / 3.4);
    vec2 f = fract(q);
    float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.22, f.y) * step(f.y, 0.82) * step(0.6, P.y - 0.6);
    float lit = kbHash(floor(q) + floor(P.xz * 0.01));
    vec3 glass = mix(vec3(0.16, 0.2, 0.25), vec3(0.42, 0.5, 0.58), smoothstep(0.5, 1.0, 1.0 - f.y)) * (0.8 + 0.4 * lit);
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.08 * kbFbm(P.xy * 1.3 + P.z)), glass, win * wall);
    diffuseColor.rgb *= 1.0 - 0.25 * wall * (1.0 - step(0.06, f.y)) * step(1.5, P.y);
  `);
}

/**
 * Hill Street (lange Line bergab): Gehweg-Platten je Abschnitt (gross oben, Pflaster am Markt,
 * Granit am Kanal, grosse Platten unten), Asphalt der Querstrasse, Treppen-Löcher (discard:
 * dort liegen die sichtbaren Stufen, der Boden ist nur die Rampe über die Stufenkanten).
 * extra liefert hsHole(vec2 xd) > 0.5 = Loch, hsRoad(vec2 xd) < 0 = Asphalt, hsLane = Markierung.
 */
export function hillGround(bump, extra, key = 'hill-ground') {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, bumpMap: bump, bumpScale: 0.06 });
  return worldShader(mat, key, `
    vec3 P = vKbW;
    vec2 xd = vec2(P.x, -P.z);
    if (hsHole(xd) > 0.5) discard;
    float fw = max(fwidth(P.x), fwidth(P.z));
    // Plattengrösse je Abschnitt
    float sz = xd.y < 64.0 ? 0.9 : xd.y < 141.0 ? 0.32 : xd.y < 245.0 ? 0.6 : 1.2;
    vec2 q = xd / vec2(sz, sz * (xd.y < 141.0 && xd.y > 64.0 ? 1.0 : 0.66));
    q.x += 0.5 * step(0.5, fract(q.y * 0.5));         // versetzte Reihen
    vec2 cell = floor(q);
    vec3 tone = xd.y < 64.0 ? vec3(0.60, 0.585, 0.55) : xd.y < 141.0 ? vec3(0.47, 0.44, 0.41) : xd.y < 245.0 ? vec3(0.56, 0.56, 0.55) : vec3(0.63, 0.61, 0.57);
    vec3 walk = tone * (0.9 + 0.12 * kbHash(cell)) * (0.93 + 0.1 * kbFbm(xd * 0.45));
    vec2 g = abs(fract(q) - 0.5);
    float joint = smoothstep(0.5 - (fw / sz) - 0.035, 0.5 - 0.01, max(g.x, g.y));
    walk *= 1.0 - 0.28 * joint;
    // Gummispuren und Flecken (befahrene Stadt)
    walk *= 1.0 - 0.12 * smoothstep(0.62, 0.9, kbFbm(xd * vec2(0.7, 0.08) + 7.0));
    vec3 asph = vec3(0.2, 0.205, 0.215) * (0.86 + 0.2 * kbFbm(xd * 0.8)) * (0.95 + 0.08 * kbNoise(xd * 30.0));
    float road = hsRoad(xd);
    asph = mix(asph, vec3(0.88, 0.86, 0.78), hsLane(xd, fw));
    diffuseColor.rgb = mix(walk, asph, 1.0 - smoothstep(-0.03, 0.03, road));
  `, extra);
}

/** Fassaden mit Stockwerken ab der eigenen Grundhöhe (Attribut base): Fenster, Gesims, Ladenzone */
export function townFacadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true });
  mat.customProgramCacheKey = () => 'hill-facade';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float base;\nvarying vec3 vKbW;\nvarying vec3 vKbN;\nvarying float vBase;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKbW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvKbN = normalize(mat3(modelMatrix) * objectNormal);\nvBase = base;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vKbW;\nvarying vec3 vKbN;\nvarying float vBase;\n${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 P = vKbW;
        vec3 N = normalize(vKbN);
        float wall = 1.0 - smoothstep(0.3, 0.6, abs(N.y));
        float u = abs(N.x) > abs(N.z) ? P.z : P.x;
        float y = P.y - vBase;
        vec3 c = diffuseColor.rgb * (0.94 + 0.08 * kbFbm(vec2(u, P.y) * 1.3));
        // Stockwerke ab 4 m (unten Laden), 3.3 m hoch
        vec2 q = vec2(u / 3.0, (y - 4.2) / 3.3);
        vec2 f = fract(q);
        float upper = step(4.2, y);
        float win = upper * step(0.24, f.x) * step(f.x, 0.76) * step(0.2, f.y) * step(f.y, 0.8);
        float lit = kbHash(floor(q) + floor(P.xz * 0.02));
        vec3 glass = mix(vec3(0.13, 0.16, 0.2), vec3(0.45, 0.52, 0.6), smoothstep(0.45, 1.0, 1.0 - f.y)) * (0.75 + 0.45 * lit);
        // Fensterbank + Sturz
        float sill = upper * step(0.2, f.x) * step(f.x, 0.8) * (step(0.15, f.y) * step(f.y, 0.2) + step(0.8, f.y) * step(f.y, 0.84));
        c = mix(c, c * 1.18, sill * wall);
        c = mix(c, glass, win * wall);
        // Gesims zwischen Laden und Wohnungen
        c *= 1.0 - 0.3 * wall * step(3.7, y) * step(y, 4.05);
        // Laden: grosse Schaufenster
        vec2 s = vec2(u / 4.6, y);
        float sf = fract(s.x);
        float shop = (1.0 - upper) * step(0.12, sf) * step(sf, 0.88) * step(0.35, y) * step(y, 3.3);
        vec3 shopGlass = mix(vec3(0.08, 0.09, 0.1), vec3(0.62, 0.52, 0.38), 0.25 + 0.35 * kbHash(floor(s) + 3.0));
        c = mix(c, shopGlass, shop * wall);
        diffuseColor.rgb = c;
      }`);
  };
  return mat;
}
