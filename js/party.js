// ==========================================================================
// party.js – Party-Session (Host + Freunde fahren im gleichen Park)
//
// Die Session liegt in der Tabelle party_sessions. Alles Live läuft über
// einen Realtime-Kanal "party:<id>":
//   Presence  wer ist da (Name, Outfit, Lobby/Fahren, bester Run)
//   Broadcast pos  (Position + Pose, ~10/s), park (Host wechselt), end
// Ein Mitglied kann jederzeit in die Lobby und zurück. Verlässt der Host
// die Session (oder ist > 15 s weg), ist sie für alle beendet.
// ==========================================================================

import { auth } from './auth.js';
import { outfit } from './outfit.js';
import { lineById } from './lines.js';
import { cleanSpec, toLine } from './parkbuilder.js';
import { captureRig } from './remote.js';

const HOST_TIMEOUT = 15000;     // ms ohne Host → Session vorbei
const SEND_EVERY = 0.1;         // s zwischen Positions-Updates
const HEARTBEAT = 30000;        // ms: Host hält die Session in der Liste frisch
const STALE = 2 * 60 * 1000;    // ms: ältere offene Sessions gelten als tot

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));

class PartyService {
  constructor() {
    this.session = null;        // Zeile aus party_sessions
    this.members = [];          // [{ id, name, outfit, state, best, bestTrick, host }]
    this.riders = new Map();    // id → letzte Position/Pose
    this.best = 0;
    this.bestTrick = '';
    this.state = 'lobby';       // eigener Status: lobby | riding
    this.ended = null;          // { board, reason } wenn die Session vorbei ist
    this.listeners = new Set();
    this._channel = null;
    this._sendT = 0;
    this._hostSeen = 0;
    this._beat = 0;
    // Run im Ziel: Bestwert der Session aktualisieren
    window.addEventListener('steezers:run', (e) => this._onRun(e.detail));
    // neues Outfit: die anderen sehen es sofort
    outfit.subscribe(() => { if (this.active) this._track(); });
  }

  get active() { return !!this.session && !this.ended; }
  get isHost() { return !!(this.session && auth.user && this.session.host === auth.user.id); }
  get myId() { return auth.user ? auth.user.id : null; }
  get parkId() { return this.session ? this.session.park : null; }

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
    const invites = new Set((i.data || []).map((r) => r.session_id));
    const now = Date.now();
    const sessions = (s.data || []).filter((r) => r.host !== auth.user.id && now - new Date(r.updated_at || r.created_at).getTime() < STALE);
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
    const { error } = await auth.client.from('party_sessions').insert(row);
    if (error) return { ok: false, error: /relation|does not exist|schema cache/i.test(error.message) ? 'Party is not set up yet (run supabase/schema.sql).' : error.message };
    await this._enter(row);
    return { ok: true };
  }

  async join(row) {
    if (!auth.signedIn) return { ok: false, error: 'Sign in to join a party.' };
    await this._enter(row);
    return { ok: true };
  }

  async _enter(row) {
    await this._close();
    this.session = row;
    this.ended = null;
    this.best = 0;
    this.bestTrick = '';
    this.state = 'lobby';
    this.members = [];
    this.riders.clear();
    this._hostSeen = Date.now();
    this._registerPark();
    const ch = auth.client.channel(`party:${row.id}`, { config: { presence: { key: auth.user.id }, broadcast: { self: false } } });
    ch.on('presence', { event: 'sync' }, () => this._sync());
    ch.on('broadcast', { event: 'pos' }, ({ payload }) => this._onPos(payload));
    ch.on('broadcast', { event: 'park' }, ({ payload }) => this._onPark(payload));
    ch.on('broadcast', { event: 'end' }, ({ payload }) => this._finish(payload && payload.reason ? payload.reason : 'ended'));
    ch.on('broadcast', { event: 'kick' }, ({ payload }) => { if (payload && payload.id === auth.user.id) this._finish('removed'); });
    this._channel = ch;
    await new Promise((resolve) => {
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') resolve(); });
      setTimeout(resolve, 4000);
    });
    await this._track();
    this._watch = setInterval(() => this._checkHost(), 1000);
    if (this.isHost) this._beatTimer = setInterval(() => this._heartbeat(), HEARTBEAT);
    this._emit('joined');
  }

  /** Park der Session bekannt machen (eigene Parks mit Spec registrieren) */
  _registerPark() {
    const s = this.session;
    if (s && s.park_spec) {
      const spec = cleanSpec({ ...s.park_spec, id: s.park });
      if (spec) toLine(spec);
    }
  }

  _track() {
    if (!this._channel) return Promise.resolve();
    return this._channel.track({
      id: auth.user.id,
      name: auth.profile.username,
      outfit: { ...outfit.ids },
      state: this.state,
      best: this.best,
      bestTrick: this.bestTrick,
      host: this.isHost,
    });
  }

  _sync() {
    const st = this._channel ? this._channel.presenceState() : {};
    const list = [];
    for (const metas of Object.values(st)) if (metas && metas[0]) list.push(metas[metas.length - 1]);
    list.sort((a, b) => (b.host - a.host) || (b.best - a.best) || a.name.localeCompare(b.name));
    this.members = list;
    if (list.some((m) => m.host)) this._hostSeen = Date.now();
    // Wer weg ist, verschwindet von der Piste
    for (const id of [...this.riders.keys()]) if (!list.some((m) => m.id === id)) this.riders.delete(id);
    this._emit('members');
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

  /** Lobby ↔ Fahren */
  setState(state) {
    if (!this.active || this.state === state) return;
    this.state = state;
    if (state !== 'riding') this._sendPos(null);
    this._track();
    this._emit('members');
  }

  /** Pro Frame im Spiel: eigene Position an die anderen senden (~10/s) */
  tick(dt, player) {
    if (!this.active || this.state !== 'riding' || !player) return;
    this._sendT += dt;
    if (this._sendT < SEND_EVERY) return;
    this._sendT = 0;
    const rig = player.rig;
    const q = rig.pivot.quaternion;
    const pp = rig.pivot.position;
    const rp = rig.root.position;
    this._sendPos({
      p: [rp.x, rp.y, rp.z].map((v) => +v.toFixed(3)),
      pv: [pp.x, pp.y, pp.z].map((v) => +v.toFixed(3)),
      q: [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(4)),
      j: captureRig(rig),
      park: this.parkId,
    });
  }

  _sendPos(data) {
    if (!this._channel) return;
    this._channel.send({ type: 'broadcast', event: 'pos', payload: { id: auth.user.id, t: Date.now(), ...(data || { gone: true }) } });
  }

  _onPos(p) {
    if (!p || !p.id || p.id === (auth.user && auth.user.id)) return;
    if (p.gone || p.park !== this.parkId) { this.riders.delete(p.id); return; }
    const prev = this.riders.get(p.id);
    this.riders.set(p.id, { ...p, prev: prev ? { p: prev.p } : null, prevT: prev ? prev.t : 0, at: performance.now() });
  }

  _onRun({ lineId, score, bestTrick }) {
    if (!this.active || lineId !== this.parkId) return;
    if (score > this.best) {
      this.best = score;
      this.bestTrick = bestTrick || '';
      this._track();
      this._emit('best');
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
    this._channel.send({ type: 'broadcast', event: 'park', payload: { park: lineId, park_spec: spec } });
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
    this.best = 0;
    this.bestTrick = '';
    this.riders.clear();
    this._track();
  }

  async invite(friendId) {
    if (!this.isHost || !this.active) return { ok: false };
    const { error } = await auth.client.from('party_invites').insert({ session_id: this.session.id, invitee: friendId });
    return { ok: !error || /duplicate/i.test(error.message), error: error && error.message };
  }

  /** Mitglied: Session verlassen. Host: Session für alle beenden. */
  async leave() {
    if (!this.session) return;
    if (this.isHost) {
      this._channel && this._channel.send({ type: 'broadcast', event: 'end', payload: { reason: 'ended' } });
      await auth.client.from('party_sessions').update({ status: 'ended' }).eq('id', this.session.id);
      this._finish('ended', true);
    } else {
      await this._close();
      this.session = null;
      this.ended = null;
      this._emit('left');
    }
  }

  /** Session vorbei: End-Board merken, Kanal schliessen */
  _finish(reason, self = false) {
    if (!this.session || this.ended) return;
    const board = this.members.map((m) => ({ name: m.name, best: m.best, bestTrick: m.bestTrick, host: m.host }))
      .sort((a, b) => b.best - a.best);
    this.ended = { reason, board, self };
    this._close();
    this._emit('ended');
  }

  /** Nach dem End-Board: alles zurücksetzen */
  dismiss() {
    this.session = null;
    this.ended = null;
    this.members = [];
    this._emit('left');
  }

  async _close() {
    clearInterval(this._watch);
    clearInterval(this._beatTimer);
    this.riders.clear();
    if (this._channel) {
      const ch = this._channel;
      this._channel = null;
      try { await ch.untrack(); } catch (err) { /* */ }
      try { await auth.client.removeChannel(ch); } catch (err) { /* */ }
    }
  }
}

export const party = new PartyService();
