// ==========================================================================
// Bausteine für Maps: Kicker-Grössen, Rails, Boxen, Tubes, Pillows …
// Jede Map hat ihre eigene Datei in js/maps/ und baut damit (Regel des Besitzers).
// ==========================================================================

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

// Jib-Formen (Höhe der Oberkante über dem Hang an Anteil t der Länge)
export const KINK_DOWN = [[0, 1.0], [0.45, 1.0], [1, 0.35]];                 // flach, dann runter
export const A_FRAME = [[0, 0.5], [0.5, 1.1], [1, 0.45]];                     // rauf und runter
export const RAINBOW = [[0, 0.55], [0.22, 0.95], [0.5, 1.08], [0.78, 0.95], [1, 0.55]];
// Kicker-to-Rail: eigener kleiner Kicker mit Lücke vor einer hohen Rail
export const LAUNCH = (h = 1.5) => ({ launch: { h, len: 3.2 + h * 1.4, gap: 1.6 + h * 0.6 } });
// Runde Rail (Regenbogen) mit vielen Stützpunkten
export const ROUND = [[0, 0.62], [0.15, 0.9], [0.3, 1.08], [0.5, 1.16], [0.7, 1.08], [0.85, 0.9], [1, 0.62]];
export const THIN = { radius: 0.032 };
export const FAT = { radius: 0.09, height: 0.9 };
// Treppe (Old Town): Stufen zwischen start und start+length, Breite width,
// Gefälle slope. Man fährt über die Stufenkanten (glatte Linie), sichtbar sind
// die Stufen. Handlauf: Rail, die der Treppe folgt (ohne Step, Gefälle bleibt).
// Wallride (Old Town): Holzwand am Rand (side -1 links / 1 rechts), die
// Piste biegt dort steil hoch – man fährt die Wand hoch und wieder runter
export const wallride = (id, num, name, start, length, side = 1, extra = {}) => ({ id, type: 'wall', num, name, start, length, side, height: 3.2, width: 4.2, x: 0, ...extra });
export const stairs = (id, start, length, x = 0, extra = {}) => ({ id, type: 'stairs', num: '', name: 'Stairs', start, length, x, width: 12, slope: 0.5, ...extra });
export const handrail = (id, num, start, length, x, extra = {}) => rail(id, num, 'Handrail', start, length, x, { height: 0.95, noStep: true, keepSlope: true, stairs: true, rail: 'handrail', ...extra });
// Powder: Pillow (runder Schneehügel). Klippen/Abschwünge: freeride.drops (js/freeride.js)
export const pillow = (id, d, x, r = 4, height = 1.6) => ({ id, type: 'pillow', num: '', name: 'Pillow', start: d, length: 1, d, x, r, height });
export const WIDE = { width: 1.4 };

// --- Bausteine für Timberline und Glasshouse (zurück, Wunsch des Besitzers Dez 2026)
// Baumstamm: liegt flach im Schnee (Rail aus Holz, ohne Böcke und Rampe)
export const log = (id, num, name, start, length, x = 0, extra = {}) => rail(id, num, name, start, length, x, { log: true, height: 0.42, radius: 0.17, ...extra });
// Bank: Steilkurve, Wand auf der Seite side (-1 links, 1 rechts), Höhe am Rand
export const bank = (id, start, length, side = 'auto', height = 3) => ({ id, type: 'bank', num: '', name: 'Bank', start, length, side, height, x: 0 });
// Deck: erhöhte Schneeplattform (Rampe hoch, flach, Kante hinten)
export const deck = (id, start, length, x = 0, extra = {}) => ({ id, type: 'deck', num: '', name: 'Deck', start, length, height: 1.3, width: 5, x, ...extra });
// Rail auf einem Deck: startet auf der Plattform und führt über die Kante nach unten
export const deckRail = (id, num, name, start, length, x, deckH = 1.3, extra = {}) => rail(id, num, name, start, length, x, {
  onDeck: true, profile: [[0, deckH + 0.5], [0.42, deckH + 0.5], [1, 0.7]], ...extra,
});
export const DOWN_FLAT_DOWN = [[0, 1.2], [0.3, 0.8], [0.65, 0.8], [1, 0.3]];  // runter, flach, runter
export const MEGA_FAT = { radius: 0.17, height: 0.95, friction: 0.9 };   // richtig dicke Rohre (Mega-Rails)
export const NARROW = { width: 0.4 };
