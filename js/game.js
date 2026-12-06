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

const sum = (list) => list.reduce((a, x) => a + (x.points || 0), 0);
import { ChaseCamera } from './camera.js';
import { Hud } from './hud.js';
import { TrickSystem } from './tricks.js';
import { settings } from './settings.js';
import { audio } from './audio.js';
import { stats } from './stats.js';

const CRASH_TEXT = { drehung: 'Under-rotated', flip: 'Over-flipped', aufprall: 'Too hard', balance: 'Slipped off', grab: 'Held the grab' };

// Kamera-Einstellungen auf dem Lift, relativ zum Sitz:
// p/l = [entlang Seil bergauf, nach aussen (weg von der Mastmitte), Höhe]

export class Game {
  constructor({ scene, park, onFinish }) {
    this.onFinish = onFinish;
    this.scene = scene;
    this.park = park;
    this.phase = 'run';      // 'run' | 'base'
    this._up = new THREE.Vector3();
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this.player = new Player(scene, park);
    this.player.setVisible(false);
    this.chase = new ChaseCamera(park);
    this.hud = new Hud(document.getElementById('hud'));
    this.tricks = new TrickSystem();
    this.replay = new Replay(this.player);
    this.active = false;
    this.paused = false;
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
  }

  stop() {
    // Run mittendrin verlassen (Hauptmenü): zählt als abgebrochen (halbe XP)
    if (this.phase === 'run') this._reportRun(false);
    this.active = false;
    audio.ride(null);
    this.player.setVisible(false);
    this.hud.hide();
  }

  /** Neu starten (aus dem Pausenmenü) */

  /** Session läuft noch (Zeit nicht abgelaufen) */
  get sessionLive() {
    return !!(this.session && this.session.left > 0 && !this._reported);
  }

  restart() {
    // Wunsch des Besitzers: eine laufende Session lässt sich nicht neu starten –
    // sie dauert max. 2 Min und ist dann vorbei. Danach (Ergebnis) = neue Session.
    // Line bergab (Hill Street): R in der Session = zurück nach oben, Punkte bleiben
    if (this.sessionLive && LINE.loopAt != null) { this.backToTop(); this.paused = false; return; }
    if (this.sessionLive) { this.hud.notify('Session', 'No restart – ride it out', ''); return; }
    if (this.session) this.startSession(this.session.total);
    else this._newRun();
    this.paused = false;
  }

  /** Line bergab: wieder oben starten (Session, Punkte und Line laufen weiter) */
  backToTop() {
    this._loopT = 0;
    this._goalHit = false;
    this._lapT = 0;
    this.player.reset(LINE.start);
    this.chase.snap();
    this.hud.notify(LINE.name || 'Line', 'Back to the top', '');
  }

  /** Werte für die Run-Karte im Pausenmenü */
  stats() {
    const t = this.tricks;
    return {
      sessionLive: this.sessionLive,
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
      session: this.session ? this.session.total : 0,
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
    if (!this.session) return;   // Free Skate zählt nicht (nur Sessions gehen in die Rangliste)
    const t = this.tricks;
    const score = Math.round(t.total || 0);
    if (!finished && score <= 0) return;   // nichts gefahren: nichts zu melden
    this._xpSent = true;
    window.dispatchEvent(new CustomEvent('steezers:runEnd', {
      detail: { lineId: LINE.id, score, finished, newBest: finished && t.total > t.prevBest && t.total > 0 },
    }));
  }

  _newRun() {
    // Beginnt ein neuer Run während der Fahrt, zählt der alte als abgebrochen.
    if (this.phase === 'run') this._reportRun(false);
    this._xpSent = false;
    window.dispatchEvent(new CustomEvent('steezers:runStart'));   // Zähler "Runs started" (main.js)
    stats.jump();
    this.phase = 'run';
    this.session = null;     // Free Skate, bis man im Pausenmenü eine Session startet
    this.runTime = 0;
    this.runTop = 0;
    this.runAir = 0;
    this.runJumps = 0;
    this._reported = false;
    this._finishTimer = 0;
    this._goalHit = false;
    this._lapT = 0;
    this.player.reset(LINE.start);
    this.player.events.length = 0;
    this.tricks.reset();
    this.replay.clear();
    this.hud.resetScore();
    this.chase.snap();
    this._finishTimer = 0;
  }

  /**
   * Session (Pausenmenü «Start session»): neuer Run mit Zeitlimit. Am Ende
   * Ergebnis-Screen und Rangliste. Ohne Session fährt man Free Skate.
   */
  startSession(sec = 120) {
    if (this.sessionLive) return;
    this._newRun();
    this.session = { left: sec, total: sec };
    this.paused = false;
    this.hud.notify('Session', `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} · go`, '');
  }

  /** Ergebnis → Free skate: ohne Zeit weiterfahren */
  freeSkate() {
    this.session = null;
    this._newRun();
    this.paused = false;
  }

  _endSession() {
    this.session.left = 0;
    this.phase = 'base';
    this.tricks.onEvent({ type: 'finish' });
    for (const f of this.tricks.feed) this.hud.feed(f);
    this.tricks.feed.length = 0;
    if (!this.tricks.noScore) {
      stats.finishRun(LINE.id, this.tricks.total);
      const bt = this.tricks.bestTrick;
      window.dispatchEvent(new CustomEvent('steezers:run', { detail: { lineId: LINE.id, score: this.tricks.total, bestTrick: bt ? bt.name : '' } }));
    }
    this._reported = true;
    this._reportRun(true);
    if (this.onFinish) this.onFinish(this.results());
  }

  /**
   * Admin: an eine Stelle der Map teleportieren (d, Tempo, seitlich zur
   * Pistenmitte). Der Run zählt danach nicht mehr (kein Bestwert, keine XP).
   */
  teleport(d, speed = 8, lane = 0) {
    this.phase = 'run';
    this._finishTimer = 0;
    this.player.reset(d, speed, lane);
    this.player.events.length = 0;
    this.tricks.reset();
    this.tricks.noScore = true;
    this._xpSent = true;   // keine XP für diesen Run
    this.chase.snap();
  }

  update(dt, camera, controls) {
    const player = this.player;

    if (controls.restartTap) this.restart();

    let c = controls;
    // Physik in festen kleinen Schritten (max. 1/120 s): gleiches Fahrgefühl
    // bei 30 wie bei 144 FPS, und stabile Landungen auch bei Rucklern.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      player.update(h, c);
      if (i === 0 && (c.respawn || c.jumpTap || c.flipTap || c.carryTap)) {
        c = { ...c, respawn: false, jumpTap: false, flipTap: null, carryTap: false };
      }
    }
    // Figur einmal pro Bild (nach der Physik)
    player.updateVisual(dt, c);
    if (this.session && this.phase === 'run' && !this._reported) {
      this.session.left -= dt;
      if (this.session.left <= 0) { this._endSession(); return; }
    }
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

    // Trick-System: Combo-Zeitfenster, Bremsen
    this.tricks.update(dt, player, c);
    for (const f of this.tricks.feed) {
      this.hud.feed(f);
      stats.trick(f);
      if (f.type === 'trick') audio.play('trick');
      else if (f.type === 'bank' && f.count > 1) audio.play('bank');
      else if (f.type === 'fail') audio.play('fail');
    }
    this.tricks.feed.length = 0;

    // Line bergab: unten (hinter loopAt) kurz stehen = zurück nach oben
    if (LINE.loopAt != null && player.state === 'ground' && player.d > LINE.loopAt && !this._reported) {
      this._loopT = player.speed < 1.2 ? (this._loopT || 0) + dt : 0;
      if (this._loopT > 1.2) this.backToTop();
    } else this._loopT = 0;

    // Line-Maps mit Ziel (LINE.goal, Wunsch des Besitzers für Ranked): Session endet
    // im Ziel (Ergebnis + Rangliste), Free Skate zeigt nur die Zeit von oben bis ins Ziel
    if (LINE.goal != null && !this._reported) {
      this._lapT = (this._lapT || 0) + dt;
      if (!this._goalHit && player.d > LINE.goal && player.state !== 'crash' && player.state !== 'walk') {
        this._goalHit = true;
        const t = this._lapT;
        const time = `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
        audio.play('finish');
        if (this.sessionLive) {
          this.hud.notify('Finish', time, '');
          this._endSession();
          return;
        }
        this.hud.notify('Finish', `${time} · free skate`, '');
      } else if (this._goalHit && player.d < LINE.goal - 30) this._goalHit = false;   // wieder oben
      // Free Skate: kurz nach dem Ziel automatisch wieder oben (LINE.goalReturn s)
      if (this._goalHit && LINE.goalReturn && !this.sessionLive) {
        this._goalT = (this._goalT || 0) + dt;
        if (this._goalT > LINE.goalReturn) this.backToTop();
      } else this._goalT = 0;
    }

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


    this.chase.update(dt, camera, player, settings.get('camDistance'), settings.get('camAngle'), settings.get('speedFx') !== false);
    this.replay.record(dt, camera);   // nach der Kamera: Replay-Kamera «Gameplay» = genau dieses Bild
    this.hud.update(player, this._nearRail(player), this.tricks, this);
  }

  /** Steht eine Rail/Box direkt vor dem Fahrer? (für den Shift-Hinweis) */
  _nearRail(player) {
    if (player.state !== 'ground' && player.state !== 'air') return false;
    const d = player.d;
    return this.park.rails.some((r) => {
      if (r.coping) return false;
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
      space: 'open',
    };
  }

  _deepNow() {
    const p = this.player;
    return Math.max(0, Math.abs(p.pos.x - this.park.centerX(p.d)) - this.park.halfAt(p.d));
  }


  _onEvent(e) {
    this.tricks.onEvent(e);
    switch (e.type) {
      case 'crash':
        this.hud.setCrashReason(CRASH_TEXT[e.reason] || 'Crash');
        this.chase.shake(0.6);
        audio.crash();
        break;
      case 'crashHit':
        // Körper prallt beim Sturz auf: Schnee spritzt, kurzer Ruck
        this.chase.shake(Math.min(0.45, 0.1 + e.impact * 0.06));
        audio.land(Math.min(8, e.impact * 1.5));
        break;
      case 'land':
        if (!this.player.finished) {
          this.runAir = (this.runAir || 0) + (e.airTime || 0);
          if ((e.airTime || 0) > 0.6) this.runJumps = (this.runJumps || 0) + 1;
        }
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
