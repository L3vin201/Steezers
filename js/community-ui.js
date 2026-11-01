// ==========================================================================
// community-ui.js – Community-Seite: Parks anderer Fahrer ansehen und fahren
//
// Suche (Name oder Ersteller), Karten mit Vorschau der Piste. "Select"
// wählt den Park für die Startseite, "Ride" fährt sofort los.
// Reiter "My parks": eigene Parks aus dem Park Builder.
// ==========================================================================

import { MOODS } from './lines.js';
import { SHAPES, cleanSpec, toLine, loadMyParks, rememberSelected, drawPreview } from './parkbuilder.js';
import { auth } from './auth.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!iso || !isFinite(s)) return '';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

export class CommunityView {
  constructor(screen, menu) {
    this.el = screen;
    this.menu = menu;
    this.tab = 'community';
    this.rows = null;
    this.error = '';
    this.query = '';
    this.items = new Map();
    this._timer = 0;
    this._seq = 0;
    const q = screen.querySelector('#cm-query');
    q.addEventListener('input', () => {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => { this.query = q.value.trim(); this.load(); }, 300);
    });
  }

  $(sel) { return this.el.querySelector(sel); }

  refresh() {
    this.load();
  }

  async load() {
    this._renderTabs();
    if (this.tab === 'mine') { this.render(); return; }
    const seq = ++this._seq;
    this.rows = null;
    this.render();
    const r = await auth.communityParks(60, this.query);
    if (seq !== this._seq) return;
    this.error = r.ok ? '' : r.error;
    this.rows = r.parks;
    this.render();
  }

  _renderTabs() {
    for (const b of this.el.querySelectorAll('[data-action="cm-tab"]')) b.classList.toggle('is-on', b.dataset.key === this.tab);
  }

  _list() {
    if (this.tab === 'mine') {
      const q = this.query.toLowerCase();
      return loadMyParks()
        .filter((s) => !q || s.name.toLowerCase().includes(q))
        .map((s) => ({ id: s.id, name: s.name, author: '', mood: s.mood, shape: s.shape, features: s.features.length, spec: s, mine: true }));
    }
    return (this.rows || []).map((r) => ({ ...r, mine: !!(auth.user && r.owner === auth.user.id) }));
  }

  render() {
    const grid = this.$('#cm-grid');
    const items = this._list();
    this.items.clear();
    for (const it of items) this.items.set(it.id, it);
    if (this.tab === 'community' && this.rows === null) {
      grid.innerHTML = '<p class="cm-empty mono">Loading parks …</p>';
      return;
    }
    if (!items.length) {
      grid.innerHTML = `<p class="cm-empty mono">${esc(this.tab === 'mine'
        ? (this.query ? 'None of your parks match.' : 'You have not built a park yet. Open the Park Builder in the main menu.')
        : this.error || (this.query ? `No park found for “${this.query}”.` : 'No community parks yet. Build one and share it!'))}</p>`;
      return;
    }
    grid.innerHTML = items.map((p) => {
      const m = MOODS[p.mood] || MOODS.golden;
      const on = this.menu.lineId === p.id;
      return `
        <article class="cm-card${on ? ' is-on' : ''}" style="--a:${m.ui.a};--b:${m.ui.b}">
          <canvas class="cm-card__prev" data-id="${esc(p.id)}" aria-hidden="true"></canvas>
          <div class="cm-card__info">
            <b class="cm-card__name">${esc(p.name)}</b>
            <span class="cm-card__meta mono">${p.mine && !p.author ? 'Your park' : `by ${esc(p.author || '—')}`}${p.created_at ? ` · ${ago(p.created_at)}` : ''}</span>
            <span class="cm-card__tags mono"><i>${m.label}</i><i>${(SHAPES[p.shape] || SHAPES.classic).label}</i><i>${p.features} features</i></span>
          </div>
          <div class="cm-card__btns">
            <button class="menu__item chip chip--small" data-action="cm-select" data-id="${esc(p.id)}">${on ? 'Selected' : 'Select'}</button>
            <button class="menu__item chip chip--small chip--ok" data-action="cm-ride" data-id="${esc(p.id)}">Ride</button>
          </div>
        </article>`;
    }).join('');
    // Vorschauen zeichnen
    for (const cv of grid.querySelectorAll('canvas[data-id]')) {
      const it = this.items.get(cv.dataset.id);
      const spec = cleanSpec({ ...it.spec, id: it.id });
      if (spec) drawPreview(cv, spec, MOODS[spec.mood]);
    }
  }

  _pick(id) {
    const it = this.items.get(id);
    if (!it) return null;
    const spec = cleanSpec({ ...it.spec, id: it.id, author: it.mine ? '' : it.author });
    if (!spec) return null;
    toLine(spec);
    rememberSelected(spec);
    this.menu.selectLine(spec.id, true);
    return spec;
  }

  /** Aktionen (data-action beginnt mit cm-) */
  action(action, el) {
    switch (action) {
      case 'cm-tab':
        this.tab = el.dataset.key;
        this.load();
        return true;
      case 'cm-select':
        if (this._pick(el.dataset.id)) this.render();
        return true;
      case 'cm-ride':
        if (this._pick(el.dataset.id)) this.menu.startGame();
        return true;
      default:
        return false;
    }
  }
}
