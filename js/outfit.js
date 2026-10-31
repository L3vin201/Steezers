// ==========================================================================
// outfit.js – Ausrüstung des Fahrers (Locker)
// Optionen je Kategorie, aktuelles Outfit in localStorage, Benachrichtigung
// an Avatar und Spiel-Fahrer bei Änderungen.
// Kleidung nutzt die Palette plus ein paar gedeckte Outdoor-Farben.
// ==========================================================================

const STORAGE_KEY = 'steezers.outfit.v1';

// Stofffarben
export const CLOTH = {
  signal: 0xff4f1f,
  ice: 0x9cc7d9,
  pine: 0x1f3b2e,
  ink: 0x1a1a1a,
  snow: 0xeeebe4,
  mustard: 0xd9a42b,
  burgundy: 0x6e1f2a,
  navy: 0x1d2a44,
  stone: 0x8c877c,
};

/** Kategorien in Locker-Reihenfolge. Jede Option hat id, Name und Farben. */
export const OUTFIT_OPTIONS = {
  skin: {
    label: 'Skin',
    options: [
      { id: 'light', name: 'Light', color: 0xf0c8a6 },
      { id: 'fair', name: 'Fair', color: 0xdcaa84 },
      { id: 'tan', name: 'Tan', color: 0xc08560 },
      { id: 'brown', name: 'Brown', color: 0x8a5a3c },
      { id: 'deep', name: 'Deep', color: 0x5b3a27 },
    ],
  },
  jacket: {
    label: 'Jacket',
    options: [
      { id: 'signal', name: 'Signal / Ink', color: CLOTH.signal, accent: CLOTH.ink },
      { id: 'ice', name: 'Glacier / Pine', color: CLOTH.ice, accent: CLOTH.pine },
      { id: 'pine', name: 'Pine / Signal', color: CLOTH.pine, accent: CLOTH.signal },
      { id: 'ink', name: 'Black / Signal', color: CLOTH.ink, accent: CLOTH.signal },
      { id: 'snow', name: 'White / Ink', color: CLOTH.snow, accent: CLOTH.ink },
      { id: 'mustard', name: 'Mustard / Navy', color: CLOTH.mustard, accent: CLOTH.navy },
      { id: 'burgundy', name: 'Burgundy / Snow', color: CLOTH.burgundy, accent: CLOTH.snow },
      { id: 'navy', name: 'Navy / Glacier', color: CLOTH.navy, accent: CLOTH.ice },
    ],
  },
  pants: {
    label: 'Pants',
    options: [
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'ink', name: 'Black', color: CLOTH.ink },
      { id: 'stone', name: 'Stone', color: CLOTH.stone },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'navy', name: 'Navy', color: CLOTH.navy },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
      { id: 'burgundy', name: 'Burgundy', color: CLOTH.burgundy },
    ],
  },
  headwear: {
    label: 'Headwear',
    options: [
      { id: 'helmet-snow', name: 'Helmet White', type: 'helmet', color: CLOTH.snow },
      { id: 'helmet-ink', name: 'Helmet Black', type: 'helmet', color: CLOTH.ink },
      { id: 'helmet-signal', name: 'Helmet Signal', type: 'helmet', color: CLOTH.signal },
      { id: 'beanie-signal', name: 'Beanie Signal', type: 'beanie', color: CLOTH.signal },
      { id: 'beanie-ink', name: 'Beanie Black', type: 'beanie', color: CLOTH.ink },
      { id: 'beanie-pine', name: 'Beanie Pine', type: 'beanie', color: CLOTH.pine },
      { id: 'beanie-mustard', name: 'Beanie Mustard', type: 'beanie', color: CLOTH.mustard },
    ],
  },
  goggles: {
    label: 'Goggles',
    options: [
      { id: 'ice', name: 'Glacier Mirror', color: 0x6fb3d6, frame: CLOTH.ink },
      { id: 'signal', name: 'Fire Mirror', color: 0xff6a2a, frame: CLOTH.ink },
      { id: 'gold', name: 'Gold Mirror', color: 0xd9a42b, frame: CLOTH.snow },
      { id: 'smoke', name: 'Smoke', color: 0x2a2a2e, frame: CLOTH.snow },
    ],
  },
  gaiter: {
    label: 'Neck gaiter',
    options: [
      { id: 'none', name: 'None', color: null },
      { id: 'ink', name: 'Black', color: CLOTH.ink },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'ice', name: 'Glacier', color: CLOTH.ice },
    ],
  },
  gloves: {
    label: 'Gloves',
    options: [
      { id: 'ink', name: 'Black', color: CLOTH.ink },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
    ],
  },
  skis: {
    label: 'Skis',
    options: [
      { id: 'original', name: 'Steezers Original', color: 0xffffff },
      { id: 'ice', name: 'Glacier', color: CLOTH.ice },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'ink', name: 'Black', color: 0x2b2b2b },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
    ],
  },
};

export const OUTFIT_KEYS = Object.keys(OUTFIT_OPTIONS);

const DEFAULT = {
  skin: 'fair',
  jacket: 'signal',
  pants: 'pine',
  headwear: 'helmet-snow',
  goggles: 'ice',
  gaiter: 'none',
  gloves: 'ink',
  skis: 'original',
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const out = { ...DEFAULT };
    for (const k of OUTFIT_KEYS) {
      if (raw[k] && OUTFIT_OPTIONS[k].options.some((o) => o.id === raw[k])) out[k] = raw[k];
    }
    return out;
  } catch (err) {
    return { ...DEFAULT };
  }
}

class OutfitStore {
  constructor() {
    this.ids = load();
    this.listeners = new Set();
  }

  /** Aufgelöstes Outfit: je Kategorie das Options-Objekt */
  get() {
    const out = {};
    for (const k of OUTFIT_KEYS) out[k] = OUTFIT_OPTIONS[k].options.find((o) => o.id === this.ids[k]);
    return out;
  }

  index(key) {
    return OUTFIT_OPTIONS[key].options.findIndex((o) => o.id === this.ids[key]);
  }

  set(key, id) {
    if (this.ids[key] === id) return;
    this.ids[key] = id;
    this._save();
  }

  /** Option um dir Schritte weiter (rundherum) */
  cycle(key, dir) {
    const opts = OUTFIT_OPTIONS[key].options;
    const i = (this.index(key) + dir + opts.length) % opts.length;
    this.set(key, opts[i].id);
  }

  /** Ganzes Outfit setzen (z. B. aus dem Account); unbekannte Werte bleiben */
  replace(ids) {
    let changed = false;
    for (const k of OUTFIT_KEYS) {
      if (ids && ids[k] && ids[k] !== this.ids[k] && OUTFIT_OPTIONS[k].options.some((o) => o.id === ids[k])) {
        this.ids[k] = ids[k];
        changed = true;
      }
    }
    if (changed) this._save();
  }

  randomize() {
    for (const k of OUTFIT_KEYS) {
      const opts = OUTFIT_OPTIONS[k].options;
      this.ids[k] = opts[Math.floor(Math.random() * opts.length)].id;
    }
    this._save();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.ids));
    } catch (err) {
      // Speicher nicht verfügbar – Outfit gilt nur für diese Sitzung
    }
    const o = this.get();
    for (const fn of this.listeners) fn(o);
  }
}

export const outfit = new OutfitStore();
