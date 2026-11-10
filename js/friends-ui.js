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

/** "Online" oder "Last seen 5 min ago" (live aus auth) */
function presence(p) {
  if (auth.isOnline(p.id)) return '<span class="fr-status is-on">Online</span> · ';
  const t = auth.lastSeen(p);
  if (!t) return '<span class="fr-status">Offline</span> · ';
  const s = Math.max(0, (Date.now() - t) / 1000);
  const ago = s < 60 ? 'just now'
    : s < 3600 ? `${Math.floor(s / 60)} min ago`
      : s < 86400 ? `${Math.floor(s / 3600)} h ago`
        : `${Math.floor(s / 86400)} d ago`;
  return `<span class="fr-status">Last seen ${ago}</span> · `;
}

export class FriendsView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.tab = 'friends';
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
    setInterval(() => { if (!this.el.hidden && this.tab === 'friends') this._renderList(); }, 30000);
    stats.subscribe(() => { if (!this.el.hidden) this._renderVs(); });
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
    this.$('#fr-eyebrow').textContent = inn ? `${auth.profile.username}'s crew` : 'Your crew';
    this.$('#fr-gate-text').textContent = auth.configured
      ? 'Sign in to add friends, see their stats and ride together.'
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
    this._renderTabs();
    this._renderList();
    this._renderVs();
  }

  _renderTabs() {
    const nf = this.state.friends.length;
    const nr = this.state.incoming.length;
    const cf = this.$('#fr-n-friends');
    const cr = this.$('#fr-n-requests');
    cf.textContent = nf;
    cr.textContent = nr;
    cf.classList.toggle('is-zero', nf === 0);
    cr.classList.toggle('is-zero', nr === 0);
    for (const b of this.el.querySelectorAll('[data-action="fr-tab"]')) b.classList.toggle('is-on', b.dataset.tab === this.tab);
  }

  _renderList() {
    const list = this.$('#fr-list');
    const rowHtml = (p, buttons, meta) => `
      <li class="fr-row${this.selected && this.selected.id === p.id ? ' is-active' : ''}">
        ${avatar(p)}
        <span><span class="fr-row__name">${esc(p.username)}</span><span class="fr-row__meta mono">${meta}</span></span>
        <span class="fr-row__btns">${buttons}</span>
      </li>`;
    const btn = (action, id, label, ok = false) => `<button class="menu__item chip chip--small${ok ? ' chip--ok' : ''}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
    const no = (p) => `#${String(p.rider_no).padStart(3, '0')} · Level ${1 + Math.floor((p.xp || 0) / 1000)}`;
    let html = '';
    if (this.tab === 'friends') {
      // Online zuerst, dann wer zuletzt da war
      const order = (p) => (auth.isOnline(p.id) ? 1e15 : 0) + (auth.lastSeen(p) || 0);
      html = [...this.state.friends].sort((a, b) => order(b) - order(a)).map((p) => {
        const best = Math.max(0, ...Object.values(p.bests || {}));
        return rowHtml(p, btn('fr-view', p.id, 'Stats', true) + btn('fr-remove', p.id, '✕'), `${presence(p)}${no(p)} · Best ${num(best)}`);
      }).join('');
      if (!html) html = '<li class="fr__empty">No friends yet. Search for a rider name above and send a request.</li>';
    } else {
      html = this.state.incoming.map((p) => rowHtml(p, btn('fr-accept', p.id, 'Accept', true) + btn('fr-remove', p.id, 'Decline'), `${no(p)} · wants to ride with you`)).join('');
      html += this.state.outgoing.map((p) => rowHtml(p, btn('fr-remove', p.id, 'Cancel'), `${no(p)} · request sent`)).join('');
      if (!html) html = '<li class="fr__empty">No open requests.</li>';
    }
    list.innerHTML = html;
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
          : k ? `<span class="mono fr-row__meta">${k}</span>`
            : `<button class="menu__item chip chip--small chip--ok" data-action="fr-add" data-id="${esc(p.id)}">+ Add</button>`;
        return `<li class="fr-row">${avatar(p)}<span><span class="fr-row__name">${esc(p.username)}</span><span class="fr-row__meta mono">#${String(p.rider_no).padStart(3, '0')}</span></span><span class="fr-row__btns">${action}</span></li>`;
      }).join('')
      : '<li class="fr__empty">No rider with that name.</li>';
  }

  /** Vergleich rechts: du gegen den gewählten Freund (oder nur du) */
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

    this.$('#vs-rows').innerHTML = ROWS.map(([label, get, fmt]) => {
      const a = get(me) || 0;
      const b = them ? get(them) || 0 : 0;
      const max = Math.max(a, b, 1e-9);
      const lowerIsBetter = label === 'Crashes';
      const aLead = them && (lowerIsBetter ? a < b : a > b);
      const bLead = them && (lowerIsBetter ? b < a : b > a);
      return `<div class="vs-row">
        <dt><span>${label}</span><span>${them ? '' : fmt(a)}</span></dt>
        <dd>
          <span class="vs-bar vs-bar--me${aLead ? ' is-lead' : ''}"><i style="--w:${(a / max) * 100}%"></i><b>${fmt(a)}</b></span>
          <span class="vs-bar vs-bar--them${bLead ? ' is-lead' : ''}"><i style="--w:${them ? (b / max) * 100 : 0}%"></i><b>${them ? fmt(b) : ''}</b></span>
        </dd></div>`;
    }).join('');

    const fav = (s) => {
      const id = favouritePark(s);
      const line = LINES.find((l) => l.id === id);
      return line ? line.name : '—';
    };
    const bt = (s) => (s && s.bestTrick ? `${s.bestTrick.name} · ${num(s.bestTrick.points)}` : '—');
    this.$('#vs-foot').innerHTML = them
      ? `Best trick: <b>${esc(bt(me))}</b> vs <b>${esc(bt(them))}</b><br>Favourite park: <b>${esc(fav(me))}</b> vs <b>${esc(fav(them))}</b>`
      : `Best trick: <b>${esc(bt(me))}</b> · Favourite park: <b>${esc(fav(me))}</b><br>Tap “Stats” next to a friend to compare.`;
  }

  /** Aktionen aus dem Menü (data-action beginnt mit fr-) */
  async action(action, el) {
    const id = el && el.dataset.id;
    switch (action) {
      case 'fr-tab':
        this.tab = el.dataset.tab;
        this._renderTabs();
        this._renderList();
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
        this.tab = 'friends';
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
        await this.refresh();
        return true;
      }
      case 'fr-view': {
        this.selected = this.state.friends.find((f) => f.id === id) || null;
        this.theirStats = this.selected ? await auth.friendStats(id) : null;
        this._renderList();
        this._renderVs();
        return true;
      }
      default:
        return false;
    }
  }
}
