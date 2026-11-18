// ==========================================================================
// lines.js – die Parks (Lines) und ihre Stimmung (Tageszeit, Licht, Farben)
//
// Jede Line hat eigene Features und eine eigene Stimmung. park.js baut
// Gelände und Features aus der gewählten Line, main.js setzt Himmel,
// Sonne, Nebel und Umgebungslicht aus der Stimmung.
// Die Auswahl wird in localStorage gespeichert.
// ==========================================================================

const STORAGE_KEY = 'steezers.line.v1';

/**
 * Stimmungen. Farben als Hex-Zahl.
 * sky: Verlauf (bottom → horizon → mid → top), Sonnenhof (glow), Sterne (0..1), Wolken (0..1),
 *      moon (0..1): statt Sonne steht ein Mond am Himmel (Licht kommt von dort)
 * sun: Richtung (relativ zum Fahrer), Farbe, Stärke
 * ui: Farben für Karten, Parkkarte und Ladebildschirm (CSS)
 */
export const MOODS = {
  day: {
    label: 'Day',
    // klarer Wintertag: Sonne ~38° hoch und seitlich, kräftige Schatten,
    // tiefblauer Himmel, neutral weisses Licht
    sky: { top: 0x0f3f8f, mid: 0x3d78c8, horizon: 0xc6d8e8, bottom: 0xeef1f4, glow: 0xfff4e2, stars: 0, moon: 0, clouds: 0.15 },
    sun: { dir: [-40, 38, 28], color: 0xfff6ea, intensity: 3.1 },
    hemi: { sky: 0x9cc3ea, ground: 0xd9dde1, intensity: 0.85 },
    fog: { color: 0xc4d5e5, near: 160, far: 750 },
    exposure: 0.98,
    ui: { a: '#1E7BE0', b: '#3FD0C9', c: '#BFE3FF', ink: '#0B2244' },
  },
  sunrise: {
    label: 'Sunrise',
    // kurz nach Sonnenaufgang: Sonne ~9° vorne rechts, klares gold-rosa Licht,
    // sehr lange blaue Schatten, Himmel noch kühl, Gipfel leuchten an
    sky: { top: 0x1d3f80, mid: 0x7894c8, horizon: 0xffc58c, bottom: 0xe6d6cc, glow: 0xffb46a, stars: 0, moon: 0, clouds: 0.3 },
    // weniger Füll-Licht und Belichtung, Sonne etwas höher: Gelände bekommt
    // Licht und Schatten statt überall gleich hell (Wunsch des Besitzers)
    sun: { dir: [48, 15, -40], color: 0xffcf9c, intensity: 3.3 },
    hemi: { sky: 0x8aa3d6, ground: 0xb9aea8, intensity: 0.5 },
    fog: { color: 0xd9bfae, near: 150, far: 720 },
    exposure: 0.94,
    lamps: false,
    ui: { a: '#E8505B', b: '#2E3A8C', c: '#FFD3C4', ink: '#1A1430' },
  },
  sunset: {
    label: 'Sunset',
    // Sonnenuntergang: Sonne knapp über dem Horizont vorne links, tiefes
    // Orange, Himmel oben schon violett-blau, erste Lichter gehen an
    sky: { top: 0x1a2a5c, mid: 0x6a679f, horizon: 0xf3965a, bottom: 0x4a4466, glow: 0xff8a45, stars: 0.2, moon: 0, clouds: 0.38 },
    sun: { dir: [-62, 6, -66], color: 0xff9e62, intensity: 2.3 },
    hemi: { sky: 0x7a80b4, ground: 0x9a8086, intensity: 0.58 },
    fog: { color: 0xa98e98, near: 120, far: 640 },
    exposure: 0.86,
    lamps: true,
    ui: { a: '#FF8A3D', b: '#7A5BC7', c: '#FFD2A1', ink: '#2A1A3A' },
  },
  night: {
    label: 'Night',
    // Dunkler Himmel, viele Sterne, grosser Mond vor dem Fahrer; kaltes Mondlicht,
    // die Piste ist mit Flutlicht-Laternen beleuchtet
    sky: { top: 0x02050f, mid: 0x081430, horizon: 0x1c2c4c, bottom: 0x10182c, glow: 0xdde6ff, stars: 2, moon: 1, clouds: 0 },
    sun: { dir: [-20, 30, -80], color: 0xb4c4ff, intensity: 0.32 }, // über dem Tal: beim Fahren im Bild, nicht zu flach
    hemi: { sky: 0x3f5490, ground: 0x1a2238, intensity: 1.4 },
    fog: { color: 0x101a30, near: 70, far: 430 },
    exposure: 1.6,
    lamps: true,
    ui: { a: '#4C6BFF', b: '#0E1636', c: '#E6ECFF', ink: '#05081A' },
  },
};

// Skihalle: Tageslicht fällt durch das Glasdach (hoch, weich), helles Innenlicht,
// leichter Hallendunst statt Bergnebel. Nicht aufzählbar (nur für die Halle).
Object.defineProperty(MOODS, 'hall', {
  enumerable: false,
  value: {
    label: 'Hall',
    // Abenddämmerung draussen (durchs Glasdach), drinnen gedämpft und warm –
    // wie der erste Stand, nur ganz wenig heller (Wunsch des Besitzers)
    sky: { top: 0x16203d, mid: 0x3d3f63, horizon: 0xd88a5e, bottom: 0x24242e, glow: 0xffb27a, stars: 0.3, moon: 0, clouds: 0.25 },
    sun: { dir: [-55, 16, 35], color: 0xffa868, intensity: 1.35 },
    hemi: { sky: 0x5c6582, ground: 0x2e2f37, intensity: 0.9 },
    fog: { color: 0x3c3a46, near: 110, far: 520 },
    exposure: 1.16,
    noSnow: true,
    ui: { a: '#E39A5E', b: '#2A2F45', c: '#F3E3D3', ink: '#14161F' },
  },
});

// City Air: Nacht über der Stadt – warmer Lichtschein am Horizont, weite Sicht
// (wenig Nebel), Flutlicht auf der Rampe. Nicht aufzählbar (nur für City Air).
Object.defineProperty(MOODS, 'city', {
  enumerable: false,
  value: {
    label: 'City night',
    sky: { top: 0x03060f, mid: 0x0c1428, horizon: 0x3a3442, bottom: 0x141622, glow: 0xffc7a0, stars: 0.5, moon: 1, clouds: 0 },
    sun: { dir: [-35, 22, -80], color: 0xc4d0ff, intensity: 0.75 },   // Mondlicht von schräg vorne: Rillen gut sichtbar
    hemi: { sky: 0x3f5490, ground: 0x2a2630, intensity: 0.95 },
    fog: { color: 0x1a1c28, near: 160, far: 1100 },
    exposure: 1.36,
    lamps: true,
    ui: { a: '#4C6BFF', b: '#0E1636', c: '#E6ECFF', ink: '#05081A' },
  },
});

// Alte Stimmungen (gespeicherte und geteilte Parks) → nächste Tageszeit.
// Nicht aufzählbar: Auswahl und Listen zeigen nur die vier neuen.
export const MOOD_ALIAS = { golden: 'sunset', dusk: 'sunset', bluebird: 'day' };
for (const [old, key] of Object.entries(MOOD_ALIAS)) {
  Object.defineProperty(MOODS, old, { value: MOODS[key], enumerable: false });
}
/** Gültiger Stimmungs-Schlüssel (alte Namen werden umgeschrieben) */
export function canonicalMood(key) {
  if (MOOD_ALIAS[key]) return MOOD_ALIAS[key];
  return Object.prototype.hasOwnProperty.call(MOODS, key) && Object.keys(MOODS).includes(key) ? key : 'day';
}

/**
 * Die Lines. d = Meter ab Start (bergab), x = seitlicher Versatz zur
 * Pistenmitte (für Lanes nebeneinander). Jede Line hat ihren eigenen
 * Charakter: Breite, Grundneigung, Kurven und Ränder.
 *   width  Pistenbreite (m)
 *   slope  Grundgefälle (m pro m)
 *   curve  Kurven der Pistenmitte: [Amplitude m, Wellenlänge m, Phase]
 *   sides  'trees' (Wald dicht am Rand), 'bowl' (Schneewände), 'open' (weit, wenig Bäume)
 *   lift   Seite des Lifts (-1 links, 1 rechts)
 *   liftType 'chair' (Sessellift, Standard) oder 'tbar' (Schlepplift)
 *   inrun  [von, bis, Gefälle]: langer, steiler Anlauf (Schanze)
 */
export const K = {
  XS: { height: 0.9, length: 3.5, width: 6, landing: 24, speed: 9 },
  S: { height: 1.3, length: 4.5, width: 7, landing: 32, speed: 11.5 },
  M: { height: 2.1, length: 6.5, width: 9, landing: 44, speed: 13.8 },
  L: { height: 3.2, length: 9, width: 11, landing: 52, speed: 15 },
  XL: { height: 3.8, length: 10, width: 12, landing: 60, speed: 16 },
  XXL: { height: 4.6, length: 12, width: 14, landing: 70, speed: 17 },
  MEGA: { height: 5.4, length: 14, width: 16, landing: 82, speed: 18.2 },
  GIANT: { height: 8, length: 20, width: 20, landing: 150, speed: 21, landSlope: 0.72, knuckle: 7, curve: 1.45, maxSpeed: 23 },
  // Big Air (Park 04): XXXXXL – gleiche Kicker-Form, nur grösser (Absprung ~10.5 m)
  // City Air: kein Tempolimit, langer Table (gap 40 m) – man fliegt weit (Wunsch des Besitzers)
  TITAN: { height: 10.5, length: 26, width: 24, landing: 160, speed: 30, landSlope: 0.76, knuckle: 9, curve: 1.45, gap: 40 },
};
export const kicker = (id, num, name, size, lip, x = 0, extra = {}) => ({ id, type: 'kicker', num, name, lip, x, ...K[size], ...extra });
export const rail = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'rail', num, name, start, length, height: 0.85, x, ...extra });
export const box = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'box', num, name, start, length, height: 0.55, width: 0.7, x, ...extra });
export const tube = (id, num, name, start, length, x = 0, extra = {}) => ({ id, type: 'tube', num, name, start, length, height: 0.78, radius: 0.32, x, ...extra });
// Baumstamm: liegt flach im Schnee (Rail aus Holz, ohne Böcke und Rampe)
export const log = (id, num, name, start, length, x = 0, extra = {}) => rail(id, num, name, start, length, x, { log: true, height: 0.42, radius: 0.17, ...extra });
// Bank: Steilkurve, Wand auf der Seite side (-1 links, 1 rechts), Höhe am Rand
export const bank = (id, start, length, side = 'auto', height = 3) => ({ id, type: 'bank', num: '', name: 'Bank', start, length, side, height, x: 0 });
// Deck: erhöhte Schneeplattform mit Geländern (Rampe hoch, flach, Kante hinten)
export const deck = (id, start, length, x = 0, extra = {}) => ({ id, type: 'deck', num: '', name: 'Deck', start, length, height: 1.3, width: 5, x, ...extra });
// Rail auf einem Deck: startet auf der Plattform (Höhe über dem Hang inkl. Deck)
// und führt über die Kante nach unten
export const deckRail = (id, num, name, start, length, x, deckH = 1.3, extra = {}) => rail(id, num, name, start, length, x, {
  onDeck: true, profile: [[0, deckH + 0.5], [0.42, deckH + 0.5], [1, 0.7]], ...extra,
});

// Jib-Formen (Höhe der Oberkante über dem Hang an Anteil t der Länge)
export const KINK_DOWN = [[0, 1.0], [0.45, 1.0], [1, 0.35]];                 // flach, dann runter
export const DOWN_FLAT_DOWN = [[0, 1.2], [0.3, 0.8], [0.65, 0.8], [1, 0.3]];  // runter, flach, runter
export const A_FRAME = [[0, 0.5], [0.5, 1.1], [1, 0.45]];                     // rauf und runter
export const RAINBOW = [[0, 0.55], [0.22, 0.95], [0.5, 1.08], [0.78, 0.95], [1, 0.55]];
// Kicker-to-Rail: eigener kleiner Kicker mit Lücke vor einer hohen Rail
export const LAUNCH = (h = 1.5) => ({ launch: { h, len: 3.2 + h * 1.4, gap: 1.6 + h * 0.6 } });
// Runde Rail (Regenbogen) mit vielen Stützpunkten
export const ROUND = [[0, 0.62], [0.15, 0.9], [0.3, 1.08], [0.5, 1.16], [0.7, 1.08], [0.85, 0.9], [1, 0.62]];
export const THIN = { radius: 0.032 };
export const FAT = { radius: 0.09, height: 0.9 };
export const MEGA_FAT = { radius: 0.17, height: 0.95, friction: 0.9 };   // richtig dicke Rohre (Mega-Rails), bremsen mehr (Tempo bleibt in der Line konstant)
// Erhöhung für Jibs (Timberline): gekantet, ohne Geländer
const PAD_D = 730;   // Jib-Garten nach der Spine-Landung (Timberline neu)
const PAD_H = 2.7;   // etwas tiefer (Wunsch des Besitzers)
const PAD = { height: PAD_H, width: 4.6, sharp: true, noFence: true, ramp: 15, backLand: true };   // normale Auffahrt; jeder Jib hat seinen eigenen Step oben auf der Erhöhung
// Erhöhung für Jibs (Skyline): wie in Timberline gekantet, Höhe je Reihe
// Glasshouse: kleine Hügel mit Rail (gekantet, ohne Geländer)
const GH_HILL = { width: 4.4, sharp: true, noFence: true, ramp: 12, backLand: true };
const SKY_PAD = { width: 4.6, sharp: true, noFence: true, ramp: 15, backLand: true };
export const WIDE = { width: 1.4 };
export const NARROW = { width: 0.4 };

// Eingebaute Maps: werden gerade komplett neu gebaut (Wald-Run, Halfpipe,
// Big Mountain …). Bis dahin nur ein leerer Übungshang, damit das Spiel startet.
// Community- und eigene Parks (Park Builder) sind davon nicht betroffen.
// Eingebaute Maps (werden nach und nach neu gebaut). Community- und eigene
// Parks (Park Builder) sind davon nicht betroffen.
export const LINES = [
  {
    // Wald-Run: flowiger Weg durch einen grossen Tannenwald bei Sonnenaufgang.
    // Bauminseln mitten im Weg, Banks in den Kurven, steile Abschnitte,
    // Baumstämme, verschiedene Rails (auch Rail-zu-Rail), Kicker, Deck-Finale.
    // Spuren: links x ≈ -5, Mitte 0, rechts x ≈ 5
    id: 'timberline',
    photo: 'assets/parks/timberline.jpg',   // Foto für die Park-Wand
    num: '01',
    name: 'Timberline',
    mood: 'sunrise',
    style: 'Forest run',
    level: 'Medium',
    alt: 2050,
    desc: 'Forest run at sunrise built into the terrain: jumps sit on natural edges with long landings down the slope. Three lines side by side all the way – long high rails, tubes, step-ups, a hip and a spine, a raised jib garden, the metal ball and three twin-kicker drops to the finish.',
    // Neu gebaut (Plan des Besitzers): alles im Gelände – Absprünge an
    // natürlichen Kanten, die Landung ist der lange Steilhang dahinter. Fast
    // immer drei Sachen nebeneinander (links x -8, Mitte 0, rechts x 8), immer
    // Gefälle (Tempo und Flow), mehrere kleine Bauminseln zwischen den Spuren.
    width: 26,
    slope: 0.22,
    curve: [[30, 620, 0.6], [8, 260, 2.2]],
    sides: 'forest',
    lift: -1,
    finish: 1415,
    end: 1505,
    // Start steil für Tempo; die Drops entstehen an den Gelände-Kickern (lange
    // steile Landungen); flaches Stück oben an der Kante bei der Metallkugel
    steeps: [[6, 16, 0.08, 4], [20, 62, 0.4, 8], [874, 887, 0.12, 3]],
    wide: [[250, 345, 17, 14], [345, 585, 15.5, 10], [970, 1385, 15, 15]],
    islands: [
      // zwischen den Spuren, kleine Inseln (r = Radius)
      ...[100, 122].flatMap((d) => [{ d, x: -4.2, r: 1.7 }, { d, x: 4.2, r: 1.7 }]),
      // Bauminseln-Abschnitt: näher zur Mitte, kleiner (Abstand zu Rails/Tubes)
      ...[352, 378, 470, 500, 530, 560].flatMap((d) => [{ d, x: -3.6, r: 1.4 }, { d, x: 3.6, r: 1.4 }]),
      ...[985, 1115, 1245].map((d) => ({ d, x: 0, r: 2 })),
    ],
    features: [
      // --- 0 gleich nach dem Start: hohe Rail in der Mitte im steilen Starthang (Wunsch des Besitzers)
      rail('r0', '01', 'Start Rail', 34, 28, 0, { ...MEGA_FAT, height: 1.4, keepSlope: true }),
      // --- 1 Einstieg: lange hohe Rail | kleiner Gelände-Kicker in den ersten Drop | lange Tube
      rail('r1', '02', 'Long Rail', 85, 42, -8, { height: 1.2 }),
      kicker('k1', '03', 'Drop Kicker', 'S', 152, 0, { terrain: true }),
      // Landung des ersten Kickers: lange Tube im Hang, mit Lücke nach der Kante (Wunsch des Besitzers)
      tube('t1b', '04', 'Landing Tube', 164, 40, 0, { radius: 0.45, height: 0.8, noStep: true, keepSlope: true }),
      tube('t1', '05', 'Long Tube', 85, 42, 8, { radius: 0.42, height: 0.95 }),
      // --- 2 Kante: Kicker auf Mega-Rail | Gelände-Kicker | Hip zum Waldrand
      rail('r2', '06', 'Kicker to Mega Rail', 255, 34, -8, { ...MEGA_FAT, height: 1.9, ...LAUNCH(1.4) }),
      kicker('k2', '07', 'Edge Kicker', 'M', 292, -1, { terrain: true }),
      kicker('k3', '08', 'Hip', 'M', 285, 7, { hip: 12 }),   // springt Richtung Waldrand
      // --- 3 Bauminseln: Rail-Line | Step-up | Tube-Line (abwechslungsreich,
      // genug Abstand, Übergänge mit Lücke in der Mitte – Wunsch des Besitzers)
      rail('r3', '09', 'Down Rail', 352, 20, -9.5, { ...MEGA_FAT, height: 1.5, drop: 0.5 }),
      rail('r4', '10', 'Gap Kink Rail', 375, 24, -9.5, { ...MEGA_FAT, noStep: true, profile: [[0, 0.75], [0.4, 0.75], [1, 0.3]] }),
      rail('r5', '11', 'C-Rail', 435, 26, -9.5, { ...FAT, height: 1.0, bend: 2.2 }),
      rail('r7', '12', 'Transfer A', 540, 14, -9.5, { ...MEGA_FAT, height: 1.2 }),
      rail('r7b', '13', 'Transfer B', 557, 14, -9.5, { ...MEGA_FAT, height: 0.85, noStep: true }),
      kicker('k4', '14', 'Step-up', 'M', 410, 0, { stepUp: true }),
      tube('t2', '15', 'Down Tube', 358, 22, 9.5, { radius: 0.42, height: 1.25, drop: 0.45 }),
      tube('t3', '16', 'Gap Tube', 383, 18, 9.5, { radius: 0.42, height: 0.6, noStep: true }),
      tube('t4', '17', 'Kink Tube', 440, 24, 9.5, { radius: 0.42, profile: KINK_DOWN }),
      tube('t5', '18', 'Long Tube', 545, 30, 9.5, { radius: 0.42, height: 1.0 }),
      // --- 4 zweite Kante: Sprung auf einen Hügel mit Rail | Spine | Kicker auf Tube
      kicker('k5', '19', 'Step-up Rail', 'S', 615, -8, { stepUp: { deck: 22, up: 0.5 } }),
      rail('r8', '20', 'Hill Rail', 622, 19, -8, { ...MEGA_FAT, height: 0.8, followGround: true, noStep: true }),
      kicker('k6', '21', 'Spine', 'L', 638, 0, { spine: true }),
      tube('t6', '22', 'Kicker to Tube', 620, 30, 8, { radius: 0.42, height: 1.6, ...LAUNCH(1.2) }),
      // --- 5 Jib-Garten: drei grosse Jibs, jeder auf einer eigenen gekanteten Erhöhung
      deck('p1', PAD_D, 34, -8.5, PAD),
      tube('t7', '23', 'Kink Gap Tube', PAD_D + 4.5, 27, -8.5, { radius: 0.45, parts: 2, gap: 3, padH: PAD_H,
        profile: [[0, PAD_H + 1.25], [0.448, PAD_H + 1.25], [0.552, PAD_H + 0.95], [1, PAD_H + 0.55]] }),
      deck('p2', PAD_D, 31, 0, PAD),
      rail('r9', '24', 'Rainbow Rail', PAD_D + 4.5, 24, 0, { ...MEGA_FAT, padH: PAD_H,
        profile: [[0, PAD_H + 1.0], [0.15, PAD_H + 1.45], [0.3, PAD_H + 1.78], [0.5, PAD_H + 1.92], [0.7, PAD_H + 1.78], [0.85, PAD_H + 1.45], [1, PAD_H + 1.0]] }),
      deck('p3', PAD_D, 34, 8.5, PAD),
      rail('r10', '25', 'Gap Rail', PAD_D + 4.5, 27, 8.5, { ...MEGA_FAT, parts: 2, gap: 3.5, padH: PAD_H,
        profile: [[0, PAD_H + 1.3], [0.44, PAD_H + 1.3], [0.56, PAD_H + 0.65], [1, PAD_H + 0.65]] }),
      // --- 6 Kante mit der Metallkugel: Drop-Kicker | Up-Tube und Kugel | Drop-Kicker
      kicker('k7', '26', 'Drop Kicker', 'S', 888, -8, { terrain: true }),
      tube('t8', '27', 'Up Tube', 860, 14, 0, { radius: 0.36, profile: [[0, 0.6], [1, 3.4]] }),
      { id: 'b1', type: 'ball', num: '28', name: 'Metal Ball', d: 881, start: 879, length: 4, x: 0, radius: 1.9, sink: 0.5 },
      kicker('k8', '29', 'Drop Kicker', 'M', 888, 8, { terrain: true }),
      // --- 7 Finale: drei Kanten mit je zwei Gelände-Kickern (klein und gross),
      // weit auseinander (Wunsch des Besitzers), dazwischen eine Bauminsel
      kicker('k9', '30', 'Twin Kicker', 'M', 1030, -7.5, { terrain: true }),
      kicker('k10', '31', 'Twin Kicker', 'L', 1030, 7.5, { terrain: true }),
      kicker('k11', '32', 'Twin Kicker', 'L', 1160, -7.5, { terrain: true }),
      kicker('k12', '33', 'Twin Kicker', 'XL', 1160, 7.5, { terrain: true }),
      kicker('k13', '34', 'Twin Kicker', 'XL', 1290, -7.5, { terrain: true }),
      kicker('k14', '35', 'Twin Kicker', 'MEGA', 1290, 7.5, { terrain: true }),
    ],
  },
  {
    // Big-Air-Park über der Baumgrenze bei Sonnenuntergang: Start vom Turm,
    // Warm-up, drei Lines nach Schwierigkeit (blau/rot/schwarz), Step-down,
    // zwei Mega-Kicker und der Giant als Big Air vor dem Ziel
    id: 'skyline',
    photo: 'assets/parks/skyline.jpg',   // Foto für die Park-Wand
    num: '02',
    name: 'Skyline',
    mood: 'sunset',
    style: 'Big air park',
    level: 'Hard',
    alt: 2680,
    desc: 'Open park above the tree line at sunset: drop in from the start tower into three rows of jibs on raised platforms – rails, boxes and tubes, three lines side by side, each row higher than the last. Then the slope gets steep for three mega kickers to the finish.',
    // Neu (Plan des Besitzers): oben Jibs, vor allem auf Erhöhungen – drei
    // Reihen mit je drei Lines nebeneinander (x -12 / 0 / 12), jede Reihe
    // höher; dann wird es steil und es kommen drei Mega-Kicker.
    width: 32,
    slope: 0.22,
    curve: [[18, 900, 0.3]],
    sides: 'open',
    lift: -1,
    finish: 1010,
    end: 1100,
    // steiler Drop-in vom Startturm, flacher Teil für die Jibs, ab 430 steil
    steeps: [[8, 52, 0.45, 8], [420, 990, 0.32, 30]],
    wide: [[60, 400, 19.5, 18]],
    features: [
      // --- Erhöhungen 1 (1.6 m): lange flache Rail | breite Box | Tube
      deck('p1a', 85, 56, -12, { ...SKY_PAD, height: 1.6 }),
      rail('j1', '01', 'Flat Rail', 89.5, 46, -12, { ...MEGA_FAT, padH: 1.6, profile: [[0, 2.5], [1, 2.5]] }),
      deck('p1b', 85, 56, 0, { ...SKY_PAD, height: 1.6 }),
      rail('j2', '02', 'Down Flat Down', 89.5, 46, 0, { ...MEGA_FAT, padH: 1.6, profile: [[0, 2.7], [0.3, 2.35], [0.7, 2.35], [1, 2.0]] }),
      deck('p1c', 85, 56, 12, { ...SKY_PAD, height: 1.6 }),
      tube('j3', '03', 'Platform Tube', 89.5, 46, 12, { radius: 0.45, padH: 1.6, profile: [[0, 2.45], [1, 2.45]] }),
      // --- Erhöhungen 2 (2.2 m): Rainbow-Rail | Knick-Tube | Gap-Rail
      deck('p2a', 205, 56, -12, { ...SKY_PAD, height: 2.2 }),
      rail('j4', '04', 'Rainbow Rail', 209.5, 46, -12, { ...MEGA_FAT, padH: 2.2,
        profile: [[0, 3.1], [0.15, 3.5], [0.3, 3.8], [0.5, 3.95], [0.7, 3.8], [0.85, 3.5], [1, 3.1]] }),
      deck('p2b', 205, 56, 0, { ...SKY_PAD, height: 2.2 }),
      tube('j5', '05', 'Kink Tube', 209.5, 46, 0, { radius: 0.45, padH: 2.2,
        profile: [[0, 3.4], [0.45, 3.4], [1, 2.75]] }),
      deck('p2c', 205, 56, 12, { ...SKY_PAD, height: 2.2 }),
      rail('j6', '06', 'Gap Rail', 209.5, 46, 12, { ...MEGA_FAT, parts: 2, gap: 3.5, padH: 2.2,
        profile: [[0, 3.45], [0.44, 3.45], [0.56, 2.8], [1, 2.8]] }),
      // --- Erhöhungen 3 (2.8 m): Down-Rail | Rainbow-Box | Gap-Tube
      deck('p3a', 325, 56, -12, { ...SKY_PAD, height: 2.8 }),
      rail('j7', '07', 'Down Rail', 329.5, 46, -12, { ...MEGA_FAT, padH: 2.8, profile: [[0, 4.1], [1, 3.4]] }),
      deck('p3b', 325, 56, 0, { ...SKY_PAD, height: 2.8 }),
      tube('j8', '08', 'A-Frame Tube', 329.5, 46, 0, { radius: 0.45, padH: 2.8,
        profile: [[0, 3.5], [0.5, 4.1], [1, 3.5]] }),
      deck('p3c', 325, 56, 12, { ...SKY_PAD, height: 2.8 }),
      tube('j9', '09', 'Gap Tube', 329.5, 46, 12, { radius: 0.45, parts: 2, gap: 3, padH: 2.8,
        profile: [[0, 4.05], [0.45, 4.05], [0.55, 3.7], [1, 3.7]] }),
      // --- steil: drei Mega-Kicker (voller Anlauf, Landung + Auslauf dazwischen)
      kicker('m1', '10', 'Mega Kicker', 'MEGA', 520, 0),
      kicker('m2', '11', 'Mega Kicker', 'MEGA', 700, 0),
      kicker('m3', '12', 'Mega Kicker', 'MEGA', 880, 0),
    ],
  },
  {
    // Slopestyle-Contest an einem Snow-Festival (Plan des Besitzers): Drop-in,
    // Jibs in drei Spuren, Treppen-Rail, Terrassen-Tube, Rainbow, Gap über
    // den Festival-Weg, Steilkurve, drei Kicker-Paare (links kleiner, rechts
    // grösser). Daneben Bühne, Truss-Tore, Zelte, Food-Trucks, Riesenrad.
    id: 'glasshouse',
    photo: 'assets/parks/glasshouse.jpg',
    num: '03',
    name: 'Glasshouse',
    mood: 'hall',
    style: 'Indoor park',
    level: 'Medium',
    alt: 1850,
    desc: 'Indoor park in a giant ski hall: a jib garden with small hills and rails, sky-high rails and a snake rail with their own kickers, a metal ball to jump onto, a stair rail, a kicker onto a gap tube and a mega rainbow, then twin kickers on shared hills M (with an up tube between them) – XL – XXL straight into the finish.',
    width: 24,
    slope: 0.23,
    curve: [[16, 820, 0.4]],
    sides: 'open',
    treeDensity: 0,     // in der Halle keine Bäume
    lift: 1,            // Sessellift (Schlepplift war fehlerhaft)
    finish: 1120,   // nach den XXL-Kickern gleich ins Ziel
    end: 1210,
    // Neubau (Plan mit dem Besitzer): Jib-Garten im Zickzack mit viel Luft,
    // verschiedene Sachen (Hügel mit Rails, Sky-Rails, Schlangen-Rail, Kugel,
    // Treppe, Kicker auf Gap-Tube), Mega-Rainbow, Kicker-Paare M – XL – XXL, Ziel
    steeps: [[6, 70, 0.3, 30], [90, 640, 0.2, 14], [670, 1110, 0.24, 14]],
    // nach den XXL-Landungen wieder normal breit: sonst führt das Liftseil
    // von der Talstation schräg durchs Zieltor
    wide: [[80, 645, 25, 14], [670, 1080, 24, 12]],
    // Riesige Skihalle (Wunsch des Besitzers, Variante A): Glasdach, Galerien mit Shops und Café
    hall: { from: -70, to: 1240, off: 7, offLift: 24, height: 22, rise: 9, bay: 12, bridges: [290, 700] },
    features: [
      // --- Start: Rail in der Mitte im Drop-in, daneben frei für Tempo
      rail('r0', '01', 'Start Rail', 30, 26, 0, { ...MEGA_FAT, height: 1.3, keepSlope: true }),
      // --- Jib-Garten: zwölf gute Sachen, im Zickzack links / Mitte / rechts
      // verteilt (lange Jibs, alle ~50 m eine, in derselben Spur mindestens ~25–30 m Luft) – man kann
      // eine Line durch den ganzen Park fahren oder sich eine Sache aussuchen
      deck('e1', 95, 46, -14, { ...GH_HILL, height: 1.6 }),
      rail('r1', '02', 'Flat Rail', 99.5, 36, -14, { ...MEGA_FAT, padH: 1.6, profile: [[0, 2.5], [1, 2.5]] }),
      rail('r2', '03', 'Sky Rail', 150, 44, 14, { ...MEGA_FAT, height: 2.2, ...LAUNCH(1.6) }),
      rail('r3', '04', 'Snake Rail', 200, 61, 0, { ...MEGA_FAT, height: 2.1, bend: 1.5, waves: 3, lead: 16, straightStart: true, straightEnd: true, ...LAUNCH(1.5) }),
      // Metallkugel mit eigenem kleinem Absprung davor
      kicker('kb', '05', 'Ball Kicker', 'XS', 230, -14),
      { id: 'b1', type: 'ball', num: '06', name: 'Metal Ball', d: 250, start: 248, length: 4, x: -14, radius: 1.9, sink: 0.5 },
      deck('e2', 280, 3, 14, { ...GH_HILL, height: 1.6, ramp: 10 }),
      rail('r4', '07', 'Stair Rail', 284.5, 28, 14, { ...FAT, padH: 1.6, stairs: true,
        profile: [[0, 1.6 + 0.9], [0.15, 1.6 + 0.75], [1, 0.75]] }),
      // Kicker auf eine Tube mit Lücke: wer weit genug fliegt, landet auf der
      // Tube – sie geht rauf, hat oben eine Lücke und geht wieder runter
      tube('t2', '08', 'Kicker to Gap Tube', 300, 42, 0, { radius: 0.45, parts: 2, gap: 3,
        launch: { h: 1.5, len: 5.5, gap: 5.5 }, profile: [[0, 1.4], [0.46, 2.4], [0.54, 2.4], [1, 1.0]] }),
      rail('r5', '09', 'Sky Kink', 330, 44, -14, { ...MEGA_FAT, ...LAUNCH(1.6), profile: [[0, 2.2], [0.5, 2.2], [1, 1.4]] }),
      // Highlight: Mega-Rainbow auf dem grossen Hügel, allein in der Mitte
      deck('e4', 385, 46, 0, { ...GH_HILL, height: 2.7, width: 4.8, ramp: 15 }),
      rail('r9', '10', 'Mega Rainbow', 389.5, 36, 0, { ...MEGA_FAT, padH: 2.7,
        profile: [[0, 2.7 + 1.0], [0.15, 2.7 + 1.4], [0.3, 2.7 + 1.68], [0.5, 2.7 + 1.8], [0.7, 2.7 + 1.68], [0.85, 2.7 + 1.4], [1, 2.7 + 1.0]] }),
      deck('e7', 430, 48, 14, { ...GH_HILL, height: 1.6 }),
      rail('r11', '11', 'Gap Rail', 434.5, 38, 14, { ...MEGA_FAT, parts: 2, gap: 3.5, padH: 1.6,
        profile: [[0, 1.6 + 1.3], [0.45, 1.6 + 1.3], [0.55, 1.6 + 0.7], [1, 1.6 + 0.7]] }),
      rail('r6', '12', 'Sky Rail XL', 520, 48, -14, { ...MEGA_FAT, height: 2.4, ...LAUNCH(1.8) }),
      deck('e6', 560, 48, 0, { ...GH_HILL, height: 2.0 }),
      tube('t3', '13', 'Kink Gap Tube', 564.5, 38, 0, { radius: 0.45, parts: 2, gap: 3, padH: 2.0,
        profile: [[0, 2.0 + 1.1], [0.46, 2.0 + 1.1], [0.54, 2.0 + 0.8], [1, 2.0 + 0.5]] }),
      tube('t1', '14', 'A-Frame Tube', 600, 34, 14, { radius: 0.42, profile: [[0, 0.6], [0.5, 1.25], [1, 0.55]] }),
      // --- Kicker: je zwei auf einem gemeinsamen Hügel (wie Timberline).
      // M, dann grösser: XL und XXL. Auf dem ersten Hügel in der Mitte eine
      // Up-Tube: beginnt im Boden, steigt über die Auffahrt bis zur Kante (in die Luft)
      kicker('k1', '15', 'Twin Kicker M', 'M', 720, -9, { hillX: 0, hillWiden: 9 }),
      tube('t7', '16', 'Up Tube', 698, 22, 0, { radius: 0.36, followGround: true, noStep: true, profile: [[0, -0.25], [0.25, 0.25], [1, 1.4]] }),
      kicker('k2', '17', 'Twin Kicker M', 'M', 720, 9, { noHill: true }),
      kicker('k3', '18', 'Twin Kicker XL', 'XL', 850, -10, { hillX: 0, hillWiden: 10 }),
      kicker('k4', '19', 'Twin Kicker XL', 'XL', 850, 10, { noHill: true }),
      kicker('k5', '20', 'Twin Kicker XXL', 'XXL', 985, -11, { hillX: 0, hillWiden: 11 }),
      kicker('k6', '21', 'Twin Kicker XXL', 'XXL', 985, 11, { noHill: true }),
    ],
  },
  {
    // City Air (Plan des Besitzers): City Big Air in einer modernen Schweizer
    // Stadt, nachts mit hohen Flutlichtmasten. Nur ein XXXXXL-Kicker auf einem
    // Stahlgerüst, Start vom Turm, lange Landung, Tribünen, Lift wieder hoch.
    id: 'bigair',
    num: '04',
    name: 'City Air',
    mood: 'city',
    style: 'City big air',
    level: 'Pro',
    alt: 1600,
    desc: 'A big air in the middle of the city: drop in from the scaffold tower under the floodlights, hit the biggest kicker in Steezers and stomp it in front of the crowd. Go big.',
    width: 40,
    slope: 0.2,
    curve: [],
    sides: 'open',
    treeDensity: 0,
    lift: -1,
    inrun: [12, 215, 0.55],   // Anlauf etwas kürzer (Wunsch des Besitzers)
    finish: 428,          // ×1.35 → 578 m: direkt am Ende der Landung (Kicker wird nicht gestreckt)
    end: 468,
    city: { from: -160, to: 1000, keep: 0.85 },
    liftType: 'elevator',  // statt Sessellift: Aufzug seitlich am Gerüst beim Start
    noArch: true,          // kein Zielbogen, dafür Zuschauer
    lampStrength: 0.42,    // Flutlicht auf der Rampe (nicht überbelichtet)
    features: [
      kicker('k1', '01', 'Big Air Kicker', 'TITAN', 275, 0),
    ],
  },
  {
    // Test-Park (nur Test-Link): neue Formen ausprobieren, bevor sie in eine
    // echte Map kommen (Wunsch des Besitzers: alles sauber gekantet, breite
    // Tische, lange gerade Anfahrten). Kicker-Form bleibt, nur breiter.
    id: 'shapelab',
    testOnly: true,
    num: '05',
    name: 'Shape Lab',
    mood: 'day',
    style: 'Test park',
    level: 'Medium',
    alt: 2200,
    desc: 'Test park to plan new parks: three lines side by side – kicker line on the left, rail line in the middle (on the ground and on platforms), specials on the right. Every obstacle has a number.',
    slope: 0.22,
    curve: [],          // ganz gerade: lange, gerade Anfahrten
    crispWalls: true,   // Wände von Hügeln und Erhöhungen bis zum Boden kantig
    roundTables: true,  // Tisch und Landung als ein glatter Hügel (Tisch steigt leicht an)
    sides: 'open',
    lift: -1,
    finish: 1010,
    end: 1080,
    width: 80,          // sehr breit: drei Lines nebeneinander (Wunsch des Besitzers)
    steeps: [[6, 16, 0.08, 4], [20, 50, 0.35, 8]],
    // Muster-Park zum Planen (Wunsch des Besitzers): drei Lines nebeneinander,
    // jedes Hindernis mit Nummer.
    //   links  (x -40 … -9)  A · Kicker-Line
    //   Mitte  (x -1 / 9)    B · Rail-Line (am Boden und auf Erhöhungen)
    //   rechts (x 26)        C · Specials
    // Kicker verändern den Hang über die ganze Breite (Anlauf flacher, Landung
    // steil): Rails und Specials liegen darum auf den ruhigen Stücken zwischen
    // den Kicker-Reihen, nach jeder Reihe geht es für alle eine Stufe runter.
    features: [
      // ----- Stück 0 (55–128) -----
      rail('b1', '11', 'Flat Rail', 60, 24, -1, { ...MEGA_FAT, height: 1.0 }),
      rail('b2', '12', 'Down Rail', 60, 24, 9, { ...MEGA_FAT, profile: [[0, 1.3], [1, 0.5]] }),
      rail('b3', '13', 'Kink Rail', 96, 24, -1, { ...MEGA_FAT, profile: [[0, 1.1], [0.45, 1.1], [1, 0.4]] }),
      rail('b4', '14', 'Rainbow Rail', 96, 22, 9, { ...MEGA_FAT, profile: [[0, 0.75], [0.15, 1.1], [0.3, 1.35], [0.5, 1.45], [0.7, 1.35], [0.85, 1.1], [1, 0.75]] }),
      tube('c1', '27', 'Up Tube', 100, 14, 26, { radius: 0.36, profile: [[0, 0.6], [1, 3.4]] }),
      // ----- Kicker-Reihe 1 (130): S | M -----
      kicker('a1', '01', 'Kicker S', 'S', 130, -32),
      kicker('a2', '02', 'Kicker M', 'M', 130, -16),
      // ----- Stück 1 (168–268) -----
      rail('b5', '15', 'C-Rail', 175, 26, -1, { ...FAT, height: 1.0, bend: 2.2 }),
      tube('b6', '16', 'Tube', 175, 24, 9, { radius: 0.42, height: 0.95 }),
      rail('b10', '20', 'Gap Rail', 218, 30, -1, { ...MEGA_FAT, parts: 2, gap: 3.5,
        profile: [[0, 1.3], [0.47, 1.3], [0.53, 0.8], [1, 0.8]] }),
      rail('b11', '21', 'Kicker to Rail', 222, 28, 9, { ...MEGA_FAT, height: 1.9, ...LAUNCH(1.4) }),
      rail('c3', '28', 'Sky Rail', 185, 30, 26, { ...MEGA_FAT, height: 2.4, ...LAUNCH(1.8) }),
      // ----- Kicker-Reihe 2 (270): L -----
      kicker('a3', '03', 'Kicker L', 'L', 270, -24),
      // ----- Stück 2 (314–408): Erhöhungen -----
      deck('bp1', 320, 30, -1, { height: 1.6, width: 5, sharp: true, noFence: true, ramp: 14, backLand: true }),
      rail('b7', '17', 'Platform Rail', 324.5, 22, -1, { ...MEGA_FAT, padH: 1.6, profile: [[0, 2.5], [1, 2.5]] }),
      deck('bp2', 320, 26, 9, { height: 1.6, width: 5, sharp: true, noFence: true, ramp: 14 }),
      rail('b8', '18', 'Rail off Platform', 328, 30, 9, { ...MEGA_FAT, onDeck: true, profile: [[0, 1.6 + 0.6], [0.5, 1.6 + 0.6], [1, 0.7]] }),
      deck('bp3', 368, 30, -1, { height: 1.6, width: 5, sharp: true, noFence: true, ramp: 14, backLand: true }),
      tube('b9', '19', 'Platform Tube', 372.5, 22, -1, { radius: 0.45, padH: 1.6, profile: [[0, 2.45], [1, 2.45]] }),
      rail('b12', '22', 'Transfer A', 366, 14, 9, { ...MEGA_FAT, height: 1.2 }),
      rail('b13', '23', 'Transfer B', 383, 14, 9, { ...MEGA_FAT, height: 0.85, noStep: true }),
      tube('c2', '29', 'Kicker to Gap Tube', 330, 42, 26, { radius: 0.45, parts: 2, gap: 3,
        launch: { h: 1.5, len: 5.5, gap: 5.5 }, profile: [[0, 1.4], [0.46, 2.4], [0.54, 2.4], [1, 1.0]] }),
      // ----- Kicker-Reihe 3 (410): Twin XL auf gemeinsamem Tisch -----
      kicker('a4', '04', 'Twin XL', 'XL', 410, -32, { hillX: -24, hillWiden: 8 }),
      kicker('a5', '05', 'Twin XL', 'XL', 410, -16, { noHill: true }),
      // ----- Stück 3 (459–548) -----
      deck('bp4', 465, 3, -1, { ...GH_HILL, height: 1.6, ramp: 10 }),
      rail('b14', '24', 'Stair Rail', 469.5, 26, -1, { ...FAT, padH: 1.6, stairs: true,
        profile: [[0, 1.6 + 0.9], [0.15, 1.6 + 0.75], [1, 0.75]] }),
      tube('b15', '25', 'A-Frame Tube', 468, 24, 9, { radius: 0.42, profile: [[0, 0.6], [0.5, 1.25], [1, 0.55]] }),
      rail('c6', '30', 'Snake Rail', 468, 40, 26, { ...MEGA_FAT, height: 1.1, bend: 1.5, waves: 3, straightStart: true, straightEnd: true }),
      // ----- Kicker-Reihe 4 (550): Step-up | Spine -----
      kicker('a6', '06', 'Step-up', 'M', 550, -32, { stepUp: true }),
      kicker('a7', '07', 'Spine', 'L', 550, -16, { spine: true }),
      // ----- Stück 4 (594–688): Box, Kugel -----
      box('b16', '26', 'Wide Box', 597, 18, 9, { ...WIDE }),
      kicker('c4', '31', 'Ball Kicker', 'XS', 650, 26),
      { id: 'c5', type: 'ball', num: '32', name: 'Metal Ball', d: 670, start: 668, length: 4, x: 26, radius: 1.9, sink: 0.5 },
      // ----- Kicker-Reihe 5 (690): Hip -----
      kicker('a8', '08', 'Hip', 'M', 690, -30, { hip: 12 }),
      // ----- Stück 5 (728–818) -----
      rail('c7', '33', 'Rail Drop', 742, 36, 4, { ...MEGA_FAT, parts: 2, gap: 4, ...LAUNCH(1.8),
        profile: [[0, 2.4], [0.47, 2.4], [0.53, 1.2], [1, 1.2]] }),
      deck('cp1', 742, 40, 26, { ...GH_HILL, height: 2.0, width: 4.8, ramp: 14 }),
      rail('c8', '34', 'Mega Rainbow', 746.5, 30, 26, { ...MEGA_FAT, padH: 2.0,
        profile: [[0, 2.0 + 1.0], [0.15, 2.0 + 1.4], [0.3, 2.0 + 1.68], [0.5, 2.0 + 1.8], [0.7, 2.0 + 1.68], [0.85, 2.0 + 1.4], [1, 2.0 + 1.0]] }),
      // ----- Kicker-Reihe 6 (820): Mega -----
      kicker('a10', '10', 'Mega Kicker', 'MEGA', 820, -24),
    ],
  },
];

// Schnelleres Gameplay (Wunsch des Besitzers): das Tempo ist ~13 % höher,
// darum sind alle offiziellen Maps deutlich länger gezogen – Abstände,
// Jib-Längen, Abschnitte, Halle und Ziel. Kicker-Grössen (Tisch, Landung),
// Absprünge vor Rails, Lücken und Rampen bleiben gleich.
const MAP_STRETCH = 1.35;   // deutlich länger (Wunsch des Besitzers: 1.15 war kaum zu merken)
function stretchLine(L, k) {
  const s = (v) => Math.round(v * k * 10) / 10;
  L.treeScale = k;   // gleich dichter Wald auf der längeren Strecke
  L.finish = Math.round(L.finish * k);   // ganze Meter (wird auf der Karte angezeigt)
  L.end = s(L.end);
  for (const key of ['steeps', 'wide']) if (L[key]) L[key] = L[key].map(([a, b, ...r]) => [s(a), s(b), ...r]);
  if (L.inrun) L.inrun = [s(L.inrun[0]), s(L.inrun[1]), ...L.inrun.slice(2)];
  if (L.curve) L.curve = L.curve.map(([amp, wl, ph]) => [amp, s(wl), ph]);
  if (L.islands) L.islands = L.islands.map((i) => ({ ...i, d: s(i.d) }));
  if (L.hall) L.hall = { ...L.hall, from: s(L.hall.from), to: s(L.hall.to), bridges: (L.hall.bridges || []).map(s) };
  for (const f of L.features) {
    if (f.type === 'kicker') { f.lip = s(f.lip); continue; }
    if (f.d != null) f.d = s(f.d);
    if (f.start != null) f.start = s(f.start);
    if (f.length != null && f.type !== 'ball') f.length = s(f.length);
  }
}
for (const L of LINES) stretchLine(L, MAP_STRETCH);

// Neue Maps mit testOnly: nur auf dem Test-Link (Vercel-Vorschau) und lokal
// sichtbar, im Live-Spiel noch versteckt
// (auf der Park-Karte trotzdem zu sehen, aber gesperrt: "Coming soon")
export const LOCKED_LINES = [];
{
  const host = typeof location !== 'undefined' ? location.hostname : '';
  // Test-Link = jede Vercel-Vorschau (z. B. steezers-174jeq3a8-l3vin201.vercel.app),
  // aber nicht steezers.app und nicht die alte Live-Adresse steezersdev.vercel.app
  const test = !host || host === 'localhost' || host === '127.0.0.1'
    || (host.endsWith('.vercel.app') && host !== 'steezersdev.vercel.app');
  if (!test) for (let i = LINES.length - 1; i >= 0; i--) if (LINES[i].testOnly) LOCKED_LINES.unshift(...LINES.splice(i, 1));
}

// Eigene Parks (Park Builder, Community): zur Laufzeit registriert
const CUSTOM = new Map();
export function registerLine(def) {
  CUSTOM.set(def.id, def);
  return def;
}
export function customLines() {
  return [...CUSTOM.values()];
}

export function lineById(id) {
  return CUSTOM.get(id) || LINES.find((l) => l.id === id) || LINES[0];
}

export function moodOf(line) {
  return MOODS[line.mood];
}

/** Gespeicherte Auswahl */
export function loadLineId() {
  try {
    return lineById(localStorage.getItem(STORAGE_KEY)).id;
  } catch (err) {
    return LINES[0].id;
  }
}

export function saveLineId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch (err) {
    // Speicher nicht verfügbar – Auswahl gilt nur für diese Sitzung
  }
}
