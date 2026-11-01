// ==========================================================================
// party-ui.js – Party-Seite (Dock-Tab "Party")
//
// Links (Sticker-Karte), je nach Lage:
//   nicht angemeldet → Hinweis + Sign in
//   keine Session    → Party starten (Zugang + Park) und offene Partys
//   in der Session   → Ride, Park wechseln (Host), Freunde einladen (Host),
//                      Session beenden (Host) bzw. Party verlassen
//   Session vorbei   → End-Board
// Rechts: Lobby mit allen Fahrern in ihren Skins + Live-Board (bester Run).
// ==========================================================================

import { auth } from './auth.js';
import { party, PARTY_MAX } from './party.js';
import { LINES, MOODS, lineById } from './lines.js';
import { cleanSpec, toLine, loadMyParks } from './parkbuilder.js';
import { outfit, resolveOutfit } from './outfit.js';
import { Lineup } from './avatar.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const REFRESH = 10000; // ms: offene Partys neu laden

const END_TEXT = {
  ended: 'The host ended the session.',
  'host-left': 'The host left. The session is over.',
  removed: 'You were removed from the party.',
};

export class PartyView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.access = 'friends';  // Auswahl beim Erstellen
    this.parkId = null;       // Park beim Erstellen (Standard: gewählter Park)
    this.open = null;         // { sessions, invites, error }
    this.friends = null;
    this.invited = new Set();
    this.busy = false;
    this._timer = 0;
    try {
      this.lineup = new Lineup(screen.querySelector('#lineup'), screen.querySelector('#lineup-tags'));
    } catch (err) {
      this.lineup = null;
    }
    this.inviteWatch = new InviteWatcher(this);
    party.subscribe((what) => this._onParty(what));
    auth.subscribe(() => { if (!this.el.hidden) this.refresh(); });
    outfit.subscribe(() => this._renderLineup());
  }

  $(sel) { return this.el.querySelector(sel); }

  _msg(text, kind = '') {
    const m = this.$('#pt-msg');
    m.textContent = text;
    m.className = `acc__msg mono${kind ? ` is-${kind}` : ''}`;
  }

  get visible() { return !this.el.hidden; }

  /** Beim Öffnen */
  async refresh() {
    this._msg('');
    this._showPartyPark();
    this.render();
    clearInterval(this._timer);
    if (party.session && party.isHost && !this.friends) this._loadFriends();
    if (auth.signedIn && !party.session) {
      await this._loadOpen();
      this._timer = setInterval(() => { if (this.visible && !party.session) this._loadOpen(); else clearInterval(this._timer); }, REFRESH);
    }
  }

  async _loadOpen() {
    const r = await party.listOpen();
    this.inviteWatch.take(r);
    if (r.error) this._msg(r.error, 'bad');
    // nur neu zeichnen, wenn sich die Liste geändert hat (Fokus/Klicks bleiben ruhig)
    const key = JSON.stringify([r.sessions.map((x) => [x.id, x.park, x.riders, x.access]), [...r.invites]]);
    const changed = key !== this._openKey || !this.open;
    this._openKey = key;
    this.open = r;
    if (changed && this.visible && !party.session) this._renderBody();
  }

  /** Pro Frame, solange die Seite offen ist */
  renderFrame(dt) {
    if (this.lineup) this.lineup.render(dt);
  }

  // ------------------------------------------------------------------------
  // Ereignisse der Session
  // ------------------------------------------------------------------------

  _onParty(what) {
    const m = this.menu;
    // Dock: "Live"-Marke, solange man in einer Session ist
    const dot = document.getElementById('dock-party');
    if (dot) dot.hidden = !party.active;

    if (what === 'park' && party.active) {
      // Host hat den Park gewechselt: alle in die Lobby, Szene umbauen
      if (m.partyRide && (m.inGame || m.current === 'pause' || m.current === 'results')) {
        this._notice = `Host switched the park to ${lineById(party.parkId).name}.`;
        m.exitGame();
      } else if (this.visible) {
        this._showPartyPark();
      }
    }
    if (what === 'ended') {
      // Session vorbei: aus dem Spiel raus, End-Board zeigen
      if (m.partyRide && (m.inGame || m.current === 'pause' || m.current === 'results')) m.exitGame();
      else if (m.inGame || m.current === 'pause' || m.current === 'results') { /* Solo-Run: End-Board später im Party-Tab */ } else if (!this.visible && !party.ended.self) m.openTab('party');
    }
    if (this.visible) this.render();
  }

  // ------------------------------------------------------------------------
  // Darstellung
  // ------------------------------------------------------------------------

  render() {
    this._renderHead();
    this._renderBody();
    this._renderLineup();
    this._renderBoard();
    if (this._notice) {
      this._msg(this._notice);
      this._notice = '';
    }
  }

  _renderHead() {
    const s = party.session;
    let eyebrow = 'Ride together';
    let title = 'Party';
    if (party.ended) { eyebrow = 'Session over'; title = 'Final board'; }
    else if (s) {
      eyebrow = party.isHost ? 'Your party · you host' : `Party · hosted by ${s.host_name || 'host'}`;
      title = lineById(s.park).name;
    }
    this.$('#pt-eyebrow').textContent = eyebrow;
    this.$('#pt-title').textContent = title;
  }

  _renderBody() {
    const body = this.$('#pt-body');
    const keep = document.activeElement && body.contains(document.activeElement) ? document.activeElement.dataset : null;
    if (!auth.signedIn) body.innerHTML = this._gateHtml();
    else if (party.ended) body.innerHTML = this._endHtml();
    else if (party.session) body.innerHTML = this._lobbyHtml();
    else body.innerHTML = this._homeHtml();
    // Fokus nach dem Neuzeichnen halten (Tastatur / Gamepad)
    if (keep) {
      const sel = `[data-action="${keep.action}"]${keep.id ? `[data-id="${keep.id}"]` : ''}${keep.key ? `[data-key="${keep.key}"]` : ''}`;
      const el = body.querySelector(sel);
      if (el) el.focus({ preventScroll: true });
    }
  }

  _gateHtml() {
    return `
      <p class="acc__lead">${auth.configured
    ? 'Start a session and ride the same park with your friends. Everyone sees each other live, the board shows the best run of each rider.'
    : 'Accounts are switching on soon. Then you can ride together with your friends.'}</p>
      ${auth.configured ? `<button class="menu__item card card--ride card--small" data-action="pt-signin">
        <span class="card__title">Sign in</span>
        <span class="card__meta mono">Free account · takes ten seconds</span>
      </button>` : ''}`;
  }

  /** Gewählter Park als Karte mit "Change" (öffnet das Auswahl-Popup) */
  _parkCardHtml(current, action) {
    const l = lineById(current);
    const mood = MOODS[l.mood] || MOODS.golden;
    const kind = l.custom ? (l.author ? `Community · by ${esc(l.author)}` : 'Your park') : `Park ${l.num}`;
    return `<div class="pt-sel" style="--pk:${mood.ui.a};--pk2:${mood.ui.b}">
      <span class="pt-sel__band" aria-hidden="true"></span>
      <span class="pt-sel__info">
        <span class="pt-sel__kind mono">${kind} · ${esc(mood.label)}</span>
        <b class="pt-sel__name">${esc(l.name)}</b>
        <span class="pt-sel__meta mono">${esc(l.style)} · ${l.features.length} feature${l.features.length === 1 ? '' : 's'} · ${esc(l.level || '')}</span>
      </span>
      <button class="menu__item chip chip--small pt-sel__change" data-action="pt-change" data-key="${action}">Change</button>
    </div>`;
  }

  // ------------------------------------------------------------------------
  // Park-Auswahl (Popup): Parks · Community · My parks
  // ------------------------------------------------------------------------

  _openPicker(action, current) {
    const l = lineById(current);
    const tab = !l.custom ? 'parks' : l.author ? 'community' : 'mine';
    this.picker = { action, current, tab, query: '', rows: null };
    const box = this.$('#pt-picker');
    box.hidden = false;
    const q = box.querySelector('#pt-pick-q');
    q.value = '';
    if (!q._bound) {
      q._bound = true;
      q.addEventListener('input', () => {
        clearTimeout(this._pickTimer);
        this._pickTimer = setTimeout(() => { if (this.picker) { this.picker.query = q.value.trim(); this._loadPicker(); } }, 250);
      });
      // Klick neben das Fenster schliesst es
      box.addEventListener('click', (e) => { if (e.target === box) this.closePicker(); });
    }
    this._renderPicker();
    this._loadPicker();
    const first = box.querySelector('.seg__btn.is-on');
    if (first) first.focus({ preventScroll: true });
  }

  get pickerOpen() { return !!this.picker; }

  closePicker() {
    this.picker = null;
    this.$('#pt-picker').hidden = true;
    const btn = this.$('.pt-sel__change');
    if (btn) btn.focus({ preventScroll: true });
  }

  _renderPicker() {
    const m = this.picker;
    if (!m) return;
    const box = this.$('#pt-picker');
    for (const b of box.querySelectorAll('[data-action="pt-pick-tab"]')) b.classList.toggle('is-on', b.dataset.key === m.tab);
    box.querySelector('#pt-pick-q').hidden = m.tab === 'parks';
    box.querySelector('#pt-pick-list').innerHTML = this._pickerListHtml();
  }

  _pickerListHtml() {
    const m = this.picker;
    let items;
    if (m.tab === 'parks') {
      items = LINES.map((l) => ({ id: l.id, name: l.name, mood: l.mood, sub: `Park ${l.num} · ${l.style} · ${l.features.length} feature${l.features.length === 1 ? '' : 's'}`, official: true }));
    } else if (m.tab === 'mine') {
      const q = m.query.toLowerCase();
      items = loadMyParks().filter((p) => !q || p.name.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, name: p.name, mood: p.mood, sub: `Your park · ${p.features.length} feature${p.features.length === 1 ? '' : 's'}`, spec: p, author: '' }));
    } else if (m.rows === null) {
      return '<li class="fr__empty mono">Loading parks …</li>';
    } else {
      items = m.rows.map((r) => ({ id: r.id, name: r.name, mood: r.mood, sub: `by ${r.author || '—'} · ${r.features} feature${r.features === 1 ? '' : 's'}`, spec: r.spec, author: r.author || '' }));
    }
    m.items = new Map(items.map((it) => [it.id, it]));
    if (!items.length) {
      return `<li class="fr__empty mono">${esc(m.tab === 'mine' ? 'You have not built a park yet. Open the Park Builder from Home.' : m.error || (m.query ? 'No park found.' : 'No community parks yet.'))}</li>`;
    }
    return items.map((it) => {
      const mood = MOODS[it.mood] || MOODS.golden;
      const on = it.id === m.current;
      return `<li class="fr-row pt-row pt-pick${on ? ' is-active' : ''}">
        <span class="fr-avatar" style="--av:${mood.ui.a}">${esc((it.name || '?')[0])}</span>
        <span><span class="fr-row__name">${esc(it.name)}</span><span class="fr-row__meta mono">${esc(it.sub)} · ${esc(mood.label)}</span></span>
        <span class="fr-row__btns">${on ? '<span class="chip chip--small pt__full mono">Selected</span>' : `<button class="menu__item chip chip--small chip--ok" data-action="pt-pick-item" data-id="${esc(it.id)}">Pick</button>`}</span>
      </li>`;
    }).join('');
  }

  async _loadPicker() {
    const m = this.picker;
    if (!m || m.tab !== 'community') { this._renderPicker(); return; }
    const seq = (m.seq = (m.seq || 0) + 1);
    m.rows = null;
    this._renderPicker();
    const r = await auth.communityParks(40, m.query);
    if (this.picker !== m || m.seq !== seq) return;
    m.rows = r.parks || [];
    m.error = r.ok ? '' : r.error;
    this._renderPicker();
  }

  _homeHtml() {
    const park = this.parkId || this.menu.lineId;
    const o = this.open;
    let list;
    if (!o) list = '<li class="fr__empty mono">Looking for parties …</li>';
    else if (!o.sessions.length) list = '<li class="fr__empty mono">No open party right now. Start one and your friends can jump in.</li>';
    else {
      // Einladungen zuerst, dann Partys mit mehr Fahrern
      list = [...o.sessions].sort((a, b) => (o.invites.has(b.id) - o.invites.has(a.id)) || ((b.riders || 1) - (a.riders || 1))).map((s) => {
        const line = lineById(s.park);
        const invited = o.invites.has(s.id);
        const count = Math.max(1, s.riders || 1);
        const full = count >= PARTY_MAX;
        return `<li class="fr-row pt-row">
          <span class="fr-avatar">${esc((s.host_name || '?')[0])}</span>
          <span><span class="fr-row__name">${esc(s.host_name || 'Party')}</span>
          <span class="fr-row__meta mono">${esc(line.name)} · ${count}/${PARTY_MAX} riders · ${invited ? 'You are invited' : s.access === 'invite' ? 'Invite only' : 'Friends'}</span></span>
          <span class="fr-row__btns">${full ? '<span class="chip chip--small pt__full mono">Full</span>' : `<button class="menu__item chip chip--small chip--ok" data-action="pt-join" data-id="${esc(s.id)}">Join</button>`}</span>
        </li>`;
      }).join('');
    }
    // Freunde fahren schon? Dann zuerst beitreten anbieten statt eine zweite Party
    // zu starten (sonst landet jeder allein in seiner eigenen Party)
    const startSec = `
      <div class="pt-sec">
        <span class="pt-sec__label mono">Start a party</span>
        <div class="seg pt__seg" role="tablist" aria-label="Who can join">
          <button class="menu__item seg__btn${this.access === 'friends' ? ' is-on' : ''}" data-action="pt-access" data-key="friends" role="tab">All friends</button>
          <button class="menu__item seg__btn${this.access === 'invite' ? ' is-on' : ''}" data-action="pt-access" data-key="invite" role="tab">Invite only</button>
        </div>
        <p class="pt-sec__hint mono">${this.access === 'friends' ? 'Every friend can see and join your party.' : 'Only friends you invite can join.'}</p>
        ${this._parkCardHtml(park, 'pt-pick')}
        <button class="menu__item card card--ride card--small pt__go" data-action="pt-create">
          <span class="card__title">Start party</span>
          <span class="card__meta mono">${esc(lineById(park).name)} · you host</span>
        </button>
      </div>`;
    const openSec = `
      <div class="pt-sec">
        <span class="pt-sec__label mono">Open parties <button class="menu__item chip chip--small" data-action="pt-reload">Refresh</button></span>
        <ul class="fr__list pt__list">${list}</ul>
      </div>`;
    return o && o.sessions.length ? openSec + startSec : startSec + openSec;
  }

  _lobbyHtml() {
    const s = party.session;
    const host = party.isHost;
    let invite = '';
    if (host) {
      const fr = this.friends;
      const rows = !fr ? '<li class="fr__empty mono">Loading friends …</li>'
        : !fr.length ? '<li class="fr__empty mono">Add friends on the Friends page to invite them.</li>'
          : fr.map((f) => {
            const inside = party.members.some((m) => m.id === f.id);
            const done = this.invited.has(f.id);
            return `<li class="fr-row pt-row">
              <span class="fr-avatar">${esc(f.username[0])}</span>
              <span><span class="fr-row__name">${esc(f.username)}</span><span class="fr-row__meta mono">${inside ? 'In the party' : done ? 'Invited' : s.access === 'friends' ? 'Can join' : 'Not invited'}</span></span>
              <span class="fr-row__btns">${inside || done ? '' : `<button class="menu__item chip chip--small" data-action="pt-invite" data-id="${esc(f.id)}">Invite</button>`}</span>
            </li>`;
          }).join('');
      invite = `
        <div class="pt-sec">
          <span class="pt-sec__label mono">Park · everyone rides it</span>
          ${this._parkCardHtml(s.park, 'pt-park')}
        </div>
        <div class="pt-sec">
          <span class="pt-sec__label mono">Invite friends</span>
          <ul class="fr__list pt__list pt__list--short">${rows}</ul>
        </div>`;
    }
    return `
      <button class="menu__item card card--ride pt__go" data-action="pt-ride">
        <span class="card__title">Ride</span>
        <span class="card__meta mono">${esc(lineById(s.park).name)} · ${party.members.length}/${PARTY_MAX} in the party · ${party.members.filter((m) => m.state !== 'lobby').length} riding</span>
      </button>
      <p class="pt-sec__hint mono">Go back to the lobby any time from the pause menu (Esc).</p>
      ${invite}
      <div class="pt__foot">
        ${host
    ? '<button class="menu__item chip chip--small pt__end" data-action="pt-end">End session</button>'
    : '<button class="menu__item chip chip--small" data-action="pt-leave">Leave party</button>'}
        <span class="mono pt__access">${s.access === 'invite' ? 'Invite only' : 'All friends can join'}</span>
      </div>`;
  }

  _endHtml() {
    const e = party.ended;
    const rows = e.board.length ? e.board.map((m, i) => `
      <li class="${i === 0 && m.best ? 'is-top' : ''}"><span class="pboard__rank">${i + 1}</span><span class="pboard__name">${esc(m.name)}</span><b>${m.best ? num(m.best) : '—'}</b></li>`).join('')
      : '<li><span class="pboard__name">Nobody finished a run</span></li>';
    return `
      <p class="acc__lead">${esc(e.self ? 'You ended the session. Here is how everyone did.' : END_TEXT[e.reason] || END_TEXT.ended)}</p>
      <ol class="pboard__list pboard__list--big mono">${rows}</ol>
      <button class="menu__item card card--ride card--small pt__go" data-action="pt-ok">
        <span class="card__title">Done</span>
        <span class="card__meta mono">Back to Party</span>
      </button>`;
  }

  /** Lobby: alle Fahrer (oder nur ich, solange keine Session läuft) */
  _renderLineup() {
    if (!this.lineup) return;
    const myId = party.myId || 'me';
    let list;
    if (party.session && !party.ended && party.members.length) {
      list = party.members.map((m) => ({ ...m, me: m.id === myId, outfit: m.id === myId ? { ...outfit.ids } : m.outfit }));
    } else {
      list = [{ id: myId, name: auth.signedIn ? auth.profile.username : 'You', outfit: { ...outfit.ids }, state: 'lobby', me: true, host: false }];
    }
    this.lineup.setMembers(list, resolveOutfit);
    const line = lineById(party.session ? party.session.park : this.parkId || this.menu.lineId);
    this.lineup.setMood(MOODS[line.mood]);
  }

  _renderBoard() {
    const el = this.$('#pt-board');
    if (!party.session || party.ended) { el.hidden = true; return; }
    el.hidden = false;
    const list = [...party.members].sort((a, b) => (b.best - a.best) || a.name.localeCompare(b.name));
    el.innerHTML = `
      <div class="pboard__head mono"><span>Live board · best run</span><span>${list.length} rider${list.length === 1 ? '' : 's'}</span></div>
      <ol class="pboard__list mono">${list.map((m, i) => `
        <li class="${m.id === party.myId ? 'is-me' : ''}">
          <span class="pboard__rank">${i + 1}</span>
          <span class="pboard__name">${esc(m.name)}${m.host ? ' <i>host</i>' : ''}<small>${m.away ? 'reconnecting …' : m.state === 'riding' ? 'riding' : m.state === 'paused' ? 'paused' : 'lobby'}${m.bestTrick ? ` · ${esc(m.bestTrick)}` : ''}</small></span>
          <b>${m.best ? num(m.best) : '—'}</b>
        </li>`).join('')}</ol>`;
  }

  // ------------------------------------------------------------------------
  // Aktionen
  // ------------------------------------------------------------------------

  async action(action, el) {
    if (this.busy) return;
    const id = el.dataset.id;
    switch (action) {
      case 'pt-signin':
        this.menu._setAccMode('signin');
        this.menu.openTab('account');
        break;
      case 'pt-access':
        this.access = el.dataset.key;
        this._renderBody();
        break;
      case 'pt-pick':
        this.parkId = id;
        this._renderBody();
        this._renderLineup();
        break;
      case 'pt-change':
        if (el.dataset.key === 'pt-park' && !party.isHost) return;
        this._openPicker(el.dataset.key, el.dataset.key === 'pt-park' ? party.parkId : this.parkId || this.menu.lineId);
        break;
      case 'pt-pick-tab':
        if (!this.picker) return;
        this.picker.tab = el.dataset.key;
        this._loadPicker();
        break;
      case 'pt-pick-close':
        this.closePicker();
        break;
      case 'pt-pick-item': {
        const m = this.picker;
        const it = m && m.items && m.items.get(id);
        if (!it) return;
        let lineId = it.id;
        if (!it.official) {
          const spec = cleanSpec({ ...it.spec, id: it.id, author: it.author || '' });
          if (!spec) { this._msg('This park could not be loaded.', 'bad'); return; }
          toLine(spec);
          lineId = spec.id;
        }
        this.closePicker();
        if (m.action === 'pt-park') {
          await party.changePark(lineId);
        } else {
          this.parkId = lineId;
          this._renderBody();
          this._renderLineup();
        }
        break;
      }
      case 'pt-reload':
        this.open = null;
        this._renderBody();
        this._loadOpen();
        break;
      case 'pt-create': {
        this.busy = true;
        this._msg('Starting party …');
        const park = this.parkId || this.menu.lineId;
        const def = lineById(park);
        const r = await party.create({ access: this.access, park, parkSpec: def.custom ? def._spec || null : null });
        this.busy = false;
        if (!r.ok) { this._msg(r.error, 'bad'); return; }
        this._msg('');
        this._enterPark();
        this._loadFriends();
        break;
      }
      case 'pt-join': {
        const row = (this.open && this.open.sessions.find((s) => s.id === id)) || (el.row || null);
        if (!row) return;
        this.busy = true;
        this._msg('Joining …');
        const r = await party.join(row);
        this.busy = false;
        if (!r.ok) { this._msg(r.error, 'bad'); this._loadOpen(); return; }
        this._msg('');
        this._enterPark();
        break;
      }
      case 'pt-ride':
        this.menu.startGame(true);
        break;
      case 'pt-park':
        if (!party.isHost) return;
        await party.changePark(id);
        break;
      case 'pt-invite': {
        const r = await party.invite(id);
        if (r.ok) this.invited.add(id);
        else this._msg(r.error || 'Could not invite.', 'bad');
        this._renderBody();
        break;
      }
      case 'pt-end': {
        const yes = await this.menu.confirm('End the session?', { sub: 'The party is over for everyone. The board stays until you close it.', ok: 'End session' });
        if (yes) await party.leave();
        break;
      }
      case 'pt-leave': {
        const yes = await this.menu.confirm('Leave the party?', { sub: 'You can join again as long as the host keeps it open.', ok: 'Leave' });
        if (yes) {
          await party.leave();
          this._leftPark();
          this.refresh();
        }
        break;
      }
      case 'pt-ok':
        party.dismiss();
        this._leftPark();
        this.refresh();
        break;
      default:
        break;
    }
  }

  /** In der Session: Park der Session in Menü und Szene übernehmen */
  _enterPark() {
    this.invited.clear();
    if (this.picker) this.closePicker();
    this._showPartyPark();
    this.render();
  }

  /** Hintergrund der Party-Seite: der Park der Session (der eigene gewählte Park bleibt) */
  _showPartyPark() {
    const m = this.menu;
    if (!party.session || m.sceneLineId === party.parkId) return;
    m.sceneLineId = party.parkId;
    if (m.opts.onSelectLine) m.opts.onSelectLine(party.parkId);
  }

  /** Session verlassen: wieder der eigene gewählte Park */
  _leftPark() {
    this.menu._syncScene();
  }

  async _loadFriends() {
    this.friends = null;
    const st = await auth.friendsState();
    this.friends = st.friends || [];
    if (this.visible) this._renderBody();
  }
}

// ==========================================================================
// InviteWatcher – Einladungen bemerken, auch wenn der Party-Tab zu ist
//   Zahl am Party-Tab, Popup im Menü (Join / Later), Banner im Solo-Run.
//   Fragt alle 8 s nach (nur angemeldet und ohne eigene Session).
// ==========================================================================

const POLL = 20000; // ms – sparsam: Supabase-Gratisplan

class InviteWatcher {
  constructor(view) {
    this.view = view;
    this.menu = view.menu;
    this.el = document.getElementById('invite');
    this.badge = document.getElementById('dock-party-n');
    this.pending = [];                 // offene Einladungen (Sessions)
    this.seen = new Set();             // schon als Popup gezeigt
    this.current = null;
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
    party.subscribe((what) => { if (what === 'joined') { this._hide(); this._badge(); } });
    setTimeout(() => this.poll(), 1500);
  }

  async poll() {
    if (document.hidden) return; // Tab im Hintergrund: nicht fragen
    if (!auth.signedIn || party.session || this._busy) { this.pending = []; this._badge(); return; }
    this._busy = true;
    try { this.take(await party.listOpen()); } finally { this._busy = false; }
  }

  /** Ergebnis von listOpen auswerten (auch vom Party-Tab genutzt) */
  take(r) {
    if (!r || r.error) return;
    this.pending = r.sessions.filter((s) => r.invites.has(s.id));
    this._badge();
    // aktuelles Popup: Party schon vorbei → weg
    if (this.current && !this.current.many && !this.pending.some((s) => s.id === this.current.id)) this._hide();
    const fresh = this.pending.filter((s) => !this.seen.has(s.id));
    if (!fresh.length || party.session) return;
    // mehrere neue auf einmal: ein Popup für alle statt eines nach dem anderen
    if (fresh.length > 1 || (this.current && !this.el.hidden)) this._showMany(this.pending.filter((s) => !this.seen.has(s.id) || this.current === s));
    else this._show(fresh[0]);
  }

  _badge() {
    const n = party.session ? 0 : this.pending.length;
    this.badge.hidden = n === 0;
    this.badge.textContent = String(n);
  }

  _show(s) {
    this.seen.add(s.id);
    this.el.querySelector('[data-inv=join]').textContent = 'Join';
    this.current = s;
    const inGame = this.menu.inGame;
    this.el.querySelector('#invite-av').textContent = (s.host_name || '?')[0];
    this.el.querySelector('#invite-text').textContent = `${s.host_name || 'A friend'} invited you`;
    this.el.querySelector('#invite-meta').textContent = inGame
      ? `${lineById(s.park).name} · open the Party tab after your run`
      : `${lineById(s.park).name} · ${Math.max(1, s.riders || 1)}/${PARTY_MAX} riders`;
    this.el.classList.toggle('is-game', inGame);
    this.el.hidden = false;
    clearTimeout(this._timer);
    // im Spiel nur kurz einblenden; im Menü bleibt es, bis man Join oder Later drückt
    if (inGame) this._timer = setTimeout(() => this._hide(), 6000);
  }

  _showMany(list) {
    for (const s of list) this.seen.add(s.id);
    if (!list.length) return;
    const all = this.pending.length;
    this.current = { many: true };
    const inGame = this.menu.inGame;
    const names = this.pending.map((s) => s.host_name || 'A friend');
    this.el.querySelector('#invite-av').textContent = String(all);
    this.el.querySelector('#invite-text').textContent = `${all} party invites`;
    this.el.querySelector('#invite-meta').textContent = `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}${inGame ? ' · open the Party tab after your run' : ''}`;
    this.el.querySelector('[data-inv=join]').textContent = 'Show';
    this.el.classList.toggle('is-game', inGame);
    this.el.hidden = false;
    clearTimeout(this._timer);
    if (inGame) this._timer = setTimeout(() => this._hide(), 6000);
  }

  _hide() {
    clearTimeout(this._timer);
    this.el.hidden = true;
    this.current = null;
  }

  async _join() {
    const s = this.current;
    this._hide();
    if (!s || this.menu.inGame) return;
    if (this.menu.current !== 'party') await this.menu.openTab('party');
    if (s.many) return; // mehrere: Party-Seite mit allen Einladungen zeigen
    this.view.action('pt-join', { dataset: { id: s.id }, row: s });
  }
}
