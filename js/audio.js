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
