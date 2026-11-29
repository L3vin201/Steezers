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
  constructor(scene, max = 12000) {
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
    this._buildTrench(scene);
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
    if (this.trench) {
      this.trench.pos.array.fill(0);
      this.trench.pos.clearUpdateRanges();
      this.trench.pos.needsUpdate = true;
      this.trench.index = 0;
      this.trench.last = null;
    }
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
    if (player.park && player.park.surfaceAt) p.y = Math.max(p.y, player.park.surfaceAt(p.x, -p.z) + 0.03);
    r.crossVectors(this._fwd, n).normalize();
    contact.w = width;
    return true;
  }

  // --------------------------------------------------------------------------
  // Furche im Tiefschnee (Wunsch des Besitzers): der Schnee geht auf und die
  // Spur bleibt liegen. Querschnitt (6 Punkte): flach auslaufender, aufgeworfener
  // Rand links/rechts, dazwischen die schattige Rinne. Ringpuffer, ein Draw-Call.
  // --------------------------------------------------------------------------
  _buildTrench(scene) {
    const MAX = 9000;                       // Stücke à ~0.35 m ≈ 3 km Spur
    const N = 6;                            // Punkte im Querschnitt
    const pos = new Float32Array(MAX * 2 * N * 3);
    const nor = new Float32Array(MAX * 2 * N * 3);
    const col = new Float32Array(MAX * 2 * N * 3);
    const ser = new Float32Array(MAX * 2 * N);
    const idx = new Uint32Array(MAX * (N - 1) * 6);
    // Farbe je Querschnitt-Punkt: Rand weiss, Wände kühler, Rinne schattig blau
    const C = [[0.97, 0.98, 1.0], [1.0, 1.0, 1.0], [0.64, 0.72, 0.86], [0.64, 0.72, 0.86], [1.0, 1.0, 1.0], [0.97, 0.98, 1.0]];
    for (let i = 0; i < MAX; i++) {
      for (let e = 0; e < 2; e++) for (let k = 0; k < N; k++) col.set(C[k], ((i * 2 + e) * N + k) * 3);
      const v = i * 2 * N;
      for (let k = 0; k < N - 1; k++) {
        const a = v + k, b = v + k + 1, c = v + N + k, d = v + N + k + 1;
        idx.set([a, c, b, b, c, d], (i * (N - 1) + k) * 6);
      }
    }
    const geo = new THREE.BufferGeometry();
    const posA = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    const norA = new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage);
    const serA = new THREE.BufferAttribute(ser, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posA);
    geo.setAttribute('normal', norA);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSerial', serA);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCut = this._cut;
      sh.vertexShader = 'attribute float aSerial;\nuniform float uCut;\n' + sh.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n  if (aSerial > uCut) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
      );
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    this.trench = { mesh, pos: posA, nor: norA, ser: serA, MAX, N, index: 0, last: null,
      p: new THREE.Vector3(), n: new THREE.Vector3(), r: new THREE.Vector3(), ring: new Float32Array(N * 6) };
  }

  /** Querschnitt an einem Punkt in T.ring schreiben (6 Punkte: Position + Normale) */
  _trenchRing(T, p, n, r, depthK, out) {
    // Abstand zur Mitte (m) und Höhe über dem Schnee (m); Normale im Querschnitt (seitlich, hoch)
    const W = 0.42 + 0.22 * depthK;         // äusserer Rand
    const w = 0.26 + 0.12 * depthK;         // Kamm des Walls
    const f = 0.12 + 0.05 * depthK;         // Rinne
    const h = 0.05 + 0.13 * depthK;         // Wall-Höhe
    const PROF = [[-W, 0.025, -0.25, 1], [-w, h, 0.0, 1], [-f, 0.022, 0.75, 0.66], [f, 0.022, -0.75, 0.66], [w, h, 0.0, 1], [W, 0.025, 0.25, 1]];
    const surf = T.surf;
    for (let k = 0; k < 6; k++) {
      const [u, y, ns, nu] = PROF[k];
      const x = p.x + r.x * u, z = p.z + r.z * u;
      out[k * 6] = x;
      // auf das gezeichnete Gelände legen (sonst verschwindet die Furche im Netz)
      out[k * 6 + 1] = (surf ? Math.max(p.y + r.y * u, surf(x, -z)) : p.y + r.y * u) + y + 0.015;
      out[k * 6 + 2] = z;
      const nx = r.x * ns + n.x * nu, ny = r.y * ns + n.y * nu, nz = r.z * ns + n.z * nu;
      const l = Math.hypot(nx, ny, nz) || 1;
      out[k * 6 + 3] = nx / l; out[k * 6 + 4] = ny / l; out[k * 6 + 5] = nz / l;
    }
  }

  _updateTrench(player) {
    const T = this.trench;
    const pk = player._powderK || 0;
    if (!T || player.state !== 'ground' || pk < 0.25 || player.speed < 0.6) { if (T) T.last = null; return; }
    const { p, n, r } = T;
    T.surf = player.park && player.park.surfaceAt ? player.park.surfaceAt : null;
    p.copy(player.pos);
    const ground = player.groundAt(p.x, p.z, p.y + 0.4, n);
    if (Math.abs(ground - p.y) > 0.6) { T.last = null; return; }
    p.y = ground;
    this._fwd.set(player.vel.x, 0, player.vel.z).normalize();
    r.crossVectors(this._fwd, n).normalize();
    const depthK = Math.min(1, (pk - 0.25) / 0.6) * (1 - Math.min(0.45, player.speed / 45));
    if (!T.last) {
      T.last = { p: p.clone(), ring: new Float32Array(36) };
      this._trenchRing(T, p, n, r, depthK, T.last.ring);
      return;
    }
    if (T.last.p.distanceTo(p) < 0.35) return;
    if (T.last.p.distanceTo(p) > 3) { T.last.p.copy(p); this._trenchRing(T, p, n, r, depthK, T.last.ring); return; }
    this._trenchRing(T, p, n, r, depthK, T.ring);
    const i = T.index;
    const N = T.N;
    const pa = T.pos.array, na = T.nor.array;
    const base = i * 2 * N * 3;
    for (let k = 0; k < N; k++) {
      pa[base + k * 3] = T.last.ring[k * 6]; pa[base + k * 3 + 1] = T.last.ring[k * 6 + 1]; pa[base + k * 3 + 2] = T.last.ring[k * 6 + 2];
      na[base + k * 3] = T.last.ring[k * 6 + 3]; na[base + k * 3 + 1] = T.last.ring[k * 6 + 4]; na[base + k * 3 + 2] = T.last.ring[k * 6 + 5];
      const o = base + (N + k) * 3;
      pa[o] = T.ring[k * 6]; pa[o + 1] = T.ring[k * 6 + 1]; pa[o + 2] = T.ring[k * 6 + 2];
      na[o] = T.ring[k * 6 + 3]; na[o + 1] = T.ring[k * 6 + 4]; na[o + 2] = T.ring[k * 6 + 5];
    }
    this.serial++;
    T.ser.array.fill(this.serial, i * 2 * N, (i + 1) * 2 * N);
    T.pos.addUpdateRange(base, 2 * N * 3);
    T.nor.addUpdateRange(base, 2 * N * 3);
    T.ser.addUpdateRange(i * 2 * N, 2 * N);
    T.pos.needsUpdate = T.nor.needsUpdate = T.ser.needsUpdate = true;
    T.index = (i + 1) % T.MAX;
    T.last.p.copy(p);
    T.last.ring.set(T.ring);
  }

  update(player) {
    this._updateTrench(player);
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
    if (pk > 0.35) { this.strips = null; return; }   // im Tiefschnee zieht die Furche die Spur
    const width = (board ? 0.29 : 0.13) + (deep ? 0.12 : 0) + skid * (board ? 0.48 : 0.24) + pressure * 0.11;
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
