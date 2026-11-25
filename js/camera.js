// ==========================================================================
// camera.js – Kameras
// MenuCamera:  filmische Fahrt durch den Park (Intro eines Ski-Movies).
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
    const pos = [];
    const look = [];
    for (const [[px, py, pd], [lx, ly, ld]] of buildShots()) {
      // x relativ zur Pistenmitte (Pisten haben Kurven)
      const wx = park.centerX(pd) + px;
      const lwx = park.centerX(ld) + lx;
      pos.push(new THREE.Vector3(wx, park.heightAt(wx, pd) + py, -pd));
      look.push(new THREE.Vector3(lwx, park.heightAt(lwx, ld) + ly, -ld));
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
// Folgt der Fahrtrichtung (nicht der Körperdrehung), damit Spins sichtbar
// bleiben. In der Luft zoomt sie etwas heraus, bei Tempo wird das FOV weiter.
// ==========================================================================

const FOV_BASE = 60;     // etwas weiter: mehr Piste und Features im Bild (Kamera ist näher)
const FOV_FAST = 16;     // zusätzliche Grad bei Höchsttempo (Tempogefühl statt mehr Abstand)
const FOV_AIR = 9;       // in der Luft etwas weitwinkliger (sieht cooler aus, mehr Landung im Bild)
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

const _UP = new THREE.Vector3(0, 1, 0);
const SIDE = -0.4;       // Kamera so weit links neben der Mitte (m): Fahrer leicht rechts, freie Sicht nach vorne (immer gleich)

export class ChaseCamera {
  constructor(park) {
    this.park = park;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, -1);
    this.focus = new THREE.Vector3();
    this.fov = FOV_BASE;
    this.airBlend = 0;
    this.kickerBlend = 0;
    this._desired = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._needsSnap = true;
    this.shakeAmt = 0;
    this.dipY = 0;       // Federweg nach der Landung
    this.dipVel = 0;
    // Umschauen (rechte Maustaste / rechter Stick): Drehung um den Fahrer.
    // Losgelassen gleitet die Kamera weich zurück hinter den Fahrer.
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.orbiting = false;
  }

  /** Umschauen: dx/dy in Radiant (Maus: Pixel × Empfindlichkeit) */
  orbit(dx, dy) {
    this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw - dx, -Math.PI, Math.PI);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy, -0.3, 1.1);
  }

  /** Kamera federt bei der Landung kurz nach unten (Meter) */
  dip(amount) {
    this.dipVel = Math.min(this.dipVel - amount * 3, 0);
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
    this._airK = 0;
    this._lift = 0;
    this.dipY = 0;
    this.dipVel = 0;
    this.shakeAmt = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
  }

  update(dt, camera, player, distSetting, angleSetting = 0.5) {
    const speed = player.shownSpeed ?? player.speed;
    const air = player.state === 'air';
    this.airBlend = damp(this.airBlend, air ? 1 : 0, air ? 2.5 : 4, dt);
    const kicker = air && player.kickerJump;
    this.kickerBlend = damp(this.kickerBlend, kicker ? 1 : 0, kicker ? 3.4 : 3, dt);

    // Fahrtrichtung horizontal; bei Stillstand das Heading
    const v = this._tmp.set(player.vel.x, 0, player.vel.z);
    if (v.lengthSq() > 1) v.normalize();
    else v.set(-Math.sin(player.heading), 0, -Math.cos(player.heading));
    if (this._needsSnap) this.dir.copy(v);
    else if (player.state !== 'crash') this.dir.lerp(v, 1 - Math.exp(-dt * 3.5)).normalize();

    // Abstand fix (wächst nicht mit dem Tempo), in der Luft etwas weiter weg
    let dist = cameraDistanceMeters(distSetting) * (1 + this.airBlend * 0.3 + this.kickerBlend * 0.16);
    let height = 1.0 + dist * cameraHeightPerMeter(angleSetting) + this.airBlend * 0.3 + this.kickerBlend * 0.12;

    // Umschauen loslassen → zurück in die Standardansicht (weich, ~0.4 s)
    if (!this.orbiting) {
      const back = 1 - Math.exp(-dt * 6);
      this.orbitYaw -= this.orbitYaw * back;
      this.orbitPitch -= this.orbitPitch * back;
      if (Math.abs(this.orbitYaw) < 1e-3) this.orbitYaw = 0;
      if (Math.abs(this.orbitPitch) < 1e-3) this.orbitPitch = 0;
    }
    const orb = Math.min(1, (Math.abs(this.orbitYaw) + Math.abs(this.orbitPitch)) * 3);
    const camDir = this._orbDir || (this._orbDir = new THREE.Vector3());
    camDir.copy(this.dir);
    if (orb > 0) {
      camDir.applyAxisAngle(_UP, this.orbitYaw);
      // Neigung: Kamera auf einer Kugel um den Fahrer (Hüfthöhe)
      const pitch = this.orbitPitch;
      height = height * (1 - orb) + (1.0 + Math.sin(pitch) * dist) * orb;
      dist *= 1 - orb + Math.cos(pitch) * orb;
    }

    // Der Anker folgt der Flugbahn direkt. Ein kurzer Ausgleich lässt die
    // Kamera den Höhenimpuls am Absprung aufnehmen, bevor sie wieder folgt.
    const rise = player.state === 'crash' ? 0 : THREE.MathUtils.clamp(player.vel.y, -30, 30);
    if (this._needsSnap || this._refY === undefined) {
      this._refY = player.pos.y;
      this._takeoffRise = 0;
    } else {
      if (air && !this._wasAir) this._takeoffRise = Math.max(0, rise - this._lastRise);
      this._refY = damp(this._refY + rise * dt, player.pos.y, air ? 3 : 6, dt);
    }
    this._lastRise = rise;
    this._wasAir = air;
    const takeoffOffset = air ? this._takeoffRise * player.airTime * Math.exp(-16 * player.airTime) : 0;
    const anchorY = this._refY - takeoffOffset;

    // Neigung der ganzen Kamera (Gefälle bzw. Flugbahn), geglättet. Kamera und
    // Blickpunkt drehen zusammen um den Fahrer → er bleibt an derselben
    // Stelle im Bild, man schaut aber den Hang hinunter.
    let tilt = 0;
    if (player.state === 'air') {
      const hv = Math.max(4, Math.hypot(player.vel.x, player.vel.z));
      tilt = Math.atan(player.vel.y / hv) * 0.45;
    } else if (player.state === 'rail' && player.rail) {
      // auf der Rail: Gefälle der Rail (nicht des Hangs darunter) – sonst knickt
      // die Kamera beim Einrasten und am Ende
      const d = player.rail.dir;
      tilt = Math.atan2(d.y, Math.max(0.2, Math.hypot(d.x, d.z))) * 0.7;
    } else {
      const ax = player.pos.x + this.dir.x * 4, az = player.pos.z + this.dir.z * 4;
      const bx = player.pos.x - this.dir.x * 2, bz = player.pos.z - this.dir.z * 2;
      tilt = Math.atan((this.park.heightAt(ax, -az) - this.park.heightAt(bx, -bz)) / 6) * 0.7;
    }
    tilt = THREE.MathUtils.clamp(tilt, -0.45, 0.2) * (1 - orb);
    this.tilt = this._needsSnap ? tilt : damp(this.tilt ?? tilt, tilt, 2.2, dt);
    const cT = Math.cos(this.tilt), sT = Math.sin(this.tilt);

    // Seitlicher Versatz: immer gleich (Fahrer bleibt an seiner Stelle im Bild)
    const side = SIDE * (1 - orb);
    const sideX = -this.dir.z * side;   // SIDE > 0: rechts der Fahrtrichtung, < 0: links
    const sideZ = this.dir.x * side;

    // Kamera: hinter und über dem Fahrer, mit der Neigung gedreht
    const back = -dist * cT - height * sT;   // entlang der Fahrtrichtung (negativ = hinten)
    const up = -dist * sT + height * cT;
    this._desired.set(player.pos.x + camDir.x * back + sideX, anchorY + up, player.pos.z + camDir.z * back + sideZ);
    // Nie unter den Schnee (weich ausweichen)
    const ground = this.park.heightAt(this._desired.x, -this._desired.z) + 0.7;
    this._lift = damp(this._lift || 0, Math.max(0, ground - this._desired.y), 8, dt);
    this._desired.y += this._lift;

    // Blickpunkt: fest vor dem Fahrer (gleiche Neigung) → Fahrer etwa mittig
    const ahead = 6 * (1 - orb);
    const lookY = 0.45 + (0.5 - angleSetting) * 0.5;
    const lf = ahead * cT - lookY * sT;
    const lu = ahead * sT + lookY * cT;
    this._lookTarget.set(player.pos.x + this.dir.x * lf + sideX, anchorY + lu * (1 - orb) + 0.9 * orb, player.pos.z + this.dir.z * lf + sideZ);

    // Kamera sitzt direkt auf dem Ziel (alles oben ist schon geglättet)
    this.pos.copy(this._desired);
    this.look.copy(this._lookTarget);
    if (this.pos.y < ground - 0.3) this.pos.y = ground - 0.3;
    this._needsSnap = false;

    // Feder für den Landungs-Dip (gedämpfte Schwingung zurück auf 0)
    this.dipVel += (-this.dipY * 60 - this.dipVel * 11) * dt;
    this.dipY += this.dipVel * dt;

    camera.position.copy(this.pos);
    camera.position.y += this.dipY;
    camera.lookAt(this.look);
    // Kurvenlage: Kamera legt sich leicht mit in die Kurve (wie eine Drohne)
    const rollGoal = player.state === 'ground' && !this.orbiting ? THREE.MathUtils.clamp(player.lean || 0, -0.7, 0.7) * 0.05 : 0;
    this.roll = damp(this.roll || 0, rollGoal, 3, dt);
    if (Math.abs(this.roll) > 1e-4) camera.rotateZ(this.roll);
    this._t = (this._t || 0) + dt;
    if (this.shakeAmt > 0.001) {
      // weiches Wackeln (Rauschen statt Zufall pro Bild: kein Flimmern)
      const a = this.shakeAmt * this.shakeAmt;
      const t = this._t;
      const n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.73 + p * 2.1) * 0.4;
      camera.position.x += n(31, 0.3) * a * 0.12;
      camera.position.y += n(37, 1.7) * a * 0.12;
      camera.rotateZ(n(29, 2.9) * a * 0.015);
      this.shakeAmt *= Math.exp(-dt * 7);
    }

    // FOV steigt mit dem Tempo (früher einsetzend: Tempogefühl ohne mehr Abstand)
    const fast = THREE.MathUtils.clamp((speed - 6) / 16, 0, 1);
    // in der Luft (echter Sprung, nicht jeder Hüpfer) weich weiter aufziehen
    this._airK = damp(this._airK || 0, air && player.airTime > 0.25 ? 1 : 0, air ? 2.2 : 4, dt);
    this.fov = damp(this.fov, FOV_BASE + fast * FOV_FAST + this._airK * FOV_AIR, 3, dt);
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }

    this.focus.copy(player.pos);
  }
}
