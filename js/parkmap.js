// ==========================================================================
// parkmap.js – Pistenkarte für "Drop in" (Bild + Lage der Parks darauf)
//
// Das Bild (assets/parks/map.jpg, Siebdruck-Stil bei Nacht) ist mit KI gemalt, ganz ohne Schrift; die
// Kästchen mit Namen kommen aus dem Code (parks-ui.js). Lage = Prozent der
// Bildbreite/-höhe, dort zeigt die Spitze des Kästchens hin; below = Kästchen
// unter dem Punkt (für Parks weit oben im Bild).
//
// Neuer Park: Bild mit dem Prompt in assets/parks/map-prompt.txt neu erzeugen
// (Park dazu beschreiben), dann hier eine Zeile mit seiner Lage eintragen.
// ==========================================================================

export const PARK_MAP = {
  img: 'assets/parks/map.jpg?v=2',
  w: 1672,
  h: 941,
  spots: {
    timberline: { x: 20.5, y: 49 },   // Waldabfahrt links, kleine Kicker
    skyline: { x: 68, y: 37, below: true },   // offener Hang rechts oben, grosse Kicker (Kästchen darunter)
    glasshouse: { x: 53, y: 64 },     // Glashalle in der Mitte
    bigair: { x: 41.5, y: 19, below: true },   // City Air: grosse Schanze auf dem Gerüst oben (Kästchen darunter)
  },
};
