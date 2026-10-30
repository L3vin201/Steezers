// ==========================================================================
// audio.js – alle Sounds live mit der Web Audio API erzeugt
// Keine Dateien nötig. Browser erlauben Audio erst nach einer Nutzeraktion,
// deshalb wird der AudioContext beim ersten Klick/Tastendruck gestartet.
// ==========================================================================

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.ambience = null;
    this.noise = null;
    this.volumes = { master: 0.8, sfx: 0.8 };
  }

  /** Beim ersten User-Gesture aufrufen (mehrfach aufrufen ist harmlos) */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.sfx.connect(this.master);
      this.ambience = this.ctx.createGain();
      this.ambience.gain.value = 0;
      this.ambience.connect(this.master);

      this.noise = this._makeNoise(2);
      this._applyVolumes();
      this._startWind();
      this._buildRide();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolumes(master, sfx) {
    this.volumes = { master, sfx };
    this._applyVolumes();
  }

  _applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Quadratisch – fühlt sich am Regler natürlicher an
    this.master.gain.setTargetAtTime(this.volumes.master ** 2, t, 0.03);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx ** 2, t, 0.03);
  }

  _makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Leiser Bergwind als Atmosphäre im Menü
  _startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.7;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 0.9;

    // Langsames Auf und Ab der Böen
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(bp.frequency);

    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    src.connect(lp).connect(mix);
    src.connect(bp).connect(mix);
    mix.connect(this.ambience);

    src.start();
    lfo.start();
    this.ambience.gain.setTargetAtTime(0.09, ctx.currentTime, 1.5);
  }

  // --- Fahrgeräusche (laufen dauerhaft, Lautstärke folgt dem Fahrer) ------

  _buildRide() {
    const ctx = this.ctx;
    const loop = () => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.start(0, Math.random() * 1.5);
      return src;
    };

    // Fahrtwind: tiefes Rauschen, wird mit dem Tempo lauter und heller
    this.rideWindFilter = ctx.createBiquadFilter();
    this.rideWindFilter.type = 'bandpass';
    this.rideWindFilter.frequency.value = 400;
    this.rideWindFilter.Q.value = 0.6;
    this.rideWind = ctx.createGain();
    this.rideWind.gain.value = 0;
    loop().connect(this.rideWindFilter).connect(this.rideWind).connect(this.sfx);

    // Ski auf Schnee: helles Zischen, stärker beim Carven/Rutschen
    this.rideSkiFilter = ctx.createBiquadFilter();
    this.rideSkiFilter.type = 'highpass';
    this.rideSkiFilter.frequency.value = 2200;
    this.rideSki = ctx.createGain();
    this.rideSki.gain.value = 0;
    loop().connect(this.rideSkiFilter).connect(this.rideSki).connect(this.sfx);

    // Rail/Box: metallisches Schleifen (resonanter Bandpass + leichtes Pulsieren)
    this.rideRailFilter = ctx.createBiquadFilter();
    this.rideRailFilter.type = 'bandpass';
    this.rideRailFilter.frequency.value = 1600;
    this.rideRailFilter.Q.value = 9;
    this.rideRail = ctx.createGain();
    this.rideRail.gain.value = 0;
    loop().connect(this.rideRailFilter).connect(this.rideRail).connect(this.sfx);
  }

  /**
   * Pro Frame im Spiel aufrufen. state = null schaltet alles stumm (Pause, Menü).
   * { speed (m/s), ground (bool), skid (0..1), rail ('rail'|'box'|null), air (bool) }
   */
  ride(state) {
    if (!this.ctx || !this.rideWind) return;
    const t = this.ctx.currentTime;
    const k = 0.06;
    if (!state) {
      this.rideWind.gain.setTargetAtTime(0, t, 0.15);
      this.rideSki.gain.setTargetAtTime(0, t, 0.1);
      this.rideRail.gain.setTargetAtTime(0, t, 0.1);
      return;
    }
    const v = Math.min(1, state.speed / 22);
    this.rideWind.gain.setTargetAtTime(v * v * 0.55 + (state.air ? 0.05 : 0), t, k);
    this.rideWindFilter.frequency.setTargetAtTime(300 + v * 900, t, k);
    const ski = state.ground ? Math.min(1, state.speed / 10) * (0.08 + state.skid * 0.45) : 0;
    this.rideSki.gain.setTargetAtTime(ski, t, 0.04);
    this.rideSkiFilter.frequency.setTargetAtTime(2400 - state.skid * 1400, t, k);
    const rail = state.rail ? 0.12 + Math.min(1, state.speed / 12) * 0.12 : 0;
    this.rideRail.gain.setTargetAtTime(rail, t, 0.03);
    this.rideRailFilter.frequency.setTargetAtTime(state.rail === 'box' ? 700 : 1700, t, k);
  }

  /** Landung: dumpfer Schlag + Schneeknirschen, je nach Aufprall lauter */
  land(impact) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const s = Math.min(1, impact / 12);
    this._tone({ from: 120, to: 50, dur: 0.18, gain: 0.15 + s * 0.35 });
    this._noiseBurst({ dur: 0.22 + s * 0.15, gain: 0.12 + s * 0.3, type: 'lowpass', freq: 1800, toFreq: 500 });
  }

  /** Atmosphäre ein-/ausblenden (z. B. später im Spiel) */
  setAmbience(level) {
    if (!this.ctx) return;
    this.ambience.gain.setTargetAtTime(level, this.ctx.currentTime, 0.4);
  }

  // --- Bausteine ---------------------------------------------------------

  _tone({ type = 'sine', from, to = from, dur, gain, at = 0, filter = null }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.freq;
      node.connect(f);
      node = f;
    }
    node.connect(g).connect(this.sfx);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noiseBurst({ dur, gain, type = 'highpass', freq = 3000, toFreq = null, q = 0.8, at = 0 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.02);
  }

  // --- UI-Sounds ---------------------------------------------------------

  play(name) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'hover':
        // Trockenes "Tick" wie ein Drehkreuz am Lift
        this._noiseBurst({ dur: 0.025, gain: 0.08, freq: 4200 });
        this._tone({ from: 1500, to: 1300, dur: 0.04, gain: 0.035 });
        break;
      case 'tick':
        this._tone({ type: 'triangle', from: 980, dur: 0.035, gain: 0.06 });
        break;
      case 'confirm':
        this._noiseBurst({ dur: 0.03, gain: 0.1, freq: 2500 });
        this._tone({ from: 300, to: 150, dur: 0.12, gain: 0.22 });
        this._tone({ type: 'triangle', from: 880, dur: 0.07, gain: 0.05, at: 0.03 });
        break;
      case 'back':
        this._tone({ type: 'triangle', from: 520, to: 340, dur: 0.1, gain: 0.08 });
        break;
      case 'deny':
        this._tone({ type: 'square', from: 110, dur: 0.14, gain: 0.05, filter: { type: 'lowpass', freq: 700 } });
        this._tone({ type: 'square', from: 117, dur: 0.14, gain: 0.05, filter: { type: 'lowpass', freq: 700 } });
        break;
      case 'pop':
        // Absprung: kurzes Klacken der Ski + Luftstoss
        this._noiseBurst({ dur: 0.05, gain: 0.18, freq: 3000 });
        this._tone({ from: 220, to: 420, dur: 0.08, gain: 0.08 });
        break;
      case 'railOn':
        this._tone({ type: 'triangle', from: 1900, to: 1600, dur: 0.12, gain: 0.1 });
        this._noiseBurst({ dur: 0.06, gain: 0.12, type: 'bandpass', freq: 2500, q: 4 });
        break;
      case 'crash':
        this._tone({ from: 90, to: 40, dur: 0.35, gain: 0.4 });
        this._noiseBurst({ dur: 0.6, gain: 0.35, type: 'lowpass', freq: 1400, toFreq: 300 });
        this._noiseBurst({ dur: 0.25, gain: 0.15, type: 'bandpass', freq: 600, q: 1.2, at: 0.18 });
        break;
      case 'trick':
        // Kurzer Zweiklang, wenn ein Trick zählt
        this._tone({ type: 'triangle', from: 660, dur: 0.09, gain: 0.07 });
        this._tone({ type: 'triangle', from: 990, dur: 0.12, gain: 0.07, at: 0.07 });
        break;
      case 'bank':
        // Combo gutgeschrieben: drei aufsteigende Töne
        [660, 880, 1320].forEach((f, i) => this._tone({ type: 'triangle', from: f, dur: 0.12, gain: 0.08, at: i * 0.07 }));
        break;
      case 'fail':
        this._tone({ type: 'square', from: 220, to: 110, dur: 0.3, gain: 0.05, filter: { type: 'lowpass', freq: 900 } });
        break;
      case 'finish':
        [523, 659, 784, 1046].forEach((f, i) => this._tone({ type: 'triangle', from: f, dur: 0.22, gain: 0.09, at: i * 0.09 }));
        break;
      case 'wipe':
        // Kurzes "Wusch" wie ein Ski, der über harten Schnee zieht
        this._noiseBurst({ dur: 0.34, gain: 0.16, type: 'bandpass', freq: 500, toFreq: 3800, q: 1.4 });
        break;
      default:
        break;
    }
  }
}

export const audio = new AudioEngine();
