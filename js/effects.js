// ==========================================================================
// effects.js – Skispuren und Schneespray
// Beides als ein Draw-Call (Band-Mesh bzw. Points) mit Ringpuffer,
// damit es auch bei langer Fahrt nichts kostet.
// ==========================================================================

import * as THREE from 'three';
import { COLORS } from './park.js';

const UP = new THREE.Vector3(0, 1, 0);

// --------------------------------------------------------------------------
// Skispuren: zwei Rillen hinter dem Fahrer, beim Bremsen breite Rutschspuren
// --------------------------------------------------------------------------

// Spur-Textur (quer zur Spur): linke Hälfte = Carving-Rille, rechte Hälfte =
// Rutschspur. Farbe wird mit der Schneefarbe multipliziert, Alpha = Deckung.
const GROOVE_U = [0.02, 0.47];
const SMEAR_U = [0.53, 0.98];
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function trackTexture() {
  const W = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 4;
  const g = c.getContext('2d');
  const img = g.createImageData(W, 4);
  for (let x = 0; x < W; x++) {
    const u = x / (W - 1);
    let b = 1;
    let a = 0;
    if (u <= 0.5) {
      // Rille: scharfe Kanten, eine Wand im Schatten, flacher Boden, heller Rand
      const t = (u - GROOVE_U[0]) / (GROOVE_U[1] - GROOVE_U[0]);
      a = sstep(0, 0.12, t) * (1 - sstep(0.88, 1, t));
      b = t < 0.38 ? lerpN(0.5, 0.74, sstep(0.05, 0.38, t))   // Schattenwand
        : t < 0.78 ? 0.8                                        // Rillenboden (gepresst)
          : lerpN(0.8, 1, sstep(0.78, 0.9, t));                // aufgeworfener heller Rand
    } else {
      // Rutschspur: breit, weich, leicht dunkler (abgeschabter Schnee)
      const t = (u - SMEAR_U[0]) / (SMEAR_U[1] - SMEAR_U[0]);
      const m = Math.abs(t * 2 - 1);
      a = (1 - m * m) * 0.75;
      b = 0.86;
    }
    for (let y = 0; y < 4; y++) {
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = Math.round(b * 255);
      img.data[i + 2] = Math.round(Math.min(1, b * 1.06) * 255); // Schatten im Schnee leicht blau
      img.data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}
const lerpN = (a, b, t) => a + (b - a) * t;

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
      uv.set([GROOVE_U[0], 0.5, GROOVE_U[1], 0.5, GROOVE_U[0], 0.5, GROOVE_U[1], 0.5], i * 8);
      const v = i * 4;
      idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    this.uvAttr = new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('uv', this.uvAttr);
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(max * 4 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    // laufende Nummer je Viereck: im Replay werden nur die Stücke gezeigt,
    // die bis zur Abspielzeit schon gefahren waren
    this.serAttr = new THREE.BufferAttribute(new Float32Array(max * 4), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSerial', this.serAttr);
    this.serial = 0;
    this._cut = { value: 1e9 };
    const mat = new THREE.MeshStandardMaterial({
      map: trackTexture(),
      color: new THREE.Color(COLORS.snow).lerp(new THREE.Color(COLORS.ice), 0.15),
      roughness: 0.55,
      transparent: true,
      opacity: 0.85,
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
    this.mode = '';
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  clear() {
    this.posAttr.array.fill(0);
    this.posAttr.clearUpdateRanges();
    this.posAttr.needsUpdate = true;
    this.serAttr.array.fill(0);
    this.serAttr.clearUpdateRanges();
    this.serAttr.needsUpdate = true;
    this.serial = 0;
    this.strips = null;
  }

  /** Replay: nur Spuren bis zu dieser laufenden Nummer zeigen (Infinity = alle) */
  setCut(n) { this._cut.value = Number.isFinite(n) ? n : 1e9; }

  update(player) {
    if (player.state !== 'ground' || player.speed < 0.8) {
      this.strips = null;
      return;
    }
    const n = player.normal;
    // Rutschen/Bremsen: eine breite Spur in Bewegungsrichtung; sonst zwei
    // Rillen unter den Ski (quer zur Skirichtung versetzt)
    const skid = Math.max(player.skid, player.braking);
    const mode = skid > 0.45 ? 'skid' : 'carve';
    const yaw = mode === 'skid' ? Math.atan2(-player.vel.x, -player.vel.z) : player.heading;
    this._fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this._right.crossVectors(this._fwd, n).normalize();
    let points;
    if (mode === 'skid') {
      points = [{ off: 0, w: 1.3 * skid + 0.3 }];
    } else {
      // Rillen genau unter den Ski: seitlicher Versatz aus der Figur
      const legs = player.rig && player.rig.legs;
      points = ['L', 'R'].map((k, i) => {
        let off = i ? 0.1 : -0.1;
        if (legs) {
          this._p.setFromMatrixPosition(legs[k].ski.matrixWorld).sub(player.pos);
          // unter dem Ski, aber nie weiter auseinander als ein Freeski-Stand
          const m = Math.abs(this._p.dot(this._right));
          off = (i ? 1 : -1) * Math.min(0.11, Math.max(0.07, m));
        }
        // aufgekantet = tiefere, etwas breitere Rille
        return { off, w: 0.055 + Math.min(0.025, Math.abs(player.edge || 0) * 0.05) };
      });
    }

    if (!this.strips || mode !== this.mode) {
      // neues Band beginnen (nach Sprung, Sturz oder Wechsel Rutschen/Carven)
      this.mode = mode;
      this.strips = points.map((q) => ({
        p: player.pos.clone().addScaledVector(this._right, q.off).addScaledVector(n, 0.025),
        r: this._right.clone(),
        w: q.w,
      }));
      return;
    }
    // nur alle ~35 cm ein neues Stück
    const step = this.strips[0].p.distanceTo(this._p.copy(player.pos).addScaledVector(this._right, points[0].off).addScaledVector(n, 0.025));
    if (step < 0.35) return;
    if (step > 3) { this.strips = null; return; } // Sprung/Teleport: keine Linie quer über den Hang

    const arr = this.posAttr.array;
    const first = this.index;
    points.forEach((q, k) => {
      const st = this.strips[k];
      const p = this._p.copy(player.pos).addScaledVector(this._right, q.off).addScaledVector(n, 0.025);
      const o = this.index * 12;
      const hw0 = st.w / 2;
      const hw1 = q.w / 2;
      arr[o] = st.p.x - st.r.x * hw0; arr[o + 1] = st.p.y - st.r.y * hw0; arr[o + 2] = st.p.z - st.r.z * hw0;
      arr[o + 3] = st.p.x + st.r.x * hw0; arr[o + 4] = st.p.y + st.r.y * hw0; arr[o + 5] = st.p.z + st.r.z * hw0;
      arr[o + 6] = p.x - this._right.x * hw1; arr[o + 7] = p.y - this._right.y * hw1; arr[o + 8] = p.z - this._right.z * hw1;
      arr[o + 9] = p.x + this._right.x * hw1; arr[o + 10] = p.y + this._right.y * hw1; arr[o + 11] = p.z + this._right.z * hw1;
      const [u0, u1] = mode === 'skid' ? SMEAR_U : GROOVE_U;
      this.uvAttr.array.set([u0, 0.5, u1, 0.5, u0, 0.5, u1, 0.5], this.index * 8);
      this.serial++;
      this.serAttr.array.fill(this.serial, this.index * 4, this.index * 4 + 4);
      this.index = (this.index + 1) % this.max;
      st.p.copy(p);
      st.r.copy(this._right);
      st.w = q.w;
    });
    // nur die neuen Vierecke hochladen (three leert die Liste nach dem Hochladen)
    if (this.index > first) {
      this.posAttr.addUpdateRange(first * 12, (this.index - first) * 12);
      this.uvAttr.addUpdateRange(first * 8, (this.index - first) * 8);
      this.serAttr.addUpdateRange(first * 4, (this.index - first) * 4);
    } else {
      this.posAttr.clearUpdateRanges(); // Umlauf im Ringpuffer: alles hochladen
      this.uvAttr.clearUpdateRanges();
      this.serAttr.clearUpdateRanges();
    }
    this.posAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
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
