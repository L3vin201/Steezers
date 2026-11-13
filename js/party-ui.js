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
      // Crew: kein End-Board mehr, keine eigene Seite öffnen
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
        
      </button>` : ''}`;
  }

  /** Gewählter Park als Karte mit "Change" (öffnet das Auswahl-Popup) */
  _parkCardHtml(current, action) {
    const l = lineById(current);
    const mood = MOODS[l.mood] || MOODS.day;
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
  // Park-Auswahl: öffnet die Park-Seite im Auswahl-Modus
  // ------------------------------------------------------------------------

  _openPicker(action, current) {
    this.menu.openParks({
      pick: {
        title: action === 'pt-park' ? 'Switch park' : 'Party park',
        current,
        onPick: async (lineId) => {
          if (action === 'pt-park') {
            if (party.isHost) await party.changePark(lineId);
          } else {
            this.parkId = lineId;
          }
          this.render();
        },
      },
    });
  }

  get pickerOpen() { return false; }

  closePicker() {}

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
        : !fr.length ? '<li class="fr__empty mono">Add friends with the friends button on Home to invite them.</li>'
          : fr.map((f) => {
            const inside = party.members.some((m) => m.id === f.id);
            const done = this.invited.has(f.id);
            return `<li class="fr-row pt-row">
              <span class="fr-avatar" data-outfit="${esc(JSON.stringify(f.outfit || {}))}">${esc(f.username[0])}</span>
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

// Einladungen (Popup): siehe crew-ui.js
