// ==========================================================================
// crew-ui.js – Crew auf Home (statt eigener Party-Seite)
//
// CrewBar: kleine Karte auf Home. Ohne Crew: Hinweis + "Invite friends"
// (öffnet die Freundesliste, dort hat jeder Freund "+ Crew"). In einer Crew:
// alle Mitglieder mit Skin-Avatar und wo sie gerade fahren, dazu Invite und
// Leave. Gefahren wird ganz normal über "Drop in": wer den gleichen Park
// wählt, ist zusammen auf der Piste.
//
// InviteWatcher: fragt regelmässig nach Einladungen und zeigt ein Popup
// ("Join" tritt direkt der Crew bei; ist man schon in einer, wird gefragt).
// ==========================================================================

import { auth } from './auth.js';
import { party, PARTY_MAX } from './party.js';
import { lineById } from './lines.js';
import { OUTFIT_OPTIONS } from './outfit.js';
import { crewGame } from './crew-game.js';
import { lodge } from './lodge.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const POLL = 20000; // ms – sparsam: Supabase-Gratisplan
// Bereiche der Karte: schmale Icon-Leiste am rechten Rand (statt Reitern oben)
const TABS = [
  ['crew', 'Crew', '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 19.5c.6-3.4 3.2-5.4 6.2-5.4s5.6 2 6.2 5.4"/><circle cx="17" cy="9" r="2.6"/><path d="M15.6 14.3c2.9-.4 5.1 1.3 5.6 4.4"/>'],
  ['chat', 'Chat', '<path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z"/>'],
  ['feed', 'Activity', '<path d="M3 12.5h4l2.5-6 5 11 2.5-5h4"/>'],
  ['board', 'Board', '<path d="M8 4.5h8v4.5a4 4 0 0 1-8 0zM8 6.5H5.5a2.5 2.5 0 0 0 2.6 3.4M16 6.5h2.5a2.5 2.5 0 0 1-2.6 3.4M12 13v3.5M8.5 19.5h7"/>'],
];
const TAB_KEY = 'steezers.crewtab.v1';
/** "now" / "5m" / "2h" / "3d" */
function ago(at) {
  const s = Math.max(0, (Date.now() - (at || 0)) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function jacketColor(o) {
  const item = OUTFIT_OPTIONS.jacket.options.find((x) => x.id === (o && o.jacket));
  const c = item && item.color;
  return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : null;
}

/** Parkname, auch für Community-Parks, die (noch) nicht geladen sind */
function parkName(id) {
  if (!id) return '';
  try {
    const l = lineById(id);
    if (l && l.id === id) return l.name;
  } catch (err) { /* unbekannt */ }
  return 'Community park';
}

/** "Timberline" / "In menu" / "Reconnecting" */
function where(m) {
  if (m.away) return 'Reconnecting …';
  if (!m.park || m.state === 'lobby') return 'In menu';
  return `${m.state === 'paused' ? 'Paused · ' : ''}${parkName(m.park)}`;
}

export class CrewBar {
  constructor(menu) {
    this.menu = menu;
    this.el = document.getElementById('crewbar');
    this.watch = new InviteWatcher(menu);
    try { this._tab = localStorage.getItem(TAB_KEY) || 'crew'; } catch (err) { this._tab = 'crew'; }
    if (!TABS.some(([id]) => id === this._tab)) this._tab = 'crew';
    // Chat-Reiter: senden (Enter / Send), Esc verlässt nur das Feld
    this.el && this.el.addEventListener('submit', (e) => {
      if (!e.target.closest('.crewbar__form')) return;
      e.preventDefault();
      const i = e.target.querySelector('input');
      if (party.sendChat(i.value)) i.value = '';
    });
    this.el && this.el.addEventListener('keydown', (e) => {
      if (e.target.matches('.crewbar__form input') && e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); e.target.blur(); }
    });
    // beim Fahren (Lodge oben): das Menü nimmt keine Klicks an, darum hier selbst
    this.el && this.el.addEventListener('click', (e) => {
      if (!this.menu.inGame) return;
      const b = e.target.closest('[data-action^="cr-"]');
      if (!b) return;
      e.stopPropagation();
      this.action(b.dataset.action, b);
    });
    // Feed-Zeiten ("5m") frisch halten
    setInterval(() => { if (party.active && this.tab === 'feed') this.render(); }, 30000);
    party.subscribe((what) => {
      if (what === 'battles') this._battlesFor = '';
      this.render();
      // vom Host aus der Crew geworfen: kurz Bescheid geben
      if (what === 'kicked') this.menu.confirm('You left the crew', { sub: 'The host removed you from the crew. You can keep riding solo or join another crew.', ok: 'OK', no: 'Close' });
    });
    auth.subscribe(() => this.render());
    this.render();
  }

  render() {
    const el = this.el;
    if (!el) return;
    el.hidden = false;
    if (!auth.signedIn) {
      this._soloKey = '';
      lodge.setUnread(0);
      lodge.setStatus('');
      // nicht angemeldet: Karte trotzdem zeigen, mit Weg zum Anmelden
      this._key = '';
      el.classList.remove('is-live');
      el.innerHTML = `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono">Ride with friends</span>
        </div>
        <p class="crewbar__hint mono">Sign in to add friends, build a crew and ride the same park together.</p>
        <button class="menu__item chip chip--small chip--ok crewbar__btn" data-action="cr-signin">Sign in</button>`;
      return;
    }
    // allein = keine Crew; eingeladen = warten, bis jemand annimmt
    if (!party.isCrew) {
      lodge.setUnread(0);
      lodge.setStatus(party.waiting ? 'Invite sent' : '');
      const wasLive = el.classList.contains('is-live');
      el.classList.remove('is-live');
      const key = party.waiting ? 'wait' : 'none';
      if (this._soloKey === key && !wasLive && el.innerHTML) return;
      this._soloKey = key;
      el.innerHTML = party.waiting ? `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono">Invite sent</span>
        </div>
        <p class="crewbar__hint mono">Your crew starts as soon as a friend joins. Until then you ride solo.</p>
        <div class="crewbar__btns">
          <button class="menu__item chip chip--small chip--ok crewbar__btn" data-action="cr-invite">+ Invite more</button>
          <button class="menu__item chip chip--small crewbar__btn" data-action="cr-cancel">Cancel</button>
        </div>` : `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono">Ride with friends</span>
        </div>
        <p class="crewbar__hint mono">Invite a friend. When they join, you're a crew and ride the same park together.</p>
        <button class="menu__item chip chip--small chip--ok crewbar__btn" data-action="cr-invite">+ Invite friends</button>`;
      return;
    }
    this._soloKey = '';
    this._live();
  }

  // ------------------------------------------------------------------------
  // In einer Crew: Karte mit Reitern Crew · Chat · Feed · Board
  // ------------------------------------------------------------------------

  _live() {
    const el = this.el;
    const me = party.myId;
    const list = [...party.members].sort((a, b) => (b.id === me) - (a.id === me) || a.name.localeCompare(b.name));
    if (!el.classList.contains('is-live') || this._sid !== party.session.id) {
      // neue Crew: Gerüst einmal bauen
      this._sid = party.session.id;
      this._seen = this._seen && this._seen.sid === this._sid ? this._seen : { sid: this._sid, chat: Date.now(), feed: Date.now() };
      el.classList.add('is-live');
      el.innerHTML = `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono"></span>
          <button class="menu__item crewbar__leave mono" data-action="cr-leave">Leave</button>
        </div>
        <div class="crewbar__body"></div>
        <nav class="crewbar__rail" role="tablist" aria-label="Crew">${TABS.map(([id, label, icon]) => `
          <button class="menu__item crewbar__ico" role="tab" data-action="cr-tab" data-tab="${id}" title="${label}" aria-label="${label}">
            <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span class="crewbar__n mono" hidden></span></button>`).join('')}
        </nav>`;
      this._key = '';
      this._bodyTab = '';
    }
    el.querySelector('.crewbar__count').textContent = `${list.length}/${PARTY_MAX}`;
    const tab = this.tab;
    // gesehene Nachrichten merken (offener Reiter)
    if ((tab === 'chat' || tab === 'feed') && lodge.isOpen) this._seen[tab] = Date.now();
    let unread = 0;
    el.querySelector('.crewbar__title').textContent = (TABS.find(([id]) => id === tab) || TABS[0])[1];
    for (const b of el.querySelectorAll('.crewbar__rail .crewbar__ico')) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      const n = b.querySelector('.crewbar__n');
      const k = b.dataset.tab;
      const cnt = (k === 'chat' || k === 'feed') && !(on && lodge.isOpen) ? party.chat.filter((m) => (m.kind || 'chat') === k && m.id !== me && m.at > this._seen[k]).length : 0;
      unread += cnt;
      n.hidden = !cnt;
      n.textContent = cnt > 9 ? '9+' : String(cnt);
    }
    lodge.setUnread(unread);
    lodge.setStatus(`Crew ${list.length}`);
    const body = el.querySelector('.crewbar__body');
    body.dataset.tab = tab;
    if (tab === 'crew') this._crewTab(body, list);
    else if (tab === 'chat') this._chatTab(body);
    else if (tab === 'feed') this._feedTab(body);
    else this._boardTab(body, list);
    this._bodyTab = tab;
  }

  get tab() { return this._tab || 'crew'; }
  set tab(t) {
    this._tab = TABS.some(([id]) => id === t) ? t : 'crew';
    try { localStorage.setItem(TAB_KEY, this._tab); } catch (err) { /* */ }
  }

  _crewTab(body, list) {
    const me = party.myId;
    const key = JSON.stringify(['crew', party.isHost, crewGame.running, list.map((m) => [m.id, m.name, m.state, m.park, !!m.away, m.outfit, !!m.host])]);
    if (key === this._key && this._bodyTab === 'crew') return;
    this._key = key;
    const here = party.myPark && party.state !== 'lobby' ? party.myPark : '';
    body.innerHTML = `
      <ul class="crewbar__list">${list.map((m) => {
        const col = jacketColor(m.outfit);
        const together = here && m.id !== me && m.park === here && m.state !== 'lobby';
        return `
        <li class="crewbar__m${m.away ? ' is-away' : ''}${m.park && m.state !== 'lobby' ? ' is-riding' : ''}">
          <span class="fr-avatar crewbar__av"${col ? ` style="--av:${col}"` : ''} data-outfit="${esc(JSON.stringify(m.outfit || {}))}">${esc((m.name || '?')[0])}</span>
          <span class="crewbar__txt"><b>${esc(m.name)}${m.host ? ' <em class="crewbar__host mono">Host</em>' : ''}${m.id === me ? ' <i class="mono">you</i>' : ''}</b><span class="mono">${esc(where(m))}${together ? ' · with you' : ''}</span></span>
          ${party.isHost && m.id !== me ? `<button class="menu__item crewbar__kick mono" data-action="cr-kick" data-id="${esc(m.id)}" data-name="${esc(m.name)}" title="Remove from crew" aria-label="Remove ${esc(m.name)} from the crew">Kick</button>` : ''}
        </li>`;
      }).join('')}</ul>
      <div class="crewbar__btns">
        ${party.isHost && list.length > 1 ? `<button class="menu__item chip chip--small chip--ok crewbar__btn crewbar__game" data-action="cr-game">${crewGame.running ? 'Stop battle' : 'Crew game'}</button>` : ''}
        ${list.length < PARTY_MAX ? '<button class="menu__item chip chip--small crewbar__btn" data-action="cr-invite">+ Invite</button>' : ''}
      </div>`;
  }

  _chatTab(body) {
    if (this._bodyTab !== 'chat') {
      body.innerHTML = `
        <ol class="crewbar__msgs" aria-live="polite"></ol>
        <form class="cchat__form crewbar__form" autocomplete="off">
          <input class="cchat__input" type="text" maxlength="140" enterkeyhint="send" placeholder="Chat with your crew …" aria-label="Crew chat">
          <button class="cchat__send mono" type="submit">Send</button>
        </form>`;
      this._key = '';
    }
    const msgs = party.chat.filter((m) => (m.kind || 'chat') === 'chat');
    const key = JSON.stringify(['chat', msgs.length, msgs.length ? msgs[msgs.length - 1].mid || msgs[msgs.length - 1].at : 0]);
    if (key === this._key) return;
    this._key = key;
    const ol = body.querySelector('.crewbar__msgs');
    const me = party.myId;
    ol.innerHTML = msgs.length ? msgs.map((m) => `
      <li class="${m.id === me ? 'is-me' : ''}"><b>${esc(m.name)}</b><span>${esc(m.text)}</span><time class="mono">${ago(m.at)}</time></li>`).join('')
      : '<li class="crewbar__empty mono">No messages yet. Say hi to your crew.</li>';
    ol.scrollTop = ol.scrollHeight;
  }

  _feedTab(body) {
    const items = party.chat.filter((m) => m.kind === 'feed').slice().reverse();
    const key = JSON.stringify(['feed', items.length, items.length ? items[0].mid || items[0].at : 0, Math.floor(Date.now() / 60000)]);
    if (key === this._key && this._bodyTab === 'feed') return;
    this._key = key;
    body.innerHTML = `<ol class="crewbar__feed">${items.length ? items.map((m) => {
      // "joined the crew" → mit Namen; ganze Sätze ("Jakob won …") ohne
      const own = /^[a-z]/.test(m.text);
      return `<li${m.id === party.myId ? ' class="is-me"' : ''}><time class="mono">${ago(m.at)}</time><span>${own ? `<b>${esc(m.name)}</b> ` : ''}${esc(m.text)}</span></li>`;
    }).join('') : '<li class="crewbar__empty mono">Crew activity shows up here: joins, new best runs, battle results.</li>'}</ol>`;
  }

  _boardTab(body, list) {
    const mode = this._board || 'wins';
    if (mode === 'wins' && this._battlesFor !== party.session.id) this._loadBattles();
    let rows;
    if (mode === 'wins') {
      const b = this._battles || { wins: new Map(), played: new Map(), names: new Map() };
      const ids = new Set([...list.map((m) => m.id), ...b.played.keys()]);
      rows = [...ids].map((id) => {
        const m = list.find((x) => x.id === id);
        return { id, name: m ? m.name : b.names.get(id) || 'Rider', outfit: m && m.outfit, v: b.wins.get(id) || 0, sub: `${b.played.get(id) || 0} played` };
      }).sort((a, c) => (c.v - a.v) || a.name.localeCompare(c.name));
    } else {
      rows = list.map((m) => ({ id: m.id, name: m.name, outfit: m.outfit, v: m.id === party.myId ? party.best : m.best || 0, sub: (m.id === party.myId ? party.bestTrick : m.bestTrick) || (m.park ? parkName(m.park) : '') }))
        .sort((a, c) => (c.v - a.v) || a.name.localeCompare(c.name));
    }
    const none = mode === 'wins' && !(this._battles && this._battles.count);
    const key = JSON.stringify(['board', mode, none, rows.map((r) => [r.id, r.name, r.v, r.sub])]);
    if (key === this._key && this._bodyTab === 'board') return;
    this._key = key;
    body.innerHTML = `
      <div class="crewbar__bseg">
        <button class="menu__item${mode === 'wins' ? ' is-on' : ''}" data-action="cr-board" data-b="wins">Battle wins</button>
        <button class="menu__item${mode === 'best' ? ' is-on' : ''}" data-action="cr-board" data-b="best">Best run</button>
      </div>
      ${none ? `<p class="crewbar__empty mono">No battles yet. ${party.isHost ? 'Start one with Crew game.' : 'The host starts one with Crew game.'}</p>` : ''}
      <ol class="crewbar__rank">${none ? '' : rows.map((r, i) => {
        const col = jacketColor(r.outfit);
        return `
        <li class="${r.id === party.myId ? 'is-me' : ''}${i === 0 && r.v > 0 ? ' is-top' : ''}">
          <span class="crewbar__rk mono">${i + 1}</span>
          <span class="fr-avatar crewbar__av"${col ? ` style="--av:${col}"` : ''}>${esc((r.name || '?')[0])}</span>
          <span class="crewbar__txt"><b>${esc(r.name)}${r.id === party.myId ? ' <i class="mono">you</i>' : ''}</b><span class="mono">${esc(r.sub)}</span></span>
          <strong>${mode === 'wins' ? r.v : r.v ? Math.round(r.v).toLocaleString('en-US') : '—'}</strong>
        </li>`;
      }).join('')}</ol>`;
  }

  /** Battle-Siege dieser Crew aus der Datenbank */
  async _loadBattles() {
    const sid = party.session && party.session.id;
    if (!sid || this._loadingB) return;
    this._loadingB = true;
    this._battlesFor = sid;
    try {
      const { data, error } = await auth.client.from('crew_battle_results').select('battle_id,user_id,name,score').eq('session_id', sid).limit(1000);
      if (!error && data) {
        const by = new Map();
        for (const r of data) { if (!by.has(r.battle_id)) by.set(r.battle_id, []); by.get(r.battle_id).push(r); }
        const wins = new Map(); const played = new Map(); const names = new Map();
        for (const rs of by.values()) {
          const top = Math.max(...rs.map((r) => r.score));
          for (const r of rs) {
            names.set(r.user_id, r.name);
            played.set(r.user_id, (played.get(r.user_id) || 0) + 1);
            // Sieg nur mit mindestens 2 Fahrern im Battle
            if (rs.length > 1 && r.score === top) wins.set(r.user_id, (wins.get(r.user_id) || 0) + 1);
          }
        }
        this._battles = { wins, played, names, count: by.size };
      }
    } catch (err) { /* offline */ }
    this._loadingB = false;
    if (party.active && this.tab === 'board') { this._key = ''; this.render(); }
  }

  async action(action, el) {
    if (action === 'cr-tab') {
      this.tab = el.dataset.tab;
      this._key = '';
      this.render();
      if (this.tab === 'chat') { const i = this.el.querySelector('.crewbar__form input'); if (i && !document.body.classList.contains('has-touch-ui')) i.focus({ preventScroll: true }); }
      return true;
    }
    if (action === 'cr-board') {
      this._board = el.dataset.b === 'best' ? 'best' : 'wins';
      if (this._board === 'wins') this._battlesFor = '';
      this._key = '';
      this.render();
      return true;
    }
    if (action === 'cr-invite') {
      // Freundesliste öffnen – dort hat jeder Freund "+ Crew"
      // Lodge zuerst zu, sonst liegt die Freundesliste dahinter
      lodge.close();
      const fv = this.menu.friendsView;
      if (fv && !fv.isOpen) setTimeout(() => fv.open(), 0);
      return true;
    }
    if (action === 'cr-game') {
      if (crewGame.running) {
        const ok = await this.menu.confirm('Stop the battle?', { ok: 'Stop', sub: 'The Score Battle ends for everyone.' });
        if (ok) crewGame._hostCancel();
      } else crewGame.openSetup();
      this._key = ''; this.render();
      return true;
    }
    if (action === 'cr-signin') {
      this.menu.openTab('account');
      return true;
    }
    if (action === 'cr-cancel') {
      // Einladung zurückziehen: es gibt noch keine Crew, einfach still raus
      await party.leave();
      this.render();
      return true;
    }
    if (action === 'cr-kick') {
      const name = (el && el.dataset.name) || 'this rider';
      const ok = await this.menu.confirm(`Kick ${name}?`, { ok: 'Kick', sub: `${name} leaves the crew. You can invite them again later.` });
      if (ok) { await party.kick(el.dataset.id); this._key = ''; this.render(); }
      return true;
    }
    if (action === 'cr-leave') {
      const ok = await this.menu.confirm('Leave the crew?', { ok: 'Leave', sub: 'The others keep riding. A friend can invite you again.' });
      if (ok) { await party.leave(); this._key = ''; this.render(); }
      return true;
    }
    return false;
  }
}

// --------------------------------------------------------------------------
// Einladungen bemerken (Popup unten), auch während man fährt
// --------------------------------------------------------------------------

class InviteWatcher {
  constructor(menu) {
    this.menu = menu;
    this.el = document.getElementById('invite');
    this.pending = [];         // offene Einladungen (Sessions)
    this.seen = new Set();     // schon als Popup gezeigt
    this.current = null;
    if (!this.el) return;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-inv]');
      if (!b) return;
      if (b.dataset.inv === 'join') this._join();
      else this._hide();
    });
    // Enter / Esc, solange das Popup im Menü offen ist
    window.addEventListener('keydown', (e) => {
      if (this.el.hidden || this.el.classList.contains('is-game') || this.menu.inGame) return;
      if (e.key === 'Escape' || e.key === 'Enter') {
        if (!document.getElementById('confirm').hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') this._join(); else this._hide();
      }
    }, true);
    setInterval(() => this.poll(), POLL);
    auth.subscribe(() => this.poll());
    // Einladung live gemeldet: sofort nachfragen
    auth.onPing((kind) => { if (kind === 'invite') this.poll(); });
    party.subscribe((what) => { if (what === 'joined' && this.current && party.session && this.current.id === party.session.id) this._hide(); });
    setTimeout(() => this.poll(), 1500);
  }

  async poll() {
    if (document.hidden) return; // Tab im Hintergrund: nicht fragen
    if (this._busy) { this._again = true; return; } // läuft schon: danach gleich nochmal
    if (!auth.signedIn) { this.pending = []; return; }
    this._busy = true;
    try { this.take(await party.listOpen()); } catch (err) { /* nächster Versuch */ } finally { this._busy = false; }
    if (this._again) { this._again = false; this.poll(); }
  }

  take(r) {
    if (!r || r.error) return;
    const mine = party.session ? party.session.id : null;
    const before = this.pending.map((s) => s.id).join();
    this.pending = r.sessions.filter((s) => r.invites.has(s.id) && s.id !== mine);
    if (this.pending.map((s) => s.id).join() !== before) this._changed();
    // aktuelles Popup: Crew gibt es nicht mehr → weg
    if (this.current && !this.pending.some((s) => s.id === this.current.id)) this._hide();
    if (this.current && !this.el.hidden) return;
    const next = this.pending.find((s) => !this.seen.has(s.id));
    if (next) this._show(next);
  }

  _show(s) {
    this.seen.add(s.id);
    this.current = s;
    const inGame = this.menu.inGame;
    const host = s.host_name || 'A friend';
    this.el.querySelector('.invite__eyebrow').textContent = 'Crew invite';
    this.el.querySelector('#invite-av').textContent = host[0];
    this.el.querySelector('#invite-text').textContent = `${host}'s crew wants you in`;
    this.el.querySelector('#invite-meta').textContent = inGame
      ? 'Join from the menu after your run'
      : `${Math.max(1, s.riders || 1)}/${PARTY_MAX} riders · then drop in anywhere`;
    this.el.querySelector('[data-inv=join]').textContent = 'Join';
    this.el.classList.toggle('is-game', inGame);
    this.el.hidden = false;
    clearTimeout(this._timer);
    // im Spiel nur kurz einblenden (später im Menü nochmal); im Menü bleibt es
    if (inGame) {
      this._timer = setTimeout(() => { this.seen.delete(s.id); this._hide(); }, 6000);
    }
  }

  _hide() {
    clearTimeout(this._timer);
    this.el.hidden = true;
    this.current = null;
    // nächste offene Einladung gleich zeigen
    if (!this.menu.inGame) setTimeout(() => { if (!this.current) this.take({ sessions: this.pending, invites: new Set(this.pending.map((s) => s.id)) }); }, 400);
  }

  async _join() {
    const s = this.current;
    if (!s || this.menu.inGame) return;
    this.el.hidden = true;
    clearTimeout(this._timer);
    const r = await this._enter(s);
    this.current = null;
    if (r.cancel) { this._hide(); return; }
    if (!r.ok) this.menu.confirm('Could not join', { sub: r.error || 'Please try again.', ok: 'OK' });
  }

  /** Einer Crew beitreten (fragt, wenn man schon in einer ist) */
  async _enter(s) {
    if (party.active && !party.isCrew) await party.leave();   // nur eingeladen, noch keine Crew
    if (party.isCrew) {
      const ok = await this.menu.confirm('Switch crew?', { ok: 'Switch', sub: `You leave your current crew and join ${s.host_name || 'your friend'}'s.` });
      if (!ok) return { ok: false, cancel: true };
      await party.leave();
    }
    const r = await party.join(s);
    if (r.ok) { this.pending = this.pending.filter((x) => x.id !== s.id); this._changed(); }
    return r;
  }

  /** aus der Freundesliste (Tab Invites) */
  async joinRow(id) {
    const s = this.pending.find((x) => x.id === id);
    if (!s) return { ok: false, error: 'This crew is gone.' };
    if (this.current && this.current.id === id) { this.el.hidden = true; this.current = null; }
    return this._enter(s);
  }

  /** Einladung ablehnen: Zeile in der Datenbank löschen */
  async decline(id) {
    this.pending = this.pending.filter((x) => x.id !== id);
    this.seen.add(id);
    if (this.current && this.current.id === id) this._hide();
    try { await auth.client.from('party_invites').delete().eq('session_id', id).eq('invitee', auth.user.id); } catch (err) { /* egal */ }
    this._changed();
  }

  /** Freundesliste neu zeichnen (Tab Invites, Zahl am Knopf) */
  _changed() {
    const fv = this.menu.friendsView;
    if (fv && fv._loaded !== undefined) fv._renderList();
  }
}
