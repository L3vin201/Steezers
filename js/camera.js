// ==========================================================================
// camera.js – Kameras
// MenuCamera:  filmische Fahrt durch den Park (Intro eines Board-Movies).
// ChaseCamera: Third-Person hinter dem Fahrer, weich nachgeführt.
// ==========================================================================

import * as THREE from 'three';
import { cameraDistanceMeters, cameraHeightPerMeter } from './settings.js';
import { LINE } from './park.js';

// Einstellungen der Fahrt: [x, Höhe über Gelände, d] für Position und Blickziel.
// d = Distanz entlang der Linie (bergab). Aus den Features der Line gebaut,
// damit jede Line ihre eigene Fahrt bekommt.
function buildShots() {
  const shots = [[[0, 9, -26], [0, 1, 40]]]; // Hinter dem Starttor, Blick die Linie hinunter
  LINE.features.forEach((f, i) => {
    const s = i % 2 ? 1 : -1;
    // Lanes nebeneinander: nur die erste zeigen (sonst springt die Fahrt hin und her)
    if (i > 0 && (f.type === 'kicker' ? f.lip : f.start) === (LINE.features[i - 1].type === 'kicker' ? LINE.features[i - 1].lip : LINE.features[i - 1].start)) return;
    if (f.type === 'kicker') {
      const a = f.lip - f.length;
      shots.push([[s * 5, 2.4, a - 40], [0, 1, a]]);               // Tief auf den Kicker zu
      shots.push([[-s * 6, 1.6, f.lip - 6], [0, 1.6, f.lip + 8]]); // Seitlich an der Kante vorbei
      shots.push([[s * 7, 3.5, f.lip + 16], [0, 0.4, f.lip + 48]]); // Über die Landung
    } else {
      shots.push([[s * 3, 3.2, f.start - 34], [0, 0.6, f.start + 4]]);
      shots.push([[-s * 3.5, 1.1, f.start - 6], [0, 0.6, f.start + f.length + 4]]); // Ganz tief daneben
    }
  });
  shots.push([[7, 4, LINE.finish - 45], [0, 3, LINE.finish + 5]]);
  shots.push([[0, 9, LINE.finish - 10], [0, 4, LINE.finish + 80]]); // Durchs Ziel ins Tal
  return shots;
}

const DURATION = 150; // Sekunden für eine ganze Fahrt (Pisten sind lang)
const FADE = 0.025;  // Anteil am Anfang/Ende für die Blende

export class MenuCamera {
  constructor(park, startU = 0) {
    this.rebuild(park);
    this.u = startU % 1;
    this.focus = new THREE.Vector3();
    this.fade = 1;
    this._look = new THREE.Vector3();
    this._smoothedLook = null;
  }

  /** Kamerafahrt für die aktuelle Line neu aufbauen */
  rebuild(park) {
    this.park = park;
    const pos = [];
    const look = [];
    for (const [[px, py, pd], [lx, ly, ld]] of buildShots()) {
      // x relativ zur Pistenmitte (Pisten haben Kurven)
      const wx = park.centerX(pd) + px;
      const lwx = park.centerX(ld) + lx;
      pos.push(new THREE.Vector3(wx, park.surfaceHeightAt(wx, pd) + py, -pd));
      look.push(new THREE.Vector3(lwx, park.surfaceHeightAt(lwx, ld) + ly, -ld));
    }
    this.posCurve = new THREE.CatmullRomCurve3(pos, false, 'centripetal');
    this.lookCurve = new THREE.CatmullRomCurve3(look, false, 'centripetal');
    this._smoothedLook = null;
  }

  update(dt, camera, t) {
    this.u += dt / DURATION;
    if (this.u >= 1) {
      this.u -= 1;
      this._smoothedLook = null; // harter Schnitt zurück an den Start
    }

    // Gleichmässige Geschwindigkeit entlang der Kamerafahrt,
    // Blickziel nutzt denselben Kurvenparameter (bleibt synchron)
    const tt = this.posCurve.getUtoTmapping(this.u);
    this.posCurve.getPoint(tt, camera.position);
    this.lookCurve.getPoint(tt, this._look);

    // Leichtes Handkamera-Schwanken
    camera.position.x += Math.sin(t * 0.53) * 0.22 + Math.sin(t * 1.37) * 0.05;
    camera.position.y += Math.sin(t * 0.71) * 0.14;
    const deck = this.park.deckHeightAt(camera.position.x, -camera.position.z);
    if (deck != null) camera.position.y = Math.max(camera.position.y, deck + CLEARANCE);

    if (!this._smoothedLook) this._smoothedLook = this._look.clone();
    this._smoothedLook.lerp(this._look, 1 - Math.exp(-dt * 3));
    camera.lookAt(this._smoothedLook);
    camera.rotateZ(Math.sin(t * 0.31) * 0.018);

    this.focus.copy(this._smoothedLook);

    // Blende zum Schnitt am Ende/Anfang
    const u = this.u;
    this.fade = u < FADE ? 1 - u / FADE : u > 1 - FADE ? (u - (1 - FADE)) / FADE : 0;
  }
}

// ==========================================================================
// Verfolgerkamera
// Richtet den Blick entlang der Fahrt aus. Die Pose des Fahrers kann sich
// davon unabhängig drehen, etwa bei Spins und beim Switch-Fahren.
// ==========================================================================

const FOV_BASE = 48;
const FOV_FAST = 8;
// Speed effects (Wunsch des Besitzers): beim Spin-Boost / Absprung geht das Bild
// schnell weit auf (~0.1 s) und weich zurück (~0.5 s). Schalter in den Einstellungen.
const FOV_KICK = 7.5;   // Spitze ~6° (vorher ~4°, Wunsch des Besitzers: etwas stärker), hält in der Luft
const SIDE = -0.36;
const CLEARANCE = 0.65;
const CAM_H0 = 1.3;      // Grundhöhe der Kamera über dem Fahrer (vorher 1.10)
const AIM_H = 1.25;      // Blickziel-Höhe (vorher 1.32, Brust)
const AIM_AHEAD = 0.8;   // m vor dem Fahrer
const LANDING_RETURN = 11;
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

const UP = new THREE.Vector3(0, 1, 0);

export class ChaseCamera {
  constructor(park) {
    this.park = park;
    this.dir = new THREE.Vector3(0, 0, -1);
    this.focus = new THREE.Vector3();
    this._motion = new THREE.Vector3();
    this._orbitDir = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this.orbiting = false;
    this.snap();
  }

  /** Umschauen: dx/dy in Radiant (Maus: Pixel × Empfindlichkeit) */
  orbit(dx, dy) {
    this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw - dx, -Math.PI, Math.PI);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy, -0.3, 1.1);
  }

  /** Kamera federt bei der Landung kurz nach unten (Meter) */
  dip(amount) {
    this.dipVel = Math.max(this.dipVel - amount * 3, -2.8);
  }

  /** Kurzes Wackeln (Landung, Sturz). amount ~0..1 */
  shake(amount) {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** Beim Start/Respawn ohne Nachziehen direkt hinter den Fahrer setzen */
  snap() {
    this._needsSnap = true;
    this.airBlend = 0;
    this.kickerBlend = 0;
    this.lift = 0;
    this.roll = 0;
    this.dipY = 0;
    this.dipVel = 0;
    this.shakeAmt = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this._time = 0;
  }

  _travelPitch(player, speed) {
    if (player.state === 'air') {
      return Math.atan2(player.vel.y, Math.max(5, speed)) * 0.4;
    }
    if (player.state === 'rail' && player.rail) {
      const d = player.rail.dir;
      return Math.atan2(d.y, Math.hypot(d.x, d.z)) * 0.55;
    }
    if (this.park.deckHeightAt(player.pos.x, -player.pos.z) != null) {
      const n = player.normal;
      return Math.atan2(-n.x * this.dir.x - n.z * this.dir.z, n.y);
    }

    // Kurz vor dem Fahrer und weiter vorne messen. So dominiert weder eine
    // einzelne Bodenwelle noch die steile Kante der Schanze den Horizont.
    const { x, z } = player.pos;
    const { x: dx, z: dz } = this.dir;
    const far = 12 + Math.min(speed * 0.25, 8);
    const backY = this.park.heightAt(x - dx * 2, -z + dz * 2);
    const nearY = this.park.heightAt(x + dx * 4, -z - dz * 4);
    const farY = this.park.heightAt(x + dx * far, -z - dz * far);
    const nearGrade = (nearY - backY) / 6;
    const farGrade = (farY - nearY) / (far - 4);
    return Math.atan(nearGrade * 0.6 + farGrade * 0.4) * 0.62;
  }

  update(dt, camera, player, distSetting, angleSetting = 0.5, speedFx = true) {
    // Stoss vom Fahrer übernehmen (Signal 0..1): schnell auf, hält in der Luft fast
    // an, geht kurz vor der Landung weich zurück, am Boden sofort normal (Wunsch des Besitzers)
    if (player.fxKick > 0) { this._kickGoal = Math.max(this._kickGoal || 0, player.fxKick); player.fxKick = 0; }
    let kickFov = 0;
    if (player.state === 'air') {
      this._kickGoal = (this._kickGoal || 0) * Math.exp(-dt * 0.6);
      this._kick = damp(this._kick || 0, this._kickGoal, this._kickGoal > (this._kick || 0) ? 9 : 3, dt);
      // Zeit bis zum Boden: in den letzten ~0.45 s sauber auf normal zurück
      const agl = Math.max(0, player.pos.y - this.park.surfaceHeightAt(player.pos.x, -player.pos.z));
      const ttg = agl / Math.max(2, -player.vel.y);
      const near = THREE.MathUtils.smoothstep(ttg, 0.08, 0.45);
      if (speedFx) kickFov = this._kick * near * FOV_KICK;
    } else {
      this._kickGoal = 0; this._kick = 0;
    }
    const speed = player.shownSpeed ?? player.speed;
    const air = player.state === 'air';
    const kicker = air && player.kickerJump ? 1 : (player.kickerApproach || 0) * 0.72;
    const snap = this._needsSnap;
    const airborne = air ? THREE.MathUtils.smoothstep(player.airTime, 0.06, 0.48) : 0;
    this.airBlend = damp(this.airBlend, airborne, air ? 4.5 : 3.2, dt);
    this.kickerBlend = damp(this.kickerBlend, kicker, kicker > this.kickerBlend ? 4.6 : 2.8, dt);

    const travelSpeed = Math.hypot(player.vel.x, player.vel.z);
    const moving = THREE.MathUtils.smoothstep(travelSpeed, 0.8, 3.5);
    const headingX = -Math.sin(player.heading), headingZ = -Math.cos(player.heading);
    const motion = this._motion.set(headingX, 0, headingZ);
    if (moving > 0) {
      const turnToVelocity = Math.atan2(headingZ * player.vel.x - headingX * player.vel.z,
        headingX * player.vel.x + headingZ * player.vel.z);
      motion.applyAxisAngle(UP, turnToVelocity * moving);
    }
    if (snap) { this.dir.copy(motion); this._camW = 0; }
    else if (player.state !== 'crash') {
      // Wrap in yaw so even a sharp reversal cannot collapse the direction.
      const cross = this.dir.z * motion.x - this.dir.x * motion.z;
      const turn = Math.atan2(cross, this.dir.dot(motion));
      const rate = air ? 2.2 * moving : THREE.MathUtils.lerp(1.4, 3.5, moving);
      let w = (turn * (1 - Math.exp(-dt * rate))) / dt;
      // Rampe/Bowl: oben an der Wand stehen bleiben (fakie zurück), danach weich
      // hinter den Fahrer drehen – nicht in einem Ruck herum
      const wall = player.state === 'ground' ? 1 - THREE.MathUtils.smoothstep(player.normal.y, 0.7, 0.97) : 0;
      this._wall = damp(this._wall || 0, wall, wall > (this._wall || 0) ? 10 : 2.5, dt);
      if (this._wall > 0.01) {
        const maxW = THREE.MathUtils.lerp(4, 0.4, this._wall);
        w = THREE.MathUtils.clamp(w, -maxW, maxW);
      }
      // nur auf Rampen geglättet, auf flachem Boden wie gehabt
      this._camW = this._wall > 0.01 ? damp(this._camW || 0, w, 9, dt) : w;
      this.dir.applyAxisAngle(UP, this._camW * dt);
    }

    if (!this.orbiting) {
      this.orbitYaw = damp(this.orbitYaw, 0, 6, dt);
      this.orbitPitch = damp(this.orbitPitch, 0, 6, dt);
    }
    const orbit = Math.min(1, Math.hypot(this.orbitYaw, this.orbitPitch) * 3);
    const camDir = this._orbitDir.copy(this.dir).applyAxisAngle(UP, this.orbitYaw);

    // Nah und tief auf der Piste, in langen Sprüngen progressiv mehr Raum.
    let dist = cameraDistanceMeters(distSetting) * (1 + this.airBlend * 0.24 + this.kickerBlend * 0.17);
    // tiefer, fast auf Kopfhöhe, Blick flach nach vorne (Wunsch des Besitzers)
    let height = CAM_H0 + dist * cameraHeightPerMeter(angleSetting) + this.airBlend * 0.24;
    height = THREE.MathUtils.lerp(height, 1.02 + Math.sin(this.orbitPitch) * dist, orbit);
    dist *= THREE.MathUtils.lerp(1, Math.cos(this.orbitPitch), orbit);

    // Vertikaler Anker mit Geschwindigkeitsvorsteuerung. Der begrenzte
    // Nachlauf hält Fahrer und Board auch am Übergang in die Landung im Bild.
    const rise = THREE.MathUtils.clamp(player.vel.y, -32, 32);
    if (snap) this.anchorY = player.pos.y;
    else {
      this.anchorY = damp(this.anchorY + rise * dt, player.pos.y, air ? 8 : 10, dt);
      const lag = 0.22 + this.airBlend * 0.12;
      this.anchorY = THREE.MathUtils.clamp(this.anchorY, player.pos.y - lag, player.pos.y + lag);
    }

    const raisedDeck = Boolean(LINE.terrain?.deckHeight);
    const pitchGoal = THREE.MathUtils.clamp(this._travelPitch(player, travelSpeed), raisedDeck ? -0.92 : -0.34, raisedDeck ? 0.35 : 0.075);
    this.pitch = snap ? pitchGoal : damp(this.pitch, pitchGoal, raisedDeck && !air ? 8 : 3, dt);
    const pitch = this.pitch * (1 - orbit);
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const side = SIDE * (1 - orbit);
    const sideX = -this.dir.z * side;
    const sideZ = this.dir.x * side;
    const back = -dist * c - height * s;
    const up = -dist * s + height * c;
    camera.position.set(
      player.pos.x + camDir.x * back + sideX,
      this.anchorY + up,
      player.pos.z + camDir.z * back + sideZ,
    );

    // Der Zielpunkt liegt ungefähr auf Brusthöhe. Damit bleibt unten Platz

    const aimHeight = THREE.MathUtils.lerp(AIM_H - this.airBlend * 0.30, 1.02, orbit);
    this._target.set(
      player.pos.x - this.dir.x * aimHeight * s + sideX * 0.48,
      this.anchorY + aimHeight * c,
      player.pos.z - this.dir.z * aimHeight * s + sideZ * 0.48,
    );
    // Blickziel etwas vor dem Fahrer: flacherer Blick, mehr Strecke im Bild
    this._target.x += camDir.x * AIM_AHEAD * (1 - orbit);
    this._target.z += camDir.z * AIM_AHEAD * (1 - orbit);

    const terrain = this.park.heightAt(camera.position.x, -camera.position.z);
    const deck = this.park.deckHeightAt(camera.position.x, -camera.position.z);
    // Ist der Fahrer unterhalb einer Kante, die Kamera nicht auf deren Dach ziehen.
    // Die Sichtlinie wird weiter unten stattdessen vor dem Hindernis begrenzt.
    const floor = (deck != null && this._target.y >= deck ? Math.max(terrain, deck) : terrain) + CLEARANCE;
    const lift = Math.max(0, floor - camera.position.y);
    this.lift = snap ? lift : damp(this.lift, lift, lift > this.lift ? 18 : 7, dt);

    // Kritisch gedämpfte Feder: ein kurzer Impuls ohne Nachschwingen.
    const push = (this.dipVel + LANDING_RETURN * this.dipY) * dt;
    const decay = Math.exp(-LANDING_RETURN * dt);
    this.dipY = (this.dipY + push) * decay;
    this.dipVel = (this.dipVel - LANDING_RETURN * push) * decay;
    camera.position.y += this.lift + this.dipY;

    const rollGoal = player.state === 'ground' ? THREE.MathUtils.clamp(player.lean || 0, -0.7, 0.7) * 0.025 * (1 - orbit) : 0;
    this.roll = damp(this.roll, rollGoal, 4, dt);
    this._time += dt;
    if (this.shakeAmt > 0.001) {
      const a = this.shakeAmt * this.shakeAmt;
      const t = this._time;
      camera.position.y += (Math.sin(t * 31) * 0.65 + Math.sin(t * 49) * 0.35) * a * 0.09;
      this.shakeAmt *= Math.exp(-dt * 8);
    }

    // Parabel am Boden: Höhe und Steigung gehen glatt ineinander über.
    const floorGap = camera.position.y - floor;
    if (floorGap < CLEARANCE) {
      const t = Math.max(0, floorGap + CLEARANCE);
      camera.position.y = floor + t * t / (4 * CLEARANCE);
    }
    if (raisedDeck) this._keepDeckInView(camera.position, player);
    camera.lookAt(this._target);
    camera.rotateZ(this.roll);

    const fast = THREE.MathUtils.smoothstep(speed, 5, 26);
    const fov = FOV_BASE + fast * FOV_FAST + this.airBlend * 5 + this.kickerBlend * 2;
    this._fovBase = snap ? fov : damp(this._fovBase ?? fov, fov, 3.5, dt);
    this.fov = this._fovBase + kickFov;   // Stoss direkt (nicht nochmals geglättet)
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }

    this._needsSnap = false;
    this.focus.copy(player.pos);
  }

  _keepDeckInView(position, player) {
    const {x, y, z} = this._target;
    const dx = position.x - x, dy = position.y - y, dz = position.z - z;
    const startDeck = this.park.deckHeightAt(x, -z);
    const belowDeck = startDeck != null && y < startDeck - 0.34;
    const count = Math.max(4, Math.ceil(Math.hypot(dx, dz) / 0.42));
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const deck = this.park.deckHeightAt(x + dx * t, -(z + dz * t));
      if (deck == null || (belowDeck ? y + dy * t < deck - 0.34 : y + dy * t > deck + 0.34)) continue;
      const clear = (i - 1) / count;
      const j = Math.max(clear, 0.05);
      position.set(x + dx * j, Math.max(y + dy * j, player.pos.y + 0.85), z + dz * j);
      break;
    }
  }
}
