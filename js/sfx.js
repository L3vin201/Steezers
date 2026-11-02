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
  const out = {};
  const variants = (name, n, fn) => { out[name] = Array.from({ length: n }, (_, i) => fn(makeDSP(sr, name.length * 1000 + i * 77 + 1), i)); };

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
    const f0 = 470 + D.r() * 110;
    const exc = D.noiseEnv(len, 0.0002, 0.0012);
    const gains = [0.5, 1, 0.95, 0.75, 0.5, 0.3];
    const decs = [0.55, 0.5, 0.38, 0.27, 0.18, 0.12];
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
    const ring = D.modal(exc, [[f0, 0.06, 1], [f0 * 1.63, 0.045, 0.7], [f0 * 2.47, 0.03, 0.5], [f0 * 3.9, 0.02, 0.35], [f0 * 6.1, 0.012, 0.25]]);
    const x = D.buf(len);
    D.add(x, ring, 1);
    D.add(x, D.bp(D.noiseEnv(0.06, 0.0003, 0.006), 1500, 0.8), 0.45); // Kunststoff-Klack
    D.add(x, D.lp(D.noiseEnv(0.15, 0.001, 0.025), 250), 2.4);
    return D.finish(x, 0.9, 0.04);
  });
  variants('hitTube', 4, (D) => {
    const len = 0.6;
    const f0 = 115 + D.r() * 25;
    const exc = D.noiseEnv(len, 0.0006, 0.005);
    const ring = D.modal(exc, [[f0, 0.22, 1], [f0 * 2.01, 0.14, 0.55], [f0 * 3.02, 0.09, 0.35], [f0 * 4.1, 0.06, 0.2]]);
    const x = D.buf(len);
    D.add(x, ring, 1);
    D.add(x, D.lp(D.noiseEnv(0.18, 0.002, 0.03), 400), 1.6);
    D.add(x, D.bp(D.noiseEnv(0.04, 0.0003, 0.005), 1100, 1), 0.25);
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
        x = D.norm(D.modal(exc, PIPE.slice(0, 5).map((m, i) => [f0 * m, 0.05 / (1 + i * 0.3), 1 / (1 + i * 0.3)])));
        D.add(x, D.norm(D.lp2(D.hp(D.noiseEnv(len, 0.03, 0.06), 2500), 6000)), 0.12);
      } else {
        x = D.bp(D.lp(exc.map((v) => v + (D.r() - 0.5) * 0.3), 3000), 900, 0.7);
      }
      return D.finish(x, 0.6, 0.05);
    });
  }

  // --- Absprung (Pop): Ski klacken, kurzer Luftzug ---------------------------
  variants('pop', 5, (D) => {
    const x = D.buf(0.3);
    const fp = 2300 + D.r() * 700;
    D.add(x, D.bp(D.noiseEnv(0.05, 0.0003, 0.005), fp, 1.4), 0.9);
    D.add(x, D.bp(D.noiseEnv(0.05, 0.0003, 0.004), fp * (1.12 + D.r() * 0.15), 1.4), 0.6 + D.r() * 0.3, 0.018 + D.r() * 0.015);
    D.add(x, D.lp(D.hp(D.noiseEnv(0.3, 0.04, 0.07), 500), 2500), 0.35); // Schnee stäubt
    D.add(x, D.lp(D.noiseEnv(0.1, 0.001, 0.02), 200), 1.2);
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

  // --- Schleifen ---------------------------------------------------------------
  const loops = {};
  const loop = (name, sec, fn) => { loops[name] = fn(makeDSP(sr, name.length * 31 + 7), sec); };

  // Grinden auf Stahl: Haften und Rutschen (unregelmässige Impulse) regen die
  // Rohrmoden an; dazu helles Kratzen, leicht pulsierend
  loop('grindRail', 2.2, (D, sec) => {
    const exc = D.buf(sec + 0.12);
    let i = 0;
    while (i < exc.length) {
      exc[i] = (D.r() - 0.5) * (0.5 + D.r());
      i += 30 + Math.floor(D.r() * 160);
    }
    const f0 = 410;
    const x = D.norm(D.modal(exc, PIPE.slice(0, 5).map((m, k) => [f0 * m * (1 + (D.r() - 0.5) * 0.01), 0.09 / (1 + k * 0.4), (1 + k * 0.5) / (1 + k * 0.25)])));
    const scrape = D.hp(D.noiseEnv(exc.length / D.len(1), 0.001, 99), 2000);
    for (let k = 0; k < scrape.length; k++) scrape[k] *= 0.5 + 0.5 * Math.sin(k / D.len(1) * 2 * Math.PI * 23 + Math.sin(k / D.len(1) * 7) * 2);
    D.add(x, D.norm(D.lp2(scrape, 6000)), 0.12);
    return D.finish(D.loopify(x), 0.7, 0);
  });
  // Box: Kunststoff – dumpfes, breites Schaben mit Rattern
  loop('grindBox', 2.2, (D, sec) => {
    const n = D.noiseEnv(sec + 0.12, 0.001, 99);
    const x = D.lp(D.bp(Float32Array.from(n), 650, 0.6), 2600);
    const tick = D.buf(sec + 0.12);
    for (let i = 0; i < tick.length; i += 120 + Math.floor(D.r() * 500)) tick[i] = (D.r() - 0.5) * 3;
    const thk = D.modal(tick, [[170, 0.03, 1], [280, 0.025, 0.6], [460, 0.02, 0.4]]);
    D.add(x, thk, 0.8);
    for (let k = 0; k < x.length; k++) x[k] *= 0.75 + 0.25 * Math.sin(k / D.len(1) * 2 * Math.PI * 11);
    return D.finish(D.loopify(x), 0.65, 0);
  });
  // Tube: hohles Rumpeln
  loop('grindTube', 2.2, (D, sec) => {
    const exc = D.buf(sec + 0.12);
    for (let i = 0; i < exc.length; i += 60 + Math.floor(D.r() * 260)) exc[i] = (D.r() - 0.5) * 1.5;
    const x = D.modal(exc, [[120, 0.12, 1], [242, 0.08, 0.6], [365, 0.06, 0.35], [500, 0.04, 0.2]]);
    D.add(x, D.lp(D.bp(D.noiseEnv(sec + 0.12, 0.001, 99), 900, 0.7), 2500), 0.15);
    return D.finish(D.loopify(x), 0.65, 0);
  });
  // Ski auf Schnee: breites Rauschen mit feinem Knistern (Kristalle)
  loop('snow', 2.0, (D, sec) => {
    const x = D.lp2(D.hp(D.noiseEnv(sec + 0.12, 0.001, 99), 350), 3800);
    // gleichmässig verteiltes Knistern (einzelne kurze Körner)
    const even = D.buf(sec + 0.12);
    for (let k = 0; k < (sec + 0.12) * 900; k++) {
      const s0 = Math.floor(D.r() * even.length);
      const n = 6 + Math.floor(D.r() * 30);
      const amp = 0.3 + D.r();
      for (let i = 0; i < n && s0 + i < even.length; i++) even[s0 + i] += (D.r() * 2 - 1) * amp * (1 - i / n);
    }
    D.add(x, D.lp2(D.hp(even, 1200), 6000), 0.35);
    return D.finish(D.loopify(x), 0.6, 0);
  });

  return { one: out, loops };
}
