// ==========================================================================
// sfx.js – Spielsounds, beim Start einmal berechnet (keine Dateien nötig)
//
// Statt Sinustönen werden die Klänge physikalisch angenähert:
//  - Metall/Kunststoff: ein kurzer Anstoss regt die Eigenschwingungen
//    (Moden) eines Rohrs oder einer Platte an, jede klingt eigen ab
//  - Schnee: hunderte winzige Knackser (Eiskristalle) über breitem Rauschen
//  - Grinden: unregelmässiges Haften und Rutschen (stick-slip) der Kanten
//    regt die Moden dauernd an, dazu Kratzen
// Jeder Klang gibt es in mehreren Varianten; beim Abspielen leicht
// verstimmt, damit nichts nach Wiederholung klingt.
// ==========================================================================

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Einfache DSP-Bausteine auf Float32Arrays */
function makeDSP(sr, seed) {
  const r = rng(seed);
  const noise = () => r() * 2 - 1;
  const D = {
    r,
    len: (sec) => Math.max(1, Math.round(sec * sr)),
    buf: (sec) => new Float32Array(D.len(sec)),
    /** Tiefpass 1. Ordnung (in-place) */
    lp(x, fc) {
      const a = Math.exp(-2 * Math.PI * fc / sr);
      let y = 0;
      for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; x[i] = y; }
      return x;
    },
    /** Hochpass 1. Ordnung (in-place) */
    hp(x, fc) {
      const a = Math.exp(-2 * Math.PI * fc / sr);
      let y = 0;
      let px = 0;
      for (let i = 0; i < x.length; i++) { y = a * (y + x[i] - px); px = x[i]; x[i] = y; }
      return x;
    },
    /** Bandpass (RBJ, konstante Spitzenverstärkung) */
    bp(x, fc, q) {
      const w = 2 * Math.PI * fc / sr;
      const al = Math.sin(w) / (2 * q);
      const b0 = al;
      const a0 = 1 + al;
      const a1 = -2 * Math.cos(w);
      const a2 = 1 - al;
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      for (let i = 0; i < x.length; i++) {
        const y = (b0 * x[i] - b0 * x2 - a1 * y1 - a2 * y2) / a0;
        x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
        x[i] = y;
      }
      return x;
    },
    /**
     * Modalbank: jede Mode ein gedämpfter Resonator (2-Pol).
     * modes: [[freq, decaySeconds, gain], …]
     */
    modal(exc, modes) {
      const out = new Float32Array(exc.length);
      for (const [f, dec, g] of modes) {
        if (f >= sr / 2.2) continue;
        const w = 2 * Math.PI * f / sr;
        const rad = Math.exp(-1 / (dec * sr));
        const c1 = 2 * rad * Math.cos(w);
        const c2 = -rad * rad;
        const k = g * (1 - rad) * 2;
        let y1 = 0;
        let y2 = 0;
        for (let i = 0; i < exc.length; i++) {
          const y = c1 * y1 + c2 * y2 + exc[i] * k;
          y2 = y1; y1 = y;
          out[i] += y;
        }
      }
      return out;
    },
    /** Rauschen mit Hüllkurve: Anstieg att, Abfall dec (Zeitkonstante) */
    noiseEnv(sec, att, dec, at = 0) {
      const x = D.buf(sec);
      const s0 = Math.round(at * sr);
      for (let i = s0; i < x.length; i++) {
        const t = (i - s0) / sr;
        const e = t < att ? t / att : Math.exp(-(t - att) / dec);
        x[i] = noise() * e;
      }
      return x;
    },
    /** Knackser (Schnee): count Körner über die Zeitspanne span, dichter am Anfang */
    crackles(sec, count, span, at = 0, bright = 1) {
      const x = D.buf(sec);
      for (let k = 0; k < count; k++) {
        const t = at + span * Math.pow(r(), 1.8);
        const s0 = Math.round(t * sr);
        const n = 6 + Math.floor(r() * 40 * (1.2 - bright * 0.5));
        const amp = (0.3 + r()) * Math.exp(-(t - at) / (span * 0.6 + 1e-3));
        for (let i = 0; i < n && s0 + i < x.length; i++) x[s0 + i] += noise() * amp * (1 - i / n);
      }
      return x;
    },
    /** auf Spitzenwert peak bringen (zum Mischen getrennt berechneter Teile) */
    norm(x, peak = 1) {
      let m = 1e-9;
      for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
      for (let i = 0; i < x.length; i++) x[i] *= peak / m;
      return x;
    },
    /** weicher Tiefpass 2. Ordnung (zweimal 1. Ordnung) */
    lp2(x, fc) { return D.lp(D.lp(x, fc), fc); },
    add(a, b, g = 1, offset = 0) {
      const o = Math.round(offset * sr);
      for (let i = 0; i < b.length && i + o < a.length; i++) a[i + o] += b[i] * g;
      return a;
    },
    /** Spitze auf peak normieren, weiches Ausblenden am Ende */
    finish(x, peak = 0.9, fade = 0.01) {
      let m = 1e-9;
      for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
      const g = peak / m;
      const f = Math.round(fade * sr);
      for (let i = 0; i < x.length; i++) {
        x[i] *= g;
        const k = x.length - i;
        if (k < f) x[i] *= k / f;
      }
      return x;
    },
    /**
     * Menschenmenge: jede Stimme ist eine Pulsfolge (Stimmbänder, f0 mit
     * Zittern und Gleiten), gruppiert nach Vokal und durch dessen Formanten
     * gefiltert. env(v, t) gibt die Lautstärke der Stimme v zur Zeit t.
     */
    voices(sec, count, env, { low = 110, high = 320, glide = 0 } = {}) {
      const VOW = [   // Formanten (Hz) und Gewichte: a, ä/e, o, ei
        [[800, 6, 1], [1250, 8, 0.6], [2600, 10, 0.25]],
        [[550, 6, 1], [1800, 9, 0.6], [2600, 10, 0.3]],
        [[500, 6, 1], [900, 7, 0.7], [2500, 10, 0.2]],
        [[650, 6, 1], [1550, 9, 0.6], [2700, 10, 0.25]],
      ];
      const groups = VOW.map(() => D.buf(sec));
      for (let v = 0; v < count; v++) {
        const g = groups[v % groups.length];
        const f0 = low * Math.pow(high / low, r());
        const vib = 4 + r() * 3;
        const vph = r() * 6;
        const gl = (r() - 0.3) * glide;
        let ph = r();
        let inc = 0;
        let e = 0;
        for (let i = 0; i < g.length; i++) {
          if ((i & 63) === 0) {                       // Hüllkurve/Tonhöhe alle 64 Samples
            const t = i / sr;
            e = env(v, t);
            inc = f0 * (1 + 0.025 * Math.sin(t * vib + vph) + gl * t) / sr;
          }
          if (e <= 0.001) continue;
          ph += inc;
          if (ph >= 1) { ph -= 1 + (r() - 0.5) * 0.04; g[i] += e; }   // Stimmbandpuls mit Zittern
        }
      }
      const outv = D.buf(sec);
      VOW.forEach((formants, k) => {
        const src = D.lp(groups[k], 3000);           // Pulse weich (Stimmlippen)
        for (const [f, q, w] of formants) D.add(outv, D.bp(Float32Array.from(src), f, q), w);
      });
      // Atem: etwas Rauschen im Gemisch
      D.norm(outv);
      // Atem und Zischlaute: wenig Rauschen, das der Stimmen-Lautstärke folgt
      const br = D.lp(D.hp(D.noiseEnv(sec, 0.001, 99), 500), 3500);
      let ev = 0;
      for (let i = 0; i < br.length; i++) { ev = Math.max(Math.abs(outv[i]), ev * 0.9995); br[i] *= ev; }
      D.add(outv, D.norm(br), 0.12);
      return outv;
    },
    /** Schleife: Ende mit dem Anfang überblenden (nahtlos) */
    loopify(x, cross = 0.12) {
      const F = Math.round(cross * sr);
      const out = new Float32Array(x.length - F);
      for (let i = 0; i < out.length; i++) out[i] = x[i];
      for (let i = 0; i < F; i++) {
        const t = i / F;
        out[i] = x[i] * t + x[out.length + i] * (1 - t);
      }
      return out;
    },
  };
  return D;
}

// Biegemoden eines Stahlrohrs (Verhältnisse etwa wie bei einem freien Stab)
const PIPE = [1, 2.76, 5.4, 8.93, 13.34, 18.64];

/**
 * Alle Sounds als Float32Arrays berechnen.
 * Rückgabe: { name: [Float32Array, …] } (Varianten) und Schleifen.
 */
export function renderSfx(sr) {
  const jobs = sfxJobs(sr);
  for (const j of jobs) j();
  return jobs.result;
}

/**
 * Dieselben Sounds als einzelne Arbeitsschritte (je eine Variante/Schleife),
 * damit der Browser sie verteilt berechnen kann, ohne zu ruckeln.
 * Nach allen Schritten liegt das Ergebnis in jobs.result.
 */
export function sfxJobs(sr) {
  const out = {};
  const jobs = [];
  const variants = (name, n, fn) => {
    out[name] = [];
    for (let i = 0; i < n; i++) jobs.push(() => { out[name][i] = fn(makeDSP(sr, name.length * 1000 + i * 77 + 1), i); });
  };

  // --- Landung: dumpfer Schlag in den Schnee + Knirschen + Ski-Klatschen ----
  for (const [name, hard] of [['landSoft', 0], ['landHard', 1]]) {
    variants(name, 6, (D) => {
      const len = 0.55 + hard * 0.25;
      const x = D.buf(len);
      // Körper: tiefes, kurzes Rauschen (Schnee verdichtet sich)
      const thud = D.lp(D.lp(D.noiseEnv(len, 0.003, 0.05 + hard * 0.05 + D.r() * 0.03), 190 + hard * 60 + D.r() * 70), 260);
      D.add(x, thud, 5.5 + hard * 3);
      // Ski klatschen flach auf (kurz, hell)
      D.add(x, D.bp(D.noiseEnv(0.06, 0.0005, 0.008), 2400, 0.9), 0.5 + hard * 0.2, 0.004);
      // zweiter Ski kommt ein paar Millisekunden später auf
      D.add(x, D.bp(D.noiseEnv(0.06, 0.0005, 0.007), 2100 + D.r() * 600, 0.9), 0.35 + hard * 0.15, 0.012 + D.r() * 0.02);
      // Knirschen: viele Körner über 0.15–0.3 s
      const cr = D.crackles(len, 160 + hard * 220, 0.18 + hard * 0.12, 0.005, 0.7);
      D.add(x, D.lp2(D.hp(cr, 800), 5500), 0.55 + hard * 0.15);
      // Rutschen nach der Landung (breites Zischen)
      D.add(x, D.lp(D.hp(D.noiseEnv(len, 0.03, 0.16 + hard * 0.1, 0.02), 700), 5000), 0.18);
      return D.finish(x, 0.95);
    });
  }

  // --- Aufsetzen auf Rail / Box / Tube -------------------------------------
  variants('hitRail', 4, (D) => {
    const len = 0.9;
    const f0 = 420 + D.r() * 140;
    const exc = D.noiseEnv(len, 0.0002, 0.0012);
    // Park-Rail ist auf Stützen verschraubt und mit Schnee belegt: klingt kurz
    // ("Klonk"), nicht wie eine Glocke
    const gains = [0.6, 1, 0.9, 0.7, 0.45, 0.3];
    const decs = [0.26, 0.22, 0.16, 0.11, 0.08, 0.05];
    const modes = PIPE.map((m, i) => [f0 * m * (1 + (D.r() - 0.5) * 0.03), decs[i], gains[i] * (1 + i * 0.6)]);
    const ring = D.norm(D.hp(D.modal(exc, modes), 300));
    const x = D.buf(len);
    D.add(x, ring, 1);
    // Aufprall der Skikante: kurzer, harter Klick + etwas Körper
    D.add(x, D.norm(D.bp(D.noiseEnv(0.05, 0.0002, 0.004), 3800, 1.2)), 0.35);
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.12, 0.001, 0.02), 300)), 0.45);
    return D.finish(x, 0.9, 0.08);
  });
  variants('hitBox', 4, (D) => {
    const len = 0.35;
    const f0 = 150 + D.r() * 40;
    const exc = D.noiseEnv(len, 0.0004, 0.004);
    const ring = D.norm(D.modal(exc, [[f0, 0.06, 1], [f0 * 1.63, 0.045, 0.7], [f0 * 2.47, 0.03, 0.5], [f0 * 3.9, 0.02, 0.35], [f0 * 6.1, 0.012, 0.25]]));
    const x = D.buf(len);
    D.add(x, ring, 1);
    D.add(x, D.norm(D.bp(D.noiseEnv(0.06, 0.0003, 0.006), 1500, 0.8)), 0.35); // Kunststoff-Klack
    D.add(x, D.norm(D.lp(D.noiseEnv(0.15, 0.001, 0.025), 250)), 0.6);
    return D.finish(x, 0.9, 0.04);
  });
  variants('hitTube', 4, (D) => {
    const len = 0.6;
    const f0 = 115 + D.r() * 25;
    const exc = D.noiseEnv(len, 0.0006, 0.005);
    // hohles Rohr: Luftsäule + Wand, tief und rund
    const ring = D.norm(D.modal(exc, [[f0, 0.22, 1], [f0 * 2.01, 0.14, 0.55], [f0 * 3.02, 0.09, 0.35], [f0 * 4.1, 0.06, 0.2]]));
    const x = D.buf(len);
    D.add(x, ring, 1);
    D.add(x, D.norm(D.lp(D.noiseEnv(0.18, 0.002, 0.03), 400)), 0.45);
    D.add(x, D.norm(D.bp(D.noiseEnv(0.04, 0.0003, 0.005), 1100, 1)), 0.12);
    return D.finish(x, 0.9, 0.06);
  });

  // --- Swap: Kanten kratzen kurz über das Material -------------------------
  for (const [name, kind] of [['swapRail', 'rail'], ['swapBox', 'box']]) {
    variants(name, 3, (D) => {
      const len = 0.22;
      const exc = D.buf(len);
      // dichte Haft-Gleit-Impulse, kurz anschwellend und abklingend
      for (let i = 0; i < exc.length; i += 20 + Math.floor(D.r() * 60)) {
        const t = i / exc.length;
        exc[i] = (D.r() - 0.5) * Math.sin(t * Math.PI) * 2;
      }
      let x;
      if (kind === 'rail') {
        const f0 = 420 + D.r() * 60;
        // Kante kreischt über den Stahl: höhere Moden stärker, dazu Schaben
        x = D.norm(D.modal(exc, PIPE.slice(0, 5).map((m, i) => [f0 * m, 0.05 / (1 + i * 0.3), 0.4 + i * 0.35])));
        D.add(x, D.norm(D.lp2(D.hp(D.noiseEnv(len, 0.03, 0.06), 2500), 7000)), 0.45);
      } else {
        x = D.bp(D.lp(exc.map((v) => v + (D.r() - 0.5) * 0.3), 3000), 900, 0.7);
      }
      return D.finish(x, 0.6, 0.05);
    });
  }

  // --- Absprung (Pop): Ski klacken, kurzer Luftzug ---------------------------
  variants('pop', 5, (D) => {
    const x = D.buf(0.3);
    // Skienden schnappen vom Schnee: gedämpfter Klack (Holzkern), nicht hell
    const fp = 1150 + D.r() * 400;
    D.add(x, D.norm(D.bp(D.noiseEnv(0.05, 0.0003, 0.005), fp, 1.4)), 0.55);
    D.add(x, D.norm(D.bp(D.noiseEnv(0.05, 0.0003, 0.004), fp * (1.12 + D.r() * 0.15), 1.4)), 0.35 + D.r() * 0.2, 0.018 + D.r() * 0.015);
    D.add(x, D.norm(D.lp(D.hp(D.noiseEnv(0.3, 0.04, 0.07), 500), 2500)), 0.18); // Schnee stäubt
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.1, 0.001, 0.02), 200)), 0.8);       // Beine drücken ab
    return D.finish(x, 0.7, 0.05);
  });

  // --- Sturz: mehrere dumpfe Aufschläge, Knirschen, Rutschen -----------------
  variants('crash', 4, (D) => {
    const len = 1.6;
    const x = D.buf(len);
    const hits = [[0, 1], [0.28 + D.r() * 0.08, 0.6], [0.52 + D.r() * 0.1, 0.4], [0.78 + D.r() * 0.1, 0.22]];
    for (const [t, g] of hits) {
      D.add(x, D.lp(D.lp(D.noiseEnv(0.3, 0.003, 0.07), 200), 240), 7 * g, t);
      D.add(x, D.lp(D.hp(D.crackles(0.4, 120, 0.2, 0, 0.6), 800), 6000), 0.5 * g, t);
    }
    D.add(x, D.lp(D.hp(D.noiseEnv(len, 0.1, 0.45, 0.15), 500), 3000), 0.28); // Rutschen im Schnee
    return D.finish(x, 0.95, 0.15);
  });

  // --- Kante greift beim Abbremsen: kurzer Schwall Schnee (Einsatz des Stopps)
  variants('spray', 4, (D) => {
    const len = 0.32;
    const x = D.lp2(D.hp(D.noiseEnv(len, 0.04, 0.07), 600), 4200);
    D.add(x, D.lp2(D.hp(D.crackles(len, 60, 0.18, 0.02, 0.7), 1200), 6000), 0.5);
    return D.finish(x, 0.5, 0.06);
  });

  // --- Grab: Handschuh schlägt auf den Ski (dumpfer Klaps + Stoffrascheln) ---
  variants('grab', 5, (D) => {
    const x = D.buf(0.25);
    // Handschuh auf Ski-Oberfläche: gedämpfter Kunststoff-Klaps
    const f0 = 380 + D.r() * 140;
    D.add(x, D.norm(D.modal(D.noiseEnv(0.25, 0.0004, 0.003), [[f0, 0.035, 1], [f0 * 1.9, 0.02, 0.5], [f0 * 3.3, 0.012, 0.3]])), 0.7);
    D.add(x, D.lp(D.noiseEnv(0.1, 0.0005, 0.012), 900), 0.9);
    // Jacke/Hose rascheln, wenn der Körper sich zusammenzieht
    D.add(x, D.lp2(D.hp(D.noiseEnv(0.25, 0.02, 0.06, 0.01), 1500), 6000), 0.25);
    return D.finish(x, 0.55, 0.04);
  });

  // --- Absprung von der Kicker-Kante: Ski lösen sich, Schnee stäubt weg -----
  variants('lip', 4, (D) => {
    const len = 0.55;
    const x = D.buf(len);
    // kurzes Abreissen am Kantenrand
    D.add(x, D.norm(D.lp2(D.hp(D.noiseEnv(len, 0.002, 0.05), 400), 3000)), 0.5);
    // Schneestaub fliegt weg (weiches Zischen, ausklingend)
    D.add(x, D.norm(D.lp2(D.hp(D.noiseEnv(len, 0.03, 0.18, 0.02), 1500), 5000)), 0.12);
    D.add(x, D.norm(D.lp2(D.hp(D.crackles(len, 140, 0.12, 0.0, 0.8), 900), 5000)), 0.25);
    // dumpfer Druck aus den Beinen und die Ski entlasten
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.14, 0.002, 0.035), 180)), 0.9);
    return D.finish(x, 0.75, 0.08);
  });

  // --- Ausrüstung beim Sturz: Ski klappern, Stöcke rasseln ------------------
  variants('gear', 4, (D) => {
    const len = 1.2;
    const x = D.buf(len);
    const knocks = 5 + Math.floor(D.r() * 4);
    for (let k = 0; k < knocks; k++) {
      const t = 0.05 + D.r() * 0.75;
      const f0 = 260 + D.r() * 260;   // Ski (Holzkern/Kunststoff): hohler Klack
      D.add(x, D.norm(D.modal(D.noiseEnv(0.25, 0.0003, 0.002), [[f0, 0.05, 1], [f0 * 2.3, 0.03, 0.6], [f0 * 4.1, 0.015, 0.3]])), 0.55 * (1 - t * 0.6), t);
      if (D.r() < 0.5) {   // Alu-Stock klingt hell
        const fp = 1700 + D.r() * 700;
        D.add(x, D.norm(D.modal(D.noiseEnv(0.3, 0.0002, 0.0008), [[fp, 0.12, 1], [fp * 2.76, 0.06, 0.5]])), 0.22 * (1 - t * 0.6), t + 0.02);
      }
    }
    return D.finish(x, 0.6, 0.15);
  });

  // --- Ziel: Publikum jubelt (viele Stimmen, Pfiffe, Klatschen) -------------
  variants('cheer', 2, (D) => {
    const len = 3.2;
    const x = D.buf(len);
    // Stimmen: ein "Jaaa!" aus vielen Kehlen – setzt versetzt ein, schwillt
    // an, klingt ab; die Tonhöhe steigt beim Rufen leicht an
    const on = [];
    const dec = [];
    for (let v = 0; v < 40; v++) { on.push(0.05 + D.r() * 0.5); dec.push(0.8 + D.r() * 1.4); }
    const crowd = D.voices(len, 40, (v, t) => {
      const u = t - on[v];
      if (u < 0) return 0;
      return Math.min(1, u / 0.12) * Math.exp(-u / dec[v]);
    }, { low: 150, high: 420, glide: 0.25 });
    D.add(x, D.norm(crowd), 1);
    // viele Kehlen zusammen klingen vor allem rauschend: gefärbtes Rauschen,
    // das wie die Stimmen anschwillt und abklingt
    const roar = D.lp2(D.bp(D.noiseEnv(len, 0.25, 1.3, 0.08), 900, 0.5), 3500);
    D.add(x, D.norm(roar), 0.75);
    // Klatschen: viele kurze Impulse
    for (let k = 0; k < 220; k++) {
      const t = 0.1 + Math.pow(D.r(), 1.4) * 2.6;
      D.add(x, D.bp(D.noiseEnv(0.03, 0.0003, 0.004), 1600 + D.r() * 1200, 1.2), 0.14 * Math.exp(-(t - 0.1) / 1.6), t);
    }
    // ein, zwei Pfiffe
    for (let w = 0; w < 2; w++) {
      const t0 = 0.3 + D.r() * 1.2;
      const f = 2200 + D.r() * 600;
      const n = Math.round(0.45 * sr);
      const s0 = Math.round(t0 * sr);
      let wph = 0;
      for (let i = 0; i < n && s0 + i < x.length; i++) {
        const tt = i / sr;
        const u = i / n;
        const ff = f * (0.88 + 0.12 * Math.min(1, u * 5) - 0.18 * Math.max(0, u - 0.75) * 4);
        wph += ff / sr;
        const env = Math.min(1, u * 12) * Math.min(1, (1 - u) * 6);
        x[s0 + i] += (Math.sin(2 * Math.PI * wph) + (D.r() - 0.5) * 0.15) * env * 0.05;
      }
    }
    return D.finish(D.lp(D.hp(x, 180), 6000), 0.85, 0.6);
  });

  // --- Zielhorn: kurzes Signalhorn ----------------------------------------
  variants('horn', 1, (D) => {
    const len = 0.9;
    const x = D.buf(len);
    for (const [f, g] of [[440, 1], [554, 0.8], [660, 0.6]]) {
      for (let i = 0; i < x.length; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.03) * (t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.2) : 1);
        let s = 0;
        for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f * h * t) / h;   // sägezahnähnlich, wie Druckluft
        x[i] += s * env * g * 0.15;
      }
    }
    return D.finish(D.lp(x, 3000), 0.55, 0.05);
  });

  // --- Lift: Rollen an der Stütze (Kabel rattert über die Rollenbatterie) -----
  variants('liftTower', 3, (D) => {
    const len = 1.1;
    const x = D.buf(len);
    const rolls = 8 + Math.floor(D.r() * 3);
    for (let k = 0; k < rolls; k++) {
      const t = 0.05 + k * (0.075 + D.r() * 0.01);
      const f0 = 180 + D.r() * 40;
      D.add(x, D.norm(D.modal(D.noiseEnv(0.2, 0.0003, 0.002), [[f0, 0.06, 1], [f0 * 2.6, 0.03, 0.5], [f0 * 5.2, 0.015, 0.25]])), 0.5 * Math.sin(Math.PI * (k + 0.5) / rolls), t);
    }
    D.add(x, D.lp(D.noiseEnv(len, 0.1, 0.4), 220), 0.6);
    return D.finish(x, 0.55, 0.15);
  });

  // --- Schleifen ---------------------------------------------------------------
  const loops = {};
  const loop = (name, sec, fn) => { jobs.push(() => { loops[name] = fn(makeDSP(sr, name.length * 31 + 7), sec); }); };

  // Grinden auf Stahl: Haften und Rutschen (unregelmässige Impulse) regen die
  // Rohrmoden an; dazu helles Kratzen, leicht pulsierend
  loop('grindRail', 2.2, (D, sec) => {
    // echte Rail: der Skibelag/die Kante schabt über den Stahl – vor allem ein
    // helles, körniges Zischen ("ksssh"), unregelmässig rau (Haften und
    // Gleiten), dazu klingt das Rohr nur leise mit
    const L = sec + 0.12;
    const scrape = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 1400), 9500);
    // Rauheit: zufällige Mikro-Ausschläge statt regelmässigem Pulsieren
    let env = 1;
    for (let k = 0; k < scrape.length; k++) {
      if ((k & 31) === 0) env = 0.55 + 0.45 * Math.pow(D.r(), 0.6) + (D.r() < 0.02 ? 0.6 : 0);
      scrape[k] *= env;
    }
    const x = D.norm(scrape);
    const exc = D.buf(L);
    for (let i = 0; i < exc.length; i += 40 + Math.floor(D.r() * 220)) exc[i] = (D.r() - 0.5) * (0.4 + D.r());
    const f0 = 410;
    const ring = D.norm(D.modal(exc, PIPE.slice(0, 5).map((m, k) => [f0 * m * (1 + (D.r() - 0.5) * 0.01), 0.045 / (1 + k * 0.4), (1 + k * 0.5) / (1 + k * 0.25)])));
    D.add(x, ring, 0.45);   // Stahl klingt hörbar mit (klar anders als Schnee)
    // Ski vibriert auf dem Rohr: leises, tiefes Rumpeln
    D.add(x, D.norm(D.lp2(D.noiseEnv(L, 0.001, 99), 160)), 0.2);
    return D.finish(D.loopify(x), 0.7, 0);
  });
  // Box: Kunststoff – dumpfes, breites Schaben mit Rattern
  loop('grindBox', 2.2, (D, sec) => {
    // Kunststoffdeck (PE) auf einer Holzbox: weiches Gleit-Zischen, dazu
    // dumpfes Poltern der hohlen Box und kleine Unebenheiten
    const L = sec + 0.12;
    const x = D.norm(D.lp2(D.bp(D.noiseEnv(L, 0.001, 99), 1300, 0.45), 6000));
    const tick = D.buf(L);
    for (let i = 0; i < tick.length; i += 140 + Math.floor(D.r() * 700)) tick[i] = (D.r() - 0.5) * 3;
    D.add(x, D.norm(D.modal(tick, [[150, 0.05, 1], [240, 0.04, 0.6], [410, 0.025, 0.4]])), 0.45);
    let env = 1;
    for (let k = 0; k < x.length; k++) { if ((k & 63) === 0) env = 0.75 + 0.25 * D.r(); x[k] *= env; }
    return D.finish(D.loopify(x), 0.65, 0);
  });
  // Tube: hohles Rumpeln
  loop('grindTube', 2.2, (D, sec) => {
    const exc = D.buf(sec + 0.12);
    for (let i = 0; i < exc.length; i += 60 + Math.floor(D.r() * 260)) exc[i] = (D.r() - 0.5) * 1.5;
    const x = D.norm(D.modal(exc, [[120, 0.08, 1], [242, 0.05, 0.6], [365, 0.04, 0.35], [500, 0.03, 0.2]]));
    // Gleiten auf dem Kunststoffrohr: weiches Zischen im Vordergrund
    D.add(x, D.norm(D.lp2(D.bp(D.noiseEnv(sec + 0.12, 0.001, 99), 1100, 0.55), 5000)), 0.55);
    return D.finish(D.loopify(x), 0.65, 0);
  });
  // Ski auf präpariertem Schnee: breites "Schhh" (Belag gleitet), feines,
  // dichtes Knirschen der Kristalle und tiefes Rumpeln (Ski vibriert auf den
  // kleinen Unebenheiten). Kein Ton, nur Geräusch.
  loop('snow', 2.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 300), 6500);
    const even = D.buf(L);
    for (let k = 0; k < L * 1400; k++) {
      const s0 = Math.floor(D.r() * even.length);
      const n = 5 + Math.floor(D.r() * 24);
      const amp = 0.2 + D.r() * D.r() * 1.6;
      for (let i = 0; i < n && s0 + i < even.length; i++) even[s0 + i] += (D.r() * 2 - 1) * amp * (1 - i / n);
    }
    D.add(x, D.lp2(D.hp(even, 1500), 7500), 0.4);
    // Rumpeln 40–150 Hz, langsam schwankend (Unebenheiten)
    const rum = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 40), 150);
    for (let i = 0; i < rum.length; i++) rum[i] *= 0.6 + 0.4 * Math.sin(i / sr * 2 * Math.PI * 0.7) ** 2;
    D.add(x, D.norm(rum), 0.22);
    return D.finish(D.loopify(x), 0.6, 0);
  });

  // Carven: die Kante schneidet – gerichtetes, dichtes Zischen mit feinem
  // Rattern (Ski-Vibration ~ 60–120 Hz), heller als Gleiten
  loop('carve', 2.0, (D, sec) => {
    const n = D.noiseEnv(sec + 0.12, 0.001, 99);
    const x = D.lp2(D.bp(n, 2100, 0.9), 7000);
    const rumble = D.lp2(D.noiseEnv(sec + 0.12, 0.001, 99), 140);
    D.add(x, rumble, 2.2);
    // Kante rattert leicht (unregelmässig, 25–45 Hz)
    let ph = 0;
    let fr = 30;
    for (let i = 0; i < x.length; i++) {
      if ((i & 255) === 0) fr = 25 + D.r() * 20;
      ph += 2 * Math.PI * fr / sr;
      x[i] *= 0.82 + 0.18 * Math.sin(ph);
    }
    const cr = D.buf(sec + 0.12);
    for (let k = 0; k < (sec + 0.12) * 600; k++) {
      const s0 = Math.floor(D.r() * cr.length);
      const len = 4 + Math.floor(D.r() * 18);
      const a = 0.4 + D.r();
      for (let i = 0; i < len && s0 + i < cr.length; i++) cr[s0 + i] += (D.r() * 2 - 1) * a * (1 - i / len);
    }
    D.add(x, D.lp2(D.hp(cr, 2500), 9000), 0.25);
    return D.finish(D.loopify(x), 0.6, 0);
  });
  // Rutschen/Bremsen: Kante kratzt quer, Eis- und Schneebrocken fliegen weg –
  // breit, rau, mit unregelmässigem Rattern (Haften und Gleiten der Kante)
  loop('skid', 2.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 180), 3800);
    // Rattern: die Kante haftet und rutscht – Lautstärke springt unregelmässig
    let env = 1;
    let next = 0;
    for (let i = 0; i < x.length; i++) {
      if (i >= next) { env = 0.55 + 0.45 * D.r(); next = i + Math.floor(sr / (16 + D.r() * 22)); }
      x[i] *= env;
    }
    // Brocken: viele kräftige Körner
    const ch = D.buf(L);
    for (let k = 0; k < L * 1400; k++) {
      const s0 = Math.floor(D.r() * ch.length);
      const len = 10 + Math.floor(D.r() * 60);
      const a = 0.3 + D.r() * 1.2;
      for (let i = 0; i < len && s0 + i < ch.length; i++) ch[s0 + i] += (D.r() * 2 - 1) * a * (1 - i / len);
    }
    D.add(x, D.lp2(D.hp(ch, 700), 5000), 0.35);
    D.add(x, D.lp2(D.noiseEnv(L, 0.001, 99), 220), 3.0);   // Körper
    return D.finish(D.loopify(x), 0.7, 0);
  });
  // Tiefschnee neben der Piste: weich, dumpf, "whumpf"-artig wogend
  loop('deep', 2.4, (D, sec) => {
    const L = sec + 0.12;
    const x = D.lp2(D.noiseEnv(L, 0.001, 99), 700);
    for (let i = 0; i < x.length; i++) x[i] *= 0.6 + 0.4 * Math.sin(i / sr * 2 * Math.PI * 1.25) ** 2;
    D.add(x, D.lp2(D.hp(D.crackles(L, 300, L, 0, 0.4), 600), 2500), 0.12);
    return D.finish(D.loopify(x), 0.6, 0);
  });
  // Butter: Schaufel/Ende presst Schnee – gedrücktes Quietschen und Schieben
  loop('butter', 2.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 300), 3200);
    // Quietschen kalter Schnee: kurze, tonal gefärbte Körner um 1–2 kHz
    const sq = D.buf(L);
    for (let i = 0; i < sq.length; i += 300 + Math.floor(D.r() * 900)) sq[i] = (D.r() - 0.5) * 2;
    D.add(x, D.norm(D.modal(sq, [[1250, 0.012, 1], [1900, 0.009, 0.6], [2600, 0.006, 0.3]])), 0.35);
    return D.finish(D.loopify(x), 0.55, 0);
  });
  // Jacke flattert im Fahrtwind (in der Luft und bei hohem Tempo)
  loop('flutter', 2.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 120), 1100);
    // Stoff schlägt unregelmässig (jeder Schlag anders stark und lang),
    // nicht im festen Takt – sonst klingt es nach Rotor
    let ph = 0;
    let f = 12;
    let a = 1;
    for (let i = 0; i < x.length; i++) {
      const prev = ph;
      ph += 2 * Math.PI * f / sr;
      if (Math.floor(ph / (2 * Math.PI)) !== Math.floor(prev / (2 * Math.PI))) { f = 7 + D.r() * 12; a = 0.3 + D.r() * 0.9; }
      x[i] *= 0.3 + 0.7 * a * Math.pow(Math.max(0, Math.sin(ph)), 4);
    }
    return D.finish(D.loopify(x), 0.6, 0);
  });
  // Publikum in der Ferne: Gemurmel mit gelegentlichem Aufjohlen
  loop('crowd', 4.0, (D, sec) => {
    const L = sec + 0.12;
    // Leute reden durcheinander: Silben (an/aus), Sätze mit Pausen
    const rate = [];
    const off = [];
    const talk = [];
    for (let v = 0; v < 24; v++) { rate.push(3 + D.r() * 3); off.push(D.r() * 10); talk.push(1.5 + D.r() * 3); }
    const x = D.voices(L, 24, (v, t) => {
      const sentence = Math.sin((t + off[v]) * Math.PI / talk[v]) > -0.3 ? 1 : 0;
      return sentence * Math.max(0, Math.sin((t + off[v]) * rate[v] * Math.PI)) ** 2;
    }, { low: 100, high: 260 });
    // aus der Ferne hört man vor allem das Rauschen vieler Stimmen: gefärbtes
    // Rauschen mit Silben-Rhythmus (macht das Gemurmel weich statt summend)
    const bab = D.lp2(D.bp(D.noiseEnv(L, 0.001, 99), 650, 0.5), 2200);
    let e = 0.5;
    for (let i = 0; i < bab.length; i++) {
      if ((i & 511) === 0) e = 0.35 + 0.65 * D.r();
      bab[i] *= e;
    }
    D.norm(x);
    D.add(x, D.norm(D.lp(bab, 1600)), 0.8);
    // Entfernung: Höhen weg, etwas Hall-Brei
    return D.finish(D.loopify(D.lp2(D.hp(x, 180), 2600), 0.3), 0.6, 0);
  });
  // Sessellift: das Seil läuft rauschend über die Rollen, der Sitz schwingt
  // und knarzt ab und zu (Holz/Metall), kein elektrisches Brummen
  loop('liftHum', 4.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.norm(D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 50), 260));
    for (let i = 0; i < x.length; i++) x[i] *= 0.7 + 0.3 * Math.sin(i / sr * 2 * Math.PI * 0.45) ** 2;
    D.add(x, D.norm(D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 900), 2500)), 0.06);   // Seil zischt leise
    for (let c = 0; c < 2; c++) {   // Knarzen: kurzes, gleitendes Quietschen
      const t0 = 0.4 + D.r() * (sec - 1);
      const f = 380 + D.r() * 260;
      const n = Math.round((0.18 + D.r() * 0.15) * sr);
      const s0 = Math.round(t0 * sr);
      let ph = 0;
      for (let i = 0; i < n && s0 + i < x.length; i++) {
        const u = i / n;
        ph += (f * (1 - 0.15 * u)) / sr;
        const saw = (ph % 1) * 2 - 1;
        x[s0 + i] += saw * Math.sin(Math.PI * u) * (0.6 + 0.4 * D.r()) * 0.08;
      }
    }
    return D.finish(D.loopify(D.lp(x, 3000)), 0.5, 0);
  });

  // --- Neu: Bonk auf die grosse Metallkugel (hohle Stahlkugel, tief und lang) ---
  variants('bonk', 4, (D) => {
    const len = 1.6;
    const f0 = 150 + D.r() * 40;
    const exc = D.noiseEnv(len, 0.0003, 0.0015);
    // Kugelschale: unharmonische Moden, tiefe klingen lang
    const SH = [1, 1.59, 2.14, 2.65, 3.16, 3.65, 4.15, 5.2];
    const modes = SH.map((m, i) => [f0 * m * (1 + (D.r() - 0.5) * 0.02), 1.1 / (1 + i * 0.55), 1 / (1 + i * 0.25)]);
    const x = D.norm(D.modal(exc, modes));
    D.add(x, D.norm(D.bp(D.noiseEnv(0.05, 0.0002, 0.003), 3200, 1)), 0.4);   // Ski-Kante trifft
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.15, 0.001, 0.025), 220)), 0.5);       // Wumms
    return D.finish(x, 0.85, 0.2);
  });

  // --- Neu: Stockeinsatz beim Anschieben (Spitze sticht in den Schnee) ------
  variants('pole', 5, (D) => {
    const len = 0.18;
    const x = D.buf(len);
    D.add(x, D.lp2(D.hp(D.crackles(len, 50, 0.05, 0, 0.8), 1500), 7000), 0.8);   // Schnee knirscht
    D.add(x, D.norm(D.bp(D.noiseEnv(0.03, 0.0002, 0.002), 5200 + D.r() * 1500, 2)), 0.25);   // Spitze
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.06, 0.001, 0.012), 300)), 0.4);     // Stoss
    return D.finish(x, 0.45, 0.03);
  });

  // ======================= Skateboard (Skate-Umbau) ==========================
  // Rollen auf Beton: tiefes Rumpeln der harten Räder (40–300 Hz), dazu das
  // raue Korn der Oberfläche (dichte kleine Körner 700–3000 Hz), leicht schwankend
  loop('roll', 2.0, (D, sec) => {
    const L = sec + 0.12;
    const x = D.norm(D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 40), 300));
    for (let i = 0; i < x.length; i++) x[i] *= 0.7 + 0.3 * Math.sin(i / sr * 2 * Math.PI * 1.3) ** 2;
    const grit = D.buf(L);
    for (let k = 0; k < L * 2600; k++) {
      const s0 = Math.floor(D.r() * grit.length);
      const n = 3 + Math.floor(D.r() * 10);
      const amp = 0.2 + D.r() * D.r() * 1.2;
      for (let i = 0; i < n && s0 + i < grit.length; i++) grit[s0 + i] += (D.r() * 2 - 1) * amp * (1 - i / n);
    }
    D.add(x, D.norm(D.lp2(D.hp(grit, 700), 3200)), 0.32);
    // Kugellager surren leise mit (schmaler Bereich, wird über die Abspielrate höher)
    D.add(x, D.norm(D.bp(D.noiseEnv(L, 0.001, 99), 900, 6)), 0.08);
    return D.finish(D.loopify(x), 0.6, 0);
  });
  // Fuge im Beton: vordere, dann hintere Achse – zwei kurze, dumpfe Klacks
  variants('clack', 5, (D) => {
    const len = 0.22;
    const x = D.buf(len);
    const gap = 0.045 + D.r() * 0.03;
    for (const [at, g] of [[0, 1], [gap, 0.8]]) {
      D.add(x, D.norm(D.modal(D.noiseEnv(0.12, 0.0002, 0.0015), [[160 + D.r() * 30, 0.03, 1], [420, 0.015, 0.5], [1100, 0.006, 0.3]])), 0.6 * g, at);
      D.add(x, D.norm(D.bp(D.noiseEnv(0.03, 0.0002, 0.003), 2200, 1.2)), 0.15 * g, at);
    }
    return D.finish(x, 0.55, 0.02);
  });
  // Ollie-Pop: Tail schlägt hart auf den Beton – trockener Holz-Knall mit Ahorn-Resonanz
  variants('skatePop', 5, (D) => {
    const len = 0.35;
    const x = D.buf(len);
    const f0 = 520 + D.r() * 120;
    D.add(x, D.norm(D.modal(D.noiseEnv(0.2, 0.0001, 0.0008), [[f0, 0.05, 1], [f0 * 2.3, 0.03, 0.7], [f0 * 4.1, 0.018, 0.45], [f0 * 6.8, 0.01, 0.3]])), 0.9);
    D.add(x, D.norm(D.bp(D.noiseEnv(0.03, 0.0001, 0.002), 3200, 1.1)), 0.45);   // scharfer Anschlag
    D.add(x, D.norm(D.lp2(D.noiseEnv(0.12, 0.001, 0.03), 160)), 0.5);            // Räder heben ab
    return D.finish(x, 0.85, 0.03);
  });
  // Landung: Brett klatscht flach auf, Räder schlagen auf den Beton
  for (const [name, hard] of [['skateLandSoft', 0], ['skateLandHard', 1]]) {
    variants(name, 5, (D) => {
      const len = 0.4 + hard * 0.1;
      const x = D.buf(len);
      const f0 = 300 + D.r() * 80;
      D.add(x, D.norm(D.modal(D.noiseEnv(0.25, 0.0002, 0.002), [[f0, 0.07, 1], [f0 * 2.2, 0.04, 0.6], [f0 * 3.9, 0.02, 0.35]])), 0.8 + hard * 0.2);
      D.add(x, D.norm(D.lp2(D.noiseEnv(len, 0.001, 0.05 + hard * 0.04), 220)), 0.7 + hard * 0.3);   // Räder / Körper
      D.add(x, D.norm(D.bp(D.noiseEnv(0.04, 0.0002, 0.004), 2600, 1)), 0.3, 0.008 + D.r() * 0.01);  // zweite Achse
      return D.finish(x, 0.8 + hard * 0.1, 0.03);
    });
  }
  // Grind auf der Ledge: Achse (Stahl) auf der Metallkante – helles, raues Kreischen mit Rattern
  loop('grindLedge', 2.2, (D, sec) => {
    const L = sec + 0.12;
    const x = D.norm(D.lp2(D.hp(D.noiseEnv(L, 0.001, 99), 1800), 9000));
    let env = 1;
    for (let k = 0; k < x.length; k++) {
      if ((k & 15) === 0) env = 0.5 + 0.5 * Math.pow(D.r(), 0.5);
      x[k] *= env;
    }
    const exc = D.buf(L);
    for (let i = 0; i < exc.length; i += 30 + Math.floor(D.r() * 160)) exc[i] = (D.r() - 0.5) * (0.6 + D.r());
    D.add(x, D.norm(D.modal(exc, [[1250, 0.03, 1], [2900, 0.02, 0.7], [4700, 0.012, 0.5]])), 0.4);
    D.add(x, D.norm(D.lp2(D.noiseEnv(L, 0.001, 99), 180)), 0.25);   // Beton brummt mit
    return D.finish(D.loopify(x), 0.65, 0);
  });

  jobs.result = { one: out, loops };
  return jobs;
}
