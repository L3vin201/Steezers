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
const _v = new THREE.Vector3();

/** Ein anderer Fahrer: Modell, Namensschild, geglättete Werte */
class Remote {
  constructor(scene, member) {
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
    this.joints = joints(this.rig);
    this.name = member.name;
    this.ghost = '';
    this.tag = nameTag(member.name);
    this.rig.root.add(this.tag);
    scene.add(this.rig.root);
    this.scene = scene;
    this.fresh = true;
    this.vel = new THREE.Vector3();
    this.lastAt = 0;
  }

  /** Pausiert: halbdurchsichtig, Schild mit "Paused" */
  setGhost(tag) {
    const on = !!tag;
    if (this.ghost === tag) return;
    const was = !!this.ghost;
    this.ghost = tag;
    if (was === on) { this.setName(this.name, tag); return; }
    this.rig.root.traverse((o) => {
      if (!o.material || o === this.tag) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.userData.op0 === undefined) m.userData.op0 = { t: m.transparent, o: m.opacity, d: m.depthWrite };
        const z = m.userData.op0;
        m.transparent = on || z.t;
        m.opacity = on ? 0.32 : z.o;
        m.depthWrite = on ? false : z.d;
        m.needsUpdate = true;
      }
      if (o.isMesh) o.castShadow = !on;
    });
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

  update(dt, d) {
    const rig = this.rig;
    // neues Paket: Geschwindigkeit für die Vorhersage
    if (d.at !== this.lastAt) {
      if (d.prev && d.prev.p && d.t && d.prevT) {
        const s = Math.max(0.05, (d.t - d.prevT) / 1000);
        this.vel.set((d.p[0] - d.prev.p[0]) / s, (d.p[1] - d.prev.p[1]) / s, (d.p[2] - d.prev.p[2]) / s);
        if (this.vel.lengthSq() > 60 * 60) this.vel.set(0, 0, 0); // Respawn / Teleport
      } else this.vel.set(0, 0, 0);
      this.lastAt = d.at;
    }
    const age = Math.min(0.25, (performance.now() - d.at) / 1000);
    _v.set(d.p[0], d.p[1], d.p[2]).addScaledVector(this.vel, age);
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * 14);
    // grosser Sprung (Respawn, Lift-Ausstieg): direkt hin
    if (this.fresh || rig.root.position.distanceToSquared(_v) > 64) rig.root.position.copy(_v);
    else rig.root.position.lerp(_v, k);
    _v.set(d.pv[0], d.pv[1], d.pv[2]);
    rig.pivot.position.lerp(_v, k);
    _q.set(d.q[0], d.q[1], d.q[2], d.q[3]).normalize();
    if (this.fresh) rig.pivot.quaternion.copy(_q); else rig.pivot.quaternion.slerp(_q, k);

    // Gelenke
    const j = d.j;
    if (j) {
      let i = 0;
      for (const [o, withPos] of this.joints) {
        if (i + 4 > j.length) break;
        _q.set(j[i], j[i + 1], j[i + 2], j[i + 3]);
        i += 4;
        if (_q.lengthSq() > 0.5) {
          _q.normalize();
          if (this.fresh) o.quaternion.copy(_q); else o.quaternion.slerp(_q, k);
        }
        if (withPos) {
          _v.set(j[i], j[i + 1], j[i + 2]);
          i += 3;
          if (this.fresh) o.position.copy(_v); else o.position.lerp(_v, k);
        }
      }
    }
    this.fresh = false;
    this.rig.root.visible = true;
    syncRig(rig);
  }

  dispose() {
    this.scene.remove(this.rig.root);
    disposeTag(this.tag);
    this.rig.root.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
    });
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
  constructor(scene) {
    this.scene = scene;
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
        r = new Remote(this.scene, m);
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
    if (!party.active || !this.isPartyRide()) { el.hidden = true; return; }
    el.hidden = false;
    const list = [...party.members].sort((a, b) => (b.best - a.best) || a.name.localeCompare(b.name));
    el.innerHTML = `
      <div class="pboard__head mono"><span>Party</span><span>Best run</span></div>
      <ol class="pboard__list mono">${list.map((m, i) => `
        <li class="${m.id === party.myId ? 'is-me' : ''}${m.state === 'riding' ? ' is-riding' : ''}">
          <span class="pboard__rank">${i + 1}</span>
          <span class="pboard__name">${esc(m.name)}${m.host ? ' <i>host</i>' : ''}</span>
          <b>${m.best ? num(m.best) : '—'}</b>
        </li>`).join('')}</ol>`;
  }
}
