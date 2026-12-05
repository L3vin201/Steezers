// ==========================================================================
// goals.js – kleine Aufgaben oben links im HUD (Wunsch des Besitzers)
// Immer die nächsten drei offenen Aufgaben, erledigte bleiben pro Park
// gespeichert (nur im Browser). Geprüft wird an den Meldungen des Trick-Systems.
// ==========================================================================

const STORE = 'steezers.goals.v1';

const GOALS = [
  { id: 'ollie', text: 'Ollie for 0.5 s', test: (f) => f.type === 'trick' && (f.airTime || 0) >= 0.5 },
  { id: 'kickflip', text: 'Land a clean Kickflip', test: (f) => f.type === 'trick' && /Kickflip/.test(f.name) && f.landPts >= 0 },
  { id: 'grind', text: 'Grind or slide for 1.5 s', test: (f) => f.type === 'trick' && (f.slideTime || 0) >= 1.5 },
  { id: 'heelflip', text: 'Land a Heelflip', test: (f) => f.type === 'trick' && /Heelflip/.test(f.name) },
  { id: 'line3', text: 'Bank a 3-trick line', test: (f) => f.type === 'bank' && f.count >= 3 },
  { id: 'tre', text: 'Land a 360 Flip', test: (f) => f.type === 'trick' && /360 Flip/.test(f.name) },
  { id: 'score', text: 'Score 25,000 in one run', test: (f, total) => total >= 25000 },
  { id: 'line5', text: 'Bank a 5-trick line', test: (f) => f.type === 'bank' && f.count >= 5 },
];

function load() {
  try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { return {}; }
}

/** Stand der Aufgaben eines Parks (Home-Karte): erledigt von den nächsten drei, nächste Aufgabe */
export function goalStatus(park) {
  const all = load();
  const done = new Set(Array.isArray(all[park]) ? all[park] : []);
  const open = GOALS.filter((g) => !done.has(g.id));
  // Gruppen zu drei: wie viele der aktuellen Dreiergruppe schon erledigt sind
  const n = done.size % 3;
  return { done: open.length ? n : 3, total: 3, next: open[0] ? open[0].text : 'All done – nice!' };
}

export class Goals {
  constructor(el) {
    this.el = el;
    this.park = null;
    this.done = new Set();
    this._key = '';
  }

  /** Park gewechselt / neuer Run */
  setPark(id) {
    if (id === this.park) return;
    this.park = id;
    const all = load();
    this.done = new Set(Array.isArray(all[id]) ? all[id] : []);
    this.render();
  }

  /** Meldung aus dem Trick-System prüfen; gibt den Text einer neu erledigten Aufgabe zurück */
  check(f, total) {
    if (!this.park) return null;
    let hit = null;
    for (const g of this.open()) {
      if (g.test(f, total)) {
        this.done.add(g.id);
        hit = hit || g;
      }
    }
    if (!hit) return null;
    try {
      const all = load();
      all[this.park] = [...this.done];
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch (e) { /* ohne Speicher: nur für diese Sitzung */ }
    this._justDone = hit.id;
    this.render(hit);
    return hit.text;
  }

  open() { return GOALS.filter((g) => !this.done.has(g.id)).slice(0, 3); }

  render(justDone = null) {
    if (!this.el) return;
    const list = this.open();
    const rows = (justDone ? [justDone, ...list.slice(0, 2)] : list)
      .map((g) => `<li class="${g === justDone ? 'is-done' : ''}"><i></i>${g.text}</li>`);
    const key = rows.join('');
    if (key === this._key) return;
    this._key = key;
    this.el.innerHTML = key;
    if (justDone) {
      clearTimeout(this._t);
      this._t = setTimeout(() => this.render(), 2200);
    }
  }
}
