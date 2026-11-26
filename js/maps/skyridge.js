// ==========================================================================
// Sky Ridge (Plan des Besitzers, Nov 2026) – Map 2
//
// Wie die alte Skyline, nur besser: Park oben auf einem breiten Grat über
// einem Wolkenmeer, sonniger Tag. Links und rechts fällt der Grat steil ab.
//   – oben links: Erhöhung mit Rail-Linie mit Absätzen (flach, Knick, Absatz, runter)
//   – oben rechts: Erhöhung mit Tube-Linie mit Absätzen (flach, Stufe, schräg, kurz)
//   – Mitte oben: freie Piste zwischen den Erhöhungen
//   – Absprung (ohne Hügel) über eine riesige Kugel auf einem Ständer
//   – 3 gleich grosse Kicker hintereinander mit leicht auffächernden Landungen
//   – Ziel mit Bogen, Sessellift
// Erhöhungen sind Teil des Geländes (gekantet: steile Seiten, scharfe Kanten).
// ==========================================================================
import * as THREE from 'three';
import { rail, tube, kicker } from './parts.js';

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
const RUN_IN = 64;         // freier Anlauf vor den ersten Auffahrten
const FINISH = 720;
// Kicker über die Kugel: nur der Absprung (kein Hügel/Tisch), in der Mitte der
// Erhöhungen; dahinter steht die Kugel auf einem einbeinigen Ständer über dem
// steilen Hang (= Landung). Die Kugel steht nah genug an der Lip für den
// Durchflug, bevor die Skier wieder auf Höhe der Kugel fallen.
const BALL = { lip: 48 + RUN_IN, at: 15, r: 4.5, below: 1.5 };
const END = FINISH + 60;
// Platz für längere Rampen, Landungen und Tempoaufbau zwischen den Kickern.
const JUMPS = [252, 420, 588];
const JUMP_SIZE = { height: 7, length: 18, width: 18, landing: 96, landingWiden: 1 };

// Gefälle je Abschnitt [d, m/m]
const SLOPES = [[0, START_SLOPE], [5, START_SLOPE], [22, 0.55], [BALL.lip, 0.55], [BALL.lip + 30, 0.4],
  [JUMPS[0], 0.36], [FINISH - 30, 0.36], [FINISH, 0.08]];

// Erhöhungen (Teil des Geländes): Lage u, Breite, Höhenpunkte [d, Höhe über Hang].
// Zwischen zwei Punkten linear: kurze Abschnitte = scharfe Absätze.
const DECKS = [
  // links: Rail-Linie – lange Auffahrt, oben flach, Absatz runter, flach, Ende mit Kante
  { u: -17, w: 5, pts: [[0, 0], [0.4, 0.25], [24, 2.2], [52, 2.2], [54.5, 1.0], [80, 1.0], [81.2, 0]] },
  // rechts: Tube-Linie – Auffahrt, flach, Stufe, schräg runter, flach, Ende
  { u: 17, w: 5, pts: [[2, 0], [2.4, 0.25], [27, 2.4], [44, 2.4], [44.7, 1.6], [50, 1.6], [62, 0.6], [72, 0.6], [73, 0]] },
].map(({ u, w, pts }) => ({ u, w, pts: pts.map(([d, h]) => [d + RUN_IN, h]) }));

function deckAt(k, d) {
  const P = k.pts;
  if (d <= P[0][0] || d >= P[P.length - 1][0]) return 0;
  for (let i = 1; i < P.length; i++) {
    if (d <= P[i][0]) return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * (d - P[i - 1][0]) / (P[i][0] - P[i - 1][0]);
  }
  return 0;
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
      // Erhöhungen: steile, gekantete Seiten (0.5 m breit)
      for (const k of DECKS) {
        const q = Math.abs(u - k.u) - k.w / 2;
        if (q < 0.5) {
          const P = deckAt(k, d);
          if (P > 0) h += P * (1 - smooth(0, 0.5, q));
        }
      }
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

function buildDecor({ heightAt, baseHeight, centerX, LINE, mats, rampGeometry, FEATURE_SNOW }) {
  const group = new THREE.Group();
  // Erhöhungen als scharf gekantete Schnee-Körper (das Gelände-Raster ist für
  // so scharfe Kanten zu grob; die Physik nimmt die gleiche Form aus height())
  for (const k of DECKS) {
    const d0 = k.pts[0][0], d1 = k.pts[k.pts.length - 1][0];
    const m = new THREE.Mesh(rampGeometry({
      dStart: d0, length: d1 - d0, width: k.w,
      x: (d) => centerX(d) + k.u,
      segs: Math.ceil((d1 - d0) * 4),
      profileFn: (t) => deckAt(k, d0 + t * (d1 - d0)) + 0.02,
      colorFn: () => FEATURE_SNOW,
      sideSlope: 0.12, sharp: true,
    }), mats.shaped);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  // Riesige Chrom-Kugel hinter dem Absprung auf einem einbeinigen Ständer
  // (spiegelt Himmel und Grat). Fest: wer zu kurz springt, landet auf der Kugel
  {
    const k = LINE.features.find((f) => f.id === 'k1');
    const yLip = baseHeight(BALL.lip) + k.height;
    const d = BALL.lip + BALL.at;
    const x = centerX(d);
    const yc = yLip - BALL.below - BALL.r;
    const ground = heightAt(x, d);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.r, 64, 40), new THREE.MeshStandardMaterial({
      color: 0xe8edf2, metalness: 1, roughness: 0.06, envMapIntensity: 1.2,
    }));
    ball.position.set(x, yc, -d);
    ball.castShadow = true;
    ball.receiveShadow = true;
    ball.updateMatrixWorld(true);
    group.add(ball);
    (group.userData.colliders ||= []).push(ball);
    // Ständer: ein dickes Stahlrohr mit Fussplatte, oben ein Teller unter der Kugel
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.45, metalness: 0.7 });
    const top = yc - BALL.r * 0.92;
    const len = top - ground + 0.5;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, len, 20), steel);
    pole.position.set(x, ground - 0.5 + len / 2, -d);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.4, 0.5, 24), steel);
    cup.position.set(x, top - 0.1, -d);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.3, 24), steel);
    foot.position.set(x, ground + 0.05, -d);
    for (const m of [pole, cup, foot]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  }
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
  desc: 'A snowpark on a ridge above the clouds: rail and tube lines with steps on both sides, a kicker over a giant ball, then three big jumps in a row.',
  width: HALF * 2,
  slope: 0.22,
  curve: [],
  lift: -1,
  liftGap: -6,           // Lift auf dem Grat (links), nicht am Abbruch
  finish: FINISH,
  end: END,
  terrain: ridgeTerrain,
  features: [
    // links: Rail-Linie auf der Erhöhung (Höhe = über dem Hang, padH = Erhöhung darunter)
    rail('r1', '01', 'Deck Rail', 30 + RUN_IN, 14, -17, { height: 3.0, padH: 2.2, padLift: 0 }),
    rail('r2', '02', 'Kink Rail', 47 + RUN_IN, 14, -17, { profile: [[0, 3.0], [5 / 14, 3.0], [7.5 / 14, 1.8], [1, 1.8]], padH: 1.0, padLift: 0, noStep: true }),
    rail('r3', '03', 'Down Rail', 66 + RUN_IN, 15, -17, { profile: [[0, 1.8], [12 / 15, 1.8], [1, 1.0]], padLift: 0, noStep: true }),
    // rechts: Tube-Linie auf der Erhöhung
    tube('t1', '04', 'Deck Tube', 31 + RUN_IN, 11, 17, { height: 3.1, padH: 2.4, padLift: 0 }),
    tube('t2', '05', 'Down Tube', 49 + RUN_IN, 13, 17, { profile: [[0, 2.3], [1 / 13, 2.3], [1, 1.3]], padH: 0.6, padLift: 0, noStep: true }),
    tube('t3', '06', 'Ledge Tube', 65 + RUN_IN, 6.5, 17, { height: 1.3, padH: 0.6, padLift: 0, noStep: true }),
    // in der Mitte der Erhöhungen: Absprung (ohne Hügel) über die riesige Kugel auf dem Ständer
    kicker('k1', '07', 'Ball Kicker', 'MEGA', BALL.lip, 0, {
      height: 6.6, length: 17, width: 18, noHill: true, rampOnly: true, approachSlope: 0.48,
    }),
    // Jumpline: 3 gleich grosse Kicker in der Mitte (Absprung, Tisch, Landung)
    ...JUMPS.map((lip, i) => kicker('j' + (i + 1), String(8 + i).padStart(2, '0'), 'Jump ' + (i + 1), 'MEGA', lip, 0, JUMP_SIZE)),
  ],
};
