// ==========================================================================
// game.js – ein Run im Park
// Verbindet Fahrer, Verfolgerkamera, Trick-System und HUD.
// Pausemenü und Ergebnis-Screen folgen in Schritt 05.
// ==========================================================================

import { LINE } from './park.js';
import { Player } from './player.js';
import { ChaseCamera } from './camera.js';
import { Hud } from './hud.js';
import { TrickSystem } from './tricks.js';
import { SkiTracks, SnowSpray } from './effects.js';
import { settings } from './settings.js';

const CRASH_TEXT = { drehung: 'Under-rotated', flip: 'Over-flipped', aufprall: 'Too hard', balance: 'Slipped off', grab: 'Held the grab' };

export class Game {
  constructor({ scene, park }) {
    this.park = park;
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
    this.active = false;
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

  _newRun() {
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

    // Während der Blende keine Eingaben
    const c = this._fadeDir > 0 ? { ...controls, steer: 0, pitch: 0, jump: false, grab: null, respawn: false } : controls;
    player.update(dt, c);

    for (const e of player.events) this._onEvent(e);
    player.events.length = 0;

    // Spuren und Schneespray
    this.tracks.update(player);
    this.spray.fromPlayer(dt, player);
    this.spray.update(dt);

    // Trick-System: Combo-Zeitfenster, Bremsen
    this.tricks.update(dt, player, c);
    for (const f of this.tricks.feed) this.hud.feed(f);
    this.tricks.feed.length = 0;

    // Nach dem Ziel ausrollen lassen, dann oben neu starten
    // (Ergebnis-Screen folgt in Schritt 05)
    if (player.finished) {
      this._finishTimer += dt;
      if (this._finishTimer > 4.5 || (this._finishTimer > 3 && player.speed < 2)) {
        this._finishTimer = -999;
        this._fadeThen(() => this._newRun());
      }
    }

    // Blende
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

    this.chase.update(dt, camera, player, settings.get('camDistance'));
    this.hud.update(player, this._nearRail(player), this.tricks);
  }

  /** Steht eine Rail/Box direkt vor dem Fahrer? (für den Shift-Hinweis) */
  _nearRail(player) {
    if (player.state !== 'ground' && player.state !== 'air') return false;
    const d = player.d;
    return this.park.rails.some((r) => {
      const start = -r.a.z;
      return d > start - 22 && d < start + 1 && Math.abs(player.pos.x) < 4;
    });
  }

  _onEvent(e) {
    this.tricks.onEvent(e);
    switch (e.type) {
      case 'crash':
        this.hud.setCrashReason(CRASH_TEXT[e.reason] || 'Sturz');
        this.spray.burst(this.player.pos, this.player.vel, 10);
        break;
      case 'land':
        this.spray.burst(this.player.pos, this.player.vel, e.impact || 4);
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
