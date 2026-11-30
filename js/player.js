// ==========================================================================
// player.js – Fahrer-Figur und Fahrphysik
//
// Physik (realistisch, aber gut steuerbar):
// - Echte Erdbeschleunigung. Am Boden wirkt nur der Hangabtrieb, dazu
//   Schneereibung und Luftwiderstand (k·v²).
// - Ski führen: Kräfte quer zum Ski sind auf die Haftung der Kante begrenzt.
//   Sanfte Kurven werden gecarvt (fast ohne Tempoverlust), zu enge Kurven
//   bei Tempo werden gerutscht und kosten Geschwindigkeit.
// - Stockschübe sind schwach: in der Ebene kommt man vorwärts, bergauf nicht.
//   Bleibt man am Hang stehen, rutscht man rückwärts runter (= Switch).
// - Drehungen entstehen beim Absprung (Drehimpuls): in den ersten Zehntel-
//   sekunden nach der Kante einleiten, danach läuft die Drehung weiter und kann nur noch gebremst
//   oder leicht verstärkt werden. Landung muss in Fahrtrichtung oder genau
//   rückwärts (Switch) passieren, sonst Sturz.
// - Rails/Boxen: man rastet automatisch ein, wenn man darüber fährt oder
//   darauf landet (aus einem Spin heraus: 270 On usw.). Kein Balancieren:
//   A/D dreht auf der Rail in 90°-Schritten (Swap, Switch-up), W/S = Nose-/
//   Tail-Press, Leertaste = Pop runter, A/D in der Luft = Spin raus (270 Out).
// ==========================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { LINE, kickerLandEnd } from './park.js';
import { outfit } from './outfit.js';
import { buildBoard, placeBoard, applyGear, boardPose, boardUpperBody, boardGrabDef, boardGripPoint, boardPushPose, skatePushFeet, skateContactZ, boardLook, settleBoard, BOARD_SPREAD, BOARD_CROUCH, BOARD_LEAN, SKATE, SKATE_FLIPS } from './snowboard.js';

// --------------------------------------------------------------------------
// Feintuning – alle Werte an einer Stelle
// --------------------------------------------------------------------------

export const TUNING = {
  gravity: 9.81,
  // Widerstände
  snowFriction: 0.036,  // Gleitreibung Ski auf Schnee (μ) – flotter (schnelleres Gameplay)
  // Skate-Spiel (Beton): Rollen statt Gleiten, Anschieben bringt mehr Tempo
  rollFriction: 0.016,  // Rollwiderstand Räder auf Beton (μ)
  skatePushMax: 7.5,    // darüber wird mit dem gleichen Tritt kaum noch schneller gerollt
  skatePush: 7.2,       // maximale Beschleunigung beim Bodenkontakt (m/s²)
  skatePop: 2.15,
  skatePopCharge: 2.15,
  skateCoyote: 0.055,
  skateGrip: 7.4,
  skateTurnRadius: 4.8,
  skateRailFriction: 1.35,   // m/s²; Boardslides verzögern stärker als Grinds
  skateLedgeFriction: 1.8,
  skateSpinMax: 7.0,    // rad/s
  skateSpinAccel: 43,
  drag: 0.0046,         // Luftwiderstand aufrecht (k in a = k·v²) – bestimmt das Endtempo (~13 % schneller, Maps sind dafür länger)
  tuckDrag: 0.0030,     // in der Hocke
  speedCheck: 0.7,      // leichtes Anbremsen vor Kickern/Rails (m/s² max.), viel schwächer als früher
  tuckOverspeed: 1.3,   // in der Hocke vor Kickern so viel schneller als ideal erlaubt
  // Kante / Kurven
  carveRadius: 12,      // Kurvenradius bei voll aufgekantetem Ski (m)
  pivotRate: 1.7,       // Drehen auf der Stelle bei wenig Tempo (rad/s)
  edgeGrip: 11,         // max. Querbeschleunigung, die die Kante hält (m/s²)
  carveLoss: 0.035,     // kleiner Tempoverlust auf sauberer Kante pro Radiant
  skidFriction: 0.55,   // Bremswirkung beim Rutschen (μ quer)
  brakeDecel: 5.5,      // Bremsen mit quergestellten Ski (m/s²)
  airBrakeMin: 0.65,    // Luftbremse (Kicker): höchstens so viel Vorwärtstempo wegnehmen, sonst gar nicht
  airBrakeT: 0.35,      // … nur in den ersten so vielen Sekunden nach dem Absprung
  // Stöcke
  poleThrust: 5.8,      // Schub während des Durchziehens (m/s²) – schneller anfahren
  pushMaxSpeed: 8.5,    // darüber bringen Stockschübe nichts mehr
  poleRate: 1.4,        // Schübe pro Sekunde
  // Absprung
  popBase: 1.2,         // Ollie ohne Aufladen (m/s nach oben)
  popCharge: 1.4,       // zusätzlich bei voll geladen (Wunsch des Besitzers: Pop war zu stark)
  groundPopExtra: 0.6,  // nur Pop auf der Piste: zusätzliche Höhe bei voller Ladung
  chargeTime: 0.5,
  coyote: 0.14,         // Pop zählt noch so lange nach der Kante
  // Rotation (Drehimpuls)
  spinMax: THREE.MathUtils.degToRad(410),  // festes Drehtempo bei gehaltener Taste
  spinAccel: 48,        // weich anlaufen statt Ruck (~0.15 s bis voll, Wunsch des Besitzers: Tricks fliessen ineinander)
  flipMax: 4.95,        // rad/s solange W/S gehalten wird
  flipAccel: 28,
  spinStop: 380,       // kurzes Auslaufen beim Loslassen oder Gegenlenken (rad/s²)
  flipAssist: 2.2,      // Landehilfe Flip (überall)
  flipAssistRange: THREE.MathUtils.degToRad(65),
  flipOpenUp: 12,       // Loslassen: Strecken bremst den Flip (rad/s²)
  airDrag: 0.0020,      // weniger Bremsen in der Luft
  airGravity: 1.08,     // in der Luft etwas stärker: man fliegt weniger hoch (Wunsch des Besitzers)
  hangTime: 0.30,       // so viel weniger Schwerkraft genau am höchsten Punkt
  hangSpeed: 5,         // bis zu dieser Steig-/Fallgeschwindigkeit (m/s) wirkt die Hang-Zeit
  // Landung
  landYaw: THREE.MathUtils.degToRad(40),   // bis hier gilt die Landung als sauber (Spin)
  landSpinTolerance: THREE.MathUtils.degToRad(6), // fast gerade: kein weiterer halber Spin
  landSpinSpeed: 0.48,  // Ausdrehen auf dem Schnee, unabhängig vom Tempo in der Luft
  landSpinMax: THREE.MathUtils.degToRad(187.2),
  landPitch: THREE.MathUtils.degToRad(35), // bis hier gilt die Landung als sauber (Flip)
  // Sturz nur, wenn man nicht auf den Ski landet (Kopf/Rücken/Nase voran).
  // Unter-/überdreht auf den Ski: man rutscht kurz und dreht sich gerade.
  crashPitch: THREE.MathUtils.degToRad(72),
  railFlipMax: THREE.MathUtils.degToRad(40), // mehr Flip-Neigung beim Aufkommen auf der Rail = Sturz
  hardImpact: 20,       // senkrechte Aufprallgeschwindigkeit, ab der man stürzt (m/s) – darunter wackelig, aber gestanden
  offPiste: 12,         // so weit (m) kommt man neben die Piste, dann ist der Wald im Weg
  deepSnow: 4.5,        // max. Bremsen im Tiefschnee neben der Piste (m/s²)
  pisteAssist: 0.035,   // höchstens ~2°/s Randhilfe ohne Lenkung
  crashTime: 1.5,      // nach so vielen Sekunden steht man wieder auf (dort, wo man liegt)
  // Rails & Boxen
  railFriction: 0.2,    // Bremsen auf der Rail (m/s²) – Schwung bleibt
  boxFriction: 0.45,
  railTurnRate: 10,     // Swap durch Antippen (rad/s) – ein 90°-Schritt ~0.2 s
  wallCrash: 7,         // Aufpralltempo (m/s) gegen ein Gebäude, ab dem man stürzt
  railHopUp: 3.0,       // Hüpfer auf der Rail (kurz angetippt, ~0.45 m), man bleibt auf der Rail
  railPopCharge: 1.9,   // Pop auf der Rail: so viel mehr bei voll geladen (~1.2 m hoch)
  railTapTime: 0.14,    // kürzer gedrückt = Antippen (Swap)
  railHeldDelay: 0,  // schon gehaltenes A/D dreht nach so vielen Sekunden auf der Rail
  butterSpin: 3.6,      // Butter: Drehen auf dem Schnee um Spitze/Ende (rad/s, max.)
  butterAccel: 8,       // so schnell kommt die Drehung in Gang (rad/s²)
  butterFade: 3.5,      // ohne A/D läuft sie so aus (Reibung am belasteten Ende)
  butterDrag: 0.3,      // Butter bremst etwas (m/s²) … (Hotfix: verlor zu viel Tempo)
  butterSide: 1.3,      // … und quer zur Fahrt mehr (Ski rutschen quer)
  butterPitch: 0.17,    // so weit kippt der Fahrer auf Spitze/Ende (rad, ~10°)
  butterMin: 1.2,       // ab diesem Tempo geht ein Butter
  railSpinMin: 4.2,     // freies Drehen auf der Rail (rad/s) beim Halten …
  railSpinMax: 7.5,     // … steigt bis hierhin
  railHop: 1.2,
};

const UP = new THREE.Vector3(0, 1, 0);
// Hilfsvektoren für die weiche Boden-Normale (groundAt)
const _gp = new THREE.Vector3(); const _ga = new THREE.Vector3(); const _gb = new THREE.Vector3(); const _gc = new THREE.Vector3();
const _na = new THREE.Vector3(); const _nb = new THREE.Vector3(); const _nc = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2;
const LAND_BACK = 0.5;        // Landung schräg: unter einer Vierteldrehung über der Stellung → zurück drehen
// Spin-Boost (Wunsch des Besitzers): ganz am Anfang etwas langsamer, dann schnell
// hoch über das normale Tempo und weich zurück – fühlt sich wie ein Schub an.
// Gesamtwinkel nach ~0.5 s etwa gleich wie vorher (gleichmässig).
const SPIN_SLOW_T = 0.12;    // s: ab hier der Schub (Kamera-Stoss), vorher weiches Anlaufen (spinAccel)
const SPIN_PEAK_K = 1.12;    // kleine, weiche Spitze (× spinMax) – kein Tempo-Sprung mitten in der Drehung
const SPIN_BUMP_T = 0.5;     // s: Dauer des weichen Schubs
/**
 * Spin-Boost (Wunsch des Besitzers, fliessend): weiches Anlaufen (spinAccel), dann
 * ein runder Schub bis 1.12 × Tempo und weich zurück – eine durchgehende Kurve ohne Stufen.
 */
function spinBoostK(t) {
  if (t < SPIN_SLOW_T * 0.5) return 1;
  const u = Math.min(1, (t - SPIN_SLOW_T * 0.5) / SPIN_BUMP_T);
  const b = Math.sin(Math.PI * u);
  return 1 + (SPIN_PEAK_K - 1) * b * b;
}
const SPIN_RELEASE_DECEL = 15;   // rad/s²: Spin läuft beim Loslassen weich aus (statt hartem Stopp), Auslauf ~100°
const SPIN_ALIGN_MAX = 1.8;   // rad/s: Ausrichten ohne Schwung (langsam, weich – Wunsch des Besitzers)
const SPIN_ALIGN_EASE = 2.2;
const GETUP_SPEED = 7;      // m/s: Grundtempo nach dem Aufstehen (Wunsch des Besitzers)
const GETUP_T = 0.8;
const _QI = new THREE.Quaternion();        // s: vom Liegen in die Fahrhaltung
const ALIGN_ACCEL = 40; // rad/s²: automatisches Ausrichten in der Luft (Tasten los)

/** Winkel auf -PI..PI */
export const wrapAngle = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

// Dieselbe weiche Apex-Kurve für den Flug und die Landepunkt-Vorschau.
function airGravityAt(vy) {
  const { gravity, airGravity, hangTime, hangSpeed } = TUNING;
  if (LINE.skate) return gravity;
  const apex = 1 - THREE.MathUtils.smoothstep(Math.abs(vy), 0, hangSpeed);
  return gravity * airGravity * (1 - hangTime * apex);
}

// Beim Wechsel löst sich der alte Kontakt zuerst, dann greift die Hand neu.
function updateGripContact(contact, want, dt, airborne) {
  if (want && want !== contact.def && contact.weight < 0.12) {
    contact.def = want;
    contact.solution = null;
    contact.weight = 0;
  }
  const holding = !!want && want === contact.def;
  // Ein Grab-Wechsel bewegt beide Arme und die Ski. Die alte Stütze etwas
  // langsamer lösen, damit die Hände nicht in die neue Pose springen.
  const rate = holding ? (airborne ? 16 : 13) : want ? (airborne ? 20 : 24) : 12;
  contact.weight = damp(contact.weight, holding ? 1 : 0, rate, dt);
  if (!want && contact.weight < 0.01) {
    contact.def = null;
    contact.solution = null;
    contact.weight = 0;
  }
  return holding;
}
// weiches Rauschen (-1..1) aus drei Sinus mit krummen Frequenzen: lebendig, aber nie ruckartig
const wobble = (t, seed, f = 1) => (Math.sin(t * 1.7 * f + seed) * 0.5 + Math.sin(t * 2.9 * f + seed * 2.3) * 0.32 + Math.sin(t * 4.6 * f + seed * 4.1) * 0.18);

/**
 * Nächste saubere Stellung in Drehrichtung (Vielfaches von step).
 * back: knapp überdreht (weniger als dieser Anteil) → zurück statt weiter.
 */
function snapGoal(angle, vel, step, back) {
  const k = angle / step;
  if (vel > 0.3) return Math.ceil(k - back) * step;
  if (vel < -0.3) return Math.floor(k + back) * step;
  return Math.round(k) * step;
}

// Respawn-Punkte: Start und kurz vor jedem Feature.
// "reached" = ab hier gilt das Feature als angefahren.
// Als Funktion, weil die Line wechseln kann.
function checkpoints() {
  return [
    { d: LINE.start, reached: -Infinity, speed: 0 },
    ...LINE.features.map((f) => {
      const start = f.type === 'kicker' ? f.lip - f.length : f.start;
      return { d: start - 32, reached: start - 2, speed: f.speed || 10, x: f.x || 0 };
    }),
  ];
}

// ==========================================================================
// Figur – Freeskier mit richtiger Skikleidung
// ==========================================================================

const L_THIGH = 0.44;
const L_SHIN = 0.44;
const ANKLE_H = 0.11;
const PIVOT_Y = 0.9; // Drehpunkt für Spins/Flips (ungefähr Hüfte)
const _footAlign = new THREE.Vector3();

/**
 * Ski als eigene Geometrie: Taillierung (vorne/hinten breiter),
 * aufgebogene Twin-Tips. Die helle Fläche wird über die Materialfarbe
 * eingefärbt (Locker), Spitzen, Bindungsplatte und Streifen bleiben dunkel.
 */
function skiGeometry() {
  const N = 24;
  const half = 0.88;
  const thick = 0.018;
  const top = [];
  const pos = [];
  const col = [];
  const cBody = new THREE.Color(0xffffff);
  const cDark = new THREE.Color(0x161616);
  const cBase = new THREE.Color(0x0c0c0c);

  for (let i = 0; i <= N; i++) {
    const z = lerp(-half, half, i / N);
    const u = Math.abs(z) / half;
    const w = 0.052 + 0.012 * u * u + (u > 0.85 ? -0.02 * ((u - 0.85) / 0.15) ** 2 : 0);
    const rise = u > 0.68 ? ((u - 0.68) / 0.32) ** 2 * 0.13 : 0;
    top.push({ z, w, y: rise });
  }
  const topColor = (z) => {
    const u = Math.abs(z) / half;
    if (u > 0.88) return cDark;                 // Spitzen
    if (Math.abs(z) < 0.16) return cDark;       // Bindungsplatte
    if (u > 0.52 && u < 0.58) return cDark;     // Streifen
    return cBody;
  };
  const quad = (a, b, c, d, color) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      col.push(color.r, color.g, color.b);
    }
  };
  for (let i = 0; i < N; i++) {
    const s0 = top[i];
    const s1 = top[i + 1];
    const tl0 = [-s0.w, s0.y + thick, s0.z], tr0 = [s0.w, s0.y + thick, s0.z];
    const tl1 = [-s1.w, s1.y + thick, s1.z], tr1 = [s1.w, s1.y + thick, s1.z];
    const bl0 = [-s0.w, s0.y, s0.z], br0 = [s0.w, s0.y, s0.z];
    const bl1 = [-s1.w, s1.y, s1.z], br1 = [s1.w, s1.y, s1.z];
    quad(tl1, tr1, tr0, tl0, topColor((s0.z + s1.z) / 2));
    quad(bl0, br0, br1, bl1, cBase);
    quad(br0, tr0, tr1, br1, cBase);
    quad(bl1, tl1, tl0, bl0, cBase);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

// --------------------------------------------------------------------------
// Fahrer-Modell: Kleidung aus gedrehten Profilen (Lathe) mit Stofffalten
// --------------------------------------------------------------------------

/** Glatter Radius aus Stützpunkten [y, r] (Catmull-Rom), y aufsteigend */
function radiusAt(keys, y) {
  let i = 0;
  while (i < keys.length - 2 && y > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(0, i - 1)][1];
  const p1 = keys[i][1];
  const p2 = keys[i + 1][1];
  const p3 = keys[Math.min(keys.length - 1, i + 2)][1];
  const t = THREE.MathUtils.clamp((y - keys[i][0]) / (keys[i + 1][0] - keys[i][0]), 0, 1);
  const t2 = t * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t2 * t);
}

/**
 * Stoffröhre: Profil zwischen y0 und y1 gedreht, danach Falten eingedrückt.
 * Die Falten hängen nur von Winkel und Höhe ab – angrenzende Teile mit
 * gleichem Profil passen an der Naht zusammen.
 */
function clothTube(keys, y0, y1, { folds = 0.02, freq = 1, bunch = null, seg = 30, rows = 22 } = {}) {
  const pts = [];
  for (let i = 0; i <= rows; i++) {
    const y = lerp(y0, y1, i / rows);
    pts.push(new THREE.Vector2(radiusAt(keys, y), y));
  }
  const geo = new THREE.LatheGeometry(pts, seg);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = Math.atan2(x, z);
    let k = folds * (Math.sin(a * 5 + y * 9 * freq) * 0.6 + Math.sin(a * 9 - y * 23 * freq + 1.3) * 0.4);
    if (bunch) k += bunch(y) * (0.65 + 0.35 * Math.sin(a * 6 + 0.7));
    p.setX(i, x * (1 + k));
    p.setZ(i, z * (1 + k));
  }
  geo.computeVertexNormals();
  return geo;
}

/** Quader um die y-Achse gebogen (Skibrille), Vorderseite zeigt nach -Z */
function bentBox(w, h, d, R) {
  const geo = new THREE.BoxGeometry(w, h, d, 24, 1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / R;
    const r = R - p.getZ(i);
    p.setX(i, r * Math.sin(a));
    p.setZ(i, -r * Math.cos(a));
  }
  geo.computeVertexNormals();
  return geo;
}

// Feine Gewebestruktur als Bump-Map, einmal erzeugt und geteilt
let fabricTex = null;
function fabricTexture() {
  if (fabricTex) return fabricTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = 128 + Math.sin(x * 1.57) * Math.sin(y * 1.57) * 22 + (Math.random() - 0.5) * 46;
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  fabricTex = new THREE.CanvasTexture(c);
  fabricTex.wrapS = fabricTex.wrapT = THREE.RepeatWrapping;
  fabricTex.repeat.set(10, 6);
  return fabricTex;
}

// Profile [y, Radius]
const TORSO = [[-0.27, 0.29], [-0.2, 0.297], [0, 0.287], [0.18, 0.28], [0.3, 0.292], [0.4, 0.278], [0.47, 0.24], [0.52, 0.17], [0.55, 0.132], [0.6, 0.124], [0.62, 0.127]];
const SLEEVE = [[-0.34, 0.104], [-0.26, 0.1], [-0.12, 0.102], [-0.02, 0.104], [0.04, 0.094], [0.085, 0.064], [0.105, 0]];
const FOREARM = [[-0.28, 0.086], [-0.22, 0.093], [-0.1, 0.09], [-0.02, 0.08], [0.03, 0.068]];
const THIGH = [[-0.47, 0.146], [-0.42, 0.134], [-0.3, 0.134], [-0.1, 0.138], [0.05, 0.14]];
const SHIN = [[-0.49, 0.165], [-0.4, 0.156], [-0.22, 0.14], [-0.04, 0.126], [0.0, 0.118], [0.05, 0.1]];

/**
 * Fahrer: weite Freeski-Jacke mit farbiger Schulterpasse, Kapuze, Taschen
 * und Reissverschluss, Baggy-Hose die über die Schuhe fällt, Fäustlinge,
 * Gesicht mit Helm oder Beanie, grosse gebogene Brille, optional Halstuch.
 * Gelenk-Struktur (hips, torso, head, arms, legs) bleibt für die Posen gleich.
 * Farben kommen aus dem Outfit (applyOutfit).
 */
export function buildRider(outfitData) {
  const fabric = fabricTexture();
  const cloth = (extra = {}) => new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.86,
    sheen: 1,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0x3a3a3a),
    bumpMap: fabric,
    bumpScale: 0.35,
    side: THREE.DoubleSide,
    ...extra,
  });
  const M = {
    jacket: cloth(),
    accent: cloth(),
    pants: cloth({ roughness: 0.9 }),
    gloves: cloth({ roughness: 0.7 }),
    gaiter: cloth({ roughness: 0.95 }),
    beanie: cloth({ roughness: 0.95, bumpScale: 0.8 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3, side: THREE.DoubleSide }),
    goggleFrame: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x6fb3d6, roughness: 0.04, metalness: 0.95 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xe0ac86, roughness: 0.62 }),
    lips: new THREE.MeshStandardMaterial({ color: 0xa86a5a, roughness: 0.5 }),
    patch: new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 }),
    boot: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.3 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.6 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xa0a0a0, roughness: 0.25, metalness: 0.9 }),
    ski: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 }),
  };

  const add = (parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const cap = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14);
  const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r);
  const joint = (parent, x, y, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    if (parent) parent.add(g);
    return g;
  };

  const root = new THREE.Group();
  const pivot = joint(root, 0, PIVOT_Y);
  const body = joint(pivot, 0, -PIVOT_Y);

  // --- Hüfte / Hosenbund (wird von der langen Jacke verdeckt)
  const hips = joint(body, 0, 0.98);
  add(hips, cap(0.15, 0.08), M.pants, 0, 0.02, 0, 1, 1, 0.9).rotation.z = Math.PI / 2;

  // --- Oberkörper: weite, lange Jacke (ovaler Querschnitt)
  const torso = joint(hips, 0, 0.08);
  const JX = 1.06;
  const JZ = 0.78;
  const tube = { folds: 0.022 };
  add(torso, clothTube(TORSO, -0.27, 0.34, tube), M.jacket, 0, 0, 0, JX, 1, JZ);         // Rumpf
  add(torso, clothTube(TORSO, 0.34, 0.52, tube), M.accent, 0, 0, 0, JX, 1, JZ);          // Schulterpasse
  add(torso, clothTube(TORSO, 0.52, 0.62, tube), M.jacket, 0, 0, 0, JX, 1, JZ);          // Kragen
  add(torso, new THREE.TorusGeometry(0.296, 0.012, 6, 36), M.jacket, 0, -0.265, 0, JX, JZ, 1).rotation.x = Math.PI / 2; // Saum
  add(torso, rbox(0.016, 0.58, 0.014, 0.006), M.dark, 0, 0.05, -0.222);                  // Reissverschluss
  add(torso, rbox(0.064, 0.034, 0.008, 0.004), M.patch, 0.11, 0.27, -0.212).rotation.y = -0.25; // Logo-Patch
  for (const sx of [-1, 1]) {
    const flap = add(torso, rbox(0.15, 0.04, 0.022, 0.008), M.jacket, sx * 0.14, 0.02, -0.2);   // Taschenklappe
    flap.rotation.set(-0.08, sx * 0.38, 0);
  }
  add(torso, new THREE.SphereGeometry(0.15, 18, 10), M.jacket, 0, 0.5, 0.12, 1.25, 0.62, 0.8); // Kapuze

  // --- Kopf: Gesicht, Helm oder Beanie, Brille, optional Halstuch
  const head = joint(torso, 0, 0.735);
  head.scale.setScalar(1.32); // etwas grösser, passend zur weiten Kleidung
  add(head, new THREE.CylinderGeometry(0.052, 0.058, 0.16, 14), M.skin, 0, -0.13, 0.01);      // Hals
  add(head, new THREE.SphereGeometry(0.112, 24, 18), M.skin, 0, 0.01, 0, 0.93, 1.05, 1.04);   // Schädel
  add(head, new THREE.SphereGeometry(0.09, 20, 14), M.skin, 0, -0.05, -0.018, 0.92, 0.85, 1); // Kiefer
  add(head, new THREE.SphereGeometry(0.042, 14, 10), M.skin, 0, -0.09, -0.056, 1, 0.9, 1);    // Kinn
  add(head, new THREE.SphereGeometry(0.022, 12, 10), M.skin, 0, -0.024, -0.11, 0.8, 1.2, 1);  // Nase
  add(head, rbox(0.04, 0.009, 0.012, 0.004), M.lips, 0, -0.068, -0.094);                      // Mund
  for (const sx of [-1, 1]) add(head, new THREE.SphereGeometry(0.028, 10, 8), M.skin, sx * 0.104, 0, 0.006, 0.45, 1, 0.8); // Ohren

  // Helm: Schale mit Rand
  const helmet = joint(head, 0, 0);
  add(helmet, new THREE.SphereGeometry(0.132, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), M.helmet, 0, 0.025, 0.004, 1, 1, 1.1);
  add(helmet, new THREE.TorusGeometry(0.123, 0.008, 6, 36), M.helmet, 0, -0.024, 0.004, 1, 1.1, 1).rotation.x = Math.PI / 2;

  // Beanie: Strickmütze mit Umschlag und Bommel
  const beanie = joint(head, 0, 0);
  add(beanie, clothTube([[-0.03, 0.124], [0.03, 0.124], [0.1, 0.112], [0.15, 0.08], [0.18, 0.03], [0.185, 0.0]], -0.03, 0.185, { folds: 0.012, freq: 3 }),
    M.beanie, 0, 0.02, 0.004, 1, 1, 1.1);
  add(beanie, clothTube([[-0.035, 0.13], [0.035, 0.13]], -0.035, 0.035, { folds: 0.03, freq: 0, seg: 48, rows: 2 }), M.beanie, 0, 0.0, 0.004, 1, 1, 1.1); // Umschlag
  add(beanie, new THREE.SphereGeometry(0.048, 14, 10), M.beanie, 0, 0.215, 0.004);           // Bommel

  // Brille: gebogener Rahmen, verspiegeltes Glas, Band
  const goggles = joint(head, 0, 0.022);
  goggles.scale.z = 1.12;
  add(goggles, bentBox(0.42, 0.1, 0.024, 0.14), M.goggleFrame);
  add(goggles, bentBox(0.36, 0.08, 0.01, 0.155), M.lens);
  add(goggles, new THREE.CylinderGeometry(0.137, 0.137, 0.036, 32, 1, true), M.dark, 0, 0, 0.004, 1, 1, 0.985);

  // Halstuch über Kinn und Mund
  const gaiter = joint(head, 0, 0);
  add(gaiter, clothTube([[-0.19, 0.076], [-0.12, 0.084], [-0.06, 0.108], [-0.035, 0.112]], -0.19, -0.035, { folds: 0.05, freq: 2 }),
    M.gaiter, 0, 0, -0.008, 1, 1, 1.12);

  // --- Arme: weite Ärmel, Bündchen, Fäustlinge, Stöcke
  const arms = {};
  for (const side of [-1, 1]) {
    const shoulder = joint(torso, side * 0.3, 0.44);
    add(shoulder, clothTube(SLEEVE, -0.34, 0.105, { folds: 0.045, freq: 1.6 }), M.jacket); // Ärmel mit runder Schulter
    const elbow = joint(shoulder, 0, -0.3);
    add(elbow, new THREE.SphereGeometry(0.084, 14, 10), M.jacket);
    add(elbow, clothTube(FOREARM, -0.22, 0.03, { folds: 0.045, freq: 1.6 }), M.jacket);
    add(elbow, clothTube(FOREARM, -0.28, -0.22, { folds: 0.045, freq: 1.6 }), M.accent);       // Bündchen
    const hand = joint(elbow, 0, -0.3);
    add(hand, new THREE.CylinderGeometry(0.074, 0.068, 0.08, 16), M.gloves, 0, 0.03, 0);       // Stulpe
    add(hand, rbox(0.088, 0.13, 0.105, 0.042), M.gloves, 0, -0.05, -0.005);                    // Fäustling
    add(hand, cap(0.022, 0.04), M.gloves, side * -0.04, -0.03, -0.05).rotation.x = 0.5;       // Daumen
    const pole = joint(hand, 0, -0.02);
    add(pole, new THREE.CylinderGeometry(0.02, 0.018, 0.14, 12), M.dark, 0, 0.02, 0);           // Griff
    add(pole, new THREE.TorusGeometry(0.03, 0.006, 6, 16), M.accent, 0, 0.1, 0.01).rotation.y = Math.PI / 2; // Schlaufe
    add(pole, new THREE.CylinderGeometry(0.009, 0.007, 1.1, 8), M.metal, 0, -0.55, 0);
    add(pole, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14), M.dark, 0, -0.98, 0);       // Teller
    arms[side < 0 ? 'L' : 'R'] = { shoulder, elbow, hand, pole };
  }

  // --- Beine: Baggy-Hose staucht sich über den Schuhen, Bindung, Ski
  const skiGeo = skiGeometry();
  const bunch = (y) => (y < -0.25 ? 0.07 * Math.sin((y + 0.25) * 52) * Math.min(1, (-0.25 - y) / 0.12) : 0);
  const legs = {};
  for (const side of [-1, 1]) {
    const hip = joint(hips, side * 0.12, 0);
    add(hip, clothTube(THIGH, -0.47, 0.05, { folds: 0.035 }), M.pants);
    add(hip, rbox(0.04, 0.14, 0.15, 0.02), M.pants, side * 0.132, -0.28, 0);                   // Cargo-Tasche
    const knee = joint(hip, 0, -L_THIGH);
    add(knee, new THREE.SphereGeometry(0.122, 16, 12), M.pants);
    add(knee, clothTube(SHIN, -0.49, 0.05, { folds: 0.03, bunch }), M.pants);
    const ankle = joint(knee, 0, -L_SHIN);
    add(ankle, rbox(0.15, 0.17, 0.32, 0.045), M.boot, 0, -0.03, -0.03);
    for (const bz of [-0.12, 0.0]) add(ankle, rbox(0.16, 0.018, 0.035, 0.006), M.metal, 0, 0.0, bz);
    const ski = joint(ankle, 0, -ANKLE_H - 0.01);
    add(ski, skiGeo, M.ski);
    add(ski, rbox(0.08, 0.05, 0.08, 0.015), M.dark, 0, 0.04, -0.2);                                // Bindung vorne
    add(ski, rbox(0.08, 0.06, 0.1, 0.015), M.dark, 0, 0.045, 0.17);                                // Bindung hinten
    legs[side < 0 ? 'L' : 'R'] = { hip, knee, ankle, ski };
  }

  const rig = { root, pivot, body, hips, torso, head, arms, legs, materials: M, helmet, beanie, gaiter };
  if (riderModel) {
    const kind = riderModel.userData.kind;
    (kind === 'mixamo' ? attachMixamo : kind === 'rigged' ? attachRigged : kind === 'lowpoly' ? attachLowpoly : attachModel)(rig);
  }
  if (skiModel) fitSkis(rig);
  if (poleModel) fitPoles(rig);
  // --- Snowboard (Locker → Gear): erst nach dem Modell anhängen (das räumt die
  // Code-Teile am Körper weg). Hängt am Drehpunkt, liegt jedes Bild unter den Füssen (syncRig)
  rig.board = buildBoard(M);
  rig.board.visible = false;
  pivot.add(rig.board);
  if (outfitData) applyOutfit(rig, outfitData);
  return rig;
}

// --------------------------------------------------------------------------
// Blender-Modell (assets/models/rider.glb, gebaut mit tools/blender/build_rider.py)
// Das Modell hat ein Skelett mit denselben Gelenkpunkten wie der Fahrer hier.
// Die Gruppen (hips, torso, arms, legs …) bleiben das "Steuer-Skelett": Posen
// drehen weiter die Gruppen, syncRig überträgt das auf die Knochen.
// Ski und Stöcke bleiben aus dem Code.
// --------------------------------------------------------------------------

let riderModel = null;
let poleModel = null;  // { geo } – Meshy-Stock (assets/models/pole.glb), sonst Code-Stock

/** gltfpack speichert Positionen/Normalen als Ganzzahlen → Float-Kopie in Weltlage */
function floatGeometry(mesh) {
  const geo = new THREE.BufferGeometry();
  const get = ['getX', 'getY', 'getZ', 'getW'];
  for (const [name, a] of Object.entries(mesh.geometry.attributes)) {
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a[get[k]](i);
    geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  geo.setIndex(mesh.geometry.index);
  geo.applyMatrix4(mesh.matrixWorld);
  return geo;
}

/**
 * Stock-Modell laden. Das Meshy-Modell hat einen riesigen Griff (fast ein
 * Drittel der Länge): Griff und Teller werden auf echte Grösse skaliert, nur
 * der Schaft wird gestreckt → 1.15 m lang, 18 cm Griff. Ursprung = Griffmitte
 * (dort hält die Hand), Spitze nach -y. Einfarbig über Vertex-Farben:
 * Schaft hell, Griff/Schlaufe/Teller schwarz, Spitze Metall.
 */
const POLE_LEN = 0.84; // kürzer (Wunsch des Besitzers): wirkte zu lang
const POLE_GRIP_R = 0.024; // Griff-Radius: was weiter weg liegt, ist Schlaufe
export async function loadPoleModel(url = 'assets/models/pole.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh) return;
  const geo = floatGeometry(mesh);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const H = bb.max.y - bb.min.y;
  // Abschnitte im Modell (relativ zur Höhe): Spitze+Teller | Schaft | Griff+Schlaufe
  const yBasket = bb.min.y + H * 0.08;   // Oberkante Teller
  const yGrip = bb.min.y + H * 0.69;     // Unterkante Griff
  const yTip = bb.min.y + H * 0.035;     // unter dem Teller: Metallspitze
  const k = 0.3;                          // Massstab Griff/Teller/Dicke
  const shaft = (POLE_LEN - (bb.max.y - yGrip) * k - (yBasket - bb.min.y) * k) / (yGrip - yBasket);
  const gripMid = yGrip + (bb.max.y - yGrip) * 0.45;
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  // Mitte = Schaftachse (nicht die Bounding-Box: die Schlaufe hängt seitlich
  // raus und verschiebt sie, dann sitzt der Griff neben der Faust)
  let cx = 0, cz = 0, cn = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > yBasket + H * 0.05 && y < yGrip - H * 0.05) { cx += p.getX(i); cz += p.getZ(i); cn++; }
  }
  if (cn) { cx /= cn; cz /= cn; } else { cx = (bb.min.x + bb.max.x) / 2; cz = (bb.min.z + bb.max.z) / 2; }
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    let ny;
    if (y >= yGrip) ny = (y - gripMid) * k;
    else if (y >= yBasket) ny = (yGrip - gripMid) * k - (yGrip - y) * shaft;
    else ny = (yGrip - gripMid) * k - (yGrip - yBasket) * shaft - (yBasket - y) * k;
    p.setXYZ(i, (p.getX(i) - cx) * k, ny, (p.getZ(i) - cz) * k);
    const c = y >= yGrip || (y < yBasket && y > yTip) ? 0.05 : y <= yTip ? 0.55 : 0.82;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Schlaufe weglassen: steht aus dem Fäustling raus und flattert nicht mit.
  // Im Griffbereich alle Dreiecke entfernen, die weit von der Achse liegen
  if (geo.index) {
    const ix = geo.index.array;
    const keep = [];
    const far = (i) => p.getY(i) > (yGrip - gripMid) * k - 0.01 && Math.hypot(p.getX(i), p.getZ(i)) > POLE_GRIP_R;
    for (let t = 0; t < ix.length; t += 3) {
      if (far(ix[t]) || far(ix[t + 1]) || far(ix[t + 2])) continue;
      keep.push(ix[t], ix[t + 1], ix[t + 2]);
    }
    geo.setIndex(keep);
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  poleModel = { geo, tipY: -(POLE_LEN - (bb.max.y - gripMid) * k) };
}

const POLE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide });

/** Meshy-Stöcke in die Hände (ersetzt die Code-Stöcke) */
function fitPoles(rig) {
  for (const a of Object.values(rig.arms)) {
    for (const c of [...a.pole.children]) a.pole.remove(c);
    const m = new THREE.Mesh(poleModel.geo, POLE_MAT);
    m.castShadow = true;
    a.pole.add(m);
  }
  rig.poleTip = poleModel.tipY;
}

const _tip = new THREE.Vector3();
const _skiPt = new THREE.Vector3();
const _grip = new THREE.Vector3();
/** Arm-IK (Schulter x/z, Ellbogen): Hand an einen Weltpunkt; Lösung wird warm gehalten */
function solveArm(arm, target, cache, key) {
  const LIM = [[-2.6, 3.0], [-2.6, 2.6], [0, 2.5]];
  const err = (v) => {
    arm.shoulder.rotation.set(v[0], 0, v[1]);
    arm.elbow.rotation.set(v[2], 0, 0);
    arm.shoulder.updateMatrixWorld(true);
    return _grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld).distanceToSquared(target);
  };
  const v = (cache[key] || [arm.shoulder.rotation.x, arm.shoulder.rotation.z, arm.elbow.rotation.x]).slice();
  let best = err(v);
  let step = cache[key] ? 0.08 : 0.4;
  for (let it = 0; it < 40 && step > 0.003; it++) {
    let improved = false;
    for (let i = 0; i < 3; i++) {
      for (const sg of [1, -1]) {
        const old = v[i];
        v[i] = THREE.MathUtils.clamp(old + sg * step, LIM[i][0], LIM[i][1]);
        const e = err(v);
        if (e < best) { best = e; improved = true; break; }
        v[i] = old;
      }
    }
    if (!improved) step *= 0.5;
  }
  cache[key] = v;
  err(v);
  return Math.sqrt(best);
}
const _rootInv = new THREE.Matrix4();
/**
 * Stand-Pose (Menü/Locker): Stöcke seitlich so neigen, dass die Spitzen
 * neben den Ski stehen (Abstand dist von der Körpermitte), nicht weit draussen.
 */
export function polesBesideSkis(rig, dist = null) {
  const tipY = rig.poleTip ?? -1.1;
  rig.root.updateMatrixWorld(true);
  _rootInv.copy(rig.root.matrixWorld).invert();
  for (const a of Object.values(rig.arms)) {
    const lx = () => { a.pole.updateMatrixWorld(true); return _tip.set(0, tipY, 0).applyMatrix4(a.pole.matrixWorld).applyMatrix4(_rootInv).x; };
    a.pole.rotation.z = 0;
    const x0 = lx();
    // ohne dist: Spitze genau unter/hinter der Hand – Stöcke parallel, kein V
    let goal = Math.sign(x0) * (dist ?? 0);
    if (dist == null) { a.pole.updateMatrixWorld(true); goal = _tip.set(0, 0, 0).applyMatrix4(a.pole.matrixWorld).applyMatrix4(_rootInv).x; }
    a.pole.rotation.z = 0.05;
    const slope = (lx() - x0) / 0.05;
    a.pole.rotation.z = Math.abs(slope) > 1e-4 ? THREE.MathUtils.clamp((goal - x0) / slope, -0.6, 0.6) : 0;
  }
}
/**
 * Stöcke so neigen, dass die Spitzen nicht unter groundY (Welt) stecken –
 * für den Stand auf dem Podest im Menü / Locker. Nach applyPose aufrufen.
 */
export function keepPolesAbove(rig, groundY) {
  const tipY = rig.poleTip ?? -1.1;
  // groundY: feste Höhe (Podest) oder Funktion (x, z) → Bodenhöhe (Gelände)
  const floor = typeof groundY === 'function' ? groundY : () => groundY;
  for (const [side, a] of Object.entries(rig.arms)) {
    const p = a.pole;
    // Hocke: Stöcke aussen an den Beinen vorbei (nicht durch den Körper)
    if (rig.armFree > 0) p.rotation.z += (side === 'L' ? -1 : 1) * TUCK_PSPLAY * rig.armFree;
    // wie weit die Spitze unter dem Boden steckt (negativ = darüber)
    const depth = () => {
      p.updateMatrixWorld(true);
      _tip.set(0, tipY, 0).applyMatrix4(p.matrixWorld);
      return floor(_tip.x, _tip.z) - _tip.y;
    };
    let d = depth();
    if (d <= 0) continue;
    // Zuerst vor/zurück neigen (sieht natürlich aus), nur wenn das nicht
    // reicht, zusätzlich etwas zur Seite (Hang fällt quer ab)
    const step = 0.025;
    for (const axes of [[['x', 1], ['x', -1]], [['z', 1], ['z', -1]]]) {
      for (let i = 0; i < (axes[0][0] === 'x' ? 48 : 16) && d > 0; i++) {
        let best = null;
        let bestD = d;
        for (const [axis, sgn] of axes) {
          p.rotation[axis] += sgn * step;
          const nd = depth();
          p.rotation[axis] -= sgn * step;
          if (nd < bestD) { bestD = nd; best = [axis, sgn]; }
        }
        if (!best) break;
        p.rotation[best[0]] += best[1] * step;
        d = bestD;
      }
      if (d <= 0) break;
    }
    p.updateMatrixWorld(true);
  }
}
let skiModel = null;   // { geo, mat } – Meshy-Ski (assets/models/ski.glb), sonst Code-Ski
/** Welche Modelle schon geladen sind (Bitmaske) – Lobby baut ihre Fahrer neu, wenn sich das ändert */
export const modelsVersion = () => (riderModel ? 1 : 0) + (skiModel ? 2 : 0) + (poleModel ? 4 : 0);

/**
 * Ski-Modell laden. Das Modell liegt entlang x (Spitze bei -x), Belag bei
 * y = -0.0425, Schuhmitte bei x = 0.125. Die klobigen Bindungen aus dem
 * Modell werden flach auf den Ski gedrückt (bleiben als dunkle Montageplatte)
 * – die eigentliche Bindung baut fitSkis() passend zum Schuh.
 * Ergebnis: Spitze nach -z, Belag bei y = 0, Skimitte bei z = 0, 1.61 m lang.
 */
const SKI_PLATE = 0.0155;   // Höhe der flachen Platte über dem Belag
const SKI_WIDEN = 1.12;    // Ski etwas breiter als das Modell (Freeski)
const SKI_LEN_K = 0.9;     // Länge: 1.79 m → 1.61 m
export async function loadSkiModel(url = 'assets/models/ski.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh) return;
  const S = 0.94;
  const geo = floatGeometry(mesh);
  // Bindungsbereich flach drücken (Oberkante der Platte im Modell: y = -0.026)
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    if (x > -0.2 && x < 0.45 && p.getY(i) > -0.026) {
      p.setY(i, -0.026);
      if (n) n.setXYZ(i, 0, 1, 0);
    }
  }
  geo.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.0425, 0));   // Freestyle: Schuh in der Skimitte (Meshy hatte 12.5 cm dahinter montiert)
  geo.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));   // x → z (Spitze -x → -z)
  // kürzer (Wunsch des Besitzers): Spitze etwa auf Kopfhöhe des Fahrers → ~1.6 m
  geo.applyMatrix4(new THREE.Matrix4().makeScale(S, S, S * SKI_LEN_K));
  geo.computeBoundingSphere();
  // Einfarbig: Oberseite (Normale zeigt nach oben) bekommt die Skifarbe,
  // Seitenwangen und Belag bleiben dunkel
  const nrm = geo.attributes.normal;
  const col = new Float32Array(nrm.count * 3);
  for (let i = 0; i < nrm.count; i++) {
    const k = THREE.MathUtils.smoothstep(nrm.getY(i), 0.35, 0.7);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  skiModel = { geo };
}

/**
 * Meshy-Ski an die Schuhe setzen und eine schlanke Bindung passend zum
 * Schuh bauen. rig.boot (vom Modell, relativ zum Knöchel, vorne = -z):
 * toe/heel = Sohlen-Enden, w = Sohlenbreite. Die Ski-Gruppe liegt 1 cm
 * (+ rig.skiLift) unter der Sohle.
 */
const BIND_MATS = {
  body: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.38, metalness: 0.15 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.25, metalness: 0.9 }),
};
function fitSkis(rig) {
  const boot = rig.boot || { toe: -0.19, heel: 0.13, w: 0.12 };   // Code-Fahrer: Schuhkasten
  const mid = (boot.toe + boot.heel) / 2;
  const sole = 0.01 + (rig.skiLift || 0);   // Sohle über dem Ursprung der Ski-Gruppe
  rig.skiTint = new THREE.Color(1, 1, 1);
  rig.skiWood = rig.skiWood || { value: 0 };   // Holz-Ski (Tung-Tung-Sahur-Set)
  const rb = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r);
  // Bindung nach der gemessenen Schuhgrösse: Platte unter der ganzen Sohle,
  // Vorderbacken und Fersenautomat fassen Spitze und Ferse (überlappen den Schuh)
  const len = boot.heel - boot.toe;
  const W = boot.w;
  const geos = {
    plate: rb(W * 0.62, 0.014, len * 0.92, 0.005),
    toeBase: rb(W * 0.5, 0.022, 0.075, 0.008),
    toeWing: rb(W * 0.96, 0.03, 0.042, 0.01),
    heelBase: rb(W * 0.52, 0.03, 0.09, 0.01),
    heelCup: rb(W * 0.9, 0.042, 0.036, 0.012),
    brake: rb(W * 1.02, 0.006, 0.05, 0.003),
  };
  for (const l of Object.values(rig.legs)) {
    for (const c of [...l.ski.children]) l.ski.remove(c);
    const add = (geo, m, x, y, z) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      l.ski.add(o);
      return o;
    };
    // Ski etwas breiter (Freeski), Schuhmitte über der Ski-Mitte; jeder Ski
    // mit eigenem Material, damit er sich für sich biegen kann
    if (!skiModel.geo.boundingBox) skiModel.geo.computeBoundingBox();
    const half = (skiModel.geo.boundingBox.max.z - skiModel.geo.boundingBox.min.z) / 2;
    l.skiBend = l.skiBend || { value: new THREE.Vector4() };
    l.skiBend.value.set(0, 0, -mid, half);   // Schuhmitte im Ski = −Versatz des Ski
    const bb = skiModel.geo.boundingBox;
    rig.skiDims = rig.skiDims || { value: new THREE.Vector4(bb.min.x, bb.max.x, bb.min.z, bb.max.z) };
    const ski = add(skiModel.geo, skiMaterial(rig.skiTint, l.skiBend, rig.skiWood, rig.skiDims), 0, sole - SKI_PLATE - 0.012, mid);
    ski.scale.x = SKI_WIDEN;
    // Platte: der Schuh steht auf ihr, nicht in der Luft
    add(geos.plate, BIND_MATS.metal, 0, sole - 0.007, mid);
    // Vorderbacken: Sockel vor der Spitze, Flügel greift über die Schuhspitze
    // eng an der Spitze (runde Schuhspitzen: sonst steht der Backen davor)
    add(geos.toeBase, BIND_MATS.body, 0, sole + 0.004, boot.toe - 0.018);
    add(geos.toeWing, BIND_MATS.body, 0, sole + 0.02, boot.toe + 0.02);
    // Fersenautomat: Sockel hinter der Ferse, Schale greift über die Ferse, Stopper
    add(geos.heelBase, BIND_MATS.body, 0, sole + 0.008, boot.heel + 0.04);
    add(geos.heelCup, BIND_MATS.body, 0, sole + 0.028, boot.heel - 0.004);
    add(geos.brake, BIND_MATS.metal, 0, sole - 0.002, boot.heel + 0.075);
  }
}

/**
 * Ski-Material: einfarbig in der Locker-Farbe (keine Grafik, kein Text).
 * Oberseite in der Farbe, Kanten/Belag dunkel (Vertex-Farben aus loadSkiModel).
 */
function skiMaterial(tint, bend = null, wood = null, dims = null) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.8 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.skiTint = { value: tint };
    // Ski biegen sich (Butter, Landung): skiBend.x = Vorderteil, .y = Hinterteil
    // (Meter am Ende, + = nach oben), .z = Schuhmitte im Ski, .w = halbe Länge.
    // Ab 12 cm vor/hinter dem Schuh, quadratisch zum Ende hin – wie ein echter
    // Ski unter Druck.
    sh.uniforms.skiBend = bend || { value: new THREE.Vector4(0, 0, 0, 0.89) };
    sh.uniforms.skiWood = wood || { value: 0 };   // Design: 0 einfarbig, 1 Holz, 2 Flammen, 3 Steezers-Schriftzug
    sh.uniforms.skiDims = dims || { value: new THREE.Vector4(-0.05, 0.05, -0.89, 0.89) };
    sh.uniforms.skiLogo = { value: steezersLogoTexture() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 skiBend;\nvarying vec3 vSkiP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float d = transformed.z - skiBend.z;
          float uF = clamp((-d - 0.12) / max(0.2, skiBend.w + skiBend.z - 0.12), 0.0, 1.0);
          float uB = clamp((d - 0.12) / max(0.2, skiBend.w - skiBend.z - 0.12), 0.0, 1.0);
          transformed.y += skiBend.x * uF * uF + skiBend.y * uB * uB;
          vSkiP = position;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 skiTint;
        uniform float skiWood;
        uniform vec4 skiDims;
        uniform sampler2D skiLogo;
        varying vec3 vSkiP;
        float skiHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float skiNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(skiHash(i), skiHash(i + vec2(1.0, 0.0)), f.x), mix(skiHash(i + vec2(0.0, 1.0)), skiHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Vertex-Farbe Weiss = Oberseite (Locker-Farbe), Grau = Kante/Belag
        vec3 top = skiTint;
        // Lage auf dem Ski: u = 0 Spitze … 1 Ende, v = −1 … 1 quer
        float su = (vSkiP.z - skiDims.z) / max(0.001, skiDims.w - skiDims.z);
        float sv = (vSkiP.x - (skiDims.x + skiDims.y) * 0.5) / max(0.001, (skiDims.y - skiDims.x) * 0.5);
        if (skiWood > 2.5) {
          // Steezers-Schriftzug längs vor der Bindung (liest sich von der Seite des Fahrers)
          vec2 luv = vec2((su - 0.08) / 0.34, sv * 0.5 + 0.5);
          float a = (luv.x > 0.0 && luv.x < 1.0) ? texture2D(skiLogo, vec2(luv.x, luv.y)).a : 0.0;
          top = mix(top, vec3(0.92), a);
          // dünne Linie entlang der Kante
          top = mix(top, vec3(0.75, 0.02, 0.02), (1.0 - smoothstep(0.78, 0.84, abs(sv))) * smoothstep(0.7, 0.76, abs(sv)) * step(0.46, su));
        } else if (skiWood > 1.5) {
          // Flammen von der Spitze her: Zungen, die nach hinten auslaufen
          float tongue = 0.34 + 0.07 * sin(sv * 9.0 + 1.3) + 0.04 * sin(sv * 23.0) + 0.03 * skiNoise(vec2(sv * 6.0, su * 20.0));
          float f = 1.0 - smoothstep(tongue - 0.02, tongue + 0.005, su);
          float inner = 1.0 - smoothstep(tongue * 0.62 - 0.02, tongue * 0.62 + 0.01, su);
          vec3 fl = mix(vec3(0.85, 0.12, 0.0), vec3(1.0, 0.62, 0.05), inner);
          top = mix(top, fl, f);
        } else if (skiWood > 0.5) {
          // Holz: Maserung läuft der Länge nach, leicht gewellt, dunkle Fasern
          vec2 q = vec2(vSkiP.x * 60.0, vSkiP.z * 2.2);
          float w = skiNoise(q * vec2(0.35, 1.0)) * 3.0 + skiNoise(q * vec2(0.9, 3.0)) * 0.8;
          float g = 0.5 + 0.5 * sin(vSkiP.x * 230.0 + w * 2.6);
          top = mix(vec3(0.33, 0.085, 0.02), vec3(0.5, 0.17, 0.045), smoothstep(0.4, 1.0, g) * 0.6);
          top = mix(top, vec3(0.14, 0.032, 0.008), smoothstep(0.85, 0.98, 1.0 - g) * 0.5);
          top = mix(top, vec3(0.14, 0.032, 0.008), smoothstep(0.7, 0.85, skiNoise(vec2(vSkiP.x * 400.0, vSkiP.z * 9.0))) * 0.25);
        }
        diffuseColor.rgb = mix(vec3(0.03), top, diffuseColor.r);`);
  };
  mat.customProgramCacheKey = () => 'ski-tint';
  return mat;
}

/**
 * Fahrer-Modelle (Meshy, Mixamo-Skelett) und was je Modell anders ist:
 * slotRef = mittlere Helligkeit je Farbzone im Original (aus dem Masken-Skript),
 * shinK = Unterschenkel-Länge.
 */
const RIDER_MODELS = {
  'rider_rookie.glb': {
    slotRef: [1, 0.812, 0.218, 0.218, 0.0345, 0.367, 0.0297, 0.816, 0.6875, 0.0345, 0.42, 1, 1],
    shinK: 0.9,
    fixes: true,      // weite Hose, grosse Schuhe: Modell wird angepasst
  },
  // Neuer Fahrer (Modell des Besitzers, Nov 2026): Skelett tools/blender/rig_rider.py,
  // Maske tools/meshy/build_mask_snowbound.py
  'rider_snowbound.glb': {
    slotRef: [1.0, 0.02, 0.02, 0.9691, 0.02, 0.02, 0.0704, 0.9823, 0.7135, 1.0, 0.9554, 1.0, 1.0],
    shinK: 1,
    noFit: true,      // weiter Schnitt ist im Modell: keine Baggy-Verformung im Shader
    shadeMin: 0.9,    // Bemalung fast flach: Schattierung kaum übernehmen (keine Sprenkel)
    vertexSlots: true, // Farbzone pro Punkt (UV-Karte stark zerstückelt)
  },
  // Fahrer «Arctic» (Modell des Besitzers aus Meshy, mit Meshy-Skelett, Nov 2026),
  // Maske tools/meshy/build_mask_snowbound.py
  'rider_arctic.glb': {
    slotRef: [1.0, 0.02, 0.02, 0.9641, 0.02, 0.02, 0.1787, 0.9911, 0.5734, 1.0, 0.4625, 1.0, 1.0],
    shinK: 1,
    noFit: true,
    shadeMin: 0.9,
    vertexSlots: true,
    armMinK: 0.35,    // Arme nah am Körper, aber die Jacke bleibt hinten breit
    flatCloth: true,  // einfarbig, glatt (Wunsch des Besitzers: clean wie im Shop-Bild)
    headZones: { top: 1.585, band: 1.43, hair: 1.488 },   // Kopf pro Bildpunkt (headZonesShader)
    torsoK: 0.92,     // Oberkörper etwas kürzer (Wunsch des Besitzers)
    armK: 0.92,       // Arme etwas kürzer
    fitGeo: { arm: [0.222, 1.225, 0.43, 0.62], leg: [0.074, 0.684, 0.117, 0.124], hem: 0.72 },   // Baggy-Schnitt (fitGeoShader)
    // Schultern rund statt eckig (Wunsch des Besitzers, von hinten): fallen vom Kragen schräg ab,
    // Ecke abgerundet (shoulderShader). Masse aus dem Modell: Kragen x 0.145, Schulterkante x ~0.25 auf y 1.345
    shoulder: { neckX: 0.14, edgeX: 0.275, top: 1.345, drop: 0.052, round: 0.018 },
    // Beine gerade nach unten wie im Modell (Bild des Besitzers), kein A-Stand
    // (Abspreizen liess die Knie nach innen wirken); Füsse etwas auseinander
    wristY: 0.805,    // Fäustling/Ärmel: gerade Grenze im Shader (Ruhelage)
    legSpread: 0,     // fast senkrecht (Modell: Beine 0.08 rad gespreizt)
    hipWiden: 0.04,   // m je Seite: Hosenbeine berühren sich unten nicht
  },
  // Skater (Modell des Besitzers aus Meshy mit Mixamo-Skelett, Nov 2026 – Skate-Umbau):
  // Hoodie (Jacke), Hose, Schuhe, Beanie (Kopfbedeckung), Haut. Maske tools/meshy/build_mask_skater.py
  'rider_skater.glb': {
    slotRef: [1.0, 0.6172, 1.0, 0.2984, 1.0, 0.02, 1.0, 1.0, 0.3727, 1.0, 0.4827, 1.0, 1.0],
    shinK: 1,
    noFit: true,
    shadeMin: 0.9,
    vertexSlots: true,
    armMinK: 0.35,
    flatCloth: true,
    legSpread: 0,
    hipWiden: 0.04,
  },
  // tools/meshy/build_mask_sentinel.py
  'rider_sentinel.glb': {
    slotRef: [1, 0.7902, 0.02, 0.02, 0.02, 0.02, 0.5972, 0.7454, 1, 1, 0.68, 0.02, 0.02],
    shinK: 1,
  },
};
const RIDER_URL = 'assets/models/rider_skater.glb?v=1';   // Skate-Umbau: Skater des Besitzers (vorher rider_arctic.glb?v=4)   // ?v hochzählen, wenn das Modell neu gebaut wird (Cache)

/** Modell einmal laden (vor dem ersten buildRider). Schlägt es fehl, bleibt der Code-Fahrer. */
export async function loadRiderModel(url = RIDER_URL) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  // erst am Ende als "geladen" melden: sonst baut z. B. die Locker-Vorschau
  // den Fahrer, bevor die Farbmaske da ist, und alles bleibt grau
  const model = gltf.scene;
  let rigged = false;
  model.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.some((b) => b.name === 'shoulder_L')) rigged = true; });
  let mixamo = false;
  model.traverse((o) => { if (o.isBone && /^mixamorig:?Hips$/.test(o.name)) mixamo = true; });
  model.userData.kind = mixamo ? 'mixamo' : rigged ? 'rigged' : /lowpoly/.test(url) ? 'lowpoly' : 'blender';
  if (mixamo) {
    // Farbzonen-Maske (gleiche UVs wie die Textur): sagt pro Texel, ob er
    // Jacke, Hose, Helm … ist – damit lässt sich das bemalte Modell umfärben
    try {
      const tex = await new THREE.TextureLoader().loadAsync(url.replace(/\.glb(\?.*)?$/, '_mask.png$1'));
      tex.flipY = false;
      tex.magFilter = tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.NoColorSpace;
      model.userData.mask = tex;
    } catch (err) {
      console.warn('Farbmaske fehlt – Fahrer bleibt in Originalfarben', err);
    }
  }
  const cfg = RIDER_MODELS[url.split('/').pop().split('?')[0]] || {};
  model.userData.cfg = cfg;
  // Anpassungen nur für Modelle, die sie brauchen (weite Hose, grosse Schuhe)
  if (mixamo && cfg.fixes) { cutLegWeb(model); slimShins(model); shrinkBoots(model); }
  // stark zerstückelte UV-Karte (Snowbound): Farbzone pro Punkt statt aus dem Bild
  if (mixamo && cfg.vertexSlots && model.userData.mask) bakeVertexSlots(model, model.userData.mask.image);
  riderModel = model;
}

/**
 * Farbzone (SLOTS) pro Punkt aus der Maske lesen – gemessen in der Mitte jedes
 * Dreiecks, nie am Rand. Bei Modellen mit vielen kleinen UV-Flecken liest die
 * Maske an den Fleckrändern sonst die Zone des Nachbarn (Sprenkel: schwarze
 * Punkte auf der weissen Hose, weisse auf der Jacke). Ergebnis: Attribut slotId.
 */
function bakeVertexSlots(model, img) {
  if (!img || typeof document === 'undefined') return;
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, cv.width, cv.height).data;
  const W = cv.width, H = cv.height;
  const zoneAt = (u, v) => {
    const x = Math.min(W - 1, Math.max(0, Math.floor(u * W)));
    const y = Math.min(H - 1, Math.max(0, Math.floor(v * H)));
    return px[(y * W + x) * 4];
  };
  const NZ = SLOTS.length;
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.uv) return;
    const g = o.geometry;
    const uv = g.attributes.uv;
    const n = uv.count;
    const votes = new Uint16Array(n * NZ);
    const index = g.index ? g.index.array : null;
    const tris = index ? index.length / 3 : n / 3;
    for (let t = 0; t < tris; t++) {
      const a = index ? index[t * 3] : t * 3, b = index ? index[t * 3 + 1] : t * 3 + 1, c = index ? index[t * 3 + 2] : t * 3 + 2;
      const z = zoneAt((uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3, (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3);
      if (z <= 0 || z >= NZ) continue;
      votes[a * NZ + z]++; votes[b * NZ + z]++; votes[c * NZ + z]++;
    }
    const slot = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let best = 0, bestN = 0;
      for (let z = 1; z < NZ; z++) if (votes[i * NZ + z] > bestN) { bestN = votes[i * NZ + z]; best = z; }
      slot[i] = best || zoneAt(uv.getX(i), uv.getY(i));
    }
    g.setAttribute('slotId', new THREE.BufferAttribute(slot, 1));
  });
}

/**
 * Stoff zwischen den Beinen weg: Dreiecke, die vom linken zum rechten
 * Hosenbein reichen (unterhalb vom Schritt), fliegen aus dem Index – sonst
 * hängt dort eine Verbindung, die sich beim Fahren spannt.
 */
function cutLegWeb(model) {
  model.updateMatrixWorld(true);
  let up = null;
  model.traverse((o) => { if (o.isBone && /LeftUpLeg$/.test(o.name)) up = o; });
  if (!up) return;
  const crotch = up.getWorldPosition(new THREE.Vector3()).y - 0.08;
  const v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry.index) return;
    const pos = o.geometry.attributes.position;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    const bs = o.skeleton.bones;
    // Seite je Punkt: +1 linkes Bein, -1 rechtes, 0 sonst; nur unterhalb vom Schritt
    const side = new Int8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      if (v.y > crotch) continue;
      let l = 0;
      let r = 0;
      for (let k = 0; k < 4; k++) {
        const b = bs[si.getComponent(i, k)];
        const w = sw.getComponent(i, k);
        if (!b || w <= 0) continue;
        if (/Left(UpLeg|Leg|Foot|ToeBase)$/.test(b.name)) l += w;
        else if (/Right(UpLeg|Leg|Foot|ToeBase)$/.test(b.name)) r += w;
      }
      side[i] = l > 0.5 ? 1 : r > 0.5 ? -1 : 0;
    }
    const src = o.geometry.index.array;
    const keep = [];
    for (let t = 0; t < src.length; t += 3) {
      const a = side[src[t]];
      const b = side[src[t + 1]];
      const c = side[src[t + 2]];
      const hasL = a > 0 || b > 0 || c > 0;
      const hasR = a < 0 || b < 0 || c < 0;
      if (hasL && hasR) continue;
      keep.push(src[t], src[t + 1], src[t + 2]);
    }
    o.geometry.setIndex(keep);
  });
}

/**
 * Unterschenkel schmaler, nach unten zunehmend: Punkte am Schienbein-Knochen
 * rücken zur Knochenachse (weich nach Skin-Gewicht, keine Kante am Knie).
 */
function slimShins(model) {
  model.updateMatrixWorld(true);
  const bone = {};
  model.traverse((o) => { if (o.isBone) bone[o.name.replace(/^mixamorig:?/, '')] = o; });
  const seg = {};
  for (const S of ['Left', 'Right']) {
    if (!bone[`${S}Leg`] || !bone[`${S}Foot`]) return;
    const A = bone[`${S}Leg`].getWorldPosition(new THREE.Vector3());
    const B = bone[`${S}Foot`].getWorldPosition(new THREE.Vector3());
    seg[S] = { A, dir: B.clone().sub(A), len2: A.distanceToSquared(B) };
  }
  const v = new THREE.Vector3();
  const q = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pos = o.geometry.attributes.position;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    const bs = o.skeleton.bones;
    const inv = o.matrixWorld.clone().invert();
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      let S = null;
      for (let k = 0; k < 4; k++) {
        const b = bs[si.getComponent(i, k)];
        const m = b && b.name.match(/(Left|Right)Leg$/);
        if (m) { w += sw.getComponent(i, k); S = m[1]; }
      }
      if (!S || w <= 0) continue;
      const g = seg[S];
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const t = Math.min(1, Math.max(0, q.copy(v).sub(g.A).dot(g.dir) / g.len2));
      q.copy(g.dir).multiplyScalar(t).add(g.A);
      const k = 1 - SHIN_SLIM * Math.pow(t, 1.3) * w;
      v.sub(q).multiplyScalar(k).add(q).applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
  });
}

/**
 * Skischuhe des Modells etwas kleiner (wirkten zu gross): Punkte, die am Fuss
 * hängen, rücken zur Fussmitte; die Sohle bleibt auf gleicher Höhe (Ski und
 * Bindung passen weiter). Übergang zur Hose über das Skin-Gewicht, ohne Kante.
 */
const BOOT_K = 0.82;    // Länge/Breite
const BOOT_KY = 0.9;    // Höhe
const SHIN_SLIM = 0.32; // Hose am Unterschenkel unten so viel schmaler (oben am Knie 0)
function shrinkBoots(model) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const isFoot = (b) => /(Left|Right)(Foot|ToeBase|Toe_End)$/.test(b.name);
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pos = o.geometry.attributes.position;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    const bs = o.skeleton.bones;
    const inv = o.matrixWorld.clone().invert();
    const foot = (i) => {
      let w = 0;
      let left = 0;
      for (let k = 0; k < 4; k++) {
        const b = bs[si.getComponent(i, k)];
        const wk = sw.getComponent(i, k);
        if (b && wk > 0 && isFoot(b)) { w += wk; left += /Left/.test(b.name) ? wk : 0; }
      }
      return { w, side: left > w / 2 ? 'L' : 'R' };
    };
    // Mitte und Sohle je Fuss
    const c = { L: { x: 0, z: 0, n: 0, y0: Infinity }, R: { x: 0, z: 0, n: 0, y0: Infinity } };
    for (let i = 0; i < pos.count; i++) {
      const f = foot(i);
      if (f.w < 0.5) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const a = c[f.side];
      a.x += v.x; a.z += v.z; a.n++;
      a.y0 = Math.min(a.y0, v.y);
    }
    if (!c.L.n || !c.R.n) return;
    for (const a of [c.L, c.R]) { a.x /= a.n; a.z /= a.n; }
    for (let i = 0; i < pos.count; i++) {
      const f = foot(i);
      if (f.w <= 0) continue;
      const a = c[f.side];
      const k = 1 - (1 - BOOT_K) * f.w;
      const ky = 1 - (1 - BOOT_KY) * f.w;
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      v.set(a.x + (v.x - a.x) * k, a.y0 + (v.y - a.y0) * ky, a.z + (v.z - a.z) * k).applyMatrix4(inv);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    o.geometry.computeBoundingBox();
    o.geometry.computeBoundingSphere();
  });
}

// Kleidung etwas weiter (Freestyle-Look): Jacke und Hose werden von der
// Knochenachse weggeschoben, weich nach Skin-Gewichten. Hände, Schuhe und
// Kopf bleiben. Hose unten etwas weiter (fällt locker), Beininnenseite
// weniger (Lücke bleibt). k = Faktor quer zum Glied, t = 0 oben, 1 unten.
const BAGGY = {
  UpLeg: { to: 'Leg', k: (t) => 1.04, inner: 1.0 },
  Leg: { to: 'Foot', k: (t) => 1.04, inner: 1.0 },   // Modell ist schon weit geschnitten
  Arm: { to: 'ForeArm', k: (t) => 1.04 },
  ForeArm: { to: 'Hand', k: (t) => 1.04 - 0.04 * Math.max(0, t - 0.8) / 0.2 },
  Spine: { to: 'Spine2', k: (t) => 1.03, torso: true },
  Spine1: { to: 'Neck', k: (t) => 1.05 - 0.04 * t, torso: true },
  Hips: { to: 'Spine', k: (t) => 1.03, torso: true },
};
const CLOTH_SLOTS = new Set([1, 2, 3]);   // Jacke, Akzent, Hose (Farbmaske)

function baggyClothes(model, mask) {
  model.updateMatrixWorld(true);
  const img = mask.image;
  if (!img || typeof document === 'undefined') return;
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, cv.width, cv.height).data;
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const bs = o.skeleton.bones;
    const idx = new Map(bs.map((b, i) => [b.name.replace(/^mixamorig:?/, ''), i]));
    const at = (i) => new THREE.Vector3().applyMatrix4(o.skeleton.boneInverses[i].clone().invert()).applyMatrix4(o.bindMatrixInverse);
    const mid = at(idx.get('Hips') ?? 0);
    const seg = new Map();
    const add = (name, c) => {
      const a = idx.get(name);
      const b = idx.get(c.to);
      if (a == null || b == null) return;
      const A = at(a);
      const B = at(b);
      seg.set(a, { ...c, A, dir: B.clone().sub(A), len2: Math.max(1e-6, A.distanceToSquared(B)) });
    };
    for (const side of ['Left', 'Right']) {
      for (const n of ['UpLeg', 'Leg', 'Arm', 'ForeArm']) add(side + n, { ...BAGGY[n], to: side + BAGGY[n].to });
    }
    for (const n of ['Hips', 'Spine', 'Spine1']) add(n, BAGGY[n]);
    const pos = o.geometry.attributes.position;
    const uv = o.geometry.attributes.uv;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    if (!uv) return;
    const slotOf = (i) => {
      const x = Math.min(cv.width - 1, Math.max(0, Math.floor((uv.getX(i) % 1) * cv.width)));
      const y = Math.min(cv.height - 1, Math.max(0, Math.floor((uv.getY(i) % 1) * cv.height)));
      return px[(y * cv.width + x) * 4];
    };
    // Punkte an derselben Stelle (UV-Nähte) gleich verschieben, sonst reisst es
    const groups = new Map();
    for (let i = 0; i < pos.count; i++) {
      const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
      const g = groups.get(key) || { ids: [], cloth: 0, n: 0 };
      g.ids.push(i);
      g.n++;
      if (CLOTH_SLOTS.has(slotOf(i))) g.cloth++;
      groups.set(key, g);
    }
    const v = new THREE.Vector3();
    const q = new THREE.Vector3();
    const off = new THREE.Vector3();
    for (const g of groups.values()) {
      if (g.cloth * 2 < g.n) continue;           // nur Kleidung
      const i = g.ids[0];
      v.fromBufferAttribute(pos, i);
      off.set(0, 0, 0);
      let any = false;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        const sg = w > 0 && seg.get(si.getComponent(i, k));
        if (!sg) continue;
        const t = Math.min(1, Math.max(0, q.copy(v).sub(sg.A).dot(sg.dir) / sg.len2));
        q.copy(sg.dir).multiplyScalar(t).add(sg.A);
        if (sg.torso) q.y = v.y;                  // Rumpf nur waagrecht weiten
        let kk = sg.k(t);
        if (sg.inner && Math.abs(v.x - mid.x) < Math.abs(q.x - mid.x)) kk = sg.inner;
        off.addScaledVector(v.clone().sub(q), w * (kk - 1));
        any = true;
      }
      if (any) for (const j of g.ids) pos.setXYZ(j, pos.getX(j) + off.x, pos.getY(j) + off.y, pos.getZ(j) + off.z);
    }
    pos.needsUpdate = true;
    o.geometry.computeVertexNormals();
    o.geometry.computeBoundingBox();
    o.geometry.computeBoundingSphere();
  });
}

/**
 * Schuhsohle des linken Fusses aus dem Modell messen (Ruhelage, umgedreht:
 * vorne = -z), relativ zum Knöchel: toe/heel = Sohlen-Enden, w = Breite.
 */
function measureBoot(model, F, foot, footY) {
  const v = new THREE.Vector3();
  let toe = 0, heel = 0, x0 = Infinity, x1 = -Infinity, n = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(F);
      if (v.y > footY + 0.03 || Math.sign(v.x) !== Math.sign(foot.x) || Math.abs(v.x - foot.x) > 0.15) continue;
      const z = v.z - foot.z;
      toe = Math.min(toe, z);
      heel = Math.max(heel, z);
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      n++;
    }
  });
  if (n < 10) return { toe: -0.237, heel: 0.046, w: 0.13 };
  return { toe, heel, w: Math.min(0.16, x1 - x0) };
}

// Farbzonen der Maske (Wert im Rotkanal) → Outfit
const SLOTS = ['', 'jacket', 'accent', 'pants', 'gloves', 'headwear', 'lens', 'frame', 'skin', 'recess', 'boots', 'gaiter', 'gaiterNeck'];
// mittlere Helligkeit (linear) jeder Zone im Original – daraus wird die
// Schattierung der Textur auf die neue Farbe übertragen (tools/meshy/build_mask_rookie.py)
// Schuhe: Bezug auf die helle Schale (nicht den Median mit Sohle und Schnallen)
const SLOT_REF = RIDER_MODELS['rider_rookie.glb'].slotRef;   // Ersatz, falls ein Modell keine eigenen Werte hat

/** Material des Modells so erweitern, dass die Zonen der Maske umgefärbt werden */
// --------------------------------------------------------------------------
// Miuch-Kopf: grosser, freundlicher Kuhkopf (aus einfachen Formen gebaut)
// --------------------------------------------------------------------------
let _cowTex = null;
function cowTexture() {
  if (_cowTex) return _cowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#f2efe8';
  g.fillRect(0, 0, 512, 512);
  // Flecken: feste Zufallsfolge, damit jeder Kuhkopf gleich aussieht
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.fillStyle = '#141414';
  for (let i = 0; i < 9; i++) {
    const cx = rnd() * 512;
    const cy = rnd() * 512;
    const r = 34 + rnd() * 40;
    const ph = rnd() * 6.28;
    // weicher, runder Fleck (wenige, sanfte Ausbuchtungen)
    g.beginPath();
    for (let a = 0; a <= 48; a++) {
      const t = (a / 48) * Math.PI * 2;
      const rr = r * (0.86 + 0.16 * Math.sin(t * 2 + ph) + 0.08 * Math.cos(t * 3 - ph * 1.7));
      g[a ? 'lineTo' : 'moveTo'](cx + Math.cos(t) * rr * 1.3, cy + Math.sin(t) * rr);
    }
    g.fill();
  }
  _cowTex = new THREE.CanvasTexture(cv);
  _cowTex.colorSpace = THREE.SRGBColorSpace;
  return _cowTex;
}

function buildCowHead() {
  const grp = new THREE.Group();
  grp.name = 'cowHead';
  const hide = new THREE.MeshStandardMaterial({ map: cowTexture(), roughness: 0.75 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xe9a7a0, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1414, roughness: 0.5 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const horn = new THREE.MeshStandardMaterial({ color: 0xeee2c4, roughness: 0.55 });
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    grp.add(m);
    return m;
  };
  // Kopf (vorne = -z wie der Fahrer)
  add(new RoundedBoxGeometry(0.44, 0.44, 0.5, 5, 0.13), hide, 0, 0, 0);
  // Schnauze mit Nasenlöchern
  add(new RoundedBoxGeometry(0.36, 0.2, 0.16, 4, 0.07), pink, 0, -0.11, -0.28);
  const nose = new THREE.SphereGeometry(0.028, 12, 10);
  add(nose, dark, -0.075, -0.1, -0.36, 1, 0.75, 0.5);
  add(nose, dark, 0.075, -0.1, -0.36, 1, 0.75, 0.5);
  // Augen
  const eye = new THREE.SphereGeometry(0.05, 16, 12);
  const pupil = new THREE.SphereGeometry(0.027, 12, 10);
  for (const sx of [-1, 1]) {
    add(eye, white, sx * 0.11, 0.07, -0.235);
    add(pupil, dark, sx * 0.11, 0.065, -0.275);
    // Ohren (flach, leicht nach unten)
    const ear = add(new THREE.SphereGeometry(0.1, 16, 12), hide, sx * 0.29, 0.08, -0.02, 1.15, 0.5, 0.75);
    ear.rotation.z = sx * -0.35;
    add(new THREE.SphereGeometry(0.06, 12, 10), pink, sx * 0.3, 0.075, -0.06, 1.1, 0.4, 0.5).rotation.z = sx * -0.35;
    // Hörner
    const h = add(new THREE.ConeGeometry(0.035, 0.15, 12), horn, sx * 0.15, 0.27, 0.0);
    h.rotation.z = sx * -0.45;
  }
  // Mitte des Kopfs über dem Kopfgelenk, etwas nach vorne
  grp.position.set(0, 0.13, -0.03);
  return grp;
}

// --------------------------------------------------------------------------
// Tung-Tung-Sahur-Kopf: der ganze Kopf ist ein Holzklotz (wie ein Stück vom
// Baseballschläger) mit grossen Augen, dicken Brauen, Nase und breitem Grinsen.
// Deckt Helm, Brille und Gesicht ab (Maske wie beim Miuch-Kopf).
// --------------------------------------------------------------------------
let _woodTex = null;
let _endTex = null;
function woodTexture() {
  if (_woodTex) return _woodTex;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#9a4a1d';
  g.fillRect(0, 0, 512, 512);
  let seed = 19;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Maserung: senkrechte, leicht gewellte Fasern (Textur läuft rundherum = kachelbar in x)
  for (let i = 0; i < 70; i++) {
    const x0 = rnd() * 512;
    const wv = 4 + rnd() * 10;
    const ph = rnd() * 6.28;
    const dark = rnd() < 0.55;
    g.strokeStyle = dark ? `rgba(70, 26, 8, ${0.14 + rnd() * 0.3})` : `rgba(214, 120, 58, ${0.1 + rnd() * 0.22})`;
    g.lineWidth = 1 + rnd() * (dark ? 3.5 : 6);
    for (const dx of [0, -512, 512]) {
      g.beginPath();
      for (let y = 0; y <= 512; y += 8) {
        const x = x0 + dx + Math.sin(y / 512 * Math.PI * 2 + ph) * wv;
        g[y ? 'lineTo' : 'moveTo'](x, y);
      }
      g.stroke();
    }
  }
  // weiche Glanzstelle vorne (wie im Bild: Holz glänzt leicht)
  const hl = g.createLinearGradient(0, 0, 512, 0);
  hl.addColorStop(0.32, 'rgba(255, 190, 120, 0)');
  hl.addColorStop(0.5, 'rgba(255, 190, 120, 0.18)');
  hl.addColorStop(0.68, 'rgba(255, 190, 120, 0)');
  g.fillStyle = hl;
  g.fillRect(0, 0, 512, 512);
  _woodTex = new THREE.CanvasTexture(cv);
  _woodTex.colorSpace = THREE.SRGBColorSpace;
  _woodTex.wrapS = THREE.RepeatWrapping;
  _woodTex.anisotropy = 4;
  return _woodTex;
}
function woodEndTexture() {
  if (_endTex) return _endTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#d99a52';
  g.fillRect(0, 0, 256, 256);
  // Jahresringe auf der Schnittfläche oben
  for (let r = 6; r < 140; r += 7 + (r % 3)) {
    g.strokeStyle = `rgba(140, 70, 25, ${0.18 + (r % 5) * 0.04})`;
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(128 + Math.sin(r) * 3, 128, r, r * 0.96, 0, 0, Math.PI * 2);
    g.stroke();
  }
  _endTex = new THREE.CanvasTexture(cv);
  _endTex.colorSpace = THREE.SRGBColorSpace;
  return _endTex;
}

function buildSahurHead() {
  const grp = new THREE.Group();
  grp.name = 'sahurHead';
  const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.55 });
  const end = new THREE.MeshStandardMaterial({ map: woodEndTexture(), roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf6f1e8, roughness: 0.3 });
  const iris = new THREE.MeshStandardMaterial({ color: 0xc0141c, roughness: 0.3, emissive: 0x3a0306 });   // rote Augen
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c120c, roughness: 0.45 });
  const brow = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.9 });
  const lip = new THREE.MeshStandardMaterial({ color: 0x8a3a22, roughness: 0.5 });
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    grp.add(m);
    return m;
  };
  // Klotz: leicht ovaler Zylinder, oben gerade abgesägt (vorne = -z)
  const R = 0.2;
  const H = 0.5;
  const DZ = 1.18;   // Tiefe: Brille und Kinn stecken ganz drin
  add(new THREE.CylinderGeometry(R, R * 1.02, H, 40, 1, true), wood, 0, 0, 0, 1.1, 1, DZ);
  add(new THREE.CircleGeometry(R, 40), end, 0, H / 2, 0, 1.1, DZ, 1).rotation.x = -Math.PI / 2;
  add(new THREE.CircleGeometry(R * 1.02, 40), wood, 0, -H / 2, 0, 1.1, DZ, 1).rotation.x = Math.PI / 2;
  // Abgesägte Kante oben leicht gerundet
  add(new THREE.TorusGeometry(R * 0.99, 0.012, 8, 40), wood, 0, H / 2 - 0.006, 0, 1.1, DZ, 1).rotation.x = Math.PI / 2;
  const front = -R * DZ;   // Vorderfläche (z)
  // Augen: gross und rund, Iris + Pupille schauen leicht nach vorne
  const eye = new THREE.SphereGeometry(0.058, 20, 16);
  const irisG = new THREE.SphereGeometry(0.034, 16, 12);
  const pupil = new THREE.SphereGeometry(0.018, 12, 10);
  for (const sx of [-1, 1]) {
    const ex = sx * 0.085;
    add(eye, white, ex, 0.07, front + 0.012, 1, 1, 0.7);
    add(irisG, iris, ex, 0.068, front - 0.026, 1, 1, 0.45);
    add(pupil, dark, ex, 0.068, front - 0.039, 1, 1, 0.4);
    // dicke Brauen, aussen etwas tiefer
    const b = add(new RoundedBoxGeometry(0.11, 0.032, 0.03, 3, 0.012), brow, ex, 0.148, front + 0.002);
    b.rotation.z = sx * -0.12;
  }
  // Nase: rundlich, aus Holz
  add(new THREE.SphereGeometry(0.04, 16, 12), wood, 0, 0.0, front - 0.02, 0.9, 1.15, 0.9);
  // Grinsen: breiter, leicht offener Mund mit Lippen
  const smile = new THREE.TorusGeometry(0.075, 0.013, 8, 24, Math.PI * 0.85);
  const m1 = add(smile, lip, 0, -0.07, front - 0.006, 1.3, 0.75, 1);
  m1.rotation.z = Math.PI + Math.PI * 0.075;
  add(new THREE.TorusGeometry(0.07, 0.008, 6, 24, Math.PI * 0.8), dark, 0, -0.072, front - 0.003, 1.25, 0.55, 1).rotation.z = Math.PI + Math.PI * 0.1;
  // Mitte über dem Kopfgelenk (deckt Helm und Brille, Hals bleibt frei)
  grp.position.set(0, 0.14, -0.035);
  return grp;
}

let _logoTex = null;
/** Schriftzug "STEEZERS" als Textur (Alpha), einmal gezeichnet */
function steezersLogoTexture() {
  if (_logoTex) return _logoTex;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '400 228px Anton, Impact, "Arial Narrow Bold", sans-serif';
  g.fillText('STEEZERS', 512, 136, 1000);
  _logoTex = new THREE.CanvasTexture(cv);
  _logoTex.flipY = true;
  _logoTex.anisotropy = 4;
  return _logoTex;
}

// Rückendruck der eigenen Jacke (L3vin201-Set): Filzstift-Schrift
let _backTex = null;
function backTextTexture() {
  if (_backTex) return _backTex;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const draw = () => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.save();
    g.translate(512, 132);
    g.rotate(-0.06);
    g.font = '400 170px "Permanent Marker", "Marker Felt", cursive';
    g.fillText('L3vin201', 0, 0, 980);
    g.restore();
    // Unterstrich wie mit dem Marker gezogen
    g.lineWidth = 14;
    g.lineCap = 'round';
    g.strokeStyle = '#fff';
    g.beginPath();
    g.moveTo(170, 222);
    g.bezierCurveTo(380, 200, 640, 214, 860, 196);
    g.stroke();
  };
  draw();
  _backTex = new THREE.CanvasTexture(cv);
  _backTex.flipY = true;
  _backTex.anisotropy = 4;
  if (document.fonts && document.fonts.load) {
    document.fonts.load('170px "Permanent Marker"').then(() => { draw(); _backTex.needsUpdate = true; }).catch(() => {});
  }
  return _backTex;
}

function recolorMaterial(mat, mask) {
  const cols = SLOTS.map(() => new THREE.Color(1, 1, 1));
  // Muster für Jacke (x) und Hose (y), siehe PATTERNS in outfit.js
  cols.pattern = new THREE.Vector3(0, 0, 0);   // x Jacke, y Hose, z Helm-Design
  cols.fit = { value: new THREE.Vector2(0, 0) };   // Schnitt baggy: x Jacke, y Hose (0/1)
  cols.face = { value: 0 };                     // 1 = ohne Halstuch: Haut mit Mund zeigen
  cols.only = { value: new THREE.Vector4(0, 0, 0, 0) };   // Shop: nur diese Zonen zeigen (0 = alle)
  cols.cut = { value: new THREE.Vector2(0, 0) };          // Shop: Ärmel (x = Anteil Schulter→Hand) / Hose (y = Höhe) gerade abschneiden
  const logo = steezersLogoTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.slotMask = { value: mask };
    sh.uniforms.slotCol = { value: cols };
    sh.uniforms.slotRef = { value: (riderModel && riderModel.userData.cfg && riderModel.userData.cfg.slotRef) || SLOT_REF };
    sh.uniforms.slotPat = { value: cols.pattern };
    sh.uniforms.slotFit = cols.fit;
    sh.uniforms.slotFace = cols.face;
    sh.uniforms.slotOnly = cols.only;
    sh.uniforms.slotCut = cols.cut;
    sh.uniforms.slotLogo = { value: logo };
    sh.uniforms.slotBack = { value: backTextTexture() };
    // Muster in der Ruhelage des Modells (Meter): klebt am Stoff, egal wie
    // sich der Fahrer bewegt, und läuft über die Nähte der Textur hinweg
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float slotId;\nflat varying float vSlotId;\nvarying vec3 vBind;\nvarying float vPuff;\nuniform sampler2D slotMask;\nuniform vec3 slotPat;\nuniform vec2 slotFit;\nuniform vec4 slotOnly;\nuniform vec2 slotCut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBind = position;
        vSlotId = slotId;
        vPuff = 0.0;
        #ifdef USE_MAP
        // L3vin201-Set (Muster 8): eigene Schnitte statt der Grundform –
        // Hose weit und baggy (unten am weitesten, fällt über die Schuhe,
        // Falten über dem Schuh), Jacke puffiger und lockerer
        // noFit (z. B. Snowbound): Modell hat den weiten Schnitt schon selbst – keine Verformung
        ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.fitGeo ? fitGeoShader(riderModel.userData.cfg.fitGeo) : ''}
        ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.shoulder ? shoulderShader(riderModel.userData.cfg.shoulder) : ''}
        if (${riderModel && riderModel.userData.cfg && (riderModel.userData.cfg.noFit || riderModel.userData.cfg.fitGeo) ? 'false' : 'true'} && (slotPat.x > 7.5 || slotPat.y > 7.5 || slotFit.x > 0.5 || slotFit.y > 0.5)) {
          int vsid = int(texture2D(slotMask, vMapUv).r * 255.0 + 0.5);
          // Schuhe, Handschuhe, Kopf bleiben wie sie sind
          bool other = vsid == 4 || vsid == 10 || (vsid >= 5 && vsid <= 11);
          // Shop, Jacke allein: Handschuh bis zur Schnittkante wird Ärmel und
          // weitet sich mit (sonst ragt am Bündchen ein schmaler Rest heraus)
          if (vsid == 4 && slotOnly.x > 0.5 && slotCut.x > 0.0) {
            float gx = position.x >= 0.0 ? 1.0 : -1.0;
            vec2 gS = vec2(gx * 0.2, 1.36); vec2 gab = vec2(gx * 0.58, 0.74) - gS;
            float gt = dot(position.xy - gS, gab) / dot(gab, gab);
            if (gt <= slotCut.x) other = false;
          }
          if (!other) {
            vec3 p = position;
            float sx = p.x >= 0.0 ? 1.0 : -1.0;
            // Richtung nach aussen nur aus der Lage (nie aus der Normale): zwei
            // Punkte an einer Naht liegen aufeinander und bekommen genau dieselbe
            // Verschiebung – so reisst nichts auf
            // Rumpf: von der Körperachse weg
            vec2 rt = p.xz; float dT = length(rt);
            // Arm: vom Schulter-Hand-Strich weg (Arme hängen in Ruhe schräg)
            vec2 S = vec2(sx * 0.2, 1.36); vec2 H = vec2(sx * 0.58, 0.74);
            vec2 ab = H - S; float t = clamp(dot(p.xy - S, ab) / dot(ab, ab), 0.0, 1.0);
            vec3 cA = vec3(S + ab * t, 0.0); vec3 rA = p - cA; float dA = length(rA);
            float wArm = smoothstep(0.02, -0.05, dA - dT) * step(0.0, t) * smoothstep(0.86, 1.0, p.y + abs(p.x) * 0.6);
            vec3 dirJ = normalize(mix(vec3(rt.x, 0.0, rt.y) / max(dT, 0.001), rA / max(dA, 0.001), wArm) + vec3(0.0, 0.0001, 0.0));
            // Bein: von der Beinachse weg, innen wenig
            vec2 rl = vec2(p.x - sx * 0.095, p.z); vec2 dl = rl / max(length(rl), 0.001);
            float inner = max(0.0, -dl.x * sx);
            float leg = smoothstep(0.95, 0.55, p.y);
            float hem = smoothstep(0.1, 0.24, p.y);
            float folds = sin(p.y * 55.0 + p.x * 9.0) * 0.005 * smoothstep(0.5, 0.25, p.y) * hem;
            // Schnitt: 8 = L3vin201 (sehr baggy), 9 = Tung Tung Sahur (normal, nur leicht locker)
            // 10 = Baggy (gratis, alle Farben), 11 = Park Rat (Oversize-Hoodie,
            // sehr weite, tief hängende Hose), 12 = Night Glow (schmal, technisch)
            float kJ = floor(slotPat.x + 0.5);
            float kP = floor(slotPat.y + 0.5);
            // 13 = Kitty Lounge Pants (weite, flauschige Pyjamahose)
            float fitP = kP == 8.0 ? 1.0 : kP == 9.0 ? 0.25 : kP == 10.0 ? 0.9 : kP == 11.0 ? 1.15 : kP == 12.0 ? 0.25 : kP == 13.0 ? 1.2 : 0.0;
            float fitJ = kJ == 8.0 ? 1.0 : kJ == 9.0 ? 0.4 : kJ == 10.0 ? 0.9 : kJ == 11.0 ? 1.25 : kJ == 12.0 ? 0.3 : 0.0;
            // Schnitt baggy (Locker-Schalter) für alle normalen Stile; exklusive Sets behalten ihren Schnitt
            if (kP < 6.5 && slotFit.y > 0.5) fitP = 0.9;
            if (kJ < 6.5 && slotFit.x > 0.5) fitJ = 0.9;
            float amtP = fitP * ((0.035 + 0.04 * leg) * mix(0.42, 1.0, hem) + folds * 1.5) * (1.0 - 0.65 * inner);
            // Jacke: oversized, oben am Kragen weniger (Gesicht frei)
            // nur am Kragen weniger – die Schultern selbst bleiben rund und voll
            // (sonst fällt die Kontur vom Kragen schräg zum Oberarm ab)
            float neck = 1.0 - smoothstep(1.36, 1.5, p.y) * 0.7 * (1.0 - smoothstep(0.09, 0.17, abs(p.x)));
            // zum Handgelenk hin auslaufen (sonst ziehen die Handschuh-Ränder Fransen)
            float wrist = 1.0;
            // Ärmel: an der Schulter schmal (Schulter bleibt wie gebaut), zum
            // Ellbogen hin voll – sonst wird Schulter + Oberarm eine schräge Rampe
            float sleeve = mix(1.0, mix(0.3, 1.0, smoothstep(0.08, 0.5, t)), wArm);
            float amtJ = fitJ * (0.05 + 0.008 * sin(p.y * 30.0)) * neck * wrist * sleeve;
            // weicher Übergang Hose ↔ Jacke am Bund
            float fJ = smoothstep(0.86, 0.97, p.y) + wArm * (1.0 - smoothstep(0.86, 0.97, p.y));
            vec3 disp = dirJ * amtJ * fJ + vec3(dl.x, 0.0, dl.y) * amtP * (1.0 - fJ);
            disp.y -= 0.012 * (1.0 - hem) * (1.0 - fJ) * min(fitP, 1.0);
            transformed += disp;
            vPuff = fitJ > 0.0 ? clamp(amtJ * fJ / (0.02 * fitJ), 0.0, 1.0) : 0.0;
            // Saum: gedehnte Dreiecke, die noch etwas Schuh-Textur tragen, zeigen
            // die Hosenfarbe (sonst weisse Zacken am Schuh)
            if (p.y < 0.4) vPuff = clamp(amtP * (1.0 - fJ) / 0.01, 0.0, 1.0);
          }
        }
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += slotGlowE;`)
      .replace('#include <common>', `#include <common>
        flat varying float vSlotId;
        uniform sampler2D slotMask;
        uniform vec3 slotCol[${SLOTS.length}];
        uniform float slotRef[${SLOTS.length}];
        uniform vec2 slotCut;
        uniform vec4 slotOnly;
        uniform vec3 slotPat;
        uniform vec2 slotFit;
        uniform float slotFace;
        uniform sampler2D slotLogo;
        uniform sampler2D slotBack;
        varying float vPuff;
        // Rückendruck L3vin201 (gross, mitte Rücken)
        float backMask(vec3 p) {
          if (p.z > -0.02) return 0.0;
          vec2 uv = vec2(0.5 - p.x / 0.34, (p.y - 1.11) / 0.105);
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
          return texture2D(slotBack, uv).a;
        }
        // L3vin201-Set: ganz weiss, rote Details (Reissverschluss, Kordeln,
        // Logo auf der Brust, Rückendruck), Taschen leicht abgesetzt
        vec3 l3vinJacket(vec3 p) {
          vec3 white = vec3(0.93, 0.925, 0.91);
          vec3 red = vec3(0.78, 0.07, 0.06);
          vec3 c = white;
          float front = step(0.02, p.z);
          // grosse Taschen vorne (feine Nähte)
          float px = abs(p.x);
          float pocket = front * step(0.05, px) * step(px, 0.16) * step(0.93, p.y) * step(p.y, 1.06);
          float seam = pocket * (1.0 - step(0.004, abs(p.y - 1.06))) + front * step(0.93, p.y) * step(p.y, 1.06) * (1.0 - step(0.004, abs(px - 0.05)));
          c *= 1.0 - 0.12 * seam - 0.03 * pocket;
          // roter Reissverschluss mittig
          c = mix(c, red, front * (1.0 - step(0.0045, px)) * step(0.9, p.y) * step(p.y, 1.47));
          // rote Kordeln am Kragen
          float cord = front * (1.0 - step(0.004, abs(px - 0.035))) * step(1.39, p.y) * step(p.y, 1.46);
          c = mix(c, red, cord);
          // Logo links auf der Brust: rotes Dreieck (Berg)
          vec2 q = vec2(p.x - 0.075, p.y - 1.27);
          float tri = front * step(-0.018, q.y) * step(q.y, 0.016) * step(abs(q.x), (0.016 - q.y) * 0.62);
          c = mix(c, red, tri);
          // Rücken: L3vin201 in Rot
          c = mix(c, red, backMask(p));
          return c;
        }
        // Kitty Lounge Pants (eigenes Design): kräftiges Pink, helle Herzchen,
        // weisse Katzenköpfe mit dunklem Rand, Punktaugen, rosa Näschen,
        // kleinem Lächeln, Schnurrhaaren und einem gelben Stern am Ohr
        vec3 kittyPants(vec3 p) {
          vec3 c = vec3(0.94, 0.16, 0.52);
          float sx = p.x < 0.0 ? -1.0 : 1.0;
          float a = atan(p.z, p.x - sx * 0.095);
          vec2 uv = vec2(a * 0.08, p.y);
          vec2 hc = vec2(0.055, 0.06);
          vec2 hq = (mod(uv + vec2(0.0275, 0.03), hc) - hc * 0.5) / 0.011;
          float hh = pow(hq.x * hq.x + hq.y * hq.y - 1.0, 3.0) - hq.x * hq.x * hq.y * hq.y * hq.y;
          c = mix(c, vec3(1.0, 0.55, 0.8), step(hh, 0.0) * 0.8);
          float row = floor(uv.y / 0.12);
          vec2 l = vec2(mod(uv.x + mod(row, 2.0) * 0.055, 0.11) - 0.055, mod(uv.y, 0.12) - 0.06);
          float e = length(l / vec2(0.04, 0.032));
          float ear = min(length(l - vec2(-0.027, 0.026)), length(l - vec2(0.027, 0.026)));
          float face = step(e, 1.0) + step(ear, 0.012);
          float rim = step(e, 1.14) + step(ear, 0.0155);
          vec3 ink = vec3(0.13, 0.1, 0.18);
          c = mix(c, ink, step(0.5, rim));
          c = mix(c, vec3(0.98, 0.97, 0.95), step(0.5, face));
          float eyes = step(min(length(l - vec2(-0.015, 0.0)), length(l - vec2(0.015, 0.0))), 0.0045);
          c = mix(c, ink, eyes);
          c = mix(c, vec3(1.0, 0.45, 0.62), step(length(l - vec2(0.0, -0.008)), 0.0038));
          // kleines Lächeln unter der Nase
          float sm = abs(l.y + 0.0145 - l.x * l.x * 18.0);
          c = mix(c, ink, step(sm, 0.0011) * step(abs(l.x), 0.008));
          float wy = min(abs(l.y + 0.004), min(abs(l.y + 0.011 + abs(l.x) * 0.15), abs(l.y - abs(l.x) * 0.15)));
          float wx = step(0.026, abs(l.x)) * step(abs(l.x), 0.05);
          c = mix(c, ink, step(wy, 0.0012) * wx * step(e, 1.6));
          vec2 st = abs(l - vec2(0.034, 0.03));
          c = mix(c, vec3(1.0, 0.82, 0.18), step(st.x * st.y * 900.0 + max(st.x, st.y) * 35.0, 0.36));
          return c;
        }
        vec3 l3vinPants(vec3 p) {
          vec3 white = vec3(0.92, 0.915, 0.9);
          vec3 red = vec3(0.78, 0.07, 0.06);
          vec3 c = white;
          // feine Seitennaht und rotes Fähnchen am linken Oberschenkel
          c *= 1.0 - 0.08 * (1.0 - step(0.004, abs(abs(p.x) - 0.15)));
          vec2 t = vec2(p.x + 0.13, p.y - 0.72);
          c = mix(c, red, step(abs(t.x), 0.012) * step(abs(t.y), 0.022) * step(0.0, p.z));
          return c;
        }
        // Gesicht ohne Halstuch: Haut, darauf ein ruhiger Mund und ein Hauch
        // Schatten unter Nase und Kinn (Ruhelage: Modell schaut nach +z)
        vec3 faceSkin(vec3 skin, vec3 hood, vec3 p) {
          // Die Fläche ist die Form des Halstuchs (breit): nur ein schmales Oval
          // in der Mitte ist Gesicht, aussen dunkle Sturmhauben-/Haar-Zone
          float ax = abs(p.x);
          float front = smoothstep(0.06, 0.12, p.z);
          // Ei-Form: oben breit bis unter die Brille (kein Rand dort), zum Kinn schmal
          vec2 q = vec2(p.x / 0.09, 0.0);
          vec3 c = skin;
          // Rundung: Wangen zur Seite dunkler, Kinn unten etwas Schatten
          // ganz sanfte Rundung zur Seite (kein dunkler Rand)
          c *= 1.0 - 0.06 * smoothstep(0.5, 1.0, abs(q.x));
          // Nase: kleiner Schatten unter der Spitze, Glanzpunkt darüber
          float nose = exp(-pow((p.x) / 0.014, 2.0) - pow((p.y - 1.417) / 0.008, 2.0));
          float noseHi = exp(-pow((p.x) / 0.007, 2.0) - pow((p.y - 1.426) / 0.007, 2.0));
          c *= 1.0 - 0.08 * nose * front;
          c += skin * 0.12 * noseHi * front;
          // leicht gerötete Wangen (kalt)
          float cheek = exp(-pow((ax - 0.034) / 0.014, 2.0) - pow((p.y - 1.412) / 0.012, 2.0));
          c = mix(c, c * vec3(1.06, 0.88, 0.86), 0.55 * cheek * front);
          // Mund: deutlicher, leicht lächelnd
          float my = 1.394 + ax * ax * 5.0;
          float w = 1.0 - smoothstep(0.019, 0.025, ax);
          float lip = w * (1.0 - smoothstep(0.0025, 0.0055, abs(p.y - my)));
          c = mix(c, skin * vec3(0.5, 0.28, 0.27), lip * front);
          return c;
        }
        varying vec3 vBind;
        // Schriftzug: Rücken gross, Brust klein (Ruhelage: Modell schaut nach +z)
        float logoMask(vec3 p) {
          vec2 uv;
          if (p.z < -0.02) uv = vec2(0.5 - p.x / 0.32, (p.y - 1.08) / 0.085);
          else if (p.z > 0.02) uv = vec2(0.5 + (p.x - 0.07) / 0.15, (p.y - 1.245) / 0.04);
          else return 0.0;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
          return texture2D(slotLogo, uv).a;
        }
        float patHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float patNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(patHash(i), patHash(i + vec3(1, 0, 0)), f.x), mix(patHash(i + vec3(0, 1, 0)), patHash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(patHash(i + vec3(0, 0, 1)), patHash(i + vec3(1, 0, 1)), f.x), mix(patHash(i + vec3(0, 1, 1)), patHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        // Helm-Design 1: "Pro Team" – mattes Navy, silberner Mittelstreifen mit
        // roten Kanten, rot-silberner Seitenstreifen.
        // Ruhelage: Modell schaut nach +z, Helm etwa y 1.48–1.70
        vec3 helmetDesign(float kind, vec3 base, vec3 p) {
          if (kind < 0.5) return base;
          if (kind > 1.5) {
            // Park Rat: Helm im Beanie-Look – Strickrippen rundherum, umgeschlagener Rand
            float ang = atan(p.x, p.z);
            float rib = 0.5 + 0.5 * sin(ang * 38.0);
            vec3 c = base * mix(0.78, 1.05, rib);
            float cuff = 1.0 - smoothstep(1.53, 1.545, p.y);
            c = mix(c, base * mix(0.7, 0.95, 0.5 + 0.5 * sin(p.y * 260.0)), cuff);
            float k = patNoise(p * 120.0);
            return c * (0.94 + k * 0.1);
          }
          vec3 navy = vec3(0.010, 0.020, 0.075);
          vec3 silver = vec3(0.52, 0.55, 0.6);
          vec3 red = vec3(0.6, 0.015, 0.02);
          vec3 c = navy;
          float ax = abs(p.x);
          float top = smoothstep(1.615, 1.64, p.y);
          c = mix(c, red, top * (1.0 - step(0.04, ax)));
          c = mix(c, silver, top * (1.0 - step(0.028, ax)));
          float d = p.y - (1.612 - p.z * 0.32);
          if (ax > 0.085) {
            c = mix(c, red, step(-0.02, d) * (1.0 - step(0.014, d)));
            c = mix(c, silver, step(0.014, d) * (1.0 - step(0.022, d)));
          }
          return c;
        }
        // Night Glow: leuchtende Streifen (werden unten als Leuchten addiert)
        vec3 slotGlowE = vec3(0.0);
        // Park Rat Hoodie: melierter Grauton, Kängurutasche vorne, weisse Kordeln
        vec3 parkRatHoodie(vec3 p) {
          float mel = patNoise(p * 90.0) * 0.6 + patNoise(p * 31.0) * 0.4;
          vec3 c = mix(vec3(0.11, 0.11, 0.115), vec3(0.2, 0.2, 0.205), mel);
          // Kängurutasche: Rechteck vorne unten, Rand als dunkle Naht
          float front = smoothstep(0.02, 0.07, p.z);   // Brust zeigt im Modell nach +z
          float ax = abs(p.x);
          float inPocket = step(ax, 0.12) * step(0.86, p.y) * step(p.y, 1.0) * front;
          float edge = inPocket * (1.0 - step(ax, 0.11) * step(0.87, p.y) * step(p.y, 0.99));
          c = mix(c, c * 0.82, inPocket * 0.6);
          c = mix(c, vec3(0.04), edge * 0.8);
          // Kordeln am Hals
          float cord = front * step(abs(ax - 0.035), 0.006) * step(1.3, p.y) * step(p.y, 1.42);
          c = mix(c, vec3(0.85), cord);
          return c;
        }
        // Park Rat Hose: ausgewaschenes Schwarz, abgewetzte Knie, Cargo-Tasche aussen
        vec3 parkRatPants(vec3 p) {
          float wash = patNoise(p * vec3(30.0, 8.0, 30.0)) * 0.6 + patNoise(p * 80.0) * 0.4;
          vec3 c = mix(vec3(0.018, 0.019, 0.022), vec3(0.045, 0.046, 0.052), wash);
          float knee = smoothstep(0.09, 0.0, abs(p.y - 0.5)) * smoothstep(0.02, 0.08, p.z);
          c = mix(c, vec3(0.09, 0.09, 0.1), knee * 0.5 * wash);
          float ax = abs(p.x);
          float outer = step(0.16, ax);
          float pocket = outer * step(0.58, p.y) * step(p.y, 0.74) * step(abs(p.z), 0.06);
          float pedge = pocket * (1.0 - step(0.6, p.y) * step(p.y, 0.72) * step(abs(p.z), 0.05));
          c = mix(c, vec3(0.006), pedge);
          return c;
        }
        // Night Glow: fast schwarzes Navy, Neon-Streifen (Brust, Ärmel, Beine aussen)
        vec3 nightGlow(vec3 p, bool jacket) {
          vec3 c = vec3(0.008, 0.01, 0.022);
          vec3 neon = vec3(0.0, 0.85, 0.75);
          vec3 pink = vec3(0.9, 0.02, 0.45);
          float ax = abs(p.x);
          float g = 0.0;
          vec3 col = neon;
          if (jacket) {
            // Brustband rundherum, leicht schräg
            float band = abs(p.y - (1.24 + p.x * 0.12));
            g = 1.0 - smoothstep(0.008, 0.014, band);
            // Ärmelring
            float sx = p.x >= 0.0 ? 1.0 : -1.0;
            vec2 S = vec2(sx * 0.2, 1.36); vec2 ab = vec2(sx * 0.58, 0.74) - S;
            float t = dot(p.xy - S, ab) / dot(ab, ab);
            float ring = (1.0 - smoothstep(0.012, 0.022, abs(t - 0.55))) * step(0.2, ax);
            if (ring > g) { g = ring; col = pink; }
          } else {
            // Streifen aussen am Bein, von der Hüfte bis zum Saum
            float side = (1.0 - smoothstep(0.006, 0.012, abs(p.z))) * step(0.15, ax) * step(p.y, 0.95);
            g = side;
          }
          slotGlowE = max(slotGlowE, col * g * 1.6);
          return mix(c, col, g);
        }
        // Holz wie ein geschnitzter Baseballschläger: Maserung läuft längs
        // (entlang Arm/Bein/Rumpf), leicht gewellt, dunkle Fasern, helle Stellen
        vec3 sahurWood(vec3 p) {
          vec3 dark = vec3(0.14, 0.032, 0.008);
          vec3 mid = vec3(0.33, 0.085, 0.02);
          vec3 light = vec3(0.5, 0.17, 0.045);
          float w = patNoise(p * vec3(3.0, 0.7, 3.0)) * 5.0 + patNoise(p * vec3(8.0, 1.6, 8.0)) * 1.4;
          float g = 0.5 + 0.5 * sin((p.x * 1.1 + p.z * 0.8) * 46.0 + w);
          vec3 c = mix(mid, light, smoothstep(0.45, 1.0, g) * 0.55);
          c = mix(c, dark, smoothstep(0.82, 0.98, 1.0 - g) * 0.55);
          float fib = patNoise(p * vec3(34.0, 3.0, 34.0));
          c = mix(c, dark, smoothstep(0.66, 0.8, fib) * 0.35);
          return c;
        }
        // Grundfarbe base, Zweitfarbe alt; kind: 1 Camo, 2 Streifen, 3 Karo,
        // 4 Verlauf, 5 einfarbig, 6 einfarbig mit Steezers-Schriftzug
        vec3 applyPattern(float kind, vec3 base, vec3 alt, vec3 p) {
          if (kind > 4.5 && kind < 5.5) return base;
          // 0: Two-tone – das Modell hat das Brustband selbst (Akzent-Zone)
          if (kind < 0.5) return base;
          // 7: Kuh (Miuch) – nur Schwarz und Weiss, grosse Flecken
          // 9: Tung Tung Sahur – Holz; 10: Baggy – Grundfarbe; 11/12 eigene Funktionen
          float kk = floor(kind + 0.5);
          if (kk == 9.0) return sahurWood(p);
          if (kk == 10.0) return base;
          // 14: Chevron – Schultern/Oberarme in der Zweitfarbe, Spitze vorne
          // auf der Brust nach unten, dünne helle Linie als Trennung (90er-Look)
          if (kk == 14.0) {
            float line = 1.13 - abs(p.x) * 0.32;
            float d = p.y - line;
            vec3 lite = dot(base, vec3(0.2126, 0.7152, 0.0722)) > 0.55 ? vec3(0.06) : vec3(0.93, 0.93, 0.92);
            vec3 c = mix(base, alt, smoothstep(-0.003, 0.003, d));
            return mix(c, lite, 1.0 - smoothstep(0.009, 0.013, abs(d + 0.028)));
          }
          if (kind > 6.5) {
            float cn = patNoise(p * vec3(6.5, 5.0, 6.5) + 11.0) * 0.75 + patNoise(p * 14.0 + 2.0) * 0.25;
            return mix(vec3(0.86), vec3(0.022), smoothstep(0.5, 0.525, cn));
          }
          float u = p.x + p.z * 0.6;
          if (kind < 1.5) {
            float n = patNoise(p * 9.0) * 0.65 + patNoise(p * 21.0) * 0.35;
            float m = patNoise(p * 7.5 + 7.3) * 0.65 + patNoise(p * 18.0 + 3.1) * 0.35;
            vec3 c = mix(base, base * 0.55, smoothstep(0.52, 0.56, n));
            return mix(c, mix(base, alt, 0.55), smoothstep(0.6, 0.64, m));
          }
          if (kind < 2.5) return mix(base, alt, step(0.62, fract(p.y * 9.0)));
          if (kind < 3.5) {
            // Buffalo-Karo: Kreuzungen dunkel, einfache Balken halb
            float a = step(0.5, fract(u * 6.5));
            float b = step(0.5, fract(p.y * 6.5));
            return mix(base, alt, (a + b) * 0.45);
          }
          if (kind < 4.5) return mix(alt, base, smoothstep(0.85, 1.3, p.y));
          float txt = logoMask(p);
          vec3 ink = dot(base, vec3(0.2126, 0.7152, 0.0722)) > 0.35 ? vec3(0.05) : vec3(0.92);
          return mix(base, ink, txt);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        // Gesicht ohne Halstuch: Normale fast zur Kamera – gleichmässiges Licht,
        // die Stufe der Halstuch-Form unter der Brille zeichnet sich nicht ab
        if (slotFace > 0.5 && int(texture2D(slotMask, vMapUv).r * 255.0 + 0.5) == 11) normal = normalize(mix(normal, normalize(vViewPosition), 0.85));
        #endif`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_MAP
        {
          // vertexSlots: Zone pro Punkt (siehe bakeVertexSlots), sonst aus der Maske
          int sid = ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.vertexSlots ? 'int(vSlotId + 0.5)' : 'int(texture2D(slotMask, vMapUv).r * 255.0 + 0.5)'};
          // Grenze Fäustling/Ärmel als gerade Linie (Ruhelage-Höhe wristY je Modell):
          // Zonen pro Punkt würden dort sonst pro Dreieck zackig
          ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.wristY ? `if ((sid == 1 || sid == 4) && abs(vBind.x) > 0.26 && abs(vBind.y - ${riderModel.userData.cfg.wristY.toFixed(3)}) < 0.05) sid = vBind.y < ${riderModel.userData.cfg.wristY.toFixed(3)} ? 4 : 1;` : ''}
          ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.headZones ? headZonesShader(riderModel.userData.cfg.headZones) : ''}
          // Kragen am Hals gehört zur Jacke: genau wie die Kapuze (Akzent-Zone, auch mit Mustern)
          if (sid == 12) sid = 2;
          // Shop: einzelnes Teil ohne Körper (Rest weglassen)
          bool cuffFix = false;   // Shop: Rand eines Einzelteils, in der Teilfarbe
          if (slotOnly.x > 0.5) {
            // Maske hier ungefiltert lesen: gefiltert entstehen an Zonengrenzen
            // Zwischenwerte (z. B. 5→0 ergibt kurz 1 = Jacke) → Sprenkel in der Luft
            ivec2 msz = textureSize(slotMask, 0);
            int sidN = int(texelFetch(slotMask, clamp(ivec2(fract(vMapUv) * vec2(msz)), ivec2(0), msz - 1), 0).r * 255.0 + 0.5);
            if (sidN == 12) sidN = 2;
            if (sidN != sid && ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.vertexSlots ? 'false' : 'true'}) sid = sidN;
            // leere Einträge (0) zählen nicht – sonst bleiben unbemalte Stellen (Zone 0) als Sprenkel
            bool keep = sid > 0 && (sid == int(slotOnly.x) || sid == int(slotOnly.y) || sid == int(slotOnly.z) || sid == int(slotOnly.w));
            // falsch bemalte Einzelpunkte am Kopf (Maske) gehören nicht zur Jacke
            if ((sid == 1 || sid == 2) && vBind.y > 1.58 && abs(vBind.x) < 0.16) keep = false;
            // Ärmel gerade abschneiden statt an der ausgefransten Grenze zum Handschuh
            if (slotCut.x > 0.0) {
              float sx = vBind.x >= 0.0 ? 1.0 : -1.0;
              vec2 S = vec2(sx * 0.2, 1.36); vec2 ab = vec2(sx * 0.58, 0.74) - S;
              float t = dot(vBind.xy - S, ab) / dot(ab, ab);
              bool arm = abs(vBind.x) > 0.17 && vBind.y < 1.42;
              // Handschuh-Stück bis zur Schnittkante wird Ärmel (gerader Bund statt Zacken)
              if (arm && sid == 4 && t <= slotCut.x) { keep = true; sid = 1; cuffFix = true; }
              if (arm && t > slotCut.x) keep = false;
            }
            // Hosenbein gerade abschneiden; Schuh-Stück bis dahin wird Hose
            if (slotCut.y > 0.0) {
              if (sid == 10 && vBind.y > slotCut.y) { keep = true; sid = 3; cuffFix = true; }
              if (vBind.y < slotCut.y && sid != 6 && sid != 7) keep = false;   // Brille (Helm-Ansicht) nicht abschneiden
            }
            // Helm allein: wo sonst das Brillenband liegt (Seiten, hinten), Helmfarbe –
            // sonst klafft dort eine Lücke. Vorne (Brille) bleibt weg.
            if (slotCut.x < -0.5 && (sid == 6 || sid == 7)) {
              if (vBind.z < 0.04) { keep = true; sid = 5; cuffFix = true; }
            }
            if (!keep) discard;
            // Innenseite (durch Kragen, Ärmel, Bund sichtbar) dunkler – wie Stoff von innen
            if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;
          }
          // 9: Vertiefung hinten am Helm – Helmfarbe, nur leicht abgedunkelt
          if (sid == 9) diffuseColor.rgb = slotCol[5] * 0.82;
          else if (sid > 0 && sid < ${SLOTS.length}) {
            float ref = slotRef[sid];
            float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            // Schattierung der Bemalung behalten (bei dunklen Zonen gedämpft, sonst rauscht es)
            // shadeMin je Modell: fast flach bemalte Modelle (Snowbound) – einzelne
            // dunkle Pixel an den Rändern der UV-Flecken werden sonst zu Sprenkeln
            float s = mix(1.0, clamp(l / ref, ${(riderModel && riderModel.userData.cfg && riderModel.userData.cfg.shadeMin) || 0.5}, 1.6), ref < 0.05 ? 0.35 : 1.0);
            if (cuffFix) s = 1.0;
            // flatCloth je Modell: Kleidung, Helm, Band, Schuhe einfarbig und glatt (keine
            // Körnung der Bemalung) – die Form kommt nur noch vom Licht (clean)
            ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.flatCloth ? 'if (sid == 1 || sid == 2 || sid == 3 || sid == 5 || sid == 7 || sid == 10 || sid == 4) s = 1.0;' : ''}
            vec3 c = slotCol[sid];
            // Jacke: "Two-tone" (0) behält die Akzent-Zone, alle anderen Stile
            // gelten für die ganze Jacke (Akzent-Zone mit eingeschlossen)
            // gedehnte Stellen zwischen Ärmel und Handschuh: Jackenweiss statt schwarzer Fäden
            // gedehnte Stellen am Handgelenk: in der Jackenfarbe des Sets
            float kJf = floor(slotPat.x + 0.5);
            float kPf = floor(slotPat.y + 0.5);
            if ((slotPat.x > 7.5 || slotFit.x > 0.5) && sid == 4 && vPuff > 0.04) {
              c = kJf < 6.5 ? applyPattern(slotPat.x, slotCol[1], slotCol[2], vBind) : kJf == 9.0 ? sahurWood(vBind) : kJf == 10.0 ? slotCol[1] : kJf == 11.0 ? parkRatHoodie(vBind) : kJf == 12.0 ? vec3(0.008, 0.01, 0.022) : vec3(0.93, 0.925, 0.91);
              s = 1.0;
            }
            else if (kJf == 8.0 && (sid == 1 || sid == 2)) c = l3vinJacket(vBind);
            else if (kJf == 11.0 && (sid == 1 || sid == 2)) c = parkRatHoodie(vBind);
            else if (kJf == 12.0 && (sid == 1 || sid == 2)) c = nightGlow(vBind, true);
            // Baggy ist einfarbig: die Akzent-Zone bekommt die Jackenfarbe (applyPattern(10) = Grundfarbe)
            else if (sid == 1 || (sid == 2 && slotPat.x > 0.5)) c = applyPattern(slotPat.x, slotCol[1], slotCol[2], vBind);
            // Hose: Muster nur aus Tönen der Hosenfarbe (nicht von der Jacke abhängig)
            else if (sid == 5) c = helmetDesign(slotPat.z, c, vBind);
            // Halstuch ausgezogen: Haut (Hautfarbe aus Zone 8) mit Mund, flach schattiert
            if (sid == 11 && slotFace > 0.5) { c = faceSkin(slotCol[8], slotCol[2], vBind); s = 1.0; }
            // mitgezogene Schuh-Oberkante: in der Hosenfarbe (sieht aus wie der Saum)
            else if (sid == 10 && vPuff > 0.01 && (slotPat.y > 7.5 || slotFit.y > 0.5)) {
              c = kPf < 6.5 ? applyPattern(slotPat.y, slotCol[3], slotCol[3] * (dot(slotCol[3], vec3(0.2126, 0.7152, 0.0722)) > 0.25 ? 0.5 : 1.9) + 0.02, vBind) : kPf == 8.0 ? l3vinPants(vBind) : kPf == 9.0 ? sahurWood(vBind) : kPf == 11.0 ? parkRatPants(vBind) : kPf == 12.0 ? nightGlow(vBind, false) : kPf == 13.0 ? kittyPants(vBind) : slotCol[3];
              s = 1.0;
            }
            else if (sid == 3 && abs(slotPat.y - 8.0) < 0.5) c = l3vinPants(vBind);
            else if (sid == 3 && abs(slotPat.y - 11.0) < 0.5) c = parkRatPants(vBind);
            else if (sid == 3 && abs(slotPat.y - 12.0) < 0.5) c = nightGlow(vBind, false);
            else if (sid == 3 && abs(slotPat.y - 13.0) < 0.5) c = kittyPants(vBind);
            else if (sid == 3) c = applyPattern(slotPat.y, c, c * (dot(c, vec3(0.2126, 0.7152, 0.0722)) > 0.25 ? 0.5 : 1.9) + 0.02, vBind);
            diffuseColor.rgb = c * s;
          }
        }
        #endif`);
  };
  mat.customProgramCacheKey = () => 'rider-recolor';
  return cols;
}

// --------------------------------------------------------------------------
// Fahrer aus Meshy (assets/models/rider_meshy.glb): fertig bemalt, Mixamo-
// Skelett. Die Knochen werden unseren Gelenken zugeordnet (mehrere Knochen
// können an einem Gelenk hängen, z. B. drei Wirbel am Oberkörper). Das Modell
// schaut nach +Z und wird umgedreht; Arme und Beine werden so gedreht, dass
// sie in Ruhe gerade nach unten hängen wie beim Steuer-Skelett.
// --------------------------------------------------------------------------
// Krümmung je Fingerglied (rad) und Richtung je Hand (zur Handfläche hin;
// per Messung bestimmt: Fingerspitzen landen am Stockgriff)
const FINGER_CURL = { fingers: [0.95, 1.15, 0.85], thumb: [0.55, 0.35, 0.3] };
const CURL_SIGN = { Left: 1, Right: -1 };
const THUMB_SIGN = 1;

/** Fingerknochen (Ruhelage W, umgedreht) hierarchisch um die Knöchel-Achse drehen */
function curlFingers(W) {
  const pos = (m) => new THREE.Vector3().setFromMatrixPosition(m);
  for (const x of ['Left', 'Right']) {
    const sign = (typeof window !== 'undefined' && window.__curl && window.__curl[x]) || CURL_SIGN[x];
    if (!W[`${x}HandIndex1`] || !W[`${x}HandPinky1`]) continue;
    // Achse quer über die Knöchel (Zeigefinger → kleiner Finger)
    const axis = pos(W[`${x}HandPinky1`]).sub(pos(W[`${x}HandIndex1`])).normalize();
    // Daumen dreht um die Richtung der Hand (Handgelenk → Mittelfinger)
    const thumbAxis = pos(W[`${x}HandMiddle1`]).sub(pos(W[`${x}Hand`])).normalize();
    for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
      const ang = f === 'Thumb' ? FINGER_CURL.thumb : FINGER_CURL.fingers;
      // Daumen legt sich von der anderen Seite um den Griff
      const sgn = f === 'Thumb' ? sign * ((typeof window !== 'undefined' && window.__thumb) || THUMB_SIGN) : sign;
      let acc = new THREE.Matrix4();
      for (let i = 1; i <= 4; i++) {
        const n = `${x}Hand${f}${i}`;
        if (!W[n]) break;
        const orig = W[n].clone();
        if (i <= 3) {
          // um das eigene Gelenk drehen (Lage nach den vorherigen Gliedern)
          const pivot = pos(new THREE.Matrix4().multiplyMatrices(acc, orig));
          const R = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
            .multiply(new THREE.Matrix4().makeRotationAxis(f === 'Thumb' ? thumbAxis : axis, sgn * ang[i - 1]))
            .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
          acc = R.multiply(acc);
        }
        W[n] = new THREE.Matrix4().multiplyMatrices(acc, orig);
      }
    }
  }
}

/**
 * Mitte der Hand (Faust/Fäustling) in der Ruhelage (umgedreht): Schnitt aller
 * Punkte, die vor allem an der Hand oder ihren Unterknochen hängen.
 */
function gripCenter(model, F, bones, side) {
  const hand = bones[`${side}Hand`];
  if (!hand) return null;
  const under = new Set();
  hand.traverse((b) => { if (b.isBone) under.add(b); });
  const sum = new THREE.Vector3();
  const v = new THREE.Vector3();
  let n = 0;
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pos = o.geometry.attributes.position;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    const bs = o.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (under.has(bs[si.getComponent(i, k)])) w += sw.getComponent(i, k);
      if (w < 0.6) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(F);
      sum.add(v);
      n++;
    }
  });
  return n > 20 ? sum.divideScalar(n) : null;
}

/**
 * Wie weit ein hängender Arm mindestens abgespreizt sein muss (rad), damit
 * er nicht in der Jacke steckt: Rumpfbreite + Armdicke gegen die Schulter.
 */
function armClearance(model, F, bones, P) {
  const torso = new Set(['Hips', 'Spine', 'Spine1', 'Spine2'].map((n) => bones[n]).filter(Boolean));
  const arm = bones.LeftArm;
  if (!arm || !torso.size) return 0;
  const sh = P('LeftArm');
  const el = P('LeftForeArm');
  const upLen = sh.distanceTo(el);
  let half = 0;
  let armR = 0;
  const v = new THREE.Vector3();
  const axis = el.clone().sub(sh).normalize();
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pos = o.geometry.attributes.position;
    const si = o.geometry.attributes.skinIndex;
    const sw = o.geometry.attributes.skinWeight;
    const bs = o.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      let best = 0;
      let bone = null;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > best) { best = w; bone = bs[si.getComponent(i, k)]; } }
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(F);
      // Rumpf nur zwischen Ellbogen- und Schulterhöhe des hängenden Arms
      if (torso.has(bone) && v.y < sh.y - 0.12 && v.y > sh.y - upLen * 1.4) half = Math.max(half, Math.abs(v.x));
      if (bone === arm) {
        const t = v.clone().sub(sh);
        armR = Math.max(armR, t.sub(axis.clone().multiplyScalar(t.dot(axis))).length());
      }
    }
  });
  // Abstand, den die Armmitte auf halber Länge von der Mitte haben muss
  const need = half + armR * 0.6 - Math.abs(sh.x);
  return need > 0 ? Math.min(0.36, Math.atan2(need, upLen * 0.8)) : 0;
}

function attachMixamo(rig) {
  const keep = new Set([rig.arms.L.pole, rig.arms.R.pole, rig.legs.L.ski, rig.legs.R.ski]);
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh && !keep.has(o.parent)) drop.push(o); });
  for (const o of drop) o.removeFromParent();

  const model = cloneSkinned(riderModel);
  model.updateMatrixWorld(true);
  const F = new THREE.Matrix4().makeRotationY(Math.PI);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o; });
  const W = {};   // Ruhelage jedes Knochens (umgedreht)
  for (const [n, b] of Object.entries(bones)) W[n] = new THREE.Matrix4().multiplyMatrices(F, b.matrixWorld);
  const P = (n) => new THREE.Vector3().setFromMatrixPosition(W[n]);
  let footY = Infinity;
  model.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); footY = Math.min(footY, o.geometry.boundingBox.min.y); } });
  if (!isFinite(footY)) footY = 0;
  // Meshy-Ski ist dünn: Fahrer 2 cm höher, damit Belag und Platte über dem Schnee liegen
  const lift = skiModel ? 0.02 : 0;
  const side = { L: 'Left', R: 'Right' };
  const d = (a, b) => P(a).distanceTo(P(b));

  // Beine etwas kürzer als im Modell (wirkte zu lang): Gelenkabstände und
  // Ober-/Unterschenkel-Knochen werden entlang der Gliedachse gestaucht
  const LEG_K = 1;      // Fahrer vom Morgen: Beine wie im Modell
  const cfg = riderModel.userData.cfg || {};
  const SHIN_K = cfg.shinK || 1;   // Unterschenkel je Modell
  const STANCE_WIDEN = cfg.hipWiden || 0;     // m je Seite: Hüftgelenke weiter aussen (0 = Stand wie im Modell)
  // Steuer-Skelett auf die Masse des Modells
  rig.hips.position.set(0, P('Hips').y, 0);
  rig.torso.position.copy(P('Spine')).sub(P('Hips')).setX(0);
  // torsoK / armK je Modell: Oberkörper bzw. Arme kürzer (Wunsch des Besitzers: wirkten von hinten zu lang)
  const TORSO_K = cfg.torsoK || 1, ARM_K = cfg.armK || 1;
  rig.head.position.copy(P('Head')).sub(P('Spine')).setX(0);
  rig.head.position.y *= TORSO_K;
  // Kopf etwas grösser (stilisiert, wirkt sympathischer und typisch für Spiele)
  rig.head.scale.setScalar(1);
  for (const S of ['L', 'R']) {
    const n = side[S];
    const a = rig.arms[S];
    a.shoulder.position.copy(P(`${n}Arm`)).sub(P('Spine'));
    a.shoulder.position.y *= TORSO_K;
    a.elbow.position.set(0, -d(`${n}Arm`, `${n}ForeArm`) * ARM_K, 0);
    a.hand.position.set(0, -d(`${n}ForeArm`, `${n}Hand`) * ARM_K, 0);
    // Griff mitten in die Faust: Mittelpunkt der Handschuh-Punkte relativ zum
    // Handgelenk, in die Lage des Gelenks gedreht (Unterarm zeigt nach unten)
    const g = gripCenter(model, F, bones, n);
    if (g) {
      const lq = new THREE.Quaternion().setFromUnitVectors(P(`${n}Hand`).sub(P(`${n}ForeArm`)).normalize(), new THREE.Vector3(0, -1, 0));
      a.pole.position.copy(g.sub(P(`${n}Hand`)).applyQuaternion(lq));
    } else if (S === 'L') a.pole.position.set(0.016, -0.11, 0.0);
    else a.pole.position.set(-0.008, -0.113, 0.004);
    // linker Stock gespiegelt (wie echte Stöcke): Griff und Schlaufe liegen
    // sonst auf der falschen Seite der Faust und stechen aus dem Fäustling
    a.pole.scale.x = S === 'L' ? -1 : 1;
    const l = rig.legs[S];
    l.hip.position.copy(P(`${n}UpLeg`)).sub(P('Hips'));
    // breiter Stand: Hüftgelenke symmetrisch und etwas weiter aussen (die Beine
    // bleiben gerade und parallel – kein Kippen, sonst wandern die Knie nach
    // innen und die Skispitzen öffnen sich)
    {
      const halfW = (Math.abs(P('LeftUpLeg').x - P('Hips').x) + Math.abs(P('RightUpLeg').x - P('Hips').x)) / 2;
      l.hip.position.x = (S === 'L' ? -1 : 1) * (halfW + STANCE_WIDEN);
    }
    l.knee.position.set(0, -d(`${n}UpLeg`, `${n}Leg`) * LEG_K, 0);
    l.ankle.position.set(0, -d(`${n}Leg`, `${n}Foot`) * LEG_K * SHIN_K, 0);
    l.ski.position.set(0, -(P(`${n}Foot`).y - footY) - 0.01 - lift, 0);
  }
  rig.legLen = (d('LeftUpLeg', 'LeftLeg') + d('LeftLeg', 'LeftFoot') * SHIN_K) * LEG_K;
  // Arme eng am Körper: Modelle mit eigenem (Meshy-)Skelett verformen die Jacke selbst
  rig.armMin = armClearance(model, F, bones, P) * (cfg.armMinK ?? 1);
  rig.legSpread = cfg.legSpread || 0;
  rig.hipsExtra = (P('Hips').y - P('LeftUpLeg').y) + (P('LeftFoot').y - footY) + lift;
  rig.skiY = -(P('LeftFoot').y - footY) - 0.01 - lift;
  rig.skiLift = lift;
  // Schuhsohle relativ zum Knöchel (umgedreht: vorne = -z), aus dem Modell gemessen
  rig.boot = measureBoot(model, F, P('LeftFoot'), footY);
  rig.root.updateMatrixWorld(true);
  const rootInv = rig.root.matrixWorld.clone().invert();

  // Knochen → [Gelenk, Ankerknochen (liegt am Gelenk), Glied für die Drehung]
  const down = new THREE.Vector3(0, -1, 0);
  const limb = (a, b) => new THREE.Quaternion().setFromUnitVectors(P(b).sub(P(a)).normalize(), down);
  const targets = (n) => {
    const m = n.match(/^(Left|Right)/);
    const S = m ? (m[1] === 'Left' ? 'L' : 'R') : null;
    const x = m ? m[1] : '';
    if (n === 'Hips') return [rig.hips, 'Hips', null];
    // Meshy-Hilfsknochen (Bone_0xx) hängen am Unterarm, liegen aber am
    // Handgelenk und bewegen Teile des Fäustlings: an die Hand hängen, sonst
    // bleibt der Fäustling beim Abknicken des Handgelenks zurück (verzerrt)
    if (/^Bone_/.test(n) && W[n]) {
      const pn = P(n);
      const dl = pn.distanceTo(P('LeftHand'));
      const dr = pn.distanceTo(P('RightHand'));
      if (Math.min(dl, dr) < 0.3) {
        const hx = dl < dr ? 'Left' : 'Right';
        return [rig.arms[hx === 'Left' ? 'L' : 'R'].hand, `${hx}Hand`, limb(`${hx}ForeArm`, `${hx}Hand`)];
      }
    }
    // dasselbe am Fuss: Hilfsknochen unter dem Unterschenkel, die am Schuh
    // liegen, an den Knöchel (sonst wandert die Schuhspitze mit dem Schienbein)
    if (/^Bone_/.test(n) && W[n]) {
      const pn = P(n);
      const dl = pn.distanceTo(P('LeftFoot'));
      const dr = pn.distanceTo(P('RightFoot'));
      if (Math.min(dl, dr) < 0.3) {
        const fx = dl < dr ? 'Left' : 'Right';
        return [rig.legs[fx === 'Left' ? 'L' : 'R'].ankle, `${fx}Foot`, null];
      }
    }
    if (/^(Spine|Spine1|Spine2|LeftShoulder|RightShoulder)$/.test(n)) return [rig.torso, 'Spine', null, TORSO_K];
    if (/^(Neck|Head|HeadTop_End|headfront)$/.test(n)) return [rig.head, 'Head', null];
    if (/Arm$/.test(n) && !/ForeArm/.test(n)) return [rig.arms[S].shoulder, `${x}Arm`, limb(`${x}Arm`, `${x}ForeArm`), ARM_K];
    if (/ForeArm$/.test(n)) return [rig.arms[S].elbow, `${x}ForeArm`, limb(`${x}ForeArm`, `${x}Hand`), ARM_K];
    if (/Hand$/.test(n)) return [rig.arms[S].hand, `${x}Hand`, limb(`${x}ForeArm`, `${x}Hand`)];
    if (/UpLeg$/.test(n)) return [rig.legs[S].hip, `${x}UpLeg`, limb(`${x}UpLeg`, `${x}Leg`), LEG_K];
    if (/Leg$/.test(n)) return [rig.legs[S].knee, `${x}Leg`, limb(`${x}Leg`, `${x}Foot`), LEG_K * SHIN_K];
    // Schuh nicht mit dem Unterschenkel gerade drehen: Sohle bleibt flach wie im Modell
    if (/(Foot|ToeBase|Toe_End)$/.test(n)) return [rig.legs[S].ankle, `${x}Foot`, null];
    return null;
  };
  // Zusatzknochen ohne Mixamo-Namen hängen am nächsten Eltern-Knochen mit Zuordnung
  const resolve = (b) => {
    let o = b;
    while (o && o.isBone) {
      const t = targets(o.name.replace(/^mixamorig:?/, ''));
      if (t) return t;
      o = o.parent;
    }
    return [rig.hips, 'Hips', null];
  };
  // Das Modell hat offene Hände: Finger in der Ruhelage zur Faust krümmen,
  // damit sie den Stockgriff umschliessen (wirkt dann bei jeder Pose)
  curlFingers(W);

  const list = [];
  for (const [n, b] of Object.entries(bones)) {
    const [joint, anchor, q, squash] = resolve(b);
    const J0 = new THREE.Matrix4().multiplyMatrices(rootInv, joint.matrixWorld);
    const a = P(anchor);
    // gewünschte Ruhelage: am Gelenk, um den Anker gedreht (Glied nach unten)
    const D = new THREE.Matrix4().makeTranslation(...new THREE.Vector3().setFromMatrixPosition(J0).toArray());
    if (q) D.multiply(new THREE.Matrix4().makeRotationFromQuaternion(q));
    if (squash) D.multiply(new THREE.Matrix4().makeScale(1, squash, 1));   // Glied zeigt nach unten (y)
    D.multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z)).multiply(W[n]);
    list.push({ bone: b, joint, offset: J0.clone().invert().multiply(D) });
  }

  const mask = riderModel.userData.mask;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    if (o.material) {
      o.material = o.material.clone();   // jeder Fahrer hat sein eigenes Outfit
      o.material.side = THREE.FrontSide;
      o.material.envMapIntensity = 0.6;
      // Falten aus der Normal-Map nur andeuten: Stoff wirkt glatter, weniger zerknittert
      if (o.material.normalMap) o.material.normalScale.set(0.35, 0.35);
      if (mask) rig.slotColors = recolorMaterial(o.material, mask);
    }
  });
  rig.root.add(model);

  // Nur Helm (aufgemalt, wird über die Maske umgefärbt) – keine Mütze, kein Halstuch
  rig.helmet = new THREE.Group();
  rig.beanie = new THREE.Group();
  rig.gaiter = new THREE.Group();   // Halstuch ist im Modell aufgemalt (Zone 'gaiter' der Maske)
  rig.model = { root: model, bones: list };
  syncRig(rig);
}

// --------------------------------------------------------------------------
// Fahrer mit eigenem Skelett (assets/models/rider_rigged.glb): Knochen heissen
// wie unsere Gelenke (hips, torso, head, shoulder_L …). Das Modell schaut
// nach +Z und steht in der A-Pose. Beim Einbau:
//  - Gelenke des Steuer-Skeletts auf die Masse des Modells setzen
//  - Modell umdrehen (schaut dann nach -Z wie der Fahrer); links/rechts tauschen
//  - Arme/Beine so drehen, dass sie in Ruhe gerade nach unten hängen
// Danach folgen die Knochen den Gelenken (syncRig), wie beim alten Modell.
// --------------------------------------------------------------------------
function attachRigged(rig) {
  const keep = new Set([rig.arms.L.pole, rig.arms.R.pole, rig.legs.L.ski, rig.legs.R.ski]);
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh && !keep.has(o.parent)) drop.push(o); });
  for (const o of drop) o.removeFromParent();

  const model = cloneSkinned(riderModel);
  model.updateMatrixWorld(true);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  // Knochen-Positionen im Modell, umgedreht (x → -x, z → -z)
  const pos = {};
  for (const [n, b] of Object.entries(bones)) {
    const p = b.getWorldPosition(new THREE.Vector3());
    pos[n] = new THREE.Vector3(-p.x, p.y, -p.z);
  }
  let footY = 0;
  model.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); footY = Math.min(footY, o.geometry.boundingBox.min.y); } });
  // Modell-Seite _L liegt nach dem Umdrehen rechts (+x) → unser 'R'
  const sideOf = { L: 'R', R: 'L' };
  const dist = (a, b) => pos[a].distanceTo(pos[b]);

  // Steuer-Skelett auf die Masse des Modells
  rig.hips.position.y = pos.hips.y;
  rig.torso.position.copy(pos.torso).sub(pos.hips);
  rig.head.position.copy(pos.head).sub(pos.torso);
  rig.head.scale.setScalar(1);
  for (const m of ['L', 'R']) {
    const a = rig.arms[sideOf[m]];
    a.shoulder.position.copy(pos[`shoulder_${m}`]).sub(pos.torso);
    a.elbow.position.set(0, -dist(`shoulder_${m}`, `elbow_${m}`), 0);
    a.hand.position.set(0, -dist(`elbow_${m}`, `hand_${m}`), 0);
    a.pole.position.set(0, -0.06, 0.02);
    const l = rig.legs[sideOf[m]];
    l.hip.position.copy(pos[`hip_${m}`]).sub(pos.hips);
    l.knee.position.set(0, -dist(`hip_${m}`, `knee_${m}`), 0);
    l.ankle.position.set(0, -dist(`knee_${m}`, `ankle_${m}`), 0);
    l.ski.position.set(0, -(pos[`ankle_${m}`].y - footY) - 0.01, 0);
  }
  rig.legLen = dist('hip_L', 'knee_L') + dist('knee_L', 'ankle_L');
  rig.hipsExtra = (pos.hips.y - pos.hip_L.y) + (pos.ankle_L.y - footY);
  rig.skiY = -(pos.ankle_L.y - footY) - 0.01;
  rig.root.updateMatrixWorld(true);

  // Versatz Gelenk → Knochen: Umdrehen + Glied aus der A-Pose nach unten drehen
  const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const down = new THREE.Vector3(0, -1, 0);
  const segOf = (name) => {
    const m = name.slice(-1);
    if (name.startsWith('shoulder_')) return [`shoulder_${m}`, `elbow_${m}`];
    if (name.startsWith('elbow_') || name.startsWith('hand_')) return [`elbow_${m}`, `hand_${m}`];
    if (name.startsWith('hip_')) return [`hip_${m}`, `knee_${m}`];
    if (name.startsWith('knee_')) return [`knee_${m}`, `ankle_${m}`];
    return null; // hips, torso, head, ankle: nur umdrehen
  };
  const list = [];
  for (const [n, b] of Object.entries(bones)) {
    let joint;
    if (n === 'hips' || n === 'torso' || n === 'head') joint = rig[n];
    else {
      const [base, m] = [n.slice(0, -2), n.slice(-1)];
      const grp = base === 'shoulder' || base === 'elbow' || base === 'hand' ? rig.arms[sideOf[m]] : rig.legs[sideOf[m]];
      joint = grp[base === 'hip' ? 'hip' : base];
    }
    if (!joint) continue;
    const seg = segOf(n);
    const q = new THREE.Quaternion();
    if (seg) q.setFromUnitVectors(pos[seg[1]].clone().sub(pos[seg[0]]).normalize(), down);
    q.multiply(flip);
    const offset = new THREE.Matrix4().makeRotationFromQuaternion(q);
    list.push({ bone: b, joint, offset });
  }

  // Materialien: flach schattiert (Low-Poly), Farben aus dem Outfit
  const M = rig.materials;
  const mats = {};
  const matFor = (src) => {
    if (mats[src]) return mats[src];
    let m;
    if (src === 'lens') {
      m = new THREE.MeshPhysicalMaterial({
        color: M.lens.color, metalness: 0.85, roughness: 0.1, iridescence: 1, iridescenceIOR: 1.6,
        iridescenceThicknessRange: [250, 650], clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4, flatShading: true,
      });
      m.userData.keepEnv = true;
    } else {
      m = new THREE.MeshStandardMaterial({ color: M[src].color.clone(), roughness: src === 'helmet' ? 0.45 : 0.85, flatShading: true });
    }
    m.userData.src = src;
    mats[src] = m;
    return m;
  };
  let helmet = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name;
    // Halswärmer gehört zum Look (immer schwarz), die Outfit-Option färbt ihn nicht
    const src = name === 'gaiter' ? 'dark' : MODEL_MATS[name] || 'jacket';
    o.material = matFor(src);
    o.castShadow = true;
    o.frustumCulled = false;
    if (name === 'helmet') helmet = o;
  });
  rig.root.add(model);

  // Mütze statt Helm (Outfit): einfache Low-Poly-Form am Kopf
  const beanie = new THREE.Group();
  const bm = matFor('beanie');
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), bm);
  cap.position.y = 0.06;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.07, 9), bm);
  band.position.y = 0.06;
  const pom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 0), bm);
  pom.position.y = 0.26;
  beanie.add(cap, band, pom);
  beanie.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  rig.head.add(beanie);

  rig.modelMats = mats;
  rig.helmet = helmet || new THREE.Group();
  rig.beanie = beanie;
  rig.gaiter = new THREE.Group(); // Outfit-Halstuch: beim Modell fest eingebaut
  rig.model = { root: model, bones: list };
  syncRig(rig);
}

// --------------------------------------------------------------------------
// Low-Poly-Fahrer (assets/models/rider_lowpoly.glb): einzelne, starre Teile
// ohne Skelett, A-Pose, Blick nach +Z. Jedes Teil hängt an einem Gelenk des
// Steuer-Skeletts; Gliedmassen werden aus der A-Pose in die Ruhelage des
// Skeletts (Arme/Beine gerade nach unten) gedreht. Die Gelenke bekommen die
// Masse des Modells, damit es 1:1 so aussieht.
// --------------------------------------------------------------------------

// Gelenkpunkte im Modell (Meter, Seite rechts = +x nach dem Umdrehen auf -Z)
const LP = {
  hips: [0, 0.86], torso: [0, 0.94], head: [0, 1.69],
  shoulder: [0.27, 1.5], elbow: [0.57, 1.25], wrist: [0.785, 1.045],
  hip: [0.14, 0.86], knee: [0.145, 0.47], ankle: [0.13, 0.14],
};
// Teil → [Gelenk, Segment von→bis (für Drehung), Material-Ersatz]
function lpPart(name) {
  const base = name.replace(/_-?1$/, '');
  const rigid = (joint, from) => ({ joint, seg: null, from });
  if (/^boot/.test(base)) return { ...rigid('ankle', 'ankle'), mat: base === 'boot_sole' ? 'dark' : null };
  if (base === 'pants_upper' || base === 'pants_fold') return { joint: 'hip', seg: ['hip', 'knee'] };
  if (base === 'pants_lower' || base === 'knee_fold') return { joint: 'knee', seg: ['knee', 'ankle'] };
  if (base === 'pants_waist') return rigid('hips', 'hips');
  if (base === 'sleeve_upper' || base === 'elbow_volume') return { joint: 'shoulder', seg: ['shoulder', 'elbow'] };
  if (base === 'sleeve_lower' || base === 'cuff') return { joint: 'elbow', seg: ['elbow', 'wrist'] };
  if (base === 'mitten') return { joint: 'hand', seg: ['elbow', 'wrist'], origin: 'wrist' };
  if (/^(head|face_gaiter|helmet|goggle)/.test(base)) return { ...rigid('head', 'head'), mat: base === 'helmet_edge' ? 'dark' : null };
  if (base === 'neck_gaiter') return { ...rigid('torso', 'torso'), mat: 'dark' };
  return rigid('torso', 'torso'); // Jacke, Reissverschluss, Schulterpasse, Kragen, Brusttasche
}

function attachLowpoly(rig) {
  // Code-Kleidung entfernen, nur Ski und Stöcke behalten
  const keep = new Set([rig.arms.L.pole, rig.arms.R.pole, rig.legs.L.ski, rig.legs.R.ski]);
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh && !keep.has(o.parent)) drop.push(o); });
  for (const o of drop) o.removeFromParent();

  const V = (a, side = 1) => new THREE.Vector3(a[0] * side, a[1], 0);
  const len = (a, b) => V(LP[a]).distanceTo(V(LP[b]));
  // Skelett auf die Masse des Modells bringen
  rig.legLen = len('hip', 'knee') + len('knee', 'ankle');
  rig.torso.position.y = LP.torso[1] - LP.hips[1];
  rig.head.position.y = LP.head[1] - LP.torso[1];
  rig.head.scale.setScalar(1);
  for (const [S, side] of [['L', -1], ['R', 1]]) {
    const a = rig.arms[S];
    a.shoulder.position.set(side * LP.shoulder[0], LP.shoulder[1] - LP.torso[1], 0);
    a.elbow.position.set(0, -len('shoulder', 'elbow'), 0);
    a.hand.position.set(0, -len('elbow', 'wrist'), 0);
    a.pole.position.set(0, -0.08, 0.01);
    const l = rig.legs[S];
    l.hip.position.set(side * LP.hip[0], 0, 0);
    l.knee.position.set(0, -len('hip', 'knee'), 0);
    l.ankle.position.set(0, -len('knee', 'ankle'), 0);
  }

  // Materialien: flach schattiert (Low-Poly), Farben kommen aus dem Outfit
  const M = rig.materials;
  const mats = {};
  const matFor = (src) => {
    if (mats[src]) return mats[src];
    let m;
    if (src === 'lens') {
      m = new THREE.MeshPhysicalMaterial({
        color: M.lens.color, metalness: 0.85, roughness: 0.1, iridescence: 1, iridescenceIOR: 1.6,
        iridescenceThicknessRange: [250, 650], clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4, flatShading: true,
      });
      m.userData.keepEnv = true;
    } else {
      m = new THREE.MeshStandardMaterial({ color: M[src].color.clone(), roughness: src === 'helmet' ? 0.45 : 0.85, flatShading: true });
    }
    m.userData.src = src;
    mats[src] = m;
    return m;
  };

  const helmet = new THREE.Group();
  const gaiter = new THREE.Group();
  rig.head.add(helmet, gaiter);
  const q = new THREE.Quaternion();
  const down = new THREE.Vector3(0, -1, 0);
  const flip = new THREE.Matrix4().makeRotationY(Math.PI); // Modell schaut nach +Z, Fahrer nach -Z
  riderModel.updateMatrixWorld(true);
  riderModel.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.name || (o.parent && o.parent.name) || '';
    const part = lpPart(name);
    // Seite nach dem Umdrehen: "-1" (links im Modell) liegt dann rechts
    const sideTag = /_-1$/.test(name) ? 1 : /_1$/.test(name) ? -1 : 0;
    const S = sideTag > 0 ? 'R' : 'L';
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(flip);
    const P = (k) => V(LP[k], sideTag || 1);
    const m4 = new THREE.Matrix4();
    if (part.seg) {
      const a = P(part.seg[0]);
      const b = P(part.seg[1]);
      q.setFromUnitVectors(b.clone().sub(a).normalize(), down);
      const origin = P(part.origin || part.seg[0]);
      // Drehung um den Ursprung des Gelenks (bei der Hand: Handgelenk)
      m4.makeRotationFromQuaternion(q).multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
    } else {
      const origin = P(part.from);
      m4.makeTranslation(-origin.x, -origin.y, -origin.z);
    }
    geo.applyMatrix4(m4);
    geo.computeVertexNormals();
    const src = part.mat || MODEL_MATS[o.material.name] || 'jacket';
    const mesh = new THREE.Mesh(geo, matFor(src));
    mesh.castShadow = true;
    mesh.name = name;
    const j = part.joint;
    let parent = j === 'hips' ? rig.hips : j === 'torso' ? rig.torso : j === 'head' ? rig.head
      : j in rig.arms[S] ? rig.arms[S][j] : rig.legs[S][j];
    if (/^helmet/.test(name)) parent = helmet;
    if (/^face_gaiter/.test(name)) parent = gaiter;
    parent.add(mesh);
  });

  // Mütze (statt Helm wählbar): einfache Low-Poly-Form passend zum Modell
  const beanie = new THREE.Group();
  const bm = matFor('beanie');
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.158, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), bm);
  cap.position.y = 0.02;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.162, 0.06, 9), bm);
  band.position.y = 0.02;
  const pom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 0), bm);
  pom.position.y = 0.19;
  beanie.add(cap, band, pom);
  beanie.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  rig.head.add(beanie);

  rig.modelMats = mats;
  rig.helmet = helmet;
  rig.beanie = beanie;
  rig.gaiter = gaiter;
}

// Materialname im Modell -> Material des Fahrers (Farben kommen aus dem Outfit)
const MODEL_MATS = {
  jacket: 'jacket', accent: 'accent', pants: 'pants', gloves: 'gloves', gaiter: 'gaiter', beanie: 'beanie',
  helmet: 'helmet', goggleFrame: 'goggleFrame', strap: 'goggleFrame', lens: 'lens', skin: 'skin', lips: 'lips',
  patch: 'patch', boot: 'boot', trim: 'dark', buckle: 'metal',
};

function attachModel(rig) {
  // Code-Kleidung entfernen, nur Ski und Stöcke behalten
  const keep = new Set([rig.arms.L.pole, rig.arms.R.pole, rig.legs.L.ski, rig.legs.R.ski]);
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh && !keep.has(o.parent)) drop.push(o); });
  for (const o of drop) o.removeFromParent();

  const model = cloneSkinned(riderModel);
  rig.root.add(model);

  // Eigene Materialien je Fahrer: wie die Code-Materialien, plus gebackene
  // Schatten (Vertex-Farben). Das Glas spiegelt mit leichtem Regenbogen-Schimmer.
  const M = rig.materials;
  const mats = {};
  const matFor = (name) => {
    if (mats[name]) return mats[name];
    const src = MODEL_MATS[name] || 'jacket';
    let m;
    if (name === 'lens') {
      m = new THREE.MeshPhysicalMaterial({
        color: M.lens.color, metalness: 0.85, roughness: 0.1, iridescence: 1, iridescenceIOR: 1.6,
        iridescenceThicknessRange: [250, 650], clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4,
      });
      m.userData.keepEnv = true; // Glas soll kräftig spiegeln
    } else {
      m = M[src].clone();
      m.vertexColors = true;
    }
    m.userData.src = src;
    mats[name] = m;
    return m;
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = matFor(o.material.name);
    o.castShadow = true;
    o.frustumCulled = false; // Knochen bewegen das Mesh, die Ruhe-Box passt nicht immer
  });
  rig.modelMats = mats;
  rig.helmet = model.getObjectByName('Helmet');
  rig.beanie = model.getObjectByName('Beanie');
  rig.gaiter = model.getObjectByName('Gaiter');

  // Ruhepose der Gruppen = Ruhepose des Modells
  rig.hips.position.y = 1.02;
  rig.head.position.y = 0.56;
  for (const [S, side] of [['L', -1], ['R', 1]]) rig.arms[S].shoulder.position.set(side * 0.235, 0.42, 0); // schmalere Schultern
  rig.head.scale.setScalar(1);
  rig.root.updateMatrixWorld(true);
  const joints = { hips: rig.hips, torso: rig.torso, head: rig.head };
  for (const S of ['L', 'R']) {
    const a = rig.arms[S];
    const l = rig.legs[S];
    Object.assign(joints, {
      [`shoulder_${S}`]: a.shoulder, [`elbow_${S}`]: a.elbow, [`hand_${S}`]: a.hand,
      [`hip_${S}`]: l.hip, [`knee_${S}`]: l.knee, [`ankle_${S}`]: l.ankle,
    });
  }
  const bones = [];
  model.traverse((o) => {
    const joint = o.isBone && joints[o.name];
    if (!joint) return;
    // Versatz Gelenk -> Knochen in Ruhe (bleibt konstant)
    const offset = joint.matrixWorld.clone().invert().multiply(o.matrixWorld);
    bones.push({ bone: o, joint, offset });
  });
  rig.model = { root: model, bones };
}

const _boneW = new THREE.Matrix4();
const _parentInv = new THREE.Matrix4();

/**
 * Nur die Gelenk-Gruppen neu rechnen (Fahrer-Wurzel + alles unter pivot),
 * nicht das ganze Modell mit allen Knochen – die setzt syncRig selbst.
 * Viel schneller als rig.root.updateMatrixWorld(true).
 */
export function updateJoints(rig) {
  rig.root.updateWorldMatrix(true, false);
  rig.pivot.updateMatrixWorld(true);
}

/** Knochen des Modells auf die Gelenk-Gruppen setzen (nach jeder Pose aufrufen) */
export function syncRig(rig) {
  const mdl = rig.model;
  if (!mdl) { rig.root.updateMatrixWorld(true); placeBoard(rig, ANKLE_H, PIVOT_Y); return; }
  updateJoints(rig);
  placeBoard(rig, ANKLE_H, PIVOT_Y);
  // Eltern der obersten Knochen (Armatur, Modell-Wurzel) auf Stand bringen
  if (!mdl.tops) mdl.tops = [...new Set(mdl.bones.map((b) => b.bone.parent).filter((o) => !o.isBone))];
  for (const o of mdl.tops) o.updateWorldMatrix(true, false);
  for (const b of mdl.bones) {
    _boneW.multiplyMatrices(b.joint.matrixWorld, b.offset);
    _parentInv.copy(b.bone.parent.matrixWorld).invert();
    b.bone.matrix.multiplyMatrices(_parentInv, _boneW);
    b.bone.matrix.decompose(b.bone.position, b.bone.quaternion, b.bone.scale);
    b.bone.matrixWorld.copy(_boneW);
  }
}

/** Farben, Hautton und Kopfbedeckung aus dem Outfit übernehmen */
export function applyOutfit(rig, o) {
  const M = rig.materials;
  M.jacket.color.setHex(o.jacket.color);
  M.accent.color.setHex(o.jacket.accent);
  M.pants.color.setHex(o.pants.color);
  M.gloves.color.setHex(o.gloves.color);
  M.lens.color.setHex(o.goggles.color);
  M.goggleFrame.color.setHex(o.goggles.frame);
  M.ski.color.setHex(o.skis.color);
  if (rig.skiTint) rig.skiTint.setHex(o.skis.color);
  if (rig.skiWood) rig.skiWood.value = o.skis.design || (o.skis.wood ? 1 : 0);
  M.skin.color.setHex(o.skin.color);
  // Ski oder Snowboard (Locker → Gear) – siehe snowboard.js
  const isBoard = applyGear(rig, o);
  // Stöcke abwählbar (Locker → Poles), mit Snowboard immer ohne
  const poles = !(o.poles && o.poles.none) && !isBoard;
  rig.arms.L.pole.visible = poles;
  rig.arms.R.pole.visible = poles;
  rig.noPoles = !poles;   // Anschub ohne Stöcke: Arme bleiben ruhig
  M.lips.color.setHex(o.skin.color).multiply(new THREE.Color(0.82, 0.62, 0.6));
  // Halstuch und Mütze gibt es nicht mehr im Locker (nur noch Helme)
  rig.gaiter.visible = !!(o.gaiter && !o.gaiter.none && o.gaiter.color != null);
  if (rig.gaiter.visible) M.gaiter.color.setHex(o.gaiter.color);
  // Miuch: grosser Kuhkopf statt Helm (am Kopfgelenk, deckt Helm und Brille)
  const cow = o.headwear.type === 'cowhead';
  if (cow && !rig.cowHead && rig.head) {
    rig.cowHead = buildCowHead();
    rig.head.add(rig.cowHead);
  }
  if (rig.cowHead) rig.cowHead.visible = cow;
  // Tung Tung Sahur: Holzkopf als ganze Maske
  const sahur = o.headwear.type === 'sahurhead';
  if (sahur && !rig.sahurHead && rig.head) {
    rig.sahurHead = buildSahurHead();
    rig.head.add(rig.sahurHead);
  }
  if (rig.sahurHead) rig.sahurHead.visible = sahur;
  const helmet = o.headwear.type !== 'beanie';
  rig.helmet.visible = helmet;
  rig.beanie.visible = !helmet;
  (helmet ? M.helmet : M.beanie).color.setHex(o.headwear.color);
  if (rig.modelMats) for (const m of Object.values(rig.modelMats)) m.color.copy(M[m.userData.src].color);
  if (rig.slotColors) {
    // bemaltes Modell: Zonen der Maske umfärben. Bei der Mütze bekommt der
    // aufgemalte Helm die Mützenfarbe (er schaut unten an den Ohren hervor)
    const C = rig.slotColors;
    C[1].setHex(o.jacket.color);
    C[2].setHex(o.jacket.accent);
    C[3].setHex(o.pants.color);
    C[4].setHex(o.gloves.color);
    C[5].setHex(o.headwear.color);
    C[6].setHex(o.goggles.color);
    C[7].setHex(o.goggles.frame);
    C[8].setHex(o.skin.color);
    if (o.boots) C[10].setHex(o.boots.color);
    if (o.gaiter && C[11]) C[11].setHex(o.gaiter.color);
    if (C.face) C.face.value = o.gaiter && o.gaiter.none ? 1 : 0;
    if (C.pattern) C.pattern.set(o.jacketPrint ? o.jacketPrint.kind : 0, o.pantsPrint ? o.pantsPrint.kind : 0, o.headwear.design || 0);
    // Baggy-Schalter gibt es nicht mehr (Wunsch des Besitzers): Schnitt kommt nur vom Teil selbst
    if (C.fit) C.fit.value.set(0, 0);
  }
}

// Posen: Gelenkwinkel, zwischen denen weich geblendet wird
// Beine einzeln (für Grabs): legDirect blendet von der normalen Beinformel
// (crouch/tuckLegs) auf direkte Winkel je Bein: hip = Hüfte beugen, knee =
// Knie beugen (positiv), abd = abspreizen (+ = nach aussen), rot = Bein drehen
// (+ = Knie nach aussen), yaw/roll/pitch = Lage des Ski (Spitze aussen, Kante, Spitze hoch)
const LEG_KEYS = ['hip', 'knee', 'abd', 'rot', 'yaw', 'rollS', 'pitch'];
// Jeder Ski einzeln (zusätzlich, ohne Grab): skiP = Spitze hoch (+) / runter,
// skiR = Kante, skiY = Spitze aussen (negativ), foot = Fuss vor (+) / zurück (Schere)
const SKI_KEYS = ['skiP', 'skiR', 'skiY', 'foot'];
const SKI_POSE_KEYS = [...SKI_KEYS.map((k) => k + 'L'), ...SKI_KEYS.map((k) => k + 'R')];
const SKI_MOVE = 1.6;   // Stärke der Einzelbewegungen der Ski auf Rails/Tubes
// Lockerer Körper: diese Werte federn weicher nach (siehe _blendPose)
const ARM_POSE_KEYS = new Set(['lsx', 'lsz', 'lel', 'rsx', 'rsz', 'rel', 'poleOff']);
const TORSO_POSE_KEYS = new Set(['lean', 'twist', 'roll', 'headRoll']);
const POSE_KEYS = ['crouch', 'tuckLegs', 'lean', 'twist', 'lsx', 'lsz', 'lel', 'rsx', 'rsz', 'rel', 'legBack', 'skiSplay', 'poleOff', 'edge', 'skiPitch', 'cross', 'stance', 'roll', 'legDiff', 'headRoll',
  'legDirect', ...LEG_KEYS.map((k) => k + 'L'), ...LEG_KEYS.map((k) => k + 'R'), ...SKI_KEYS.map((k) => k + 'L'), ...SKI_KEYS.map((k) => k + 'R')];
// So weit lässt sich ein Knie im Skischuh beugen (rad, ~132°); bei Grabs
// (Füsse unter den Hintern gezogen) bis ~152° – die Arme sind kurz, der Ski
// muss zur Hand kommen
// Unterarme nach unten statt in Verlängerung der Oberarme nach aussen
const FOREARM_DOWN = 0.8;
const KNEE_MAX = 2.3;
const KNEE_MAX_GRAB = 2.65;

export function basePose() {
  return { crouch: 0.25, tuckLegs: 0, lean: 0.2, twist: 0, lsx: 0.35, lsz: -0.25, lel: 0.5, rsx: 0.35, rsz: 0.25, rel: 0.5, legBack: 0, skiSplay: 0, poleOff: 0, edge: 0, skiPitch: 0, cross: 0, stance: 0, roll: 0, legDiff: 0, headRoll: 0,
    legDirect: 0, hipL: 0.4, kneeL: 0.8, abdL: 0, rotL: 0, yawL: 0, rollSL: 0, pitchL: 0, hipR: 0.4, kneeR: 0.8, abdR: 0, rotR: 0, yawR: 0, rollSR: 0, pitchR: 0,
    skiPL: 0, skiRL: 0, skiYL: 0, footL: 0, skiPR: 0, skiRR: 0, skiYR: 0, footR: 0 };
}

/**
 * Stockschub-Zyklus (Doppelstock): t = 0..1
 * 0–0.4 ausholen und Stöcke vorne einstechen, 0.4–0.75 durchziehen
 * (hier kommt der Schub), 0.75–1 Arme locker zurück.
 */
function polePose(t, target) {
  let arm, elbow, lean, crouch, pole;
  if (t < 0.4) {
    const k = ease(t / 0.4);
    arm = lerp(-0.4, 1.3, k); elbow = lerp(0.2, 0.55, k); lean = lerp(0.5, 0.3, k); crouch = 0.25; pole = lerp(-0.1, -0.75, k);
  } else if (t < 0.75) {
    const k = ease((t - 0.4) / 0.35);
    arm = lerp(1.3, -0.5, k); elbow = lerp(0.55, 0.1, k); lean = lerp(0.3, 0.95, k); crouch = lerp(0.25, 0.5, k); pole = lerp(-0.75, -0.15, k);
  } else {
    const k = ease((t - 0.75) / 0.25);
    arm = lerp(-0.5, -0.4, k); elbow = 0.2; lean = lerp(0.95, 0.5, k); crouch = lerp(0.5, 0.25, k); pole = -0.1;
  }
  target.lsx = arm; target.rsx = arm;
  target.lel = elbow; target.rel = elbow;
  target.lsz = -0.2; target.rsz = 0.2;
  target.lean = lean;
  target.crouch = crouch;
  target.poleOff = pole;
}

// ==========================================================================
// Grabs – nach echter Freeski-Technik, je Bein einzeln (Winkel in Grad).
// Die Hand greift per IK an den Ski (hand, ski, grip: x = + aussen am Ski,
// z = − Richtung Spitze). Beine: hip/knee beugen, abd = Knie nach aussen,
// rot = Bein drehen (+ = Knie/Spitze nach aussen), yaw = Skispitze nach
// aussen, rollS = Ski kippen (+ = Aussenkante hoch), pitch = Spitze hoch (−
// = Spitze runter). Knie nie mehr als ~130° (Skischuh), damit kein Ski durch
// die Beine geht. tweak kommt mit der Haltedauer dazu, free = Varianten für
// den freien Arm (pro Sprung zufällig). Alles für die rechte Hand; im Spin
// wird je nach Drehrichtung gespiegelt.
// ==========================================================================
const D2R = Math.PI / 180;
const GRABS = {
  // Mute: rechte Hand an die Aussenkante des linken Ski vor der Bindung. Knie
  // bis fast zur Brust, Oberkörper dreht zur linken Seite, freier Arm raus.
  mute: {
    hand: 'R', ski: 'L', grip: { x: 0.045, z: -0.24 },
    body: { crouch: 0.4, lean: 0.6, twist: 0.24, roll: -0.04 },
    L: { hip: 128, knee: 148, abd: 0, rot: -2, pitch: 4 },
    R: { hip: 116, knee: 140, abd: 6, rot: 10 },
    tweak: { L: { rollS: 20, yaw: -6 }, R: { rot: 4 }, body: { twist: 0.12, roll: -0.04 } },
    free: [
      { lsx: -0.35, lsz: -1.2, lel: 0.25 },   // seitlich raus, leicht nach hinten
      { lsx: 0.55, lsz: -1.35, lel: 0.45 },   // hoch und raus
      { lsx: -0.8, lsz: -0.65, lel: 0.35 },   // tief nach hinten
    ],
  },
  // Truck Driver (Slot «safety», Wunsch des Besitzers): beide Hände an beide
  // Skispitzen wie an ein Lenkrad. Knie hoch zur Brust, Ski parallel nach
  // vorne-oben, Oberkörper kompakt nach vorne. Die zweite Hand (second) greift
  // über die Arm-IK an die andere Spitze – kein freier Arm.
  safety: {
    hand: 'R', ski: 'R', grip: { x: 0.0, z: -0.52 }, compact: 0.3,
    second: { hand: 'L', ski: 'L', grip: { x: 0.0, z: -0.52 } },
    body: { crouch: 0.44, lean: 0.55, twist: 0, roll: 0 },
    L: { hip: 128, knee: 146, abd: 3, rot: 0, pitch: 48 },
    R: { hip: 128, knee: 146, abd: 3, rot: 0, pitch: 48 },
    tweak: { L: { pitch: 8 }, R: { pitch: 8 }, body: { lean: 0.04 } },
    free: [{}],
  },
  // Japan: ein Mute, der nach hinten getweakt wird – linke Hand an die
  // Aussenkante des rechten Ski vor der Bindung, rechtes Knie nach innen zur
  // Brust, der Fuss geht nach aussen, der Ski kommt seitlich neben dem Körper
  // nach hinten (Spitze runter). Linkes Bein tiefer, rechter Arm hoch nach hinten.
  japan: {
    hand: 'L', ski: 'R', grip: { x: 0.045, z: -0.08 }, compact: 0.25,   // schon sehr eng: im Spin kaum enger
    body: { crouch: 0.42, lean: 0.55, twist: -0.25, roll: 0.1 },
    L: { hip: 92, knee: 116, abd: 12, rot: 16 },
    R: { hip: 128, knee: 150, abd: 22, rot: -24, pitch: -30 },
    tweak: { R: { pitch: -10, abd: 4 }, body: { twist: -0.08, lean: 0.04 } },
    free: [
      { rsx: -0.45, rsz: 1.0, rel: 0.35 },
      { rsx: 0.2, rsz: 1.15, rel: 0.55 },
      { rsx: -0.8, rsz: 0.7, rel: 0.4 },
    ],
  },
  // Blunt (Slot «tail», Wunsch des Besitzers): rechte Hand greift ganz hinten
  // ans Ende des rechten Ski. Das Bein zieht nach hinten-oben, der Ski steht
  // fast senkrecht neben dem Körper (Spitze runter, Ende hoch zur Hand),
  // Oberkörper dreht nach hinten, freier Arm nach vorne-oben.
  tail: {
    hand: 'R', ski: 'R', grip: { x: 0.03, z: 0.74 },
    body: { crouch: 0.4, lean: 0.32, twist: -0.48, roll: 0.14 },
    L: { hip: 112, knee: 140, abd: 6, rot: 4, pitch: -6 },
    R: { hip: 70, knee: 128, abd: 18, rot: 14, pitch: -58 },
    tweak: { R: { pitch: -12, abd: 4 }, body: { twist: -0.1, roll: 0.04 } },
    free: [
      { lsx: 1.1, lsz: -0.55, lel: 0.25 },
      { lsx: 1.4, lsz: -0.8, lel: 0.35 },
      { lsx: 0.8, lsz: -1.0, lel: 0.2 },
    ],
  },
  // Iron Cross: Knie auseinander, die Ski kreuzen sich zu einem X nah vor den
  // Schuhen (Wunsch des Besitzers: wie an der Bindung gekreuzt, linker Ski oben),
  // rechte Hand an die Kreuzung, freier Arm nach hinten raus.
  cross: {
    // X genau in der Mitte (Wunsch des Besitzers): der linke Fuss ist höher und
    // über dem rechten, sein Ski geht über den rechten Skischuh – Kreuzung an der Bindung
    hand: 'R', ski: 'L', grip: { x: 0.0, z: -0.2 },
    body: { crouch: 0.42, lean: 0.62, twist: 0.1 },
    L: { hip: 140, knee: 152, abd: -6, rot: 24, yaw: -55, pitch: 16 },
    R: { hip: 110, knee: 136, abd: 10, rot: 24, yaw: -55, pitch: 8 },
    tweak: { L: { yaw: -6, pitch: 6 }, R: { yaw: -6 }, body: { lean: 0.04 } },
    free: [
      { lsx: -0.35, lsz: -1.2, lel: 0.25 },
      { lsx: 0.4, lsz: -1.4, lel: 0.4 },
      { lsx: -0.75, lsz: -0.8, lel: 0.3 },
    ],
  },
};

/** Grab gespiegelt (linke statt rechte Hand): Beine, Arme und Drehungen tauschen */
function mirrorGrab(G) {
  const sw = (S) => (S === 'L' ? 'R' : 'L');
  const arm = (o = {}) => {
    const r = {};
    if ('lsx' in o) r.rsx = o.lsx; if ('lsz' in o) r.rsz = -o.lsz; if ('lel' in o) r.rel = o.lel;
    if ('rsx' in o) r.lsx = o.rsx; if ('rsz' in o) r.lsz = -o.rsz; if ('rel' in o) r.lel = o.rel;
    return r;
  };
  const body = (b = {}) => ({ ...b, ...(b.twist != null ? { twist: -b.twist } : {}), ...(b.roll != null ? { roll: -b.roll } : {}) });
  return {
    hand: sw(G.hand), ski: sw(G.ski), grip: G.grip, compact: G.compact,
    second: G.second ? { hand: sw(G.second.hand), ski: sw(G.second.ski), grip: G.second.grip } : undefined,
    body: body(G.body), L: G.R, R: G.L,
    tweak: { L: G.tweak.R, R: G.tweak.L, body: body(G.tweak.body) },
    free: G.free.map(arm),
  };
}
const GRABS_M = Object.fromEntries(Object.entries(GRABS).map(([k, g]) => [k, mirrorGrab(g)]));

// Fahrhaltung (Freestyle): Oberkörper-Neigung, Schulter vor (x) / ab (z),
// Ellbogen, Stöcke
// Eindrehen vor dem Pop: Schultern gegen die Drehrichtung (Vorzeichen der Torso-Drehung)
const WIND_TWIST = 0.85;
// Freestyle-Haltung (Wunsch des Besitzers: wie ein Freestyler, nicht wie ein
// Rennfahrer): aufrechter Oberkörper, Hände tief, etwas breiter und locker,
// Ellbogen leicht gebeugt, Stöcke nach hinten
// (Nov 2026, neuer Fahrer, Vorlage des Besitzers: aufrecht, Arme locker eng am Körper)
/**
 * Baggy-Schnitt für Modelle mit eigenem Skelett (Arctic): glatt und clean,
 * ohne Falten. Verschiebung nur aus der Lage (Bein-, Rumpf-, Armachse in der
 * Ruhelage des Modells), nie aus der Normale. g: Masse des Modells.
 *   arm [sx, sy, hx, hy]  Schulter → Fäustling-Ende (linke Seite, +x)
 *   leg [hx, hy, fx, fy]  Hüftgelenk → Knöchel
 *   hem                   Unterkante der Jacke
 */
/**
 * Kopf pro Bildpunkt (Arctic): Helm, Brillenband, Glas, Gesicht, Haaransatz
 * und Kragen aus der Bemalung (Helligkeit/Hautton) und der Lage – glatte
 * Grenzen statt Zacken pro Dreieck (Zone pro Punkt). h: Höhen im Modell.
 *   top   ab hier Helm (über dem Band)     band  ab hier Brillenband
 *   hair  Haaransatz unter dem Helm hinten (bekommt Helmfarbe, etwas dunkler)
 */
function headZonesShader(h) {
  const f = (v) => v.toFixed(4);
  return `
          if (vBind.y > ${f(h.band - 0.07)} && length(vBind.xz) < 0.2 && sid != 4) {
            vec3 tc = diffuseColor.rgb;
            float hl = dot(tc, vec3(0.2126, 0.7152, 0.0722));
            bool warm = tc.r - tc.b > 0.12 && hl > 0.3;
            float y = vBind.y;
            float hr = length(vBind.xz);
            // hinten/seitlich innerhalb des Kragens (Nacken, Haare): Helmrand
            bool nape = (vBind.z < 0.02 || (abs(vBind.x) > 0.05 && vBind.z < 0.06 && hl < 0.45 && !warm)) && hr < 0.118 && y >= ${f(h.band - 0.05)} && y < ${f(h.top)} && hl < 0.62;
            if (nape) sid = 9;
            else if (warm && y < ${f(h.top)}) sid = 8;                  // Gesicht
            else if (y >= ${f(h.top)}) sid = hl > 0.62 ? 7 : 5;          // Helm (oben), helle Reste = Band
            else if (y >= ${f(h.band)}) {
              if (hl > 0.62) sid = 7;                                     // Band / Rahmen
              else if (vBind.z > 0.035 && hl > 0.14 && y > ${f(h.band + 0.015)}) sid = 6;   // Glas vorne
              else if (y > ${f(h.hair)}) sid = 9;                        // Haaransatz / Helmrand
              else sid = 2;                                               // Kragen
            } else sid = 2;                                               // Kragen bis zum Kinn
          }`;
}

/**
 * Schultern rund (Wunsch des Besitzers: von hinten waren sie eckig – waagrecht vom
 * Kragen nach aussen, dann ein harter Knick in den Arm). Nur aus der Lage in der
 * Ruhestellung (nie aus der Normale – Nähte bleiben zu): je weiter aussen, desto
 * tiefer (vom Hals schräg abfallend, aussen runder), die äusserste Ecke etwas nach
 * innen. Gilt für Jacke und Kragen (gleiche Verschiebung → keine Lücke dazwischen).
 */
function shoulderShader(c) {
  const f = (v) => v.toFixed(4);
  return `
        {
          int shid = int(slotId + 0.5);
          if (shid == 1 || shid == 2) {
            vec3 sp = position;
            float sax = abs(sp.x);
            // weiche, lange Übergänge (Wunsch des Besitzers: glatt, kein Einknick)
            float sOut = smoothstep(${f(c.neckX)}, ${f(c.edgeX + 0.03)}, sax);
            float sUp = smoothstep(${f(c.top - 0.24)}, ${f(c.top + 0.01)}, sp.y);
            sUp = sUp * sUp * (3.0 - 2.0 * sUp);   // noch weicher auslaufen
            transformed.y -= ${f(c.drop)} * sOut * sOut * sUp;
            float sCorner = smoothstep(${f(c.edgeX - 0.11)}, ${f(c.edgeX + 0.05)}, sax) * smoothstep(${f(c.top - 0.18)}, ${f(c.top + 0.01)}, sp.y);
            transformed.x -= sign(sp.x) * ${f(c.round)} * sCorner * sCorner;
          }
        }`;
}

function fitGeoShader(g) {
  const f = (v) => v.toFixed(4);
  return `
        // baggy sind nur bestimmte Shop-Teile (fester Schnitt): Jacke L3vin201 (8),
        // Park Rat (11); Hose L3vin201 (8), Park Rat (11), Kitty Lounge (13)
        float kJb = floor(slotPat.x + 0.5), kPb = floor(slotPat.y + 0.5);
        vec2 bag = vec2(kJb == 8.0 || kJb == 11.0 ? 1.0 : 0.0, kPb == 8.0 || kPb == 11.0 || kPb == 13.0 ? 1.0 : 0.0);
        if (bag.x > 0.5 || bag.y > 0.5) {
          int vsid = int(slotId + 0.5);
          bool clothes = vsid == 1 || vsid == 2 || vsid == 3;
          if (clothes) {
            vec3 p = position;
            float sx = p.x >= 0.0 ? 1.0 : -1.0;
            float ax = abs(p.x);
            // --- Hose: weit, unten am weitesten, fällt leicht über den Schuh
            vec2 L0 = vec2(${f(g.leg[0])}, ${f(g.leg[1])}), L1 = vec2(${f(g.leg[2])}, ${f(g.leg[3])});
            float lt = clamp((L0.y - p.y) / (L0.y - L1.y), 0.0, 1.0);
            float lx = mix(L0.x, L1.x, lt);
            vec2 rl = vec2(ax - lx, p.z); float rlen = max(length(rl), 0.001); vec2 dl = rl / rlen;
            float inner = max(0.0, -dl.x);                       // Innenseite: kaum (Beine berühren sich sonst)
            float amtP = bag.y * mix(0.022, 0.05, smoothstep(0.0, 1.0, lt)) * (1.0 - 0.8 * inner);
            float legW = 1.0 - smoothstep(${f(g.hem - 0.06)}, ${f(g.hem + 0.08)}, p.y);   // am Bund weich auslaufen
            vec3 dispP = vec3(dl.x * sx, 0.0, dl.y) * amtP * legW;
            dispP.y -= bag.y * 0.014 * smoothstep(0.35, 1.0, lt) * legW;   // Stoff sackt über den Schuh
            // --- Jacke: oversized, Rumpf und Ärmel gleichmässig weiter, Saum etwas tiefer
            vec2 S = vec2(${f(g.arm[0])}, ${f(g.arm[1])}), H = vec2(${f(g.arm[2])}, ${f(g.arm[3])});
            vec2 ab = H - S; float at = clamp(dot(vec2(ax, p.y) - S, ab) / dot(ab, ab), 0.0, 1.0);
            vec2 ca = S + ab * at; vec3 rA = vec3(ax - ca.x, p.y - ca.y, p.z); float dA = length(rA);
            vec2 rt = vec2(ax, p.z); float dT = length(rt);
            // Ärmel = näher an der Armachse als die Rumpfachse es erlaubt
            float wArm = smoothstep(0.02, -0.03, dA - (dT - 0.12)) * step(0.001, at);
            vec3 outT = vec3(rt.x, 0.0, rt.y) / max(dT, 0.001);
            vec3 outA = rA / max(dA, 0.001);
            vec3 dirJ = normalize(mix(outT, outA, wArm) + vec3(0.0, 0.0001, 0.0));
            dirJ.x *= sx;
            float collar = 1.0 - 0.75 * smoothstep(${f(g.arm[1] + 0.03)}, ${f(g.arm[1] + 0.16)}, p.y);   // Kragen bleibt am Hals
            float cuff = 1.0 - smoothstep(0.82, 0.97, at) * wArm;                                    // zum Handgelenk auslaufen
            float amtJ = bag.x * 0.034 * collar * cuff;
            float jacketW = smoothstep(${f(g.hem - 0.06)}, ${f(g.hem + 0.02)}, p.y);
            vec3 dispJ = dirJ * amtJ * max(jacketW, wArm);
            dispJ.y -= bag.x * 0.018 * (1.0 - smoothstep(${f(g.hem)}, ${f(g.hem + 0.14)}, p.y)) * jacketW * (1.0 - wArm);   // Saum tiefer
            transformed += dispP * (vsid == 3 ? 1.0 : 0.0) + dispJ * (vsid == 3 ? jacketW : 1.0);
          }
        }`;
}
// Pop laden / Hocke: nur leicht in die Knie (Wunsch des Besitzers: vorher viel zu tief)
const POP_CROUCH = 0.58;   // Pop laden: etwas mehr in die Knie (Wunsch des Besitzers)
const TUCK_CROUCH = 0.3;
const TUCK_POLE = -1;
const TUCK_PSPLAY = 0.5;   // rad: Stöcke in der Hocke klar aussen an den Beinen vorbei (V ist hier egal, Wunsch des Besitzers)
const SWITCH_LEAD = 0.15;   // rad: Switch – führender Ski (Oberschenkel nach hinten)
const RIDE_POSE = { lean: 0.14, sx: 0.22, sz: 0.13, el: 0.42, pole: -1.15 };   // sz: Arme beim Fahren etwas vom Körper weg (Wunsch des Besitzers)
// Kurvenlage der Ski (Optik): Freestyler legen sich weniger flach in die Kurve
const SKI_LEAN_VIS = 0.6;
const HIP_SPREAD = 0.04; // rad je Bein nach aussen: etwas breiterer, sicherer Stand (überall gleich)


const _eSki = new THREE.Euler();
const _eAnk = new THREE.Euler();
/**
 * Fussgelenk: Ausgleich, damit der Fuss parallel zum Becken bleibt (Hüfte
 * und Knie zurückdrehen, Abspreizen ausgleichen), darauf die Lage von Schuh
 * und Ski (leg.qSki).
 */
function setAnkle(leg) {
  _eAnk.set(-(leg.hip.rotation.x + leg.knee.rotation.x), 0, -leg.hip.rotation.z);
  leg.ankle.quaternion.setFromEuler(_eAnk);
  if (leg.qSki) leg.ankle.quaternion.multiply(leg.qSki);
}

export function applyPose(rig, p) {
  // Snowboard (fahrend): die Ski-Bewegungen der einzelnen Beine (kurzes/langes Bein,
  // Schere, Ski aufkanten …) heben sonst Nose oder Tail an – beide Füsse bleiben gleich
  if (rig.isBoard && !rig.boardHeld) p = boardPose(rig, p);
  // Beine: Oberschenkel vor, Unterschenkel zurück, Ski bleiben parallel
  // Hocke nur so tief, wie das Knie im Skischuh mitmacht (Knie = 2 × Beugung):
  // sonst sitzt die Hüfte tiefer als das Bein reicht und die Ski stecken im Boden
  // Snowboard (fahrend): etwas tiefer in den Knien
  const crouchBend = Math.min(0.15 + (p.crouch + (rig.isBoard && !rig.boardHeld ? BOARD_CROUCH : 0)) * 0.95, KNEE_MAX / 2);
  const legAngle = crouchBend + p.tuckLegs * 0.7;
  const bend0 = Math.min(legAngle, 1.35);
  // Langes und kurzes Bein (Kurvenlage): legDiff = so viele Meter ist das
  // linke Bein kürzer (das rechte entsprechend länger). Beide Ski bleiben so
  // auf dem Schnee, wenn der Körper sich in die Kurve legt.
  const legLen = rig.legLen || L_THIGH + L_SHIN;
  const gb = crouchBend;
  const drop0 = legLen * Math.cos(gb);
  for (const [key, side] of [['L', -1], ['R', 1]]) {
    const leg = rig.legs[key];
    let bend = bend0;
    const ld = p.legDiff || 0;
    if (ld) {
      const drop = THREE.MathUtils.clamp(drop0 + side * ld, legLen * Math.cos(1.45), legLen * 0.995);
      bend = Math.min(Math.acos(drop / legLen) + (legAngle - gb), 1.5);
    }
    let hipX = bend + p.tuckLegs * 0.45 - p.legBack;
    // Knie nie weiter als im Skischuh möglich (sonst Schuh am Hintern, Ski im Oberschenkel)
    let kneeX = Math.max(-KNEE_MAX, -bend * 2 - p.tuckLegs * 0.25);
    const dl = p.legDirect || 0;
    if (dl > 0) {
      hipX = lerp(hipX, p['hip' + key], dl);
      kneeX = lerp(kneeX, -Math.min(KNEE_MAX_GRAB, p['knee' + key]), dl);
    }
    // Fuss vor/zurück (Schere): Oberschenkel vor, Knie gleich viel auf – der
    // Unterschenkel behält seine Neigung, der Fuss rutscht nach vorne
    const ft = p['foot' + key] || 0;
    if (ft) { hipX += ft; kneeX = Math.min(0, kneeX + ft * 0.6); }
    leg.hip.rotation.x = hipX;
    leg.knee.rotation.x = kneeX;
    // Beine leicht gespreizt: die weite Hose klebt sonst zusammen
    // breiter Stand: das ganze Bein kippt um die Vorwärtsachse des Beckens
    // nach aussen (Reihenfolge ZYX: zuerst abspreizen, dann beugen), der
    // Knöchel kippt genau zurück – Ski bleiben parallel, Schuhe gerade
    const spread = HIP_SPREAD + (rig.legSpread || 0) + (p.stance || 0) + (rig.isBoard && !rig.boardHeld ? BOARD_SPREAD : 0);
    if (leg.hip.rotation.order !== 'ZYX') leg.hip.rotation.order = 'ZYX';
    const abd = spread + (dl > 0 ? p['abd' + key] * dl : 0);
    leg.hip.rotation.z = side * abd;
    leg.hip.rotation.y = dl > 0 ? -side * p['rot' + key] * dl : 0;   // + = Knie nach aussen
    // Iron Cross: Spitzen nach innen über Kreuz, linker Ski etwas höher (liegt oben)
    const cr = p.cross || 0;
    if (cr) leg.hip.rotation.x += side < 0 ? 0.16 * cr : -0.04 * cr;
    // Lage von Schuh + Ski (eine Einheit, wie in der Bindung): drehen,
    // aufkanten, Spitze hoch/runter – sitzt im Fussgelenk, damit der Schuh
    // (hängt am Fussgelenk) immer mitgeht
    const qs = leg.qSki || (leg.qSki = new THREE.Quaternion());
    qs.setFromEuler(_eSki.set(
      p.skiPitch + (dl > 0 ? p['pitch' + key] * dl : 0) + (p['skiP' + key] || 0),     // − = Enden hoch (Tail Grab)
      side * (p.skiSplay - 0.36 * cr) - side * (dl > 0 ? p['yaw' + key] * dl : 0) + side * (p['skiY' + key] || 0),   // im Beinraum zeigt der Ski nach -Z
      p.edge + side * 0.12 * cr + side * (dl > 0 ? p['rollS' + key] * dl : 0) + (p['skiR' + key] || 0),              // Aufkanten
    ));
    setAnkle(leg);
    if (!leg.ski.userData.free) leg.ski.rotation.set(0, 0, 0);
  }
  rig.hips.position.y = (rig.legLen || L_THIGH + L_SHIN) * Math.cos(crouchBend) + (rig.hipsExtra ?? ANKLE_H + 0.03);

  // alle drei Achsen setzen: die Grab-IK kippt den Oberkörper auch seitlich,
  // das muss danach wieder auf 0 (sonst fährt man schief weiter)
  // roll: Oberkörper seitlich (Angulation – Hüfte innen, Schultern bleiben ruhiger)
  rig.torso.rotation.set(-p.lean, p.twist, p.roll || 0);
  rig.head.rotation.x = p.lean * 0.6;
  rig.head.rotation.z = p.headRoll || 0;
  // Snowboard: Schultern leicht offen, Kopf schaut über die vordere Schulter in Fahrtrichtung
  rig.head.rotation.y = 0;
  if (rig.isBoard && !rig.boardHeld) boardUpperBody(rig);

  // Dicke Jacke: hängt der Arm nach unten (oder schwingt nach hinten), muss er
  // weit genug abgespreizt sein, sonst steckt er im Körper. Nach vorne
  // gestreckt (Schulter x ≈ 90°) braucht er das nicht.
  let lsz = p.lsz;
  let rsz = p.rsz;
  if (rig.armMin) {
    // armFree (0..1): Arme dürfen vor den Körper (z. B. Hocke: Hände auf den Knien)
    const am = rig.armMin * (1 - (rig.armFree || 0));
    lsz = Math.min(lsz, -am * Math.max(0, Math.cos(p.lsx)));
    rsz = Math.max(rsz, am * Math.max(0, Math.cos(p.rsx)));
  }
  rig.arms.L.shoulder.rotation.set(p.lsx, 0, lsz);
  rig.arms.R.shoulder.rotation.set(p.rsx, 0, rsz);
  // Unterarme hängen nach unten, Hände zeigen zum Boden (Wunsch des Besitzers):
  // der Ellbogen dreht das Abspreizen der Schulter grösstenteils zurück
  rig.arms.L.elbow.rotation.set(p.lel, 0, -lsz * FOREARM_DOWN);
  rig.arms.R.elbow.rotation.set(p.rel, 0, -rsz * FOREARM_DOWN);
  rig.arms.L.pole.rotation.x = -0.6 - p.lsx * 0.5 + p.poleOff;
  rig.arms.R.pole.rotation.x = -0.6 - p.rsx * 0.5 + p.poleOff;
  syncRig(rig);
  // Stöcke gerade nach hinten, parallel (Wunsch des Besitzers: kein V);
  // setzt auch das seitliche Ausweichen von keepPolesAbove zurück
  polesBesideSkis(rig);
}

// ==========================================================================
// Player
// ==========================================================================

export class Player {
  constructor(scene, park) {
    this.park = park;
    this.rig = buildRider(outfit.get());
    scene.add(this.rig.root);
    outfit.subscribe((o) => applyOutfit(this.rig, o));

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.normal = UP.clone();
    this.heading = 0;        // Richtung, in die die Ski gleiten (Yaw), 0 = bergab (-Z)
    this.switch = false;     // Körper schaut entgegen der Fahrtrichtung
    this.state = 'ground';   // 'ground' | 'air' | 'rail' | 'crash'
    this.events = [];        // für Spiel/HUD: takeoff, land, crash, railOn, railOff, respawn, finish

    this._ray = new THREE.Raycaster();
    this._n = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._smoothUp = UP.clone();
    this._railUp = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._ikT = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._qCrash = new THREE.Quaternion();
    this._qFlat = new THREE.Quaternion();
    this._ikG = new THREE.Vector3();
    this._pose = basePose();

    this.reset(LINE.start);
  }

  get d() { return -this.pos.z; }
  get speed() { return this.vel.length(); }
  /** Tempo für Anzeige/Kamera: ohne die unsichtbare Luftbremse (siehe _updateAir) */
  get shownSpeed() {
    const k = this._airBrakeK || 1;
    if (k >= 1) return this.vel.length();
    return Math.hypot(this.vel.x / k, this.vel.y, this.vel.z / k);
  }
  /** Wo man ungefähr landet (Distanz entlang der Piste): Flugbahn vorausrechnen */
  _predictLandD() {
    const T = TUNING;
    const h = 1 / 30;
    let x = this.pos.x, y = this.pos.y, z = this.pos.z;
    let vx = this.vel.x, vy = this.vel.y, vz = this.vel.z;
    for (let i = 0; i < 240; i++) {
      vy -= airGravityAt(vy) * h;
      const k = 1 - T.airDrag * (LINE.dragK ?? 1) * Math.hypot(vx, vy, vz) * h;
      vx *= k; vy *= k; vz *= k;
      x += vx * h; y += vy * h; z += vz * h;
      if (vy < 0 && y <= this.park.heightAt(x, -z)) break;
    }
    return -z;
  }

  /** Luftbremse aufheben: das im Flug weggenommene Vorwärtstempo kommt zurück */
  _airBrakeRestore() {
    const k = this._airBrakeK || 1;
    if (k < 1) { this.vel.x /= k; this.vel.z /= k; }
    this._airBrakeK = 1;
  }

  setVisible(v) { this.rig.root.visible = v; }

  // ------------------------------------------------------------------------
  // Start / Respawn
  // ------------------------------------------------------------------------

  reset(d, speed = 0, lane = 0) {
    this._reattachSkis();
    if (this._looseBoard) {
      this.rig.pivot.add(this.rig.board);
      this._looseBoard = null;
    }
    this._getUp = null;          // Aufstehen (recover) setzt das danach selbst
    this._getUpSkis = null;
    // Auf der Pistenmitte (oder einer Lane daneben), Blick entlang der Piste
    const x = this.park.centerX(d) + lane;
    this.pos.set(x, 0, -d);
    this.pos.y = this.groundAt(x, -d, 50, this.normal);
    this.heading = Math.atan2(-this.park.centerX(d + 1) + this.park.centerX(d), 1);
    this.switch = false;
    this.state = 'ground';
    this._airBrakeK = 1;
    this._noRail = null;
    this.vel.set(-Math.sin(this.heading) * speed, 0, -Math.cos(this.heading) * speed);
    this.charge = 0;
    this.jumpHeld = false;
    this.butter = null;
    this.sinceGround = 0;
    this.popped = false;
    this.airTime = 0;
    this._popExt = 0;
    this._popSpread = 0;
    this._popSkiLead = 0;
    this.spin = 0;
    this._spinGoal = null;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this.grab = null;
    this._primaryContact = { def: null, weight: 0, solution: null };
    this._secondaryContact = { def: null, weight: 0, solution: null };
    this.kickerJump = false;
    this.kickerApproach = 0;
    this.grab2 = null;
    this.grabTime = 0;
    this.airGrabs = {};
    this.flipTrick = null;
    this._boxHop = null;
    this.rig.deckReversed = false;
    this._flipSlots = [];
    this._queuedFlip = null;
    this.lean = 0;
    this.edge = 0;           // Aufkanten (für Optik und Spuren)
    this.skid = 0;           // wie stark gerade gerutscht wird (0..1)
    this.visYaw = 0;
    this.visPitch = 0;
    this._visYawVel = 0;
    this._landingTurn = false;
    this._visPitchVel = 0;
    this._pitchLift = 0;
    this._skiLift = 0;
    this._tuckPose = 0;
    this._rideLoad = 0;
    this._abs = 0;
    this._absV = 0;
    this._landWob = 0;
    this.landSquash = 0;
    this.braking = 0;
    this._landSkid = 0;
    this._landAge = 9;
    this._steerS = 0;
    this.poling = false;
    this.poleT = 0;
    this.rig.skatePush = null;
    this.rig.skatePushBlend = 0;
    this.rig.pushBoardY = null;
    this.crashT = 0;
    this.finished = false;
    this.maxD = d;
    this._smoothUp.copy(this.normal);
    this._crashSpin = new THREE.Vector3();
    this._crashRot = new THREE.Quaternion();
    this._crashLie = new THREE.Quaternion();
    this._crashOver = false;
    this._crashSeed = 0;
    this.rail = null;
    this.railS = 0;
    this.railSpeed = 0;
    this.railTime = 0;
    this.railOrient = 0;     // 0 = 50-50 (Ski längs), ±PI/2 = Boardslide (quer)
    this.railTarget = 0;     // Ziel-Drehung auf der Rail (90°-Schritte)
    this.railInfo = null;    // was auf der aktuellen Rail passiert (für die Wertung)
    this.railPress = 0;      // -1 Tail-Press … 1 Nose-Press
    this._railCooldown = 0;
  }

  /** Nach einem Sturz wieder aufstehen und dort weiterfahren, wo man liegt
   *  (Wunsch des Besitzers: kein Zurücksetzen ans letzte Feature) */
  recover() {
    // Wunsch des Besitzers: kein Abblenden – im selben Bild Ski wieder an,
    // aufstehen und weiterfahren. Rest-Tempo bleibt, mindestens GETUP_SPEED.
    const d = this.d;
    const lane = this.pos.x - this.park.centerX(d);
    const furthest = this.maxD;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const from = { q: this.rig.pivot.quaternion.clone(), p: this.rig.pivot.position.clone(), rootY: this.rig.root.position.y, dy: null, t: 0 };
    // Ski liegen noch im Schnee: von dort an die Füsse gleiten lassen
    const skis = (this._skiFree || []).map((k) => ({ obj: k.obj, wm: k.obj.matrixWorld.clone(), t: 0 }));
    this.reset(d, Math.max(sp, GETUP_SPEED), lane);
    this.maxD = furthest;
    this._getUp = from;
    this._getUpSkis = skis;
    this.events.push({ type: 'getup' });
  }

  /** Respawn am letzten Feature, das man erreicht hat */
  respawn(manual = false) {
    const furthest = this.maxD;
    // nur Features der eigenen Line (seitlich in der Nähe), sonst landet man
    // nach einem Sturz in der Rail-Line plötzlich bei den Kickern
    const here = this.pos.x - this.park.centerX(-this.pos.z);
    const cps = checkpoints();
    let cp = cps[0];
    let any = cps[0];
    for (const c of cps) {
      if (c.reached > furthest) continue;
      any = c;
      if (c.x === undefined || Math.abs(c.x - here) < 8) cp = c;
    }
    // eigene Line liegt weit zurück (z. B. zwischen den Lines gefahren): beim
    // letzten Feature überhaupt, aber dort, wo man gefahren ist
    if (cp.d < any.d - 100) cp = { ...any, x: undefined };
    // in der Spur des Features (sonst dort, wo man gefahren ist)
    const lane = cp.x !== undefined ? cp.x : THREE.MathUtils.clamp(here, -LINE.half + 3, LINE.half - 3);
    this.reset(cp.d, cp.speed, lane);
    this.maxD = furthest;
    this.events.push({ type: 'respawn', manual });
  }

  // ------------------------------------------------------------------------
  // Boden abfragen: Gelände + Features
  // ------------------------------------------------------------------------

  /**
   * Seitenwände von Erhöhungen und Kicker-Hügeln sind steil (gekantet). Wer
   * seitlich hineinfährt, wurde bisher auf die Oberkante gesetzt (sah aus wie
   * hochteleportiert). Jetzt: ist das Gelände hier sehr steil und man käme
   * merklich höher, bleibt man davor und prallt seitlich ab.
   * px/pz/py = Lage vor dem Schritt. Rampen, Landungen und Kicker sind viel
   * flacher als die Wände und bleiben unverändert.
   */
  _hitWall(px, pz, h, py) {
    if (h - py < 0.005) return false;
    const park = this.park;
    const x = this.pos.x;
    const d = -this.pos.z;
    const e = 0.2;
    const gx = (park.heightAt(x + e, d) - park.heightAt(x - e, d)) / (2 * e);
    const gz = -(park.heightAt(x, d + e) - park.heightAt(x, d - e)) / (2 * e);   // Steigung in Welt-z
    const g = Math.hypot(gx, gz);
    if (g < 1.6) return false;   // steiler als ~58°: Wand
    const nx = gx / g;
    const nz = gz / g;           // zeigt bergauf, in die Wand hinein
    // nur Wände seitlich zur Piste (Seiten von Erhöhungen/Hügeln) – steile
    // Flächen in Fahrtrichtung sind Rampen und Kanten (Spine, Kicker): nie blocken
    const cs = park.centerSlope(d);
    const ax = cs / Math.hypot(cs, 1), az = -1 / Math.hypot(cs, 1);   // Pistenrichtung (bergab)
    if (Math.abs(nx * ax + nz * az) > 0.7) return false;
    const into = this.vel.x * nx + this.vel.z * nz;
    if (into <= 0) return false; // bewegt sich nicht in die Wand
    // zurück vor die Wand, Tempo in die Wand weg (leichter Abpraller)
    this.pos.x = px;
    this.pos.z = pz;
    this.vel.x -= nx * into * 1.2;
    this.vel.z -= nz * into * 1.2;
    return true;
  }

  groundAt(x, z, fromY, outNormal, support) {
    const d = -z;
    const park = this.park;
    let h = park.heightAt(x, d);
    if (support) support.box = null;

    const e = 0.35;
    const hx = (park.heightAt(x + e, d) - park.heightAt(x - e, d)) / (2 * e);
    const hd = (park.heightAt(x, d + e) - park.heightAt(x, d - e)) / (2 * e);
    outNormal.set(-hx, 1, hd).normalize();

    // Features per Raycast von knapp über dem Fahrer nach unten
    const top = fromY + 1.2;
    if (top > h) {
      this._ray.set(this._tmp.set(x, top, z), DOWN);
      this._ray.far = top - h + 0.05;
      const hits = this._ray.intersectObjects(park.colliders, false, this._hits || (this._hits = []));
      const hit = hits[0];
      hits.length = 0;
      if (hit && hit.point.y > h && hit.face) {
        h = hit.point.y;
        if (support) support.box = hit.object.userData.skateBoxSurface;
        const pn = hit.object.geometry.attributes.pn;
        if (pn) {
          // weiche Normale (Kicker-Radius rund statt Dreieck für Dreieck)
          const f = hit.face;
          const lp = hit.object.worldToLocal(_gp.copy(hit.point));
          const g = hit.object.geometry.attributes.position;
          THREE.Triangle.getInterpolation(lp, _ga.fromBufferAttribute(g, f.a), _gb.fromBufferAttribute(g, f.b), _gc.fromBufferAttribute(g, f.c),
            _na.fromBufferAttribute(pn, f.a), _nb.fromBufferAttribute(pn, f.b), _nc.fromBufferAttribute(pn, f.c), outNormal);
          outNormal.transformDirection(hit.object.matrixWorld);
          if (outNormal.dot(f.normal) < 0.7) outNormal.copy(f.normal);   // Sicherheitsnetz
        } else outNormal.copy(hit.face.normal);
        if (outNormal.y < 0.2) outNormal.copy(UP);
      }
    }
    return h;
  }

  // ------------------------------------------------------------------------
  // Update pro Frame
  // ------------------------------------------------------------------------

  update(dt, c) {
    if (this.state === 'lift') return; // im Sessellift: keine Physik (Game steuert)
    if (c.respawn && this.state !== 'crash') this.respawn(true);

    this._railCooldown = Math.max(0, this._railCooldown - dt);
    this._landAge += dt;
    this.kickerApproach = 0;
    if (SKATE) this._queueSkateFlip(dt, c);
    if (!LINE.skate && (this.state === 'ground' || this.state === 'air')) this._tryLockRail();

    if (this.state === 'ground') this._updateGround(dt, c);
    else if (this.state === 'air') this._updateAir(dt, c);
    else if (this.state === 'rail') this._updateRail(dt, c);
    else this._updateCrash(dt);

    this.maxD = Math.max(this.maxD, this.d);
    if (!this.finished && this.d > LINE.finish + 3) {
      this.finished = true;
      this.events.push({ type: 'finish' });
    }

    this.jumpHeld = c.jump;
    this._prevSteer = c.steer;
    this._prevPitch = c.pitch;
  }

  /**
   * Figur, Pose und Grab-IK – einmal pro Bild (nach allen Physik-Schritten),
   * nicht pro Physik-Schritt: man sieht ohnehin nur ein Bild.
   */
  updateVisual(dt, c) {
    if (this.state === 'lift') return;
    this._updateVisual(dt, c);
  }

  /** In den Sessellift einsteigen (Physik aus, Spiel setzt die Position) */
  enterLift() {
    this.state = 'lift';
    this.vel.set(0, 0, 0);
    this.charge = 0;
    this.grab = null;
    this.rail = null;
    this.railInfo = null;
  }

  /**
   * Sitzend im Sessel darstellen. seat = Mitte der Sitzfläche, yaw = Blick
   * des Sessels (bergauf). Oberschenkel waagerecht, Unterschenkel hängen.
   */
  seatAt(seat, yaw, t = 0) {
    const rig = this.rig;
    const SEAT_HIPS = 0.62; // Hüftgelenk über dem Boden der Figur im Sitzen
    rig.root.position.set(seat.x, seat.y + 0.1 - SEAT_HIPS, seat.z);
    rig.pivot.position.set(0, PIVOT_Y, 0);
    // Figur schaut nach -Z → um 180° drehen, damit sie in Fahrtrichtung schaut
    rig.pivot.quaternion.setFromAxisAngle(UP, yaw + Math.PI);
    const pose = {
      ...basePose(), crouch: 0, lean: 0.08 + Math.sin(t * 0.9) * 0.03, twist: Math.sin(t * 0.4) * 0.12,
      lsx: 0.75, lsz: -0.2, lel: 1.05, rsx: 0.75, rsz: 0.2, rel: 1.05, poleOff: 0.9,
    };
    applyPose(rig, pose);
    for (const k of ['L', 'R']) {
      rig.legs[k].hip.rotation.x = 1.5;
      rig.legs[k].knee.rotation.x = -1.42 + Math.sin(t * 1.3 + (k === 'L' ? 0 : 1.5)) * 0.08; // Beine baumeln
      rig.legs[k].ankle.rotation.x = 0;
      rig.legs[k].ski.rotation.set(0, 0, 0);
    }
    rig.hips.position.y = SEAT_HIPS;
    rig.head.rotation.y = Math.sin(t * 0.5) * 0.35; // schaut sich um
    syncRig(rig);
  }

  /**
   * Am Schlepplift: steht auf den Ski, der Bügel liegt hinter dem Po, eine
   * Hand hält die Stange. feet = Punkt auf dem Schnee, n = Hangnormale.
   */
  tbarAt(feet, n, yaw, t = 0, stem = null) {
    const rig = this.rig;
    rig.root.position.copy(feet);
    rig.pivot.position.set(0, PIVOT_Y, 0);
    const q = rig.pivot.quaternion;
    q.setFromUnitVectors(UP, this._smoothUp.lerp(n, 0.1).normalize());
    q.multiply(this._q2.setFromAxisAngle(UP, yaw + Math.PI));
    q.multiply(this._q2.setFromAxisAngle(AXIS_X, 0.1)); // gegen den Bügel zurückgelehnt
    const pose = {
      ...basePose(), crouch: 0.3 + Math.sin(t * 2.1) * 0.02, lean: 0.02, twist: Math.sin(t * 0.4) * 0.06,
      lsx: 0.3, lsz: -0.3, lel: 0.35, rsx: 0.3, rsz: 0.3, rel: 0.35, skiSplay: 0, poleOff: 0.45,
    };
    applyPose(rig, pose);
    rig.head.rotation.y = Math.sin(t * 0.5) * 0.3;
    if (stem) {
      // die Hand auf der Seite der Stange greift sie (kleine IK: Schulter + Ellbogen)
      rig.root.updateMatrixWorld(true);
      const dL = this._tmp.setFromMatrixPosition(rig.arms.L.shoulder.matrixWorld).distanceToSquared(stem);
      const dR = this._tmp.setFromMatrixPosition(rig.arms.R.shoulder.matrixWorld).distanceToSquared(stem);
      const arm = dL < dR ? rig.arms.L : rig.arms.R;
      solveArm(arm, stem, this._tbarSol || (this._tbarSol = {}), dL < dR ? 'L' : 'R');
      arm.pole.rotation.x = -0.6 - arm.shoulder.rotation.x * 0.5 + 0.45;
    }
    syncRig(rig);
  }

  /** Kicker, auf dessen Rampe man gerade fährt (für das Tempolimit an Schanzen) */
  _kickerRamp() {
    const d = this.d;
    for (const f of LINE.features) {
      // Schanzen mit Tempolimit: über den ganzen Anlauf, sonst nur auf der Rampe
      const from = f.maxSpeed ? f.lip - 240 : f.lip - f.length - 2;
      if (f.type === 'kicker' && d > from && d < f.lip) return f;
    }
    return null;
  }

  /**
   * Nächster Kicker im Anlauf (bis ~45 m vor der Kante), sonst null.
   * Rails mit eigenem Absprung (Kicker to Rail) zählen auch: dort bringt der
   * Speed-Check auf ein Tempo, mit dem man sauber auf der Rail landet.
   */
  /**
   * Nächstes Feature in der eigenen Spur (seitlich passend), für den
   * Speed-Check: Kicker mit ihrem Ideal-Tempo, Rails/Boxen/Tubes mit einem
   * ruhigen Jib-Tempo. Mit mehreren Lines nebeneinander zählt nur die eigene.
   */
  _nextKicker() {
    const d = this.d;
    const u = this.pos.x - this.park.centerX(d);
    let best = null;
    let bestStart = Infinity;
    for (const f of LINE.features) {
      const half = (f.type === 'kicker' ? f.width / 2 : 1.5) + 3;
      if (Math.abs(u - (f.x || 0)) > half) continue;
      let start;
      let ref;
      if (f.type === 'kicker') {
        start = f.lip - 1.5;              // bis kurz vor die Kante (auch auf der Anfahrtsrampe)
        ref = f;
      } else if (f.launch) {
        start = f.start - f.launch.gap - f.launch.len * 1.4;   // Absprung ist flacher und länger (park.js stepShape)
        ref = f._speedRef || (f._speedRef = { speed: 11.5 + f.launch.h * 0.6 });
      } else if (f.type === 'rail' || f.type === 'box' || f.type === 'tube') {
        start = f.start - 4;
        ref = f._speedRef || (f._speedRef = { speed: f.type === 'box' ? 12 : 11.5, jib: true });
      } else continue;
      if (d > start - 60 && d < start - 1 && start < bestStart) {
        best = ref;
        bestStart = start;
      }
    }
    return best;
  }

  _directions(n) {
    const fwd = this._fwd.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    fwd.addScaledVector(n, -fwd.dot(n)).normalize();
    this._right.crossVectors(fwd, n).normalize();
    return fwd;
  }

  _updateGround(dt, c) {
    const T = TUNING;
    const g = T.gravity;
    const n = this.normal;
    const speed = this.vel.length();

    // --- Lenken: Ski drehen. Schnell = Radius der Taillierung, langsam = auf der Stelle
    // Weich ein- und auslenken (Tastatur ist sonst nur 0 oder 1): die Kurve
    // baut sich in ~0.1 s auf und klingt genauso weich wieder ab
    const sIn = Math.abs(c.steer) > Math.abs(this._steerS || 0) || Math.sign(c.steer) !== Math.sign(this._steerS || 0);
    const recovery = 1 - THREE.MathUtils.smoothstep(this._landAge, 0.04, 0.24);
    const steerResponse = this._landSkid > 0 ? 9 : lerp(9, 13, recovery);
    this._steerS = damp(this._steerS || 0, c.steer, sIn ? steerResponse : 10, dt);
    if (c.steer === 0 && Math.abs(this._steerS) < 0.003) this._steerS = 0;
    // Butter (Shift/LB): Ski drehen auf Spitze oder Ende über den Schnee,
    // Fahrtrichtung bleibt – dafür kein Carven (A/D dreht den Butter)
    if (LINE.skate) this._updateSkateManual(dt, c, speed);
    else this._updateButter(dt, c, speed);
    const steer = this.butter ? 0 : this._steerS;
    const carveRate = speed / (LINE.skate ? T.skateTurnRadius : T.carveRadius);
    const pivot = (LINE.skate ? 0.6 : T.pivotRate) * Math.max(0, 1 - speed / 7);
    const edgeGrip = LINE.skate ? T.skateGrip : T.edgeGrip;
    // schnell: nur so eng drehen, wie die Kante halten kann (sonst rutscht
    // man quer und verliert Tempo) – weite, saubere Carving-Bögen
    const gripTurn = (edgeGrip * 1.15) / Math.max(speed, 1);
    const turnRate = Math.min(Math.max(carveRate, pivot) + 0.25, Math.max(gripTurn, pivot + 0.25));
    const heading0 = this.heading;
    this.heading -= steer * turnRate * dt;
    if (!LINE.skate) this._pisteAssist(dt, c);
    // Drehrate der Ski (für den Körper: Schultern hängen nach, Kopf schaut voraus)
    this._yawRate = damp(this._yawRate || 0, wrapAngle(this.heading - heading0) / dt, 10, dt);
    const fwd = this._directions(n);
    const speed0 = speed;
    const right = this._right;

    // --- Hangabtrieb (nur der Anteil parallel zum Hang)
    this.vel.addScaledVector(UP, -g * dt);
    this.vel.addScaledVector(n, -this.vel.dot(n));

    let vf = this.vel.dot(fwd);
    let vl = this.vel.dot(right);

    // --- Kante: lenkt die Bewegung in die Richtung der Ski um (Tempo bleibt,
    // nur ein kleiner Carving-Verlust). Was die Kante nicht halten kann, rutscht.
    const gripMax = edgeGrip * (0.6 + 0.4 * n.y);
    const hs = Math.hypot(vf, vl);
    if (vf > 0.2 && hs > 0.3) {
      const phi = Math.atan2(vl, vf);                    // Winkel Bewegung ↔ Ski
      const turn = Math.sign(phi) * Math.min(Math.abs(phi), (gripMax * dt) / hs);
      const keep = hs * (1 - T.carveLoss * Math.abs(turn));
      const phi2 = phi - turn;
      vf = keep * Math.cos(phi2);
      vl = keep * Math.sin(phi2);
    } else {
      // langsam oder rückwärts: Querbewegung einfach abbauen
      const lat = Math.min(Math.abs(vl) / dt, gripMax);
      vl -= Math.sign(vl) * lat * dt;
    }
    // Rutschen kostet Tempo (Reibung quer, wirkt auf die Gesamtgeschwindigkeit)
    this.skid = damp(this.skid, Math.min(1, Math.abs(vl) / 3), 10, dt);
    if (this._landSkid > 0) {
      // nach schiefer Landung: Spray und Rutschgeräusch, bis die Ski gerade sind
      this._landSkid -= dt;
      this.skid = Math.max(this.skid, Math.min(1, this._landSkid * 2.5));
    }
    const slip = THREE.MathUtils.smoothstep(Math.abs(vl), 0.3, 2.5);
    if (slip > 0) {
      const loss = T.skidFriction * g * n.y * dt * slip;
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), loss * 0.65);
      vl -= Math.sign(vl) * Math.min(Math.abs(vl), loss);
    }

    const pitchG = this.butter ? 0 : c.pitch;
    const wantsGo = pitchG > 0.3 && !c.jump;
    if (LINE.skate) vf += this._skatePush(dt, c, wantsGo, vf);
    else if (this.switch) {
      this.poling = false;
      this.poleT = 0;
      if (wantsGo && vf < T.pushMaxSpeed) vf += T.poleThrust * 0.35 * dt;
    } else {
      if (wantsGo && vf < T.pushMaxSpeed) this.poling = true;
      if (this.poling) {
        this.poleT += dt * T.poleRate;
        if (this.poleT >= 1) {
          this.poleT -= 1;
          if (!(wantsGo && vf < T.pushMaxSpeed)) {
            this.poling = false;
            this.poleT = 0;
          }
        }
        if (this.poling && vf < T.pushMaxSpeed) {
          const push = THREE.MathUtils.smoothstep(this.poleT, 0.36, 0.44)
            * (1 - THREE.MathUtils.smoothstep(this.poleT, 0.71, 0.79));
          vf += T.poleThrust * push * dt;
        }
      }
    }
    const tuck = !LINE.skate && wantsGo && !this.poling;

    if (this.butter) {
      // Butter bremst: etwas über das belastete Ende, quer stehend deutlich mehr
      const B = this.butter;
      const side = Math.abs(Math.sin(B.yaw));
      const drag = LINE.skate ? 0.22 * B.press + 3.8 * side : T.butterDrag * B.press + T.butterSide * side;
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), drag * dt);
      this.skid = Math.max(this.skid, side * 0.75 * B.press);   // Schneespray und Rutschgeräusch
    }
    // --- Widerstände: Schneereibung + Luft (immer gegen die Bewegung)
    // dragK je Map (z. B. Sunset Hills: richtig schnell, Wunsch des Besitzers)
    const k = (tuck ? T.tuckDrag : T.drag) * (LINE.dragK ?? 1);
    // langsam: etwas weniger Reibung (zügiger anfahren), ab ~12 m/s wie gehabt –
    // Endtempo und Kicker-Anfahrt bleiben gleich
    const fric = LINE.skate ? T.rollFriction : T.snowFriction * (0.8 + 0.2 * Math.min(1, speed / 12));
    const resist = (fric * g * n.y + k * speed * speed) * dt;
    if (Math.abs(vf) > 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), resist);

    // --- Bremsen: Ski quer stellen
    const brakePressure = THREE.MathUtils.smoothstep(-pitchG, 0.3, 1);
    this.braking = damp(this.braking, brakePressure, brakePressure > this.braking ? 10 : 16, dt);
    if (this.braking > 0.001) {
      const b = T.brakeDecel * this.braking * n.y * dt;
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), b);
    }

    // --- Speed-Check vor Kickern/Rails: nur noch leicht (Wunsch des Besitzers);
    // wer trotzdem zu schnell ist, landet dank der Luftbremse in der Landung
    if (vf > 0) {
      const f = this._nextKicker();
      const ramp = this._kickerRamp();
      // Der Speed-Check endet vor der Lippe. Bis zum Absprung bleibt die
      // Kamera offen, wenn die Rampe in der eigenen Spur liegt.
      const kicker = f?.type === 'kicker' ? f : ramp;
      if (kicker && Math.abs(this.pos.x - this.park.centerX(this.d) - (kicker.x || 0)) <= (kicker.width || 8) * 0.5) {
        const secondsToLip = (kicker.lip - this.d) / vf;
        this.kickerApproach = 1 - THREE.MathUtils.smoothstep(secondsToLip, 0.15, 0.85);
      }
      if (f && !LINE.skate) {
        const ideal = f.speed * (tuck ? T.tuckOverspeed : 1.04);
        const over = vf - ideal;
        if (over > 0) vf -= Math.min(over, T.speedCheck * Math.min(2, 1 + over / 3) * dt);
      }
      // Big-Air-Schanze: Höchsttempo (sonst reicht die Landung nicht)
      const g = ramp || f;
      if (!LINE.skate && g && g.maxSpeed && vf > g.maxSpeed) vf -= Math.min(vf - g.maxSpeed, 6 * dt);
    }

    // --- Rückwärts rutschen = jetzt Switch fahren
    if (vf < -0.4) {
      this.heading += Math.PI;
      this.switch = !this.switch;
      vf = -vf;
      vl = -vl;
      this._directions(n);
    }

    this.vel.copy(this._fwd).multiplyScalar(vf).addScaledVector(this._right, vl);

    // Kurvenlage (Optik): echte Querbeschleunigung v·ω
    const latAcc = vf * steer * turnRate;
    // Kurvenlage als gedämpfte Feder (Körpergewicht): baut sich mit kurzer
    // Verzögerung auf, schwingt beim Kurvenwechsel ganz leicht über
    const leanGoal = THREE.MathUtils.clamp(-latAcc / g, -0.7, 0.7);
    // kurz nach der Landung weicher (kein Einhaken in die Kurve)
    const LW = lerp(5, 11, THREE.MathUtils.smoothstep(this._landAge, 0, 0.5));
    this._leanVel = (this._leanVel || 0) + ((leanGoal - this.lean) * LW * LW - 2 * 0.9 * LW * (this._leanVel || 0)) * dt;
    this.lean += this._leanVel * dt;
    this.edge = damp(this.edge, -this.lean * 0.6, 10, dt);

    // --- Absprung aufladen
    if (c.jump) this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    // Eindrehen (nur Darstellung): wie stark mit Richtung geladen wird
    this._wind = damp(this._wind || 0, c.jump && Math.abs(c.steer) > 0.3 ? Math.sign(c.steer) : 0, 7, dt);
    const released = !c.jump && (this.jumpHeld || (LINE.skate && c.jumpTap));

    // --- Bewegen
    const wx = this.pos.x, wz = this.pos.z, wy = this.pos.y;
    this.pos.addScaledVector(this.vel, dt);
    this._keepInBounds(dt);
    if (this.state !== 'ground') return;

    // --- Bodenkontakt
    const support = LINE.skate ? (this._groundSupport ??= {}) : undefined;
    let h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, support);
    // Seitenwand einer Erhöhung/eines Hügels: abprallen statt hochteleportieren
    if (this._hitWall(wx, wz, h, wy)) h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, support);
    // Felskante (Freeride): der Boden fällt steiler als ~60° in Fahrtrichtung weg →
    // abheben. Sonst klebt man an der Kante, rutscht die Wand hinunter und verliert
    // das Vorwärtstempo (Ruck in der Luft, Wunsch des Besitzers)
    if (this._n.y < 0.5 && this._n.x * this.vel.x + this._n.z * this.vel.z > 0) {
      if (released) this._pop(this.normal);
      this._takeoff(this.popped && released);
      return;
    }
    if (this.pos.y > h + (LINE.skate ? 0.04 : 0.1)) {
      // Kante: Boden fällt weg → Luft
      if (released) this._pop(this.normal);
      this._takeoff(this.popped && released);
      return;
    }
    this.pos.y = h;
    // Belastung: was beim Umlenken auf die neue Bodenebene in den Schnee
    // gedrückt wird (Mulden, Kicker-Radius = mehr; Kuppen = Entlastung).
    // Der Körper federt damit ein und aus.
    const vn = this.vel.dot(this._n);
    this._load = damp(this._load || 0, THREE.MathUtils.clamp(-vn / dt, -12, 40), 16, dt);
    this._aLong = damp(this._aLong || 0, (this.vel.length() - speed0) / dt, 5, dt);
    // Auf die neue Bodenebene umlenken (Übergänge wie Kicker-Radius)
    const sp = this.vel.length();
    this.vel.addScaledVector(this._n, -this.vel.dot(this._n));
    if (this.vel.lengthSq() > 1e-6) this.vel.setLength(sp);
    this.normal.copy(this._n);
    this.sinceGround = 0;

    if (released) {
      // Auf der Piste bekommt der Pop etwas mehr Höhe als auf einer Rampe.
      const onKicker = !!this._kickerRamp();
      this._pop(this.normal);
      if (!LINE.skate && !onKicker) this.vel.addScaledVector(this.normal, T.groundPopExtra * (this._lastPopCharge || 0));
      this._takeoff(true);
      this._boxHop = support?.box ?? null;
    }
  }

  _skatePush(dt, c, wantsGo, speed) {
    const T = TUNING;
    if (this.butter || c.jump || c.jumpTap || c.pitch < -0.3) {
      this.poling = false;
      this.poleT = 0;
      return 0;
    }
    const canPush = wantsGo && speed < T.skatePushMax;
    if (!this.poling && !canPush) return 0;
    this.poling = true;
    const cadence = lerp(1.48, 1.18, THREE.MathUtils.smoothstep(speed, 1, T.skatePushMax));
    this.poleT += cadence * dt;
    if (this.poleT >= 1) {
      this.poleT %= 1;
      this.poling = canPush;
    }
    const contact = THREE.MathUtils.smoothstep(this.poleT, 0.28, 0.37)
      * (1 - THREE.MathUtils.smoothstep(this.poleT, 0.63, 0.73));
    const traction = 1 - 0.65 * THREE.MathUtils.smoothstep(speed, 1, T.skatePushMax);
    return contact * traction * T.skatePush * dt;
  }

  /**
   * Butter: Shift/LB halten, W = auf die Spitze, S = aufs Ende, A/D dreht die
   * Ski auf dem Schnee um das belastete Ende. Loslassen: weich in die nächste
   * saubere Stellung (vorwärts oder switch) – dann zählt es als Trick.
   */
  _updateButter(dt, c, speed) {
    const T = TUNING;
    const want = c.slide && speed > T.butterMin && this.state === 'ground';
    if (want && !this.butter) {
      this.butter = { yaw: 0, vel: 0, time: 0, end: c.pitch < -0.3 ? -1 : 1, press: 0, max: 0 };
    }
    const B = this.butter;
    if (!B) return;
    B.time += dt;
    if (c.pitch > 0.3) B.end = 1; else if (c.pitch < -0.3) B.end = -1;
    // Gewicht auf Spitze/Ende verlagern (baut sich auf, löst sich beim Loslassen)
    B.press = approach(B.press, want ? 1 : 0, (want ? 5 : 4) * dt);
    if (want) {
      // A/D: Drehung kommt mit Gefühl in Gang (nur mit Druck), ohne A/D läuft sie aus
      const steer = c.steer || 0;
      if (steer) B.vel = approach(B.vel, -steer * T.butterSpin, T.butterAccel * (0.3 + 0.7 * B.press) * dt);
      else B.vel = approach(B.vel, 0, T.butterFade * dt);
    } else {
      // losgelassen: weich in die nächste saubere Stellung (in Drehrichtung)
      // federn – gedämpfte Feder statt Einrasten
      if (B.goal == null) {
        const k = B.yaw / Math.PI;
        const dir = Math.sign(B.vel);
        B.goal = (Math.abs(B.vel) > 1.2 ? (dir > 0 ? Math.ceil(k - 0.2) : Math.floor(k + 0.2)) : Math.round(k)) * Math.PI;
      }
      const w = 8;
      B.vel += (-(B.yaw - B.goal) * w * w - 2 * 0.9 * w * B.vel) * dt;
      if (Math.abs(B.goal - B.yaw) < 0.03 && Math.abs(B.vel) < 0.5 && B.press < 0.05) {
        const turns = Math.round(B.goal / Math.PI);
        if (turns % 2 !== 0) this.switch = !this.switch;   // 180, 540 … → jetzt switch
        const deg = Math.abs(turns) * 180;
        if (deg > 0 || B.time > 0.6) this.events.push({ type: 'butter', deg, end: B.end, time: B.time, switch: this.switch });
        this.visYaw = wrapAngle(this.visYaw + (B.yaw - B.goal));
        this.butter = null;
        return;
      }
    }
    if (want) B.goal = null;
    // Gedreht wird um das belastete Ende (Spitze/Ende liegt auf dem Schnee):
    // dabei wandert die Körpermitte – das bewegt die echte Position mit
    // (nur sichtbar verschoben gäbe es beim Ende des Butters einen Sprung)
    const before = this._butterOffset(B, B.yaw);
    B.yaw += B.vel * dt;
    const after = this._butterOffset(B, B.yaw);
    this.pos.x += after.x - before.x;
    this.pos.z += after.z - before.z;
    B.max = Math.max(B.max, Math.abs(B.yaw));
  }

  _updateSkateManual(dt, c, speed) {
    const end = c.slide && !c.jump && speed > TUNING.butterMin && Math.abs(c.pitch) > 0.3 ? Math.sign(c.pitch) : 0;
    if (end && !this.butter) {
      this.butter = { end, press: 0, time: 0, yaw: 0, vel: 0, pivot: 0, pivotTime: 0, steerLatched: false };
    }
    const B = this.butter;
    if (!B) return;
    if (!B.pivot && end && end !== B.end && B.press === 0) {
      B.end = end;
      B.time = 0;
    }
    B.time += dt;
    const loaded = end === B.end || B.pivot !== 0;
    B.press = approach(B.press, loaded ? 1 : 0, dt * (loaded ? 7 : 8));
    if (Math.abs(c.steer) < 0.3) B.steerLatched = false;
    if (end === B.end && !B.pivot && !B.steerLatched && B.press > 0.5 && Math.abs(c.steer) >= 0.5) {
      B.pivot = -Math.sign(c.steer);
      B.pivotTime = 0;
      B.steerLatched = true;
    }
    if (B.pivot) {
      const before = this._butterOffset(B, B.yaw);
      B.pivotTime = Math.min(1, B.pivotTime + dt / 0.38);
      const previousYaw = B.yaw;
      B.yaw = B.pivot * Math.PI * ease(B.pivotTime);
      B.vel = (B.yaw - previousYaw) / dt;
      const after = this._butterOffset(B, B.yaw);
      this.pos.x += after.x - before.x;
      this.pos.z += after.z - before.z;
      if (B.pivotTime === 1) {
        this.switch = !this.switch;
        B.pivot = B.yaw = B.vel = 0;
      }
    } else if (!end && B.press === 0) this.butter = null;
  }

  /** Versatz der Körpermitte bei Drehung um das belastete Ende (Butter) */
  _butterOffset(B, yaw) {
    const y0 = this.heading + (this.switch ? Math.PI : 0);
    const r = LINE.skate ? -this._manualAxleZ(B.end) : 0.62 * B.end;
    const ex = -Math.sin(y0) * r;
    const ez = -Math.cos(y0) * r;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    return { x: ex - (ex * c + ez * sn), z: ez - (-ex * sn + ez * c) };
  }

  _manualAxleZ(end) {
    const direction = this.rig.deckReversed ? -1 : 1;
    return direction * skateContactZ(this.rig.board, direction * end);
  }

  _pop(n) {
    // Beim Abdruck führt das entlastete Bein der Kurve, geradeaus die Grundstellung.
    const steer = this._steerS || 0;
    // Ski gehen beim Pop nur mit A/D auseinander, und dann nur leicht (Wunsch des Besitzers)
    this._popSpread = Math.abs(steer) > 0.3 ? 0.4 : 0;
    this._popSkiLead = Math.abs(steer) > 0.15 ? -Math.sign(steer) : this.switch ? -1 : 1;
    this._popPend = true;  // Pop am Boden, noch nicht abgehoben (Eindrehen halten)
    const T = TUNING;
    const strength = LINE.skate ? T.skatePop + T.skatePopCharge * this.charge : T.popBase + T.popCharge * this.charge;
    // Der Abdruck folgt stärker der Schneefläche. Auf flachem Boden bleibt er senkrecht.
    this._tmp.copy(n).lerp(UP, LINE.skate ? 0.8 : 0.2).normalize();
    this.vel.addScaledVector(this._tmp, strength);
    this.popped = true;
    this._lastPopCharge = this.charge;
    this.events.push({ type: 'pop', charge: this.charge });
    this._popExt = 0.4 + this.charge * 0.6; // Beine explosiv strecken (Darstellung)
    this.charge = 0;
  }

  _takeoff(popped) {
    // aus einem Butter abgesprungen: die Drehung auf dem Schnee geht in den Spin über
    const butterYaw = this.butter ? this.butter.yaw : 0;
    const butterVel = this.butter ? this.butter.vel : 0;
    this.butter = null;
    this._boxHop = null;
    this.state = 'air';
    this._landingTurn = false;
    this._steerS = 0;
    this.poling = false;
    this.poleT = 0;
    this.popped = popped;
    this.sinceGround = 0;
    this.airTime = 0;
    // Punkte (tricks.js): Höhe über Boden, Weite und Beginn der Drehung messen
    this._airMaxH = 0;
    this._takeoffX = this.pos.x; this._takeoffZ = this.pos.z;
    this._spinStartT = null;
    this.spin = 0;
    this._spinGoal = null;
    this.flip = 0;
    this.spinVel = 0;
    this.flipVel = 0;
    this._flipGoal = 0;
    this._spinStart = null;   // nur bei Rail-Ausstieg gesetzt (siehe _leaveRail)
    this._boostDir = 0;
    this._boostT = 0;
    this._spinDir = 0;
    this._lastSpinDir = 0;
    this._flipDir = 0;
    this._poseSpin = 0;
    this._poseSpinTrail = 0;
    this._poseFlip = 0;
    this._poseLandPrep = 0;
    this._airBrakeK = 1;
    // Dieselbe Rampen-Erkennung für Kamerarahmen und Luftbremse.
    const cx = this.park.centerX(this.d);
    const onKicker = (f) => f.type === 'kicker' && this.d > f.lip - f.length - 1 && this.d < f.lip + 3
      && Math.abs(this.pos.x - cx - (f.x || 0)) < (f.width || 8) / 2 + 2;
    this._kickF = LINE.features.find((f) => !f.hip && onKicker(f)) || null;
    this.kickerJump = !!this._kickF || LINE.features.some((f) => f.hip && onKicker(f));
    this._airBrakeOff = false;
    // W, das schon vor der Kante gehalten wurde (Hocke), löst keinen Frontflip aus.
    // Erst loslassen und neu drücken.
    // Nur W (Hocke) wird gesperrt; A/D halten soll immer drehen
    this._steerLock = false;
    this._pitchLock = (this._prevPitch || 0) > 0;
    this.grab = null;
    this.grab2 = null;
    this.grabTime = 0;
    this.airGrabs = {};
    this.airGrabOrder = [];   // Reihenfolge der Grabs (Grab-Wechsel: "Mute to Japan")
    this.flipTrick = null;
    this.airDouble = {};      // Sekunden mit zwei Grabs gleichzeitig (Double Grab)
    this.skid = 0;
    // Butter → Sprung: die Drehung auf dem Schnee geht weiter
    if (butterYaw) { this.spin = butterYaw; this.spinVel = butterVel * 0.8; }
    if (Math.hypot(this.vel.x, this.vel.z) > 0.5) {
      // Blickrichtung auf die Flugrichtung setzen, aber die Figur dreht sich
      // weich nach (sonst springt sie, wenn man quer in den Absprung rutscht)
      const h0 = this.heading;
      this.heading = Math.atan2(-this.vel.x, -this.vel.z);
      this.visYaw += wrapAngle(h0 - this.heading);
    }
    // Neigung beim Absprung (Kicker-Kante: Spitzen zeigen nach oben); in der
    // Luft gleicht sich der Körper weich an die Neigung der Landung an
    // (Startwert = aktuelle Körperneigung: passt auch beim Absprung von der Rail)
    (this._takeoffUp || (this._takeoffUp = new THREE.Vector3())).copy(this._smoothUp);
    (this._airUp || (this._airUp = new THREE.Vector3())).copy(this._smoothUp);
    this._airProg = 0;          // Fortschritt zur Landeneigung: geht nur vorwärts
    this._airLandN = null;      // geglättete Neigung am Landepunkt
    this._load = 0;
    // Eindreh-Winkel in die Luft mitnehmen (sonst springt der Körper beim Pop zurück)
    // (genau der gerade sichtbare Anteil – kein Sprung)
    this.visYaw += this._windVis || 0;
    this._windVis = 0;
    this._popPend = false;
    // Pop aus dem Ausholen: Arme schwingen in die Drehrichtung
    const w = this._wind || 0;
    if (LINE.skate && popped) this.spinVel += -w * 3.4;
    if (Math.abs(w) > 0.2) {
      const pv = this._poseVel || (this._poseVel = {});
      pv.lsx = (pv.lsx || 0) + w * 6; pv.rsx = (pv.rsx || 0) - w * 6;
      pv.twist = (pv.twist || 0) - w * 5;
    }
    this._wind = 0;
    this._airSeed = Math.random() * 100;
    this.events.push({ type: 'takeoff', popped, d: this.d, switch: this.switch });
  }

  /** Verbleibende Flugzeit bis zum Boden (grob, ohne Luftwiderstand) */
  _timeToLand() {
    const agl = Math.max(0, this.pos.y - this.park.heightAt(this.pos.x, -this.pos.z));
    const g = TUNING.gravity;
    const vy = this.vel.y;
    return (vy + Math.sqrt(vy * vy + 2 * g * agl)) / g;
  }

  /**
   * Drehtempo zum Ausrichten: weich auf das Ziel zu, aber mindestens so
   * schnell, dass die Stellung vor dem Aufsetzen erreicht ist.
   */
  _alignVel(off, max, ease = 5) {
    const t = Math.max(0.12, this._timeToLand() - 0.12);
    let want = off * ease;
    const need = off / t;
    if (Math.abs(need) > Math.abs(want)) want = need;
    return THREE.MathUtils.clamp(want, -max, max);
  }

  _updateAir(dt, c) {
    // Kurvenlage vom Absprung in der Luft weich auflösen (sonst kippt der Körper
    // bei der Landung auf einmal in die alte Kurvenlage – Wunsch des Besitzers)
    this.lean = damp(this.lean, 0, 2.5, dt);
    this._leanVel = 0;
    const T = TUNING;
    this.sinceGround += dt;
    this.airTime += dt;
    {
      const agl = this.pos.y - this.park.heightAt(this.pos.x, -this.pos.z);
      if (agl > (this._airMaxH || 0)) this._airMaxH = agl;
    }

    // Pop kurz nach der Kante zählt noch
    const coyote = LINE.skate ? T.skateCoyote : T.coyote;
    if ((this.jumpHeld || (LINE.skate && c.jumpTap)) && !c.jump && !this.popped && this.sinceGround < coyote) {
      this._pop(this.normal);
    }
    if (c.jump && !this.popped && this.sinceGround < coyote) {
      this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    } else if (!c.jump) {
      this.charge = Math.max(0, this.charge - dt * 4);
    }

    // Ballistik mit Luftwiderstand
    // Hang-Zeit: um den höchsten Punkt zieht die Schwerkraft etwas schwächer
    // (wirkt schwebend und kontrollierbar), schnell steigend/fallend normal
    this.vel.y -= airGravityAt(this.vel.y) * dt;
    const sp = this.vel.length();
    this.vel.multiplyScalar(1 - T.airDrag * (LINE.dragK ?? 1) * sp * dt);
    // Luftbremse (Idee des Besitzers): nur wenn man sonst über die Landung
    // hinaus fliegen würde. Kurz nach dem Absprung wird gerade so viel
    // Vorwärtstempo weich weggenommen, dass man noch in der Landung aufkommt
    // (Höhe und Flugzeit bleiben). Wäre dafür zu viel nötig (viel zu schnell),
    // bremst sie gar nicht. Beim Landen kommt das Tempo zurück; Anzeige und
    // Kamera sehen davon nichts (shownSpeed).
    if (!LINE.skate && this._kickF && !this._airBrakeOff && this.airTime <= T.airBrakeT) {
      const end = kickerLandEnd(this._kickF) - 3;
      const dL = this._predictLandD();
      if (dL > end) {
        const need = (end - this.d) / Math.max(0.1, dL - this.d);
        if (this.airTime <= dt * 1.5 && need * (this._airBrakeK || 1) < T.airBrakeMin) {
          this._airBrakeOff = true;   // so weit geht es nicht: nicht bremsen
        } else {
          const f = Math.max(need, Math.pow(T.airBrakeMin, dt / T.airBrakeT), T.airBrakeMin / (this._airBrakeK || 1));
          if (f < 1) {
            this.vel.x *= f; this.vel.z *= f;
            this._airBrakeK = (this._airBrakeK || 1) * f;
          }
        }
      }
    }

    if (LINE.skate) this._skateSpin(dt, c.steer);
    else this._updateLegacyAirRotation(dt, c);

    let grab = c.grab;
    let grab2 = c.grab2;
    if (SKATE) {
      const grabMode = c.grabMode ?? c.slide;
      this._updateSkateFlip(dt, grabMode, this.airTime <= dt ? c.grab : null);
      const canGrab = grabMode && !this.flipTrick && (this.vel.y >= 0 || this._timeToLand() > 0.065);
      grab = canGrab && grab ? 'grab-' + grab : null;
      grab2 = null;
    }
    if (grab && (SKATE || this.airTime >= 0.025)) {
      if (this.grab !== grab) this.grabTime = 0;
      this.grab = grab;
      this.grabTime += dt;
      this.airGrabs[grab] = (this.airGrabs[grab] || 0) + dt;
      if (!this.airGrabOrder.includes(grab)) this.airGrabOrder.push(grab);
      // zweite Grab-Taste dazu = Double Grab (andere Hand)
      this.grab2 = grab2 && grab2 !== grab ? grab2 : null;
      if (this.grab2) {
        this.airGrabs[this.grab2] = (this.airGrabs[this.grab2] || 0) + dt;
        if (!this.airGrabOrder.includes(this.grab2)) this.airGrabOrder.push(this.grab2);
        const pair = [this.grab, this.grab2].sort().join('+');
        this.airDouble[pair] = (this.airDouble[pair] || 0) + dt;
      }
    } else {
      this.grab = null;
      this.grab2 = null;
    }

    const ax = this.pos.x, az = this.pos.z, ay = this.pos.y;
    this.pos.addScaledVector(this.vel, dt);
    const box = this._boxHop;
    if (box && this.d >= box.start && this.d <= box.end) {
      const center = this.park.centerX(this.d) + box.x;
      const half = Math.max(0, box.width / 2 - 0.05);
      const x = THREE.MathUtils.clamp(this.pos.x, center - half, center + half);
      if (x !== this.pos.x) {
        this.pos.x = x;
        this.vel.x = 0;
      }
    } else this._boxHop = null;
    this._keepInBounds(dt);
    if (this.state !== 'air' || (LINE.skate && !this._boxHop && this._tryLockRail(dt))) return;

    // Körperneigung in der Luft: vom Absprung (Kanten-Neigung) weich zur
    // Neigung des Geländes, wo man landen wird – kein Wegklappen an der Kante,
    // kein Einschnappen bei der Landung
    if (this._takeoffUp) {
      const tl = this._timeToLand();
      const lx = this.pos.x + this.vel.x * tl;
      const ld = -(this.pos.z + this.vel.z * tl);
      // Neigung dort, wo man landen wird – am echten Boden (auch Kicker-Rampen,
      // Boxen), nicht nur am Gelände
      const nL = this._tmp2;
      this.groundAt(lx, -ld, this.pos.y, nL);
      // Freeride-Gelände (Klippen, Kanten): der vorausgesagte Landepunkt kann
      // auf einer Felswand liegen und springt beim Überfliegen einer Kante –
      // Neigung begrenzen (max. ~40°) und weich nachführen, sonst zuckt der
      // Körper in der Luft
      if (nL.y < 0.76) {
        const hl = Math.hypot(nL.x, nL.z) || 1;
        const k = Math.sqrt(1 - 0.76 * 0.76) / hl;
        nL.set(nL.x * k, 0.76, nL.z * k);
      }
      if (!this._airLandN) this._airLandN = nL.clone();
      else this._airLandN.lerp(nL, 1 - Math.exp(-6 * dt)).normalize();
      const prog = THREE.MathUtils.smoothstep(this.airTime / Math.max(0.05, this.airTime + tl), 0.08, 0.8);
      this._airProg = Math.max(this._airProg || 0, prog);   // nie zurück zur Absprung-Neigung
      this._airUp.copy(this._takeoffUp).lerp(this._airLandN, this._airProg).normalize();
    }

    let h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    // tief seitlich in eine Wand geflogen: abprallen statt oben drauf landen
    if (this.pos.y <= h && this._hitWall(ax, az, h, ay)) h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    // Landen, sobald man den Boden erreicht und sich in ihn hinein bewegt –
    // gemessen an seiner Neigung: auf einer Kicker-Rampe steigt man noch (vel.y > 0),
    // bewegt sich aber trotzdem in die Rampe hinein (sonst fliegt man durch sie)
    // über einer Felskante (Boden fällt steiler als ~60° in Flugrichtung weg):
    // nicht landen (sonst geht das Vorwärtstempo in der Wand verloren), nur
    // auf der Kante halten – im nächsten Schritt ist man darüber hinaus
    if (this.pos.y <= h && this._n.y < 0.5 && this._n.x * this.vel.x + this._n.z * this.vel.z > 0) {
      this.pos.y = h;
      return;
    }
    if (this.pos.y <= h && (this.vel.y <= 0.5 || this.vel.dot(this._n) < 0.3)) this._land(h, this._n);
  }

  _skateSpin(dt, steer) {
    const input = Math.abs(steer) > 0.28 ? steer : 0;
    const wind = 1 - THREE.MathUtils.smoothstep(this.airTime, 0.11, 0.29);
    const opposite = input !== 0 && Math.sign(input) === Math.sign(this.spinVel);
    const before = this.spinVel;
    if (opposite) this.spinVel = approach(before, 0, 18 * dt);
    else if (input) {
      const target = -input * TUNING.skateSpinMax;
      this.spinVel = approach(before, target, TUNING.skateSpinAccel * wind * dt);
    }
    // Öffnen der Arme oder Gegenlenken bremst. Der Winkel bleibt vom eigenen
    // Drehimpuls abhängig, auch wenn der Skater zwischen zwei Stances landet.
    this.spinVel *= Math.exp(-(input ? 0.7 : 3.6) * dt);
    this.spin += (before + this.spinVel) * 0.5 * dt;
    if (Math.abs(this.spinVel) > 0.5) {
      this._lastSpinDir = Math.sign(this.spinVel);
      if (this._spinStartT == null) this._spinStartT = this.airTime;
    }
  }

  _updateLegacyAirRotation(dt, c) {
    const T = TUNING;
    // Beim Loslassen klingt der Spin am erreichten Winkel ab.
    // W aus der Hocke vor der Kante zählt erst nach Loslassen.
    if (this._steerLock && c.steer === 0) this._steerLock = false;
    if (this._pitchLock && c.pitch === 0) this._pitchLock = false;
    // In der Luft wie die Tastatur: Stick/Touch zählt als gedrückte Taste
    // (seitlich ab 1/3 Ausschlag, Flip erst ab halbem Ausschlag nach oben/unten,
    // damit ein leicht schräger Daumen keinen ungewollten Flip auslöst)
    const digital = (v, th) => (Math.abs(v) >= th ? Math.sign(v) : 0);
    const steerIn = this._steerLock ? 0 : digital(c.steer, 0.35);
    const pitchIn = SKATE || this._pitchLock ? 0 : digital(c.pitch, 0.5);

    // Beim Cork bleibt der Spin gleich schnell, der Flip läuft etwas langsamer.
    const cork = steerIn !== 0 && pitchIn !== 0;
    this._corkT = cork ? (this._corkT || 0) + dt : Math.max(0, (this._corkT || 0) - dt);
    // Gegenlenken bremst den laufenden Spin, bis die Taste losgelassen wird.
    const spinAgainst = steerIn !== 0 && this._spinDir && -steerIn !== this._spinDir;
    let spinTarget = !steerIn || spinAgainst ? 0 : -steerIn * T.spinMax;
    // Spin-Boost: Zeit seit Beginn der Drehung in diese Richtung
    if (spinTarget !== 0) {
      if (this._boostDir !== steerIn) { this._boostDir = steerIn; this._boostT = 0; this._boostFired = false; }
      else this._boostT += dt;
      spinTarget *= spinBoostK(this._boostT);
      // Kamera-Stoss genau beim Hochschnellen
      // Kamera-Stoss nur bei echten Sprüngen (Kicker oder hoch über dem Boden),
      // nicht bei Spins aus einem kleinen Hüpfer am Boden (Wunsch des Besitzers)
      if (!this._boostFired && this._boostT >= SPIN_SLOW_T) {
        this._boostFired = true;
        const high = this.pos.y - this.park.heightAt(this.pos.x, -this.pos.z) > 1.5;
        if (this.kickerJump || high) this.fxKick = Math.max(this.fxKick || 0, 1);
      }
    } else if (!steerIn) this._boostDir = 0;
    let spinRate = spinTarget === 0 ? T.spinStop : T.spinAccel;
    // Tasten los (Wunsch des Besitzers): nicht schräg in der Luft stehen bleiben,
    // sondern weich in die nächste saubere Landestellung drehen (vorwärts oder
    // switch, Vielfache von 180°) – in Drehrichtung, knapp überdreht zurück
    // Zuerst läuft der Spin wie gewohnt aus (kein Weiterdrehen mit vollem Tempo),
    // dann dreht er langsam auf die NÄCHSTE Stellung dort, wo er stehen bleibt
    if (steerIn) this._spinGoal = null;
    else if (!spinAgainst && this.airTime > 0.06) {
      // Fliessend (Wunsch des Besitzers, wie aus einem Guss): kein harter Stopp mehr –
      // der Spin läuft mit Schwung aus (SPIN_RELEASE_DECEL) und gleitet in einem Zug
      // in die Stellung, bei der er natürlich anhalten würde (Vielfache von 180°)
      if (this._spinGoal == null) {
        const stop = this.spin + this.spinVel * Math.abs(this.spinVel) / (2 * SPIN_RELEASE_DECEL);
        this._spinGoal = Math.round(stop / Math.PI) * Math.PI;
        // mit Schwung nie rückwärts drehen (sah wie Schaukeln aus): nächste Stellung in Drehrichtung
        if (Math.abs(this.spinVel) > 3 && Math.sign(this._spinGoal - this.spin) !== Math.sign(this.spinVel)) this._spinGoal += Math.sign(this.spinVel) * Math.PI;
        // nicht näher als mit sanftem Bremsen erreichbar (sonst schiesst er drüber und dreht zurück)
        if (Math.abs(this.spinVel) > 1) {
          const minOff = (this.spinVel * this.spinVel) / (2 * SPIN_RELEASE_DECEL * 1.5);
          while (Math.sign(this._spinGoal - this.spin) === Math.sign(this.spinVel) && Math.abs(this._spinGoal - this.spin) < minOff) this._spinGoal += Math.sign(this.spinVel) * Math.PI;
        }
      }
      const off = this._spinGoal - this.spin;
      if (Math.abs(off) < 0.003) spinTarget = 0;
      else {
        // Bremskurve: v = √(2·a·Rest) – gleichmässig langsamer, genau in der Stellung bei 0
        const brake = Math.min(Math.sqrt(2 * SPIN_RELEASE_DECEL * Math.abs(off)), Math.abs(off) * 9);
        // rechtzeitig vor dem Aufsetzen fertig
        const need = Math.abs(off) / Math.max(0.12, this._timeToLand() - 0.12);
        const cap = Math.max(Math.abs(this.spinVel), SPIN_ALIGN_MAX);
        spinTarget = Math.sign(off) * Math.min(cap, Math.max(brake, need));
      }
      spinRate = SPIN_RELEASE_DECEL * 1.8;
    }
    const previousSpinVel = this.spinVel;
    const rampTime = Math.min(dt, Math.abs(spinTarget - previousSpinVel) / spinRate);
    this.spinVel = approach(previousSpinVel, spinTarget, spinRate * dt);
    // Teil des Frames im Anlauf/Auslauf integrieren, damit kurze Tipper bei
    // 30 Hz gleich weit drehen wie bei 120 Hz.
    this.spin += (previousSpinVel + this.spinVel) * 0.5 * rampTime + this.spinVel * (dt - rampTime);
    this._lastSpinDir = Math.sign(this.spinVel) || this._lastSpinDir;
    if (!this._spinDir && Math.abs(this.spinVel) > 1.5) { this._spinDir = Math.sign(this.spinVel); if (this._spinStartT == null) this._spinStartT = this.airTime; }
    // Drehung steht still → Richtung wieder frei
    if (this._spinDir && Math.abs(this.spinVel) < 0.4 && !spinAgainst) this._spinDir = 0;

    // Flip: Richtung nach dem Anlaufen fest (kein Frontflip → Backflip), und
    // neu anfangen nur kurz nach dem Absprung (wie in echt: Flip kommt vom Absprung)
    const flipAgainst = pitchIn !== 0 && this._flipDir && Math.sign(pitchIn) !== this._flipDir;
    const flipTooLate = false; // Flip darf jederzeit anfangen; nur Umkehren mitten im Flip ist gesperrt
    if (flipAgainst) {
      this.flipVel = approach(this.flipVel, 0, T.flipOpenUp * 1.3 * dt);
    } else if (pitchIn !== 0 && !flipTooLate) {
      this.flipVel = approach(this.flipVel, pitchIn * T.flipMax * (cork ? 0.9 : 1), T.flipAccel * dt);
      this._flipGoal = null;
    } else if (this.airTime > 0.06) {
      // losgelassen: sofort aufrichten (auch kopfüber) – auf die nächste
      // aufrechte Stellung in Flip-Richtung, rechtzeitig vor dem Aufsetzen
      // wie beim Spin: nie schneller werden, weich in die aufrechte Stellung
      const a = ALIGN_ACCEL;
      const ahead = this.flip + Math.sign(this.flipVel) * (this.flipVel * this.flipVel) / (2 * a);
      const goal = Math.round(ahead / TAU) * TAU;
      const need = Math.abs(goal - this.flip) / Math.max(0.12, this._timeToLand() - 0.12);
      const cap = Math.max(Math.abs(this.flipVel), 3, Math.min(need, T.flipMax * 1.15));
      this.flipVel = approach(this.flipVel, this._alignVel(goal - this.flip, cap), a * dt);
    } else {
      this.flipVel = approach(this.flipVel, 0, T.flipOpenUp * dt);
    }
    this.flip += this.flipVel * dt;
    if (!this._flipDir && Math.abs(this.flipVel) > 1.2) this._flipDir = Math.sign(this.flipVel);
    if (this._flipDir && Math.abs(this.flipVel) < 0.4 && !flipAgainst) this._flipDir = 0;

    // Landehilfe kurz vor dem Aufsetzen nur um die Querachse (Flip).
    if (pitchIn === 0 && this.vel.y < 0) {
      const agl = this.pos.y - this.park.heightAt(this.pos.x, -this.pos.z);
      const off = Math.round(this.flip / TAU) * TAU - this.flip;
      if (agl < 2.4 && Math.abs(off) < T.flipAssistRange) {
        this.flip += THREE.MathUtils.clamp(off, -T.flipAssist * dt, T.flipAssist * dt);
        this.flipVel *= Math.exp(-2 * dt);
      }
    }

  }

  _updateSkateFlip(dt, grabMode, firstStepSlot, grabs = this.airGrabs, order = this.airGrabOrder) {
    const slot = this._queuedFlip?.slot ?? (SKATE_FLIPS[firstStepSlot] ? firstStepSlot : null);
    if (!grabMode && !this.flipTrick && slot) {
      this.flipTrick = { slot, t: 0, ...SKATE_FLIPS[slot] };
      this._queuedFlip = null;
    }
    const flip = this.flipTrick;
    if (!flip) return;
    flip.t += dt;
    if (flip.t < flip.T) return;
    if (flip.yaw % 2) this.rig.deckReversed = !this.rig.deckReversed;
    grabs[flip.slot] = (grabs[flip.slot] || 0) + flip.T;
    if (order && !order.includes(flip.slot)) order.push(flip.slot);
    this.flipTrick = null;
  }

  _queueSkateFlip(dt, c) {
    if (this._queuedFlip) {
      const loading = c.jump && (this.state === 'ground' || this.state === 'rail');
      if (!loading && (this._queuedFlip.time -= dt) <= 0) this._queuedFlip = null;
    }
    const slots = [c.grab, c.grab2].filter((slot) => SKATE_FLIPS[slot]);
    if (!(c.grabMode ?? c.slide) && (this.state === 'ground' || this.state === 'air' || this.state === 'rail')) {
      const fresh = slots.filter((slot) => !this._flipSlots.includes(slot)).at(-1);
      if (fresh) this._queuedFlip = { slot: fresh, time: 0.24 };
    } else this._queuedFlip = null;
    this._flipSlots = slots;
  }

  _land(h, n) {
    this._queuedFlip = null;
    this._boxHop = null;
    // Skate: Flip nicht fertig (Brett noch nicht gefangen) = Sturz
    if (this.flipTrick) {
      this.flipTrick = null;
      this.rig.flipState = null;
      this.pos.y = h;
      this.normal.copy(n);
      this._crash('flip', { impact: Math.max(0, -this.vel.dot(n)) });
      return;
    }
    this._popPend = false;
    this._popSkiLead = 0;
    const T = TUNING;
    this.pos.y = h;

    const travel = Math.atan2(-this.vel.x, -this.vel.z);
    const facing = this.heading + (this.switch ? Math.PI : 0) + this.spin;
    const yawDiff = wrapAngle(facing - travel);
    const visibleYaw = yawDiff + this.visYaw;
    const pitch = wrapAngle(this.flip);
    const ad = Math.abs(yawDiff);
    // Die Abweichung beim Kontakt bestimmt die Qualität des Airtime-Tricks.
    const switchOk = ad > Math.PI / 2;
    const offYaw0 = switchOk ? Math.PI - ad : ad;
    const pitchOk = Math.abs(pitch) < T.crashPitch;
    const impact = Math.max(0, -this.vel.dot(n));
    this._airBrakeRestore();   // Tempo nach dem Aufsetzen wieder voll

    const fromRail = this._spinStart != null;
    const spinDelta = this.spin - (this._spinStart ?? 0);
    const spinDeg = Math.abs(THREE.MathUtils.radToDeg(spinDelta));
    const flipDeg = THREE.MathUtils.radToDeg(this.flip);
    // Gewertet wird nur, was gedreht wurde: deutlich unterdreht (mehr als die
    // saubere Toleranz) zählt die letzte ganz geschaffte Stellung
    const unit = fromRail ? 90 : 180;
    const under = offYaw0 > T.landYaw;
    const info = {
      spin: under ? Math.floor(spinDeg / unit + 0.05) * unit : Math.round(spinDeg / unit) * unit,
      fromRail,
      spinDir: Math.sign(this.spin),
      flips: Math.round(flipDeg / 360),
      grab: this.grab,
      grabs: { ...this.airGrabs },
      grabOrder: (this.airGrabOrder || []).slice(),
      // Pretzel: von der Rail gegen die Drehrichtung auf/auf der Rail weggedreht
      pretzel: fromRail && spinDeg >= 80 && !!this._railTurnDir && Math.sign(this.spin - this._spinStart) === -this._railTurnDir,
      doubles: { ...(this.airDouble || {}) },
      airTime: this.airTime,
      wasSwitch: this.switch,
      // für das Punktesystem (tricks.js)
      height: this._airMaxH || 0,
      dist: Math.hypot(this.pos.x - (this._takeoffX ?? this.pos.x), this.pos.z - (this._takeoffZ ?? this.pos.z)),
      spinStart: this._spinStartT != null && this.airTime > 0 ? this._spinStartT / this.airTime : null,
      yawK: offYaw0 / T.landYaw,           // 1 = Grenze «sauber» beim Spin
      pitchK: Math.abs(pitch) / T.landPitch,
      overRot: spinDeg % 180 < 90,         // überdreht (sonst unterdreht)
      pitchSign: Math.sign(pitch),
      slopeY: n.y,                          // Landehang: 1 = flach
      impact,
    };

    // Sturz, wenn man nicht auf den Ski landet (Kopf/Rücken voran), viel zu
    // hart aufkommt oder beim Aufsetzen noch den Ski in der Hand hält
    const heldSkiGrab = !SKATE && this.grab;
    const sideways = LINE.skate && offYaw0 > 1.12 && Math.hypot(this.vel.x, this.vel.z) > 2.2;
    if (!pitchOk || impact > (LINE.skate ? 8.0 : T.hardImpact) || heldSkiGrab || sideways) {
      this.normal.copy(n);
      this._crash(!pitchOk ? 'flip' : heldSkiGrab ? 'grab' : sideways ? 'spin' : 'aufprall', info);
      return;
    }

    const offYaw = offYaw0;
    // Aufprall-Toleranz mit dem schnelleren Tempo mitgezogen (~13 %)
    const sloppiness = Math.max(offYaw / T.landYaw, Math.abs(pitch) / T.landPitch, (impact - 8) / 9);

    // Bei schrägem Aufsetzen in der Spin-Richtung bis zur nächsten Stellung
    // rutschen. Heading folgt weiter der Fahrt, damit Lenken sofort möglich ist.
    const spinDir = this._lastSpinDir || Math.sign(this.spinVel || spinDelta);
    this._landingTurn = !LINE.skate && spinDir !== 0 && offYaw > T.landSpinTolerance;
    if (this._landingTurn) {
      // in Drehrichtung weiter nur, wenn mehr als eine Vierteldrehung (90°) fehlt –
      // knapp überdreht (z. B. 200° statt 180°) dreht er zurück, keine ganze Extra-Drehung
      const halfTurn = snapGoal(yawDiff, spinDir, Math.PI, LAND_BACK) / Math.PI;
      this.switch = halfTurn % 2 !== 0;
      this.visYaw = visibleYaw - halfTurn * Math.PI;
      this._landingTurn = Math.sign(this.visYaw) === -spinDir;
    } else {
      this.switch = switchOk;
      this.visYaw = wrapAngle(visibleYaw - (this.switch ? Math.PI : 0));
    }
    this.heading = travel;
    this.visPitch = wrapAngle(pitch + this.visPitch);
    this._visYawVel = 0;
    this._visPitchVel = this.flipVel * 0.35;

    // Senkrechten Anteil schlucken (Beine federn), Tempo bleibt parallel
    this.vel.addScaledVector(n, -this.vel.dot(n));
    this.vel.multiplyScalar(1 - Math.min(0.2, impact * 0.012));
    // Schief gelandet: die Ski rutschen quer, bis sie gerade sind – kostet Tempo
    this._landSkid = this._landingTurn ? Math.abs(this.visYaw) / T.landSpinMax : 0;
    if (offYaw > T.landYaw * 0.5) {
      const sk = Math.sin(Math.min(offYaw, Math.PI / 2));
      this.vel.multiplyScalar(1 - 0.3 * sk * sk);
      this._landSkid = Math.max(this._landSkid, 0.15 + offYaw * 0.45);
    }
    this.normal.copy(n);
    this.state = 'ground';
    this._noRail = null;
    this.spin = 0;
    this._spinGoal = null;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this.grab = null;
    this.grab2 = null;
    this.landSquash = Math.min(1, 0.3 + impact * 0.09);
    // Abfedern mit dem ganzen Körper (Wunsch des Besitzers): Feder bekommt einen Stoss nach unten
    // je härter, desto tiefer (auch kleine Pops federn sichtbar)
    this._absV = (this._absV || 0) + Math.min(8, 1.6 + impact * 0.6);
    this._landAge = 0;   // Haltung nach der Landung weich übernehmen (kein Einrasten)
    // Beine schlucken den Aufprall: Feder bekommt einen Stoss (tief rein,
    // weich wieder raus), Arme gehen kurz mit nach unten-vorne
    const pv = this._poseVel || (this._poseVel = {});
    pv.crouch = (pv.crouch || 0) + Math.min(7, 1.2 + impact * 0.45);
    pv.lean = (pv.lean || 0) + Math.min(3, impact * 0.18);
    // Arme fangen den Stoss mit ab (gehen kurz nach vorne-unten)
    pv.lsx = (pv.lsx || 0) + Math.min(4, 1 + impact * 0.3);
    pv.rsx = (pv.rsx || 0) + Math.min(4, 1 + impact * 0.3);
    this._load = 0;
    // Ausgleichen nach der Landung: je schiefer/härter, desto mehr rudern
    // Arme und Oberkörper, bis der Fahrer wieder ruhig steht
    this._landWob = Math.min(1, 0.18 + Math.max(0, sloppiness) * 0.8 + impact / 30);
    this._landWobT = 0;
    this._landWobSide = Math.sign(wrapAngle(offYaw * (yawDiff >= 0 ? 1 : -1))) || (Math.random() < 0.5 ? -1 : 1);
    this.events.push({ type: 'land', ...info, switch: this.switch, sloppiness: Math.max(0, sloppiness), impact });
  }

  _crash(reason, info = {}, incomingYaw) {
    this._airBrakeRestore();
    this.state = 'crash';
    this.butter = null;
    this.crashT = 0;
    this.grab = null;
    this.grab2 = null;
    this.charge = 0;
    this._crashOver = false;
    this._crashSeed = Math.random() * 10;
    this.vel.y = Math.max(this.vel.y, -2);
    const sp = this.speed;
    this._crashRot.copy(this.rig.pivot.quaternion);
    // Sturzrichtung: über die Spitzen (Aufprall, Frontflip), nach hinten
    // (Backflip, Grab) oder seitlich (quer gelandet)
    const flipDir = Math.sign(this.flip || this.flipVel || 0);
    let fall = reason === 'drehung' || reason === 'spin' ? 'side' : reason === 'grab' ? 'back' : reason === 'flip' ? (flipDir < 0 ? 'back' : 'front') : 'front';
    if (!LINE.skate && fall === 'front' && Math.random() < 0.25) fall = 'side';
    this._crashFall = fall;
    this._crashSideSign = LINE.skate ? Math.sign(this.spinVel || this.spin || this.lean || 1) : Math.random() < 0.5 ? -1 : 1;
    const travelYaw = sp > 0.1 ? Math.atan2(-this.vel.x, -this.vel.z) : this.heading;
    this._crashYaw = LINE.skate ? (incomingYaw ?? travelYaw) : travelYaw + (Math.random() - 0.5) * 0.5;
    // Bei viel Tempo nach vorne: ein ganzer Überschlag
    this._crashTumble = fall === 'front' && sp > 11 ? Math.PI * 2 : 0;
    this._crashRoll = 0;
    this._crashRollVel = (fall === 'side' ? 1 : 0.4) * Math.min(1, sp / 10) * 9 * (Math.random() < 0.5 ? -1 : 1);
    this._crashRestRoll = fall === 'back' ? 0 : fall === 'front' ? Math.PI : this._crashSideSign * Math.PI / 2;
    this._startTumble(fall, sp, flipDir, info);
    if (LINE.skate && this.rig.isBoard) this._ejectBoard();
    else if (!this.rig.isBoard) this._ejectSkis(sp, reason);
    this.events.push({ type: 'crash', reason, ...info });
  }

  /**
   * Sturz als einfacher Körper (Drehpunkt Hüfte): behält den Schwung, wird
   * kurz hochgeworfen und dreht sich weiter (Überschlag nach vorne, nach
   * hinten oder seitlich), prallt auf, rutscht und kommt liegend zur Ruhe.
   */
  _startTumble(fall, sp, flipDir, info) {
    const cb = this._cb || (this._cb = { q: new THREE.Quaternion(), w: new THREE.Vector3(), tq: new THREE.Quaternion() });
    cb.q.copy(this.rig.pivot.quaternion);
    cb.h = this.rig.pivot.position.y;
    cb.hits = 0;
    cb.contact = false;
    cb.air = 1;
    cb.drag = 0;
    const yaw = this._crashYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const rnd = (a) => (Math.random() - 0.5) * 2 * a;
    const imp = Math.min(1, (info.impact || 0) / 10);
    const k = Math.min(1, sp / 14);
    if (fall === 'front') {
      cb.w.copy(right).multiplyScalar(-(1.8 + sp * 0.13 + (flipDir > 0 ? Math.abs(this.flipVel || 0) * 0.4 : 0)));
      cb.vh = 0.3 + 0.8 * k + imp * 0.6;
    } else if (fall === 'back') {
      cb.w.copy(right).multiplyScalar(2.2 + sp * 0.12 + (flipDir < 0 ? Math.abs(this.flipVel || 0) * 0.5 : 0));
      cb.vh = 0.4 + 0.9 * k;
    } else {
      cb.w.copy(fwd).multiplyScalar(this._crashSideSign * (1.6 + sp * 0.15));
      cb.vh = 0.4 + 0.8 * k;
    }
    // Drehung aus der Luft (Spin) läuft weiter, dazu etwas Zufall
    cb.w.y += (this.spinVel || 0) * 0.6;
    if (!LINE.skate) {
      cb.w.y += rnd(1.2 * k);
      cb.w.addScaledVector(fwd, rnd(1.2 * k)).addScaledVector(right, rnd(0.6 * k));
    }
    cb.vh = Math.min(3.4, cb.vh);
  }

  _ejectBoard() {
    const { board, root } = this.rig;
    const yaw = this._crashYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const side = this._crashSideSign;
    root.position.copy(this.pos);
    root.attach(board);
    const pos = board.getWorldPosition(new THREE.Vector3());
    const vel = this.vel.clone().multiplyScalar(0.92).addScaledVector(right, side * 1.35);
    vel.y = 1.3 + Math.min(1.5, this.speed * 0.14);
    const ang = fwd.multiplyScalar(side * 4.5).addScaledVector(right, -2.1);
    ang.y = this.spinVel * 0.5 + side * 1.7;
    this._looseBoard = { pos, vel, ang };
  }

  _updateLooseBoard(dt) {
    const loose = this._looseBoard;
    if (!loose) return;
    const { board } = this.rig;
    const { pos, vel, ang } = loose;
    vel.y -= TUNING.gravity * dt;
    pos.addScaledVector(vel, dt);
    const w = ang.length();
    if (w > 0.001) board.quaternion.premultiply(this._q.setFromAxisAngle(this._tmp.copy(ang).divideScalar(w), w * dt));
    const ground = this.groundAt(pos.x, pos.z, pos.y, this._n);
    const pitch = Math.abs(this._tmp.set(0, 0, 1).applyQuaternion(board.quaternion).dot(this._n));
    const roll = Math.abs(this._tmp.set(1, 0, 0).applyQuaternion(board.quaternion).dot(this._n));
    const surface = ground + 0.39 * pitch + 0.10 * roll;
    if (pos.y > surface) return;
    pos.y = surface;
    vel.y = Math.max(0, -vel.y * 0.26 - 0.62);
    const speed = Math.hypot(vel.x, vel.z);
    const keep = speed > 0 ? Math.max(0, 1 - 3.2 * dt / speed) : 0;
    vel.x *= keep;
    vel.z *= keep;
    ang.multiplyScalar(Math.exp(-5 * dt));
    const fwd = this._tmp.set(0, 0, 1).applyQuaternion(board.quaternion);
    const yaw = Math.atan2(fwd.x, fwd.z);
    const flat = this._q.setFromUnitVectors(UP, this._n).multiply(this._q2.setFromAxisAngle(UP, yaw));
    board.quaternion.slerp(flat, 1 - Math.exp(-9 * dt));
  }

  /** Bindung geht auf: Ski fliegen weg und rutschen alleine weiter */
  _ejectSkis(sp, reason) {
    const scene = this.rig.root.parent;
    if (!scene) return;
    this._skiFree = this._skiFree || [];
    const both = sp > 9 || reason === 'flip' || Math.random() < 0.6;
    const which = both ? ['L', 'R'] : [Math.random() < 0.5 ? 'L' : 'R'];
    this.rig.root.updateMatrixWorld(true);
    for (const S of which) {
      const leg = this.rig.legs[S];
      const obj = leg.ski;
      if (obj.userData.free) continue;
      scene.attach(obj);
      obj.userData.free = true;
      const side = S === 'L' ? -1 : 1;
      const right = this._tmp.set(-Math.cos(this._crashYaw), 0, Math.sin(this._crashYaw));
      const vel = this.vel.clone().multiplyScalar(0.75 + Math.random() * 0.3)
        .addScaledVector(right, side * (1 + Math.random() * 2.5))
        .add(new THREE.Vector3(0, 2.5 + Math.random() * 3, 0));
      const ang = new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 16);
      this._skiFree.push({ obj, leg, vel, ang, rest: false });
    }
  }

  /** Lose Ski: fliegen, prallen auf, rutschen aus und bleiben flach liegen */
  _updateFreeSkis(dt) {
    if (!this._skiFree || !this._skiFree.length) return;
    const g = TUNING.gravity;
    for (const k of this._skiFree) {
      if (k.rest) continue;
      const o = k.obj;
      k.vel.y -= g * dt;
      o.position.addScaledVector(k.vel, dt);
      const a = k.ang.length() * dt;
      if (a > 1e-6) o.quaternion.premultiply(this._q.setFromAxisAngle(this._tmp.copy(k.ang).normalize(), a));
      const h = this.groundAt(o.position.x, o.position.z, o.position.y + 1, this._n) + 0.03;
      if (o.position.y <= h) {
        o.position.y = h;
        if (k.vel.y < -2) {
          k.vel.y = -k.vel.y * 0.3;           // kleiner Aufpraller
          k.ang.multiplyScalar(0.55);
        } else {
          k.vel.y = 0;
          k.ang.multiplyScalar(Math.exp(-6 * dt));
          // flach auf den Schnee legen, Richtung beibehalten
          const fwd = this._tmp.set(0, 0, 1).applyQuaternion(o.quaternion);
          const yaw = Math.atan2(fwd.x, fwd.z);
          const flat = this._q2.setFromUnitVectors(UP, this._n).multiply(this._qFlat.setFromAxisAngle(UP, yaw));
          o.quaternion.slerp(flat, 1 - Math.exp(-8 * dt));
          // Reibung (rutscht noch ein Stück längs)
          const hv = Math.hypot(k.vel.x, k.vel.z);
          if (hv > 0) {
            const nv = Math.max(0, hv - 0.32 * g * dt);
            k.vel.x *= nv / hv;
            k.vel.z *= nv / hv;
          }
          if (hv < 0.05 && k.ang.lengthSq() < 0.01) k.rest = true;
        }
      }
    }
  }

  /** Ski wieder an die Schuhe (nach dem Respawn) */
  _reattachSkis() {
    if (!this._skiFree) return;
    for (const k of this._skiFree) {
      const o = k.obj;
      k.leg.ankle.add(o);
      o.position.set(0, this.rig.skiY ?? -ANKLE_H - 0.01, 0);
      o.quaternion.identity();
      o.userData.free = false;
    }
    this._skiFree.length = 0;
  }

  _updateCrash(dt) {
    this.crashT += dt;
    const h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    // Rutschen auf dem Körper: hohe Reibung
    const horiz = this._tmp.set(this.vel.x, 0, this.vel.z);
    const sp = horiz.length();
    // im Flug (Körper kurz in der Luft) kaum Bremsen, am Boden hohe Reibung
    const fr = this._cb && !this._cb.contact ? 0.08 : 0.55;
    if (sp > 0) horiz.setLength(Math.max(0, sp - fr * TUNING.gravity * dt));
    this.vel.x = horiz.x;
    this.vel.z = horiz.z;
    this.vel.y -= TUNING.gravity * dt;
    this.pos.addScaledVector(this.vel, dt);
    if (this.pos.y < h) {
      // kein Hüpfen: der Körper bleibt am Boden und rutscht
      this.pos.y = h;
      this.vel.y = 0;
    }
    this._keepInBounds(dt);
    this._updateFreeSkis(dt);
    this._updateLooseBoard(dt);
    // Rollen um die Körperachse, abhängig vom Rutschtempo
    const slide = Math.hypot(this.vel.x, this.vel.z);
    this._crashRollVel *= Math.exp(-(slide > 3 ? 0.8 : 3.5) * dt);
    if (this.crashT > TUNING.crashTime && !this._crashOver) {
      this._crashOver = true;
      this.events.push({ type: 'crashOver' });
    }
  }

  // ------------------------------------------------------------------------
  // Rails & Boxen – rasten automatisch ein
  // ------------------------------------------------------------------------

  _tryLockRail(dt = 0) {
    const T = TUNING;
    const last = this._lastRail;
    for (const r of this.park.rails) {
      // gerade verlassenes Stück kurz sperren, das nächste (Gap) sofort frei
      if (this._railCooldown > 0 && last && ((r.feature === last.feature && r.part === last.part) || (this._lastChain && this._lastChain.has(r)))) continue;
      if (this._noRail && r.feature === this._noRail.feature && r.part === this._noRail.part) continue;
      const ap = this._tmp.subVectors(this.pos, r.a);
      const s = ap.dot(r.dir);
      if (LINE.skate ? s < 0 || s >= r.len : s < -0.4 || s > r.len - 0.6) continue;
      const px = r.a.x + r.dir.x * s;
      const py = r.a.y + r.dir.y * s;
      const pz = r.a.z + r.dir.z * s;
      const skateWidth = r.kind === 'box' ? r.catchRadius
        : r.kind === 'tube' ? Math.max(0.12, (r.feature.width || 0) * 0.4) : 0.15;
      if (Math.hypot(this.pos.x - px, this.pos.z - pz) > (LINE.skate ? skateWidth : r.catchRadius)) continue;
      // Füsse müssen auf Höhe der Oberkante sein: in der Luft erst, wenn man
      // von oben auf ihr ankommt (kein Hinunter- oder Hochziehen), am Boden
      // (Einfahrt über die Rampe) etwas tiefer
      const dy = this.pos.y - py;
      const above = this.state === 'air' ? Math.max(0.12, -this.vel.y * 0.04) : 0.3;
      const relativeFall = this.vel.y - r.dir.y * this.vel.dot(r.dir);
      if (LINE.skate && (relativeFall > 0.03 || dy > 0.025 || dy < relativeFall * dt - 0.027)) continue;
      if (!LINE.skate && (dy < (this.state === 'air' ? -0.42 : -0.62) || dy > above)) continue;
      if (!LINE.skate && this.state === 'air' && this.vel.y > 0.5) continue;   // noch im Steigen: nicht einrasten
      const along = this.vel.dot(r.dir);
      if (along < (LINE.skate ? 1.1 : 2) || along < this.speed * (LINE.skate ? 0.76 : 0.6)) continue;

      // Körperdrehung relativ zur Rail – genau so, wie man aufkommt (auch schräg):
      // 0 = 50-50, ±90° = Boardslide, 180° = Switch 50-50
      const railYaw = Math.atan2(-r.dir.x, -r.dir.z);
      const facing = wrapAngle((this.switch ? Math.PI : 0) + (this.state === 'air' ? this.spin : 0) + wrapAngle(this.heading - railYaw));
      // kopfüber / mitten im Flip auf die Rail: Sturz statt Einrasten
      if (this.state === 'air' && Math.abs(wrapAngle(this.flip)) > T.railFlipMax) {
        this._crash('flip');
        return true;
      }
      const stable = Math.round(facing / (Math.PI / 2)) * (Math.PI / 2);
      if (LINE.skate && Math.abs(wrapAngle(facing - stable)) > 0.38) continue;
      if (LINE.skate && this.flipTrick) {
        this.flipTrick = null;
        this.rig.flipState = null;
        this._crash('flip', { impact: Math.max(0, -relativeFall) });
        return true;
      }
      const orient = LINE.skate ? stable : facing;
      // Von welcher Seite kommt man? (+1 = rechts der Rail, −1 = links): aus
      // der seitlichen Lage, sonst aus der seitlichen Bewegung
      const rnx = -r.dir.z;
      const rnz = r.dir.x;
      const rnl = Math.hypot(rnx, rnz) || 1;
      const latOff = ((this.pos.x - px) * rnx + (this.pos.z - pz) * rnz) / rnl;
      const latVel = (this.vel.x * rnx + this.vel.z * rnz) / rnl;
      const fromSide = Math.abs(latOff) > 0.08 ? Math.sign(latOff) : Math.abs(latVel) > 0.3 ? -Math.sign(latVel) : 0;
      // Quer auf der Rail: Spitzen zur Rail hin = Boardslide, Enden zuerst
      // über die Rail (Spitzen von ihr weg) = Lipslide
      const sideways = Math.abs(Math.abs(wrapAngle(orient)) - Math.PI / 2) < Math.PI / 4;
      const lip = sideways && fromSide !== 0 && Math.sign(wrapAngle(orient)) * fromSide < 0;
      // Drehrichtung beim Aufspringen (für Pretzel beim Absprung)
      this._railTurnDir = this.state === 'air' && Math.abs(this.spin) > 0.6 ? Math.sign(this.spin) : sideways ? Math.sign(wrapAngle(orient)) : 0;
      // Aus einem Spin heraus aufgesprungen: 90 / 270 / 450 On
      const spinIn = this.state === 'air' ? Math.round(Math.abs(THREE.MathUtils.radToDeg(this.spin)) / 90) * 90 : 0;

      const wasAir = this.state === 'air';
      const impact = wasAir ? Math.max(0, r.dir.y * along - this.vel.y) : 0;
      if (wasAir) this._airBrakeRestore();
      this.visYaw += this.butter?.yaw || 0;
      this.visPitch = wrapAngle(this.visPitch + this.flip);
      this._landingTurn = false;
      this.butter = null;
      this.state = 'rail';
      this.rail = r;
      // breite Box: seitlich dort bleiben, wo man aufkommt (nicht zur Mitte ziehen)
      {
        const w = (r.feature && r.feature.width) || 0;
        const nx = -r.dir.z;
        const nz = r.dir.x;
        const nl = Math.hypot(nx, nz) || 1;
        const off = ((this.pos.x - px) * nx + (this.pos.z - pz) * nz) / nl;
        const lim = Math.max(0, w / 2 - 0.45);
        this.railOff = !LINE.skate && r.kind === 'box' && w > 2 ? Math.max(-lim, Math.min(lim, off)) : 0;
        // seitlicher Rest: weich auf die Linie gleiten statt hinzuspringen –
        // als Feder, die mit der eigenen Seitwärtsbewegung startet (kein Ruck)
        this._railSnap = off - this.railOff;
        this._railSnapV = THREE.MathUtils.clamp((this.vel.x * nx + this.vel.z * nz) / nl, -3, 3);
      }
      // knapp über der Oberkante: die letzten Zentimeter fallen (kein Hinunterziehen),
      // knapp darunter: weich hoch statt springen
      this.railHopY = !LINE.skate && wasAir && dy > 0 ? dy : 0;
      // Fallen relativ zur Rail (auf einer abfallenden Rail fällt die Rail mit –
      // sonst wurde man doppelt nach unten gezogen)
      this.railHopV = this.railHopY ? Math.min(0, this.vel.y - r.dir.y * along) : 0;
      this._railSnapY = LINE.skate ? 0 : Math.min(0, dy);
      this._skateRailBalance = 0;
      this._railExitPop = null;
      this.railS = s;   // genau dort, wo man ist (auch knapp vor dem Anfang) – kein Vorschieben
      this.railSpeed = along;
      this.railTime = 0;
      this._railHopLandAt = -9;
      this.switch = false;          // auf der Rail steckt alles in railOrient
      this.railOrient = orient;
      this.railTarget = orient;
      this._railArmed = false;
      this._railSpun = 0;
      // A/D schon gehalten (Spin aus der Luft): ohne Pause frei weiterdrehen
      const heldSteer = this._prevSteer || 0;
      this._railHold = heldSteer ? T.railTapTime + 0.01 : 0;
      this._railPressDir = heldSteer ? Math.sign(heldSteer) : 0;
      if (heldSteer) this._railArmed = true;
      this.railInfo = {
        spinIn,
        startOrient: orient,
        turned: 0,                  // gedrehte 90°-Schritte auf der Rail
        nose: 0,                    // Sekunden Nose-Press
        tail: 0,                    // Sekunden Tail-Press
        board: 0,                   // Sekunden quer (Boardslide)
        lip,                        // quer aufgesprungen mit den Enden zuerst (Lipslide)
        fifty: 0,                   // Sekunden längs (50-50)
        grabs: {},                  // Grabs in den Pops auf der Rail (Sekunden)
      };
      this.railPress = 0;           // -1 Tail … 1 Nose (für die Darstellung)
      this.heading = Math.atan2(-r.dir.x, -r.dir.z);
      this.spin = 0;
      this._spinGoal = null;
      this.spinVel = 0;
      this.flip = 0;
      this.flipVel = 0;
      this.grab = null;
      this.grab2 = null;
      this.braking = 0;
      this.poling = false;
      this.landSquash = 0.4;
      // Beine schlucken das Aufsetzen auf der Rail (je schneller man fällt, desto mehr)
      const pv = this._poseVel || (this._poseVel = {});
      pv.crouch = (pv.crouch || 0) + Math.min(5, 1.5 + impact * 0.4);
      this._landWob = 0;
      // Aufsetzen auf der Rail: Stärke für das Nachfedern der Ski (je schneller man fällt, desto mehr)
      this._railLand = wasAir ? Math.min(1, 0.45 + impact * 0.12) : 0.3;
      this._railLandSide = Math.random() < 0.5 ? -1 : 1;
      this._railPrevOrient = null;
      this._railRotVel = 0;
      this.events.push({ type: 'railOn', kind: r.kind, orient, spinIn, impact });
      return true;
    }
    return false;
  }

  /** Aktueller Rail-Trick als Text (für das HUD) */
  get railLabel() {
    if (this.state !== 'rail' || !this.railInfo) return '';
    const o = Math.abs(wrapAngle(this.railOrient));
    const board = Math.abs(o - Math.PI / 2) < Math.PI / 4;
    const sw = !board && o > Math.PI / 2;
    let name = board ? (this.railInfo.lip ? 'Lipslide' : 'Boardslide') : `${sw ? 'Switch ' : ''}50-50`;
    if (this.railPress > 0.5) name = 'Nose Press';
    else if (this.railPress < -0.5) name = 'Tail Press';
    return name;
  }

  _updateRail(dt, c) {
    if (LINE.skate) {
      this._updateSkateRail(dt, c);
      return;
    }
    const T = TUNING;
    const r = this.rail;
    const info = this.railInfo;
    this.railTime += dt;

    // Tempo entlang der Linie: Gefälle beschleunigt, Reibung bremst
    this.railSpeed += -T.gravity * r.dir.y * dt;
    // eigene Reibung je Feature möglich (z. B. dicke Rails einer Line, damit das Tempo konstant bleibt)
    this.railSpeed -= ((r.feature && r.feature.friction) || (r.kind === 'rail' ? T.railFriction : T.boxFriction)) * dt;
    this.railS += this.railSpeed * dt;

    // A/D kurz antippen: sauberer 90°-Swap. A/D halten: frei und gleichmässig
    // drehen (wird mit der Zeit etwas schneller), ohne Einrasten – beim
    // Loslassen bleibt die Stellung, nur ganz nahe an 0/90/180° wird sanft
    // ausgerichtet. Lenken, das schon vor der Rail gehalten wurde, dreht
    // nach einem kurzen Moment auf der Rail ebenfalls (nicht loslassen nötig);
    // der kurze Moment verhindert, dass ein Spin aus der Luft ungewollt
    // weiterdreht.
    const Q = Math.PI / 2;
    if (c.steer === 0 || this.railTime > T.railHeldDelay) this._railArmed = true;
    const pressing = this._railArmed && c.steer !== 0;
    const prev = this._railPressDir || 0;
    if (pressing && prev === 0) this._railHold = 0;
    if (pressing) this._railHold += dt;
    if (pressing && this._railHold > T.railTapTime) {
      // freies Drehen
      const k = Math.min(1, (this._railHold - T.railTapTime) / 0.45);
      const step = -Math.sign(c.steer) * lerp(T.railSpinMin, T.railSpinMax, k) * dt;
      const before = Math.floor(this._railSpun / Q);
      this.railOrient += step;
      this.railTarget = this.railOrient;
      this._railSpun += Math.abs(step);
      this._railTurnDir = Math.sign(step);
      if (Math.floor(this._railSpun / Q) > before) this.events.push({ type: 'railSwap', kind: r.kind });
    } else if (!pressing && prev !== 0) {
      if (this._railHold <= T.railTapTime) {
        // Antippen: zur nächsten Viertelstellung in diese Richtung
        this.railTarget = Math.round((this.railOrient - Math.sign(prev) * Q) / Q) * Q;
        this._railSpun += Math.abs(this.railTarget - this.railOrient);
        this._railTurnDir = -Math.sign(prev);
        this.events.push({ type: 'railSwap', kind: r.kind });
      } else {
        // nach freiem Drehen: Stellung bleibt genau so (kein Ausrichten)
        this.railTarget = this.railOrient;
      }
    }
    this._railPressDir = pressing ? Math.sign(c.steer) : 0;
    const diff = this.railTarget - this.railOrient;
    this.railOrient += Math.sign(diff) * Math.min(Math.abs(diff), T.railTurnRate * dt);
    info.turned = Math.round(this._railSpun / Q);

    // W/S auf Rails, Tubes und Boxen: nichts (Wunsch des Besitzers – kein Nose-/Tail-Press mehr)
    const pressIn = 0;
    this.railPress = damp(this.railPress, pressIn, 10, dt);
    if (pressIn > 0) info.nose += dt;
    if (pressIn < 0) info.tail += dt;
    const o = Math.abs(wrapAngle(this.railOrient));
    if (Math.abs(o - Math.PI / 2) < Math.PI / 4) info.board += dt;
    else info.fifty += dt;

    // Sprung auf der Rail: hoch und wieder auf dieselbe Rail (Swaps gehen weiter)
    if (this.railHopY > 0 || this.railHopV > 0) {
      this.railHopV -= T.gravity * dt;
      this.railHopY += this.railHopV * dt;
      // Hüpfer, der erst auf den letzten Zentimetern landen würde: nicht nochmal
      // einrasten (zog einen kurz zurück auf die Rail und warf einen gleich wieder
      // ab), sondern mit dem Schwung übers Ende weiterfliegen
      let restLen = r.len - this.railS;
      for (let n = r.next; n; n = n.next) restLen += n.len;
      if (this.railHopY <= 0 && restLen < Math.max(0.6, this.railSpeed * 0.12)) {
        this.railHopY = 0.001;
        this._leaveRail(0, true);
        return;
      }
      if (this.railHopY <= 0) {
        this.railHopY = 0;
        this.railHopV = 0;
        this.landSquash = 0.35;
        this._railHopLandAt = this.railTime;   // kurz danach am Ende: kein Extra-Stoss (sonst runter, wieder hoch)
        const pv = this._poseVel || (this._poseVel = {});
        pv.crouch = (pv.crouch || 0) + 2.5;   // Aufsetzen abfedern
        this.events.push({ type: 'railHopLand', kind: r.kind });
      }
    }
    // Grab im Pop auf der Rail (Taste gehalten, solange man in der Luft ist)
    const grab = SKATE
      ? ((c.grabMode ?? c.slide) && c.grab ? 'grab-' + c.grab : null)
      : c.grab;
    if (this.railHopY > 0 && grab) {
      if (this.grab !== grab) this.grabTime = 0;
      this.grab = grab;
      this.grabTime += dt;
      this.grab2 = !SKATE && c.grab2 && c.grab2 !== c.grab ? c.grab2 : null;
      info.grabs[grab] = (info.grabs[grab] || 0) + dt;
    } else {
      this.grab = null;
      this.grab2 = null;
    }
    // Drehtempo auf der Rail (für die Ski: einer läuft voraus, einer hängt nach)
    {
      const ro = this.railOrient;
      const w = this._railPrevOrient == null ? 0 : wrapAngle(ro - this._railPrevOrient) / Math.max(dt, 1e-4);
      this._railPrevOrient = ro;
      this._railRotVel = damp(this._railRotVel || 0, w, 9, dt);
    }
    // Einrasten weich: seitlicher und (von knapp unten) senkrechter Rest gleitet
    // in ~0.3 s auf die Linie (nicht sofort hinspringen)
    if (this._railSnap || this._railSnapY) {
      const k = Math.exp(-8 * dt);
      // seitlich: kritisch gedämpfte Feder (startet mit der Seitwärtsbewegung)
      const w = 11;
      this._railSnapV = (this._railSnapV || 0) + (-w * w * this._railSnap - 2 * w * (this._railSnapV || 0)) * dt;
      this._railSnap += this._railSnapV * dt;
      if (Math.abs(this._railSnap) < 0.003 && Math.abs(this._railSnapV) < 0.05) { this._railSnap = 0; this._railSnapV = 0; }
      this._railSnapY = Math.abs(this._railSnapY * k) < 0.004 ? 0 : this._railSnapY * k;
    }
    this._placeOnRail(r);

    if (c.jump) this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    const released = this.jumpHeld && !c.jump && this.railTime > 0.05;
    // Loslassen ohne A/D und nicht voll aufgeladen: Sprung auf der Rail.
    // Hindernisse werden immer fertig gefahren: Leertaste auf der Rail ist
    // immer ein Hüpfer (man bleibt drauf), runter geht es erst am Ende.
    // Am Ende Leertaste gehalten (geladen) = Pop vom Ende, mit A/D z. B. 270 Out.
    // Ein Sprung bleibt auf der Rail; fliegt man dabei übers Ende, geht der Schwung mit.
    if (this.railS >= r.len && r.next) {
      // Knick: nahtlos aufs nächste Stück, Tempo entlang der neuen Richtung
      this.railS -= r.len;
      this.rail = r.next;
      this.railSpeed = Math.max(0.6, this.railSpeed * Math.max(0.85, r.dir.dot(r.next.dir)));
      const heading = Math.atan2(-r.next.dir.x, -r.next.dir.z);
      this.visYaw += wrapAngle(this.heading - heading);
      this.heading = heading;
      this._placeOnRail(r.next);
    } else if (this.railS >= r.len) {
      const popped = c.jump && this.charge > 0.05;
      // mitten im Hüpfer übers Ende: Schwung einfach mitnehmen (kein Extra-Stoss)
      // Ende ohne Sprungtaste: einfach weiterfahren (kein Stoss nach oben – der
      // wirkte wie ein kurzer Hopser/Ruck am Ende, Wunsch des Besitzers)
      this._leaveRail(this.railHopY > 0 || !popped ? 0 : T.railHop + T.popBase + T.popCharge * this.charge, true);
    } else if (released) {
      if (!(this.railHopY > 0)) {
        // Pop auf der Rail: je länger geladen, desto höher – man landet wieder auf derselben Rail
        this.railHopV = T.railHopUp + T.railPopCharge * this.charge;
        this.railHopY = 0.001;
        this._popExt = 0.4 + this.charge * 0.6;   // Beine explosiv strecken
        this._popSpread = 1;
        this.events.push({ type: 'railHop', kind: r.kind, charge: this.charge });
      }
      this.charge = 0;
    }
    else if (this.railSpeed < 0.5) this._leaveRail(0.5, true);
  }

  _updateSkateRail(dt, c) {
    const T = TUNING;
    const rail = this.rail;
    const released = !c.jump && (this.jumpHeld || c.jumpTap);
    const hopping = this.railHopY > 0;
    const slide = Math.abs(Math.sin(this.railOrient)) > 0.7;
    if (!hopping) {
      if (slide) this.railInfo.board += dt;
      else this.railInfo.fifty += dt;
    }
    this.railTime += dt;
    if (!hopping) {
      const friction = rail.feature?.friction ?? (rail.kind === 'box' ? T.skateLedgeFriction : T.skateRailFriction);
      this.railSpeed = Math.max(0, this.railSpeed + (-T.gravity * rail.dir.y - friction * (slide ? 1.3 : 1)) * dt);
    }
    this.railS += this.railSpeed * dt;
    this._railSnap = approach(this._railSnap, 0, dt * 1.2);
    this._skateRailBalance = damp(this._skateRailBalance, hopping || c.jump || released ? 0 : c.steer, 5, dt);
    this.lean = damp(this.lean, -this._skateRailBalance * 0.18, 10, dt);
    if (hopping && !this._updateSkateRailHop(dt, c)) return;
    this._placeOnRail(rail);

    const canPop = !rail.next && rail.len - this.railS <= Math.max(0.18, this.railSpeed * 0.15);
    if (c.jump) {
      this.charge = Math.min(1, this.charge + dt / T.chargeTime);
      if (canPop) this._wind = damp(this._wind || 0, c.steer, 7, dt);
    }
    if (released && !hopping) {
      if (canPop) this._railExitPop = { charge: this.charge, steer: c.steer };
      else if (this.railS < rail.len) {
        this.railHopY = 0.001;
        this.railHopV = 2.15 + this.charge * 0.95;
        this._railHopTurned = false;
        this._popExt = 0.4 + this.charge * 0.6;
        this.events.push({ type: 'railHop', kind: rail.kind, charge: this.charge });
      }
      this.charge = 0;
    }
    if (!this.railHopY && (Math.abs(this._skateRailBalance) > 0.68 || this.railSpeed < 0.45)) {
      const side = Math.sign(this._skateRailBalance || this.railOff || 1);
      this._leaveRail(0, false);
      this.vel.addScaledVector(this._right.set(-rail.dir.z, 0, rail.dir.x).normalize(), side * 1.25);
      return;
    }
    if (this.railS < rail.len) return;
    if (!rail.next) {
      const pop = this._railExitPop ?? (c.jump ? { charge: this.charge, steer: c.steer } : null);
      if (pop && !this.railHopY) {
        this._leaveRail(1.75 + pop.charge * 0.9, true);
        this.vel.addScaledVector(this._right.set(-rail.dir.z, 0, rail.dir.x).normalize(), pop.steer * 1.25);
      } else this._leaveRail(0, true);
      return;
    }
    this.railS -= rail.len;
    this.rail = rail.next;
    this.railSpeed *= Math.max(0, rail.dir.dot(this.rail.dir));
    const heading = Math.atan2(-this.rail.dir.x, -this.rail.dir.z);
    this.visYaw += wrapAngle(this.heading - heading);
    this.heading = heading;
    this._placeOnRail(this.rail);
  }

  _updateSkateRailHop(dt, c) {
    const g = TUNING.gravity;
    this.railHopV -= g * dt;
    this.railHopY += this.railHopV * dt;
    const left = (this.railHopV + Math.sqrt(this.railHopV ** 2 + 2 * g * Math.max(0, this.railHopY))) / g;
    if (!this._railHopTurned && Math.abs(c.steer) > 0.35 && left > 0.23) {
      this._railTurnDir = -Math.sign(c.steer);
      this.railTarget += this._railTurnDir * Math.PI / 2;
      this._railHopTurned = true;
      this.railInfo.turned++;
      this.events.push({ type: 'railSwap', kind: this.rail.kind });
    }
    this.railOrient = approach(this.railOrient, this.railTarget, 8 * dt);
    const grabMode = c.grabMode ?? c.slide;
    const queued = SKATE_FLIPS[this._queuedFlip?.slot];
    if (queued && !this.flipTrick && queued.T > left) this._queuedFlip = null;
    this._updateSkateFlip(dt, grabMode, null, this.railInfo.grabs, null);
    this.grab = grabMode && !this.flipTrick && left > 0.065 && c.grab ? 'grab-' + c.grab : null;
    if (this.grab) this.railInfo.grabs[this.grab] = (this.railInfo.grabs[this.grab] || 0) + dt;
    if (this.railHopY > 0) return true;
    this.railHopY = 0;
    this.grab = null;
    if (this.flipTrick) {
      this._placeOnRail(this.rail);
      this._crash('flip', { impact: Math.max(0, -this.railHopV) });
      return false;
    }
    this.railHopV = 0;
    this.landSquash = 0.35;
    const pose = this._poseVel || (this._poseVel = {});
    pose.crouch = (pose.crouch || 0) + 2.5;
    this.events.push({ type: 'railHopLand', kind: this.rail.kind });
    return true;
  }

  _placeOnRail(rail) {
    this.pos.copy(rail.a).addScaledVector(rail.dir, this.railS);
    const side = this.railOff + this._railSnap;
    if (side) {
      const scale = side / (Math.hypot(rail.dir.x, rail.dir.z) || 1);
      this.pos.x -= rail.dir.z * scale;
      this.pos.z += rail.dir.x * scale;
    }
    this.pos.y += this._railSnapY + this.railHopY;
    this.vel.copy(rail.dir).multiplyScalar(this.railSpeed);
    this.vel.y += this.railHopV;
  }

  _leaveRail(hop, clean) {
    const T = TUNING;
    this._popSkiLead = 0;
    if (hop > T.railHop + 0.1) this._popSpread = 1;   // Pop vom Ende: Ski gehen kurz auseinander
    const r = this.rail;
    const info = this.railInfo;
    this.events.push({
      type: 'railOff',
      kind: r.kind,
      time: this.railTime,
      dist: (r.s0 || 0) + Math.min(this.railS, r.len),
      len: r.total || r.len,
      part: r.part || 0,
      clean,
      ...info,
    });
    // Restdrehung als visuellen Versatz mitnehmen. Für den Trick bleibt die
    // gewählte Rail-Stellung der Ausgangswinkel des Spins.
    const orient = wrapAngle(this.railTarget);
    this.visYaw += wrapAngle(this.railOrient - orient);
    this.visPitch += this.railPress * 0.24;
    this.vel.copy(r.dir).multiplyScalar(this.railSpeed);
    const wasHopping = this.railHopY > 0;
    const boardFlip = wasHopping ? this.flipTrick : null;
    this.vel.y += hop + (this.railHopV || 0);   // mitten im Rail-Sprung: Schwung mitnehmen
    this.railHopY = 0;
    this.railHopV = 0;
    this._railSnap = 0;
    this._railSnapV = 0;
    this._railSnapY = 0;
    this.rail = null;
    this.railInfo = null;
    this.railOrient = 0;
    this.railTarget = 0;
    this.railPress = 0;
    this.charge = 0;
    // dieselbe Rail gesperrt, bis man über ihr Ende hinaus ist (früher Absprung:
    // nicht im Fallen nochmal auf dasselbe Stück einrasten)
    let rest = Math.max(0, r.len - this.railS);
    const chain = new Set([r]);
    for (let n = r.next; n; n = n.next) { rest += n.len; chain.add(n); }
    this._railCooldown = Math.max(0.5, rest / Math.max(0.5, this.railSpeed) + 0.2);
    this._lastRail = r;
    this._lastChain = chain;
    this._takeoff(!LINE.skate || hop > 0 || wasHopping);
    this.flipTrick = boardFlip;
    // Die Rail-Stellung bleibt bis zur eigenen Lenkeingabe erhalten.
    this.spin = orient;
    this._spinStart = orient;
    if (!LINE.skate) this.spinVel = 0;
  }

  /** Steckt der Fahrer in einem Feature-Modell (Kicker-Rampe, Box, Absprunghügel)? */
  _insideFeature(x, z, feetY) {
    const top = feetY + 8;
    this._ray.set(this._tmp.set(x, top, z), DOWN);
    this._ray.far = 8 - (LINE.skate ? 0.13 : 0.22);            // Stufen bis 22 cm fährt man hoch, alles darüber ist Wand
    const hits = this._ray.intersectObjects(this.park.colliders, false);
    if (!hits.length) return false;
    // in der Luft knapp unter der Oberkante einer Box/Tube: keine Wand – man rastet ein
    if (this.state === 'air') {
      return hits.some((h) => {
        const f = h.object.userData.feature;
        const jib = f && (f.type === 'box' || f.type === 'tube' || f.type === 'rail');
        return !(jib && h.point.y < feetY + (LINE.skate ? 0.14 : 0.45));
      });
    }
    return true;
  }

  /**
   * Features sind fest: Kicker, Boxen, Rampen und Rails kann man nicht
   * durchfahren. Von der Seite oder von unten: abprallen bzw. entlang
   * rutschen; mit viel Tempo frontal: Sturz. Rückgabe: Aufpralltempo.
   */
  _featureWalls(dt) {
    if (this.state !== 'ground' && this.state !== 'air') return 0;
    let impact = 0;
    const px = this.pos.x - this.vel.x * dt;   // Position vor diesem Schritt
    const pz = this.pos.z - this.vel.z * dt;
    // Modelle (per Strahl von oben)
    if (this._insideFeature(this.pos.x, this.pos.z, this.pos.y)) {
      // nur eine Achse zurücknehmen, wenn das reicht (entlang der Wand rutschen)
      if (!this._insideFeature(px, this.pos.z, this.pos.y)) {
        impact = Math.abs(this.vel.x); this.pos.x = px; this.vel.x = 0;
      } else if (!this._insideFeature(this.pos.x, pz, this.pos.y)) {
        impact = Math.abs(this.vel.z); this.pos.z = pz; this.vel.z = 0;
      } else {
        impact = Math.hypot(this.vel.x, this.vel.z);
        this.pos.x = px; this.pos.z = pz; this.vel.x = 0; this.vel.z = 0;
      }
    }
    // Rails und Tubes (Linien ohne Modell-Kollision): Körper gegen das Rohr
    for (const r of this.park.rails) {
      if (r.kind === 'box') continue;    // Boxen sind Modelle (oben)
      const ap = this._tmp.subVectors(this.pos, r.a);
      const s = Math.max(0, Math.min(r.len, ap.dot(r.dir)));
      const qx = r.a.x + r.dir.x * s;
      const qy = r.a.y + r.dir.y * s;
      const qz = r.a.z + r.dir.z * s;
      // Rohr zwischen Füssen und Kopf? (darüber: Einrasten oder Drüberspringen)
      if (this.pos.y > qy - 0.08 || this.pos.y < qy - 1.7) continue;
      // in der Luft knapp unter der Oberkante: keine Wand – man rastet ein
      if (this.state === 'air' && this.pos.y > qy - (LINE.skate ? 0.14 : 0.75)) continue;
      const rad = (r.kind === 'tube' ? Math.max(0.2, (r.feature.width || 0.4) / 2) : 0.07) + 0.3;
      let dx = this.pos.x - qx;
      let dz = this.pos.z - qz;
      const dist = Math.hypot(dx, dz);
      if (dist >= rad) continue;
      if (dist < 1e-4) { dx = -r.dir.z; dz = r.dir.x; } else { dx /= dist; dz /= dist; }
      this.pos.x = qx + dx * rad;
      this.pos.z = qz + dz * rad;
      const vn = this.vel.x * dx + this.vel.z * dz;
      if (vn < 0) {
        // in der Luft nur abprallen (kein Sturz „Too hard“), am Boden frontal: Sturz
        if (this.state === 'ground') impact = Math.max(impact, -vn);
        this.vel.x -= dx * vn;
        this.vel.z -= dz * vn;
      }
    }
    return impact;
  }

  _keepInBounds(dt = 1 / 120) {
    const incomingYaw = LINE.skate && this.speed > 0.1 ? Math.atan2(-this.vel.x, -this.vel.z) : this.heading;
    // Features sind fest
    const bump = this._featureWalls(dt);
    if (bump > TUNING.wallCrash) {
      this._crash('aufprall', { impact: bump }, incomingYaw);
      return;
    }
    // Gebäude sind fest: abprallen, bei viel Tempo Sturz
    const hit = this.park.collide ? this.park.collide(this.pos, this.vel) : 0;
    if (hit > TUNING.wallCrash && (this.state === 'ground' || this.state === 'air')) {
      this._crash('aufprall', { impact: hit }, incomingYaw);
      return;
    }
    // Neben der Piste: Tiefschnee bremst sanft (pro Sekunde, nicht pro Schritt),
    // am Waldrand wird man weich abgefangen – ohne Umdrehen
    const d = this.d;
    const cx = this.park.centerX(d);
    const u = this.pos.x - cx;
    const half = this.park.halfAt(d);
    const deep = Math.abs(u) - half;
    if (!LINE.skate && deep > 0 && this.state === 'ground') {
      const sp = this.vel.length();
      const decel = Math.min(TUNING.deepSnow, deep * 0.6) * dt;
      if (sp > 0.01) this.vel.multiplyScalar(Math.max(0, sp - decel) / sp);
    }
    const m = half + TUNING.offPiste;
    if (Math.abs(u) > m) {
      this.pos.x = cx + Math.sign(u) * m;
      // nur den Anteil nach aussen wegnehmen, Tempo entlang der Piste bleibt
      if (Math.sign(this.vel.x) === Math.sign(u)) this.vel.x = 0;
    }
  }

  /**
   * Rand-Hilfe: nur wer ohne Lenkung bis an den Pistenrand kommt, wird sanft
   * zurück zur Piste gedreht. Auf der Piste selbst lenkt nichts ausser dir.
   */
  _pisteAssist(dt, c) {
    if (c.steer !== 0 || this.speed < 2) return;
    const d = this.d;
    const park = this.park;
    const u = this.pos.x - park.centerX(d);
    const edge = Math.abs(u) - (park.halfAt(d) - 1.5);
    if (edge <= 0) return;
    const look = 15;
    const tx = park.centerX(d + look) + u - Math.sign(u) * Math.min(Math.abs(u), edge * 1.5 + 2);
    const want = Math.atan2(-(tx - this.pos.x), look);
    const err = wrapAngle(want - this.heading);
    const rate = TUNING.pisteAssist * Math.min(1, edge / 4);
    this.heading += Math.sign(err) * Math.min(Math.abs(err), rate * dt);
  }

  // ------------------------------------------------------------------------
  // Darstellung: Ausrichtung + Pose
  // ------------------------------------------------------------------------

  _updateVisual(dt, c) {
    const rig = this.rig;
    rig.root.position.copy(this.pos);
    const footBrake = SKATE && this.state === 'ground' && !c.jump ? this.braking : 0;
    const pushing = SKATE && this.state === 'ground' && this.poling;
    rig.skatePushBlend = damp(rig.skatePushBlend, pushing ? 1 : footBrake, 8, dt);
    if (this.state !== 'ground' || rig.skatePushBlend < 0.005) rig.skatePushBlend = 0;
    rig.skatePush = rig.skatePushBlend > 0 ? (rig.goofy !== this.switch ? 'L' : 'R') : null;
    rig.pushBoardY = null;
    if (SKATE && !rig.boardHeld) {
      const side = rig.goofy ? 1 : -1;
      rig.body.rotation.y = side * Math.PI / 2 * (1 - rig.skatePushBlend * (this.switch ? -1 : 1));
      // Shift the hips over the planted foot in the board's frame.
      rig.body.position.x = -side * 0.13 * rig.skatePushBlend;
    }
    // Skate-Flip: Brett dreht unter den Füssen (snowboard.js applyBoardFlip)
    if (this.flipTrick && (this.state === 'air' || (this.state === 'rail' && this.railHopY > 0))) {
      const fs = rig.flipState || (rig.flipState = {});
      fs.p = this.flipTrick.t / this.flipTrick.T;
      fs.roll = this.flipTrick.roll;
      fs.yaw = this.flipTrick.yaw;
      fs.goofy = rig.goofy !== this.switch;
      fs.reversed = rig.deckReversed;
    } else rig.flipState = null;

    if (this.state === 'crash') {
      if (this._looseBoard) rig.root.worldToLocal(rig.board.position.copy(this._looseBoard.pos));
      this._updateCrashVisual(dt);
      return;
    }
    rig.pivot.position.set(0, PIVOT_Y, 0);

    const onRail = this.state === 'rail';
    // Auf Rail/Box: senkrecht zur Gleitlinie stehen (Ski liegen auf der
    // geneigten Box/Rail auf, statt waagrecht hineinzuragen)
    let upTarget = this.state === 'ground' ? this.normal : this.state === 'air' && this._airUp ? this._airUp : UP;
    if (onRail && this.rail) {
      const d = this.rail.dir;
      upTarget = this._railUp.copy(UP).addScaledVector(d, -d.y).normalize();
    }
    this._smoothUp.lerp(upTarget, 1 - Math.exp(-dt * (onRail ? 30 : 20))).normalize();
    const qAlign = this._q.setFromUnitVectors(UP, this._smoothUp);
    // Hangneigung um die Füsse kippen, nicht um die Hüfte: sonst rutschen die
    // Ski am steilen Hang ~40 cm hangaufwärts und stecken bis 12 cm im Schnee
    rig.pivot.position.copy(_footAlign.set(0, PIVOT_Y, 0).applyQuaternion(qAlign));

    // Eine Landedrehung läuft ohne Überschwingen bis zur gewählten Stellung.
    // Kleine Haltungsversätze und die Neigung federn weiter weich ab.
    {
      if (this._landingTurn) {
        // ruhig ausdrehen (Wunsch des Besitzers: nicht ruckartig eine halbe Drehung)
        const rate = Math.min(TUNING.landSpinMax * 0.6, (0.9 + Math.abs(this.visYaw) * 3) * TUNING.landSpinSpeed);
        this.visYaw = approach(this.visYaw, 0, rate * dt);
        this._landingTurn = this.visYaw !== 0;
      } else {
        const w = Math.abs(this.visYaw) > 0.5 ? 7 : 9;
        this._visYawVel = (this._visYawVel || 0) + (-w * w * this.visYaw - 2 * 0.95 * w * (this._visYawVel || 0)) * dt;
        this.visYaw += this._visYawVel * dt;
      }
      const wp = 9;
      this._visPitchVel = (this._visPitchVel || 0) + (-wp * wp * this.visPitch - 2 * 0.95 * wp * (this._visPitchVel || 0)) * dt;
      this.visPitch += this._visPitchVel * dt;
    }

    // Bremsen: Ski quer zur Fahrt (Hockey-Stop)
    // Seite beim Bremsbeginn festlegen und behalten (vorher folgte sie der
    // Kurvenlage: geradeaus schwankt die um 0 → Ski sprangen auf die andere Seite)
    if (this.braking < 0.02) this._brakeSide = 0;
    else if (!this._brakeSide) this._brakeSide = Math.abs(this.lean) > 0.08 ? Math.sign(this.lean) : (this._lastBrakeSide || 1);
    if (this._brakeSide) this._lastBrakeSide = this._brakeSide;
    const skidYaw = this.braking * (LINE.skate ? 0.12 : 1.15) * (this._brakeSide || this._lastBrakeSide || 1);
    // Eindrehen beim Laden: Hüfte und Ski drehen schon etwas in die Drehrichtung
    // nach dem Pop (Ladung schon 0) bis zum Abheben weiter eingedreht bleiben
    const windYaw = this.state === 'ground' ? -(this._wind || 0) * ease(Math.max(this.charge, this._popPend ? this._lastPopCharge || 0 : 0)) * 0.22 : 0;
    const butterYaw = this.state === 'ground' && this.butter ? this.butter.yaw : 0;
    // Quer-Stellen (Bremsen) und Eindrehen (Pop laden) weich ein- und ausblenden:
    // beim Pop fiel das Eindrehen sonst in einem Bild auf 0 (Ruck beim Spin-Absprung)
    this._skidVis = damp(this._skidVis ?? 0, skidYaw, 11, dt);
    this._windVis = damp(this._windVis ?? 0, windYaw, 14, dt);
    const yaw = this.heading + (this.switch ? Math.PI : 0) + this.spin + this.visYaw + this._skidVis + this._windVis + butterYaw + (onRail ? this.railOrient : 0);

    // Snowboard: am Boden (oder auf der Rail) liegt das Board auf – siehe placeBoard
    rig.boardGround = this.state === 'ground' || (this.state === 'rail' && !(this.railHopY > 0));
    const q = rig.pivot.quaternion;
    q.copy(qAlign);
    q.multiply(this._q2.setFromAxisAngle(UP, yaw));
    // Butter: ganzer Fahrer kippt auf Spitze (Enden hoch) bzw. Ende
    const bt = this.state === 'ground' && this.butter ? this.butter : null;
    const olliePitch = LINE.skate && this.state === 'air' && this.popped && this._spinStart == null
      ? -0.23 * (this.switch ? -1 : 1) * Math.sin(Math.PI * Math.min(1, this.airTime / 0.20)) : 0;
    const butterPitch = bt ? bt.end * bt.press * (LINE.skate ? 0.105 : TUNING.butterPitch) : 0;
    if (LINE.skate && bt) {
      const contactZ = this._manualAxleZ(bt.end);
      this._tmp.set(0, -PIVOT_Y, contactZ).applyQuaternion(q);
      q.multiply(this._q2.setFromAxisAngle(AXIS_X, -(this.flip + this.visPitch + butterPitch)));
      this._tmp2.set(0, -PIVOT_Y, contactZ).applyQuaternion(q);
      rig.pivot.position.add(this._tmp).sub(this._tmp2);
    } else q.multiply(this._q2.setFromAxisAngle(AXIS_X, -(this.flip + this.visPitch + butterPitch + olliePitch)));
    // angezeigte Kurvenlage (geglättet, in der Luft gegen 0) – springt bei der Landung nie
    const leanTarget = this.state === 'ground' || (onRail && LINE.skate) ? this.lean * (this.switch ? -1 : 1) : 0;
    this._visLean = damp(this._visLean ?? 0, leanTarget, 9, dt);
    // in der Luft klingt die Kurvenlage weich aus (vorher fiel sie beim Abheben
    // in einem Bild weg: Ruck von über 20° beim Absprung aus einer Kurve)
    const leanAir = (this.state === 'air' || this.state === 'rail') && Math.abs(this._visLean) > 1e-3;
    if (this.state === 'ground' || leanAir) {
      // Kurvenlage: um die Füsse kippen (nicht um die Hüfte), damit die Ski
      // in der Spur bleiben und der Körper sich nach innen legt
      this._tmp.set(0, -PIVOT_Y, 0).applyQuaternion(q);
      // Snowboard: Kurvenlage geht direkt auf die Kante des Boards → weniger stark kippen
      // angezeigte Kurvenlage geglättet: springt nie (z. B. bei der Landung)
      q.multiply(this._q2.setFromAxisAngle(AXIS_Z, this._visLean * (rig.isBoard ? BOARD_LEAN : SKI_LEAN_VIS)));
      const feet = this._tmp2.set(0, -PIVOT_Y, 0).applyQuaternion(q);
      rig.pivot.position.add(this._tmp).sub(feet);
    }
    // Der Kontakt der Ski mit dem Gelände begrenzt die nötige Anhebung.
    // Die zusätzliche Bewegung der Hüfte baut sich auch beim Aufsetzen weich auf.
    const pitchLift = this.state === 'ground' ? Math.min(0.12, 0.4 * Math.abs(this.visPitch)) : 0;
    this._pitchLift = onRail ? 0 : damp(this._pitchLift, pitchLift, 14, dt);
    rig.pivot.position.addScaledVector(this._smoothUp, this._pitchLift);
    if (onRail) {
      // Press: Körper kippt über die Skispitzen (Nose) oder die Enden (Tail)
      q.multiply(this._q2.setFromAxisAngle(AXIS_X, -this.railPress * 0.24));
      // Beim Drehen auf der Rail ein kleiner Hüpfer
      const turning = Math.min(1, Math.abs(this.railTarget - this.railOrient) / (Math.PI / 2));
      // Press: um das aufliegende Skiende kippen statt um die Hüfte – den
      // Körper so weit anheben, dass das tiefere Skiende auf der Rail bleibt
      const pa = Math.abs(this.railPress * 0.24);
      const pressLift = PIVOT_Y * (1 - Math.cos(pa)) + 0.86 * Math.sin(pa);
      rig.pivot.position.y = PIVOT_Y + Math.sin(turning * Math.PI) * 0.12 + pressLift;
      if (LINE.skate && this.rail.kind !== 'box') {
        const sliding = Math.abs(Math.sin(this.railOrient)) > 0.7;
        const depth = sliding ? Math.max(0.04, (rig.board.userData.deckTop ?? 0.10) - 0.016) : 0.035;
        rig.pivot.position.y -= depth;
      }
    }

    // Aufstehen nach einem Sturz: aus der Liegelage weich in die Fahrhaltung
    if (this._getUp) {
      const gu = this._getUp;
      gu.t += dt;
      const k = ease(Math.min(1, gu.t / GETUP_T));
      q.slerpQuaternions(gu.q, q.clone(), k);
      // liegend lag die Figur tiefer: Höhenunterschied mit ausblenden (kein Sprung)
      if (gu.dy == null) gu.dy = gu.rootY - rig.root.position.y;
      rig.pivot.position.lerpVectors(gu.p, rig.pivot.position.clone(), k);
      rig.pivot.position.y += gu.dy * (1 - k);
      if (gu.t >= GETUP_T || this.state !== 'ground') this._getUp = null;
    }

    this.landSquash = damp(this.landSquash, 0, 6, dt);
    // Landungs-Feder: einfedern, dann leicht nachschwingend wieder aufrichten
    {
      const h = Math.min(dt, 1 / 30);
      const ab = this._abs || 0;
      let av = this._absV || 0;
      // weicher und langsamer (Wunsch des Besitzers: vorher so schnell, dass man es kaum sah)
      av += (-28 * ab - 8 * av) * h;
      this._abs = this.state === 'ground' ? THREE.MathUtils.clamp(ab + av * h, -0.2, 1) : 0;
      this._absV = this.state === 'ground' ? av : 0;
    }
    const railHop = this.state === 'rail' && this.railHopY > 0;
    this._popExt = this.state === 'air' || railHop ? damp(this._popExt || 0, 0, railHop ? 7 : 5.5, dt) : 0;   // Strecken hält etwas länger (sichtbar)
    const tuckGoal = !SKATE && this.state === 'ground' && !this.butter && !this.poling && c.pitch > 0.3;
    this._tuckPose = damp(this._tuckPose, tuckGoal ? 1 : 0, 9, dt);
    this._rideLoad = damp(this._rideLoad, this.state === 'ground' ? this._load || 0 : 0, 9, dt);
    this.rig.armFree = 0;   // nur die Hocke gibt die Arme frei (unten)
    let target = basePose();
    if (this.state === 'ground' && this.poling && this.rig.isBoard) {
      // Snowboard: ohne Stöcke anschieben (snowboard.js)
      boardPushPose(this.poleT, target, rig.skatePush);
    } else if (this.state === 'ground' && this.poling) {
      polePose(this.poleT, target);
      // ohne Stöcke (Locker → Poles Off): gleicher Anschub, aber die Arme
      // bleiben ruhig in der Fahrhaltung (kein Stockschub ins Leere)
      if (this.rig.noPoles) {
        target.lsx = RIDE_POSE.sx; target.lsz = -RIDE_POSE.sz; target.lel = RIDE_POSE.el;
        target.rsx = RIDE_POSE.sx + 0.05; target.rsz = RIDE_POSE.sz; target.rel = RIDE_POSE.el;
      }
    } else if (this.state === 'ground') {
      const tuck = this._tuckPose;
      // Pop aufladen: tief in die Knie, Oberkörper nach vorne, Arme vor –
      // voll geladen leichtes Zittern in den Beinen
      const ch = ease(this.charge);
      // Freestyle-Haltung: locker in den Knien, Hüfte über den Füssen, Hände
      // tief und etwas seitlich, Stöcke ziehen nach hinten
      // Gas (Tuck): nicht so tief in die Knie, Hände auf die Knie (Wunsch des Besitzers)
      // Freestyle: lockere Knie statt tiefer Renn-Hocke, in der Kurve nur etwas tiefer
      const sq = this.landSquash;
      // aufrecht: nur leicht in den Knien (Vorlage des Besitzers), in der Kurve etwas tiefer
      const rideCrouch = lerp(0.2 + Math.abs(this._visLean) * 0.16, TUCK_CROUCH, tuck);   // Hocke: Knie wie bisher, nur der Oberkörper ist neu (Vorlage des Besitzers)
      target.crouch = Math.max(ch * POP_CROUCH, Math.min(0.95, rideCrouch + sq * 0.32));   // Landung: nur leicht in die Knie (Wunsch des Besitzers)
      if (this.charge >= 1) target.crouch -= Math.abs(Math.sin(performance.now() / 45)) * 0.04;
      // Freestyle-Haltung: Knie gebeugt, Oberkörper aufrecht und locker,
      // Arme tief und weg vom Körper, Stöcke nach hinten gezogen
      // Freestyle-Stance: Oberkörper leicht vor, Hände vorne über den Knien,
      // Ellbogen locker gebeugt, Stöcke ziehen flach nach hinten
      target.lean = lerp(RIDE_POSE.lean + ch * 0.3, 0.62, tuck * (1 - ch * 0.6));   // Oberkörper vor, Rücken rund (beim Laden etwas auf)
      target.lsx = RIDE_POSE.sx; target.lsz = -RIDE_POSE.sz; target.lel = RIDE_POSE.el;
      target.rsx = RIDE_POSE.sx + 0.05; target.rsz = RIDE_POSE.sz; target.rel = RIDE_POSE.el;
      target.poleOff = RIDE_POSE.pole;
      if (ch > 0) {
        // Pop laden (Wunsch des Besitzers, nicht robotisch): Hände an die Seite, leicht
        // Ellbogen locker; Ski bleiben zusammen (nur mit A/D auseinander)
        // Hände an der Hüfte, aber nah am Körper (Wunsch des Besitzers)
        target.lsx = lerp(target.lsx, 0.17, ch); target.rsx = lerp(target.rsx, 0.17, ch);
        target.lsz = lerp(target.lsz, -0.24, ch); target.rsz = lerp(target.rsz, 0.24, ch);
        target.lel = lerp(target.lel, 0.45, ch); target.rel = lerp(target.rel, 0.45, ch);
        target.poleOff = lerp(target.poleOff, -0.9, ch);
      }
      // Hände gleiten vor die Knie und beim Loslassen zurück zur Fahrhaltung.
      // Hocke (Vorlage des Besitzers): Arme nach vorne und seitlich, Ellbogen
      // stark gebeugt und nach aussen, Hände vor dem Bauch
      // Hände vor dem Körper auf den Knien, Ellbogen leicht nach aussen (Vorlage des Besitzers)
      // Pop laden aus der Hocke: Hände lösen sich weich von den Knien und gehen an die Seite
      const tuckArm = tuck * (1 - ch);
      target.lsx = lerp(target.lsx, 0.62, tuckArm); target.rsx = lerp(target.rsx, 0.62, tuckArm);
      target.lsz = lerp(target.lsz, 0.26, tuckArm); target.rsz = lerp(target.rsz, -0.26, tuckArm);   // Arme nach innen, vor den Körper
      target.lel = lerp(target.lel, 0.55, tuckArm); target.rel = lerp(target.rel, 0.55, tuckArm);
      this.rig.armFree = tuckArm;
      target.poleOff = lerp(target.poleOff, TUCK_POLE, tuck);   // Stöcke flach nach hinten, aussen am Körper vorbei
      target.twist = lerp(-0.06, 0, tuck) - this.braking * 0.5;   // Hocke: Schultern gerade, beide Hände gleich auf den Knien
      // Ausholen: beim Aufladen mit A/D drehen die Schultern gegen die
      // spätere Drehrichtung (Wind-up), beim Pop löst sich das in den Spin
      // Eindrehen: Schultern und Arme gegen die Drehrichtung aufziehen, Hüfte
      // und Ski drehen schon leicht mit (siehe _windYaw) – beim Pop löst sich
      // die Spannung in den Spin
      // (Drehung um die Hochachse: gleiche Richtung vorwärts wie switch)
      const wind = (this._wind || 0) * ch;
      if (Math.abs(wind) > 0.01) {
        target.twist += wind * WIND_TWIST;
        // Arme holen aus: der Arm auf der Drehseite schwingt quer vor die
        // Brust, der andere weit nach hinten-aussen (wie vor einem echten Spin)
        const wR = Math.max(0, wind);   // Spin nach rechts: rechter Arm vor die Brust
        const wL = Math.max(0, -wind);  // Spin nach links: linker Arm vor die Brust
        // nur angedeutet (Wunsch des Besitzers: Arme nicht übertreiben)
        const aR = wR * 0.45, aL = wL * 0.45;
        target.rsx = lerp(target.rsx, 1.0, aR); target.rsz = lerp(target.rsz, -0.15, aR); target.rel = lerp(target.rel, 1.1, aR);
        target.lsx = lerp(target.lsx, -0.6, aR); target.lsz = lerp(target.lsz, -0.75, aR); target.lel = lerp(target.lel, 0.35, aR);
        target.lsx = lerp(target.lsx, 1.0, aL); target.lsz = lerp(target.lsz, 0.15, aL); target.lel = lerp(target.lel, 1.1, aL);
        target.rsx = lerp(target.rsx, -0.6, aL); target.rsz = lerp(target.rsz, 0.75, aL); target.rel = lerp(target.rel, 0.35, aL);
        target.poleOff = lerp(target.poleOff, -1.2, Math.abs(wind));
        target.crouch += Math.abs(wind) * 0.08;
        // Ski gehen beim Eindrehen auseinander (breiter Stand für den Absprung)
        if (!this.rig.isBoard) target.stance = (target.stance || 0) + Math.abs(wind) * 0.06;   // nur leicht, aber sichtbar
      }
      target.edge = this.edge;
      // Carven: innerer Arm geht tiefer (Stockeinsatz), äusserer öffnet sich
      const l = THREE.MathUtils.clamp(this._visLean / 0.5, -1, 1);
      const carvePose = THREE.MathUtils.smoothstep(Math.abs(this._visLean), 0.025, 0.23) * (1 - tuck);
      target.lsx = lerp(target.lsx, RIDE_POSE.sx - 0.12 + Math.max(0, l) * 0.25, carvePose);
      target.rsx = lerp(target.rsx, RIDE_POSE.sx - 0.07 + Math.max(0, -l) * 0.25, carvePose);
      target.lsz -= Math.max(0, -l) * 0.25 * carvePose;
      target.rsz += Math.max(0, l) * 0.25 * carvePose;
      target.twist += l * 0.12 * carvePose;
      // Landung: Skispitzen werden kurz in den Schnee gedrückt (links/rechts leicht verschieden)
      if (!rig.isBoard && sq > 0.03) {
        target.skiPL -= sq * 0.1; target.skiPR -= sq * 0.07;
        target.footL += sq * 0.04; target.footR -= sq * 0.03;
      }
      // Landung abfedern: Oberkörper geht mit nach vorne, Hände vor den Körper
      if (sq > 0.05) {
        const balance = sq * (1 - tuck);
        // Landung (Wunsch des Besitzers): Arme kaum, Oberkörper geht etwas ein, Ski gehen auseinander
        target.lean += balance * 0.3;
        target.lsx = lerp(target.lsx, 0.45, balance * 0.4); target.rsx = lerp(target.rsx, 0.45, balance * 0.4);
        if (!this.rig.isBoard) target.stance = (target.stance || 0) + sq * 0.12;
      }
      // Switch (rückwärts): aufrecht und locker wie ein Freestyler, nicht in
      // der Hocke; Oberkörper leicht in Fahrtrichtung gedreht, Blick über die Schulter
      // Auch mit Gas (W) bleibt man switch aufrecht, nur leicht mehr in den Knien
      // (Wunsch des Besitzers) – keine tiefe Hocke rückwärts
      if (this.switch && !this.rig.isBoard) {
        target.crouch = Math.max(0.26 + Math.abs(this.lean) * 0.2 + tuck * 0.1, ch * POP_CROUCH, this.landSquash);
        target.lean = 0.08 + tuck * 0.06 + ch * 0.45;
        target.twist += 0.76;
        if (ch === 0) { target.lsx = 0.1; target.lsz = -0.45; target.lel = 0.45; target.rsx = 0.28; target.rsz = 0.36; target.rel = 0.6; target.poleOff = -0.5; }
        // Ski versetzt (Wunsch des Besitzers): der Ski auf der Blickseite führt
        // in Fahrtrichtung (= im Körper nach hinten), der andere bleibt zurück
        target.footL -= SWITCH_LEAD; target.footR += SWITCH_LEAD * 0.4;
      }
      // Snowboard: locker, nicht tief in den Knien (Wunsch des Besitzers)
      // (gilt normal und switch: auf dem Board fährt man switch gleich, nur der Blick dreht)
      if (this.rig.isBoard) {
        target.crouch = Math.max(0.36 + Math.abs(this.lean) * 0.2 + tuck * 0.1, ch * 0.9, this.landSquash);
        target.lean = 0.14 + tuck * 0.08 + ch * 0.45;
      }
      // Landung abfedern (Feder): in die Knie, Oberkörper nach vorne, Hände vor
      // zum Ausbalancieren – beim Nachschwingen kurz etwas aufrechter
      const ab = this._abs || 0;
      if (Math.abs(ab) > 0.005) {
        target.crouch = Math.min(1.15, target.crouch + ab * 0.32);   // Landung: etwas in die Knie (Wunsch des Besitzers)
        target.lean += ab * 0.35;
        // Ski gehen beim Einfedern etwas auseinander (Board: nur einfedern, dafür tiefer)
        if (this.rig.isBoard) {
          target.crouch = Math.min(1.2, target.crouch + Math.max(0, ab) * 0.45);
          target.lean += Math.max(0, ab) * 0.2;
        } else {
          target.stance = (target.stance || 0) + Math.max(0, ab) * 0.4;
          target.skiSplay = (target.skiSplay || 0) + Math.max(0, ab) * 0.03;
        }
        target.lsx += ab * 0.12; target.rsx += ab * 0.12;   // Arme nur leicht mit
        target.lel += Math.max(0, ab) * 0.08; target.rel += Math.max(0, ab) * 0.08;
      }
      // --- Körper-Dynamik: der Körper reagiert auf die Kräfte, statt eine
      // feste Pose zu halten
      const leanL = this._visLean;
      // Angulation: Beine und Ski legen sich in die Kurve, Hüfte geht nach
      // innen, Oberkörper und Kopf bleiben ruhiger (nicht wie ein Brett)
      // halber Abstand der Füsse (Hüftbreite + Spreizung)
      const footW = (this.rig.legs.R.hip.position.x - this.rig.legs.L.hip.position.x) / 2 + (this.rig.legLen || 0.88) * Math.sin(HIP_SPREAD);
      // Freestyle: wenig Angulation, Oberkörper ruhig und fast aufrecht, Kopf waagrecht
      target.legDiff = footW * Math.sin(leanL * SKI_LEAN_VIS) * 0.8;
      target.roll = -leanL * 0.2;
      target.headRoll = -leanL * 0.32;
      // Einfedern in Mulden/Kicker-Radius, Strecken über Kuppen
      const load = THREE.MathUtils.clamp(this._rideLoad / TUNING.gravity, -0.6, 1.6);
      target.crouch += load * (load > 0 ? 0.2 : 0.16);   // Freestyle: weniger tief einfedern
      // Landung nicht übertreiben (Wunsch des Besitzers): Knie höchstens halb tief (ausser Pop laden)
      if (!this.rig.isBoard) target.crouch = Math.min(target.crouch, Math.max(0.7, ch * POP_CROUCH));
      target.lean += load * 0.08;
      // Bremsen: Oberkörper geht nach vorne, Beschleunigen: leicht zurück
      target.lean += THREE.MathUtils.clamp(-(this._aLong || 0) * 0.035, -0.12, 0.2);
      // Schultern hängen der Drehung der Ski nach (Ober-/Unterkörper getrennt),
      // der Kopf schaut in die Kurve
      const yr = this._yawRate || 0;
      target.twist += THREE.MathUtils.clamp(-yr * 0.1, -0.24, 0.24);   // Freestyle: Schultern ruhiger, kaum Gegendrehung
      // Schnee-Vibration bei Tempo (sehr leicht, unregelmässig)
      const vib = Math.min(1, Math.max(0, this.speed - 4) / 14);
      if (vib > 0) {
        const tt = performance.now() / 1000;
        target.crouch += (Math.sin(tt * 13.1) * 0.5 + Math.sin(tt * 21.7 + 1.3) * 0.3 + Math.sin(tt * 7.3 + 2.1) * 0.6) * 0.018 * vib;
        target.lsx += Math.sin(tt * 9.1 + 0.4) * 0.03 * vib;
        target.rsx += Math.sin(tt * 8.3 + 2.0) * 0.03 * vib;
      }
      // Locker stehen (Wunsch des Besitzers): leichtes Atmen und Wiegen, die
      // Arme schwingen ganz leicht, der Kopf schaut sich um – nie ganz still
      {
        const tt = performance.now() / 1000;
        target.lean += Math.sin(tt * 1.15) * 0.018;
        target.crouch += Math.sin(tt * 1.15 + 0.6) * 0.02;
        target.lsx += Math.sin(tt * 1.4 + 0.3) * 0.04;
        target.rsx += Math.sin(tt * 1.27 + 1.9) * 0.04;
        target.lel += Math.sin(tt * 1.1 + 2.2) * 0.05;
        target.rel += Math.sin(tt * 0.97 + 0.8) * 0.05;
        target.twist += Math.sin(tt * 0.53 + 1.0) * 0.03;
        target.headRoll = (target.headRoll || 0) + Math.sin(tt * 0.41 + 2.7) * 0.04;
      }
      // Arme balancieren mit: äusserer Arm geht in der Kurve weiter raus und hoch
      const armK = THREE.MathUtils.clamp(leanL / 0.5, -1, 1);
      target.rsz += Math.max(0, armK) * 0.15;
      target.lsz -= Math.max(0, -armK) * 0.15;
      // Butter: Gewicht ganz auf Spitze (W) oder Ende (S), Ski kippen, Arme balancieren
      if (this.butter) {
        const B = this.butter;
        const k = Math.min(1, B.time * 6);
        const e = B.end;
        const pk = k * B.press;
        if (LINE.skate) {
          const frontSide = rig.goofy ? 1 : -1;
          target.roll += e * frontSide * 0.25 * pk;
          target.crouch = lerp(target.crouch, 0.26, pk);
          target.lsz -= pk * 0.18;
          target.rsz += pk * 0.18;
          target.lsx -= B.vel * 0.02;
          target.rsx += B.vel * 0.02;
        } else {
          // Nose: Oberkörper über die Spitzen, Knie vor; Tail: Gewicht nach hinten, tief
          target.lean = lerp(target.lean, e > 0 ? 0.42 : 0.05, pk);
          target.crouch = lerp(target.crouch, e > 0 ? 0.62 : 0.8, pk);
          target.lsz = lerp(target.lsz, -0.75, k); target.rsz = lerp(target.rsz, 0.75, k);
          target.lsx = lerp(target.lsx, 0.35, k); target.rsx = lerp(target.rsx, 0.35, k);
          // Oberkörper führt die Drehung an
          target.twist += THREE.MathUtils.clamp(B.vel * 0.12, -0.45, 0.45);
          target.poleOff = -1.0;
        }
      }
      // Ausgleichen nach der Landung (gedämpfte Schwingung)
      if (this._landWob > 0) {
        this._landWobT += dt;
        const lt = this._landWobT;
        const decay = this._landWob * Math.exp(-lt * 3.2);
        const e = decay * THREE.MathUtils.smoothstep(lt, 0, 0.14);
        const sd = this._landWobSide || 1;
        target.lsz -= e * 0.15; target.rsz += e * 0.15;   // Arme nur leicht (Wunsch des Besitzers)
        target.lsx += (0.08 + Math.sin(lt * 8.5) * 0.14) * e;
        target.rsx += (0.08 + Math.sin(lt * 8.5 + 2.2) * 0.14) * e;
        target.lel -= e * 0.06; target.rel -= e * 0.06;
        target.roll += Math.sin(lt * 7) * e * 0.16 * sd;
        target.legDiff += Math.sin(lt * 7 + 0.6) * e * 0.05 * sd;
        target.lean += Math.sin(lt * 5.5 + 1) * e * 0.14;
        target.twist += Math.sin(lt * 6.2) * e * 0.2 * sd;
        if (decay < 0.01) this._landWob = 0;
      }
      // Langsam/stehend: lockeres Atmen statt starrer Pose
      if (this.speed < 1.5 && !this.poling) {
        const t = performance.now() / 1000;
        target.crouch = Math.max(target.crouch, 0.12 + Math.sin(t * 1.7) * 0.03);
        target.lean = 0.12 + Math.sin(t * 1.7) * 0.03;
      }
    } else if (onRail) {
      // Rail/Box: locker ausbalancieren statt steifem "T", Stöcke nach hinten
      target.crouch = 0.5 + ease(this.charge) * 0.7;
      target.lean = 0.15;
      target.lsx = 0.2; target.lsz = -0.72; target.lel = 0.45;
      target.rsx = 0.2; target.rsz = 0.72; target.rel = 0.45;
      target.poleOff = -0.7;
      target.lean = 0.15 + this.railPress * 0.3;
      target.twist = -Math.sin(this.railOrient) * 0.7; // im Boardslide schaut der Oberkörper die Rail hinunter
      target.skiSplay = 0.04;
      // Aufsetzen abfedern
      target.crouch = Math.max(target.crouch, 0.5 + this.landSquash * 0.6);
      // Pop auf der Rail: erst strecken, dann Knie anziehen, Arme gehen mit hoch
      if (railHop) {
        const hk = Math.min(1, this.railHopY / 0.5);
        target.crouch = lerp(target.crouch, 0.38, hk);
        target.tuckLegs = 0.6 * hk;
        target.lsz -= 0.2 * hk; target.rsz += 0.2 * hk;
        target.lsx += 0.2 * hk; target.rsx += 0.2 * hk;
        const k = this._popExt || 0;
        if (k > 0.01) {
          target.crouch = lerp(target.crouch, 0.02, k);
          target.tuckLegs = lerp(target.tuckLegs, 0, k);
          target.lsx = lerp(target.lsx, 1.2, k); target.rsx = lerp(target.rsx, 1.2, k);
        }
      }
      // Balancieren: Arme arbeiten, Oberkörper und Knie korrigieren ständig ein wenig
      const rt = this.railTime;
      const sd = (this._airSeed || 0) + 3;
      const bal = Math.min(1, rt * 4) * (1 - ease(this.charge) * 0.6);
      target.lsx += wobble(rt, sd, 1.2) * 0.32 * bal;
      target.rsx += wobble(rt, sd + 4.4, 1.2) * 0.32 * bal;
      target.lsz -= Math.abs(wobble(rt, sd + 8.8, 0.9)) * 0.25 * bal;
      target.rsz += Math.abs(wobble(rt, sd + 2.6, 0.9)) * 0.25 * bal;
      target.roll = wobble(rt, sd + 6.1, 1.1) * 0.08 * bal;
      target.headRoll = -target.roll * 0.5;
      target.lean += wobble(rt, sd + 9.7, 0.8) * 0.06 * bal;
      target.crouch += wobble(rt, sd + 12.3, 1.6) * 0.04 * bal;
      if (!rig.isBoard) {
        // --- Ski arbeiten einzeln (nicht starr parallel wie ein Brett)
        const skiBase = SKI_POSE_KEYS.map((k) => target[k] || 0);
        {
          const tube = this.rail && this.rail.kind === 'tube';
          const sideL = this._railLandSide || 1;
          // Aufsetzen: Spitzen tauchen ab und federn nach, links und rechts leicht versetzt
          const land = (this._railLand || 0) * Math.exp(-rt * 5.5);
          const osc = (ph) => Math.cos(rt * 15 + ph);
          target.skiPL -= land * 0.13 * osc(0);
          target.skiPR -= land * 0.13 * osc(0.9);
          target.footL += land * 0.05 * sideL * osc(0.4);
          target.footR -= land * 0.05 * sideL * osc(0.4);
          target.skiRL += land * 0.07 * sideL * osc(1.3);
          target.skiRR += land * 0.07 * sideL * osc(1.8);
          // Balancieren: jeder Ski bewegt sich ein wenig selbst – Spitze, Kante,
          // Fuss vor/zurück; auf der runden Tube kippen die Kanten mehr
          const bk = bal;
          const edgeW = tube ? 0.09 : 0.05;
          const e0 = wobble(rt, sd + 21.1, 1.3) * edgeW;
          target.skiRL += (e0 + wobble(rt, sd + 23.7, 2.1) * edgeW * 0.35) * bk;
          target.skiRR += (e0 + wobble(rt, sd + 26.3, 2.1) * edgeW * 0.35) * bk;
          target.skiPL += wobble(rt, sd + 29.9, 1.5) * 0.045 * bk;
          target.skiPR += wobble(rt, sd + 31.4, 1.5) * 0.045 * bk;
          const sc = wobble(rt, sd + 34.2, 0.9) * 0.045 * bk;
          target.footL += sc; target.footR -= sc;
          target.skiYL += wobble(rt, sd + 37.5, 1.1) * 0.025 * bk;
          target.skiYR += wobble(rt, sd + 39.8, 1.1) * 0.025 * bk;
          // Pop laden: ein Ski kippt nach hinten (Spitze hoch), der andere nach
          // vorne, die Füsse verschieben sich gegeneinander – wie beim Abdrücken
          const ch = ease(this.charge);
          // (dezent: zu viel wirkt unruhig – Wunsch des Besitzers)
          if (ch > 0) {
            target.skiPL += ch * 0.07;
            target.skiPR -= ch * 0.05;
            target.footL += ch * 0.05;
            target.footR -= ch * 0.035;
            target.skiRL += ch * 0.015; target.skiRR -= ch * 0.015;
          }
          // Drehen auf der Rail (Swap / frei): ein Ski läuft voraus, der andere
          // hängt nach – Füsse scheren, Spitzen heben sich leicht, Kanten kippen mit
          const rv = THREE.MathUtils.clamp(this._railRotVel || 0, -12, 12);
          target.skiYL += rv * 0.022;
          target.skiYR -= rv * 0.012;
          target.footL += rv * 0.012;
          target.footR -= rv * 0.012;
          target.skiPL += Math.abs(rv) * 0.008;
          target.skiPR -= Math.abs(rv) * 0.005;
          target.skiRL += rv * 0.006; target.skiRR += rv * 0.006;
          // Press: der vordere/hintere Ski geht etwas mehr mit als der andere
          const pr = this.railPress || 0;
          target.skiPL -= pr * 0.05;
          target.skiPR -= pr * 0.02;
          target.footL += pr * 0.04;
          target.footR -= pr * 0.02;
        }
        // alles etwas deutlicher, damit man es im Spiel gut sieht (Wunsch des Besitzers)
        SKI_POSE_KEYS.forEach((k, i) => { target[k] = skiBase[i] + (target[k] - skiBase[i]) * SKI_MOVE; });
      }
      // Grab im Pop auf der Rail: gleiche Haltung wie in der Luft
      if (railHop && this.grab) this._grabPose(target);
    } else {
      // Luft: kompakt, Knie leicht angezogen, Arme locker seitlich, Stöcke nach hinten
      // Haltung folgt der Drehung zeitversetzt. Die Steuerung und der Winkel
      // des Fahrers werden weiterhin direkt aus der Physik übernommen.
      const S = THREE.MathUtils.smoothstep;
      this._poseSpin = damp(this._poseSpin || 0, this.spinVel, 14, dt);
      this._poseSpinTrail = damp(this._poseSpinTrail || 0, this._poseSpin, 8, dt);
      this._poseFlip = damp(this._poseFlip || 0, this.flipVel, 12, dt);
      const spinMotion = this._poseSpin;
      const flipMotion = this._poseFlip;
      // Auf dem Kicker erst aus der Fahrhaltung heraus strecken, dann lassen
      // sich Knie und Oberkörper in die Flugpose gleiten.
      const flight = this.kickerJump ? S(this.airTime, 0.04, 0.28) : 1;
      // Knie in der Luft fast gestreckt, nur ganz minimal gebeugt (Wunsch des Besitzers)
      target.crouch = lerp(0.2, 0.1, flight);
      target.tuckLegs = lerp(0.12, 0.08, flight) + this.charge * 0.24;
      target.lean = lerp(0.22, 0.3, flight);
      // Skate-Flip: Beine ziehen an, damit das Brett unter den Füssen drehen kann
      if (this.flipTrick) {
        const k = Math.sin(Math.PI * Math.min(1, this.flipTrick.t / this.flipTrick.T));
        target.tuckLegs += 0.6 * k;
        target.crouch += 0.18 * k;
      }
      // Arme nah am Körper, Ellbogen nur leicht gebeugt (Wunsch des Besitzers:
      // clean, nicht gross angewinkelt) – nahe an der Fahrhaltung, damit Absprung
      // und Landung ohne grosse Armbewegung ineinander übergehen
      // Update (Besitzer): etwas Abstand zum Oberkörper, aber nicht nach aussen
      // gestreckt – Hände zeigen nach unten, Stöcke nach hinten
      target.lsx = 0.16; target.rsx = 0.14; target.lsz = -0.5; target.rsz = 0.52;
      target.lel = 0.3; target.rel = 0.28;
      target.poleOff = -1.2;
      // Schneller Spin: Arme eng an den Körper, Stöcke angelegt
      const spinK = S(Math.abs(spinMotion), 0.2, 5);
      if (spinK > 0) {
        // Arme locker leicht weg vom Körper (nicht steif angezogen, Wunsch des Besitzers)
        // Drehen (Wunsch des Besitzers): Oberarme weiter nach aussen, Unterarme zeigen eher
        // nach unten-vorne (Ellbogen gebeugt) – nicht nach aussen gestreckt
        target.lsz = lerp(target.lsz, -0.78, spinK); target.rsz = lerp(target.rsz, 0.78, spinK);
        target.lsx = lerp(target.lsx, 0.28, spinK);  target.rsx = lerp(target.rsx, 0.28, spinK);
        target.lel = lerp(target.lel, 0.95, spinK);  target.rel = lerp(target.rel, 0.95, spinK);
        target.poleOff = lerp(target.poleOff, -1.3, spinK);
        target.tuckLegs = lerp(target.tuckLegs, 0.08, spinK);
        // aufrecht drehen (Wunsch des Besitzers): Brust hoch, Rücken gerade
        target.crouch = lerp(target.crouch, 0.1, spinK);
        target.lean = lerp(target.lean, 0.14, spinK);
      }
      // Gerader Sprung ohne Trick: locker statt starr – Hüfte und Schultern
      // drehen leicht gegeneinander (Shifty), Arme schweben mit
      const flipK = S(Math.abs(flipMotion), 0.1, 3.2);
      const calm = (1 - 0.75 * spinK) * (1 - flipK);
      if (calm > 0.01) {
        const t = this.airTime;
        const sd = this._airSeed || 0;
        const sh = Math.sin(t * 2.0) * Math.min(1, t * 2.5);
        target.twist += sh * 0.22 * calm;
        target.edge = (target.edge || 0) - sh * 0.12 * calm;
        // Balance in der Luft: Arme gleichen aus (heben, kreisen leicht),
        // Knie arbeiten abwechselnd, Hüfte und Oberkörper korrigieren –
        // nie zweimal gleich (Zufalls-Phase pro Sprung)
        const k = calm * Math.min(1, t * 3);
        const big = Math.min(1, 0.55 + t * 0.35);   // längere Flüge: mehr Ausgleich
        // Arme ruhig (Wunsch des Besitzers: nicht hochreissen), nur leichtes Ausgleichen
        // ruhig und clean (Wunsch des Besitzers): nur langsames, kleines Ausgleichen,
        // kein Zappeln der Arme und Knie
        target.lsx += (Math.sin(t * 1.6 + 1.1) * 0.02 + wobble(t, sd, 0.6) * 0.04 * big) * k;
        target.rsx += (Math.sin(t * 1.6 + 2.4) * 0.02 + wobble(t, sd + 7.3, 0.6) * 0.04 * big) * k;
        target.lsz -= (0.03 + Math.abs(wobble(t, sd + 3.1, 0.6)) * 0.04 * big) * k;
        target.rsz += (0.03 + Math.abs(wobble(t, sd + 5.9, 0.6)) * 0.04 * big) * k;
        target.lel += wobble(t, sd + 11.2, 0.6) * 0.06 * k;
        target.rel += wobble(t, sd + 13.7, 0.6) * 0.06 * k;
        target.legDiff = (target.legDiff || 0) + wobble(t, sd + 17.4, 0.6) * 0.012 * k;
        target.tuckLegs += wobble(t, sd + 19.9, 0.6) * 0.05 * k;
        target.roll = (target.roll || 0) + wobble(t, sd + 23.3, 0.6) * 0.05 * k;
        target.lean += wobble(t, sd + 29.1, 0.5) * 0.05 * k;
        target.headRoll = (target.headRoll || 0) + wobble(t, sd + 31.7, 0.6) * 0.04 * k;
        target.poleOff += wobble(t, sd + 37.3, 0.6) * 0.1 * k;
      }
      // Spin: der Oberkörper führt die Drehung an (wie bei echten Freestylern)
      // (weich eingeblendet statt ab einer Schwelle umgeschaltet)
      // Beim Andrehen ziehen die Schultern noch weiter voraus, beim Auslaufen
      // (Arme öffnen) holen die Beine auf und die Schultern bremsen zuerst
      const lead = THREE.MathUtils.clamp(spinMotion * 0.043 + (spinMotion - this._poseSpinTrail) * 0.045, -0.42, 0.42);
      target.twist = lerp(target.twist, lead, spinK);
      // Spin läuft aus (bremst Richtung saubere Stellung): Arme gehen auf, Beine
      // strecken sich schon Richtung Landung
      const opening = S(Math.abs(this._poseSpinTrail) - Math.abs(spinMotion), 0, 4);
      if (opening > 0.01) {
        target.lsz = lerp(target.lsz, -0.56, opening); target.rsz = lerp(target.rsz, 0.56, opening);
        target.lsx = lerp(target.lsx, 0.26, opening); target.rsx = lerp(target.rsx, 0.26, opening);
        target.tuckLegs = lerp(target.tuckLegs, 0.35, opening * 0.6);
      }
      // Flip als Layout: der ganze Körper biegt sich wie eine Banane nach hinten
      // (Hüfte vor, Kopf und Beine zurück, Knie leicht gebeugt), Arme weit
      // offen. Keine feste Pose: t läuft pro Umdrehung von 0 bis 1, die
      // Biegung wächst bis über Kopf und löst sich danach wieder. Zum Ende
      // kommen Knie und Arme nach vorne (Landung vorbereiten).
      // Mit schnellem Spin dazu (Cork) bleiben die Arme näher am Körper.
      if (flipK > 0) {
        const t = ((Math.abs(this.flip) % TAU) + TAU) % TAU / TAU;
        // früh und kräftig durchbiegen (Freestyle-Layout, keine Aerials-Kerze):
        // Knie gebeugt, Ski hinter dem Körper, Kopf weit zurück, ein Arm wirft
        // sich nach hinten-oben, der andere bleibt locker
        const arch = Math.sin(Math.PI * t) ** 2;
        const spot = S(t, 0.66, 0.89) * (1 - S(t, 0.91, 1)); // weich über die Umdrehung hinweg
        const open = flipK * (1 - spinK * 0.6);
        // Clean Layout (Wunsch des Besitzers): Körper lang und leicht
        // durchgebogen, Beine gestreckt und zusammen, Arme nah am Körper
        // (kein Hochwerfen). Zum Ende kommen Knie und Arme nach vorne.
        const sway = Math.sin(t * TAU + 0.6) * 0.03;
        target.crouch = lerp(target.crouch, 0.1 + arch * 0.04 + spot * 0.2, flipK);
        target.tuckLegs = lerp(target.tuckLegs, 0.04 * (1 - arch) + spot * 0.3, flipK);
        target.lean = lerp(target.lean, 0.1 - arch * 0.32 + spot * 0.22, flipK);
        target.legBack = lerp(target.legBack || 0, 0.04 + arch * 0.26 - spot * 0.2, flipK);
        target.skiPitch = lerp(target.skiPitch || 0, -arch * 0.12, flipK);
        target.lsx = lerp(target.lsx, 0.28 - arch * 0.32 + spot * 0.18 + sway, open);
        target.rsx = lerp(target.rsx, 0.28 - arch * 0.32 + spot * 0.18 - sway, open);
        target.lsz = lerp(target.lsz, -0.42 - arch * 0.14, open);
        target.rsz = lerp(target.rsz, 0.42 + arch * 0.14, open);
        target.lel = lerp(target.lel, 0.38 - arch * 0.12, open);
        target.rel = lerp(target.rel, 0.38 - arch * 0.12, open);
        target.poleOff = lerp(target.poleOff, -1.1 - arch * 0.25, flipK);
        // Cork (Flip mit seitlicher Drehung): kompakt, aber aufrecht –
        // Knie etwas angezogen, Oberkörper gerade, Arme eng
        const cork = flipK * spinK;
        if (cork > 0) {
          target.crouch = lerp(target.crouch, 0.3, cork);
          target.tuckLegs = lerp(target.tuckLegs, 0.44, cork);
          target.lean = lerp(target.lean, 0.18, cork);
          target.legBack = lerp(target.legBack, 0, cork);
          target.skiPitch = lerp(target.skiPitch, 0, cork);
          target.lsx = lerp(target.lsx, 0.48, cork); target.rsx = lerp(target.rsx, 0.44, cork);
          target.lsz = lerp(target.lsz, -0.34, cork); target.rsz = lerp(target.rsz, 0.34, cork);   // nah am Körper
          target.lel = lerp(target.lel, 0.5, cork); target.rel = lerp(target.rel, 0.5, cork);
          target.poleOff = lerp(target.poleOff, -1.3, cork);
        }
      }
      // Direkt nach dem Pop: Körper gestreckt, Arme schwingen hoch
      if (this._popExt > 0.01) {
        const k = this._popExt;
        target.crouch = lerp(target.crouch, -0.05, k);   // ganz gestreckt (Absprung)
        target.tuckLegs = lerp(target.tuckLegs, 0, k);
        target.lean = lerp(target.lean, 0.05, k);
        // Pop (Wunsch des Besitzers): Beine strecken sich zum Absprung, Arme gehen etwas
        // vom Körper weg zur Seite, bleiben aber unten (nicht hochreissen)
        target.lsx = lerp(target.lsx, 0.24, k); target.rsx = lerp(target.rsx, 0.24, k);
        target.lsz = lerp(target.lsz, -0.58, k); target.rsz = lerp(target.rsz, 0.58, k);
        target.lel = lerp(target.lel, 0.3, k); target.rel = lerp(target.rel, 0.3, k);
        if (this.popped && !this.grab && !this.rig.isBoard) {
          // Bindungen bleiben am Fuss: eine Spitze geht hoch, die andere runter.
          // Beim Eindrehen und auf dem Weg zur Landung klingt der Versatz aus.
          const lead = this._popSkiLead * k * (1 - flipK) * (1 - spinK * 0.5)
            * (1 - THREE.MathUtils.smoothstep(-this.vel.y, 0, 2));
          target.skiPL += lead * 0.17;
          target.skiPR -= lead * 0.13;
          target.footL += lead * 0.045;
          target.footR -= lead * 0.045;
        }
      }
      // --- Mehr Leben in der Luft (nur Darstellung, Physik unverändert) ---
      {
        const t = this.airTime;
        const sd = (this._airSeed || 0) + 41;
        const k = Math.min(1, t * 3);
        // Steigen: gestreckt, Arme gehen mit hoch; Fallen: Körper öffnet sich
        const rise = THREE.MathUtils.clamp(this.vel.y / 5, -1, 1);
        target.crouch -= Math.max(0, rise) * 0.04 * k;
        target.lsx += Math.max(0, rise) * 0.03 * k; target.rsx += Math.max(0, rise) * 0.03 * k;
        target.lsz -= Math.max(0, -rise) * 0.05 * k; target.rsz += Math.max(0, -rise) * 0.05 * k;
        const sv = spinMotion;
        if (!rig.isBoard) {
          // Ski arbeiten einzeln in der Höhe und vor/zurück. Ein breiterer Stand
          // hält sowohl Spitzen als auch Enden auseinander.
          target.skiPL += (wobble(t, sd, 0.7) * 0.05 + rise * 0.05) * k;
          target.skiPR += (wobble(t, sd + 4.7, 0.7) * 0.05 + rise * 0.05) * k;
          const sc = wobble(t, sd + 9.1, 0.6) * 0.04 * k;
          target.footL += sc; target.footR -= sc;
          if (!this.grab) target.stance += 0.035 * k;
          target.skiRL += wobble(t, sd + 18.8, 0.6) * 0.03 * k;
          target.skiRR += wobble(t, sd + 21.4, 0.6) * 0.03 * k;
          // Drehung: Ski hängen nach, Körper legt sich in die Drehung, ein Bein zieht mehr an
          const lag = THREE.MathUtils.clamp(-sv * 0.007, -0.035, 0.035) * k;
          target.skiYL -= lag; target.skiYR += lag;
        }
        target.roll = (target.roll || 0) + THREE.MathUtils.clamp(sv * 0.012, -0.08, 0.08);
        target.legDiff = (target.legDiff || 0) + THREE.MathUtils.clamp(sv * 0.003, -0.02, 0.02);
        target.headRoll = (target.headRoll || 0) + THREE.MathUtils.clamp(-sv * 0.015, -0.1, 0.1);
        target.tuckLegs += Math.min(1, Math.abs(sv) / 6) * 0.04;
        // Langes/kurzes Bein in der Luft nur ganz leicht: mit fast gestreckten
        // Knien (aufrecht) wirkt schon wenig sehr stark – sonst zuckt ein Bein hoch
        const gbAir = 0.15 + Math.max(0, target.crouch) * 0.95;
        target.legDiff *= THREE.MathUtils.clamp(Math.sin(gbAir) / 0.55, 0.25, 1);
      }
      // Arme schwingen mit der Drehung mit (wie bei echten Freestylern): bei einem
      // Spin geht ein Arm leicht vor, der andere zurück, beide bleiben auf Brusthöhe
      {
        const sv = THREE.MathUtils.clamp(spinMotion / 6, -1, 1);
        target.lsx += sv * 0.14; target.rsx -= sv * 0.14;
        target.lsz -= Math.abs(sv) * 0.04; target.rsz += Math.abs(sv) * 0.04;
      }
      if (this.grab) this._grabPose(target);
      // Die Knie gehen erst im letzten Teil des Flugs Richtung Landepose.
      // Auch bei einem gehaltenen Spin bleiben sie bereit zum Abfedern.
      const prepGoal = this.vel.y < 0 ? (1 - S(this._timeToLand(), 0.06, 0.34)) * (1 - 0.55 * Math.max(spinK, flipK)) : 0;
      this._poseLandPrep = damp(this._poseLandPrep || 0, prepGoal, 12, dt);
      const contact = Math.max(this._primaryContact.weight, this._secondaryContact.weight);
      const prep = this.grab ? 0 : this._poseLandPrep * (1 - ease(contact));
      if (prep > 0.001) {
        const L = { tuckLegs: Math.min(target.tuckLegs, 0.1), crouch: 0.48, lsx: 0.26, rsx: 0.26, lsz: -0.5, rsz: 0.5, lel: 0.4, rel: 0.4, poleOff: -1.0, twist: target.twist * 0.3, edge: 0,
          skiPL: 0, skiPR: 0, footL: 0, footR: 0 };
        for (const [k, v] of Object.entries(L)) target[k] = lerp(target[k] ?? 0, v, prep);
      }
    }
    // Beine ohne Grab: die Einzelbein-Werte laufen mit der normalen Beinformel
    // mit, damit ein Grab weich aus der aktuellen Haltung heraus beginnt
    if (!target.legDirect) {
      const bend = Math.min(0.15 + target.crouch * 0.95 + target.tuckLegs * 0.7, 1.35);
      const hip = bend + target.tuckLegs * 0.45 - (target.legBack || 0);
      const knee = Math.min(KNEE_MAX, bend * 2 + target.tuckLegs * 0.25);
      target.hipL = target.hipR = hip;
      target.kneeL = target.kneeR = knee;
    }
    // nach der Landung: Beine und Körper gleiten weich aus der Luft-Haltung
    // (vorher in ~80 ms – fühlte sich wie Einrasten an)
    const landSoft = this.state === 'ground' ? THREE.MathUtils.smoothstep(this._landAge, 0, 0.45) : 1;
    const airPoseRate = this.grab ? (SKATE ? 30 : lerp(11, 16, THREE.MathUtils.smoothstep(this.grabTime, 0.03, 0.22))) : 12;
    // Pop: explosiv strecken – direkt nach dem Absprung schneller in die gestreckte Haltung
    const popRate = this.state === 'air' && this._popExt > 0.25 && !this.grab ? lerp(airPoseRate, 34, Math.min(1, (this._popExt - 0.25) * 2)) : airPoseRate;
    this._blendPose(target, dt, this.poling ? 18 : this.state === 'air' ? popRate : lerp(4.5, 12, landSoft));
    this._grabIK(dt);
    this._armIK(dt);
    this._tidyPoles(dt);
    // Switch: Kopf schaut über die Schulter in Fahrtrichtung
    let lookBack = this.switch && this.state === 'ground' ? 1.3 : 0;
    // Snowboard: Kopf schaut immer in Fahrtrichtung – normal zur Nose, switch zum Tail
    if (rig.isBoard && !rig.boardHeld) lookBack = boardLook(rig, this.switch) * (1 - rig.skatePushBlend);
    // Kopf schaut in die Kurve voraus
    if (this.state === 'ground') lookBack += THREE.MathUtils.clamp((this._yawRate || 0) * 0.22, -0.35, 0.35);
    // Der Blick eilt dem Körper voraus. Die Betonung bleibt beim Übergang
    // zwischen halben Umdrehungen stetig und folgt der entspannten Drehpose.
    if (this.state === 'air') {
      const spot = 0.82 + 0.18 * Math.cos(this.spin * 2);
      // Kopf schaut in die Drehrichtung (Wunsch des Besitzers: deutlich)
      lookBack += THREE.MathUtils.clamp(this._poseSpin * 0.12, -0.85, 0.85) * spot * (this.grab ? 0.6 : 1);
    }
    // In die Landung schauen (Wunsch des Besitzers): kommt man switch an
    // (oder dreht dorthin), schaut der Kopf über die Schulter in Fahrtrichtung;
    // im Fallen (auch nach einem Flip) senkt sich der Blick auf die Landung
    let lookDown = 0;
    if (this.state === 'air' && !rig.isBoard) {
      const fac = wrapAngle((this.switch ? Math.PI : 0) + this.spin);
      const back = THREE.MathUtils.smoothstep(Math.abs(fac), 1.7, 2.7);
      const side = Math.abs(fac) > 2.8 ? 1 : fac > 0 ? -1 : 1;
      lookBack += back * 1.3 * side * (this.grab ? 0.5 : 1);
      const upright = THREE.MathUtils.smoothstep(Math.cos(this.flip), 0.6, 0.95);
      if (this.vel.y < 0) lookDown = 0.32 * upright * (1 - THREE.MathUtils.smoothstep(this._timeToLand(), 0.4, 1.1));
    }
    this._headYaw = damp(this._headYaw || 0, lookBack, 8, dt);
    this._headDown = damp(this._headDown || 0, lookDown, 6, dt);
    if (Math.abs(this._headYaw) > 0.002 || rig.head.rotation.y !== 0 || this._headDown > 0.002) {
      rig.head.rotation.y = this._headYaw;
      rig.head.rotation.x += this._headDown;
      syncRig(rig);
    }
    // Snowboard: Board liegt am Boden auf dem Schnee (snowboard.js)
    if (rig.isBoard && rig.board && rig.board.visible) {
      let gap = 0;
      if (rig.boardGround && this.state === 'ground') {
        const w = this._bgW || (this._bgW = new THREE.Vector3());
        const contactZ = LINE.skate && bt ? skateContactZ(rig.board, bt.end * (rig.deckReversed ? -1 : 1)) : 0;
        w.set(0, 0, contactZ).applyMatrix4(rig.board.matrixWorld);
        gap = w.y - this.groundAt(w.x, w.z, w.y + 0.5, this._bgG || (this._bgG = new THREE.Vector3()));
      }
      const settled = settleBoard(rig, gap, rig.boardGround && this.state === 'ground', dt);
      if (settled) syncRig(rig);
      if (rig.skatePush) {
        skatePushFeet(rig, this.poleT, ANKLE_H, this.switch, footBrake);
        syncRig(rig);
      }
      // Skateboard: Räder drehen mit dem Tempo (am Boden), in der Luft laufen sie aus
      const wh = rig.board.userData.wheels;
      if (wh) {
        const fwd = this.state === 'ground' ? this.speed * (this.switch ? -1 : 1) : (this._wheelV || 0) * Math.exp(-dt * 1.5);
        this._wheelV = fwd;
        this._wheelA = ((this._wheelA || 0) - fwd * dt / rig.board.userData.wheelR) % (Math.PI * 2);
        for (const w of wh) w.rotation.x = this._wheelA;
      }
    }
    // Ski biegen sich: beim Butter das belastete Ende (liegt flach auf dem
    // Schnee, der Schuh ist oben), bei der Landung beide Enden (Mitte gedrückt)
    {
      const bendB = Math.abs(butterPitch) * (butterPitch > 0 ? 0.95 : 0.81) * 0.45;
      const land = this.state === 'ground' ? this.landSquash * 0.03 : 0;
      if (this.state === 'ground' || this.state === 'air') updateJoints(rig);
      for (const S of ['L', 'R']) {
        const leg = rig.legs[S];
        const sb = leg.skiBend;
        if (!sb) continue;
        // Ski schmiegt sich an den Boden: in Mulden und im Kicker-Radius liegt
        // der Boden an Spitze/Ende höher als der gerade Ski – dort biegt er sich
        // hoch (wie ein echter Ski), statt einzustechen
        let fit = [0, 0];
        // am Boden immer, in der Luft kurz vor dem Aufsetzen (Spitzen berühren zuerst)
        const nearGround = this.state === 'air' && this.airTime > 0.08
          && this.pos.y - this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._tmp2) < 0.5;
        if ((this.state === 'ground' || nearGround) && !bt && !leg.ski.userData.free && leg.ski.children[0]) {
          const m = leg.ski.children[0].matrixWorld;
          const B = sb.value;
          // nur echte Mulden biegen den Ski (Kicker-Radius, Senke): Boden unter
          // Spitze, Schuh und Ende messen – liegt der Boden unter dem Schuh
          // tiefer als die Gerade zwischen Spitze und Ende, ist es eine Mulde.
          // Ein schräger oder gekanteter Ski auf geradem Hang bleibt gerade.
          const gAt = (z) => {
            _skiPt.set(0, 0, z).applyMatrix4(m);
            return this.groundAt(_skiPt.x, _skiPt.z, _skiPt.y + 0.3, this._tmp2);
          };
          const lf = B.w + B.z, lb = B.w - B.z;   // Schuh bis Spitze / bis Ende
          const gF = gAt(B.z - lf * 0.97), gB = gAt(B.z + lb * 0.97), g0 = gAt(B.z);
          const chord = gB + (gF - gB) * lb / Math.max(0.1, lf + lb);
          const dip = THREE.MathUtils.clamp(chord - g0, 0, 0.14);
          fit = [dip, dip];
        }
        // sofort mehr biegen (nie in den Boden), langsam wieder gerade (kein Zittern)
        const ease2 = (prev, want) => (prev == null || want > prev ? want : damp(prev, want, 20, dt));
        const fx = ease2(sb.userData && sb.userData.fx, fit[0]);
        const fy = ease2(sb.userData && sb.userData.fy, fit[1]);
        sb.userData = { fx, fy };
        sb.value.x = Math.max(land + fx, butterPitch > 0 ? bendB : 0);
        sb.value.y = Math.max(land + fy, butterPitch < 0 ? bendB : 0);
        if (this.state === 'rail') {
          // Aufsetzen auf der Rail: die Ski liegen in der Mitte auf, Spitzen und
          // Enden schwingen nach unten nach; ein Press biegt das belastete Ende
          const rl = (this._railLand || 0) * Math.exp(-this.railTime * 5.5) * Math.max(0, Math.cos(this.railTime * 15 + (S === 'L' ? 0 : 0.9)));
          const pr = this.railPress || 0;
          sb.value.x = -0.06 * rl - Math.max(0, pr) * 0.035;
          sb.value.y = -0.05 * rl - Math.max(0, -pr) * 0.035;
        }
      }
    }
    // Ski nie im Schnee: in engen Mulden (Auslauf unter dem Kicker) oder nach
    // schiefer Landung stecken die geraden Ski vorne/hinten im Gelände – dann
    // den Fahrer so weit anheben, dass Spitzen und Enden aufliegen
    updateJoints(rig);
    if (this.state === 'ground' && !bt && !this._getUp) {   // Butter setzt die Höhe selbst; beim Aufstehen (liegend) nicht anheben
      let need = 0;
      if (rig.isBoard && rig.board && rig.board.visible) {
        // Snowboard: Nose und Tail (die unsichtbaren Ski zählen nicht – die hoben
        // den Fahrer in Kurven bis 20 cm an, das Board schwebte)
        const contacts = LINE.skate ? [skateContactZ(rig.board, 1), skateContactZ(rig.board, -1)] : [-0.62, 0.62];
        for (const z of contacts) {
          _skiPt.set(0, 0, z).applyMatrix4(rig.board.matrixWorld);
          need = Math.max(need, this.park.heightAt(_skiPt.x, -_skiPt.z) - _skiPt.y - 0.02);
        }
      } else for (const S of ['L', 'R']) {
        const ski = rig.legs[S].ski;
        if (ski.userData.free) continue;
        // Spitze, Mitte und Ende: Belag höchstens 0.5 cm im Schnee (vorher 3 cm –
        // die Ski sahen aus, als würden sie im Schnee stecken)
        for (const z of [-0.82, 0, 0.82]) {
          _skiPt.set(0, 0, z).applyMatrix4(ski.matrixWorld);
          // echter Boden (auch Kicker/Boxen), nicht nur das Gelände
          need = Math.max(need, this.groundAt(_skiPt.x, _skiPt.z, _skiPt.y + 0.5, this._tmp2) - _skiPt.y - 0.005);
        }
      }
      // sofort hoch, langsam wieder runter (kein Zittern)
      this._skiLift = need > (this._skiLift || 0) ? need : damp(this._skiLift || 0, Math.max(0, need), 10, dt);
    } else this._skiLift = this.state === 'air' ? damp(this._skiLift, 0, 18, dt) : 0;
    if (this._skiLift > 0.001) {
      rig.root.position.y += this._skiLift;
      updateJoints(rig);
    }
    // Butter: genau so hoch, dass der gebogene Ski mit dem belasteten Ende auf
    // dem Schnee liegt (Gelände an mehreren Punkten entlang des Ski abgefragt)
    if (bt && !rig.isBoard) {
      let need = -Infinity;
      for (const S of ['L', 'R']) {
        const leg = rig.legs[S];
        if (leg.ski.userData.free || !leg.skiBend) continue;
        const B4 = leg.skiBend.value;
        const ski0 = leg.ski.children[0];
        for (const z of [-0.86, -0.72, -0.58, -0.44, -0.3, 0.3, 0.44, 0.58, 0.72, 0.84]) {
          // Biegung wie im Shader (Geometrie-Koordinaten des Ski-Modells, Belag bei y = 0)
          const zg = z;
          const d = zg - B4.z;
          const uF = THREE.MathUtils.clamp((-d - 0.12) / Math.max(0.2, B4.w + B4.z - 0.12), 0, 1);
          const uB = THREE.MathUtils.clamp((d - 0.12) / Math.max(0.2, B4.w - B4.z - 0.12), 0, 1);
          const y = B4.x * uF * uF + B4.y * uB * uB;
          _skiPt.set(0, y, zg);
          if (ski0) _skiPt.applyMatrix4(ski0.matrixWorld); else _skiPt.applyMatrix4(leg.ski.matrixWorld);
          // echter Boden (Gelände UND Kicker/Boxen), nicht nur das Gelände
          need = Math.max(need, this.groundAt(_skiPt.x, _skiPt.z, Math.max(_skiPt.y, this.pos.y), this._tmp2) - _skiPt.y);
        }
      }
      if (Number.isFinite(need)) {
        // ohne Druck nur anheben (wie sonst), mit Druck auch absenken (Ende liegt auf)
        if (bt.press < 0.05) need = Math.max(0, need);
        this._butterLift = this._butterLift == null ? need : damp(this._butterLift, need, 30, dt);
        rig.root.position.y += this._butterLift;
        updateJoints(rig);
      }
    } else if (this._butterLift) {
      // Butter vorbei: Höhe weich zurück (kein Ruck)
      this._butterLift = Math.abs(this._butterLift) < 0.002 ? null : damp(this._butterLift, 0, 14, dt);
      // nur was über die normale Anhebung (Ski nie im Schnee) hinausgeht
      const extra = (this._butterLift || 0) - (this._skiLift || 0);
      if (extra > 0) { rig.root.position.y += extra; updateJoints(rig); }
    }
    // Aufstehen: die Ski gleiten von ihrem Platz im Schnee an die Füsse
    if (this._getUpSkis && this._getUpSkis.length) {
      rig.root.updateMatrixWorld(true);
      const sy = this.rig.skiY ?? -ANKLE_H - 0.01;
      for (const g of this._getUpSkis) {
        g.t += dt;
        const k = ease(Math.min(1, g.t / GETUP_T));
        const par = g.obj.parent;
        if (!par) continue;
        // in Weltkoordinaten vom Liegeplatz zum Fuss, immer über dem Schnee
        if (!g.p0) { g.p0 = new THREE.Vector3(); g.q0 = new THREE.Quaternion(); g.wm.decompose(g.p0, g.q0, new THREE.Vector3()); }
        const tp = this._v3gu || (this._v3gu = new THREE.Vector3());
        tp.set(0, sy, 0).applyMatrix4(par.matrixWorld);
        const tq = this._qgu || (this._qgu = new THREE.Quaternion());
        par.getWorldQuaternion(tq);
        const wp = this._v3gu2 || (this._v3gu2 = new THREE.Vector3());
        wp.lerpVectors(g.p0, tp, k);
        if (k < 1) wp.y = Math.max(wp.y, this.park.heightAt(wp.x, -wp.z) + (0.05 + Math.sin(k * Math.PI) * 0.3) * (1 - k));
        const wq = this._qgu2 || (this._qgu2 = new THREE.Quaternion());
        wq.slerpQuaternions(g.q0, tq, k);
        par.worldToLocal(g.obj.position.copy(wp));
        g.obj.quaternion.copy(tq.invert()).multiply(wq);
      }
      if (this._getUpSkis[0].t >= GETUP_T) {
        for (const g of this._getUpSkis) { g.obj.position.set(0, sy, 0); g.obj.quaternion.identity(); }
        this._getUpSkis = null;
      }
    }
    // Stöcke nie im Schnee: Spitze über dem Gelände halten (Hand bleibt am Griff)
    keepPolesAbove(rig, (x, z) => this.park.heightAt(x, -z) + 0.02);
  }

  /**
   * Grab: die Hand greift wirklich an den Ski. Kleine numerische IK über
   * Arm (Schulter x/z, Ellbogen), das gegriffene Bein (Hüfte x/z, Knie –
   * der Ski behält dabei seine Lage) und den Oberkörper (Vorlage). So kommt
   * der Ski zur Hand hoch, statt dass der Arm ins Leere greift. Warm
   * gestartet vom letzten Frame, weich ein- und ausgeblendet.
   */
  /**
   * Grab-Haltung: aus der Grab-Definition (GRABS), angepasst an die Lage –
   * Greifen (Ski kommt zur Hand), Tweak wächst mit der Haltedauer und atmet
   * leicht und bleibt im Spin/Flip kompakter.
   * Freier Arm und Tweak-Stärke variieren pro Sprung; bei einem
   * Spin nach rechts greift die linke Hand (gespiegelt).
   */
  _grabPose(target) {
    const S = THREE.MathUtils.smoothstep;
    if (this.grab !== this._grabKey) {
      this._grabKey = this.grab;
      this._grabMirror = this.spinVel < -1.5;
      this._grabVar = Math.floor(Math.random() * 3);
      this._grabTweakK = 0.8 + Math.random() * 0.45;
    }
    // Snowboard: eigene Grabs (Hand an die Board-Kante), Hand fest je nach Stand
    const board = this.rig.isBoard;
    const G = board ? boardGrabDef(this.grab, this.rig.goofy) : (this._grabMirror ? GRABS_M : GRABS)[this.grab];
    this._grabDef = G;
    // Double Grab: die zweite Hand nimmt ihren Grab (bei gleicher Hand gespiegelt)
    let G2 = null;
    if (this.grab2) {
      G2 = board ? boardGrabDef(this.grab2, this.rig.goofy) : GRABS[this.grab2];
      if (!board && G2.hand === G.hand) G2 = GRABS_M[this.grab2];
      if (G2 && G2.hand === G.hand) G2 = null;
    }
    // Zwei-Hand-Grab (Truck Driver): die zweite Hand gehört zum Grab selbst
    if (!G2 && G.second) G2 = G.second;
    this._grabDef2 = G2;
    const t = this.grabTime;
    const seed = this._airSeed || 0;
    const spinMotion = this.state === 'air' ? this._poseSpin : this.spinVel;
    const flipMotion = this.state === 'air' ? this._poseFlip : this.flipVel;
    const spinK = S(Math.abs(spinMotion), 1.5, 5);
    const flipK = S(Math.abs(flipMotion), 1, 3.5);
    const compact = Math.max(spinK, flipK) * (G.compact ?? 1);
    const tw = S(t, 0.16, 0.72) * (this._grabTweakK || 1) * (1 + 0.08 * Math.sin(t * 2.6 + seed)) * (1 - 0.5 * spinK);
    const TB = G.tweak.body || {};
    target.legDirect = 1;
    target.tuckLegs = 0;
    target.legBack = 0;
    target.skiPitch = 0;
    target.cross = 0;
    target.legDiff = 0;
    target.edge = 0;
    for (const side of ['L', 'R']) {
      const L0 = G[side];
      const TW = G.tweak[side] || {};
      const v = (k) => (L0[k] || 0) + (TW[k] || 0) * tw;
      // Double Grab: jedes Bein so weit hoch, wie einer der beiden Grabs es braucht
      const up = (k) => Math.max(v(k), G2 && G2[side] ? (G2[side][k] || 0) : -Infinity);
      target['hip' + side] = (up('hip') + compact * 8) * D2R;
      target['knee' + side] = (up('knee') + compact * 6) * D2R;
      target['abd' + side] = v('abd') * D2R;
      target['rot' + side] = v('rot') * D2R;
      target['yaw' + side] = v('yaw') * D2R;
      target['rollS' + side] = v('rollS') * D2R;
      target['pitch' + side] = v('pitch') * D2R;
    }
    target.crouch = G.body.crouch + compact * 0.08;
    target.lean = G.body.lean + (TB.lean || 0) * tw + compact * 0.08 + wobble(t, seed + 41, 0.8) * 0.03;
    // im Spin führt der Oberkörper weiter die Drehung an
    target.twist = (G.body.twist || 0) + (TB.twist || 0) * tw + THREE.MathUtils.clamp(spinMotion * 0.045, -0.3, 0.3);
    target.roll = (G.body.roll || 0) + (TB.roll || 0) * tw + wobble(t, seed + 47, 0.7) * 0.025;
    target.headRoll = -target.roll * 0.6;
    target.poleOff = -1.45;
    // greifender Arm: grob Richtung Ski (die IK setzt die Hand genau an)
    if (G.hand === 'R') { target.rsx = 0.85; target.rsz = 0.05; target.rel = 0.55; } else { target.lsx = 0.85; target.lsz = -0.05; target.lel = 0.55; }
    // freier Arm: Variante dieses Sprungs, im Spin/Flip enger am Körper,
    // hält mit kleinen Ausgleichsbewegungen die Balance
    if (G2) {
      // zweite Hand Richtung ihres Ski (die Arm-IK setzt sie genau an), kein freier Arm
      // (Zwei-Hand-Grab: Beine kommen nur vom Grab selbst, siehe oben)
      if (G2.hand === 'R') { target.rsx = 0.85; target.rsz = 0.05; target.rel = 0.55; } else { target.lsx = 0.85; target.lsz = -0.05; target.lel = 0.55; }
      target.lean += 0.06;
      return;
    }
    const fa = G.free[(this._grabVar || 0) % G.free.length];
    const tight = G.hand === 'R' ? { lsx: 0.55, lsz: -0.4, lel: 1.0 } : { rsx: 0.55, rsz: 0.4, rel: 1.0 };
    for (const [k, val] of Object.entries(fa)) {
      const base = lerp(val, tight[k] ?? val, compact * 0.75);
      target[k] = base + wobble(t, seed + k.charCodeAt(1) * 3.1, 1.1) * 0.12 * (1 - compact);
    }
  }

  _grabIK(dt) {
    const up = this.state === 'air' || (this.state === 'rail' && this.railHopY > 0);
    const want = up && this.grab && this._grabDef ? this._grabDef : null;
    const contact = this._primaryContact;
    const holding = updateGripContact(contact, want, dt, this.state === 'air');
    if (contact.weight < 0.01 || !contact.def) return;
    const G0 = contact.def;
    const G = { hand: G0.hand, ski: G0.ski, x: G0.grip.x, z: G0.grip.z };
    const rig = this.rig;
    const arm = rig.arms[G.hand];
    const leg = rig.legs[G.ski];
    const ski = leg.ski;
    const side = G.ski === 'R' ? 1 : -1;
    // Ausgangslage aus der Pose
    const pose = [arm.shoulder.rotation.x, arm.shoulder.rotation.z, arm.elbow.rotation.x,
      leg.hip.rotation.x, leg.hip.rotation.z, leg.knee.rotation.x, rig.torso.rotation.x, rig.torso.rotation.y, rig.torso.rotation.z];
    // Grenzen: Schulter, Ellbogen, Hüfte (beugen, abspreizen), Knie (Skischuh!), Oberkörper
    // Bein und Oberkörper nur in der Nähe der gestalteten Haltung (sonst
    // verrenkt die IK das Bein, um die Hand hinzubringen)
    const LIM = [[-2.6, 3.0], [-2.6, 2.6], [0, 2.4],
      [pose[3] - 0.3, pose[3] + 0.3], [pose[4] - 0.25, pose[4] + 0.25], [Math.max(-KNEE_MAX_GRAB, pose[5] - 0.3), Math.min(0, pose[5] + 0.3)],
      [Math.max(-1.25, pose[6] - 0.75), pose[6] + 0.15], [pose[7] - 0.35, pose[7] + 0.35], [pose[8] - 0.25, pose[8] + 0.25]];
    // Snowboard: Bein nicht bewegen – das Board hängt an beiden Füssen, sonst
    // wandert der Griffpunkt mit jedem Schritt mit (Zittern in der Luft)
    // auch der Oberkörper bleibt (sonst zittert der Kopf mit, der am Oberkörper hängt) – nur der Arm greift
    if (G0.board) {
      for (const i of [3, 4, 5]) LIM[i] = [pose[i], pose[i]];
      if (SKATE) {
        LIM[6] = [Math.max(-1.18, pose[6] - 0.30), pose[6] + 0.08];
        LIM[7] = [pose[7] - 0.18, pose[7] + 0.18];
        LIM[8] = [pose[8] - 0.18, pose[8] + 0.18];
      } else for (const i of [6, 7, 8]) LIM[i] = [pose[i], pose[i]];
    }
    // Kein Ski durch ein Bein: Abstand Ski ↔ Bein-Achsen (Hose ~16 cm dick)
    const legs = ['L', 'R'].map((S) => ({ S, l: rig.legs[S] }));
    const J = { L: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], R: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] };
    const SKI_Z = [-0.82, -0.62, -0.44, 0.46, 0.66, 0.84];
    const _sp = this._ikSp || (this._ikSp = new THREE.Vector3());
    const _ab = this._ikAb || (this._ikAb = new THREE.Vector3());
    const segD = (pt, a, b) => {
      _ab.subVectors(b, a);
      const tt = THREE.MathUtils.clamp(_sp.subVectors(pt, a).dot(_ab) / Math.max(1e-6, _ab.lengthSq()), 0, 1);
      return pt.distanceTo(_sp.copy(a).addScaledVector(_ab, tt));
    };
    const _pt = this._ikPt || (this._ikPt = new THREE.Vector3());
    const clash = () => {
      if (G0.board) return 0;
      for (const { S, l } of legs) { l.hip.getWorldPosition(J[S][0]); l.knee.getWorldPosition(J[S][1]); l.ankle.getWorldPosition(J[S][2]); }
      let c = 0;
      for (const { S: SK, l: lk } of legs) {
        if (lk.ski.userData.free) continue;
        for (const z of SKI_Z) {
          _pt.set(0, 0.02, z).applyMatrix4(lk.ski.matrixWorld);
          for (const S of ['L', 'R']) {
            const own = S === SK;
            const dT = segD(_pt, J[S][0], J[S][1]) - 0.17;
            const dS = own ? 1 : segD(_pt, J[S][1], J[S][2]) - 0.16;
            const d = Math.min(dT, dS);
            if (d < 0) c += d * d;
          }
        }
      }
      return c * 120;
    };
    // Abweichung von der Pose kostet (Bein/Oberkörper nur so viel wie nötig)
    // Oberkörper steif (sonst krümmt er sich zum Ski statt das Bein zu heben)
    const REG = [0.001, 0.001, 0.001, 0.004, 0.02, 0.004, 0.012, 0.03, 0.05];
    const N = LIM.length;
    const set = (v) => {
      arm.shoulder.rotation.set(v[0], 0, v[1]);
      arm.elbow.rotation.set(v[2], 0, 0);
      leg.hip.rotation.x = v[3];
      leg.hip.rotation.z = v[4];
      leg.knee.rotation.x = v[5];
      setAnkle(leg);   // Schuh + Ski behalten ihre Lage zum Becken
      rig.torso.rotation.set(v[6], v[7], v[8]);
    };
    const target = this._ikT;
    const grip = this._ikG;
    // IK verändert nur Oberkörper (mit Armen) und das gegriffene Bein: nur diese
    // Teile neu rechnen (Becken und anderes Bein bleiben gleich)
    updateJoints(rig);
    if (G0.board) boardGripPoint(rig, G0.board, target);   // Board bewegt sich in der Suche nicht
    const err = (v) => {
      set(v);
      rig.torso.updateMatrixWorld(true);
      leg.hip.updateMatrixWorld(true);
      if (!G0.board) target.set(G.x * side, 0.04, G.z).applyMatrix4(ski.matrixWorld);
      grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld);
      let e = grip.distanceToSquared(target) + clash();
      for (let i = 0; i < N; i++) e += REG[i] * (v[i] - pose[i]) ** 2;
      return e;
    };
    // Startwert (Lösung vom letzten Bild) in die aktuellen Grenzen holen
    const v = (contact.solution || pose).map((x, i) => THREE.MathUtils.clamp(x, LIM[i][0], LIM[i][1]));
    let best = err(v);
    let step = contact.solution ? 0.1 : 0.25;
    // festes Rechenbudget pro Bild (kein Ruckler beim ersten Bild eines Grabs);
    // was nicht fertig wird, rechnet das nächste Bild ab hier weiter
    // Losgelassen (blendet aus): nicht mehr suchen, nur die letzte Lösung ausblenden
    let evals = 0;
    const BUDGET = holding ? (contact.solution ? 90 : 120) : 0;
    for (let it = 0; it < 45 && step > 0.003 && evals < BUDGET; it++) {
      let improved = false;
      for (let i = 0; i < N; i++) {
        for (const sg of [1, -1]) {
          const old = v[i];
          v[i] = THREE.MathUtils.clamp(old + sg * step, LIM[i][0], LIM[i][1]);
          evals++;
          const e = err(v);
          if (e < best) { best = e; improved = true; break; }
          v[i] = old;
        }
      }
      if (!improved) step *= 0.5;
    }
    contact.solution = v.slice();
    set(v);
    updateJoints(rig);
    if (G0.board) boardGripPoint(rig, G0.board, target);
    else target.set(G.x * side, 0.04, G.z).applyMatrix4(ski.matrixWorld);
    this._ikErr = grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld).distanceTo(target);
    // weich einblenden
    const w = ease(contact.weight);
    const f = pose.map((p0, i) => lerp(p0, v[i], w));
    set(f);
    arm.pole.rotation.x = -0.6 - f[0] * 0.5 + this._pose.poleOff;
    syncRig(rig);
  }

  /**
   * Double Grab: die zweite Hand an ihren Ski – kleine IK nur über den Arm
   * (Schulter, Ellbogen); Beine und Oberkörper hat die erste IK schon gesetzt.
   */
  _armIK(dt) {
    const up2 = this.state === 'air' || (this.state === 'rail' && this.railHopY > 0);
    // zweite Hand: Double Grab (grab2) oder Zwei-Hand-Grab (Truck Driver: def.second)
    const two = this.grab2 || (this.grab && this._grabDef && this._grabDef.second);
    const want = up2 && two && this._grabDef2 ? this._grabDef2 : null;
    const contact = this._secondaryContact;
    const holding = updateGripContact(contact, want, dt, this.state === 'air');
    if (contact.weight < 0.01 || !contact.def) return;
    const G0 = contact.def;
    const rig = this.rig;
    const arm = rig.arms[G0.hand];
    const ski = rig.legs[G0.ski].ski;
    const side = G0.ski === 'R' ? 1 : -1;
    const pose = [arm.shoulder.rotation.x, arm.shoulder.rotation.z, arm.elbow.rotation.x];
    const LIM = [[-2.6, 3.0], [-2.6, 2.6], [0, 2.4]];
    const set = (v) => { arm.shoulder.rotation.set(v[0], 0, v[1]); arm.elbow.rotation.set(v[2], 0, 0); };
    updateJoints(rig);
    const target = this._ikT;
    const grip = this._ikG;
    if (G0.board) boardGripPoint(rig, G0.board, target);
    else target.set(G0.grip.x * side, 0.04, G0.grip.z).applyMatrix4(ski.matrixWorld);
    const err = (v) => {
      set(v);
      arm.shoulder.updateMatrixWorld(true);
      grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld);
      return grip.distanceToSquared(target) + 0.001 * ((v[0] - pose[0]) ** 2 + (v[1] - pose[1]) ** 2 + (v[2] - pose[2]) ** 2);
    };
    const v = (contact.solution || pose).map((x, i) => THREE.MathUtils.clamp(x, LIM[i][0], LIM[i][1]));
    let best = err(v);
    let step = contact.solution ? 0.1 : 0.3;
    let evals = 0;
    const BUDGET = holding ? 60 : 0;
    for (let it = 0; it < 30 && step > 0.003 && evals < BUDGET; it++) {
      let improved = false;
      for (let i = 0; i < 3; i++) {
        for (const sg of [1, -1]) {
          const old = v[i];
          v[i] = THREE.MathUtils.clamp(old + sg * step, LIM[i][0], LIM[i][1]);
          evals++;
          const e = err(v);
          if (e < best) { best = e; improved = true; break; }
          v[i] = old;
        }
      }
      if (!improved) step *= 0.5;
    }
    contact.solution = v.slice();
    const w = ease(contact.weight);
    set(pose.map((p0, i) => lerp(p0, v[i], w)));
    arm.pole.rotation.x = -0.6 - arm.shoulder.rotation.x * 0.5 + this._pose.poleOff;
    syncRig(rig);
  }

  /**
   * Stöcke in der Luft ordnen: bei Grabs, Flips und schnellen Spins zeigen
   * sie nicht mehr dorthin, wo die Hand gerade hinzeigt (quer in den
   * Himmel), sondern laufen sauber nach hinten unten mit – wie bei echten
   * Fahrern, die die Stöcke beim Trick "mitschleppen". Die greifende Hand
   * hält ihren Stock flach nach hinten, parallel zum Ski.
   */
  /**
   * Stöcke (Wunsch des Besitzers): immer die gleiche Stellung – fast
   * waagrecht nach hinten, nur ~3° abwärts, nah am Körper. Egal ob
   * geradeaus, switch, in Kurven, auf Rails oder in der Luft (auch Spins).
   * Eigene Stellung nur bei Grabs und Flips (dort bewegen sich die Arme).
   * Nur beim Anschieben mit den Stöcken und im Sturz frei.
   * Höhe gegen die Schwerkraft (nicht gegen den Hang – sonst je nach
   * Blickrichtung mal hoch, mal tief), Richtung hinten vom Oberkörper.
   */
  _tidyPoles(dt) {
    const rig = this.rig;
    const active = this.state === 'air' || this.state === 'rail' || (this.state === 'ground' && !this.poling);
    this._poleTidyW = damp(this._poleTidyW || 0, active ? 1 : 0, active ? 18 : 8, dt);
    const w = ease(this._poleTidyW);
    if (w < 0.01) { this._poleDir = null; return; }
    const flip = Math.abs(this.flipVel) > 1;
    const _q = this._ptQ || (this._ptQ = new THREE.Quaternion());
    const _q2 = this._ptQ2 || (this._ptQ2 = new THREE.Quaternion());
    const _d = this._ptD || (this._ptD = new THREE.Vector3());
    const DOWN = this._ptDown || (this._ptDown = new THREE.Vector3(0, -1, 0));
    const U = this._ptU || (this._ptU = new THREE.Vector3());
    const B = this._ptB || (this._ptB = new THREE.Vector3());
    const X = this._ptX || (this._ptX = new THREE.Vector3());
    rig.root.updateMatrixWorld(true);
    rig.torso.getWorldQuaternion(_q2);
    // waagrechte Körper-Achsen: hinten (B) und aussen (X), ohne Neigung
    U.set(0, 1, 0);
    B.set(0, 0, 1).applyQuaternion(_q2);
    B.y = 0;
    if (B.lengthSq() < 1e-4) B.set(0, 0, 1).applyQuaternion(rig.root.getWorldQuaternion(this._ptQ4 || (this._ptQ4 = new THREE.Quaternion()))).setY(0);
    B.normalize();
    X.crossVectors(U, B).normalize();   // zeigt nach links vom Körper (Rücken zu B)
    // Seite prüfen: X soll Richtung rechte Hand zeigen
    rig.arms.R.hand.getWorldPosition(_d);
    rig.arms.L.hand.getWorldPosition(this._ptH || (this._ptH = new THREE.Vector3()));
    if (_d.sub(this._ptH).dot(X) < 0) X.negate();
    const grabHands = new Set();
    if (this.grab && this._grabDef) grabHands.add(this._grabDef.hand);
    if ((this.grab2 || (this.grab && this._grabDef && this._grabDef.second)) && this._grabDef2) grabHands.add(this._grabDef2.hand);
    const dirs = this._poleDir || (this._poleDir = {});
    const k = 1 - Math.exp(-20 * dt);   // weich nachführen: keine Sprünge zwischen Stellungen
    for (const S of ['L', 'R']) {
      const arm = rig.arms[S];
      const side = S === 'R' ? 1 : -1;
      if (grabHands.has(S) || flip || this.grab) {
        // Grab / Flip: Stöcke drehen mit dem ganzen Oberkörper
        if (grabHands.has(S)) _d.set(side * 0.12, -0.3, 1);
        else _d.set(side * 0.14, -0.25, 0.95);
        _d.normalize().applyQuaternion(_q2);
      } else {
        // feste Stellung: hinten, 3° abwärts, leicht aussen
        // beim Bremsen drehen Beine und Ski quer: dann etwas mehr Abstand nach aussen
        _d.copy(B).multiplyScalar(0.99).addScaledVector(X, side * (0.12 + 0.3 * (this.braking || 0))).addScaledVector(U, -0.055).normalize();
      }
      const cur = dirs[S] || (dirs[S] = _d.clone());
      cur.lerp(_d, k).normalize();
      // Welt-Lage des Stocks: seine Achse (-y) zeigt nach cur …
      _q.setFromUnitVectors(DOWN, cur);
      // … in die Lage relativ zur Hand umrechnen
      arm.hand.getWorldQuaternion(this._ptQ3 || (this._ptQ3 = new THREE.Quaternion()));
      _q.premultiply(this._ptQ3.invert());
      arm.pole.quaternion.slerp(_q, w);
    }
    syncRig(rig);
  }

  // Sturz: Körper fliegt mit Schwung weiter, überschlägt sich, prallt auf
  // (federt, Schnee spritzt), rutscht und bleibt auf Rücken oder Bauch liegen.
  // Arme und Beine reagieren: erst abfangen, im Flug ausgebreitet, beim
  // Rutschen nachgeschleift, am Ende locker.
  _updateCrashVisual(dt) {
    const rig = this.rig;
    const cb = this._cb;
    const t = this.crashT;
    const s = this._crashSeed;
    const n = this.normal;
    const g = TUNING.gravity;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = Math.min(dt, 0.06) / steps;
    const slide = Math.hypot(this.vel.x, this.vel.z);
    const u = this._tmp;
    const a = this._tmp2 || (this._tmp2 = new THREE.Vector3());
    let hit = 0;
    for (let i = 0; i < steps; i++) {
      cb.vh -= g * h;
      cb.h += cb.vh * h;
      const wl = cb.w.length();
      if (wl > 1e-5) cb.q.premultiply(this._q2.setFromAxisAngle(a.copy(cb.w).divideScalar(wl), wl * h));
      cb.q.normalize();
      // tiefster Punkt: Kopf/Füsse (Körperachse) oder Rücken/Bauch (liegend)
      u.set(0, 1, 0).applyQuaternion(cb.q);
      const uy = u.dot(n);
      const ay = Math.abs(uy);
      const low = cb.h - (uy > 0 ? 0.86 : 0.62) * ay - 0.17 * Math.sqrt(1 - Math.min(1, uy * uy));
      // Kontakt mit kleinem Band: beim Umkippen sinkt die Hüfte, der Körper
      // bleibt dabei am Boden (Kippmoment und Reibung wirken weiter)
      cb.contact = low < 0.06;
      if (low < 0) cb.h -= low;
      if (cb.contact) {
        if (low < 0 && cb.vh < 0) {
          const imp = -cb.vh;
          if (imp > 1.3 && cb.hits < 4) {
            cb.vh = imp * 0.34;          // aufprallen und etwas hochfedern
            cb.w.multiplyScalar(0.62);
            // erster harter Aufprall mit Tempo: der Körper rollt über die Längsachse weiter
            if (!cb.hits && slide > 6) cb.w.addScaledVector(u, this._crashSideSign * Math.min(7, slide * 0.35));
            cb.hits++;
            hit = Math.max(hit, imp);
          } else cb.vh = 0;
        }
        // Steht er auf Füssen oder Kopf: kippt um wie ein fallender Körper
        // (nie im Gleichgewicht stehen bleiben). Liegt er fast flach: legt
        // sich ganz hin, statt wieder hochzukippen.
        a.crossVectors(n, u);
        let al = a.length();
        if (al < 1e-3) { a.set(Math.cos(this._crashYaw), 0, -Math.sin(this._crashYaw)); al = -1; }
        else a.divideScalar(al);
        if (ay > 0.3) {
          cb.w.addScaledVector(a, Math.sign(uy) * Math.sign(al) * 13 * Math.max(0.8, Math.sqrt(1 - uy * uy)) * h);
        } else {
          const wa = cb.w.dot(a);
          cb.w.addScaledVector(a, (30 * uy - 6 * wa) * h);
        }
        // Reibung am Boden: Überschlagen bremst stark, Rollen um die Längsachse weniger
        const along = u.dot(cb.w);
        const keep = Math.exp(-(slide > 3 ? 0.9 : 3) * h);
        const lose = Math.exp(-(ay > 0.5 ? 1.2 : slide > 3 ? 2.6 : 6) * h);
        cb.w.addScaledVector(u, -along).multiplyScalar(lose).addScaledVector(u, along * keep);
      }
    }
    if (hit) this.events.push({ type: 'crashHit', impact: hit });

    // zur Ruhe kommen: flach auf Rücken oder Bauch, Hüfte knapp über dem Schnee
    const restK = cb.contact ? THREE.MathUtils.smoothstep(t, 0.9, 2.0) * (1 - THREE.MathUtils.smoothstep(slide, 2, 6)) : 0;
    if (restK > 0) {
      u.set(0, 1, 0).applyQuaternion(cb.q);
      a.copy(u).addScaledVector(n, -u.dot(n));
      if (a.lengthSq() < 1e-4) a.set(Math.cos(this._crashYaw), 0, -Math.sin(this._crashYaw)).cross(n);
      a.normalize();
      const tq = cb.tq.setFromUnitVectors(u, a).multiply(cb.q);
      // Brust nach oben oder unten (was näher ist)
      const chest = this._tmp3 || (this._tmp3 = new THREE.Vector3());
      chest.set(0, 0, -1).applyQuaternion(tq);
      const face = chest.dot(n) >= 0 ? n : this._tmp4 || (this._tmp4 = new THREE.Vector3());
      if (face !== n) face.copy(n).negate();
      tq.premultiply(this._q2.setFromUnitVectors(chest.addScaledVector(a, -chest.dot(a)).normalize(), face));
      cb.q.slerp(tq, 1 - Math.exp(-restK * 5 * dt));
      cb.w.multiplyScalar(Math.exp(-restK * 6 * dt));
    }
    rig.pivot.quaternion.copy(cb.q);
    rig.pivot.position.set(0, cb.h, 0);

    // Glieder
    cb.air = damp(cb.air, cb.contact ? 0 : 1, 8, dt);
    cb.drag = damp(cb.drag, cb.contact && slide > 2 ? 1 : 0, 5, dt);
    const flail = Math.min(1, cb.w.length() / 5) * (1 - restK);
    const sw = (fq, ph) => Math.sin(t * fq + s + ph) * flail;
    const brace = 1 - THREE.MathUtils.smoothstep(t, 0.12, 0.35);    // erster Moment: abfangen
    const front = this._crashFall === 'front' ? 1 : this._crashFall === 'back' ? -1 : 0;
    const air = cb.air * (1 - brace);
    const drag = cb.drag * (1 - brace) * (1 - restK);
    const calm = Math.max(0, 1 - air - drag - brace);
    const mix = (b, ai, dr, ca) => b * brace + ai * air + dr * drag + ca * calm;
    const target = {
      crouch: mix(0.7, 0.15 + sw(3.4, 0) * 0.25, 0.05, lerp(0.2, 0.25 + 0.15 * Math.sin(s), restK)),
      tuckLegs: mix(0.25, 0.25 + sw(3.1, 1) * 0.4, 0.05 + sw(2.3, 1) * 0.15, 0.15 + 0.15 * Math.sin(s * 1.3)),
      lean: mix(0.55 * front, 0.15 + sw(2.8, 2) * 0.3, -0.15, 0.05),
      twist: mix(0, sw(2.2, 3) * 0.6, sw(1.7, 3) * 0.3, 0.1 * Math.sin(s * 3)),
      lsx: mix(front >= 0 ? 1.7 : 0.9, 0.9 + sw(4.2, 4) * 0.9, 2.7, 0.9 + 0.6 * Math.sin(s * 2.1)),
      lsz: mix(-0.5, -1.45 + sw(3.6, 5) * 0.35, -0.55, -1.3),
      lel: mix(0.5, 0.3 + sw(3.9, 6) * 0.3, 0.25, 0.35),
      rsx: mix(front >= 0 ? 1.7 : 0.9, 0.9 + sw(3.8, 7) * 0.9, 2.7, 0.6 + 0.6 * Math.sin(s * 1.7)),
      rsz: mix(0.5, 1.45 + sw(3.3, 8) * 0.35, 0.55, 1.25),
      rel: mix(0.5, 0.3 + sw(3.5, 9) * 0.3, 0.25, 0.45),
      legBack: mix(-0.2 * front, sw(2.9, 10) * 0.5, 0.1, 0),
      skiSplay: mix(0.2, 0.45 + sw(2.4, 11) * 0.25, 0.3, 0.25),
    };
    this._blendPose(target, dt, 11);
  }

  /**
   * Pose weich nachführen: gedämpfte Feder je Gelenkwert statt linearem
   * Hinziehen. Bewegungen beschleunigen und bremsen dadurch natürlich und
   * federn minimal nach (Arme schwingen mit, Landungen federn ab).
   */
  _blendPose(target, dt, rate) {
    // Pop: den Stand kurz verbreitern, ohne Spitzen oder Enden zusammenzudrehen.
    if (!this.rig.isBoard && this._popSpread > 0.01) {
      const k = Math.sin(Math.min(1, this._popSpread) * Math.PI * 0.5);
      target.stance = (target.stance || 0) + 0.09 * k;
      this._popSpread *= Math.exp(-dt * 2.6);
    } else this._popSpread = 0;
    const p = this._pose;
    const v = this._poseVel || (this._poseVel = {});
    const w = rate * 0.95;          // Eigenfrequenz
    const zeta = 0.82;              // leicht unterdämpft: kaum sichtbares Nachfedern
    const steps = dt > 1 / 50 ? 3 : dt > 1 / 90 ? 2 : 1;
    const h = Math.min(dt, 0.06) / steps;
    // Lockerer Körper (Wunsch des Besitzers): Arme und Oberkörper federn
    // weicher und schwingen etwas nach, Beine und Ski bleiben genau (Boden).
    // Bei Grabs und beim Anschieben straff, damit die Hände treffen.
    const loose = this.grab || this.poling || this.state === 'crash' ? 0 : 1;
    // Trägheit: der Körper wird beschleunigt, Arme und Oberkörper hängen nach
    // (Landung: Arme sacken nach; Schwung: Arme pendeln aus der Kurve;
    // Bremsen: Oberkörper kippt vor). Nur Darstellung, Physik unverändert.
    if (loose && dt > 0) {
      // Tempo-Sprünge (Absprung, Landung) über ein paar Bilder verteilen: gleich
      // viel Schwung in den Armen, aber kein Ruck in einem einzigen Bild
      const pv = this._inVel || (this._inVel = this.vel.clone());
      const fk = 1 - Math.exp(-14 * dt);
      const dvx = (this.vel.x - pv.x) * fk, dvy = (this.vel.y - pv.y) * fk, dvz = (this.vel.z - pv.z) * fk;
      pv.x += dvx; pv.y += dvy; pv.z += dvz;
      const hs = Math.sin(this.heading || 0), hc = Math.cos(this.heading || 0);
      const dir = this.switch ? -1 : 1;
      const cl = (x) => THREE.MathUtils.clamp(x, -4, 4);
      const fwd = cl((-hs * dvx - hc * dvz) * dir);
      const side = cl((hc * dvx - hs * dvz) * dir);
      const up = cl(dvy);
      // Landung (Wunsch des Besitzers): Knie und Arme sacken nur leicht nach, nicht übertrieben
      v.crouch = (v.crouch || 0) + Math.max(0, up) * 0.18;
      v.lsx = (v.lsx || 0) - up * 0.3 - fwd * 0.35;
      v.rsx = (v.rsx || 0) - up * 0.3 - fwd * 0.35;
      v.lsz = (v.lsz || 0) - side * 0.55 - Math.max(0, up) * 0.08;
      v.rsz = (v.rsz || 0) - side * 0.55 + Math.max(0, up) * 0.08;
      v.lel = (v.lel || 0) + Math.abs(up) * 0.1;
      v.rel = (v.rel || 0) + Math.abs(up) * 0.1;
      v.lean = (v.lean || 0) - fwd * 0.25 + Math.max(0, up) * 0.12;
      v.twist = (v.twist || 0) - side * 0.12;
      v.headRoll = (v.headRoll || 0) + side * 0.15;
    } else if (this._inVel) this._inVel.copy(this.vel);
    const airK = this.state === 'air';
    for (const k of POSE_KEYS) {
      const goal = target[k] ?? 0;
      let x = p[k];
      let vel = v[k] || 0;
      let wk = w, zk = zeta;
      // in der Luft stärker gedämpft: weich, aber ohne Nachwippen (Wunsch des Besitzers: smooth)
      if (loose && ARM_POSE_KEYS.has(k)) { wk = w * 0.62; zk = airK ? 0.9 : 0.5; }
      else if (loose && TORSO_POSE_KEYS.has(k)) { wk = w * 0.78; zk = airK ? 0.94 : 0.62; }
      for (let i = 0; i < steps; i++) {
        vel += (wk * wk * (goal - x) - 2 * zk * wk * vel) * h;
        x += vel * h;
      }
      p[k] = x;
      v[k] = vel;
    }
    // Landung (Wunsch des Besitzers): am Boden nie tiefer in die Knie als halb,
    // ausser die Haltung will es selbst (Pop laden)
    if (this.state === 'ground' && !this.rig.isBoard) {
      const cap = Math.max(0.7, target.crouch ?? 0);
      if (p.crouch > cap) { p.crouch = cap; v.crouch = Math.min(0, v.crouch || 0); }
    }
    applyPose(this.rig, p);
  }
}
