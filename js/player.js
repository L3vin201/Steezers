// ==========================================================================
// player.js – Fahrer-Figur und Fahrphysik
//
// Physik (realistisch, aber gut steuerbar):
// - Echte Erdbeschleunigung. Am Boden wirkt nur der Hangabtrieb, dazu
//   Schneereibung und Luftwiderstand (k·v²).
// - Board führen: Kräfte quer zum Board sind auf die Haftung der Kante begrenzt.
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
import { LINE } from './park.js';
import { outfit } from './outfit.js';
import { Ragdoll } from './ragdoll.js';
import { buildBoard, placeBoard, applyBoardOutfit, boardPose, boardUpperBody, boardGrabDef, boardGripPoint, boardPushPose, skatePushFeet, skateContactZ, settleBoard, BOARD_SPREAD, BOARD_CROUCH, BOARD_LEAN, SKATE_FLIPS } from './skateboard.js';

// --------------------------------------------------------------------------
// Feintuning – alle Werte an einer Stelle
// --------------------------------------------------------------------------

export const TUNING = {
  gravity: 9.81,
  // Widerstände
  // Skate-Spiel (Beton): Rollen statt Gleiten, Anschieben bringt mehr Tempo
  rollFriction: 0.018,  // Rollwiderstand Räder auf Beton (μ)
  skatePushMax: 6.2,    // ~22 km/h: darüber bringt Anschieben nichts mehr (Wunsch des Besitzers: realistisch)
  skatePump: 3.2,       // Pumpen in der Rundung (m/s² mit W): Schwung in Bowl und Mini-Ramp (Wunsch des Besitzers: mehr Schwung)
  skatePush: 5.0,       // Beschleunigung beim Fusskontakt (m/s²): ein Tritt aus dem Stand ≈ 1.2 m/s
  skatePop: 3.05,
  skatePopCharge: 1.25,
  skateCoyote: 0.055,
  skateGrip: 7.4,
  skateTurnRadius: 4.8,
  skateRailFriction: 0.55,   // m/s²; Grinds halten das Tempo gut (Skate-Gefühl), Boardslides bremsen mehr
  skateLedgeFriction: 0.8,
  skateSpinMax: 6.0,    // rad/s (realistischer: 360 braucht gut Airtime)
  skateSpinAccel: 43,
  skateSpinAssistTime: 0.42,
  skateSpinAssistAngle: THREE.MathUtils.degToRad(48),
  skateBodyFlipMax: 5.0, // rad/s (Wunsch des Besitzers: realistischer, nicht zu schnell); mit Eindrehen braucht ein Flip mehr Airtime als ein flacher Ollie
  skateBodyFlipResponse: 8,
  skateBodyFlipWindow: 0.45, // s: nur beim Absprung Drehung aufbauen, danach trägt der Schwung
  skateBodyFlipRelease: 6,
  skateFlipAssistTime: 0.84,
  skateFlipAssistAngle: THREE.MathUtils.degToRad(88),
  skateFlipAssistSpeed: 5.0, // rad/s
  drag: 0.0054,         // Luftwiderstand aufrecht (k in a = k·v²) – bestimmt das Endtempo (~13 % schneller, Maps sind dafür länger)
  // Kante / Kurven
  carveLoss: 0.035,     // kleiner Tempoverlust auf sauberer Kante pro Radiant
  skidFriction: 0.55,   // Bremswirkung beim Rutschen (μ quer)
  brakeDecel: 5.5,      // Bremsen mit quergestellten Board (m/s²)
  // Stöcke
  // Absprung
  chargeTime: 0.5,
  // Rotation (Drehimpuls)
  airDrag: 0.0020,      // weniger Bremsen in der Luft
  // Landung
  landYaw: THREE.MathUtils.degToRad(40),   // bis hier gilt die Landung als sauber (Spin)
  landSpinSpeed: 0.48,  // Ausdrehen auf dem Boden, unabhängig vom Tempo in der Luft
  landSpinMax: THREE.MathUtils.degToRad(187.2),
  landPitch: THREE.MathUtils.degToRad(30),
  transLandAssist: THREE.MathUtils.degToRad(100),   // Landehilfe in Rundungen (Wunsch des Besitzers: clean in den Wänden landen)
  crashBodyFlipPitch: THREE.MathUtils.degToRad(38),
  // Sturz nur, wenn man nicht auf den Board landet (Kopf/Rücken/Nase voran).
  // Unter-/überdreht auf den Board: man rutscht kurz und dreht sich gerade.
  crashPitch: THREE.MathUtils.degToRad(72),
  railFlipMax: THREE.MathUtils.degToRad(40), // mehr Flip-Neigung beim Aufkommen auf der Rail = Sturz
  offPiste: 12,         // so weit (m) kommt man neben die Piste, dann ist der Wald im Weg
  crashTime: 1.65,     // Aufstehen, sobald der Sturz abgefangen ist
  // Rails & Boxen
  wallCrash: 8.5,       // Aufpralltempo (m/s) gegen ein Gebäude, ab dem man stürzt
  railTapTime: 0.14,    // kürzer gedrückt = Antippen (Swap)
  butterMin: 1.2,       // ab diesem Tempo geht ein Butter
  railHop: 1.2,
};

const UP = new THREE.Vector3(0, 1, 0);
// Hilfsvektoren für die weiche Boden-Normale (groundAt)
const _gp = new THREE.Vector3(); const _ga = new THREE.Vector3(); const _gb = new THREE.Vector3(); const _gc = new THREE.Vector3();
const _gfn = new THREE.Vector3();
const _na = new THREE.Vector3(); const _nb = new THREE.Vector3(); const _nc = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2;
        // Landung schräg: unter einer Vierteldrehung über der Stellung → zurück drehen
// Spin-Boost (Wunsch des Besitzers): ganz am Anfang etwas langsamer, dann schnell
// hoch über das normale Tempo und weich zurück – fühlt sich wie ein Schub an.
// Gesamtwinkel nach ~0.5 s etwa gleich wie vorher (gleichmässig).
    // s: ab hier der Schub (Kamera-Stoss), vorher weiches Anlaufen (spinAccel)
    // kleine, weiche Spitze (× spinMax) – kein Tempo-Sprung mitten in der Drehung
     // s: Dauer des weichen Schubs
   // rad/s²: Spin läuft beim Loslassen weich aus (statt hartem Stopp), Auslauf ~100°
   // rad/s: Ausrichten ohne Schwung (langsam, weich – Wunsch des Besitzers)
const GETUP_SPEED = 7;      // m/s: Grundtempo nach dem Aufstehen (Wunsch des Besitzers)
const GETUP_T = 0.8;
        // s: vom Liegen in die Fahrhaltung
 // rad/s²: automatisches Ausrichten in der Luft (Tasten los)

/** Winkel auf -PI..PI */
export const wrapAngle = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

// Dieselbe weiche Apex-Kurve für den Flug und die Landepunkt-Vorschau.

// Beim Wechsel löst sich der alte Kontakt zuerst, dann greift die Hand neu.
function updateGripContact(contact, want, dt, airborne) {
  if (want && want !== contact.def && contact.weight < 0.12) {
    contact.def = want;
    contact.solution = null;
    contact.weight = 0;
  }
  const holding = !!want && want === contact.def;
  // Ein Grab-Wechsel bewegt beide Arme und die Board. Die alte Stütze etwas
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
const WALK_FRONT = 0; // Körper-Drehung, bei der der Fahrer nach vorne (Gehrichtung) schaut
const PIVOT_Y = 0.9; // Drehpunkt für Spins/Flips (ungefähr Hüfte)
const _footAlign = new THREE.Vector3();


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
    arms[side < 0 ? 'L' : 'R'] = { shoulder, elbow, hand };
  }

  // --- Beine: Baggy-Hose staucht sich über den Schuhen, Bindung, Board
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
    legs[side < 0 ? 'L' : 'R'] = { hip, knee, ankle };
  }

  const rig = { root, pivot, body, hips, torso, head, arms, legs, materials: M, helmet, beanie, gaiter };
  if (riderModel) {
    const kind = riderModel.userData.kind;
    (kind === 'mixamo' ? attachMixamo : kind === 'rigged' ? attachRigged : kind === 'lowpoly' ? attachLowpoly : attachModel)(rig);
  }
  // --- Board (Locker → Gear): erst nach dem Modell anhängen (das räumt die
  // Code-Teile am Körper weg). Hängt am Drehpunkt, liegt jedes Bild unter den Füssen (syncRig)
  rig.board = buildBoard();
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

// --------------------------------------------------------------------------

let riderModel = null;
export const modelsVersion = () => riderModel ? 1 : 0;

/**
 * Fahrer-Modelle (Meshy, Mixamo-Skelett) und was je Modell anders ist:
 * slotRef = mittlere Helligkeit je Farbzone im Original (aus dem Masken-Skript),
 * shinK = Unterschenkel-Länge.
 */
const RIDER_MODELS = {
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
    // Kopf (Wunsch des Besitzers: clean): Haare, Brauen und Augen liegen in der Maske in der
    // Jacken-Zone, der Mützenrand ist pro Dreieck zackig → im Shader neu getrennt (hairShader)
    hair: { head: 1.465, brim: 1.553, wrist: -0.045, hem: 0.128, color: [0.032, 0.026, 0.022] },
  },
};
const RIDER_URL = 'assets/models/rider_skater.glb?v=1';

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
 * hängen, rücken zur Fussmitte; die Sohle bleibt auf gleicher Höhe (Board und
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
 * vorne = -z), relativ zum Knöchel.
 */
function measureBoot(model, F, foot, footY) {
  const v = new THREE.Vector3();
  let toe = 0, heel = 0, sole = 0, n = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(F);
      if (v.y > footY + 0.03 || Math.sign(v.x) !== Math.sign(foot.x) || Math.abs(v.x - foot.x) > 0.15) continue;
      const z = v.z - foot.z;
      toe = Math.min(toe, z);
      heel = Math.max(heel, z);
      sole = Math.max(sole, foot.y - v.y);
      n++;
    }
  });
  if (n < 10) return { toe: -0.21, heel: 0.06, sole: ANKLE_H };
  return { toe, heel, sole };
}

// Farbzonen der Maske (Wert im Rotkanal) → Outfit
const SLOTS = ['', 'jacket', 'accent', 'pants', 'gloves', 'headwear', 'lens', 'frame', 'skin', 'recess', 'boots', 'gaiter', 'gaiterNeck'];
// mittlere Helligkeit (linear) jeder Zone im Original – daraus wird die
// Schattierung der Textur auf die neue Farbe übertragen (tools/meshy/build_mask_rookie.py)
// Schuhe: Bezug auf die helle Schale (nicht den Median mit Sohle und Schnallen)
const SLOT_REF = RIDER_MODELS['rider_skater.glb'].slotRef;   // Ersatz, falls ein Modell keine eigenen Werte hat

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
          ${riderModel && riderModel.userData.cfg && riderModel.userData.cfg.hair ? hairShader(riderModel.userData.cfg.hair) : ''}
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
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh) drop.push(o); });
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
  // Meshy-Board ist dünn: Fahrer 2 cm höher, damit Belag und Platte über dem Boden liegen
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
  }
  rig.legLen = (d('LeftUpLeg', 'LeftLeg') + d('LeftLeg', 'LeftFoot') * SHIN_K) * LEG_K;
  // Arme eng am Körper: Modelle mit eigenem (Meshy-)Skelett verformen die Jacke selbst
  rig.armMin = armClearance(model, F, bones, P) * (cfg.armMinK ?? 1);
  rig.legSpread = cfg.legSpread || 0;
  rig.hipsExtra = (P('Hips').y - P('LeftUpLeg').y) + (P('LeftFoot').y - footY);
  // Schuhsohle relativ zum Knöchel (umgedreht: vorne = -z), aus dem Modell gemessen
  const boot = measureBoot(model, F, P('LeftFoot'), footY);
  const shoeScale = THREE.MathUtils.clamp(0.272 / (boot.heel - boot.toe), 0.74, 0.95);
  rig.shoe = { sole: boot.sole * 0.94, center: -(boot.toe + boot.heel) * 0.5 * shoeScale };
  const shoeFit = new THREE.Matrix4().makeScale(shoeScale, 0.94, shoeScale);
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
    if (anchor.endsWith('Foot')) D.multiply(shoeFit);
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
  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh) drop.push(o); });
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
    const l = rig.legs[sideOf[m]];
    l.hip.position.copy(pos[`hip_${m}`]).sub(pos.hips);
    l.knee.position.set(0, -dist(`hip_${m}`, `knee_${m}`), 0);
    l.ankle.position.set(0, -dist(`knee_${m}`, `ankle_${m}`), 0);
  }
  rig.legLen = dist('hip_L', 'knee_L') + dist('knee_L', 'ankle_L');
  rig.hipsExtra = (pos.hips.y - pos.hip_L.y) + (pos.ankle_L.y - footY);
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

  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh) drop.push(o); });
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

  const drop = [];
  rig.root.traverse((o) => { if (o.isMesh) drop.push(o); });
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
export function syncRig(rig, updateBoard = true, fitStance = false) {
  const mdl = rig.model;
  if (!mdl) { rig.root.updateMatrixWorld(true); if (updateBoard) placeBoard(rig, ANKLE_H, PIVOT_Y, fitStance); return; }
  updateJoints(rig);
  if (updateBoard) placeBoard(rig, ANKLE_H, PIVOT_Y, fitStance);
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
  applyBoardOutfit(rig, o);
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
// (+ = Knie nach aussen), yaw/roll/pitch = Lage des Board (Spitze aussen, Kante, Spitze hoch)
const LEG_KEYS = ['hip', 'knee', 'abd', 'rot'];
// Jeder Board einzeln (zusätzlich, ohne Grab): skiP = Spitze hoch (+) / runter,
// skiR = Kante, skiY = Spitze aussen (negativ), foot = Fuss vor (+) / zurück (Schere)

   // Stärke der Einzelbewegungen der Board auf Rails/Tubes
// Lockerer Körper: diese Werte federn weicher nach (siehe _blendPose)
const ARM_POSE_KEYS = new Set(['lsx', 'lsz', 'lel', 'rsx', 'rsz', 'rel', 'armFollow']);
const TORSO_POSE_KEYS = new Set(['lean', 'twist', 'roll', 'headRoll']);
const POSE_KEYS = ['crouch', 'tuckLegs', 'lean', 'twist', 'lsx', 'lsz', 'lel', 'rsx', 'rsz', 'rel', 'legBack', 'armFollow', 'edge', 'stance', 'roll', 'legDiff', 'headRoll',
  'legDirect', ...LEG_KEYS.map((k) => k + 'L'), ...LEG_KEYS.map((k) => k + 'R')];
// So weit lässt sich ein Knie im Schuh beugen (rad, ~132°); bei Grabs
// (Füsse unter den Hintern gezogen) bis ~152° – die Arme sind kurz, der Board
// muss zur Hand kommen
// Unterarme nach unten statt in Verlängerung der Oberarme nach aussen
const FOREARM_DOWN = 0.8;
const KNEE_MAX = 2.3;
const KNEE_MAX_GRAB = 2.65;

export function basePose() {
  return { crouch: 0.25, tuckLegs: 0, lean: 0.2, twist: 0, lsx: 0.35, lsz: -0.25, lel: 0.5, rsx: 0.35, rsz: 0.25, rel: 0.5, legBack: 0, armFollow: 0, edge: 0, stance: 0, roll: 0, legDiff: 0, headRoll: 0,
    legDirect: 0, hipL: 0.4, kneeL: 0.8, abdL: 0, rotL: 0, hipR: 0.4, kneeR: 0.8, abdR: 0, rotR: 0 };
}


// ==========================================================================
// Grabs – nach echter Freeski-Technik, je Bein einzeln (Winkel in Grad).
// Die Hand greift per IK an den Board (hand, Board, grip: x = + aussen am Board,
// z = − Richtung Spitze). Beine: hip/knee beugen, abd = Knie nach aussen,
// rot = Bein drehen (+ = Knie/Spitze nach aussen), yaw = Skispitze nach
// aussen, rollS = Board kippen (+ = Aussenkante hoch), pitch = Spitze hoch (−

// die Beine geht. tweak kommt mit der Haltedauer dazu, free = Varianten für
// den freien Arm (pro Sprung zufällig). Alles für die rechte Hand; im Spin
// wird je nach Drehrichtung gespiegelt.
// ==========================================================================
const D2R = Math.PI / 180;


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
/**
 * Kopf des Skaters sauber trennen (nur aus der Ruhelage + Textur, Zone pro Punkt wäre zackig):
 * über dem Mützenrand (waagrecht, h.brim) = Mütze; darunter nach der Bemalung:
 * warme helle Stellen = Haut (Hautfarbe), Augen/Brauen vorne = Original-Bemalung,
 * sonst Haare in fester Haarfarbe (nicht mehr in der Jackenfarbe).
 */
function hairShader(h) {
  const f = (v) => v.toFixed(4);
  return `
          {
            float hr = length(vBind.xz);
            // Handgelenk: Ärmel/Haut als gerade Kante quer zum Unterarm (pro Punkt zackig)
            if ((sid == 1 || sid == 8) && abs(vBind.x) > 0.36 && vBind.y < 1.1) {
              float tw = dot(vec2(abs(vBind.x), vBind.y) - vec2(0.463, 0.870), vec2(0.6326, -0.7745));
              sid = tw > ${f(h.wrist)} ? 8 : 1;
            }
            // Hosensaum/Schuh: waagrechte Kante (pro Punkt zackig)
            if ((sid == 3 || sid == 10) && vBind.y < 0.2) sid = vBind.y > ${f(h.hem)} ? 3 : 10;
            // Nacken unter den Haaren (in der Maske Jacke): Haut
            if (sid == 1 && vBind.y > ${f(h.head - 0.03)} && vBind.y <= ${f(h.head)} && hr < 0.095) sid = 8;
            if (vBind.y > ${f(h.head)} && hr < (vBind.y > 1.5 ? 0.17 : 0.125) && sid != 4) {
              if (vBind.y >= ${f(h.brim)}) { if (sid != 8 || hr > 0.11) sid = 5; }
              else {
                vec3 tc = diffuseColor.rgb;
                float hl = dot(tc, vec3(0.2126, 0.7152, 0.0722));
                bool warm = tc.r - tc.b > 0.08 && hl > 0.16;
                bool eyes = vBind.z > 0.05 && abs(vBind.x) < 0.085 && vBind.y < 1.545 && vBind.y > 1.49;
                // Seiten und hinten: Haaransatz als glatte Linie (über den Ohren, hinten tiefer),
                // die Bemalung ist dort zackig
                bool back = vBind.z < 0.04 || (abs(vBind.x) > 0.078 && vBind.z < 0.085);
                float hairline = mix(1.528, 1.488, smoothstep(0.0, -0.09, vBind.z));
                if (back) { if (vBind.y < hairline) sid = 8; else sid = -2; }
                else if (warm) sid = 8;
                else if (eyes && vBind.y < 1.527) sid = 0;                 // Augen: Original-Bemalung
                if (sid == 8 || sid == 0) {}
                else { diffuseColor.rgb = vec3(${h.color.map(f).join(', ')}) * (0.8 + 0.6 * clamp(hl * 3.0, 0.0, 1.0)); sid = -1; }
              }
            }
          }`;
}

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
   // rad: Stöcke in der Hocke klar aussen an den Beinen vorbei (V ist hier egal, Wunsch des Besitzers)
   // rad: Switch – führender Board (Oberschenkel nach hinten)
const RIDE_POSE = { lean: 0.14, sx: 0.22, sz: 0.13, el: 0.42, pole: -1.15 };   // sz: Arme beim Fahren etwas vom Körper weg (Wunsch des Besitzers)
// Kurvenlage der Board (Optik): Freestyler legen sich weniger flach in die Kurve
const SKI_LEAN_VIS = 0.6;
const TURN_LEAN = 0.9;   // Vorzeichen/Stärke: Oberkörper in die Kurve (Zehen-/Fersenseite)
const HIP_SPREAD = 0.04; // rad je Bein nach aussen: etwas breiterer, sicherer Stand (überall gleich)


const _eAnk = new THREE.Euler();
/**
 * Fussgelenk: Ausgleich, damit der Fuss parallel zum Becken bleibt (Hüfte
 * und Knie zurückdrehen, Abspreizen ausgleichen), darauf die Lage von Schuh
 * und Board (leg.shoeRotation).
 */
function setAnkle(leg) {
  _eAnk.set(-(leg.hip.rotation.x + leg.knee.rotation.x), 0, -leg.hip.rotation.z);
  leg.ankle.quaternion.setFromEuler(_eAnk);
}

export function applyPose(rig, p) {
  // Board (fahrend): die Board der einzelnen Beine (kurzes/langes Bein,
  // Schere, Board aufkanten …) heben sonst Nose oder Tail an – beide Füsse bleiben gleich
  if ((!rig.boardHeld)) p = boardPose(rig, p);
  // Beine: Oberschenkel vor, Unterschenkel zurück, Board bleiben parallel
  // Hocke nur so tief, wie das Knie im Schuh mitmacht (Knie = 2 × Beugung):
  // sonst sitzt die Hüfte tiefer als das Bein reicht und die Board stecken im Boden
  // Board (fahrend): etwas tiefer in den Knien
  const crouchBend = Math.min(0.15 + (p.crouch + ((!rig.boardHeld) ? BOARD_CROUCH : 0)) * 0.95, KNEE_MAX / 2);
  const legAngle = crouchBend + p.tuckLegs * 0.7;
  const bend0 = Math.min(legAngle, 1.35);
  // Langes und kurzes Bein (Kurvenlage): legDiff = so viele Meter ist das
  // linke Bein kürzer (das rechte entsprechend länger). Beide Board bleiben so
  // auf dem Boden, wenn der Körper sich in die Kurve legt.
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
    // Knie nie weiter als im Schuh möglich (sonst Schuh am Hintern, Board im Oberschenkel)
    let kneeX = Math.max(-KNEE_MAX, -bend * 2 - p.tuckLegs * 0.25);
    const dl = p.legDirect || 0;
    if (dl > 0) {
      hipX = lerp(hipX, p['hip' + key], dl);
      kneeX = lerp(kneeX, -Math.min(KNEE_MAX_GRAB, p['knee' + key]), dl);
    }
    // Fuss vor/zurück (Schere): Oberschenkel vor, Knie gleich viel auf – der
    // Unterschenkel behält seine Neigung, der Fuss rutscht nach vorne
    leg.hip.rotation.x = hipX;
    leg.knee.rotation.x = kneeX;
    // Beine leicht gespreizt: die weite Hose klebt sonst zusammen
    // breiter Stand: das ganze Bein kippt um die Vorwärtsachse des Beckens
    // nach aussen (Reihenfolge ZYX: zuerst abspreizen, dann beugen), der
    // Knöchel kippt genau zurück – Board bleiben parallel, Schuhe gerade
    const spread = HIP_SPREAD + (rig.legSpread || 0) + (p.stance || 0) + ((!rig.boardHeld) ? BOARD_SPREAD : 0);
    if (leg.hip.rotation.order !== 'ZYX') leg.hip.rotation.order = 'ZYX';
    const abd = spread + (dl > 0 ? p['abd' + key] * dl : 0);
    leg.hip.rotation.z = side * abd;
    leg.hip.rotation.y = dl > 0 ? -side * p['rot' + key] * dl : 0;   // + = Knie nach aussen
    setAnkle(leg);
  }
  rig.hips.position.y = (rig.legLen || L_THIGH + L_SHIN) * Math.cos(crouchBend) + (rig.hipsExtra ?? ANKLE_H + 0.03);

  // alle drei Achsen setzen: die Grab-IK kippt den Oberkörper auch seitlich,
  // das muss danach wieder auf 0 (sonst fährt man schief weiter)
  // roll: Oberkörper seitlich (Angulation – Hüfte innen, Schultern bleiben ruhiger)
  rig.torso.rotation.set(-p.lean, p.twist, p.roll || 0);
  rig.head.rotation.x = p.lean * 0.6;
  rig.head.rotation.z = p.headRoll || 0;
  // Board: Schultern leicht offen, Kopf schaut über die vordere Schulter in Fahrtrichtung
  rig.head.rotation.y = 0;
  if ((!rig.boardHeld)) boardUpperBody(rig);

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
  syncRig(rig, true, rig.switchStance != null);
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
    this.heading = 0;        // Richtung, in die die Board gleiten (Yaw), 0 = bergab (-Z)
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
    this._ikG = new THREE.Vector3();
    this._pose = basePose();
    this._ragdoll = new Ragdoll();
    this._rdGround = (x, z, y, n) => this.groundAt(x, z, y, n);

    this.reset(LINE.start);
  }

  get d() { return -this.pos.z; }
  get speed() { return this.vel.length(); }
  /** Tempo für Anzeige/Kamera: ohne die unsichtbare Luftbremse (siehe _updateAir) */
  get shownSpeed() { return this.speed; }
  /** Luftbremse aufheben: das im Flug weggenommene Vorwärtstempo kommt zurück */

  setVisible(v) { this.rig.root.visible = v; }

  // ------------------------------------------------------------------------
  // Start / Respawn
  // ------------------------------------------------------------------------

  reset(d, speed = 0, lane = 0) {
    if (this._ragdoll.active) this._endRagdoll(false);
    if (this._looseBoard) {
      this.rig.pivot.add(this.rig.board);
      this._looseBoard = null;
    }
    this._getUp = null;          // Aufstehen (recover) setzt das danach selbst
    this.walk = null;
    this.rig.walkBlend = 0;
    // Auf der Pistenmitte (oder einer Lane daneben), Blick entlang der Piste
    const x = this.park.centerX(d) + lane;
    this.pos.set(x, 0, -d);
    this.pos.y = this.groundAt(x, -d, LINE.terrain?.maxSurfaceHeight ?? 50, this.normal);
    this.heading = Math.atan2(-this.park.centerX(d + 1) + this.park.centerX(d), 1);
    this.switch = false;
    this.state = 'ground';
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

    this.spin = 0;
    this._spinGoal = null;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this.grab = null;
    this._primaryContact = { def: null, weight: 0, solution: null };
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
    this._boardLift = 0;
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
    this.pushing = false;
    this.pushPhase = 0;
    this.rig.skatePush = null;
    this.rig.skatePushBlend = 0;
    this.rig.pushBoardY = null;
    this.crashT = 0;
    this.finished = false;
    this.maxD = d;
    this._smoothUp.copy(this.normal);
    this._crashOver = false;
    this._crashSeed = 0;
    this.rail = null;
    this.railS = 0;
    this.railSpeed = 0;
    this.railTime = 0;
    this.railOrient = 0;     // 0 = 50-50 (Board längs), ±PI/2 = Boardslide (quer)
    this.railTarget = 0;     // Ziel-Drehung auf der Rail (90°-Schritte)
    this.railInfo = null;    // was auf der aktuellen Rail passiert (für die Wertung)
    this.railPress = 0;      // -1 Tail-Press … 1 Nose-Press
    this._railCooldown = 0;
  }

  /** Nach einem Sturz wieder aufstehen und dort weiterfahren, wo man liegt
   *  (Wunsch des Besitzers: kein Zurücksetzen ans letzte Feature) */
  recover() {
    // Wunsch des Besitzers: kein Abblenden – im selben Bild Board wieder an,
    // aufstehen und weiterfahren. Rest-Tempo bleibt, mindestens GETUP_SPEED.
    const d = this.d;
    const lane = this.pos.x - this.park.centerX(d);
    const furthest = this.maxD;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this._ragdoll.active) this._endRagdoll(true);
    const from = { q: this.rig.pivot.quaternion.clone(), p: this.rig.pivot.position.clone(), rootY: this.rig.root.position.y, dy: null, t: 0 };
    // Board liegen noch im Boden: von dort an die Füsse gleiten lassen
    this.reset(d, Math.max(sp, GETUP_SPEED), lane);
    this.maxD = furthest;
    this._getUp = from;
    this.events.push({ type: 'getup' });
  }

  // ------------------------------------------------------------------------
  // Gehen mit dem Board unter dem Arm (Wunsch des Besitzers: wie in echt, im Fluss)
  // Absteigen: hinterer Fuss drückt das Tail, das Board springt in die Hand,
  // man läuft mit dem Schwung aus. Aufsteigen: Board vorne ablegen, draufstehen,
  // das Lauftempo bleibt.
  // ------------------------------------------------------------------------

  _stepOff() {
    this.state = 'walk';
    this.pushing = false;
    this.pushPhase = 0;
    this.charge = 0;
    this.braking = 0;
    this.walk = { mode: 'off', t: 0, blend: 0, speed: Math.hypot(this.vel.x, this.vel.z), step: 0, from: null };
    this.events.push({ type: 'stepOff' });
  }

  _stepOn() {
    const W = this.walk;
    W.mode = 'on';
    W.t = 0;
    W.from = null;
    this.events.push({ type: 'stepOn' });
  }

  _updateWalk(dt, c) {
    const W = this.walk;
    const T_OFF = 0.6, T_ON = 0.42;
    W.t += dt;
    if (W.mode === 'off') {
      W.blend = ease(Math.min(1, W.t / T_OFF));
      if (W.t >= T_OFF) {
        W.mode = 'walk';
        // switch abgestiegen: Blickrichtung = Gehrichtung, Board bleibt, wo es ist
        if (this.switch) { this.switch = false; this.rig.deckReversed = !this.rig.deckReversed; }
      }
    } else if (W.mode === 'on') {
      W.blend = 1 - ease(Math.min(1, W.t / T_ON));
    } else W.blend = 1;

    // Drehen: im Stand schnell, im Laufen etwas langsamer
    const turn = (W.mode === 'on' ? 0.8 : lerp(3.4, 2.2, Math.min(1, W.speed / 3.5))) * (W.mode === 'off' ? W.blend : 1);
    this.heading -= c.steer * turn * dt;
    // Tempo: W = gehen, mit Shift rennen, S = rückwärts; nach dem Absteigen läuft man aus
    let goal = c.pitch > 0.2 ? (c.slide ? 3.6 : 1.55) : c.pitch < -0.2 ? -0.7 : 0;
    if (W.mode === 'on') goal = Math.max(W.speed, 0);
    const acc = W.speed > goal ? (W.mode === 'off' ? 3.2 : 4.5) : 2.6;
    W.speed = approach(W.speed, goal, acc * dt);

    const hx = -Math.sin(this.heading), hz = -Math.cos(this.heading);
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += hx * W.speed * dt;
    this.pos.z += hz * W.speed * dt;
    // Boden: Stufen bis ~45 cm gehen hoch, höher = Hindernis
    const g = this.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.5, this.normal);
    if (g - this.pos.y > 0.45) {
      this.pos.x = ox; this.pos.z = oz;
      W.speed = 0;
    } else if (g >= this.pos.y - 0.05 || this.vel.y >= 0 && g > this.pos.y - 0.3) {
      this.pos.y = g;
      this.vel.y = 0;
    } else {
      // Kante hinunter: fallen
      this.vel.y -= TUNING.gravity * dt;
      this.pos.y = Math.max(g, this.pos.y + this.vel.y * dt);
      if (this.pos.y <= g) this.vel.y = 0;
    }
    this.vel.x = hx * W.speed;
    this.vel.z = hz * W.speed;
    this.normal.copy(UP);
    W.step += Math.abs(W.speed) * dt;
    this._keepInBounds(dt);
    if (this.state !== 'walk') return;

    if (W.mode === 'on' && W.t >= T_ON) {
      // auf dem Board: das Lauftempo bleibt (aus dem Rennen aufspringen)
      const sp = Math.min(4.2, Math.max(0, W.speed) + 0.35);
      this.state = 'ground';
      this.walk = null;
      this.rig.walkBlend = 0;
      this._landAge = 0.2;
      this.vel.set(hx * sp, 0, hz * sp);
      this.sinceGround = 0;
    }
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
    if (support) { support.box = null; support.trans = false; }

    const deck = park.deckHeightAt(x, d);
    if (deck != null && deck > h && deck <= fromY + 1.2) {
      const back = park.deckHeightAt(x, d - 0.12);
      const front = park.deckHeightAt(x, d + 0.12);
      const length = back != null && front != null ? 0.24 : 0.12;
      outNormal.set(0, 1, ((front ?? deck) - (back ?? deck)) / length).normalize();
      return deck;
    }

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
        if (support) { support.box = hit.object.userData.skateBoxSurface; support.trans = !!hit.object.userData.transition; }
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
        if (outNormal.y < 0.2 && !hit.object.userData.transition) outNormal.copy(UP);
      }
    }
    return h;
  }

  // ------------------------------------------------------------------------
  // Update pro Frame
  // ------------------------------------------------------------------------

  update(dt, c) {
    if (c.respawn && this.state !== 'crash') this.respawn(true);

    this._railCooldown = Math.max(0, this._railCooldown - dt);
    this._landAge += dt;
    this.kickerApproach = 0;
    this._queueSkateFlip(dt, c);


    // Board unter den Arm / wieder hinlegen (Wunsch des Besitzers)
    if (c.carryTap) {
      if (this.state === 'ground' && !this.butter && this.normal.y > 0.9) this._stepOff();
      else if (this.state === 'walk' && this.walk.mode === 'walk') this._stepOn();
    }

    if (this.state === 'ground') this._updateGround(dt, c);
    else if (this.state === 'walk') this._updateWalk(dt, c);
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
    this._slideHeld = !!c.slide;
  }

  /**
   * Figur, Pose und Grab-IK – einmal pro Bild (nach allen Physik-Schritten),
   * nicht pro Physik-Schritt: man sieht ohnehin nur ein Bild.
   */
  updateVisual(dt, c) {
    this._updateVisual(dt, c);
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
    const fwd = this._fwdFromHeading(this.heading, n, this._fwd);
    this._right.crossVectors(fwd, n).normalize();
    return fwd;
  }

  // ------------------------------------------------------------------------
  // Rundungen (Quarterpipe, Bowl, Mini-Ramp): Richtung auf der Fläche
  // «abgerollt» – fährt man geradeaus eine Quarterpipe hoch, zeigt das Brett
  // oben senkrecht nach oben, ohne zu kippen (auch genau senkrecht stetig).
  // heading bleibt der Winkel in der Ebene, als wäre die Rundung flach gelegt.
  // ------------------------------------------------------------------------

  /** Basis der Fläche: g = waagrecht von der Wand weg, side = waagrecht entlang, up = bergauf in der Fläche */
  _surfBasis(n) {
    const B = this._sb || (this._sb = { g: new THREE.Vector3(), side: new THREE.Vector3(), up: new THREE.Vector3() });
    const hl = Math.hypot(n.x, n.z);
    if (hl < 1e-4) return null;
    B.g.set(n.x / hl, 0, n.z / hl);
    B.side.set(-B.g.z, 0, B.g.x);                       // UP × g
    B.up.copy(UP).addScaledVector(n, -n.y).normalize();
    return B;
  }

  _fwdFromHeading(heading, n, out) {
    out.set(-Math.sin(heading), 0, -Math.cos(heading));
    const B = this._surfBasis(n);
    if (!B) return out;
    const a = -out.dot(B.g);        // Anteil in die Wand = bergauf
    const b = out.dot(B.side);
    return out.copy(B.up).multiplyScalar(a).addScaledVector(B.side, b).normalize();
  }

  /** Umkehrung: Richtung in der Fläche → heading */
  _headingFromDir(dir, n) {
    const B = this._surfBasis(n);
    let hx = dir.x, hz = dir.z;
    if (B) {
      const a = dir.dot(B.up), b = dir.dot(B.side);
      hx = -B.g.x * a + B.side.x * b;
      hz = -B.g.z * a + B.side.z * b;
    }
    if (hx * hx + hz * hz < 1e-8) return this.heading;
    return Math.atan2(-hx, -hz);
  }

  /** Weiche Normale eines Treffers (Attribut pn wie in groundAt) */
  _hitNormal(hit, out) {
    const pn = hit.object.geometry.attributes.pn;
    if (pn && hit.face) {
      const f = hit.face;
      const lp = hit.object.worldToLocal(_gp.copy(hit.point));
      const g = hit.object.geometry.attributes.position;
      THREE.Triangle.getInterpolation(lp, _ga.fromBufferAttribute(g, f.a), _gb.fromBufferAttribute(g, f.b), _gc.fromBufferAttribute(g, f.c),
        _na.fromBufferAttribute(pn, f.a), _nb.fromBufferAttribute(pn, f.b), _nc.fromBufferAttribute(pn, f.c), out);
      out.transformDirection(hit.object.matrixWorld);
      if (out.dot(_gfn.copy(f.normal).transformDirection(hit.object.matrixWorld)) < 0.7) out.copy(_gfn);
    } else if (hit.face) out.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    else out.copy(UP);
    return out.normalize();
  }

  /**
   * Boden senkrecht zur Fläche suchen (steile Rundungen). Strahl von etwas vor
   * der Fläche entlang −Normale. null = keine Fläche mehr (Coping / Kante).
   */
  _probeSurface(n) {
    const ray = this._ray;
    ray.set(this._tmp.copy(this.pos).addScaledVector(n, 0.45), this._tmp2.copy(n).negate());
    ray.near = 0;
    ray.far = 0.9;
    const hits = ray.intersectObjects(this.park.colliders, false, this._hits || (this._hits = []));
    let hit = null;
    for (const h of hits) if (h.object.userData.transition) { hit = h; break; }
    hits.length = 0;
    ray.far = Infinity;
    return hit;
  }

  _updateGround(dt, c) {
    const T = TUNING;
    const g = T.gravity;
    const n = this.normal;
    const speed = this.vel.length();

    // --- Lenken: Board drehen. Schnell = Radius der Taillierung, langsam = auf der Stelle
    // Weich ein- und auslenken (Tastatur ist sonst nur 0 oder 1): die Kurve
    // baut sich in ~0.1 s auf und klingt genauso weich wieder ab
    const sIn = Math.abs(c.steer) > Math.abs(this._steerS || 0) || Math.sign(c.steer) !== Math.sign(this._steerS || 0);
    const recovery = 1 - THREE.MathUtils.smoothstep(this._landAge, 0.04, 0.24);
    const steerResponse = this._landSkid > 0 ? 9 : lerp(9, 13, recovery);
    this._steerS = damp(this._steerS || 0, c.steer, sIn ? steerResponse : 10, dt);
    if (c.steer === 0 && Math.abs(this._steerS) < 0.003) this._steerS = 0;
    // Butter (Shift/LB): Board drehen auf Spitze oder Ende über den Boden,
    // Fahrtrichtung bleibt – dafür kein Carven (A/D dreht den Butter)
    this._updateSkateManual(dt, c, speed);
    const steer = this.butter ? 0 : this._steerS;
    const carveRate = speed / ((T.skateTurnRadius));
    const pivot = ((0.6)) * Math.max(0, 1 - speed / 7);
    const edgeGrip = (T.skateGrip);
    // schnell: nur so eng drehen, wie die Kante halten kann (sonst rutscht
    // man quer und verliert Tempo) – weite, saubere Carving-Bögen
    const gripTurn = (edgeGrip * 1.15) / Math.max(speed, 1);
    const turnRate = Math.min(Math.max(carveRate, pivot) + 0.25, Math.max(gripTurn, pivot + 0.25));
    const heading0 = this.heading;
    this.heading -= steer * turnRate * dt;

    // Drehrate der Board (für den Körper: Schultern hängen nach, Kopf schaut voraus)
    this._yawRate = damp(this._yawRate || 0, wrapAngle(this.heading - heading0) / dt, 10, dt);
    const fwd = this._directions(n);
    const speed0 = speed;
    const right = this._right;

    // --- Hangabtrieb (nur der Anteil parallel zum Hang)
    this.vel.addScaledVector(UP, -g * dt);
    this.vel.addScaledVector(n, -this.vel.dot(n));

    let vf = this.vel.dot(fwd);
    let vl = this.vel.dot(right);

    // --- Kante: lenkt die Bewegung in die Richtung der Board um (Tempo bleibt,
    // nur ein kleiner Carving-Verlust). Was die Kante nicht halten kann, rutscht.
    const gripMax = edgeGrip * (0.6 + 0.4 * n.y);
    const hs = Math.hypot(vf, vl);
    if (vf > 0.2 && hs > 0.3) {
      const phi = Math.atan2(vl, vf);                    // Winkel Bewegung ↔ Board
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
      // nach schiefer Landung: Spray und Rutschgeräusch, bis die Board gerade sind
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
    vf += this._skatePush(dt, c, wantsGo, vf);

    if (this.butter) {
      // Butter bremst: etwas über das belastete Ende, quer stehend deutlich mehr
      const B = this.butter;
      const side = Math.abs(Math.sin(B.yaw));
      const drag = (0.22 * B.press + 3.8 * side);
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), drag * dt);
      this.skid = Math.max(this.skid, side * 0.75 * B.press);   // Umgebung und Rutschgeräusch
    }
    // --- Widerstände: Schneereibung + Luft (immer gegen die Bewegung)
    // dragK je Map (z. B. Sunset Hills: richtig schnell, Wunsch des Besitzers)
    const k = T.drag * (LINE.dragK ?? 1);
    // langsam: etwas weniger Reibung (zügiger anfahren), ab ~12 m/s wie gehabt –
    // Endtempo und Kicker-Anfahrt bleiben gleich
    const fric = (T.rollFriction);
    const resist = (fric * g * n.y + k * speed * speed) * dt;
    if (Math.abs(vf) > 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), resist);

    // --- Bremsen: Board quer stellen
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

      // Big-Air-Schanze: Höchsttempo (sonst reicht die Landung nicht)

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
    // Eine Flip-Taste löst ihren eigenen Pop aus. Gehaltene Ollie-Taste lädt weiter.
    const released = !c.jump && (this.jumpHeld || c.jumpTap || this._queuedFlip);

    // --- Bewegen
    const wx = this.pos.x, wz = this.pos.z, wy = this.pos.y;
    this.pos.addScaledVector(this.vel, dt);
    this._keepInBounds(dt);
    if (this.state !== 'ground') return;

    // --- Bodenkontakt
    const support = (this._groundSupport ??= {});
    // Steile Rundung: Boden senkrecht zur Fläche suchen (bis senkrecht, Fakie zurück).
    // Nur auf Rundungs-Collidern – steile Flanken im Gelände (Buckel, Spine im Becken)
    // laufen über den normalen Boden (sonst hebt man dort jedes Bild kurz ab)
    if (this.normal.y < 0.9 && this._onTrans) {
      const hit = this._probeSurface(this.normal);
      if (!hit) {
        // über das Coping hinaus: abheben. Lip-Hilfe: fast senkrecht → fällt zurück in die Rampe
        if (this.normal.y < 0.55) {
          const B = this._surfBasis(this.normal);
          if (B) {
            const out = this.vel.x * B.g.x + this.vel.z * B.g.z;
            this.vel.x += B.g.x * (0.3 - out);
            this.vel.z += B.g.z * (0.3 - out);
          }
        }
        if (released) this._pop(this.normal);
        this._takeoff(this.popped && released);
        this._fromTransition = true;
        return;
      }
      this._onTrans = true;
      this.pos.copy(hit.point);
      this._hitNormal(hit, this._n);
      support.box = null;
      this._afterGroundContact(dt, speed0, released, support);
      return;
    }
    let h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, support);
    this._onTrans = !!support.trans;
    // Seitenwand einer Erhöhung/eines Hügels: abprallen statt hochteleportieren
    if (this._hitWall(wx, wz, h, wy)) h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, support);
    // Absprungkante im Gelände (LINE.terrain.lips, z. B. Holz-Kicker in Gap Yard): die
    // Normalen des Geländes sind über die Kante gerundet – ohne das schnappt man auf den
    // Tisch zurück. Beim Überfahren der Lippe mit der Richtung der Kicker-Fläche abheben.
    const lips = LINE.terrain?.lips;
    // Tempo-Fenster auf der Kicker-Fläche (L.vmin/L.vmax): grosse Sprünge landen so
    // immer auf der Landung – zu schnell = Flachstück dahinter, zu langsam = Tisch.
    if (lips) {
      const dB = -this.pos.z;
      for (const L of lips) {
        if (L.vmax == null || dB < L.d - (L.face ?? 5) || dB > L.d) continue;
        const sp = this.vel.length();
        const want = Math.min(L.vmax, Math.max(L.vmin ?? 0, sp));
        if (sp > 0.1 && Math.abs(want - sp) > 1e-3) this.vel.multiplyScalar(want / sp);
      }
    }
    if (lips && this.vel.y > 0.3) {
      const dA = -wz, dB = -this.pos.z;
      for (const L of lips) {
        if (!(dA < L.d && dB >= L.d)) continue;
        if (L.x0 != null && (this.pos.x < L.x0 || this.pos.x > L.x1)) continue;
        const sp = this.vel.length();
        const hl = Math.hypot(this.vel.x, this.vel.z) || 1;
        const rise = Math.max(0, L.slope * (-this.vel.z / hl));
        this.vel.set(this.vel.x / hl, rise, this.vel.z / hl).normalize().multiplyScalar(sp);
        this.pos.y = Math.max(this.pos.y, h + 0.003);
        if (released) this._pop(this.normal);
        this._takeoff(this.popped && released);
        return;
      }
    }
    // Felskante (Freeride): der Boden fällt steiler als ~60° in Fahrtrichtung weg →
    // abheben. Sonst klebt man an der Kante, rutscht die Wand hinunter und verliert
    // das Vorwärtstempo (Ruck in der Luft, Wunsch des Besitzers)
    if (this._n.y < 0.5 && this._n.x * this.vel.x + this._n.z * this.vel.z > 0) {
      if (!released && this._rollIn()) {
        this._afterGroundContact(dt, speed0, false, support);
        return;
      }
      if (released) this._pop(this.normal);
      this._takeoff(this.popped && released);
      return;
    }
    // Scharfe Kanten (LINE.sharpLips, z. B. Betonkeile in Gap Yard): wer nach oben fährt, hebt an der
    // Kante sofort ab – sonst schnappt man bei wenig Tempo auf den Tisch zurück (kein Absprung)
    const sharp = LINE.sharpLips && this.vel.y > 0.3 && h > this.park.heightAt(this.pos.x, -this.pos.z) + 0.01;   // nur auf Objekten (Keil), nicht im Gelände
    if (this.pos.y > h + (sharp ? 0.002 : 0.04)) {
      // Reinrollen (Drop-in): ohne Sprung über das Coping in eine Rundung →
      // der Wand folgen statt drüber hinaus in den flachen Boden zu fliegen
      if (!released && this._rollIn()) {
        this._afterGroundContact(dt, speed0, false, support);
        return;
      }
      // Kante: Boden fällt weg → Luft
      if (released) this._pop(this.normal);
      this._takeoff(this.popped && released);
      return;
    }
    this.pos.y = h;
    this._afterGroundContact(dt, speed0, released, support);
  }

  /**
   * Drop-in: man rollt ohne Sprung über ein Coping in eine Rundung hinein.
   * Statt abzuheben setzt der Fahrer oben an die Wand, das Tempo zeigt die Wand
   * hinunter (Betrag bleibt). true = hat geklappt.
   */
  _rollIn() {
    const ray = this._ray;
    ray.set(this._tmp.copy(this.pos).addScaledVector(UP, 0.05), DOWN);
    ray.near = 0;
    ray.far = 4.5;
    const hits = ray.intersectObjects(this.park.colliders, false, this._hits || (this._hits = []));
    const first = hits[0];
    hits.length = 0;
    ray.far = Infinity;
    if (!first || !first.object.userData.transition || first.point.y > this.pos.y - 0.25) return false;
    const n0 = this._hitNormal(first, this._rollN || (this._rollN = new THREE.Vector3()));
    const B0 = this._surfBasis(n0);
    if (!B0) return false;
    // nur wenn man in die Rundung hinein fährt (Wand fällt in Fahrtrichtung ab)
    if (this.vel.x * B0.g.x + this.vel.z * B0.g.z < 0.3) return false;
    const hit = this._probeSurface(n0);
    if (!hit || Math.abs(hit.point.y - this.pos.y) > 0.6) return false;
    this._hitNormal(hit, this._n);
    const B = this._surfBasis(this._n);
    if (!B) return false;
    const sp = this.vel.length();
    this.vel.addScaledVector(this._n, -this.vel.dot(this._n));
    const along = this.vel.length();
    this.vel.addScaledVector(B.up, -Math.sqrt(Math.max(0, sp * sp - along * along)));
    this.pos.copy(hit.point);
    this._onTrans = true;
    return true;
  }

  /** Gemeinsamer Rest nach dem Bodenkontakt (flach und auf Rundungen) */
  _afterGroundContact(dt, speed0, released, support) {
    // Belastung: was beim Umlenken auf die neue Bodenebene in den Boden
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
      this._pop(this.normal);
      // Ollie in einer steilen Rundung: gerade hoch und zurück in die Wand,
      // nicht über das Coping hinaus aufs Deck (sonst flache, harte Landung)
      let ollieOut = false;
      if (this._onTrans && this.normal.y < 0.75 && this.vel.y > 0) {
        const B = this._surfBasis(this.normal);
        if (B) {
          const out = this.vel.x * B.g.x + this.vel.z * B.g.z;
          // W + Ollie an der Wand = raus aus dem Becken aufs Deck (Ollie out)
          if ((this._prevPitch || 0) > 0.5) {
            ollieOut = true;
            if (out > -2.4) { this.vel.x += B.g.x * (-2.4 - out); this.vel.z += B.g.z * (-2.4 - out); }
          } else if (out < 0.3) { this.vel.x += B.g.x * (0.3 - out); this.vel.z += B.g.z * (0.3 - out); }
        }
      }

      this._takeoff(true);
      if (ollieOut) this._transAir = false;
      this._boxHop = support?.box ?? null;
    }
  }

  _skatePush(dt, c, wantsGo, speed) {
    const T = TUNING;
    if (this.butter || c.jump || c.jumpTap || this._queuedFlip || c.pitch < -0.3) {
      this.pushing = false;
      this.pushPhase = 0;
      return 0;
    }
    // Rampe/Bowl: nicht anschieben, sondern pumpen (in der Rundung in die Knie
    // drücken gibt Schwung, wie beim echten Skaten)
    this.pumping = false;
    if (this.normal.y < 0.985 && !this.pushing) {
      if (!wantsGo) return 0;
      this.pumping = true;
      const down = this.vel.y < 0 ? 1 : 0.6;     // runter gepumpt bringt am meisten
      return (T.skatePump ?? 3.2) * down * dt;
    }
    const canPush = wantsGo && speed < T.skatePushMax;
    if (!this.pushing && !canPush) return 0;
    this.pushing = true;
    const cadence = lerp(1.48, 1.18, THREE.MathUtils.smoothstep(speed, 1, T.skatePushMax));
    this.pushPhase += cadence * dt;
    if (this.pushPhase >= 1) {
      this.pushPhase %= 1;
      this.pushing = canPush;
    }
    const contact = THREE.MathUtils.smoothstep(this.pushPhase, 0.28, 0.37)
      * (1 - THREE.MathUtils.smoothstep(this.pushPhase, 0.63, 0.73));
    const traction = 1 - 0.72 * THREE.MathUtils.smoothstep(speed, 1, T.skatePushMax);
    return contact * traction * T.skatePush * dt;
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
    const r = (-this._manualAxleZ(B.end));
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
    // Board gehen beim Pop nur mit A/D auseinander, und dann nur leicht (Wunsch des Besitzers)
    this._popSpread = Math.abs(steer) > 0.3 ? 0.4 : 0;

    this._popPend = true;  // Pop am Boden, noch nicht abgehoben (Eindrehen halten)
    const T = TUNING;
    const popScale = LINE.terrain?.popScale?.(this.pos.x - this.park.centerX(this.d), this.d) ?? 1;
    const strength = (T.skatePop + T.skatePopCharge * this.charge) * popScale;
    // Der Abdruck ist auf flachem Boden senkrecht und folgt auf Rampen leicht der Fläche.
    this._tmp.copy(n).lerp(UP, (0.8)).normalize();
    this.vel.addScaledVector(this._tmp, strength);
    this.popped = true;
    this._lastPopCharge = this.charge;
    this.events.push({ type: 'pop', charge: this.charge });
    this._popExt = 0.32 + this.charge * 0.32;
    this.charge = 0;
  }

  _takeoff(popped) {
    // aus einem Butter abgesprungen: die Drehung auf dem Boden geht in den Spin über
    const butterYaw = this.butter ? this.butter.yaw : 0;
    const butterVel = this.butter ? this.butter.vel : 0;
    this.butter = null;
    this._boxHop = null;
    this.state = 'air';
    // Air aus einer steilen Rundung: in der Luft über der Wand bleiben (siehe _updateAir)
    this._transAir = !!this._onTrans && this.normal.y < 0.75;
    if (this._transAir) {
      const B = this._surfBasis(this.normal);
      if (B) (this._transG ||= new THREE.Vector3()).copy(B.g); else this._transAir = false;
    }
    this._landingTurn = false;
    this._steerS = 0;
    this.pushing = false;
    this.pushPhase = 0;
    this.popped = popped;
    this.sinceGround = 0;
    this.airTime = 0;
    this._deckLanding = null;
    // Punkte (tricks.js): Höhe über Boden, Weite und Beginn der Drehung messen
    this._airMaxH = 0;
    this._takeoffX = this.pos.x; this._takeoffZ = this.pos.z;
    this._spinStartT = null;
    this.spin = 0;
    this._spinGoal = null;
    this.flip = 0;
    this.spinVel = 0;
    this.flipVel = 0;
    this._spinStart = null;   // nur bei Rail-Ausstieg gesetzt (siehe _leaveRail)
    this._boostDir = 0;
    this._boostT = 0;
    this._spinDir = 0;
    this._lastSpinDir = 0;
    this._poseSpin = 0;
    this._poseSpinTrail = 0;
    this._poseFlip = 0;
    this._poseLandPrep = 0;
    // Dieselbe Rampen-Erkennung für Kamerarahmen und Luftbremse.
    const cx = this.park.centerX(this.d);
    const onKicker = (f) => f.type === 'kicker' && this.d > f.lip - f.length - 1 && this.d < f.lip + 3
      && Math.abs(this.pos.x - cx - (f.x || 0)) < (f.width || 8) / 2 + 2;
    this._kickF = LINE.features.find((f) => !f.hip && onKicker(f)) || null;
    this.kickerJump = !!this._kickF || LINE.features.some((f) => f.hip && onKicker(f));
    // Flat-Tricks geben keine Punkte (Wunsch des Besitzers): zählt nur ab Rampe,
    // Rundung, Kicker oder von etwas Erhöhtem (Ledge, Deck, Box) – oder mit
    // Höhenunterschied bis zur Landung (Treppe, Gap, auf eine Ledge)
    this._takeoffY = this.pos.y;
    this._takeoffObs = this.normal.y < 0.97 || this.kickerJump
      || this.pos.y > this.park.heightAt(this.pos.x, -this.pos.z) + 0.2;
    // Anschieben am Boden zählt erst nach Loslassen als Frontflip-Eingabe.
    this._pitchLock = (this._prevPitch || 0) > 0.28;
    this.grab = null;
    this.grab2 = null;
    this.grabTime = 0;
    this.airGrabs = {};
    this.airGrabOrder = [];   // Reihenfolge der Grabs (Grab-Wechsel: "Mute to Japan")
    this.flipTrick = null;
    this.airDouble = {};      // Sekunden mit zwei Grabs gleichzeitig (Double Grab)
    this.skid = 0;
    // Butter → Sprung: die Drehung auf dem Boden geht weiter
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
    if ((popped)) this.spinVel += -w * 3.4;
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
  _timeToLand(floor = this.park.heightAt(this.pos.x, -this.pos.z)) {
    if (LINE.terrain?.deckHeight && this.state === 'air') return this._timeToDeck();
    const agl = Math.max(0, this.pos.y - floor);
    const g = TUNING.gravity;
    const vy = this.vel.y;
    return (vy + Math.sqrt(vy * vy + 2 * g * agl)) / g;
  }

  _timeToDeck() {
    const cached = this._deckLanding;
    if (cached && this.airTime - cached.at < 0.045) return Math.max(0, cached.time - (this.airTime - cached.at));
    const step = 1 / 24;
    const drag = TUNING.airDrag * (LINE.dragK ?? 1);
    let { x, y, z } = this.pos;
    let { x: vx, y: vy, z: vz } = this.vel;
    let previous = Math.max(0, y - this.park.surfaceHeightAt(x, -z));
    let time = 0;
    while (time < 5) {
      time += step;
      // Gravitation und Luftwiderstand wie im Flug; über die Deckhöhe entlang
      // der Flugbahn testen, damit unter dem Gap kein falscher Boden zählt.
      const beforeY = vy;
      vy -= TUNING.gravity * step;
      const keep = Math.max(0, 1 - drag * Math.hypot(vx, vy, vz) * step);
      vx *= keep;
      vy *= keep;
      vz *= keep;
      x += vx * step;
      y += (beforeY + vy) * 0.5 * step;
      z += vz * step;
      const clearance = y - this.park.surfaceHeightAt(x, -z);
      if (clearance <= 0 && (vy < 0 || clearance < -0.05)) {
        time -= step * (-clearance / Math.max(1e-5, previous - clearance));
        break;
      }
      previous = Math.max(0, clearance);
    }
    this._deckLanding = { at: this.airTime, time };
    return time;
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
    // Air aus einer steilen Rundung (Bowl, Quarterpipe): der Wand folgen, auch wo
    // sie sich biegt – nie aufs Deck dahinter oder in die Wand hinein fliegen,
    // sondern zurück in die Rundung fallen und dort sauber landen
    if (this._transAir) {
      const ray = this._ray;
      ray.set(this._tmp.copy(this.pos).addScaledVector(UP, 0.1), DOWN);
      ray.far = 8;
      const hits = ray.intersectObjects(this.park.colliders, false, this._hits || (this._hits = []));
      const hit = hits.find((h) => h.object.userData.transition);
      hits.length = 0;
      ray.far = Infinity;
      if (hit) {
        const n = this._hitNormal(hit, this._tmp2);
        const B = n.y < 0.97 ? this._surfBasis(n) : null;
        if (B) this._transG.copy(B.g);
      }
      const g = this._transG;
      const out = this.vel.x * g.x + this.vel.z * g.z;
      if (out < 0.3) {
        const k = Math.min(1, dt * 12);
        this.vel.x += g.x * (0.3 - out) * k;
        this.vel.z += g.z * (0.3 - out) * k;
      }
    }

    // Pop kurz nach der Kante zählt noch
    const coyote = (T.skateCoyote);
    if ((this.jumpHeld || ((c.jumpTap))) && !c.jump && !this.popped && this.sinceGround < coyote) {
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
    this.vel.y -= TUNING.gravity * dt;
    const sp = this.vel.length();
    this.vel.multiplyScalar(1 - T.airDrag * (LINE.dragK ?? 1) * sp * dt);
    // Luftbremse (Idee des Besitzers): nur wenn man sonst über die Landung
    // hinaus fliegen würde. Kurz nach dem Absprung wird gerade so viel
    // Vorwärtstempo weich weggenommen, dass man noch in der Landung aufkommt
    // (Höhe und Flugzeit bleiben). Wäre dafür zu viel nötig (viel zu schnell),
    // bremst sie gar nicht. Beim Landen kommt das Tempo zurück; Anzeige und
    // Kamera sehen davon nichts (shownSpeed).


    this._skateSpin(dt, c.steer);
    this._skateBodyFlip(dt, c.pitch);

    let grab = c.grab;
    let grab2 = c.grab2;
    {
      const grabMode = c.grabMode ?? c.slide;
      const flip = this.flipTrick;
      const needsCatchTime = flip ? flip.t + dt >= flip.T : this._queuedFlip;
      const catchTime = needsCatchTime && !grabMode
        ? this._timeToLand(this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n))
        : Infinity;
      this._updateSkateFlip(dt, c, catchTime);
      const canGrab = grabMode && !this.flipTrick && (this.vel.y >= 0 || this._timeToLand() > 0.065);
      grab = canGrab && grab ? 'grab-' + grab : null;
      grab2 = null;
    }
    if (grab && (true)) {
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
    if (this.state !== 'air' || ((!this._boxHop) && this._tryLockRail(dt))) return;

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

    const airSup = (this._airSup ??= {});
    let h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, airSup);
    // tief seitlich in eine Wand geflogen: abprallen statt oben drauf landen
    if (this.pos.y <= h && this._hitWall(ax, az, h, ay)) h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n, airSup);
    this._onTrans = !!airSup.trans;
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
    // Guide an initiated spin towards the nearest rideable orientation late in flight.
    // A turn still far from either stance needs more input or a longer jump.
    const T = TUNING;
    if (this._spinStartT != null && Math.abs(this.spin - (this._spinStart ?? 0)) > 0.28 && this.vel.y < 0 && T.skateSpinAssistTime > 0) {
      const time = this._timeToLand();
      if (time < T.skateSpinAssistTime) {
        const travel = Math.atan2(-this.vel.x, -this.vel.z);
        const error = wrapAngle(2 * (this.heading + this.spin - travel)) * 0.5;
        const alignment = 1 - THREE.MathUtils.smoothstep(Math.abs(error), T.skateSpinAssistAngle * 0.55, T.skateSpinAssistAngle);
        const weight = alignment * (1 - THREE.MathUtils.smoothstep(time, 0.08, T.skateSpinAssistTime));
        const target = THREE.MathUtils.clamp(-error / Math.max(0.095, time), -5, 5);
        this.spinVel = damp(this.spinVel, target, 19 * weight, dt);
      }
    }
    this.spin += (before + this.spinVel) * 0.5 * dt;
    if (Math.abs(this.spinVel) > 0.5) {
      this._lastSpinDir = Math.sign(this.spinVel);
      if (this._spinStartT == null) this._spinStartT = this.airTime;
    }
  }


  _skateBodyFlip(dt, pitch) {
    if (pitch <= 0.28) this._pitchLock = false;
    const input = this._pitchLock || Math.abs(pitch) <= 0.28
      ? 0 : Math.sign(pitch) * (Math.abs(pitch) - 0.28) / 0.72;
    const T = TUNING;
    const before = this.flipVel;
    // Drehung entsteht beim Absprung: später in der Luft hält die Taste nur
    // den Schwung (Einrollen), aufbauen geht kaum noch
    const wind = 1 - THREE.MathUtils.smoothstep(this.airTime, T.skateBodyFlipWindow * 0.4, T.skateBodyFlipWindow);
    const keep = input && Math.sign(input) === Math.sign(before) ? before : 0;
    let response = input ? T.skateBodyFlipResponse * Math.max(wind, keep ? 1 : 0.15) : T.skateBodyFlipRelease;
    let target = input ? lerp(keep, input * T.skateBodyFlipMax, wind) : 0;
    const error = wrapAngle(this.flip);
    const off = Math.abs(error);
    // Kurz vor dem Kontakt die Drehung auffangen, auch bei gehaltener Taste.
    // Beim Gegensteuern und während einer unvollständigen Drehung bleibt der Input direkt.
    if (this.vel.y < 0 && Math.abs(this.flip) > Math.PI && off < T.skateFlipAssistAngle && input * this.flip >= 0) {
      const remaining = LINE.terrain?.deckHeight
        ? this._timeToLand()
        : this._timeToLand(this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n));
      // Beim Überdrehen früher bremsen, damit der Schwung die Figur nicht
      // aus dem Bereich zieht, in dem sie sich noch abfangen kann.
      const fullAssist = error * before > 0 ? 0.65 : 0.44;
      const near = 1 - THREE.MathUtils.smoothstep(remaining, fullAssist, T.skateFlipAssistTime);
      const aligned = 1 - THREE.MathUtils.smoothstep(off, 1.02, T.skateFlipAssistAngle);
      const assist = near * aligned;
      const catchSpeed = THREE.MathUtils.clamp(-error / Math.max(0.1, remaining), -T.skateFlipAssistSpeed, T.skateFlipAssistSpeed);
      target = lerp(target, catchSpeed, assist);
      response = lerp(response, 24, assist);
    }
    this.flipVel = damp(before, target, response, dt);
    this.flip += (before + this.flipVel) * 0.5 * dt;
  }

  _beginSkateFlip(slot, catchTime, held, elapsed = 0, linkedIn = false) {
    const spec = SKATE_FLIPS[slot];
    const budget = catchTime - 0.035 + elapsed;
    const duration = Math.min(spec.T, budget);
    const minimum = spec.T * 0.72;
    if (duration < minimum) return null;
    return { ...spec, slot, t: elapsed, T: duration, linkedIn, linkedOut: held && budget >= duration + minimum };
  }

  _updateSkateFlip(dt, c, catchTime, grabs = this.airGrabs, order = this.airGrabOrder) {
    const grabMode = c.grabMode ?? c.slide;
    const held = (slot) => !grabMode && (c.grab === slot || c.grab2 === slot);
    const slot = this._queuedFlip?.slot;
    if (!grabMode && !this.flipTrick && slot) {
      this.flipTrick = this._beginSkateFlip(slot, catchTime, held(slot));
      this._queuedFlip = null;
    }
    const flip = this.flipTrick;
    if (!flip) return;
    flip.t += dt;
    if (flip.t < flip.T) return;
    if (flip.yaw % 2) this.rig.deckReversed = !this.rig.deckReversed;
    grabs[flip.slot] = (grabs[flip.slot] || 0) + SKATE_FLIPS[flip.slot].T;
    if (order && !order.includes(flip.slot)) order.push(flip.slot);
    // Eine Drehung wird immer vollständig beendet. Nur für die nächste muss
    // die Taste noch gehalten werden und genug Zeit zum Fangen bleiben.
    this.flipTrick = held(flip.slot) && !this._queuedFlip
      ? this._beginSkateFlip(flip.slot, catchTime, true, flip.t - flip.T, flip.linkedOut)
      : null;
  }

  _queueSkateFlip(dt, c) {
    if (this._queuedFlip) {
      const loading = c.jump && (this.state === 'ground' || this.state === 'rail');
      if (!loading && (this._queuedFlip.time -= dt) <= 0) this._queuedFlip = null;
    }
    const slots = [c.grab, c.grab2].filter((slot) => SKATE_FLIPS[slot]);
    if (!(c.grabMode ?? c.slide) && (this.state === 'ground' || this.state === 'air' || this.state === 'rail')) {
      const fresh = c.flipTap ?? slots.findLast((slot) => !this._flipSlots.includes(slot));
      if (fresh) this._queuedFlip = { slot: fresh, time: 0.30 };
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

    const T = TUNING;
    this.pos.y = h;

    let travel = Math.atan2(-this.vel.x, -this.vel.z);
    // Landung auf einer Rundung (Quarterpipe-Air): Richtung entlang der Fläche,
    // senkrecht reingefallen = bergab. Ohne Drehung landet man so fakie.
    if (n.y < 0.97) {
      const t = (this._landT ??= new THREE.Vector3()).copy(this.vel).addScaledVector(n, -this.vel.dot(n));
      if (t.lengthSq() < 0.04) { const B = this._surfBasis(n); if (B) t.copy(B.up).negate(); }
      travel = this._headingFromDir(t.normalize(), n);
    }
    const facing = this.heading + (this.switch ? Math.PI : 0) + this.spin;
    const yawDiff = wrapAngle(facing - travel);
    const visibleYaw = yawDiff + this.visYaw;
    const pitch = wrapAngle(this.flip);
    const bodyFlip = Math.abs(this.flip) >= Math.PI / 2;
    let ad = Math.abs(yawDiff);
    // Landehilfe in Rundungen (Bowl, Quarterpipe): ohne gewollten Spin dreht sich
    // das Board beim Aufsetzen bis ~100° in die Fahrtrichtung (vorwärts oder
    // fakie) – nach einem Air entlang einer gebogenen Wand kommt man sonst quer an
    if (n.y < 0.9 && this._onTrans && Math.abs(this.spin - (this._spinStart ?? 0)) < Math.PI / 2) {
      const off = ad > Math.PI / 2 ? Math.PI - ad : ad;
      const fix = Math.min(off, T.transLandAssist);
      ad = ad > Math.PI / 2 ? ad + fix : ad - fix;
    }
    // Die Abweichung beim Kontakt bestimmt die Qualität des Airtime-Tricks.
    const switchOk = ad > Math.PI / 2;
    const offYaw0 = switchOk ? Math.PI - ad : ad;
    const pitchOk = Math.abs(pitch) < (bodyFlip ? T.crashBodyFlipPitch : T.crashPitch);
    const pitchError = Math.abs(pitch) + Math.abs(this.flipVel) * 0.045;
    const impact = Math.max(0, -this.vel.dot(n));

    const fromRail = this._spinStart != null;
    const spinDelta = this.spin - (this._spinStart ?? 0);
    const spinDeg = Math.abs(THREE.MathUtils.radToDeg(spinDelta));
    // Gewertet wird nur, was gedreht wurde: deutlich unterdreht (mehr als die
    // saubere Toleranz) zählt die letzte ganz geschaffte Stellung
    const unit = fromRail ? 90 : 180;
    const under = offYaw0 > T.landYaw;
    const info = {
      spin: under ? Math.floor(spinDeg / unit + 0.05) * unit : Math.round(spinDeg / unit) * unit,
      fromRail,
      spinDir: Math.sign(this.spin),
      flips: bodyFlip && pitchOk ? Math.round(this.flip / TAU) : 0,
      grab: this.grab,
      grabs: { ...this.airGrabs },
      grabOrder: (this.airGrabOrder || []).slice(),
      // Pretzel: von der Rail gegen die Drehrichtung auf/auf der Rail weggedreht
      pretzel: fromRail && spinDeg >= 80 && !!this._railTurnDir && Math.sign(this.spin - this._spinStart) === -this._railTurnDir,
      doubles: { ...(this.airDouble || {}) },
      airTime: this.airTime,
      wasSwitch: this.switch,
      obstacle: !!this._takeoffObs || Math.abs(h - (this._takeoffY ?? h)) > 0.3,
      // für das Punktesystem (tricks.js)
      height: this._airMaxH || 0,
      dist: Math.hypot(this.pos.x - (this._takeoffX ?? this.pos.x), this.pos.z - (this._takeoffZ ?? this.pos.z)),
      spinStart: this._spinStartT != null && this.airTime > 0 ? this._spinStartT / this.airTime : null,
      yawK: offYaw0 / T.landYaw,           // 1 = Grenze «sauber» beim Spin
      pitchK: pitchError / T.landPitch,
      overRot: spinDeg % 180 < 90,         // überdreht (sonst unterdreht)
      pitchSign: Math.sign(pitch),
      slopeY: n.y,                          // Landehang: 1 = flach
      impact,
    };

    // Sturz, wenn man nicht auf den Board landet (Kopf/Rücken voran), viel zu
    // hart aufkommt oder beim Aufsetzen noch den Board in der Hand hält
    const sideways = (offYaw0 > 1.12) && Math.hypot(this.vel.x, this.vel.z) > 2.2;
    if (!pitchOk || impact > 9.5 || sideways) {
      this.normal.copy(n);
      this._crash(!pitchOk ? 'flip' : sideways ? 'spin' : 'aufprall', info);
      return;
    }

    const offYaw = offYaw0;
    // Aufprall-Toleranz mit dem schnelleren Tempo mitgezogen (~13 %)
    const sloppiness = Math.max(offYaw / T.landYaw, pitchError / T.landPitch, (impact - 8) / 9);

    // Bei schrägem Aufsetzen in der Spin-Richtung bis zur nächsten Stellung
    // rutschen. Heading folgt weiter der Fahrt, damit Lenken sofort möglich ist.
    const pitchDirection = this.switch ? -1 : 1;
    this.switch = switchOk;
    this.visYaw = wrapAngle(visibleYaw - (this.switch ? Math.PI : 0));
    this.heading = travel;
    this.visPitch = wrapAngle(pitch * pitchDirection + this.visPitch);
    this._visYawVel = 0;
    this._visPitchVel = this.flipVel * pitchDirection * 0.15;

    // Senkrechten Anteil schlucken (Beine federn), Tempo bleibt parallel
    this.vel.addScaledVector(n, -this.vel.dot(n));
    this.vel.multiplyScalar(1 - Math.min(0.2, impact * 0.012));
    // Schief gelandet: die Board rutschen quer, bis sie gerade sind – kostet Tempo
    this._landSkid = 0;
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
    this.state = 'crash';
    this.butter = null;
    this.crashT = 0;
    this.grab = null;
    this.grab2 = null;
    this.charge = 0;
    this._crashOver = false;
    this._crashSeed = Math.random() * 10;
    const sp = this.speed;
    // Sturzrichtung: über die Spitzen (Aufprall, Frontflip), nach hinten
    // (Backflip, Grab) oder seitlich (quer gelandet)
    const flipDir = Math.sign(this.flipVel || wrapAngle(this.flip));
    let fall = reason === 'drehung' || reason === 'spin' ? 'side' : reason === 'grab' ? 'back' : reason === 'flip' ? (flipDir < 0 ? 'back' : 'front') : 'front';

    this._crashFall = fall;
    this._crashSideSign = (Math.sign(this.spinVel || this.spin || this.lean || 1));
    const travelYaw = sp > 0.1 ? Math.atan2(-this.vel.x, -this.vel.z) : this.heading;
    this._crashYaw = (incomingYaw ?? travelYaw);
    this._startTumble(fall, sp);
    this._startRagdoll(fall);
    this._ejectBoard();
    this.events.push({ type: 'crash', reason, ...info });
  }

  /** Ragdoll aus der aktuellen Haltung starten (Schwung + Drehung des Sturzes) */
  _startRagdoll(fall) {
    const rig = this.rig;
    this._rdHipsY = rig.hips.position.y;
    const vel = this._tmp3 = (this._tmp3 || new THREE.Vector3()).copy(this.vel);
    // kleiner Stoss nach oben: der Körper hebt kurz ab und kippt über das Brett
    // (klein: man stolpert vom Brett, kein Hechtsprung)
    vel.y = Math.max(vel.y, 0) * 0.4 + (fall === 'front' ? 0.05 : 0.15);
    const rd = this._ragdoll;
    // Drehung nur zum Teil: das Hängenbleiben der Füsse kippt den Körper schon
    const spin = this._tmp4 = (this._tmp4 || new THREE.Vector3()).copy(this._cb.w).multiplyScalar(fall === 'front' ? 0.55 : 0.4);
    // nach vorne: etwas über eine Schulter drehen – man rollt ab statt flach auf den Bauch
    if (fall === 'front') {
      const yaw = this._crashYaw;
      spin.x += -Math.sin(yaw) * this._crashSideSign * 1.1;
      spin.z += -Math.cos(yaw) * this._crashSideSign * 1.1;
    }
    rd.start(rig, vel, spin);
    // Füsse bleiben am Brett hängen (das stoppt am Hindernis/Boden): der Körper
    // kippt drüber – bei Stürzen nach vorne deutlich, sonst etwas
    // Füsse kleben am Boden/Brett (nach vorne: der Körper fällt über die Füsse, kein Hechtsprung)
    const keep = fall === 'front' ? 0.85 : fall === 'side' ? 0.7 : 0.8;
    for (const i of [3, 4, 5, 6]) {
      const v = this._tmp.subVectors(rd.p[i], rd.o[i]);
      rd.o[i].copy(rd.p[i]).addScaledVector(v, -keep);
    }
    this._rdHitT = -1;
  }

  /**
   * Ragdoll beenden. toPivot: Liegelage in Pivot-Drehung umrechnen (Aufstehen
   * blendet von dort weich in die Fahrhaltung), sonst nur Gelenke zurücksetzen.
   */
  _endRagdoll(toPivot) {
    const rig = this.rig;
    this._ragdoll.stop();
    if (toPivot) {
      rig.root.updateMatrixWorld(true);
      // Pivot so, dass das Becken bleibt, wo es liegt (Becken in Grundstellung am Body)
      const rest = new THREE.Matrix4().compose(new THREE.Vector3(0, this._rdHipsY ?? 1, 0), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      const chain = new THREE.Matrix4().multiplyMatrices(rig.body.matrix, rest);
      const mp = new THREE.Matrix4().multiplyMatrices(rig.hips.matrixWorld, chain.invert());
      const local = new THREE.Matrix4().multiplyMatrices(rig.root.matrixWorld.clone().invert(), mp);
      const sc = new THREE.Vector3();
      local.decompose(rig.pivot.position, rig.pivot.quaternion, sc);
    }
    rig.hips.quaternion.identity();
    rig.hips.position.set(0, this._rdHipsY ?? rig.hips.position.y, 0);
    for (const s of ['L', 'R']) {
      rig.legs[s].knee.rotation.set(0, 0, 0);
      rig.legs[s].hip.rotation.set(0, 0, 0);
    }
  }

  /**
   * Sturz als einfacher Körper (Drehpunkt Hüfte): behält den Schwung, wird
   * kurz hochgeworfen und dreht sich weiter (Überschlag nach vorne, nach
   * hinten oder seitlich), prallt auf, rutscht und kommt liegend zur Ruhe.
   */
  _startTumble(fall, sp) {
    const cb = this._cb || (this._cb = { q: new THREE.Quaternion(), w: new THREE.Vector3(), tq: new THREE.Quaternion() });
    cb.q.copy(this.rig.pivot.quaternion);
    cb.h = this.rig.root.position.y + this.rig.pivot.position.y - this.pos.y;
    cb.vh = Math.min(1.2, this.vel.y);
    cb.contact = false;
    cb.air = 1;
    cb.drag = 0;
    cb.rest = 0;
    const yaw = this._crashYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const pitchSpeed = Math.max(1.5 + Math.min(sp, 12) * 0.14, Math.abs(this.flipVel) * 0.86);
    if (fall === 'side') cb.w.copy(fwd).multiplyScalar(this._crashSideSign * (1.6 + Math.min(sp, 12) * 0.13));
    else cb.w.copy(right).multiplyScalar(fall === 'back' ? pitchSpeed : -pitchSpeed);
    cb.w.y += this.spinVel * 0.55;
  }

  _ejectBoard() {
    const { board, root } = this.rig;
    const yaw = this._crashYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const side = this._crashSideSign;
    root.attach(board);
    const pos = board.getWorldPosition(new THREE.Vector3());
    const vel = this.vel.clone().multiplyScalar(0.94).addScaledVector(right, side * 0.65);
    vel.y = THREE.MathUtils.clamp(this.vel.y * 0.22 + 0.55, -1.1, 1.3);
    const ang = fwd.multiplyScalar(side * 2.8).addScaledVector(right, -this.flipVel * 0.55 - 0.9);
    ang.y = this.spinVel * 0.5 + side * 0.8;
    this._looseBoard = { pos, vel, ang };
  }

  _updateLooseBoard(dt) {
    const loose = this._looseBoard;
    if (!loose) return;
    const { board } = this.rig;
    const { pos, vel, ang } = loose;
    vel.y -= TUNING.gravity * dt;
    const bx = pos.x, bz = pos.z;
    pos.addScaledVector(vel, dt);
    // seitlich gegen ein Hindernis (Ledge, Treppe): abprallen
    if (this.groundAt(pos.x, pos.z, pos.y, this._n) - pos.y > 0.3) {
      pos.x = bx; pos.z = bz;
      vel.x *= -0.35; vel.z *= -0.35;
      ang.y += (Math.random() - 0.5) * 4;
    }
    const w = ang.length();
    if (w > 0.001) board.quaternion.premultiply(this._q.setFromAxisAngle(this._tmp.copy(ang).divideScalar(w), w * dt));
    const ground = this.groundAt(pos.x, pos.z, pos.y, this._n);
    const pitch = Math.abs(this._tmp.set(0, 0, 1).applyQuaternion(board.quaternion).dot(this._n));
    const roll = Math.abs(this._tmp.set(1, 0, 0).applyQuaternion(board.quaternion).dot(this._n));
    const surface = ground + 0.39 * pitch + 0.10 * roll;
    if (pos.y > surface) return;
    pos.y = surface;
    const hitV = -vel.y;
    vel.y = Math.max(0, -vel.y * 0.3 - 0.5);
    if (hitV > 2.5 && (this._boardHitT ?? -1) < this.crashT - 0.2) {
      this._boardHitT = this.crashT;
      this.events.push({ type: 'boardHit', impact: hitV });
    }
    const fwd = this._tmp.set(0, 0, 1).applyQuaternion(board.quaternion);
    const yaw = Math.atan2(fwd.x, fwd.z);
    const deckUp = this._tmp2.set(0, 1, 0).applyQuaternion(board.quaternion);
    // Räder unten: das Brett rollt weiter (kaum Reibung längs, quer bremsen die Räder);
    // auf dem Rücken oder der Kante rutscht es auf dem Holz und bleibt bald liegen
    const wheels = deckUp.dot(this._n) > 0.75 && vel.y < 0.3;
    const fx = fwd.x, fz = fwd.z, fl = Math.hypot(fx, fz) || 1;
    const along = (vel.x * fx + vel.z * fz) / fl;
    const latX = vel.x - along * fx / fl, latZ = vel.z - along * fz / fl;
    if (wheels) {
      const a = along - Math.sign(along) * Math.min(Math.abs(along), 0.35 * dt);
      const lk = Math.exp(-9 * dt);
      vel.x = a * fx / fl + latX * lk;
      vel.z = a * fz / fl + latZ * lk;
      // Hang: rollt bergab
      vel.x += this._n.x * TUNING.gravity * dt * 0.8;
      vel.z += this._n.z * TUNING.gravity * dt * 0.8;
      loose.rolling = Math.abs(along);
    } else {
      const speed = Math.hypot(vel.x, vel.z);
      const keep = speed > 0 ? Math.max(0, 1 - 3.2 * dt / speed) : 0;
      vel.x *= keep;
      vel.z *= keep;
      loose.rolling = 0;
    }
    ang.multiplyScalar(Math.exp(-(wheels ? 9 : 5) * dt));
    const flat = this._q.setFromUnitVectors(UP, this._n).multiply(this._q2.setFromAxisAngle(UP, yaw));
    if (deckUp.dot(this._n) < 0) flat.multiply(this._q2.setFromAxisAngle(AXIS_Z, Math.PI));
    board.quaternion.slerp(flat, 1 - Math.exp(-9 * dt));
  }




  _updateCrash(dt) {
    this.crashT += dt;
    const rd = this._ragdoll;
    const hit = rd.step(dt, this._rdGround);
    if (hit > 2.2 && this.crashT - this._rdHitT > 0.22) {
      this._rdHitT = this.crashT;
      this.events.push({ type: 'crashHit', impact: hit });
    }
    // Kamera und Spiel folgen dem Becken
    const pel = rd.pelvis;
    this.pos.x = pel.x;
    this.pos.z = pel.z;
    this.pos.y = this.groundAt(pel.x, pel.z, pel.y, this.normal);
    rd.pelvisVel(this.vel);
    this._updateLooseBoard(dt);
    if (!this._crashOver && this.crashT > TUNING.crashTime && (rd.rest > 0.35 || this.crashT > 3.4)) {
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
      if ((s < 0 || s >= r.len)) continue;
      const px = r.a.x + r.dir.x * s;
      const py = r.a.y + r.dir.y * s;
      const pz = r.a.z + r.dir.z * s;
      const skateWidth = r.kind === 'box' || r.coping ? r.catchRadius
        : r.kind === 'tube' ? Math.max(0.12, (r.feature.width || 0) * 0.4) : 0.15;
      if (Math.hypot(this.pos.x - px, this.pos.z - pz) > ((skateWidth))) continue;
      // Füsse müssen auf Höhe der Oberkante sein: in der Luft erst, wenn man
      // von oben auf ihr ankommt (kein Hinunter- oder Hochziehen), am Boden
      // (Einfahrt über die Rampe) etwas tiefer
      const dy = this.pos.y - py;
      const relativeFall = this.vel.y - r.dir.y * this.vel.dot(r.dir);
      if ((relativeFall > 0.03 || dy > 0.025 || dy < relativeFall * dt - 0.027)) continue;

         // noch im Steigen: nicht einrasten
      const along = this.vel.dot(r.dir);
      // Coping: auch schräg von der Wand her (nur der Anteil entlang zählt)
      if (along < ((1.1)) || along < this.speed * (r.coping ? 0.3 : 0.76)) continue;
      // Coping: aus grossem Air (schnell fallend) nicht einrasten – man landet in der Wand
      if (r.coping && relativeFall < -4.5) continue;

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
      if ((Math.abs(wrapAngle(facing - stable)) > (r.coping ? 0.79 : 0.5))) continue;
      if ((this.flipTrick)) {
        this.flipTrick = null;
        this.rig.flipState = null;
        this._crash('flip', { impact: Math.max(0, -relativeFall) });
        return true;
      }
      let orient = (stable);
      // Von welcher Seite kommt man? (+1 = rechts der Rail, −1 = links): aus
      // der seitlichen Lage, sonst aus der seitlichen Bewegung
      const rnx = -r.dir.z;
      const rnz = r.dir.x;
      const rnl = Math.hypot(rnx, rnz) || 1;
      const latOff = ((this.pos.x - px) * rnx + (this.pos.z - pz) * rnz) / rnl;
      const latVel = (this.vel.x * rnx + this.vel.z * rnz) / rnl;
      const fromSide = Math.abs(latOff) > 0.08 ? Math.sign(latOff) : Math.abs(latVel) > 0.3 ? -Math.sign(latVel) : 0;
      // Shift beim Aufkommen: mit der langen Seite aufs Obstacle (Boardslide) statt längs
      if (this._slideHeld && Math.abs(Math.sin(orient)) < 0.5) {
        orient = (fromSide || Math.sign(this._prevSteer || 0) || 1) * Math.PI / 2;
      }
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
      this.visYaw += this.butter?.yaw || 0;
      this.visPitch = wrapAngle(this.visPitch + this.flip * (this.switch ? -1 : 1));
      this._landingTurn = false;
      this.butter = null;
      this.state = 'rail';
      this.rail = r;
      // breite Box: seitlich dort bleiben, wo man aufkommt (nicht zur Mitte ziehen)
      {
        const nx = -r.dir.z;
        const nz = r.dir.x;
        const nl = Math.hypot(nx, nz) || 1;
        const off = ((this.pos.x - px) * nx + (this.pos.z - pz) * nz) / nl;
        this.railOff = (0);
        // seitlicher Rest: weich auf die Linie gleiten statt hinzuspringen –
        // als Feder, die mit der eigenen Seitwärtsbewegung startet (kein Ruck)
        this._railSnap = off - this.railOff;
        this._railSnapV = THREE.MathUtils.clamp((this.vel.x * nx + this.vel.z * nz) / nl, -3, 3);
      }
      // knapp über der Oberkante: die letzten Zentimeter fallen (kein Hinunterziehen),
      // knapp darunter: weich hoch statt springen
      this.railHopY = (0);
      // Fallen relativ zur Rail (auf einer abfallenden Rail fällt die Rail mit –
      // sonst wurde man doppelt nach unten gezogen)
      this.railHopV = this.railHopY ? Math.min(0, this.vel.y - r.dir.y * along) : 0;
      this._railSnapY = (0);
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
      this.pushing = false;
      this.landSquash = 0.4;
      // Beine schlucken das Aufsetzen auf der Rail (je schneller man fällt, desto mehr)
      const pv = this._poseVel || (this._poseVel = {});
      pv.crouch = (pv.crouch || 0) + Math.min(5, 1.5 + impact * 0.4);
      this._landWob = 0;
      // Aufsetzen auf der Rail: Stärke für das Nachfedern der Board (je schneller man fällt, desto mehr)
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
    if (this.railPress > 0.5) name = board ? 'Noseslide' : 'Nosegrind';
    else if (this.railPress < -0.5) name = board ? 'Tailslide' : '5-0';
    return name;
  }


  _updateRail(dt, c) {
    const T = TUNING;
    const rail = this.rail;
    const released = !c.jump && (this.jumpHeld || c.jumpTap);
    const hopping = this.railHopY > 0;
    const slide = Math.abs(Math.sin(this.railOrient)) > 0.7;
    if (!hopping) {
      if (slide) this.railInfo.board += dt;
      else this.railInfo.fifty += dt;
      // W/S auf der Rail: auf die Nose (Nosegrind/Noseslide) oder aufs Tail (5-0/Tailslide)
      const want = c.pitch > 0.4 ? 1 : c.pitch < -0.4 ? -1 : 0;
      this.railPress = approach(this.railPress, want, dt * 6);
      if (this.railPress > 0.5) this.railInfo.nose += dt;
      else if (this.railPress < -0.5) this.railInfo.tail += dt;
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
    if (released && !hopping && rail.coping) {
      // Coping: Absprung zurück ins Becken
      const charge = this.charge;
      const inward = rail.inward;
      this._leaveRail(1.3 + charge * 0.8, true);
      this.vel.addScaledVector(inward, 1.6);
      this._transAir = true;
      if (this._transG) this._transG.copy(inward); else this._transG = inward.clone();
      return;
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
      // Coping: zu langsam = zurück ins Becken rollen
      if (rail.coping && this.railSpeed < 0.45) this.vel.addScaledVector(rail.inward, 1.25);
      else this.vel.addScaledVector(this._right.set(-rail.dir.z, 0, rail.dir.x).normalize(), side * 1.25);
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
    this._updateSkateFlip(dt, c, left, this.railInfo.grabs, null);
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

    if (hop > T.railHop + 0.1) this._popSpread = 1;   // Pop vom Ende: Board gehen kurz auseinander
    const r = this.rail;
    const info = this.railInfo;
    this.events.push({
      type: 'railOff',
      kind: r.kind,
      time: this.railTime,
      dist: (r.s0 || 0) + Math.min(this.railS, r.len),
      len: r.total || r.len,
      part: r.part || 0,
      label: r.feature?.label,
      coping: !!r.coping,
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
    for (let n = r.next; n && !chain.has(n); n = n.next) { rest += n.len; chain.add(n); }
    // geschlossene Kette (Coping): nur kurz sperren
    this._railCooldown = r.coping ? 0.6 : Math.max(0.5, rest / Math.max(0.5, this.railSpeed) + 0.2);
    this._lastRail = r;
    this._lastChain = chain;
    this._takeoff((hop > 0) || wasHopping);
    this.flipTrick = boardFlip;
    // Die Rail-Stellung bleibt bis zur eigenen Lenkeingabe erhalten.
    this.spin = orient;
    this._spinStart = orient;

  }

  /** Steckt der Fahrer in einem Feature-Modell (Kicker-Rampe, Box, Absprunghügel)? */
  _insideFeature(x, z, feetY) {
    const deck = this.park.deckHeightAt(x, -z);
    if (deck != null) return feetY + 0.19 < deck;
    const top = feetY + 8;
    this._ray.set(this._tmp.set(x, top, z), DOWN);
    this._ray.far = 8 - ((0.13));            // Stufen bis 22 cm fährt man hoch, alles darüber ist Wand
    // Rundungen (Quarterpipe-Fläche) sind keine Wand: man fährt sie hoch
    // ausser man kommt von der Seite und die Fläche steht schon über Kniehöhe
    const onTrans = this.state === 'ground' && this.normal.y < 0.97;
    const hits = this._ray.intersectObjects(this.park.colliders, false)
      .filter((h) => !h.object.userData.transition || (!onTrans && this.state === 'ground' && h.point.y > feetY + 0.6));
    if (!hits.length) return false;
    // in der Luft knapp unter der Oberkante einer Box/Tube: keine Wand – man rastet ein
    if (this.state === 'air') {
      return hits.some((h) => {
        const f = h.object.userData.feature;
        const jib = f && (f.type === 'box' || f.type === 'tube' || f.type === 'rail');
        return !(jib && h.point.y < feetY + ((0.14)));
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
    // in der Luft knapp unter einer Kante (Ledge, Stufe, Platz): man kommt mit
    // den Rädern noch drauf statt an die Wand zu knallen (Landehilfe)
    if (this.state === 'air' && this.vel.y < 1.5 && this._insideFeature(this.pos.x, this.pos.z, this.pos.y)) {
      const top = this.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.45, this._tmp2);
      if (top - this.pos.y < 0.3 && top - this.pos.y > -0.05) {
        this.pos.y = top + 0.001;
        if (this.vel.y > 0) this.vel.y = 0;
      }
    }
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
      if (r.kind === 'box' || r.coping) continue;    // Boxen sind Modelle (oben), Coping liegt im Boden
      const ap = this._tmp.subVectors(this.pos, r.a);
      const s = Math.max(0, Math.min(r.len, ap.dot(r.dir)));
      const qx = r.a.x + r.dir.x * s;
      const qy = r.a.y + r.dir.y * s;
      const qz = r.a.z + r.dir.z * s;
      // Rohr zwischen Füssen und Kopf? (darüber: Einrasten oder Drüberspringen)
      if (this.pos.y > qy - 0.08 || this.pos.y < qy - 1.7) continue;
      // in der Luft knapp unter der Oberkante: keine Wand – man rastet ein
      if (this.state === 'air' && this.pos.y > qy - ((0.14))) continue;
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
    const incomingYaw = (this.speed > 0.1) ? Math.atan2(-this.vel.x, -this.vel.z) : this.heading;
    // Features sind fest
    const bump = this._featureWalls(dt);
    // in der Luft an eine Wand: meist nur abprallen, Sturz erst bei viel Tempo
    if (bump > TUNING.wallCrash + (this.state === 'air' ? 2.5 : 0)) {
      this._crash('aufprall', { impact: bump }, incomingYaw);
      return;
    }
    // Gebäude sind fest: abprallen, bei viel Tempo Sturz
    // Neben der Piste: Boden bremst sanft (pro Sekunde, nicht pro Schritt),
    // am Waldrand wird man weich abgefangen – ohne Umdrehen
    const d = this.d;
    const cx = this.park.centerX(d);
    const u = this.pos.x - cx;
    const half = this.park.halfAt(d);

    const m = half + TUNING.offPiste;
    if (Math.abs(u) > m) {
      this.pos.x = cx + Math.sign(u) * m;
      // nur den Anteil nach aussen wegnehmen, Tempo entlang der Piste bleibt
      if (Math.sign(this.vel.x) === Math.sign(u)) this.vel.x = 0;
    }
  }


  // ------------------------------------------------------------------------
  // Darstellung: Ausrichtung + Pose
  // ------------------------------------------------------------------------

  _updateVisual(dt, c) {
    const rig = this.rig;
    // Einrasten auf Rail/Ledge (und Abspringen): die Lage springt in einem Bild
    // auf die Kante – den Versatz weich ausblenden statt die Figur springen zu lassen
    const so = this._snapOff || (this._snapOff = new THREE.Vector3());
    if (this._visState && this._visState !== this.state && this.state !== 'crash' && this._visState !== 'crash' && this._visPos) {
      const jump = this._tmp.copy(this._visPos).addScaledVector(this.vel, dt).sub(this.pos);
      if (jump.length() < 0.35) so.add(jump);
    }
    so.multiplyScalar(Math.exp(-18 * dt));
    this._visState = this.state;
    (this._visPos || (this._visPos = new THREE.Vector3())).copy(this.pos);
    rig.root.position.copy(this.pos);
    if (this.state !== 'crash') rig.root.position.add(so);
    const footBrake = (this.state === 'ground') && !c.jump ? this.braking : 0;
    const pushing = (this.state === 'ground') && this.pushing;
    rig.skatePushBlend = damp(rig.skatePushBlend, pushing ? 1 : footBrake, 8, dt);
    if (this.state !== 'ground' || rig.skatePushBlend < 0.005) rig.skatePushBlend = 0;
    rig.skatePush = rig.skatePushBlend > 0 ? (rig.goofy !== this.switch ? 'L' : 'R') : null;
    rig.pushBoardY = null;
    rig.switchStance = this.switch;
    if ((!rig.boardHeld)) {
      const side = rig.goofy ? 1 : -1;
      rig.body.rotation.y = side * Math.PI / 2 * (1 - rig.skatePushBlend * (this.switch ? -1 : 1));
      // Shift the hips over the planted foot in the board's frame.
      rig.body.position.x = -side * 0.13 * rig.skatePushBlend;
    }
    // Skate-Flip: Brett dreht unter den Füssen (skateboard.js applyBoardFlip)
    if (this.flipTrick && (this.state === 'air' || (this.state === 'rail' && this.railHopY > 0))) {
      const fs = rig.flipState || (rig.flipState = {});
      fs.p = this.flipTrick.t / this.flipTrick.T;
      fs.roll = this.flipTrick.roll;
      fs.yaw = this.flipTrick.yaw;
      fs.linkedIn = this.flipTrick.linkedIn;
      fs.linkedOut = this.flipTrick.linkedOut;
      fs.goofy = rig.goofy !== this.switch;
      fs.reversed = rig.deckReversed;
    } else rig.flipState = null;

    if (this.state === 'crash') {
      if (this._looseBoard) rig.root.worldToLocal(rig.board.position.copy(this._looseBoard.pos));
      this._updateCrashVisual();
      return;
    }
    if (this.state === 'walk') {
      this._updateWalkVisual(dt, c);
      return;
    }
    rig.pivot.position.set(0, PIVOT_Y, 0);

    const onRail = this.state === 'rail';
    // Auf Rail/Box: senkrecht zur Gleitlinie stehen (Board liegen auf der
    // geneigten Box/Rail auf, statt waagrecht hineinzuragen)
    let upTarget = this.state === 'ground' ? this.normal : this.state === 'air' && this._airUp ? this._airUp : UP;
    if (onRail && this.rail) {
      const d = this.rail.dir;
      upTarget = this._railUp.copy(UP).addScaledVector(d, -d.y).normalize();
    }
    this._smoothUp.lerp(upTarget, 1 - Math.exp(-dt * (onRail ? 30 : 20))).normalize();
    const qAlign = this._q.setFromUnitVectors(UP, this._smoothUp);
    // Hangneigung um die Füsse kippen, nicht um die Hüfte: sonst rutschen die
    // Board am steilen Hang ~40 cm hangaufwärts und stecken bis 12 cm im Boden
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

    // Bremsen: Board quer zur Fahrt (Hockey-Stop)
    // Seite beim Bremsbeginn festlegen und behalten (vorher folgte sie der
    // Kurvenlage: geradeaus schwankt die um 0 → Board sprangen auf die andere Seite)
    if (this.braking < 0.02) this._brakeSide = 0;
    else if (!this._brakeSide) this._brakeSide = Math.abs(this.lean) > 0.08 ? Math.sign(this.lean) : (this._lastBrakeSide || 1);
    if (this._brakeSide) this._lastBrakeSide = this._brakeSide;
    const skidYaw = this.braking * ((0.12)) * (this._brakeSide || this._lastBrakeSide || 1);
    // Eindrehen beim Laden: Hüfte und Board drehen schon etwas in die Drehrichtung
    // nach dem Pop (Ladung schon 0) bis zum Abheben weiter eingedreht bleiben
    const windYaw = this.state === 'ground' ? -(this._wind || 0) * ease(Math.max(this.charge, this._popPend ? this._lastPopCharge || 0 : 0)) * 0.22 : 0;
    const butterYaw = this.state === 'ground' && this.butter ? this.butter.yaw : 0;
    // Quer-Stellen (Bremsen) und Eindrehen (Pop laden) weich ein- und ausblenden:
    // beim Pop fiel das Eindrehen sonst in einem Bild auf 0 (Ruck beim Spin-Absprung)
    this._skidVis = damp(this._skidVis ?? 0, skidYaw, 11, dt);
    this._windVis = damp(this._windVis ?? 0, windYaw, 14, dt);
    const yaw = this.heading + (this.switch ? Math.PI : 0) + this.spin + this.visYaw + this._skidVis + this._windVis + butterYaw + (onRail ? this.railOrient : 0);

    // Board: am Boden (oder auf der Rail) liegt das Board auf – siehe placeBoard
    rig.boardGround = this.state === 'ground' || (this.state === 'rail' && !(this.railHopY > 0));
    const q = rig.pivot.quaternion;
    q.copy(qAlign);
    q.multiply(this._q2.setFromAxisAngle(UP, yaw));
    // Butter: ganzer Fahrer kippt auf Spitze (Enden hoch) bzw. Ende
    const bt = this.state === 'ground' && this.butter ? this.butter : null;
    const popDirection = this.switch ? -1 : 1;
    const noseLift = this.state === 'air' && this.popped && this._spinStart == null
      ? THREE.MathUtils.smoothstep(this.airTime, 0, 0.085) * (1 - THREE.MathUtils.smoothstep(this.airTime, 0.085, 0.29))
      : 0;
    const deckPitch = bt ? bt.end * bt.press * 0.105 : -0.16 * popDirection * noseLift;
    q.multiply(this._q2.setFromAxisAngle(AXIS_X, -(this.flip * popDirection + this.visPitch)));
    if (deckPitch) {
      const contactZ = this._manualAxleZ(bt ? bt.end : -popDirection);
      this._tmp.set(0, -PIVOT_Y, contactZ).applyQuaternion(q);
      q.multiply(this._q2.setFromAxisAngle(AXIS_X, -deckPitch));
      this._tmp2.set(0, -PIVOT_Y, contactZ).applyQuaternion(q);
      rig.pivot.position.add(this._tmp).sub(this._tmp2);
    }
    // angezeigte Kurvenlage (geglättet, in der Luft gegen 0) – springt bei der Landung nie
    const leanTarget = this.state === 'ground' || (onRail && true) ? this.lean * (this.switch ? -1 : 1) : 0;
    this._visLean = damp(this._visLean ?? 0, leanTarget, 9, dt);
    // in der Luft klingt die Kurvenlage weich aus (vorher fiel sie beim Abheben
    // in einem Bild weg: Ruck von über 20° beim Absprung aus einer Kurve)
    const leanAir = (this.state === 'air' || this.state === 'rail') && Math.abs(this._visLean) > 1e-3;
    if (this.state === 'ground' || leanAir) {
      // Kurvenlage: um die Füsse kippen (nicht um die Hüfte), damit die Board
      // in der Spur bleiben und der Körper sich nach innen legt
      this._tmp.set(0, -PIVOT_Y, 0).applyQuaternion(q);
      // Board: Kurvenlage geht direkt auf die Kante des Boards → weniger stark kippen
      // angezeigte Kurvenlage geglättet: springt nie (z. B. bei der Landung)
      q.multiply(this._q2.setFromAxisAngle(AXIS_Z, this._visLean * ((BOARD_LEAN))));
      const feet = this._tmp2.set(0, -PIVOT_Y, 0).applyQuaternion(q);
      rig.pivot.position.add(this._tmp).sub(feet);
    }
    // Der Kontakt der Board mit dem Gelände begrenzt die nötige Anhebung.
    // Die zusätzliche Bewegung der Hüfte baut sich auch beim Aufsetzen weich auf.
    const pitchLift = this.state === 'ground' ? Math.min(0.12, 0.4 * Math.abs(this.visPitch)) : 0;
    this._pitchLift = onRail ? 0 : damp(this._pitchLift, pitchLift, 14, dt);
    rig.pivot.position.addScaledVector(this._smoothUp, this._pitchLift);
    if (onRail) {
      // Press: Körper kippt über die Skispitzen (Nose) oder die Enden (Tail)
      q.multiply(this._q2.setFromAxisAngle(AXIS_X, -this.railPress * 0.24));
      // Beim Drehen auf der Rail ein kleiner Hüpfer
      const turning = Math.min(1, Math.abs(this.railTarget - this.railOrient) / (Math.PI / 2));

      // Körper so weit anheben, dass das tiefere Skiende auf der Rail bleibt
      const pa = Math.abs(this.railPress * 0.24);
      const pressLift = PIVOT_Y * (1 - Math.cos(pa)) + 0.86 * Math.sin(pa);
      rig.pivot.position.y = PIVOT_Y + Math.sin(turning * Math.PI) * 0.12 + pressLift;
      if ((this.rail.kind !== 'box')) {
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
    this._rideLoad = damp(this._rideLoad, this.state === 'ground' ? this._load || 0 : 0, 9, dt);
    this.rig.armFree = 0;   // nur die Hocke gibt die Arme frei (unten)
    let target = basePose();
    if (this.state === 'ground' && this.pushing) {
      // Board: ohne Stöcke anschieben (skateboard.js)
      boardPushPose(this.pushPhase, target, rig.skatePush);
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

      if (ch > 0) {
        // Pop laden (Wunsch des Besitzers, nicht robotisch): Hände an die Seite, leicht
        // Ellbogen locker; Board bleiben zusammen (nur mit A/D auseinander)
        // Hände an der Hüfte, aber nah am Körper (Wunsch des Besitzers)
        target.lsx = lerp(target.lsx, 0.17, ch); target.rsx = lerp(target.rsx, 0.17, ch);
        target.lsz = lerp(target.lsz, -0.24, ch); target.rsz = lerp(target.rsz, 0.24, ch);
        target.lel = lerp(target.lel, 0.45, ch); target.rel = lerp(target.rel, 0.45, ch);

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

      target.twist = lerp(-0.06, 0, tuck) - this.braking * 0.5;   // Hocke: Schultern gerade, beide Hände gleich auf den Knien
      // Ausholen: beim Aufladen mit A/D drehen die Schultern gegen die
      // spätere Drehrichtung (Wind-up), beim Pop löst sich das in den Spin
      // Eindrehen: Schultern und Arme gegen die Drehrichtung aufziehen, Hüfte
      // und Board drehen schon leicht mit (siehe _windYaw) – beim Pop löst sich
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

        target.crouch += Math.abs(wind) * 0.08;
        // Board gehen beim Eindrehen auseinander (breiter Stand für den Absprung)
           // nur leicht, aber sichtbar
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
      // Landung: Skispitzen werden kurz in den Boden gedrückt (links/rechts leicht verschieden)

      // Landung abfedern: Oberkörper geht mit nach vorne, Hände vor den Körper
      if (sq > 0.05) {
        const balance = sq * (1 - tuck);
        // Landung (Wunsch des Besitzers): Arme kaum, Oberkörper geht etwas ein, Board gehen auseinander
        target.lean += balance * 0.3;
        target.lsx = lerp(target.lsx, 0.45, balance * 0.4); target.rsx = lerp(target.rsx, 0.45, balance * 0.4);

      }
      // Flexed knees and a small weight shift towards the lead truck.
      const lead = (rig.goofy !== this.switch) ? -1 : 1;
      const riding = 1 - rig.skatePushBlend;
      // Skater-Stand (Wunsch des Besitzers): Knie klar gebeugt, Oberkörper leicht vor,
      // Arme locker vom Körper weg, Ellbogen etwas gebeugt
      target.crouch = Math.max(0.44 + Math.abs(this.lean) * 0.3 + tuck * 0.12, ch * 0.9, this.landSquash);
      target.lean = 0.2 + tuck * 0.1 + ch * 0.4;
      target.lsz -= 0.22 * riding; target.rsz += 0.22 * riding;
      target.lel += 0.22 * riding; target.rel += 0.22 * riding;
      // Kurve: der Körper kippt über die Zehen (Frontside) oder die Fersen (Backside)
      const toes = (rig.goofy ? 1 : -1) * (this.switch ? -1 : 1);
      target.lean += THREE.MathUtils.clamp(this._visLean * toes * TURN_LEAN, -0.35, 0.35) * riding;
      target.crouch += Math.abs(this._visLean) * 0.25;
      target.roll = lead * (0.065 + tuck * 0.045) * riding;
      target.lsx -= lead * 0.105 * riding;
      target.rsx += lead * 0.105 * riding;
      // Landung abfedern (Feder): in die Knie, Oberkörper nach vorne, Hände vor
      // zum Ausbalancieren – beim Nachschwingen kurz etwas aufrechter
      const ab = this._abs || 0;
      if (Math.abs(ab) > 0.005) {
        target.crouch = Math.min(1.15, target.crouch + ab * 0.32);   // Landung: etwas in die Knie (Wunsch des Besitzers)
        target.lean += ab * 0.35;
        // Board gehen beim Einfedern etwas auseinander (Board: nur einfedern, dafür tiefer)
        {
          target.crouch = Math.min(1.2, target.crouch + Math.max(0, ab) * 0.45);
          target.lean += Math.max(0, ab) * 0.2;
        }
        target.lsx += ab * 0.12; target.rsx += ab * 0.12;   // Arme nur leicht mit
        target.lel += Math.max(0, ab) * 0.08; target.rel += Math.max(0, ab) * 0.08;
      }
      // --- Körper-Dynamik: der Körper reagiert auf die Kräfte, statt eine
      // feste Pose zu halten
      const leanL = this._visLean;
      // Angulation: Beine und Board legen sich in die Kurve, Hüfte geht nach
      // innen, Oberkörper und Kopf bleiben ruhiger (nicht wie ein Brett)
      // halber Abstand der Füsse (Hüftbreite + Spreizung)
      const footW = (this.rig.legs.R.hip.position.x - this.rig.legs.L.hip.position.x) / 2 + (this.rig.legLen || 0.88) * Math.sin(HIP_SPREAD);
      // Freestyle: wenig Angulation, Oberkörper ruhig und fast aufrecht, Kopf waagrecht
      target.legDiff = footW * Math.sin(leanL * SKI_LEAN_VIS) * 0.8;
      target.roll -= leanL * 0.2;
      target.headRoll = -leanL * 0.32;
      // Einfedern in Mulden/Kicker-Radius, Strecken über Kuppen
      const load = THREE.MathUtils.clamp(this._rideLoad / TUNING.gravity, -0.6, 1.6);
      target.crouch += load * (load > 0 ? 0.2 : 0.16);   // Freestyle: weniger tief einfedern
      // Landung nicht übertreiben (Wunsch des Besitzers): Knie höchstens halb tief (ausser Pop laden)

      target.lean += load * 0.08;
      if (this.pumping) target.crouch += 0.1;   // Pumpen: tiefer in die Knie
      // Bremsen: Oberkörper geht nach vorne, Beschleunigen: leicht zurück
      target.lean += THREE.MathUtils.clamp(-(this._aLong || 0) * 0.035, -0.12, 0.2);
      // Schultern hängen der Drehung der Board nach (Ober-/Unterkörper getrennt),
      // der Kopf schaut in die Kurve
      const yr = this._yawRate || 0;
      target.twist += THREE.MathUtils.clamp(-yr * 0.1, -0.24, 0.24);   // Freestyle: Schultern ruhiger, kaum Gegendrehung
      // Boden-Vibration bei Tempo (sehr leicht, unregelmässig)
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
      // Butter: Gewicht ganz auf Spitze (W) oder Ende (S), Board kippen, Arme balancieren
      if (this.butter) {
        const B = this.butter;
        const k = Math.min(1, B.time * 6);
        const e = B.end;
        const pk = k * B.press;
        {
          const frontSide = rig.goofy ? 1 : -1;
          target.roll += e * frontSide * 0.25 * pk;
          target.crouch = lerp(target.crouch, 0.26, pk);
          target.lsz -= pk * 0.18;
          target.rsz += pk * 0.18;
          target.lsx -= B.vel * 0.02;
          target.rsx += B.vel * 0.02;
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
      if (this.speed < 1.5 && !this.pushing) {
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

      target.lean = 0.15 + this.railPress * 0.3;
      target.twist = -Math.sin(this.railOrient) * 0.7; // im Boardslide schaut der Oberkörper die Rail hinunter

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

      // Schneller Spin: Arme eng an den Körper, Stöcke angelegt
      const spinK = S(Math.abs(spinMotion), 0.2, 5);
      if (spinK > 0) {
        // Arme locker leicht weg vom Körper (nicht steif angezogen, Wunsch des Besitzers)
        // Drehen (Wunsch des Besitzers): Oberarme weiter nach aussen, Unterarme zeigen eher
        // nach unten-vorne (Ellbogen gebeugt) – nicht nach aussen gestreckt
        target.lsz = lerp(target.lsz, -0.78, spinK); target.rsz = lerp(target.rsz, 0.78, spinK);
        target.lsx = lerp(target.lsx, 0.28, spinK);  target.rsx = lerp(target.rsx, 0.28, spinK);
        target.lel = lerp(target.lel, 0.95, spinK);  target.rel = lerp(target.rel, 0.95, spinK);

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
      // Über Kopf zieht der Skater die Knie an. Mit dem Deck wieder unter
      // dem Körper öffnet sich die Haltung, damit er den Kontakt abfangen kann.
      if (flipK > 0) {
        const tuck = S(1 - Math.cos(this.flip), 0.12, 1.55) * flipK;
        const lead = THREE.MathUtils.clamp(flipMotion / TUNING.skateBodyFlipMax, -1, 1);
        target.crouch = lerp(target.crouch, 0.38, tuck);
        target.tuckLegs = Math.max(target.tuckLegs, 0.46 * tuck);
        target.lean = lerp(target.lean, 0.19 + lead * 0.16, tuck);
        target.legBack = lerp(target.legBack || 0, 0, tuck);
        target.lsx = lerp(target.lsx, 0.48 + lead * 0.12, tuck);
        target.rsx = lerp(target.rsx, 0.39 + lead * 0.12, tuck);
        target.lsz = lerp(target.lsz, -0.36, tuck);
        target.rsz = lerp(target.rsz, 0.36, tuck);
        target.lel = lerp(target.lel, 0.67, tuck);
        target.rel = lerp(target.rel, 0.63, tuck);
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
      const upright = 1 - S(Math.abs(wrapAngle(this.flip)), 0.24, 0.75);
      const prepGoal = this.vel.y < 0 ? upright * (1 - S(this._timeToLand(), 0.05, 0.23)) * (1 - 0.55 * spinK) : 0;
      this._poseLandPrep = damp(this._poseLandPrep || 0, prepGoal, 12, dt);
      const contact = this._primaryContact.weight;
      const prep = this.grab ? 0 : this._poseLandPrep * (1 - ease(contact));
      if (prep > 0.001) {
        const L = { tuckLegs: Math.min(target.tuckLegs, 0.1), crouch: 0.48, lsx: 0.26, rsx: 0.26, lsz: -0.5, rsz: 0.5, lel: 0.4, rel: 0.4, twist: target.twist * 0.3, edge: 0 };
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
    const airPoseRate = this.grab ? ((30)) : 12;
    // Pop: explosiv strecken – direkt nach dem Absprung schneller in die gestreckte Haltung
    const popRate = this.state === 'air' && !this.grab ? lerp(airPoseRate, 20, this._popExt || 0) : airPoseRate;
    this._blendPose(target, dt, this.pushing ? 18 : this.state === 'air' ? popRate : lerp(4.5, 12, landSoft));
    this._grabIK(dt);
    // Spot where the skater is actually travelling, relative to the chest.
    const air = this.state === 'air';
    const spinLook = THREE.MathUtils.clamp((this._poseSpin || 0) * 0.12, -1.0, 1.0);
    const gaze = this._tmp.set(this.vel.x, 0, this.vel.z);
    if (gaze.lengthSq() < 0.25) gaze.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    if (this.state === 'ground') gaze.applyAxisAngle(UP, THREE.MathUtils.clamp((this._yawRate || 0) * 0.13, -0.22, 0.22));
    rig.head.parent.getWorldQuaternion(this._q2).invert();
    gaze.applyQuaternion(this._q2);
    const ahead = Math.atan2(-gaze.x, -gaze.z);
    const neck = THREE.MathUtils.clamp(ahead, -1.44, 1.44);
    const smoothstep = THREE.MathUtils.smoothstep;
    const spot = air && this.vel.y < 0
      ? (1 - smoothstep(this._timeToLand(), 0.08, 0.40)) * (1 - smoothstep(Math.abs(ahead), 1.18, 2.15))
      : 0;
    const look = air ? lerp(rig.head.rotation.y + spinLook, neck, spot) : neck;
    this._headYaw = damp(this._headYaw || 0, THREE.MathUtils.clamp(look, -1.44, 1.44), air ? 9 : 13, dt);
    rig.head.rotation.y = this._headYaw;
    rig.head.rotation.x += spot * 0.18;
    syncRig(rig, false);
    // Board: Board liegt am Boden auf dem Boden (skateboard.js)
    if ((rig.board) && rig.board.visible) {
      let gap = 0;
      if (rig.boardGround && this.state === 'ground') {
        const w = this._bgW || (this._bgW = new THREE.Vector3());
        const contactZ = (bt) ? skateContactZ(rig.board, bt.end * (rig.deckReversed ? -1 : 1)) : 0;
        w.set(0, 0, contactZ).applyMatrix4(rig.board.matrixWorld);
        gap = w.y - this.groundAt(w.x, w.z, w.y + 0.5, this._bgG || (this._bgG = new THREE.Vector3()));
      }
      const settled = settleBoard(rig, gap, rig.boardGround && this.state === 'ground', dt);
      if (settled) syncRig(rig);
      if (rig.skatePush) {
        skatePushFeet(rig, this.pushPhase, ANKLE_H, this.switch, footBrake);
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
    updateJoints(rig);
    if (this.state === 'ground' && !bt && !this._getUp) {
      let need = 0;
      for (const end of [-1, 1]) {
        const z = skateContactZ(rig.board, end);
        this._tmp.set(0, 0, z).applyMatrix4(rig.board.matrixWorld);
        need = Math.max(need, this.park.heightAt(this._tmp.x, -this._tmp.z) - this._tmp.y - 0.02);
      }
      this._boardLift = need > this._boardLift ? need : damp(this._boardLift, need, 10, dt);
    } else this._boardLift = this.state === 'air' ? damp(this._boardLift, 0, 18, dt) : 0;
    if (this._boardLift > 0.001) {
      rig.root.position.y += this._boardLift;
      updateJoints(rig);
    }
  }

  /** Gehen: Schritte, Board unter dem rechten Arm, Übergänge vom/aufs Board */
  _updateWalkVisual(dt, c) {
    const rig = this.rig;
    const W = this.walk;
    const S = THREE.MathUtils.smoothstep;
    const k = W.blend;
    rig.walkBlend = Math.max(k, 1e-4);
    rig.skatePushBlend = 0;
    rig.skatePush = null;
    rig.pushBoardY = null;
    rig.flipState = null;
    rig.boardGround = false;
    rig.switchStance = this.switch;
    rig.armFree = 0;
    rig.root.position.copy(this.pos);
    rig.pivot.position.set(0, PIVOT_Y, 0);
    rig.pivot.quaternion.setFromAxisAngle(UP, this.heading + (this.switch ? Math.PI : 0));
    this._smoothUp.copy(UP);
    // Körper dreht vom Querstand nach vorne (etwas vor dem Board)
    const side = rig.goofy ? 1 : -1;
    const ride = side * Math.PI / 2;
    const walkYaw = WALK_FRONT - (this.switch ? Math.PI : 0);
    rig.body.rotation.y = ride + wrapAngle(walkYaw - ride) * ease(Math.min(1, k * 1.3));
    rig.body.position.x = 0;

    // Schritte: Phase läuft mit der zurückgelegten Strecke (Füsse rutschen nicht)
    const sp = Math.abs(W.speed);
    const run = S(sp, 1.9, 3.3);
    const stride = lerp(1.3, 2.3, run);
    W.phase = ((W.phase || 0) + W.speed * dt / stride + 1) % 1;
    const ph = W.phase * Math.PI * 2;
    W.amp = damp(W.amp || 0, Math.min(1, sp / 0.9), 8, dt);
    const amp = W.amp;
    const t = basePose();
    const stepping = W.mode !== 'on';
    const hipA = lerp(0.34, 0.6, run) * amp;
    const kneeA = lerp(0.6, 1.35, run) * amp;
    const leg = (o) => {
      const hip = hipA * Math.sin(ph + o) + run * 0.12;
      const swing = Math.max(0, Math.cos(ph + o));
      return [hip, 0.1 + run * 0.22 + kneeA * swing * swing];
    };
    const [hL, kL] = leg(0);
    const [hR, kR] = leg(Math.PI);
    t.legDirect = stepping ? 1 : k;
    t.hipL = hL; t.kneeL = kL; t.hipR = hR; t.kneeR = kR;
    t.abdL = t.abdR = -BOARD_SPREAD;
    t.rotL = t.rotR = 0;
    t.crouch = stepping ? -0.13 - BOARD_CROUCH + run * 0.06 : t.crouch;
    t.stance = stepping ? -BOARD_SPREAD * 0.5 : 0;
    t.lean = stepping ? 0.04 + run * 0.2 + Math.max(0, W.speed - 2) * 0.02 : t.lean;
    t.twist = stepping ? -0.14 * amp * Math.sin(ph) : 0;
    // freier Arm pendelt gegen das Bein, der rechte hält das Board
    const armA = lerp(0.35, 0.8, run) * amp;
    if (stepping) {
      t.lsx = armA * Math.sin(ph + Math.PI) + 0.05; t.lsz = -0.12; t.lel = 0.25 + run * 1.0;
      t.rsx = 0.05; t.rsz = 0.42; t.rel = 1.05;
    }
    // Absteigen: kurz in die Knie (Tail drücken), dann aufrichten
    if (W.mode === 'off') t.crouch += 0.25 * (1 - S(W.t, 0.15, 0.45));
    this._blendPose(t, dt, W.mode === 'walk' ? 11 : 9);
    this._headYaw = damp(this._headYaw || 0, THREE.MathUtils.clamp(-c.steer * 0.25, -0.4, 0.4), 6, dt);
    rig.head.rotation.y = this._headYaw;
    syncRig(rig, false);

    // --- Board ---
    const b = rig.board;
    if (!b) return;
    rig.root.updateMatrixWorld(true);
    const top = b.userData.deckTop ?? 0.1;
    const rev = this._q2.setFromAxisAngle(UP, rig.deckReversed ? Math.PI : 0);
    // unter dem Arm: Deck senkrecht, Griptape zum Körper, Nose leicht nach unten
    const sh = rig.arms.R.shoulder.getWorldPosition(this._tmp);
    rig.pivot.worldToLocal(sh);
    const out = Math.sign(sh.x) || 1;
    const carryQ = (this._walkQ || (this._walkQ = new THREE.Quaternion()))
      .setFromAxisAngle(AXIS_X, 0.22)
      .multiply(this._q.setFromAxisAngle(AXIS_Z, out * Math.PI / 2))
      .multiply(rev);
    const carryP = (this._walkP || (this._walkP = new THREE.Vector3()))
      .set(sh.x + out * (0.03 + top), sh.y - 0.28, sh.z + 0.04);
    // auf dem Boden (Fahrstellung)
    const toes = rig.goofy ? -1 : 1;
    const groundP = this._tmp2.set(toes * 0.064, -PIVOT_Y + 0.003, 0);
    const groundQ = (this._walkGQ || (this._walkGQ = new THREE.Quaternion())).copy(rev);
    if (W.mode === 'off') {
      if (!W.from) W.from = { p: b.position.clone(), q: b.quaternion.clone() };
      const u = W.t / 0.6;
      // Tail drücken: Nose kommt hoch (Drehung um das Tail)
      const s = this.switch ? -1 : 1;
      const pop = S(u, 0.02, 0.3) * 1.05;
      const pp = this._walkPop || (this._walkPop = new THREE.Vector3());
      const tail = this._walkTail || (this._walkTail = new THREE.Vector3());
      tail.set(0, 0, 0.36 * s).applyQuaternion(W.from.q).add(W.from.p);
      const popQ = this._walkPQ || (this._walkPQ = new THREE.Quaternion());
      popQ.setFromAxisAngle(AXIS_X, pop * s).multiply(W.from.q);
      pp.set(0, 0, 0.36 * s).applyQuaternion(popQ);
      pp.subVectors(tail, pp);
      // dann in die Hand und unter den Arm
      const g = ease(S(u, 0.28, 1));
      b.position.lerpVectors(pp, carryP, g);
      b.position.y += Math.sin(Math.PI * g) * 0.12;
      b.quaternion.slerpQuaternions(popQ, carryQ, g);
    } else if (W.mode === 'on') {
      const u = Math.min(1, W.t / 0.42);
      const g = ease(u);
      const s = this.switch ? -1 : 1;
      // vor dem Körper ablegen, dann steht man drauf
      b.position.lerpVectors(carryP, groundP, g);
      b.position.z += -0.25 * s * Math.sin(Math.PI * g);
      b.quaternion.slerpQuaternions(carryQ, groundQ, S(u, 0, 0.8));
    } else {
      b.position.copy(carryP);
      b.quaternion.copy(carryQ);
    }
    b.updateMatrixWorld(true);
    const wh = b.userData.wheels;
    if (wh) for (const w of wh) w.rotation.x = this._wheelA || 0;
  }

  _grabPose(target) {
    const S = THREE.MathUtils.smoothstep;
    if (this.grab !== this._grabKey) {
      this._grabKey = this.grab;
      this._grabMirror = this.spinVel < -1.5;
      this._grabVar = Math.floor(Math.random() * 3);
      this._grabTweakK = 0.8 + Math.random() * 0.45;
    }
    // Board: eigene Grabs (Hand an die Board-Kante), Hand fest je nach Stand

    const G = boardGrabDef(this.grab, this.rig.goofy);
    this._grabDef = G;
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


    target.legDiff = 0;
    target.edge = 0;
    for (const side of ['L', 'R']) {
      const L0 = G[side];
      const TW = G.tweak[side] || {};
      const v = (k) => (L0[k] || 0) + (TW[k] || 0) * tw;
      // Double Grab: jedes Bein so weit hoch, wie einer der beiden Grabs es braucht
      target['hip' + side] = (v('hip') + compact * 8) * D2R;
      target['knee' + side] = (v('knee') + compact * 6) * D2R;
      target['abd' + side] = v('abd') * D2R;
      target['rot' + side] = v('rot') * D2R;
    }
    target.crouch = G.body.crouch + compact * 0.08;
    target.lean = G.body.lean + (TB.lean || 0) * tw + compact * 0.08 + wobble(t, seed + 41, 0.8) * 0.03;
    // im Spin führt der Oberkörper weiter die Drehung an
    target.twist = (G.body.twist || 0) + (TB.twist || 0) * tw + THREE.MathUtils.clamp(spinMotion * 0.045, -0.3, 0.3);
    target.roll = (G.body.roll || 0) + (TB.roll || 0) * tw + wobble(t, seed + 47, 0.7) * 0.025;
    target.headRoll = -target.roll * 0.6;

    // greifender Arm: grob Richtung Board (die IK setzt die Hand genau an)
    if (G.hand === 'R') { target.rsx = 0.85; target.rsz = 0.05; target.rel = 0.55; } else { target.lsx = 0.85; target.lsz = -0.05; target.lel = 0.55; }
    // freier Arm: Variante dieses Sprungs, im Spin/Flip enger am Körper,
    // hält mit kleinen Ausgleichsbewegungen die Balance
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
    const rig = this.rig;
    const arm = rig.arms[G0.hand];
    const pose = [arm.shoulder.rotation.x, arm.shoulder.rotation.z, arm.elbow.rotation.x,
      rig.torso.rotation.x, rig.torso.rotation.y, rig.torso.rotation.z];
    const LIM = [[-2.6, 3], [-2.6, 2.6], [0, 2.4],
      [Math.max(-1.18, pose[3] - 0.3), pose[3] + 0.08],
      [pose[4] - 0.18, pose[4] + 0.18], [pose[5] - 0.18, pose[5] + 0.18]];
    const REG = [0.001, 0.001, 0.001, 0.012, 0.03, 0.05];
    const N = LIM.length;
    const set = (v) => {
      arm.shoulder.rotation.set(v[0], 0, v[1]);
      arm.elbow.rotation.set(v[2], 0, 0);
      rig.torso.rotation.set(v[3], v[4], v[5]);
    };
    const target = this._ikT;
    const grip = this._ikG;
    // IK verändert nur Oberkörper (mit Armen) und das gegriffene Bein: nur diese
    // Teile neu rechnen (Becken und anderes Bein bleiben gleich)
    updateJoints(rig);
    boardGripPoint(rig, G0.board, target);   // Board bewegt sich in der Suche nicht
    const err = (v) => {
      set(v);
      rig.torso.updateMatrixWorld(true);
      grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld);
      let e = grip.distanceToSquared(target);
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
    boardGripPoint(rig, G0.board, target);
    this._ikErr = grip.set(0, -0.08, 0).applyMatrix4(arm.hand.matrixWorld).distanceTo(target);
    // weich einblenden
    const w = ease(contact.weight);
    const f = pose.map((p0, i) => lerp(p0, v[i], w));
    set(f);
    syncRig(rig);
  }


  // Fall, Kontakt und Rutschen laufen im selben Physikschritt wie das Board.
  _updateCrashVisual() {
    const rig = this.rig;
    rig.pivot.quaternion.identity();
    rig.pivot.position.set(0, PIVOT_Y, 0);
    this._ragdoll.apply(rig);
    syncRig(rig, false);
  }

  /**
   * Pose weich nachführen: gedämpfte Feder je Gelenkwert statt linearem
   * Hinziehen. Bewegungen beschleunigen und bremsen dadurch natürlich und
   * federn minimal nach (Arme schwingen mit, Landungen federn ab).
   */
  _blendPose(target, dt, rate) {
    // Pop: den Stand kurz verbreitern, ohne Spitzen oder Enden zusammenzudrehen.
    this._popSpread = 0;
    const p = this._pose;
    const v = this._poseVel || (this._poseVel = {});
    const w = rate * 0.95;          // Eigenfrequenz
    const zeta = 0.82;              // leicht unterdämpft: kaum sichtbares Nachfedern
    const steps = dt > 1 / 50 ? 3 : dt > 1 / 90 ? 2 : 1;
    const h = Math.min(dt, 0.06) / steps;
    // Lockerer Körper (Wunsch des Besitzers): Arme und Oberkörper federn
    // weicher und schwingen etwas nach, Beine und Board bleiben genau (Boden).
    // Bei Grabs und beim Anschieben straff, damit die Hände treffen.
    const loose = this.grab || this.pushing || this.state === 'crash' ? 0 : 1;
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
    applyPose(this.rig, p);
  }
}
