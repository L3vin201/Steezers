// ==========================================================================
// Steezers Mountain – die offene Welt (Plan des Besitzers, Nov 2026)
//
// Ganzes Berggelände von Anfang an (Höhenfeld in js/world/mountain.js), unten
// das Skidorf, ringsum die Bergketten. Kein Start/Ziel-Band: man fährt frei.
// Das Gelände wird in Kacheln mit Detailstufen gezeichnet
// (js/world/terrainfield.js), Kollision kommt direkt aus dem Höhenfeld.
//
// Die Lifte und weitere Gebiete sind Daten (AREAS, LIFTS in mountain.js) und
// werden in den nächsten Etappen gebaut.
// ==========================================================================

import * as THREE from 'three';
import { mountainHeight, renderedHeight, AREA, LIFTS, VILLAGE, pisteInfo, villageRadius, liftDist } from '../world/mountain.js';
import { buildMountainLifts } from '../world/liftline.js';
import { buildAreaTerrain } from '../world/terrainfield.js';
import { buildSkiVillage, villageCollide } from '../world/skivillage.js';
import { buildForest } from '../world/forest.js';
import { buildPisteMarkers } from '../world/pistes.js';

const _pi = { dist: Infinity, u: 0 };

export const openberg = {
  id: 'openberg',
  noStretch: true,
  area: true,            // ganze Fläche statt Pistenband
  dynamicTime: true,     // Tageszeit läuft (js/daylight.js)
  num: '02',
  name: 'Steezers Mountain',
  mood: 'day',
  style: 'Open world',
  level: 'All levels',
  alt: 2450,
  desc: 'The whole mountain, one open playground. A village at the bottom, lifts up to the middle and freeride everywhere. More areas open up as the season goes on.',
  width: 1920,
  slope: 0,
  slopeAt: () => 0,
  curve: [],
  sides: 'open',
  lift: -1,
  finish: 1e9,           // kein Ziel
  end: 1e9,
  start: 100,            // vor der Lodge im Kessel, Blick bergwärts zu den Liften
  bareFinish: true,
  bounds: { x0: AREA.x0 + 4, x1: AREA.x1 - 4, z0: AREA.z0 + 4, z1: AREA.z1 - 4 },
  collide: villageCollide,
  // Höhe des gezeichneten Netzes (Spuren/Furchen legen sich darauf)
  surface: (x, d) => renderedHeight(x, d),
  // Tiefschnee (0..1): überall neben den Pisten; im Dorf, an der Kessel-Öffnung
  // und unter den Liftstationen ist der Schnee festgetreten
  powder: (x, d) => {
    const pd = pisteInfo(x, d, _pi).dist;
    if (pd < 1) return 0;
    const vr = villageRadius(x, d);
    const packed = Math.max(vr < VILLAGE.floor + 40 ? 1 - Math.max(0, vr - VILLAGE.floor - 10) / 30 : 0,
      d > 140 && d < 230 && Math.abs(x) < 130 ? 1 : 0);
    const k = Math.min(1, (pd - 1) / 8);
    return k * (1 - packed);
  },
  features: [],
  terrain: () => ({
    slope: () => 0,
    height: (u, d) => mountainHeight(u, d),
    startSlope: 0,
    segX: 8,
    // Gelände zeichnen: Kacheln mit Detailstufen + Kulisse
    build: ({ mats }) => buildAreaTerrain({ height: mountainHeight, area: AREA, material: mats.snow }),
    // Dorf mit Häusern, Laternen, Lichterketten (Etappe 2) und Wald
    decor: (ctx) => {
      const g = new THREE.Group();
      const village = buildSkiVillage(ctx);
      g.add(village);
      g.add(buildForest(ctx));
      g.add(buildPisteMarkers(ctx));   // Pistenstangen (blau/rot)
      // Zwei Lifte vom Dorf zur Mittelstation (Stationen, Stützen, Seile, Sessel)
      const lifts = buildMountainLifts(ctx, LIFTS);
      g.add(lifts);
      g.userData.setNight = village.userData.setNight;
      g.userData.lampSpots = village.userData.lampSpots;
      g.userData.lifts = lifts.userData.lifts;
      return g;
    },
  }),
};
