// ==========================================================================
// music-ui.js – Musik-Seite (Spotify) und Mini-Player im Dock / beim Fahren
// ==========================================================================

import { spotify } from './spotify.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const time = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class MusicView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.dockEl = document.getElementById('dock-music');
    this.npEl = document.getElementById('np');   // Einblendung beim Fahren
    this._npTimer = 0;
    this._lastUri = null;
    spotify.subscribe(() => this._changed());
    this._changed();
    // Fortschrittsbalken weiterlaufen lassen
    setInterval(() => this._tick(), 500);
  }

  $(sel) { return this.el.querySelector(sel); }

  refresh() {
    this.render();
    if (spotify.connected && !spotify.playlists) spotify.loadPlaylists();
  }

  _changed() {
    if (!this.el.hidden) this.render();
    this._renderDock();
    // Neuer Titel: beim Fahren kurz einblenden
    const n = spotify.now;
    if (n && n.uri !== this._lastUri) {
      this._lastUri = n.uri;
      if (!n.paused) this.flash();
    }
  }

  /** Mini-Anzeige im Dock (unten) */
  _renderDock() {
    const d = this.dockEl;
    if (!d) return;
    const n = spotify.now;
    d.classList.toggle('is-playing', !!(n && !n.paused));
    d.querySelector('.dock__music-label').textContent = n ? n.title : 'Music';
  }

  /** Beim Fahren: Titel unten rechts für ein paar Sekunden zeigen */
  flash(ms = 5000) {
    const n = spotify.now;
    const el = this.npEl;
    if (!el || !n || !this.menu.inGame) return;   // im Menü zeigt das Dock den Titel
    el.querySelector('.np__cover').style.backgroundImage = n.cover ? `url("${n.cover}")` : '';
    el.querySelector('.np__title').textContent = n.title;
    el.querySelector('.np__artist').textContent = n.paused ? 'Paused' : n.artist;
    el.classList.add('is-on');
    clearTimeout(this._npTimer);
    this._npTimer = setTimeout(() => el.classList.remove('is-on'), ms);
  }

  _tick() {
    if (this.el.hidden || !spotify.now) return;
    const bar = this.$('#mu-bar');
    if (!bar) return;
    const n = spotify.now;
    const pos = spotify.position();
    bar.style.setProperty('--p', `${n.duration ? (pos / n.duration) * 100 : 0}%`);
    const t = this.$('#mu-time');
    if (t) t.textContent = `${time(pos)} / ${time(n.duration)}`;
  }

  render() {
    const body = this.$('#mu-body');
    const right = this.$('#mu-lists');
    if (!spotify.configured) {
      body.innerHTML = `<p class="acc__lead">Music is switching on soon. Then you can connect Spotify and listen to your own playlists in the lobby and while you ride.</p>`;
      right.innerHTML = '';
      return;
    }
    if (!spotify.connected) {
      body.innerHTML = `
        <p class="acc__lead">Connect Spotify and listen to your own music in the lobby, on the lift and while you ride. Playing music in the game needs Spotify Premium.</p>
        ${spotify.error ? `<p class="acc__msg mono is-bad">${esc(spotify.error)}</p>` : ''}
        <button class="menu__item card card--ride card--small mu__connect" data-action="mu-connect">
          <span class="card__title">Connect Spotify</span>
          <span class="card__meta mono">Log in once · stays connected</span>
          <span class="card__arrow" aria-hidden="true">↗</span>
        </button>`;
      right.innerHTML = '';
      return;
    }

    const p = spotify.profile;
    const n = spotify.now;
    const status = !p ? 'Connecting …'
      : !p.premium ? 'Spotify Free: music plays on your other device – Premium plays it right here.'
        : spotify.ready ? 'Ready – pick a playlist.' : 'Starting the player …';
    body.innerHTML = `
      <div class="mu__user mono"><span class="mu__dot${spotify.ready ? ' is-on' : ''}"></span>${esc(p ? p.name : '')}<span class="mu__status">${esc(status)}</span></div>
      ${spotify.error ? `<p class="acc__msg mono is-bad">${esc(spotify.error)}</p>` : ''}
      <div class="mu__now${n ? '' : ' is-empty'}">
        <span class="mu__cover"${n && n.cover ? ` style="background-image:url('${esc(n.cover)}')"` : ''}></span>
        <span class="mu__meta">
          <b class="mu__title">${n ? esc(n.title) : 'Nothing playing'}</b>
          <span class="mu__artist mono">${n ? esc(n.artist) : 'Pick a playlist on the right'}</span>
          <span class="mu__bar" id="mu-bar"><i></i></span>
          <span class="mu__time mono" id="mu-time"></span>
        </span>
      </div>
      <div class="mu__ctrl">
        <button class="menu__item chip" data-action="mu-prev" aria-label="Previous">⏮</button>
        <button class="menu__item chip chip--ok mu__play" data-action="mu-toggle" aria-label="Play or pause">${n && !n.paused ? '❚❚ Pause' : '▶ Play'}</button>
        <button class="menu__item chip" data-action="mu-next" aria-label="Next">⏭</button>
        ${n && !n.here && spotify.ready ? '<button class="menu__item chip" data-action="mu-take">Play here</button>' : ''}
      </div>
      <p class="mu__keys mono">While riding: <b>M</b> play / pause · <b>N</b> next song</p>
      <button class="menu__item chip chip--small mu__out" data-action="mu-disconnect">Disconnect Spotify</button>`;

    const lists = spotify.playlists;
    right.innerHTML = `
      <h3 class="mu__head mono">Your playlists</h3>
      <ul class="mu__grid">
        <li><button class="menu__item mu__pl" data-action="mu-play" data-uri="liked"${spotify.ready ? '' : ' disabled'}>
          <span class="mu__pl-cover mu__pl-cover--liked">♥</span><span class="mu__pl-name">Liked Songs</span></button></li>
        ${(lists || []).map((pl) => `
        <li><button class="menu__item mu__pl" data-action="mu-play" data-uri="${esc(pl.uri)}"${spotify.ready ? '' : ' disabled'}>
          <span class="mu__pl-cover"${pl.cover ? ` style="background-image:url('${esc(pl.cover)}')"` : ''}></span>
          <span class="mu__pl-name">${esc(pl.name)}</span><span class="mu__pl-count mono">${pl.count} songs</span></button></li>`).join('')}
      </ul>
      ${lists === null ? '<p class="mono mu__hint">Loading playlists …</p>' : ''}
      ${p && !p.premium ? '<p class="mono mu__hint">Playlists can be started in the game with Spotify Premium.</p>' : ''}`;
    this._tick();
  }

  /** Aktionen (data-action beginnt mit mu-) */
  async action(action, el) {
    switch (action) {
      case 'mu-connect': spotify.connect(); return true;
      case 'mu-disconnect': spotify.disconnect(); return true;
      case 'mu-toggle': await spotify.toggle(); return true;
      case 'mu-next': await spotify.next(); return true;
      case 'mu-prev': await spotify.prev(); return true;
      case 'mu-take': await spotify.takeOver(); return true;
      case 'mu-play': {
        const ok = await spotify.playContext(el.dataset.uri);
        if (!ok) { spotify.error = 'Could not start that playlist.'; this.render(); }
        return true;
      }
      default: return false;
    }
  }
}
