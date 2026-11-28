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
  // hoher Start, langer steiler Anlauf (Wunsch des Besitzers: richtig schnell)
  [0, 0], [25, 0], [70, -20], [140, -70], [190, -95], [215, -100],
  // Hügel 1: kurze Flanke mit Absprung, Kuppe, lange steile Rückseite (Landung)
  [240, -97], [260, -92], [280, -88], [320, -100], [410, -150], [450, -162],
  // Hügel 2 – jede Kuppe liegt tiefer als die vorherige
  [470, -159], [490, -154], [510, -150], [550, -162], [640, -212], [680, -224],
  // Hügel 3 (riesig)
  [702, -221], [725, -214], [750, -208], [795, -224], [910, -296], [950, -306], [1000, -310], [1400, -334],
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
const BIG = { ...JUMP, height: 2.4, length: 11, width: 16, landing: 172 };
const HUGE = { ...JUMP, height: 3.4, length: 15, width: 20, landing: 207 };
const LIPS = [260, 490, 725];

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
  return group;
}

export const sunsethills = {
  id: 'sunsethills',
  noStretch: true,
  num: '01',
  name: 'Sunset Hills',
  mood: 'sunset',
  style: 'Big air',
  level: 'Medium',
  alt: 2100,
  desc: 'Three massive snow hills at sunset, each with just a takeoff on top. Two big ones to warm up, then the biggest jump in Steezers.',
  width: HALF * 2,
  slope: 0.42,
  slopeAt,
  decor: buildDecor,
  curve: [],
  sides: 'open',
  treeDensity: 0.3,
  lift: -1,
  finish: 990,
  end: 1040,
  dragK: 0.45,          // wenig Luftwiderstand: richtig schnell, weit fliegen (Wunsch des Besitzers)
  features: [
    kicker('h1', '01', 'Hill 1', 'L', LIPS[0], 0, BIG),
    kicker('h2', '02', 'Hill 2', 'L', LIPS[1], 0, BIG),
    kicker('h3', '03', 'The Big One', 'L', LIPS[2], 0, HUGE),
  ],
};
