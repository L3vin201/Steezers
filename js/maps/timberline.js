// ==========================================================================
// Timberline (Plan des Besitzers, Nov 2026) – Wald-Run im goldenen Abendlicht.
// Zurück im Spiel (Wunsch des Besitzers, Dez 2026), Stand vor dem Löschen.
// ==========================================================================
import { kicker, rail, tube, deck, LAUNCH, MEGA_FAT } from './parts.js';

const PAD_H = 2.0;   // breite Erhöhungen (Abschnitt 3)
const PAD = { height: PAD_H, width: 6, sharp: true, noFence: true, ramp: 15, backLand: true };

export const timberline = {
    // Bauminseln mitten im Weg, Banks in den Kurven, steile Abschnitte,
    // Baumstämme, verschiedene Rails (auch Rail-zu-Rail), Kicker, Deck-Finale.
    // Spuren: links x ≈ -5, Mitte 0, rechts x ≈ 5
    id: 'timberline',
    photo: 'assets/parks/timberline.jpg',   // Foto für die Park-Wand
    num: '02',
    name: 'Timberline',
    mood: 'goldenhour',   // goldener Abend (Wunsch des Besitzers)
    style: 'Forest run',
    level: 'Medium',
    alt: 2050,
    desc: 'Forest run through tall spruce trees in the golden evening light: a kicker, a big platform with a rail, a step-up onto a rail, three wide platforms with rails, a pop-up onto a long rail, a kicker with a tube in the landing – and three big twin kickers to the finish.',
    // Neu gebaut nach dem Plan des Besitzers (18.11.2026): wenige, grosse
    // Features, drei Spuren (links / Mitte / rechts), immer Gefälle, lange gerade
    // Anfahrten, Wände kantig, Tische breit und rund, leichte Kurven nur zwischen den Abschnitten.
    // Hohe, schmale grüne Fichten, mittelbreite Piste, keine Bäume auf der Piste.
    width: 38,
    slope: 0.22,
    // sichtbare Kurven (Wunsch des Besitzers): jeder Abschnitt läuft abwechselnd
    // leicht schräg nach links / rechts (zigzag), in den freien Stücken dazwischen
    // biegt die Piste ab; Anlauf, Feature und ganze Landung bleiben gerade
    curve: [],
    zigzag: 0.2,
    straightLandings: true,
    sides: 'forest',
    treeKind: 'spruce',
    crispWalls: true,    // Wände von Hügeln und Erhöhungen bis zum Boden kantig
    roundTables: true,   // Tisch und Landung als ein glatter Hügel
    lift: -1,
    finish: 1300,
    end: 1390,
    steeps: [[6, 16, 0.08, 4], [20, 62, 0.4, 8]],
    // Abstand: zwischen den Abschnitten je ~80–100 m frei (dort die Kurven);
    // freie Spuren nutzen, damit nichts aneinanderklebt (Wunsch des Besitzers)
    features: [
      // --- 1 Einstieg: links Kicker M | grosse Plattform mit Rail, die über die
      // Kante runterführt (nach rechts gerückt, damit sie nicht am Kicker klebt)
      kicker('k1', '01', 'Kicker', 'M', 150, -11, { hillWiden: 1 }),
      deck('p1', 108, 22, 7, { height: 2.5, width: 7, sharp: true, noFence: true, ramp: 20 }),
      rail('r1', '02', 'Platform Rail', 112, 34, 7, { ...MEGA_FAT, onDeck: true,
        profile: [[0, 3.1], [0.53, 3.1], [1, 0.8]] }),
      // --- 2 Kicker-Reihe: links kleiner Kicker auf eine Erhöhung mit grosser
      // Rail (Step-up, etwas vor der Reihe: kein steiler Hang unter der
      // Plattform, kurze Abfahrt am Ende) | Mitte grösserer Kicker L | rechts
      // kleiner Kicker ohne Hügel
      // Absprung grösser (M) und breiter, Plattform weiter hinten (Wunsch des Besitzers)
      kicker('k3', '04', 'Step-up Rail', 'M', 300, -13.5, { rampWide: 1.3, stepUp: { gap: 7.5, deck: 34, up: 0.5 } }),
      // Rail auf dem hinteren Teil der Plattform (man landet davor), endet mit der Plattform
      rail('r2', '05', 'Step-up Rail', 314.1, 16.3, -13.5, { ...MEGA_FAT, height: 1.0, followGround: true, noStep: true }),
      kicker('k2', '03', 'Small Kicker', 'S', 345, 14, { terrain: true }),
      kicker('k4', '06', 'Big Kicker', 'L', 345, 0.5),
      // --- 3 drei breite Erhöhungen mit verschiedenen Rails
      deck('p2', 460, 34, -13, PAD),
      rail('r3', '07', 'Down Flat Down', 464.5, 27, -13, { ...MEGA_FAT, padH: PAD_H,
        profile: [[0, PAD_H + 1.3], [0.3, PAD_H + 1.05], [0.7, PAD_H + 1.05], [1, PAD_H + 0.75]] }),
      deck('p3', 472, 31, 0, PAD),   // leicht versetzt: klebt nicht an den beiden anderen
      rail('r4', '08', 'Rainbow Rail', 476.5, 24, 0, { ...MEGA_FAT, padH: PAD_H,
        profile: [[0, PAD_H + 1.0], [0.15, PAD_H + 1.45], [0.3, PAD_H + 1.78], [0.5, PAD_H + 1.92], [0.7, PAD_H + 1.78], [0.85, PAD_H + 1.45], [1, PAD_H + 1.0]] }),
      deck('p4', 460, 34, 13, PAD),
      rail('r5', '09', 'Gap Rail', 464.5, 27, 13, { ...MEGA_FAT, parts: 2, gap: 3.5, padH: PAD_H,
        profile: [[0, PAD_H + 1.3], [0.44, PAD_H + 1.3], [0.56, PAD_H + 0.65], [1, PAD_H + 0.65]] }),
      // --- 4 Pop-up: Mitte eigener kleiner Absprung auf eine lange Rail, die
      // genau an einer Geländekante endet | links und rechts kleine Kicker ohne
      // Hügel an derselben Kante
      // festes Profil: wird nicht automatisch verlängert, endet genau an der Kante
      rail('r6', '10', 'Pop-up Rail', 590, 40, 0, { ...MEGA_FAT, ...LAUNCH(1.4), keepSlope: true, profile: [[0, 1.9], [1, 1.9]] }),
      kicker('k5', '11', 'Small Kicker', 'S', 630, -13.5, { terrain: true }),
      kicker('k6', '12', 'Small Kicker', 'S', 630, 13.5, { terrain: true }),
      // --- 5 Mitte mittlerer Kicker, in der Landung eine lange Tube zum Landen
      kicker('k7', '13', 'Kicker to Tube', 'M', 790, 0, { hillWiden: 2 }),
      tube('t1', '14', 'Landing Tube', 799, 30, 0, { radius: 0.45, height: 0.75, noStep: true, keepSlope: true, followGround: true }),
      // --- 6 Finale: drei grosse Doppelkicker (alle XL) direkt hintereinander
      // (nur so viel Abstand, wie Landung und nächster Anlauf brauchen), je auf
      // einem gemeinsamen breiten Tisch
      kicker('k8', '15', 'Twin Kicker', 'XL', 960, -8, { hillX: 0, hillWiden: 8 }),
      kicker('k9', '16', 'Twin Kicker', 'XL', 960, 8, { noHill: true }),
      kicker('k10', '17', 'Twin Kicker', 'XL', 1075, -8, { hillX: 0, hillWiden: 8 }),
      kicker('k11', '18', 'Twin Kicker', 'XL', 1075, 8, { noHill: true }),
      kicker('k12', '19', 'Twin Kicker', 'XL', 1190, -8, { hillX: 0, hillWiden: 8 }),
      kicker('k13', '20', 'Twin Kicker', 'XL', 1190, 8, { noHill: true }),
    ],
};
