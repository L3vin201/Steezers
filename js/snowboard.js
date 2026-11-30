// ==========================================================================
// snowboard.js – alles, was nur das Snowboard betrifft (Wunsch des Besitzers:
// Ski und Snowboard getrennt). Die Physik (Tempo, Sprünge, Drehungen, Punkte)
// ist bewusst dieselbe wie bei Ski und bleibt in player.js – so bleibt es fair.
//
//   Modell (buildBoard), Platz unter den Füssen (placeBoard), Umschalten im
//   Outfit (applyGear), Haltung beim Fahren (boardPose, boardUpperBody).
// ==========================================================================

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Haltung beim Fahren */
export const BOARD_SPREAD = 0.2;    // breiter Stand (rad je Bein, Füsse ~0.55 m auseinander)
export const BOARD_CROUCH = 0.04;   // kaum tiefer in den Knien als Ski (locker, wie switch)
export const BOARD_LEAN = 0.5;      // Kurvenlage geht direkt auf die Kante → halb so stark wie Ski

// --------------------------------------------------------------------------
// Snowboard: abgerundetes Brett, Nose und Tail hochgebogen, zwei Bindungen
// mit Highback. Länge entlang z (wie die Ski), Mitte = Mitte zwischen den Füssen.
// --------------------------------------------------------------------------
const BOARD_LEN = 1.52;
const BOARD_W = 0.29;
const BOARD_BIND = 0.27;   // Bindungen ± so weit von der Mitte

function boardGeometry() {
  // eigenes Netz: Oberseite, Unterseite und Kante in einem Stück (Gruppe 0 = Deck, 1 = Belag/Kante)
  const L = BOARD_LEN / 2;
  const W = BOARD_W / 2;
  const T = 0.016;           // Dicke
  const R = W * 0.92;        // Rundung der Enden
  const NZ = 72;
  const NX = 10;
  const width = (z) => {
    const az = Math.abs(z);
    const side = W * (1 - 0.055 * Math.cos((z / (L - R)) * Math.PI / 2));   // Taillierung
    if (az <= L - R) return side;
    const k = (az - (L - R)) / R;
    return side * Math.sqrt(Math.max(0, 1 - k * k * k * k * 0.96));        // runde Spitze
  };
  const lift = (z) => {
    const t = Math.max(0, Math.abs(z) - (L - 0.24)) / 0.24;
    return t * t * 0.085;     // Nose/Tail sanft hoch
  };
  const pos = [];
  const idxTop = [];
  const idxBot = [];
  const idxSide = [];
  const ring = [];
  // Ober- und Unterseite als Gitter
  for (const top of [1, 0]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NZ; i++) {
      const z = -L + (2 * L * i) / NZ;
      const w = Math.max(0.004, width(z));
      for (let j = 0; j <= NX; j++) {
        const x = -w + (2 * w * j) / NX;
        pos.push(x, lift(z) + (top ? T : 0), z);
      }
    }
    const list = top ? idxTop : idxBot;
    for (let i = 0; i < NZ; i++) {
      for (let j = 0; j < NX; j++) {
        const a = base + i * (NX + 1) + j;
        const b = a + NX + 1;
        if (top) list.push(a, b, a + 1, b, b + 1, a + 1);
        else list.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    ring.push(base);
  }
  // Kante: linke und rechte Seite verbinden Ober- mit Unterseite
  const [tb, bb] = ring;
  for (let i = 0; i < NZ; i++) {
    for (const j of [0, NX]) {
      const t0 = tb + i * (NX + 1) + j;
      const t1 = t0 + NX + 1;
      const b0 = bb + i * (NX + 1) + j;
      const b1 = b0 + NX + 1;
      if (j === 0) idxSide.push(t0, b0, t1, t1, b0, b1);
      else idxSide.push(t0, t1, b0, t1, b1, b0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex([...idxTop, ...idxBot, ...idxSide]);
  geo.addGroup(0, idxTop.length, 0);
  geo.addGroup(idxTop.length, idxBot.length + idxSide.length, 1);
  geo.computeVertexNormals();
  return geo;
}

// --------------------------------------------------------------------------
// Skateboard (Umbau zum Skate-Spiel, Wunsch des Besitzers): Platzhalter bis das
// 3D-Modell des Besitzers kommt. Länge entlang z (Nose bei −z), Ursprung = Boden
// unter den Rädern, Deck-Oberseite auf DECK_TOP.
// --------------------------------------------------------------------------
export const SKATE = true;            // ganzes Spiel = Skateboard
const SK_LEN = 0.80, SK_W = 0.105, SK_T = 0.012;
const WHEEL_R = 0.027, WHEEL_W = 0.032, TRUCK_Z = 0.215, AXLE_W = 0.112;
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
const SK_MODEL_LEN = 0.82;   // m (Modell ist 0.95 m – echte Bretter ~0.80–0.83)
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
  const k = SK_MODEL_LEN / (bb.max.z - bb.min.z);
  geo.scale(k, k, k);
  geo.computeBoundingBox();
  bb = geo.boundingBox;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  // Deck-Oberseite in der Mitte (dort stehen die Füsse)
  const pos = geo.attributes.position;
  let top = 0;
  const wheelMin = [Infinity, Infinity];
  const wheelMax = [-Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i), y = pos.getY(i);
    if (Math.abs(z) < 0.06) top = Math.max(top, y);
    if (Math.abs(z) < 0.1 || y > 0.014) continue;
    const half = z < 0 ? 0 : 1;
    wheelMin[half] = Math.min(wheelMin[half], z);
    wheelMax[half] = Math.max(wheelMax[half], z);
  }
  const axleZ = wheelMin.map((min, i) => Number.isFinite(min) ? (min + wheelMax[i]) / 2 : (i ? TRUCK_Z : -TRUCK_Z));
  const mat = mesh.material;
  if (mat) { mat.roughness = 0.75; mat.metalness = 0; }
  skateModel = { geo, mat, deckTop: top, axleZ };
}

function buildSkateboard() {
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
    g.userData.binds = new THREE.Group();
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
  g.userData.binds = new THREE.Group();   // keine Bindungen
  return g;
}

export function skateContactZ(board, end) {
  return board?.userData.axleZ?.[end > 0 ? 0 : 1] ?? -end * TRUCK_Z;
}

export function buildBoard(M) {
  if (SKATE) return buildSkateboard();
  const g = new THREE.Group();
  g.name = 'snowboard';
  // eigenes Material (das Ski-Material ist ein Biege-Shader nur für Ski), Farbe = Ski-Farbe
  const top = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.38, metalness: 0.04 });
  const base = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.55, metalness: 0.15 });
  g.userData.top = top;
  const deck = new THREE.Mesh(boardGeometry(), [top, base]);
  deck.castShadow = true;
  g.add(deck);
  // Bindungen: gerundete Platte, gebogenes Highback an der Ferse, zwei gebogene Riemen
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c21, roughness: 0.5 });
  const strapM = new THREE.MeshStandardMaterial({ color: 0x2a2c33, roughness: 0.6 });
  const binds = new THREE.Group();   // bei Goofy gespiegelt (Ferse auf der anderen Seite)
  g.userData.binds = binds;
  g.add(binds);
  const plateGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.016, 28);
  plateGeo.scale(1.25, 1, 1);
  const hbGeo = new THREE.CylinderGeometry(0.085, 0.075, 0.17, 24, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  const strapGeo = new THREE.TorusGeometry(0.07, 0.012, 8, 20, Math.PI);
  for (const z of [-BOARD_BIND, BOARD_BIND]) {
    const plate = new THREE.Mesh(plateGeo, dark);
    plate.position.set(0, 0.026, z);
    binds.add(plate);
    const hb = new THREE.Mesh(hbGeo, dark);
    hb.material = dark;
    hb.position.set(-0.035, 0.115, z);
    hb.rotation.y = -Math.PI / 2;   // Rundung um die Ferse (Ferse bei -x)
    hb.material.side = THREE.DoubleSide;
    binds.add(hb);
    for (const [x, y] of [[0.055, 0.075], [-0.005, 0.1]]) {
      const st = new THREE.Mesh(strapGeo, strapM);
      st.position.set(x, y, z);
      st.rotation.y = Math.PI / 2;   // Bogen quer über den Schuh
      binds.add(st);
    }
  }
  return g;
}


// --------------------------------------------------------------------------
// Board unter die Füsse (jedes Bild, aus syncRig in player.js)
// --------------------------------------------------------------------------
const _bA = new THREE.Vector3();
const _bB = new THREE.Vector3();
const _bD = new THREE.Vector3();
const _bZ = new THREE.Vector3(0, 0, 1);
const _bE = new THREE.Euler();
/** Snowboard jedes Bild unter die Füsse: Mitte zwischen den Knöcheln, Länge entlang Fuss → Fuss */
export function placeBoard(rig, ANKLE_H, PIVOT_Y) {
  const b = rig.board;
  if (!b || !b.visible) return;
  if (rig.boardHeld) {
    // Startseite/Locker: Board steht aufrecht neben dem Fahrer, rechte Hand oben am Board
    rig.arms.R.hand.getWorldPosition(_bA);
    rig.pivot.worldToLocal(_bA);
    b.quaternion.setFromEuler(_bE.set(-Math.PI / 2, 0.35, 0, 'YXZ'));
    b.position.set(_bA.x + 0.1, (SKATE ? SK_LEN : BOARD_LEN) / 2 + 0.01 - PIVOT_Y, _bA.z + 0.04);
    b.updateMatrixWorld(true);
    return;
  }
  rig.legs.L.ankle.getWorldPosition(_bA);
  rig.legs.R.ankle.getWorldPosition(_bB);
  rig.pivot.worldToLocal(_bA);
  rig.pivot.worldToLocal(_bB);
  if (SKATE) {
    // Das Skateboard folgt dem Fahrrahmen. Die Füsse bewegen sich relativ zum Deck.
    const y = rig.pushBoardY != null ? rig.body.position.y + rig.pushBoardY
      : Math.min(_bA.y, _bB.y) - ANKLE_H - (b.userData.deckTop ?? DECK_TOP);
    b.position.set((rig.goofy ? -1 : 1) * 0.0725, y, (_bA.z + _bB.z) * 0.5 * (1 - (rig.skatePushBlend || 0)));
    b.quaternion.setFromAxisAngle(_fAxisY, rig.deckReversed ? Math.PI : 0);
    applyBoardFlip(b, rig.flipState);
    b.updateMatrixWorld(true);
    return;
  }
  _bD.subVectors(_bB, _bA);
  _bD.y = 0;   // in Längsrichtung immer flach (sonst hebt sich Nose/Tail)
  if (_bD.lengthSq() < 1e-6) return;
  _bD.normalize();
  // vorderer Fuss Richtung Nose (-z): Board zeigt immer von hinten nach vorne
  if (_bD.z > 0) _bD.negate();
  b.quaternion.setFromUnitVectors(_bZ, _bD.negate());
  b.position.addVectors(_bA, _bB).multiplyScalar(0.5);
  b.position.y = Math.min(_bA.y, _bB.y) - ANKLE_H - (b.userData.deckTop ?? 0.035);   // Sohle auf dem Deck
  // Schuh mittig aufs Board: Board ein Stück zur Zehenseite (Regular schaut nach +x)
  b.position.x += (rig.goofy ? -1 : 1) * 0.0725;
  applyBoardFlip(b, rig.flipState);   // Skate: Flip-Trick in der Luft
  b.updateMatrixWorld(true);
}


// --------------------------------------------------------------------------
// Outfit: Ski oder Snowboard, Regular oder Goofy
// --------------------------------------------------------------------------

/** Gear aus dem Outfit übernehmen; gibt zurück, ob Snowboard aktiv ist */
export function applyGear(rig, o) {
  const isBoard = SKATE || !!(o.gear && o.gear.id === 'board');   // Skate-Spiel: immer Board
  rig.isBoard = isBoard;
  rig.goofy = !!(o.stance && o.stance.id === 'goofy');
  if (rig.board) {
    rig.board.visible = isBoard;
    if (rig.board.userData.top) rig.board.userData.top.color.setHex(o.skis.color);
    // Ferse: Regular schaut nach +x (Ferse −x), Goofy umgekehrt
    if (rig.board.userData.binds) rig.board.userData.binds.scale.x = rig.goofy ? -1 : 1;
  }
  for (const k of ['L', 'R']) if (rig.legs[k].ski) rig.legs[k].ski.visible = !isBoard;
  if (!isBoard && rig._boardDrop) { rig.body.position.y -= rig._boardDrop; rig._boardDrop = 0; }
  // Regular = linker Fuss vorne (Körper schaut nach rechts von der Fahrtrichtung);
  // hält man das Board nur (Startseite), schaut der Fahrer normal zur Kamera
  rig.body.rotation.y = isBoard && !rig.boardHeld ? (rig.goofy ? 1 : -1) * Math.PI / 2 : 0;
  return isBoard;
}

// --------------------------------------------------------------------------
// Haltung beim Fahren
// --------------------------------------------------------------------------

// Ski-Bewegungen der einzelnen Beine (kurzes/langes Bein, Schere, Ski aufkanten …)
// heben auf dem Board sonst Nose oder Tail an – beide Füsse bleiben gleich
const BOARD_NEUTRAL = { legDiff: 0, footL: 0, footR: 0, skiPL: 0, skiPR: 0, skiRL: 0, skiRR: 0, skiYL: 0, skiYR: 0, skiSplay: 0, cross: 0, skiPitch: 0, edge: 0 };

/** Pose für das Board anpassen (vor dem Anwenden in applyPose) */
export function boardPose(rig, p) {
  rig._boardTuck = p.tuckLegs || 0;
  const q = { ...p, ...BOARD_NEUTRAL };
  // Arme locker wie ein Snowboarder; beim Grab (legDirect) setzt die IK den Arm –
  // stufenlos überblenden, sonst springt der Arm nach einem Grab plötzlich um
  return boardArms(q, 1 - Math.min(1, Math.max(0, p.legDirect || 0)));
}

/** Schultern leicht offen, Kopf schaut über die vordere Schulter in Fahrtrichtung */
export function boardUpperBody(rig) {
  const s = rig.goofy ? -1 : 1;
  const riding = 1 - (rig.skatePushBlend || 0);
  rig.torso.rotation.y += s * 0.32 * riding;
  rig.head.rotation.y = s * 0.95 * riding;
}

// --------------------------------------------------------------------------
// Trick-Namen fürs Board (Punkte sind genau gleich wie bei Ski – nur der Name)
// --------------------------------------------------------------------------

/** Grab-Namen: gleiche Taste, gleiche Punkte, Snowboard-Name */
const BOARD_GRIP_NAMES = { mute: 'Indy', safety: 'Melon', japan: 'Method', tail: 'Tail', cross: 'Stalefish' };
export const BOARD_GRAB_NAMES = SKATE
  ? {
      mute: 'Kickflip', japan: 'Heelflip', safety: 'Pop Shove-it', tail: '360 Flip', cross: 'Varial Flip',
      ...Object.fromEntries(Object.entries(BOARD_GRIP_NAMES).map(([slot, name]) => ['grab-' + slot, name])),
    }
  : BOARD_GRIP_NAMES;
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
  const turn = Math.min(p / 0.88, 1);
  const e = turn * turn * (3 - 2 * turn);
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
// Grabs fürs Board: gleiche Tasten und Punkte wie bei Ski, aber die Hand greift
// an die Board-Kante. Beide Knie gehen hoch, das Board bleibt unter dem Körper.
// front = vordere Hand (Regular: links), sonst hintere Hand.
// at: Greifpunkt auf dem Board – x: +1 Zehenkante / −1 Fersenkante / 0 Mitte,
//     z: entlang dem Board (− Richtung Nose, + Richtung Tail), in Metern.
// Beinwinkel in Grad wie bei den Ski-Grabs (player.js GRABS).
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
 * Grab-Definition fürs Board im Format der Ski-Grabs (player.js), damit Pose
 * und Hand-IK gleich laufen: hand/ski = Arm und Bein auf der Greifseite.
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
  const frontHeelGrab = SKATE && B.front && B.at.x < 0;
  const leg = SKATE
    ? { hip: frontHeelGrab ? 134 : 112, knee: 150, abd: B.legs.abd, rot: B.legs.rot }
    : { hip: B.legs.hip, knee: B.legs.knee, abd: B.legs.abd, rot: B.legs.rot };
  const free = B.free.map((f) => (hand === 'R'
    ? { lsx: f.sx, lsz: -Math.abs(f.sz), lel: f.el }
    : { rsx: f.sx, rsz: Math.abs(f.sz), rel: f.el }));
  const definition = {
    board: B.at, hand, ski: hand, grip: { x: 0, z: 0 }, compact: 0.2,
    body: { ...B.body,
      lean: SKATE ? B.body.lean + 0.24 : B.body.lean,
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
  return out.set(at.x * toe * (SKATE ? 0.10 : 0.125) * (rig.deckReversed ? -1 : 1), top, at.z * (SKATE ? 0.55 : 1) * (rig.deckReversed ? -1 : 1))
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
  const s = Math.sin(t * Math.PI * 2);
  const c = Math.cos(t * Math.PI * 2);
  target.crouch = 0.42 + s * 0.14;
  target.lean = 0.28 + Math.max(0, s) * 0.18;
  // Arme schwingen nur leicht (beim Wechsel Anschieben ↔ Fahren an der Tempo-Grenze
  // springt der Arm sonst sichtbar hin und her)
  target.lsx = 0.12 + c * 0.1; target.lsz = -0.5; target.lel = 0.36;
  target.rsx = 0.12 - c * 0.1; target.rsz = 0.5; target.rel = 0.36;
  target.poleOff = 0;
}

const pushGoal = new THREE.Vector3();
const pushRest = new THREE.Vector3();
const pushReach = new THREE.Vector3();
const pushKnee = new THREE.Quaternion();
const pushAdjust = new THREE.Quaternion();
const pushHinge = new THREE.Vector3(1, 0, 0);

function placePushFoot(leg, board, x, y, z, weight) {
  leg.ankle.getWorldPosition(pushRest);
  pushGoal.set(x, y, z).applyMatrix4(board.matrixWorld).lerp(pushRest, 1 - weight);
  leg.hip.parent.worldToLocal(pushGoal).sub(leg.hip.position);
  const thigh = -leg.knee.position.y;
  const shin = -leg.ankle.position.y;
  const distance = THREE.MathUtils.clamp(pushGoal.length(), 0.2, thigh + shin - 0.006);
  const angle = Math.acos(THREE.MathUtils.clamp((distance ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin), -1, 1));
  leg.knee.rotation.x = -angle;
  pushKnee.setFromAxisAngle(pushHinge, -angle);
  pushReach.copy(leg.ankle.position).applyQuaternion(pushKnee).add(leg.knee.position)
    .applyQuaternion(leg.hip.quaternion).normalize();
  pushAdjust.setFromUnitVectors(pushReach, pushGoal.normalize());
  leg.hip.quaternion.premultiply(pushAdjust);
  pushAdjust.copy(leg.hip.quaternion).multiply(leg.knee.quaternion).invert();
  leg.ankle.quaternion.slerp(pushAdjust, weight);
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
  const reachOut = smooth(t, 0.06, 0.28);
  const returnToDeck = smooth(t, 0.73, 1);
  const outside = reachOut * (1 - returnToDeck);
  const stroke = THREE.MathUtils.lerp(-0.15, 0.47, smooth(t, 0.28, 0.73));
  const lift = Math.sin(Math.PI * returnToDeck) * 0.13;
  const reach = Math.max(outside, braking);
  const footZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.17, stroke, outside), 0.27, braking);
  placePushFoot(rig.legs[side > 0 ? 'L' : 'R'], board, 0, deckTop + ankleHeight, direction * -0.17, blend);
  placePushFoot(rig.legs[rig.skatePush], board, side * direction * 0.25 * reach,
    ankleHeight + (1 - reach) * deckTop + lift, direction * footZ, blend);
}

/** Kopf in Fahrtrichtung: normal zur Nose, switch zum Tail (Kopfdrehung in rad) */
export function boardLook(rig, isSwitch) {
  return (rig.goofy ? -1 : 1) * (isSwitch ? -1 : 1) * 0.95;
}

/**
 * Am Boden: Körper so weit senken/heben, dass das Board auf dem Schnee liegt
 * (der breite Stand hebt die Füsse an – sonst schwebt das Board). gap = Abstand
 * Board-Unterseite ↔ Schnee in Metern (aus player.js). In der Luft geht der
 * Versatz weich zurück. Gibt true zurück, wenn sich etwas geändert hat.
 */
export function settleBoard(rig, gap, onGround, dt) {
  const drop = rig._boardDrop || 0;
  // weich (bei der Landung sprang das Board sonst ~10 cm in einem Bild); steckt
  // das Board im Schnee, schneller hoch
  let next = onGround ? drop - gap * (1 - Math.exp(-dt * (gap < -0.005 ? 40 : 11))) : drop * Math.exp(-dt * 8);
  next = Math.max(-0.35, Math.min(0.22, next));   // Skateboard: Fahrer steht ~11 cm über dem Boden
  if (Math.abs(next - drop) < 1e-4) return false;
  rig._boardDrop = next;
  rig.body.position.y += next - drop;
  return true;
}
