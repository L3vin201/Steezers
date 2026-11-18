// ==========================================================================
// parkmap.js – Pistenkarte für "Drop in" (Bild + Lage der Parks darauf)
//
// Das Bild (assets/parks/map.jpg, Siebdruck-Stil, hell) ist mit KI gemalt, ganz ohne Schrift; die
// Kästchen mit Namen kommen aus dem Code (parks-ui.js). Lage = Prozent der
// Bildbreite/-höhe, dort zeigt die Spitze des Kästchens hin; below = Kästchen
// unter dem Punkt (für Parks weit oben im Bild).
//
// Neuer Park: Bild mit dem Prompt in assets/parks/map-prompt.txt neu erzeugen
// (Park dazu beschreiben), dann hier eine Zeile mit seiner Lage eintragen.
// ==========================================================================

export const PARK_MAP = {
  img: 'assets/parks/map.jpg?v=3',
  w: 1672,
  h: 941,
  spots: {
    timberline: { x: 23, y: 47 },     // Waldabfahrt links, kleine Kicker
    skyline: { x: 66.5, y: 36, below: true },   // offener Hang rechts oben, Kicker in einer Reihe (Kästchen darunter)
    glasshouse: { x: 55.5, y: 63 },   // Glashalle in der Mitte
    bigair: { x: 47, y: 19 },         // City Air: Schanze auf dem Gerüst oben (Kästchen darüber im Himmel)
    shapelab: { x: 36, y: 74 },       // Test-Park (nur Test-Link): unten links im Tal
  },
};
