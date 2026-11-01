// ==========================================================================
// soundtrack.js – Steezers-Soundtrack (läuft für alle, ohne Konto)
//
// Die Songs liegen in assets/music/ und stehen unten in TRACKS. Nur Musik
// eintragen, die frei verwendet werden darf (CC0 / Public Domain oder mit
// Lizenz für Spiele) – Titel, Künstler und Lizenz werden im Spiel angezeigt.
// Musik läuft im Menü, auf dem Lift und beim Fahren, gemischt (Shuffle).
// M = Musik an/aus, N = nächster Song.
// ==========================================================================

import { settings } from './settings.js';

/** { file, title, artist, license } – file relativ zu assets/music/ */
export const TRACKS = [];

class Soundtrack {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.order = [];
    this.index = -1;
    this.started = false;
    this.duck = 1;
    this.listeners = new Set();
    this.audio.addEventListener('ended', () => this.next());
    this.audio.addEventListener('error', () => { if (this.started) setTimeout(() => this.next(), 500); });
    settings.subscribe(() => this._applyVolume());
  }

  get available() { return TRACKS.length > 0; }
  get enabled() { return settings.get('musicOn') !== false; }
  get current() { return this.index >= 0 ? TRACKS[this.order[this.index]] : null; }
  get playing() { return !this.audio.paused; }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  _emit(changed = false) { for (const fn of this.listeners) fn(this, changed); }

  _shuffle() {
    const a = TRACKS.map((_, i) => i);
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    // nicht zweimal derselbe Song hintereinander
    if (this.order.length && a[0] === this.order[this.order.length - 1] && a.length > 1) [a[0], a[1]] = [a[1], a[0]];
    this.order = a;
  }

  /** Beim ersten Klick/Tastendruck starten (Browser erlauben vorher kein Abspielen) */
  start() {
    if (this.started || !this.available || !this.enabled) return;
    this.started = true;
    this.next();
  }

  next() {
    if (!this.available) return;
    this.index++;
    if (this.index >= this.order.length) {
      this._shuffle();
      this.index = 0;
    }
    this.audio.src = `assets/music/${this.current.file}`;
    this._applyVolume();
    if (this.enabled) this.audio.play().catch(() => {});
    this._emit(true);
  }

  /** M: Musik an/aus (wird gespeichert) */
  toggle() {
    if (!this.available) return;
    const on = !this.enabled;
    settings.set('musicOn', on);
    if (on) {
      if (!this.started) this.start();
      else this.audio.play().catch(() => {});
    } else {
      this.audio.pause();
    }
    this._emit(false);
  }

  /** 1 = Menü, < 1 beim Fahren (etwas leiser, damit Effekte hörbar bleiben) */
  setDuck(k) {
    if (Math.abs(k - this.duck) < 0.01) return;
    this.duck = k;
    this._applyVolume();
  }

  _applyVolume() {
    const v = (settings.get('music') ?? 0.6) * (settings.get('master') ?? 0.8) * this.duck;
    this.audio.volume = Math.max(0, Math.min(1, v));
    if (!this.enabled && !this.audio.paused) this.audio.pause();
  }
}

export const soundtrack = new Soundtrack();
