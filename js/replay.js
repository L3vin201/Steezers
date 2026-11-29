// ==========================================================================
// replay.js – die letzten Sekunden der Fahrt noch einmal ansehen
//
// Aufnahme: 30-mal pro Sekunde die Lage aller Gelenke des Fahrers (Position
// + Drehung), dazu Tempo und ob er in der Luft ist. Ringpuffer, höchstens
// 60 s. Abspielen: zwischen zwei Bildern weich interpolieren (auch in
// Zeitlupe), vier Kameras:
//  - Auto:   Regisseur wie in einem Ski-Edit – schneidet je nach Lage: Stativ
//            an der Landung (Sprung), seitlich an der Rail, sonst Follow/Lens.
//            Das Replay kennt die Zukunft: die Kamera steht schon dort.
//  - Follow: hinter dem Fahrer, ruhig nachgeführt
//  - Lens:   Filmer fährt knapp hinter/neben dem Fahrer, tief, Weitwinkel
//  - Orbit:  kreist langsam um den Fahrer
// Mit "H" verschwindet die ganze Oberfläche (saubere Aufnahmen für Videos).
// ==========================================================================

import { canExportFrames, EXPORT_QUALITY } from './videoexport.js';
import * as clips from './clips.js';
import * as THREE from 'three';
import { syncRig } from './player.js';
import { heightAt } from './park.js';
import { audio } from './audio.js';

const RATE = 30;              // Bilder pro Sekunde in der Aufnahme
const MAX_SEC = 20;           // immer die letzten 20 Sekunden (Ringspeicher, läuft ohne Knopf mit)
const MAX_FRAMES = RATE * MAX_SEC;
const EXTRA = 13;             // Tempo, in der Luft, Zustand (0 Boden, 1 Luft, 2 Rail, 3 Sturz), Spur-Nummer, Spielzeit (s),
                              // Spielkamera: Position (3), Drehung (4), Bildwinkel (1) – für die Kamera «Gameplay»
const SPEEDS = [1, 0.5, 0.25];
const CAMS = ['auto', 'gameplay', 'follow', 'lens', 'orbit'];
const CAM_LABEL = { auto: 'Auto', gameplay: 'Gameplay', follow: 'Follow', lens: 'Lens', orbit: 'Orbit' };

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _mi = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);

export class Replay {
  constructor(player) {
    this.player = player;
    this.nodes = null;          // aufgenommene Gelenke (Reihenfolge fest)
    this.stride = 0;
    this.buf = null;            // Float32Array, Ringpuffer
    this.count = 0;             // gültige Bilder
    this.head = 0;              // nächster Schreibplatz
    this._acc = 0;
    this.active = false;
    this.t = 0;                 // Abspielzeit in Bildern (0 .. count-1)
    this.playing = true;
    this.speedIdx = 0;
    this.cam = 'auto';
    // Export-Qualität (gemerkt), Standard HD
    let q = null;
    try { q = localStorage.getItem('steezers.exportQ'); } catch (err) { /* egal */ }
    this.quality = EXPORT_QUALITY[q] ? q : 'hd';
    this.ui = null;
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camInit = false;
    this._orbitA = 0;
    this._dir = new THREE.Vector3(0, 0, -1);
  }

  _setup() {
    const r = this.player.rig;
    const list = [r.root, r.pivot, r.hips, r.torso, r.head];
    for (const s of ['L', 'R']) list.push(r.arms[s].shoulder, r.arms[s].elbow, r.arms[s].hand, r.arms[s].pole);
    for (const s of ['L', 'R']) list.push(r.legs[s].hip, r.legs[s].knee, r.legs[s].ankle, r.legs[s].ski);
    this.nodes = list.filter(Boolean);
    // Ski fliegen beim Sturz weg (hängen dann frei in der Szene): in
    // Weltkoordinaten aufnehmen und beim Abspielen zurückrechnen
    this._world = new Set([r.legs.L.ski, r.legs.R.ski]);
    this.stride = this.nodes.length * 7 + EXTRA;
    this.buf = new Float32Array(this.stride * MAX_FRAMES);
    this._parents = this.nodes.map((n) => n.parent);
  }

  /** Neue Fahrt: Aufnahme leeren */
  clear() {
    this.count = 0;
    this.head = 0;
    this._simT = 0;
    this._lastT = -1;
    this._warm = 0;
  }

  /** Jedes Spielbild aufrufen (nach dem Fahrer-Update) */
  record(dt, camera) {
    if (this.active) return;
    if (!this.nodes || this.player.rig.root !== this.nodes[0]) this._setup();
    // die ersten Bilder nach dem Start auslassen: der Fahrer blendet dort noch
    // in seine Pose (sonst beginnt das Replay mit einem Ruck)
    this._warm = (this._warm || 0) + dt;
    if (this._warm < 0.25) return;
    // Spielzeit mitschreiben: bei tiefer Bildrate (< 30 fps) fallen Bilder weg,
    // abgespielt wird darum nach dieser Zeit und nicht nach der Bildnummer
    this._simT = (this._simT || 0) + dt;
    if (this.count > 0 && this._simT - this._lastT < 1 / RATE - 1e-4) return;
    // voll: der Ring überschreibt ab jetzt das älteste Bild (immer die letzten 20 s)
    this._lastT = this._simT;
    const o = this.head * this.stride;
    const b = this.buf;
    let i = o;
    for (const n of this.nodes) {
      let p = n.position;
      let q = n.quaternion;
      if (this._world.has(n)) {
        n.updateWorldMatrix(true, false);
        n.matrixWorld.decompose(_p, _q, _v);
        p = _p;
        q = _q;
      }
      b[i++] = p.x; b[i++] = p.y; b[i++] = p.z;
      b[i++] = q.x; b[i++] = q.y; b[i++] = q.z; b[i++] = q.w;
    }
    const pl = this.player;
    b[i++] = pl.speed || 0;
    b[i++] = pl.state === 'air' ? 1 : 0;
    b[i++] = { ground: 0, air: 1, rail: 2, crash: 3 }[pl.state] ?? 0;
    b[i++] = this.tracks ? this.tracks.serial : 0;
    b[i++] = this._simT;
    // Spielkamera genau so, wie sie beim Fahren war (Kamera «Gameplay»)
    if (camera) {
      b[i++] = camera.position.x; b[i++] = camera.position.y; b[i++] = camera.position.z;
      b[i++] = camera.quaternion.x; b[i++] = camera.quaternion.y; b[i++] = camera.quaternion.z; b[i++] = camera.quaternion.w;
      b[i++] = camera.fov;
    } else b[i + 7] = 0;   // keine Kamera aufgenommen (Bildwinkel 0)
    this.head = (this.head + 1) % MAX_FRAMES;
    this.count = Math.min(this.count + 1, MAX_FRAMES);
  }

  /**
   * Ein Bild von aussen schreiben (Ghost → Replay): aktuelle Haltung des
   * Fahrers mit eigener Zeit, Tempo und Zustand (0 Boden, 1 Luft)
   */
  pushFrame(simT, speed, state) {
    if (!this.nodes || this.player.rig.root !== this.nodes[0]) this._setup();
    if (this.count >= MAX_FRAMES) return;
    const b = this.buf;
    let i = this.head * this.stride;
    for (const n of this.nodes) {
      let p = n.position;
      let q = n.quaternion;
      if (this._world.has(n)) {
        n.updateWorldMatrix(true, false);
        n.matrixWorld.decompose(_p, _q, _v);
        p = _p;
        q = _q;
      }
      b[i++] = p.x; b[i++] = p.y; b[i++] = p.z;
      b[i++] = q.x; b[i++] = q.y; b[i++] = q.z; b[i++] = q.w;
    }
    b[i++] = speed;
    b[i++] = state === 1 ? 1 : 0;
    b[i++] = state;
    b[i++] = 0;
    b[i++] = simT;
    b[i + 7] = 0;   // Ghost: keine Spielkamera aufgenommen
    this._simT = simT;
    this._lastT = simT;
    this.head = (this.head + 1) % MAX_FRAMES;
    this.count = Math.min(this.count + 1, MAX_FRAMES);
  }

  /** Index im Puffer für Bild k (0 = ältestes) */
  _slot(k) {
    const first = (this.head - this.count + MAX_FRAMES) % MAX_FRAMES;
    return ((first + k) % MAX_FRAMES) * this.stride;
  }

  /** Spielzeit von Bild k (Sekunden) */
  _stamp(k) { return this.buf[this._slot(k) + this.nodes.length * 7 + 4]; }

  /** Abspielposition (Bilder, mit Bruchteil) → Sekunden ab dem ersten Bild */
  _timeOf(t) {
    if (this.count < 2) return 0;
    const k0 = Math.max(0, Math.min(this.count - 1, Math.floor(t)));
    const k1 = Math.min(this.count - 1, k0 + 1);
    const a = this._stamp(k0);
    return a + (this._stamp(k1) - a) * (t - k0) - this._stamp(0);
  }

  /** Sekunden ab dem ersten Bild → Abspielposition (Bilder, mit Bruchteil) */
  _frameAt(sec) {
    if (this.count < 2) return 0;
    const s0 = this._stamp(0);
    const target = s0 + Math.max(0, Math.min(this.duration, sec));
    let lo = 0;
    let hi = this.count - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this._stamp(mid) <= target) lo = mid; else hi = mid;
    }
    const a = this._stamp(lo);
    const b = this._stamp(hi);
    return lo + (b > a ? Math.max(0, Math.min(1, (target - a) / (b - a))) : 0);
  }

  /** Zustand (0 Boden, 1 Luft, 2 Rail, 3 Sturz) und Lage (Wurzel) von Bild k */
  _stateAt(k) { return this.buf[this._slot(k) + this.nodes.length * 7 + 2]; }
  _posAt(k, out) { const i = this._slot(k); return out.set(this.buf[i], this.buf[i + 1], this.buf[i + 2]); }

  /** Ab Bild k vorwärts: erstes Bild, in dem der Zustand nicht mehr st ist */
  _endOf(k, st) {
    let j = Math.max(0, Math.floor(k));
    while (j < this.count - 1 && this._stateAt(j) === st) j++;
    return j;
  }

  get duration() { return this.count > 1 ? this._stamp(this.count - 1) - this._stamp(0) : 0; }
  get canPlay() { return this.duration > 1; }   // mindestens 1 s

  // ------------------------------------------------------------------------
  // Clips: die letzten 20 s als Kopie nehmen, speichern, wieder laden
  // ------------------------------------------------------------------------

  /** Kopie der Aufnahme (ältestes Bild zuerst) */
  snapshot(score = 0) {
    const n = this.count;
    const st = this.stride;
    const frames = new Float32Array(n * st);
    for (let k = 0; k < n; k++) {
      const o = this._slot(k);
      frames.set(this.buf.subarray(o, o + st), k * st);
    }
    return { frames, stride: st, framesN: n, dur: this.duration, score };
  }

  /** Kleines Vorschaubild aus dem 3D-Bild (für die Clip-Liste) */
  thumbnail() {
    try {
      const src = document.getElementById('scene');
      if (!src) return '';
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 180;
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    } catch (err) {
      return '';
    }
  }

  /** Die letzten Sekunden als Clip speichern (5 Plätze, lokal im Browser) */
  async saveClip({ score = 0, replaceId = null } = {}) {
    const snap = this.snapshot(score);
    if (!(snap.dur > 0.5)) return { ok: false, empty: true };
    snap.thumb = this.thumbnail();
    return clips.saveClip(snap, replaceId);
  }

  /** Gespeicherten Clip in den Ringpuffer legen (danach start() aufrufen) */
  loadClip(clip) {
    if (!clip || !clip.frames) return false;
    if (!this.nodes || this.player.rig.root !== this.nodes[0]) this._setup();
    if (clip.stride !== this.stride) return false;   // anderes Modell: alte Clips nicht abspielbar
    const n = Math.min(clip.framesN || 0, MAX_FRAMES);
    if (n < 2) return false;
    this.buf.set(clip.frames.subarray(0, n * this.stride), 0);
    this.count = n;
    this.head = n % MAX_FRAMES;
    this._rec = null;
    return true;
  }

  /** Gelenke auf die Zeit t (in Bildern) setzen, zwischen zwei Bildern weich */
  _apply(t) {
    const k = Math.max(0, Math.min(this.count - 1, t));
    const k0 = Math.floor(k);
    const k1 = Math.min(this.count - 1, k0 + 1);
    const f = k - k0;
    const a = this._slot(k0);
    const c = this._slot(k1);
    const b = this.buf;
    const later = [];
    this.nodes.forEach((n, j) => {
      const ia = a + j * 7;
      // Ski: Weltlage, erst wenn der Körper steht in die Lage am Schuh umrechnen
      if (this._world.has(n)) { later.push([n, ia, c + j * 7]); return; }
      const ic = c + j * 7;
      n.position.set(b[ia] + (b[ic] - b[ia]) * f, b[ia + 1] + (b[ic + 1] - b[ia + 1]) * f, b[ia + 2] + (b[ic + 2] - b[ia + 2]) * f);
      _q.set(b[ia + 3], b[ia + 4], b[ia + 5], b[ia + 6]);
      _q2.set(b[ic + 3], b[ic + 4], b[ic + 5], b[ic + 6]);
      n.quaternion.copy(_q).slerp(_q2, f);
    });
    if (later.length) {
      this.player.rig.root.updateMatrixWorld(true);
      for (const [n, ia, ic] of later) {
        _p.set(b[ia] + (b[ic] - b[ia]) * f, b[ia + 1] + (b[ic + 1] - b[ia + 1]) * f, b[ia + 2] + (b[ic + 2] - b[ia + 2]) * f);
        _q.set(b[ia + 3], b[ia + 4], b[ia + 5], b[ia + 6]);
        _q2.set(b[ic + 3], b[ic + 4], b[ic + 5], b[ic + 6]);
        _q.slerp(_q2, f);
        _m.compose(_p, _q, _one);
        if (n.parent) _m.premultiply(_mi.copy(n.parent.matrixWorld).invert());
        _m.decompose(n.position, n.quaternion, _v);
      }
    }
    const e = a + this.nodes.length * 7;
    this._speed = b[e];
    this._air = b[e + 1] > 0.5;
    this._state = b[e + 2];
    // Skispuren nur bis zur Abspielzeit zeigen
    if (this.tracks) this.tracks.setCut(b[e + 3]);
    syncRig(this.player.rig);
  }

  // ------------------------------------------------------------------------
  // Abspielen
  // ------------------------------------------------------------------------

  /** Replay starten; onExit wird beim Verlassen aufgerufen */
  start(onExit) {
    if (!this.canPlay) return false;
    this.onExit = onExit;
    this.active = true;
    this.playing = true;
    this.speedIdx = 0;
    this.t = 0;   // vom Start des Runs (bzw. vom ältesten Bild, wenn der Run länger als 60 s ist)
    this._camInit = false;
    this._shot = null;
    // Zustand jetzt merken, beim Verlassen wiederherstellen
    this._snapshot = this.nodes.map((n) => [n.position.clone(), n.quaternion.clone()]);
    this._buildUI();
    this.ui.hidden = false;
    document.body.classList.add('is-replay');
    this._onKey = (e) => this._key(e);
    window.addEventListener('keydown', this._onKey, true);
    this._render();
    return true;
  }

  stop() {
    if (!this.active) return;
    if (this._rec) { this._recCancel = true; this._rec.stop(); }
    this.active = false;
    window.removeEventListener('keydown', this._onKey, true);
    this.ui.hidden = true;
    document.body.classList.remove('is-replay', 'is-replay-clean');
    if (this._fov != null && this._camera) { this._camera.fov = this._fov; this._camera.updateProjectionMatrix(); }
    this._fov = null;
    this._snapshot.forEach(([p, q], j) => { this.nodes[j].position.copy(p); this.nodes[j].quaternion.copy(q); });
    syncRig(this.player.rig);
    if (this.tracks) this.tracks.setCut(Infinity);
    audio.ride(null);
    const cb = this.onExit;
    this.onExit = null;
    if (cb) cb();
  }

  /** Kamera «Gameplay»: aufgenommene Spielkamera abspielen. false = keine Aufnahme */
  _gameplayCam(camera) {
    const k = Math.max(0, Math.min(this.count - 1, this.t));
    const k0 = Math.floor(k), k1 = Math.min(this.count - 1, k0 + 1), f = k - k0;
    const e0 = this._slot(k0) + this.nodes.length * 7 + 5;
    const e1 = this._slot(k1) + this.nodes.length * 7 + 5;
    const b = this.buf;
    if (!(b[e0 + 7] > 1) || !(b[e1 + 7] > 1)) return false;
    camera.position.set(b[e0] + (b[e1] - b[e0]) * f, b[e0 + 1] + (b[e1 + 1] - b[e0 + 1]) * f, b[e0 + 2] + (b[e1 + 2] - b[e0 + 2]) * f);
    _q.set(b[e0 + 3], b[e0 + 4], b[e0 + 5], b[e0 + 6]);
    _q2.set(b[e1 + 3], b[e1 + 4], b[e1 + 5], b[e1 + 6]);
    camera.quaternion.copy(_q).slerp(_q2, f);
    const fov = b[e0 + 7] + (b[e1 + 7] - b[e0 + 7]) * f;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    this._camPos.copy(camera.position);
    this._camInit = false;   // beim Wechsel auf eine andere Kamera dort neu ansetzen
    return true;
  }

  /** Jedes Bild während des Replays (statt game.update) */
  update(dt, camera) {
    if (!this.active) return;
    this._camera = camera;
    if (this._fov == null) this._fov = camera.fov;
    const rate = SPEEDS[this.speedIdx];
    if (this.playing) {
      this.t = this._frameAt(this._timeOf(this.t) + dt * rate);
      if (this.t >= this.count - 1) { this.t = this.count - 1; this.playing = false; this._render(); if (this._rec) this._rec.stop(); }
    }
    this._apply(this.t);
    this._updateCamera(dt, camera, rate);
    // Fahrtwind passend zur Zeitlupe
    audio.ride(this.playing ? { speed: (this._speed || 0) * rate, ground: !this._air, skid: 0, rail: null, air: this._air, spin: 0, flip: 0 } : null);
    if (this.ui && !this._dragging) {
      const now = this._timeOf(this.t);
      const r = this.duration > 0 ? now / this.duration : 0;
      this._els.bar.value = String(Math.round(r * 1000));
      this._els.fill.style.width = `${(r * 100).toFixed(2)}%`;
      this._els.time.textContent = `${fmt(now)} / ${fmt(this.duration)}`;
    }
  }

  /** Mittelpunkt fürs Licht (Schatten folgen dem Fahrer) */
  get focus() {
    return this._riderPos(this._focus || (this._focus = new THREE.Vector3()));
  }

  _riderPos(out) {
    return this.player.rig.root.getWorldPosition(out);
  }

  /**
   * Auto: welche Einstellung jetzt? Sprung → Stativ an der Landung, Rail →
   * seitlich an der Rail, sonst abwechselnd Follow und Lens. Harte Schnitte
   * (wie im Edit), jede Einstellung hält mindestens ~1.6 s.
   */
  _direct(dt, rate) {
    const kNow = Math.floor(this.t);
    // zurückgesprungen (Loop/Spulen): neu entscheiden
    if (this._shot && kNow < (this._shotK ?? 0) - 2) this._shot = null;
    this._shotK = kNow;
    this._shotT = (this._shotT || 0) + dt * Math.max(0.35, rate);
    const cut = (shot) => {
      this._shot = shot; this._shotT = 0; this._camInit = false; this._cutFov = true;
      if (shot.kind === 'follow' || shot.kind === 'lens') this._lastRide = shot.kind;
    };
    const fixed = this._shot && (this._shot.kind === 'jump' || this._shot.kind === 'rail');
    // bis zur Landung/zum Railende nie schneiden; danach darf das nächste Feature übernehmen
    const busy = fixed && kNow <= this._shot.end;
    const hold = fixed && kNow <= this._shot.until;
    if (!busy) {
      // Das Replay kennt die Zukunft: kommt gleich ein Sprung/eine Rail, steht
      // die Kamera schon dort, bevor der Fahrer abspringt
      const look = Math.min(this.count - 1, kNow + Math.round(RATE * 0.7));
      for (let j = kNow; j <= look; j++) {
        const st = this._stateAt(j);
        if (st !== 1 && st !== 2) continue;
        const end = this._endOf(j, st);
        if (st === 1 && end - j > RATE * 0.7) {
          // Sprung: Stativ seitlich neben der Landung, etwas davor, tief → schaut hoch
          const land = this._posAt(end, new THREE.Vector3());
          const takeoff = this._posAt(j, new THREE.Vector3());
          const dir = land.clone().sub(takeoff).setY(0).normalize();
          const side = (this._jumpSide = -(this._jumpSide || 1));
          const cx = land.x - dir.z * side * 7.5 - dir.x * 5;
          const cz = land.z + dir.x * side * 7.5 - dir.z * 5;
          cut({ kind: 'jump', pos: new THREE.Vector3(cx, heightAt(cx, -cz) + 1.1, cz), end, until: end + RATE * 0.8 });
          return;
        }
        if (st === 2 && end - j > RATE * 0.5) {
          // Rail: seitlich auf Höhe der Railmitte
          const a = this._posAt(j, new THREE.Vector3());
          const b = this._posAt(end, new THREE.Vector3());
          const mid = a.clone().lerp(b, 0.7);
          const dir = b.clone().sub(a).setY(0).normalize();
          const side = (this._railSide = -(this._railSide || 1));
          const cx = mid.x - dir.z * side * 7;
          const cz = mid.z + dir.x * side * 7;
          cut({ kind: 'rail', pos: new THREE.Vector3(cx, Math.max(heightAt(cx, -cz) + 0.6, mid.y + 0.9), cz), end, until: end + RATE * 0.5 });
          return;
        }
        j = end;   // kurzer Hüpfer: weitersuchen
      }
    }
    if (busy || hold) return;
    // Fahren: nach Sprung/Rail zurück, sonst alle ~5 s zwischen Follow und Lens
    const ride = this._shot && (this._shot.kind === 'follow' || this._shot.kind === 'lens');
    if (!ride) cut({ kind: this._lastRide === 'follow' ? 'lens' : 'follow' });
    else if (this._shotT > 5.2) cut({ kind: this._shot.kind === 'lens' ? 'follow' : 'lens' });
  }

  _updateCamera(dt, camera, rate) {
    // Gameplay: genau die Spielkamera aus der Aufnahme (zwischen zwei Bildern weich)
    if (this.cam === 'gameplay' && this._gameplayCam(camera)) return;
    const pos = this._riderPos(_p).add(_v.set(0, 0.9, 0));
    // Auto: Regisseur wählt die Einstellung, danach wie die gewählte Kamera
    let mode = this.cam;
    if (mode === 'gameplay') mode = 'follow';   // Ghost ohne Kameraaufnahme
    if (mode === 'auto') {
      this._direct(dt, rate);
      mode = this._shot.kind;
    }
    // Fahrtrichtung aus der Aufnahme (Position etwas früher)
    const back = this._slot(Math.max(0, Math.floor(this.t) - 6));
    const now = this._slot(Math.floor(this.t));
    _w.set(this.buf[now] - this.buf[back], 0, this.buf[now + 2] - this.buf[back + 2]);
    if (_w.lengthSq() > 0.04) this._dir.lerp(_w.normalize(), 1 - Math.exp(-dt * 3));
    this._dir.normalize();
    const k = 1 - Math.exp(-dt * 4);
    let want;
    let fov = this._fov;

    if (mode === 'follow' || mode === 'orbit' || mode === 'lens') {
      // Kamera hängt fest am Fahrer (wie die Spielkamera): nur der Versatz wird
      // weich nachgezogen, der Blick geht immer genau auf den Fahrer → er bleibt
      // in der Bildmitte (gut für Hochkant-Videos)
      const off = this._off || (this._off = new THREE.Vector3(0, 1.8, 5));
      const goal = _v;
      if (mode === 'lens') {
        // Filmer knapp hinter dem Fahrer, leicht seitlich, tief, Weitwinkel
        const sd = 0.42;
        const c = Math.cos(sd), sn = Math.sin(sd);
        const bx = -(this._dir.x * c - this._dir.z * sn);
        const bz = -(this._dir.x * sn + this._dir.z * c);
        goal.set(bx * 2.7, 0.35 + (this._air ? 0.5 : 0), bz * 2.7);
        fov = Math.min(92, (this._fov || 60) + 22);
      } else if (mode === 'follow') {
        // etwas weiter weg als im Spiel; alle paar Sekunden ein anderer Winkel
        // Winkelwechsel als ruhiger Kameraschwenk (kein Schnitt): ~4 s, sanft
        // anfahren und sanft abbremsen, dann eine Weile halten
        const SWEEP = 3.3;
        const HOLD = 3.5;
        this._sideT = (this._sideT || 0) + dt * Math.max(0.35, rate);
        if (this._sideGoal == null || this._sideT > SWEEP + HOLD) {
          // von hinten, nur leicht zur Seite (sichtbar, aber nicht stark)
          const angles = [0, 0, 0.18, -0.18, 0.28, -0.28, 0.1, -0.1];
          let a = angles[Math.floor(Math.random() * angles.length)];
          if (a === this._sideGoal) a = -a || 0.18;
          this._sideFrom = this._side ?? a;
          this._hFrom = this._camH ?? 1.9;
          this._sideGoal = a;
          this._heightGoal = 1.5 + Math.random() * 0.9;
          this._sideT = this._side == null ? SWEEP : 0;
        }
        const u = Math.min(1, this._sideT / SWEEP);
        const e = u * u * u * (u * (u * 6 - 15) + 10);   // smootherstep: kein Ruck am Anfang und Ende
        this._side = this._sideFrom + (this._sideGoal - this._sideFrom) * e;
        this._camH = this._hFrom + (this._heightGoal - this._hFrom) * e;
        const c = Math.cos(this._side), sn = Math.sin(this._side);
        // Fahrtrichtung um die Hochachse drehen (Seitenwinkel)
        const bx = -(this._dir.x * c - this._dir.z * sn);
        const bz = -(this._dir.x * sn + this._dir.z * c);
        goal.set(bx * 4.6, this._camH, bz * 4.6);
        fov = (this._fov || 60) + 12;   // etwas weitwinkliger: mehr Park im Bild
      } else {
        this._orbitA += dt * 0.45 * Math.max(0.35, rate);
        goal.set(Math.sin(this._orbitA) * 4.2, 1.0, Math.cos(this._orbitA) * 4.2);
      }
      if (!this._camInit) off.copy(goal);
      else off.lerp(goal, 1 - Math.exp(-dt * (mode === 'orbit' ? 8 : mode === 'lens' ? 6 : 3.5)));
      want = _w.copy(pos).add(off);
      this._camPos.copy(want);
      this._camLook.copy(pos);
      this._camInit = true;
    } else {
      // Auto: Stativ (Sprung: an der Landung, Rail: seitlich), schwenkt mit
      want = this._shot.pos;
      const dist = want.distanceTo(pos);
      fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan((mode === 'rail' ? 3.4 : 5.5) / dist)), 18, (this._fov || 60) + 10);
    }

    if (mode === 'follow' || mode === 'orbit' || mode === 'lens') {
      // schon oben gesetzt
    } else if (!this._camInit) {
      this._camPos.copy(want);
      this._camLook.copy(pos);
      this._camInit = true;
    } else {
      this._camPos.lerp(want, 1);
      this._camLook.lerp(pos, 1 - Math.exp(-dt * 16));
    }
    // nie unter den Schnee
    const ground = heightAt(this._camPos.x, -this._camPos.z) + 0.4;
    if (this._camPos.y < ground) this._camPos.y = ground;
    camera.position.copy(this._camPos);
    camera.lookAt(this._camLook);
    if (this._cutFov) { camera.fov = fov; camera.updateProjectionMatrix(); this._cutFov = false; }
    else if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------------------
  // Bedienung
  // ------------------------------------------------------------------------

  _key(e) {
    if (!this.active) return;
    const k = e.key.toLowerCase();
    let used = true;
    if (k === ' ' || k === 'enter') this._toggle();
    else if (k === 'arrowleft') this._seek(-2);
    else if (k === 'arrowright') this._seek(2);
    else if (k === 's') this._cycleSpeed();
    else if (k === 'c') this._cycleCam();
    else if (k >= '1' && k <= String(CAMS.length) && k.length === 1) this._setCam(CAMS[Number(k) - 1]);
    else if (k === 'h') document.body.classList.toggle('is-replay-clean');
    else if (k === 'escape' || k === 'backspace') this.stop();
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }

  /**
   * Replay als Video speichern: von vorne abspielen, das 3D-Bild (ohne Knöpfe)
   * aufnehmen und am Ende herunterladen. MP4, wenn der Browser es kann, sonst WebM.
   */
  _record() {
    if (this._rec) return;
    const canvas = document.getElementById('scene');
    if (!canvas || !canvas.captureStream || typeof MediaRecorder === 'undefined') {
      this._saveLabel('Not supported');
      return;
    }
    const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const type = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    let rec;
    try {
      rec = new MediaRecorder(canvas.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 8e6 } : undefined);
    } catch (err) {
      this._saveLabel('Not supported');
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      this._rec = null;
      this.ui.classList.remove('is-recording');
      if (this._recCancel || !chunks.length) { this._recCancel = false; this._saveLabel('Video'); return; }
      const blob = new Blob(chunks, { type: type || 'video/webm' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `steezers-replay.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this._saveLabel('Saved ✓');
      setTimeout(() => this._saveLabel('Video'), 2500);
    };
    // von vorne, normale Geschwindigkeit
    this.t = 0;
    this.playing = true;
    this._camInit = false;
    this._recCancel = false;
    this._rec = rec;
    this.ui.classList.add('is-recording');
    this._saveLabel('Recording…');
    rec.start(500);
    this._render();
  }

  /** Video-Knopf: Auswahl TikTok / Wide (Export Bild für Bild), sonst Live-Aufnahme */
  _saveClick() {
    const menu = this.ui.querySelector('.replay__savemenu');
    if (this.exporter && canExportFrames()) {
      menu.hidden = !menu.hidden;
    } else {
      this._record();
    }
  }

  async _export(key) {
    this.ui.querySelector('.replay__savemenu').hidden = true;
    if (!this.exporter) return;
    this.ui.classList.add('is-exporting');
    await this.exporter.start(this, key, this.quality);
    const wait = () => {
      if (this.exporter.active) { requestAnimationFrame(wait); return; }
      this.ui.classList.remove('is-exporting');
    };
    wait();
  }

  _saveLabel(text) {
    const l = this.ui && this.ui.querySelector('.replay__save-label');
    if (l) l.textContent = text;
  }

  _toggle() {
    if (!this.playing && this.t >= this.count - 1) this.t = 0;
    this.playing = !this.playing;
    this._render();
  }

  _seek(sec) {
    this.t = this._frameAt(this._timeOf(this.t) + sec);
    this._shot = null;   // Auto: nach dem Springen neu entscheiden
  }

  _cycleSpeed() {
    this.speedIdx = (this.speedIdx + 1) % SPEEDS.length;
    this._render();
  }

  _setCam(c) {
    this.cam = c;
    this._camInit = false;
    this._shot = null;
    if (this._camera && this._fov != null) { this._camera.fov = this._fov; this._camera.updateProjectionMatrix(); }
    this._render();
  }

  _cycleCam() {
    this._setCam(CAMS[(CAMS.indexOf(this.cam) + 1) % CAMS.length]);
  }

  _buildUI() {
    if (this.ui) return;
    const el = document.createElement('div');
    el.className = 'replay';
    el.hidden = true;
    el.innerHTML = `
      <div class="replay__tag"><span class="replay__dot"></span>Replay</div>
      <div class="replay__bar">
        <button class="replay__btn replay__play" data-r="play" type="button" aria-label="Play or pause"></button>
        <div class="replay__track">
          <div class="replay__fill"></div>
          <input class="replay__range" type="range" min="0" max="1000" step="1" value="0" aria-label="Timeline">
        </div>
        <span class="replay__time mono">0:00 / 0:00</span>
        <div class="replay__group" role="group" aria-label="Speed">
          ${SPEEDS.map((s, i) => `<button class="replay__chip mono" data-r="speed" data-i="${i}" type="button">${s}×</button>`).join('')}
        </div>
        <div class="replay__group" role="group" aria-label="Camera">
          ${CAMS.map((c) => `<button class="replay__chip mono" data-r="cam" data-c="${c}" type="button">${CAM_LABEL[c]}</button>`).join('')}
        </div>
        <button class="replay__chip replay__chip--ghost replay__save mono" data-r="save" type="button" title="Save the replay as a video file" aria-label="Download video"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3v11m0 0-4.5-4.5M12 14l4.5-4.5M4 17v3h16v-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="replay__save-label">Video</span></button>
        <div class="replay__savemenu" hidden>
          <div class="replay__saverow" role="group" aria-label="Quality">
            <span class="replay__savelbl mono">Quality</span>
            ${Object.entries(EXPORT_QUALITY).map(([k, q]) => `<button class="replay__chip mono" data-r="quality" data-q="${k}" type="button" title="${q.hint}">${q.label}</button>`).join('')}
          </div>
          <div class="replay__saverow">
            <span class="replay__savelbl mono">Format</span>
            <button class="replay__chip mono" data-r="export" data-k="tiktok" type="button">TikTok 9:16</button>
            <button class="replay__chip mono" data-r="export" data-k="wide" type="button">Wide 16:9</button>
          </div>
        </div>
        <button class="replay__chip replay__chip--ghost mono" data-r="clean" type="button" title="Hide all buttons (H)">Hide UI</button>
        <button class="replay__chip replay__chip--exit mono" data-r="exit" type="button">Exit</button>
      </div>
      <div class="replay__keys mono"><b>Space</b> play · <b>←→</b> skip · <b>S</b> slow-mo · <b>C</b> camera · <b>H</b> hide UI · <b>Esc</b> exit</div>`;
    document.body.appendChild(el);
    this.ui = el;
    this._els = {
      play: el.querySelector('.replay__play'),
      bar: el.querySelector('.replay__range'),
      fill: el.querySelector('.replay__fill'),
      time: el.querySelector('.replay__time'),
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      const r = b.dataset.r;
      if (r === 'play') this._toggle();
      else if (r === 'speed') { this.speedIdx = Number(b.dataset.i); this._render(); }
      else if (r === 'cam') this._setCam(b.dataset.c);
      else if (r === 'clean') document.body.classList.add('is-replay-clean');
      else if (r === 'save') this._saveClick();
      else if (r === 'export') this._export(b.dataset.k);
      else if (r === 'quality') { this.quality = b.dataset.q; try { localStorage.setItem('steezers.exportQ', this.quality); } catch (err) { /* egal */ } this._render(); }
      else if (r === 'exit') this.stop();
    });
    const bar = this._els.bar;
    bar.addEventListener('input', () => {
      this._dragging = true;
      this.t = this._frameAt((Number(bar.value) / 1000) * this.duration);
      this._els.fill.style.width = `${Number(bar.value) / 10}%`;
    });
    bar.addEventListener('change', () => { this._dragging = false; });
    // Klick ins Bild bei versteckter Oberfläche: wieder zeigen
    window.addEventListener('pointerdown', (e) => {
      if (this.active && document.body.classList.contains('is-replay-clean') && !e.target.closest('.replay__bar')) {
        document.body.classList.remove('is-replay-clean');
      }
    });
  }

  _render() {
    if (!this.ui) return;
    this._els.play.classList.toggle('is-playing', this.playing);
    for (const b of this.ui.querySelectorAll('[data-r="speed"]')) b.classList.toggle('is-on', Number(b.dataset.i) === this.speedIdx);
    for (const b of this.ui.querySelectorAll('[data-r="cam"]')) b.classList.toggle('is-on', b.dataset.c === this.cam);
    for (const b of this.ui.querySelectorAll('[data-r="quality"]')) b.classList.toggle('is-on', b.dataset.q === this.quality);
  }
}

function fmt(s) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
