// ==========================================================================
// parkmap.js – Pistenkarte für "Drop in" (Bild + Lage der Parks darauf)
//
// Das Bild (assets/parks/map.jpg) ist mit KI gemalt, ganz ohne Schrift; die
// Kästchen mit Namen kommen aus dem Code (parks-ui.js). Lage = Prozent der
// Bildbreite/-höhe, dort zeigt die Spitze des Kästchens hin; below = Kästchen
// unter dem Punkt (für Parks weit oben im Bild).
//
// Neuer Park: Bild mit dem Prompt in assets/parks/map-prompt.txt neu erzeugen
// (Park dazu beschreiben), dann hier eine Zeile mit seiner Lage eintragen.
// ==========================================================================

export const PARK_MAP = {
  img: 'assets/parks/map.jpg',
  w: 1672,
  h: 941,
  spots: {
    timberline: { x: 21.5, y: 37 },   // Waldabfahrt links, kleine Kicker
    skyline: { x: 70.5, y: 29, below: true },   // offener Hang rechts oben, grosse Kicker (Kästchen darunter)
    glasshouse: { x: 59, y: 59 },     // Glashalle in der Mitte
    bigair: { x: 44, y: 22 },         // Big Air: grosse Schanze oben in der Mitte
  },
};
