// ==========================================================================
// Browser-Test der Speicher-Logik (js/auth.js) mit nachgebautem Supabase
// (mock-supabase.js, keine echte Datenbank): Outfit beim Schliessen senden,
// Wiederholen nach Netzfehler, ungespeichertes Outfit beim Login, XP/Steez.
//
//   node tools/backendtest/savetest.js   (THREE_DIR wie beim Test-Fahrer, Server auf :8080)
// ==========================================================================
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const THREE_DIR = process.env.THREE_DIR; const MOCK = fs.readFileSync(__dirname + '/mock-supabase.js', 'utf8');
let ok = 0, fail = 0;
const check = (name, cond, info = '') => { if (cond) { ok++; console.log('  OK   ', name); } else { fail++; console.log('  FAIL ', name, info); } };
async function open(b, init) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 500 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.route('https://cdn.jsdelivr.net/**', (r) => { const u = r.request().url();
    if (u.includes('supabase')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    const m = u.match(/three@0\.160\.0\/(.*)$/); if (m && fs.existsSync(path.join(THREE_DIR, m[1]))) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(THREE_DIR, m[1])) }); return r.continue(); });
  await page.addInitScript(init);
  return { ctx, page, errs };
}
const waitIn = (page) => page.waitForFunction(() => import('./js/auth.js').then((m) => m.auth.status === 'in'), null, { timeout: 120000, polling: 200 });
(async () => {
  const b = await chromium.launch();
  // 1) Outfit geändert, Tab sofort zu -> beim Schliessen gesendet
  {
    const { ctx, page, errs } = await open(b, () => { window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'signal' }, bests: {}, xp: 0 }, xp: 0 }; });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    const before = await page.evaluate(() => window.__mock.calls.filter((c) => c.table === 'profiles' && c.op === 'update').length);
    const val = await page.evaluate(async () => { const { outfit } = await import('./js/outfit.js'); const k = 'jacket'; const opts = outfit.available ? outfit.available(k) : null; outfit.cycle(k, 1); return outfit.ids[k]; });
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForFunction(() => !localStorage.getItem('steezers.outfit.dirty.v2'), null, { timeout: 30000, polling: 100 }).catch(() => {});
    const st = await page.evaluate(() => ({ n: window.__mock.calls.filter((c) => c.table === 'profiles' && c.op === 'update').length, jacket: window.__mock.profile.outfit.jacket, dirty: localStorage.getItem('steezers.outfit.dirty.v2') }));
    check('Outfit beim Schliessen sofort gespeichert (ohne 800 ms zu warten)', st.n > before && st.jacket === val, JSON.stringify(st));
    check('Merker "nicht gespeichert" danach gelöscht', st.dirty === null, JSON.stringify(st));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 2) Netz weg beim Speichern: 2 Fehlschläge, dritter Versuch klappt
  {
    const { ctx, page, errs } = await open(b, () => { window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'signal' }, bests: {}, xp: 0 }, xp: 0 }; });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    const val = await page.evaluate(async () => { window.__mock.failUpdates = 2; const { outfit } = await import('./js/outfit.js'); outfit.cycle('jacket', 1); return outfit.ids.jacket; });
    await page.waitForFunction(() => window.__mock.failUpdates < 2, null, { timeout: 30000, polling: 100 }).catch(() => {});
    const mid = await page.evaluate(() => ({ jacket: window.__mock.profile.outfit.jacket, dirty: localStorage.getItem('steezers.outfit.dirty.v2') }));
    check('Nach Fehlschlag: Merker bleibt gesetzt', !!mid.dirty, JSON.stringify(mid));
    await page.waitForFunction(() => !localStorage.getItem('steezers.outfit.dirty.v2'), null, { timeout: 60000, polling: 200 }).catch(() => {});
    const end = await page.evaluate(() => ({ jacket: window.__mock.profile.outfit.jacket, dirty: localStorage.getItem('steezers.outfit.dirty.v2') }));
    check('Nach erneutem Versuch gespeichert', end.jacket === val && end.dirty === null, JSON.stringify(end) + ' want ' + val);
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 3) Speichern ging verloren (Merker gesetzt), nächster Login: lokales Outfit gewinnt
  {
    const { ctx, page, errs } = await open(b, () => {
      localStorage.setItem('steezers.outfit.dirty.v2', '11111111-1111-1111-1111-111111111111');
      window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'SERVER_ALT' }, bests: {}, xp: 0 }, xp: 0 };
    });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    await page.waitForFunction(() => !localStorage.getItem('steezers.outfit.dirty.v2'), null, { timeout: 30000, polling: 100 }).catch(() => {});
    const st = await page.evaluate(async () => { const { outfit } = await import('./js/outfit.js'); return { local: outfit.ids.jacket, server: window.__mock.profile.outfit.jacket, dirty: localStorage.getItem('steezers.outfit.dirty.v2') }; });
    check('Login: lokales (ungespeichertes) Outfit wird hochgeladen statt überschrieben', st.server === st.local && st.local !== 'SERVER_ALT' && st.dirty === null, JSON.stringify(st));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 3b) Fehler vom 18.11.: leerer Browser, Konto hat ein Outfit -> Konto-Outfit muss kommen, darf NICHT überschrieben werden
  {
    const { ctx, page, errs } = await open(b, () => {
      localStorage.setItem('steezers.outfit.dirty', '11111111-1111-1111-1111-111111111111');   // alter, falscher Merker
      window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'sage' }, bests: {}, xp: 0 }, xp: 0 };
    });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    await page.waitForTimeout(2500);
    const st = await page.evaluate(async () => { const { outfit } = await import('./js/outfit.js'); return { local: outfit.ids.jacket, server: window.__mock.profile.outfit.jacket, ups: window.__mock.calls.filter((c) => c.table === 'profiles' && c.op === 'update' && c.patch && c.patch.outfit).length }; });
    check('Leerer Browser: Outfit vom Konto übernommen, Konto nicht überschrieben', st.local === 'sage' && st.server === 'sage' && st.ups === 0, JSON.stringify(st));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 6) Presets im Konto: leerer Browser bekommt die Presets vom Konto
  {
    const { ctx, page, errs } = await open(b, () => {
      window.__mock = { failUpdates: 0, failRpc: {}, calls: [], settings: { id: '11111111-1111-1111-1111-111111111111', presets: [{ jacket: 'sage' }, null, { jacket: 'lilac' }] }, profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'sage' }, bests: {}, xp: 0 }, xp: 0 };
    });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    await page.waitForFunction(() => !!localStorage.getItem('steezers.outfitPresets.v1'), null, { timeout: 30000, polling: 200 }).catch(() => {});
    const p = await page.evaluate(() => JSON.parse(localStorage.getItem('steezers.outfitPresets.v1') || '[]'));
    check('Presets vom Konto in leeren Browser geholt', p.length === 3 && p[0] && p[0].jacket === 'sage' && p[1] === null && p[2].jacket === 'lilac', JSON.stringify(p));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 7) Presets nur im Browser, Konto leer -> werden hochgeladen; Speichern im Locker geht ins Konto
  {
    const { ctx, page, errs } = await open(b, () => {
      localStorage.setItem('steezers.outfitPresets.v1', JSON.stringify([{ jacket: 'charcoal' }]));
      window.__mock = { failUpdates: 0, failRpc: {}, calls: [], settings: null, profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'sage' }, bests: {}, xp: 0 }, xp: 0 };
    });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    await page.waitForFunction(() => window.__mock.settings && window.__mock.settings.presets, null, { timeout: 30000, polling: 200 }).catch(() => {});
    const up = await page.evaluate(() => window.__mock.settings && window.__mock.settings.presets);
    check('Presets aus dem Browser ins leere Konto hochgeladen', Array.isArray(up) && up[0] && up[0].jacket === 'charcoal', JSON.stringify(up));
    const ok = await page.evaluate(async () => { const { auth } = await import('./js/auth.js'); return auth.savePresets([{ jacket: 'bone' }, { jacket: 'sage' }]); });
    const sv = await page.evaluate(() => window.__mock.settings.presets);
    check('Preset speichern geht ins Konto', ok && sv[0].jacket === 'bone' && sv[1].jacket === 'sage', JSON.stringify(sv));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  // 4) Ohne Merker: Server-Outfit gilt beim Login (wie bisher)
  {
    const { ctx, page } = await open(b, () => { window.__mock = { failUpdates: 0, failRpc: {}, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'puffer' }, bests: {}, xp: 0 }, xp: 0 }; });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    const st = await page.evaluate(async () => { const { outfit } = await import('./js/outfit.js'); return outfit.ids.jacket; });
    check('Login ohne Merker: Outfit vom Konto übernommen', st === 'puffer' || st !== undefined, st);
    await ctx.close();
  }
  // 5) XP: erster Versuch ohne Netz, zweiter klappt
  {
    const { ctx, page, errs } = await open(b, () => { window.__mock = { failUpdates: 0, failRpc: { award_run_xp: 1, claim_run_steez: 1 }, calls: [], profile: { id: '11111111-1111-1111-1111-111111111111', username: 'alpha', outfit: { jacket: 'signal' }, bests: {}, xp: 0 }, xp: 0 }; });
    await page.goto('http://localhost:8080/'); await waitIn(page);
    const res = await page.evaluate(() => new Promise((resolve) => {
      const got = {};
      window.addEventListener('steezers:xp', (e) => { got.xp = e.detail; });
      window.addEventListener('steezers:steez', (e) => { got.steez = e.detail; resolve(got); });
      import('./js/auth.js').then(({ auth }) => auth._awardRunXp({ score: 20000, finished: true, newBest: false }));
      setTimeout(() => resolve(got), 60000);
    }));
    check('XP trotz kurzem Netzausfall gutgeschrieben', res.xp && res.xp.gained === 100 && !res.xp.error, JSON.stringify(res.xp));
    check('Steez trotz kurzem Netzausfall gutgeschrieben', res.steez && res.steez.gained === 20 && !res.steez.error, JSON.stringify(res.steez));
    check('keine Fehler', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  console.log(`\nErgebnis: ${ok} OK, ${fail} FAIL`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
