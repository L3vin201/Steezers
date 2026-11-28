// ==========================================================================
// Test Run (Wunsch des Besitzers, Nov 2026) – einfache Piste zum Testen
//
// Normales Pistenband (kein eigenes Gelände), sonniger Tag. Viele flache,
// leere Stücke zum Fahren, dazwischen ein paar Rails/Boxen und ein paar Kicker:
//   – flacher Start, leer
//   – Jib-Abschnitt 1: Rail, Box, Tube, Rail
//   – langes flaches Stück, leer
//   – Kicker S, M, L hintereinander
//   – flaches Stück, leer
//   – Jib-Abschnitt 2: Rail und Box nebeneinander
//   – Ziel
// ==========================================================================
import { kicker, rail, box, tube } from './parts.js';

const FLAT = 0.07;      // flach, aber man rollt noch
const RUN = 0.15;       // normales Gefälle
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Abschnitte [ab d, Gefälle] – weiche Übergänge über 12 m
const SECTIONS = [[0, FLAT], [70, RUN], [230, FLAT], [320, RUN], [640, FLAT], [720, RUN]];
function slopeAt(d) {
  let s = SECTIONS[0][1];
  for (let i = 1; i < SECTIONS.length; i++) s += (SECTIONS[i][1] - SECTIONS[i - 1][1]) * smooth(SECTIONS[i][0] - 6, SECTIONS[i][0] + 6, d);
  return s;
}

export const testrun = {
  id: 'testrun',
  noStretch: true,
  num: '01',
  name: 'Test Run',
  mood: 'day',
  style: 'Park',
  level: 'Easy',
  alt: 1900,
  desc: 'A simple run to test everything: long flat stretches to cruise, a few rails and boxes, and three kickers in a row.',
  width: 50,
  slope: RUN,
  slopeAt,
  curve: [],
  sides: 'open',
  treeDensity: 0.4,
  lift: -1,
  finish: 820,
  end: 870,
  features: [
    // Jib-Abschnitt 1
    rail('r1', '01', 'Flat Rail', 110, 12, -9),
    box('b1', '02', 'Flat Box', 112, 10, 9),
    tube('t1', '03', 'Tube', 160, 12, 0),
    rail('r2', '04', 'Long Rail', 200, 16, -7),
    // Kicker S, M, L
    kicker('k1', '05', 'Small Kicker', 'S', 370, 0),
    kicker('k2', '06', 'Medium Kicker', 'M', 450, 0),
    kicker('k3', '07', 'Large Kicker', 'L', 550, 0),
    // Jib-Abschnitt 2
    rail('r3', '08', 'Rail', 750, 14, -8),
    box('b2', '09', 'Box', 752, 12, 8),
  ],
};
