// ==========================================================================
// outfit.js – Ausrüstung des Fahrers (Locker)
// Optionen je Kategorie, aktuelles Outfit in localStorage, Benachrichtigung
// an Avatar und Spiel-Fahrer bei Änderungen.
// Kleidung nutzt die Palette plus ein paar gedeckte Outdoor-Farben.
// ==========================================================================

import { SKATE } from './snowboard.js';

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
  bone: 0xe8e4dc,      // gebrochenes Weiss
  charcoal: 0x2f3237,
  sand: 0xc9b99c,
  sage: 0x8d9b84,
  lilac: 0xa99cc8,
  glacier: 0x7fa7bf,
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
      { id: 'bone', name: 'Bone / Black', color: CLOTH.bone, accent: CLOTH.ink },
      { id: 'charcoal', name: 'Charcoal / Glacier', color: CLOTH.charcoal, accent: CLOTH.glacier },
      { id: 'sage', name: 'Sage / Bone', color: CLOTH.sage, accent: CLOTH.bone },
      { id: 'lilac', name: 'Lilac / Charcoal', color: CLOTH.lilac, accent: CLOTH.charcoal },
      { id: 'sand', name: 'Sand / Black', color: CLOTH.sand, accent: CLOTH.ink },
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
      { id: 'charcoal', name: 'Charcoal', color: CLOTH.charcoal },
      { id: 'sand', name: 'Sand', color: CLOTH.sand },
      { id: 'bone', name: 'Bone', color: CLOTH.bone },
      { id: 'glacier', name: 'Glacier', color: CLOTH.glacier },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'ink', name: 'Black', color: CLOTH.ink },
      { id: 'stone', name: 'Stone', color: CLOTH.stone },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'navy', name: 'Navy', color: CLOTH.navy },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
      { id: 'burgundy', name: 'Burgundy', color: CLOTH.burgundy },
    ],
  },
  // Muster: kind = Nummer im Shader (player.js, applyPattern)
  // Im Locker nur noch das Start-Muster (Chevron) bzw. einfarbige Hose (Wunsch des Besitzers);
  // alle anderen Muster gibt es nur noch als exklusive Shop-Teile. Alte Outfits mit
  // entfernten Mustern fallen auf den Standard zurück.
  jacketPrint: {
    label: 'Jacket style',
    options: [
      { id: 'chevron', name: 'Chevron', kind: 14, type: 'pat-chevron', color: 0xd9d4ca },
      { id: 'miuch', name: 'Miuch Jacket', kind: 7, type: 'pat-cow', color: 0xf2efe8, exclusive: true },
      { id: 'l3vin', name: 'L3vin201 Jacket', kind: 8, type: 'pat-l3vin', color: 0xf2f1ec, exclusive: true },
      { id: 'sahur', name: 'Tung Tung Sahur Jacket', kind: 9, type: 'pat-wood', color: 0x9a4a1d, exclusive: true },
      { id: 'parkrat', name: 'Park Rat Hoodie', kind: 11, type: 'pat-parkrat', color: 0x2b2b2e, exclusive: true },
      { id: 'nightglow', name: 'Night Glow Jacket', kind: 12, type: 'pat-nightglow', color: 0x101524, exclusive: true },
    ],
  },
  pantsPrint: {
    label: 'Pants style',
    options: [
      { id: 'solid', name: 'Solid', kind: 0, type: 'pat-solid', color: 0xd9d4ca },
      { id: 'miuch', name: 'Miuch Pants', kind: 7, type: 'pat-cow', color: 0xf2efe8, exclusive: true },
      { id: 'l3vin', name: 'L3vin201 Baggy Pants', kind: 8, type: 'pat-l3vin', color: 0xf2f1ec, exclusive: true },
      { id: 'sahur', name: 'Tung Tung Sahur Pants', kind: 9, type: 'pat-wood', color: 0x9a4a1d, exclusive: true },
      { id: 'parkrat', name: 'Park Rat Pants', kind: 11, type: 'pat-parkrat', color: 0x111214, exclusive: true },
      { id: 'nightglow', name: 'Night Glow Pants', kind: 12, type: 'pat-nightglow', color: 0x101524, exclusive: true },
      { id: 'kitty', name: 'Kitty Lounge Pants', kind: 13, type: 'pat-kitty', color: 0xef2a86, exclusive: true },
    ],
  },
  // Schnitt (Locker: Schalter oben bei Jacke/Hose): normal oder baggy –
  // jeder Stil geht mit beiden Schnitten; exklusive Sets haben ihren eigenen
  jacketCut: {
    label: 'Jacket cut',
    options: [
      { id: 'normal', name: 'Normal' },
      { id: 'baggy', name: 'Baggy', fit: 1 },
    ],
  },
  pantsCut: {
    label: 'Pants cut',
    options: [
      { id: 'normal', name: 'Normal' },
      { id: 'baggy', name: 'Baggy', fit: 1 },
    ],
  },
  headwear: {
    label: 'Helmet',
    options: [
      { id: 'helmet-ink', name: 'Helmet Black', type: 'helmet', color: CLOTH.ink },
      { id: 'helmet-snow', name: 'Helmet White', type: 'helmet', color: CLOTH.snow },
      { id: 'helmet-charcoal', name: 'Helmet Charcoal', type: 'helmet', color: CLOTH.charcoal },
      { id: 'helmet-sand', name: 'Helmet Sand', type: 'helmet', color: CLOTH.sand },
      { id: 'helmet-sage', name: 'Helmet Sage', type: 'helmet', color: CLOTH.sage },
      { id: 'helmet-glacier', name: 'Helmet Glacier', type: 'helmet', color: CLOTH.glacier },
      { id: 'helmet-signal', name: 'Helmet Signal', type: 'helmet', color: CLOTH.signal },
      { id: 'miuch', name: 'Miuch Head', type: 'cowhead', color: 0xf2efe8, exclusive: true },
      { id: 'pro', name: 'Pro Team Helmet', type: 'helmet', color: 0x1c2b55, design: 1, exclusive: true },
      { id: 'sahur', name: 'Tung Tung Sahur Head', type: 'sahurhead', color: 0x9a4a1d, exclusive: true },
      { id: 'parkrat', name: 'Park Rat Beanie Helmet', type: 'helmet', color: 0xb8892a, design: 2, exclusive: true },
    ],
  },
  goggles: {
    label: 'Goggles',
    options: [
      { id: 'ice', name: 'Glacier Mirror', color: 0x6fb3d6, frame: CLOTH.ink },
      { id: 'signal', name: 'Fire Mirror', color: 0xff6a2a, frame: CLOTH.ink },
      { id: 'blue', name: 'Blue Mirror', color: 0x2f86e0, frame: CLOTH.snow },
      { id: 'gold', name: 'Gold Mirror', color: 0xd9a42b, frame: CLOTH.snow },
      { id: 'smoke', name: 'Smoke', color: 0x2a2a2e, frame: CLOTH.snow },
    ],
  },
  // Halstuch (über Mund und Nase bis unter die Brille, im Modell aufgemalt) – oder ausgezogen
  gaiter: {
    label: 'Gaiter',
    options: [
      { id: 'ink', name: 'Black', color: CLOTH.ink },
      { id: 'charcoal', name: 'Charcoal', color: CLOTH.charcoal },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'stone', name: 'Stone', color: CLOTH.stone },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
      { id: 'glacier', name: 'Glacier', color: CLOTH.glacier },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'burgundy', name: 'Burgundy', color: CLOTH.burgundy },
      { id: 'lilac', name: 'Lilac', color: CLOTH.lilac },
      { id: 'none', name: 'None', color: 0xdcaa84, none: true },   // ausgezogen: Gesicht sichtbar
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
  boots: {
    label: 'Boots',
    options: [
      { id: 'white', name: 'White', color: 0xeeebe4 },
      { id: 'black', name: 'Black', color: 0x1c1d20 },
      { id: 'charcoal', name: 'Charcoal', color: CLOTH.charcoal },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'glacier', name: 'Glacier', color: CLOTH.glacier },
      { id: 'sand', name: 'Sand', color: CLOTH.sand },
      { id: 'lilac', name: 'Lilac', color: CLOTH.lilac },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
    ],
  },
  skis: {
    label: 'Skis',
    options: [
      { id: 'black', name: 'Black', color: 0x1c1d20 },
      { id: 'bone', name: 'Bone', color: CLOTH.bone },
      { id: 'charcoal', name: 'Charcoal', color: CLOTH.charcoal },
      { id: 'sand', name: 'Sand', color: CLOTH.sand },
      { id: 'sage', name: 'Sage', color: CLOTH.sage },
      { id: 'lilac', name: 'Lilac', color: CLOTH.lilac },
      { id: 'ice', name: 'Glacier', color: CLOTH.ice },
      { id: 'snow', name: 'White', color: CLOTH.snow },
      { id: 'signal', name: 'Signal', color: CLOTH.signal },
      { id: 'ink', name: 'Graphite', color: 0x2b2b2b },
      { id: 'pine', name: 'Pine', color: CLOTH.pine },
      { id: 'mustard', name: 'Mustard', color: CLOTH.mustard },
      { id: 'sahur', name: 'Tung Tung Sahur Skis', color: 0x9a4a1d, wood: true, type: 'pat-wood', exclusive: true },
      { id: 'flames', name: 'Flames', color: 0x141518, design: 2, type: 'pat-flames', exclusive: true },
      { id: 'logo', name: 'Steezers Logo', color: 0x141518, design: 3, type: 'pat-logo', exclusive: true },
    ],
  },
  // Ski oder Snowboard (Wunsch des Besitzers). Physik und Punkte sind gleich,
  // nur Darstellung und Trick-Namen ändern sich.
  gear: {
    label: 'Gear',
    options: [
      { id: 'ski', name: 'Skis', color: 0x1c1d20 },
      { id: 'board', name: 'Snowboard', color: 0x1c1d20 },
    ],
  },
  // Snowboard: welcher Fuss vorne (Regular = links, Goofy = rechts)
  stance: {
    label: 'Stance',
    options: [
      { id: 'regular', name: 'Regular', color: 0x2b2b2b },
      { id: 'goofy', name: 'Goofy', color: 0x2b2b2b },
    ],
  },
  // Stöcke: mitnehmen oder ohne fahren
  poles: {
    label: 'Poles',
    options: [
      { id: 'on', name: 'On', color: 0x2b2b2b },
      { id: 'off', name: 'Off', color: 0xd8d4cc, none: true },
    ],
  },
};

// Skate-Spiel (Umbau, Wunsch des Besitzers): gleiche Teile, Skater-Namen.
// IDs bleiben (gespeicherte Outfits, Shop, Datenbank) – nur die Anzeige ändert sich.
if (SKATE) {
  const O = OUTFIT_OPTIONS;
  O.headwear.label = 'Beanie';
  for (const it of O.headwear.options) it.name = it.name.replace(/Beanie Helmet/, 'Beanie').replace(/^Helmet /, 'Beanie ').replace(/ Helmet$/, ' Beanie');
  O.jacket.label = 'Hoodie';
  if (O.jacketPrint) O.jacketPrint.label = 'Hoodie style';
  O.boots.label = 'Shoes';
  O.skis.label = 'Deck';
  for (const it of O.skis.options) it.name = it.name.replace(/ Skis$/, ' Deck');
  if (O.stance) O.stance.label = 'Stance';
}

export const OUTFIT_KEYS = Object.keys(OUTFIT_OPTIONS);

// Start-Outfit für neue Spieler (Wunsch des Besitzers, Nov 2026): Schwarz-Weiss,
// viel Weiss – weisse Chevron-Jacke mit schwarzen Schultern, weisse Hose
const DEFAULT = {
  skin: 'fair',
  jacket: 'snow',
  pants: 'snow',
  jacketPrint: 'chevron',
  pantsPrint: 'solid',
  jacketCut: 'baggy',
  pantsCut: 'baggy',
  headwear: 'helmet-snow',
  goggles: 'blue',
  gaiter: 'ink',
  gloves: 'ink',
  boots: 'white',
  skis: 'black',
  poles: 'on',
  gear: 'board',   // Skate-Spiel
  stance: 'regular',
};

/**
 * Alte Outfits: "Baggy" war früher ein Stil (einfarbig, weiter Schnitt) –
 * heute Schnitt baggy + Stil einfarbig. Gilt auch für Outfits anderer Fahrer.
 */
function migrate(raw) {
  const o = { ...(raw || {}) };
  if (o.jacketPrint === 'baggy') { o.jacketPrint = 'mono'; if (!o.jacketCut) o.jacketCut = 'baggy'; }
  if (o.pantsPrint === 'baggy') { o.pantsPrint = 'solid'; if (!o.pantsCut) o.pantsCut = 'baggy'; }
  // Outfit von vor dem Schnitt-Schalter: normaler Schnitt (nicht der neue Standard)
  if (Object.keys(raw || {}).length) {
    if (!o.jacketCut) o.jacketCut = 'normal';
    if (!o.pantsCut) o.pantsCut = 'normal';
  }
  return o;
}

function load() {
  try {
    const raw = migrate(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
    const out = { ...DEFAULT };
    for (const k of OUTFIT_KEYS) {
      if (raw[k] && OUTFIT_OPTIONS[k].options.some((o) => o.id === raw[k])) out[k] = raw[k];
    }
    return out;
  } catch (err) {
    return { ...DEFAULT };
  }
}

/** Schlüssel eines exklusiven Teils, wie in der Datenbank (unlocks.item) */
export const itemKey = (key, id) => `${key}:${id}`;

class OutfitStore {
  constructor() {
    this.ids = load();
    this.listeners = new Set();
    this.owned = new Set();   // freigeschaltete exklusive Teile (aus dem Account)
  }

  /** Darf diese Option gewählt werden? (normale immer, exklusive nur mit Freischaltung) */
  canUse(key, opt) {
    return !opt.exclusive || this.owned.has(itemKey(key, opt.id));
  }

  /** Optionen einer Kategorie, die dieser Spieler wählen kann */
  available(key) {
    return OUTFIT_OPTIONS[key].options.filter((o) => this.canUse(key, o));
  }

  /** Freischaltungen setzen (beim Einloggen / Ausloggen / nach einem Code) */
  setOwned(items) {
    this.owned = new Set(items || []);
    let changed = false;
    for (const k of OUTFIT_KEYS) {
      const opt = OUTFIT_OPTIONS[k].options.find((o) => o.id === this.ids[k]);
      if (opt && !this.canUse(k, opt)) { this.ids[k] = DEFAULT[k]; changed = true; }
    }
    if (changed) this._save();
    else for (const fn of this.listeners) fn(this.get());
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
    const opt = OUTFIT_OPTIONS[key].options.find((o) => o.id === id);
    if (!opt || !this.canUse(key, opt)) return;
    this.ids[key] = id;
    this._save();
  }

  /** Option um dir Schritte weiter (rundherum) */
  cycle(key, dir) {
    const opts = this.available(key);
    const cur = opts.findIndex((o) => o.id === this.ids[key]);
    const i = ((cur < 0 ? 0 : cur) + dir + opts.length) % opts.length;
    this.set(key, opts[i].id);
  }

  /** Ganzes Outfit setzen (z. B. aus dem Account); unbekannte Werte bleiben */
  replace(ids) {
    ids = migrate(ids);
    let changed = false;
    for (const k of OUTFIT_KEYS) {
      const opt = ids && ids[k] && OUTFIT_OPTIONS[k].options.find((o) => o.id === ids[k]);
      if (opt && ids[k] !== this.ids[k] && this.canUse(k, opt)) {
        this.ids[k] = ids[k];
        changed = true;
      }
    }
    if (changed) this._save();
  }

  randomize() {
    for (const k of OUTFIT_KEYS) {
      if (k === 'poles' || k === 'gear' || k === 'stance') continue; // Stöcke, Ski/Board und Stand bleiben, wie gewählt
      const opts = OUTFIT_OPTIONS[k].options.filter((o) => !o.exclusive);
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

/** Outfit aus IDs (z. B. von einem anderen Fahrer) – fehlende Werte = Standard */
export function resolveOutfit(ids = {}) {
  ids = migrate(ids);
  const out = {};
  for (const k of OUTFIT_KEYS) {
    const opts = OUTFIT_OPTIONS[k].options;
    out[k] = opts.find((o) => o.id === ids[k]) || opts.find((o) => o.id === DEFAULT[k]) || opts[0];
  }
  return out;
}
