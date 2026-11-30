// ==========================================================================
// featuredraw.js – Draufsicht von Piste und Features (Park Builder und
// Community-Vorschau). Gezeichnet wird über eine Abbildung P(d, x) → [px, py]
// (d = Meter bergab, x = Meter seitlich), damit Kurven und beide
// Ausrichtungen (Builder: senkrecht, Vorschau: waagrecht) gleich aussehen.
// ==========================================================================

import { K } from './lines.js';
import { SHAPES, CATALOG, laneX, centerOf } from './parkbuilder.js';

const DYE = '#2f6be8';          // blaue Markierung an Kanten (wie im Spiel)
const CONCRETE_HIGHLIGHT = '#fbfcfe';
const SNOW_SHADE = '#dfe6f0';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Viereck entlang der Piste (folgt Kurven: in Stücke geteilt) */
function strip(ctx, P, d0, d1, x0, x1, steps = 0) {
  const n = steps || Math.max(1, Math.ceil(Math.abs(d1 - d0) / 6));
  ctx.beginPath();
  for (let i = 0; i <= n; i++) ctx.lineTo(...P(d0 + ((d1 - d0) * i) / n, typeof x0 === 'function' ? x0(i / n) : x0));
  for (let i = n; i >= 0; i--) ctx.lineTo(...P(d0 + ((d1 - d0) * i) / n, typeof x1 === 'function' ? x1(i / n) : x1));
  ctx.closePath();
}

/** Linie entlang der Piste */
function along(ctx, P, d0, d1, x, n = 12) {
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ctx.lineTo(...P(d0 + (d1 - d0) * t, typeof x === 'function' ? x(t) : x));
  }
}

/** Verlauf zwischen zwei Punkten entlang d */
function grad(ctx, P, d0, d1, x, stops) {
  const [ax, ay] = P(d0, x);
  const [bx, by] = P(d1, x);
  const g = ctx.createLinearGradient(ax, ay, bx, by);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

// --------------------------------------------------------------------------
// Piste
// --------------------------------------------------------------------------

/**
 * Piste mit Gelände daneben, Präparier-Spuren, Pistenmarkierungen,
 * Bäumen, Start und Ziel. opts.trees: Anzahl Bäume, opts.lanes: Spurlinien.
 */
export function drawRun(ctx, P, spec, mood, opts = {}) {
  const shape = SHAPES[spec.shape] || SHAPES.classic;
  const L = shape.length;
  const half = shape.width / 2;
  const r = rng(spec.name ? spec.name.length * 31 + L : 7);

  // Bäume neben der Piste (zuerst, damit Schatten unter der Piste liegen)
  const trees = opts.trees ?? 120;
  for (let i = 0; i < trees; i++) {
    const d = r() * (L + 30) - 10;
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (half + 3 + r() * (shape.sides === 'open' ? 24 : 12) + (shape.sides === 'open' && r() < 0.6 ? 20 : 0));
    const [px, py] = P(d, x);
    const s = (opts.treeSize ?? 5) * (0.7 + r() * 0.6);
    ctx.fillStyle = 'rgba(20, 30, 50, .18)';
    ctx.beginPath(); ctx.ellipse(px + s * 0.5, py + s * 0.4, s * 0.9, s * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = r() < 0.5 ? '#1f3d30' : '#27493a';
    ctx.beginPath(); ctx.arc(px, py, s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath(); ctx.arc(px - s * 0.3, py - s * 0.3, s * 0.4, 0, Math.PI * 2); ctx.fill();
  }

  // Schneewall am Rand
  strip(ctx, P, -6, L + 20, -half - 2.2, half + 2.2);
  ctx.fillStyle = SNOW_SHADE;
  ctx.fill();
  // Piste
  strip(ctx, P, -6, L + 20, -half, half);
  ctx.fillStyle = CONCRETE_HIGHLIGHT;
  ctx.fill();
  // Präparier-Spuren (Cord)
  ctx.save();
  strip(ctx, P, -6, L + 20, -half, half);
  ctx.clip();
  ctx.strokeStyle = 'rgba(120, 140, 170, .10)';
  ctx.lineWidth = 1;
  for (let x = -half + 1.5; x < half; x += 3) {
    along(ctx, P, -6, L + 20, x, Math.ceil(L / 10));
    ctx.stroke();
  }
  ctx.restore();
  // Rand
  for (const s of [-1, 1]) {
    along(ctx, P, -6, L + 20, s * half, Math.ceil(L / 8));
    ctx.strokeStyle = 'rgba(40, 60, 90, .35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Pistenmarkierungen (Stangen) alle 50 m
  for (let d = 25; d < L; d += 50) {
    for (const s of [-1, 1]) {
      const [px, py] = P(d, s * (half + 0.8));
      ctx.fillStyle = s < 0 ? '#e8572a' : '#1b2233';
      ctx.beginPath(); ctx.arc(px, py, opts.markerSize ?? 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Spuren
  if (opts.lanes) {
    ctx.setLineDash([5, 7]);
    ctx.strokeStyle = 'rgba(30, 40, 60, .16)';
    ctx.lineWidth = 1;
    for (const lane of [-1, 0, 1]) {
      along(ctx, P, 0, L, laneX(spec.shape, lane), Math.ceil(L / 10));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // Start (Tor) und Ziel (Banner)
  const gate = (d, color, label) => {
    strip(ctx, P, d - 1.2, d + 1.2, -half - 1, half + 1, 1);
    ctx.fillStyle = color;
    ctx.fill();
    if (label && opts.labels !== false) {
      const [px, py] = P(d, half + 3);
      ctx.font = `bold ${opts.font ?? 11}px sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(label, px + 2, py + 4);
    }
  };
  gate(2, mood.ui.ink, 'START');
  // Ziel: kariert
  const n = Math.max(6, Math.round(shape.width / 3));
  for (let i = 0; i < n; i++) {
    const x0 = -half + (shape.width * i) / n;
    const x1 = -half + (shape.width * (i + 1)) / n;
    for (let j = 0; j < 2; j++) {
      strip(ctx, P, L - 1.5 + j * 1.5, L + j * 1.5, x0, x1, 1);
      ctx.fillStyle = (i + j) % 2 ? '#111' : '#fff';
      ctx.fill();
    }
  }
  if (opts.labels !== false) {
    const [px, py] = P(L, half + 3);
    ctx.font = `bold ${opts.font ?? 11}px sans-serif`;
    ctx.fillStyle = mood.ui.ink;
    ctx.fillText('FINISH', px + 2, py + 4);
  }
}

// --------------------------------------------------------------------------
// Features
// --------------------------------------------------------------------------

const STATE = {
  ok: null,
  sel: '#ff5a1f',
  ghost: '#22a05a',
  bad: '#e0352b',
};

/**
 * Ein Feature zeichnen. item: { k, d, lane, len } aus dem Builder.
 * state: 'ok' | 'sel' | 'ghost' | 'bad' (Umriss/Einfärbung).
 */
export function drawFeature(ctx, P, spec, item, state = 'ok', opts = {}) {
  const x = laneX(spec.shape, item.lane);
  if (opts.symbolic) { drawSymbol(ctx, P, item, x, opts); return; }
  const tint = STATE[state];
  ctx.save();
  if (state === 'ghost' || state === 'bad') ctx.globalAlpha = 0.85;
  if (item.k.startsWith('kicker')) drawKicker(ctx, P, item, x, tint, opts);
  else drawJib(ctx, P, item, x, tint, opts);
  ctx.restore();
}

function drawKicker(ctx, P, item, x, tint, opts) {
  const s = K[item.k.split('-')[1]];
  const gap = Math.round((s.height * 1.45 + 2) * 2) / 2;
  const w = s.width / 2;
  const lip = item.d;
  const land = s.landing * 0.75;
  // Schatten (seitlich versetzt)
  ctx.fillStyle = 'rgba(40, 60, 100, .16)';
  strip(ctx, P, lip - s.length, lip + gap + land * 0.5, x - w + 1.2, x + w + 2.6);
  ctx.fill();
  // Landung: weiter, gebauter Hang (heller), wird nach unten flacher
  strip(ctx, P, lip + gap, lip + gap + land, (t) => x - w - 1.5 - t * 1.5, (t) => x + w + 1.5 + t * 1.5);
  ctx.fillStyle = grad(ctx, P, lip + gap, lip + gap + land, x, [[0, '#d7e1ef'], [0.25, '#e9eef6'], [1, 'rgba(251,252,254,0)']]);
  ctx.fill();
  // Seitenwände der Landung
  for (const sd of [-1, 1]) {
    along(ctx, P, lip + gap, lip + gap + land * 0.7, (t) => x + sd * (w + 1.5 + t * 1.5), 6);
    ctx.strokeStyle = 'rgba(90, 110, 150, .25)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Tisch
  strip(ctx, P, lip, lip + gap, x - w, x + w, 2);
  ctx.fillStyle = '#eef2f8';
  ctx.fill();
  // Knuckle (Kante Tisch → Landung)
  along(ctx, P, lip + gap, lip + gap, (t) => x - w + t * 2 * w, 1);
  ctx.beginPath(); ctx.moveTo(...P(lip + gap, x - w)); ctx.lineTo(...P(lip + gap, x + w));
  ctx.strokeStyle = 'rgba(70, 90, 130, .45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Anlauf-Rampe: wird zur Kante hin steiler (dunkler)
  strip(ctx, P, lip - s.length, lip, x - w, x + w, 3);
  ctx.fillStyle = grad(ctx, P, lip - s.length, lip, x, [[0, '#f4f7fb'], [0.7, '#c9d6ea'], [1, '#9fb4d6']]);
  ctx.fill();
  // Seitenwände der Rampe
  for (const sd of [-1, 1]) {
    strip(ctx, P, lip - s.length, lip, x + sd * w, x + sd * (w + 0.9), 2);
    ctx.fillStyle = '#b8c6dc';
    ctx.fill();
  }
  // Blaue Markierung: Kante und Seiten
  ctx.beginPath(); ctx.moveTo(...P(lip, x - w)); ctx.lineTo(...P(lip, x + w));
  ctx.strokeStyle = DYE;
  ctx.lineWidth = opts.lipWidth ?? 3;
  ctx.stroke();
  for (const sd of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(...P(lip - s.length * 0.85, x + sd * w)); ctx.lineTo(...P(lip, x + sd * w));
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // Auswahl / Vorschau
  if (tint) {
    strip(ctx, P, lip - s.length - 0.5, lip + gap + land * 0.6, x - w - 2, x + w + 2);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(tint === STATE.bad ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = tint + '22';
    ctx.fill();
  }
}

function drawJib(ctx, P, item, x, tint, opts) {
  const f = CATALOG[item.k].make(item.d, x, item.len);
  const d0 = item.d;
  const d1 = item.d + item.len;
  const bend = (t) => (f.bend ? f.bend * Math.sin(Math.PI * t) : 0);
  const kind = f.type;   // rail | box | tube
  const parts = f.parts || 1;
  const gap = f.gap || 0;
  const partLen = (item.len - gap * (parts - 1)) / parts;
  const pieces = [];
  for (let k = 0; k < parts; k++) pieces.push([d0 + k * (partLen + gap), d0 + k * (partLen + gap) + partLen]);
  const xAt = (d) => x + bend((d - d0) / item.len);

  // Zufahrt: Absprung-Kicker (launch) oder Schneerampe
  const L = f.launch;
  const rampLen = L ? L.len : kind === 'box' ? 2.6 : 3.6;
  const rampGap = L ? L.gap : kind === 'box' ? 0 : 2.4;
  const rw = L ? 1.6 : kind === 'box' ? (f.width || 0.7) / 2 + 0.45 : 1.2;
  const r0 = d0 - rampGap - rampLen;
  strip(ctx, P, r0, d0 - rampGap, x - rw, x + rw, 2);
  ctx.fillStyle = grad(ctx, P, r0, d0 - rampGap, x, [[0, '#f4f7fb'], [1, L ? '#9fb4d6' : '#c9d6ea']]);
  ctx.fill();
  ctx.beginPath(); ctx.moveTo(...P(d0 - rampGap, x - rw)); ctx.lineTo(...P(d0 - rampGap, x + rw));
  ctx.strokeStyle = DYE;
  ctx.lineWidth = L ? 2.5 : 1.5;
  ctx.stroke();

  for (const [a, b] of pieces) {
    const n = f.bend ? 14 : Math.max(2, Math.ceil((b - a) / 4));
    const xd = (t) => xAt(a + (b - a) * t);
    // Schatten
    const sh = kind === 'tube' ? 1.4 : kind === 'box' ? (f.width || 0.7) / 2 + 0.6 : 0.7;
    strip(ctx, P, a + 0.4, b + 0.6, (t) => xd(t) - sh + 0.9, (t) => xd(t) + sh + 1.7, n);
    ctx.fillStyle = 'rgba(40, 60, 100, .2)';
    ctx.fill();
    // Stützen (A-Böcke) als kleine Querbalken
    const legs = Math.max(2, Math.round((b - a) / 6) + 1);
    for (let i = 0; i < legs; i++) {
      const t = 0.08 + 0.84 * (i / (legs - 1));
      const d = a + (b - a) * t;
      const xc = xAt(d);
      ctx.beginPath(); ctx.moveTo(...P(d, xc - (kind === 'tube' ? 0.5 : 0.65))); ctx.lineTo(...P(d, xc + (kind === 'tube' ? 0.5 : 0.65)));
      ctx.strokeStyle = '#2a2d33';
      ctx.lineWidth = opts.legWidth ?? 2;
      ctx.stroke();
    }
    if (kind === 'box') {
      const bw = (f.width || 0.7) / 2;
      strip(ctx, P, a, b, (t) => xd(t) - bw - 0.18, (t) => xd(t) + bw + 0.18, n);
      ctx.fillStyle = f.color ? `#${f.color.toString(16).padStart(6, '0')}` : '#1f3b2e';
      ctx.fill();
      strip(ctx, P, a, b, (t) => xd(t) - bw, (t) => xd(t) + bw, n);
      ctx.fillStyle = grad(ctx, P, a, b, x, [[0, '#f3f5f8'], [0.5, '#dfe5ee'], [1, '#f3f5f8']]);
      ctx.fill();
      ctx.strokeStyle = '#2a2d31';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Profil-Knicke als Querlinien
      for (const [t] of (f.profile || []).slice(1, -1)) {
        const d = d0 + item.len * t;
        if (d <= a || d >= b) continue;
        ctx.beginPath(); ctx.moveTo(...P(d, xAt(d) - bw)); ctx.lineTo(...P(d, xAt(d) + bw));
        ctx.strokeStyle = 'rgba(40,45,55,.5)';
        ctx.stroke();
      }
    } else if (kind === 'tube') {
      const tr = f.radius || 0.32;
      strip(ctx, P, a, b, (t) => xd(t) - tr * 1.6, (t) => xd(t) + tr * 1.6, n);
      ctx.fillStyle = opts.accent || '#e8572a';
      ctx.fill();
      // Glanzlicht
      along(ctx, P, a + 0.3, b - 0.3, (t) => xd(t) - tr * 0.6, n);
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // dunkle Ringe an den Enden
      for (const d of [a + 0.6, b - 0.6]) {
        ctx.beginPath(); ctx.moveTo(...P(d, xAt(d) - tr * 1.6)); ctx.lineTo(...P(d, xAt(d) + tr * 1.6));
        ctx.strokeStyle = '#1b1d22';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else {
      // Rail: dunkles Rohr mit hellem Glanz; dick = Fat Rail
      const thick = f.radius >= 0.08 ? 1.9 : f.radius <= 0.035 ? 0.9 : 1.3;
      along(ctx, P, a, b, xd, n);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#1c1f26';
      ctx.lineWidth = (opts.railWidth ?? 3) * thick;
      ctx.stroke();
      along(ctx, P, a, b, (t) => xd(t) - 0.12, n);
      ctx.strokeStyle = 'rgba(210, 220, 235, .8)';
      ctx.lineWidth = Math.max(1, (opts.railWidth ?? 3) * thick * 0.3);
      ctx.stroke();
      // Höhe sichtbar machen: hohe Rails werfen längeren Schatten (Punkte an den Enden)
      if ((f.height || 0.85) > 1.3) {
        for (const d of [a, b]) {
          const [px, py] = P(d, xAt(d));
          ctx.fillStyle = DYE;
          ctx.beginPath(); ctx.arc(px, py, (opts.railWidth ?? 3) * 0.9, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Knicke (Kinked, Down-Flat-Down …) als kleine Gelenke
      for (const [t] of (f.profile || []).slice(1, -1)) {
        const d = d0 + item.len * t;
        if (d <= a || d >= b) continue;
        const [px, py] = P(d, xAt(d));
        ctx.fillStyle = '#c6cfdc';
        ctx.beginPath(); ctx.arc(px, py, (opts.railWidth ?? 3) * 0.6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  if (tint) {
    const pad = kind === 'box' ? (f.width || 0.7) / 2 + 1.2 : 1.6;
    strip(ctx, P, r0 - 0.5, d1 + 0.8, (t) => xAt(r0 + (d1 - r0) * t) - pad - (f.bend ? 0 : 0), (t) => xAt(r0 + (d1 - r0) * t) + pad, 12);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(tint === STATE.bad ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = tint + '22';
    ctx.fill();
  }
}

/** Abbildung für eine Piste in Pixel (Builder: senkrecht, Vorschau: waagrecht) */
export function mapper(spec, { w, h, sx, sy, horizontal = false, pad = 12 }) {
  const shape = SHAPES[spec.shape] || SHAPES.classic;
  if (horizontal) return (d, x) => [pad + d * sx, h / 2 + (centerOf(shape, d) + x) * sy];
  return (d, x) => [w / 2 + (centerOf(shape, d) + x) * sx, pad + d * sy];
}

/**
 * Kleine Darstellung (Vorschau): echte Grössen wären nur ein paar Pixel –
 * Features als gut lesbare Symbole an ihrer Stelle, Grösse nach Feature.
 */
function drawSymbol(ctx, P, item, x, opts) {
  const k = item.k;
  const [px, py] = P(item.d, x);
  const [qx, qy] = P(item.d + 1, x);
  const ang = Math.atan2(qy - py, qx - px);      // Fahrtrichtung auf dem Bild
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.lineJoin = 'round';
  if (k.startsWith('kicker')) {
    const size = { XS: 0.7, S: 0.8, M: 0.95, L: 1.1, XL: 1.25, XXL: 1.4, MEGA: 1.6 }[k.split('-')[1]];
    const L = 9 * size;
    const W = 6.5 * size;
    // Schatten
    ctx.fillStyle = 'rgba(30,45,80,.25)';
    ctx.fillRect(-L + 1.5, -W + 1.5, L + 8 * size, W * 2);
    // Rampe (zur Kante dunkler)
    const g = ctx.createLinearGradient(-L, 0, 0, 0);
    g.addColorStop(0, '#f2f5fa');
    g.addColorStop(1, '#9fb4d6');
    ctx.fillStyle = g;
    ctx.fillRect(-L, -W, L, W * 2);
    // Tisch + Landung
    ctx.fillStyle = '#e4eaf3';
    ctx.fillRect(0, -W, 5 * size, W * 2);
    const g2 = ctx.createLinearGradient(5 * size, 0, 16 * size, 0);
    g2.addColorStop(0, '#d2dceb');
    g2.addColorStop(1, 'rgba(240,244,250,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(5 * size, -W - 1, 11 * size, W * 2 + 2);
    ctx.strokeStyle = '#1b2233';
    ctx.lineWidth = 1;
    ctx.strokeRect(-L, -W, L + 5 * size, W * 2);
    ctx.fillStyle = DYE;
    ctx.fillRect(-1.5, -W, 3, W * 2);
  } else {
    const f = CATALOG[k].make(item.d, x, item.len);
    const len = Math.max(10, Math.min(26, item.len * 0.9));
    const kind = f.type;
    // Absprung davor
    const launch = !!f.launch;
    ctx.fillStyle = launch ? '#9fb4d6' : '#dbe3ef';
    ctx.beginPath();
    ctx.moveTo(-(launch ? 9 : 5) - 2, -3.5); ctx.lineTo(-2, -3.5); ctx.lineTo(-2, 3.5); ctx.lineTo(-(launch ? 9 : 5) - 2, 3.5); ctx.closePath();
    ctx.fill();
    if (launch) { ctx.fillStyle = DYE; ctx.fillRect(-3.2, -3.5, 2, 7); }
    // Schatten
    ctx.strokeStyle = 'rgba(30,45,80,.25)';
    ctx.lineCap = 'round';
    ctx.lineWidth = kind === 'tube' ? 6 : kind === 'box' ? 5.5 : 3.5;
    const path = (dy) => {
      ctx.beginPath();
      const n = 10;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const prof = f.profile ? 0 : 0;
        const side = f.bend ? -Math.sin(Math.PI * t) * 3.5 : 0;
        ctx.lineTo(t * len, side + dy + prof);
      }
    };
    path(1.6); ctx.stroke();
    if (kind === 'box') {
      path(0); ctx.strokeStyle = '#1b2233'; ctx.lineWidth = 5; ctx.stroke();
      path(0); ctx.strokeStyle = '#eef1f6'; ctx.lineWidth = 3; ctx.stroke();
    } else if (kind === 'tube') {
      path(0); ctx.strokeStyle = '#1b2233'; ctx.lineWidth = 6; ctx.stroke();
      path(0); ctx.strokeStyle = opts.accent || '#e8572a'; ctx.lineWidth = 4.4; ctx.stroke();
    } else {
      const thick = f.radius >= 0.08 ? 3.4 : f.radius <= 0.035 ? 1.8 : 2.4;
      path(0); ctx.strokeStyle = '#1c1f26'; ctx.lineWidth = thick; ctx.stroke();
      if ((f.height || 0.85) > 1.3) { ctx.fillStyle = DYE; ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.arc(len, 0, 2, 0, Math.PI * 2); ctx.fill(); }
      if (f.parts > 1) {
        ctx.strokeStyle = CONCRETE_HIGHLIGHT; ctx.lineWidth = thick + 2;
        for (let i = 1; i < f.parts; i++) { ctx.beginPath(); ctx.moveTo((len * i) / f.parts - 1, 0); ctx.lineTo((len * i) / f.parts + 1, 0); ctx.stroke(); }
      }
    }
  }
  ctx.restore();
}
