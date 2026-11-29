// ==========================================================================
// terrainfield.js – Gelände einer ganzen Fläche (Open World)
//
// Der Berg wird in Kacheln gezeichnet. Jede Kachel hat drei Detailstufen
// (4 / 8 / 16 m Raster) und wählt sie nach der Entfernung zur Kamera – nah
// jeder Punkt, weit weg grob. Die Höhe kommt aus einer Funktion
// (js/world/mountain.js), darum braucht die Physik keine Kacheln: sie fragt
// dieselbe Funktion. Weit draussen (Nachbarberge) liegt ein grobes Netz.
//
// Alles ist statisch und wird von park.js eingefroren (kein Update pro Bild).
// ==========================================================================

import * as THREE from 'three';
import { pisteInfo } from './mountain.js';

const _pi = { dist: Infinity, u: 0 };
let _pisteK = 0;   // Pistenanteil am aktuellen Punkt (für die Farbe)
const COL_SNOW = new THREE.Color(0xf7f9fc);
const COL_ICE = new THREE.Color(0xdbe6f2);
const COL_ROCK = new THREE.Color(0x5c626b);
const COL_ROCK_LIGHT = new THREE.Color(0x8a8f96);

/**
 * @param {object} o
 * @param {(x:number,d:number)=>number} o.height  Höhe an Weltkoordinaten
 * @param {object} o.area   {x0,x1,z0,z1,chunk,seg,farStep,farTo}
 * @param {THREE.Material} o.material  Schnee-Material des Parks
 */
export function buildAreaTerrain({ height, area, material }) {
  // height rechnet mit d = -z (wie die Physik), das Netz liegt in Welt-x/z
  const H = (x, z) => height(x, -z);
  const group = new THREE.Group();
  group.name = 'terrain';
  const { x0, x1, z0, z1, chunk, seg } = area;

  const nx = Math.round((x1 - x0) / chunk);
  const nz = Math.round((z1 - z0) / chunk);
  const cell = chunk / seg;
  const W = seg + 1;
  const cSnow = new THREE.Color();
  const cTmp = new THREE.Color();
  const hillshade = new THREE.Color();

  // Höhe + Normale + Farbe für einen Punkt (eine Funktion für alle Kacheln,
  // damit die Ränder exakt zusammenpassen)
  const e = Math.max(1.2, cell * 0.5);
  const sample = (x, z, out) => {
    const y = H(x, z);
    const hx = (H(x + e, z) - H(x - e, z)) / (2 * e);
    const hz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    out.y = y;
    const inv = 1 / Math.hypot(hx, 1, hz);
    out.nx = -hx * inv;
    out.ny = inv;
    out.nz = -hz * inv;
  };

  // Vertex-Farbe: Schnee, an steilen Flächen Fels, in Mulden etwas bläulich,
  // hoch oben heller (Wind), dazu feine Streifen (Windgang).
  // Dazu eine leichte Sonnen-/Schatten-Tönung aus der Lage zur Sonne: ohne sie
  // wirken weite Schneehänge wie eine leere weisse Fläche (gibt dem Berg Relief).
  const SUNX = -0.55;
  const SUNY = 0.62;
  const SUNZ = 0.42;
  const vertexColor = (x, z, s, ny, nxv, nzv, out) => {
    const alt = Math.max(0, s.y);
    cSnow.copy(COL_SNOW).lerp(COL_ICE, Math.min(0.5, alt / 2200));
    // Fels: steile Flächen, in Flecken (Felspartien, keine gleichmässige Wand)
    const patch = 0.5 + 0.5 * Math.sin(x * 0.019 + z * 0.011) * Math.cos(z * 0.017 - x * 0.007);
    // oben (alpin) zeigt sich der Fels schon an weniger steilen Flächen
    const thr = 0.72 + 0.17 * Math.min(1, Math.max(0, (alt - 620) / 320));
    const rock = Math.min(1, Math.max(0, (thr - ny) / 0.2)) * (0.35 + 0.65 * patch);
    if (rock > 0) {
      const shade = 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(x * 0.031 + z * 0.027));
      cTmp.copy(COL_ROCK).lerp(COL_ROCK_LIGHT, shade);
      cSnow.lerp(cTmp, rock * 0.9);
    }
    // Windgang: sehr weiche helle/dunkle Streifen (bricht die grosse Fläche)
    const streak = Math.sin(x * 0.043 + z * 0.019 + Math.sin(z * 0.006) * 2.2) * 0.5
      + Math.sin(z * 0.071 - x * 0.011) * 0.5;
    // Hänge etwas dunkler als Kuppen, sonnenabgewandte Seiten kühler
    const facing = nxv * SUNX + ny * SUNY + nzv * SUNZ;
    const k = (1 + streak * 0.028 * (1 - rock))
      * (1 - Math.min(0.2, Math.max(0, 1 - ny) * 0.42))
      * (0.94 + 0.12 * Math.min(1, Math.max(0, facing)));
    // Piste: gewalzt, minimal kühler und matter als der Tiefschnee daneben
    const pk = _pisteK * (1 - rock);
    out.r = cSnow.r * k * (1 - 0.06 * pk);
    out.g = cSnow.g * k * (1 - 0.035 * pk);
    out.b = cSnow.b * k * (1 - 0.005 * pk);
  };

  // Index für eine Detailstufe (step = 1, 2, 4 Rasterzellen)
  const makeIndex = (step) => {
    const idx = [];
    for (let r = 0; r < seg; r += step) {
      const rn = Math.min(seg, r + step);
      for (let c = 0; c < seg; c += step) {
        const cn = Math.min(seg, c + step);
        const a = r * W + c;
        const b = rn * W + c;
        const d = rn * W + cn;
        const e2 = r * W + cn;
        idx.push(a, b, e2, b, d, e2);
      }
    }
    return idx;
  };
  const IDX = [makeIndex(1), makeIndex(2), makeIndex(4)];
  const LOD_DIST = [0, chunk * 1.25, chunk * 3.2];

  const bounds = new THREE.Box3();
  const center = new THREE.Vector3();
  const s0 = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 };
  const st = { y: 0, nx: 0, ny: 1, nz: 0 };
  const col = { r: 0, g: 0, b: 0 };

  for (let cz = 0; cz < nz; cz++) {
    for (let cx = 0; cx < nx; cx++) {
      const px0 = x0 + cx * chunk;
      const pz0 = z0 + cz * chunk;
      const n = W * W;
      const pos = new Float32Array(n * 3);
      const nrm = new Float32Array(n * 3);
      const cls = new Float32Array(n * 3);
      const uvs = new Float32Array(n * 2);
      const mask = new Float32Array(n);
      const pisteU = new Float32Array(n);
      bounds.makeEmpty();
      for (let r = 0; r < W; r++) {
        const z = pz0 + r * cell;
        for (let c = 0; c < W; c++) {
          const x = px0 + c * cell;
          sample(x, z, st);
          const i = r * W + c;
          pos[i * 3] = x;
          pos[i * 3 + 1] = st.y;
          pos[i * 3 + 2] = z;
          nrm[i * 3] = st.nx;
          nrm[i * 3 + 1] = st.ny;
          nrm[i * 3 + 2] = st.nz;
          s0.y = st.y;
          pisteInfo(x, -z, _pi);
          _pisteK = _pi.dist === Infinity ? 0 : 1 - Math.min(1, Math.max(0, (_pi.dist + 2) / 4));
          vertexColor(x, z, s0, st.ny, st.nx, st.nz, col);
          cls[i * 3] = col.r;
          cls[i * 3 + 1] = col.g;
          cls[i * 3 + 2] = col.b;
          uvs[i * 2] = x / 3;
          uvs[i * 2 + 1] = z / 3;
          // Piste: gewalzter Schnee mit Rillen entlang der Mittellinie
          mask[i] = _pi.dist === Infinity ? 0 : 1 - Math.min(1, Math.max(0, (_pi.dist + 1.5) / 3));
          pisteU[i] = _pi.dist === Infinity ? x : _pi.u;
          if (st.y < bounds.min.y) bounds.min.y = st.y;
          if (st.y > bounds.max.y) bounds.max.y = st.y;
        }
      }
      bounds.min.x = px0;
      bounds.max.x = px0 + chunk;
      bounds.min.z = pz0;
      bounds.max.z = pz0 + chunk;
      bounds.getCenter(center);

      const lod = new THREE.LOD();
      lod.position.copy(center);
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      for (let li = 0; li < 3; li++) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(cls, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setAttribute('pisteMask', new THREE.BufferAttribute(mask, 1));
        geo.setAttribute('pisteU', new THREE.BufferAttribute(pisteU, 1));
        geo.setIndex(new THREE.BufferAttribute(new Uint16Array(IDX[li]), 1));
        geo.boundingSphere = sphere.clone();
        geo.boundingBox = bounds.clone();
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.copy(center).negate();   // Vertices sind in Weltkoordinaten
        mesh.receiveShadow = true;
        mesh.name = 'terrain-chunk';
        lod.addLevel(mesh, LOD_DIST[li]);
      }
      lod.matrixAutoUpdate = true;
      group.add(lod);
    }
  }

  group.add(buildFar({ height, area, material }));
  return group;
}

// --------------------------------------------------------------------------
// Weite Ferne: Nachbarberge und die Rückseite des Berges als grobes Netz.
// Vier Streifen um die Kachel-Fläche, leicht darunter geschoben (kein Spalt,
// kein Flimmern an der Naht).
// --------------------------------------------------------------------------
function buildFar({ height, area, material }) {
  const H = (x, z) => height(x, -z);
  const { x0, x1, z0, z1, farStep, farTo } = area;
  const group = new THREE.Group();
  group.name = 'far-ranges';
  const SINK = 1.2;
  const OVER = farStep * 0.5;   // Überlappung, damit kein Spalt sichtbar ist

  const strip = (ax0, ax1, az0, az1) => {
    const nx = Math.max(1, Math.round((ax1 - ax0) / farStep));
    const nz = Math.max(1, Math.round((az1 - az0) / farStep));
    const sx = (ax1 - ax0) / nx;
    const sz = (az1 - az0) / nz;
    const W = nx + 1;
    const N = W * (nz + 1);
    const pos = new Float32Array(N * 3);
    const nrm = new Float32Array(N * 3);
    const cls = new Float32Array(N * 3);
    const uvs = new Float32Array(N * 2);
    const idx = [];
    const c = new THREE.Color();
    for (let r = 0; r <= nz; r++) {
      const z = az0 + r * sz;
      for (let k = 0; k <= nx; k++) {
        const x = ax0 + k * sx;
        const y = H(x, z) - SINK;
        const i = r * W + k;
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
        // Normale grob aus der Höhe (reicht für die Ferne)
        const e = farStep;
        const hx = (H(x + e, z) - H(x - e, z)) / (2 * e);
        const hz = (H(x, z + e) - H(x, z - e)) / (2 * e);
        const inv = 1 / Math.hypot(hx, 1, hz);
        nrm[i * 3] = -hx * inv;
        nrm[i * 3 + 1] = inv;
        nrm[i * 3 + 2] = -hz * inv;
        // hoch = heller Schnee, steil = Fels, unten dunkler (Wald)
        const up = inv;
        const rock = Math.min(1, Math.max(0, (0.62 - up) / 0.3));
        c.copy(COL_SNOW).lerp(COL_ICE, Math.min(0.55, Math.max(0, y) / 1800));
        if (rock > 0) c.lerp(COL_ROCK, rock * 0.85);
        const low = Math.min(1, Math.max(0, (40 - y) / 120));
        c.lerp(new THREE.Color(0x2f3b45), low * 0.35);
        cls[i * 3] = c.r;
        cls[i * 3 + 1] = c.g;
        cls[i * 3 + 2] = c.b;
        uvs[i * 2] = x / 3;
        uvs[i * 2 + 1] = z / 3;
      }
    }
    for (let r = 0; r < nz; r++) {
      for (let k = 0; k < nx; k++) {
        const a = r * W + k;
        const b = (r + 1) * W + k;
        const d = (r + 1) * W + k + 1;
        const e2 = r * W + k + 1;
        idx.push(a, b, e2, b, d, e2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cls, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.frustumCulled = true;
    group.add(mesh);
  };

  const R = farTo;
  // Nord (bergauf, hinter dem Gipfel) und Süd (hinter dem Dorf): volle Breite
  strip(x0 - R, x1 + R, z0 - R, z0 + OVER);
  strip(x0 - R, x1 + R, z1 - OVER, z1 + R);
  // West/Ost nur zwischen den beiden (keine Überlappung in den Ecken)
  strip(x0 - R, x0 + OVER, z0 + OVER, z1 - OVER);
  strip(x1 - OVER, x1 + R, z0 + OVER, z1 - OVER);

  group.userData.noAO = true;
  return group;
}
