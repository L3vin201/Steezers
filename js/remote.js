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
export function riderPoseJoints(rig) {
  const out = [[rig.hips, true], [rig.torso, false], [rig.head, false]];
  for (const S of ['L', 'R']) {
    const a = rig.arms[S];
    out.push([a.shoulder, false], [a.elbow, false], [a.hand, false], [null, true]);
  }
  for (const S of ['L', 'R']) {
    const l = rig.legs[S];
    out.push([l.hip, false], [l.knee, false], [l.ankle, false], [null, true]);
  }
  return out;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/** Welche Gelenke in captureRig() eine Position mitliefern (gleiche Reihenfolge wie joints()) */
export const JOINT_POS = [true, false, false, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false, true];

/** Eigener Fahrer → flaches Array (für den Versand) */
export function captureRig(rig) {
  const arr = [];
  let r = 0;
  const w = r3(rig.walkBlend || 0);
  for (const [o, withPos] of riderPoseJoints(rig)) {
    if (!o) {
      // Reserved positions keep saved replays and older clients readable.
      // Board tragen (Gehen): Platz 0 = Körper-Drehung + Anteil, Platz 1 = Board im Pivot-Raum
      if (w > 0 && r === 0) {
        const q = rig.body.quaternion;
        arr.push(r3(q.x), r3(q.y), r3(q.z), r3(q.w), w, 0, 0);
      } else if (w > 0 && r === 1 && rig.board) {
        const q = rig.board.quaternion, p = rig.board.position;
        arr.push(r3(q.x), r3(q.y), r3(q.z), r3(q.w), r3(p.x), r3(p.y), r3(p.z));
      } else arr.push(0, 0, 0, 1, 0, 0, 0);
      r++;
      continue;
    }
    const q = o.quaternion;
    arr.push(r3(q.x), r3(q.y), r3(q.z), r3(q.w));
    if (withPos) arr.push(r3(o.position.x), r3(o.position.y), r3(o.position.z));
  }
  return arr;
}

/**
 * Board tragen bei anderen Fahrern / Ghosts: slots = reservierte Plätze aus captureRig
 * ([qx, qy, qz, qw, px, py, pz]). Vor syncRig aufrufen (placeBoard lässt das Board dann stehen).
 */
export function applyCarry(rig, s0, s1) {
  const w = s0 ? s0[4] : 0;
  if (w > 0.001 && s1) {
    rig.walkBlend = w;
    rig.body.quaternion.set(s0[0], s0[1], s0[2], s0[3]).normalize();
    if (rig.board && rig.board.parent === rig.pivot) {
      rig.board.quaternion.set(s1[0], s1[1], s1[2], s1[3]).normalize();
      rig.board.position.set(s1[4], s1[5], s1[6]);
    }
  } else if (rig.walkBlend) {
    rig.walkBlend = 0;
    rig.body.rotation.set(0, rig.boardHeld ? 0 : (rig.goofy ? 1 : -1) * Math.PI / 2, 0);
  }
}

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
    this.joints = riderPoseJoints(this.rig);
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
    const key = `${String(name || '').trim() || 'Rider'}|${paused ? String(paused).trim() : ''}`;
    if (this.tag.userData.name === key) return;
    this.rig.root.remove(this.tag);
    disposeTag(this.tag);
    this.tag = nameTag(name, paused || '');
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
      const slots = [];
      for (const [o, withPos] of this.joints) {
        if (i + 4 > ja.length) break;
        if (!o) { slots.push(ja.slice(i, i + 7)); i += 7; continue; }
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
      applyCarry(rig, slots[0], slots[1]);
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

/**
 * Namensschild über Mitspielern und dem Ghost (Wunsch des Besitzers: schöner).
 * Abgerundetes dunkles Schild mit feinem Rand und kleiner Spitze zum Fahrer,
 * Name in Inter fett, Zusatz (z. B. "Paused", "Your best") klein und grau.
 * Doppelte Auflösung (scharf) und immer gleich gross auf dem Bildschirm
 * (sizeAttenuation aus), damit es nah wie fern lesbar bleibt.
 */
export function nameTag(rawName, sub = '') {
  const name = String(rawName || '').trim() || 'Rider';
  const extra = String(sub || '').trim();
  const S = 2;                                   // Auflösung
  const H = 46 * S, R = 12 * S, PAD = 16 * S, TIP = 8 * S, DOT = 5 * S;
  const fName = `700 ${22 * S}px Inter, system-ui, sans-serif`;
  const fSub = `500 ${16 * S}px Inter, system-ui, sans-serif`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = fName;
  const wName = ctx.measureText(name).width;
  ctx.font = fSub;
  const wSub = extra ? ctx.measureText(extra).width + 10 * S : 0;
  const w = Math.ceil(PAD + DOT * 2 + 8 * S + wName + wSub + PAD);
  c.width = w;
  c.height = H + TIP;
  // Schild mit Spitze unten (zeigt auf den Fahrer)
  ctx.beginPath();
  ctx.moveTo(R, 0);
  ctx.arcTo(w, 0, w, H, R);
  ctx.arcTo(w, H, 0, H, R);
  ctx.lineTo(w / 2 + TIP, H);
  ctx.lineTo(w / 2, H + TIP);
  ctx.lineTo(w / 2 - TIP, H);
  ctx.arcTo(0, H, 0, 0, R);
  ctx.arcTo(0, 0, w, 0, R);
  ctx.closePath();
  ctx.fillStyle = '#0e1118';
  ctx.fill();
  ctx.lineWidth = 2 * S;
  ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
  ctx.stroke();
  // Punkt: Ghost / Pause grau, Mitspieler orange
  const dim = !!extra;
  ctx.fillStyle = dim ? '#8b93a3' : '#ff5a1f';
  ctx.beginPath();
  ctx.arc(PAD + DOT, H / 2, DOT, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = 'middle';
  let x = PAD + DOT * 2 + 8 * S;
  ctx.font = fName;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, x, H / 2 + S);
  if (extra) {
    x += wName + 10 * S;
    ctx.font = fSub;
    ctx.fillStyle = '#9aa3b2';
    ctx.fillText(extra, x, H / 2 + S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false, toneMapped: false, sizeAttenuation: false });
  const spr = new THREE.Sprite(mat);
  const h = 0.042;                               // Höhe als Anteil der Bildschirmhöhe
  spr.scale.set(h * (c.width / c.height), h, 1);
  spr.center.set(0.5, 0);                        // Spitze sitzt über dem Kopf
  spr.position.set(0, 2.05, 0);
  spr.renderOrder = 10;
  spr.userData.name = `${name}|${extra}`;
  return spr;
}

export function disposeTag(s) {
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

  update(dt, ride = party) {
    const riders = ride.active ? ride.riders : null;
    for (const [id, r] of this.list) {
      if (!riders || !riders.has(id)) {
        r.dispose();
        this.list.delete(id);
      }
    }
    if (!riders) return;
    const now = performance.now();
    for (const [id, d] of riders) {
      const m = ride.members.find((x) => x.id === id);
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
      if (now - d.at > 15000) {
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
    // sonst kein Board mehr beim Fahren (Wunsch des Besitzers): Crew steht in der Lodge
    el.hidden = true;
    this._key = '';
  }
}
