// Skateboard model, stance, deck contact and tricks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Haltung beim Fahren */
export const BOARD_SPREAD = 0.2;    // breiter Stand (rad je Bein, Füsse ~0.55 m auseinander)
export const BOARD_CROUCH = 0.04;   // kaum tiefer in den Knien als Board (locker, wie switch)
export const BOARD_LEAN = 0.5;      // Kurvenlage geht direkt auf die Kante → halb so stark wie Board

const SK_LEN = 0.91, SK_W = 0.119, SK_T = 0.012;
const WHEEL_R = 0.027, WHEEL_W = 0.032, TRUCK_Z = 0.24, AXLE_W = 0.125;
const DECK_Y = 0.094;                 // Unterseite Deck über dem Boden
export const DECK_TOP = DECK_Y + SK_T;

function skateDeckGeometry() {
  const L = SK_LEN / 2, W = SK_W, T = SK_T, R = W;
  const NZ = 64, NX = 8;
  const width = (z) => {
    const az = Math.abs(z);
    if (az <= L - R) return W;
    const k = (az - (L - R)) / R;
    return W * Math.sqrt(Math.max(0, 1 - k * k));          // runde Popsicle-Enden
  };
  const tail = 0.15;
  const lift = (z) => {
    const t = Math.max(0, Math.abs(z) - (L - tail)) / tail;
    return Math.pow(t, 1.6) * 0.062;                         // Kicktails
  };
  const concave = (x) => (x / W) * (x / W) * 0.004;           // leichte Mulde
  const pos = [];
  const idxTop = [], idxBot = [], idxSide = [];
  const ring = [];
  for (const top of [1, 0]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NZ; i++) {
      const z = -L + (2 * L * i) / NZ;
      const w = Math.max(0.003, width(z));
      for (let j = 0; j <= NX; j++) {
        const x = -w + (2 * w * j) / NX;
        pos.push(x, DECK_Y + lift(z) + concave(x) + (top ? T : 0), z);
      }
    }
    const list = top ? idxTop : idxBot;
    for (let i = 0; i < NZ; i++) {
      for (let j = 0; j < NX; j++) {
        const a = base + i * (NX + 1) + j, b = a + NX + 1;
        if (top) list.push(a, b, a + 1, b, b + 1, a + 1);
        else list.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    ring.push(base);
  }
  const [tb, bb] = ring;
  for (let i = 0; i < NZ; i++) {
    for (const j of [0, NX]) {
      const t0 = tb + i * (NX + 1) + j, t1 = t0 + NX + 1, b0 = bb + i * (NX + 1) + j, b1 = b0 + NX + 1;
      if (j === 0) idxSide.push(t0, b0, t1, t1, b0, b1);
      else idxSide.push(t0, t1, b0, t1, b1, b0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex([...idxTop, ...idxBot, ...idxSide]);
  geo.addGroup(0, idxTop.length, 0);                          // Griptape
  geo.addGroup(idxTop.length, idxBot.length, 1);              // Unterseite (Farbe/Design)
  geo.addGroup(idxTop.length + idxBot.length, idxSide.length, 2);   // Holzkante
  geo.computeVertexNormals();
  return geo;
}

// 3D-Modell des Besitzers (Meshy, assets/models/skateboard.glb): Länge entlang z,
// Ursprung = Boden unter den Rädern; ohne Modell bleibt das Platzhalter-Brett
let skateModel = null;
export async function loadSkateModel(url = 'assets/models/skateboard.glb?v=1') {
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh) return;
  mesh.updateWorldMatrix(true, false);
  const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geo.rotateY(Math.PI / 2);                 // Länge (x im Modell) → z
  geo.computeBoundingBox();
  let bb = geo.boundingBox;
  const length = bb.max.z - bb.min.z;
  geo.scale(SK_LEN / length, 0.82 / length, SK_LEN / length);
  geo.computeBoundingBox();
  bb = geo.boundingBox;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  // Deck-Oberseite in der Mitte (dort stehen die Füsse)
  const pos = geo.attributes.position;
  let top = 0;
  let halfWidth = 0;
  const wheelMin = [Infinity, Infinity];
  const wheelMax = [-Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i), y = pos.getY(i);
    if (Math.abs(z) < 0.06) {
      top = Math.max(top, y);
      halfWidth = Math.max(halfWidth, Math.abs(pos.getX(i)));
    }
    if (Math.abs(z) < 0.1 || y > 0.014) continue;
    const half = z < 0 ? 0 : 1;
    wheelMin[half] = Math.min(wheelMin[half], z);
    wheelMax[half] = Math.max(wheelMax[half], z);
  }
  if (halfWidth > 0 && halfWidth < SK_W) geo.scale(SK_W / halfWidth, 1, 1);
  const axleZ = wheelMin.map((min, i) => Number.isFinite(min) ? (min + wheelMax[i]) / 2 : (i ? TRUCK_Z : -TRUCK_Z));
  const mat = mesh.material;
  if (mat) { mat.roughness = 0.75; mat.metalness = 0; }
  skateModel = { geo, mat, deckTop: top, axleZ };
}

export function buildBoard() {
  if (skateModel) {
    const g = new THREE.Group();
    g.name = 'skateboard';
    // Deck-Farbe aus dem Locker: nur das Holz (warme Töne) wird eingefärbt –
    // Griptape (schwarz), Räder und Achsen (hell/grau) bleiben, wie gemalt
    const tint = { value: new THREE.Color(0xd9b98a) };
    const mat = skateModel.mat.clone();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.deckTint = tint;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 deckTint;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          {
            vec3 c = diffuseColor.rgb;
            float wood = smoothstep(0.04, 0.12, c.r - c.b) * smoothstep(0.03, 0.1, c.r);
            float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = mix(c, deckTint * (0.55 + 1.6 * l), wood);
          }`);
    };
    mat.customProgramCacheKey = () => 'skate-deck';
    g.userData.top = { color: tint.value };
    const m = new THREE.Mesh(skateModel.geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    g.userData.deckTop = skateModel.deckTop;
    g.userData.axleZ = skateModel.axleZ;
    return g;
  }
  const g = new THREE.Group();
  g.name = 'skateboard';
  const grip = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.97 });
  const paint = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xd9b98a, roughness: 0.75 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.35, metalness: 0.8 });
  const bush = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.6 });
  const urethane = new THREE.MeshStandardMaterial({ color: 0xf1eee4, roughness: 0.55 });
  g.userData.top = paint;   // Board-Farbe aus dem Locker färbt die Unterseite
  const deck = new THREE.Mesh(skateDeckGeometry(), [grip, paint, wood]);
  deck.castShadow = true;
  g.add(deck);
  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, WHEEL_W, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const axleGeo = new THREE.CylinderGeometry(0.006, 0.006, AXLE_W * 2 + WHEEL_W, 8);
  axleGeo.rotateZ(Math.PI / 2);
  for (const z of [-TRUCK_Z, TRUCK_Z]) {
    // Grundplatte unter dem Deck, Hanger, Lenkgummi, Achse
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.085), metal);
    plate.position.set(0, DECK_Y - 0.006, z);
    const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.028, 0.034), metal);
    hanger.position.set(0, WHEEL_R + 0.012, z + (z < 0 ? 0.012 : -0.012));
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 10), bush);
    b.position.set(0, DECK_Y - 0.03, z + (z < 0 ? 0.022 : -0.022));
    const axle = new THREE.Mesh(axleGeo, metal);
    axle.position.set(0, WHEEL_R, z);
    for (const m of [plate, hanger, b, axle]) { m.castShadow = true; g.add(m); }
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeo, urethane);
      w.position.set(sx * AXLE_W, WHEEL_R, z);
      w.castShadow = true;
      g.add(w);
      wheels.push(w);
    }
  }
  g.userData.wheels = wheels;
  g.userData.wheelR = WHEEL_R;
  g.userData.deckTop = DECK_TOP;
  return g;
}

export function skateContactZ(board, end) {
  return board?.userData.axleZ?.[end > 0 ? 0 : 1] ?? -end * TRUCK_Z;
}

const _bA = new THREE.Vector3();
const _bB = new THREE.Vector3();
const _bE = new THREE.Euler();
/** Deck am Fahrrahmen ausrichten, während die Füsse separat animiert werden. */
export function placeBoard(rig, ANKLE_H, PIVOT_Y, fitStance) {
  const b = rig.board;
  if (!b || !b.visible || b.parent !== rig.pivot) return;
  if (rig.walkBlend > 0) return;   // Gehen: player.js legt das Board unter den Arm
  if (rig.boardHeld) {
    // Startseite/Locker: Board steht aufrecht neben dem Fahrer, rechte Hand oben am Board
    rig.arms.R.hand.getWorldPosition(_bA);
    rig.pivot.worldToLocal(_bA);
    b.quaternion.setFromEuler(_bE.set(-Math.PI / 2, 0.35, 0, 'YXZ'));
    b.position.set(_bA.x + 0.1, SK_LEN / 2 + 0.01 - PIVOT_Y, _bA.z + 0.04);
    b.updateMatrixWorld(true);
    return;
  }
  rig.legs.L.ankle.getWorldPosition(_bA);
  rig.legs.R.ankle.getWorldPosition(_bB);
  rig.pivot.worldToLocal(_bA);
  rig.pivot.worldToLocal(_bB);
  const shoe = rig.shoe;
  const sole = shoe?.sole ?? ANKLE_H;
  const clearance = 0.004;
  const top = b.userData.deckTop ?? DECK_TOP;
  const toes = rig.goofy ? -1 : 1;
  const x = toes * 0.064;
  const y = rig.pushBoardY != null ? rig.body.position.y + rig.pushBoardY
    : Math.min(_bA.y, _bB.y) - sole - clearance - top;
  b.position.set(x, y, 0);
  b.quaternion.setFromAxisAngle(_fAxisY, rig.deckReversed ? Math.PI : 0);
  b.updateMatrixWorld(true);

  if (fitStance) {
    const front = rig.goofy !== !!rig.switchStance ? 'R' : 'L';
    const direction = rig.switchStance ? -1 : 1;
    const reversal = rig.deckReversed ? -1 : 1;
    for (const side of ['L', 'R']) {
      const leading = side === front;
      const yaw = -toes * Math.PI / 2 + toes * direction * (leading ? 0.45 : -0.10);
      const mid = shoe?.center ?? 0.035;
      // Centre the sole over the deck instead of lining up the ankle with it.
      const weight = 1 - (rig.skatePushBlend || 0);
      placeSkateFoot(rig.legs[side], rig, b, Math.sin(yaw) * mid * reversal,
        top + sole + clearance, (direction * (leading ? -0.225 : 0.245) + Math.cos(yaw) * mid) * reversal,
        yaw, weight);
    }
    rig.body.updateMatrixWorld(true);
  }
  applyBoardFlip(b, rig.flipState);
  b.updateMatrixWorld(true);
}

export function applyBoardOutfit(rig, outfit) {
  rig.goofy = outfit.stance?.id === 'goofy';
  rig.board.visible = true;
  rig.board.userData.top.color.setHex(outfit.skis.color);
  rig.body.rotation.y = rig.boardHeld ? 0 : (rig.goofy ? 1 : -1) * Math.PI / 2;
}

// --------------------------------------------------------------------------
// Haltung beim Fahren
// --------------------------------------------------------------------------

// Board der einzelnen Beine (kurzes/langes Bein, Schere, Board aufkanten …)
// heben auf dem Board sonst Nose oder Tail an – beide Füsse bleiben gleich
const BOARD_NEUTRAL = { legDiff: 0, edge: 0 };

/** Pose für das Board anpassen (vor dem Anwenden in applyPose) */
export function boardPose(rig, p) {
  rig._boardTuck = p.tuckLegs || 0;
  const q = { ...p, ...BOARD_NEUTRAL };
  // Arme locker wie ein Skater; beim Grab (legDirect) setzt die IK den Arm –
  // stufenlos überblenden, sonst springt der Arm nach einem Grab plötzlich um
  return boardArms(q, 1 - Math.min(1, Math.max(0, p.legDirect || 0)));
}

/** Turn the chest towards the leading shoulder, including when riding switch. */
export function boardUpperBody(rig) {
  const side = rig.goofy ? -1 : 1;
  const front = side * (rig.switchStance ? -1 : 1);
  const riding = (1 - (rig.skatePushBlend || 0)) * (1 - (rig.walkBlend || 0));
  rig.torso.rotation.y += front * 0.48 * riding;
  rig.head.rotation.y = front * 0.96 * riding;
}

// --------------------------------------------------------------------------
// Trick-Namen fürs Board (Punkte sind genau gleich wie bei Board – nur der Name)
// --------------------------------------------------------------------------

/** Namen zu den gespeicherten Trick-Tasten. */
const BOARD_GRIP_NAMES = { mute: 'Indy', safety: 'Melon', japan: 'Method', tail: 'Tail', cross: 'Stalefish' };
export const BOARD_GRAB_NAMES = ({
      mute: 'Kickflip', japan: 'Heelflip', safety: 'Pop Shove-it', tail: '360 Flip', cross: 'Varial Flip',
      ...Object.fromEntries(Object.entries(BOARD_GRIP_NAMES).map(([slot, name]) => ['grab-' + slot, name])),
    });
// Flip-Tricks: Dauer (s), Drehung um die Längsachse (Umdrehungen, + = Kickflip-Richtung)
// und um die Hochachse (halbe Drehungen = Shove-it)
export const SKATE_FLIPS = {
  mute: { T: 0.29, roll: 1, yaw: 0 },        // Kickflip
  japan: { T: 0.31, roll: -1, yaw: 0 },      // Heelflip
  safety: { T: 0.25, roll: 0, yaw: 1 },      // Pop Shove-it (180°)
  tail: { T: 0.36, roll: 1, yaw: 2 },        // 360 Flip (Tre Flip)
  cross: { T: 0.32, roll: 1, yaw: 1 },       // Varial Flip
};
const _fq = new THREE.Quaternion();
const _fq2 = new THREE.Quaternion();
const _fAxisY = new THREE.Vector3(0, 1, 0);
const _fAxisZ = new THREE.Vector3(0, 0, 1);
const _fPiv = new THREE.Vector3();
const _fPiv2 = new THREE.Vector3();
/** Flip-Trick: Brett unter den Füssen drehen (um die Deck-Mitte) und etwas absinken lassen */
function applyBoardFlip(b, fs) {
  if (!fs) return;
  const p = Math.min(1, Math.max(0, fs.p));
  const turn = fs.linkedOut ? p : Math.min(p / 0.88, 1);
  const rest = 1 - turn;
  // An verbundenen Drehungen bleibt die Winkelgeschwindigkeit am Übergang erhalten.
  let e = turn * turn * (3 - 2 * turn);
  if (fs.linkedIn) e += turn * rest * rest;
  if (fs.linkedOut) e -= turn * turn * rest;
  const yaw = fs.yaw * Math.PI * e * (fs.goofy ? -1 : 1);
  const roll = fs.roll * Math.PI * 2 * e * (fs.goofy !== !!fs.reversed ? -1 : 1);
  _fq.setFromAxisAngle(_fAxisY, yaw).multiply(_fq2.setFromAxisAngle(_fAxisZ, roll));
  // um die Mitte des Decks drehen, nicht um den Boden unter den Rädern
  _fPiv.set(0, b.userData.deckTop ?? DECK_TOP, 0).applyQuaternion(b.quaternion);
  b.quaternion.multiply(_fq);
  _fPiv2.set(0, b.userData.deckTop ?? DECK_TOP, 0).applyQuaternion(b.quaternion);
  b.position.add(_fPiv).sub(_fPiv2);
  b.position.y -= Math.sin(Math.PI * p) * 0.16;          // Brett fällt kurz unter die Füsse
}

/**
 * Frontside oder Backside: Regular schaut nach rechts der Fahrtrichtung – dreht
 * er links herum (spinDir > 0), zeigt die Brust zuerst talwärts = Frontside.
 * Goofy umgekehrt, switch (rückwärts) ebenfalls umgekehrt.
 */
export function boardSpinSide(spinDir, goofy, isSwitch) {
  return (spinDir || 1) * (goofy ? -1 : 1) * (isSwitch ? -1 : 1) > 0 ? 'Frontside' : 'Backside';
}

// --------------------------------------------------------------------------
// Grabs fürs Board: gleiche Tasten und Punkte wie bei Board, aber die Hand greift
// an die Board-Kante. Beide Knie gehen hoch, das Board bleibt unter dem Körper.
// front = vordere Hand (Regular: links), sonst hintere Hand.
// at: Greifpunkt auf dem Board – x: +1 Zehenkante / −1 Fersenkante / 0 Mitte,
//     z: entlang dem Board (− Richtung Nose, + Richtung Tail), in Metern.

// --------------------------------------------------------------------------
const LEGS_UP = { hip: 112, knee: 140, abd: 4, rot: 0 };
const BOARD_GRABS = {
  // Indy: hintere Hand an die Zehenkante zwischen den Bindungen
  mute: { front: false, at: { x: 1, z: 0.06 }, body: { crouch: 0.45, lean: 0.55, twist: 0.1 }, legs: LEGS_UP,
    free: [{ sx: 0.2, sz: -1.25, el: 0.3 }, { sx: 0.7, sz: -1.1, el: 0.5 }, { sx: -0.3, sz: -1.2, el: 0.25 }] },
  // Melon: vordere Hand an die Fersenkante zwischen den Bindungen
  safety: { front: true, at: { x: -1, z: -0.05 }, body: { crouch: 0.45, lean: 0.35, twist: -0.12 }, legs: LEGS_UP,
    free: [{ sx: 0.3, sz: 1.2, el: 0.35 }, { sx: 0.8, sz: 1.0, el: 0.5 }, { sx: -0.2, sz: 1.25, el: 0.25 }] },
  // Method: vordere Hand an die Fersenkante, Körper leicht nach hinten durchgedrückt
  japan: { front: true, at: { x: -1, z: -0.16 }, body: { crouch: 0.4, lean: 0.15, twist: -0.25, roll: 0.06 }, legs: { hip: 98, knee: 150, abd: 6, rot: 0 },
    free: [{ sx: 0.9, sz: 1.1, el: 0.3 }, { sx: 1.3, sz: 0.8, el: 0.4 }, { sx: 0.5, sz: 1.3, el: 0.25 }] },
  // Tail: hintere Hand ans Tail
  tail: { front: false, at: { x: 0, z: 0.66 }, body: { crouch: 0.42, lean: 0.4, twist: 0.32 }, legs: { hip: 104, knee: 138, abd: 4, rot: 0 },
    free: [{ sx: 1.0, sz: -0.6, el: 0.25 }, { sx: 1.3, sz: -0.9, el: 0.35 }, { sx: 0.6, sz: -1.1, el: 0.2 }] },
  // Stalefish: hintere Hand hinter dem hinteren Bein an die Fersenkante
  cross: { front: false, at: { x: -1, z: 0.3 }, body: { crouch: 0.45, lean: 0.3, twist: 0.22 }, legs: LEGS_UP,
    free: [{ sx: 0.4, sz: -1.2, el: 0.3 }, { sx: 0.9, sz: -1.0, el: 0.45 }, { sx: 0.0, sz: -1.3, el: 0.25 }] },
};
const boardGrabsByStance = { regular: new Map(), goofy: new Map() };

/**
 * Grab-Definition fürs Board im Format der Board (player.js), damit Pose
 * und Hand-IK gleich laufen: hand/Board = Arm und Bein auf der Greifseite.
 */
export function boardGrabDef(grab, goofy) {
  const slot = grab.replace(/^grab-/, '');
  const cache = goofy ? boardGrabsByStance.goofy : boardGrabsByStance.regular;
  if (cache.has(slot)) return cache.get(slot);
  const B = BOARD_GRABS[slot];
  if (!B) return null;
  const frontSide = goofy ? 'R' : 'L';
  const backSide = goofy ? 'L' : 'R';
  const hand = B.front ? frontSide : backSide;
  const frontHeelGrab = (B.front) && B.at.x < 0;
  const leg = ({ hip: frontHeelGrab ? 134 : 112, knee: 150, abd: B.legs.abd, rot: B.legs.rot });
  const free = B.free.map((f) => (hand === 'R'
    ? { lsx: f.sx, lsz: -Math.abs(f.sz), lel: f.el }
    : { rsx: f.sx, rsz: Math.abs(f.sz), rel: f.el }));
  const definition = {
    board: B.at, hand, compact: 0.2,
    body: { ...B.body,
      lean: (B.body.lean + 0.24),
      roll: frontHeelGrab ? (goofy ? -0.24 : 0.24) : B.body.roll,
      twist: (B.body.twist || 0) * (goofy ? -1 : 1),
    },
    L: leg, R: leg,
    tweak: { L: {}, R: {}, body: {} },
    free,
  };
  cache.set(slot, definition);
  return definition;
}

/** Greifpunkt auf dem Board in Weltkoordinaten (für die Hand-IK) */
export function boardGripPoint(rig, at, out) {
  const toe = rig.goofy ? -1 : 1;   // Zehenkante: Regular +x im Board, Goofy −x
  const top = rig.board.userData.deckTop ?? 0.035;
  return out.set(at.x * toe * ((SK_W)) * (rig.deckReversed ? -1 : 1), top, at.z * ((0.61)) * (rig.deckReversed ? -1 : 1))
    .applyMatrix4(rig.board.matrixWorld);
}

/** Fahrhaltung: Arme locker seitlich statt vorgestreckt wie mit Stöcken */
export function boardArms(p, w = 1) {
  const k = 0.65 * w;
  const mix = (a, b) => a + (b - a) * k;
  return { ...p, lsx: mix(p.lsx, 0.1), lsz: mix(p.lsz, -0.5), lel: mix(p.lel, 0.35), rsx: mix(p.rsx, 0.1), rsz: mix(p.rsz, 0.5), rel: mix(p.rel, 0.35) };
}

// --------------------------------------------------------------------------
// Anschieben ohne Stöcke (langsam, W): rhythmisch in die Knie federn, Oberkörper
// drückt nach vorne, Arme schwingen mit – statt dem Stockschub der Skifahrer.
// t = 0..1 (gleicher Takt wie der Stockschub, gleicher Schub in der Physik)
// --------------------------------------------------------------------------
export function boardPushPose(t, target, pushSide) {
  if (pushSide) {
    const drive = THREE.MathUtils.smoothstep(t, 0.18, 0.42) * (1 - THREE.MathUtils.smoothstep(t, 0.69, 0.98));
    const side = pushSide === 'L' ? -1 : 1;
    target.crouch = 0.26 + drive * 0.30;
    target.lean = 0.16 + drive * 0.12;
    target.twist = -side * drive * 0.22;
    target.lsx = 0.16 - side * drive * 0.28;
    target.rsx = 0.16 + side * drive * 0.28;
    target.lsz = -0.28; target.rsz = 0.28;
    target.lel = 0.32; target.rel = 0.32;
    return;
  }
}

const pushGoal = new THREE.Vector3();
const pushReach = new THREE.Vector3();
const pushKnee = new THREE.Quaternion();
const pushAdjust = new THREE.Quaternion();
const pushHinge = new THREE.Vector3(1, 0, 0);

const footFrame = new THREE.Quaternion();
const footYaw = new THREE.Quaternion();

function placeSkateFoot(leg, rig, board, x, y, z, yaw, weight) {
  pushGoal.set(x, y, z).applyMatrix4(board.matrixWorld);
  leg.hip.parent.worldToLocal(pushGoal).sub(leg.hip.position);
  const thigh = -leg.knee.position.y;
  const shin = -leg.ankle.position.y;
  const distance = THREE.MathUtils.clamp(pushGoal.length(), 0.2, thigh + shin - 0.006);
  const angle = Math.acos(THREE.MathUtils.clamp((distance ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin), -1, 1));
  leg.knee.rotation.x = THREE.MathUtils.lerp(leg.knee.rotation.x, -angle, weight);
  pushKnee.setFromAxisAngle(pushHinge, -angle);
  pushReach.copy(leg.ankle.position).applyQuaternion(pushKnee).add(leg.knee.position).normalize();
  pushAdjust.setFromUnitVectors(pushReach, pushGoal.normalize());
  leg.hip.quaternion.slerp(pushAdjust, weight);
  leg.hip.parent.getWorldQuaternion(footFrame);
  footFrame.multiply(leg.hip.quaternion).multiply(leg.knee.quaternion).invert();
  rig.pivot.getWorldQuaternion(pushAdjust);
  pushAdjust.multiply(footYaw.setFromAxisAngle(_fAxisY, yaw));
  leg.ankle.quaternion.slerp(footFrame.multiply(pushAdjust), weight);
}

/** Standfuss bleibt auf dem Deck, der andere läuft seitlich vorn nach hinten. */
export function skatePushFeet(rig, t, ankleHeight, isSwitch, braking) {
  const side = rig.skatePush === 'L' ? -1 : 1;
  const direction = isSwitch !== !!rig.deckReversed ? -1 : 1;
  const board = rig.board;
  rig.pushBoardY = board.position.y - rig.body.position.y;
  const deckTop = board.userData.deckTop ?? DECK_TOP;
  const blend = rig.skatePushBlend;
  const smooth = THREE.MathUtils.smoothstep;
  const planted = t >= 0.25 && t < 0.69;
  const swing = (t + 0.31) % 1 / 0.56;
  const phase = planted ? smooth(t, 0.25, 0.69) : 1 - smooth(swing, 0, 1);
  const lift = planted ? 0 : Math.sin(Math.PI * swing) * 0.15;
  const stroke = THREE.MathUtils.lerp(-0.11, 0.32, phase);
  const footZ = THREE.MathUtils.lerp(stroke, 0.22, braking);
  const sole = rig.shoe?.sole ?? ankleHeight;
  const yaw = isSwitch ? Math.PI : 0;
  placeSkateFoot(rig.legs[side > 0 ? 'L' : 'R'], rig, board, 0,
    deckTop + sole + 0.004, direction * -0.18, yaw + side * 0.25, blend);
  placeSkateFoot(rig.legs[rig.skatePush], rig, board, side * direction * 0.22,
    sole + lift * (1 - braking), direction * footZ, yaw, blend);
}

/**
 * Am Boden: Körper so weit senken/heben, dass das Board auf dem Boden liegt
 * (der breite Stand hebt die Füsse an – sonst schwebt das Board). gap = Abstand
 * Board-Unterseite ↔ Boden in Metern (aus player.js). In der Luft geht der
 * Versatz weich zurück. Gibt true zurück, wenn sich etwas geändert hat.
 */
export function settleBoard(rig, gap, onGround, dt) {
  const drop = rig._boardDrop || 0;
  // weich (bei der Landung sprang das Board sonst ~10 cm in einem Bild); steckt
  // das Board im Boden, schneller hoch
  let next = onGround ? drop - gap * (1 - Math.exp(-dt * (gap < -0.005 ? 40 : 11))) : drop * Math.exp(-dt * 8);
  next = Math.max(-0.35, Math.min(0.22, next));   // Skateboard: Fahrer steht ~11 cm über dem Boden
  if (Math.abs(next - drop) < 1e-4) return false;
  rig._boardDrop = next;
  rig.body.position.y += next - drop;
  return true;
}
