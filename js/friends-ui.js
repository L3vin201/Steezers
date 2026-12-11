// ==========================================================================
// friends-ui.js – Freunde
//
// Home: Knopf oben rechts (grüner Punkt = Freunde online, orange Zahl =
// neue Anfragen). Klick öffnet oben rechts eine hohe Liste: Suchfeld,
// Anfragen, Freunde (Profilbild mit grünem Punkt, sonst "zuletzt online").
// Klick auf einen Freund: Profilseite mit Name, Level, Stats im Vergleich
// mit dir und rechts sein Fahrer im eigenen Skin (wie auf Home).
// ==========================================================================

import { auth } from './auth.js';
import { stats, favouritePark } from './stats.js';
import { LINES } from './lines.js';
import { OUTFIT_OPTIONS, outfit } from './outfit.js';
import { setPortrait, clearPortrait } from './portrait.js';
import { levelInfo } from './xp.js';
import { party } from './party.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');

/** Zeilen des Vergleichs: Label, Wert, Anzeige */
const ROWS = [
  ['Runs', (s) => s.runs, num],
  ['Total points', (s) => s.points, num],
  ['Best run', (s) => s.bestRun, num],
  ['Tricks landed', (s) => s.tricks, num],
  ['Biggest combo', (s) => s.bestCombo, (v) => `×${num(v)}`],
  ['Airtime', (s) => s.airTime, (v) => `${num(v)} s`],
  ['Longest air', (s) => s.longestAir, (v) => `${(v || 0).toFixed(1)} s`],
  ['Rails & boxes', (s) => s.rails, num],
  ['Top speed', (s) => s.topSpeed, (v) => `${num(v)} km/h`],
  ['Distance', (s) => s.distance, (v) => `${((v || 0) / 1000).toFixed(1)} km`],
  ['Crashes', (s) => s.crashes, num],
];

/** Farbe der Jacke aus dem Outfit (für den Avatar-Kreis) */
function jacketColor(o) {
  const id = o && o.jacket;
  const item = OUTFIT_OPTIONS.jacket.options.find((x) => x.id === id);
  const c = item && item.color;
  return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : null;
}

function avatar(p, online = false) {
  const col = jacketColor(p.outfit);
  return `<span class="crew-av${online ? ' is-on' : ''}"><span class="fr-avatar"${col ? ` style="--av:${col}"` : ''} data-outfit="${esc(JSON.stringify(p.outfit || {}))}">${esc((p.username || '?')[0])}</span></span>`;
}

/** "Online" oder "Seen 5 min ago" */
function seen(p) {
  if (auth.isOnline(p.id)) {
    // was der Freund gerade macht: im Menü / fährt Park X / in einer Crew
    const a = auth.activityOf(p.id);
    if (!a) return 'Online';
    const park = a.park ? (LINES.find((l) => l.id === a.park) || {}).name : '';
    const where = a.act === 'riding' ? `Riding ${park || 'a park'}` : 'In menu';
    return a.crew ? `${where} · in a crew` : where;
  }
  const t = auth.lastSeen(p);
  if (!t) return 'Offline';
  const sec = Math.max(0, (Date.now() - t) / 1000);
  if (sec < 60) return 'Seen just now';
  if (sec < 3600) return `Seen ${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `Seen ${Math.floor(sec / 3600)} h ago`;
  return `Seen ${Math.floor(sec / 86400)} d ago`;
}

const level = (p) => levelInfo(p.xp).level;

export class FriendsView {
  /** Gemeinsames Freunde-Popup in Lodge und Pause. */
  constructor(profile, menu) {
    this.prof = profile;
    this.menu = menu;
    this.state = { friends: [], incoming: [], outgoing: [] };
    this.selected = null;     // Profil des Freundes auf der Profilseite
    this.theirStats = null;
    this.avatar = null;       // 3D-Fahrer auf der Profilseite (wird von main.js gesetzt)
    this._searchTimer = 0;
    this._searchSeq = 0;
    this._loaded = false;
    this._invited = new Set(); // in dieser Crew schon eingeladen
    this.tab = 'friends';      // friends | requests | invites
    party.subscribe((what) => { if (what === 'members' || what === 'joined' || what === 'left' || what === 'ended') this._renderList(); });

    const q = this.$('#fr-query');
    q.addEventListener('input', () => {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this._search(q.value), 280);
    });
    auth.subscribe(() => this.refresh());
    // Online-Status live; "vor x min" jede halbe Minute neu
    auth.onPresence(() => this._renderList());
    auth.onPing((kind) => { if (kind === 'friend') this.refresh(); });
    setInterval(() => { if (this.isOpen) this._renderList(); }, 30000);
    // Anfragen und Online-Zahl für den Knopf: regelmässig nachladen
    setInterval(() => { if (auth.signedIn && !document.hidden && this.menu.current === 'main') this.refresh(); }, 60000);
    stats.subscribe(() => { if (this.selected && this.menu.current === 'profile') this._renderVs(); });
    // ein anderes Popup geht auf → Freundesliste zu
    window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'friends' && this.isOpen && !this.embedded) this.close(); });
    // Klick neben die Liste schliesst sie
    document.addEventListener('pointerdown', (e) => {
      if (!this.isOpen || this.embedded) return;
      if (e.target.closest('#crew-panel') || e.target.closest('#crew-btn')) return;
      this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen && !this.embedded) { e.preventDefault(); e.stopImmediatePropagation(); this.close(true); }
    }, true);
    this.refresh();
  }

  $(sel) { return this.menu.root.querySelector(sel); }

  get isOpen() { return !this.$('#crew-panel').hidden; }

  open(opener, host) {
    // Gast: direkt zur Anmeldung statt leerer Freundesliste
    if (!host && !auth.signedIn && auth.configured && this.menu.needLogin) { this.menu.needLogin(); return; }
    this.opener = opener;
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'friends' }));
    const p = this.$('#crew-panel');
    const scrim = this.$('#crew-scrim');
    this.embedded = Boolean(host);
    if (host) {
      host.append(p);
      p.removeAttribute('role');
      p.removeAttribute('aria-modal');
    }
    if (scrim) scrim.hidden = this.embedded;
    p.hidden = false;
    p.classList.remove('is-in');
    void p.offsetWidth;
    p.classList.add('is-in');
    this.$('#crew-btn').setAttribute('aria-expanded', 'true');
    this.refresh();
    // Tastatur/Controller: gleich ins Suchfeld bzw. auf den ersten Eintrag
    const first = auth.signedIn ? this.$('#fr-query') : this.$('#fr-gate .menu__item');
    if (first && !this.embedded) setTimeout(() => first.focus({ preventScroll: true }), 30);
  }

  close(restoreFocus = false) {
    const panel = this.$('#crew-panel');
    panel.hidden = true;
    const scrim = this.$('#crew-scrim');
    if (scrim) scrim.hidden = true;
    if (this.embedded) {
      scrim.after(panel);
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      this.embedded = false;
    }
    this.$('#crew-btn').setAttribute('aria-expanded', 'false');
    this.$('#fr-results').innerHTML = '';
    if (restoreFocus) {
      const opener = this.opener?.offsetParent ? this.opener : this.$('#crew-btn');
      opener.focus({ preventScroll: true });
    }
  }

  _msg(text, kind = '') {
    const m = this.$('#fr-msg');
    m.textContent = text;
    m.className = `acc__msg mono${kind ? ` is-${kind}` : ''}`;
  }

  /** Daten neu laden und alles zeichnen */
  async refresh() {
    const inn = auth.signedIn;
    this.$('#fr-gate').hidden = inn;
    this.$('#fr-body').hidden = !inn;
    this.$('#crew-panel').classList.toggle('is-gate', !inn);
    this.$('#fr-gate-text').textContent = auth.configured
      ? 'Sign in to add friends, see who is online and compare your stats.'
      : 'Accounts are switching on soon. Then you can add friends and compare your stats.';
    if (inn) {
      this.state = await auth.friendsState();
      if (this.state.error) this._msg(this.state.error, 'bad');
      if (this.selected && !this.state.friends.some((f) => f.id === this.selected.id) && this.menu.current === 'profile') this.menu.back();
    } else {
      this.state = { friends: [], incoming: [], outgoing: [] };
    }
    this._loaded = true;
    this._renderList();
  }

  /** Knopf (Badges) und Liste */
  _renderList() {
    const { friends, incoming, outgoing } = this.state;
    const online = friends.filter((p) => auth.isOnline(p.id)).length;
    // Knopf: grüner Punkt mit Zahl (online), orange Zahl (Anfragen)
    const on = this.$('#crew-on');
    on.hidden = !online;
    on.textContent = online;
    const req = this.$('#crew-req');
    req.hidden = !incoming.length;
    req.textContent = incoming.length;
    this.$('#fr-count').innerHTML = friends.length
      ? `${friends.length}${online ? ` · <span class="crew__live">${online} online</span>` : ''}`
      : '';
    const btn = (action, id, label, ok = false) => `<button class="menu__item chip chip--small${ok ? ' chip--ok' : ''}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;

    this.$('#fr-reqs').innerHTML = incoming.length ? `<span class="crew-panel__label mono">Requests</span>${incoming.map((p) => `
      <div class="crew-row crew-row--req">
        ${avatar(p)}
        <span class="crew-row__text"><b>${esc(p.username)}</b><span class="mono">wants to ride with you</span></span>
        <span class="crew-row__btns">${btn('fr-accept', p.id, 'Accept', true)}${btn('fr-remove', p.id, '✕')}</span>
      </div>`).join('')}` : '';

    const order = (p) => (auth.isOnline(p.id) ? 1e15 : 0) + (auth.lastSeen(p) || 0);
    // Crew: wer schon drin ist, bekommt "In crew" statt Einladen
    const inCrew = new Set(party.active ? party.members.map((m) => m.id) : []);
    if (!party.active) this._invited.clear();
    this.$('#fr-list').innerHTML = friends.length
      ? `<span class="crew-panel__label mono">Your friends</span>${[...friends].sort((a, b) => order(b) - order(a)).map((p) => {
        const isOn = auth.isOnline(p.id);
        return `
        <div class="crew-line">
          <button class="menu__item crew-row${isOn ? ' is-on' : ''}" data-action="fr-view" data-id="${esc(p.id)}">
            ${avatar(p, isOn)}
            <span class="crew-row__text"><b>${esc(p.username)}</b><span class="mono">${esc(seen(p))}</span></span>
            <span class="crew-row__lv mono">LV ${level(p)}</span>
          </button>
          ${inCrew.has(p.id)
            ? '<span class="chip chip--small crew-line__in mono">In crew</span>'
            : `<button class="menu__item chip chip--small crew-line__inv${this._invited.has(p.id) ? ' is-sent' : ''}" data-action="fr-crew" data-id="${esc(p.id)}" aria-label="Invite ${esc(p.username)} to your crew">${this._invited.has(p.id) ? 'Invited' : '+ Crew'}</button>`}
        </div>`;
      }).join('')}`
      : `<div class="crew-panel__empty mono">No friends yet. Type a rider name above to send your first request.</div>`;

    // Crew-Einladungen (vom InviteWatcher in crew-ui.js)
    const watch = this.menu.crewBar && this.menu.crewBar.watch;
    const invites = watch ? watch.pending : [];
    // gesendete Crew-Einladungen (zum Zurückziehen, Wunsch des Besitzers)
    const joined = new Set(party.members.map((m) => m.id));
    const sent = party.active ? [...this._invited].filter((x) => !joined.has(x)) : [];
    this.$('#fr-invites').innerHTML = invites.length
      ? `<span class="crew-panel__label mono">Crew invites</span>${invites.map((s) => `
        <div class="crew-row crew-row--req">
          <span class="crew-av"><span class="fr-avatar">${esc((s.host_name || '?')[0])}</span></span>
          <span class="crew-row__text"><b>${esc(s.host_name || 'A friend')}</b><span class="mono">Crew · ${Math.max(1, s.riders || 1)}/8 riders</span></span>
          <span class="crew-row__btns">${btn('fr-inv-join', s.id, 'Join', true)}${btn('fr-inv-no', s.id, '✕')}</span>
        </div>`).join('')}`
      : sent.length ? '' : '<div class="crew-panel__empty mono">No crew invites right now. When a friend invites you, it shows up here.</div>';
    if (sent.length) {
      this.$('#fr-invites').innerHTML += `<span class="crew-panel__label mono">Sent invites</span>${sent.map((id) => {
        const f = this.state.friends.find((x) => x.id === id);
        const name = f ? f.username : 'Friend';
        return `
        <div class="crew-row crew-row--req">
          <span class="crew-av"><span class="fr-avatar">${esc(name[0])}</span></span>
          <span class="crew-row__text"><b>${esc(name)}</b><span class="mono">Waiting for an answer</span></span>
          <span class="crew-row__btns">${btn('fr-inv-cancel', id, 'Cancel')}</span>
        </div>`;
      }).join('')}`;
    }

    // Tabs: Zahlen und welcher Bereich sichtbar ist
    const nReq = this.$('#fr-n-req');
    nReq.hidden = !incoming.length;
    nReq.textContent = incoming.length;
    const nInv = this.$('#fr-n-inv');
    nInv.hidden = !invites.length;
    nInv.textContent = invites.length;
    req.hidden = !(incoming.length + invites.length);
    req.textContent = incoming.length + invites.length;
    const t = this.tab;
    for (const b of this.$('#crew-panel').querySelectorAll('[data-action="fr-tab"]')) b.classList.toggle('is-on', b.dataset.key === t);
    this.$('#fr-search').hidden = t !== 'friends';
    this.$('#fr-list').hidden = t !== 'friends';
    this.$('#fr-reqs').hidden = t !== 'requests';
    this.$('#fr-pending').hidden = t !== 'requests';
    this.$('#fr-invites').hidden = t !== 'invites';

    this.$('#fr-pending').innerHTML = outgoing.length
      ? `<span class="crew-panel__label mono">Waiting for an answer</span>${outgoing.map((p) => `
        <div class="crew-row crew-row--pend">${avatar(p)}<span class="crew-row__text"><b>${esc(p.username)}</b><span class="mono">Request sent</span></span>${btn('fr-remove', p.id, 'Cancel')}</div>`).join('')}`
      : '';
    if (!incoming.length && !outgoing.length) this.$('#fr-reqs').innerHTML = '<div class="crew-panel__empty mono">No friend requests right now.</div>';
  }

  async _search(query) {
    const out = this.$('#fr-results');
    const seq = ++this._searchSeq;
    if (!auth.signedIn || query.trim().length < 2) {
      out.innerHTML = '';
      return;
    }
    const found = await auth.searchRiders(query);
    if (seq !== this._searchSeq) return;
    const known = new Map();
    for (const p of this.state.friends) known.set(p.id, 'Friends');
    for (const p of this.state.outgoing) known.set(p.id, 'Sent');
    for (const p of this.state.incoming) known.set(p.id, 'Wants you');
    out.innerHTML = found.length
      ? found.map((p) => {
        const k = known.get(p.id);
        const action = k === 'Wants you'
          ? `<button class="menu__item chip chip--small chip--ok" data-action="fr-accept" data-id="${esc(p.id)}">Accept</button>`
          : k ? `<span class="mono crew-hit__tag">${k}</span>`
            : `<button class="menu__item chip chip--small chip--ok" data-action="fr-add" data-id="${esc(p.id)}">+ Add</button>`;
        return `<li class="crew-hit">${avatar(p)}<b>${esc(p.username)}</b>${action}</li>`;
      }).join('')
      : '<li class="crew-hit crew-hit--none mono">No rider with that name.</li>';
  }

  // ------------------------------------------------------------------------
  // Profilseite
  // ------------------------------------------------------------------------

  async _openProfile(friend) {
    this.selected = friend;
    this.theirStats = null;
    this.close();
    this._renderProfile();
    await this.menu.open('profile');
    this.theirStats = await auth.friendStats(friend.id);
    if (this.selected === friend) this._renderVs();
  }

  _renderProfile() {
    const f = this.selected;
    if (!f) return;
    const P = this.prof;
    P.querySelector('#prof-name').textContent = f.username;
    P.querySelector('#prof-plate-name').textContent = f.username;
    const info = levelInfo(f.xp);
    const isOn = auth.isOnline(f.id);
    P.querySelector('#prof-meta').innerHTML = `<span class="prof__lv">Level ${info.level}</span><span class="prof__st${isOn ? ' is-on' : ''}">${esc(seen(f))}</span>`;
    P.querySelector('#fr-pop-remove').dataset.id = f.id;
    if (this.avatar) this.avatar.setRider(f.outfit || {});
    this._renderVs();
  }

  /** Vergleich: du gegen den Freund */
  _renderVs() {
    const me = stats.data;
    const them = this.selected ? this.theirStats || {} : null;
    const p = auth.signedIn ? auth.profile : null;
    const $ = (s) => this.prof.querySelector(s);
    $('#vs-me').textContent = p ? p.username : 'You';
    $('#vs-me-av').textContent = (p ? p.username : 'Y')[0].toUpperCase();
    $('#vs-me-av').style.setProperty('--av', (p && jacketColor(p.outfit)) || 'var(--mood-a)');
    $('#vs-them').textContent = this.selected ? this.selected.username : 'Friend';
    $('#vs-them-av').textContent = this.selected ? this.selected.username[0].toUpperCase() : '?';
    $('#vs-them-av').style.setProperty('--av', (this.selected && jacketColor(this.selected.outfit)) || 'var(--mood-b)');
    setPortrait($('#vs-me-av'), p ? p.outfit : outfit.ids);
    if (this.selected) setPortrait($('#vs-them-av'), this.selected.outfit || {});
    else clearPortrait($('#vs-them-av'));

    let wa = 0;
    let wb = 0;
    $('#vs-rows').innerHTML = ROWS.map(([label, get, fmt]) => {
      const a = get(me) || 0;
      const b = them ? get(them) || 0 : 0;
      const max = Math.max(a, b, 1e-9);
      const lowerIsBetter = label === 'Crashes';
      const aLead = them && (lowerIsBetter ? a < b : a > b);
      const bLead = them && (lowerIsBetter ? b < a : b > a);
      if (aLead) wa++;
      if (bLead) wb++;
      // Wert links (du) · Name der Statistik in der Mitte · Wert rechts (er);
      // darunter ein dünner Balken von der Mitte nach aussen
      return `<div class="cmp-row">
        <b class="cmp-row__a${aLead ? ' is-lead' : ''}">${fmt(a)}</b>
        <span class="cmp-row__label">${label}</span>
        <b class="cmp-row__b${bLead ? ' is-lead' : ''}">${them ? fmt(b) : '–'}</b>
        <span class="cmp-row__bar"><i class="cmp-row__me" style="--w:${(a / max) * 100}%"></i><i class="cmp-row__them" style="--w:${them ? (b / max) * 100 : 0}%"></i></span>
      </div>`;
    }).join('');
    $('#vs-pts-me').textContent = wa;
    $('#vs-pts-them').textContent = wb;
    $('#vs-pts-me').classList.toggle('is-lead', wa > wb);
    $('#vs-pts-them').classList.toggle('is-lead', wb > wa);
    const fav = (s) => {
      const id = favouritePark(s);
      const line = LINES.find((l) => l.id === id);
      return line ? line.name : '—';
    };
    const bt = (s) => (s && s.bestTrick ? `${s.bestTrick.name} · ${num(s.bestTrick.points)}` : '—');
    $('#vs-foot').innerHTML = them
      ? `Best trick: <b>${esc(bt(me))}</b> vs <b>${esc(bt(them))}</b><br>Favourite park: <b>${esc(fav(me))}</b> vs <b>${esc(fav(them))}</b>`
      : '';
  }

  /** Aktionen aus dem Menü (data-action beginnt mit fr-) */
  async action(action, el) {
    const id = el && el.dataset.id;
    switch (action) {
      case 'fr-toggle':
        if (this.isOpen) this.close(true); else this.open(el);
        return true;
      case 'fr-signin':
        if (!this.embedded) this.close();
        this.menu.openTab('account');
        return true;
      case 'fr-add': {
        const r = await auth.requestFriend(id);
        this._msg(r.ok ? (r.accepted ? 'You are friends now!' : 'Request sent.') : r.error || 'Could not send.', r.ok ? 'ok' : 'bad');
        this.$('#fr-query').value = '';
        this.$('#fr-results').innerHTML = '';
        await this.refresh();
        return true;
      }
      case 'fr-accept': {
        const r = await auth.acceptFriend(id);
        this._msg(r.ok ? 'You are friends now!' : r.error || 'Could not accept.', r.ok ? 'ok' : 'bad');
        await this.refresh();
        return true;
      }
      case 'fr-remove': {
        const who = [...this.state.friends, ...this.state.incoming, ...this.state.outgoing].find((p) => p.id === id);
        const isFriend = this.state.friends.some((p) => p.id === id);
        const isIncoming = this.state.incoming.some((p) => p.id === id);
        const name = who ? who.username : 'this rider';
        const ok = await this.menu.confirm(
          isFriend ? `Remove ${name} from your friends?` : isIncoming ? `Decline ${name}'s request?` : `Cancel your request to ${name}?`,
          { ok: isFriend ? 'Remove' : isIncoming ? 'Decline' : 'Cancel request', sub: isFriend ? 'You can add them again later.' : '' },
        );
        if (!ok) return true;
        await auth.removeFriend(id);
        this._msg('Removed.', 'ok');
        if (this.selected && this.selected.id === id && this.menu.current === 'profile') {
          this.selected = null;
          await this.menu.back();
        }
        await this.refresh();
        return true;
      }
      case 'fr-tab':
        this.tab = el.dataset.key || 'friends';
        this._msg('');
        this._renderList();
        return true;
      case 'fr-inv-join':
      case 'fr-inv-no': {
        const watch = this.menu.crewBar && this.menu.crewBar.watch;
        if (!watch) return true;
        if (action === 'fr-inv-join') {
          const r = await watch.joinRow(id);
          if (r && r.ok) { this._msg('You are in the crew. Drop in anywhere – same park, same spot.', 'ok'); this.tab = 'friends'; }
          else if (r && r.error) this._msg(r.error, 'bad');
        } else {
          await watch.decline(id);
        }
        this._renderList();
        return true;
      }
      case 'fr-crew': {
        // Freund in die Crew einladen (ohne Crew wird eine angelegt)
        if (!id || this._invited.has(id)) return true;
        const f = this.state.friends.find((x) => x.id === id);
        el.disabled = true;
        const r = await party.invite(id);
        el.disabled = false;
        if (r.ok) this._invited.add(id);
        this._msg(r.ok ? `${f ? f.username : 'Your friend'} is invited. Drop in anywhere – same park, same spot.` : r.error || 'Could not invite.', r.ok ? 'ok' : 'bad');
        this._renderList();
        return true;
      }
      case 'fr-inv-cancel': {
        // gesendete Crew-Einladung zurückziehen
        if (!id) return true;
        el.disabled = true;
        const left = [...this._invited].filter((x) => x !== id && !party.members.some((m) => m.id === x));
        const ok = await party.cancelInvite(id, { last: !left.length });
        el.disabled = false;
        if (ok) this._invited.delete(id);
        const f = this.state.friends.find((x) => x.id === id);
        this._msg(ok ? `Invite to ${f ? f.username : 'your friend'} cancelled.` : 'Could not cancel the invite.', ok ? 'ok' : 'bad');
        this._renderList();
        return true;
      }
      case 'fr-view': {
        const f = this.state.friends.find((x) => x.id === id);
        if (f) await this._openProfile(f);
        return true;
      }
      default:
        return false;
    }
  }
}
