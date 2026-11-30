// ==========================================================================
// Test-Fahrer: fährt Szenen im echten Spiel (Headless-Chromium), ohne Grafik-
// Schleife. Misst pro Physikschritt Zustand, Tempo und Pose und macht Bilder
// aus mehreren Blickwinkeln (Verfolger, seitlich, von vorne).
//
//   node tools/testdriver/drive.js <szene> [ausgabeordner]
//
// Szenen stehen unten in SCENES. Braucht Playwright und three@0.160.0 lokal
// (THREE_DIR=…/node_modules/three), weil das CDN nicht immer erreichbar ist.
// Der Spielordner muss auf http://localhost:8080 laufen (python3 -m http.server 8080).
// ==========================================================================
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const THREE_DIR = process.env.THREE_DIR;
const URL = process.env.GAME_URL || 'http://localhost:8080/';
const scene = process.argv[2] || 'carve';
const out = path.resolve(process.argv[3] || `testdriver-out/${scene}`);
fs.mkdirSync(out, { recursive: true });

// Eingaben: steer -1..1 (rechts +), pitch -1..1 (W +), jump bool, grab
const C = (o = {}) => ({ steer: 0, pitch: 0, jump: false, grab: null, respawn: false, restartHold: false, lookX: 0, lookY: 0, ...o });

// Eine Szene: Start (d, Tempo, Spur), dann Abschnitte mit Dauer und Eingabe.
// shots: Zeitpunkte (s ab Start) und Kamera für Bilder.
const SCENES = {
  // Skate-Spiel: Concrete Plaza – oben anschieben, über die Plaza rollen
  skatepush: {
    start: { d: 14, speed: 1, lane: 0 },
    seq: [[6, C({ pitch: 1 })], [6, C()]],
    shots: [[0.6, 'side'], [0.6, 'f34'], [2.5, 'chase'], [2.5, 'front'], [7, 'chase'], [11, 'f34']],
  },
  // Skate: Flip-Trick nach dem Ollie (FLIP=mute|japan|safety|tail|cross)
  skateflip: {
    start: { d: 40, speed: 7, lane: -2 },
    seq: [[0.45, C({ jump: true })], [0.05, C()], [0.12, C({ grab: process.env.FLIP || 'mute' })], [1.4, C()]],
    shots: [[0.6, 'side'], [0.68, 'side'], [0.76, 'side'], [0.84, 'side'], [0.68, 'f34'], [0.76, 'f34']],
  },
  // Skate: Ollie auf die Flat Rail (d 90, x 6)
  skaterail: {
    start: { d: 79, speed: 8, lane: 6 },
    seq: [[0.4, C()], [0.45, C({ jump: true })], [2.5, C()]],
    shots: [[2.1, 'side'], [2.1, 'f34'], [2.4, 'chase']],
  },
  // Skate: auf die Ledge (d 55, x −7) ollien und grinden
  skateledge: {
    start: { d: 44, speed: 8, lane: -7 },
    seq: [[0.4, C()], [0.45, C({ jump: true })], [2.2, C()]],
    shots: [[1.5, 'side'], [1.5, 'f34'], [1.8, 'chase']],
  },
  // Skate: ohne Ollie in die Ledge fahren (darf nicht hochfliegen)
  skateledgehit: {
    start: { d: 47, speed: 6, lane: -7 },
    seq: [[2.5, C()]],
    shots: [[1.4, 'side']],
  },
  // Skate: Ollie auf flachem Beton
  skateollie: {
    start: { d: 40, speed: 7, lane: -2 },
    seq: [[0.4, C({ jump: true })], [1.6, C()]],
    shots: [[0.55, 'side'], [0.7, 'side'], [0.7, 'f34']],
  },
  // S-Kurven auf dem flacheren Mittelteil
  carve: {
    start: { d: 290, speed: 12, lane: 10 },
    seq: [[0.6, C()], [1.4, C({ steer: -1 })], [1.4, C({ steer: 1 })], [1.0, C()]],
    shots: [[0.5, 'front'], [1.2, 'front'], [1.8, 'front'], [2.6, 'front'], [3.4, 'front'], [1.8, 'chase'], [3.4, 'chase'], [1.8, 'side']],
  },
  // Schwünge wie ein Freestyler: von hinten, vorne und seitlich
  freeturn: {
    start: { d: 290, speed: 13, lane: 0 },
    seq: [[0.5, C()], [1.6, C({ steer: -1 })], [1.6, C({ steer: 1 })], [1.6, C({ steer: -0.5 })]],
    shots: [[0.4, 'front'], [1.2, 'back'], [1.6, 'front'], [2.0, 'side'], [2.8, 'back'], [3.3, 'front'], [3.6, 'side'], [4.9, 'front']],
  },
  // grosser Kicker mit Ollie an der Kante
  // City Air: vom Turm über den grossen Kicker bis in den Auslauf (einzige Map seit dem Neubau)
  bigair: {
    line: 'bigair',
    start: { d: 20, speed: 8, lane: 0 },
    seq: [[22, C()]],
    shots: 'every:2:side',
  },
  // Test Run: flach anfahren, über die Rail (r1, links) und die drei Kicker
  testrail: {
    line: 'testrun',
    start: { d: 85, speed: 9, lane: -9 },
    seq: [[6, C()]],
    shots: 'every:0.5:side',
  },
  // Switch geradeaus auf dem flachen Stück: Haltung, versetzte Ski, Blick
  testswitch: {
    line: 'testrun',
    start: { d: 20, speed: 8, lane: 0, switch: true },
    seq: [[3, C()]],
    shots: [[2.5, 'side'], [2.5, 'front'], [2.5, 'back'], [2.5, 'chase']],
  },
  // kurz antippen in der Luft (~80°): unter 90° → ohne Eingabe langsam zurück auf vorwärts
  testspin: {
    line: 'testrun',
    start: { d: 330, speed: 11, lane: 0 },
    seq: [[3.65, C()], [0.2, C({ steer: 1 })], [3, C()]],
    shots: [3.7, 3.9, 4.1, 4.3, 4.5, 4.7, 4.85, 5.2].map((t) => [t, 'side']),
  },
  // ~150° gedreht und losgelassen: läuft aus und dreht langsam weiter auf 180
  testspin150: {
    line: 'testrun',
    start: { d: 330, speed: 11, lane: 0 },
    seq: [[3.65, C()], [0.4, C({ steer: 1 })], [3, C()]],
    shots: [],
  },
  // nur kurz antippen (~25°): ohne Eingabe zurück auf vorwärts
  testspin0: {
    line: 'testrun',
    start: { d: 330, speed: 11, lane: 0 },
    seq: [[3.65, C()], [0.07, C({ steer: 1 })], [3, C()]],
    shots: [3.9, 4.3, 4.7].map((t) => [t, 'back']),
  },
  // Steuern bis zur Landung gehalten, knapp über 180 gedreht: dreht am Boden zurück auf 180 (nicht weiter auf 360)
  testover: {
    line: 'testrun',
    start: { d: 330, speed: 11, lane: 0 },
    seq: [[4.38, C()], [0.6, C({ steer: 1 })], [2, C()]],
    shots: [4.8, 4.9, 5.0, 5.2, 5.5].map((t) => [t, 'side']),
  },
  testkick: {
    line: 'testrun',
    start: { d: 330, speed: 11, lane: 0 },
    seq: [[16, C()]],
    shots: 'every:1:side',
  },
  // Sunset Hills: vom Start geradeaus über alle drei Hügel (Tempo messen)
  sunset: {
    line: 'sunsethills',
    start: { d: 20, speed: 3, lane: 0 },
    seq: [[40, C()]],
    shots: [],
  },
  // Sunset Hills mit Vollgas (W gehalten): weitester Flug, Landung muss im Hang sein
  sunsetfast: {
    line: 'sunsethills',
    start: { d: 20, speed: 3, lane: 0 },
    seq: [[9.5, C({ pitch: 1 })], [30, C()]],
    shots: [],
  },
  // Fahrer im Spiel ansehen (geradeaus auf dem flachen Anfang von Aurora Hills)
  // Landung über Hügel 1 (Landehaltung ansehen)
  riderland: {
    line: 'sunsethills',
    start: { d: 20, speed: 3, lane: 0 },
    seq: [[16.5, C()]],
    shots: [[15.1, 'back'], [15.25, 'back'], [15.25, 'side'], [15.45, 'back']],
  },
  // Pop laden + seitwärts (A/D): Ski gehen auseinander, Arme nur angedeutet
  riderpop: {
    line: 'sunsethills',
    start: { d: 10, speed: 6, lane: 0 },
    seq: [[1.2, C()], [1.4, C({ jump: true, steer: 1 })]],
    shots: [[2.4, 'back'], [2.4, 'front'], [2.4, 'side'], [2.4, 'chase']],
  },
  // Spin-Boost: auf Aurora Hills über den ersten Sprung, D 0.9 s halten (≈ 360)
  spinboost: {
    line: 'sunsethills',
    start: { d: 20, speed: 3, lane: 0 },
    seq: [[11.95, C()], [0.9, C({ steer: 1 })], [4, C()]],
    shots: [[11.95, 'chase'], [12.15, 'chase'], [12.6, 'chase'], [14.3, 'chase'], [14.8, 'chase'], [15.1, 'chase']],
  },
  // Pop laden geradeaus (ohne A/D): Ski bleiben zusammen
  riderpop0: {
    line: 'sunsethills',
    start: { d: 10, speed: 6, lane: 0 },
    seq: [[1.2, C()], [1.4, C({ jump: true })]],
    shots: [[2.4, 'back'], [2.4, 'front']],
  },
  // Backflip über den ersten Sprung von Aurora Hills: läuft die Drehung Bild für Bild gleichmässig?
  flipsmooth: {
    line: 'sunsethills',
    start: { d: 20, speed: 3, lane: 0 },
    seq: [[11.95, C()], [1.0, C({ pitch: -1 })], [4, C()]],
    shots: [],
  },
  // Grab-Pose ansehen: GRAB=mute|safety|japan|tail|cross aus 10 m fallen lassen, Bilder aus vier Richtungen
  grabpose: {
    line: 'sunsethills',
    start: { d: 60, speed: 10, lane: 0, drop: { h: 10 } },
    seq: [[0.1, C()], [1.4, C({ grab: process.env.GRAB || 'mute' })], [1.5, C()]],
    shots: (process.env.SHOTS || '1.1').split(',').flatMap((t) => (process.env.CAMS || 'f34,side,front,back').split(',').map((c) => [+t, c])),
  },
  // Pop auf flachem Stück: laden, loslassen – Strecken und Arme (Bilder kurz nach dem Absprung)
  popjump: {
    line: 'sunsethills',
    start: { d: 10, speed: 6, lane: 0 },
    seq: [[1.0, C()], [0.7, C({ jump: true })], [1.5, C()]],
    shots: [[1.65, 'side'], [1.78, 'side'], [1.88, 'side'], [2.0, 'side'], [1.88, 'back'], [2.0, 'front']],
  },
  // aus der Hocke Pop laden: Hände lösen sich von den Knien und gehen an die Seite
  tuckpop: {
    line: 'sunsethills',
    start: { d: 60, speed: 16, lane: 0 },
    seq: [[1.2, C({ pitch: 1 })], [0.8, C({ pitch: 1, jump: true })]],
    shots: [[1.1, 'side'], [1.9, 'side'], [1.9, 'front']],
  },
  ridertuck: {
    line: 'sunsethills',
    start: { d: 60, speed: 16, lane: 0 },
    seq: [[2.2, C({ pitch: 1 })]],
    shots: [[1.6, 'back'], [1.6, 'side'], [1.6, 'front'], [1.6, 'chase']],
  },
  riderlook: {
    line: 'sunsethills',
    start: { d: 10, speed: 6, lane: 0 },
    seq: [[2.5, C()]],
    shots: [[2.2, 'back'], [2.2, 'front'], [2.2, 'side'], [2.2, 'chase']],
  },
  kicker: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [2.6, C()]],
    shots: 'every:0.2:side',
  },
  // gerader Sprung, von hinten: Balance in der Luft und Landung
  air: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [2.0, C()]],
    shots: [2.6, 2.8, 3.0, 3.2, 3.4, 3.6, 3.8, 4.0, 4.2, 4.3, 4.4, 4.6].map((t) => [t, 'back']),
  },
  // unterdreht: nur kurz A, dann los – muss trotzdem gestanden werden (am Boden gerade drehen)
  under: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true, steer: -1 })], [0.25, C({ steer: -1 })], [2.6, C()]],
    shots: [3.9, 4.0, 4.1, 4.2, 4.3, 4.4, 4.6, 4.8].map((t) => [t, 'chase']),
  },
  // Spin bis kurz vor die Landung gehalten (früher: rasend schnelles Nachdrehen)
  late: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true, steer: 1 })], [1.25, C({ steer: 1 })], [2, C()]],
    shots: 'every:0.2:chase',
  },
  // aus 30 cm Höhe fallen lassen, 75° quer gedreht: kein Sturz, am Boden gerade drehen
  sideways: {
    start: { d: 300, speed: 11, lane: 10, drop: { h: 0.3, spin: 1.35 } },
    seq: [[2.2, C()]],
    shots: [0.15, 0.25, 0.35, 0.45, 0.55, 0.7, 0.9, 1.2].map((t) => [t, 'chase']),
  },
  // Kicker mit Japan, rechtzeitig losgelassen: muss gestanden werden
  grabok: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [0.95, C({ grab: 'japan' })], [1.5, C()]],
    shots: [3.1, 3.4, 3.7, 3.9, 4.05, 4.2, 4.35, 4.6].map((t) => [t, 'side']),
  },
  // Kicker mit Japan bis in die Landung gehalten: muss ein Sturz sein (Held the grab)
  grabland: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [1.8, C({ grab: 'japan' })], [0.6, C()]],
    shots: [3.4, 3.9, 4.2, 4.5].map((t) => [t, 'side']),
  },
  // Kicker mit 360 (A halten) und Mute-Grab
  spin: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true, steer: -1 })], [0.7, C({ steer: -1 })], [0.6, C({ grab: 'mute' })], [2, C()]],
    shots: 'every:0.2:chase',
  },
  // lange Tube am Start (muss einrasten, kein Sturz)
  tube: {
    start: { d: 50, speed: 9, lane: 0 },
    seq: [[7, C()]],
    shots: 'every:0.5:side',
  },
  // fette Rails links, Transfer A → B
  rails: {
    start: { d: 345, speed: 9, lane: -11 },
    seq: [[5, C()]],
    shots: 'every:0.5:side',
  },
  // Timberline (Neubau): Long Rail (x -8, Start 114.8) über den Step, gerade drauf
  rail1: {
    start: { d: 98, speed: 11, lane: -8 },
    seq: [[Number(process.env.DUR || 7), C()]],
    shots: 'every:0.25:side',
  },
  // gleiche Rail, aber 0.5 m daneben angefahren (Einrasten von der Seite)
  rail1off: {
    start: { d: 98, speed: 11, lane: -8.5 },
    seq: [[7, C()]],
    shots: 'every:0.25:chase',
  },
  // Long Tube (x 8, Start 114.8)
  tube1: {
    start: { d: 98, speed: 11, lane: 8 },
    seq: [[7, C()]],
    shots: 'every:0.25:side',
  },
  // Transfer A → B (x -9.5, 729 / 752)
  transfer: {
    start: { d: 712, speed: 11, lane: -9.5 },
    seq: [[6, C()]],
    shots: 'every:0.25:side',
  },
  // Down Rail → Gap → Kink Rail (x -9.5, 475 / 506)
  downkink: {
    start: { d: 458, speed: 11, lane: -9.5 },
    seq: [[6, C()]],
    shots: 'every:0.25:side',
  },
  // Long Rail: am Ende Leertaste gehalten = Pop vom Ende
  rail1end: {
    start: { d: 98, speed: 11, lane: -8 },
    seq: [[5.6, C()], [0.8, C({ jump: true })], [1.2, C()]],
    shots: 'every:0.2:side',
  },
  // Long Rail: in der Luft kurz D = 90 On (Boardslide), am Ende wieder raus
  rail1spin: {
    start: { d: 98, speed: 11, lane: -8 },
    seq: [[1.4, C()], [0.22, C({ steer: 1 })], [5.4, C()]],
    shots: 'every:0.25:chase',
  },
  // Long Rail mit Hüpfer auf der Rail und Pop am Ende
  rail1pop: {
    start: { d: 98, speed: 11, lane: -8 },
    seq: [[2.6, C()], [0.3, C({ jump: true })], [1.4, C()], [0.5, C({ jump: true })], [3, C()]],
    shots: 'every:0.25:side',
  },
  // Eindrehen: Pop laden und dabei D halten (Bilder von oben und von hinten)
  windup: {
    start: { d: 290, speed: 10, lane: 10 },
    seq: [[0.4, C()], [0.7, C({ jump: true, steer: 1 })], [0.6, C({ steer: 1 })]],
    shots: [[0.35, 'back'], [0.75, 'back'], [1.05, 'back'], [1.05, 'front'], [1.05, 'top'], [1.15, 'back'], [1.25, 'back'], [1.45, 'back']],
  },
  // auf der Rail Leertaste halten und D: man muss die Rail fertig fahren, am Ende Pop (270 Out möglich)
  railhold: {
    start: { d: 345, speed: 9, lane: -11 },
    seq: [[1.1, C()], [1.6, C({ jump: true })], [0.3, C({ jump: true, steer: 1 })], [2, C({ steer: 1 })]],
    shots: 'every:0.4:side',
  },
  // Skispuren: Kurven fahren, dann von vorne-oben auf die Spur zurückschauen
  tracks: {
    start: { d: 290, speed: 11, lane: 8 },
    seq: [[0.8, C()], [1.2, C({ steer: -1 })], [1.2, C({ steer: 1 })], [0.8, C()]],
    shots: [[4.0, 'trail'], [4.0, 'trailclose'], [4.0, 'chase']],
  },
  // Pop auf der langen Mega-Rail (geladen): hoch und wieder auf dieselbe Rail
  railpop: {
    start: { d: 296, speed: 9, lane: -11 },
    seq: [[1.9, C()], [0.5, C({ jump: true })], [2.4, C()]],
    shots: [2.3, 2.5, 2.65, 2.8, 2.95, 3.1, 3.3, 3.5].map((t) => [t, 'side']),
  },
  // Pistenrillen (Skyline hat präparierte Piste): Blick nach vorne und nach unten
  cord: {
    line: 'skyline',
    start: { d: 100, speed: 6, lane: 4 },
    seq: [[0.6, C({ pitch: -1 })]],
    shots: [[0.6, 'chase'], [0.6, 'trailclose'], [0.6, 'down']],
  },
  // Rillen auf Kicker und Landung (Skyline): müssen wie auf der Piste aussehen
  cordkick: {
    line: 'skyline',
    start: { d: 112, speed: 8, lane: -8 },
    seq: [[0.5, C()]],
    shots: [[0.1, 'down'], [0.3, 'down'], [0.3, 'side'], [0.45, 'down']],
  },
  // Pop-Spin vom Boden: A beim Pop, kurz halten, dann los – darf danach nicht mehr lange weiterdrehen
  popspin: {
    start: { d: 290, speed: 9, lane: 10 },
    seq: [[0.4, C()], [0.5, C({ jump: true, steer: -1 })], [0.2, C({ steer: -1 })], [1.6, C()]],
    shots: [1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8].map((t) => [t, 'chase']),
  },
  // Butter: Shift + D (Nose Butter) auf dem flachen Mittelteil, dann loslassen
  butter: {
    start: { d: 290, speed: 9, lane: 10 },
    seq: [[0.4, C()], [1.0, C({ slide: true, steer: 1, pitch: 1 })], [0.8, C()], [0.9, C({ slide: true, steer: -1, pitch: -1 })], [1.2, C()]],
    shots: [0.7, 1.0, 1.3, 1.6, 2.6, 2.9, 3.2, 3.6].map((t) => [t, 'chase']),
  },
  // Butter nah von der Seite: Ski auf dem Schnee? Biegen sie sich?
  butterside: {
    start: { d: 290, speed: 8, lane: 10 },
    seq: [[0.3, C()], [0.8, C({ slide: true, pitch: 1 })], [0.5, C({ slide: true, pitch: 1, steer: 1 })], [1.2, C()], [0.8, C({ slide: true, pitch: -1 })], [0.8, C()]],
    shots: [[1.0, 'sideclose'], [1.0, 'side'], [1.3, 'chase'], [1.5, 'chase'], [3.3, 'sideclose'], [3.3, 'side']],
  },
  // Pop mitten auf der Kicker-Rampe (darf nicht durch den Kicker fallen / stürzen)
  kickerpop: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[1.85, C()], [0.25, C({ jump: true })], [3, C()]],
    shots: [2.0, 2.15, 2.3, 2.45, 2.6, 2.8, 3.0, 3.4].map((t) => [t, 'side']),
  },
  // Pop auf der Kicker-Rampe laden (Ski dürfen nicht in den Boden gehen)
  kickercharge: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[1.7, C()], [0.7, C({ jump: true })], [2, C()]],
    shots: [1.9, 2.1, 2.3].map((t) => [t, 'sideclose']),
  },
  // Nose Butter die Kicker-Rampe hoch (darf nicht in den Kicker sinken)
  kickerbutter: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[1.7, C()], [0.6, C({ slide: true, pitch: 1 })], [2.4, C()]],
    shots: [1.9, 2.1, 2.3].map((t) => [t, 'sideclose']).concat([[2.1, 'side']]),
  },
  // Cork: Kicker, A + S zusammen gehalten (Spin + Backflip)
  cork: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.1, C()], [1.0, C({ steer: -1, pitch: -1 })], [1.6, C()]],
    shots: 'every:0.2:side',
  },
  // Cork auf dem Mega-Kicker (viel Flugzeit): A + S zusammen, dann los
  corkmega: {
    start: { d: 905, speed: 15, lane: 0 },
    seq: [[3.35, C()], [0.3, C({ jump: true })], [0.1, C()], [1.6, C({ steer: -1, pitch: -1 })], [2.8, C()]],
    shots: 'every:0.25:side',
  },
  // Grab-Style: Grab (GRAB=mute|japan|safety|tail|cross) lange gehalten, aus vier Richtungen
  style: {
    start: { d: 300, speed: 11, lane: 10, drop: { h: 8 } },
    seq: [[0.1, C()], [0.95, C({ grab: process.env.GRAB || 'mute' })], [1.2, C()]],
    shots: [0.55, 0.85].flatMap((t) => ['front', 'f34', 'side', 'back'].map((c) => [t, c])),
  },
  // Grab-Style auf einem echten Kicker (Timberline XL): GRAB, GT = Grab ab (s), GD = Dauer
  stylek: {
    start: { d: +(process.env.KD || 1120), speed: +(process.env.KS || 15), lane: +(process.env.KL || 7.5) },
    seq: [[+(process.env.GT || 2.6), C()], [+(process.env.GD || 1.0), C({ grab: process.env.GRAB || 'mute' })], [2.0, C()]],
    shots: (process.env.SHOTS || '').split(',').filter(Boolean).flatMap((t) => ['f34', 'side', 'back', 'front'].map((c) => [+t, c])),
  },
  // Seitlich in die Wand einer Erhöhung fahren (darf nicht hochteleportieren):
  // WD/WL = Start, WS = Lenken (+ rechts)
  wall: {
    start: { d: +(process.env.WD || 108), speed: 8, lane: +(process.env.WL || -20) },
    seq: [[2.2, C({ steer: +(process.env.WS || 1) })], [1.0, C()]],
    shots: [0.6, 1.0, 1.4, 1.8].map((t) => [t, 'back']),
  },
  // Trick auf einem echten Kicker: KD/KL/KS Start, AT = Zeit bis zum Absprung,
  // TS/TP = steer/pitch während TD Sekunden (z. B. Cork: TS=-1 TP=-1)
  trickk: {
    start: { d: +(process.env.KD || 943), speed: +(process.env.KS || 17), lane: +(process.env.KL || 10) },
    seq: [[+(process.env.AT || 2.5), C()], [0.1, C()], [+(process.env.TD || 1.0), C({ steer: +(process.env.TS || 0), pitch: +(process.env.TP || 0) })], [3, C()]],
    // SHOTS=Zeiten (s), CAMS=Kameras (z. B. side,f34)
    shots: (process.env.SHOTS || '').split(',').filter(Boolean).flatMap((t) => (process.env.CAMS || 'side').split(',').map((c) => [+t, c])),
  },
  // Luft-Style ohne Eingabe: aus H m Höhe fallen lassen, Haltung in der Luft aus vier Richtungen
  airstyle: {
    // TS/TP = steer/pitch ab 0.1 s während TD Sekunden (Flip: TP=-1), SHOTS/CAMS wie trickk
    start: { d: 300, speed: 11, lane: 10, drop: { h: +(process.env.H || 8) } },
    seq: [[0.1, C()], [+(process.env.TD || 0), C({ steer: +(process.env.TS || 0), pitch: +(process.env.TP || 0) })], [2.4, C()]],
    shots: (process.env.SHOTS || '0.3,0.7,1.0').split(',').filter(Boolean).flatMap((t) => (process.env.CAMS || 'f34,side,back,front').split(',').map((c) => [+t, c])),
  },
  // Switch anschieben: fast stehend, switch, W halten (kein Stockschub, Stöcke bleiben hinten)
  pushswitch: {
    start: { d: 150, speed: 0.5, lane: 0, switch: true },
    seq: [[2.4, C({ pitch: 1 })]],
    shots: [[0.6, 'side'], [1.2, 'side'], [1.8, 'back']],
  },
  // Bremsen: geradeaus fahren, S kurz, los, nochmal S (Seite muss gleich bleiben)
  brake: {
    start: { d: 290, speed: 12, lane: 8 },
    seq: [[0.6, C()], [0.8, C({ pitch: -1 })], [0.6, C()], [0.8, C({ pitch: -1 })], [0.5, C()]],
    shots: [[1.2, 'back'], [2.6, 'back']],
  },
  // Spin-Style: 360 ohne Grab (Kopf, Ski, Arme in der Drehung), dann Landung vorbereiten
  spinstyle: {
    start: { d: 1120, speed: 15, lane: 7.5 },
    seq: [[2.55, C()], [0.3, C({ jump: true, steer: -1 })], [0.6, C({ steer: -1, grab: process.env.GRAB || null })], [2.6, C()]],
    shots: [3.0, 3.2, 3.4, 3.6, 3.8, 4.0, 4.2, 4.4, 4.6, 4.8, 5.0, 5.2].map((t) => [t, 'side']),
  },
  // Grab-Wechsel: Mute, dann Japan
  grabswitch: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [0.45, C({ grab: 'mute' })], [0.45, C({ grab: 'japan' })], [1.4, C()]],
    shots: [3.1, 3.4, 3.7, 4.0].map((t) => [t, 'front']),
  },
  // Double Grab: Mute + Japan gleichzeitig
  doublegrab: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [0.85, C({ grab: 'mute', grab2: 'japan' })], [1.4, C()]],
    shots: [3.2, 3.5, 3.8].map((t) => [t, 'front']).concat([3.5].map((t) => [t, 'back'])),
  },
  // Rail: Pop kurz vor dem Ende – muss sauber abspringen (kein zweites Einrasten)
  railend: {
    start: { d: 345, speed: 9, lane: -11 },
    seq: [[1.1, C()], [0.5, C({ jump: true })], [Number(process.env.REL || 1.0), C({ jump: true })], [2.5, C()]],
    shots: 'every:0.25:side',
  },
  // Rail (aktuelle Map): auf die lange Rail links und kurz vor dem Ende hüpfen
  // (HOP=Sekunden bis zum Hüpfer) – darf nie durch die Rail fallen
  railhopend: {
    start: { d: 106, speed: 10, lane: -8 },
    seq: [[Number(process.env.HOP || 5.0), C()], [0.2, C({ jump: true })], [3, C()]],
    shots: 'every:0.25:side',
  },
  // Kicker mit einem Grab (GRAB=mute|safety|japan|tail|cross), kurz gehalten, Bilder seitlich und von vorne
  grab1: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.1, C()], [0.33, C({ grab: process.env.GRAB || 'mute' })], [1.6, C()]],
    shots: [[3.05, 'side'], [3.05, 'front'], [3.05, 'back'], [3.12, 'side']],
  },
  // Anschieben: fast stehend W halten (Ski: Stockschub, Board: ohne Stöcke)
  push: {
    start: { d: 150, speed: 0.5, lane: 0 },
    seq: [[2.4, C({ pitch: 1 })]],
    shots: [[0.6, 'side'], [0.9, 'side'], [1.2, 'side'], [1.5, 'side']],
  },
  // Gas geben (W) bei Tempo: Tuck-Haltung (Ski: Hände auf die Knie)
  tuck: {
    start: { d: 120, speed: 10, lane: 0 },
    seq: [[0.6, C()], [1.6, C({ pitch: 1 })]],
    shots: [[0.4, 'side'], [1.6, 'side'], [1.6, 'front']],
  },
  // 180 und danach switch weiterfahren (Haltung und Blick switch)
  switch180: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true, steer: 1 })], [0.25, C({ steer: 1 })], [2.6, C()]],
    shots: [[2.2, 'side'], [2.2, 'chase'], [5.0, 'side'], [5.0, 'chase']],
  },
  // Fahren mit Kurven, dichte Bilder von der Seite (Arme beim Fahren prüfen)
  armride: {
    start: { d: 140, speed: 10, lane: 0 },
    seq: [[0.5, C()], [0.6, C({ steer: -0.6 })], [0.6, C({ steer: 0.6 })], [0.4, C()]],
    shots: 'every:0.15:front',
  },
  // Board/Ski von oben und schräg (Sitz der Schuhe in der Bindung)
  feet: {
    start: { d: 150, speed: 6, lane: 0 },
    seq: [[0.8, C()]],
    shots: [[0.6, 'top'], [0.6, 'side'], [0.6, 'front']],
  },
  // Landung vom Kicker, dichte Bilder von der Seite ab dem Aufsetzen (Einfedern)
  landing: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [2.2, C()]],
    shots: [3.3, 3.45, 3.6, 3.75, 3.9, 4.1, 4.3, 4.5].map((t) => [t, 'side']).concat([[3.55, 'back'], [3.75, 'back']]),
  },
  // Landung mit Lenken (A gehalten während Sprung und Landung): Kippen/Einhaken prüfen
  landsteer: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.5, C()], [1.6, C({ steer: -0.7 })]],
    shots: [3.3, 3.4, 3.5, 3.6, 3.7].map((t) => [t, 'back']),
  },
  // Grafikvergleich: ruhiges Fahren, Bilder hinten/seitlich
  look: {
    start: { d: 150, speed: 10, lane: 0 },
    seq: [[1.2, C()]],
    shots: [[1.0, 'chase'], [1.0, 'side']],
  },
  // kurzer Tipp auf A in der Luft (TAP=Sekunden), wie weit dreht er?
  tap: {
    start: { d: 150, speed: 13, lane: 0 },
    seq: [[2.4, C()], [0.3, C({ jump: true })], [0.15, C()], [Number(process.env.TAP || 0.1), C({ steer: -1 })], [2.0, C()]],
    shots: [],
  },
  // Rail: Pop auf der Rail mit Mute-Grab
  railgrab: {
    start: { d: 296, speed: 9, lane: -11 },
    seq: [[1.9, C()], [0.5, C({ jump: true })], [0.55, C({ grab: 'mute' })], [2, C()]],
    shots: [2.55, 2.7, 2.85].map((t) => [t, 'side']).concat([[2.7, 'front'], [2.7, 'back']]),
  },
  // Schnee aus der Nähe: Piste, Pistenrand, Tiefschnee (LINE=… für andere Lines)
  snow: {
    start: { d: 290, speed: 5, lane: 10 },
    seq: [[0.4, C({ pitch: -1 })]],
    shots: [[0.4, 'down'], [0.4, 'trailclose'], [0.4, 'side'], [0.4, 'chase']],
  },
  // Kamera: Anfahrt auf den Kicker, Sprung, Landung (Bilder aus der Spielkamera)
  cam: {
    start: { d: 120, speed: 12, lane: 0 },
    seq: [[5.2, C()], [0.3, C({ jump: true })], [3, C()]],
    shots: 'every:0.6:chase',
  },
  // Pop auf der Piste
  ollie: {
    line: 'skyridge',
    start: { d: 135, speed: 10, lane: 24 },
    seq: [[0.4, C()], [0.5, C({ jump: true })], [1.5, C()]],
    shots: 'every:0.1:side',
  },
  // Sturz bei voller Fahrt: nach ~1.5 s dort aufstehen und weiterfahren, wo man liegt
  crashgetup: {
    line: 'skyridge',
    start: { d: 135, speed: 10, lane: 24, crash: true },
    seq: [[4.5, C()]],
    shots: [1.4, 1.7, 1.9, 2.1, 2.3, 2.6, 3.2].map((t) => [t, "chase"]),
  },
  // Pop auf der Piste mit voll geladen und gehaltener Drehung: wie weit dreht man?
  ollie360: {
    line: 'skyridge',
    start: { d: 135, speed: 10, lane: 24 },
    seq: [[0.4, C()], [0.5, C({ jump: true })], [1.5, C({ steer: 1 })]],
    shots: [],
  },
};

(async () => {
  const S = SCENES[scene];
  if (!S) throw new Error(`unbekannte Szene ${scene}: ${Object.keys(SCENES).join(', ')}`);
  const browser = await chromium.launch();
  const VW = +(process.env.VW || 640);
  const VH = +(process.env.VH || 480);
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('https://cdn.jsdelivr.net/**', (r) => {
    const u = r.request().url();
    if (u.includes('supabase')) return r.fulfill({ contentType: 'application/javascript', body: 'export function createClient(){throw new Error("offline")}' });
    const m = u.match(/three@0\.160\.0\/(.*)$/);
    if (m && THREE_DIR && fs.existsSync(path.join(THREE_DIR, m[1]))) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(THREE_DIR, m[1])) });
    return r.continue();
  });
  // Early-Access-Sperre (js/gate.js, auf main an) nur im Test aus – sonst lädt
  // die Seite ohne Anmeldung immer neu und der Test-Fahrer kommt nie ins Spiel
  await page.route('**/js/gate.js', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'gate.js'), 'utf8').replace(/export const GATE = true/, 'export const GATE = false'),
  }));
  // Grafikstufe: Q=low|mid|high (Standard low), LITE=1 = Notbremse für schwache Geräte
  await page.addInitScript(([q, lite]) => {
    try {
      localStorage.setItem('steezers.settings.v1', JSON.stringify({ quality: q, musicOn: false, master: 0 }));
      localStorage.setItem('steezers.autoq.v1', 'test');
      localStorage.setItem('steezers.litecheck.v1', 'test');
      if (lite) localStorage.setItem('steezers.lite.v1', '1');
    } catch (e) { /* egal */ }
  }, [process.env.Q || 'low', !!process.env.LITE]);
  if (process.env.INIT) await page.addInitScript(process.env.INIT);   // Test-Werte vorab setzen (z. B. globalThis.__x = 1)
  await page.goto(URL);
  await page.waitForFunction(() => window.steezers && window.steezers.menu, null, { timeout: 120000 });
  // andere Line (z. B. LINE=skyline), sonst die gespeicherte/erste
  if (S.line || process.env.LINE) await page.evaluate((id) => window.steezers.menu.selectLine(id, true), S.line || process.env.LINE);
  // Ski oder Snowboard testen: GEAR=board, STANCE=goofy
  if (process.env.GEAR || process.env.STANCE) {
    await page.evaluate(async ([g, st]) => {
      const m = await import('/js/outfit.js');
      if (g) m.outfit.set('gear', g);
      if (st) m.outfit.set('stance', st);
    }, [process.env.GEAR, process.env.STANCE]);
  }
  await page.evaluate(() => window.steezers.menu.startGame());
  await page.waitForFunction(() => window.steezers.menu.inGame && !window.steezers.menu.busy, null, { timeout: 180000 });
  // Hauptschleife anhalten: ab jetzt wird nur noch von Hand gerechnet und gerendert
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(500);

  const shots = typeof S.shots === 'string'
    ? (() => { const [, step, cam] = S.shots.split(':'); const total = S.seq.reduce((a, s) => a + s[0], 0); const l = []; for (let t = 0; t <= total + 1e-6; t += +step) l.push([+t.toFixed(3), cam]); return l; })()
    : S.shots;

  await page.evaluate((st) => {
    const { game } = window.steezers;
    game.phase = 'run';
    game._fadeDir = 0; game.fade = 0;
    game.player.reset(st.d, st.speed, st.lane);
    if (st.switch) game.player.switch = true;
    game.chase.snap();
    if (st.drop) {
      // Testfall in der Luft starten (Höhe, Drehung)
      const p = game.player;
      p._takeoff(false);
      p.pos.y += st.drop.h;
      p.spin = st.drop.spin || 0;
      p.flip = st.drop.flip || 0;
    }
    if (st.crash) game.player._crash('aufprall');   // Testfall: direkt stürzen
  }, S.start);

  // Aufprall bei Landungen mitschreiben (senkrecht zur Landung, m/s)
  await page.evaluate(() => {
    const p = window.steezers.game.player; window.__imp = [];
    const orig = p._land.bind(p);
    p._land = (h, n) => { window.__imp.push(`${Math.max(0, -p.vel.dot(n)).toFixed(1)} (Luftbremse ${(p._airBrakeK || 1).toFixed(2)}, d ${(-p.pos.z).toFixed(0)}, v ${p.speed.toFixed(1)})`); return orig(h, n); };
  });
  const DT = 1 / 60;
  const log = [];
  let t = 0;
  let si = 0;
  const sorted = shots.map((s, i) => ({ t: s[0], cam: s[1], i })).sort((a, b) => a.t - b.t);
  for (const [dur, c] of S.seq) {
    const n = Math.round(dur / DT);
    for (let k = 0; k < n; k++) {
      const rows = await page.evaluate(([c, dt]) => {
        const { game, camera } = window.steezers;
        game.update(dt, camera, c);
        const p = game.player;
        const q = p._pose;
        const cd = camera.getWorldDirection(new camera.position.constructor());
        return { cx: +camera.position.x.toFixed(3), cy: +camera.position.y.toFixed(3), cz: +camera.position.z.toFixed(3), cdx: cd.x, cdy: cd.y, cdz: cd.z,
          spinVel: +p.spinVel.toFixed(2), state: p.state, ny: p.normal.y, nz: p.normal.z,
          skiDepth: (() => {
            let deep = 0;
            const V = p.pos.constructor;
            for (const S of ['L', 'R']) {
              const ski = p.rig.legs[S].ski;
              if (ski.userData.free) continue;
              const mesh = ski.children[0];
              const B = p.rig.legs[S].skiBend ? p.rig.legs[S].skiBend.value : null;
              for (const z of [-0.8, -0.4, 0, 0.4, 0.8]) {
                // Ski-Belag inkl. Biegung (wie im Shader)
                let y = 0;
                if (B) {
                  const d = z - B.z;
                  const uF = Math.min(1, Math.max(0, (-d - 0.12) / Math.max(0.2, B.w + B.z - 0.12)));
                  const uB = Math.min(1, Math.max(0, (d - 0.12) / Math.max(0.2, B.w - B.z - 0.12)));
                  y = B.x * uF * uF + B.y * uB * uB;
                }
                const w = mesh ? new V(0, y, z).applyMatrix4(mesh.matrixWorld) : new V(0, -0.02, z).applyMatrix4(ski.matrixWorld);
                const g = p.groundAt(w.x, w.z, w.y + 0.5, new V());
                deep = Math.max(deep, g - w.y);
              }
            }
            return deep;
          })(),
          ...(() => { const w = p.rig.pivot.getWorldPosition(new p.pos.constructor()); return { wx: w.x, wy: w.y, wz: w.z }; })(),
          rlat: p.state === 'rail' && p.rail ? (() => { const r = p.rail; const V = p.pos.constructor; const a = new V().subVectors(p.pos, r.a); const sx = a.dot(r.dir); const q = r.a.clone().addScaledVector(r.dir, sx); return [+(p.pos.x - q.x).toFixed(3), +(p.pos.y - q.y).toFixed(3), +(p.pos.z - q.z).toFixed(3)]; })() : null,
          rx: p.rig.root.position.x, ry: p.rig.root.position.y, rz: p.rig.root.position.z, vx: p.vel.x, vyy: p.vel.y, vz: p.vel.z, d: +p.d.toFixed(2), x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), v: +p.speed.toFixed(2), vy: +p.vel.y.toFixed(2),
          bgap: p.rig.board && p.rig.board.visible && p.state === 'ground' ? [-0.6, 0, 0.6].map((z) => { const V = p.pos.constructor; const w = new V(0, 0, z).applyMatrix4(p.rig.board.matrixWorld); const g = p.groundAt(w.x, w.z, w.y + 0.5, new V()); return +((w.y - g) * 100).toFixed(1); }) : null,
          sgap: !(p.rig.board && p.rig.board.visible) && p.state === 'ground' ? [-0.7, 0, 0.7].map((z) => { const V = p.pos.constructor; let m = 9; for (const S of ['L', 'R']) { const w = new V(0, 0, z).applyMatrix4(p.rig.legs[S].ski.matrixWorld); const g = p.groundAt(w.x, w.z, w.y + 0.5, new V()); m = Math.min(m, w.y - g); } return +(m * 100).toFixed(1); }) : null,
          pq: p.rig.pivot.quaternion.toArray().map((x) => +x.toFixed(4)),
          ikErr: p.grab ? +(p._ikErr || 0).toFixed(3) : null,
          ...(p.rig.board && p.rig.board.visible ? { bd: [...p.rig.board.position.toArray(), ...p.rig.board.quaternion.toArray()] } : {}),
          ...(() => { const h = {}; for (const S of ['L', 'R']) { const v = p.rig.arms[S].hand.getWorldPosition(new p.pos.constructor()); p.rig.pivot.worldToLocal(v); h['h' + S] = [v.x, v.y, v.z]; } return h; })(),
          // Stock-Richtung im Oberkörper (Spitze relativ zum Griff): x aussen/innen, y oben, z hinten
          ...(() => { const o = {}; const V = p.pos.constructor; for (const S of ['L', 'R']) { const pole = p.rig.arms[S].pole; const a = pole.localToWorld(new V(0, 0, 0)); const b = pole.localToWorld(new V(0, -1, 0)); p.rig.torso.worldToLocal(a); p.rig.torso.worldToLocal(b); const d = b.sub(a).normalize(); o['pd' + S] = [+d.x.toFixed(2), +d.y.toFixed(2), +d.z.toFixed(2)]; const wa = pole.localToWorld(new V(0, 0, 0)); const wb = pole.localToWorld(new V(0, -1, 0)).sub(wa).normalize(); o['pw' + S] = +wb.y.toFixed(2); o['pv' + S] = [wb.x, wb.y, wb.z];
            // kleinster waagrechter Abstand des Stocks zur Körperachse (Hüfte), nur auf Körperhöhe: < 0.24 = im Körper
            let mn = 9; let lg = 9; const hp = p.rig.hips; for (let k = 1; k <= 10; k++) { const q = pole.localToWorld(new V(0, -0.095 * k, 0)); hp.worldToLocal(q); if (q.y > -0.85 && q.y < 0.6) mn = Math.min(mn, Math.hypot(q.x, q.z)); if (q.y > -1.0 && q.y < -0.15) lg = Math.min(lg, Math.hypot(Math.abs(q.x) - 0.13, q.z)); } o['pin' + S] = +mn.toFixed(3); o['pleg' + S] = +lg.toFixed(3); } return o; })(),
          lean: +p.lean.toFixed(3), crouch: +q.crouch.toFixed(3), tlean: +q.lean.toFixed(3), twist: +q.twist.toFixed(3), spin: +p.spin.toFixed(2), flip: +p.flip.toFixed(2) };
      }, [c, DT]);
      t += DT;
      log.push({ t: +t.toFixed(3), ...rows });
      while (si < sorted.length && sorted[si].t <= t + 1e-6) {
        const s = sorted[si++];
        await page.evaluate((cam) => {
          const { game, camera, renderer, scene } = window.steezers;
          const p = game.player;
          const cam2 = camera.clone();
          const P = p.pos.clone();
          const fwd = { x: -Math.sin(p.heading), z: -Math.cos(p.heading) };
          if (cam === 'side') { cam2.position.set(P.x - fwd.z * 5, P.y + 1.2, P.z + fwd.x * 5); cam2.lookAt(P.x, P.y + 0.9, P.z); }
          else if (cam === 'top') { cam2.position.set(P.x - fwd.x * 0.5, P.y + 4.5, P.z - fwd.z * 0.5); cam2.lookAt(P.x, P.y + 0.8, P.z); }
          else if (cam === 'back') { cam2.position.set(P.x - fwd.x * 3.6, P.y + 1.5, P.z - fwd.z * 3.6); cam2.lookAt(P.x, P.y + 0.9, P.z); }
          else if (cam === 'trail') { cam2.position.set(P.x + fwd.x * 2, P.y + 5, P.z + fwd.z * 2); cam2.lookAt(P.x - fwd.x * 12, P.y, P.z - fwd.z * 12); }
          else if (cam === 'trailclose') { cam2.position.set(P.x - fwd.x * 1.5, P.y + 1.6, P.z - fwd.z * 1.5); cam2.lookAt(P.x - fwd.x * 6, P.y, P.z - fwd.z * 6); }
          else if (cam === 'down') { cam2.position.set(P.x - fwd.x * 0.5 + 0.8, P.y + 1.7, P.z - fwd.z * 0.5); cam2.lookAt(P.x + fwd.x * 2.5, P.y, P.z + fwd.z * 2.5); }
          else if (cam === 'sideclose') { cam2.position.set(P.x - fwd.z * 2.2, P.y + 0.35, P.z + fwd.x * 2.2); cam2.lookAt(P.x, P.y + 0.25, P.z); }
          else if (cam === 'f34') { cam2.position.set(P.x + fwd.x * 2.6 - fwd.z * 2.6, P.y + 1.0, P.z + fwd.z * 2.6 + fwd.x * 2.6); cam2.lookAt(P.x, P.y + 0.7, P.z); }
          else if (cam === 'front') { cam2.position.set(P.x + fwd.x * 3.6, P.y + 1.1, P.z + fwd.z * 3.6); cam2.lookAt(P.x, P.y + 0.8, P.z); }
          cam2.aspect = innerWidth / innerHeight; cam2.updateProjectionMatrix();
          renderer.render(scene, cam2);
        }, s.cam);
        const f = `${String(s.i).padStart(2, '0')}_${s.cam}_t${s.t.toFixed(2)}.png`;
        await page.screenshot({ path: path.join(out, f), timeout: 120000 });
      }
    }
  }
  fs.writeFileSync(path.join(out, 'log.json'), JSON.stringify(log));
  const states = log.map((r) => r.state).join(' ').replace(/(\w+)( \1)+/g, '$1…');
  console.log(`Aufprall (m/s): ${(await page.evaluate(() => window.__imp)).join(', ') || '—'}`);
  console.log(`Szene ${scene}: ${log.length} Schritte, Zustände: ${states}`);
  console.log(`Rail-Zeit: ${(log.filter((r) => r.state === 'rail').length / 60).toFixed(2)} s`);
  console.log(`Tempo ${log[0].v} → ${log[log.length - 1].v} m/s, Stürze: ${log.some((r) => r.state === 'crash') ? 'JA' : 'nein'}`);
  // Kamera: Drehtempo der Blickrichtung (Grad/s) und dessen Sprünge (Ruck)
  let maxW = 0;
  let maxJ = 0;
  let prevW = null;
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1];
    const b = log[i];
    const dot = Math.min(1, a.cdx * b.cdx + a.cdy * b.cdy + a.cdz * b.cdz);
    const w = Math.acos(dot) * 180 / Math.PI / DT;
    if (prevW != null) maxJ = Math.max(maxJ, Math.abs(w - prevW));
    maxW = Math.max(maxW, w);
    prevW = w;
  }
  const maxSpin = Math.max(...log.map((r) => Math.abs(r.spinVel)));
  console.log(`Kamera: max. Drehtempo ${maxW.toFixed(0)}°/s, max. Sprung ${maxJ.toFixed(0)}°/s pro Bild; max. Spin-Tempo ${(maxSpin * 180 / Math.PI).toFixed(0)}°/s`);
  // wie weit dreht es nach dem letzten Loslassen von A/D noch weiter (Grad)
  {
    let tRel = 0; let acc = 0;
    for (const [dur, c] of S.seq) { acc += dur; if (c.steer) tRel = acc; }
    const at = log.find((r) => r.t >= tRel - 1e-6);
    const air = log.filter((r) => r.t >= tRel && r.state === 'air');
    if (at && tRel && air.length) console.log(`Nach dem Loslassen weitergedreht: ${Math.abs((air[air.length - 1].spin - at.spin) * 180 / Math.PI).toFixed(0)}°`);
  }
  // Sprünge der Figur: Bewegung pro Bild minus das, was das Tempo erklärt
  {
    let worst = 0; let at = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1]; const b = log[i];
      const dx = b.rx - a.rx - b.vx * DT; const dy = b.ry - a.ry - b.vyy * DT; const dz = b.rz - a.rz - b.vz * DT;
      const j = Math.hypot(dx, dy, dz);
      if (j > worst && b.state === a.state) { worst = j; at = b.t; }
    }
    console.log(`Figur: grösster Sprung pro Bild ${(worst * 100).toFixed(1)} cm (bei t=${at})`);
  }
  // Snowboard relativ zum Körper: grösster Sprung pro Bild (Lage in cm, Drehung in Grad)
  if (log.some((r) => r.bd)) {
    let wp = 0; let wa = 0; let atp = 0; let ata = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1].bd; const b = log[i].bd;
      if (!a || !b) continue;
      const dp = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const dot = Math.min(1, Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]));
      const da = 2 * Math.acos(dot) * 180 / Math.PI;
      if (dp > wp) { wp = dp; atp = log[i].t; }
      if (da > wa) { wa = da; ata = log[i].t; }
    }
    console.log(`Board: grösster Sprung pro Bild ${(wp * 100).toFixed(1)} cm (t=${atp}), ${wa.toFixed(1)}° (t=${ata})`);
  }
  { const g = log.filter((r) => r.bgap); if (g.length) { const avg = [0, 1, 2].map((i) => (g.reduce((a, r) => a + r.bgap[i], 0) / g.length).toFixed(1)); console.log(`Board am Boden: Abstand zum Schnee (cm, + = darüber) Tail/Mitte/Nose ${avg.join(' / ')}`); } }
  { const g = log.filter((r) => r.sgap); if (g.length) { const avg = [0, 1, 2].map((i) => (g.reduce((a, r) => a + r.sgap[i], 0) / g.length).toFixed(1)); const lo = Math.min(...g.flatMap((r) => r.sgap)).toFixed(1); console.log(`Ski am Boden: Abstand zum Schnee (cm, + = darüber) Ende/Mitte/Spitze ${avg.join(' / ')}, tiefster Punkt ${lo}`); } }
  { const g = log.filter((r) => r.ikErr != null && r.t > 0); if (g.length) { const v = g.map((r) => r.ikErr).sort((a, b) => a - b); console.log(`Grab: Hand ↔ Griffpunkt im Mittel ${(v[Math.floor(v.length / 2)] * 100).toFixed(1)} cm, max ${(v[v.length - 1] * 100).toFixed(1)} cm`); } }
  // Hände relativ zum Körper: grösster Sprung pro Bild (Zucken der Arme)
  for (const S of ['L', 'R']) {
    let worst = 0; let at = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1]['h' + S]; const b = log[i]['h' + S];
      if (!a || !b) continue;
      const j = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (j > worst) { worst = j; at = log[i].t; }
    }
    console.log(`Hand ${S}: grösster Sprung pro Bild ${(worst * 100).toFixed(1)} cm (bei t=${at})`);
  }
  {
    const g = log.filter((r) => r.state === 'ground' || r.state === 'rail');
    const worst = g.reduce((m, r) => (r.skiDepth > m.skiDepth ? r : m), { skiDepth: 0, t: 0 });
    const a = log.filter((r) => r.state === 'air');
    const worstA = a.reduce((m, r) => (r.skiDepth > m.skiDepth ? r : m), { skiDepth: 0, t: 0 });
    console.log(`Ski im Boden: tiefstens ${(worst.skiDepth * 100).toFixed(1)} cm (bei t=${worst.t}), in der Luft ${(worstA.skiDepth * 100).toFixed(1)} cm (bei t=${worstA.t})`);
  }
  // Übergänge (Einrasten, Ende, Landung): Ruck des sichtbaren Körpers (Pivot in
  // Weltkoordinaten) in den Bildern rund um den Wechsel – Bewegung pro Bild
  // minus das, was die Geschwindigkeit erklärt (cm)
  {
    const jerk = (i) => { const a = log[i - 1]; const b = log[i]; return Math.hypot(b.wx - a.wx - b.vx * DT, b.wy - a.wy - b.vyy * DT, b.wz - a.wz - b.vz * DT) * 100; };
    const out = [];
    for (let i = 1; i < log.length; i++) {
      if (log[i].state === log[i - 1].state) continue;
      let m = 0; let at = i;
      for (let k = Math.max(1, i - 2); k <= Math.min(log.length - 1, i + 8); k++) { const j = jerk(k); if (j > m) { m = j; at = k; } }
      out.push(`${log[i - 1].state}→${log[i].state} t=${log[i].t} Ruck ${m.toFixed(1)} cm (Bild ${at - i >= 0 ? '+' : ''}${at - i})`);
    }
    if (out.length) console.log('Übergänge:\n  ' + out.join('\n  '));
    // Einrasten: wie weit ist man beim ersten Rail-Bild neben/unter der Linie
    const firstRail = log.findIndex((r) => r.state === 'rail');
    if (firstRail > 0 && log[firstRail].rlat) {
      const r0 = log[firstRail - 1];
      console.log(`Einrasten bei d=${log[firstRail].d}: Lage vorher x=${r0.x} y=${r0.y}, Rest zur Linie (x,y,z) ${log[firstRail].rlat.join(', ')} m`);
    }
  }
  const lands = log.filter((r, i) => i && r.state === 'ground' && log[i - 1].state === 'air').length;
  console.log(`Landungen: ${lands}`);
  const tricks = await page.evaluate(() => window.steezers.game.tricks.tricks.map((t) => `${t.name} (${t.points}${t.quality ? ', ' + t.quality : ''})`));
  console.log(`Tricks: ${tricks.join(' | ') || '—'}`);
  const combo = await page.evaluate(() => { const c = window.steezers.game.tricks.combo; return c ? `${c.names.join(' + ')} (Topf ${c.pot})` : '—'; });
  console.log(`Offene Combo: ${combo}`);
  if (errs.length) console.log('Fehler:\n' + errs.join('\n'));
  await browser.close();
})();
