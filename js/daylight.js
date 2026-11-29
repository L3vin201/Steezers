// ==========================================================================
// daylight.js – ein Spieltag = 24 echte Minuten, für alle gleich
//
// Die Uhrzeit kommt nur aus der echten Zeit (Date.now in UTC):
//   spielStunde = (Date.now() / 60000) % 24
// So braucht es keinen Server, und alle Spieler sehen dieselbe Tageszeit.
//
// Die Stimmungen (Morgen, Tag, Abendsonne, Nacht) sind Stützpunkte auf der
// Uhr; dazwischen wird weich überblendet. Es werden nur Werte gesetzt
// (Farben, Lichtstärken, Uniforms) – kein Shader wird neu übersetzt.
// ==========================================================================

import * as THREE from 'three';
import { MOODS } from './lines.js';

/**
 * Nacht-Stimmung: Mond, Sterne und Polarlichter – dieselben Werte wie die
 * erprobte Aurora-Stimmung (im Dunkeln muss man noch fahren können).
 * Die Pisten-Flutlichter kommen mit den Liften dazu.
 */
const night = Object.assign({}, MOODS.aurora, {
  sky: Object.assign({}, MOODS.aurora.sky, { aurora: 0.5 }),
  snow: 1.2,
  night: 1,
});

/** Stützpunkte: Stunde → Stimmung. Dazwischen wird überblendet. */
const KEYS = [
  { h: 0, key: 'aurora', mood: night, night: 1 },
  { h: 4.2, key: 'aurora', mood: night, night: 1 },
  { h: 5.6, key: 'aurora', mood: night, night: 0.9 },
  { h: 6.6, key: 'sunrise', mood: MOODS.sunrise, night: 0.55 },
  { h: 9.0, key: 'day', mood: MOODS.day, night: 0 },
  { h: 15.2, key: 'day', mood: MOODS.day, night: 0 },
  { h: 17.2, key: 'goldenhour', mood: MOODS.goldenhour, night: 0.3 },
  { h: 18.5, key: 'sunset', mood: MOODS.sunset, night: 0.8 },
  { h: 20.2, key: 'aurora', mood: night, night: 1 },
  { h: 24, key: 'aurora', mood: night, night: 1 },
];

// Farben der Stützpunkte als THREE.Color (einmal beim Laden)
for (const k of KEYS) {
  const s = k.mood.sky;
  k.c = {
    top: new THREE.Color(s.top), mid: new THREE.Color(s.mid), horizon: new THREE.Color(s.horizon),
    bottom: new THREE.Color(s.bottom), glow: new THREE.Color(s.glow),
    sun: new THREE.Color(k.mood.sun.color), hemiSky: new THREE.Color(k.mood.hemi.sky),
    hemiGround: new THREE.Color(k.mood.hemi.ground), fog: new THREE.Color(k.mood.fog.color),
  };
}
const _c = new THREE.Color();
const _dir = new THREE.Vector3();
const _dir2 = new THREE.Vector3();

/** Spielstunde 0..24 (ein Spieltag = 24 echte Minuten) */
export function gameHour() {
  return ((Date.now() / 60000) % 24 + 24) % 24;
}

// Ergebnis-Objekt wird wiederverwendet (kein neues Objekt pro Bild)
const out = {
  sky: { top: 0, mid: 0, horizon: 0, bottom: 0, glow: 0, stars: 0, moon: 0, clouds: 0, aurora: 0 },
  sun: { dir: [0, 1, 0], color: 0xffffff, intensity: 1 },
  hemi: { sky: 0, ground: 0, intensity: 1 },
  fog: { color: 0, near: 200, far: 900 },
  exposure: 1,
  lamps: true,
  snow: 0,
  night: 0,
  key: 'day',
};

/**
 * Stimmung zu einer Spielstunde: weich überblendet.
 * Gibt immer dasselbe Objekt zurück (aufrufende Stelle kopiert nichts).
 */
export function sample(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && h > KEYS[i + 1].h) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const span = b.h - a.h;
  let t = span > 0 ? (h - a.h) / span : 0;
  t = t * t * (3 - 2 * t);   // weicher Übergang

  const A = a.mood;
  const B = b.mood;
  const lerp = (x, y) => x + (y - x) * t;
  const col = (k, ca, cb) => {
    out.sky[k] = _c.copy(ca).lerp(cb, t).getHex();
  };
  col('top', a.c.top, b.c.top);
  col('mid', a.c.mid, b.c.mid);
  col('horizon', a.c.horizon, b.c.horizon);
  col('bottom', a.c.bottom, b.c.bottom);
  col('glow', a.c.glow, b.c.glow);
  out.sun.color = _c.copy(a.c.sun).lerp(b.c.sun, t).getHex();
  out.hemi.sky = _c.copy(a.c.hemiSky).lerp(b.c.hemiSky, t).getHex();
  out.hemi.ground = _c.copy(a.c.hemiGround).lerp(b.c.hemiGround, t).getHex();
  out.fog.color = _c.copy(a.c.fog).lerp(b.c.fog, t).getHex();

  out.sky.stars = lerp(A.sky.stars || 0, B.sky.stars || 0);
  out.sky.moon = lerp(A.sky.moon || 0, B.sky.moon || 0);
  out.sky.clouds = lerp(A.sky.clouds || 0, B.sky.clouds || 0);
  out.sky.aurora = lerp(A.sky.aurora || 0, B.sky.aurora || 0);

  // Sonnenrichtung: zwischen den Stützpunkten wandern lassen (Länge ~60 wie
  // in den Stimmungen), damit der Schattenwurf mitläuft
  _dir.set(A.sun.dir[0], A.sun.dir[1], A.sun.dir[2]).lerp(
    _dir2.set(B.sun.dir[0], B.sun.dir[1], B.sun.dir[2]), t,
  );
  const len = _dir.length() || 1;
  out.sun.dir[0] = (_dir.x / len) * 60;
  out.sun.dir[1] = (_dir.y / len) * 60;
  out.sun.dir[2] = (_dir.z / len) * 60;
  out.sun.intensity = lerp(A.sun.intensity, B.sun.intensity);
  out.hemi.intensity = lerp(A.hemi.intensity, B.hemi.intensity);
  out.fog.near = lerp(A.fog.near, B.fog.near);
  out.fog.far = lerp(A.fog.far, B.fog.far);
  out.exposure = lerp(A.exposure, B.exposure);
  out.snow = lerp(A.snow || 0, B.snow || 0);
  out.night = lerp(a.night, b.night);
  out.lamps = out.night > 0.15;
  // Stimmungsschlüssel für die Farbstimmung (post): der nähere Stützpunkt
  out.key = t < 0.5 ? a.key : b.key;
  return out;
}
