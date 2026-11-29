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
  [649, -217], [675, -211], [703, -206], [745, -220], [855, -304], [900, -320], [955, -326], [1355, -352],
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
// Hügel 2: kürzere Landezone – landet weiter oben im Hang (sonst kaum Schwung für den letzten)
const BIG2 = { ...BIG, landing: 58 };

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
  // Leistung: alle Linien / Stangen / Fähnchen je in EINEM Mesh (statt 5 Meshes pro Absprung)
  const lines = [], poles = [], flags = [];
  for (const f of LINE.features) {
    if (!f.keepTerrain) continue;
    const dl = f.lip - 0.25;
    const cx = centerX(dl) + (f.x || 0);
    const y = heightAt(cx, dl);
    lines.push(new THREE.BoxGeometry(f.width, 0.03, 0.35).translate(cx, y + 0.01, -dl));
    for (const side of [-1, 1]) {
      const px = cx + side * (f.width / 2 + 0.4);
      const py = heightAt(px, dl);
      poles.push(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6).translate(px, py + 0.9, -dl));
      flags.push(new THREE.BoxGeometry(0.03, 0.45, 0.7).translate(px, py + 1.55, -dl + 0.35));
    }
  }
  const { mergeGeometries } = ctx;
  for (const [list, mat] of [[lines, lipMat], [poles, poleMat], [flags, flagMat]]) {
    if (list.length) group.add(new THREE.Mesh(mergeGeometries(list), mat));
  }
  return group;
}

// Instanzen in Abschnitte von CHUNK m teilen: ein InstancedMesh pro Abschnitt
// fällt als Ganzes aus dem Bild (Kamera und Schatten) – sonst werden alle
// Bäume und Lämpchen der ganzen Strecke jedes Bild gezeichnet (Leistung).
const CHUNK = 200;   // m: grösser = weniger Draw-Calls, kleiner = mehr fällt aus dem Bild (200 = Mitte)
function chunkedInstances(group, geo, mat, items, opts = {}) {
  const bins = new Map();
  for (const it of items) {
    const k = Math.floor(it.d / CHUNK);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(it);
  }
  for (const list of bins.values()) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      inst.setMatrixAt(i, it.m);
      if (it.c != null) inst.setColorAt(i, _col.setHex(it.c));
    });
    if (opts.depth) inst.customDepthMaterial = opts.depth;
    inst.castShadow = !!opts.cast;
    inst.receiveShadow = !!opts.receive;
    inst.computeBoundingSphere();
    group.add(inst);
  }
}
const _col = new THREE.Color();

// ---- Weihnachtsbäume neben der Strecke (Wunsch des Besitzers, Weihnachtszeit) ----
// Echte Nadelbäume (Baum-Modelle des Spiels, teils verschneit). Vorne an den
// Banden geschmückt: warme Lichterketten (viele kleine Lämpchen), wenige rote
// und goldene Kugeln, ein Stern oben. Weiter hinten ein natürlicher Wald.
function buildXmasTrees(ctx) {
  const { heightAt, centerX, LINE, treeGeometry, treeMaterials, TREE_VARIANTS } = ctx;
  const g = new THREE.Group();
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const geos = TREE_VARIANTS.map((v) => treeGeometry(v));
  const tops = TREE_VARIANTS.map((v) => 0.9 + (v.tiers - 1) * v.step);
  const lists = TREE_VARIANTS.map(() => []);
  const deco = [];   // geschmückte Bäume: { x, y, z, s, v, rot }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  for (let d = -20; d < LINE.finish + 80; d += 6) {
    for (const side of [-1, 1]) {
      // vorne (nah an den Banden): geschmückt, mit Lücken
      if (rnd() < 0.45) {
        const u = side * (HALF + 3.5 + rnd() * 6);
        const x = centerX(d) + u, z = -d - rnd() * 4;
        deco.push({ d, x, z, y: heightAt(x, -z), s: 0.85 + rnd() * 0.45, v: rnd() < 0.5 ? 2 : rnd() < 0.5 ? 0 : 1, rot: rnd() * 6.28 });
      }
      // hinten: natürlicher Wald, dichter
      for (let k = 0; k < 2; k++) {
        if (rnd() < 0.3) continue;
        const u = side * (HALF + 12 + rnd() * 38);
        const x = centerX(d) + u, z = -d - rnd() * 6;
        const s0 = 0.9 + rnd() * 0.8;
        q.setFromAxisAngle(UP, rnd() * 6.28);
        sc.set(s0, s0 * (0.9 + rnd() * 0.3), s0);
        const v = rnd() < 0.45 ? 2 : rnd() < 0.5 ? 0 : 1;
        lists[v].push({ d, m: m.compose(pos.set(x, heightAt(x, -z) - 0.3, z), q, sc).clone() });
      }
    }
  }
  for (const t of deco) {
    q.setFromAxisAngle(UP, t.rot);
    sc.setScalar(t.s);
    lists[t.v].push({ d: t.d, m: m.compose(pos.set(t.x, t.y - 0.3, t.z), q, sc).clone() });
  }
  const mats = treeMaterials();
  lists.forEach((list, v) => {
    if (!list.length) return;
    const tm = mats[TREE_VARIANTS[v].snow];
    chunkedInstances(g, geos[v], tm.mat, list, { depth: tm.depth, cast: true, receive: true });
  });
  // Schmuck: Lichterkette (warme kleine Lämpchen in Spiralen), Kugeln, Stern
  const LIGHTS = 46, BALLS = 9;
  // wenige Dreiecke pro Lämpchen/Kugel (Tausende Stück): Achtflächner bzw. grobe Kugel
  const bulbItems = [], ballItems = [], starItems = [];
  const BALL_COLS = [0xb3121f, 0xc9a33a, 0xb3121f, 0xe8e2d0];
  deco.forEach((t, i) => {
    const top = tops[t.v] * t.s, rad = TREE_VARIANTS[t.v].rad * t.s;
    const base = t.y - 0.3;
    q.setFromAxisAngle(UP, t.rot);
    for (let k = 0; k < LIGHTS; k++) {
      const f = (k + 0.5) / LIGHTS;
      const h = 1.1 * t.s + f * (top - 1.6 * t.s);
      const r = rad * (1 - h / top) * 0.95 + 0.05;
      const a = f * Math.PI * 2 * 4.5 + t.rot;   // 4½ Windungen
      m.compose(pos.set(t.x + Math.cos(a) * r, base + h, t.z + Math.sin(a) * r), q, sc.setScalar(1));
      bulbItems.push({ d: t.d, m: m.clone(), c: (k + i) % 7 === 0 ? 0xffb070 : 0xfff0c8 });
    }
    for (let k = 0; k < BALLS; k++) {
      const f = (k + 0.3 + rnd() * 0.4) / BALLS;
      const h = 1.2 * t.s + f * (top - 1.9 * t.s);
      const r = rad * (1 - h / top) * 0.9 + 0.06;
      const a = rnd() * 6.28;
      m.compose(pos.set(t.x + Math.cos(a) * r, base + h, t.z + Math.sin(a) * r), q, sc.setScalar(1));
      ballItems.push({ d: t.d, m: m.clone(), c: BALL_COLS[(k + i) % BALL_COLS.length] });
    }
    m.compose(pos.set(t.x, base + top + 0.15 * t.s, t.z), q, sc.setScalar(t.s));
    starItems.push({ d: t.d, m: m.clone() });
  });
  chunkedInstances(g, new THREE.OctahedronGeometry(0.08, 0), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), bulbItems);
  chunkedInstances(g, new THREE.SphereGeometry(0.12, 7, 5), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.6, roughness: 0.25, emissive: 0x220000, emissiveIntensity: 0.4 }), ballItems);
  chunkedInstances(g, starGeometry(), new THREE.MeshBasicMaterial({ color: 0xffe07a }), starItems);
  return g;
}

/** fünfzackiger Stern (flach, doppelseitig) für die Baumspitze */
function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.16 : 0.38;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
  geo.translate(0, 0, -0.04);
  return geo;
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
  snow: 1.8,            // dichterer Schneefall (Wunsch des Besitzers)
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
    kicker('h2', '02', 'Hill 2', 'L', LIPS[1], 0, BIG2),
    kicker('h3', '03', 'The Big One', 'L', LIPS[2], 0, HUGE),
  ],
};
