// ==========================================================================
// game.js – ein Run im Park
// Ablauf: Fahrt → Ziel → Zielbereich (in die Talstation fahren oder E) →
// Liftfahrt mit Karte der letzten Fahrt (Leertaste überspringt) → oben
// startet der nächste Run.
// Verbindet Fahrer, Verfolgerkamera, Trick-System und HUD.
// Am Ende des Runs meldet er die Ergebnisse (onFinish) für den Ergebnis-Screen.
// ==========================================================================

import { Replay } from './replay.js';
import * as THREE from 'three';
import { LINE } from './park.js';
import { Player } from './player.js';
import { TBAR_BAR_Y } from './lift.js';

const sum = (list) => list.reduce((a, x) => a + (x.points || 0), 0);
import { ChaseCamera } from './camera.js';
import { Hud } from './hud.js';
import { TrickSystem } from './tricks.js';
import { SkiTracks, SnowSpray } from './effects.js';
import { settings } from './settings.js';
import { audio } from './audio.js';
import { stats } from './stats.js';
import { Goals } from './goals.js';

const CRASH_TEXT = { drehung: 'Under-rotated', flip: 'Over-flipped', aufprall: 'Too hard', balance: 'Slipped off', grab: 'Held the grab' };

// Kamera-Einstellungen auf dem Lift, relativ zum Sitz:
// p/l = [entlang Seil bergauf, nach aussen (weg von der Mastmitte), Höhe]
const LIFT_SHOTS = [
  { p: [-5.5, 1.2, 2.0], l: [10, 0.4, 0.2] },     // von hinten, Blick bergauf über die Schulter
  { p: [1.2, 5.2, 0.9], l: [0, -2, -1.2] },       // seitlich, Fahrer im Profil, Park dahinter
  { p: [6.5, 4.5, 1.4], l: [-14, -7, -6] },       // von vorne, Blick zurück auf den Park
  { p: [-9, 13, 7], l: [3, 0, -1] },              // weit, schräg von oben
];
const LIFT_SHOT_TIME = 7;

const RESTART_HOLD = 2; // Sekunden R halten für einen Neustart (kurz drücken macht nichts mehr)

export class Game {
  constructor({ scene, park, onFinish }) {
    this.onFinish = onFinish;
    this.scene = scene;
    this.park = park;
    this.phase = 'run';      // 'run' | 'base' (Zielbereich) | 'lift'
    this.liftT = 0;
    this.liftChair = null;
    this._liftCam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false, shot: 0, t: 0, blend: 1 };
    this._up = new THREE.Vector3();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this.player = new Player(scene, park);
    this.player.setVisible(false);
    this.chase = new ChaseCamera(park);
    this.hud = new Hud(document.getElementById('hud'));
    this.tricks = new TrickSystem();
    this.goals = new Goals(null);   // Park-Aufgaben ohne eigene HUD-Liste
    this.tracks = new SkiTracks(scene);
    this.spray = new SnowSpray(scene);
    this.replay = new Replay(this.player);
    this.replay.tracks = this.tracks;
    this.active = false;
    this.paused = false;
    this.fade = 0;          // Blende beim Respawn/Neustart (0..1)
    this._fadeDir = 0;
    this._pending = null;   // Aktion, wenn die Blende voll ist
    this._finishTimer = 0;
  }

  get focus() {
    return this.chase.focus;
  }

  start() {
    this.active = true;
    this._newRun();
    this.player.setVisible(true);
    this.hud.show();
    this.fade = 0;
    this._fadeDir = 0;
  }

  stop() {
    // Run mittendrin verlassen (Hauptmenü): zählt als abgebrochen (halbe XP)
    if (this.phase === 'run') this._reportRun(false);
    this._endLift();
    this.active = false;
    audio.ride(null);
    this.player.setVisible(false);
    this.hud.hide();
    this.fade = 0;
  }

  /** Neu starten (aus dem Pausenmenü) */
  /** Aus der Zusammenfassung: mit dem Lift nach oben (Überspringen möglich) */
  takeLift() {
    this.paused = false;
    if (this.phase === 'lift' || this.phase === 'toLift') return;
    this.phase = 'toLift';
    this.hud.setLiftHint(false);
    this._fadeThen(() => this._startLift());
  }

  restart() {
    // Restart = zurück zum Marker (falls gesetzt), sonst neuer Run am Start
    if (!this.toMarker()) this._newRun();
    this.fade = 0;
    this._fadeDir = 0;
    this.paused = false;
  }

  /** Marker setzen (X): eigener Restart-Punkt, sichtbar als Fähnchen im Schnee */
  setMarker() {
    if (this.phase !== 'run') return;
    const m = this.player.setMarker();
    if (!m) { this.hud.notify && this.hud.notify('Marker', 'Stand on the snow to set it', ''); return; }
    const flag = this._markerFlag();
    const y = this.player.groundAt(m.x, m.z, 50, this._tmpA);
    flag.position.set(m.x, y, m.z);
    flag.rotation.y = m.heading;
    flag.visible = true;
    audio.play && audio.play('tick');
    this.hud.notify && this.hud.notify('Marker set', 'R = back here', '');
  }

  /** Zum Marker zurück (mit kurzer Blende). false = kein Marker gesetzt */
  toMarker() {
    if (!this.player.marker || this.phase !== 'run') return false;
    this.paused = false;
    this._fadeThen(() => {
      this.player.toMarker();
      this.player.events.length = 0;
      this.chase.snap();
    });
    return true;
  }

  _markerFlag() {
    if (this._flag) return this._flag;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.6 }));
    pole.position.y = 0.55;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.2), new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.8, side: THREE.DoubleSide }));
    cloth.position.set(0.17, 0.98, 0);
    g.add(pole, cloth);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g);
    this._flag = g;
    return g;
  }

  /** Werte für die Run-Karte im Pausenmenü */
  stats() {
    const t = this.tricks;
    return {
      score: t.total,
      perfect: t.perfectCount,
      tricks: t.tricks.filter((x) => x.quality !== 'fail').length,
      falls: t.tricks.filter((x) => x.quality === 'fail').length,
      best: Math.max(t.best, t.total),
      bestTrick: t.bestTrick ? t.bestTrick.name : null,
    };
  }

  /** Alle Werte für den Ergebnis-Screen */
  results() {
    const t = this.tricks;
    return {
      score: t.total,
      prevBest: t.prevBest,
      best: Math.max(t.best, t.total),
      newBest: t.total > t.prevBest && t.total > 0,
      tricks: t.tricks.slice(),
      trickCount: t.tricks.filter((x) => x.quality !== 'fail' && x.quality !== 'bank' && x.quality !== 'bonus').length,
      perfect: t.perfectCount,
      falls: t.tricks.filter((x) => x.quality === 'fail').length,
      maxMult: t.maxMult,
      bestTrick: t.bestTrick ? `${t.bestTrick.name} · ${t.bestTrick.points}` : null,
      bestTrickName: t.bestTrick ? t.bestTrick.name : null,
      bestTrickPoints: t.bestTrick ? t.bestTrick.points : 0,
      time: this.runTime,
      // Aufschlüsselung der Punkte
      air: sum(t.tricks.filter((x) => x.airTime != null && x.slideTime == null)),
      rails: sum(t.tricks.filter((x) => x.slideTime != null)),
      bonus: sum(t.tricks.filter((x) => x.quality === 'bonus')),
      penalty: sum(t.tricks.filter((x) => x.quality === 'fail')),
      clean: t.tricks.filter((x) => x.quality === 'perfect' || x.quality === 'clean').length,
      badLandings: t.tricks.filter((x) => x.quality === 'bad' || x.quality === 'washout').length,
      topSpeed: (this.runTop || 0) * 3.6,
      airTime: this.runAir || 0,
      jumps: this.runJumps || 0,
    };
  }

  /**
   * Run zu Ende (im Ziel oder abgebrochen): für XP melden – genau einmal pro
   * Run. auth.js holt die XP vom Server und meldet sie mit 'steezers:xp'.
   */
  _reportRun(finished) {
    if (this._xpSent) return;
    const t = this.tricks;
    const score = Math.round(t.total || 0);
    if (!finished && score <= 0) return;   // nichts gefahren: nichts zu melden
    this._xpSent = true;
    window.dispatchEvent(new CustomEvent('steezers:runEnd', {
      detail: { lineId: LINE.id, score, finished, newBest: finished && t.total > t.prevBest && t.total > 0 },
    }));
  }

  _newRun() {
    // neuer Run, während der alte noch lief (R halten): alter Run zählt als abgebrochen
    if (this.phase === 'run') this._reportRun(false);
    this._xpSent = false;
    window.dispatchEvent(new CustomEvent('steezers:runStart'));   // Zähler "Runs started" (main.js)
    stats.jump();
    this._endLift();
    this.phase = 'run';
    this.hud.setLiftHint(false);
    this.runTime = 0;
    this.runTop = 0;
    this.runAir = 0;
    this.runJumps = 0;
    this._reported = false;
    this._finishTimer = 0;
    this.player.reset(LINE.start);
    this.player.events.length = 0;
    this.tricks.reset();
    this.tracks.clear();
    this.replay.clear();
    this.hud.resetScore();
    this.chase.snap();
    this._finishTimer = 0;
  }

  /**
   * Admin: an eine Stelle der Map teleportieren (d, Tempo, seitlich zur
   * Pistenmitte). Der Run zählt danach nicht mehr (kein Bestwert, keine XP).
   */
  teleport(d, speed = 8, lane = 0) {
    this._endLift();
    this.phase = 'run';
    this._finishTimer = 0;
    this.player.reset(d, speed, lane);
    this.player.events.length = 0;
    this.tricks.reset();
    this.tricks.noScore = true;
    this._xpSent = true;   // keine XP für diesen Run
    this.tracks.clear();
    this.chase.snap();
  }

  /** Blende rein, Aktion ausführen, Blende raus */
  _fadeThen(action) {
    if (this._fadeDir > 0) return;
    this._fadeDir = 1;
    this._pending = action;
  }

  update(dt, camera, controls) {
    const player = this.player;

    // R halten: nach 2 s ganzer Run neu (einen Respawn per Taste gibt es nicht mehr)
    if (controls.restartHold && this.phase !== 'lift' && !this._rLock) {
      // echte Zeit (nicht dt): auch bei Rucklern genau 3 s
      const now = performance.now();
      if (!this._rStart) this._rStart = now;
      this._rHold = (now - this._rStart) / 1000;
      if (this._rHold >= RESTART_HOLD) {
        this._rHold = 0;
        this._rStart = 0;
        this._rLock = true;               // erst nach Loslassen wieder
        this.hud.setRestart(0);
        this.player.clearMarker();        // ganz neu: Marker weg
        if (this._flag) this._flag.visible = false;
        this._fadeThen(() => this._newRun());
      }
    } else {
      // kurz getippt (losgelassen vor 0.4 s): zurück zum Marker, ohne Marker an den Start
      if (!controls.restartHold && this._rStart && this._rHold < 0.4 && this.phase === 'run') {
        if (!this.toMarker()) this._fadeThen(() => this._newRun());
      }
      if (!controls.restartHold) this._rLock = false;
      this._rHold = 0;
      this._rStart = 0;
    }
    if (controls.marker) this.setMarker();
    this.hud.setRestart(this._rHold > 0.25 ? (this._rHold - 0.25) / (RESTART_HOLD - 0.25) : 0);

    // Im Sessellift: keine Fahrphysik, eigene Kamera
    if (this.phase === 'lift') {
      this._updateLift(dt, camera, controls);
      this._updateFade(dt);
      return;
    }

    // Während der Blende keine Eingaben
    let c = this._fadeDir > 0 ? { ...controls, steer: 0, pitch: 0, jump: false, grab: null, respawn: false } : controls;
    // Physik in festen kleinen Schritten (max. 1/120 s): gleiches Fahrgefühl
    // bei 30 wie bei 144 FPS, und stabile Landungen auch bei Rucklern.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      player.update(h, c);
      if (i === 0 && c.respawn) c = { ...c, respawn: false }; // Respawn nur einmal pro Frame
    }
    // Figur einmal pro Bild (nach der Physik)
    player.updateVisual(dt, c);
    if (!player.finished) {
      this.runTime += dt;
      this.runTop = Math.max(this.runTop || 0, player.speed);
    }

    // Fahrgeräusche folgen dem Fahrer
    // Fahrgeräusche nur, solange man wirklich fährt (nicht unter Ergebnis/Menü)
    audio.ride(this.audible === false ? null : this._soundState(player, dt));

    stats.frame(dt, player);
    for (const e of player.events) {
      stats.event(e);
      if (e.type === 'respawn') stats.jump();
      this._onEvent(e);
    }
    player.events.length = 0;

    // Spuren und Schneespray (auf Rails/Boxen kein Spray – Wunsch des Besitzers)
    this.tracks.update(player);
    this.spray.fromPlayer(dt, player);
    this.spray.update(dt);

    // Trick-System: Combo-Zeitfenster, Bremsen
    this.tricks.update(dt, player, c);
    for (const f of this.tricks.feed) {
      this.hud.feed(f);
      stats.trick(f);
      // Park-Aufgaben (Home-Karte «Challenges»)
      if (this.goals.park !== LINE.id) this.goals.setPark(LINE.id);
      const done = this.goals.check(f, this.tricks.total);
      if (done && this.hud.notify) this.hud.notify('Challenge', done, '');
      if (f.type === 'trick') audio.play('trick');
      else if (f.type === 'bank' && f.count > 1) audio.play('bank');
      else if (f.type === 'fail') audio.play('fail');
    }
    this.tricks.feed.length = 0;

    // Nach dem Ziel: Zielbereich. In die Talstation fahren oder E = Lift
    if (player.finished && this.phase === 'run') {
      this.phase = 'base';
      if (!this.tricks.noScore) stats.finishRun(LINE.id, this.tricks.total);
      // Für Party: Run im Ziel melden (bester Run der Session)
      const bt = this.tricks.bestTrick;
      if (!this.tricks.noScore) window.dispatchEvent(new CustomEvent('steezers:run', { detail: { lineId: LINE.id, score: this.tricks.total, bestTrick: bt ? bt.name : '' } }));
    }
    if (this.phase === 'base' && !player.finished) {
      // Nach dem Ziel gestürzt und zurückgesetzt: wieder normale Fahrt
      this.phase = 'run';
      this.hud.setLiftHint(false);
    }
    // Im Zielbereich: kurz ausrollen lassen, dann die Zusammenfassung
    if (this.phase === 'base' && !this._reported) {
      this._finishTimer += dt;
      const settled = player.state === 'ground' && player.speed < 4;
      if (this._finishTimer > 2.2 || (this._finishTimer > 0.8 && settled) || player.state === 'crash') {
        this._reported = true;
        this._reportRun(true);
        if (this.onFinish) this.onFinish(this.results());
      }
    }

    this._updateFade(dt);

    if (this.phase !== 'lift') {
      this.chase.update(dt, camera, player, settings.get('camDistance'), settings.get('camAngle'), settings.get('speedFx') !== false);
      this.replay.record(dt, camera);   // nach der Kamera: Replay-Kamera «Gameplay» = genau dieses Bild
      this.hud.update(player, this._nearRail(player), this.tricks, this);
    }
  }

  _updateFade(dt) {
    if (this._fadeDir !== 0) {
      this.fade += this._fadeDir * dt * 4;
      if (this.fade >= 1) {
        this.fade = 1;
        if (this._pending) this._pending();
        this._pending = null;
        this._fadeDir = -1;
      } else if (this.fade <= 0) {
        this.fade = 0;
        this._fadeDir = 0;
      }
    }
  }

  // ------------------------------------------------------------------------
  // Sessellift
  // ------------------------------------------------------------------------

  _startLift() {
    const lift = this.park.lift;
    this.phase = 'lift';
    this.liftT = 0;
    this.liftDur = lift.rideTime || THREE.MathUtils.clamp(lift.rideLength / 46, 18, 28);
    this._skipLock = 0.6; // derselbe Tastendruck soll nicht gleich überspringen
    this.player.enterLift();
    audio.ride(null);
    this.hud.showLiftSkip(LINE.name, () => { this._skipClick = true; });
    this._skipClick = false;
    this.liftChair = lift.makeChair();
    this.scene.add(this.liftChair);
    Object.assign(this._liftCam, { init: false, shot: 0, t: 0, blend: 1 });
  }

  _updateLift(dt, camera, c) {
    const lift = this.park.lift;
    this.liftT += dt;
    this._skipLock -= dt;
    const k = Math.min(1, this.liftT / this.liftDur);
    // Start knapp nach der Talstation, Ende kurz vor der Bergstation (dort wird abgeblendet)
    const u = 0.04 + 0.93 * (k * k * (3 - 2 * k));
    // Die ganze Bahn läuft mit: der Spieler sitzt in einem der Sessel
    lift.setRide(u);
    // Ton: Kabel summt, an jeder Stütze rattern die Rollen
    // (Stützen nur grob über die Strecke verteilt; nicht öfter als alle 3 s)
    const nPosts = (lift.debug && lift.debug.posts.length) || 8;
    const seg = Math.floor(u * (nPosts - 1) + 0.5);
    this._liftClack = (this._liftClack || 0) - dt;
    const pass = this._liftSeg !== undefined && seg !== this._liftSeg && this._liftClack <= 0;
    if (pass) this._liftClack = 3;
    audio.liftRide(true, pass);
    this._liftSeg = seg;
    const fr = lift.frameAt(u);
    const grip = (this._tmpGrip || (this._tmpGrip = new THREE.Vector3())).copy(fr.pos);
    this.liftChair.position.copy(grip);
    this.liftChair.rotation.y = fr.yaw;
    // leichtes Schaukeln
    this.liftChair.rotation.x = lift.type === 'elevator' ? 0 : Math.sin(this.liftT * 1.4) * 0.03;
    let seat;
    if (lift.type === 'elevator') {
      // Aufzug: steht in der Kabine, schaut auf die Stadt
      this.player.tbarAt(grip, this._up.set(0, 1, 0).clone(), fr.yaw, this.liftT, null);
      seat = grip.clone().add(this._up.set(0, 1, 0));
    } else if (lift.type === 'tbar') {
      // Schlepplift: Fahrer steht auf einer Hälfte des T-Bügels – Bügel hinter
      // den Oberschenkeln, die innere Hand hält die Stange
      const fx = grip.x + fr.dir.x * 0.14 + fr.outward.x * 0.3;
      const fz = grip.z + fr.dir.z * 0.14 + fr.outward.z * 0.3;
      const n = this._tmpN || (this._tmpN = new THREE.Vector3());
      const gy = this.player.groundAt(fx, fz, grip.y, n);
      const stemY = this.player.groundAt(grip.x, grip.z, grip.y, this._tmpN2 || (this._tmpN2 = new THREE.Vector3())) + TBAR_BAR_Y + 0.42;
      const stem = (this._tmpStem || (this._tmpStem = new THREE.Vector3())).set(grip.x, stemY, grip.z);
      this.player.tbarAt(new THREE.Vector3(fx, gy, fz), n, fr.yaw, this.liftT, stem);
      seat = new THREE.Vector3(fx, gy + 1.0, fz);
    } else {
      seat = grip.clone().add(new THREE.Vector3(0, -2.42, 0)).addScaledVector(fr.dir, 0.2);
      this.player.seatAt(seat, fr.yaw, this.liftT);
    }
    this.hud.setLiftProgress(k);

    // Kamera: fest am Sessel (kein Nachziehen), mehrere Einstellungen.
    // Wechselt alle paar Sekunden selbst, mit C / Y von Hand; weicher Übergang.
    const cam = this._liftCam;
    const SH = lift.shots || LIFT_SHOTS;
    cam.t += dt;
    if (c.cam) { cam.shot = (cam.shot + 1) % SH.length; cam.t = 0; cam.blend = 0; }
    else if (cam.t > LIFT_SHOT_TIME) { cam.shot = (cam.shot + 1) % SH.length; cam.t = 0; cam.blend = 0; }
    cam.blend = Math.min(1, cam.blend + dt / 0.8);
    const shotPos = (i, out) => {
      const o = SH[i];
      return out.copy(seat).addScaledVector(fr.dir, o.p[0]).addScaledVector(fr.outward, o.p[1]).add(this._up.set(0, o.p[2], 0));
    };
    const shotLook = (i, out) => {
      const o = SH[i];
      return out.copy(seat).addScaledVector(fr.dir, o.l[0]).addScaledVector(fr.outward, o.l[1]).add(this._up.set(0, o.l[2], 0));
    };
    const kb = cam.blend * cam.blend * (3 - 2 * cam.blend);
    const prev = (cam.shot + SH.length - 1) % SH.length;
    shotPos(cam.shot, cam.pos);
    shotLook(cam.shot, cam.look);
    if (kb < 1 && cam.init) {
      cam.pos.lerp(shotPos(prev, this._tmpA), 1 - kb);
      cam.look.lerp(shotLook(prev, this._tmpB), 1 - kb);
    }
    cam.init = true;
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    this.chase.focus.copy(grip);

    // Oben angekommen oder übersprungen: neuer Run am Start
    const skip = (this._skipLock <= 0 && c.skip) || this._skipClick;
    if ((k >= 1 || skip) && this._fadeDir <= 0) this._fadeThen(() => this._newRun());
  }

  _endLift() {
    if (this.liftChair) {
      this.scene.remove(this.liftChair);
      this.liftChair = null;
    }
    if (this.park.lift) this.park.lift.setRide(null);
    this._liftSeg = undefined;
    audio.liftRide(false);
    this.hud.hideLiftCard();
    this.hud.hideLiftSkip();
  }

  /** Steht eine Rail/Box direkt vor dem Fahrer? (für den Shift-Hinweis) */
  _nearRail(player) {
    if (player.state !== 'ground' && player.state !== 'air') return false;
    const d = player.d;
    return this.park.rails.some((r) => {
      const start = -r.a.z;
      return d > start - 22 && d < start + 1 && Math.abs(player.pos.x - r.a.x) < 4;
    });
  }

  /** Was gerade unter und um den Fahrer passiert – für die Fahrgeräusche */
  _soundState(player, dt) {
    const ground = player.state === 'ground';
    const d = player.d;
    // Tiefschnee: wie weit neben der Piste
    const deep = Math.max(0, Math.abs(player.pos.x - this.park.centerX(d)) - this.park.halfAt(d));
    // Umgebung: Publikum ab ~150 m vor dem Ziel, Liftkabel in der Nähe
    const crowd = THREE.MathUtils.smoothstep(d, LINE.finish - 160, LINE.finish - 10);
    this._liftNearT = (this._liftNearT || 0) - dt;
    if (this._liftNearT <= 0) {
      this._liftNearT = 0.3;
      this._liftNear = this._liftDistance(player.pos.x, d);
    }
    const B = player.butter;
    return {
      speed: player.speed,
      ground,
      skid: player.skid,
      brake: player.braking,
      edge: player.edge,
      deep,
      butter: B ? Math.min(1, B.press || 0) : 0,
      grab: player.state === 'air' ? player.grab : null,
      // Pop auf der Rail (railHopY): in der Luft kein Grind, erst beim Aufsetzen wieder
      rail: player.state === 'rail' && !(player.railHopY > 0.02) ? player.rail.kind : null,
      air: player.state === 'air',
      spin: player.state === 'air' ? player.spinVel : 0,
      flip: player.state === 'air' ? player.flipVel : 0,
      crowd,
      lift: 1 - THREE.MathUtils.smoothstep(this._liftNear, 8, 45),
      pole: player.poling && ground ? player.poleT : -1,
      space: 'open',
    };
  }

  _deepNow() {
    const p = this.player;
    return Math.max(0, Math.abs(p.pos.x - this.park.centerX(p.d)) - this.park.halfAt(p.d));
  }

  /** Abstand (m) zur Liftlinie (Seil zwischen den Stützen) */
  _liftDistance(x, d) {
    const posts = this.park.lift && this.park.lift.debug && this.park.lift.debug.posts;
    if (!posts || posts.length < 2) return 1e9;
    let best = 1e9;
    for (let i = 0; i < posts.length - 1; i++) {
      const a = posts[i].p;
      const b = posts[i + 1].p;
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((x - a.x) * abx + (d - a.y) * aby) / (abx * abx + aby * aby || 1)));
      best = Math.min(best, Math.hypot(a.x + abx * t - x, a.y + aby * t - d));
    }
    return best;
  }

  _onEvent(e) {
    this.tricks.onEvent(e);
    switch (e.type) {
      case 'crash':
        this.hud.setCrashReason(CRASH_TEXT[e.reason] || 'Crash');
        this.spray.burst(this.player.pos, this.player.vel, 10);
        this.chase.shake(0.6);
        audio.crash();
        break;
      case 'crashHit':
        // Körper prallt beim Sturz auf: Schnee spritzt, kurzer Ruck
        this.spray.burst(this.player.pos, this.player.vel, Math.min(10, 3 + e.impact * 1.5));
        this.chase.shake(Math.min(0.45, 0.1 + e.impact * 0.06));
        audio.land(Math.min(8, e.impact * 1.5));
        break;
      case 'land':
        if (!this.player.finished) {
          this.runAir = (this.runAir || 0) + (e.airTime || 0);
          if ((e.airTime || 0) > 0.6) this.runJumps = (this.runJumps || 0) + 1;
        }
        this.spray.burst(this.player.pos, this.player.vel, e.impact || 4);
        // Leichte Landungen federn weich. Wackeln bleibt harten Treffern vorbehalten.
        this.chase.shake(Math.min(0.4, Math.max(0, (e.impact || 0) - 5) / 24));
        this.chase.dip(0.05 + (e.impact || 0) * 0.03);
        audio.land(e.impact || 4, this._deepNow());
        break;
      case 'pop':
        audio.play('pop');
        break;
      case 'takeoff':
        audio.takeoff(this.player.speed, e.popped);
        break;
      case 'railHop':
        audio.play('pop');
        break;
      case 'railHopLand':
        audio.hit(e.kind);
        break;
      case 'finish':
        audio.finishLine();
        break;
      case 'railOn':
        audio.hit(e.kind);
        this.chase.dip(Math.min(0.18, 0.035 + e.impact * 0.018));
        break;
      case 'railOff':
        audio.railOff(e.kind);
        break;
      case 'railSwap':
        audio.swap(e.kind);
        break;
      case 'bonk':
        audio.bonk(this.player.speed);
        this.chase.shake(0.2);
        break;
      case 'crashOver':
        // Kein Abblenden (Wunsch des Besitzers): im selben Bild aufstehen und weiterfahren
        this.player.recover();
        break;
      case 'respawn':
        this.chase.snap();
        break;
      default:
        break;
    }
  }
}
