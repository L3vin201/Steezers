// ==========================================================================
// goals.js – Park-Aufgaben (Home-Karte «Challenges», Ski-Aufgaben)
// Immer die nächsten drei offenen Aufgaben, erledigte bleiben pro Park
// gespeichert (nur im Browser). Geprüft wird an den Meldungen des Trick-Systems.
// ==========================================================================

const STORE = 'steezers.goals.v1';

const GOALS = [
  { id: 'air1', text: 'Get 1 s of airtime', test: (f) => f.type === 'trick' && (f.airTime || 0) >= 1 },
  { id: 'grab', text: 'Land a clean grab', test: (f) => f.type === 'trick' && f.landPts >= 0 && /Mute|Japan|Truck|Blunt|Iron|Indy|Melon|Method|Tail|Stalefish/.test(f.name) },
  { id: 'rail', text: 'Slide a rail or box for 1.5 s', test: (f) => f.type === 'trick' && (f.slideTime || 0) >= 1.5 },
  { id: 'spin360', text: 'Land a 360', test: (f) => f.type === 'trick' && f.landPts >= 0 && /\b(360|540|720|900|1080)\b/.test(f.name) },
  { id: 'flip', text: 'Land a flip or cork', test: (f) => f.type === 'trick' && f.landPts >= 0 && /flip|Cork|Rodeo|Misty/i.test(f.name) },
  { id: 'finish', text: 'Finish a run', test: (f) => f.type === 'finish' },
  { id: 'spin720', text: 'Land a 720', test: (f) => f.type === 'trick' && f.landPts >= 0 && /\b(720|900|1080)\b/.test(f.name) },
  { id: 'air2', text: 'Get 2 s of airtime', test: (f) => f.type === 'trick' && (f.airTime || 0) >= 2 },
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
