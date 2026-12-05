// ==========================================================================
// ragdoll.js – Stürze als Ragdoll (Wunsch des Besitzers: echte Stürze)
//
// 16 Punkte (Becken, Hüften, Knie, Füsse, Rücken, Schultern, Ellbogen, Hände,
// Hals, Kopf) mit Verlet-Integration. Knochen = feste Abstände, Gelenke mit
// Grenzen (Beine/Arme klappen nie ganz zusammen, Wirbelsäule biegt nur etwas).
// Jeder Punkt prallt am echten Boden ab (Gelände + Hindernisse über
// player.groundAt) und rutscht mit Reibung auf dem Beton.
//
// Darstellung: aus den Punkten werden pro Knochen Lage und Drehung berechnet
// und auf die Gelenk-Gruppen des Fahrers gesetzt (syncRig überträgt das auf
// das Modell). Knie und Ellbogen bleiben Scharniere.
// ==========================================================================
import * as THREE from 'three';

const G = 9.81;
// Punkte
const P = {
  pelvis: 0, hipL: 1, hipR: 2, kneeL: 3, kneeR: 4, footL: 5, footR: 6,
  spine: 7, shL: 8, shR: 9, elL: 10, elR: 11, haL: 12, haR: 13, neck: 14, head: 15,
};
const COUNT = 16;
const RADIUS = [0.1, 0.09, 0.09, 0.07, 0.07, 0.06, 0.06, 0.12, 0.08, 0.08, 0.06, 0.06, 0.05, 0.05, 0.06, 0.11];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _e3 = new THREE.Vector3();

/** Drehung aus einer Hauptachse a und einer Hilfsachse s (e3 = a × s), optional festes e3 */
function frameQuat(out, a, s, e3Fixed, e3Out) {
  _e1.copy(a).normalize();
  if (e3Fixed) _e3.copy(e3Fixed).addScaledVector(_e1, -e3Fixed.dot(_e1));
  else _e3.crossVectors(a, s);
  if (_e3.lengthSq() < 1e-8) _e3.set(0, 0, 1).addScaledVector(_e1, -_e1.z);
  _e3.normalize();
  _e2.crossVectors(_e3, _e1);
  if (e3Out) e3Out.copy(_e3);
  _m.makeBasis(_e1, _e2, _e3);
  return out.setFromRotationMatrix(_m);
}

export class Ragdoll {
  constructor() {
    this.p = Array.from({ length: COUNT }, () => new THREE.Vector3());
    this.o = Array.from({ length: COUNT }, () => new THREE.Vector3());   // Lage im letzten Schritt
    this.cons = [];     // [i, j, min, max]
    this.contact = new Uint8Array(COUNT);
    this.active = false;
    this.time = 0;
    this.offsets = {};  // Knochen-Drehung relativ zur Rahmen-Drehung (aus der Startpose)
    this.hinge = {};    // Scharnier-Achsen (Knie/Ellbogen), für stetige Lage
    this.impactCb = null;
  }

  /**
   * Start aus der aktuellen Pose des Fahrers.
   * vel = Tempo des Fahrers, spin = Drehgeschwindigkeit (Welt, rad/s) um das Becken.
   */
  start(rig, vel, spin) {
    rig.root.updateMatrixWorld(true);
    const L = rig.legs;
    const A = rig.arms;
    const wp = (obj, i, x = 0, y = 0, z = 0) => obj.localToWorld(this.p[i].set(x, y, z));
    wp(rig.hips, P.pelvis);
    wp(L.L.hip, P.hipL); wp(L.R.hip, P.hipR);
    wp(L.L.knee, P.kneeL); wp(L.R.knee, P.kneeR);
    wp(L.L.ankle, P.footL); wp(L.R.ankle, P.footR);
    wp(rig.torso, P.spine, 0, 0.2, 0);
    wp(A.L.shoulder, P.shL); wp(A.R.shoulder, P.shR);
    wp(A.L.elbow, P.elL); wp(A.R.elbow, P.elR);
    wp(A.L.hand, P.haL); wp(A.R.hand, P.haR);
    wp(rig.head, P.neck);
    wp(rig.head, P.head, 0, 0.2, 0);

    // Abstände: Knochen fest, Gelenke mit Spielraum
    const cons = this.cons;
    cons.length = 0;
    const dist = (i, j) => this.p[i].distanceTo(this.p[j]);
    const fix = (i, j) => cons.push([i, j, dist(i, j), dist(i, j)]);
    const range = (i, j, lo, hi) => cons.push([i, j, dist(i, j) * lo, dist(i, j) * hi]);
    const minAbs = (i, j, lo, maxD) => cons.push([i, j, lo, maxD ?? Infinity]);
    // Becken (steif)
    fix(P.pelvis, P.hipL); fix(P.pelvis, P.hipR); fix(P.hipL, P.hipR);
    fix(P.pelvis, P.spine); fix(P.hipL, P.spine); fix(P.hipR, P.spine);
    // Brustkorb (steif)
    fix(P.spine, P.shL); fix(P.spine, P.shR); fix(P.shL, P.shR);
    fix(P.spine, P.neck); fix(P.shL, P.neck); fix(P.shR, P.neck);
    fix(P.neck, P.head); range(P.shL, P.head, 0.9, 1.06); range(P.shR, P.head, 0.9, 1.06);
    range(P.spine, P.head, 0.94, 1.02);
    // Wirbelsäule: biegt sich etwas
    range(P.pelvis, P.neck, 0.86, 1.03);
    range(P.hipL, P.shL, 0.82, 1.08); range(P.hipR, P.shR, 0.82, 1.08);
    range(P.hipL, P.shR, 0.86, 1.08); range(P.hipR, P.shL, 0.86, 1.08);
    // Glieder
    for (const [h, k, f] of [[P.hipL, P.kneeL, P.footL], [P.hipR, P.kneeR, P.footR]]) {
      fix(h, k); fix(k, f);
      const len = dist(h, k) + dist(k, f);
      minAbs(h, f, len * 0.42, len);                    // Knie klappt nie ganz zu
      minAbs(P.spine, k, dist(P.pelvis, P.spine) * 0.6); // Oberschenkel nicht in den Bauch
    }
    for (const [s, e, h] of [[P.shL, P.elL, P.haL], [P.shR, P.elR, P.haR]]) {
      fix(s, e); fix(e, h);
      const len = dist(s, e) + dist(e, h);
      minAbs(s, h, len * 0.3, len);
      minAbs(P.head, e, 0.16);
    }
    minAbs(P.kneeL, P.kneeR, 0.14);
    minAbs(P.footL, P.footR, 0.16);
    minAbs(P.head, P.haL, 0.1); minAbs(P.head, P.haR, 0.1);

    // Startgeschwindigkeit: Tempo + Drehung um das Becken
    const c = this.p[P.pelvis];
    const h = 1 / 120;
    for (let i = 0; i < COUNT; i++) {
      _a.subVectors(this.p[i], c);
      _b.crossVectors(spin, _a).add(vel);
      this.o[i].copy(this.p[i]).addScaledVector(_b, -h);
    }
    this._h = h;

    // Knochen-Versätze aus der Startpose (Rahmen → echte Drehung)
    this.hinge.L = new THREE.Vector3(); this.hinge.R = new THREE.Vector3();
    this.hinge.aL = new THREE.Vector3(); this.hinge.aR = new THREE.Vector3();
    this._frames(this.p);
    const off = this.offsets;
    for (const key of Object.keys(this._F)) {
      const obj = this._bone(rig, key);
      const qw = obj.getWorldQuaternion(new THREE.Quaternion());
      off[key] = this._F[key].clone().invert().multiply(qw);
    }
    this.active = true;
    this.time = 0;
    this.contact.fill(0);
    this.rest = 0;
  }

  _bone(rig, key) {
    switch (key) {
      case 'hips': return rig.hips;
      case 'torso': return rig.torso;
      case 'head': return rig.head;
      case 'thighL': return rig.legs.L.hip;
      case 'thighR': return rig.legs.R.hip;
      case 'shinL': return rig.legs.L.knee;
      case 'shinR': return rig.legs.R.knee;
      case 'upperL': return rig.arms.L.shoulder;
      case 'upperR': return rig.arms.R.shoulder;
      case 'foreL': return rig.arms.L.elbow;
      case 'foreR': return rig.arms.R.elbow;
      default: return null;
    }
  }

  /** Rahmen-Drehungen aller Knochen aus den Punkten */
  _frames(p) {
    const F = this._F || (this._F = {});
    const q = (k) => F[k] || (F[k] = new THREE.Quaternion());
    const mid = _d.addVectors(p[P.hipL], p[P.hipR]).multiplyScalar(0.5);
    frameQuat(q('hips'), _a.subVectors(p[P.spine], mid), _b.subVectors(p[P.hipR], p[P.hipL]));
    frameQuat(q('torso'), _a.subVectors(p[P.neck], p[P.spine]), _b.subVectors(p[P.shR], p[P.shL]));
    frameQuat(q('head'), _a.subVectors(p[P.head], p[P.neck]), _b.subVectors(p[P.shR], p[P.shL]));
    const limb = (upKey, loKey, i0, i1, i2, hingeKey) => {
      const hv = this.hinge[hingeKey];
      _a.subVectors(p[i1], p[i0]);
      _b.subVectors(p[i2], p[i1]);
      _c.crossVectors(_a, _b);
      // fast gestreckt: alte Scharnier-Achse behalten (sonst dreht das Bein wild)
      if (_c.lengthSq() < 1e-5 * _a.lengthSq() * _b.lengthSq() && hv.lengthSq() > 0) _c.copy(hv);
      else if (hv.lengthSq() > 0 && _c.dot(hv) < 0) _c.negate();   // überstreckt: Achse stetig halten
      frameQuat(q(upKey), _a, null, _c, hv);
      frameQuat(q(loKey), _b, null, hv);
    };
    limb('thighL', 'shinL', P.hipL, P.kneeL, P.footL, 'L');
    limb('thighR', 'shinR', P.hipR, P.kneeR, P.footR, 'R');
    limb('upperL', 'foreL', P.shL, P.elL, P.haL, 'aL');
    limb('upperR', 'foreR', P.shR, P.elR, P.haR, 'aR');
  }

  /**
   * Ein Schritt. groundAt(x, z, y, outNormal) liefert die Bodenhöhe.
   * Gibt den grössten Aufprall (m/s) in diesem Schritt zurück.
   */
  step(dt, groundAt) {
    if (!this.active) return 0;
    this.time += dt;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    let hit = 0;
    for (let s = 0; s < steps; s++) {
      // Verlet: Tempo aus der letzten Lage (Schrittweite kann sich ändern)
      const k = h / this._h;
      for (let i = 0; i < COUNT; i++) {
        const p = this.p[i], o = this.o[i];
        _a.subVectors(p, o).multiplyScalar(k * 0.999);
        o.copy(p);
        p.add(_a);
        p.y -= G * h * h;
      }
      this._h = h;
      for (let it = 0; it < 8; it++) {
        this._solve();
        if (it % 2 === 1 || it === 7) hit = Math.max(hit, this._collide(groundAt, h, it === 7));
      }
    }
    // Ruhe: Becken kaum noch in Bewegung
    const v = _a.subVectors(this.p[P.pelvis], this.o[P.pelvis]).length() / this._h;
    this.rest = v < 0.6 && this.contact[P.pelvis] | this.contact[P.spine] ? this.rest + dt : 0;
    return hit;
  }

  _solve() {
    const p = this.p;
    for (const [i, j, lo, hi] of this.cons) {
      _a.subVectors(p[j], p[i]);
      const d = _a.length();
      if (d < 1e-6) continue;
      let goal = d;
      if (d < lo) goal = lo;
      else if (d > hi) goal = hi;
      else continue;
      _a.multiplyScalar((d - goal) / d * 0.5);
      p[i].add(_a);
      p[j].sub(_a);
    }
  }

  _collide(groundAt, h, final) {
    let hit = 0;
    for (let i = 0; i < COUNT; i++) {
      const p = this.p[i], o = this.o[i];
      const r = RADIUS[i];
      const g = groundAt(p.x, p.z, p.y + r, _n);
      const pen = g + r - p.y;
      if (pen <= 0) { if (final) this.contact[i] = 0; continue; }
      if (pen > 0.45) {
        // seitlich in ein Hindernis: zurück vor die Wand statt obendrauf
        p.x = o.x; p.z = o.z;
        continue;
      }
      // Tempo vor dem Aufprall (für Geräusch/Kamera)
      const vy = (p.y - o.y) / h;
      if (vy < -hit) hit = -vy;
      p.addScaledVector(_n, pen * _n.y);
      // Reibung: Bewegung entlang des Bodens bremsen, kaum Abprall
      _a.subVectors(p, o);
      const vn = _a.dot(_n);
      _b.copy(_a).addScaledVector(_n, -vn);         // tangential
      const tl = _b.length();
      const fr = Math.min(tl, 0.55 * G * h * h * 3);  // Beton: μ ~0.55 (pro Unterschritt mehrmals)
      if (tl > 1e-9) _b.multiplyScalar(1 - fr / tl);
      const bounce = vn < 0 ? -vn * 0.12 : vn;
      o.copy(p).sub(_b).addScaledVector(_n, -bounce);
      if (final) this.contact[i] = 1;
    }
    return hit;
  }

  /** Becken-Lage (Welt) */
  get pelvis() { return this.p[P.pelvis]; }
  /** Tempo des Beckens */
  pelvisVel(out) { return out.subVectors(this.p[P.pelvis], this.o[P.pelvis]).divideScalar(this._h); }

  /**
   * Pose auf den Fahrer übertragen. Pivot/Body müssen schon stehen
   * (Pivot ohne Drehung), Root an der Fahrer-Lage.
   */
  apply(rig) {
    if (!this.active) return;
    this._frames(this.p);
    const F = this._F;
    const off = this.offsets;
    rig.pivot.updateMatrixWorld(true);
    const setWorld = (obj, key, pos) => {
      const parent = obj.parent;
      parent.getWorldQuaternion(_q2);
      _q.copy(F[key]).multiply(off[key]);
      obj.quaternion.copy(_q2.invert().multiply(_q));
      if (pos) obj.position.copy(parent.worldToLocal(_c.copy(pos)));
      obj.updateMatrixWorld(true);
    };
    setWorld(rig.hips, 'hips', this.p[P.pelvis]);
    setWorld(rig.torso, 'torso');
    setWorld(rig.head, 'head');
    for (const s of ['L', 'R']) {
      setWorld(rig.legs[s].hip, 'thigh' + s);
      setWorld(rig.legs[s].knee, 'shin' + s);
      setWorld(rig.arms[s].shoulder, 'upper' + s);
      setWorld(rig.arms[s].elbow, 'fore' + s);
    }
  }

  stop() {
    this.active = false;
  }
}
