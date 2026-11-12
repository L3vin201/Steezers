// ==========================================================================
// friends-ui.js – Freunde-Seite
//
// Links: Fahrer suchen und hinzufügen, Freunde / Anfragen. Rechts: deine
// Statistiken im direkten Vergleich mit dem gewählten Freund. Ohne Account: Hinweis zum Einloggen, rechts nur die
// eigenen Statistiken.
// ==========================================================================

import { auth } from './auth.js';
import { stats, favouritePark } from './stats.js';
import { LINES } from './lines.js';
import { OUTFIT_OPTIONS, outfit } from './outfit.js';
import { setPortrait, clearPortrait } from './portrait.js';
import { levelInfo } from './xp.js';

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
function jacketColor(outfit) {
  const id = outfit && outfit.jacket;
  const item = OUTFIT_OPTIONS.jacket.options.find((o) => o.id === id);
  const c = item && item.color;
  return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : null;
}

function avatar(p) {
  const col = jacketColor(p.outfit);
  return `<span class="fr-avatar"${col ? ` style="--av:${col}"` : ''} data-outfit="${esc(JSON.stringify(p.outfit || {}))}">${esc(p.username[0])}</span>`;
}

/** "On the hill" oder "Seen 5 min ago" (live aus auth) */
function status(p) {
  if (auth.isOnline(p.id)) return '<span class="crew-tile__st is-on">On the hill</span>';
  const t = auth.lastSeen(p);
  if (!t) return '<span class="crew-tile__st">Offline</span>';
  const sec = Math.max(0, (Date.now() - t) / 1000);
  const ago = sec < 60 ? 'just now'
    : sec < 3600 ? `${Math.floor(sec / 60)} min ago`
      : sec < 86400 ? `${Math.floor(sec / 3600)} h ago`
        : `${Math.floor(sec / 86400)} d ago`;
  return `<span class="crew-tile__st">Seen ${ago}</span>`;
}

const level = (p) => levelInfo(p.xp).level;
const bestOf = (p) => Math.max(0, ...Object.values(p.bests || {}));

export class FriendsView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.state = { friends: [], incoming: [], outgoing: [] };
    this.selected = null;     // Profil des gewählten Freundes
    this.theirStats = null;
    this._searchTimer = 0;
    this._searchSeq = 0;

    const q = screen.querySelector('#fr-query');
    q.addEventListener('input', () => {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this._search(q.value), 280);
    });
    auth.subscribe(() => { if (!this.el.hidden) this.refresh(); });
    // Online-Status live: bei jeder Änderung und jede halbe Minute (für "vor x min")
    auth.onPresence(() => { if (!this.el.hidden) this._renderList(); });
    setInterval(() => { if (!this.el.hidden) this._renderList(); }, 30000);
    stats.subscribe(() => { if (!this.el.hidden && this.selected) this._renderVs(); });
    // Vergleich-Popup: Klick daneben oder Escape schliesst
    this.$('.crew-pop__back').addEventListener('click', () => this._closePop());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.popOpen) { e.preventDefault(); e.stopImmediatePropagation(); this._closePop(); }
    }, true);
  }

  $(sel) { return this.el.querySelector(sel); }

  _msg(text, kind = '') {
    const m = this.$('#fr-msg');
    m.textContent = text;
    m.className = `acc__msg mono${kind ? ` is-${kind}` : ''}`;
  }

  /** Beim Öffnen und nach jeder Änderung */
  async refresh() {
    const inn = auth.signedIn;
    this.$('#fr-gate').hidden = inn;
    this.$('#fr-body').hidden = !inn;
    this.$('#fr-search').hidden = !inn;   // suchen geht nur mit Konto
    this.$('#fr-eyebrow').textContent = inn ? `${auth.profile.username}'s crew` : 'Your crew';
    this.$('#fr-gate-text').textContent = auth.configured
      ? 'Your progress stays on this device. Your crew lives in your account.'
      : 'Accounts are switching on soon. Then you can add friends and compare your stats.';
    if (inn) {
      this.state = await auth.friendsState();
      if (this.state.error) this._msg(this.state.error, 'bad');
      // gewählter Freund noch befreundet?
      if (this.selected && !this.state.friends.some((f) => f.id === this.selected.id)) {
        this.selected = null;
        this.theirStats = null;
      }
    } else {
      this.state = { friends: [], incoming: [], outgoing: [] };
      this.selected = null;
    }
    this._renderList();
    if (this.popOpen && !this.selected) this._closePop();
  }

  get popOpen() { return !this.$('#fr-pop').hidden; }

  async _openPop(friend) {
    this.selected = friend;
    this.theirStats = null;
    this._renderVs();
    const pop = this.$('#fr-pop');
    pop.hidden = false;
    pop.classList.remove('is-in');
    void pop.offsetWidth;
    pop.classList.add('is-in');
    this.$('#fr-pop-remove').dataset.id = friend.id;
    this.theirStats = await auth.friendStats(friend.id);
    if (this.selected === friend) this._renderVs();
  }

  _closePop() {
    this.$('#fr-pop').hidden = true;
    this.selected = null;
    this.theirStats = null;
  }

  /** Crew-Wand: Anfragen oben, dann Freunde als Kacheln (online zuerst), unten gesendete Anfragen */
  _renderList() {
    const { friends, incoming, outgoing } = this.state;
    const online = friends.filter((p) => auth.isOnline(p.id)).length;
    this.$('#fr-count').innerHTML = friends.length
      ? `${friends.length} ${friends.length === 1 ? 'rider' : 'riders'}${online ? ` · <span class="crew__live">${online} on the hill</span>` : ''}`
      : '';
    const btn = (action, id, label, ok = false) => `<button class="menu__item chip chip--small${ok ? ' chip--ok' : ''}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;

    this.$('#fr-reqs').innerHTML = incoming.map((p) => `
      <div class="crew-req">
        ${avatar(p)}
        <p class="crew-req__text"><b>${esc(p.username)}</b> wants to ride with you</p>
        <span class="crew-req__btns">${btn('fr-accept', p.id, 'Accept', true)}${btn('fr-remove', p.id, 'Decline')}</span>
      </div>`).join('');

    const order = (p) => (auth.isOnline(p.id) ? 1e15 : 0) + (auth.lastSeen(p) || 0);
    this.$('#fr-list').innerHTML = friends.length
      ? [...friends].sort((a, b) => order(b) - order(a)).map((p) => {
        const on = auth.isOnline(p.id);
        const col = jacketColor(p.outfit) || '#3a3f4f';
        // helle Jacke: dunkle Schrift
        const rgb = [1, 3, 5].map((i) => parseInt(col.slice(i, i + 2), 16) / 255);
        const light = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > 0.6;
        return `
        <button class="menu__item crew-tile${on ? ' is-on' : ''}${light ? ' is-light' : ''}" data-action="fr-view" data-id="${esc(p.id)}" style="--tile:${col}">
          <span class="crew-tile__top mono"><span class="crew-tile__lv">LV ${level(p)}</span>${on ? '<span class="crew-tile__live">Live</span>' : `<span class="crew-tile__no">#${String(p.rider_no).padStart(3, '0')}</span>`}</span>
          <span class="crew-tile__face">${avatar(p)}</span>
          <span class="crew-tile__name">${esc(p.username)}</span>
          <span class="crew-tile__meta mono">${status(p)}<span class="crew-tile__best">Best ${num(bestOf(p))}</span></span>
        </button>`;
      }).join('')
      : `<div class="crew__empty"><b>No one here yet.</b><span class="mono">Type a rider name up top to send your first request.</span></div>`;

    this.$('#fr-pending').innerHTML = outgoing.length
      ? `<span class="crew__sub mono">Waiting for an answer</span>${outgoing.map((p) => `
        <div class="crew-pend">${avatar(p)}<b>${esc(p.username)}</b>${btn('fr-remove', p.id, 'Cancel')}</div>`).join('')}`
      : '';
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
        return `<li class="crew-hit">${avatar(p)}<b>${esc(p.username)}</b><span class="mono">#${String(p.rider_no).padStart(3, '0')}</span>${action}</li>`;
      }).join('')
      : '<li class="crew-hit crew-hit--none mono">No rider with that name.</li>';
  }

  /** Vergleich im Popup: du gegen den gewählten Freund */
  _renderVs() {
    const me = stats.data;
    const them = this.selected ? this.theirStats || {} : null;
    const p = auth.signedIn ? auth.profile : null;
    this.$('#vs-me').textContent = p ? p.username : 'You';
    this.$('#vs-me-av').textContent = (p ? p.username : 'Y')[0].toUpperCase();
    const meCol = p ? jacketColor(p.outfit) : null;
    this.$('#vs-me-av').style.setProperty('--av', meCol || 'var(--mood-a)');
    this.$('#vs-them').textContent = this.selected ? this.selected.username : 'Pick a friend';
    this.$('#vs-them-av').textContent = this.selected ? this.selected.username[0].toUpperCase() : '?';
    const thCol = this.selected ? jacketColor(this.selected.outfit) : null;
    this.$('#vs-them-av').style.setProperty('--av', thCol || 'var(--mood-b)');
    // Profilbilder: Kopf im eigenen Skin
    setPortrait(this.$('#vs-me-av'), p ? p.outfit : outfit.ids);
    if (this.selected) setPortrait(this.$('#vs-them-av'), this.selected.outfit || {});
    else clearPortrait(this.$('#vs-them-av'));

    let wa = 0;
    let wb = 0;
    this.$('#vs-rows').innerHTML = ROWS.map(([label, get, fmt]) => {
      const a = get(me) || 0;
      const b = them ? get(them) || 0 : 0;
      const max = Math.max(a, b, 1e-9);
      const lowerIsBetter = label === 'Crashes';
      const aLead = them && (lowerIsBetter ? a < b : a > b);
      const bLead = them && (lowerIsBetter ? b < a : b > a);
      if (aLead) wa++;
      if (bLead) wb++;
      return `<div class="vs-row">
        <dt><span>${label}</span><span>${them ? '' : fmt(a)}</span></dt>
        <dd>
          <span class="vs-bar vs-bar--me${aLead ? ' is-lead' : ''}"><i style="--w:${(a / max) * 100}%"></i><b>${fmt(a)}</b></span>
          <span class="vs-bar vs-bar--them${bLead ? ' is-lead' : ''}"><i style="--w:${them ? (b / max) * 100 : 0}%"></i><b>${them ? fmt(b) : ''}</b></span>
        </dd></div>`;
    }).join('');

    // Spielstand: in wie vielen Kategorien jeder vorne ist
    this.$('#vs-pts-me').textContent = wa;
    this.$('#vs-pts-them').textContent = wb;
    this.$('#vs-pts-me').classList.toggle('is-lead', wa > wb);
    this.$('#vs-pts-them').classList.toggle('is-lead', wb > wa);
    const fav = (s) => {
      const id = favouritePark(s);
      const line = LINES.find((l) => l.id === id);
      return line ? line.name : '—';
    };
    const bt = (s) => (s && s.bestTrick ? `${s.bestTrick.name} · ${num(s.bestTrick.points)}` : '—');
    this.$('#vs-foot').innerHTML = them
      ? `Best trick: <b>${esc(bt(me))}</b> vs <b>${esc(bt(them))}</b><br>Favourite park: <b>${esc(fav(me))}</b> vs <b>${esc(fav(them))}</b>`
      : '';
  }

  /** Aktionen aus dem Menü (data-action beginnt mit fr-) */
  async action(action, el) {
    const id = el && el.dataset.id;
    switch (action) {
      case 'fr-close':
        this._closePop();
        return true;
      case 'fr-signin':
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
        if (this.selected && this.selected.id === id) this._closePop();
        await auth.removeFriend(id);
        this._msg('Removed.', 'ok');
        await this.refresh();
        return true;
      }
      case 'fr-view': {
        const f = this.state.friends.find((x) => x.id === id);
        if (f) await this._openPop(f);
        return true;
      }
      default:
        return false;
    }
  }
}
