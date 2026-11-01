// ==========================================================================
// audio.js – alle Sounds live mit der Web Audio API erzeugt
// Keine Dateien nötig. Browser erlauben Audio erst nach einer Nutzeraktion,
// deshalb wird der AudioContext beim ersten Klick/Tastendruck gestartet.
// ==========================================================================

import { renderSfx } from './sfx.js';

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
      // Kompressor: Aufschläge haben Druck, ohne zu übersteuern
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -16;
      this.comp.ratio.value = 4;
      this.comp.attack.value = 0.004;
      this.comp.release.value = 0.18;
      this.sfx.connect(this.comp).connect(this.master);
      this.ambience = this.ctx.createGain();
      this.ambience.gain.value = 0;
      this.ambience.connect(this.master);

      this.noise = this._makeNoise(2);
      this._applyVolumes();
      this._startWind();
      this._buildRide();
      // Spielsounds einmal berechnen (kurz nach dem Klick, damit nichts hängt)
      setTimeout(() => this._renderSfx(), 30);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _renderSfx() {
    if (this.buffers) return;
    const sr = this.ctx.sampleRate;
    const { one, loops } = renderSfx(sr);
    const toBuf = (arr) => {
      const b = this.ctx.createBuffer(1, arr.length, sr);
      b.getChannelData(0).set(arr);
      return b;
    };
    this.buffers = {};
    for (const [k, list] of Object.entries(one)) this.buffers[k] = list.map(toBuf);
    // Dauerschleifen: Schnee unter den Ski und Grinden je Material
    this.loopGains = {};
    for (const [k, arr] of Object.entries(loops)) {
      const src = this.ctx.createBufferSource();
      src.buffer = toBuf(arr);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      let node = src;
      if (k === 'snow') {
        this.snowFilter = this.ctx.createBiquadFilter();
        this.snowFilter.type = 'lowpass';
        this.snowFilter.frequency.value = 3000;
        node = src.connect(this.snowFilter);
      }
      node.connect(g).connect(this.sfx);
      src.start(0, Math.random() * 1.5);
      this.loopGains[k] = { g, src };
    }
  }

  /** Eine Variante eines berechneten Sounds abspielen (leicht verstimmt) */
  _playBuf(name, gain = 1, rate = 1) {
    const list = this.buffers && this.buffers[name];
    if (!list) return false;
    const src = this.ctx.createBufferSource();
    // nie zweimal hintereinander dieselbe Variante
    this._last = this._last || {};
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this._last[name]) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    this._last[name] = i;
    src.buffer = list[i];
    src.playbackRate.value = rate * (0.92 + Math.random() * 0.16);
    // leicht andere Klangfarbe und Lautstärke bei jedem Mal
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 5000 + Math.random() * 9000;
    f.Q.value = 0.5;
    const g = this.ctx.createGain();
    g.gain.value = gain * (0.85 + Math.random() * 0.25);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    let node = src.connect(f).connect(g);
    if (pan) { pan.pan.value = (Math.random() - 0.5) * 0.3; node = node.connect(pan); }
    node.connect(this.sfx);
    src.start(this.ctx.currentTime + Math.random() * 0.008);
    return true;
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

    // Fahrtwind: zwei Schichten, links und rechts getrennt (Breite im Kopfhörer)
    //  - tiefes Rauschen (Wind am Helm), wird mit dem Tempo lauter
    //  - helles Pfeifen/Zischen, bekommt Böen und dreht bei Spins mit
    this.windCh = [-0.7, 0.7].map((pan) => {
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 260;
      low.Q.value = 0.5;
      const lowG = ctx.createGain();
      lowG.gain.value = 0;
      const high = ctx.createBiquadFilter();
      high.type = 'bandpass';
      high.frequency.value = 900;
      high.Q.value = 0.8;
      const highG = ctx.createGain();
      highG.gain.value = 0;
      const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
      if (out.pan) out.pan.value = pan;
      const src = loop();
      src.connect(low).connect(lowG).connect(out);
      src.connect(high).connect(highG).connect(out);
      out.connect(this.sfx);
      return { low, lowG, high, highG, gust: 0, gustV: 0 };
    });
    this.spinPhase = 0;
    this._rideT = ctx.currentTime;
    // alter Pfad (Fallback), bleibt stumm
    this.rideWindFilter = ctx.createBiquadFilter();
    this.rideWind = ctx.createGain();
    this.rideWind.gain.value = 0;

    // Ski auf Schnee: helles Zischen, stärker beim Carven/Rutschen
    this.rideSkiFilter = ctx.createBiquadFilter();
    this.rideSkiFilter.type = 'highpass';
    this.rideSkiFilter.frequency.value = 2200;
    this.rideSki = ctx.createGain();
    this.rideSki.gain.value = 0;
    loop().connect(this.rideSkiFilter).connect(this.rideSki).connect(this.sfx);

    // Rail: metallisches Schleifen – Rauschen durch mehrere schmale Resonatoren
    // (unharmonische Teiltöne eines Stahlrohrs), dazu ein rauhes Kratzen
    this.grind = {};
    const resonators = (freqs, q, gains) => {
      const out = ctx.createGain();
      out.gain.value = 0;
      const src = loop();
      freqs.forEach((f, i) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = f;
        bp.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = gains[i];
        src.connect(bp).connect(g).connect(out);
      });
      // unruhige Lautstärke (Rattern über Schweissnähte und Schnee)
      const lfo = ctx.createOscillator();
      lfo.type = 'sawtooth';
      lfo.frequency.value = 13;
      const depth = ctx.createGain();
      depth.gain.value = 0.25;
      const am = ctx.createGain();
      am.gain.value = 0.75;
      lfo.connect(depth).connect(am.gain);
      lfo.start();
      out.connect(am).connect(this.sfx);
      return { out, lfo };
    };
    // Schmale Bandpässe lassen nur wenig vom Rauschen durch – daher kräftig verstärkt
    this.grind.rail = resonators([1180, 2650, 4100, 6900], 10, [4.2, 2.2, 1.3, 0.6]);
    this.grind.box = resonators([420, 780, 1500, 3200], 3, [3.2, 2.3, 1.3, 0.5]);
    this.grind.tube = resonators([190, 380, 640, 1300], 6, [7.5, 4.2, 2.1, 0.8]);
  }

  /**
   * Pro Frame im Spiel aufrufen. state = null schaltet alles stumm (Pause, Menü).
   * { speed (m/s), ground (bool), skid (0..1), rail ('rail'|'box'|null), air (bool) }
   */
  ride(state) {
    if (!this.ctx || !this.rideWind) return;
    const t = this.ctx.currentTime;
    const k = 0.06;
    const dt = Math.min(0.1, Math.max(0, t - this._rideT));
    this._rideT = t;
    if (!state) {
      for (const W of this.windCh) { W.lowG.gain.setTargetAtTime(0, t, 0.15); W.highG.gain.setTargetAtTime(0, t, 0.15); }
      this.rideSki.gain.setTargetAtTime(0, t, 0.1);
      for (const g of Object.values(this.grind)) g.out.gain.setTargetAtTime(0, t, 0.08);
      if (this.loopGains) for (const L of Object.values(this.loopGains)) L.g.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    this._wind(state, dt, t);
    const ski = state.ground ? Math.min(1, state.speed / 10) * (0.08 + state.skid * 0.45) : 0;
    if (this.loopGains) {
      // berechnete Schleifen statt Rauschfilter
      this.rideSki.gain.setTargetAtTime(0, t, 0.04);
      const snow = state.ground ? Math.min(1, state.speed / 12) * (0.28 + state.skid * 0.7) : 0;
      this.loopGains.snow.g.gain.setTargetAtTime(snow, t, 0.05);
      this.snowFilter.frequency.setTargetAtTime(1800 + state.skid * 3500 + Math.min(1, state.speed / 20) * 1500, t, k);
      const amp = 0.45 + Math.min(1, state.speed / 12) * 0.4;
      const rate = 0.85 + Math.min(1, state.speed / 14) * 0.3;
      for (const [kind, name] of [['rail', 'grindRail'], ['box', 'grindBox'], ['tube', 'grindTube']]) {
        const L = this.loopGains[name];
        L.g.gain.setTargetAtTime(state.rail === kind ? amp : 0, t, 0.03);
        L.src.playbackRate.setTargetAtTime(rate, t, 0.1);
      }
      for (const g of Object.values(this.grind)) g.out.gain.setTargetAtTime(0, t, 0.03);
      return;
    }
    this.rideSki.gain.setTargetAtTime(ski, t, 0.04);
    this.rideSkiFilter.frequency.setTargetAtTime(2400 - state.skid * 1400, t, k);
    const amp = 0.35 + Math.min(1, state.speed / 12) * 0.3;
    for (const [kind, g] of Object.entries(this.grind)) {
      g.out.gain.setTargetAtTime(state.rail === kind ? amp : 0, t, 0.03);
      g.lfo.frequency.setTargetAtTime(6 + state.speed * 1.4, t, k);
    }
  }

  /** Fahrtwind pro Frame: Tempo, Böen (Zufallsbewegung je Ohr), Luft und Spins */
  _wind(state, dt, t) {
    const v = Math.min(1, state.speed / 24);
    const air = state.air ? 1 : 0;
    // Spin/Flip: der Wind "dreht" mit – pro halber Drehung ein Wusch
    const rot = Math.abs(state.spin || 0) + Math.abs(state.flip || 0) * 0.8;
    this.spinPhase += rot * dt;
    const whoosh = air ? Math.min(1, rot / 6) * Math.pow(Math.abs(Math.sin(this.spinPhase)), 3) : 0;
    this.windCh.forEach((W, i) => {
      // Böen: gedämpfte Zufallsbewegung, beide Ohren leicht verschieden
      W.gustV += ((Math.random() - 0.5) * 6 - W.gust * 1.6 - W.gustV * 1.2) * dt;
      W.gust = Math.max(-0.6, Math.min(0.6, W.gust + W.gustV * dt));
      const g = 1 + W.gust * (0.35 + v * 0.3);
      const side = i === 0 ? Math.cos(this.spinPhase) : -Math.cos(this.spinPhase);
      const lowGain = (v * v * 0.5 + air * v * 0.12) * g;
      const highGain = (Math.pow(v, 2.4) * 0.22 + air * (0.04 + v * 0.1) + whoosh * (0.18 + side * 0.08)) * g;
      W.lowG.gain.setTargetAtTime(lowGain, t, 0.08);
      W.highG.gain.setTargetAtTime(highGain, t, 0.05);
      W.low.frequency.setTargetAtTime(180 + v * 260 + W.gust * 60, t, 0.1);
      W.high.frequency.setTargetAtTime(650 + v * 1100 + air * 300 + whoosh * 900 + W.gust * 280, t, 0.06);
      W.high.Q.setTargetAtTime(0.7 + v * 1.4, t, 0.2);
    });
  }

  /**
   * Landung: tiefer "Wumms" (Körper + Ski auf Schnee), kurzes Klatschen der
   * Ski und knirschender Schnee aus vielen kleinen Körnern. Je härter, desto
   * lauter und tiefer.
   */
  land(impact) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const s = Math.min(1, impact / 12);
    if (this._playBuf(s > 0.55 ? 'landHard' : 'landSoft', 0.45 + s * 0.55, 1.05 - s * 0.1)) return;
    this._tone({ from: 95 - s * 25, to: 38, dur: 0.22 + s * 0.12, gain: 0.25 + s * 0.4 });
    this._noiseBurst({ dur: 0.16 + s * 0.12, gain: 0.25 + s * 0.35, type: 'lowpass', freq: 520, toFreq: 140, q: 0.7 });
    this._noiseBurst({ dur: 0.035, gain: 0.12 + s * 0.12, type: 'bandpass', freq: 2600, q: 1.5 }); // Ski klatschen
    this._crunch(0.02, 0.18 + s * 0.2, 10 + Math.round(s * 14), 0.05 + s * 0.06);
  }

  /** Schneeknirschen: viele winzige, zufällige Rausch-Körner */
  _crunch(at, dur, grains, gain) {
    for (let i = 0; i < grains; i++) {
      const tt = at + Math.random() * dur;
      this._noiseBurst({ dur: 0.012 + Math.random() * 0.02, gain: gain * (0.5 + Math.random()), type: 'bandpass', freq: 1800 + Math.random() * 3800, q: 2.5, at: tt });
    }
  }

  /** Aufsetzen auf Rail/Box/Tube: Klang je nach Material */
  hit(kind) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuf(kind === 'rail' ? 'hitRail' : kind === 'tube' ? 'hitTube' : 'hitBox', 0.8)) return;
    if (kind === 'rail') {
      // Stahlrohr: unharmonische Teiltöne, klingen kurz nach
      [[1180, 0.12, 0.5], [2650, 0.08, 0.35], [4100, 0.05, 0.25], [6900, 0.03, 0.15]].forEach(([f, g, d]) => this._tone({ from: f, dur: d, gain: g }));
      this._noiseBurst({ dur: 0.04, gain: 0.2, type: 'bandpass', freq: 3500, q: 2 });
      this._tone({ from: 140, to: 70, dur: 0.09, gain: 0.18 });
    } else if (kind === 'tube') {
      // hohles Kunststoffrohr: dumpfer "Bong"
      this._tone({ from: 210, to: 160, dur: 0.3, gain: 0.3 });
      this._tone({ from: 430, to: 380, dur: 0.18, gain: 0.1 });
      this._noiseBurst({ dur: 0.07, gain: 0.18, type: 'lowpass', freq: 900 });
    } else {
      // Box: Kunststoffdeck auf Holz – trockenes Klopfen
      this._noiseBurst({ dur: 0.06, gain: 0.3, type: 'bandpass', freq: 850, q: 2 });
      this._tone({ from: 160, to: 90, dur: 0.11, gain: 0.25 });
      this._noiseBurst({ dur: 0.03, gain: 0.1, type: 'bandpass', freq: 3200, q: 2, at: 0.01 });
    }
  }

  /** Absprung von der Rail: kurzes Abklacken, beim Stahl ein Nachklingen */
  railOff(kind) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.buffers) {
      this._playBuf('pop', 0.45);
      if (kind === 'rail') this._playBuf('hitRail', 0.18, 1.1);
      return;
    }
    if (kind === 'rail') {
      this._tone({ from: 2650, dur: 0.25, gain: 0.04 });
      this._tone({ from: 1180, dur: 0.35, gain: 0.05 });
    }
    this._noiseBurst({ dur: 0.03, gain: 0.12, type: 'bandpass', freq: 2200, q: 2 });
  }

  /** Swap auf der Rail: Kratzen der Ski */
  swap(kind) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuf(kind === 'rail' ? 'swapRail' : 'swapBox', 0.55, kind === 'tube' ? 0.7 : 1)) return;
    this._noiseBurst({ dur: 0.09, gain: 0.12, type: 'bandpass', freq: kind === 'rail' ? 3000 : 1200, toFreq: kind === 'rail' ? 1800 : 700, q: 3 });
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
        if (this._playBuf('pop', 0.7)) break;
        // Absprung: kurzes Klacken der Ski + Luftstoss
        this._noiseBurst({ dur: 0.05, gain: 0.18, freq: 3000 });
        this._tone({ from: 220, to: 420, dur: 0.08, gain: 0.08 });
        break;
      case 'railOn':
        this._tone({ type: 'triangle', from: 1900, to: 1600, dur: 0.12, gain: 0.1 });
        this._noiseBurst({ dur: 0.06, gain: 0.12, type: 'bandpass', freq: 2500, q: 4 });
        break;
      case 'crash':
        if (this._playBuf('crash', 0.9)) break;
        // Aufprall, dann ein paar Überschläge im Schnee und Ausrutschen
        this._tone({ from: 85, to: 36, dur: 0.35, gain: 0.45 });
        this._noiseBurst({ dur: 0.25, gain: 0.35, type: 'lowpass', freq: 600, toFreq: 160 });
        for (const [at, g] of [[0.32, 0.25], [0.58, 0.16], [0.8, 0.1]]) {
          this._tone({ from: 75, to: 40, dur: 0.18, gain: g, at });
          this._noiseBurst({ dur: 0.14, gain: g * 0.8, type: 'lowpass', freq: 700, toFreq: 220, at });
        }
        this._crunch(0.05, 0.9, 26, 0.07);
        this._noiseBurst({ dur: 0.9, gain: 0.12, type: 'bandpass', freq: 1400, toFreq: 500, q: 0.8, at: 0.2 }); // Rutschen
        break;
      case 'trick': {
        // Kurzer Zweiklang, wenn ein Trick zählt (jedes Mal minimal anders gestimmt)
        const j = 0.97 + Math.random() * 0.06;
        this._tone({ type: 'triangle', from: 660 * j, dur: 0.09, gain: 0.065 });
        this._tone({ type: 'triangle', from: 990 * j, dur: 0.12, gain: 0.065, at: 0.07 });
        break;
      }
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
