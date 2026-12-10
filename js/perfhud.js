// ==========================================================================
// perfhud.js – Leistungs-Anzeige (F3, Wunsch des Besitzers: Spiel muss viel
// flüssiger werden). Zeigt FPS, Zeit pro Bild, schlimmste Bilder, wie viel
// davon Logik (Physik, Fahrer, Kamera) und Zeichnen (CPU + Grafikkarte, falls
// der Browser GPU-Zeiten liefert) kosten, Draw-Calls und Dreiecke.
// Tasten bei offener Anzeige schalten einzelne Teile aus, um die Bremse zu finden:
//   1 Himmel  2 Schatten  3 Schneefall  4 Bäume/Deko (Instanzen)  5 Bildeffekte  6 halbe Auflösung  7 Gelände
//   B = automatischer Test: jeden Teil kurz aus, GPU- und Bildzeit messen (Tabelle)
// ==========================================================================

export function createPerfHud({ renderer, scene, post, sky, snow, onResolution, gpu = null, dyn = null }) {
  const el = document.createElement('div');
  el.className = 'perfhud';
  el.hidden = true;
  document.body.appendChild(el);

  const off = { sky: false, shadows: false, snow: false, inst: false, post: false, half: false, terrain: false };
  const gl = renderer.getContext();
  // GPU-Zeit misst dynres.js (nur eine Messung gleichzeitig erlaubt); sonst selbst
  const ext = gpu ? null : gl.getExtension && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const queries = [];
  let gpuMs = 0;
  let gpuNew = null;

  let t0 = 0, tMark = 0;
  const acc = { logic: 0, render: 0, frames: 0, time: 0, worst: 0, list: [] };
  let shown = { fps: 0, ms: 0, worst: 0, logic: 0, render: 0, low1: 0 };

  function setInst(hidden) {
    scene.traverse((o) => { if (o.isInstancedMesh) o.visible = !hidden; });
  }

  function apply() {
    if (sky) sky.visible = !off.sky;
    if (snow && snow.points) snow.points.visible = !off.snow;
    // Schatten: nur den Schatten-Durchgang auslassen (main.js), Licht nicht umschalten –
    // sonst übersetzt die Grafikkarte alle Shader neu (Einfrieren)
    setInst(off.inst);
    if (post) post.forceOff = off.post;
    if (onResolution) onResolution(off.half ? 0.5 : 1);
    scene.traverse((o) => { if (o.name === 'terrain') o.visible = !off.terrain; });
  }

  // Automatischer Test (Taste B): jeden Teil kurz aus, GPU- und Bildzeit messen
  const BENCH = [['all on', null], ['sky', 'sky'], ['shadows', 'shadows'], ['snow', 'snow'], ['trees/deco', 'inst'], ['post', 'post'], ['terrain', 'terrain'], ['half res', 'half']];
  let bench = null;
  function benchStep(i) {
    for (const k in off) off[k] = false;
    if (BENCH[i][1]) off[BENCH[i][1]] = true;
    apply();
    bench.i = i; bench.t = 0; bench.gpu = []; bench.ms = [];
  }
  function benchFrame(realDt, gpuSample) {
    bench.t += realDt;
    if (bench.t < 1.2) return;   // Shader übersetzen, einschwingen
    bench.ms.push(realDt * 1000);
    if (gpuSample != null) bench.gpu.push(gpuSample);
    if (bench.t < 3) return;
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
    bench.rows.push([BENCH[bench.i][0], avg(bench.gpu), avg(bench.ms)]);
    if (bench.i + 1 < BENCH.length) { benchStep(bench.i + 1); return; }
    for (const k in off) off[k] = false;
    apply();
    const base = bench.rows[0];
    bench.result = bench.rows.map(([n, g, m], i) => (i === 0
      ? `<b>all on</b>: GPU ${g.toFixed(1)} ms · frame ${m.toFixed(1)} ms`
      : `${n} off: GPU ${g.toFixed(1)} (${(g - base[1]).toFixed(1)}) · frame ${m.toFixed(1)} (${(m - base[2]).toFixed(1)})`)).join('<br>');
    bench = { done: true, result: bench.result };
  }

  window.addEventListener('keydown', (e) => {
    const t = document.activeElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.code === 'F3') { e.preventDefault(); el.hidden = !el.hidden; return; }
    if (el.hidden || e.repeat) return;
    if (e.code === 'KeyB') { bench = { rows: [] }; benchStep(0); return; }
    const keys = { Digit1: 'sky', Digit2: 'shadows', Digit3: 'snow', Digit4: 'inst', Digit5: 'post', Digit6: 'half', Digit7: 'terrain' };
    const k = keys[e.code];
    if (!k) return;
    off[k] = !off[k];
    apply();
  });

  return {
    get open() { return !el.hidden; },
    get shadowsOff() { return off.shadows; },
    /** Anfang des Bildes */
    begin() {
      if (el.hidden) { renderer.info.autoReset = true; return; }
      // Draw-Calls über alle Durchgänge des Bildes zählen (Schatten, Szene, Effekte)
      renderer.info.autoReset = false;
      renderer.info.reset();
      t0 = tMark = performance.now();
      if (ext && queries.length < 4) {
        const q = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        queries.push({ q, open: true });
      }
    },
    /** nach Logik (game.update usw.) */
    logicDone() {
      if (el.hidden) return;
      const n = performance.now();
      acc.logic += n - tMark;
      tMark = n;
    },
    /** Ende des Bildes (nach dem Zeichnen) */
    end(realDt) {
      if (el.hidden) return;
      const n = performance.now();
      acc.render += n - tMark;
      if (ext) {
        const open = queries.find((x) => x.open);
        if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); open.open = false; }
        // fertige Messungen abholen (kommen 1–3 Bilder später)
        for (let i = queries.length - 1; i >= 0; i--) {
          const x = queries[i];
          if (x.open) continue;
          if (gl.getQueryParameter(x.q, gl.QUERY_RESULT_AVAILABLE)) {
            if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { gpuNew = gl.getQueryParameter(x.q, gl.QUERY_RESULT) / 1e6; gpuMs = gpuMs * 0.8 + gpuNew * 0.2; }
            gl.deleteQuery(x.q);
            queries.splice(i, 1);
          }
        }
      }
      if (bench && !bench.done) benchFrame(realDt, gpu ? gpu() : gpuNew);
      gpuNew = null;
      const ms = realDt * 1000;
      acc.frames++;
      acc.time += realDt;
      acc.worst = Math.max(acc.worst, ms);
      acc.list.push(ms);
      if (acc.time >= 0.5) {
        const f = acc.frames;
        acc.list.sort((a, b) => b - a);
        const low = acc.list.slice(0, Math.max(1, Math.round(f * 0.05)));
        shown = {
          fps: f / acc.time,
          ms: (acc.time / f) * 1000,
          worst: acc.worst,
          low5: low.reduce((a, b) => a + b, 0) / low.length,
          logic: acc.logic / f,
          render: acc.render / f,
        };
        acc.logic = acc.render = acc.frames = acc.time = acc.worst = 0;
        acc.list.length = 0;
        const info = renderer.info.render;
        const sz = renderer.domElement;
        const flag = (k, label) => `${off[k] ? '<s>' : ''}${label}${off[k] ? '</s>' : ''}`;
        el.innerHTML = [
          `<b>${shown.fps.toFixed(0)} FPS</b>  ${shown.ms.toFixed(1)} ms`,
          `slowest 5%: ${shown.low5.toFixed(1)} ms · worst ${shown.worst.toFixed(0)} ms`,
          `logic ${shown.logic.toFixed(2)} ms · draw (CPU) ${shown.render.toFixed(2)} ms`,
          gpu ? (gpu() != null ? `GPU ${gpu().toFixed(2)} ms` : 'GPU time: not available') : ext ? `GPU ${gpuMs.toFixed(2)} ms` : 'GPU time: not available',
          dyn ? `render scale ${Math.round(dyn.scale * 100)} %` : '',
          `${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`,
          `${sz.width}×${sz.height} @ ${renderer.getPixelRatio().toFixed(2)}`,
          `off: 1 ${flag('sky', 'sky')} · 2 ${flag('shadows', 'shadows')} · 3 ${flag('snow', 'snow')}`,
          `4 ${flag('inst', 'trees/deco')} · 5 ${flag('post', 'post')} · 6 ${flag('half', 'half res')} · 7 ${flag('terrain', 'terrain')}`,
          bench && !bench.done ? `<b>test running… ${BENCH[bench.i][0]}</b>` : bench && bench.done ? `<br>${bench.result}` : 'B = automatic test (~25 s, ride normally)',
        ].join('<br>');
      }
      t0 = n;
    },
  };
}
