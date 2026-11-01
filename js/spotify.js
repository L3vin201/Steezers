// ==========================================================================
// spotify.js – eigene Musik über Spotify (im Menü, in der Lobby, beim Fahren)
//
// Anmeldung: Authorization Code mit PKCE (kein Server nötig). Die Client ID
// steht in config.js; die Redirect-URI (Adresse des Spiels) muss im Spotify
// Developer Dashboard eingetragen sein.
// Abspielen: Spotify Web Playback SDK – das Spiel wird selbst zu einem
// Spotify-Gerät ("Steezers"). Das geht nur mit Spotify Premium; ohne Premium
// zeigt das Spiel an, was auf einem anderen Gerät läuft.
// ==========================================================================

import { SPOTIFY_CLIENT_ID } from './config.js';
import { settings } from './settings.js';

const TOKEN_KEY = 'steezers.spotify.v1';
const VERIFIER_KEY = 'steezers.spotify.verifier';
const SCOPES = [
  'streaming', 'user-read-email', 'user-read-private',
  'user-read-playback-state', 'user-modify-playback-state',
  'playlist-read-private', 'playlist-read-collaborative', 'user-library-read',
].join(' ');
const API = 'https://api.spotify.com/v1';

const redirectUri = () => window.location.origin + window.location.pathname;

function store(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (err) { /* privates Fenster: nur diese Sitzung */ }
}
function load(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (err) { return null; }
}

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function randomString(n = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const v = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(v, (x) => chars[x % chars.length]).join('');
}
async function challengeOf(verifier) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

class SpotifyService {
  constructor() {
    this.configured = !!SPOTIFY_CLIENT_ID;
    this.token = load(TOKEN_KEY);          // { access, refresh, expires }
    this.profile = null;                   // { name, premium }
    this.deviceId = null;
    this.player = null;
    this.ready = false;                    // SDK-Gerät bereit
    this.playlists = null;
    this.error = '';
    // Aktueller Titel: { title, artist, cover, uri, paused, position, duration, at }
    this.now = null;
    this.listeners = new Set();
    this._volume = 1;
    this._pollTimer = 0;
  }

  get connected() { return !!(this.token && this.token.refresh); }
  get canPlay() { return this.connected && this.ready; }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  _emit() { for (const fn of this.listeners) fn(this); }

  // ------------------------------------------------------------------------
  // Anmeldung
  // ------------------------------------------------------------------------

  /** Beim Start: Rückkehr von Spotify (?code=…) verarbeiten, Player starten */
  async init() {
    if (!this.configured) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get('state') === 'spotify' && (q.get('code') || q.get('error'))) {
      const code = q.get('code');
      // Adresse wieder sauber machen (ohne ?code=…)
      q.delete('code'); q.delete('state'); q.delete('error');
      const rest = q.toString();
      history.replaceState(null, '', redirectUri() + (rest ? `?${rest}` : '') + window.location.hash);
      if (code) await this._exchange(code);
      else this.error = 'Spotify connection was cancelled.';
    }
    settings.subscribe(() => this._applyVolume());
    if (this.connected) await this._start();
    this._emit();
  }

  async connect() {
    if (!this.configured) return;
    const verifier = randomString(64);
    try { sessionStorage.setItem(VERIFIER_KEY, verifier); } catch (err) { /* */ }
    store(VERIFIER_KEY, verifier); // Fallback, falls sessionStorage gesperrt ist
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: SPOTIFY_CLIENT_ID,
      scope: SCOPES,
      code_challenge_method: 'S256',
      code_challenge: await challengeOf(verifier),
      redirect_uri: redirectUri(),
      state: 'spotify',
    });
    window.location.href = `https://accounts.spotify.com/authorize?${params}`;
  }

  disconnect() {
    if (this.player) this.player.disconnect();
    this.player = null;
    this.ready = false;
    this.deviceId = null;
    this.token = null;
    this.profile = null;
    this.playlists = null;
    this.now = null;
    clearInterval(this._pollTimer);
    store(TOKEN_KEY, null);
    this._emit();
  }

  async _exchange(code) {
    let verifier = null;
    try { verifier = sessionStorage.getItem(VERIFIER_KEY); } catch (err) { /* */ }
    verifier = verifier || load(VERIFIER_KEY);
    store(VERIFIER_KEY, null);
    const res = await this._tokenRequest({
      grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: SPOTIFY_CLIENT_ID, code_verifier: verifier || '',
    });
    if (!res) this.error = 'Could not connect to Spotify.';
  }

  async _tokenRequest(body) {
    try {
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body),
      });
      if (!r.ok) return null;
      const j = await r.json();
      this.token = {
        access: j.access_token,
        refresh: j.refresh_token || (this.token && this.token.refresh),
        expires: Date.now() + (j.expires_in - 60) * 1000,
      };
      store(TOKEN_KEY, this.token);
      return this.token;
    } catch (err) {
      return null;
    }
  }

  /** Gültiger Access Token (bei Bedarf erneuert), sonst null */
  async accessToken() {
    if (!this.connected) return null;
    if (Date.now() < this.token.expires) return this.token.access;
    if (this._refreshing) return this._refreshing;
    this._refreshing = this._tokenRequest({ grant_type: 'refresh_token', refresh_token: this.token.refresh, client_id: SPOTIFY_CLIENT_ID })
      .then((t) => {
        this._refreshing = null;
        if (!t) { this.error = 'Spotify session expired. Connect again.'; this.disconnect(); }
        return t ? t.access : null;
      });
    return this._refreshing;
  }

  async api(path, { method = 'GET', body } = {}) {
    const tok = await this.accessToken();
    if (!tok) return null;
    try {
      const r = await fetch(API + path, {
        method,
        headers: { Authorization: `Bearer ${tok}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 204) return {};
      if (!r.ok) return null;
      const txt = await r.text();
      return txt ? JSON.parse(txt) : {};
    } catch (err) {
      return null;
    }
  }

  // ------------------------------------------------------------------------
  // Player
  // ------------------------------------------------------------------------

  async _start() {
    const me = await this.api('/me');
    if (!me) { this._emit(); return; }
    this.profile = { name: me.display_name || me.id, premium: me.product === 'premium', image: me.images && me.images[0] && me.images[0].url };
    this.loadPlaylists();
    if (this.profile.premium) this._loadSdk();
    else this._startPolling(); // ohne Premium: nur anzeigen, was woanders läuft
    this._emit();
  }

  _loadSdk() {
    const create = () => {
      const player = new window.Spotify.Player({
        name: 'Steezers',
        getOAuthToken: (cb) => { this.accessToken().then((t) => t && cb(t)); },
        volume: this._targetVolume(),
      });
      player.addListener('ready', ({ device_id }) => {
        this.deviceId = device_id;
        this.ready = true;
        this._emit();
      });
      player.addListener('not_ready', () => { this.ready = false; this._emit(); });
      player.addListener('player_state_changed', (s) => this._fromSdk(s));
      player.addListener('initialization_error', ({ message }) => { this.error = message; this._emit(); });
      player.addListener('authentication_error', () => { this.error = 'Spotify login failed. Connect again.'; this._emit(); });
      player.addListener('account_error', () => { this.error = 'Spotify Premium is needed to play music in the game.'; this._emit(); });
      player.connect();
      this.player = player;
    };
    if (window.Spotify && window.Spotify.Player) { create(); return; }
    window.onSpotifyWebPlaybackSDKReady = create;
    if (!document.querySelector('script[data-spotify-sdk]')) {
      const s = document.createElement('script');
      s.src = 'https://sdk.scdn.co/spotify-player.js';
      s.async = true;
      s.dataset.spotifySdk = '1';
      document.head.appendChild(s);
    }
  }

  _fromSdk(s) {
    if (!s || !s.track_window || !s.track_window.current_track) {
      if (this.now) { this.now.paused = true; this._emit(); }
      return;
    }
    const t = s.track_window.current_track;
    const changed = !this.now || this.now.uri !== t.uri;
    this.now = {
      title: t.name,
      artist: t.artists.map((a) => a.name).join(', '),
      cover: (t.album.images.find((i) => i.width && i.width <= 300) || t.album.images[0] || {}).url,
      uri: t.uri,
      paused: s.paused,
      position: s.position,
      duration: s.duration,
      at: performance.now(),
      changed,
      here: true,
    };
    this._emit();
  }

  _startPolling() {
    clearInterval(this._pollTimer);
    const poll = async () => {
      if (document.hidden) return;
      const j = await this.api('/me/player/currently-playing');
      if (!j || !j.item) { if (this.now) { this.now = null; this._emit(); } return; }
      const t = j.item;
      const changed = !this.now || this.now.uri !== t.uri;
      this.now = {
        title: t.name,
        artist: (t.artists || []).map((a) => a.name).join(', '),
        cover: t.album && t.album.images && (t.album.images.find((i) => i.width && i.width <= 300) || t.album.images[0] || {}).url,
        uri: t.uri, paused: !j.is_playing, position: j.progress_ms, duration: t.duration_ms,
        at: performance.now(), changed, here: false,
      };
      this._emit();
    };
    poll();
    this._pollTimer = setInterval(poll, 6000);
  }

  async loadPlaylists() {
    const j = await this.api('/me/playlists?limit=50');
    this.playlists = j && j.items ? j.items.filter(Boolean).map((p) => ({
      id: p.id, uri: p.uri, name: p.name,
      cover: p.images && p.images.length ? p.images[p.images.length - 1].url : null,
      count: p.tracks ? p.tracks.total : 0,
    })) : [];
    this._emit();
  }

  /** Muss in einem Klick/Tastendruck aufgerufen werden (Autoplay-Sperre des Browsers) */
  unlock() {
    if (this.player && this.player.activateElement) this.player.activateElement();
  }

  /** Playlist (oder "liked" = Lieblingssongs) auf dem Spiel-Gerät starten */
  async playContext(uri) {
    this.unlock();
    if (!this.canPlay) return false;
    let body;
    if (uri === 'liked') {
      const j = await this.api('/me/tracks?limit=50');
      const uris = j && j.items ? j.items.map((it) => it.track && it.track.uri).filter(Boolean) : [];
      if (!uris.length) return false;
      body = { uris };
    } else {
      body = { context_uri: uri };
    }
    const r = await this.api(`/me/player/play?device_id=${this.deviceId}`, { method: 'PUT', body });
    if (r) this.api(`/me/player/shuffle?state=true&device_id=${this.deviceId}`, { method: 'PUT' });
    return !!r;
  }

  /** Was gerade auf einem anderen Gerät läuft, ins Spiel holen */
  async takeOver() {
    this.unlock();
    if (!this.canPlay) return false;
    return !!(await this.api('/me/player', { method: 'PUT', body: { device_ids: [this.deviceId], play: true } }));
  }

  async toggle() {
    this.unlock();
    if (this.player && this.ready && this.now && this.now.here) return this.player.togglePlay();
    if (this.canPlay && (!this.now || !this.now.here)) return this.takeOver();
    return null;
  }

  async next() {
    if (this.player && this.ready && this.now && this.now.here) return this.player.nextTrack();
    return null;
  }

  async prev() {
    if (this.player && this.ready && this.now && this.now.here) return this.player.previousTrack();
    return null;
  }

  /** Aktuelle Wiedergabeposition (ms), läuft zwischen den Updates weiter */
  position() {
    const n = this.now;
    if (!n) return 0;
    return Math.min(n.duration || 0, n.position + (n.paused ? 0 : performance.now() - n.at));
  }

  // Lautstärke: Musik-Regler × Gesamt; beim Fahren etwas leiser, damit
  // Landungen und Rails hörbar bleiben
  _targetVolume() {
    const music = settings.get('music') ?? 0.7;
    const master = settings.get('master') ?? 0.8;
    return Math.max(0, Math.min(1, music * master * this._volume));
  }
  _applyVolume() {
    if (this.player && this.ready) this.player.setVolume(this._targetVolume());
  }
  /** 1 = Menü, < 1 beim Fahren (Duck) */
  setDuck(k) {
    if (Math.abs(k - this._volume) < 0.01) return;
    this._volume = k;
    this._applyVolume();
  }
}

export const spotify = new SpotifyService();
