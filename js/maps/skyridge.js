// ==========================================================================
// Sky Ridge (Plan des Besitzers, Nov 2026) – Map 2
//
// Wie die alte Skyline, nur besser: Park oben auf einem breiten Grat über
// einem Wolkenmeer, sonniger Tag. Links und rechts fällt der Grat steil ab.
//   – zwei Rail-Reihen mit je einer linken, mittleren und rechten Spur
//   – breite Schnee-Einläufe und Ausläufe zwischen den Reihen
//   – ansteigende Jumpline mit drei unterschiedlichen Kickern
//   – Ziel mit Bogen, Sessellift
// Die Einläufe sind Teil des Geländes.
// ==========================================================================
import * as THREE from 'three';
import { A_FRAME, box, KINK_DOWN, rail, tube, kicker } from './parts.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function valueNoise(seed) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = r() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y) => val[perm[(perm[x & 255] + y) & 255]];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// ---- Plan ------------------------------------------------------------------
const HALF = 40;           // Grat: ±40 m flach und präpariert, danach fällt er ab
const START_SLOPE = 0.075; // fast flacher Start, fällt genug zum Anrollen
const FIRST_ROW = 90;
const SECOND_ROW = 145;
const FINISH = 720;
const END = FINISH + 60;
const PAD_HEIGHT = 0.9;
const PAD_APPROACH = 26;
const PAD_RUNOUT = 13;

// Höhen der Obstacles über dem jeweiligen Schnee-Deck.
const JIBS = [
  rail('r1', '01', 'Flat Rail', FIRST_ROW, 13, -14, { height: 0.46 }),
  box('b1', '02', 'Wide Box', FIRST_ROW, 11, 0, { height: 0.28, width: 1.55 }),
  tube('t1', '03', 'Flat Tube', FIRST_ROW, 13, 14, { height: 0.49, radius: 0.25 }),
  rail('r2', '04', 'Kink Rail', SECOND_ROW, 17, -14, {
    height: 0.59,
    profile: KINK_DOWN.map(([t, h]) => [t, 0.25 + h * 0.34]),
  }),
  box('b2', '05', 'Down Box', SECOND_ROW, 16, 0, { height: 0.5, drop: 0.22, width: 1.25 }),
  tube('t2', '06', 'A-Frame Tube', SECOND_ROW, 16, 14, {
    height: 0.42, radius: 0.26,
    profile: A_FRAME.map(([t, h]) => [t, 0.24 + h * 0.36]),
  }),
].map((f) => ({
  ...f,
  onDeck: true,
  padH: PAD_HEIGHT,
  padLift: 0,
  height: f.height + PAD_HEIGHT,
  ...(f.profile && { profile: f.profile.map(([t, h]) => [t, h + PAD_HEIGHT]) }),
}));

const JUMPS = [
  kicker('j1', '07', 'Flow Jump', 'XXL', 252, 0, { landingWiden: 1 }),
  kicker('j2', '08', 'Ridge Jump', 'MEGA', 420, 0, { height: 7, length: 18, width: 18, landing: 96, landingWiden: 1 }),
  kicker('j3', '09', 'Summit Jump', 'MEGA', 588, 0, { height: 8, length: 21, width: 20, landing: 110, landingWiden: 1 }),
];

// Gefälle je Abschnitt [d, m/m]
const SLOPES = [[0, START_SLOPE], [5, START_SLOPE], [22, 0.42], [62, 0.39],
  [SECOND_ROW + 32, 0.26], [JUMPS[0].lip, 0.36], [FINISH - 30, 0.36], [FINISH, 0.08]];

function padHeight(f, u, d) {
  const end = f.start + f.length;
  if (d <= f.start - PAD_APPROACH || d >= end + PAD_RUNOUT) return 0;
  const rise = smooth(f.start - PAD_APPROACH, f.start - 2, d);
  const fall = 1 - smooth(end, end + PAD_RUNOUT, d);
  const half = 5 - 1.1 * rise;
  const flank = 1 - smooth(half - 1.9, half, Math.abs(u - f.x));
  return PAD_HEIGHT * rise * fall * flank;
}

// ---- Gelände ---------------------------------------------------------------
function ridgeTerrain() {
  const n1 = valueNoise(301), n2 = valueNoise(302);
  const halfAt = (d) => HALF + 26 * smooth(FINISH - 10, FINISH + 40, d) + 6 * (1 - smooth(-30, 10, d));
  const T = {
    rockFaces: true,
    startSlope: START_SLOPE,
    slope(d) {
      if (d <= SLOPES[0][0]) return SLOPES[0][1];
      for (let i = 1; i < SLOPES.length; i++) {
        if (d <= SLOPES[i][0]) return SLOPES[i - 1][1] + (SLOPES[i][1] - SLOPES[i - 1][1]) * smooth(SLOPES[i - 1][0], SLOPES[i][0], d);
      }
      return SLOPES[SLOPES.length - 1][1];
    },
    height(u, d) {
      let h = 0;
      for (const f of JIBS) h += padHeight(f, u, d);
      // Grat: flach, dann kleine Wechte und steiler Abbruch ins Wolkenmeer
      const e = Math.abs(u) - halfAt(d);
      if (e > -6) {
        h += 0.5 * smooth(-6, -1, e) * (1 - smooth(-0.5, 2, e));       // Wechte am Rand
        if (e > 0) {
          const fall = e < 4 ? 0.2 * e * e : 3.2 + 1.25 * (e - 4);
          const rough = smooth(2, 30, e) * (n1(u / 14, d / 18) * 4 + n2(u / 5, d / 6) * 1.2);
          h -= Math.min(260, fall) - rough;
        }
      }
      return h;
    },
    decor: (ctx) => buildDecor(ctx),
  };
  return T;
}

// ---- Wolkenmeer ------------------------------------------------------------
function cloudTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(77);
  const img = g.createImageData(size, size);
  const fields = [8, 16, 32, 64].map((cells) => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    return { cells, grid };
  });
  const sample = ({ cells, grid }, x, y) => {
    const fx = (x / size) * cells, fy = (y / size) * cells;
    const x0 = Math.floor(fx) % cells, y0 = Math.floor(fy) % cells;
    const x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
    let tx = fx - Math.floor(fx), ty = fy - Math.floor(fy);
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = grid[y0 * cells + x0] + (grid[y0 * cells + x1] - grid[y0 * cells + x0]) * tx;
    const b = grid[y1 * cells + x0] + (grid[y1 * cells + x1] - grid[y1 * cells + x0]) * tx;
    return a + (b - a) * ty;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = sample(fields[0], x, y) * 0.5 + sample(fields[1], x, y) * 0.25 + sample(fields[2], x, y) * 0.15 + sample(fields[3], x, y) * 0.1;
      const a = smooth(0.32, 0.62, v);
      const i = (y * size + x) * 4;
      const shade = 225 + 30 * smooth(0.4, 0.8, v);
      img.data[i] = shade; img.data[i + 1] = shade; img.data[i + 2] = Math.min(255, shade + 6);
      img.data[i + 3] = 255 * (0.55 + 0.45 * a);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(14, 14);
  return tex;
}

function buildDecor({ heightAt, centerX, mats }) {
  const group = new THREE.Group();
  // Dünne blaue Linien im Schnee zeigen jede Auffahrt schon von weitem.
  const positions = [], colors = [];
  const dye = new THREE.Color(0x377cae);
  for (const f of JIBS) {
    for (const side of [-1, 1]) {
      const point = (i, edge) => {
        const d = f.start - 24 + i;
        const x = centerX(d) + f.x + side * (2.5 - i * 0.045) + edge * 0.11;
        return [x, heightAt(x, d) + 0.025, -d];
      };
      for (let i = 0; i < 18; i++) {
        const a = point(i, -1), b = point(i, 1);
        const c = point(i + 1, 1), d = point(i + 1, -1);
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        for (let j = 0; j < 6; j++) colors.push(dye.r, dye.g, dye.b);
      }
    }
  }
  const guides = new THREE.BufferGeometry();
  guides.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  guides.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  guides.computeVertexNormals();
  const guideMesh = new THREE.Mesh(guides, mats.dye);
  guideMesh.receiveShadow = true;
  group.add(guideMesh);

  // Wolkenmeer unter dem Grat (flach, weit)
  const y = heightAt(centerX(FINISH), FINISH) - 70;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshBasicMaterial({
    map: cloudTexture(), transparent: true, depthWrite: false, fog: true,
  }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, y, -FINISH / 2);
  sea.renderOrder = -1;
  group.add(sea);
  return group;
}

// ---- Map -------------------------------------------------------------------
export const skyridge = {
  id: 'skyridge',
  noStretch: true,
  num: '02',
  name: 'Sky Ridge',
  mood: 'day',
  style: 'Park',
  level: 'Medium',
  alt: 3100,
  desc: 'Two rows of rails, boxes and tubes above the clouds, followed by three progressively bigger jumps.',
  width: HALF * 2,
  slope: 0.22,
  curve: [],
  lift: -1,
  liftGap: -6,           // Lift auf dem Grat (links), nicht am Abbruch
  finish: FINISH,
  end: END,
  terrain: ridgeTerrain,
  features: [...JIBS, ...JUMPS],
};
