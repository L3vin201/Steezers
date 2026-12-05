// ==========================================================================
// backyard-layout.js – Formen des Backyard-Parks (ohne Three.js, auch im
// Test mit node prüfbar). Plan des Besitzers: grosser Beton-Park mit riesigen
// organischen Mulden und Hügeln (Referenzbild Strandpark, eigenes Layout).
// Welt: x quer, z = −d (nach hinten negativ).
// ==========================================================================
import { polarOutline, channelOutline, withNormals, inside, distTo, resample } from './outline.js';

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Parkfläche: weiche Vereinigung von Kreisen [x, z, r] (gleich im Boden-Shader)
export const PARK_CIRCLES = [[-11, -32, 17], [13, -32, 15], [-13, -8, 14.5], [14, -9, 13], [0, -16, 13], [0, -3.5, 9.5]];
export const PARK_K = 6;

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
  const cx = 0, cz = -19;
  const pts = [];
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2;
    let lo = 0, hi = 60;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (parkSdf(cx + Math.cos(a) * m, cz + Math.sin(a) * m) < 0) lo = m; else hi = m;
    }
    pts.push({ x: cx + Math.cos(a) * lo, z: cz + Math.sin(a) * lo });
  }
  return resample(pts, 0.5);
}

// Mulden: Umriss = Oberkante (Coping); r = Radius der Rundung, depth = Tiefe
export const BOWLS = [
  { // grosses Kleeblatt hinten links
    id: 'big', r: 3.8, depth: 3.6,
    outline: polarOutline(-11, -32.5, (a) => 10.5 + 1.9 * Math.cos(3 * a + 0.5) + 0.6 * Math.cos(a - 1), 340),
  },
  { // Erdnuss hinten rechts
    id: 'peanut', r: 2.6, depth: 2.4,
    outline: polarOutline(12.5, -33, (a) => 5.8 + 1.5 * Math.cos(2 * a) + 0.4 * Math.cos(a), 220),
  },
  { // Snake Run vorne links (geschwungener Kanal)
    id: 'snake', r: 2.2, depth: 1.8,
    outline: channelOutline([[-20, -4.5], [-14, -1.8], [-8, -3], [-4, -8], [-3.5, -14.5]], 3.8),
  },
].map((b) => ({ ...b, outline: withNormals(b.outline) }));

for (const b of BOWLS) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of b.outline) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  b.box = [x0, x1, z0, z1];
}

// Hügel: [x, z, Halbachse x, Halbachse z, Höhe] – weiche Buckel (Pump-Bumps, grosser Hügel)
export const MOUNDS = [
  [14, -3.5, 3.2, 2.6, 0.7],
  [19.5, -9, 3.2, 2.6, 0.85],
  [14, -14.5, 3.2, 2.6, 0.75],
  [5.5, -21, 4.4, 3.8, 1.4],
  [18, -20.5, 2.8, 3, 0.9],
];

/** Tiefe der Mulde an (x, z) inkl. Rand pad (0 = keine Mulde) */
export function bowlDepthAt(x, z, pad = 0.6) {
  for (const b of BOWLS) {
    const [x0, x1, z0, z1] = b.box;
    if (x < x0 - pad || x > x1 + pad || z < z0 - pad || z > z1 + pad) continue;
    if (inside(x, z, b.outline) || (pad > 0 && distTo(x, z, b.outline) < pad)) return b.depth;
  }
  return 0;
}

/** Höhe der Hügel an (x, z) */
export function moundAt(x, z) {
  let h = 0;
  for (const [cx, cz, rx, rz, hh] of MOUNDS) {
    const q = Math.hypot((x - cx) / rx, (z - cz) / rz);
    if (q < 1) h = Math.max(h, hh * 0.5 * (1 + Math.cos(Math.PI * q)));
  }
  return h;
}

/** Parkboden (ohne Mulden): Hügel drin, ausserhalb 0 */
export function parkSurface(x, z) {
  return moundAt(x, z) * (1 - smoothstep(-2, 0, parkSdf(x, z)));
}
