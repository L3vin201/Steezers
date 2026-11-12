// ==========================================================================
// Performance-Messung: Spiellogik pro Bild (ohne Grafikkarte), aufgeteilt
// in Teile, dazu Zeichenaufrufe/Dreiecke der Szene.
//
//   node tools/testdriver/perf.js [fps]     (fps = simulierte Bildrate, Standard 60)
//
// Gleiche Voraussetzungen wie drive.js (THREE_DIR, Server auf :8080).
// ==========================================================================
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const THREE_DIR = process.env.THREE_DIR;
const FPS = +(process.argv[2] || 60);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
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
    try { localStorage.setItem('steezers.settings.v1', JSON.stringify({ quality: process.env ? 'mid' : 'mid', musicOn: false, master: 0 })); } catch (e) { /* egal */ }
  });
  await page.goto(process.env.GAME_URL || 'http://localhost:8080/');
  await page.waitForFunction(() => window.steezers && window.steezers.menu, null, { timeout: 120000 });
  await page.evaluate(() => window.steezers.menu.startGame());
  await page.waitForFunction(() => window.steezers.menu.inGame && !window.steezers.menu.busy, null, { timeout: 180000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });

  const result = await page.evaluate(async (fps) => {
    const { game, camera, renderer, scene, park } = window.steezers;
    const p = game.player;
    // Zeitmessung einzelner Teile (Methoden umwickeln)
    const T = {};
    const wrap = (obj, name, label) => {
      const f = obj[name];
      if (!f) return;
      obj[name] = function (...a) {
        const t0 = performance.now();
        const r = f.apply(this, a);
        T[label] = (T[label] || 0) + performance.now() - t0;
        return r;
      };
    };
    wrap(p, '_updateVisual', 'visual (Körper)');
    wrap(p, '_grabIK', '  davon Grab-IK');
    wrap(p, '_blendPose', '  davon Pose');
    wrap(p, 'groundAt', 'Boden-Abfrage');
    wrap(p, '_tryLockRail', 'Rail-Suche');
    wrap(game.chase, 'update', 'Kamera');
    wrap(game.hud, 'update', 'HUD');
    wrap(game.tracks, 'update', 'Spuren');
    wrap(game.replay, 'record', 'Replay');
    if (park.update) wrap(park, 'update', 'Park (Bäume/LOD)');
    const C = (o = {}) => ({ steer: 0, pitch: 0, jump: false, grab: null, respawn: false, restartHold: false, lookX: 0, lookY: 0, ...o });
    const scenes = {
      fahren: { d: 290, lane: 8, speed: 11, seq: [[60, C({ steer: -1 })], [60, C({ steer: 1 })]] },
      kicker: { d: 150, lane: 0, speed: 13, seq: [[144, C()], [18, C({ jump: true })], [10, C()], [50, C({ grab: 'mute' })], [60, C()]] },
      rails: { d: 345, lane: -11, speed: 9, seq: [[240, C()]] },
    };
    const out = {};
    const dt = 1 / fps;
    for (const [name, sc] of Object.entries(scenes)) {
      game.phase = 'run'; game._fadeDir = 0; game.fade = 0;
      p.reset(sc.d, sc.speed, sc.lane);
      game.chase.snap();
      for (const k of Object.keys(T)) delete T[k];
      let frames = 0;
      let total = 0;
      let worst = 0;
      let worstParts = {};
      let worstAt = 0;
      let worstState = '';
      for (const [n, c] of sc.seq) {
        for (let i = 0; i < n; i++) {
          const snap = { ...T };
          const t0 = performance.now();
          game.update(dt, camera, c);
          park.update && park.update(dt, 0, camera.position);
          const ms = performance.now() - t0;
          total += ms; frames++;
          if (ms > worst) {
            worst = ms;
            worstParts = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v - (snap[k] || 0)]).filter(([, v]) => v > 0.3));
            worstAt = frames;
            worstState = p.state;
          }
        }
      }
      out[name] = { worstParts, worstAt, worstState, avg: total / frames, worst, parts: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v / frames])) };
    }
    renderer.info.autoReset = true;
    renderer.render(scene, camera);
    out.render = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    return out;
  }, FPS);

  for (const [name, r] of Object.entries(result)) {
    if (name === 'render') continue;
    console.log(`\n== ${name}: ${r.avg.toFixed(2)} ms pro Bild (schlimmstes ${r.worst.toFixed(1)} ms in Bild ${r.worstAt}, ${r.worstState}: ${Object.entries(r.worstParts).map(([k, v]) => `${k.trim()} ${v.toFixed(1)}`).join(', ') || 'kein Teil > 0.3 ms'}) bei ${FPS} fps`);
    for (const [k, v] of Object.entries(r.parts).sort((a, b) => b[1] - a[1])) console.log(`   ${k.padEnd(20)} ${v.toFixed(2)} ms`);
  }
  console.log(`\nSzene: ${result.render.calls} Zeichenaufrufe, ${(result.render.triangles / 1000).toFixed(0)}k Dreiecke, ${result.render.geometries} Geometrien, ${result.render.textures} Texturen`);
  if (errs.length) console.log('Fehler:\n' + errs.join('\n'));
  await browser.close();
})();
