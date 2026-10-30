// ==========================================================================
// player.js – Fahrer-Figur und Arcade-Physik
//
// Physik-Idee (Arcade, nicht Simulation):
// - Am Boden hat die Geschwindigkeit einen Vorwärts- und einen Seitenanteil.
//   Die Ski "greifen": der Seitenanteil wird stark gedämpft, dadurch folgt
//   die Fahrt der Ski-Richtung (Carven). Schwerkraft wirkt entlang des Hangs.
// - Boden = Geländefunktion + Raycast gegen Features (Kicker, Box).
// - Fällt der Boden schneller weg als man fährt (Kante), ist man in der Luft.
// - In der Luft: Spin (A/D), Flip (W/S), Grabs. Landung muss ungefähr in
//   Fahrtrichtung oder genau rückwärts (Switch) passieren, sonst Sturz.
// - Rails/Boxen: Shift halten in der Nähe → einrasten, dann auf der Linie
//   gleiten. Balance mit A/D halten, sonst rutscht man ab.
// ==========================================================================

import * as THREE from 'three';
import { COLORS, LINE } from './park.js';

// --------------------------------------------------------------------------
// Feintuning – alle Werte an einer Stelle
// --------------------------------------------------------------------------

export const TUNING = {
  gravity: 14,          // mehr als real: Sprünge fühlen sich knackiger an
  pushAccel: 5,         // Anschieben mit den Stöcken (Durchschnitt, m/s²)
  pushMaxSpeed: 9,      // bis ~32 km/h Stockschübe, darüber Hocke
  poleRate: 1.5,        // Stockschübe pro Sekunde
  drag: 0.011,          // Luftwiderstand normal (k * v²) → ~55 km/h im Hang
  tuckDrag: 0.0068,     // in der Hocke → ~70 km/h
  friction: 0.3,        // Schneereibung (m/s²)
  brake: 12,            // Bremsen (m/s²)
  turnRate: 2.6,        // rad/s bei Stillstand, nimmt mit Tempo ab
  turnFalloff: 0.032,
  grip: 9,              // wie stark die Ski seitliches Rutschen verhindern
  carveLoss: 0.06,      // Tempoverlust beim Carven
  popBase: 1.8,         // Sprungkraft ohne Aufladen (m/s)
  popCharge: 2.4,       // zusätzlich bei voll geladen
  chargeTime: 0.5,      // Sekunden bis voll geladen
  coyote: 0.16,         // Pop zählt noch so lange nach Verlassen der Kante
  spinMax: 5.0,         // rad/s (~290°/s): 360 braucht ~1.5 s Airtime
  spinAccel: 20,
  flipMax: 4.8,
  flipAccel: 20,
  snapSpring: 5,        // wie stark Spins/Flips beim Loslassen einrasten
  airDrag: 0.0012,
  landYaw: THREE.MathUtils.degToRad(55),   // Toleranz Landung (vorwärts/rückwärts)
  landPitch: THREE.MathUtils.degToRad(50),
  hardImpact: 21,       // Aufprall-Tempo (m/s senkrecht) ab dem man stürzt
  maxX: 17.3,           // Pistenrand (Netze)
  crashTime: 2.1,       // so lange liegt man, bevor neu gestartet wird
  // Rails & Boxen
  railFriction: 0.7,    // m/s² Bremswirkung auf der Rail
  boxFriction: 1.4,
  railWobble: 4.2,      // Instabilität der Balance (Rail schwerer als Box)
  boxWobble: 2.6,
  railKick: 1.3,        // Anfangsschubs beim Einrasten
  boxKick: 0.8,
  balanceForce: 5.5,    // wie stark A/D gegensteuern
  railHop: 1.6,         // kleiner Hüpfer beim Verlassen (m/s nach oben)
};

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const TAU = Math.PI * 2;

/** Winkel auf -PI..PI */
export const wrapAngle = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/**
 * Nächste "saubere" Stellung in Drehrichtung (Vielfaches von step).
 * back: Anteil von step, um den man knapp Überdrehtes zurückdreht statt weiter.
 */
function snapGoal(angle, vel, step, back) {
  const k = angle / step;
  if (vel > 0.5) return Math.ceil(k - back) * step;
  if (vel < -0.5) return Math.floor(k + back) * step;
  return Math.round(k) * step;
}

// Respawn-Punkte: Start und kurz vor jedem Feature.
// "reached" = ab hier gilt das Feature als angefahren.
const CHECKPOINTS = [
  { d: LINE.start, reached: -Infinity },
  ...LINE.features.map((f) => {
    const start = f.type === 'kicker' ? f.lip - f.length : f.start;
    return { d: start - 32, reached: start - 2 };
  }),
];

// ==========================================================================
// Figur – Low-Poly aus Grundformen
// ==========================================================================

const L_THIGH = 0.44;
const L_SHIN = 0.44;
const ANKLE_H = 0.1;
const PIVOT_Y = 0.9; // Drehpunkt für Spins/Flips (ungefähr Hüfte)

function buildRider() {
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
  const M = {
    jacket: mat(COLORS.signal),
    pants: mat(COLORS.ink),
    ink: mat(COLORS.ink),
    ski: mat(COLORS.ice),
    helmet: mat(COLORS.snow),
    goggle: mat(COLORS.ice, { roughness: 0.2, metalness: 0.4 }),
    pole: mat(0x2a2a2a, { roughness: 0.4, metalness: 0.5 }),
  };

  const box = (w, h, d, m, y = 0, z = 0, x = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  };
  const joint = (x, y, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    return g;
  };

  const root = new THREE.Group();
  const pivot = joint(0, PIVOT_Y);
  const body = joint(0, -PIVOT_Y);
  root.add(pivot);
  pivot.add(body);

  // Hüfte – alles hängt daran
  const hips = joint(0, 0.98);
  body.add(hips);
  hips.add(box(0.36, 0.2, 0.24, M.pants, 0.02));

  // Oberkörper (eigenes Gelenk für Vorlage)
  const torso = joint(0, 0.08);
  hips.add(torso);
  torso.add(box(0.46, 0.58, 0.3, M.jacket, 0.3));       // Jacke, etwas weit geschnitten
  torso.add(box(0.48, 0.12, 0.32, M.jacket, 0.02));     // Saum
  torso.add(box(0.2, 0.08, 0.2, M.ink, 0.62));          // Kragen
  const head = joint(0, 0.8);
  torso.add(head);
  const helmet = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), M.helmet);
  helmet.castShadow = true;
  head.add(helmet);
  head.add(box(0.26, 0.08, 0.08, M.goggle, -0.01, -0.12));
  head.add(box(0.27, 0.035, 0.2, M.ink, -0.01, -0.03)); // Brillenband

  // Arme mit Stöcken
  const arms = {};
  for (const side of [-1, 1]) {
    const shoulder = joint(side * 0.29, 0.52);
    torso.add(shoulder);
    shoulder.add(box(0.13, 0.3, 0.14, M.jacket, -0.15));
    const elbow = joint(0, -0.3);
    shoulder.add(elbow);
    elbow.add(box(0.12, 0.28, 0.12, M.jacket, -0.14));
    const hand = joint(0, -0.3);
    elbow.add(hand);
    hand.add(box(0.11, 0.11, 0.13, M.ink));
    const pole = joint(0, 0);
    hand.add(pole);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 5), M.pole);
    shaft.position.y = -0.5;
    shaft.castShadow = true;
    pole.add(shaft);
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 6), M.ink);
    basket.position.y = -0.98;
    pole.add(basket);
    arms[side < 0 ? 'L' : 'R'] = { shoulder, elbow, pole };
  }

  // Beine mit Ski
  const legs = {};
  for (const side of [-1, 1]) {
    const hip = joint(side * 0.11, 0);
    hips.add(hip);
    hip.add(box(0.17, L_THIGH, 0.19, M.pants, -L_THIGH / 2));
    const knee = joint(0, -L_THIGH);
    hip.add(knee);
    knee.add(box(0.16, L_SHIN, 0.17, M.pants, -L_SHIN / 2));
    const ankle = joint(0, -L_SHIN);
    knee.add(ankle);
    ankle.add(box(0.15, 0.14, 0.3, M.ink, -0.03, -0.03));  // Schuh
    // Ski: Mitte + aufgebogene Twin-Tips
    const ski = joint(0, -ANKLE_H + 0.015);
    ankle.add(ski);
    ski.add(box(0.1, 0.025, 1.45, M.ski));
    for (const end of [-1, 1]) {
      const tip = box(0.1, 0.025, 0.24, M.ski);
      tip.position.set(0, 0.04, end * 0.83);
      tip.rotation.x = end * -0.38;
      ski.add(tip);
    }
    legs[side < 0 ? 'L' : 'R'] = { hip, knee, ankle, ski };
  }

  return { root, pivot, body, hips, torso, head, arms, legs };
}

// Posen: Gelenkwinkel, zwischen denen weich geblendet wird
const POSE_KEYS = ['crouch', 'tuckLegs', 'lean', 'twist', 'lsx', 'lsz', 'lel', 'rsx', 'rsz', 'rel', 'legBack', 'skiSplay', 'poleOff'];

function basePose() {
  return { crouch: 0.25, tuckLegs: 0, lean: 0.2, twist: 0, lsx: 0.35, lsz: -0.25, lel: 0.5, rsx: 0.35, rsz: 0.25, rel: 0.5, legBack: 0, skiSplay: 0, poleOff: 0 };
}

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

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

// Grab-Posen (in der Luft). Rechts = +x. Schulter x>0 = Hand nach vorne.
const GRAB_POSES = {
  // Mute: vordere Hand greift den gegenüberliegenden Ski vorne
  mute:   { tuckLegs: 0.95, lean: 0.55, twist: 0.25, rsx: 1.15, rsz: -0.55, rel: 0.25, lsx: 0.2, lsz: -0.7, lel: 0.3 },
  // Safety: Hand greift den eigenen Ski unter dem Schuh
  safety: { tuckLegs: 1.05, lean: 0.5, twist: 0, rsx: 0.75, rsz: 0.12, rel: 0.1, lsx: 0.3, lsz: -0.75, lel: 0.4 },
  // Japan: Ski nach hinten gezogen, Hand vorne
  japan:  { tuckLegs: 0.8, lean: 0.6, twist: -0.3, lsx: 1.25, lsz: 0.5, lel: 0.2, rsx: -0.2, rsz: 0.8, rel: 0.4, legBack: 0.6 },
  // Tail: Hand nach hinten zum Skiende
  tail:   { tuckLegs: 0.7, lean: 0.1, twist: 0.45, rsx: -0.75, rsz: 0.2, rel: 0.05, lsx: 0.5, lsz: -0.8, lel: 0.3, legBack: -0.25 },
};

function applyPose(rig, p) {
  // Beine: Oberschenkel vor, Unterschenkel zurück, Ski bleiben parallel
  const legAngle = 0.15 + p.crouch * 0.95 + p.tuckLegs * 0.7;
  const bend = Math.min(legAngle, 1.35);
  for (const [key, side] of [['L', -1], ['R', 1]]) {
    const leg = rig.legs[key];
    leg.hip.rotation.x = bend + p.tuckLegs * 0.45 - p.legBack;
    leg.knee.rotation.x = -bend * 2 - p.tuckLegs * 0.25;
    leg.ankle.rotation.x = bend - p.tuckLegs * 0.2 + p.legBack;
    leg.hip.rotation.z = side * -0.03;
    leg.ski.rotation.y = side * p.skiSplay;
  }
  // Hüfthöhe: am Boden sinkt sie mit der Hocke, in der Luft ziehen sich die Beine hoch
  const groundBend = 0.15 + p.crouch * 0.95;
  rig.hips.position.y = (L_THIGH + L_SHIN) * Math.cos(Math.min(groundBend, 1.35)) + ANKLE_H + 0.02;

  rig.torso.rotation.x = -p.lean;
  rig.torso.rotation.y = p.twist;
  rig.head.rotation.x = p.lean * 0.6;

  rig.arms.L.shoulder.rotation.set(p.lsx, 0, p.lsz);
  rig.arms.L.elbow.rotation.x = p.lel;
  rig.arms.R.shoulder.rotation.set(p.rsx, 0, p.rsz);
  rig.arms.R.elbow.rotation.x = p.rel;
  // Stöcke zeigen nach hinten-unten
  rig.arms.L.pole.rotation.x = -0.6 - p.lsx * 0.5 + p.poleOff;
  rig.arms.R.pole.rotation.x = -0.6 - p.rsx * 0.5 + p.poleOff;
}

// ==========================================================================
// Player
// ==========================================================================

export class Player {
  constructor(scene, park) {
    this.park = park;
    this.rig = buildRider();
    scene.add(this.rig.root);

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.normal = UP.clone();
    this.heading = 0;        // Fahrtrichtung (Yaw), 0 = bergab (-Z)
    this.switch = false;     // rückwärts fahren
    this.state = 'ground';   // 'ground' | 'air' | 'rail' | 'crash'
    this.events = [];        // für Spiel/HUD: takeoff, land, crash, railOn, railOff, respawn, finish

    this._ray = new THREE.Raycaster();
    this._n = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._smoothUp = UP.clone();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._pose = basePose();

    this.reset(LINE.start);
  }

  get d() { return -this.pos.z; }
  get speed() { return this.vel.length(); }

  setVisible(v) { this.rig.root.visible = v; }

  // ------------------------------------------------------------------------
  // Start / Respawn
  // ------------------------------------------------------------------------

  reset(d, speed = 0) {
    this.pos.set(0, 0, -d);
    this.pos.y = this.groundAt(0, -d, 50, this.normal);
    this.heading = 0;
    this.switch = false;
    this.state = 'ground';
    this.vel.set(0, 0, -speed);
    this.charge = 0;
    this.jumpHeld = false;
    this.sinceGround = 0;
    this.popped = false;
    this.airTime = 0;
    this.spin = 0;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this.grab = null;
    this.grabTime = 0;
    this.lean = 0;
    this.visYaw = 0;
    this.visPitch = 0;
    this.landSquash = 0;
    this.braking = 0;
    this.poling = false;
    this.poleT = 0;
    this.crashT = 0;
    this.finished = false;
    this.maxD = d;
    this._smoothUp.copy(this.normal);
    this._crashSpin = new THREE.Vector3();
    this._crashRot = new THREE.Quaternion();
    this._crashLie = new THREE.Quaternion();
    this._crashOver = false;
    this._crashSeed = 0;
    this.rail = null;        // aktuelle Gleitlinie
    this.railS = 0;          // Position entlang der Linie (m)
    this.railSpeed = 0;
    this.railTime = 0;
    this.railOrient = 0;     // 0 = 50-50 (Ski längs), ±PI/2 = Boardslide (quer)
    this.balance = 0;        // -1 (links runter) .. 1 (rechts runter)
    this.balanceVel = 0;
    this.railMaxBal = 0;
    this._railCooldown = 0;
    this.airGrabs = {};
  }

  /** Respawn am letzten passierten Checkpoint */
  respawn(manual = false) {
    // Letztes Feature, das man erreicht hat – dort nochmal probieren
    const furthest = this.maxD;
    let cp = CHECKPOINTS[0];
    for (const c of CHECKPOINTS) if (c.reached <= furthest) cp = c;
    this.reset(cp.d, cp.d > LINE.start ? 11 : 0);
    this.maxD = furthest; // Fortschritt merken, damit der Punkt beim nächsten Sturz gleich bleibt
    this.events.push({ type: 'respawn', manual });
  }

  // ------------------------------------------------------------------------
  // Boden abfragen: Gelände + Features
  // ------------------------------------------------------------------------

  groundAt(x, z, fromY, outNormal) {
    const d = -z;
    const park = this.park;
    let h = park.heightAt(x, d);

    // Normale aus der Höhenfunktion (Differenzen)
    const e = 0.35;
    const hx = (park.heightAt(x + e, d) - park.heightAt(x - e, d)) / (2 * e);
    const hd = (park.heightAt(x, d + e) - park.heightAt(x, d - e)) / (2 * e);
    outNormal.set(-hx, 1, hd).normalize();

    // Features per Raycast von knapp über dem Fahrer nach unten
    const top = fromY + 1.2;
    if (top > h) {
      this._ray.set(this._tmp.set(x, top, z), DOWN);
      this._ray.far = top - h + 0.05;
      const hits = this._ray.intersectObjects(park.colliders, false);
      if (hits.length && hits[0].point.y > h && hits[0].face) {
        h = hits[0].point.y;
        outNormal.copy(hits[0].face.normal);
        if (outNormal.y < 0.2) outNormal.copy(UP); // senkrechte Wände nicht als Boden nehmen
      }
    }
    return h;
  }

  // ------------------------------------------------------------------------
  // Update pro Frame
  // ------------------------------------------------------------------------

  update(dt, c) {
    if (c.respawn && this.state !== 'crash') {
      this.respawn(true);
    }

    this._railCooldown = Math.max(0, this._railCooldown - dt);
    if (this.state === 'ground' || this.state === 'air') this._tryLockRail(c);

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
    this._updateVisual(dt, c);
  }

  _directions(n) {
    // Vorwärts = Heading, auf die Bodenebene projiziert
    const fwd = this._fwd.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    fwd.addScaledVector(n, -fwd.dot(n)).normalize();
    this._right.crossVectors(fwd, n).normalize();
    return fwd;
  }

  _updateGround(dt, c) {
    const T = TUNING;
    const n = this.normal;
    const speed = this.vel.length();

    // Lenken: langsamer = enger
    const turn = T.turnRate / (1 + speed * T.turnFalloff);
    this.heading -= c.steer * turn * dt;
    const fwd = this._directions(n);
    const right = this._right;

    // Schwerkraft entlang des Hangs
    this.vel.addScaledVector(UP, -T.gravity * dt);
    this.vel.addScaledVector(n, -this.vel.dot(n));

    let vf = this.vel.dot(fwd);
    let vl = this.vel.dot(right);

    // W bei wenig Tempo: mit den Stöcken anschieben (Schub nur beim Durchziehen).
    // Bei Tempo: Hocke mit weniger Luftwiderstand.
    const wantsGo = c.pitch > 0.3 && !c.jump;
    if (wantsGo && vf < T.pushMaxSpeed) this.poling = true;
    if (this.poling) {
      this.poleT += dt * T.poleRate;
      if (this.poleT >= 1) {
        this.poleT -= 1;
        // Nach einem ganzen Zyklus prüfen, ob es weitergeht
        if (!(wantsGo && vf < T.pushMaxSpeed)) {
          this.poling = false;
          this.poleT = 0;
        }
      }
      if (this.poleT > 0.4 && this.poleT < 0.75) vf += T.pushAccel * 2.6 * dt;
    }
    const tuck = wantsGo && !this.poling;
    const k = tuck ? T.tuckDrag : T.drag;
    vf -= (k * vf * vf + T.friction) * dt;

    // Bremsen (S): Ski quer, Tempo runter
    this.braking = damp(this.braking, c.pitch < -0.3 ? 1 : 0, 10, dt);
    if (c.pitch < -0.3) {
      vf = Math.max(0, vf - T.brake * -c.pitch * dt);
      vl *= Math.exp(-6 * dt);
    }

    vf *= 1 - Math.abs(c.steer) * T.carveLoss * dt;
    vf = Math.max(0, vf); // nicht rückwärts den Hang hinauf
    vl *= Math.exp(-T.grip * dt);
    this.vel.copy(fwd).multiplyScalar(vf).addScaledVector(right, vl);

    // Kurvenlage für die Animation
    this.lean = damp(this.lean, -c.steer * Math.min(1, speed / 9) * 0.5, 8, dt);

    // Absprung aufladen / Pop
    if (c.jump) this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    const released = this.jumpHeld && !c.jump;

    // Bewegen
    this.pos.addScaledVector(this.vel, dt);
    this._keepInBounds();

    // Bodenkontakt
    const h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    if (this.pos.y > h + 0.1) {
      // Kante: Boden fällt weg → Luft (Geschwindigkeit bleibt, inkl. Kicker-Winkel).
      // Wurde genau jetzt losgelassen, zählt der Pop noch.
      if (released) this._pop(this.normal);
      this._takeoff(this.popped && released);
      return;
    }
    this.pos.y = h;
    // Geschwindigkeit auf neue Bodenebene drehen, Tempo bleibt erhalten
    const sp = this.vel.length();
    this.vel.addScaledVector(this._n, -this.vel.dot(this._n));
    if (this.vel.lengthSq() > 1e-6) this.vel.setLength(sp);
    this.normal.copy(this._n);
    this.sinceGround = 0;

    if (released) {
      this._pop(this.normal);
      this._takeoff(true);
    }
  }

  _pop(n) {
    const T = TUNING;
    const strength = T.popBase + T.popCharge * this.charge;
    // Pop leicht nach oben ausrichten, damit es auf Kickern nicht nach vorne kippt
    this._tmp.copy(n).lerp(UP, 0.4).normalize();
    this.vel.addScaledVector(this._tmp, strength);
    this.popped = true;
    this.events.push({ type: 'pop', charge: this.charge });
    this.charge = 0;
  }

  _takeoff(popped) {
    this.state = 'air';
    this.poling = false;
    this.poleT = 0;
    this.popped = popped;
    this.sinceGround = 0;
    this.airTime = 0;
    this.spin = 0;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this._spinGoal = 0;
    this._flipGoal = 0;
    this.grab = null;
    this.grabTime = 0;
    this.airGrabs = {};      // Haltezeit je Grab in diesem Sprung (für den Style-Score)
    // Fahrtrichtung in der Luft = horizontale Geschwindigkeit
    if (Math.hypot(this.vel.x, this.vel.z) > 0.5) this.heading = Math.atan2(-this.vel.x, -this.vel.z);
    this.events.push({ type: 'takeoff', popped, d: this.d, switch: this.switch });
  }

  _updateAir(dt, c) {
    const T = TUNING;
    this.sinceGround += dt;
    this.airTime += dt;

    // Pop kurz nach der Kante zählt noch ("Coyote-Time")
    if (this.jumpHeld && !c.jump && !this.popped && this.sinceGround < T.coyote) {
      this._pop(this.normal);
    }
    if (c.jump && !this.popped && this.sinceGround < T.coyote) {
      this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    } else if (!c.jump) {
      this.charge = Math.max(0, this.charge - dt * 4);
    }

    // Ballistik
    this.vel.y -= T.gravity * dt;
    const sp = this.vel.length();
    this.vel.multiplyScalar(1 - T.airDrag * sp * dt);

    // Rotation: A/D = Spin, W/S = Flip.
    // Lässt man los, rastet die Drehung auf die nächste saubere Stellung ein
    // (Spin: Vielfache von 180°, Flip: aufrecht). Können = rechtzeitig loslassen.
    if (c.steer !== 0) {
      this.spinVel = approach(this.spinVel, -c.steer * T.spinMax, T.spinAccel * dt);
      this._spinGoal = null;
    } else {
      if (this._spinGoal === null) this._spinGoal = snapGoal(this.spin, this.spinVel, Math.PI, 0.3);
      const want = THREE.MathUtils.clamp((this._spinGoal - this.spin) * T.snapSpring, -T.spinMax, T.spinMax);
      this.spinVel = approach(this.spinVel, want, T.spinAccel * dt);
    }
    this.spin += this.spinVel * dt;

    if (c.pitch !== 0 && this.airTime > 0.06) {
      this.flipVel = approach(this.flipVel, c.pitch * T.flipMax, T.flipAccel * dt);
      this._flipGoal = null;
    } else {
      if (this._flipGoal === null) this._flipGoal = snapGoal(this.flip, this.flipVel, TAU, 0.2);
      const want = THREE.MathUtils.clamp((this._flipGoal - this.flip) * T.snapSpring, -T.flipMax, T.flipMax);
      this.flipVel = approach(this.flipVel, want, T.flipAccel * dt);
    }
    this.flip += this.flipVel * dt;

    // Grab halten
    if (c.grab && this.airTime > 0.05) {
      if (this.grab !== c.grab) this.grabTime = 0;
      this.grab = c.grab;
      this.grabTime += dt;
      this.airGrabs[c.grab] = (this.airGrabs[c.grab] || 0) + dt;
    } else {
      this.grab = null;
    }

    this.pos.addScaledVector(this.vel, dt);
    this._keepInBounds();

    const h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    if (this.pos.y <= h && this.vel.y <= 0.5) this._land(h, this._n);
  }

  _land(h, n) {
    const T = TUNING;
    this.pos.y = h;

    const travel = Math.atan2(-this.vel.x, -this.vel.z);
    const facing = this.heading + (this.switch ? Math.PI : 0) + this.spin;
    const yawDiff = wrapAngle(facing - travel);
    const pitch = wrapAngle(this.flip);
    const ad = Math.abs(yawDiff);
    const forwardOk = ad < T.landYaw;
    const switchOk = ad > Math.PI - T.landYaw;
    const pitchOk = Math.abs(pitch) < T.landPitch;
    const impact = -this.vel.dot(n);

    const spinDeg = Math.abs(THREE.MathUtils.radToDeg(this.spin));
    const flipDeg = THREE.MathUtils.radToDeg(this.flip);
    const info = {
      spin: Math.round(spinDeg / 180) * 180,
      spinDir: Math.sign(this.spin),
      flips: Math.round(flipDeg / 360),
      grab: this.grab,
      grabs: { ...this.airGrabs },
      airTime: this.airTime,
      wasSwitch: this.switch,
    };

    if (!(forwardOk || switchOk) || !pitchOk || impact > T.hardImpact) {
      this.normal.copy(n);
      this._crash(!(forwardOk || switchOk) ? 'drehung' : !pitchOk ? 'flip' : 'aufprall', info);
      return;
    }

    // Sauberkeit für später (Style-Score): Abweichung von der Ideal-Landung
    const offYaw = switchOk ? Math.PI - ad : ad;
    const sloppiness = Math.max(offYaw / T.landYaw, Math.abs(pitch) / T.landPitch);

    this.switch = switchOk;
    this.heading = travel;
    // Rest-Verdrehung sichtbar ausfedern statt hart zu springen
    this.visYaw = wrapAngle(yawDiff - (switchOk ? Math.PI : 0));
    this.visPitch = pitch;

    // Senkrechten Anteil schlucken, leicht Tempo verlieren je nach Aufprall
    this.vel.addScaledVector(n, -this.vel.dot(n));
    this.vel.multiplyScalar(1 - Math.min(0.25, impact * 0.012));
    this.normal.copy(n);
    this.state = 'ground';
    this.spin = 0;
    this.spinVel = 0;
    this.flip = 0;
    this.flipVel = 0;
    this.grab = null;
    this.landSquash = Math.min(1, 0.3 + impact * 0.08);
    this.events.push({ type: 'land', ...info, switch: this.switch, sloppiness, impact });
  }

  _crash(reason, info = {}) {
    this.state = 'crash';
    this.crashT = 0;
    this.grab = null;
    this.charge = 0;
    this._crashOver = false;
    this._crashSeed = Math.random() * 10;
    // Weiterrutschen in Fahrtrichtung, Überschlag vor allem nach vorne
    this.vel.y = Math.max(this.vel.y, -2);
    const sp = Math.min(1, this.speed / 14);
    this._crashSpin.set(-(4 + Math.random() * 5) * sp, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 6);
    this._crashRot.copy(this.rig.pivot.quaternion);

    // Endlage: auf dem Rücken, Füsse talwärts, am Hang ausgerichtet
    const travel = Math.atan2(-this.vel.x, -this.vel.z);
    this._crashLie.setFromUnitVectors(UP, this.normal);
    this._crashLie.multiply(this._q2.setFromAxisAngle(UP, travel + (Math.random() - 0.5) * 0.8));
    this._crashLie.multiply(this._q2.setFromAxisAngle(AXIS_X, Math.PI / 2));
    this.events.push({ type: 'crash', reason, ...info });
  }

  _updateCrash(dt) {
    this.crashT += dt;
    const h = this.groundAt(this.pos.x, this.pos.z, this.pos.y, this._n);
    // Rutschen: horizontal abbremsen, am Boden bleiben
    const horiz = this._tmp.set(this.vel.x, 0, this.vel.z);
    const sp = horiz.length();
    if (sp > 0) horiz.setLength(Math.max(0, sp - 9 * dt));
    this.vel.x = horiz.x;
    this.vel.z = horiz.z;
    this.vel.y -= TUNING.gravity * dt;
    this.pos.addScaledVector(this.vel, dt);
    if (this.pos.y < h) {
      this.pos.y = h;
      this.vel.y = Math.abs(this.vel.y) * 0.25; // kleiner Hüpfer
    }
    this._keepInBounds();
    this._crashSpin.multiplyScalar(Math.exp(-1.6 * dt));
    if (this.crashT > TUNING.crashTime && !this._crashOver) {
      // Spiel blendet ab und ruft dann respawn()
      this._crashOver = true;
      this.events.push({ type: 'crashOver' });
    }
  }

  // ------------------------------------------------------------------------
  // Rails & Boxen
  // ------------------------------------------------------------------------

  /** Prüft, ob man mit gehaltenem Shift auf eine Rail/Box einrasten kann */
  _tryLockRail(c) {
    if (!c.slide || this._railCooldown > 0) return false;
    for (const r of this.park.rails) {
      const ap = this._tmp.subVectors(this.pos, r.a);
      const s = ap.dot(r.dir);
      if (s < -0.6 || s > r.len - 0.6) continue;
      const px = r.a.x + r.dir.x * s;
      const py = r.a.y + r.dir.y * s;
      const pz = r.a.z + r.dir.z * s;
      const side = this.pos.x - px;
      if (Math.hypot(side, this.pos.z - pz) > r.catchRadius) continue;
      const dy = this.pos.y - py;
      if (dy < -0.7 || dy > 1.2) continue;
      // Muss ungefähr entlang der Linie fahren
      const along = this.vel.dot(r.dir);
      if (along < 3 || along < this.speed * 0.6) continue;

      // Ausrichtung: quer (Boardslide), wenn man aus der Luft ~90° verdreht ankommt
      let orient = 0;
      const facingOff = wrapAngle((this.switch ? Math.PI : 0) + this.spin);
      if (this.state === 'air' && Math.abs(Math.abs(facingOff) - Math.PI / 2) < 0.9) { // ab ~40° quer
        orient = Math.sign(facingOff) * Math.PI / 2;
      }
      // Rückwärts angekommen → Switch auf der Rail
      if (this.state === 'air' && orient === 0) this.switch = Math.abs(facingOff) > Math.PI / 2;

      this.state = 'rail';
      this.rail = r;
      this.railS = Math.max(0, s);
      this.railSpeed = along;
      this.railTime = 0;
      this.railOrient = orient;
      // Seitlicher Versatz + zufälliger Schubs: man muss sofort ausbalancieren
      this.balance = THREE.MathUtils.clamp(side * 0.4, -0.3, 0.3);
      const kick = r.kind === 'box' ? TUNING.boxKick : TUNING.railKick;
      this.balanceVel = (Math.random() < 0.5 ? -1 : 1) * kick * (0.7 + Math.random() * 0.6);
      this.railMaxBal = 0;
      this._wobbleSeed = Math.random() * 100;
      this.heading = Math.atan2(-r.dir.x, -r.dir.z);
      this.spin = 0;
      this.spinVel = 0;
      this.flip = 0;
      this.flipVel = 0;
      this.grab = null;
      this.braking = 0;
      this.landSquash = 0.4;
      this.events.push({ type: 'railOn', kind: r.kind, orient, switch: this.switch });
      return true;
    }
    return false;
  }

  _updateRail(dt, c) {
    const T = TUNING;
    const r = this.rail;
    this.railTime += dt;

    // Tempo entlang der Linie: Gefälle beschleunigt, Reibung bremst
    this.railSpeed += -T.gravity * r.dir.y * dt;
    this.railSpeed -= (r.kind === 'box' ? T.boxFriction : T.railFriction) * dt;
    this.railS += this.railSpeed * dt;

    // Balance: kippt von selbst und wird mit der Zeit wackliger. A/D steuern dagegen.
    const wobble = (r.kind === 'box' ? T.boxWobble : T.railWobble) * (1 + this.railTime * 0.35);
    const t = this.railTime + this._wobbleSeed;
    const noise = Math.sin(t * 2.3) * 0.8 + Math.sin(t * 5.7 + 1.3) * 0.4;
    this.balanceVel += (this.balance * wobble + noise * wobble * 0.45 + c.steer * T.balanceForce) * dt;
    this.balanceVel *= Math.exp(-0.9 * dt);
    this.balance += this.balanceVel * dt;
    if (this.railTime > 0.2) this.railMaxBal = Math.max(this.railMaxBal, Math.abs(this.balance));

    // Position auf der Linie
    this.pos.copy(r.a).addScaledVector(r.dir, this.railS);
    this.vel.copy(r.dir).multiplyScalar(this.railSpeed);

    // Pop laden geht auch auf der Rail
    if (c.jump) this.charge = Math.min(1, this.charge + dt / T.chargeTime);
    // Loslassen direkt beim Einrasten zählt nicht als Pop von der Rail
    const released = this.jumpHeld && !c.jump && this.railTime > 0.15;

    if (Math.abs(this.balance) >= 1) {
      // Abgerutscht: seitlich runterfallen
      const side = Math.sign(this.balance);
      this._right.crossVectors(r.dir, UP).normalize();
      this.pos.addScaledVector(this._right, side * 0.5);
      this.vel.addScaledVector(this._right, side * 2);
      this._railEvent(false);
      this.rail = null;
      this._crash('balance');
      return;
    }

    if (this.railS >= r.len) this._leaveRail(T.railHop, true);              // Ende erreicht
    else if (released) this._leaveRail(T.railHop + T.popBase + T.popCharge * this.charge, true);
    else if (!c.slide) this._leaveRail(T.railHop, true);                   // Shift losgelassen
    else if (this.railSpeed < 0.5) this._leaveRail(0.5, false);            // zu langsam
  }

  _railEvent(clean) {
    const r = this.rail;
    this.events.push({
      type: 'railOff',
      kind: r.kind,
      orient: this.railOrient,
      time: this.railTime,
      dist: Math.min(this.railS, r.len),
      switch: this.switch,
      maxBalance: this.railMaxBal,
      clean,
    });
  }

  _leaveRail(hop, clean) {
    this._railEvent(clean);
    const orient = this.railOrient;
    this.vel.copy(this.rail.dir).multiplyScalar(this.railSpeed);
    this.vel.y += hop;
    this.rail = null;
    this.railOrient = 0;
    this.charge = 0;
    this._railCooldown = 0.4;
    this._takeoff(true);
    // Vom Boardslide zurückdrehen: nur optisch, damit die Landung fair bleibt
    this.visYaw += orient;
  }

  _keepInBounds() {
    const m = TUNING.maxX;
    if (Math.abs(this.pos.x) > m) {
      // Ins Netz: abprallen und Tempo verlieren
      this.pos.x = Math.sign(this.pos.x) * m;
      this.vel.x *= -0.3;
      this.vel.multiplyScalar(0.92);
      if (this.state === 'ground') {
        this.heading = Math.atan2(-this.vel.x, -this.vel.z);
      }
    }
  }

  // ------------------------------------------------------------------------
  // Darstellung: Ausrichtung + Pose
  // ------------------------------------------------------------------------

  _updateVisual(dt, c) {
    const rig = this.rig;
    rig.root.position.copy(this.pos);

    if (this.state === 'crash') {
      this._updateCrashVisual(dt);
      return;
    }
    rig.pivot.position.y = PIVOT_Y;

    // Am Boden zur Hangnormale kippen, in der Luft und auf der Rail aufrichten
    const upTarget = this.state === 'ground' ? this.normal : UP;
    const onRail = this.state === 'rail';
    this._smoothUp.lerp(upTarget, 1 - Math.exp(-dt * 14)).normalize();
    const qAlign = this._q.setFromUnitVectors(UP, this._smoothUp);

    this.visYaw = damp(this.visYaw, 0, 9, dt);
    this.visPitch = damp(this.visPitch, 0, 9, dt);

    // Bremsen: Ski quer zur Fahrt (Hockey-Stop-Look)
    const skid = this.braking * 1.1 * (this.lean >= 0 ? 1 : -1);
    const yaw = this.heading + (this.switch ? Math.PI : 0) + this.spin + this.visYaw + skid + (onRail ? this.railOrient : 0);

    const q = rig.pivot.quaternion;
    q.copy(qAlign);
    q.multiply(this._q2.setFromAxisAngle(UP, yaw));
    q.multiply(this._q2.setFromAxisAngle(AXIS_X, -(this.flip + this.visPitch)));
    if (this.state === 'ground') q.multiply(this._q2.setFromAxisAngle(AXIS_Z, this.lean));
    if (onRail) {
      // Kippen je nach Balance (beim Boardslide nach vorne/hinten)
      const tilt = -this.balance * 0.55;
      if (this.railOrient === 0) q.multiply(this._q2.setFromAxisAngle(AXIS_Z, tilt));
      else q.multiply(this._q2.setFromAxisAngle(AXIS_X, tilt * Math.sign(this.railOrient)));
    }

    // Pose wählen
    this.landSquash = damp(this.landSquash, 0, 6, dt);
    let target = basePose();
    if (this.state === 'ground' && this.poling) {
      polePose(this.poleT, target);
    } else if (this.state === 'ground') {
      target.crouch = Math.max(c.pitch > 0.3 ? 0.7 : 0.28, this.charge * 0.85, this.landSquash);
      target.lean = c.pitch > 0.3 ? 0.55 : 0.25 + this.charge * 0.25;
      if (c.pitch > 0.3) { target.lsx = 0.9; target.rsx = 0.9; target.lsz = -0.1; target.rsz = 0.1; target.lel = 1.2; target.rel = 1.2; }
      target.twist = -this.braking * 0.5;
    } else if (onRail) {
      // Leicht in den Knien, Arme zum Ausbalancieren weit raus
      target.crouch = 0.4 + this.charge * 0.4;
      target.lean = 0.15;
      target.lsx = 0.25; target.lsz = -1.15 + this.balance * 0.4; target.lel = 0.2;
      target.rsx = 0.25; target.rsz = 1.15 + this.balance * 0.4; target.rel = 0.2;
      // Boardslide: Oberkörper schaut talwärts
      target.twist = -this.railOrient * 0.55;
      target.skiSplay = 0.04;
    } else {
      target.crouch = 0.3;
      target.tuckLegs = 0.3 + this.charge * 0.3;
      target.lsx = 0.5; target.rsx = 0.5; target.lsz = -0.55; target.rsz = 0.55;
      if (this.grab) target = { ...target, ...GRAB_POSES[this.grab] };
    }
    this._blendPose(target, dt, this.state === 'air' || this.poling ? 18 : 12);
  }

  // Sturz wie eine Stoffpuppe: Überschlag, schlackernde Arme/Beine,
  // dann Ausrutschen und Liegenbleiben auf dem Rücken.
  _updateCrashVisual(dt) {
    const rig = this.rig;
    const t = this.crashT;
    const s = this._crashSeed;

    // Drehung integrieren (lokal, damit der Überschlag "nach vorne" geht)
    const w = this._crashSpin;
    const angle = w.length() * dt;
    if (angle > 1e-5) {
      this._q.setFromAxisAngle(this._tmp.copy(w).normalize(), angle);
      this._crashRot.multiply(this._q);
    }
    // Mit der Zeit immer stärker in die Liegeposition ziehen
    const settle = THREE.MathUtils.smoothstep(t, 0.35, 1.3);
    this._crashRot.slerp(this._crashLie, settle * (1 - Math.exp(-dt * 7)));
    rig.pivot.quaternion.copy(this._crashRot);

    // Drehpunkt sinkt zum Boden, mit kleinen Aufschlägen
    const bounce = Math.abs(Math.sin(t * 9)) * Math.exp(-t * 3.5) * 0.35;
    rig.pivot.position.y = THREE.MathUtils.lerp(PIVOT_Y, 0.2, THREE.MathUtils.smoothstep(t, 0, 0.6)) + bounce;

    // Schlackern: kräftig am Anfang, klingt ab
    const a = Math.exp(-t * 1.7);
    const sw = (f, ph) => Math.sin(t * f + s + ph) * a;
    const target = {
      crouch: 0.3 + sw(9.5, 0) * 0.35,
      tuckLegs: 0.25 + sw(12, 1) * 0.45,
      lean: 0.1 + sw(7, 2) * 0.7,
      twist: sw(5.5, 3) * 0.8,
      lsx: 0.4 + sw(11, 4) * 1.7,
      lsz: -1.2 + sw(7.3, 5) * 0.9,
      lel: 0.4 + sw(9, 6) * 0.8,
      rsx: 0.5 + sw(10.4, 7) * 1.7,
      rsz: 1.2 + sw(8.1, 8) * 0.9,
      rel: 0.4 + sw(8.6, 9) * 0.8,
      legBack: sw(8, 10) * 0.6,
      skiSplay: 0.35 + sw(6, 11) * 0.4,
    };
    this._blendPose(target, dt, 20);
  }

  _blendPose(target, dt, rate) {
    const p = this._pose;
    for (const k of POSE_KEYS) p[k] = damp(p[k], target[k] ?? 0, rate, dt);
    applyPose(this.rig, p);
  }
}
