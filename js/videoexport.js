// ==========================================================================
// videoexport.js – Replay als Video in voller Qualität (für TikTok & Co.)
//
// Statt den Bildschirm live mitzuschneiden (ruckelt, so scharf wie das Gerät)
// wird das Replay Bild für Bild mit fester Zeit (60 fps, zwischen den
// aufgenommenen Bildern weich überblendet) in der gewünschten Grösse gerendert –
// grösser gerendert und herunterskaliert (Kantenglättung), volle Grafikstufe – und mit WebCodecs als H.264 kodiert, dann als MP4 gespeichert
// (mp4-muxer, nur beim Export geladen). Ohne WebCodecs: Live-Aufnahme als Ersatz.
// ==========================================================================

const MUXER_URL = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs';
// Qualitätsstufen: Auflösung (Faktor auf 1080p), Bildrate, Supersampling
// (grösser rendern und herunterskalieren = glatte Kanten), volle Grafik
export const EXPORT_QUALITY = {
  fast: { label: 'Fast', hint: '720p · 30 fps – quick export', scale: 2 / 3, fps: 30, ss: 1, hq: false },
  hd: { label: 'HD', hint: '1080p · 30 fps', scale: 1, fps: 30, ss: 1, hq: true },
  max: { label: 'Max', hint: '1080p · 60 fps, extra sharp – slow export', scale: 1, fps: 60, ss: 1.5, hq: true },
};
const CODECS = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42003e'];

export const EXPORT_SIZES = {
  tiktok: { w: 1080, h: 1920, label: 'TikTok 9:16' },
  wide: { w: 1920, h: 1080, label: 'Wide 16:9' },
};

/** Kann der Browser Bild für Bild kodieren? */
export function canExportFrames() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

export class VideoExport {
  /**
   * @param {{ renderer, post, camera, canvas, restore: () => void }} ctx
   * restore: Auflösung und Kamera wieder wie vorher (nach dem Export)
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.fps = 30;
    this.active = false;    // Export läuft (Hauptschleife rendert mit fester Zeit)
    this.ready = false;     // Encoder bereit, Bilder werden aufgenommen
    this.frame = 0;
    this.ui = null;
  }

  /** Zeitschritt für die Hauptschleife während des Exports */
  get dt() { return this.ready ? 1 / this.fps : 0; }

  async start(replay, sizeKey = 'tiktok', qualityKey = 'hd') {
    if (this.active || !canExportFrames()) return false;
    const Q = EXPORT_QUALITY[qualityKey] || EXPORT_QUALITY.hd;
    const S = EXPORT_SIZES[sizeKey] || EXPORT_SIZES.tiktok;
    // gerade Masse (H.264 braucht sie)
    const w = Math.round(S.w * Q.scale / 2) * 2;
    const h = Math.round(S.h * Q.scale / 2) * 2;
    const FPS = Q.fps;
    this.fps = FPS;
    this.active = true;
    this.ready = false;
    this.cancelled = false;
    this.replay = replay;
    this.size = sizeKey;
    this._showUI(0);
    try {
      const { Muxer, ArrayBufferTarget } = await import(MUXER_URL);
      // höchste unterstützte H.264-Variante wählen
      let config = null;
      for (const codec of CODECS) {
        const c = { codec, width: w, height: h, bitrate: w * h * FPS * 0.32, bitrateMode: 'variable', latencyMode: 'quality', framerate: FPS, avc: { format: 'avc' } };
        try {
          const s = await VideoEncoder.isConfigSupported(c);
          if (s.supported) { config = c; break; }
        } catch (err) { /* nächste */ }
      }
      if (!config) throw new Error('H.264 not supported');
      this.target = new ArrayBufferTarget();
      this.muxer = new Muxer({
        target: this.target,
        video: { codec: 'avc', width: w, height: h, frameRate: FPS },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
      this.encoder = new VideoEncoder({
        output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta),
        error: (e) => { console.warn('Video export failed', e); this._fail(); },
      });
      this.encoder.configure(config);
    } catch (err) {
      console.warn('Video export not available', err);
      this._fail();
      return false;
    }
    // Bild in Exportgrösse rendern (Bildschirm zeigt solange den Fortschritt)
    const { renderer, post, camera } = this.ctx;
    // Supersampling, wenn die Grafikkarte so grosse Bilder kann
    const maxTex = (renderer.capabilities && renderer.capabilities.maxTextureSize) || 4096;
    const ss = Math.max(w, h) * Q.ss <= maxTex ? Q.ss : 1;
    this.w = w;
    this.h = h;
    if (Q.hq && this.ctx.highQuality) this.ctx.highQuality();
    renderer.setPixelRatio(ss);
    renderer.setSize(w, h, false);
    post.setSize(w, h, ss);
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    // Replay von vorne, normale Geschwindigkeit
    replay.t = 0;
    replay.playing = true;
    replay.speedIdx = 0;
    replay._camInit = false;
    replay._shot = null;
    replay._render();
    this.frame = 0;
    this.total = Math.max(1, Math.ceil(replay.duration * FPS));
    this.ready = true;
    return true;
  }

  /** Nach dem Zeichnen eines Bildes (Hauptschleife): aufnehmen */
  capture() {
    if (!this.ready || this.cancelled) return;
    // erst in ein 2D-Bild kopieren (robuster als direkt vom WebGL-Canvas,
    // manche Grafiktreiber hängen sonst beim Auslesen)
    // dabei aufs Zielformat herunterskalieren (gute Filterung = Kantenglättung)
    const src = this.ctx.canvas;
    if (!this.copy || this.copy.width !== this.w || this.copy.height !== this.h) {
      this.copy = document.createElement('canvas');
      this.copy.width = this.w;
      this.copy.height = this.h;
      this.copyCtx = this.copy.getContext('2d', { alpha: false });
      this.copyCtx.imageSmoothingEnabled = true;
      this.copyCtx.imageSmoothingQuality = 'high';
    }
    this.copyCtx.drawImage(src, 0, 0, this.w, this.h);
    // Schutz gegen schwarze Bilder (bei langen Exporten kam gegen Ende kurz ein
    // schwarzes Bild): Helligkeit prüfen – schwarz → einmal neu zeichnen, sonst
    // das letzte gute Bild nochmals nehmen. Ein echtes Bild ist nie ganz schwarz.
    if (this._isBlack()) {
      try { this.ctx.post.render(0); } catch (err) { /* */ }
      this.copyCtx.drawImage(src, 0, 0, this.w, this.h);
      if (this._isBlack() && this.last) this.copyCtx.drawImage(this.last, 0, 0);
    }
    this._keepLast();
    const FPS = this.fps;
    const frame = new VideoFrame(this.copy, { timestamp: Math.round((this.frame * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    this.encoder.encode(frame, { keyFrame: this.frame % (FPS * 2) === 0 });
    frame.close();
    this.frame++;
    this._showUI(Math.min(0.99, this.frame / this.total));
    if (!this.replay.playing) this._finish();
  }

  /** Ist das kopierte Bild (fast) ganz schwarz? (kleine Stichprobe 16×9) */
  _isBlack() {
    if (!this.probe) {
      this.probe = document.createElement('canvas');
      this.probe.width = 16;
      this.probe.height = 9;
      this.probeCtx = this.probe.getContext('2d', { willReadFrequently: true });
    }
    this.probeCtx.drawImage(this.copy, 0, 0, 16, 9);
    const d = this.probeCtx.getImageData(0, 0, 16, 9).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4) / 3 < 6;
  }

  /** Letztes gutes Bild aufheben (für den Notfall) */
  _keepLast() {
    if (!this.last || this.last.width !== this.w || this.last.height !== this.h) {
      this.last = document.createElement('canvas');
      this.last.width = this.w;
      this.last.height = this.h;
      this.lastCtx = this.last.getContext('2d', { alpha: false });
    }
    this.lastCtx.drawImage(this.copy, 0, 0);
  }

  /** Encoder überlastet? Dann dieses Bild noch nicht weiterspielen */
  get busy() { return !!(this.encoder && this.encoder.encodeQueueSize > 4); }

  cancel() {
    if (!this.active) return;
    this.cancelled = true;
    try { if (this.encoder && this.encoder.state !== 'closed') this.encoder.close(); } catch (err) { /* */ }
    this._end();
  }

  async _finish() {
    this.ready = false;
    try {
      await this.encoder.flush();
      this.muxer.finalize();
      const blob = new Blob([this.target.buffer], { type: 'video/mp4' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `steezers-${this.size}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 8000);
      this._showUI(1, 'Saved ✓');
      setTimeout(() => this._end(), 1200);
    } catch (err) {
      console.warn('Video export failed', err);
      this._fail();
    }
    try { this.encoder.close(); } catch (err) { /* */ }
  }

  _fail() {
    this._showUI(0, 'Export not supported on this device');
    setTimeout(() => this._end(), 2200);
    this.ready = false;
  }

  _end() {
    this.active = false;
    this.ready = false;
    this.encoder = null;
    this.muxer = null;
    if (this.ui) this.ui.hidden = true;
    this.ctx.restore();
  }

  _showUI(p, text) {
    if (!this.ui) {
      const el = document.createElement('div');
      el.className = 'vexport';
      el.innerHTML = `
        <div class="vexport__box">
          <div class="vexport__title mono">Exporting video</div>
          <div class="vexport__bar"><span class="vexport__fill"></span></div>
          <div class="vexport__pct mono">0%</div>
          <button class="vexport__cancel mono" type="button">Cancel</button>
        </div>`;
      el.querySelector('.vexport__cancel').addEventListener('click', () => this.cancel());
      document.body.appendChild(el);
      this.ui = el;
    }
    this.ui.hidden = false;
    this.ui.querySelector('.vexport__fill').style.width = `${Math.round(p * 100)}%`;
    this.ui.querySelector('.vexport__pct').textContent = text || `${Math.round(p * 100)}% · ${EXPORT_SIZES[this.size || 'tiktok'].label}`;
  }
}
