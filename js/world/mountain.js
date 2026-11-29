// ==========================================================================
// mountain.js – der Berg als Höhenfeld (Open World)
//
// Ein Berg ist eine ganze Fläche, kein Band: Die Höhe wird über (x, d)
// gerechnet, d = Meter bergwärts ab dem Dorfrand (Welt: z = -d, wie im
// übrigen Spiel). So funktioniert die Physik (player.groundAt) überall gleich,
// ohne Kacheln abzufragen – die Kacheln (js/world/terrainfield.js) sind nur
// zum Zeichnen da, mit weniger Dreiecken in der Ferne.
//
// Aufbau (Plan des Besitzers): unten ein flaches Skidorf, darüber ein grosser
// Berg bis zum Gipfel, links/rechts Talwände und weit draussen die
// umliegenden Bergketten (Kulisse). Die erschlossenen Gebiete und Lifte sind
// Daten (AREAS, LIFTS) – weitere Gebiete kommen später einfach dazu.
// ==========================================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// --------------------------------------------------------------------------
// Höhenprofil des Berges (bergauf = s = -d)
// [s in m, Höhe in m]: Dorf flach, dann immer steiler, Gipfelkuppe, dahinter
// fällt der Berg wieder ab (Rückseite, nur Kulisse).
// --------------------------------------------------------------------------
const PROFILE = [
  [-3600, -120], [-1400, -60], [-600, -22], [-260, -4], [0, 0], [90, 1.0],
  [200, 6], [300, 24], [420, 70], [560, 160], [700, 265], [860, 390],
  // oben alpin (Mix aus Alpen und Voralpen, Wunsch des Besitzers): steiler, mit Fels
  [1020, 510], [1180, 640], [1340, 790], [1500, 935], [1640, 1040],
  [1760, 1100], [1880, 1125], [2150, 1040], [2600, 820], [3600, 560],
];

// Steigungen an den Stützpunkten (Fritsch–Carlson): keine Überschwinger,
// Kuppen und Täler bleiben rund.
const SLOPE_K = (() => {
  const n = PROFILE.length;
  const m = [];
  const dk = [];
  for (let i = 0; i < n - 1; i++) dk.push((PROFILE[i + 1][1] - PROFILE[i][1]) / (PROFILE[i + 1][0] - PROFILE[i][0]));
  m[0] = dk[0];
  m[n - 1] = dk[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = dk[i - 1] * dk[i] <= 0 ? 0 : (dk[i - 1] + dk[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (dk[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / dk[i];
    const b = m[i + 1] / dk[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * dk[i];
      m[i + 1] = t * b * dk[i];
    }
  }
  return m;
})();

/** Höhe des Grundprofils bei s (m bergauf ab Dorfrand) */
function profile(s) {
  const P = PROFILE;
  if (s <= P[0][0]) return P[0][1];
  if (s >= P[P.length - 1][0]) return P[P.length - 1][1];
  let i = 0;
  while (s > P[i + 1][0]) i++;
  const h = P[i + 1][0] - P[i][0];
  const t = (s - P[i][0]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  // kubische Hermite-Kurve
  return (2 * t3 - 3 * t2 + 1) * P[i][1]
    + (t3 - 2 * t2 + t) * SLOPE_K[i] * h
    + (-2 * t3 + 3 * t2) * P[i + 1][1]
    + (t3 - t2) * SLOPE_K[i + 1] * h;
}

// --------------------------------------------------------------------------
// Bewusste Gelände-Formen (Daten, damit später Gebiete/Park darauf passen):
// Kuppen und Mulden mitten im Berg.
// --------------------------------------------------------------------------
const KNOLLS = [
  { x: -300, s: 560, r: 120, h: 14 },     // Kuppe untere Mitte (später Park)

  { x: 260, s: 700, r: 150, h: 18 },      // Kuppe rechts
  { x: -420, s: 980, r: 180, h: -16 },    // grosse Mulde links
  { x: 420, s: 1150, r: 170, h: 20 },     // Kuppe oben rechts
  { x: 60, s: 1450, r: 220, h: 12 },      // Schulter unter dem Gipfel
];

// --------------------------------------------------------------------------
// Das Skidorf liegt in einem runden Kessel (Plan des Besitzers): flacher
// Boden, ringsum sanft ansteigende Wände, nach vorne (bergwärts) öffnet er
// sich zu Liften und Pisten. In der Mitte steht das runde Gebäude.
// --------------------------------------------------------------------------
export const VILLAGE = {
  x: 0, d: 40,        // Mitte des Kessels (rundes Gebäude)
  floor: 150,         // so weit ist der Boden flach (m)
  rim: 360,           // hier ist der Rand oben
  rimH: 78,           // Höhe des Randes hinten
  open: [0.22, 0.78], // Öffnung nach vorne (cos des Winkels zur Bergrichtung)
};

// --------------------------------------------------------------------------
// Das Skigebiet als Daten (Gebiete, Pisten und Lifte, einfach erweiterbar)
// --------------------------------------------------------------------------
export const AREAS = [
  { id: 'village', name: 'Skidorf', from: -320, to: 210, x0: -460, x1: 460, open: true },
  { id: 'lower', name: 'Lower Mountain', from: 210, to: 760, x0: -900, x1: 900, open: true },
  { id: 'mid', name: 'Mid Mountain', from: 760, to: 1300, x0: -900, x1: 900, open: false },
  { id: 'summit', name: 'Summit', from: 1300, to: 1800, x0: -900, x1: 900, open: false },
];

// Pisten: Mittellinie (x, d) von oben nach unten, Breite in m. Auf der Piste
// ist das Gelände gewalzt (keine kleinen Buckel) und hat Rillen.
export const PISTES = [
  { id: 'P1', name: 'Village Run', color: 'blue', width: 46,
    pts: [[-265, 660], [-330, 585], [-300, 500], [-215, 420], [-150, 340], [-95, 262], [-40, 196]] },
  { id: 'P2', name: 'Sunny Side', color: 'red', width: 40,
    pts: [[285, 645], [345, 560], [300, 470], [210, 400], [165, 320], [105, 250], [45, 196]] },
  { id: 'P3', name: 'Middle Way', color: 'blue', width: 52,
    pts: [[-230, 650], [-120, 620], [-20, 560], [20, 470], [0, 380], [10, 290], [0, 200]] },
];

// Lifte: Talstation unten (base) und Bergstation oben (top) als Weltpunkte
// (x, d). Zwei Sessellifte von der Kessel-Öffnung zur Mittelstation;
// weitere Lifte ab der Mittelstation kommen später als Daten dazu.
export const LIFTS = [
  { id: 'L1', name: 'Village Chair', type: 'chair', base: { x: -78, d: 172 }, top: { x: -250, d: 668 }, towers: 9, clearance: 7 },
  { id: 'L2', name: 'Plaza Chair', type: 'chair', base: { x: 78, d: 172 }, top: { x: 262, d: 664 }, towers: 9, clearance: 7 },
];

// Mittellinie als weiche Kurve (Catmull-Rom, ~8 m Stücke): keine Knicke, sonst
// springt der nächste Mittelpunkt in den Kurven und die Piste kippt dort
for (const p of PISTES) {
  const P = p.pts;
  const path = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 8));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      path.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  path.push(P[P.length - 1]);
  p.path = path;
}

// Pisten-Segmente vorbereiten (schnelle Abstandsabfrage)
const SEGS = [];
for (const p of PISTES) {
  for (let i = 0; i < p.path.length - 1; i++) {
    const [ax, ad] = p.path[i];
    const [bx, bd] = p.path[i + 1];
    const dx = bx - ax, dd = bd - ad;
    const len2 = dx * dx + dd * dd;
    SEGS.push({ ax, ad, dx, dd, len2, half: p.width / 2,
      x0: Math.min(ax, bx) - p.width, x1: Math.max(ax, bx) + p.width,
      d0: Math.min(ad, bd) - p.width, d1: Math.max(ad, bd) + p.width });
  }
}

// Raster für schnelle Abfragen: je 40-m-Feld die Segmente in der Nähe (≤ 40 m)
const GRID_CELL = 40;
const GRID = new Map();
const gridKey = (cx, cd) => cx * 100003 + cd;
SEGS.forEach((g, i) => {
  for (let cx = Math.floor((g.x0 - 40) / GRID_CELL); cx <= Math.floor((g.x1 + 40) / GRID_CELL); cx++) {
    for (let cd = Math.floor((g.d0 - 40) / GRID_CELL); cd <= Math.floor((g.d1 + 40) / GRID_CELL); cd++) {
      const k = gridKey(cx, cd);
      if (!GRID.has(k)) GRID.set(k, []);
      GRID.get(k).push(i);
    }
  }
});

/**
 * Lage zur nächsten Piste: { dist: Abstand vom Rand (negativ = auf der Piste),
 * u: seitliche Lage zur Mittellinie (m, mit Vorzeichen) }. Ohne Piste in der
 * Nähe: dist = Infinity.
 */
export function pisteInfo(x, d, out = { dist: Infinity, u: 0, cx: 0, cd: 0 }) {
  out.dist = Infinity; out.u = 0;
  const list = GRID.get(gridKey(Math.floor(x / GRID_CELL), Math.floor(d / GRID_CELL)));
  if (!list) return out;
  for (let j = 0; j < list.length; j++) {
    const g = SEGS[list[j]];
    if (x < g.x0 - 40 || x > g.x1 + 40 || d < g.d0 - 40 || d > g.d1 + 40) continue;
    let t = ((x - g.ax) * g.dx + (d - g.ad) * g.dd) / g.len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = g.ax + g.dx * t, pd = g.ad + g.dd * t;
    const ex = x - px, ed = d - pd;
    const dist = Math.hypot(ex, ed) - g.half;
    if (dist < out.dist) {
      out.dist = dist;
      out.cx = px; out.cd = pd;
      // Vorzeichen: links/rechts der Fahrtrichtung
      out.u = Math.sign(ex * g.dd - ed * g.dx || 1) * Math.hypot(ex, ed);
    }
  }
  return out;
}

/** Abstand zur nächsten Liftachse (m), für freie Schneisen im Wald */
export function liftDist(x, d) {
  let best = Infinity;
  for (const l of LIFTS) {
    const ax = l.base.x, ad = l.base.d, dx = l.top.x - ax, dd = l.top.d - ad;
    let t = ((x - ax) * dx + (d - ad) * dd) / (dx * dx + dd * dd);
    t = t < -0.03 ? -0.03 : t > 1.03 ? 1.03 : t;
    best = Math.min(best, Math.hypot(x - ax - dx * t, d - ad - dd * t));
  }
  return best;
}

/** Abstand zur Kessel-Mitte und wie weit «vorne» (offen) der Punkt liegt */
export function villageRadius(x, d) { return Math.hypot(x - VILLAGE.x, d - VILLAGE.d); }

/** Gelände-Ausschnitt, der gezeichnet wird (Welt: x, z = -d) */
export const AREA = {
  x0: -960,
  x1: 960,
  z0: -1860,
  z1: 220,
  chunk: 240,     // m je Kachel
  seg: 60,        // Raster je Kachel (4 m)
  farStep: 80,    // Ferne (Kulisse): grobes Raster
  farTo: 4200,
};

const _pi = { dist: Infinity, u: 0 };
// Pisten quer waagrecht (Wunsch des Besitzers): wie eine Strasse in den Hang
// gebaut – quer zur Fahrt gleich hoch wie die Mitte, bergab dürfen sie steil sein.
// Daneben eine kurze Böschung (Anschnitt/Aufschüttung) zum natürlichen Hang.
const PISTE_SHOULDER = 13;
const _pc = { dist: Infinity, u: 0, cx: 0, cd: 0 };

/** Höhe des Berges an Weltkoordinaten (x, d). d = -z. */
export function mountainHeight(x, d) {
  const nat = naturalHeight(x, d);
  const pi = pisteInfo(x, d, _pc);
  if (pi.dist >= PISTE_SHOULDER) return nat;
  const cx = pi.cx, cd = pi.cd;
  const hc = naturalHeight(cx, cd);
  // auf der Piste ganz eben quer, an der Böschung weich zum Hang
  const t = Math.min(1, Math.max(0, (pi.dist + 1) / (PISTE_SHOULDER + 1)));
  const k = 1 - t * t * (3 - 2 * t);
  return nat + (hc - nat) * k;
}

/** Natürliches Gelände (ohne die eingebauten Pisten) */
function naturalHeight(x, d) {
  const s = d;                     // d wächst bergwärts (z = -d), wie im übrigen Spiel
  // Grundprofil; hinter dem Kessel bleibt der Talboden flach (der Rand kommt vom Kessel)
  const h0 = s < 0 ? Math.max(profile(s), -6 * smooth(-300, -900, s) - 120 * smooth(-900, -3600, s)) : profile(s);
  // Kessel: flacher Boden, ringsum Wände, nach vorne offen
  const vr = Math.hypot(x - VILLAGE.x, s - VILLAGE.d);
  const cosA = vr > 1 ? (s - VILLAGE.d) / vr : 0;
  const openK = smooth(VILLAGE.open[0], VILLAGE.open[1], cosA);
  const rimT = smooth(VILLAGE.floor, VILLAGE.rim, vr);
  const rimShape = rimT * rimT * (1.6 - 0.6 * rimT);
  const rim = (1 - openK) * VILLAGE.rimH * rimShape * (0.82 + 0.18 * Math.sin(Math.atan2(x, s - VILLAGE.d) * 5 + 0.7))
    + (1 - openK) * 40 * smooth(VILLAGE.rim, VILLAGE.rim + 500, vr);
  // auf dem Kesselboden flach (keine Wellen unter den Häusern), vorne erst ab dem Bergfuss
  const wild = Math.max(smooth(VILLAGE.floor, VILLAGE.floor + 90, vr) * (1 - openK), smooth(200, 320, s));
  if (wild <= 0.001) return h0 + rim;
  const ax = Math.abs(x);
  // Piste in der Nähe? Dort ist der Schnee gewalzt (kleine Formen weg)
  const pi = pisteInfo(x, s, _pi);
  const groom = pi.dist === Infinity ? 0 : 1 - smooth(-6, 22, pi.dist);

  // Talwände links/rechts, weiter draussen die umliegenden Bergketten
  const wall = Math.pow(Math.max(0, (ax - 470) / 600), 1.55) * 150 * smooth(150, 320, s);
  // Bergketten ringsum: mehrere Wellenlängen, damit die Kulisse Zacken hat
  const range = smooth(960, 2300, ax) * (330
    + 130 * Math.sin(s * 0.0016 + 0.6)
    + 80 * Math.sin(x * 0.0021 - 1.1)
    + 95 * Math.sin(x * 0.0061 + s * 0.0011)
    + 60 * Math.sin(x * 0.0123 - s * 0.0041 + 1.7));
  // Weit hinten (hinter dem Gipfel) und unten (hinter dem Dorf) Berge
  const back = smooth(1980, 3200, s) * (260 + 120 * Math.sin(x * 0.0013 + 2.4) + 70 * Math.sin(x * 0.0031));
  const below = smooth(-560, -1700, s) * (170 + 90 * Math.sin(x * 0.0019 - 0.8));

  // Grosse Wellen (300–700 m), Rippen (60–120 m), feines Korn (10–20 m)
  const big = Math.sin(x * 0.0037 + s * 0.0016) * 26
    + Math.cos(s * 0.0031 - x * 0.0013) * 18
    + Math.sin((x * 0.9 + s) * 0.0063 + 2.1) * 9;
  const med = Math.sin(x * 0.0212 - s * 0.0126 + 1.3) * 5.5
    + Math.sin(s * 0.0251 + x * 0.0082) * 4.2
    + Math.cos((x - s) * 0.0173 - 0.4) * 3.4;
  const fine = Math.sin(x * 0.083 + s * 0.061) * 0.5
    + Math.cos(s * 0.097 - x * 0.041) * 0.38;
  // Rinnen (Gullies) in der Falllinie: schmale Einschnitte, nur abschnittsweise
  const gullyMask = smooth(0.3, 0.85, 0.5 + 0.5 * Math.sin(s * 0.0017 + x * 0.0009 + 0.7));
  const gully = -8 * Math.pow(Math.abs(Math.sin(x * 0.021 + s * 0.0031)), 6) * gullyMask;

  // Gipfelregion: gröbere Grate und Zacken (die Silhouette soll nicht rund sein)
  const upper = smooth(1000, 1500, s);
  // Grate in der Falllinie (scharf oben, Rinnen dazwischen) und Zacken an der Silhouette
  const ridgeA = 1 - Math.abs(Math.sin(x * 0.0072 + s * 0.0011 + 0.4));
  const ridgeB = 1 - Math.abs(Math.sin(x * 0.0157 - s * 0.0019 + 2.2));
  const spikes = upper * (95 * ridgeA * ridgeA + 42 * ridgeB * ridgeB - 60
    + 40 * Math.sin(x * 0.0083 + s * 0.0021 + 1.2) + 24 * Math.sin(x * 0.0171 - s * 0.0035));

  // Kuppen/Mulden (nur wo sie liegen, sonst billig)
  let shapes = 0;
  for (let i = 0; i < KNOLLS.length; i++) {
    const k = KNOLLS[i];
    const dx = x - k.x;
    const ds = s - k.s;
    const q2 = (dx * dx + ds * ds) / (k.r * k.r);
    if (q2 < 2.6) shapes += k.h * Math.exp(-q2 * 1.55);
  }

  const rough = (med + fine + gully) * (1 - groom) + spikes * (1 - groom * 0.7) + shapes * (1 - groom * 0.5) + big * (1 - groom * 0.35);
  return h0 + rim + (wall + range + back + below + rough) * wild;
}

/**
 * Höhe des GEZEICHNETEN Geländes (feinste Stufe, 4-m-Raster, gleiche Dreiecke wie
 * terrainfield.js). Weicht vom genauen Höhenfeld um einige cm ab – Spuren und
 * Furchen im Schnee legen sich darauf, sonst verschwinden sie im Netz.
 */
export function renderedHeight(x, d) {
  const cell = AREA.chunk / AREA.seg;
  const fx = (x - AREA.x0) / cell;
  const fz = (-d - AREA.z0) / cell;
  const c = Math.floor(fx), r = Math.floor(fz);
  const u = fx - c, v = fz - r;
  const H = (cc, rr) => mountainHeight(AREA.x0 + cc * cell, -(AREA.z0 + rr * cell));
  if (u + v <= 1) {
    const ha = H(c, r);
    return ha + (H(c + 1, r) - ha) * u + (H(c, r + 1) - ha) * v;
  }
  const hd = H(c + 1, r + 1);
  return hd + (H(c, r + 1) - hd) * (1 - u) + (H(c + 1, r) - hd) * (1 - v);
}

/**
 * Neigung des Berges an (x, d) als Normalenvektor-Komponenten.
 * Wird für die Vertex-Farben (Fels an steilen Flächen) gebraucht.
 */
export function slopeAt(x, d, e = 1.6) {
  const hx = (mountainHeight(x + e, d) - mountainHeight(x - e, d)) / (2 * e);
  const hd = (mountainHeight(x, d + e) - mountainHeight(x, d - e)) / (2 * e);
  return Math.hypot(hx, hd);
}
