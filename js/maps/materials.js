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

/**
 * Boden um den Spot: im Hof Teer (Asphalt mit Splitt, Flicken, Rissen), draussen Rasen in
 * den Gärten, trockenes goldenes Gras, Erde an Hängen, Sand am Meer.
 * yard = [xMin, xMax, zMin, zMax] (Welt)
 */
export function kerbsideGround(bump, yard, sea) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, bumpMap: bump, bumpScale: 0.12 });
  return worldShader(mat, 'kerbside-ground-asphalt', `
    vec3 P = vKbW;
    float inYard = step(${yard[0].toFixed(2)}, P.x) * step(P.x, ${yard[1].toFixed(2)}) * step(${yard[2].toFixed(2)}, P.z) * step(P.z, ${yard[3].toFixed(2)});
    // Teer (Asphalt): dunkles Grau, feiner Splitt, ausgebleichte und geflickte
    // Stellen, Ölflecken, feine Risse
    float fw = max(fwidth(P.x), fwidth(P.z));
    float fine = 1.0 - smoothstep(0.012, 0.04, fw);        // Körnung nur nah (kein Flimmern)
    float mid = 1.0 - smoothstep(0.05, 0.2, fw);
    float age = kbFbm(P.xz * 0.18);
    vec3 conc = mix(vec3(0.115, 0.113, 0.11), vec3(0.20, 0.195, 0.185), smoothstep(0.3, 0.75, age));
    conc *= 0.9 + 0.2 * kbFbm(P.xz * 1.7);
    // Splitt: helle und dunkle Steinchen
    vec2 g = P.xz * 60.0;
    float st = kbHash(floor(g));
    float stone = step(0.86, st) * (0.6 + 0.4 * kbHash(floor(g) + 7.1));
    float pit = step(st, 0.08);
    conc *= mix(1.0, 1.0 + 0.55 * stone - 0.25 * pit, fine);
    conc *= mix(1.0, 0.92 + 0.16 * kbNoise(P.xz * 11.0), mid);
    // Flicken: rechteckige, dunklere, frischere Stellen
    vec2 pc = floor(P.xz / 4.5 + vec2(0.37, 0.71));
    vec2 pf = fract(P.xz / 4.5 + vec2(0.37, 0.71));
    float patchOn = step(0.93, kbHash(pc + 3.3));
    vec2 pr = vec2(0.25 + 0.25 * kbHash(pc), 0.25 + 0.25 * kbHash(pc + 1.7));
    float inPatch = patchOn * step(abs(pf.x - 0.5), pr.x) * step(abs(pf.y - 0.5), pr.y);
    conc = mix(conc, vec3(0.105, 0.104, 0.102) * (0.94 + 0.12 * kbNoise(P.xz * 9.0)), inPatch * 0.8);
    // Ölflecken
    float oil = smoothstep(0.62, 0.78, kbFbm(P.xz * 0.55 + 11.0)) * smoothstep(0.5, 0.7, kbFbm(P.xz * 0.09 + 4.0));
    conc *= 1.0 - 0.35 * oil;
    // Risse: schmale dunkle Linien entlang von Rausch-Kanten
    float cr = abs(kbFbm(P.xz * 0.35 + 21.0) - 0.5);
    float cw = 0.0025 + fw * 0.15;
    conc *= 1.0 - 0.4 * (1.0 - smoothstep(cw * 0.4, cw, cr)) * smoothstep(0.62, 0.78, kbFbm(P.xz * 0.07 + 8.0)) * mid;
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
    // Sand am Meer
    float sand = smoothstep(${(sea - 14).toFixed(1)}, ${(sea - 4).toFixed(1)}, P.x + (n - 0.5) * 10.0) * (1.0 - smoothstep(3.0, 6.0, P.y));
    grass = mix(grass, vec3(0.88, 0.79, 0.60) * (0.94 + 0.08 * n2), sand);
    diffuseColor.rgb = mix(grass, conc, inYard);
  `, '', `
    // raue Teer-Oberfläche: Höhe aus dem Splitt, nur im Hof und nah
    vec3 P = vKbW;
    float inYard = step(${yard[0].toFixed(2)}, P.x) * step(P.x, ${yard[1].toFixed(2)}) * step(${yard[2].toFixed(2)}, P.z) * step(P.z, ${yard[3].toFixed(2)});
    float fw = max(fwidth(P.x), fwidth(P.z));
    float k = inYard * (1.0 - smoothstep(0.02, 0.08, fw));
    if (k > 0.0) {
      float h = (kbNoise(P.xz * 60.0) * 0.6 + kbNoise(P.xz * 130.0) * 0.4) * 0.0025 * k;
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
      vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1);
      vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
      normal = normalize(abs(det) * normal - grad);
    }
  `);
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
