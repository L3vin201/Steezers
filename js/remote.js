// ==========================================================================
// remote.js – die anderen Fahrer einer Party im eigenen Park
//
// captureRig() packt alle Gelenke des eigenen Fahrers in ein flaches Array
// (Quaternionen + ein paar Positionen). Die anderen bauen daraus denselben
// Fahrer in seinem Outfit nach: Grabs, Lift, Sturz – alles sieht gleich aus.
// Zwischen den Paketen (~10/s) wird weich interpoliert, mit kurzer
// Vorhersage über die Geschwindigkeit.
// Dazu: Namensschild über dem Kopf und das Live-Board oben rechts im HUD.
// ==========================================================================

import * as THREE from 'three';
import { buildRider, syncRig } from './player.js';
import { resolveOutfit } from './outfit.js';
import { party } from './party.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v) => Math.round(v || 0).toLocaleString('en-US');

/** Gelenke in fester Reihenfolge: [Knoten, mit Position?] */
function joints(rig) {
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

const r3 = (v) => Math.round(v * 1000) / 1000;

/** Eigener Fahrer → flaches Array (für den Versand) */
export function captureRig(rig) {
  const arr = [];
  for (const [o, withPos] of joints(rig)) {
    // weggeflogene Ski (Sturz) hängen nicht mehr am Fuss: Grundstellung senden
    const free = o.userData && o.userData.free;
    const q = free ? _q0 : o.quaternion;
    arr.push(r3(q.x), r3(q.y), r3(q.z), r3(q.w));
    if (withPos) {
      if (free) arr.push(0, r3(rig.skiY ?? -0.1), 0);
      else arr.push(r3(o.position.x), r3(o.position.y), r3(o.position.z));
    }
  }
  return arr;
}
const _q0 = new THREE.Quaternion();

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
// Abspiel-Verzögerung pro Fahrer: so viel, wie ein Paket umfasst plus das
// gemessene Wackeln der Verbindung (dann ist das nächste Bild fast immer da).
// Ändert sich weich (Abspieltempo ±15 %), damit nichts springt.
const DELAY_MIN = 180;
const DELAY_MAX = 900;
const DELAY_PAD = 70;
const EXTRAPOLATE = 250;  // ms: fehlt ein Paket, so lange weiterrutschen lassen
const _v = new THREE.Vector3();

/** Ein anderer Fahrer: Modell, Namensschild, geglättete Werte */
class Remote {
  constructor(scene, member, renderer = null, camera = null) {
    this.id = member.id;
    this.outfitKey = '';
    this.rig = buildRider(resolveOutfit(member.outfit));
    this.outfitKey = JSON.stringify(member.outfit || {});
    const own = new Map();
    this.rig.root.traverse((o) => {
      if (!o.material || Array.isArray(o.material)) return;
      // Stöcke/Bindungen teilen sich Materialien mit allen Fahrern: eigene Kopie,
      // damit "Pause = durchsichtig" nur diesen Fahrer betrifft
      const m = o.material;
      if (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) {
        if (!own.has(m)) own.set(m, m.clone());
        o.material = own.get(m);
      }
      if (o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.5;
    });
    // Pause = halbdurchsichtig: dafür eigene Kopien der Materialien, einmal
    // vorkompiliert. Umschalten tauscht nur das Material (vorher wurde
    // transparent umgestellt → Shader neu kompilieren → spürbares Ruckeln).
    this.swaps = [];
    const ghostOf = new Map();
    const ghost = (m) => {
      if (!ghostOf.has(m)) {
        const g = m.clone();
        g.onBeforeCompile = m.onBeforeCompile;
        g.customProgramCacheKey = m.customProgramCacheKey;
        g.transparent = true;
        g.opacity = 0.32;
        g.depthWrite = false;
        ghostOf.set(m, g);
      }
      return ghostOf.get(m);
    };
    this.rig.root.traverse((o) => {
      if (!o.material) return;
      const norm = o.material;
      const gh = Array.isArray(norm) ? norm.map(ghost) : ghost(norm);
      this.swaps.push([o, norm, gh, !!o.castShadow]);
    });
    this.joints = joints(this.rig);
    this.name = member.name;
    this.ghost = '';
    this.tag = nameTag(member.name);
    this.rig.root.add(this.tag);
    this.scene = scene;
    this.ready = false;
    // Shader vorab im Hintergrund kompilieren (normal + durchsichtig), erst
    // danach in die Szene – so ruckelt nichts, wenn jemand dazukommt/pausiert
    const add = () => { if (!this.disposed) { scene.add(this.rig.root); this.ready = true; } };
    if (renderer && camera && renderer.compileAsync) {
      try {
        this._swap(true);
        const job = renderer.compileAsync(this.rig.root, camera, scene);
        this._swap(false);
        job.then(add, add);
        setTimeout(add, 4000); // Sicherheitsnetz
      } catch (err) { this._swap(false); add(); }
    } else add();
    this.fresh = true;
    this.vel = new THREE.Vector3();
    this.lastAt = 0;
  }

  /** Normale oder durchsichtige Materialien einsetzen (ohne Neu-Kompilieren) */
  _swap(on) {
    for (const [o, norm, gh, shadow] of this.swaps) {
      o.material = on ? gh : norm;
      if (o.isMesh) o.castShadow = on ? false : shadow;
    }
  }

  /** Pausiert: halbdurchsichtig, Schild mit "Paused" */
  setGhost(tag) {
    if (this.ghost === tag) return;
    const was = !!this.ghost;
    this.ghost = tag;
    if (was !== !!tag) this._swap(!!tag);
    this.setName(this.name, tag);
  }

  setName(name, paused = this.ghost) {
    this.name = name;
    name = paused ? `${name} · ${paused}` : name;
    if (this.tag.userData.name === name) return;
    this.rig.root.remove(this.tag);
    disposeTag(this.tag);
    this.tag = nameTag(name);
    this.rig.root.add(this.tag);
  }

  /**
   * Abspielen mit kleiner Verzögerung: aus dem Puffer die zwei Haltungen um
   * den Abspielzeitpunkt nehmen und dazwischen weich überblenden.
   */
  update(dt, d) {
    const rig = this.rig;
    const buf = d.buf;
    if (!buf || !buf.length) return;
    const want = Math.min(DELAY_MAX, Math.max(DELAY_MIN, (d.span || 200) + (d.jit || 0) + DELAY_PAD));
    if (d.delay === undefined) d.delay = want;
    else d.delay += Math.max(-dt * 150, Math.min(dt * 150, want - d.delay));
    const play = performance.now() + d.offset - d.delay;
    let a = buf[0];
    let b = null;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i].ts <= play) a = buf[i];
      else { b = buf[i]; break; }
    }
    if (a.ts > play) b = null; // Abspielzeit noch vor dem ersten Bild: erstes halten
    const t = b ? Math.min(1, Math.max(0, (play - a.ts) / Math.max(1, b.ts - a.ts))) : 0;
    // Teleport (Respawn, Neustart): nicht durchs Bild gleiten
    const jump = b && (a.p[0] - b.p[0]) ** 2 + (a.p[1] - b.p[1]) ** 2 + (a.p[2] - b.p[2]) ** 2 > 64;
    const to = b && !jump ? b : null;
    const k = to ? t : 0;
    const src = jump && t > 0.5 ? b : a;

    const lerp3 = (out, A, B) => (B ? out.set(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k) : out.set(A[0], A[1], A[2]));
    lerp3(rig.root.position, src.p, to && to.p);
    // Paket noch nicht da: mit dem letzten Tempo kurz weiterfahren statt stehen
    if (!b && play > a.ts && buf.length > 1) {
      const p0 = buf[buf.length - 2];
      const span = a.ts - p0.ts;
      const far = (a.p[0] - p0.p[0]) ** 2 + (a.p[1] - p0.p[1]) ** 2 + (a.p[2] - p0.p[2]) ** 2 > 64; // Respawn: nicht wegschleudern
      if (span > 0 && span < 400 && !far) {
        const e = Math.min(play - a.ts, EXTRAPOLATE) / span;
        rig.root.position.x += (a.p[0] - p0.p[0]) * e;
        rig.root.position.y += (a.p[1] - p0.p[1]) * e;
        rig.root.position.z += (a.p[2] - p0.p[2]) * e;
      }
    }
    lerp3(rig.pivot.position, src.pv, to && to.pv);
    _q.set(src.q[0], src.q[1], src.q[2], src.q[3]).normalize();
    if (to) {
      _q2.set(to.q[0], to.q[1], to.q[2], to.q[3]).normalize();
      _q.slerp(_q2, k);
    }
    rig.pivot.quaternion.copy(_q);

    // Gelenke
    const ja = src.j;
    const jb = to ? to.j : null;
    if (ja) {
      let i = 0;
      for (const [o, withPos] of this.joints) {
        if (i + 4 > ja.length) break;
        _q.set(ja[i], ja[i + 1], ja[i + 2], ja[i + 3]);
        if (jb && i + 4 <= jb.length) {
          _q2.set(jb[i], jb[i + 1], jb[i + 2], jb[i + 3]);
          if (_q2.lengthSq() > 0.5 && _q.lengthSq() > 0.5) _q.normalize().slerp(_q2.normalize(), k);
        }
        if (_q.lengthSq() > 0.5) o.quaternion.copy(_q.normalize());
        i += 4;
        if (withPos) {
          if (jb && i + 3 <= jb.length) o.position.set(ja[i] + (jb[i] - ja[i]) * k, ja[i + 1] + (jb[i + 1] - ja[i + 1]) * k, ja[i + 2] + (jb[i + 2] - ja[i + 2]) * k);
          else o.position.set(ja[i], ja[i + 1], ja[i + 2]);
          i += 3;
        }
      }
    }
    this.fresh = false;
    this.rig.root.visible = true;
    syncRig(rig);
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.rig.root);
    disposeTag(this.tag);
    const all = new Set();
    for (const [, norm, gh] of this.swaps) for (const m of [norm, gh].flat()) all.add(m);
    for (const m of all) m.dispose();
  }
}

/** Namensschild: Sprite mit Canvas-Text, bleibt immer lesbar */
function nameTag(rawName) {
  const name = String(rawName || '').toUpperCase();
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = '600 44px "IBM Plex Mono", monospace';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(name).width) + 44;
  c.width = w;
  c.height = 72;
  ctx.font = font;
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, w, 72);
  ctx.fillStyle = '#ff4f1f';
  ctx.fillRect(0, 64, w, 8);
  ctx.fillStyle = '#f4f1ea';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 22, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false, toneMapped: false });
  const s = new THREE.Sprite(mat);
  const h = 0.26;
  s.scale.set(h * (w / 72), h, 1);
  s.position.set(0, 2.25, 0);
  s.renderOrder = 10;
  s.userData.name = rawName;
  return s;
}

function disposeTag(s) {
  s.material.map.dispose();
  s.material.dispose();
}

// ==========================================================================
// RemoteRiders – alle anderen Fahrer der Party im Park
// ==========================================================================

export class RemoteRiders {
  constructor(scene, renderer = null, camera = null) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.list = new Map();
  }

  update(dt) {
    const riders = party.active ? party.riders : null;
    for (const [id, r] of this.list) {
      if (!riders || !riders.has(id)) {
        r.dispose();
        this.list.delete(id);
      }
    }
    if (!riders) return;
    const now = performance.now();
    for (const [id, d] of riders) {
      const m = party.members.find((x) => x.id === id);
      if (!m) continue;
      let r = this.list.get(id);
      // Outfit geändert: neu bauen
      if (r && r.outfitKey !== JSON.stringify(m.outfit || {})) {
        r.dispose();
        this.list.delete(id);
        r = null;
      }
      if (!r) {
        r = new Remote(this.scene, m, this.renderer, this.camera);
        this.list.set(id, r);
      }
      r.setName(m.name);
      // im Lift oder länger nichts gehört (Tab im Hintergrund): ausblenden,
      // beim Wiederauftauchen direkt an die neue Stelle (kein Durchs-Bild-Gleiten)
      if (d.lift || now - d.at > 15000) {
        r.rig.root.visible = false;
        r.fresh = true;
        continue;
      }
      // länger als 2.5 s nichts mehr (Tab im Hintergrund, Verbindung hängt): stehen
      // lassen, aber halbdurchsichtig – nicht einfach verschwinden
      r.setGhost(d.ps ? 'PAUSED' : now - d.at > 2500 ? 'AWAY' : '');
      r.update(dt, d);
    }
  }

  clear() {
    for (const r of this.list.values()) r.dispose();
    this.list.clear();
  }
}

// ==========================================================================
// PartyBoard – Live-Board im HUD: bester Run jedes Fahrers
// ==========================================================================

export class PartyBoard {
  constructor(el, isPartyRide = () => true) {
    this.el = el;
    this.isPartyRide = isPartyRide;
    party.subscribe(() => this.render());
    this.render();
  }

  render() {
    const el = this.el;
    if (!el) return;
    // Crew-Game (Score Battle): Live-Rangliste statt bester Run
    const b = party.active && party.battle;
    if (b && b.show) {
      el.hidden = false;
      const key = JSON.stringify(['cg', b.rows.map((r) => [r.id, r.name, r.s, r.outfit])]);
      if (key === this._key) return;
      this._key = key;
      el.innerHTML = `
        <div class="pboard__head mono"><span>${esc(b.title)}</span><span>Points</span></div>
        <ol class="pboard__list mono">${b.rows.map((m, i) => `
          <li class="${m.id === party.myId ? 'is-me' : ''} is-riding">
            <span class="pboard__rank">${i + 1}</span>
            <span class="fr-avatar pboard__av" data-outfit="${esc(JSON.stringify(m.outfit || {}))}">${esc((m.name || '?')[0])}</span>
            <span class="pboard__name">${esc(m.name)}${m.id === party.myId ? '<i>you</i>' : ''}</span>
            <b>${num(m.s)}</b>
          </li>`).join('')}</ol>`;
      return;
    }
    if (!party.active || !this.isPartyRide()) { el.hidden = true; this._key = ''; return; }
    el.hidden = false;
    // nur die Crew-Mitglieder, die gerade im gleichen Park fahren
    const list = [...party.members].filter((m) => m.id === party.myId || (m.park && m.park === party.myPark))
      .sort((a, b) => (b.best - a.best) || a.name.localeCompare(b.name));
    // nur neu zeichnen, wenn sich etwas geändert hat (Avatare flackern sonst)
    const key = JSON.stringify(list.map((m) => [m.id, m.name, m.best, m.state, m.outfit]));
    if (key === this._key) return;
    this._key = key;
    el.innerHTML = `
      <div class="pboard__head mono"><span>Crew here</span><span>Best run</span></div>
      <ol class="pboard__list mono">${list.map((m, i) => `
        <li class="${m.id === party.myId ? 'is-me' : ''}${m.state === 'riding' ? ' is-riding' : ''}">
          <span class="pboard__rank">${i + 1}</span>
          <span class="fr-avatar pboard__av" data-outfit="${esc(JSON.stringify(m.outfit || {}))}">${esc((m.name || '?')[0])}</span>
          <span class="pboard__name">${esc(m.name)}${m.id === party.myId ? '<i>you</i>' : ''}</span>
          <b>${m.best ? num(m.best) : '—'}</b>
        </li>`).join('')}</ol>`;
  }
}
