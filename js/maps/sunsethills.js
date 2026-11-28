// ==========================================================================
// Sunset Hills (Plan des Besitzers, Nov 2026) – erste Release-Map, Big Air
//
// Drei grosse, runde Schneehügel hintereinander (Zeichnung des Besitzers). Der
// Absprung ist in die Flanke gebaut: man fährt den Hügel hinauf, springt im
// Hang ab, fliegt über die Kuppe und landet hinten den Hügel hinunter. Die ersten zwei gleich gross, der
// letzte riesig (Finale). Links und rechts Contest-Banden, Sonnenuntergang.
//
// Gelände: normales Pistenband mit Gefälle je Abschnitt (slopeAt). Die
// Absprünge sind kicker(… { rampOnly, noHill }): sie stehen ohne eigenen
// Hügel auf dem Schnee; Anlauf (leicht bergauf = Hügel-Flanke) und Landung
// (steil hinunter = Rückseite des Hügels) macht park.js aus den Kicker-Werten.
// ==========================================================================
import * as THREE from 'three';
import { kicker } from './parts.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Höhenprofil nach der Zeichnung des Besitzers [d, Höhe]: Start flach, steil
// ins runde Tal, den Hügel hinauf – der Absprung ist in die Flanke gebaut –,
// über die runde Kuppe fliegen, hinten den Hügel hinunter landen. Dreimal,
// der letzte Hügel am grössten. Zwischenwerte weich (monotone kubische Kurve).
const PROFILE = [
  // Start, Anlauf ins erste Tal (~80 m Fall; kürzer – der erste Sprung war zu weit)
  [0, 0], [20, 0], [60, -22], [120, -68], [150, -78], [170, -80],
  // Hügel 1: Flanke mit Absprung, Kuppe, lange steile Rückseite (Landung)
  [193, -76], [213, -68], [237, -62], [275, -74], [355, -132], [395, -148],
  // Hügel 2 – jede Kuppe liegt tiefer als die vorherige
  [417, -144], [440, -134], [463, -128], [500, -140], [585, -204], [625, -220],
  // Hügel 3 (riesig)
  [649, -216], [675, -204], [703, -196], [745, -210], [855, -294], [900, -310], [955, -316], [1355, -342],
];
// Steigungen an den Stützpunkten (Fritsch-Carlson: keine Überschwinger, Kuppen und Täler rund)
const SLOPE_K = (() => {
  const n = PROFILE.length, m = [], dk = [];
  for (let i = 0; i < n - 1; i++) dk.push((PROFILE[i + 1][1] - PROFILE[i][1]) / (PROFILE[i + 1][0] - PROFILE[i][0]));
  m[0] = dk[0]; m[n - 1] = dk[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = dk[i - 1] * dk[i] <= 0 ? 0 : (dk[i - 1] + dk[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (dk[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / dk[i], b = m[i + 1] / dk[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * dk[i]; m[i + 1] = t * b * dk[i]; }
  }
  return m;
})();
/** Steigung des Profils bei d (Höhe pro Meter, + = bergauf) */
function profileSlope(d) {
  const P = PROFILE;
  if (d <= P[0][0]) return 0;
  if (d >= P[P.length - 1][0]) return SLOPE_K[P.length - 1];
  let i = 0;
  while (d > P[i + 1][0]) i++;
  const h = P[i + 1][0] - P[i][0], t = (d - P[i][0]) / h;
  const y0 = P[i][1], y1 = P[i + 1][1], m0 = SLOPE_K[i] * h, m1 = SLOPE_K[i + 1] * h;
  // Ableitung der kubischen Hermite-Kurve nach t, geteilt durch h
  const dt = (6 * t * t - 6 * t) * y0 + (3 * t * t - 4 * t + 1) * m0 + (-6 * t * t + 6 * t) * y1 + (3 * t * t - 2 * t) * m1;
  return dt / h;
}
// park.js will das Gefälle (Abfall pro Meter, + = bergab)
const slopeAt = (d) => -profileSlope(d);

// Absprünge im Hang (Lippe bei d): stehen auf der Flanke, eigener Absprung ohne
// Hügel/Tisch, das Gelände der Map bleibt (keepTerrain). speed hoch: kein Speed-Check.
const JUMP = { rampOnly: true, noHill: true, keepTerrain: true, speed: 40 };
// landing: bis kurz vor das flache Tal – wer weiter fliegen würde, holt die
// Luftbremse in die Landung (man landet immer im Hang, nie im Flachen)
const BIG = { ...JUMP, height: 3.4, length: 12, width: 16, landing: 120 };
const HUGE = { ...JUMP, height: 4.6, length: 16, width: 20, landing: 155 };
const LIPS = [220, 447, 683];

// ---- Contest-Banden links und rechts --------------------------------------
const HALF = 22;
function bannerTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#16181d'; g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#ff7a3c'; g.fillRect(0, 54, 512, 10);
  g.fillStyle = '#f7f8fa';
  g.font = 'italic 900 40px Inter, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('STEEZERS', 24, 28);
  g.fillStyle = '#ff7a3c';
  g.fillText('BIG AIR', 300, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildDecor(ctx) {
  const { heightAt, centerX, LINE } = ctx;
  const group = new THREE.Group();
  const SEG = 3;        // m je Bande
  const H = 1.0;        // Höhe
  const from = 8, to = LINE.finish + 20;
  const n = Math.ceil((to - from) / SEG);
  const pos = [], uv = [], idx = [];
  const back = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const d0 = from + i * SEG, d1 = d0 + SEG - 0.15;
      const x0 = centerX(d0) + side * HALF, x1 = centerX(d1) + side * HALF;
      const y0 = heightAt(x0, d0), y1 = heightAt(x1, d1);
      const b = pos.length / 3;
      // Vorderseite (zur Piste)
      pos.push(x0, y0, -d0, x1, y1, -d1, x1, y1 + H, -d1, x0, y0 + H, -d0);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      if (side < 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      back.push([x0, y0, d0, x1, y1, d1, side]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.6, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  // Pfosten zwischen den Banden
  const postGeo = new THREE.BoxGeometry(0.08, H + 0.15, 0.08);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5 }), back.length);
  const m = new THREE.Matrix4();
  back.forEach(([x0, y0, d0], i) => { m.makeTranslation(x0, y0 + (H + 0.15) / 2, -d0); posts.setMatrixAt(i, m); });
  posts.castShadow = true;
  group.add(posts);
  group.add(buildXmasTrees(ctx));
  // Absprünge gut sichtbar: blaue Farblinie über die Lippe, orange Fähnchen an den Ecken
  const lipMat = new THREE.MeshBasicMaterial({ color: 0x2f86e0 });
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xff7a3c, emissive: 0xff5a1c, emissiveIntensity: 0.6, roughness: 0.5 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5 });
  for (const f of LINE.features) {
    if (!f.keepTerrain) continue;
    const dl = f.lip - 0.25;
    const cx = centerX(dl) + (f.x || 0);
    const y = heightAt(cx, dl);
    const line = new THREE.Mesh(new THREE.BoxGeometry(f.width, 0.03, 0.35), lipMat);
    line.position.set(cx, y + 0.01, -dl);
    group.add(line);
    for (const side of [-1, 1]) {
      const px = cx + side * (f.width / 2 + 0.4);
      const py = heightAt(px, dl);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), poleMat);
      pole.position.set(px, py + 0.9, -dl);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.7), flagMat);
      flag.position.set(px, py + 1.55, -dl + 0.35);
      group.add(pole, flag);
    }
  }
  return group;
}

// ---- Weihnachtsbäume neben der Strecke (Wunsch des Besitzers, Weihnachtszeit) ----
// Tannen aus drei Kegeln, mit leuchtenden Kugeln (rot, gold, blau, weiss) und
// einem Stern oben. Alles als InstancedMesh (wenige Draw Calls).
function buildXmasTrees(ctx) {
  const { heightAt, centerX, LINE } = ctx;
  const g = new THREE.Group();
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const spots = [];
  for (let d = -10; d < LINE.finish + 60; d += 11) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.25) continue;
      const u = side * (HALF + 4 + rnd() * 22);
      const x = centerX(d) + u;
      const sc = 0.75 + rnd() * 0.9;
      spots.push({ x, y: heightAt(x, d), z: -d - rnd() * 6, sc, rot: rnd() * Math.PI * 2 });
    }
  }
  // Tanne: drei Kegel übereinander, Stamm
  const parts = [];
  const cone = (r, h, y) => { const c = new THREE.ConeGeometry(r, h, 9); c.translate(0, y, 0); return c; };
  const tree = [cone(2.2, 3.4, 2.4), cone(1.7, 2.9, 4.1), cone(1.1, 2.4, 5.6)];
  const trunk = new THREE.CylinderGeometry(0.22, 0.28, 1.2, 6); trunk.translate(0, 0.6, 0);
  const n = spots.length;
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x1d4a34, roughness: 0.9 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.9 });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (const geo of tree) parts.push(new THREE.InstancedMesh(geo, leafMat, n));
  parts.push(new THREE.InstancedMesh(trunk, trunkMat, n));
  // Kugeln (leuchtend) und Stern
  const BALLS = 14;
  const ballGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const balls = new THREE.InstancedMesh(ballGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n * BALLS);
  const COLS = [0xff3b3b, 0xffc83d, 0x3da2ff, 0xffffff, 0xff7ad9];
  const col = new THREE.Color();
  const star = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0xffd65a }), n);
  spots.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
    one.setScalar(t.sc);
    m.compose(pos.set(t.x, t.y - 0.2, t.z), q, one);
    for (const p of parts) p.setMatrixAt(i, m);
    // Stern oben
    m.compose(pos.set(t.x, t.y - 0.2 + 7.0 * t.sc, t.z), q, one);
    star.setMatrixAt(i, m);
    // Kugeln: spiralförmig über die Kegel verteilt (auf der Oberfläche)
    for (let k = 0; k < BALLS; k++) {
      const f = (k + 0.5) / BALLS;
      const yy = 1.0 + f * 5.2;
      const r = (2.2 - f * 1.75) * 0.92;
      const a = k * 2.4 + t.rot;
      m.compose(pos.set(t.x + Math.cos(a) * r * t.sc, t.y - 0.2 + yy * t.sc, t.z + Math.sin(a) * r * t.sc), q, one);
      balls.setMatrixAt(i * BALLS + k, m);
      balls.setColorAt(i * BALLS + k, col.setHex(COLS[(k + i) % COLS.length]));
    }
  });
  for (const p of parts) { p.castShadow = true; p.receiveShadow = true; g.add(p); }
  g.add(balls, star);
  return g;
}

// Nacht mit Polarlichtern (Wunsch des Besitzers): dunkelblauer Himmel, grüne
// Vorhänge (Himmel-Shader, sky.aurora), Mond, Flutlicht auf der Strecke
export const aurora = {
  label: 'Aurora',
  sky: { top: 0x020611, mid: 0x0a1a3c, horizon: 0x18305a, bottom: 0x0b1426, glow: 0xdde6ff, stars: 2, moon: 1, clouds: 0, aurora: 1 },
  sun: { dir: [-20, 30, -80], color: 0xbcd8ff, intensity: 0.5 },
  hemi: { sky: 0x4070a8, ground: 0x1a2a3a, intensity: 1.35 },
  fog: { color: 0x0f1d36, near: 140, far: 760 },
  exposure: 1.5,
  lamps: true,
  ui: { a: '#3BE08A', b: '#0E1636', c: '#D8FFE9', ink: '#05081A' },
};

export const sunsethills = {
  id: 'sunsethills',
  noStretch: true,
  num: '01',
  name: 'Aurora Hills',
  mood: 'aurora',
  style: 'Big air',
  level: 'Medium',
  alt: 2100,
  desc: 'Three massive snow hills under the northern lights. Hit the takeoff in the slope, fly over the crest and land deep down the back. Two big ones, then the biggest jump in Steezers.',
  width: HALF * 2,
  slope: 0.42,
  slopeAt,
  decor: buildDecor,
  curve: [],
  sides: 'open',
  treeDensity: 0.3,
  lift: -1,
  finish: 945,
  end: 995,
  dragK: 0.45,          // wenig Luftwiderstand: richtig schnell, weit fliegen (Wunsch des Besitzers)
  features: [
    kicker('h1', '01', 'Hill 1', 'L', LIPS[0], 0, BIG),
    kicker('h2', '02', 'Hill 2', 'L', LIPS[1], 0, BIG),
    kicker('h3', '03', 'The Big One', 'L', LIPS[2], 0, HUGE),
  ],
};
