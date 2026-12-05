// ==========================================================================
// backyard-layout.js – Formen des Backyard-Parks (ohne Three.js, auch im
// Test mit node prüfbar). Plan des Besitzers: grosser Beton-Park mit riesigen
// organischen Mulden und Hügeln (Referenzbild Strandpark, eigenes Layout).
// Welt: x quer, z = −d (nach hinten negativ).
// ==========================================================================
import { polarOutline, withNormals, inside, distTo, resample } from './outline.js';

// Parkfläche: weiche Vereinigung von Kreisen [x, z, r] (gleich im Boden-Shader)
export const PARK_CIRCLES = [[0, -28, 34.5], [-12, 0, 13], [12, 0, 13], [0, -1, 14]];
export const PARK_K = 8;

/** Abstand zum Parkrand (< 0 = drin) */
export function parkSdf(x, z) {
  let d = Infinity;
  for (const [cx, cz, r] of PARK_CIRCLES) {
    const e = Math.hypot(x - cx, z - cz) - r;
    if (d === Infinity) { d = e; continue; }
    const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (e - d)) / PARK_K));
    d = e * (1 - h) + d * h - PARK_K * h * (1 - h);
  }
  return d;
}

/** Parkrand als Linie (für Geländer, Lampen) */
export function parkOutline() {
  const cx = 0, cz = -24;
  const pts = [];
  for (let i = 0; i < 480; i++) {
    const a = (i / 480) * Math.PI * 2;
    let lo = 0, hi = 80;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (parkSdf(cx + Math.cos(a) * m, cz + Math.sin(a) * m) < 0) lo = m; else hi = m;
    }
    pts.push({ x: cx + Math.cos(a) * lo, z: cz + Math.sin(a) * lo });
  }
  return resample(pts, 0.5);
}

// Die grosse Mulde: ein zusammenhängendes Becken (Umriss = Coping), Boden 3 m tief
export const BOWLS = [
  {
    id: 'basin', r: 3.4, depth: 3.0,
    outline: polarOutline(0, -29, (a) => 26.5 + 3.2 * Math.cos(3 * a + 0.6) + 1.6 * Math.cos(5 * a + 2.1) + 1.2 * Math.cos(2 * a - 0.5), 720),
  },
].map((b) => ({ ...b, outline: withNormals(b.outline) }));

for (const b of BOWLS) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of b.outline) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  b.box = [x0, x1, z0, z1];
}

// Formen im Becken (Höhe über dem Boden): flache Oberseite, steile Flanken mit runden Übergängen.
// Profil: flache Oberseite bis top, dann steile Flanke mit runden Übergängen
// (Wunsch des Besitzers: Erhöhungen klar gekantet, keine Dünen)
const prof = (q, top = 0.45) => {
  if (q >= 1) return 0;
  if (q <= top) return 1;
  const t = (1 - q) / (1 - top);
  return t * t * (3 - 2 * t);
};
function segDist(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}
export const SHAPES = [
  // geschwungener Rücken quer durchs Becken (Spine)
  { kind: 'ridge', pts: [[-12, -23], [-7, -26], [-1, -26.5], [5, -24.5], [11, -28]], w: 3.4, h: 1.9 },
  // Vulkan: Ringwall mit Mulde in der Mitte
  { kind: 'ring', x: -11, z: -40, R: 3.4, w: 2.4, h: 1.7 },
  // Tisch: flache Plattform mit runden Kanten
  { kind: 'table', x: 9, z: -37, ax: 2.8, az: 2, h: 1.3, edge: 2.2 },
  // Buckel verschiedener Grösse
  { kind: 'hump', x: -11, z: -12, rx: 3, rz: 2.8, h: 1.0 },
  { kind: 'hump', x: 1, z: -12, rx: 3.8, rz: 3.2, h: 1.3 },
  { kind: 'hump', x: 11, z: -16, rx: 3, rz: 3.2, h: 1.5 },
  { kind: 'hump', x: 0, z: -38, rx: 3, rz: 3, h: 1.0 },
  { kind: 'hump', x: -1, z: -44.5, rx: 4, rz: 2.6, h: 1.2 },
  { kind: 'hump', x: -17, z: -31, rx: 2.6, rz: 3.4, h: 0.9 },
  { kind: 'hump', x: 21, z: -30, rx: 2.6, rz: 3.6, h: 1.1 },
];

/** Höhe der Formen über dem Beckenboden */
export function moundAt(x, z) {
  let h = 0;
  for (const s of SHAPES) {
    let v = 0;
    if (s.kind === 'hump') v = s.h * prof(Math.hypot((x - s.x) / s.rx, (z - s.z) / s.rz));
    else if (s.kind === 'ridge') {
      const d = segDist(x, z, s.pts);
      if (d < s.w) v = s.h * prof(d / s.w, 0.3);
    } else if (s.kind === 'ring') {
      const d = Math.abs(Math.hypot(x - s.x, z - s.z) - s.R);
      if (d < s.w) v = s.h * prof(d / s.w, 0.25);
      if (Math.hypot(x - s.x, z - s.z) < s.R) v = Math.max(v, s.h * 0.35);   // Mulde innen nicht bis zum Boden
    } else if (s.kind === 'table') {
      const qx = Math.max(0, Math.abs(x - s.x) - s.ax), qz = Math.max(0, Math.abs(z - s.z) - s.az);
      v = s.h * prof(Math.hypot(qx, qz) / s.edge, 0);
    }
    if (v > h) h = v;
  }
  return h;
}

/** Tiefe der Mulde an (x, z) inkl. Rand pad (0 = keine Mulde) */
export function bowlDepthAt(x, z, pad = 0.6) {
  for (const b of BOWLS) {
    const [x0, x1, z0, z1] = b.box;
    if (x < x0 - pad || x > x1 + pad || z < z0 - pad || z > z1 + pad) continue;
    if (inside(x, z, b.outline) || (pad > 0 && distTo(x, z, b.outline) < pad)) return b.depth;
  }
  return 0;
}

/** Gelände im Park: im Becken Boden + Formen, sonst flach */
export function parkHeight(x, z) {
  const depth = bowlDepthAt(x, z, 0.6);
  return depth ? -depth + moundAt(x, z) : 0;
}
