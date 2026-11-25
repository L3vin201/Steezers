// ==========================================================================
// auth.js – Accounts (Supabase)
//
// - Registrieren mit Name, E-Mail, Passwort; Einloggen; Ausloggen
// - Profil (Tabelle profiles, siehe supabase/schema.sql): Outfit und
//   Bestwerte je Park werden online gespeichert und beim Einloggen
//   abgeglichen. Statistiken liegen in profile_stats (nur für Freunde
//   lesbar), Freundschaften in friendships.
// - Ohne Konfiguration (config.js leer) sind Accounts aus, das Spiel läuft.
// Die Supabase-Bibliothek wird erst geladen, wenn sie gebraucht wird.
// ==========================================================================

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { outfit } from './outfit.js';
import { input } from './input.js';
import { loadBest, storeBest } from './tricks.js';
import { LINES } from './lines.js';
import { stats, mergeStats } from './stats.js';

// Outfit-Änderung noch nicht beim Server angekommen (Wert = Benutzer-ID)
// v2: der alte Merker wurde bis 19.11. auch beim Einloggen fälschlich gesetzt – ignorieren
const OUTFIT_DIRTY = 'steezers.outfit.dirty.v2';
// Outfit-Presets im Browser (gleich wie in menu.js)
const PRESET_KEY = 'steezers.outfitPresets.v1';

// RPC ohne Ausnahme: Netzfehler kommen als { error } zurück (supabase-js-Builder haben kein .catch)
const safeRpc = async (client, fn, args) => {
  try { return await client.rpc(fn, args); } catch (err) { return { data: null, error: err }; }
};

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// Fehlermeldungen von Supabase in kurze, verständliche Sätze übersetzen
function friendly(err) {
  const m = (err && (err.message || String(err))) || 'Something went wrong';
  if (/invalid login credentials/i.test(m)) return 'Email or password is wrong.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first. Check your inbox.';
  if (/already registered|already exists/i.test(m)) return 'There is already an account with this email.';
  if (/password should be at least/i.test(m)) return 'Password needs at least 6 characters.';
  if (/database error saving new user|duplicate key/i.test(m)) return 'That rider name is taken.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/failed to fetch|network/i.test(m)) return 'No connection to the server.';
  return m;
}

/** Anonyme ID für Gäste im Online-Kanal (pro Tab, kein Name, keine Datenbank) */
function guestId() {
  try {
    let id = sessionStorage.getItem('steezers.guest');
    if (!id) { id = `guest-${Math.random().toString(36).slice(2, 10)}`; sessionStorage.setItem('steezers.guest', id); }
    return id;
  } catch (err) { return `guest-${Math.random().toString(36).slice(2, 10)}`; }
}

class Auth {
  constructor() {
    this.client = null;
    this.user = null;
    this.profile = null;
    this.status = 'off';          // off | loading | guest | in
    this.listeners = new Set();
    this._outfitTimer = 0;
    this._trackQueue = [];
    this._applying = false;
    // Online-Status: wer gerade da ist (Realtime Presence, live) und wann
    // jemand zuletzt da war (profiles.last_seen, dazu lokal beim Verlassen)
    this.online = new Set();
    this.onlineInfo = new Map();   // id → { act: 'menu'|'riding', park, crew } (was der Freund gerade macht)
    this._activity = { act: 'menu', park: '', crew: false };
    this._leftAt = new Map();
    this._presenceFns = new Set();
    this._pingFns = new Set();
    this._presence = null;
    this._seenTimer = 0;
    this.steez = null;            // Kontostand (Steez), null = unbekannt/Gast
    // Run zu Ende → XP vom Server holen (nur mit Account; Gäste bekommen die Info)
    window.addEventListener('steezers:runEnd', (e) => this._awardRunXp(e.detail));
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
    // ein fehlerhafter Zuhörer darf den Rest (z. B. einen Kauf) nicht abbrechen
    for (const fn of this.listeners) {
      try { fn(this); } catch (err) { console.warn('auth listener failed', err); }
    }
  }

  /** Online-Status anderer Fahrer hat sich geändert (live) */
  onPresence(fn) {
    this._presenceFns.add(fn);
    return () => this._presenceFns.delete(fn);
  }

  /** Hinweis an einen Fahrer senden (nur wenn er online ist, sonst egal) */
  ping(to, kind) {
    if (!this._presence || !to) return;
    try { this._presence.send({ type: 'broadcast', event: 'ping', payload: { to, kind } }); } catch (err) { /* */ }
  }

  /** Hinweise an mich: fn(kind, payload) */
  onPing(fn) {
    this._pingFns.add(fn);
    return () => this._pingFns.delete(fn);
  }

  /** Ist dieser Fahrer gerade online? */
  isOnline(id) { return this.online.has(id); }

  /** Wie viele fahren gerade (alle, auch Gäste) */
  get ridingNow() {
    let n = 0;
    for (const a of this.onlineInfo.values()) if (a.act === 'riding') n++;
    return n;
  }

  /** Was macht ein Freund gerade? { act, park, crew } oder null */
  activityOf(id) { return this.onlineInfo.get(id) || null; }

  /** Eigene Aktivität für die Freunde (Menü / fährt Park X / in einer Crew) */
  setActivity(patch) {
    const next = { ...this._activity, ...patch };
    if (next.act === this._activity.act && next.park === this._activity.park && next.crew === this._activity.crew) return;
    this._activity = next;
    if (this._presence && this._presenceOn) Promise.resolve(this._presence.track({ at: Date.now(), ...next })).catch(() => {});
  }

  /** Zuletzt online (ms seit 1970) – lokal gesehenes Verlassen oder aus dem Profil */
  lastSeen(p) {
    const local = this._leftAt.get(p.id) || 0;
    const db = p.last_seen ? Date.parse(p.last_seen) : 0;
    return Math.max(local, db) || null;
  }

  _startPresence() {
    this._stopPresence();
    if (!this.client) return;
    // Gäste sind anonym dabei (zufällige ID pro Tab, ohne Namen): so sieht jeder,
    // wie viele gerade fahren ("X riding now"), und fahrende Gäste zählen mit
    const me = this.user ? this.user.id : guestId();
    const ch = this.client.channel('online', { config: { presence: { key: me } } });
    this._presence = ch;
    const sync = () => {
      if (this._presence !== ch) return;
      const st = ch.presenceState();
      const now = new Set(Object.keys(st));
      this.onlineInfo = new Map(Object.entries(st).map(([id, metas]) => {
        const m = (metas && metas[metas.length - 1]) || {};
        return [id, { act: m.act || 'menu', park: m.park || '', crew: !!m.crew }];
      }));
      for (const id of this.online) if (!now.has(id)) this._leftAt.set(id, Date.now());
      this.online = now;
      for (const fn of this._presenceFns) fn(this);
    };
    ch.on('presence', { event: 'sync' }, sync);
    // kurze Hinweise an einen bestimmten Fahrer (z. B. "neue Crew-Einladung"):
    // der Empfänger fragt dann sofort nach, statt auf die nächste Runde zu warten
    ch.on('broadcast', { event: 'ping' }, ({ payload }) => {
      if (this._presence !== ch || !payload || payload.to !== me) return;
      for (const fn of this._pingFns) { try { fn(payload.kind, payload); } catch (err) { /* */ } }
    });
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED' && this._presence === ch) { this._presenceOn = true; ch.track({ at: Date.now(), ...this._activity }); }
    });
    if (!this.user) return;   // Gäste: kein "zuletzt online" in der Datenbank
    // "zuletzt online": jede Minute und beim Verlassen in der Datenbank vermerken
    this._touchSeen();
    this._seenTimer = setInterval(() => this._touchSeen(), 60000);
    if (!this._seenBound) {
      this._seenBound = true;
      window.addEventListener('pagehide', () => this._touchSeen());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this._touchSeen(); });
    }
  }

  _stopPresence() {
    clearInterval(this._seenTimer);
    this._seenTimer = 0;
    if (this._presence && this.client) this.client.removeChannel(this._presence);
    this._presence = null;
    this._presenceOn = false;
    this.online = new Set();
    this.onlineInfo = new Map();
  }

  _touchSeen() {
    if (!this.signedIn || this._noSeen) return;
    this.client.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', this.user.id)
      .then(({ error }) => {
        // Spalte fehlt noch (SQL nicht ausgeführt): nicht weiter versuchen
        if (error) { this._noSeen = true; console.warn('last_seen not saved', error.message); }
      });
  }

  async _init() {
    if (!this.configured) return;
    this.status = 'loading';
    this._emit();
    try {
      const { createClient } = await import('@supabase/supabase-js');
      // Realtime-Heartbeat im Web Worker: Browser drosseln Timer in Hintergrund-Tabs,
      // sonst fällt die Verbindung (und man verschwindet aus der Party)
      this.client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { realtime: { worker: true, params: { eventsPerSecond: 20 } } });
      // anonyme Zähler, die vor dem Laden anfielen, jetzt senden
      for (const m of this._trackQueue.splice(0)) this.track(m);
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
      // während des Einloggens (Freischaltungen laden, Outfit vom Konto holen)
      // ist nichts eine Änderung des Spielers – sonst würde das Outfit aus dem
      // Browser das gespeicherte Outfit im Konto überschreiben
      if (!this.signedIn || this._applying || this._syncing) return;
      // noch nicht gespeichert merken: geht das Speichern verloren (Tab zu,
      // kein Netz), lädt der nächste Login das lokale Outfit hoch, statt es
      // mit dem alten Stand vom Server zu überschreiben
      try { localStorage.setItem(OUTFIT_DIRTY, this.user.id); } catch (err) { /* */ }
      clearTimeout(this._outfitTimer);
      this._outfitTimer = setTimeout(() => this._saveOutfit(), 800);
    });
    // Tastenbelegung: mit dem Konto auf allen Geräten gleich
    input.onKeys((keys, fromAccount) => {
      if (!this.signedIn || fromAccount || this._keysOff) return;
      clearTimeout(this._keysTimer);
      this._keysTimer = setTimeout(() => this._saveKeys(), 800);
    });
    // Statistiken: nach Änderungen gebündelt hochladen
    stats.subscribe((data) => {
      if (!this.signedIn || this._applying) return;
      // höchstens einmal pro Minute hochladen (Tab zu: sofort) – schont das Supabase-Kontingent
      this._statsData = data;
      if (this._statsTimer) return;
      const wait = Math.max(3000, 60000 - (Date.now() - (this._statsAt || 0)));
      this._statsTimer = setTimeout(() => this._flushStats(), wait);
    });
    // Tab geht in den Hintergrund / wird geschlossen: alles Offene sofort senden
    const flushAll = () => {
      if (this._outfitTimer) { clearTimeout(this._outfitTimer); this._outfitTimer = 0; this._saveOutfit(); }
      if (this._keysTimer) { clearTimeout(this._keysTimer); this._keysTimer = 0; this._saveKeys(); }
      this._flushStats();
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); else this._retryPending(); });
    window.addEventListener('pagehide', flushAll);
    // wieder online: fehlgeschlagene Profil-Änderungen nachholen
    window.addEventListener('online', () => this._retryPending());
    // Wochen-Rangliste: jeder fertige Run zählt (der Server behält den besten der Woche)
    window.addEventListener('steezers:run', (e) => {
      if (!this.signedIn) return;
      const { lineId, score } = e.detail || {};
      const v = Math.round(score || 0);
      if (!lineId || v <= 0) return;
      this.client.rpc('submit_weekly', { p_park: lineId, p_score: v }).then(() => {}, () => {});
    });
    window.addEventListener('steezers:best', (e) => {
      if (!this.signedIn) return;
      const { lineId, score } = e.detail;
      if (score > (this.profile.bests[lineId] || 0)) {
        this._update({ bests: { ...this.profile.bests, [lineId]: score } });
      }
    });
  }

  _flushStats() {
    clearTimeout(this._statsTimer);
    this._statsTimer = 0;
    if (!this._statsData || !this.signedIn) return;
    this._statsAt = Date.now();
    const d = this._statsData;
    this._statsData = null;
    this._saveStats(d);
  }

  async _setUser(user) {
    this.user = user;
    this.profile = null;
    if (!user) {
      this._startPresence();   // als Gast anonym im Online-Kanal (Zähler "riding now")
      outfit.setOwned([]);   // Gäste haben keine exklusiven Teile
      this.steez = null;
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
    this._admin = null;
    this._syncing = true;
    try {
      await this._loadUnlocks();
      await this._merge();
    } finally {
      this._syncing = false;
    }
    this.status = 'in';
    this._emit();
    this._startPresence();
    this.loadSteez().then(() => this.claimWeekly()).then(() => this.claimGifts());
  }

  /**
   * Wochen-Belohnungen abholen (Top 3 der letzten Wochen, siehe schema.sql).
   * Meldet neue Belohnungen mit 'steezers:weekly' (Popup im Menü).
   */
  async claimWeekly() {
    if (!this.signedIn) return;
    try {
      const { data, error } = await this.client.rpc('claim_weekly_rewards');
      if (error || !data) return;   // Funktion noch nicht eingerichtet: still nichts
      if (data.gained > 0) {
        this.steez = data.balance;
        this._emit();
        // gemerkt, falls das Menü noch lädt und erst später zuhört
        this.weeklyPending = { gained: data.gained, rewards: data.rewards || [] };
        window.dispatchEvent(new CustomEvent('steezers:weekly', { detail: this.weeklyPending }));
      }
    } catch (err) { /* egal */ }
  }

  // ------------------------------------------------------------------------
  // Shop & Steez (alles auf dem Server gerechnet, siehe supabase/schema.sql)
  // ------------------------------------------------------------------------

  /** Kontostand holen (legt beim ersten Mal das Konto mit Startguthaben an) */
  async loadSteez() {
    if (!this.signedIn) return null;
    try {
      const { data, error } = await this.client.rpc('my_steez');
      if (error || !data) throw error || new Error('no data');
      this.steez = data.balance;
      this._emit();
    } catch (err) {
      console.warn('Steez not loaded', err);
    }
    return this.steez;
  }

  /** Sortiment mit Preisen vom Server: { items: [{item, price, rarity, set_id}], sets: [{id, name, price}] } */
  async loadShop() {
    if (!this.client) return null;
    try {
      const [a, b] = await Promise.all([
        this.client.from('shop_items').select('item, price, rarity, set_id').eq('active', true),
        this.client.from('shop_sets').select('id, name, price').eq('active', true),
      ]);
      if (a.error || b.error) throw a.error || b.error;
      return { items: a.data || [], sets: b.data || [] };
    } catch (err) {
      console.warn('Shop not loaded', err);
      return null;
    }
  }

  /**
   * Kaufen: Teil (kind 'item', id = 'skis:flames') oder Set (kind 'set',
   * id = 'parkrat'). Ergebnis { ok, items } oder { ok: false, reason }
   * (reason: 'guest' | 'steez' | 'owned' | 'sale' | 'error')
   */
  async buy(kind, id) {
    if (!this.signedIn) return { ok: false, reason: 'guest' };
    const fn = kind === 'set' ? 'buy_set' : 'buy_item';
    const arg = kind === 'set' ? { p_set: id } : { p_item: id };
    const { data, error } = await this.client.rpc(fn, arg);
    if (error || !data) {
      const msg = String((error && error.message) || '');
      return { ok: false, reason: /enough/i.test(msg) ? 'steez' : /owned/i.test(msg) ? 'owned' : /sale/i.test(msg) ? 'sale' : 'error' };
    }
    const items = data.items || [];
    outfit.setOwned([...outfit.owned, ...items]);
    this.steez = data.balance;
    this._emit();
    return { ok: true, items };
  }

  /** Steez für einen Run (nach den XP, damit ein Level-up mitzählt) */
  async _claimRunSteez({ score, finished }) {
    const send = (detail) => window.dispatchEvent(new CustomEvent('steezers:steez', { detail: { finished, ...detail } }));
    try {
      const args = { p_score: Math.max(0, Math.round(score)), p_finished: !!finished };
      let { data, error } = await safeRpc(this.client, 'claim_run_steez', args);
      // Netz weg: einmal nachfassen (doppelt sperrt der Server mit 'too_soon')
      if (error || !data) {
        await new Promise((r) => setTimeout(r, 3000));
        ({ data, error } = await safeRpc(this.client, 'claim_run_steez', args));
      }
      if (error || !data) throw error || new Error('no data');
      this.steez = data.balance;
      this._emit();
      send({ gained: data.gained, balance: data.balance, run: data.run || 0, daily: data.daily || 0, level: data.level || 0, reason: data.reason || null });
    } catch (err) {
      console.warn('Steez not saved', err);
      send({ error: true, gained: 0 });
    }
  }

  /**
   * Anonymer Zähler pro Tag (Besuche, Runs …) – nur eine Zahl in der
   * Datenbank, keine Person dahinter. Ohne Supabase: nichts.
   */
  track(metric) {
    if (!this.configured) return;
    if (!this.client) { if (this._trackQueue.length < 20) this._trackQueue.push(metric); return; }
    this.client.rpc('track', { p_metric: metric }).then(() => {}, () => {});
  }

  /** Freigeschaltete exklusive Teile laden (vor dem Outfit, sonst würde es verworfen) */
  async _loadUnlocks() {
    try {
      const { data, error } = await this.client.from('unlocks').select('item');
      if (error) throw error;
      outfit.setOwned((data || []).map((r) => r.item));
    } catch (err) {
      console.warn('Unlocks not loaded', err);
    }
  }

  /**
   * Code einlösen. Ergebnis: { ok, items } oder { ok: false, reason }
   * (reason: 'guest' | 'invalid' | 'used' | 'error')
   */
  async redeem(code) {
    if (!this.signedIn) return { ok: false, reason: 'guest' };
    const clean = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(clean)) return { ok: false, reason: 'invalid' };
    const { data, error } = await this.client.rpc('redeem_code', { p_code: clean });
    if (error) {
      const msg = String(error.message || '');
      return { ok: false, reason: /used/i.test(msg) ? 'used' : /invalid/i.test(msg) ? 'invalid' : 'error' };
    }
    const items = data || [];
    outfit.setOwned([...outfit.owned, ...items]);
    return { ok: true, items };
  }

  /** Tastenbelegung ins Konto schreiben (eigene, private Tabelle) */
  async _saveKeys() {
    if (!this.signedIn || this._keysOff) return;
    const { error } = await this.client.from('user_settings')
      .upsert({ id: this.user.id, keys: input.keymap, updated_at: new Date().toISOString() });
    if (!error) return;
    // nur abschalten, wenn die Tabelle fehlt – ein Netzfehler darf das Speichern
    // nicht für die ganze Sitzung stoppen (später nochmal versuchen)
    if (/relation|does not exist|schema cache/i.test(error.message || '')) this._keysOff = true;
    else { clearTimeout(this._keysTimer); this._keysTimer = setTimeout(() => this._saveKeys(), 15000); }
    console.warn('Key layout not saved', error);
  }

  // ------------------------------------------------------------------------
  // Outfit-Presets (3 Plätze im Locker): im Konto gespeichert, damit sie auf
  // jedem Gerät da sind. Im Browser liegt eine Kopie (PRESET_KEY in menu.js).
  // ------------------------------------------------------------------------

  /** Beim Einloggen: Presets vom Konto holen, sonst die aus dem Browser hochladen */
  async _loadPresets() {
    if (!this.signedIn) return;
    const { data, error } = await this.client.from('user_settings').select('presets').eq('id', this.user.id).maybeSingle();
    if (error) {
      // Spalte fehlt noch (presets.sql nicht ausgeführt): nur im Browser
      if (/presets|column|schema cache/i.test(error.message || '')) this._presetsOff = true;
      return;
    }
    const remote = data && Array.isArray(data.presets) ? data.presets : [];
    let local = [];
    try { local = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); } catch (err) { local = []; }
    if (!Array.isArray(local)) local = [];
    if (remote.some(Boolean)) {
      try { localStorage.setItem(PRESET_KEY, JSON.stringify(remote.slice(0, 3))); } catch (err) { /* */ }
      window.dispatchEvent(new CustomEvent('steezers:presets'));
    } else if (local.some(Boolean)) {
      await this.savePresets(local);
    }
  }

  /** Presets ins Konto speichern (vom Locker aufgerufen). Rückgabe: gespeichert? */
  async savePresets(list) {
    if (!this.signedIn || this._presetsOff) return false;
    const presets = (Array.isArray(list) ? list : []).slice(0, 3).map((p) => (p && typeof p === 'object' ? p : null));
    try {
      const { error } = await this.client.from('user_settings')
        .upsert({ id: this.user.id, presets, updated_at: new Date().toISOString() });
      if (error) {
        if (/presets|column|schema cache/i.test(error.message || '')) this._presetsOff = true;
        console.warn('Outfit presets not saved', error);
        return false;
      }
      return true;
    } catch (err) { console.warn('Outfit presets not saved', err); return false; }
  }

  /** Beim Einloggen: Belegung vom Konto übernehmen, sonst die eigene hochladen */
  async _loadKeys() {
    this._keysOff = false;
    const { data, error } = await this.client.from('user_settings').select('keys').eq('id', this.user.id).maybeSingle();
    if (error) { this._keysOff = true; console.warn('Key layout not synced (run the user_settings SQL)', error); return; }
    if (data && data.keys) input.applyKeymap(data.keys);
    else if (!input.keysAreDefault) await this._saveKeys();
  }

  /** Beim Einloggen: Outfit vom Account übernehmen (oder hochladen), Bestwerte zusammenführen */
  async _merge() {
    const p = this.profile;
    const patch = {};
    let dirty = false;
    try { dirty = localStorage.getItem(OUTFIT_DIRTY) === this.user.id; } catch (err) { /* */ }
    if (dirty) {
      // letzte Änderung im Locker kam nicht mehr an: lokales Outfit gilt
      patch.outfit = { ...outfit.ids };
    } else if (p.outfit && Object.keys(p.outfit).length) {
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
    if (Object.keys(patch).length && await this._update(patch) && patch.outfit) this._outfitSaved();
    try { await this._loadKeys(); } catch (err) { console.warn('Key layout not synced', err); }
    try { await this._loadPresets(); } catch (err) { console.warn('Outfit presets not synced', err); }

    // Statistiken zusammenführen (lokal + Account) und zurückschreiben
    const { data } = await this.client.from('profile_stats').select('stats').eq('id', this.user.id).maybeSingle();
    const merged = mergeStats(stats.data, data ? data.stats : null);
    this._applying = true;
    stats.replace(merged);
    this._applying = false;
    await this._saveStats(merged);
  }

  async _saveStats(data) {
    if (!this.signedIn) return;
    const { error } = await this.client.from('profile_stats').upsert({ id: this.user.id, stats: data });
    if (error) console.warn('Stats upload failed', error);
  }

  // ------------------------------------------------------------------------
  // Freunde
  // ------------------------------------------------------------------------

  /** Fahrer nach Namen suchen (Anfang des Namens), ohne dich selbst */
  async searchRiders(query) {
    if (!this.signedIn) return [];
    const q = query.trim();
    if (!USERNAME_RE.test(q.padEnd(3, '_')) || q.length < 2) return [];
    const { data, error } = await this.client.from('profiles').select('id, username, rider_no, outfit, xp, created_at')
      .ilike('username', `${q}%`).limit(8);
    if (error) return [];
    return data.filter((p) => p.id !== this.user.id);
  }

  /** Freunde, eingehende und gesendete Anfragen (jeweils mit Profil) */
  async friendsState() {
    const empty = { friends: [], incoming: [], outgoing: [] };
    if (!this.signedIn) return empty;
    const me = this.user.id;
    const [a, b] = await Promise.all([
      this.client.from('friendships').select('*').eq('requester', me),
      this.client.from('friendships').select('*').eq('addressee', me),
    ]);
    if (a.error || b.error) return { ...empty, error: friendly(a.error || b.error) };
    const rows = [...a.data, ...b.data];
    const ids = [...new Set(rows.map((r) => (r.requester === me ? r.addressee : r.requester)))];
    let profiles = [];
    if (ids.length) {
      // mit "zuletzt online" – fehlt die Spalte noch, ohne
      let res = await this.client.from('profiles').select('id, username, rider_no, outfit, bests, xp, created_at, last_seen').in('id', ids);
      if (res.error) res = await this.client.from('profiles').select('id, username, rider_no, outfit, bests, xp, created_at').in('id', ids);
      profiles = res.data || [];
    }
    const byId = new Map(profiles.map((p) => [p.id, p]));
    const out = { friends: [], incoming: [], outgoing: [] };
    for (const r of rows) {
      const other = byId.get(r.requester === me ? r.addressee : r.requester);
      if (!other) continue;
      if (r.status === 'accepted') out.friends.push(other);
      else if (r.addressee === me) out.incoming.push(other);
      else out.outgoing.push(other);
    }
    const byName = (x, y) => x.username.localeCompare(y.username);
    out.friends.sort(byName);
    out.incoming.sort(byName);
    out.outgoing.sort(byName);
    return out;
  }

  /** Anfrage senden – hat der andere schon gefragt, wird direkt angenommen */
  async requestFriend(id) {
    if (!this.signedIn) return { ok: false };
    const me = this.user.id;
    const back = await this.client.from('friendships').select('*').eq('requester', id).eq('addressee', me);
    if (back.data && back.data.length) return this.acceptFriend(id);
    const { error } = await this.client.from('friendships').insert({ requester: me, addressee: id });
    if (!error) this.ping(id, 'friend');
    return error ? { ok: false, error: friendly(error) } : { ok: true };
  }

  async acceptFriend(id) {
    const { error } = await this.client.from('friendships').update({ status: 'accepted' })
      .eq('requester', id).eq('addressee', this.user.id);
    if (!error) this.ping(id, 'friend');
    return error ? { ok: false, error: friendly(error) } : { ok: true, accepted: true };
  }

  /** Freundschaft beenden, Anfrage ablehnen oder zurückziehen */
  async removeFriend(id) {
    const me = this.user.id;
    await this.client.from('friendships').delete().eq('requester', me).eq('addressee', id);
    await this.client.from('friendships').delete().eq('requester', id).eq('addressee', me);
    return { ok: true };
  }

  /** Statistiken eines Freundes (nur lesbar, wenn ihr befreundet seid) */
  // ------------------------------------------------------------------------
  // Community-Parks (Park Builder)
  // ------------------------------------------------------------------------

  /** Park veröffentlichen oder aktualisieren (nur eingeloggt) */
  async publishPark(spec) {
    if (!this.signedIn) return { ok: false, error: 'Sign in to share your park.' };
    const row = {
      id: spec.id, owner: this.user.id, author: this.profile.username, name: spec.name, mood: spec.mood,
      shape: spec.shape, features: spec.features.length, spec: { ...spec, author: this.profile.username },
    };
    const { error } = await this.client.from('community_parks').upsert(row);
    if (error) return { ok: false, error: /relation|does not exist|schema cache/i.test(error.message) ? 'Community parks are not set up yet (run supabase/schema.sql).' : error.message };
    return { ok: true };
  }

  /** Neueste Community-Parks (für alle lesbar, auch ohne Konto) */
  async communityParks(limit = 60, query = '') {
    if (!this.client) await this.ready;
    if (!this.client) return { ok: false, error: 'Community parks are switching on soon.', parks: [] };
    let q = this.client.from('community_parks')
      .select('id, owner, author, name, mood, shape, features, spec, created_at');
    // Suche: Parkname oder Ersteller
    const term = query.replace(/[%_,()]/g, '').trim();
    if (term) q = q.or(`name.ilike.%${term}%,author.ilike.%${term}%`);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
    if (error) return { ok: false, error: /relation|does not exist|schema cache/i.test(error.message) ? 'Community parks are not set up yet.' : error.message, parks: [] };
    return { ok: true, parks: data || [] };
  }

  /**
   * Rangliste eines Parks: bester Run jedes Fahrers.
   * Nutzt die Funktion park_leaderboard (schema.sql); fehlt sie noch, wird
   * aus den Profilen sortiert (für wenige Fahrer gut genug).
   */
  async parkLeaderboard(parkId, limit = 50) {
    if (!this.client) await this.ready;
    if (!this.client) return { ok: false, error: 'Leaderboards are switching on soon.', rows: [] };
    const { data, error } = await this.client.rpc('park_leaderboard', { park: parkId, lim: limit });
    if (!error) return { ok: true, rows: data || [] };
    const r = await this.client.from('profiles').select('id, username, rider_no, outfit, bests').limit(1000);
    if (r.error) return { ok: false, error: r.error.message, rows: [] };
    const rows = (r.data || [])
      .map((p) => ({ id: p.id, username: p.username, rider_no: p.rider_no, outfit: p.outfit, score: Math.round(Number((p.bests || {})[parkId]) || 0) }))
      .filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username))
      .slice(0, limit);
    return { ok: true, rows };
  }

  /** Geschenke vom Admin abholen (Popup "From Steezers"), siehe schema.sql */
  async claimGifts() {
    if (!this.signedIn) return;
    try {
      const { data, error } = await this.client.rpc('claim_gifts');
      if (error || !Array.isArray(data) || !data.length) return;
      await this.loadSteez();
      this.giftsPending = data;
      window.dispatchEvent(new CustomEvent('steezers:gifts', { detail: data }));
    } catch (err) { /* egal */ }
  }

  /** Admin? (Zeile in der Tabelle admins, wie für die Stats-Seite) */
  async isAdmin() {
    if (!this.signedIn) return false;
    if (this._admin != null) return this._admin;
    try {
      const { data } = await this.client.from('admins').select('user_id').eq('user_id', this.user.id).maybeSingle();
      this._admin = !!data;
    } catch (err) { this._admin = false; }
    return this._admin;
  }

  /** Admin: Steez + Nachricht an einen Fahrer */
  async sendSteez(username, amount, message) {
    const { data, error } = await this.client.rpc('admin_send_steez', { p_username: username, p_amount: amount, p_message: message || '' });
    if (error) return { ok: false, error: /not found/i.test(error.message) ? 'Rider not found.' : /allowed/i.test(error.message) ? 'Not allowed.' : /amount/i.test(error.message) ? 'Amount 1–100000.' : error.message };
    return { ok: true, data };
  }

  /** Wochen-Rangliste eines Parks (laufende Woche, Reset Sonntag 20:00 Schweizer Zeit) */
  async weeklyLeaderboard(parkId, limit = 50) {
    if (!this.client) await this.ready;
    if (!this.client) return { ok: false, error: 'Leaderboards are switching on soon.', rows: [] };
    const { data, error } = await this.client.rpc('weekly_leaderboard', { park: parkId, lim: limit });
    if (error) return { ok: false, error: 'Weekly boards are switching on soon.', rows: [] };
    return { ok: true, rows: data || [] };
  }

  async unpublishPark(id) {
    if (!this.signedIn) return { ok: false };
    const { error } = await this.client.from('community_parks').delete().eq('id', id).eq('owner', this.user.id);
    return { ok: !error };
  }

  async friendStats(id) {
    const { data } = await this.client.from('profile_stats').select('stats').eq('id', id).maybeSingle();
    return data ? data.stats : null;
  }

  /**
   * XP für einen Run: der Server rechnet (award_run_xp, mit Obergrenzen).
   * Meldet das Ergebnis mit 'steezers:xp' (für Ergebnis-Screen, Pass, HUD).
   */
  async _awardRunXp({ score, finished, newBest }) {
    const send = (detail) => window.dispatchEvent(new CustomEvent('steezers:xp', { detail: { finished, ...detail } }));
    if (!this.signedIn) { send({ guest: true }); return; }
    const before = this.profile.xp || 0;
    try {
      const args = { p_score: Math.max(0, Math.round(score)), p_finished: !!finished, p_new_best: !!newBest };
      let { data, error } = await safeRpc(this.client, 'award_run_xp', args);
      // Netz weg: einmal nachfassen (kam der erste Versuch doch an, sperrt der
      // Server doppelte XP mit 'too_soon')
      if (error || !data) {
        await new Promise((r) => setTimeout(r, 3000));
        ({ data, error } = await safeRpc(this.client, 'award_run_xp', args));
      }
      if (error || !data) throw error || new Error('no data');
      this.profile.xp = data.xp;
      this._emit();
      send({ before, after: data.xp, gained: data.gained, reason: data.reason || null });
    } catch (err) {
      console.warn('XP not saved', err);
      send({ error: true, before, after: before, gained: 0 });
    }
    this._claimRunSteez({ score, finished });
  }

  /**
   * Eigenes Profil ändern. Schlägt es fehl (z. B. kurz kein Netz), wird es
   * nach 2 s und 6 s nochmal versucht und sonst beim nächsten "online" bzw.
   * Tab-Wechsel nachgeholt. Rückgabe: true = gespeichert.
   */
  async _update(patch) {
    if (!this.signedIn) return false;
    Object.assign(this.profile, patch);
    this._emit();
    const uid = this.user.id;
    for (const wait of [0, 2000, 6000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (!this.signedIn || this.user.id !== uid) return false;
      try {
        const { error } = await this.client.from('profiles').update(patch).eq('id', uid);
        if (!error) return true;
        console.warn('Profile update failed', error);
      } catch (err) { console.warn('Profile update failed', err); }
    }
    // später nachholen (neuere Werte gewinnen)
    this._pending = { ...(this._pending || {}), ...patch };
    return false;
  }

  async _retryPending() {
    if (!this._pending || !this.signedIn || this._retrying) return;
    this._retrying = true;
    const patch = this._pending;
    this._pending = null;
    const ok = await this._update(patch);
    if (ok && patch.outfit) this._outfitSaved();
    this._retrying = false;
  }

  /** Outfit sofort speichern (Timer aus dem Locker) */
  async _saveOutfit() {
    this._outfitTimer = 0;
    if (!this.signedIn) return;
    if (await this._update({ outfit: { ...outfit.ids } })) this._outfitSaved();
  }

  _outfitSaved() {
    try { localStorage.removeItem(OUTFIT_DIRTY); } catch (err) { /* */ }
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

  async checkEarlyAccess() {
    await this.ready;
    const userId = this.user?.id;
    if (!this.client || !userId) return { ok: false, error: 'Sign in with your invited email address.' };
    const { data, error } = await safeRpc(this.client, 'has_early_access');
    if (error) return { ok: false, error: 'Could not verify early access. Please try again.' };
    if (data !== true || this.user?.id !== userId) {
      return { ok: false, error: 'Early access requires a confirmed, invited email address.' };
    }
    return { ok: true, userId };
  }

  async signOut() {
    if (!this.client) return;
    await this.client.auth.signOut();
  }

  /** Konto mit allen Daten löschen (Datenschutz). Ergebnis: true/false */
  async deleteAccount() {
    if (!this.signedIn) return false;
    const { error } = await this.client.rpc('delete_my_account');
    if (error) {
      console.warn('Account not deleted', error);
      return false;
    }
    await this.client.auth.signOut();
    return true;
  }
}

export const auth = new Auth();
