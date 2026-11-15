// ==========================================================================
// settings.js – Einstellungen laden, speichern, verteilen
// Alles landet in localStorage (immer mit try/catch – private Fenster
// oder blockierte Speicher dürfen das Spiel nicht kaputt machen).
// ==========================================================================

const STORAGE_KEY = 'steezers.settings.v1';

const DEFAULTS = {
  master: 0.8,        // 0..1
  sfx: 0.8,           // 0..1
  music: 0.6,         // 0..1 (Soundtrack)
  musicOn: true,
  quality: 'low',     // 'low' = Performance (Standard) | 'mid' = Balanced | 'high' = Quality
  camDistance: 0.5,   // 0..1 (wird im Spiel auf Meter umgerechnet)
  camAngle: 0.5,      // 0..1 flach (Horizont, Tempo) … steil (Überblick)
  mouseSens: 0.5,     // 0..1 Umschauen mit gehaltener rechter Maustaste
  showFps: false,
};

// Beschreibung für das Einstellungs-Menü (Reihenfolge = Anzeige)
export const SETTINGS_SCHEMA = [
  { key: 'master', label: 'Master volume', type: 'range', steps: 10, format: (v) => `${Math.round(v * 100)} %` },
  { key: 'sfx', label: 'Effects volume', type: 'range', steps: 10, format: (v) => `${Math.round(v * 100)} %` },
  {
    key: 'quality', label: 'Graphics', type: 'choice',
    options: [['low', 'Performance'], ['mid', 'Balanced'], ['high', 'Quality']],
  },
  { key: 'camDistance', label: 'Camera distance', type: 'range', steps: 10, format: (v) => `${cameraDistanceMeters(v).toFixed(1)} m` },
  { key: 'camAngle', label: 'Camera angle', type: 'range', steps: 10, format: (v) => `${Math.round(cameraAngleDeg(v))}°` },
  { key: 'mouseSens', label: 'Mouse sensitivity', type: 'range', steps: 10, format: (v) => `${(0.2 + v * 1.6).toFixed(1)}×` },
  { key: 'showFps', label: 'FPS counter', type: 'toggle' },
];

// Grafikstufen – wirken auf Pixel Ratio, Schatten, Partikel, Bäume
export const QUALITY = {
  // Performance: auch Schatten (Wunsch des Besitzers), aber günstig – kleine
  // Auflösung, einfache Kanten, nur jedes zweite Bild neu berechnet
  low:  { pixelRatio: 1,    shadows: true,  shadowSize: 768,  shadowSoft: false, shadowEvery: 2, snow: 1500, trees: 260 },
  mid:  { pixelRatio: 1.5,  shadows: true,  shadowSize: 1024, snow: 4000, trees: 560 },
  high: { pixelRatio: 2,    shadows: true,  shadowSize: 2048, snow: 7000, trees: 900 },
};

/** Maus-Empfindlichkeit 0..1 → Radiant pro Pixel (Standard 0.5 → 0.005) */
export function mouseRadPerPx(v) {
  return 0.005 * (0.2 + v * 1.6);
}

/** Kamera-Abstand 0..1 → Meter hinter dem Fahrer */
export function cameraDistanceMeters(v) {
  return 2.0 + v * 3.0;   // Standard (0.5) = 3.5 m: nah am Fahrer, mehr Tempogefühl
}

/** Kamera-Winkel 0..1 → Höhe pro Meter Abstand (Neigung des Blicks auf den Fahrer) */
export function cameraHeightPerMeter(v) {
  return 0.06 + v * 0.32;   // Standard (0.5) ≈ 0.22: etwas flacher, Fahrer mittig im Bild
}

/** Anzeige: Winkel, unter dem die Kamera auf den Fahrer schaut */
export function cameraAngleDeg(v) {
  return Math.atan(cameraHeightPerMeter(v)) * 180 / Math.PI;
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    // Nur bekannte Schlüssel übernehmen
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) {
      if (k in parsed && typeof parsed[k] === typeof DEFAULTS[k]) out[k] = parsed[k];
    }
    if (!QUALITY[out.quality]) out.quality = DEFAULTS.quality;
    return out;
  } catch (err) {
    return { ...DEFAULTS };
  }
}

function save(values) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch (err) {
    // Speicher nicht verfügbar – Einstellungen gelten dann nur für diese Sitzung
  }
}

class Settings {
  constructor() {
    this.values = load();
    this.listeners = new Set();
  }

  get(key) {
    return this.values[key];
  }

  all() {
    return { ...this.values };
  }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    save(this.values);
    this._emit(key);
  }

  reset() {
    this.values = { ...DEFAULTS };
    save(this.values);
    this._emit(null);
  }

  /** Listener bekommt den geänderten Schlüssel (oder null bei Reset) */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(key) {
    for (const fn of this.listeners) fn(key, this.values);
  }
}

export const settings = new Settings();
