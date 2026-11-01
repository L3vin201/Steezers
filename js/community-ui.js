// ==========================================================================
// community-ui.js – "Community parks" auf der Parkkarte
//
// Liste der geteilten Parks (Supabase, für alle lesbar) und der eigenen
// Parks aus dem Builder. Ein Klick wählt den Park – er gilt dann auch auf
// der Startseite und wird beim nächsten "Drop in" gefahren.
// ==========================================================================

import { MOODS } from './lines.js';
import { SHAPES, cleanSpec, toLine, loadMyParks, rememberSelected } from './parkbuilder.js';
import { auth } from './auth.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class CommunityPanel {
  constructor(el, menu) {
    this.el = el;
    this.menu = menu;
    this.tab = 'community';
    this.rows = null;
    this.error = '';
    this.specs = new Map();
  }

  open() {
    this.el.hidden = false;
    this.render();
    if (this.tab === 'community') this.load();
  }

  close() { this.el.hidden = true; }

  async load() {
    this.rows = null;
    this.render();
    const r = await auth.communityParks();
    this.error = r.ok ? '' : r.error;
    this.rows = r.parks;
    this.render();
  }

  render() {
    const list = this.el.querySelector('#cp-list');
    for (const b of this.el.querySelectorAll('[data-action="cp-tab"]')) b.classList.toggle('is-on', b.dataset.key === this.tab);
    const items = this.tab === 'mine'
      ? loadMyParks().map((s) => ({ id: s.id, name: s.name, author: 'You', mood: s.mood, shape: s.shape, features: s.features.length, spec: s }))
      : (this.rows || []);
    this.specs.clear();
    for (const it of items) this.specs.set(it.id, it);
    let html = items.map((p) => {
      const m = MOODS[p.mood] || MOODS.golden;
      const on = this.menu.lineId === p.id;
      return `
        <li><button class="menu__item cp-row${on ? ' is-on' : ''}" data-action="cp-pick" data-id="${esc(p.id)}">
          <span class="cp-row__dot" style="--a:${m.ui.a};--b:${m.ui.b}"></span>
          <span><b class="cp-row__name">${esc(p.name)}</b><span class="cp-row__meta mono">by ${esc(p.author || '—')} · ${(SHAPES[p.shape] || SHAPES.classic).label} · ${m.label} · ${p.features} features</span></span>
          <span class="cp-row__go mono">${on ? 'Selected' : 'Pick'}</span>
        </button></li>`;
    }).join('');
    if (this.tab === 'community' && this.rows === null) html = '<li class="cp-empty mono">Loading parks …</li>';
    else if (!items.length) {
      html = this.tab === 'mine'
        ? '<li class="cp-empty mono">No parks yet. Build one in the Park Builder.</li>'
        : `<li class="cp-empty mono">${esc(this.error || 'No community parks yet. Build one and share it!')}</li>`;
    }
    list.innerHTML = html;
  }

  /** Aktionen (data-action beginnt mit cp-) */
  action(action, el) {
    switch (action) {
      case 'cp-open': this.open(); return true;
      case 'cp-close': this.close(); return true;
      case 'cp-tab':
        this.tab = el.dataset.key;
        this.render();
        if (this.tab === 'community') this.load();
        return true;
      case 'cp-build':
        this.close();
        this.menu.open('builder');
        return true;
      case 'cp-pick': {
        const row = this.specs.get(el.dataset.id);
        if (!row) return true;
        const spec = cleanSpec({ ...row.spec, id: row.id, author: row.author === 'You' ? '' : row.author });
        if (!spec) return true;
        toLine(spec);
        rememberSelected(spec);
        this.menu.selectLine(spec.id, true);
        this.render();
        return true;
      }
      default:
        return false;
    }
  }
}
