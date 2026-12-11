// ==========================================================================
// Glasshouse (Plan des Besitzers, Nov 2026) – Indoor-Park in einer riesigen
// Skihalle. Zurück im Spiel (Wunsch des Besitzers, Dez 2026), Stand vor dem Löschen.
// ==========================================================================
import { kicker, rail, tube, deck, LAUNCH, MEGA_FAT, FAT } from './parts.js';

// kleine Hügel mit Rail (gekantet, ohne Geländer)
const GH_HILL = { width: 4.4, sharp: true, noFence: true, ramp: 12, backLand: true };

export const glasshouse = {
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
};
