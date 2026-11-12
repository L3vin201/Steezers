// ==========================================================================
// parks-ui.js – Park-Seite: alle Parks als Karten
//
// Reiter: Parks (offiziell) · Community · My parks, Suche.
// Jede Karte: Vorschau (Draufsicht), Name, Infos, Rangliste-Knopf,
// Select / Ride. Klick auf die Karte öffnet die Detailansicht mit grosser
// Vorschau, Höhenprofil, Features, Bestwert und Top 5.
// Auswahl-Modus (z. B. Party): statt Select/Ride gibt es "Pick".
// ==========================================================================

import { LINES, MOODS, lineById } from './lines.js';
import { cleanSpec, toLine, loadMyParks, rememberSelected } from './parkbuilder.js';
import { drawParkPreview, drawProfile, featureCounts } from './parkpreview.js';
import { loadBest } from './tricks.js';
import { auth } from './auth.js';
import { parkPhoto } from './parkphoto.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!iso || !isFinite(s)) return '';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
// Pokal-Symbol (Rangliste)
const TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.7V7Zm10 0v2.7A2 2 0 0 0 18 8V7h-1Z" fill="currentColor"/></svg>';

export class ParksView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.tab = 'parks';
    this.query = '';
    this.rows = null;       // Community-Zeilen (null = lädt)
    this.error = '';
    this.items = new Map(); // id → Karte
    this.pick = null;       // Auswahl-Modus: { title, onPick(lineId) }
    this.detail = null;     // offene Detailansicht (id)
    this.board = null;      // offene Rangliste (id)
    this._seq = 0;
    const q = screen.querySelector('#pk-query');
    q.addEventListener('input', () => {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => { this.query = q.value.trim(); this.load(); }, 280);
    });
    // Klick neben ein Popup schliesst es
    for (const id of ['#pk-detail', '#pk-board']) {
      const box = screen.querySelector(id);
      box.addEventListener('click', (e) => { if (e.target === box) this.closePopup(); });
    }
    window.addEventListener('resize', () => { if (!this.el.hidden) this._drawPreviews(); });
  }


  $(sel) { return this.el.querySelector(sel); }

  /** Seite öffnen (vom Menü). opts.tab, opts.pick = { title, onPick } */
  setup({ tab, pick = null } = {}) {
    this.pick = pick;
    const cur = lineById(pick && pick.current ? pick.current : this.menu.lineId);
    this.tab = tab || (!cur.custom ? 'parks' : cur.author ? 'community' : 'mine');
    this.query = '';
    this.$('#pk-query').value = '';
    this.closePopup(true);
  }

  refresh() {
    this.$('#pk-title').textContent = this.pick ? this.pick.title : 'Parks';
    this.$('#pk-eyebrow').textContent = this.pick ? 'Party · choose the park' : 'Official · community · yours';
    const note = this.$('#pk-notice');
    if (note) note.hidden = this.tab !== 'parks';
    this.load();
  }

  get popupOpen() { return !!(this.detail || this.board); }

  /** Aktuell gewählter Park (Party-Auswahl: der Party-Park) */
  get currentId() { return this.pick && this.pick.current ? this.pick.current : this.menu.lineId; }

  async load() {
    this._renderTabs();
    if (this.tab !== 'community') { this.render(); return; }
    const seq = ++this._seq;
    this.rows = null;
    this.render();
    const r = await auth.communityParks(60, this.query);
    if (seq !== this._seq) return;
    this.error = r.ok ? '' : r.error;
    this.rows = r.parks || [];
    this.render();
  }

  _renderTabs() {
    for (const b of this.el.querySelectorAll('[data-action="pk-tab"]')) b.classList.toggle('is-on', b.dataset.key === this.tab);
    const nt = this.$('#pk-notice');
    if (nt) nt.hidden = this.tab !== 'parks';
    this.$('#pk-query').placeholder = this.tab === 'parks' ? 'Search park' : 'Search park or rider';
  }

  /** Karten des aktuellen Reiters: { id, def, author, mine, created_at, spec } */
  _list() {
    const q = this.query.toLowerCase();
    if (this.tab === 'parks') {
      return LINES.filter((l) => !q || l.name.toLowerCase().includes(q) || l.style.toLowerCase().includes(q))
        .map((l) => ({ id: l.id, def: l, official: true }));
    }
    const out = [];
    const src = this.tab === 'mine'
      ? loadMyParks().filter((s) => !q || s.name.toLowerCase().includes(q)).map((s) => ({ id: s.id, spec: s, author: '', mine: true }))
      : (this.rows || []).map((r) => ({ id: r.id, spec: r.spec, author: r.author || '', created_at: r.created_at, mine: !!(auth.user && r.owner === auth.user.id) }));
    for (const it of src) {
      const spec = cleanSpec({ ...it.spec, id: it.id, author: it.mine && !it.author ? '' : it.author });
      if (!spec) continue;
      out.push({ ...it, spec, def: toLine(spec) });
    }
    return out;
  }

  render() {
    const grid = this.$('#pk-grid');
    if (this.tab === 'community' && this.rows === null) {
      grid.innerHTML = '<p class="cm-empty mono">Loading parks …</p>';
      return;
    }
    const items = this._list();
    this.items.clear();
    for (const it of items) this.items.set(it.id, it);
    if (!items.length) {
      const msg = this.tab === 'mine'
        ? (this.query ? 'None of your parks match.' : 'No parks of your own yet.')
        : this.tab === 'parks' ? 'No park matches.'
          : this.error || (this.query ? `No park found for “${this.query}”.` : 'No community parks yet.');
      // leer und nicht gesucht: direkt zum Park Builder (sonst nur eine leere Fläche)
      const build = !this.query && !this.error && this.tab !== 'parks' && !this.pick;
      grid.innerHTML = `<div class="cm-empty pk-empty">
        <p class="mono">${esc(msg)}</p>
        ${build ? `<p class="pk-empty__sub">${this.tab === 'mine' ? 'Lay out kickers, rails and boxes on your own run, then ride it or share it.' : 'Build a park and share it, it shows up here for everyone.'}</p>
        <button class="menu__item card card--ride card--small pk-empty__go" data-action="builder"><span class="card__title">Park Builder</span><span class="card__meta mono">Build your own run</span></button>` : ''}
      </div>`;
      return;
    }
    const cur = this.currentId;
    grid.innerHTML = items.map((it, i) => this._cardHtml(it, it.id === cur, i)).join('');
    this._drawPreviews();
  }

  _kind(it) {
    const d = it.def;
    if (it.official) return `Park ${d.num}`;
    if (it.mine && !it.author) return 'Your park';
    return `by ${esc(it.author || '—')}`;
  }

  _cardHtml(it, on, i) {
    const d = it.def;
    const best = loadBest(d.id);
    // Schwierigkeit als Pistenfarbe
    const lv = String(d.level || '').toLowerCase();
    const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
    const m = MOODS[d.mood] || MOODS.day;
    // Polaroid: leicht schief, abwechselnd Klebeband oder Pinnnadel
    const tilt = [-2.6, 2.2, -1.4, 3, -3, 1.6][i % 6];
    const hold = i % 3 === 1 ? '<span class="pol__pin" aria-hidden="true"></span>' : `<span class="pol__tape" style="--tr:${[-4, 5, -2][i % 3]}deg" aria-hidden="true"></span>`;
    const ph = d.photo || this._photoOf(d.id);
    const photo = ph
      ? `<img class="pol__img" src="${esc(ph)}" alt="" loading="lazy" decoding="async">`
      : `<canvas class="pol__img pk-prev" data-id="${esc(it.id)}" aria-hidden="true"></canvas>`;
    const btns = this.pick
      ? (on ? '<span class="pol__cur mono">Current</span>' : `<button class="menu__item pol__btn pol__btn--go" data-action="pk-pick" data-id="${esc(it.id)}">Pick</button>`)
      : `${on ? '<span class="pol__cur mono">Selected</span>' : `<button class="menu__item pol__btn" data-action="pk-select" data-id="${esc(it.id)}">Select</button>`}
         <button class="menu__item pol__btn pol__btn--go" data-action="pk-ride" data-id="${esc(it.id)}">Ride</button>`;
    const by = it.official ? '' : `<span class="pol__by">${it.mine && !it.author ? 'your park' : `by ${esc(it.author || '—')}`}</span>`;
    return `
      <article class="pol${on ? ' is-on' : ''}${it.official ? '' : ' pol--small'}" style="--tilt:${tilt}deg;--i:${Math.min(i, 12)}">
        ${hold}
        <button class="menu__item pol__open" data-action="pk-detail" data-id="${esc(it.id)}" aria-label="Details: ${esc(d.name)}">
          ${photo}
          ${it.official ? `<span class="pol__num mono">Park ${esc(d.num)}</span>` : ''}
        </button>
        <div class="pol__cap">
          <b class="pol__name">${esc(d.name)}</b>
          ${best ? `<span class="pol__best">Best ${num(best)}</span>` : ''}
          ${by}
          <span class="pol__meta mono"><i style="background:${dot}"></i>${esc(d.style)} · ${d.finish} m · ${esc(m.label)}${it.created_at ? ` · ${ago(it.created_at)}` : ''}</span>
        </div>
        <div class="pol__btns">
          <button class="menu__item pol__btn pol__trophy" data-action="pk-board" data-id="${esc(it.id)}" aria-label="Leaderboard" title="Leaderboard">${TROPHY}</button>
          <span class="pol__gap"></span>
          ${btns}
        </div>
      </article>`;
  }

  _photoOf(id) { return parkPhoto(id); }

  _drawPreviews() {
    for (const cv of this.el.querySelectorAll('#pk-grid canvas[data-id]')) {
      const it = this.items.get(cv.dataset.id);
      if (it) drawParkPreview(cv, it.def);
    }
  }

  // ------------------------------------------------------------------------
  // Detailansicht
  // ------------------------------------------------------------------------

  openDetail(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.board = null;
    this.$('#pk-board').hidden = true;
    this.detail = id;
    const d = it.def;
    const m = MOODS[d.mood] || MOODS.day;
    const c = featureCounts(d);
    const best = loadBest(d.id);
    const on = id === this.currentId;
    const box = this.$('#pk-detail');
    box.style.setProperty('--a', m.ui.a);
    box.style.setProperty('--b', m.ui.b);
    const btns = this.pick
      ? (on ? '<span class="pk-note__cur mono">Current park</span>' : `<button class="menu__item pk-go pk-note__ride" data-action="pk-pick" data-id="${esc(id)}">Pick</button>`)
      : `<button class="menu__item pk-go pk-note__ride" data-action="pk-ride" data-id="${esc(id)}">Ride</button>
         ${on ? '<span class="pk-note__cur mono">Selected</span>' : `<button class="menu__item pk-note__btn" data-action="pk-select" data-id="${esc(id)}">Select</button>`}`;
    const lv = String(d.level || '').toLowerCase();
    const dot = lv.startsWith('easy') ? '#22a06b' : lv.startsWith('hard') || lv.startsWith('expert') ? '#16181c' : lv.startsWith('med') ? '#1e7be0' : '#d6342b';
    const photo = d.photo || this._photoOf(d.id);
    const feats = [c.kickers && plural(c.kickers, 'kicker'), (c.rails + c.tubes) && plural(c.rails + c.tubes, 'rail'), c.boxes && plural(c.boxes, 'box').replace('boxs', 'boxes'), c.pipes && 'superpipe'].filter(Boolean).join(' · ');
    box.querySelector('.pk-pop__body').innerHTML = `
      <button class="menu__item pk-note__close" data-action="pk-close" aria-label="Close">✕</button>
      <figure class="pol pk-big">
        <span class="pol__tape" style="--tr:-3deg" aria-hidden="true"></span>
        ${photo ? `<img class="pol__img" src="${esc(photo)}" alt="">` : '<canvas class="pol__img" id="pk-detail-map" aria-hidden="true"></canvas>'}
        <figcaption class="pol__cap">
          <b class="pol__name">${esc(d.name)}</b>
          ${best ? `<span class="pol__best">Best ${num(best)}</span>` : ''}
          ${it.official ? '' : `<span class="pol__by">${it.mine && !it.author ? 'your park' : `by ${esc(it.author || '—')}`}</span>`}
        </figcaption>
      </figure>
      <section class="pk-note">
        <span class="pk-note__pin" aria-hidden="true"></span>
        <span class="pk-note__kind mono">${this._kind(it)} · ${esc(m.label)}</span>
        ${d.desc ? `<p class="pk-note__desc">${esc(d.desc)}</p>` : ''}
        <ul class="pk-note__facts mono">
          <li><span>Level</span><b><i style="background:${dot}"></i>${esc(d.level || '—')}</b></li>
          <li><span>Style</span><b>${esc(d.style)}</b></li>
          <li><span>Length</span><b>${d.finish} m</b></li>
          ${feats ? `<li><span>Features</span><b>${feats}</b></li>` : ''}
        </ul>
        <div class="pk-note__top">
          <span class="pk-note__label">Top riders</span>
          <button class="menu__item pk-note__btn pk-note__all" data-action="pk-board" data-id="${esc(id)}">All</button>
        </div>
        <ol class="pk-rank mono" id="pk-detail-top"><li class="pk-rank__empty">Loading …</li></ol>
        <div class="pk-note__btns">${btns}</div>
      </section>`;
    box.hidden = false;
    if (!photo) requestAnimationFrame(() => { const cv = this.$('#pk-detail-map'); if (cv) drawParkPreview(cv, d); });
    this._loadTop(d.id, this.$('#pk-detail-top'), 5);
    const first = box.querySelector('.pk-go, [data-action="pk-close"]');
    if (first) first.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------------
  // Rangliste
  // ------------------------------------------------------------------------

  openBoard(id) {
    const it = this.items.get(id);
    const d = it ? it.def : lineById(id);
    this.board = id;
    const m = MOODS[d.mood] || MOODS.day;
    const box = this.$('#pk-board');
    box.style.setProperty('--a', m.ui.a);
    box.style.setProperty('--b', m.ui.b);
    box.querySelector('.pk-pop__body').innerHTML = `
      <header class="pk-pop__head">
        <div>
          <span class="pk-pop__kicker mono"><i>Leaderboard</i>Best run per rider</span>
          <h3 class="pk-pop__title">${esc(d.name)}</h3>
        </div>
        <button class="menu__item chip chip--small" data-action="pk-close">Close</button>
      </header>
      <ol class="pk-rank pk-rank--big mono" id="pk-board-list"><li class="pk-rank__empty">Loading …</li></ol>
      <p class="pk-pop__you mono" id="pk-board-you"></p>`;
    box.hidden = false;
    this._loadTop(d.id, this.$('#pk-board-list'), 50, this.$('#pk-board-you'));
    const close = box.querySelector('[data-action="pk-close"]');
    if (close) close.focus({ preventScroll: true });
  }

  async _loadTop(parkId, ol, limit, youEl = null) {
    const me = auth.signedIn ? auth.user.id : null;
    const mine = loadBest(parkId);
    const r = await auth.parkLeaderboard(parkId, limit);
    if (!ol.isConnected) return;
    if (!r.ok) {
      ol.innerHTML = `<li class="pk-rank__empty">${esc(r.error || 'Could not load the leaderboard.')}</li>`;
      return;
    }
    const rows = r.rows;
    if (!rows.length) {
      ol.innerHTML = `<li class="pk-rank__empty">No runs yet. ${mine ? 'Sign in to put your best run on the board.' : 'Be the first to finish this park!'}</li>`;
    } else {
      ol.innerHTML = rows.map((row, i) => `
        <li class="${row.id === me ? 'is-me' : ''}${i < 3 ? ` is-top is-top${i + 1}` : ''}">
          <span class="pk-rank__pos">${i + 1}</span>
          <span class="pk-rank__name"><span class="fr-avatar pk-rank__av" data-outfit="${esc(JSON.stringify(row.outfit || {}))}">${esc((row.username || '?')[0])}</span>${esc(row.username)}</span>
          <b>${num(row.score)}</b>
        </li>`).join('');
    }
    if (youEl) {
      const pos = me ? rows.findIndex((row) => row.id === me) : -1;
      youEl.textContent = !auth.signedIn
        ? (mine ? `Your best here: ${num(mine)} · sign in to join the leaderboard` : 'Sign in to join the leaderboard')
        : pos >= 0 ? `You are #${pos + 1} with ${num(rows[pos].score)}`
          : mine ? `Your best: ${num(mine)} · not in the top ${limit} yet` : 'Finish a run here to get on the board';
    }
  }

  closePopup(silent = false) {
    const had = this.popupOpen;
    // Rangliste über der Detailansicht: zurück zur Detailansicht
    if (this.board && this.detail && !silent) {
      this.board = null;
      this.$('#pk-board').hidden = true;
      const back = this.$('#pk-detail [data-action="pk-board"]');
      if (back) back.focus({ preventScroll: true });
      return;
    }
    this.detail = null;
    this.board = null;
    this.$('#pk-detail').hidden = true;
    this.$('#pk-board').hidden = true;
    if (had && !silent) {
      const first = this.$('#pk-grid .pol.is-on .pol__open') || this.$('#pk-grid .pol__open');
      if (first) first.focus({ preventScroll: true });
    }
  }

  // ------------------------------------------------------------------------
  // Aktionen (data-action beginnt mit pk-)
  // ------------------------------------------------------------------------

  /** Park registrieren und als Line-ID zurückgeben */
  _use(id) {
    const it = this.items.get(id);
    if (!it) return null;
    if (!it.official) rememberSelected(it.spec);
    return it.def.id;
  }

  action(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'pk-tab':
        if (this.tab === el.dataset.key) return;
        this.tab = el.dataset.key;
        this.load();
        break;
      case 'pk-detail':
        this.openDetail(id);
        break;
      case 'pk-board':
        this.openBoard(id);
        break;
      case 'pk-close':
        this.closePopup();
        break;
      case 'pk-select': {
        const lid = this._use(id);
        if (!lid) return;
        this.menu.selectLine(lid, true);
        this.render();
        if (this.detail) this.openDetail(id);
        break;
      }
      case 'pk-ride': {
        const lid = this._use(id);
        if (!lid) return;
        this.closePopup(true);
        this.menu.selectLine(lid, true);
        this.menu.startGame();
        break;
      }
      case 'pk-pick': {
        const lid = this._use(id);
        if (!lid || !this.pick) return;
        const done = this.pick.onPick;
        this.closePopup(true);
        this.pick = null;
        this.menu.back();
        if (done) done(lid);
        break;
      }
      default:
        break;
    }
  }
}
