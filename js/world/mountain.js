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
  [1020, 510], [1180, 615], [1340, 710], [1500, 795], [1640, 852],
  [1760, 882], [1900, 896], [2150, 860], [2600, 720], [3600, 500],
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
// Das Skigebiet als Daten (Gebiete und Lifte, einfach erweiterbar)
// --------------------------------------------------------------------------
export const AREAS = [
  { id: 'village', name: 'Skidorf', from: -220, to: 210, x0: -460, x1: 460, open: true },
  { id: 'lower', name: 'Lower Mountain', from: 210, to: 760, x0: -900, x1: 900, open: true },
  { id: 'mid', name: 'Mid Mountain', from: 760, to: 1300, x0: -900, x1: 900, open: false },
  { id: 'summit', name: 'Summit', from: 1300, to: 1800, x0: -900, x1: 900, open: false },
];

// Lifte: unten/oben als Weltpunkte (x, d). Gebaut werden sie in Etappe 4 –
// die Daten stehen schon, damit Gebiete und Karte darauf zugreifen können.
export const LIFTS = [
  { id: 'L1', name: 'Village Chair', type: 'chair', bottom: { x: -150, d: 120 }, top: { x: -320, d: 620 }, open: true },
  { id: 'L2', name: 'Plaza Gondola', type: 'gondola', bottom: { x: 120, d: 60 }, top: { x: 240, d: 700 }, open: true },
  { id: 'L3', name: 'North Chair', type: 'chair', bottom: { x: 260, d: 150 }, top: { x: 60, d: 560 }, open: true },
];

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

/** Höhe des Berges an Weltkoordinaten (x, d). d = -z. */
export function mountainHeight(x, d) {
  const s = d;                     // d wächst bergwärts (z = -d), wie im übrigen Spiel
  const h0 = profile(s);
  // Im Dorf bleibt alles flach (keine Wellen unter den Häusern): von der
  // Talsohle hinter dem Dorf bis zum Beginn der Hänge
  const wild = Math.max(smooth(200, 320, s), smooth(-60, -200, s));
  if (wild <= 0.001) return h0;
  const ax = Math.abs(x);

  // Talwände links/rechts, weiter draussen die umliegenden Bergketten
  const wall = Math.pow(Math.max(0, (ax - 420) / 600), 1.55) * 150;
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
  const spikes = upper * (58 * Math.sin(x * 0.0083 + s * 0.0021 + 1.2) + 34 * Math.sin(x * 0.0171 - s * 0.0035));

  // Kuppen/Mulden (nur wo sie liegen, sonst billig)
  let shapes = 0;
  for (let i = 0; i < KNOLLS.length; i++) {
    const k = KNOLLS[i];
    const dx = x - k.x;
    const ds = s - k.s;
    const q2 = (dx * dx + ds * ds) / (k.r * k.r);
    if (q2 < 2.6) shapes += k.h * Math.exp(-q2 * 1.55);
  }

  return h0 + (wall + range + back + below + big + med + fine + gully + spikes + shapes) * wild;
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
