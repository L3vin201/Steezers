// ==========================================================================
// parkpreview.js – Park-Vorschau für jede Line (offiziell, Community, eigene)
//
// sampleLine(def) rechnet Verlauf und Höhenprofil der Line (über park.js,
// danach wird die aktuelle Line sofort wiederhergestellt).
// drawParkPreview: Draufsicht, Piste waagrecht (Start links, Ziel rechts),
//   mit Kurven, Kickern samt Landung, Rails, Boxen, Tubes, Bäumen, Start/Ziel.
// drawProfile: Höhenprofil von der Seite mit den Features.
// ==========================================================================

import { LINE, setLine, centerX, halfAt, baseHeight } from './park.js';
import { MOODS, lineById } from './lines.js';

const DYE = '#2f6be8';
const INK = '#141414';
const cache = new WeakMap();

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (str) => { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

/** Verlauf, Breite, Höhe und Features einer Line (zwischengespeichert pro def) */
export function sampleLine(def) {
  if (cache.has(def)) return cache.get(def);
  const back = lineById(LINE.id);
  setLine(def);
  const d0 = -25;
  const d1 = def.finish + 30;
  const pts = [];
  for (let d = d0; d <= d1; d += 3) pts.push({ d, cx: centerX(d), half: halfAt(d), h: baseHeight(d) });
  const feats = LINE.features.map((f) => ({ ...f }));
  setLine(back);
  const out = { pts, feats, d0, d1, finish: def.finish };
  cache.set(def, out);
  return out;
}

/** Leinwand auf Anzeigegrösse bringen (scharf auf Retina) */
function prep(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth || 320;
  const H = canvas.clientHeight || 140;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}

/** Draufsicht der Line */
export function drawParkPreview(canvas, def, opts = {}) {
  const mood = MOODS[def.mood] || MOODS.day;
  const S = sampleLine(def);
  const { ctx, W, H } = prep(canvas);
  const pad = opts.pad ?? 14;

  // Massstab: Länge füllt die Breite, quer überhöht (sonst wäre die Piste ein Strich)
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of S.pts) { lo = Math.min(lo, p.cx - p.half); hi = Math.max(hi, p.cx + p.half); }
  const sx = (W - pad * 2) / (S.d1 - S.d0);
  const want = (H - pad * 2) * 0.62;
  const sy = Math.min(sx * 9, want / Math.max(20, hi - lo));
  const mid = (lo + hi) / 2;
  const X = (d) => pad + (d - S.d0) * sx;
  const Y = (x) => H / 2 + (x - mid) * sy;
  const at = (d) => {
    const i = Math.max(0, Math.min(S.pts.length - 1, Math.round((d - S.d0) / 3)));
    return S.pts[i];
  };

  // Hintergrund: Stimmung, darüber Schnee
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, mood.ui.b);
  g.addColorStop(1, mood.ui.a);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.fillRect(0, 0, W, H);

  const band = (off, fill) => {
    ctx.beginPath();
    for (const p of S.pts) ctx.lineTo(X(p.d), Y(p.cx - p.half - off));
    for (let i = S.pts.length - 1; i >= 0; i--) { const p = S.pts[i]; ctx.lineTo(X(p.d), Y(p.cx + p.half + off)); }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  band(26, 'rgba(255,255,255,.35)');
  band(12, 'rgba(255,255,255,.55)');

  // Bäume neben der Piste (gleich bei jedem Zeichnen)
  const r = rng(hash(def.id));
  const nTrees = opts.trees ?? Math.round(W / 4);
  ctx.fillStyle = 'rgba(24,52,40,.75)';
  for (let i = 0; i < nTrees; i++) {
    const d = S.d0 + r() * (S.d1 - S.d0);
    const p = at(d);
    const side = r() < 0.5 ? -1 : 1;
    const x = p.cx + side * (p.half + 6 + r() * 30);
    const px = X(d);
    const py = Y(x);
    if (py < 2 || py > H - 2) continue;
    const s = 1.6 + r() * 2.2;
    ctx.beginPath();
    ctx.moveTo(px, py - s * 1.4);
    ctx.lineTo(px + s, py + s);
    ctx.lineTo(px - s, py + s);
    ctx.closePath();
    ctx.fill();
  }

  // Piste
  band(0, '#fbfcfe');
  ctx.strokeStyle = 'rgba(20,20,20,.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const p of S.pts) ctx.lineTo(X(p.d), Y(p.cx - p.half));
  ctx.stroke();
  ctx.beginPath();
  for (const p of S.pts) ctx.lineTo(X(p.d), Y(p.cx + p.half));
  ctx.stroke();
  // Präparier-Spuren
  ctx.strokeStyle = 'rgba(120,150,190,.12)';
  for (const k of [-0.5, 0, 0.5]) {
    ctx.beginPath();
    for (const p of S.pts) ctx.lineTo(X(p.d), Y(p.cx + p.half * k));
    ctx.stroke();
  }

  // Start und Ziel
  const gate = (d, label) => {
    const p = at(d);
    const x = X(d);
    const ya = Y(p.cx - p.half);
    const yb = Y(p.cx + p.half);
    const n = Math.max(4, Math.round(Math.abs(yb - ya) / 4));
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 ? INK : '#ffffff';
      ctx.fillRect(x - 2, ya + ((yb - ya) * i) / n, 4, (yb - ya) / n);
    }
    if (opts.labels) {
      ctx.fillStyle = INK;
      ctx.font = '600 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, Math.min(ya, yb) - 5);
    }
  };
  gate(0, 'START');
  gate(S.finish, 'FINISH');

  // Features
  const fx = (f, d) => Y(at(d).cx + (f.x || 0));
  let num = 0;
  for (const f of S.feats) {
    num++;
    if (f.type === 'kicker') {
      const w = Math.max(3, (f.width || 8) * sy * 0.5);
      const a = f.lip - (f.length || 6);
      // Landung (heller Keil hinter dem Tisch)
      ctx.fillStyle = 'rgba(47,107,232,.10)';
      ctx.beginPath();
      ctx.moveTo(X(f.lip + 2), fx(f, f.lip + 2) - w);
      ctx.lineTo(X(f.lip + f.landing), fx(f, f.lip + f.landing) - w * 1.25);
      ctx.lineTo(X(f.lip + f.landing), fx(f, f.lip + f.landing) + w * 1.25);
      ctx.lineTo(X(f.lip + 2), fx(f, f.lip + 2) + w);
      ctx.closePath();
      ctx.fill();
      // Absprung (Rampe, wird zur Kante hin dunkler)
      const rg = ctx.createLinearGradient(X(a), 0, X(f.lip), 0);
      rg.addColorStop(0, '#e9eef7');
      rg.addColorStop(1, '#c9d4e6');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(X(a), fx(f, a) - w * 0.8);
      ctx.lineTo(X(f.lip), fx(f, f.lip) - w);
      ctx.lineTo(X(f.lip), fx(f, f.lip) + w);
      ctx.lineTo(X(a), fx(f, a) + w * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = DYE;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Kante
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(f.lip), fx(f, f.lip) - w);
      ctx.lineTo(X(f.lip), fx(f, f.lip) + w);
      ctx.stroke();
    } else {
      const a = f.start;
      const b = f.start + f.length;
      const n = Math.max(2, Math.ceil(f.length / 3));
      ctx.lineCap = 'round';
      if (f.type === 'box') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        for (let i = 0; i <= n; i++) { const d = a + ((b - a) * i) / n; ctx.lineTo(X(d), fx(f, d)); }
        ctx.stroke();
        ctx.strokeStyle = mood.ui.a;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        // Rail / Tube
        ctx.strokeStyle = f.type === 'tube' ? '#6d7684' : INK;
        ctx.lineWidth = f.type === 'tube' ? 3.4 : 2.4;
        ctx.beginPath();
        for (let i = 0; i <= n; i++) { const d = a + ((b - a) * i) / n; ctx.lineTo(X(d), fx(f, d)); }
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
    if (opts.labels) {
      const d = f.type === 'kicker' ? f.lip : f.start + f.length / 2;
      const px = X(d);
      const py = fx(f, d) - (f.type === 'kicker' ? Math.max(3, (f.width || 8) * sy * 0.5) : 4) - 9;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 8px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(num), px, py + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
  }
}

/** Höhenprofil von der Seite (Start links oben, Ziel rechts unten) */
export function drawProfile(canvas, def) {
  const mood = MOODS[def.mood] || MOODS.day;
  const S = sampleLine(def);
  const { ctx, W, H } = prep(canvas);
  const pad = 10;
  const pts = S.pts.filter((p) => p.d <= S.finish + 10);
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.h); hi = Math.max(hi, p.h); }
  const X = (d) => pad + ((d - pts[0].d) / (pts[pts.length - 1].d - pts[0].d)) * (W - pad * 2);
  const Y = (h) => pad + (1 - (h - lo) / Math.max(1, hi - lo)) * (H - pad * 2 - 6);
  // Fläche unter der Linie
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, mood.ui.a);
  g.addColorStop(1, mood.ui.b);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(X(pts[0].d), H);
  for (const p of pts) ctx.lineTo(X(p.d), Y(p.h));
  ctx.lineTo(X(pts[pts.length - 1].d), H);
  ctx.closePath();
  ctx.globalAlpha = 0.35;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const p of pts) ctx.lineTo(X(p.d), Y(p.h));
  ctx.stroke();
  // Features als Punkte auf dem Profil
  const hAt = (d) => {
    const i = Math.max(0, Math.min(S.pts.length - 1, Math.round((d - S.d0) / 3)));
    return S.pts[i].h;
  };
  for (const f of S.feats) {
    const d = f.type === 'kicker' ? f.lip : f.start + f.length / 2;
    ctx.fillStyle = f.type === 'kicker' ? DYE : f.type === 'box' ? mood.ui.a : INK;
    ctx.beginPath();
    ctx.arc(X(d), Y(hAt(d)) - 3, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Kurzfassung der Features: { kickers, rails, boxes, tubes } */
export function featureCounts(def) {
  const c = { kickers: 0, rails: 0, boxes: 0, tubes: 0 };
  for (const f of def.features) {
    if (f.type === 'kicker') c.kickers++;
    else if (f.type === 'box') c.boxes++;
    else if (f.type === 'tube') c.tubes++;
    else if (f.type !== 'ball') c.rails++;
  }
  return c;
}
