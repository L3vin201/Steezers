// ==========================================================================
// Test-Fahrer: fährt Szenen im echten Spiel (Headless-Chromium), ohne Grafik-
// Schleife. Misst pro Physikschritt Zustand, Tempo und Pose und macht Bilder
// aus mehreren Blickwinkeln (Verfolger, seitlich, von vorne).
//
//   node tools/testdriver/drive.js <szene> [ausgabeordner]
//
// Szenen stehen unten in SCENES. Braucht Playwright und three@0.160.0 lokal
// (THREE_DIR=…/node_modules/three), weil das CDN nicht immer erreichbar ist.
// Der Spielordner muss auf http://localhost:8080 laufen (python3 -m http.server 8080).
// ==========================================================================
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const THREE_DIR = process.env.THREE_DIR;
const URL = process.env.GAME_URL || 'http://localhost:8080/';
const scene = process.argv[2] || 'skatepush';
const out = path.resolve(process.argv[3] || `testdriver-out/${scene}`);
fs.mkdirSync(out, { recursive: true });

// Eingaben: steer -1..1 (rechts +), pitch -1..1 (W +), jump bool, grab
const C = (o = {}) => ({ steer: 0, pitch: 0, jump: false, grab: null, respawn: false, restartHold: false, lookX: 0, lookY: 0, ...o });

// Eine Szene: Start (d, Tempo, Spur), dann Abschnitte mit Dauer und Eingabe.
// shots: Zeitpunkte (s ab Start) und Kamera für Bilder.
const SCENES = {
  // Skate-Spiel: Hill Street (Kerbside), Start-Platz rechts – anschieben und rollen
  skatepush: {
    start: { d: -12, speed: 1, lane: 3.5, switch: process.env.SWITCH === '1' },
    seq: [[6, C({ pitch: 1 })], [6, C()]],
    shots: [[0.32, 'side'], [0.32, 'f34'], [2.5, 'chase'], [2.5, 'front'], [7, 'chase'], [11, 'f34']],
  },
  // Skate: Flip-Trick nach dem Ollie (FLIP=mute|japan|safety|tail|cross)
  skateflip: {
    start: { d: -12, speed: 7, lane: 3.5 },
    seq: [[0.45, C({ jump: true })], [0.05, C()], [0.12, C({ grab: process.env.FLIP || 'mute' })], [1.4, C()]],
    shots: [[0.6, 'side'], [0.68, 'side'], [0.76, 'side'], [0.84, 'side'], [0.68, 'f34'], [0.76, 'f34']],
  },
  // Skate: Ollie auf die Flat Bar (Hill Street: d 21, x −2.5)
  skaterail: {
    start: { d: +(process.env.D || 17.2), speed: +(process.env.SPEED || 5.5), lane: +(process.env.LANE || -2.5) },
    seq: [[+(process.env.JT || 0.5), C({ jump: true })], [+(process.env.T || 5), C()]],
    shots: process.env.SHOTS ? JSON.parse(process.env.SHOTS) : [[1.6, 'side'], [1.6, 'f34'], [2.4, 'chase']],
  },
  // Skate: auf die Long Curb (Hill Street: d 13, Kante x −6.72) ollien und grinden
  skateledge: {
    start: { d: 9.57, speed: 5.5, lane: -6.72 },
    seq: [[0.5, C({ jump: true })], [4.5, C()]],
    shots: [[1.5, 'side'], [1.5, 'f34'], [1.8, 'chase']],
  },
  // Skate: ohne Ollie in die Ledge fahren (darf nicht hochfliegen)
  skateledgehit: {
    start: { d: 10, speed: 6, lane: -6.9 },
    seq: [[2.5, C()]],
    shots: [[1.4, 'side']],
  },
  // Skate: nur rollen (Fahrhaltung ohne Push), aus allen Richtungen
  skatecruise: {
    start: { d: -12, speed: 6, lane: 3.5, switch: process.env.SWITCH === '1' },
    seq: [[0.8, C()], [0.8, C({ steer: process.env.STEER ? +process.env.STEER : 0 })], [0.6, C()]],
    shots: [[0.7, 'front'], [0.7, 'side'], [0.7, 'back'], [0.7, 'f34'], [1.5, 'chase'], [1.5, 'front']],
  },
  // Skate: Sturz (Ragdoll) bei Tempo, direkt ausgelöst; danach aufstehen
  skatebail: {
    start: { d: -12, speed: 7, lane: 3.5, crash: true },
    seq: [[3.4, C()]],
    shots: process.env.SHOTS ? JSON.parse(process.env.SHOTS) : [[0.15, 'side'], [0.35, 'side'], [0.6, 'side'], [1.0, 'f34'], [1.6, 'chase'], [2.4, 'f34'], [3.3, 'chase']],
  },
  // Skate: absteigen (G), Board unter dem Arm, gehen, rennen, kurve, wieder aufsteigen
  skatewalk: {
    start: { d: -12, speed: 4, lane: 3.5, switch: process.env.SWITCH === '1' },
    seq: [[0.3, C()], [0.05, C({ carryTap: true })], [1.0, C()], [2.0, C({ pitch: 1 })], [1.5, C({ pitch: 1, slide: true })],
      [0.8, C({ pitch: 1, slide: true, steer: 1 })], [0.05, C({ pitch: 1, carryTap: true })], [2, C()]],
    shots: process.env.SHOTS ? JSON.parse(process.env.SHOTS) : [[0.35, 'side'], [0.5, 'side'], [0.65, 'side'], [0.8, 'side'], [1.0, 'f34'], [2.2, 'side'], [3.0, 'f34'], [4.5, 'side'], [5.2, 'front'], [5.75, 'side'], [5.95, 'side'], [6.3, 'chase']],
  },
  // Skate: aus 1.6 m quer gedreht aufkommen (Sturz seitlich)
  skatebailair: {
    start: { d: -12, speed: 7, lane: 3.5, drop: { h: 1.6, spin: 1.6 } },
    seq: [[3.2, C()]],
    shots: [[0.45, 'side'], [0.7, 'side'], [1.0, 'f34'], [1.6, 'f34'], [2.6, 'chase']],
  },
  // Skate: Backflip-Tempo (aus H m Höhe, PITCH halten) – wie weit dreht man in der Luft
  skatebackflip: {
    start: { d: -12, speed: 6, lane: 3.5, drop: { h: +(process.env.H || 4), spin: 0 } },
    seq: [[+(process.env.HOLD || 0.6), C({ pitch: +(process.env.PITCH || -1) })], [2.5, C()]],
    shots: [[0.3, 'side'], [0.6, 'side'], [0.9, 'side']],
  },
  // Hill Street: ganze Line ohne Eingabe hinunterrollen (LANE, T) – Tempo, Stürze, Hängenbleiben
  skatehill: {
    start: { d: -6, speed: 3, lane: +(process.env.LANE || 3.5) },
    seq: [[+(process.env.T || 75), C()]],
    shots: [[10, 'chase'], [25, 'chase'], [40, 'chase'], [55, 'chase'], [70, 'chase']],
  },
  // Skate: Line aus zwei Flips (HUD: Verlauf, Line-Ring, Bonus nach Ablauf)
  skateline: {
    start: { d: -12, speed: 7, lane: 3.5 },
    seq: [[0.45, C({ jump: true })], [0.05, C()], [0.12, C({ grab: 'mute' })], [1.2, C()],
      [0.45, C({ jump: true })], [0.05, C()], [0.12, C({ grab: 'japan' })], [1.2, C()], [3.6, C()]],
    shots: [[1.5, 'chase'], [3.0, 'chase'], [4.0, 'chase'], [6.9, 'chase']],
  },
  // Hill Street: an die Quarterpipe unten und fakie zurück (SPEED, JUMP=1 = Ollie an der Kante,
  // OUT=1 = mit W: Ollie raus aufs Deck)
  skateqp: {
    start: { d: 382, speed: +(process.env.SPEED || 5.5), lane: 0 },
    seq: process.env.JUMP ? [[+(process.env.JUMP), C()], [0.3, C({ jump: true, pitch: process.env.OUT ? 1 : 0 })], [4, C()]] : [[4.5, C()]],
    shots: [[0.9, 'side'], [1.3, 'side'], [1.7, 'side'], [2.1, 'side'], [3.2, 'chase']],
  },
  // Hill Street: die Seven Stair hinunter rollen (D, LANE, SPEED, T)
  skatestairs: {
    start: { d: +(process.env.D || 52), speed: +(process.env.SPEED || 6), lane: +(process.env.LANE || -4) },
    seq: [[+(process.env.T || 4), C()]],
    shots: process.env.SHOTS ? JSON.parse(process.env.SHOTS) : [[1.2, 'side'], [1.5, 'side'], [1.8, 'chase'], [3, 'chase']],
  },
  // Skate: Ollie auf flachem Beton
  skateollie: {
    start: { d: -12, speed: 7, lane: 3.5 },
    seq: [[0.4, C({ jump: true })], [1.6, C()]],
    shots: [[0.55, 'side'], [0.7, 'side'], [0.7, 'f34']],
  },
};

(async () => {
  const S = SCENES[scene];
  if (!S) throw new Error(`unbekannte Szene ${scene}: ${Object.keys(SCENES).join(', ')}`);
  const browser = await chromium.launch();
  const VW = +(process.env.VW || 640);
  const VH = +(process.env.VH || 480);
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('https://cdn.jsdelivr.net/**', (r) => {
    const u = r.request().url();
    if (u.includes('supabase')) return r.fulfill({ contentType: 'application/javascript', body: 'export function createClient(){throw new Error("offline")}' });
    const m = u.match(/three@0\.160\.0\/(.*)$/);
    if (m && THREE_DIR && fs.existsSync(path.join(THREE_DIR, m[1]))) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(THREE_DIR, m[1])) });
    return r.continue();
  });
  // Early-Access-Sperre (js/gate.js, auf main an) nur im Test aus – sonst lädt
  // die Seite ohne Anmeldung immer neu und der Test-Fahrer kommt nie ins Spiel
  await page.route('**/js/gate.js', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'export const GATE = false; export const OWNER_ONLY = false;',
  }));
  // Grafikstufe: Q=low|mid|high (Standard low), LITE=1 = Notbremse für schwache Geräte
  await page.addInitScript(([q, lite]) => {
    try {
      localStorage.setItem('steezers.settings.v1', JSON.stringify({ quality: q, musicOn: false, master: 0 }));
      localStorage.setItem('steezers.autoq.v1', 'test');
      localStorage.setItem('steezers.litecheck.v1', 'test');
      if (lite) localStorage.setItem('steezers.lite.v1', '1');
    } catch (e) { /* egal */ }
  }, [process.env.Q || 'low', !!process.env.LITE]);
  if (process.env.INIT) await page.addInitScript(process.env.INIT);   // Test-Werte vorab setzen (z. B. globalThis.__x = 1)
  await page.goto(URL);
  await page.waitForFunction(() => window.steezers && window.steezers.menu, null, { timeout: 120000 });
  // andere Line (z. B. LINE=skyline), sonst die gespeicherte/erste
  if (S.line || process.env.LINE) await page.evaluate((id) => window.steezers.menu.selectLine(id, true), S.line || process.env.LINE);
  if (process.env.STANCE) {
    await page.evaluate(async (stance) => {
      const { outfit } = await import('/js/outfit.js');
      outfit.set('stance', stance);
    }, process.env.STANCE);
  }
  await page.evaluate(() => {
    const { menu } = window.steezers;
    menu.rideMode = 'solo';
    void menu.startGame();
  });
  await page.waitForFunction(() => window.steezers.menu.inGame && !window.steezers.menu.busy, null, { timeout: 180000 });
  // Hauptschleife anhalten: ab jetzt wird nur noch von Hand gerechnet und gerendert
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(500);

  const shots = typeof S.shots === 'string'
    ? (() => { const [, step, cam] = S.shots.split(':'); const total = S.seq.reduce((a, s) => a + s[0], 0); const l = []; for (let t = 0; t <= total + 1e-6; t += +step) l.push([+t.toFixed(3), cam]); return l; })()
    : S.shots;

  await page.evaluate((st) => {
    const { game } = window.steezers;
    game.phase = 'run';
    game._fadeDir = 0; game.fade = 0;
    game.player.reset(st.d, st.speed, st.lane);
    if (st.switch) game.player.switch = true;
    game.chase.snap();
    if (st.drop) {
      // Testfall in der Luft starten (Höhe, Drehung)
      const p = game.player;
      p._takeoff(false);
      p.pos.y += st.drop.h;
      p.spin = st.drop.spin || 0;
      p.flip = st.drop.flip || 0;
    }
    if (st.crash) game.player._crash('aufprall');   // Testfall: direkt stürzen
  }, S.start);

  // HIDEUI=1: Bilder ohne HUD/Menü (z. B. für Park-Vorschaubilder)
  if (process.env.HIDEUI) await page.addStyleTag({ content: 'body > *:not(#scene) { visibility: hidden !important; }' });
  // Aufprall bei Landungen mitschreiben (senkrecht zur Landung, m/s)
  await page.evaluate(() => {
    const p = window.steezers.game.player; window.__imp = [];
    const orig = p._land.bind(p);
    p._land = (h, n) => { window.__imp.push(`${Math.max(0, -p.vel.dot(n)).toFixed(1)} (d ${(-p.pos.z).toFixed(0)}, v ${p.speed.toFixed(1)})`); return orig(h, n); };
    // Landung/Sturz genauer (Grund, Hang, Spin/Pitch-Fehler)
    const oc = p._crash.bind(p);
    p._crash = (reason, info = {}, y) => { window.__imp.push(`STURZ ${reason} (ny ${p.normal.y.toFixed(2)}, yawK ${(info.yawK ?? 0).toFixed(2)}, pitchK ${(info.pitchK ?? 0).toFixed(2)})`); return oc(reason, info, y); };
    const pe = p.events.push.bind(p.events);
    p.events.push = (e) => { if (e && e.type === 'land') window.__imp.push(`land ny ${(e.slopeY ?? 1).toFixed(2)} yawK ${(e.yawK ?? 0).toFixed(2)} pitchK ${(e.pitchK ?? 0).toFixed(2)} h ${(e.height ?? 0).toFixed(1)} air ${(e.airTime ?? 0).toFixed(2)}`); return pe(e); };
  });
  const DT = 1 / 60;
  const log = [];
  let t = 0;
  let si = 0;
  const sorted = shots.map((s, i) => ({ t: s[0], cam: s[1], i })).sort((a, b) => a.t - b.t);
  if (process.env.SEQ) S.seq = JSON.parse(process.env.SEQ).map(([d, o]) => [d, C(o)]);   // eigene Eingaben
  for (const [dur, c] of S.seq) {
    const n = Math.round(dur / DT);
    for (let k = 0; k < n; k++) {
      const rows = await page.evaluate(([c, dt]) => {
        const { game, camera } = window.steezers;
        game.update(dt, camera, c);
        const p = game.player;
        const q = p._pose;
        const cd = camera.getWorldDirection(new camera.position.constructor());
        return { cx: +camera.position.x.toFixed(3), cy: +camera.position.y.toFixed(3), cz: +camera.position.z.toFixed(3), cdx: cd.x, cdy: cd.y, cdz: cd.z,
          spinVel: +p.spinVel.toFixed(2), state: p.state, ny: p.normal.y, nz: p.normal.z,
          ...(() => { const w = p.rig.pivot.getWorldPosition(new p.pos.constructor()); return { wx: w.x, wy: w.y, wz: w.z }; })(),
          rd: p._ragdoll?.active ? [0, 5, 6, 7, 12, 13, 15].map((i) => [+p._ragdoll.p[i].y.toFixed(2), +(-p._ragdoll.p[i].z).toFixed(2)]) : null,
          rlat: p.state === 'rail' && p.rail ? (() => { const r = p.rail; const V = p.pos.constructor; const a = new V().subVectors(p.pos, r.a); const sx = a.dot(r.dir); const q = r.a.clone().addScaledVector(r.dir, sx); return [+(p.pos.x - q.x).toFixed(3), +(p.pos.y - q.y).toFixed(3), +(p.pos.z - q.z).toFixed(3)]; })() : null,
          rx: p.rig.root.position.x, ry: p.rig.root.position.y, rz: p.rig.root.position.z, vx: p.vel.x, vyy: p.vel.y, vz: p.vel.z, d: +p.d.toFixed(2), x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), v: +p.speed.toFixed(2), vy: +p.vel.y.toFixed(2),
          bgap: p.rig.board && p.rig.board.visible && p.state === 'ground' ? [-0.6, 0, 0.6].map((z) => { const V = p.pos.constructor; const w = new V(0, 0, z).applyMatrix4(p.rig.board.matrixWorld); const g = p.groundAt(w.x, w.z, w.y + 0.5, new V()); return +((w.y - g) * 100).toFixed(1); }) : null,
          pq: p.rig.pivot.quaternion.toArray().map((x) => +x.toFixed(4)),
          ikErr: p.grab ? +(p._ikErr || 0).toFixed(3) : null,
          ...(p.rig.board && p.rig.board.visible ? { bd: [...p.rig.board.position.toArray(), ...p.rig.board.quaternion.toArray()] } : {}),
          ...(() => { const h = {}; for (const S of ['L', 'R']) { const v = p.rig.arms[S].hand.getWorldPosition(new p.pos.constructor()); p.rig.pivot.worldToLocal(v); h['h' + S] = [v.x, v.y, v.z]; } return h; })(),
          lean: +p.lean.toFixed(3), crouch: +q.crouch.toFixed(3), tlean: +q.lean.toFixed(3), twist: +q.twist.toFixed(3), spin: +p.spin.toFixed(2), flip: +p.flip.toFixed(2) };
      }, [c, DT]);
      t += DT;
      log.push({ t: +t.toFixed(3), ...rows });
      while (si < sorted.length && sorted[si].t <= t + 1e-6) {
        const s = sorted[si++];
        await page.evaluate((cam) => {
          const { game, camera, renderer, scene } = window.steezers;
          const p = game.player;
          const cam2 = camera.clone();
          const P = p.pos.clone();
          const fwd = { x: -Math.sin(p.heading), z: -Math.cos(p.heading) };
          if (cam === 'side') { cam2.position.set(P.x - fwd.z * 5, P.y + 1.2, P.z + fwd.x * 5); cam2.lookAt(P.x, P.y + 0.9, P.z); }
          else if (cam === 'top') { cam2.position.set(P.x - fwd.x * 0.5, P.y + 4.5, P.z - fwd.z * 0.5); cam2.lookAt(P.x, P.y + 0.8, P.z); }
          else if (cam === 'back') { cam2.position.set(P.x - fwd.x * 3.6, P.y + 1.5, P.z - fwd.z * 3.6); cam2.lookAt(P.x, P.y + 0.9, P.z); }
          else if (cam === 'trail') { cam2.position.set(P.x + fwd.x * 2, P.y + 5, P.z + fwd.z * 2); cam2.lookAt(P.x - fwd.x * 12, P.y, P.z - fwd.z * 12); }
          else if (cam === 'trailclose') { cam2.position.set(P.x - fwd.x * 1.5, P.y + 1.6, P.z - fwd.z * 1.5); cam2.lookAt(P.x - fwd.x * 6, P.y, P.z - fwd.z * 6); }
          else if (cam === 'down') { cam2.position.set(P.x - fwd.x * 0.5 + 0.8, P.y + 1.7, P.z - fwd.z * 0.5); cam2.lookAt(P.x + fwd.x * 2.5, P.y, P.z + fwd.z * 2.5); }
          else if (cam === 'sideclose') { cam2.position.set(P.x - fwd.z * 2.2, P.y + 0.35, P.z + fwd.x * 2.2); cam2.lookAt(P.x, P.y + 0.25, P.z); }
          else if (cam === 'f34') { cam2.position.set(P.x + fwd.x * 2.6 - fwd.z * 2.6, P.y + 1.0, P.z + fwd.z * 2.6 + fwd.x * 2.6); cam2.lookAt(P.x, P.y + 0.7, P.z); }
          else if (cam === 'front') { cam2.position.set(P.x + fwd.x * 3.6, P.y + 1.1, P.z + fwd.z * 3.6); cam2.lookAt(P.x, P.y + 0.8, P.z); }
          else if (cam.startsWith('w:')) {
            // feste Kamera in der Map: w:x,höhe,d,blickX,blickHöhe,blickD (Höhen über dem Boden)
            const [x, y, d, lx, ly, ld] = cam.slice(2).split(',').map(Number);
            const H = (a, b) => game.park.heightAt(a, b);
            cam2.position.set(x, H(x, d) + y, -d); cam2.lookAt(lx, H(lx, ld) + ly, -ld);
          }
          cam2.aspect = innerWidth / innerHeight; cam2.updateProjectionMatrix();
          renderer.render(scene, cam2);
        }, s.cam);
        const f = `${String(s.i).padStart(2, '0')}_${s.cam.startsWith('w:') ? 'w' : s.cam}_t${s.t.toFixed(2)}.png`;
        await page.screenshot({ path: path.join(out, f), timeout: 120000 });
      }
    }
  }
  fs.writeFileSync(path.join(out, 'log.json'), JSON.stringify(log));
  const states = log.map((r) => r.state).join(' ').replace(/(\w+)( \1)+/g, '$1…');
  console.log(`Aufprall (m/s): ${(await page.evaluate(() => window.__imp)).join(', ') || '—'}`);
  console.log(`Szene ${scene}: ${log.length} Schritte, Zustände: ${states}`);
  console.log(`Rail-Zeit: ${(log.filter((r) => r.state === 'rail').length / 60).toFixed(2)} s`);
  console.log(`Tempo ${log[0].v} → ${log[log.length - 1].v} m/s, Stürze: ${log.some((r) => r.state === 'crash') ? 'JA' : 'nein'}`);
  // Kamera: Drehtempo der Blickrichtung (Grad/s) und dessen Sprünge (Ruck)
  let maxW = 0;
  let maxJ = 0;
  let prevW = null;
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1];
    const b = log[i];
    const dot = Math.min(1, a.cdx * b.cdx + a.cdy * b.cdy + a.cdz * b.cdz);
    const w = Math.acos(dot) * 180 / Math.PI / DT;
    if (prevW != null) maxJ = Math.max(maxJ, Math.abs(w - prevW));
    maxW = Math.max(maxW, w);
    prevW = w;
  }
  const maxSpin = Math.max(...log.map((r) => Math.abs(r.spinVel)));
  console.log(`Kamera: max. Drehtempo ${maxW.toFixed(0)}°/s, max. Sprung ${maxJ.toFixed(0)}°/s pro Bild; max. Spin-Tempo ${(maxSpin * 180 / Math.PI).toFixed(0)}°/s`);
  // wie weit dreht es nach dem letzten Loslassen von A/D noch weiter (Grad)
  {
    let tRel = 0; let acc = 0;
    for (const [dur, c] of S.seq) { acc += dur; if (c.steer) tRel = acc; }
    const at = log.find((r) => r.t >= tRel - 1e-6);
    const air = log.filter((r) => r.t >= tRel && r.state === 'air');
    if (at && tRel && air.length) console.log(`Nach dem Loslassen weitergedreht: ${Math.abs((air[air.length - 1].spin - at.spin) * 180 / Math.PI).toFixed(0)}°`);
  }
  // Sprünge der Figur: Bewegung pro Bild minus das, was das Tempo erklärt
  {
    let worst = 0; let at = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1]; const b = log[i];
      const dx = b.rx - a.rx - b.vx * DT; const dy = b.ry - a.ry - b.vyy * DT; const dz = b.rz - a.rz - b.vz * DT;
      const j = Math.hypot(dx, dy, dz);
      if (j > worst && b.state === a.state) { worst = j; at = b.t; }
    }
    console.log(`Figur: grösster Sprung pro Bild ${(worst * 100).toFixed(1)} cm (bei t=${at})`);
  }
  // Board relativ zum Körper: grösster Sprung pro Bild (Lage in cm, Drehung in Grad)
  if (log.some((r) => r.bd)) {
    let wp = 0; let wa = 0; let atp = 0; let ata = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1].bd; const b = log[i].bd;
      if (!a || !b) continue;
      const dp = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const dot = Math.min(1, Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]));
      const da = 2 * Math.acos(dot) * 180 / Math.PI;
      if (dp > wp) { wp = dp; atp = log[i].t; }
      if (da > wa) { wa = da; ata = log[i].t; }
    }
    console.log(`Board: grösster Sprung pro Bild ${(wp * 100).toFixed(1)} cm (t=${atp}), ${wa.toFixed(1)}° (t=${ata})`);
  }
  { const g = log.filter((r) => r.bgap); if (g.length) { const avg = [0, 1, 2].map((i) => (g.reduce((a, r) => a + r.bgap[i], 0) / g.length).toFixed(1)); console.log(`Board am Boden: Abstand zum Boden (cm, + = darüber) Tail/Mitte/Nose ${avg.join(' / ')}`); } }
  { const g = log.filter((r) => r.ikErr != null && r.t > 0); if (g.length) { const v = g.map((r) => r.ikErr).sort((a, b) => a - b); console.log(`Grab: Hand ↔ Griffpunkt im Mittel ${(v[Math.floor(v.length / 2)] * 100).toFixed(1)} cm, max ${(v[v.length - 1] * 100).toFixed(1)} cm`); } }
  // Hände relativ zum Körper: grösster Sprung pro Bild (Zucken der Arme)
  for (const S of ['L', 'R']) {
    let worst = 0; let at = 0;
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1]['h' + S]; const b = log[i]['h' + S];
      if (!a || !b) continue;
      const j = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (j > worst) { worst = j; at = log[i].t; }
    }
    console.log(`Hand ${S}: grösster Sprung pro Bild ${(worst * 100).toFixed(1)} cm (bei t=${at})`);
  }
  // Übergänge (Einrasten, Ende, Landung): Ruck des sichtbaren Körpers (Pivot in
  // Weltkoordinaten) in den Bildern rund um den Wechsel – Bewegung pro Bild
  // minus das, was die Geschwindigkeit erklärt (cm)
  {
    const jerk = (i) => { const a = log[i - 1]; const b = log[i]; return Math.hypot(b.wx - a.wx - b.vx * DT, b.wy - a.wy - b.vyy * DT, b.wz - a.wz - b.vz * DT) * 100; };
    const out = [];
    for (let i = 1; i < log.length; i++) {
      if (log[i].state === log[i - 1].state) continue;
      let m = 0; let at = i;
      for (let k = Math.max(1, i - 2); k <= Math.min(log.length - 1, i + 8); k++) { const j = jerk(k); if (j > m) { m = j; at = k; } }
      out.push(`${log[i - 1].state}→${log[i].state} t=${log[i].t} Ruck ${m.toFixed(1)} cm (Bild ${at - i >= 0 ? '+' : ''}${at - i})`);
    }
    if (out.length) console.log('Übergänge:\n  ' + out.join('\n  '));
    // Einrasten: wie weit ist man beim ersten Rail-Bild neben/unter der Linie
    const firstRail = log.findIndex((r) => r.state === 'rail');
    if (firstRail > 0 && log[firstRail].rlat) {
      const r0 = log[firstRail - 1];
      console.log(`Einrasten bei d=${log[firstRail].d}: Lage vorher x=${r0.x} y=${r0.y}, Rest zur Linie (x,y,z) ${log[firstRail].rlat.join(', ')} m`);
    }
  }
  const lands = log.filter((r, i) => i && r.state === 'ground' && log[i - 1].state === 'air').length;
  console.log(`Landungen: ${lands}`);
  const tricks = await page.evaluate(() => window.steezers.game.tricks.tricks.map((t) => `${t.name} (${t.points}${t.quality ? ', ' + t.quality : ''})`));
  console.log(`Tricks: ${tricks.join(' | ') || '—'}`);
  const line = await page.evaluate(() => { const t = window.steezers.game.tricks; const l = t.line; return l ? `${l.n} Tricks, ${l.pts} Punkte, ×${t.multiplier}` : '—'; });
  console.log(`Offene Line: ${line}`);
  if (errs.length) console.log('Fehler:\n' + errs.join('\n'));
  if (process.env.AFTER) console.log('AFTER:', JSON.stringify(await page.evaluate(process.env.AFTER)));   // eigene Prüfung am Ende
  await browser.close();
})();
