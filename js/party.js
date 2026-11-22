// ==========================================================================
// party.js – Crew (Freunde, die zusammen fahren)
//
// Neu (Crew statt Host-Party): Man lädt Freunde in seine Crew ein. Jeder
// wählt seinen Park selbst über "Drop in" – wer im gleichen Park fährt, sieht
// die anderen dort. Es gibt keinen Host mehr, der alles beendet: jeder kann
// kommen und gehen. (Technisch weiter eine party_sessions-Zeile + Realtime-
// Kanal; jedes Mitglied meldet seinen aktuellen Park in der Presence.)
//
// Die Session liegt in der Tabelle party_sessions. Alles Live läuft über
// einen Realtime-Kanal "party:<id>":
//   Presence  wer ist da (Name, Outfit, Lobby/Fahren, bester Run)
//   Broadcast pos  (Position + Pose, ~6/s), park (Host wechselt), end
// Sicherheitsnetze: Kanal baut sich nach Fehlern neu auf, Mitglieder prüfen den
// Status in der Datenbank, wer kurz weg ist, bleibt 12 s als "Reconnecting".
// Jeder kann jederzeit gehen. Die Crew endet erst, wenn ihr Ersteller sie
// allein verlässt (oder ein alter Client sie beendet).
// ==========================================================================

import { auth } from './auth.js';
import { outfit } from './outfit.js';
import { LINES, lineById } from './lines.js';
import { cleanSpec, toLine } from './parkbuilder.js';
import { captureRig } from './remote.js';

const HOST_TIMEOUT = 10000;     // ms ohne Host (nach der Wackel-Zeit GRACE) → Session vorbei
// Supabase lässt pro Spieler nur eine begrenzte Zahl Nachrichten pro Sekunde durch.
// Wer darüber liegt, wird gedrosselt: seine Nachrichten kommen nicht mehr an.
// Darum: Position 6×/s (dazwischen wird weich interpoliert), still/Pause/Lift 1×/s.
// Beim Fahren: alle 0.2 s eine Haltung aufnehmen, je 3 gebündelt senden
// (1.7 Nachrichten/s statt 5). Die anderen spielen sie ~0.8 s verzögert flüssig ab.
// Neu: alle 0.1 s eine Haltung, je 3 gebündelt (3.3 Nachrichten/s) – die
// anderen spielen nur so viel verzögert ab, wie die Verbindung braucht
// (remote.js misst das pro Fahrer, typisch 0.35–0.5 s statt fest 0.85 s).
const SAMPLE_EVERY = 0.1;       // s zwischen zwei aufgenommenen Haltungen
const BATCH = 3;                // Haltungen pro Nachricht
const SEND_EVERY = SAMPLE_EVERY;
const SEND_IDLE = 1;            // s zwischen Updates in Pause / Lift
const STATUS_POLL = 15000;      // ms: Mitglieder prüfen in der Datenbank, ob die Session noch läuft
const HEARTBEAT = 20000;        // ms: Host hält die Session in der Liste frisch
const STALE = 60000;            // ms: ohne Lebenszeichen vom Host gilt die Session als tot
const GRACE = 12000;            // ms: kurz weg (Verbindung wackelt) → noch nicht aus der Lobby werfen
const RETRACK = 30000;          // ms: eigene Anwesenheit regelmässig neu melden
const SAVE_KEY = 'steezers.party.v1'; // aktuelle Session (nach dem Neuladen wieder beitreten)
// Allein = keine Crew (Wunsch des Besitzers): wer nach dem Zusammenfahren allein
// übrig bleibt, verlässt die Crew automatisch. Wer eingeladen hat, wartet ohne
// Crew, bis jemand annimmt; wer beitritt und niemanden antrifft, geht wieder.
const ALONE_MS = 4000;          // ms allein (nach GRACE), dann Crew weg
const EMPTY_MS = 12000;         // ms nach dem Beitreten: niemand da → wieder raus
const INVITE_TTL = 6 * 3600e3; // ms: so lange gilt eine Crew-Einladung
export const PARTY_MAX = 8;     // mehr Fahrer passen nicht in die Lobby

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));

// Crew-Chat im Browser merken (keine Datenbank): nach einem Reload in derselben
// Crew ist der Verlauf wieder da; eine andere Crew startet leer. Max. 12 h alt.
const CHAT_KEY = 'steezers.crewchat.v1';
const CHAT_MAX_AGE = 12 * 3600 * 1000;
function loadChat(sessionId) {
  try {
    const d = JSON.parse(localStorage.getItem(CHAT_KEY) || 'null');
    if (!d || d.id !== sessionId || Date.now() - (d.at || 0) > CHAT_MAX_AGE || !Array.isArray(d.msgs)) return [];
    return d.msgs.filter((m) => m && typeof m.text === 'string' && m.id).slice(-CHAT_KEEP);
  } catch (err) { return []; }
}
function saveChat(sessionId, msgs) {
  try { localStorage.setItem(CHAT_KEY, JSON.stringify({ id: sessionId, at: Date.now(), msgs: msgs.slice(-CHAT_KEEP) })); } catch (err) { /* privat / voll */ }
}
const CHAT_KEEP = 80;   // Chat + Feed zusammen
const msgId = () => uuid();

class PartyService {
  constructor() {
    this.session = null;        // Zeile aus party_sessions
    this.members = [];          // [{ id, name, outfit, state, best, bestTrick, host }]
    this.chat = [];             // Crew-Chat: [{ id, name, text, at }] (nur im Speicher, neue Crew = leer)
    this.riders = new Map();    // id → letzte Position/Pose
    this.best = 0;
    this.bestTrick = '';
    this.state = 'lobby';       // eigener Status: lobby | riding | paused
    this.myPark = '';           // Park, in dem ich gerade fahre ('' = im Menü)
    this.ended = null;          // { board, reason } wenn die Session vorbei ist
    this.listeners = new Set();
    this._cgFns = new Set();     // Crew-Games (crew-game.js)
    this.battle = null;          // laufendes Crew-Game fürs Live-Board im HUD
    this._channel = null;
    this._sendT = 0;
    this._hostSeen = 0;
    this._beat = 0;
    // Run im Ziel: Bestwert der Session aktualisieren
    window.addEventListener('steezers:run', (e) => this._onRun(e.detail));
    // neues Outfit: die anderen sehen es sofort
    outfit.subscribe(() => { if (this.active) this._track(); });
    // Seite neu geladen: zurück in die Party, falls sie noch läuft
    auth.subscribe(() => this._resume());
  }

  get active() { return !!this.session && !this.ended; }
  /** Wirklich in einer Crew: mindestens ein anderer Fahrer ist da */
  get isCrew() { return this.active && this.members.some((m) => m.id !== this.myId); }
  /** Eingeladen, aber noch niemand angenommen (zählt nicht als Crew) */
  get waiting() { return this.active && !this.isCrew && !!this._mine && !this._hadCrew; }
  get isHost() { return !!(this.session && auth.user && this.session.host === auth.user.id); }
  get myId() { return auth.user ? auth.user.id : null; }
  get parkId() { return this.myPark || null; }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(what = 'change') { for (const fn of this.listeners) fn(what, this); }

  // ------------------------------------------------------------------------
  // Sessions finden, erstellen, beitreten
  // ------------------------------------------------------------------------

  /** Offene Sessions, die ich sehen darf (Freunde / Einladungen) */
  async listOpen() {
    if (!auth.signedIn) return { sessions: [], invites: new Set() };
    const c = auth.client;
    const [s, i] = await Promise.all([
      c.from('party_sessions').select('*').eq('status', 'open'),
      c.from('party_invites').select('*').eq('invitee', auth.user.id),
    ]);
    const now = Date.now();
    // alte Einladungen (älter als INVITE_TTL) nicht mehr zeigen
    const invites = new Set((i.data || []).filter((r) => !r.created_at || now - Date.parse(r.created_at) < INVITE_TTL).map((r) => r.session_id));
    // Crews leben ohne Host-Herzschlag: Einladungen gelten, solange die Crew offen ist
    const sessions = (s.data || []).filter((r) => r.host !== auth.user.id && (invites.has(r.id) || now - new Date(r.updated_at || r.created_at).getTime() < STALE));
    if (s.error) return { sessions: [], invites, error: /relation|does not exist|schema cache/i.test(s.error.message) ? 'Party is not set up yet (run supabase/schema.sql).' : s.error.message };
    return { sessions, invites };
  }

  /** Neue Session (Host). access: 'invite' | 'friends' */
  async create({ access, park, parkSpec = null }) {
    if (!auth.signedIn) return { ok: false, error: 'Sign in to start a party.' };
    const row = {
      id: uuid(), host: auth.user.id, host_name: auth.profile.username, access, park,
      park_spec: parkSpec, status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    // eigene alte Sessions (Tab zu, ohne Beenden) schliessen
    await auth.client.from('party_sessions').update({ status: 'ended' }).eq('host', auth.user.id).eq('status', 'open').then(() => {}, () => {});
    const { error } = await auth.client.from('party_sessions').insert(row);
    if (error) return { ok: false, error: /relation|does not exist|schema cache/i.test(error.message) ? 'Party is not set up yet (run supabase/schema.sql).' : error.message };
    await this._enter(row, { mine: true });
    return { ok: true };
  }

  async join(row) {
    if (!auth.signedIn) return { ok: false, error: 'Sign in to join a party.' };
    if ((row.riders || 0) >= PARTY_MAX) return { ok: false, error: `This party is full (${PARTY_MAX}/${PARTY_MAX}).` };
    await this._enter(row);
    // Gleichzeitig beigetreten und schon voll? Wer zuletzt kam, geht wieder.
    await new Promise((r) => setTimeout(r, 1200));
    const order = [...this.members].sort((a, b) => (b.host - a.host) || ((a.joined || 0) - (b.joined || 0)));
    if (order.length > PARTY_MAX && order.findIndex((m) => m.id === this.myId) >= PARTY_MAX) {
      await this._close();
      this._forget();
      this.session = null;
      this.members = [];
      this._emit('left');
      return { ok: false, error: `This party is full (${PARTY_MAX}/${PARTY_MAX}).` };
    }
    this.postFeed('joined the crew');
    return { ok: true };
  }

  async _enter(row, { mine = false, had = false } = {}) {
    this._joined = Date.now();
    this._mine = mine;
    this._hadCrew = had;
    this._aloneSince = 0;
    await this._close();
    this.session = row;
    this.ended = null;
    this.best = 0;
    this.bestTrick = '';
    this._parkBests = new Map();   // Park → { best, bestTrick } in dieser Crew
    this.chat = loadChat(row.id);   // nach einem Reload in derselben Crew ist der Verlauf wieder da
    this.state = 'lobby';
    this.members = [];
    this.riders.clear();
    this._hostSeen = Date.now();
    this._registerPark();
    this._seen = new Map();
    this._membersKey = '';
    await this._openChannel();
    this._retrack = setInterval(() => this._track(), RETRACK);
    this._onVisible = () => { if (!document.hidden && this._channel) this._track(); };
    document.addEventListener('visibilitychange', this._onVisible);
    this._watch = 0;   // Crew: kein Ende, wenn der Ersteller geht
    // Sicherheitsnetz, falls eine Nachricht verloren geht: Status und Park aus der Datenbank
    if (!this.isHost) this._statusTimer = setInterval(() => this._pollStatus(), STATUS_POLL);
    if (this.isHost) {
      this._heartbeat();
      this._beatTimer = setInterval(() => this._heartbeat(), HEARTBEAT);
    }
    this._save();
    this._emit('joined');
    this._loadHistory(row.id);
  }

  /** Chat + Feed der Crew aus der Datenbank (neues Gerät / Reload). Ohne Tabelle: nur lokal. */
  async _loadHistory(sid) {
    try {
      const { data, error } = await auth.client.from('crew_messages')
        .select('id,user_id,name,kind,body,created_at').eq('session_id', sid)
        .order('created_at', { ascending: false }).limit(CHAT_KEEP);
      if (error || !data || !this.session || this.session.id !== sid) return;
      for (const r of data) {
        if (this.chat.some((m) => m.mid === r.id)) continue;
        this.chat.push({ mid: r.id, id: r.user_id, name: r.name || 'Rider', kind: r.kind === 'feed' ? 'feed' : 'chat', text: r.body, at: Date.parse(r.created_at) || Date.now() });
      }
      this.chat.sort((a, b) => a.at - b.at);
      if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
      saveChat(sid, this.chat);
      this._emit('chat');
    } catch (err) { /* offline */ }
  }

  /**
   * Realtime-Kanal der Session öffnen. Fällt er aus (Fehler, Zeitüberschreitung),
   * wird er nach kurzer Pause neu aufgebaut – sonst steht man plötzlich allein da.
   */
  async _openChannel() {
    const id = this.session.id;
    const ch = auth.client.channel(`party:${id}`, { config: { presence: { key: auth.user.id }, broadcast: { self: false } } });
    ch.on('presence', { event: 'sync' }, () => { if (this._channel === ch) this._sync(); });
    ch.on('broadcast', { event: 'pos' }, ({ payload }) => { if (this._channel === ch) this._onPos(payload); });
    ch.on('broadcast', { event: 'park' }, ({ payload }) => { if (this._channel === ch) this._onPark(payload); });
    ch.on('broadcast', { event: 'chat' }, ({ payload }) => { if (this._channel === ch) this._onChat(payload); });
    ch.on('broadcast', { event: 'cg' }, ({ payload }) => { if (this._channel === ch && payload) for (const fn of this._cgFns) fn(payload); });
    ch.on('broadcast', { event: 'bye' }, ({ payload }) => {
      // jemand hat die Crew verlassen: sofort weg (nicht erst nach GRACE)
      if (this._channel !== ch || !payload || !payload.id || !this._seen) return;
      this._seen.delete(payload.id);
      this._sync();
    });
    ch.on('broadcast', { event: 'kick' }, ({ payload }) => { if (this._channel === ch) this._onKick(payload); });
    ch.on('broadcast', { event: 'end' }, ({ payload }) => { if (this._channel === ch) this._finish(payload && payload.reason ? payload.reason : 'ended'); });
    this._channel = ch;
    let first = true;
    await new Promise((resolve) => {
      ch.subscribe((status) => {
        if (this._channel !== ch) return;
        if (status === 'SUBSCRIBED') {
          // auch nach einem Wiederverbinden: Anwesenheit (neu) melden
          if (!first) this._track();
          first = false;
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          resolve();
          this._reopenSoon(ch);
        }
      });
      setTimeout(resolve, 5000);
    });
    if (this._channel === ch) await this._track();
  }

  _reopenSoon(ch) {
    if (this._reopening) return;
    this._reopening = true;
    setTimeout(async () => {
      this._reopening = false;
      if (!this.active || this._channel !== ch) return;
      this._channel = null;
      try { await auth.client.removeChannel(ch); } catch (err) { /* */ }
      if (this.active) await this._openChannel();
    }, 2000);
  }

  /** Nach dem Neuladen: gespeicherte Session wieder betreten, wenn sie noch offen ist */
  async _resume() {
    // abgemeldet: Party verlassen (lokal), Kanal zu
    if (!auth.signedIn && this.session) {
      await this._close();
      this.session = null;
      this.ended = null;
      this.members = [];
      this._emit('left');
      return;
    }
    if (!auth.signedIn || this.session || this._resuming) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (err) { /* */ }
    if (!saved || !saved.id) return;
    this._resuming = true;
    try {
      const { data } = await auth.client.from('party_sessions').select('*').eq('id', saved.id);
      const row = data && data[0];
      // Crew: offen = wieder beitreten (es gibt keinen Host, der sie am Leben hält)
      if (row && row.status === 'open' && !this.session) await this._enter(row, { mine: !!saved.mine, had: !!saved.had });
      else this._forget();
    } catch (err) {
      this._forget();
    } finally {
      this._resuming = false;
    }
  }

  _save() {
    if (!this.session) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ id: this.session.id, mine: !!this._mine, had: !!this._hadCrew })); } catch (err) { /* */ }
  }

  /** Allein übrig? Dann ist man in keiner Crew mehr (automatisch raus). */
  _checkAlone() {
    if (!this.active || this._leavingAlone) return;
    const others = this.members.some((m) => m.id !== this.myId);
    if (others) {
      this._aloneSince = 0;
      if (!this._hadCrew) { this._hadCrew = true; this._save(); }
      return;
    }
    const now = Date.now();
    // Eingeladen und am Warten: bleibt (unsichtbar), bis jemand annimmt
    if (!this._hadCrew && this._mine) return;
    // gerade beigetreten / neu geladen: kurz warten, bis die anderen gemeldet sind
    if (now - (this._joined || 0) < EMPTY_MS) return;
    if (!this._aloneSince) { this._aloneSince = now; return; }
    if (now - this._aloneSince < ALONE_MS) return;
    this._leavingAlone = true;
    this.leave().finally(() => { this._leavingAlone = false; });
  }

  _forget() {
    try { localStorage.removeItem(SAVE_KEY); } catch (err) { /* */ }
  }

  /** Park der Session bekannt machen (eigene Parks mit Spec registrieren) */
  _registerPark() {
    const s = this.session;
    if (s && s.park_spec) {
      const spec = cleanSpec({ ...s.park_spec, id: s.park });
      if (spec) toLine(spec);
    }
  }

  _meta() {
    return {
      id: auth.user.id,
      name: auth.profile ? auth.profile.username : 'Rider',
      outfit: { ...outfit.ids },
      state: this.state,
      best: this.best,
      bestTrick: this.bestTrick,
      park: this.state === 'lobby' ? '' : this.myPark,
      host: this.isHost,
      joined: this._joined,
    };
  }

  _track() {
    if (!this._channel) return Promise.resolve();
    // eigene Werte sofort lokal übernehmen (Board/Lobby), dann an die anderen
    this._sync();
    return this._channel.track(this._meta());
  }

  _sync() {
    const st = this._channel ? this._channel.presenceState() : {};
    const now = Date.now();
    const seen = this._seen || (this._seen = new Map());
    for (const metas of Object.values(st)) {
      if (!metas || !metas[0]) continue;
      const m = metas[metas.length - 1];
      seen.set(m.id, { m, at: now });
    }
    // Wer gerade aus der Liste fällt, bleibt kurz drin (Verbindung wackelt, Tab im
    // Hintergrund). Erst nach GRACE ohne Meldung ist er wirklich weg.
    const live = new Set(Object.values(st).filter((x) => x && x[0]).map((x) => x[x.length - 1].id));
    const list = [];
    for (const [id, e] of seen) {
      if (id === this.myId) continue; // sich selbst immer mit den aktuellen eigenen Werten
      if (live.has(id)) list.push(e.m);
      else if (now - e.at < GRACE) list.push({ ...e.m, away: true });
      else seen.delete(id);
    }
    // man selbst steht immer in der Liste (auch wenn die eigene Meldung noch unterwegs ist)
    if (this.myId && this.session) list.push(this._meta());
    if (!this._graceTimer) this._graceTimer = setInterval(() => { if (this._channel) this._sync(); }, 3000);
    list.sort((a, b) => (b.host - a.host) || (b.best - a.best) || a.name.localeCompare(b.name));
    this.members = list;
    if (list.some((m) => m.host)) this._hostSeen = Date.now();
    // Host: Anzahl Fahrer in der Liste der offenen Partys aktuell halten (x/8)
    if (this.isHost && this.session && list.length !== this._ridersSent) {
      this._ridersSent = list.length;
      auth.client.from('party_sessions').update({ riders: list.length }).eq('id', this.session.id).then(() => {}, () => {});
    }
    // Wer weg ist, verschwindet von der Piste
    for (const id of [...this.riders.keys()]) if (!list.some((m) => m.id === id)) this.riders.delete(id);
    this._checkAlone();
    // nur melden, wenn sich etwas geändert hat (sonst zeichnet die Lobby ständig neu)
    const key = JSON.stringify(list.map((m) => [m.id, m.name, m.state, m.park, m.best, m.bestTrick, m.host, !!m.away, m.outfit]));
    if (key === this._membersKey) return;
    this._membersKey = key;
    this._emit('members');
  }

  async _pollStatus() {
    if (!this.active || this.isHost || this._polling) return;
    this._polling = true;
    try {
      const id = this.session.id;
      const { data } = await auth.client.from('party_sessions').select('*').eq('id', id);
      const row = data && data[0];
      if (!this.active || !this.session || this.session.id !== id) return;
      if (!row || row.status !== 'open') this._finish('ended');
    } catch (err) { /* nächster Versuch */ } finally {
      this._polling = false;
    }
  }

  _checkHost() {
    if (!this.active || this.isHost) return;
    // Presence meldet nur Änderungen: solange der Host in der Liste steht, ist er da
    if (this.members.some((m) => m.host)) this._hostSeen = Date.now();
    if (Date.now() - this._hostSeen > HOST_TIMEOUT) this._finish('host-left');
  }

  _heartbeat() {
    if (!this.isHost || !this.active) return;
    // Supabase-Abfragen laufen erst mit then/await
    auth.client.from('party_sessions').update({ updated_at: new Date().toISOString() }).eq('id', this.session.id).then(() => {}, () => {});
  }

  // ------------------------------------------------------------------------
  // Während der Session
  // ------------------------------------------------------------------------

  /** lobby | riding | paused (Pause/Ergebnis: steht halbdurchsichtig im Park) */
  setState(state, park = null) {
    if (park !== null && park !== this.myPark) {
      this.myPark = park;
      this.riders.clear();
      // Bestwert pro Park merken: wer den Park verlässt und wieder kommt,
      // hat seinen Score dort noch (vorher wieder 0)
      this._loadParkBest();
      if (this.active && this.state !== 'lobby') { this._track(); this._emit('members'); }
    }
    if (!this.active || this.state === state) return;
    this.state = state;
    if (state === 'lobby') this._sendPos(null);
    this._track();
    this._emit('members');
  }

  /** Pro Frame im Spiel: eigene Position an die anderen senden (~10/s) */
  tick(dt, game) {
    if (!this.active || this.state === 'lobby' || !game) return;
    // Niemand sonst im Park? Dann nichts senden (spart Supabase-Nachrichten –
    // im Gratis-Plan gibt es nur 2 Mio. pro Monat)
    if (!this.members.some((m) => m.id !== this.myId && m.state !== 'lobby' && !m.away && m.park === this.myPark)) { this._sendT = SEND_EVERY; this._frames = []; return; }
    this._sendT += dt;
    const lift = game.phase === 'lift' || game.phase === 'toLift';
    const idle = lift || this.state === 'paused';
    if (this._sendT < (idle ? SEND_IDLE : SAMPLE_EVERY)) return;
    this._sendT = 0;
    // Im Lift: für die anderen unsichtbar, bis man oben wieder rauskommt
    if (lift) {
      this._frames = [];
      this._sendPos({ lift: 1, park: this.parkId });
      return;
    }
    const now = Date.now();
    const frames = this._frames || (this._frames = []);
    frames.push({ ...this._capture(game.player), ts: now });
    // Pause: sofort (einzeln, 1×/s); beim Fahren: je BATCH Haltungen zusammen
    if (!idle && frames.length < BATCH) return;
    this._sendPos({
      f: frames.map((fr) => { const { ts, ...rest } = fr; return { o: ts - now, ...rest }; }),
      ps: this.state === 'paused' ? 1 : 0,
      park: this.parkId,
    }, now);
    this._frames = [];
  }

  /** Aktuelle Haltung des eigenen Fahrers (Position, Drehung, alle Gelenke) */
  _capture(player) {
    const rig = player.rig;
    const q = rig.pivot.quaternion;
    const pp = rig.pivot.position;
    const rp = rig.root.position;
    return {
      p: [rp.x, rp.y, rp.z].map((v) => +v.toFixed(3)),
      pv: [pp.x, pp.y, pp.z].map((v) => +v.toFixed(3)),
      q: [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(4)),
      j: captureRig(rig),
    };
  }

  _sendPos(data, t = Date.now()) {
    if (!this._channel) return;
    this._channel.send({ type: 'broadcast', event: 'pos', payload: { id: auth.user.id, t, ...(data || { gone: true }) } });
  }

  _onPos(p) {
    if (!p || !p.id || p.id === (auth.user && auth.user.id)) return;
    if (p.gone || p.park !== this.parkId) { this.riders.delete(p.id); return; }
    const now = performance.now();
    const prev = this.riders.get(p.id);
    if (p.lift) { this.riders.set(p.id, { id: p.id, lift: 1, park: p.park, at: now }); return; }
    if (!Array.isArray(p.f) || !p.f.length) return;
    // Uhr des Senders auf unsere umrechnen: kleinste Verzögerung merken,
    // langsam nachgeben (Uhren laufen nie ganz gleich)
    const est = p.t - now;
    const offset = prev && prev.offset !== undefined ? Math.max(est, prev.offset - 2) : est;
    const buf = prev && prev.buf && !prev.lift ? prev.buf : [];
    for (const fr of p.f) buf.push({ ...fr, ts: p.t + (fr.o || 0) });
    buf.sort((a, b) => a.ts - b.ts);
    while (buf.length > 24) buf.shift();
    // Wackeln der Verbindung messen: wie viel später als am schnellsten kam
    // dieses Paket? Spitzen merken, nach ~2–3 s wieder vergessen (seltene Aussetzer überbrückt das Weiterrutschen)
    const late = Math.max(0, offset - est);
    const span = p.f.length > 1 ? -Math.min(...p.f.map((fr) => fr.o || 0)) : 0;
    const jit = Math.max(late, prev && prev.jit ? prev.jit * 0.92 : late);
    const sp = Math.max(span, prev && prev.span ? prev.span * 0.97 : span);
    this.riders.set(p.id, { id: p.id, park: p.park, ps: p.ps, buf, offset, jit, span: sp, delay: prev ? prev.delay : undefined, at: now });
  }

  // ------------------------------------------------------------------------
  // Crew-Chat (Broadcast über den Crew-Kanal, keine Datenbank)
  // ------------------------------------------------------------------------

  /** Nachricht an die Crew. Rückgabe false = nicht gesendet (leer, zu schnell, keine Crew) */
  sendChat(text, kind = 'chat') {
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, kind === 'feed' ? 200 : 140);
    if (!t || !this.active || !this._channel) return false;
    const now = Date.now();
    if (kind === 'chat') {
      if (now - (this._chatAt || 0) < 800) return false;   // Rate-Limit
      this._chatAt = now;
    }
    const msg = { mid: msgId(), id: auth.user.id, name: auth.profile ? auth.profile.username : 'Rider', kind, text: t, at: now };
    this._addChat(msg);   // eigene Nachricht lokal (broadcast.self ist aus)
    this._channel.send({ type: 'broadcast', event: 'chat', payload: msg }).catch(() => {});
    // Verlauf in der Datenbank (andere Geräte, Reload); fehlt die Tabelle: egal
    auth.client.from('crew_messages').insert({ id: msg.mid, session_id: this.session.id, user_id: msg.id, name: String(msg.name).slice(0, 24), kind, body: t })
      .then(() => {}, () => {});
    return true;
  }

  /** Feed: automatische Meldung an die Crew ("joined the crew", neuer Bestwert …) */
  postFeed(text) { return this.sendChat(text, 'feed'); }

  /** Crew-Games: Nachrichten empfangen / senden (Broadcast 'cg', keine Datenbank) */
  onGame(fn) { this._cgFns.add(fn); return () => this._cgFns.delete(fn); }
  sendGame(payload) {
    if (!this.active || !this._channel) return false;
    this._channel.send({ type: 'broadcast', event: 'cg', payload: { ...payload, by: this.myId } }).catch(() => {});
    return true;
  }

  /** Host: Mitglied aus der Crew werfen (Einladung löschen + Nachricht an ihn) */
  async kick(id) {
    if (!this.isHost || !this.active || !id || id === this.myId) return false;
    auth.client.from('party_invites').delete().eq('session_id', this.session.id).eq('invitee', id).then(() => {}, () => {});
    try { await this._channel.send({ type: 'broadcast', event: 'kick', payload: { id, by: this.myId } }); } catch (err) { return false; }
    this.members = this.members.filter((m) => m.id !== id);
    this._emit('members');
    return true;
  }

  _onKick(p) {
    // nur der Host darf werfen, und nur mich betrifft es
    if (!p || !this.session || p.by !== this.session.host || p.id !== this.myId) return;
    this.leave().then(() => this._emit('kicked'));
  }

  _onChat(p) {
    if (!p || typeof p.text !== 'string' || !p.id) return;
    // nur Mitglieder der Crew
    if (!this.members.some((m) => m.id === p.id)) return;
    if (p.mid && this.chat.some((m) => m.mid === p.mid)) return;
    this._addChat({ mid: p.mid || msgId(), id: p.id, name: String(p.name || 'Rider').slice(0, 16), kind: p.kind === 'feed' ? 'feed' : 'chat', text: p.text.slice(0, 200), at: Date.now() });
  }

  _addChat(m) {
    this.chat.push(m);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
    if (this.session) saveChat(this.session.id, this.chat);
    this._emit('chat');
  }

  _onRun({ lineId, score, bestTrick }) {
    // nur Runs im Party-Park zählen, nicht Solo-Fahrten von der Startseite
    if (!this.active || this.state === 'lobby' || lineId !== this.parkId) return;
    if (score > this.best) {
      this.best = score;
      this.bestTrick = bestTrick || '';
      if (!this._parkBests) this._parkBests = new Map();
      this._parkBests.set(lineId, { best: score, bestTrick: this.bestTrick });
      this._track();
      this._emit('best');
      if (score >= 500) this.postFeed(`new best run on ${lineById(lineId).name}: ${Math.round(score).toLocaleString('en-US')}${this.bestTrick ? ` · ${this.bestTrick}` : ''}`);
    }
  }

  // ------------------------------------------------------------------------
  // Host: Park wechseln, einladen, beenden
  // ------------------------------------------------------------------------

  async changePark(lineId) {
    if (!this.isHost || !this.active || lineId === this.parkId) return;
    const def = lineById(lineId);
    const spec = def.custom ? def._spec || null : null;
    this.session = { ...this.session, park: lineId, park_spec: spec };
    await auth.client.from('party_sessions').update({ park: lineId, park_spec: spec }).eq('id', this.session.id);
    try { await this._channel.send({ type: 'broadcast', event: 'park', payload: { park: lineId, park_spec: spec } }); } catch (err) { /* Mitglieder holen den Park sonst aus der Datenbank */ }
    this._resetBoard();
    this._emit('park');
  }

  _onPark({ park, park_spec }) {
    if (!this.session) return;
    this.session = { ...this.session, park, park_spec };
    this._registerPark();
    this._resetBoard();
    this._emit('park');
  }

  _resetBoard() {
    this._loadParkBest();
    this.riders.clear();
    this._track();
  }

  /** Eigener Bestwert im aktuellen Park (aus dieser Crew-Session), sonst 0 */
  _loadParkBest() {
    const b = this._parkBests && this.myPark ? this._parkBests.get(this.myPark) : null;
    this.best = b ? b.best : 0;
    this.bestTrick = b ? b.bestTrick : '';
  }

  /** Freund in die Crew einladen (ohne Crew: zuerst eine Crew anlegen) */
  async invite(friendId) {
    if (!auth.signedIn) return { ok: false, error: 'Sign in to ride with friends.' };
    if (!this.active) {
      const r = await this.create({ access: 'invite', park: this.myPark || LINES[0].id });
      if (!r.ok) return r;
    }
    const { error } = await auth.client.from('party_invites').insert({ session_id: this.session.id, invitee: friendId });
    const ok = !error || /duplicate/i.test(error.message);
    // Freund sofort benachrichtigen (sonst merkt er es erst bei der nächsten Abfrage)
    if (ok) auth.ping(friendId, 'invite');
    return { ok, error: ok ? null : /row-level|policy/i.test(error.message) ? 'Only the rider who started the crew can invite right now.' : error.message };
  }

  /** Crew verlassen. Die anderen fahren weiter; allein: Crew schliessen. */
  async leave() {
    if (!this.session) return;
    const alone = !this.members.some((m) => m.id !== this.myId && !m.away);
    if (!alone) this.postFeed('left the crew');
    if (this._channel) this._channel.send({ type: 'broadcast', event: 'bye', payload: { id: this.myId } }).catch(() => {});
    // eigene Einladung löschen (sonst taucht die Crew wieder als Einladung auf)
    if (!this.isHost) auth.client.from('party_invites').delete().eq('session_id', this.session.id).eq('invitee', auth.user.id).then(() => {}, () => {});
    if (this.isHost && alone) {
      // erst die Datenbank (Mitglieder prüfen sie regelmässig), dann die Nachricht abwarten
      await auth.client.from('party_sessions').update({ status: 'ended' }).eq('id', this.session.id).then(() => {}, () => {});
      if (this._channel) {
        try { await this._channel.send({ type: 'broadcast', event: 'end', payload: { reason: 'ended' } }); } catch (err) { /* */ }
        await new Promise((r) => setTimeout(r, 300));
      }
      this._finish('ended', true);
    } else {
      await this._close();
      this._forget();
      this.session = null;
      this.ended = null;
      this._emit('left');
    }
  }

  /** Session vorbei: End-Board merken, Kanal schliessen */
  _finish(reason, self = false) {
    if (!this.session || this.ended) return;
    // Crew: kein End-Board mehr – einfach raus, alle fahren solo weiter
    this._forget();
    this._close();
    this.session = null;
    this.ended = null;
    this.members = [];
    this.riders.clear();
    this._emit('ended');
    this._emit('left');
  }

  /** Nach dem End-Board: alles zurücksetzen */
  dismiss() {
    this._forget();
    this.session = null;
    this.ended = null;
    this.members = [];
    this._emit('left');
  }

  async _close() {
    clearInterval(this._watch);
    clearInterval(this._beatTimer);
    clearInterval(this._retrack);
    clearInterval(this._statusTimer);
    clearInterval(this._graceTimer);
    this._graceTimer = 0;
    if (this._onVisible) document.removeEventListener('visibilitychange', this._onVisible);
    this._seen = new Map();
    this.riders.clear();
    if (this._channel) {
      const ch = this._channel;
      this._channel = null;
      try { await ch.untrack(); } catch (err) { /* */ }
      this._reopening = false;
      try { await auth.client.removeChannel(ch); } catch (err) { /* */ }
    }
  }
}

export const party = new PartyService();
