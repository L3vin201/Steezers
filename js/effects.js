// ==========================================================================
// effects.js – Skispuren und Schneespray
// Beides als ein Draw-Call (InstancedMesh bzw. Points) mit Ringpuffer,
// damit es auch bei langer Fahrt nichts kostet.
// ==========================================================================

import * as THREE from 'three';
import { COLORS } from './park.js';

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
      const a = (1 - u * u) * (1 - Math.pow(v, 6));
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(a * 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export class SkiTracks {
  constructor(scene, max = 2400) {
    this.max = max;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      alphaMap: trackAlpha(),
      color: new THREE.Color(COLORS.ice).lerp(new THREE.Color(COLORS.snow), 0.35),
      roughness: 0.6,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, zero);
    scene.add(this.mesh);

    this.index = 0;
    this.last = new THREE.Vector3(1e9, 0, 0);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.last.set(1e9, 0, 0);
  }

  update(player) {
    if (player.state !== 'ground' || player.speed < 0.8) {
      if (player.state !== 'ground') this.last.set(1e9, 0, 0);
      return;
    }
    const step = 0.4;
    const dist = this.last.distanceTo(player.pos);
    if (dist < step) return;
    // Bei einem Sprung keine Linie quer über den Hang ziehen
    const len = dist > 3 ? step : dist;
    this.last.copy(player.pos);

    const n = player.normal;
    // Spuren folgen der tatsächlichen Bewegung (beim Rutschen nicht der Skirichtung)
    const yaw = Math.atan2(-player.vel.x, -player.vel.z);
    this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this._right.crossVectors(this._fwd, n).normalize();
    this._q.setFromUnitVectors(UP, n).multiply(this._q2.setFromAxisAngle(UP, yaw));

    // Rutschen/Bremsen: breiter, eine gemeinsame Spur
    const skid = Math.max(player.skid, player.braking);
    if (skid > 0.45) {
      this._stamp(player.pos, n, 1.3 * skid + 0.3, len * 1.6);
    } else {
      for (const side of [-1, 1]) {
        this._p.copy(player.pos).addScaledVector(this._right, side * 0.13);
        this._stamp(this._p, n, 0.11, len * 1.5);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  _stamp(pos, n, width, length) {
    this._p.copy(pos).addScaledVector(n, 0.025);
    this._s.set(width, 1, length);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(this.index, this._m);
    this.index = (this.index + 1) % this.max;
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
  constructor(scene, max = 700) {
    this.max = max;
    this.pos = new Float32Array(max * 3).fill(-9999);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.index = 0;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(this.geometry, new THREE.PointsMaterial({
      size: 0.16,
      map: puffTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._acc = 0;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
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
