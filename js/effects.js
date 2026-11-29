// ==========================================================================
// effects.js – Skispuren und Schneespray
// Beides als ein Draw-Call (Band-Mesh bzw. Points) mit Ringpuffer,
// damit es auch bei langer Fahrt nichts kostet.
// ==========================================================================

import * as THREE from 'three';
import { COLORS, LINE } from './park.js';

const UP = new THREE.Vector3(0, 1, 0);

// --------------------------------------------------------------------------
// Skispuren: zwei Rillen hinter dem Fahrer, beim Bremsen breite Rutschspuren
// --------------------------------------------------------------------------

/** Weiche Kanten für Spuren: in der Breite und an den Enden ausblenden */
function trackAlpha() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const u = Math.abs(x / 63 - 0.5) * 2;
      const v = Math.abs(y / 63 - 0.5) * 2;
      const a = (1 - u * u) ** 1.7 * (1 - Math.pow(v, 6));
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(a * 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export class SkiTracks {
  /**
   * Durchgehende Bänder (eins je Ski) statt einzelner Stempel: jedes neue
   * Stück verbindet den letzten Punkt mit dem aktuellen, so folgt die Spur
   * jeder Kurve sauber. Ringpuffer aus Vierecken, ein Draw-Call.
   */
  constructor(scene, max = 4000) {
    this.max = max;
    const pos = new Float32Array(max * 4 * 3);
    const uv = new Float32Array(max * 4 * 2);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      uv.set([0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5], i * 8);
      const v = i * 4;
      idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(max * 4 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    // laufende Nummer je Viereck: im Replay werden nur die Stücke gezeigt,
    // die bis zur Abspielzeit schon gefahren waren
    this.serAttr = new THREE.BufferAttribute(new Float32Array(max * 4), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSerial', this.serAttr);
    this.serial = 0;
    this._cut = { value: 1e9 };
    const mat = new THREE.MeshStandardMaterial({
      alphaMap: trackAlpha(),
      // gut sichtbar: kühles Blaugrau wie Schatten in einer Rille (Wunsch des Besitzers)
      color: new THREE.Color(0x8196ae),
      roughness: 0.7,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCut = this._cut;
      sh.vertexShader = 'attribute float aSerial;\nuniform float uCut;\n' + sh.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n  if (aSerial > uCut) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
      );
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);

    this.index = 0;
    this.strips = null;      // letzter Punkt je Band: { p, r, w }
    this._fwd = new THREE.Vector3();
    this._contact = [
      { p: new THREE.Vector3(), n: new THREE.Vector3(), r: new THREE.Vector3(), w: 0 },
      { p: new THREE.Vector3(), n: new THREE.Vector3(), r: new THREE.Vector3(), w: 0 },
    ];
  }

  clear() {
    this.posAttr.array.fill(0);
    this.posAttr.clearUpdateRanges();
    this.posAttr.needsUpdate = true;
    this.serAttr.array.fill(0);
    this.serAttr.clearUpdateRanges();
    this.serAttr.needsUpdate = true;
    this.serial = 0;
    this.index = 0;
    this.strips = null;
  }

  /** Replay: nur Spuren bis zu dieser laufenden Nummer zeigen (Infinity = alle) */
  setCut(n) { this._cut.value = Number.isFinite(n) ? n : 1e9; }

  _projectContact(player, contact, gear, width) {
    const { p, n, r } = contact;
    p.setFromMatrixPosition(gear.matrixWorld);
    const ground = player.groundAt(p.x, p.z, p.y + 0.28, n);
    // Ein angehobener Ski (z. B. beim Butter) zieht keine Spur.
    if (p.y - ground > 0.46 || ground - p.y > 0.75) return false;
    p.y = ground + 0.034;
    r.crossVectors(this._fwd, n).normalize();
    contact.w = width;
    return true;
  }

  update(player) {
    if (player.state !== 'ground' || player.speed < 0.8) {
      this.strips = null;
      return;
    }

    const rig = player.rig;
    const board = rig.isBoard && rig.board?.visible;
    const gear = board ? [rig.board] : [rig.legs.L.ski, rig.legs.R.ski];
    const deep = LINE.corduroy === false;
    const skid = THREE.MathUtils.clamp(Math.max(player.skid, player.braking), 0, 1);
    const pressure = THREE.MathUtils.clamp(player.landSquash || 0, 0, 1);
    // Tiefschnee am offenen Berg: breite Furchen statt feiner Striche
    const pk = player._powderK || 0;
    const width = (board ? 0.29 : 0.13) + (deep ? 0.12 : 0) + pk * (board ? 0.3 : 0.24) + skid * (board ? 0.48 : 0.24) + pressure * 0.11;
    this._fwd.set(player.vel.x, 0, player.vel.z).normalize();
    if (!this.strips || this.strips.length !== gear.length) this.strips = new Array(gear.length).fill(null);

    const arr = this.posAttr.array;
    const first = this.index;
    const previousSerial = this.serial;
    gear.forEach((equipment, k) => {
      const contact = this._contact[k];
      if (equipment.userData.free || !this._projectContact(player, contact, equipment, width)) {
        this.strips[k] = null;
        return;
      }
      const { p, r, w } = contact;
      const st = this.strips[k];
      const distance = st ? st.p.distanceTo(p) : Infinity;
      if (distance > 2.2) {
        this.strips[k] = { p: p.clone(), r: r.clone(), w };
        return;
      }
      if (distance < 0.21) return;
      const o = this.index * 12;
      const hw0 = st.w / 2;
      const hw1 = w / 2;
      arr[o] = st.p.x - st.r.x * hw0; arr[o + 1] = st.p.y - st.r.y * hw0; arr[o + 2] = st.p.z - st.r.z * hw0;
      arr[o + 3] = st.p.x + st.r.x * hw0; arr[o + 4] = st.p.y + st.r.y * hw0; arr[o + 5] = st.p.z + st.r.z * hw0;
      arr[o + 6] = p.x - r.x * hw1; arr[o + 7] = p.y - r.y * hw1; arr[o + 8] = p.z - r.z * hw1;
      arr[o + 9] = p.x + r.x * hw1; arr[o + 10] = p.y + r.y * hw1; arr[o + 11] = p.z + r.z * hw1;
      this.serial++;
      this.serAttr.array.fill(this.serial, this.index * 4, this.index * 4 + 4);
      this.index = (this.index + 1) % this.max;
      st.p.copy(p);
      st.r.copy(r);
      st.w = w;
    });
    if (this.serial === previousSerial) return;
    // nur die neuen Vierecke hochladen (three leert die Liste nach dem Hochladen)
    if (this.index > first) {
      this.posAttr.addUpdateRange(first * 12, (this.index - first) * 12);
      this.serAttr.addUpdateRange(first * 4, (this.index - first) * 4);
    } else {
      this.posAttr.clearUpdateRanges(); // Umlauf im Ringpuffer: alles hochladen
      this.serAttr.clearUpdateRanges();
    }
    this.posAttr.needsUpdate = true;
    this.serAttr.needsUpdate = true;
  }
}

// --------------------------------------------------------------------------
// Schneespray: Partikel beim Bremsen, Carven, Landen und Stürzen
// --------------------------------------------------------------------------

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SnowSpray {
  constructor(scene, max = 700, { size = 0.16, opacity = 0.85, fine = true } = {}) {
    this.max = max;
    this.pos = new Float32Array(max * 3).fill(-9999);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.index = 0;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(this.geometry, new THREE.PointsMaterial({
      size,
      map: puffTexture(),
      color: 0xffffff,
      transparent: true,
      opacity,
      depthWrite: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._acc = 0;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    // feiner Schneestaub an den Skienden: eigene, kleine und zarte Partikel
    this.tail = fine ? new SnowSpray(scene, 1600, { size: 0.16, opacity: 0.9, fine: false }) : null;
    // Pulverfahne im Tiefschnee: grössere, weichere Flocken (eigene Wolke)
    this.powder = fine ? new SnowSpray(scene, 1400, { size: 0.32, opacity: 0.75, fine: false }) : null;
  }

  /** count Partikel bei pos, Grundrichtung dir (m/s), Streuung spread */
  emit(pos, dir, count, spread = 1.5, up = 1.5) {
    for (let k = 0; k < count; k++) {
      const i = this.index;
      this.index = (this.index + 1) % this.max;
      const j = i * 3;
      this.pos[j] = pos.x + (Math.random() - 0.5) * 0.3;
      this.pos[j + 1] = pos.y + 0.05;
      this.pos[j + 2] = pos.z + (Math.random() - 0.5) * 0.3;
      this.vel[j] = dir.x + (Math.random() - 0.5) * spread;
      this.vel[j + 1] = dir.y + Math.random() * up;
      this.vel[j + 2] = dir.z + (Math.random() - 0.5) * spread;
      this.life[i] = 0.5 + Math.random() * 0.6;
    }
  }

  /** Laufendes Spray je nach Fahrsituation */
  fromPlayer(dt, player) {
    if (player.state !== 'ground') return;
    const sp = player.speed;
    // leichter, feiner Schneestaub hinten an den Skienden, wächst mit dem Tempo
    // (Tempogefühl) – nur auf dem Schnee, nicht auf Rails, Tubes, Boxen oder
    // gebauten Features (dort liegt der Fahrer über dem Gelände)
    const onSnow = !player.park || player.pos.y - player.park.heightAt(player.pos.x, -player.pos.z) < 0.08;
    if (this.tail && onSnow) {
      // Schneefahne hinter den Ski (Wunsch des Besitzers): langsam kaum zu sehen,
      // mit dem Tempo immer mehr – mehr Partikel, höher und breiter (bis ~90 km/h)
      const tk = Math.min(1, Math.max(0, (sp - 3) / 22));
      const k2 = tk * tk;
      this._tailAcc = sp < 3 ? 0 : (this._tailAcc || 0) + (0.12 + tk * 0.9 + k2 * 1.6) * 150 * dt;
      if (this._tailAcc >= 1) {
        const n = Math.floor(this._tailAcc);
        this._tailAcc -= n;
        const yaw = player.heading;
        const f = this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        const r = this._right.crossVectors(f, player.normal).normalize();
        for (let k = 0; k < n; k++) {
          const at = player.pos.clone().addScaledVector(f, -0.85 - Math.random() * 0.1).addScaledVector(r, (k % 2 ? 0.13 : -0.13));
          // bleibt fast an Ort und Stelle (Fahrer zieht davon), schnell etwas mitgerissen
          const dir = f.clone().multiplyScalar(sp * (0.32 + tk * 0.12));
          this.tail.emit(at, dir, 1, 0.3 + tk * 0.9, 0.3 + tk * 0.8 + k2 * 1.2);
        }
      }
    }
    // Tiefschnee: Pulver stäubt hinter und neben den Ski hoch (mehr mit Tempo)
    const pk = player._powderK || 0;
    if (pk > 0.15 && sp > 2.5 && this.powder) {
      this._powAcc = (this._powAcc || 0) + pk * (60 + sp * 16) * dt;
      if (this._powAcc >= 1) {
        const n = Math.floor(this._powAcc);
        this._powAcc -= n;
        const yaw = player.heading;
        const f = this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        const r = this._right.crossVectors(f, player.normal).normalize();
        for (let k = 0; k < n; k++) {
          const at = player.pos.clone().addScaledVector(f, -0.2 - Math.random() * 0.7).addScaledVector(r, (Math.random() - 0.5) * 0.9);
          const dir = f.clone().multiplyScalar(sp * 0.25).addScaledVector(r, (Math.random() - 0.5) * 2.2);
          this.powder.emit(at, dir, 1, 1.0 + pk * 1.0, 1.4 + Math.min(3.0, sp * 0.13));
        }
      }
    }
    const skid = Math.max(player.skid, player.braking * Math.min(1, sp / 6));
    const carve = Math.min(1, Math.abs(player.edge) * 2) * Math.min(1, sp / 12);
    const rate = skid * 260 + carve * 60; // Partikel pro Sekunde
    this._acc += rate * dt;
    if (this._acc < 1) return;
    const count = Math.floor(this._acc);
    this._acc -= count;

    const yaw = player.heading;
    this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this._right.crossVectors(this._fwd, player.normal).normalize();
    // Spray fliegt zur Aussenseite der Kurve / in Fahrtrichtung weg
    const side = player.lean >= 0 ? 1 : -1;
    const dir = this._fwd.clone().multiplyScalar(sp * 0.45).addScaledVector(this._right, side * (1.5 + skid * 3));
    const at = player.pos.clone().addScaledVector(this._fwd, -0.3);
    this.emit(at, dir, count, 1.6, 1.2 + skid * 2);
  }

  /** Schneewolke bei Landung oder Sturz */
  burst(pos, vel, strength) {
    const dir = new THREE.Vector3(vel.x * 0.3, 0, vel.z * 0.3);
    this.emit(pos, dir, Math.round(20 + strength * 12), 3 + strength * 0.4, 1.5 + strength * 0.25);
  }

  update(dt) {
    if (this.tail) this.tail.update(dt);
    if (this.powder) this.powder.update(dt);
    const p = this.pos;
    const v = this.vel;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        p[j + 1] = -9999;
        continue;
      }
      v[j + 1] -= 6 * dt;               // Schneestaub fällt langsamer als Steine
      const drag = Math.exp(-2.5 * dt);
      v[j] *= drag; v[j + 1] *= drag; v[j + 2] *= drag;
      p[j] += v[j] * dt;
      p[j + 1] += v[j + 1] * dt;
      p[j + 2] += v[j + 2] * dt;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}
