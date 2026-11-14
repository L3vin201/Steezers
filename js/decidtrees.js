// ==========================================================================
// decidtrees.js – kahle Laubbäume im Winter (Wald von Timberline)
//
// Stamm, der sich oben in Hauptäste teilt, Nebenäste daran, an den Enden
// feine Zweige als Bild-Karten (durchsichtig, werfen echte Schatten).
// Auf der Oberseite der Äste liegt Schnee. Ein Baum hat ~300 Dreiecke, in
// der Ferne eine einfache Form mit ~30 Dreiecken.
// Höhe bei Massstab 1: ~15 m (Tannen vorher ~7.5 m), Krone schmal (Birke/Esche).
// ==========================================================================

import * as THREE from 'three';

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

// Varianten: Höhe, Kronenbreite, wie weit oben sich der Stamm teilt, Schnee
export const DECID_VARIANTS = [
  { seed: 211, h: 15, spread: 0.2, split: 0.32, mains: 9, snow: 0 },    // Birke: schlank, hoch, viele kurze Äste
  { seed: 307, h: 16, spread: 0.24, split: 0.42, mains: 8, snow: 0 },   // Esche: hoher Stamm, ovale Krone
  { seed: 419, h: 14, spread: 0.22, split: 0.36, mains: 8, snow: 1 },   // stark verschneit
];

// Bereiche in der Textur (u, v): Rinde, Schnee, Zweig-Karte
const BARK_U = 0.16;     // Rinde: u von 0 bis BARK_U (breit, damit in der Ferne kein Weiss hineinläuft), v = Höhe
const UV_SNOW = [0.22, 0.5];
const CARD_U0 = 0.3;    // Zweig-Karte: u von CARD_U0 bis 1, v von 0 (Ansatz) bis 1 (Spitze)

/** Textur: Rinde, Schnee und ein Zweig-Fächer (Ansatz unten Mitte, nach oben verzweigt) */
function decidTexture(snowAmt, seed) {
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const r = rng(seed);
  g.clearRect(0, 0, W, H);
  // Rinde: grau mit dunklen Längsrissen (u = um den Stamm, v = Höhe)
  const bw = Math.round(W * 0.18);
  g.fillStyle = '#3e3a37';
  g.fillRect(0, 0, bw, H);
  for (let k = 0; k < 120; k++) {
    g.fillStyle = r() < 0.5 ? 'rgba(24,21,19,0.6)' : 'rgba(96,90,85,0.4)';
    g.fillRect(r() * bw, r() * H, 1 + r() * 2, 20 + r() * 80);
  }
  g.fillStyle = '#eef3f8';
  g.fillRect(Math.round(W * 0.18), 0, Math.round(W * 0.09), H);
  // Zweige: rekursiv vom Ansatz (unten Mitte der Karte) nach oben
  const x0 = W * CARD_U0;
  const cw = W - x0;
  const snowBits = [];
  const twig = (x, y, ang, len, w, depth) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y - Math.sin(ang) * len;
    g.strokeStyle = depth < 2 ? '#4f4842' : '#6a625b';
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    // leicht gebogen wie echte Zweige
    g.quadraticCurveTo((x + ex) / 2 + (r() - 0.5) * len * 0.25, (y + ey) / 2 + (r() - 0.5) * len * 0.15, ex, ey);
    g.stroke();
    if (r() < 0.35 + snowAmt * 0.45) snowBits.push([x, y, ex, ey, w]);
    if (depth >= 5 || len < 6) return;
    const n = depth < 2 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const a = ang + (k - (n - 1) / 2) * (0.5 + r() * 0.35) + (r() - 0.5) * 0.3;
      twig(ex, ey, a, len * (0.62 + r() * 0.16), Math.max(1.2, w * 0.66), depth + 1);
    }
    // feine Seitentriebe entlang des Zweigs
    if (depth >= 2) {
      for (let k = 0; k < 2; k++) {
        const t = 0.35 + r() * 0.5;
        const sx = x + (ex - x) * t;
        const sy = y + (ey - y) * t;
        const sa = ang + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.5);
        g.lineWidth = 1.2;
        g.strokeStyle = '#7a7169';
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(sx + Math.cos(sa) * len * 0.35, sy - Math.sin(sa) * len * 0.35);
        g.stroke();
      }
    }
  };
  const base = x0 + cw / 2;
  twig(base, H - 2, Math.PI / 2, H * 0.3, 7, 0);
  twig(base, H - 2, Math.PI / 2 + 0.45, H * 0.24, 5, 1);
  twig(base, H - 2, Math.PI / 2 - 0.45, H * 0.24, 5, 1);
  // Schnee: feine weisse Linie oben auf einem Stück des Zweigs
  g.strokeStyle = '#f2f6fa';
  g.lineCap = 'round';
  for (const [x, y, ex, ey, w] of snowBits) {
    const t0 = 0.1 + r() * 0.3;
    const t1 = t0 + 0.25 + r() * 0.35;
    g.lineWidth = Math.max(1.2, w * 0.55);
    g.beginPath();
    g.moveTo(x + (ex - x) * t0, y + (ey - y) * t0 - w * 0.45);
    g.lineTo(x + (ex - x) * t1, y + (ey - y) * t1 - w * 0.45);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

let mats = null;
/** [ohne Schnee, verschneit] je { mat, depth } – wie treeMaterials() */
export function decidMaterials() {
  if (mats) return mats;
  mats = [0, 1].map((snow) => {
    const map = decidTexture(snow, 901 + snow * 23);
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 1 });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.3 });
    return { mat, depth };
  });
  return mats;
}

/** Baut die Geometrie aus Röhren (Stamm/Äste) und Zweig-Karten */
function builder() {
  const pos = [];
  const nrm = [];
  const uv = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Vector3();
  const push = (p, n, t) => { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(t[0], t[1]); };
  /** Röhre von a nach b, Radius r0 → r1; Oberseite (Normale nach oben) bekommt Schnee */
  const limb = (a, b, r0, r1, sides, snowUp) => {
    const ax = tmp.subVectors(b, a).clone().normalize();
    const s = Math.abs(ax.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(ax, up).normalize();
    const t = new THREE.Vector3().crossVectors(ax, s).normalize();
    const ring = (c, rad) => Array.from({ length: sides }, (_, k) => {
      const ang = (k / sides) * Math.PI * 2;
      const n = s.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t, Math.sin(ang));
      return { p: c.clone().addScaledVector(n, rad), n };
    });
    const A = ring(a, r0);
    const B = ring(b, r1);
    for (let k = 0; k < sides; k++) {
      const k2 = (k + 1) % sides;
      const quad = [[A[k], k, a], [B[k], k, b], [B[k2], k + 1, b], [A[k], k, a], [B[k2], k + 1, b], [A[k2], k + 1, a]];
      for (const [v, kk, c] of quad) push(v.p, v.n, v.n.y > snowUp ? UV_SNOW : [0.01 + (kk / sides) * BARK_U * 0.9, 0.02 + Math.min(Math.max(c.y, 0), 15) / 16 * 0.96]);
    }
  };
  /** Zweig-Karte: Ansatz bei a, wächst in Richtung dir, Breite w, Länge l, gedreht um roll */
  const card = (a, dir, l, w, roll) => {
    const d = dir.clone().normalize();
    let s = new THREE.Vector3().crossVectors(d, up);
    if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
    s.normalize().applyAxisAngle(d, roll);
    const n = new THREE.Vector3().crossVectors(s, d).normalize();
    if (n.y < 0) n.negate();
    n.y += 0.6; n.normalize();   // weiches Licht von oben (wie bei den Tannen)
    const P = [
      a.clone().addScaledVector(s, -w / 2), a.clone().addScaledVector(s, w / 2),
      a.clone().addScaledVector(s, w / 2).addScaledVector(d, l), a.clone().addScaledVector(s, -w / 2).addScaledVector(d, l),
    ];
    const U = [[CARD_U0, 0], [1, 0], [1, 1], [CARD_U0, 1]];
    for (const k of [0, 1, 2, 0, 2, 3]) push(P[k], n, U[k]);
  };
  const done = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    return geo;
  };
  return { limb, card, done };
}

/** Kahler Laubbaum (nah, mit Schatten) */
export function decidGeometry(v = DECID_VARIANTS[0]) {
  const r = rng(v.seed);
  const { limb, card, done } = builder();
  const H = v.h;
  const snowUp = v.snow ? 0.15 : 0.45;
  // Stamm: leicht schief, oben dünner; teilt sich bei split · H
  const splitY = H * v.split;
  const lean = new THREE.Vector3((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5);
  const p0 = new THREE.Vector3(0, -0.4, 0);
  const p1 = new THREE.Vector3(0, splitY * 0.5, 0).addScaledVector(lean, 0.4);
  const p2 = new THREE.Vector3(0, splitY, 0).addScaledVector(lean, 1);
  limb(p0, p1, 0.34, 0.28, 7, 0.99);
  limb(p1, p2, 0.28, 0.22, 7, 0.99);
  // Leittrieb nach oben
  const top = new THREE.Vector3(lean.x * 1.4, H, lean.z * 1.4);
  limb(p2, top, 0.2, 0.05, 6, snowUp);
  card(top.clone().addScaledVector(new THREE.Vector3(0, -1, 0), H * 0.12), new THREE.Vector3(0, 1, 0), H * 0.2, H * 0.22, r() * 3);
  // Hauptäste: über den Stamm verteilt (Spirale), steil nach oben; die Krone
  // ist unten am breitesten und wird nach oben schmal (Birke/Esche), damit
  // nichts breit über die Piste ragt
  const crownR = H * v.spread;
  const yMax = H * 0.86;
  for (let i = 0; i < v.mains; i++) {
    const frac = v.mains > 1 ? i / (v.mains - 1) : 0;          // 0 = unterster, 1 = oberster Ast
    const ang = i * 2.4 + r() * 0.5;                           // Goldener Winkel: rundherum
    const startY = splitY + frac * (yMax - splitY) + (r() - 0.5) * 0.4;
    const a = new THREE.Vector3(0, startY, 0).addScaledVector(lean, Math.min(1.4, startY / splitY));
    const out = crownR * (0.75 + r() * 0.3) * (1 - frac * 0.6);
    const rise = Math.min(H - startY, out * (1.6 + r() * 0.8) + 0.8);
    const b = a.clone().add(new THREE.Vector3(Math.cos(ang) * out, rise, Math.sin(ang) * out));
    // Knick in der Mitte (Äste sind nie ganz gerade)
    const m = a.clone().lerp(b, 0.5).add(new THREE.Vector3((r() - 0.5) * 0.5, (r() - 0.5) * 0.4, (r() - 0.5) * 0.5));
    const rr = 0.15 - frac * 0.07;
    limb(a, m, rr, rr * 0.65, 5, snowUp);
    limb(m, b, rr * 0.65, 0.03, 4, snowUp);
    const dirAB = b.clone().sub(a);
    // Zweige am Ende: zwei gekreuzte Karten in Astrichtung (schmal)
    const L = Math.min(dirAB.length() * 0.85, 4.5);
    const at = b.clone().addScaledVector(dirAB.clone().normalize(), -L * 0.4);
    card(at, dirAB, L, L * 0.7, r() * 3);
    card(at, dirAB, L, L * 0.7, r() * 3 + Math.PI / 2);
    // Nebenäste: kurz, ebenfalls nach oben
    const subs = 1 + Math.floor(r() * 2);
    for (let k = 0; k < subs; k++) {
      const t = 0.4 + k * 0.25 + r() * 0.1;
      const sa = t < 0.5 ? a.clone().lerp(m, t * 2) : m.clone().lerp(b, (t - 0.5) * 2);
      const side = ang + (k % 2 ? 1 : -1) * (0.6 + r() * 0.5);
      const sl = Math.max(0.8, out * (0.4 + r() * 0.2));
      const sb = sa.clone().add(new THREE.Vector3(Math.cos(side) * sl * 0.7, sl * (0.8 + r() * 0.5), Math.sin(side) * sl * 0.7));
      limb(sa, sb, 0.05, 0.02, 4, snowUp);
      const sd = sb.clone().sub(sa);
      card(sb.clone().addScaledVector(sd.clone().normalize(), -sl * 0.3), sd, sl * 1.2, sl * 0.9, r() * 3);
    }
  }
  return done();
}

/** Ferne: Stamm und drei grosse gekreuzte Kronen-Karten (gleiche Textur, ohne Schatten) */
export function decidLowGeometry(v = DECID_VARIANTS[0]) {
  const { limb, card, done } = builder();
  const H = v.h;
  limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, H * v.split, 0), 0.32, 0.2, 4, 0.99);
  const base = new THREE.Vector3(0, H * v.split * 0.85, 0);
  const W = H * v.spread * 1.9;
  for (let k = 0; k < 3; k++) card(base, new THREE.Vector3(0, 1, 0), H * (1 - v.split * 0.85) + 0.3, W, (k / 3) * Math.PI);
  return done();
}
