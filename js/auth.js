// ==========================================================================
// auth.js – Accounts (Supabase)
//
// - Registrieren mit Name, E-Mail, Passwort; Einloggen; Ausloggen
// - Profil (Tabelle profiles, siehe supabase/schema.sql): Outfit und
//   Bestwerte je Park werden online gespeichert und beim Einloggen
//   abgeglichen. Freunde, XP und eigene Parks kommen später dazu.
// - Ohne Konfiguration (config.js leer) sind Accounts aus, das Spiel läuft.
// Die Supabase-Bibliothek wird erst geladen, wenn sie gebraucht wird.
// ==========================================================================

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { outfit } from './outfit.js';
import { loadBest, storeBest } from './tricks.js';
import { LINES } from './lines.js';

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// Fehlermeldungen von Supabase in kurze, verständliche Sätze übersetzen
function friendly(err) {
  const m = (err && (err.message || String(err))) || 'Something went wrong';
  if (/invalid login credentials/i.test(m)) return 'Email or password is wrong.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first – check your inbox.';
  if (/already registered|already exists/i.test(m)) return 'There is already an account with this email.';
  if (/password should be at least/i.test(m)) return 'Password needs at least 6 characters.';
  if (/database error saving new user|duplicate key/i.test(m)) return 'That rider name is taken.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/failed to fetch|network/i.test(m)) return 'No connection to the server.';
  return m;
}

class Auth {
  constructor() {
    this.client = null;
    this.user = null;
    this.profile = null;
    this.status = 'off';          // off | loading | guest | in
    this.listeners = new Set();
    this._outfitTimer = 0;
    this._applying = false;
    this.ready = this._init();
  }

  get configured() {
    return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
  }

  get signedIn() {
    return Boolean(this.user && this.profile);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    for (const fn of this.listeners) fn(this);
  }

  async _init() {
    if (!this.configured) return;
    this.status = 'loading';
    this._emit();
    try {
      const { createClient } = await import('@supabase/supabase-js');
      this.client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      const { data } = await this.client.auth.getSession();
      await this._setUser(data.session ? data.session.user : null);
      this.client.auth.onAuthStateChange((_event, session) => {
        const u = session ? session.user : null;
        if ((u && u.id) !== (this.user && this.user.id)) this._setUser(u);
      });
    } catch (err) {
      console.warn('Accounts unavailable', err);
      this.client = null;
      this.status = 'off';
      this._emit();
      return;
    }

    // Änderungen im Locker und neue Bestwerte online speichern
    outfit.subscribe(() => {
      if (!this.signedIn || this._applying) return;
      clearTimeout(this._outfitTimer);
      this._outfitTimer = setTimeout(() => this._update({ outfit: { ...outfit.ids } }), 800);
    });
    window.addEventListener('steezers:best', (e) => {
      if (!this.signedIn) return;
      const { lineId, score } = e.detail;
      if (score > (this.profile.bests[lineId] || 0)) {
        this._update({ bests: { ...this.profile.bests, [lineId]: score } });
      }
    });
  }

  async _setUser(user) {
    this.user = user;
    this.profile = null;
    if (!user) {
      this.status = 'guest';
      this._emit();
      return;
    }
    this.status = 'loading';
    this._emit();
    const { data, error } = await this.client.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error || !data) {
      console.warn('Profile not found', error);
      this.status = 'guest';
      this._emit();
      return;
    }
    this.profile = data;
    await this._merge();
    this.status = 'in';
    this._emit();
  }

  /** Beim Einloggen: Outfit vom Account übernehmen (oder hochladen), Bestwerte zusammenführen */
  async _merge() {
    const p = this.profile;
    const patch = {};
    if (p.outfit && Object.keys(p.outfit).length) {
      this._applying = true;
      outfit.replace(p.outfit);
      this._applying = false;
    } else {
      patch.outfit = { ...outfit.ids };
    }
    const bests = { ...(p.bests || {}) };
    let upload = false;
    for (const line of LINES) {
      const local = loadBest(line.id);
      const remote = bests[line.id] || 0;
      if (remote > local) storeBest(line.id, remote);
      if (local > remote) {
        bests[line.id] = local;
        upload = true;
      }
    }
    if (upload) patch.bests = bests;
    if (Object.keys(patch).length) await this._update(patch);
  }

  async _update(patch) {
    if (!this.signedIn) return;
    Object.assign(this.profile, patch);
    const { error } = await this.client.from('profiles').update(patch).eq('id', this.user.id);
    if (error) console.warn('Profile update failed', error);
    this._emit();
  }

  /** Ist der Name noch frei? (null = unbekannt, z. B. offline) */
  async nameAvailable(name) {
    if (!this.client) return null;
    const { data, error } = await this.client.from('profiles').select('id').ilike('username', name).limit(1);
    if (error) return null;
    return data.length === 0;
  }

  /** Neues Konto. Rückgabe { ok, error?, confirm? } – confirm: E-Mail muss bestätigt werden */
  async signUp({ username, email, password }) {
    if (!this.client) return { ok: false, error: 'Accounts are not connected yet.' };
    if (!USERNAME_RE.test(username)) return { ok: false, error: 'Rider name: 3–16 letters, numbers or _.' };
    const free = await this.nameAvailable(username);
    if (free === false) return { ok: false, error: 'That rider name is taken.' };
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { data: { username }, emailRedirectTo: window.location.origin + window.location.pathname },
    });
    if (error) return { ok: false, error: friendly(error) };
    return { ok: true, confirm: !data.session };
  }

  async signIn({ email, password }) {
    if (!this.client) return { ok: false, error: 'Accounts are not connected yet.' };
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: friendly(error) };
    return { ok: true };
  }

  async signOut() {
    if (!this.client) return;
    await this.client.auth.signOut();
  }
}

export const auth = new Auth();
