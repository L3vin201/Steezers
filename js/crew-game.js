// ==========================================================================
// crew-game.js – Crew-Games (Wunsch des Besitzers), zuerst: Score Battle
//
// Nur der Host startet (Knopf auf der Crew-Karte). Alle in der Crew bekommen
// ein Popup (wie die Crew-Einladung, nur grösser) und können mitmachen.
// Nach dem Countdown starten alle zusammen oben im gleichen Park; wer in der
// Zeit am meisten Punkte holt, gewinnt. Live-Rangliste im HUD (oben rechts),
// am Ende ein Sieger-Popup mit Rematch (Host).
//
// Läuft über den Crew-Kanal (Broadcast 'cg'), keine Datenbank:
//   start  { gid, park, spec, dur, in, name }   Host → alle
//   join   { gid, name, outfit }                Mitspieler → alle
//   score  { gid, name, outfit, s, fin }        Punkte (ca. jede Sekunde)
//   cancel { gid }                              Host bricht ab
// ==========================================================================

import { party } from './party.js';
import { auth } from './auth.js';
import { outfit } from './outfit.js';
import { lineById } from './lines.js';
import { cleanSpec, toLine } from './parkbuilder.js';
import { audio } from './audio.js';

const DURS = [2, 3, 5];          // Minuten zur Auswahl
const LEAD = 15000;              // ms bis zum Start (Zeit zum Laden)
const SEND_EVERY = 1000;         // ms
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const gidNew = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
const myName = () => (auth.profile && auth.profile.username) || 'Rider';

function parkName(id) {
  try { const l = lineById(id); if (l && l.id === id) return l.name; } catch (err) { /* */ }
  return 'Community park';
}

class CrewGame {
  constructor() {
    this.g = null;           // aktuelles Spiel
    this.menu = null;
    this.game = null;
    this.dur = 3;
  }

  /** Einmal beim Start (main.js) */
  init(menu, game) {
    this.menu = menu;
    this.game = game;
    this._build();
    party.onGame((p) => this._on(p));
    party.subscribe((what) => {
      if (!party.active && this.g) this._clear();
      if (what === 'members' || what === 'change') this._prune();
    });
    window.addEventListener('keydown', (e) => this._key(e), true);
  }

  get running() { return !!(this.g && this.phase !== 'done'); }
  get phase() {
    const g = this.g;
    if (!g) return 'none';
    const now = Date.now();
    if (now < g.start) return 'count';
    if (now < g.start + g.dur) return 'live';
    return 'done';
  }

  // ------------------------------------------------------------------------
  // Oberfläche
  // ------------------------------------------------------------------------

  _build() {
    const root = document.getElementById('app') || document.body;
    // Popup "Crew game" (Host wählt die Zeit) und Sieger-Popup: Stil wie Bestätigen
    this.pop = document.createElement('div');
    this.pop.className = 'confirm cg-pop';
    this.pop.hidden = true;
    this.pop.setAttribute('role', 'dialog');
    this.pop.setAttribute('aria-modal', 'true');
    this.pop.innerHTML = '<div class="confirm__box cg-pop__box"></div>';
    root.appendChild(this.pop);
    this.pop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cg]');
      if (b) this._click(b.dataset.cg, b);
      else if (e.target === this.pop) this._closePop();
    });
    // Einladung zum Spiel: wie die Crew-Einladung, nur grösser
    this.inv = document.createElement('div');
    this.inv.className = 'invite cg-inv';
    this.inv.hidden = true;
    this.inv.setAttribute('role', 'status');
    this.inv.innerHTML = `
      <span class="invite__av cg-inv__av" aria-hidden="true">VS</span>
      <span class="invite__body">
        <span class="invite__eyebrow mono">Crew game</span>
        <span class="invite__text cg-inv__text">Score Battle</span>
        <span class="invite__meta mono cg-inv__meta"></span>
        <span class="cg-inv__count mono"></span>
      </span>
      <span class="invite__btns">
        <button class="chip chip--small chip--ok" data-cg="join">Join <kbd class="mono">Enter</kbd></button>
        <button class="chip chip--small" data-cg="skip">Skip</button>
      </span>`;
    root.appendChild(this.inv);
    this.inv.addEventListener('click', (e) => { const b = e.target.closest('[data-cg]'); if (b) this._click(b.dataset.cg, b); });
    // Zeit + Countdown im Spiel (oben in der Mitte)
    this.clock = document.createElement('div');
    this.clock.className = 'cg-clock';
    this.clock.hidden = true;
    this.clock.innerHTML = '<span class="cg-clock__label mono">Score Battle</span><b class="cg-clock__time">3:00</b><span class="cg-clock__me mono"></span>';
    (document.getElementById('hud') || root).appendChild(this.clock);
    this.big = document.createElement('div');
    this.big.className = 'cg-big';
    this.big.hidden = true;
    (document.getElementById('hud') || root).appendChild(this.big);
  }

  /** Host: Popup zum Starten öffnen */
  openSetup() {
    if (!party.isHost) return;
    const park = this.menu.inGame ? (this.menu.sceneLineId || this.menu.lineId) : this.menu.lineId;
    const others = party.members.filter((m) => m.id !== party.myId && !m.away).length;
    this._setPop(`
      <p class="confirm__text">Score Battle</p>
      <p class="confirm__sub">Everyone drops in together. Most points before the time runs out wins.</p>
      <div class="cg-set">
        <div class="cg-set__row"><span class="mono">Park</span><b>${esc(parkName(park))}</b></div>
        <div class="cg-set__row"><span class="mono">Time</span>
          <span class="cg-set__durs">${DURS.map((d) => `<button class="cg-dur${d === this.dur ? ' is-on' : ''}" data-cg="dur" data-d="${d}">${d} min</button>`).join('')}</span></div>
        <div class="cg-set__row"><span class="mono">Riders</span><b>${others + 1} in the crew</b></div>
      </div>
      <div class="confirm__btns">
        <button class="chip confirm__btn" data-cg="close">Cancel</button>
        <button class="chip chip--ok confirm__btn confirm__btn--yes" data-cg="go">Start battle</button>
      </div>`, 'setup');
    this._setupPark = park;
  }

  _setPop(html, kind) {
    this.pop.firstElementChild.innerHTML = html;
    this.pop.dataset.kind = kind;
    this.pop.hidden = false;
    const yes = this.pop.querySelector('.confirm__btn--yes');
    if (yes) setTimeout(() => yes.focus({ preventScroll: true }), 30);
  }

  _closePop() { this.pop.hidden = true; }

  _click(what, b) {
    audio.play('tick');
    if (what === 'dur') {
      this.dur = Number(b.dataset.d) || 3;
      this.pop.querySelectorAll('.cg-dur').forEach((x) => x.classList.toggle('is-on', x === b));
    } else if (what === 'close') this._closePop();
    else if (what === 'go') { this._closePop(); this._hostStart(this._setupPark); }
    else if (what === 'join') this._join();
    else if (what === 'skip') this._hideInv();
    else if (what === 'rematch') { this._closePop(); this._hostStart(this.g ? this.g.park : this.menu.lineId, this.g ? this.g.dur / 60000 : this.dur); }
    else if (what === 'stop') this._hostCancel();
  }

  _key(e) {
    if (!this.pop.hidden && e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      this._closePop();
      return;
    }
    if (!this.inv.hidden && e.key === 'Enter' && this.pop.hidden && !this._typing()) {
      e.preventDefault(); e.stopImmediatePropagation();
      this._join();
    }
  }

  _typing() {
    const a = document.activeElement;
    return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'));
  }

  // ------------------------------------------------------------------------
  // Ablauf
  // ------------------------------------------------------------------------

  _hostStart(park, dur = this.dur) {
    if (!party.isHost || !park) return;
    const def = lineById(park);
    const spec = def && def.custom ? def._spec || null : null;
    const msg = { t: 'start', gid: gidNew(), park, spec, dur: dur * 60000, in: LEAD, name: myName() };
    if (!party.sendGame(msg)) return;
    this._newGame(msg, party.myId);
    party.postFeed(`started a Score Battle · ${parkName(park)} · ${dur} min`);
    this._join();
  }

  _hostCancel() {
    if (!this.g || !party.isHost) return;
    party.sendGame({ t: 'cancel', gid: this.g.gid });
    this._clear();
    this._closePop();
  }

  _newGame(p, host) {
    if (p.spec) { try { const s = cleanSpec({ ...p.spec, id: p.park }); if (s) toLine(s); } catch (err) { /* */ } }
    this.g = {
      gid: p.gid, host, hostName: p.name || 'Host', park: p.park,
      dur: Math.min(10, Math.max(1, (p.dur || 180000) / 60000)) * 60000,
      start: Date.now() + Math.max(0, Math.min(30000, p.in || 0)),
      joined: false, began: false, done: false,
      scores: new Map(), banked: 0, last: 0, lastLen: 0, sentAt: 0, sentS: null,
    };
    this._closePop();
  }

  _on(p) {
    if (!party.session || !p || !p.t) return;
    const host = party.session.host;
    if (p.t === 'start') {
      if (p.by !== host) return;   // nur der Host startet
      this._newGame(p, host);
      this._showInv();
      return;
    }
    const g = this.g;
    if (!g || p.gid !== g.gid) return;
    if (p.t === 'cancel' && p.by === host) { this._clear(); this._closePop(); this._note('Battle cancelled by the host'); return; }
    if ((p.t === 'join' || p.t === 'score') && p.by && party.members.some((m) => m.id === p.by)) {
      const prev = g.scores.get(p.by) || { s: 0 };
      g.scores.set(p.by, {
        id: p.by, name: String(p.name || 'Rider').slice(0, 16), outfit: p.outfit || prev.outfit || null,
        s: p.t === 'score' ? Math.round(Number(p.s) || 0) : prev.s, fin: !!p.fin || prev.fin,
      });
      this._board();
      if (this._resultsOpen) this._results();
    }
  }

  _showInv() {
    const g = this.g;
    if (!g || g.joined) return;
    this.inv.querySelector('.cg-inv__text').textContent = `${g.hostName} starts a Score Battle`;
    this.inv.querySelector('.cg-inv__meta').textContent = `${parkName(g.park)} · ${Math.round(g.dur / 60000)} min · most points wins`;
    this.inv.classList.toggle('is-game', false);
    this.inv.classList.toggle('in-game', !!this.menu.inGame);
    this.inv.hidden = false;
    audio.play('confirm');
  }

  _hideInv() { this.inv.hidden = true; }

  async _join() {
    const g = this.g;
    if (!g || g.joined || this.phase === 'done') return;
    g.joined = true;
    this._hideInv();
    g.scores.set(party.myId, { id: party.myId, name: myName(), outfit: { ...outfit.ids }, s: 0 });
    party.sendGame({ t: 'join', gid: g.gid, name: myName(), outfit: { ...outfit.ids } });
    this._board();
    // in den Park des Spiels
    const m = this.menu;
    if (m.inGame && m.sceneLineId === g.park) {
      if (this.game && this.game.paused) m.resume && m.resume();
      return;
    }
    if (m.busy) await new Promise((r) => setTimeout(r, 600));
    if (m.inGame) await m.exitGame();
    if (m.friendsView && m.friendsView.isOpen && m.friendsView.close) m.friendsView.close();
    m.selectLine(g.park, true);
    m.startGame();
  }

  /** Mitglieder, die die Crew verlassen haben, aus der Rangliste nehmen */
  _prune() {
    const g = this.g;
    if (!g) return;
    let ch = false;
    for (const id of g.scores.keys()) if (!party.members.some((m) => m.id === id)) { g.scores.delete(id); ch = true; }
    if (ch) this._board();
  }

  _clear() {
    this.g = null;
    party.battle = null;
    this._hideInv();
    this.clock.hidden = true;
    this.big.hidden = true;
    this._resultsOpen = false;
    party._emit('battle');
  }

  _rows() {
    const g = this.g;
    return [...g.scores.values()].sort((a, b) => (b.s - a.s) || a.name.localeCompare(b.name));
  }

  _board() {
    const g = this.g;
    if (!g) return;
    party.battle = { show: g.joined && this.menu.inGame && this.phase !== 'done', title: 'Score Battle', rows: this._rows() };
    party._emit('battle');
  }

  _note(text) {
    this.big.textContent = text;
    this.big.className = 'cg-big cg-big--note';
    this.big.hidden = false;
    clearTimeout(this._noteT);
    this._noteT = setTimeout(() => { this.big.hidden = true; }, 2200);
  }

  // ------------------------------------------------------------------------
  // jedes Bild (aus main.js)
  // ------------------------------------------------------------------------

  tick() {
    const g = this.g;
    if (!g) return;
    const ph = this.phase;
    // Einladung: Countdown / Restzeit
    if (!this.inv.hidden) {
      const c = this.inv.querySelector('.cg-inv__count');
      c.textContent = ph === 'count' ? `Starts in ${Math.ceil((g.start - Date.now()) / 1000)} s` : ph === 'live' ? `Running · ${mmss(g.start + g.dur - Date.now())} left` : '';
      this.inv.classList.toggle('in-game', !!this.menu.inGame);
      if (ph === 'done') this._hideInv();
    }
    const here = g.joined && this.menu.inGame && this.menu.sceneLineId === g.park && this.game && this.game.active;
    this.clock.hidden = !(g.joined && this.menu.inGame && ph !== 'done');
    if (!g.joined) return;
    const now = Date.now();
    if (ph === 'count') {
      const left = g.start - now;
      this.clock.querySelector('.cg-clock__time').textContent = mmss(g.dur);
      this.clock.querySelector('.cg-clock__me').textContent = `Starts in ${Math.ceil(left / 1000)}`;
      if (here && left <= 3000) this._count(String(Math.ceil(left / 1000)));
      return;
    }
    if (ph === 'live') {
      if (here && !g.began) {
        // alle starten zusammen oben (wer zu spät kommt, startet beim Ankommen)
        g.began = true;
        this.game.restart();
        g.banked = 0; g.last = 0; g.lastLen = 0;
        this._count('GO', true);
        this._board();
      }
      if (here && g.began && !this.game.tricks.noScore) {
        const t = this.game.tricks;
        // neuer Run (R, Ziel → Lift): Punkte des alten Runs behalten
        if (t.tricks.length < g.lastLen || (t.total === 0 && g.last !== 0 && t.tricks.length === 0)) { g.banked += g.last; g.last = 0; }
        g.last = t.total || 0;
        g.lastLen = t.tricks.length;
      }
      const s = Math.round(g.banked + g.last);
      const me = g.scores.get(party.myId);
      if (me && me.s !== s) { me.s = s; this._board(); }
      const left = g.start + g.dur - now;
      this.clock.querySelector('.cg-clock__time').textContent = mmss(left);
      const rank = this._rows().findIndex((r) => r.id === party.myId) + 1;
      this.clock.querySelector('.cg-clock__me').textContent = `${num(s)} pts · #${rank || 1}`;
      this.clock.classList.toggle('is-hurry', left < 10000);
      if (left < 3500 && left > 0 && here) this._count(String(Math.ceil(left / 1000)), false, true);
      if (now - g.sentAt > SEND_EVERY && g.sentS !== s) {
        g.sentAt = now; g.sentS = s;
        party.sendGame({ t: 'score', gid: g.gid, name: myName(), outfit: { ...outfit.ids }, s });
      }
      return;
    }
    // vorbei
    if (!g.done) {
      g.done = true;
      const me = g.scores.get(party.myId);
      const s = me ? me.s : 0;
      party.sendGame({ t: 'score', gid: g.gid, name: myName(), outfit: { ...outfit.ids }, s, fin: 1 });
      // Ergebnis in die Datenbank (Board: Siege in dieser Crew); fehlt die Tabelle: egal
      if (party.session) {
        auth.client.from('crew_battle_results').insert({
          battle_id: g.gid, session_id: party.session.id, user_id: party.myId, name: myName().slice(0, 24),
          mode: 'score', park: String(g.park).slice(0, 80), dur_s: Math.round(g.dur / 1000), score: s,
        }).then(() => party._emit('battles'), () => {});
      }
      this._count('TIME', true);
      party.battle = null;
      party._emit('battle');
      // kurz warten, bis die letzten Punkte der anderen da sind
      setTimeout(() => { if (this.g === g) this._results(); }, 1800);
    }
  }

  _count(text, hold = false, small = false) {
    if (this._lastCount === text && !this.big.hidden) return;
    this._lastCount = text;
    this.big.textContent = text;
    this.big.className = `cg-big${small ? ' cg-big--small' : ''}`;
    this.big.hidden = false;
    void this.big.offsetWidth;
    this.big.classList.add('is-in');
    audio.play(text === 'GO' ? 'confirm' : 'tick');
    clearTimeout(this._noteT);
    this._noteT = setTimeout(() => { this.big.hidden = true; this._lastCount = ''; }, hold ? 1200 : 900);
  }

  _results() {
    const g = this.g;
    if (!g) return;
    this._resultsOpen = true;
    const rows = this._rows();
    const win = rows[0];
    const meWin = win && win.id === party.myId;
    const tie = rows.length > 1 && rows[1].s === win.s;
    const title = !win ? 'Time' : tie ? 'It\'s a tie' : meWin ? 'You win' : `${win.name} wins`;
    // Host meldet den Sieger einmal im Feed
    if (party.isHost && win && !g.posted) {
      g.posted = true;
      party.postFeed(tie ? `Score Battle ended in a tie · ${num(win.s)}` : `${win.name} won the Score Battle · ${num(win.s)}`);
    }
    this._setPop(`
      <p class="confirm__text">${esc(title)}</p>
      <p class="confirm__sub">Score Battle · ${esc(parkName(g.park))} · ${Math.round(g.dur / 60000)} min</p>
      <ol class="cg-res">${rows.map((r, i) => `
        <li class="${i === 0 ? 'is-top' : ''}${r.id === party.myId ? ' is-me' : ''}">
          <span class="cg-res__rank mono">${i + 1}</span>
          <span class="fr-avatar cg-res__av">${esc((r.name || '?')[0])}</span>
          <span class="cg-res__name">${esc(r.name)}${r.id === party.myId ? ' <i class="mono">you</i>' : ''}</span>
          <b>${num(r.s)}</b>
        </li>`).join('')}</ol>
      <div class="confirm__btns">
        <button class="chip confirm__btn${party.isHost ? '' : ' confirm__btn--yes'}" data-cg="close">Close</button>
        ${party.isHost ? '<button class="chip chip--ok confirm__btn confirm__btn--yes" data-cg="rematch">Rematch</button>' : ''}
      </div>`, 'results');
  }
}

export const crewGame = new CrewGame();
