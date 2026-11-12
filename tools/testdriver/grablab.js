// ==========================================================================
// Grab-Labor: Fahrer hoch in der Luft, jeder Grab wird gehalten und aus
// mehreren Blickwinkeln fotografiert. Dazu wird gemessen, ob ein Ski durch
// ein Bein (oder den anderen Ski) geht und wie genau die Hand am Ski sitzt.
//
//   node tools/testdriver/grablab.js [ausgabeordner] [grabs, z. B. mute,japan] [spin|flip]
//
// Gleiche Voraussetzungen wie drive.js (THREE_DIR, Server auf :8080).
// ==========================================================================
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const THREE_DIR = process.env.THREE_DIR;
const out = path.resolve(process.argv[2] || 'testdriver-out/grablab');
const GRABS = (process.argv[3] || 'mute,safety,japan,tail,cross').split(',');
const MODE = process.argv[4] || '';   // '' = gerade, 'spin' = mit 360, 'flip' = mit Backflip
const CAMS = (process.env.CAMS || 'front34,side,back,front').split(',');
const SHOT_T = (process.env.SHOT_T || '0.35,1.0').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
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
    try { localStorage.setItem('steezers.settings.v1', JSON.stringify({ quality: 'low', musicOn: false, master: 0 })); } catch (e) { /* egal */ }
  });
  await page.goto(process.env.GAME_URL || 'http://localhost:8080/');
  await page.waitForFunction(() => window.steezers && window.steezers.menu, null, { timeout: 120000 });
  await page.evaluate(() => window.steezers.menu.startGame());
  await page.waitForFunction(() => window.steezers.menu.inGame && !window.steezers.menu.busy, null, { timeout: 180000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });

  // Messung im Browser: Ski-Linien gegen Bein-Segmente
  await page.evaluate(() => {
    window.__grabCheck = () => {
      const p = window.steezers.game.player;
      const rig = p.rig;
      rig.root.updateMatrixWorld(true);   // Modell-Punkte auf den aktuellen Stand (sonst erst beim Zeichnen)
      const V = p.pos.constructor;
      const wp = (o) => o.getWorldPosition(new V());
      const legs = {};
      for (const S of ['L', 'R']) {
        const l = rig.legs[S];
        legs[S] = { hip: wp(l.hip), knee: wp(l.knee), ankle: wp(l.ankle), ski: l.ski };
      }
      const segDist = (pt, a, b) => {
        const ab = b.clone().sub(a);
        const t = Math.max(0, Math.min(1, pt.clone().sub(a).dot(ab) / ab.lengthSq()));
        return pt.distanceTo(a.clone().addScaledVector(ab, t));
      };
      const skiPts = (S) => {
        const pts = [];
        for (let i = 0; i <= 16; i++) {
          const z = -0.85 + (1.7 * i) / 16;
          pts.push({ z, p: new V(0, 0.02, z).applyMatrix4(legs[S].ski.matrixWorld) });
        }
        return pts;
      };
      let legClear = Infinity;   // kleinster Abstand Ski-Mittellinie ↔ Bein-Achse
      let skiClear = Infinity;   // kleinster Abstand der beiden Ski
      let where = '';
      const sk = { L: skiPts('L'), R: skiPts('R') };
      for (const S of ['L', 'R']) {
        for (const T of ['L', 'R']) {
          const L = legs[T];
          for (const { z, p: pt } of sk[S]) {
            // eigener Ski: nur Spitze/Ende zählen (in der Mitte sitzt der Schuh)
            if (S === T && Math.abs(z) < 0.38) continue;
            const d = Math.min(segDist(pt, L.hip, L.knee), segDist(pt, L.knee, L.ankle));
            if (d < legClear) { legClear = d; where = `ski ${S} (z ${z.toFixed(2)}) ↔ leg ${T}`; }
          }
        }
      }
      for (const a of sk.L) for (const b of sk.R) skiClear = Math.min(skiClear, a.p.distanceTo(b.p));
      // Echte Hose: verformte Modell-Punkte um die Beinachse. Ein Ski-Punkt
      // steckt in der Hose, wenn er näher an der Achse liegt als die Oberfläche
      // dort (Median der Modell-Punkte auf gleicher Höhe der Achse).
      let pen = -Infinity;
      let penWhere = '';
      if (rig.model) {
        if (!window.__verts) {
          window.__verts = [];
          rig.model.root.traverse((o) => { if (o.isSkinnedMesh) window.__verts.push(o); });
        }
        const pts = [];
        const v = new V();
        for (const m of window.__verts) {
          const n = m.geometry.attributes.position.count;
          for (let i = 0; i < n; i += 3) { m.getVertexPosition(i, v); pts.push(m.localToWorld(v.clone())); }
        }
        const axisInfo = (pt, a, b) => {
          const ab = b.clone().sub(a);
          const t = Math.max(0, Math.min(1, pt.clone().sub(a).dot(ab) / ab.lengthSq()));
          const c = a.clone().addScaledVector(ab, t);
          return { t, d: pt.distanceTo(c), len: ab.length() };
        };
        for (const S of ['L', 'R']) {
          for (const T of ['L', 'R']) {
            const L = legs[T];
            for (const [a, b2, name] of [[L.hip, L.knee, 'thigh'], [L.knee, L.ankle, 'shin']]) {
              for (const { z, p: pt } of sk[S]) {
                if (S === T && Math.abs(z) < 0.38) continue;
                const ai = axisInfo(pt, a, b2);
                if (ai.d > 0.3 || ai.t <= 0.02 || ai.t >= 0.98) continue;
                const rs = [];
                for (const q of pts) {
                  const qi = axisInfo(q, a, b2);
                  if (Math.abs(qi.t - ai.t) * ai.len < 0.05 && qi.d < 0.32) rs.push(qi.d);
                }
                if (rs.length < 6) continue;
                rs.sort((x, y) => x - y);
                const surf = rs[Math.floor(rs.length * 0.6)];
                const depth = surf + 0.015 - ai.d;   // Ski ist ~3 cm dick
                if (depth > pen) { pen = depth; penWhere = `ski ${S} (z ${z.toFixed(2)}) in ${name} ${T}`; }
              }
            }
          }
        }
      }
      const R2D = 180 / Math.PI;
      const dbg = ['L', 'R'].map((S) => `${S}: hip ${(rig.legs[S].hip.rotation.x * R2D).toFixed(0)} knee ${(rig.legs[S].knee.rotation.x * R2D).toFixed(0)} | pose hip ${((p._pose['hip' + S] || 0) * R2D).toFixed(0)} knee ${((p._pose['knee' + S] || 0) * R2D).toFixed(0)}`).join('  ') + `  legDirect ${(p._pose.legDirect || 0).toFixed(2)} torso x ${(rig.torso.rotation.x * R2D).toFixed(0)}`;
      return { legClear, skiClear, where, pen, penWhere, hand: p._ikErr == null ? null : p._ikErr, w: p._ikW || 0, dbg };
    };
  });

  const rows = [];
  for (const grab of GRABS) {
    await page.evaluate((mode) => {
      const { game } = window.steezers;
      game.phase = 'run'; game._fadeDir = 0; game.fade = 0;
      const p = game.player;
      p.reset(300, 9, 10);
      p._takeoff(true);
      p.pos.y += 22;
      p.vel.y = 2;
      if (mode === 'spin') p._spinCap = 7.3;
      game.chase.snap();
    }, MODE);
    const DT = 1 / 60;
    let t = 0;
    let worst = { legClear: Infinity, skiClear: Infinity, hand: 0, where: '', pen: -Infinity, penWhere: '' };
    const shots = SHOT_T.slice();
    const total = Math.max(...SHOT_T) + 0.02;
    while (t < total) {
      const c = { steer: 0, pitch: 0, jump: false, grab, respawn: false, restartHold: false, lookX: 0, lookY: 0 };
      if (MODE === 'spin' && t < 0.55) c.steer = 1;
      if (MODE === 'flip' && t < 0.7) c.pitch = -1;
      const m = await page.evaluate(([c, dt]) => {
        const { game, camera } = window.steezers;
        game.update(dt, camera, c);
        return window.__grabCheck();
      }, [c, DT]);
      t += DT;
      if (t > 0.3 && m.w > 0.9) {
        if (m.legClear < worst.legClear) { worst.legClear = m.legClear; worst.where = m.where; }
        if (m.pen > worst.pen) { worst.pen = m.pen; worst.penWhere = m.penWhere; }
        worst.skiClear = Math.min(worst.skiClear, m.skiClear);
        worst.hand = Math.max(worst.hand, m.hand || 0);
        worst.dbg = m.dbg;
      }
      while (shots.length && t >= shots[0] - 1e-6) {
        const st = shots.shift();
        for (const cam of CAMS) {
          await page.evaluate((cam) => {
            const { game, camera, renderer, scene } = window.steezers;
            const p = game.player;
            const c2 = camera.clone();
            const P = p.pos.clone(); P.y += 0.95;
            const f = { x: -Math.sin(p.heading), z: -Math.cos(p.heading) };
            const r = { x: -f.z, z: f.x };   // rechts der Fahrtrichtung
            const D = 2.9;
            const at = {
              front: [f.x * D, 0.25, f.z * D],
              front34: [(f.x + r.x) * D * 0.72, 0.5, (f.z + r.z) * D * 0.72],
              side: [r.x * D, 0.2, r.z * D],
              sideL: [-r.x * D, 0.2, -r.z * D],
              back: [-f.x * D, 0.45, -f.z * D],
              top: [-f.x * 0.6, D, -f.z * 0.6],
            }[cam];
            c2.position.set(P.x + at[0], P.y + at[1], P.z + at[2]);
            c2.lookAt(P);
            c2.fov = 40; c2.aspect = innerWidth / innerHeight; c2.updateProjectionMatrix();
            renderer.render(scene, c2);
          }, cam);
          await page.screenshot({ path: path.join(out, `${grab}${MODE ? '-' + MODE : ''}_t${st.toFixed(2)}_${cam}.png`), timeout: 120000 });
        }
      }
    }
    rows.push({ grab, ...worst });
  }
  console.log('Grab      Ski in Hose  Ski-Abstand  Hand-Fehler  (tiefste Stelle)');
  for (const r of rows) {
    const flag = r.pen > 0 || r.skiClear < 0.035 || r.hand > 0.06 ? '  <-- prüfen' : '';
    const pen = r.pen > 0 ? `${(r.pen * 100).toFixed(1)} cm` : 'nein';
    if (process.env.DBG) console.log('   ', r.dbg);
    console.log(`${r.grab.padEnd(9)} ${pen.padStart(10)}  ${(r.skiClear * 100).toFixed(1).padStart(8)} cm  ${(r.hand * 100).toFixed(1).padStart(8)} cm   ${r.pen > 0 ? r.penWhere : ''}${flag}`);
  }
  if (errs.length) console.log('Fehler:\n' + errs.join('\n'));
  await browser.close();
})();
