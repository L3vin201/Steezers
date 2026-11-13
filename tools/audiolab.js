#!/usr/bin/env node
// ==========================================================================
// tools/audiolab.js – alle Spielsounds anhören und prüfen
//
//   node tools/audiolab.js [ausgabeordner]
//
// Rendert jeden Sound aus js/sfx.js als WAV (Schleifen 3x hintereinander,
// damit man die Naht hört) und misst:
//  - Spitze/Effektivwert (übersteuert? zu leise?)
//  - Schwerpunkt im Spektrum (wie hell klingt es) – verglichen mit dem
//    Bereich, den echte Aufnahmen der Situation haben
//  - Klicks an der Schleifennaht
// Ist ffmpeg da, gibt es zu jedem Sound ein Spektrogramm (PNG).
// ==========================================================================

import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { renderSfx } from '../js/sfx.js';

const SR = 48000;
const out = resolve(process.argv[2] || 'audiolab-out');
mkdirSync(out, { recursive: true });

// Erwartete Helligkeit (Spektral-Schwerpunkt in Hz) nach echten Aufnahmen.
// Grobe Bereiche aus Feldaufnahmen (Ski auf Piste, Rail-Grinds, Landungen):
//  Landung: viel Tiefbass vom Körper, Knirschen darüber  → 300–1800 Hz
//  Gleiten/Carven: Rauschen mit Schwerpunkt in den Höhen → 1500–5000 Hz
//  Rutschen: breit, rau                                  → 1200–4500 Hz
//  Tiefschnee: dumpf                                     →  150–900 Hz
//  Stahl-Rail: helle Teiltöne                            → 1000–5000 Hz
//  Kunststoff-Box: mittig, dumpfer                       →  300–1800 Hz
//  Tube (Kunststoffrohr, hohl): tief                     →  120–900 Hz
const EXPECT = {
  landSoft: [250, 1800], landHard: [200, 1600],
  hitRail: [900, 5000], hitBox: [250, 1800], hitTube: [120, 900],
  swapRail: [1200, 6000], swapBox: [400, 3000],
  pop: [300, 3000], crash: [150, 1500],
  pole: [1500, 6000], spray: [1200, 4500], grab: [200, 1800], lip: [300, 3500],
  gear: [250, 2500], cheer: [500, 2500], horn: [500, 2500], liftTower: [150, 1200],
  grindRail: [900, 5000], grindBox: [300, 1800], grindTube: [120, 900],
  snow: [1200, 4500], carve: [1500, 5500], skid: [1200, 4500], deep: [150, 900],
  butter: [600, 2800], flutter: [150, 900], crowd: [300, 1800], liftHum: [40, 400],
};

function wav(path, data) {
  const n = data.length;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  writeFileSync(path, b);
}

/** Spektral-Schwerpunkt über 2048er-Fenster (gewichtet mit Energie) */
function centroid(x) {
  const N = 2048;
  let num = 0;
  let den = 0;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let s = 0; s + N <= x.length; s += N / 2) {
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const m = re[k] * re[k] + im[k] * im[k];
      num += m * k * SR / N;
      den += m;
    }
  }
  return den > 0 ? num / den : 0;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < len / 2; j++) {
        const wr = Math.cos(a * j);
        const wi = Math.sin(a * j);
        const ur = re[i + j];
        const ui = im[i + j];
        const vr = re[i + j + len / 2] * wr - im[i + j + len / 2] * wi;
        const vi = re[i + j + len / 2] * wi + im[i + j + len / 2] * wr;
        re[i + j] = ur + vr; im[i + j] = ui + vi;
        re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi;
      }
    }
  }
}

function stats(x) {
  let peak = 0;
  let sum = 0;
  let clip = 0;
  for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v * v; if (Math.abs(v) >= 0.999) clip++; }
  return { peak, rms: Math.sqrt(sum / x.length), clip };
}

/** Sprung an der Schleifennaht im Vergleich zur typischen Sample-Differenz */
function seam(x) {
  let avg = 0;
  for (let i = 1; i < x.length; i++) avg += Math.abs(x[i] - x[i - 1]);
  avg /= x.length - 1;
  return Math.abs(x[0] - x[x.length - 1]) / (avg || 1e-9);
}

const db = (v) => (20 * Math.log10(Math.max(1e-9, v))).toFixed(1);
const t0 = Date.now();
const { one, loops } = renderSfx(SR);
const rows = [];
let bad = 0;
const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

function check(name, x, isLoop) {
  const s = stats(x);
  const c = centroid(x);
  const [lo, hi] = EXPECT[name] || [0, 1e9];
  const notes = [];
  if (s.clip > 0) notes.push(`${s.clip} Samples übersteuert`);
  if (s.peak < 0.2) notes.push('sehr leise');
  if (c < lo || c > hi) notes.push(`Klangfarbe ${c.toFixed(0)} Hz ausserhalb ${lo}–${hi}`);
  let sj = null;
  if (isLoop) { sj = seam(x); if (sj > 6) notes.push(`Naht springt (${sj.toFixed(1)}x)`); }
  if (notes.length) bad++;
  rows.push({ name, len: (x.length / SR).toFixed(2), peak: db(s.peak), rms: db(s.rms), centroid: c.toFixed(0), expect: `${lo}–${hi}`, seam: sj == null ? '' : sj.toFixed(1), ok: notes.length ? '✗ ' + notes.join('; ') : '✓' });
}

for (const [name, list] of Object.entries(one)) {
  list.forEach((x, i) => {
    if (i === 0) check(name, x, false);
    wav(join(out, `${name}-${i + 1}.wav`), x);
  });
  // alle Varianten hintereinander (mit Pause) zum Durchhören
  const gap = Math.round(0.35 * SR);
  const all = new Float32Array(list.reduce((a, x) => a + x.length + gap, 0));
  let o = 0;
  for (const x of list) { all.set(x, o); o += x.length + gap; }
  wav(join(out, `${name}.wav`), all);
}
for (const [name, x] of Object.entries(loops)) {
  check(name, x, true);
  const rep = new Float32Array(x.length * 3);
  for (let k = 0; k < 3; k++) rep.set(x, k * x.length);
  wav(join(out, `loop-${name}.wav`), rep);
}

if (hasFfmpeg) {
  for (const r of rows) {
    const src = join(out, one[r.name] ? `${r.name}.wav` : `loop-${r.name}.wav`);
    try {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-lavfi', 'showspectrumpic=s=800x300:legend=1:scale=log:fscale=log', join(out, `spec-${r.name}.png`)]);
    } catch { /* ohne Bild weiter */ }
  }
}

console.table(rows);
console.log(`${rows.length} Sounds in ${Date.now() - t0} ms → ${out}${hasFfmpeg ? ' (mit Spektrogrammen)' : ''}`);
console.log(bad ? `${bad} mit Auffälligkeiten` : 'alles im erwarteten Bereich');
process.exitCode = bad ? 1 : 0;
