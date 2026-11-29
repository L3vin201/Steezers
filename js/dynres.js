// ==========================================================================
// dynres.js – dynamische Auflösung für konstant 60 FPS (Wunsch des Besitzers)
//
// Misst pro Bild die Bildzeit und – falls der Browser es kann – die echte Zeit
// der Grafikkarte (EXT_disjoint_timer_query_webgl2). Kommt das Spiel unter
// 60 FPS und bremst die Grafikkarte, wird die Szene intern etwas kleiner
// gerechnet (post.setScale, in 10-%-Schritten bis 60 %). Hat die Grafikkarte
// wieder Luft, geht es schrittweise zurück auf 100 %. Der Canvas bleibt gleich
// gross (kein schwarzes Aufblitzen). Bremst der Prozessor (Grafikkarte hat
// Luft), bringt kleinere Auflösung nichts – dann bleibt sie.
// ==========================================================================

const TARGET = 1 / 60;          // Ziel: 60 FPS
const MIN_SCALE = 0.6;
const STEP = 0.1;
const WINDOW = 1.0;             // s pro Messfenster

export function createDynRes({ renderer, post }) {
  const gl = renderer.getContext();
  const ext = gl.getExtension && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query = null;             // laufende Messung (immer nur eine)
  const pending = [];           // fertige Messungen, die noch abgeholt werden
  let gpuMs = null;             // geglättete GPU-Zeit pro Bild (ms) oder null

  let scale = 1;
  let t = 0, frames = 0, sum = 0, slow = 0;
  let goodFor = 0;              // so lange schon ruhig (s)
  let upWait = 4;               // so lange ruhig, bevor wir wieder hochgehen (s)
  let probing = false;          // ohne GPU-Messung: Versuch nach oben läuft
  let lastChange = 0;

  const apply = (k) => {
    scale = Math.max(MIN_SCALE, Math.min(1, Math.round(k * 10) / 10));
    post.setScale(scale);
    lastChange = performance.now();
  };

  return {
    get scale() { return scale; },
    get gpuMs() { return gpuMs; },

    /** direkt vor dem Zeichnen */
    begin() {
      if (!ext || query) return;
      query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    },

    /** direkt nach dem Zeichnen */
    end() {
      if (!ext) return;
      if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(query); query = null; }
      // fertige Messungen (kommen 1–3 Bilder später)
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
          const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gpuMs = gpuMs == null ? ms : gpuMs * 0.85 + ms * 0.15;
        }
        gl.deleteQuery(q);
      }
      if (pending.length > 4) { gl.deleteQuery(pending.shift()); }
    },

    /**
     * Einmal pro Bild. active = beim Fahren (nicht Menü, Pause, Ladebildschirm).
     * Im Menü bleibt die zuletzt gefundene Auflösung.
     */
    update(realDt, active) {
      if (!active || !post.active) { t = frames = sum = slow = 0; return; }
      const dt = Math.min(0.1, realDt);
      t += dt; frames++; sum += dt;
      if (dt > 0.021) slow++;
      if (t < WINDOW) return;
      const avg = sum / frames;
      const slowFrac = slow / frames;
      t = frames = sum = slow = 0;
      const over = avg > TARGET * 1.07 || slowFrac > 0.08;
      const gpuBusy = gpuMs == null || gpuMs > TARGET * 1000 * 0.7;   // ohne Messung: annehmen, die Grafikkarte bremst
      const now = performance.now();
      if (over) {
        goodFor = 0;
        if (probing) { probing = false; upWait = Math.min(60, upWait * 2); apply(scale - STEP); return; }
        if (gpuBusy && scale > MIN_SCALE && now - lastChange > 900) apply(scale - STEP);
        return;
      }
      goodFor += WINDOW;
      if (scale >= 1 || now - lastChange < 1500) return;
      if (gpuMs != null) {
        // mit Messung: nur hoch, wenn die Grafikkarte klar Luft hat
        if (gpuMs < TARGET * 1000 * 0.6 && goodFor >= 2) { goodFor = 0; apply(scale + STEP); }
      } else if (goodFor >= upWait) {
        // ohne Messung: vorsichtig probieren, bei Problemen zurück und länger warten
        goodFor = 0;
        probing = true;
        apply(scale + STEP);
      } else if (probing && goodFor >= 2) {
        probing = false;   // hat gehalten
      }
    },
  };
}
