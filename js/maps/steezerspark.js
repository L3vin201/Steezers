// ==========================================================================
// Steezers Park (Wunsch des Besitzers, Dez 2026) – erster Park im
// Realismus-Umbau: leichter Einsteiger-Park, eher langsam, auf Skill ausgelegt.
// Sanfter Hang (~6°, Kicker-Landungen geben Tempo dazu), ein paar kleine Schanzen, kleine und grössere Rails und
// Boxen in zwei Spuren (links / rechts), dazwischen genug Platz zum Ausfahren.
// Tempo kontrolliert man selbst (kein Speed-Check, keine Luftbremse).
// ==========================================================================
import { kicker, rail, box, tube } from './parts.js';

// Knick-Formen in Metern über dem Hang (t = Anteil der Länge)
const DOWN_LOW = [[0, 0.5], [0.4, 0.5], [1, 0.25]];
const DOWN_RAIL = [[0, 0.6], [0.4, 0.6], [1, 0.3]];
const RAINBOW_MID = [[0, 0.45], [0.22, 0.72], [0.5, 0.82], [0.78, 0.72], [1, 0.45]];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Gefälle (Abfall pro Meter): flacher Start, sanfter Park-Hang, flacher Auslauf
const slopeAt = (d) => 0.045 + 0.1 * smooth(10, 40, d) - 0.1 * smooth(500, 540, d);   // etwas steiler: mehr Tempo (Wunsch des Besitzers)

// Kleine Rails: tief (Einsteiger), grössere etwas höher
const LOW = { height: 0.55 };
const MID = { height: 0.75 };

export const steezerspark = {
  id: 'steezerspark',
  noStretch: true,
  num: '01',
  name: 'Steezers Park',
  mood: 'day',
  style: 'Slopestyle',
  level: 'Easy',
  alt: 1850,
  desc: 'A mellow beginner park on a gentle slope. Small jumps, low boxes and a few bigger rails – go slow, balance, learn. Drop a marker (X) and session any feature.',
  width: 34,
  slope: 0.1,           // auch das Gefälle um Rails/Boxen (park.js)
  slopeAt,
  curve: [],
  sides: 'trees',
  treeDensity: 0.45,
  lift: -1,
  finish: 540,
  end: 600,
  features: [
    // 1 – zum Einrollen: zwei tiefe Boxen
    box('b1', '01', 'Flat Box', 55, 7, -6, { height: 0.35, width: 0.8 }),
    box('b2', '02', 'Down Box', 55, 7, 6, { height: 0.5, width: 0.6, profile: DOWN_LOW }),
    // 2 – kleiner Sprung in der Mitte
    kicker('k1', '03', 'Small Jump', 'XS', 110, 0, { landing: 13 }),
    // 3 – kleine Rails
    rail('r1', '04', 'Flat Rail', 160, 8, -6, LOW),
    rail('r2', '05', 'Down Rail', 160, 8, 6, { ...LOW, height: 0.6, profile: DOWN_RAIL }),
    // 4 – zwei Sprünge nebeneinander (klein / mittel)
    kicker('k2', '06', 'Small Jump', 'XS', 215, 6, { landing: 13 }),
    kicker('k3', '07', 'Medium Jump', 'S', 215, -6, { landing: 16 }),
    // 5 – grössere Jibs
    tube('t1', '08', 'Tube', 285, 9, -6),
    rail('r3', '09', 'Rainbow Rail', 285, 10, 6, { ...MID, height: 0.82, profile: RAINBOW_MID }),
    // 6 – der grösste Sprung
    kicker('k4', '10', 'Park Jump', 'S', 345, 0, { height: 1.7, length: 5.5, landing: 19 }),
    // 7 – lange Rail zum Balancieren
    rail('r4', '11', 'Long Rail', 420, 14, -5, MID),
    box('b3', '12', 'Wide Box', 420, 12, 6, { height: 0.5, width: 1.2 }),
  ],
};
