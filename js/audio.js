// ==========================================================================
// audio.js – alle Sounds live mit der Web Audio API erzeugt
// Keine Dateien nötig. Browser erlauben Audio erst nach einer Nutzeraktion,
// deshalb wird der AudioContext beim ersten Klick/Tastendruck gestartet.
// ==========================================================================

import { sfxJobs } from './sfx.js';
import { LINE } from './park.js';   // Skate-Spiel: Beton-Geräusche statt Schnee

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
      this._setup(new AC());
      // Spielsounds verteilt berechnen (kurz nach dem Klick, damit nichts hängt)
      setTimeout(() => this._renderSfx(), 30);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Läuft Ton? (Im Test-Mitschnitt läuft ein OfflineAudioContext.) */
  _live() {
    return !!this.ctx && (this.ctx.state === 'running' || this.offline);
  }

  /**
   * Für Tests (tools/testdriver/sound.js): alles in einen OfflineAudioContext
   * rendern, Klänge sofort berechnet.
   */
  useOffline(ctx) {
    this.offline = true;
    this.ctx = null;
    this.buffers = null;
    this._setup(ctx);
    const jobs = sfxJobs(ctx.sampleRate);
    for (const j of jobs) j();
    this._installSfx(jobs.result, ctx.sampleRate);
  }

  _setup(ctx) {
    this.ctx = ctx;
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    // Kompressor: Aufschläge haben Druck, ohne zu übersteuern
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.18;
    // Unter ~35 Hz nur Dröhnen (frisst Lautstärke, auf Handy/Laptop unhörbar)
    this.rumbleCut = this.ctx.createBiquadFilter();
    this.rumbleCut.type = 'highpass';
    this.rumbleCut.frequency.value = 35;
    this.rumbleCut.Q.value = 0.6;
    this.sfx.connect(this.rumbleCut).connect(this.comp).connect(this.master);
    // Raumklang (setSpace): Halle hallt lang, Wald kurz und weich, am offenen
    // Berg schluckt der Schnee fast alles
    this.verb = this.ctx.createConvolver();
    this.verbGain = this.ctx.createGain();
    this.verbGain.gain.value = 0;
    this.rumbleCut.connect(this.verb).connect(this.verbGain).connect(this.comp);
    this.space = null;
    this.ambience = this.ctx.createGain();
    this.ambience.gain.value = 0;
    this.ambience.connect(this.master);
    // Umgebung im Spiel (Publikum, Lift): eigener Weg, an der Lautstärke für Effekte
    this.ambience2 = this.ctx.createGain();
    this.ambience2.connect(this.sfx);

    this.noise = this._makeNoise(2);
    this._applyVolumes();
    this._startWind();
    this._buildRide();
  }

  /**
   * Spielsounds verteilt berechnen: pro Schritt eine Variante, dazwischen
   * bekommt der Browser Luft (kein Ruckeln beim ersten Klick).
   */
  _renderSfx() {
    if (this.buffers || this._rendering) return;
    this._rendering = true;
    const sr = this.ctx.sampleRate;
    const jobs = sfxJobs(sr);
    let k = 0;
    const step = () => {
      const t0 = performance.now();
      while (k < jobs.length && performance.now() - t0 < 12) jobs[k++]();
      if (k < jobs.length) { setTimeout(step, 0); return; }
      this._installSfx(jobs.result, sr);
    };
    step();
  }

  _installSfx({ one, loops }, sr) {
    const toBuf = (arr) => {
      const b = this.ctx.createBuffer(1, arr.length, sr);
      b.getChannelData(0).set(arr);
      return b;
    };
    this.buffers = {};
    for (const [k, list] of Object.entries(one)) this.buffers[k] = list.map(toBuf);
    // Dauerschleifen: Schnee unter den Ski, Kanten, Grinden je Material, Umgebung
    this.loopGains = {};
    for (const [k, arr] of Object.entries(loops)) {
      const src = this.ctx.createBufferSource();
      src.buffer = toBuf(arr);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      // Jede Schleife bekommt einen Tiefpass: schneller = heller (mehr Reibung)
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 6000;
      f.Q.value = 0.5;
      let tail = src.connect(f);
      if (k === 'snow') {
        // Pistenrillen (Cord): die Ski laufen über Rillen im Abstand von
        // ~2.5 cm – bei Tempo ein feines Brummen in der Lautstärke
        const am = this.ctx.createGain();
        am.gain.value = 1;
        const osc = this.ctx.createOscillator();
        osc.frequency.value = 200;
        const depth = this.ctx.createGain();
        depth.gain.value = 0;
        osc.connect(depth).connect(am.gain);
        osc.start();
        tail = tail.connect(am);
        this.cord = { osc, depth };
      }
      tail.connect(g).connect(k === 'crowd' || k === 'liftHum' ? this.ambience2 : this.sfx);
      src.start(0, Math.random() * 1.5);
      this.loopGains[k] = { g, src, f };
    }
    this.snowFilter = this.loopGains.snow.f;
  }

  /** Eine Variante eines berechneten Sounds abspielen (leicht verstimmt) */
  _playBuf(name, gain = 1, rate = 1, panTo = null, exact = false, delay = 0) {
    const list = this.buffers && this.buffers[name];
    if (!list) return false;
    const src = this.ctx.createBufferSource();
    // nie zweimal hintereinander dieselbe Variante
    this._last = this._last || {};
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this._last[name]) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    this._last[name] = i;
    src.buffer = list[i];
    src.playbackRate.value = exact ? rate : rate * (0.92 + Math.random() * 0.16);
    // leicht andere Klangfarbe und Lautstärke bei jedem Mal
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = exact ? 18000 : 5000 + Math.random() * 9000;
    f.Q.value = 0.5;
    const g = this.ctx.createGain();
    g.gain.value = gain * (exact ? 1 : 0.85 + Math.random() * 0.25);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    let node = src.connect(f).connect(g);
    if (pan) { pan.pan.value = panTo ?? (Math.random() - 0.5) * 0.3; node = node.connect(pan); }
    node.connect(this.sfx);
    src.start(this.ctx.currentTime + delay + Math.random() * 0.008);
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
    this.ambience.gain.setTargetAtTime(0, ctx.currentTime, 1.5);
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
    this._prev = { grab: null, brake: 0, air: false };
  }

  /**
   * Pro Frame im Spiel aufrufen. state = null schaltet alles stumm (Pause, Menü).
   * {
   *   speed (m/s), ground, air, rail ('rail'|'box'|'tube'|null),
   *   skid (0..1, Ski quer), brake (0..1), edge (Aufkanten, -0.42..0.42),
   *   deep (m neben der Piste, 0 = auf der Piste), butter (0..1 Druck),
   *   grab (Name oder null), spin/flip (rad/s), crowd (0..1 Nähe Ziel),
   *   lift (0..1 Nähe Liftlinie)
   * }
   */
  ride(state) {
    if (!this.ctx || !this.windCh) return;
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this._rideT));
    this._rideT = t;
    const L = this.loopGains;
    if (!state) {
      for (const W of this.windCh) { W.lowG.gain.setTargetAtTime(0, t, 0.15); W.highG.gain.setTargetAtTime(0, t, 0.15); }
      if (L) for (const [k, X] of Object.entries(L)) if (k !== 'liftHum' || !this._liftRiding) X.g.gain.setTargetAtTime(0, t, 0.08);
      this._prev.grab = null;
      return;
    }
    if (state.space) this.setSpace(state.space);
    this._wind(state, dt, t);
    if (!L) return;
    // Stock sticht in den Schnee (beim Anschieben, einmal pro Schub)
    const pole = state.pole ?? -1;
    if (!LINE.skate && pole >= 0.38 && (this._prev.pole ?? -1) < 0.38 && (this._prev.pole ?? -1) >= 0) this._playBuf('pole', 0.6);   // Skate: kein Stock
    this._prev.pole = pole;

    const v = state.speed;
    const vN = Math.min(1, v / 14);                  // 0..1 bis ~50 km/h
    // Skate: Räder auf Beton statt Ski auf Schnee
    const skate = !!LINE.skate && !!L.roll;
    if (skate) {
      const on = state.ground ? 1 : 0;
      L.roll.g.gain.setTargetAtTime(on * Math.min(1, v / 3) * (0.3 + vN * 0.45), t, 0.04);
      L.roll.f.frequency.setTargetAtTime(1800 + vN * 5000, t, 0.08);
      L.roll.src.playbackRate.setTargetAtTime(0.7 + vN * 0.6, t, 0.12);
      // Fugen alle 4 m: Klack-Klack der Räder
      this._joint = (this._joint || 0) + (on ? v * dt : 0);
      if (this._joint >= 4) { this._joint %= 4; if (v > 1.5) this._playBuf('clack', 0.18 + vN * 0.25, 0.9 + vN * 0.25); }
      for (const k of ['snow', 'carve', 'skid', 'deep', 'butter']) if (L[k]) L[k].g.gain.setTargetAtTime(0, t, 0.05);
      if (this.cord) this.cord.depth.gain.setTargetAtTime(0, t, 0.05);
      // Powerslide (Bremsen): Räder rutschen quer – raues Schaben (Skid-Schleife, dunkler)
      const skidS = Math.min(1, Math.max(state.skid || 0, (state.brake || 0) * Math.min(1, v / 4)));
      L.skid.g.gain.setTargetAtTime(on * skidS * Math.min(1, 0.25 + v / 9) * 0.5, t, 0.035);
      L.skid.f.frequency.setTargetAtTime(900 + Math.min(1, v / 10) * 2500, t, 0.06);
    } else if (L.roll) L.roll.g.gain.setTargetAtTime(0, t, 0.05);
    if (skate) {
      // Kleidung flattert, Grinden je Material (Ledge = Achse auf Metallkante)
      const flut = Math.max(0, (v - 8) / 14);
      L.flutter.g.gain.setTargetAtTime(Math.min(1, flut) * (state.air ? 0.22 : 0.08), t, 0.12);
      const amp = 0.45 + Math.min(1, v / 12) * 0.4;
      const rate = 0.85 + Math.min(1, v / 14) * 0.3;
      for (const [kind, name] of [['rail', 'grindRail'], ['box', 'grindLedge'], ['tube', 'grindTube'], ['x', 'grindBox']]) {
        if (!L[name]) continue;
        L[name].g.gain.setTargetAtTime(state.rail === kind ? amp : 0, t, state.rail === kind ? 0.03 : 0.012);
        L[name].src.playbackRate.setTargetAtTime(rate, t, 0.1);
      }
      L.crowd.g.gain.setTargetAtTime((state.crowd || 0) * 0.32, t, 0.5);
      return;
    }
    const onSnow = state.ground ? 1 : 0;
    const deep = onSnow * Math.min(1, (state.deep || 0) / 2.5);
    const piste = onSnow * (1 - deep);
    const skid = Math.min(1, Math.max(state.skid || 0, (state.brake || 0) * Math.min(1, v / 4)));
    const carve = Math.min(1, Math.abs(state.edge || 0) / 0.3) * (1 - skid);
    const butter = onSnow * (state.butter || 0);

    // Gleiten: geradeaus ruhig, mit dem Tempo lauter und heller. Beim Carven
    // und Rutschen übernimmt die Kante – das flache Gleiten tritt zurück.
    const glide = piste * Math.pow(vN, 0.75) * (0.46 - carve * 0.18 - skid * 0.28);
    L.snow.g.gain.setTargetAtTime(Math.max(0, glide), t, 0.05);
    L.snow.f.frequency.setTargetAtTime(2200 + vN * 6000, t, 0.08);
    L.snow.src.playbackRate.setTargetAtTime(0.85 + vN * 0.3, t, 0.15);
    // Cord-Rillen: Brummen ~ Tempo / Rillenabstand, nur gerade auf der Piste
    if (this.cord) {
      this.cord.osc.frequency.setTargetAtTime(Math.min(600, Math.max(20, v / 0.025)), t, 0.05);
      this.cord.depth.gain.setTargetAtTime(piste * 0.08 * (1 - carve) * (1 - skid) * Math.min(1, v / 4), t, 0.08);
    }
    // Carven: Kante schneidet, lauter je stärker die Kurve und je schneller
    L.carve.g.gain.setTargetAtTime(piste * carve * Math.pow(vN, 0.85) * 0.95, t, 0.06);
    L.carve.f.frequency.setTargetAtTime(3500 + vN * 6500, t, 0.08);
    L.carve.src.playbackRate.setTargetAtTime(0.8 + vN * 0.4, t, 0.15);
    // Rutschen/Bremsen: Ski quer – rau, lautester Fahrschnee-Klang
    L.skid.g.gain.setTargetAtTime(onSnow * skid * Math.min(1, 0.25 + v / 9) * 0.75 * (1 - deep * 0.6), t, 0.035);
    L.skid.f.frequency.setTargetAtTime(1800 + Math.min(1, v / 10) * 5000, t, 0.06);
    // Tiefschnee: weich und dumpf, fast kein Zischen
    L.deep.g.gain.setTargetAtTime(deep * Math.min(1, 0.2 + v / 8) * 0.6, t, 0.08);
    L.deep.src.playbackRate.setTargetAtTime(0.8 + vN * 0.35, t, 0.2);
    // Butter: Schaufel drückt in den Schnee
    L.butter.g.gain.setTargetAtTime(butter * Math.min(1, 0.3 + v / 8) * 0.5, t, 0.05);
    // Kleidung flattert: ab ~30 km/h, in der Luft deutlicher
    const flut = Math.max(0, (v - 8) / 14);
    L.flutter.g.gain.setTargetAtTime(Math.min(1, flut) * (state.air ? 0.32 : 0.14), t, 0.12);
    L.flutter.src.playbackRate.setTargetAtTime(0.8 + Math.min(1, flut) * 0.6, t, 0.2);
    // Grinden je Material
    const amp = 0.45 + Math.min(1, v / 12) * 0.4;
    const rate = 0.85 + Math.min(1, v / 14) * 0.3;
    for (const [kind, name] of [['rail', 'grindRail'], ['box', 'grindBox'], ['tube', 'grindTube']]) {
      // runter von der Rail: sehr schnell aus (nichts darf weiterlaufen)
      L[name].g.gain.setTargetAtTime(state.rail === kind ? amp : 0, t, state.rail === kind ? 0.03 : 0.012);
      L[name].src.playbackRate.setTargetAtTime(rate, t, 0.1);
    }
    // Umgebung: Publikum im Zielbereich, Liftkabel in der Nähe
    L.crowd.g.gain.setTargetAtTime((state.crowd || 0) * 0.32, t, 0.5);
    if (!this._liftRiding) L.liftHum.g.gain.setTargetAtTime((state.lift || 0) * 0.18, t, 0.5);

    // --- Einsätze, die aus dem Zustand entstehen ---
    const P = this._prev;
    // Grab: kein eigener Sound mehr (klang wie Stöcke, Wunsch des Besitzers)
    P.grab = state.air ? state.grab : null;
    // Abbremsen: die Kante greift, ein Schwall Schnee
    const br = Math.max(state.brake || 0, skid);
    if (onSnow && br > 0.55 && P.brake <= 0.55 && v > 5) this._playBuf('spray', 0.25 + Math.min(1, v / 14) * 0.4, 0.9 + Math.random() * 0.2);
    P.brake = br;
  }

  /** Absprung vom Kicker: Ski lösen sich von der Kante */
  takeoff(speed, popped) {
    if (!this._live()) return;
    const s = Math.min(1, speed / 16);
    // Skate: Ollie-Pop (Tail auf Beton); ohne Pop (über eine Kante) nur leise
    if (LINE.skate && this._playBuf('skatePop', popped ? 0.7 + s * 0.2 : 0.25, 1)) return;
    this._playBuf('lip', 0.25 + s * 0.45 + (popped ? 0.1 : 0), 1.05 - s * 0.1);
  }

  /** Bonk auf die Metallkugel: tiefes, langes Dröhnen der hohlen Stahlkugel */
  bonk(speed = 10) {
    if (!this._live()) return;
    this._playBuf('bonk', 0.55 + Math.min(1, speed / 16) * 0.35);
  }

  /** Sturz: Aufprall, danach klappern Ski und Stöcke */
  crash() {
    if (!this._live()) return;
    this._cutGrind();
    if (!this._playBuf('crash', 0.9)) { this.play('crash'); return; }
    this._playBuf('gear', 0.45, 1, null, false, 0.09 + Math.random() * 0.08);
  }

  /** Durchs Ziel: Signalhorn, das Publikum jubelt */
  finishLine() {
    if (!this._live()) return;
    if (!this.buffers) { this.play('finish'); return; }
    this._playBuf('horn', 0.5, 1, 0, true);
    this._playBuf('cheer', 0.95, 1, 0, true, 0.12);
  }

  /** Im Sessellift: Kabel summt, an jeder Stütze rattern die Rollen */
  liftRide(on, towerPass = false) {
    if (!this.ctx || !this.loopGains) return;
    const t = this.ctx.currentTime;
    this._liftRiding = on;
    this.loopGains.liftHum.g.gain.setTargetAtTime(on ? 0.16 : 0, t, 0.6);
    if (on && towerPass) this._playBuf('liftTower', 0.5);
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
      // Wind am Helm: tiefes, böiges Rauschen (kein Pfeifen) und ein breites,
      // helles Rauschen, das mit dem Tempo dazukommt
      const lowGain = (v * v * 0.34 + air * v * 0.1) * g;
      const highGain = (Math.pow(v, 2.2) * 0.2 + air * (0.04 + v * 0.08) + whoosh * (0.05 + side * 0.025)) * g;
      W.lowG.gain.setTargetAtTime(lowGain, t, 0.08);
      W.highG.gain.setTargetAtTime(highGain, t, 0.05);
      W.low.frequency.setTargetAtTime(160 + v * 220 + W.gust * 70, t, 0.1);
      W.high.frequency.setTargetAtTime(900 + v * 1500 + air * 300 + whoosh * 350 + W.gust * 300, t, 0.06);
      W.high.Q.setTargetAtTime(0.45 + v * 0.25, t, 0.2);
    });
  }

  /**
   * Landung: tiefer "Wumms" (Körper + Ski auf Schnee), kurzes Klatschen der
   * Ski und knirschender Schnee aus vielen kleinen Körnern. Je härter, desto
   * lauter und tiefer.
   */
  land(impact, deep = 0) {
    if (!this._live()) return;
    const s = Math.min(1, impact / 12);
    if (LINE.skate && this._playBuf(s > 0.5 ? 'skateLandHard' : 'skateLandSoft', 0.5 + s * 0.5, 1.02 - s * 0.08)) return;
    // im Tiefschnee: dumpfer und tiefer (Pulver schluckt die Höhen)
    if (deep > 0.3) { if (this._playBuf('landSoft', 0.4 + s * 0.4, 0.78 - s * 0.08)) return; }
    else if (this._playBuf(s > 0.55 ? 'landHard' : 'landSoft', 0.45 + s * 0.55, 1.05 - s * 0.1)) return;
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
    if (!this._live()) return;
    // Skate: Achse schlägt auf die Metallkante der Ledge (heller Metall-Klonk)
    if (LINE.skate && kind === 'box' && this._playBuf('hitRail', 0.5, 1.45)) return;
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

  /** Grind-Schleifen sofort stumm (beim Verlassen der Rail) */
  _cutGrind() {
    if (!this.loopGains) return;
    const t = this.ctx.currentTime;
    for (const n of ['grindRail', 'grindBox', 'grindTube']) {
      const g = this.loopGains[n].g.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + 0.02);
    }
  }

  /** Absprung von der Rail: kurzes Abklacken, beim Stahl ein Nachklingen */
  railOff(kind) {
    if (!this._live()) return;
    this._cutGrind();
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
    if (!this._live()) return;
    if (this._playBuf(kind === 'rail' ? 'swapRail' : 'swapBox', 0.55, kind === 'tube' ? 0.7 : 1)) return;
    this._noiseBurst({ dur: 0.09, gain: 0.12, type: 'bandpass', freq: kind === 'rail' ? 3000 : 1200, toFreq: kind === 'rail' ? 1800 : 700, q: 3 });
  }

  /**
   * Raum, in dem gefahren wird: 'hall' (Skihalle, langer Hall), 'forest'
   * (Bäume: kurze, weiche Reflexionen), 'open' (offener Berg: fast trocken).
   * Die Raumantwort wird hier berechnet (abklingendes Rauschen, Höhen
   * verschwinden schneller als Tiefen – wie Luft und Schnee sie schlucken).
   */
  setSpace(kind) {
    if (!this.ctx || !this.verb || this.space === kind) return;
    this.space = kind;
    const P = { hall: { rt: 2.6, pre: 0.03, wet: 0.3, damp: 3500 }, forest: { rt: 0.55, pre: 0.012, wet: 0.12, damp: 2500 }, open: { rt: 0.3, pre: 0.008, wet: 0.05, damp: 2000 } }[kind] || null;
    const t = this.ctx.currentTime;
    if (!P) { this.verbGain.gain.setTargetAtTime(0, t, 0.2); return; }
    const sr = this.ctx.sampleRate;
    const len = Math.ceil((P.rt * 1.2 + P.pre) * sr);
    const ir = this.ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = Math.round(P.pre * sr); i < len; i++) {
        const tt = i / sr - P.pre;
        const env = Math.exp(-6.9 * tt / P.rt);                 // −60 dB nach rt
        const fc = P.damp * Math.exp(-tt * 1.6) + 400;          // Höhen klingen schneller ab
        const a = Math.exp(-2 * Math.PI * fc / sr);
        lp = (1 - a) * (Math.random() * 2 - 1) + a * lp;
        // im Wald: einzelne frühe Reflexionen an den Stämmen
        const tap = kind === 'forest' && Math.random() < 0.0015 && tt < 0.12 ? (Math.random() - 0.5) * 6 : 0;
        d[i] = (lp + tap) * env;
      }
    }
    this.verb.buffer = ir;
    this.verbGain.gain.setTargetAtTime(P.wet, t, 0.3);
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
    if (!this._live()) return;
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
