// ==========================================================================
// game.js – ein Run im Park
// Ablauf: Fahrt → Ziel → Zielbereich (in die Talstation fahren oder E) →
// Liftfahrt mit Karte der letzten Fahrt (Leertaste überspringt) → oben
// startet der nächste Run.
// Verbindet Fahrer, Verfolgerkamera, Trick-System und HUD.
// Am Ende des Runs meldet er die Ergebnisse (onFinish) für den Ergebnis-Screen.
// ==========================================================================

import * as THREE from 'three';
import { LINE } from './park.js';
import { Player } from './player.js';
import { ChaseCamera } from './camera.js';
import { Hud } from './hud.js';
import { TrickSystem } from './tricks.js';
import { SkiTracks, SnowSpray } from './effects.js';
import { settings } from './settings.js';
import { audio } from './audio.js';

const CRASH_TEXT = { drehung: 'Under-rotated', flip: 'Over-flipped', aufprall: 'Too hard', balance: 'Slipped off', grab: 'Held the grab' };

export class Game {
  constructor({ scene, park, onFinish }) {
    this.onFinish = onFinish;
    this.scene = scene;
    this.park = park;
    this.phase = 'run';      // 'run' | 'base' (Zielbereich) | 'lift'
    this.liftT = 0;
    this.liftChair = null;
    this._liftCam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false };
    this.player = new Player(scene, park);
    this.player.setVisible(false);
    this.chase = new ChaseCamera(park);
    this.hud = new Hud(document.getElementById('hud'));
    this.tricks = new TrickSystem();
    this.tracks = new SkiTracks(scene);
    this.spray = new SnowSpray(scene);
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
    this._endLift();
    this.active = false;
    audio.ride(null);
    this.player.setVisible(false);
    this.hud.hide();
    this.fade = 0;
  }

  /** Neu starten (aus dem Pausenmenü) */
  restart() {
    this._newRun();
    this.fade = 0;
    this._fadeDir = 0;
    this.paused = false;
  }

  /** Werte für die Run-Karte im Pausenmenü */
  stats() {
    const t = this.tricks;
    return {
      score: t.total,
      combo: t.combo ? t.combo.pot : 0,
      mult: t.multiplier,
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
      trickCount: t.tricks.filter((x) => x.quality !== 'fail' && x.quality !== 'bank').length,
      falls: t.tricks.filter((x) => x.quality === 'fail').length,
      maxMult: t.maxMult,
      bestTrick: t.bestTrick ? `${t.bestTrick.name} · ${t.bestTrick.points}` : null,
      time: this.runTime,
    };
  }

  _newRun() {
    this._endLift();
    this.phase = 'run';
    this.hud.setLiftHint(false);
    this.runTime = 0;
    this.player.reset(LINE.start);
    this.player.events.length = 0;
    this.tricks.reset();
    this.tracks.clear();
    this.hud.resetScore();
    this.chase.snap();
    this._finishTimer = 0;
  }

  /** Blende rein, Aktion ausführen, Blende raus */
  _fadeThen(action) {
    if (this._fadeDir > 0) return;
    this._fadeDir = 1;
    this._pending = action;
  }

  update(dt, camera, controls) {
    const player = this.player;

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
    if (!player.finished) this.runTime += dt;

    // Fahrgeräusche folgen dem Fahrer
    audio.ride({
      speed: player.speed,
      ground: player.state === 'ground',
      skid: Math.max(player.skid, player.braking),
      rail: player.state === 'rail' ? player.rail.kind : null,
      air: player.state === 'air',
    });

    for (const e of player.events) this._onEvent(e);
    player.events.length = 0;

    // Spuren und Schneespray (auf Rails/Boxen stäubt etwas Schnee von den Ski)
    this.tracks.update(player);
    this.spray.fromPlayer(dt, player);
    if (player.state === 'rail' && Math.random() < dt * 25) {
      this.spray.emit(player.pos, player.vel.clone().multiplyScalar(0.3), 2, 0.8, 0.6);
    }
    this.spray.update(dt);

    // Trick-System: Combo-Zeitfenster, Bremsen
    this.tricks.update(dt, player, c);
    for (const f of this.tricks.feed) {
      this.hud.feed(f);
      if (f.type === 'trick') audio.play('trick');
      else if (f.type === 'bank' && f.count > 1) audio.play('bank');
      else if (f.type === 'fail') audio.play('fail');
      else if (f.type === 'finish') audio.play('finish');
    }
    this.tricks.feed.length = 0;

    // Nach dem Ziel: Zielbereich. In die Talstation fahren oder E = Lift
    if (player.finished && this.phase === 'run') this.phase = 'base';
    if (this.phase === 'base' && !player.finished) {
      // Nach dem Ziel gestürzt und zurückgesetzt: wieder normale Fahrt
      this.phase = 'run';
      this.hud.setLiftHint(false);
    }
    if (this.phase === 'base') {
      const lift = this.park.lift;
      const near = Math.hypot(player.pos.x - lift.zone.x, player.pos.z - lift.zone.z) < lift.zoneRadius;
      this.hud.setLiftHint(player.state !== 'crash');
      if ((near || c.lift) && player.state !== 'crash' && player.state !== 'air') {
        // Kurz abblenden, dann sitzt man schon im Sessel ausserhalb der Station
        this.phase = 'toLift';
        this.hud.setLiftHint(false);
        this._fadeThen(() => this._startLift());
      }
    }

    this._updateFade(dt);

    if (this.phase !== 'lift') {
      this.chase.update(dt, camera, player, settings.get('camDistance'));
      this.hud.update(player, this._nearRail(player), this.tricks);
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
    this.liftDur = THREE.MathUtils.clamp(lift.rideLength / 46, 18, 28);
    this._skipLock = 0.6; // derselbe Tastendruck soll nicht gleich überspringen
    this.player.enterLift();
    audio.ride(null);
    this.hud.showLiftCard(this.results(), LINE.name);
    this.liftChair = new THREE.Mesh(lift.chairGeo, lift.chairMat);
    this.liftChair.castShadow = true;
    this.liftChair.rotation.y = lift.yaw;
    this.scene.add(this.liftChair);
    this._liftCam.init = false;
  }

  _updateLift(dt, camera, c) {
    const lift = this.park.lift;
    this.liftT += dt;
    this._skipLock -= dt;
    const k = Math.min(1, this.liftT / this.liftDur);
    // Start knapp nach der Talstation, Ende kurz vor der Bergstation (dort wird abgeblendet)
    const u = 0.04 + 0.93 * (k * k * (3 - 2 * k));
    const grip = lift.rideAt(u, this._tmpGrip || (this._tmpGrip = new THREE.Vector3()));
    this.liftChair.position.copy(grip);
    // leichtes Schaukeln
    this.liftChair.rotation.x = Math.sin(this.liftT * 1.4) * 0.03;
    const seat = grip.clone().add(new THREE.Vector3(0, -2.42, 0)).addScaledVector(lift.dir, 0.2);
    this.player.seatAt(seat, lift.yaw, this.liftT);
    lift.setHidden(grip);
    this.hud.setLiftProgress(k);

    // Kamera: schräg vor dem Sessel, Blick zurück bergab – man sieht den Fahrer
    // von vorne und hinter ihm den Park mit den Features.
    const side = new THREE.Vector3(-lift.dir.z, 0, lift.dir.x);
    const toPark = Math.sign(side.dot(new THREE.Vector3(this.park.centerX(-grip.z) - grip.x, 0, 0))) || 1;
    const wantPos = seat.clone().addScaledVector(side, -toPark * 5).addScaledVector(lift.dir, 6.5).add(new THREE.Vector3(0, 1.4, 0));
    const wantLook = seat.clone().addScaledVector(side, toPark * 7).addScaledVector(lift.dir, -14).add(new THREE.Vector3(0, -6, 0));
    const cam = this._liftCam;
    if (!cam.init) {
      cam.pos.copy(wantPos);
      cam.look.copy(wantLook);
      cam.init = true;
    }
    const a = 1 - Math.exp(-dt * 4);
    cam.pos.lerp(wantPos, a);
    cam.look.lerp(wantLook, a);
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    this.chase.focus.copy(grip);

    // Oben angekommen oder übersprungen: neuer Run am Start
    const skip = this._skipLock <= 0 && c.skip;
    if ((k >= 1 || skip) && this._fadeDir <= 0) this._fadeThen(() => this._newRun());
  }

  _endLift() {
    if (this.liftChair) {
      this.scene.remove(this.liftChair);
      this.liftChair = null;
    }
    if (this.park.lift) this.park.lift.setHidden(null);
    this.hud.hideLiftCard();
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

  _onEvent(e) {
    this.tricks.onEvent(e);
    switch (e.type) {
      case 'crash':
        this.hud.setCrashReason(CRASH_TEXT[e.reason] || 'Crash');
        this.spray.burst(this.player.pos, this.player.vel, 10);
        this.chase.shake(0.6);
        audio.play('crash');
        break;
      case 'land':
        this.spray.burst(this.player.pos, this.player.vel, e.impact || 4);
        this.chase.shake(Math.min(0.5, (e.impact || 0) / 25));
        this.chase.dip((e.impact || 0) * 0.035);
        audio.land(e.impact || 4);
        break;
      case 'pop':
        audio.play('pop');
        break;
      case 'railOn':
        audio.play('railOn');
        break;
      case 'crashOver':
        // Kurz abblenden, dann am letzten Feature neu
        this._fadeThen(() => this.player.respawn());
        break;
      case 'respawn':
        this.chase.snap();
        break;
      default:
        break;
    }
  }
}
