// ==========================================================================
// Ton-Mitschnitt: fährt Szenen im echten Spiel (Headless-Chromium) und
// rendert dabei den kompletten Spielton in einen OfflineAudioContext –
// Bild für Bild genau zur Physik, ohne Echtzeit. Ergebnis: WAV + MP3 je
// Szene und eine Demo mit allen Szenen hintereinander.
//
//   node tools/testdriver/sound.js [szene|all] [ausgabeordner]
//
// Braucht wie drive.js Playwright, THREE_DIR und den Spielordner auf
// http://localhost:8080. Für MP3 und Spektrogramme ffmpeg.
// ==========================================================================
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const THREE_DIR = process.env.THREE_DIR;
const URL = process.env.GAME_URL || 'http://localhost:8080/';
const which = process.argv[2] || 'all';
const out = path.resolve(process.argv[3] || 'sound-out');
fs.mkdirSync(out, { recursive: true });

const C = (o = {}) => ({ steer: 0, pitch: 0, jump: false, grab: null, respawn: false, restartHold: false, lookX: 0, lookY: 0, ...o });

// Szenen: Start (d, Tempo, Spur; finish: Meter vor dem Ziel), Abschnitte [Dauer, Eingabe]
const SCENES = {
  // Anschieben mit den Stöcken, dann laufen lassen (Gleiten, Pistenrillen)
  push: { start: { d: 12, speed: 0.5, lane: 4 }, seq: [[3.2, C({ pitch: 1 })], [2.5, C()]] },
  // S-Kurven: Carven links/rechts
  carve: { start: { d: 290, speed: 12, lane: 10 }, seq: [[0.6, C()], [1.4, C({ steer: -1 })], [1.4, C({ steer: 1 })], [1.0, C()]] },
  // Vollbremsung quer (Hockey-Stopp)
  stop: { start: { d: 290, speed: 14, lane: 10 }, seq: [[1.0, C()], [2.0, C({ pitch: -1 })], [0.8, C()]] },
  // Kicker mit Japan-Grab und Landung
  kicker: { start: { d: 150, speed: 13, lane: 0 }, seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [0.9, C({ grab: 'japan' })], [2.2, C()]] },
  // Spin mit Mute
  spin: { start: { d: 150, speed: 13, lane: 0 }, seq: [[2.4, C()], [0.3, C({ jump: true, steer: -1 })], [0.7, C({ steer: -1 })], [0.6, C({ grab: 'mute' })], [2, C()]] },
  // lange Tube am Start
  tube: { start: { d: 50, speed: 9, lane: 0 }, seq: [[6, C()]] },
  // Stahl-Rails, Transfer
  rails: { start: { d: 345, speed: 9, lane: -11 }, seq: [[5, C()]] },
  // Rail mit Swaps (Leertaste halten und drehen)
  railswap: { start: { d: 345, speed: 9, lane: -11 }, seq: [[1.1, C()], [1.6, C({ jump: true })], [0.3, C({ jump: true, steer: 1 })], [2, C({ steer: 1 })]] },
  // Butter
  butter: { start: { d: 290, speed: 9, lane: 10 }, seq: [[0.4, C()], [1.2, C({ slide: true, steer: 1, pitch: 1 })], [0.8, C()], [1.0, C({ slide: true, steer: -1, pitch: -1 })], [1.2, C()]] },
  // neben der Piste in den Tiefschnee
  deep: { start: { d: 290, speed: 12, lane: 12 }, seq: [[0.5, C()], [1.4, C({ steer: 1 })], [2.6, C()]] },
  // Sturz: Grab in die Landung gehalten
  crash: { start: { d: 150, speed: 13, lane: 0 }, seq: [[2.4, C()], [0.3, C({ jump: true })], [0.2, C()], [1.8, C({ grab: 'japan' })], [3.0, C()]] },
  // Zieleinfahrt: Publikum wird lauter, Horn, Jubel
  finish: { start: { finish: 120, speed: 14, lane: 0 }, seq: [[12, C()]] },
  // Sessellift nach oben
  lift: { lift: true, seq: [[10, C()]] },
  // Pop auf der Rail (Leertaste kurz): in der Luft darf kein Grind laufen
  railpop: { start: { d: 345, speed: 9, lane: -11 }, seq: [[1.4, C()], [0.35, C({ jump: true })], [2.5, C()]] },
  // Bonk über die Metallkugel (Timberline)
  bonk: { start: { d: 851, speed: 12, lane: 0 }, seq: [[3.5, C()]] },
  // Rail in der Skihalle (Glasshouse, mit LINE=glasshouse): Hall
  hall: { start: { d: 88, speed: 10, lane: -11 }, seq: [[6, C()]] },
};

const ORDER = ['push', 'carve', 'stop', 'kicker', 'spin', 'tube', 'rails', 'railswap', 'butter', 'deep', 'crash', 'finish', 'lift', 'bonk'];

(async () => {
  const list = which === 'all' ? ORDER : which.split(',');
  for (const n of list) if (!SCENES[n]) throw new Error(`unbekannte Szene ${n}: ${Object.keys(SCENES).join(', ')}`);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('https://cdn.jsdelivr.net/**', (r) => {
    const u = r.request().url();
    if (u.includes('supabase')) return r.fulfill({ contentType: 'application/javascript', body: 'export function createClient(){throw new Error("offline")}' });
    const m = u.match(/three@0\.160\.0\/(.*)$/);
    if (m && THREE_DIR && fs.existsSync(path.join(THREE_DIR, m[1]))) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(THREE_DIR, m[1])) });
    return r.continue();
  });
  await page.addInitScript(() => {
    try { localStorage.setItem('steezers.settings.v1', JSON.stringify({ quality: 'low', musicOn: false })); } catch (e) { /* egal */ }
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.steezers && window.steezers.menu, null, { timeout: 120000 });
  if (process.env.LINE) await page.evaluate((id) => window.steezers.menu.selectLine(id, true), process.env.LINE);
  await page.evaluate(() => window.steezers.menu.startGame());
  await page.waitForFunction(() => window.steezers.menu.inGame && !window.steezers.menu.busy, null, { timeout: 180000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(300);

  const files = [];
  for (const name of list) {
    const S = SCENES[name];
    const res = await page.evaluate(async ([S, name]) => {
      const { game, camera, audio } = window.steezers;
      const SR = 48000;
      const DT = 1 / 60;
      const total = S.seq.reduce((a, s) => a + s[0], 0) + 0.8;   // Nachklang
      const ctx = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
      audio.useOffline(ctx);
      audio.setVolumes(0.8, 0.8);
      audio.setAmbience(0.05);
      // Szene aufsetzen
      game._fadeDir = 0; game.fade = 0;
      game.paused = false;
      if (S.lift) {
        game.phase = 'run';
        game._startLift();
      } else {
        game._endLift && game._endLift();
        game.phase = 'run';
        const { LINE } = await import('/js/park.js');
        const d = S.start.finish != null ? LINE.finish - S.start.finish : S.start.d;
        game.player.reset(d, S.start.speed, S.start.lane);
        game.player.finished = false;
        game.chase.snap();
      }
      // Eingaben pro Bild
      const frames = [];
      for (const [dur, c] of S.seq) for (let k = 0; k < Math.round(dur / DT); k++) frames.push(c);
      const states = [];
      let i = 0;
      let err = null;
      const tick = () => {
        const c = i < frames.length ? frames[i] : frames[frames.length - 1];
        // Fehler im Spiel dürfen den Mitschnitt nicht anhalten (sonst wartet er ewig)
        try { game.update(DT, camera, c); } catch (e) { err = err || String(e && e.stack || e); }
        states.push(game.player.state);
        if (game.player.finished && !states.fin) { states.fin = true; states.push('ZIEL'); }
        i++;
        const next = i * DT;
        if (next < total - DT) ctx.suspend(next).then(tick).then(() => ctx.resume(), () => ctx.resume());
      };
      ctx.suspend(0).then(tick).then(() => ctx.resume());
      const buf = await ctx.startRendering();
      // 16-bit WAV
      const L = buf.getChannelData(0);
      const R = buf.getChannelData(1);
      const n = L.length;
      const ab = new ArrayBuffer(44 + n * 4);
      const v = new DataView(ab);
      const w = (o, s) => { for (let k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, SR, true);
      v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
      let peak = 0;
      let clip = 0;
      for (let k = 0; k < n; k++) {
        const a = L[k];
        const b = R[k];
        peak = Math.max(peak, Math.abs(a), Math.abs(b));
        if (Math.abs(a) >= 1 || Math.abs(b) >= 1) clip++;
        v.setInt16(44 + k * 4, Math.max(-1, Math.min(1, a)) * 32767, true);
        v.setInt16(46 + k * 4, Math.max(-1, Math.min(1, b)) * 32767, true);
      }
      let bin = '';
      const u8 = new Uint8Array(ab);
      for (let k = 0; k < u8.length; k += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000));
      return { err, wav: btoa(bin), peak, clip, states: states.join(' ').replace(/(\w+)( \1)+/g, '$1…') };
    }, [S, name]);
    const f = path.join(out, `${name}.wav`);
    fs.writeFileSync(f, Buffer.from(res.wav, 'base64'));
    files.push(f);
    if (res.err) console.log(`${name}: Fehler im Spiel: ${res.err.split('\n').slice(0, 3).join(' | ')}`);
    console.log(`${name.padEnd(9)} Spitze ${(20 * Math.log10(res.peak || 1e-9)).toFixed(1)} dBFS${res.clip ? `, ${res.clip} Samples übersteuert` : ''} | ${res.states}`);
  }
  if (errs.length) console.log('Fehler im Spiel:', errs.slice(0, 5));
  await browser.close();

  // MP3 je Szene, eine Demo mit allem, Spektrogramme
  try {
    for (const f of files) {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-b:a', '192k', f.replace(/\.wav$/, '.mp3')]);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-lavfi', 'showspectrumpic=s=900x300:legend=1:scale=log:fscale=log', f.replace(/\.wav$/, '.png')]);
    }
    if (files.length > 1) {
      const lst = path.join(out, 'list.txt');
      fs.writeFileSync(lst, files.map((f) => `file '${f}'`).join('\n'));
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-b:a', '192k', path.join(out, 'demo-alle-szenen.mp3')]);
    }
    console.log(`→ ${out}`);
  } catch (e) {
    console.log('ffmpeg fehlt oder Fehler:', e.message);
  }
})();
