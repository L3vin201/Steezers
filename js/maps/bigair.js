// ==========================================================================
// City Air (Plan des Besitzers): City Big Air in einer modernen Schweizer
// Stadt, nachts mit hohen Flutlichtmasten. Gelände/Stadt: js/city.js
// ==========================================================================
import { kicker } from './parts.js';

// Nur ein XXXXXL-Kicker auf einem Stahlgerüst, Start vom Turm, lange Landung,
// Tribünen, Aufzug wieder hoch.
export const bigair = {
  id: 'bigair',
  num: '01',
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
};
