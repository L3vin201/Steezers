// ==========================================================================
// settings.js – Einstellungen laden, speichern, verteilen
// Alles landet in localStorage (immer mit try/catch – private Fenster
// oder blockierte Speicher dürfen das Spiel nicht kaputt machen).
// ==========================================================================

const STORAGE_KEY = 'steezers.settings.v1';

const DEFAULTS = {
  master: 0.8,        // 0..1
  muted: false,
  sfx: 0.8,           // 0..1
  music: 0.6,         // 0..1 (Soundtrack)
  musicOn: true,
  quality: 'low',     // 'low' = Performance (Standard) | 'mid' = Balanced | 'high' = Quality
  camDistance: 0.5,   // 0..1 (wird im Spiel auf Meter umgerechnet)
  camAngle: 0.5,      // 0..1 flach (Horizont, Tempo) … steil (Überblick)
  mouseSens: 0.5,     // 0..1 Umschauen mit gehaltener rechter Maustaste
  showFps: false,
  speedFx: true,      // Weitwinkel-Stoss bei Spin-Boost und Absprung
  ghost: false,       // eigener Bestwert als Ghost im Park (Standard aus, Wunsch: Watch replay statt Ghost)
};

// Beschreibung für das Einstellungs-Menü (Reihenfolge = Anzeige)
export const SETTINGS_SCHEMA = [
  { key: 'master', cat: 'audio', desc: 'Overall loudness of the game', label: 'Master volume', type: 'range', steps: 10, format: (v) => `${Math.round(v * 100)} %` },
  { key: 'sfx', cat: 'audio', desc: 'Wheels, landings, grinds and menu sounds', label: 'Effects volume', type: 'range', steps: 10, format: (v) => `${Math.round(v * 100)} %` },
  {
    key: 'quality', cat: 'graphics', desc: 'Performance runs smoother on older phones and laptops', label: 'Graphics', type: 'choice',
    options: [['low', 'Performance'], ['mid', 'Balanced'], ['high', 'Quality']],
  },
  { key: 'camDistance', cat: 'camera', desc: 'How far the camera follows behind you', label: 'Camera distance', type: 'range', steps: 10, format: (v) => `${cameraDistanceMeters(v).toFixed(1)} m` },
  { key: 'camAngle', cat: 'camera', desc: 'Look down on the run or more from behind', label: 'Camera angle', type: 'range', steps: 10, format: (v) => `${Math.round(cameraAngleDeg(v))}°` },
  { key: 'mouseSens', cat: 'camera', desc: 'Speed when you look around with the right mouse button', label: 'Mouse sensitivity', type: 'range', steps: 10, format: (v) => `${(0.2 + v * 1.6).toFixed(1)}×` },
  { key: 'speedFx', cat: 'camera', desc: 'Wide-angle punch when you spin or hit a ramp', label: 'Speed effects', type: 'toggle' },
  { key: 'ghost', cat: 'graphics', desc: 'Your best run rides along as a see-through ghost', label: 'Ghost', type: 'toggle' },
  { key: 'showFps', cat: 'graphics', desc: 'Show frames per second while riding', label: 'FPS counter', type: 'toggle' },
];

// Kategorien der Einstellungsseite (Reihenfolge = Anzeige)
export const SETTINGS_CATS = [
  { id: 'audio', label: 'Audio', sub: 'Volume', icon: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>' },
  { id: 'graphics', label: 'Graphics', sub: 'Quality · FPS', icon: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 20h8M12 17v3"/>' },
  { id: 'camera', label: 'Camera & mouse', sub: 'Distance · angle', icon: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>' },
];

// Grafikstufen – wirken auf Pixel Ratio, Schatten, Partikel, Bäume
export const QUALITY = {
  // Performance: Licht wie Balanced (Farbstimmung, Schatten), aber ohne Bloom,
  // einfachere Schatten, wenig Partikel/Bäume (Wunsch des Besitzers)
  // Schatten jedes Bild (konstant 60 FPS): «jedes 2. Bild» sparte im Schnitt, machte aber jedes
  // zweite Bild schwerer → abwechselnd schnell/langsam = Ruckeln. Fehlt Leistung, regelt dynres.js
  // die Auflösung nach. Dafür wirft auch der Fahrer wieder einen Schatten.
  low:  { pixelRatio: 1,    shadows: true,  shadowSize: 1024, softShadows: false, shadowEvery: 1, post: 'lite', snow: 1500, trees: 260 },
  // Notbremse für sehr schwache Geräte (automatisch, wenn Performance zu langsam läuft)
  lite: { pixelRatio: 1,    shadows: false, shadowSize: 0,    post: 'off', snow: 1500, trees: 260 },
  mid:  { pixelRatio: 1.5,  shadows: true,  shadowSize: 1024, snow: 4000, trees: 560 },
  high: { pixelRatio: 2,    shadows: true,  shadowSize: 2048, snow: 7000, trees: 900 },
};

/** Maus-Empfindlichkeit 0..1 → Radiant pro Pixel (Standard 0.5 → 0.005) */
export function mouseRadPerPx(v) {
  return 0.005 * (0.2 + v * 1.6);
}

/** Kamera-Abstand 0..1 → Meter hinter dem Fahrer */
export function cameraDistanceMeters(v) {
  return 3.2 + v * (0.4 + 3.6 * v); // Standard (0.5) ≈ 4.3 m, voller Verstellbereich bleibt erhalten
}

/** Kamera-Winkel 0..1 → Höhe pro Meter Abstand (Neigung des Blicks auf den Fahrer) */
export function cameraHeightPerMeter(v) {
  return 0.02 + 0.36 * v * v; // Standard (0.5) = 0.11 (flacher, Wunsch des Besitzers), steile Perspektive am oberen Ende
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

  get masterVolume() {
    return this.values.muted ? 0 : this.values.master;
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
