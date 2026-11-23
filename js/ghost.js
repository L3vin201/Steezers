// ==========================================================================
// ghost.js – Ghost: der eigene beste Run fährt halb durchsichtig mit
//
// Aufnahme: während des Runs 15-mal pro Sekunde die Haltung des Fahrers
// (gleiches Format wie bei den Online-Fahrern, captureRig). Ist der Run im
// Ziel ein neuer Bestwert für diesen Park, wird er als Ghost gespeichert:
//   - immer im Browser (IndexedDB), auch für Gäste
//   - angemeldet zusätzlich im Backend (Supabase Storage, Bucket "ghosts",
//     Datei <user-id>/<park>.bin) → auf jedem Gerät da
// Abspielen: startet mit dem Run (gleiche Run-Zeit), weich interpoliert.
// Aus: in den Einstellungen (Ghost), in einer Crew, im Replay, nach Teleport.
// Datei: kleiner Kopf (JSON) + Float32 (Zeit, Positionen) + Int16 (Drehungen),
// mit gzip gepackt (~100–200 KB pro Minute).
// ==========================================================================

import * as THREE from 'three';
import { GATE } from './gate.js';
import { buildRider, syncRig } from './player.js';
import { resolveOutfit, outfit } from './outfit.js';
import { captureRig, JOINT_POS, nameTag, disposeTag } from './remote.js';
import { settings } from './settings.js';
import { party } from './party.js';
import { auth } from './auth.js';
import { LINE, heightAt } from './park.js';
import { loadBest } from './tricks.js';
import { lineById } from './lines.js';

const RATE = 15;                 // Bilder pro Sekunde
const MAX_SEC = 240;             // länger wird nicht aufgenommen
const NPOS = JOINT_POS.filter(Boolean).length;
const NJ = JOINT_POS.length;
const F32 = 1 + 3 + 3 + NPOS * 3;   // Zeit, Wurzel, Pivot, Gelenk-Positionen
const I16 = 4 + NJ * 4;             // Pivot-Drehung, Gelenk-Drehungen
const BUCKET = 'ghosts';
const VERSION = 1;

// --------------------------------------------------------------------------
// Speicher im Browser (IndexedDB)
// --------------------------------------------------------------------------
let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((resolve) => {
      try {
        const r = indexedDB.open('steezers-ghosts', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('g');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve(null);
      } catch (err) { resolve(null); }
    });
  }
  return dbP;
}
async function idbGet(key) {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const r = d.transaction('g').objectStore('g').get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    } catch (err) { resolve(null); }
  });
}
/** Lokaler Eintrag gehört dem aktuellen Spieler? (Gast-Runs gehören jedem, bis sie übernommen sind) */
const mine = (l) => !!(l && l.bytes && (!l.uid || l.uid === (auth.user ? auth.user.id : null)));

async function idbKeys() {
  const d = await db();
  if (!d) return [];
  return new Promise((resolve) => {
    try {
      const r = d.transaction('g').objectStore('g').getAllKeys();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => resolve([]);
    } catch (err) { resolve([]); }
  });
}

async function idbSet(key, val) {
  const d = await db();
  if (!d) return;
  try { d.transaction('g', 'readwrite').objectStore('g').put(val, key); } catch (err) { /* voll / privat */ }
}

// --------------------------------------------------------------------------
// Packen / Entpacken
// --------------------------------------------------------------------------
async function gzip(buf, back = false) {
  const S = back ? globalThis.DecompressionStream : globalThis.CompressionStream;
  if (!S) return back ? null : buf;
  try {
    const stream = new Blob([buf]).stream().pipeThrough(new S('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (err) { return back ? null : buf; }
}

/** Aufnahme → Bytes (gzip, falls der Browser das kann) */
async function encode(rec, head) {
  const n = rec.n;
  const hj = new TextEncoder().encode(JSON.stringify({ ...head, v: VERSION, n, rate: RATE }));
  const off = 4 + hj.length;
  const pad = (4 - (off % 4)) % 4;
  const total = off + pad + n * F32 * 4 + n * I16 * 2;
  const out = new Uint8Array(total);
  new DataView(out.buffer).setUint32(0, hj.length, true);
  out.set(hj, 4);
  const a = new Float32Array(out.buffer, off + pad, n * F32);
  a.set(rec.f.subarray(0, n * F32));
  const b = new Int16Array(out.buffer, off + pad + n * F32 * 4, n * I16);
  b.set(rec.q.subarray(0, n * I16));
  return gzip(out);
}

/** Bytes → { head, f, q } (oder null) */
async function decode(bytes) {
  try {
    let u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u[0] === 0x1f && u[1] === 0x8b) u = await gzip(u, true);
    if (!u) return null;
    const buf = u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
    const hl = new DataView(buf).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    if (head.v !== VERSION || !head.n) return null;
    const off = 4 + hl;
    const pad = (4 - (off % 4)) % 4;
    const f = new Float32Array(buf, off + pad, head.n * F32);
    const q = new Int16Array(buf, off + pad + head.n * F32 * 4, head.n * I16);
    return { head, f, q };
  } catch (err) { return null; }
}

/**
 * Veraltet? Gespeichert wird im Ziel, das letzte Bild liegt also beim Ziel des
 * Parks. Wurde der Park seither umgebaut (Ziel verschoben, z. B. City Air),
 * passt der Run nicht mehr zum Gelände: nicht mehr zeigen, der nächste Run
 * im Ziel ersetzt ihn (auch mit weniger Punkten).
 */
function stale(d, park) {
  if (!d || !d.head || !d.head.n) return true;
  const line = park === LINE.id ? LINE : lineById(park);
  if (!line || line.id !== park || !(line.finish > 0)) return false;
  const dLast = -d.f[(d.head.n - 1) * F32 + 3];
  return Math.abs(dLast - line.finish) > 8;
}

// --------------------------------------------------------------------------
// Ghost
// --------------------------------------------------------------------------
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const fmt = (v) => Math.round(v || 0).toLocaleString('en-US');

class Ghost {
  constructor() {
    this.scene = null;
    this.rec = null;          // laufende Aufnahme
    this.data = null;         // geladener Ghost { head, f, q }
    this.park = '';
    this.rig = null;
    this._next = 0;
    this._loading = '';
    this._staleRemote = new Set();   // Parks, deren Datei im Backend veraltet ist
  }

  init(scene, renderer, camera) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    window.addEventListener('steezers:run', (e) => this._onFinish(e.detail));
    // nach dem Anmelden: Ghost aus dem Backend holen
    this._uid = null;
    auth.subscribe(() => {
      const uid = auth.user ? auth.user.id : null;
      if (uid === this._uid) return;
      this._uid = uid;
      if (uid) this._syncUp();                // Gast-Runs ins Konto übernehmen
      if (this.park) this.park = '';          // nächstes Bild: neu laden (mit/ohne Backend)
    });
  }

  // ---------- Aufnahme ----------
  _startRec() {
    this.rec = { f: new Float32Array(RATE * MAX_SEC * F32), q: new Int16Array(RATE * MAX_SEC * I16), n: 0 };
    this._next = 0;
  }

  _sample(game) {
    const rec = this.rec;
    if (!rec || rec.n >= RATE * MAX_SEC) return;
    const rig = game.player.rig;
    const j = captureRig(rig);
    let fi = rec.n * F32;
    let qi = rec.n * I16;
    const F = rec.f;
    const Q = rec.q;
    F[fi++] = game.runTime;
    const rp = rig.root.position;
    const pp = rig.pivot.position;
    F[fi++] = rp.x; F[fi++] = rp.y; F[fi++] = rp.z;
    F[fi++] = pp.x; F[fi++] = pp.y; F[fi++] = pp.z;
    const pq = rig.pivot.quaternion;
    Q[qi++] = pq.x * 32767; Q[qi++] = pq.y * 32767; Q[qi++] = pq.z * 32767; Q[qi++] = pq.w * 32767;
    let k = 0;
    for (const withPos of JOINT_POS) {
      Q[qi++] = j[k] * 32767; Q[qi++] = j[k + 1] * 32767; Q[qi++] = j[k + 2] * 32767; Q[qi++] = j[k + 3] * 32767;
      k += 4;
      if (withPos) { F[fi++] = j[k]; F[fi++] = j[k + 1]; F[fi++] = j[k + 2]; k += 3; }
    }
    rec.n++;
  }

  async _onFinish({ lineId, score }) {
    if (GATE) return null;   // Grosses Update (gate.js): kein Ghost
    const rec = this.rec;
    this.rec = null;
    if (!rec || rec.n < RATE * 3 || !lineId || !(score > 0)) return;
    const prev = await this._localState(lineId);
    const have = this.data && this.park === lineId ? this.data.head.score : prev.score;
    if (!prev.stale && score <= (have || 0)) return;
    // Bestwert von früher (vor den Replays, ohne gespeichertes Replay): ein
    // schlechterer Run wird nie zum Best-Run-Replay. Ausnahme: der gespeicherte
    // Run ist veraltet (Park umgebaut) – dann zählt der neue.
    const best = Math.max((auth.profile && auth.profile.bests && auth.profile.bests[lineId]) || 0, loadBest(lineId) || 0);
    if (!prev.stale && score < best) return;
    const head = { park: lineId, score, outfit: { ...outfit.ids }, at: Date.now(), name: auth.profile ? auth.profile.username : '' };
    const bytes = await encode(rec, head);
    // ab dem nächsten Run fährt der neue Bestwert mit
    const d = await decode(bytes);
    if (d && LINE.id === lineId) { this.data = d; this._buildRig(); }
    idbSet(lineId, { score, bytes, at: Date.now(), uid: auth.user ? auth.user.id : null });
    if (auth.signedIn && auth.client && auth.user) {
      try {
        await auth.client.storage.from(BUCKET).upload(`${auth.user.id}/${encodeURIComponent(lineId)}.bin`, new Blob([bytes], { type: 'application/octet-stream' }), { upsert: true, contentType: 'application/octet-stream' });
      } catch (err) { /* Bucket fehlt / offline: bleibt im Browser */ }
    }
  }

  /**
   * Für die Replays-Seite: welche Parks haben einen Ghost?
   * Map park → { score, at } (Browser), plus Dateien im Backend.
   */
  async overview(parks) {
    if (GATE) return new Map();   // Grosses Update (gate.js): kein Ghost
    const out = new Map();
    for (const p of parks) {
      const l = await idbGet(p);
      if (mine(l) && !stale(await decode(l.bytes), p)) out.set(p, { score: l.score, at: l.at || 0 });
    }
    if (auth.signedIn && auth.client && auth.user) {
      try {
        const { data } = await auth.client.storage.from(BUCKET).list(auth.user.id, { limit: 100 });
        for (const f of data || []) {
          const p = decodeURIComponent(String(f.name || '').replace(/\.bin$/, ''));
          if (parks.includes(p) && !out.has(p) && !this._staleRemote.has(p)) out.set(p, { score: 0, at: Date.parse(f.updated_at || f.created_at || '') || 0 });
        }
      } catch (err) { /* offline / kein Bucket */ }
    }
    return out;
  }

  /** Lokaler Run eines Parks: Punkte und ob er veraltet ist (Park umgebaut) */
  async _localState(park) {
    const l = await idbGet(park);
    if (!mine(l)) return { score: 0, stale: false };
    const isStale = stale(await decode(l.bytes), park);
    return { score: isStale ? 0 : l.score, stale: isStale };
  }

  /**
   * Nach dem Anmelden: Runs, die als Gast (oder offline) gefahren wurden,
   * ins Konto übernehmen – wenn das Konto dort keinen besseren hat.
   */
  async _syncUp() {
    if (GATE) return null;   // Grosses Update (gate.js): kein Ghost
    if (!auth.signedIn || !auth.client || !auth.user) return;
    const uid = auth.user.id;
    for (const park of await idbKeys()) {
      const l = await idbGet(park);
      if (!l || !l.bytes || (l.uid && l.uid !== uid)) continue;
      const path = `${uid}/${encodeURIComponent(park)}.bin`;
      let better = true;
      try {
        const { data: blob, error } = await auth.client.storage.from(BUCKET).download(path);
        if (!error && blob) {
          const r = await decode(new Uint8Array(await blob.arrayBuffer()));
          if (r && r.head.score >= l.score) better = false;
        }
      } catch (err) { /* nicht da */ }
      if (better) {
        try {
          const { error } = await auth.client.storage.from(BUCKET).upload(path, new Blob([l.bytes], { type: 'application/octet-stream' }), { upsert: true, contentType: 'application/octet-stream' });
          if (error) continue;
        } catch (err) { continue; }
      }
      // gehört jetzt diesem Konto (anderes Konto auf dem Gerät sieht ihn nicht)
      idbSet(park, { ...l, uid });
    }
  }

  // ---------- Laden ----------
  async _load(park) {
    if (GATE) return null;   // Grosses Update (gate.js): kein Ghost
    this._loading = park;
    const d = await this._fetch(park);
    if (this._loading !== park) return;
    this.data = d;
    this._buildRig();
  }

  /** Ghost eines Parks holen: Browser, angemeldet auch Backend (besserer gewinnt) */
  async _fetch(park) {
    let d = null;
    const l = await idbGet(park);
    if (mine(l)) d = await decode(l.bytes);
    if (stale(d, park)) d = null;
    // angemeldet: Backend fragen (anderes Gerät, besserer Run)
    if (auth.signedIn && auth.client && auth.user) {
      try {
        const { data: blob, error } = await auth.client.storage.from(BUCKET).download(`${auth.user.id}/${encodeURIComponent(park)}.bin`);
        if (!error && blob) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const r = await decode(bytes);
          if (r && stale(r, park)) this._staleRemote.add(park);
          else if (r) this._staleRemote.delete(park);
          if (r && !stale(r, park) && (!d || r.head.score > d.head.score)) { d = r; idbSet(park, { score: r.head.score, bytes, at: r.head.at || Date.now(), uid: auth.user.id }); }
        }
      } catch (err) { /* offline */ }
    }
    return d;
  }

  /**
   * Bestwert als Replay abspielbar machen (Seite Replays → Watch replay):
   * jede Ghost-Haltung auf den eigenen Fahrer legen und in den Replay-Puffer
   * schreiben. Danach game.replay.start(). Rückgabe false = kein Run da.
   */
  async toReplay(game, park) {
    const d = this.data && this.park === park ? this.data : await this._fetch(park);
    if (!d || !game || !game.replay) return false;
    this.hide();
    const rig = game.player.rig;
    const joints = jointsOf(rig);
    const rp = game.replay;
    rp.clear();
    const { f, head } = d;
    let px = f[1], pz = f[3];
    for (let i = 0; i < head.n; i++) {
      const t = f[i * F32];
      this._applyPose(rig, joints, d, t);
      const x = rig.root.position.x, y = rig.root.position.y, z = rig.root.position.z;
      const speed = i ? Math.hypot(x - px, z - pz) * RATE : 0;
      px = x; pz = z;
      let air = false;
      try { air = y - heightAt(x, -z) > 0.45; } catch (err) { /* egal */ }
      rp.pushFrame(t, speed, air ? 1 : 0);
    }
    return rp.canPlay;
  }

  _buildRig() {
    this._dropRig();
    if (!this.data || !this.scene) return;
    const rig = buildRider(resolveOutfit(this.data.head.outfit || {}));
    // ganz durchsichtig: eigene Materialien (einmal kompiliert, nie umschalten)
    const seen = new Map();
    rig.root.traverse((o) => {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; }
      if (!o.material) return;
      const conv = (m) => {
        if (!seen.has(m)) {
          const g = m.clone();
          g.onBeforeCompile = m.onBeforeCompile;
          g.customProgramCacheKey = m.customProgramCacheKey;
          g.transparent = true;
          g.opacity = 0.35;
          g.depthWrite = false;
          seen.set(m, g);
        }
        return seen.get(m);
      };
      o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    });
    this._mats = [...seen.values()];
    this.tag = nameTag(fmt(this.data.head.score), 'Your best');
    rig.root.add(this.tag);
    rig.root.visible = false;
    this.rig = rig;
    this.joints = jointsOf(rig);
    const add = () => { if (this.rig === rig) this.scene.add(rig.root); };
    try {
      if (this.renderer && this.renderer.compileAsync) this.renderer.compileAsync(rig.root, this.camera, this.scene).then(add, add);
      else add();
    } catch (err) { add(); }
  }

  _dropRig() {
    if (!this.rig) return;
    this.scene.remove(this.rig.root);
    if (this.tag) disposeTag(this.tag);
    for (const m of this._mats || []) m.dispose();
    this.rig = null;
    this.tag = null;
  }

  // ---------- jedes Bild ----------
  tick(dt, game) {
    if (!game || !this.scene) return;
    // Park gewechselt: Ghost laden
    if (LINE.id !== this.park) {
      this.park = LINE.id;
      this.data = null;
      this._dropRig();
      this._load(this.park);
    }
    const running = game.active && game.phase === 'run' && !game.replay.active && !game.tricks.noScore;
    // Aufnahme: neuer Run (Run-Zeit springt zurück) → neu beginnen
    if (running) {
      if (!this.rec || game.runTime + 0.05 < this._lastT) this._startRec();
      if (!game.player.finished && game.runTime >= this._next) {
        this._sample(game);
        this._next = game.runTime + 1 / RATE;
      }
      this._lastT = game.runTime;
    } else if (game.tricks && game.tricks.noScore) this.rec = null;
    // Abspielen
    const show = running && this.rig && this.data && settings.get('ghost') === true && !party.isCrew;
    if (!show) { if (this.rig) this.rig.root.visible = false; return; }
    this._pose(game.runTime);
  }

  _pose(t) {
    const { f, head } = this.data;
    if (t > f[(head.n - 1) * F32] + 0.3) { this.rig.root.visible = false; return; }
    this._applyPose(this.rig, this.joints, this.data, t);
    this.rig.root.visible = true;
  }

  /** Ghost ausblenden (z. B. während ein Replay läuft) */
  hide() { if (this.rig) this.rig.root.visible = false; }

  /** Haltung zur Run-Zeit t auf einen Fahrer legen */
  _applyPose(rig, joints, data, t) {
    const { f, q, head } = data;
    const n = head.n;
    // Bild suchen (gleichmässig ~1/15 s: direkt schätzen, dann nachrücken)
    let i = Math.max(0, Math.min(n - 2, Math.floor(t * RATE)));
    while (i > 0 && f[i * F32] > t) i--;
    while (i < n - 2 && f[(i + 1) * F32] <= t) i++;
    const a = i * F32;
    const b = Math.min(n - 1, i + 1) * F32;
    const ta = f[a];
    const tb = f[b];
    const k = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    // Teleport (Respawn): nicht durchs Bild gleiten
    const jump = (f[a + 1] - f[b + 1]) ** 2 + (f[a + 2] - f[b + 2]) ** 2 + (f[a + 3] - f[b + 3]) ** 2 > 64;
    const kk = jump ? (k > 0.5 ? 1 : 0) : k;
    const L = (o) => f[a + o] + (f[b + o] - f[a + o]) * kk;
    rig.root.position.set(L(1), L(2), L(3));
    rig.pivot.position.set(L(4), L(5), L(6));
    const qa = i * I16;
    const qb = Math.min(n - 1, i + 1) * I16;
    const slq = (out, o) => {
      _q.set(q[qa + o], q[qa + o + 1], q[qa + o + 2], q[qa + o + 3]);
      _q2.set(q[qb + o], q[qb + o + 1], q[qb + o + 2], q[qb + o + 3]);
      if (_q.lengthSq() < 1 || _q2.lengthSq() < 1) return;
      _q.normalize().slerp(_q2.normalize(), kk);
      out.copy(_q);
    };
    slq(rig.pivot.quaternion, 0);
    let qo = 4;
    let fo = 7;
    for (let j = 0; j < NJ; j++) {
      const [o, withPos] = joints[j];
      slq(o.quaternion, qo);
      qo += 4;
      if (withPos) { o.position.set(L(fo), L(fo + 1), L(fo + 2)); fo += 3; }
    }
    syncRig(rig);
  }
}

/** gleiche Reihenfolge wie remote.js joints() */
function jointsOf(rig) {
  const out = [[rig.hips, true], [rig.torso, false], [rig.head, false]];
  for (const S of ['L', 'R']) {
    const a = rig.arms[S];
    out.push([a.shoulder, false], [a.elbow, false], [a.hand, false], [a.pole, true]);
  }
  for (const S of ['L', 'R']) {
    const l = rig.legs[S];
    out.push([l.hip, false], [l.knee, false], [l.ankle, false], [l.ski, true]);
  }
  return out;
}

export const ghost = new Ghost();
