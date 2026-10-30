// ==========================================================================
// game.js – ein Run im Park
// Verbindet Fahrer, Verfolgerkamera und HUD. Pausemenü, Trick-System und
// Ergebnis-Screen hängen sich in den Schritten 04/05 hier ein.
// ==========================================================================

import { LINE } from './park.js';
import { Player } from './player.js';
import { ChaseCamera } from './camera.js';
import { Hud } from './hud.js';
import { settings } from './settings.js';

const GRAB_NAMES = { mute: 'Mute', safety: 'Safety', japan: 'Japan', tail: 'Tail' };
const CRASH_TEXT = { drehung: 'Verdreht', flip: 'Überdreht', aufprall: 'Zu hart', balance: 'Abgerutscht' };

export class Game {
  constructor({ scene, park }) {
    this.park = park;
    this.player = new Player(scene, park);
    this.player.setVisible(false);
    this.chase = new ChaseCamera(park);
    this.hud = new Hud(document.getElementById('hud'));
    this.active = false;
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
    this.player.reset(LINE.start);
    this.player.events.length = 0;
    this.player.setVisible(true);
    this.chase.snap();
    this.hud.show();
    this.fade = 0;
    this._fadeDir = 0;
    this._finishTimer = 0;
  }

  stop() {
    this.active = false;
    this.player.setVisible(false);
    this.hud.hide();
    this.fade = 0;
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

    // Nach dem Ziel ausrollen lassen, dann oben neu starten
    if (player.finished) {
      this._finishTimer += dt;
      if (this._finishTimer > 3.2 || (this._finishTimer > 1.2 && player.speed < 2)) {
        this._finishTimer = -999;
        this._fadeThen(() => {
          player.reset(LINE.start);
          this.chase.snap();
        });
      }
    }

    // Blende
    if (this._fadeDir !== 0) {
      this.fade += this._fadeDir * dt * 4;
      if (this.fade >= 1) {
        this.fade = 1;
        if (this._pending) this._pending();
        this._pending = null;
        this._finishTimer = 0;
        this._fadeDir = -1;
      } else if (this.fade <= 0) {
        this.fade = 0;
        this._fadeDir = 0;
      }
    }

    this.chase.update(dt, camera, player, settings.get('camDistance'));
    this.hud.update(player, this._nearRail(player));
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
    switch (e.type) {
      case 'land': {
        // Vorläufige Anzeige bis zum Trick-System (Schritt 04)
        const parts = [];
        if (e.wasSwitch) parts.push('Switch');
        if (e.flips > 0) parts.push(e.flips > 1 ? `${e.flips}x Frontflip` : 'Frontflip');
        if (e.flips < 0) parts.push(e.flips < -1 ? `${-e.flips}x Backflip` : 'Backflip');
        if (e.spin >= 180) parts.push(String(e.spin));
        if (e.grab) parts.push(GRAB_NAMES[e.grab]);
        if (parts.length && (parts.length > 1 || !e.wasSwitch || e.spin > 0)) this.hud.flash(parts.join(' '));
        break;
      }
      case 'crash':
        this.hud.flash(CRASH_TEXT[e.reason] || 'Sturz', true);
        break;
      case 'railOff':
        if (e.clean && e.time > 0.25) {
          const name = e.orient ? 'Boardslide' : '50-50';
          this.hud.flash(`${e.switch ? 'Switch ' : ''}${name} ${e.kind === 'box' ? 'Box' : 'Rail'}`);
        }
        break;
      case 'crashOver':
        // Kurz abblenden, dann am letzten Feature neu
        this._fadeThen(() => this.player.respawn());
        break;
      case 'respawn':
        this.chase.snap();
        break;
      case 'finish':
        this.hud.flash('Ziel');
        break;
      default:
        break;
    }
  }
}
