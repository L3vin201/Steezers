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

