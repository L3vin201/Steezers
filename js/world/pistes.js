// ==========================================================================
// pistes.js – Pistenmarkierungen am offenen Berg
//
// Holzpfosten links und rechts jeder Piste wie im echten Skigebiet (Wunsch des
// Besitzers): kantiger Holzpfosten, oben farbig (blau, rot, schwarz = Schwierigkeit),
// alle 26 m, leicht schief eingeschlagen. Eine InstancedMesh für das Holz, eine
// für die farbigen Köpfe (zwei Zeichnen-Aufrufe für alle Pisten).
// ==========================================================================

import * as THREE from 'three';
import { PISTES } from './mountain.js';

const COLORS = { blue: 0x2f6fd6, red: 0xd8332b, black: 0x15171b };

export function buildPisteMarkers({ heightAt }) {
  const group = new THREE.Group();
  group.name = 'piste-markers';
  const spots = [];   // { x, d, color }
  const STEP = 26;
  for (const p of PISTES) {
    const pts = p.path || p.pts;   // weiche Mittellinie
    let carry = STEP * 0.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ad] = pts[i];
      const [bx, bd] = pts[i + 1];
      const len = Math.hypot(bx - ax, bd - ad);
      const nx = -(bd - ad) / len, nd = (bx - ax) / len;   // seitlich zur Piste
      for (let t = carry; t < len; t += STEP) {
        const f = t / len;
        const cx = ax + (bx - ax) * f, cd = ad + (bd - ad) * f;
        for (const sd of [-1, 1]) {
          const off = p.width / 2 + 1.2;
          spots.push({ x: cx + nx * off * sd, d: cd + nd * off * sd, color: COLORS[p.color] || COLORS.blue });
        }
      }
      carry = (carry - len) % STEP;
      if (carry < 0) carry += STEP;
    }
  }
  const poleGeo = new THREE.BoxGeometry(0.11, 1.3, 0.11);
  poleGeo.translate(0, 0.65 - 0.25, 0);
  const tipGeo = new THREE.BoxGeometry(0.12, 0.42, 0.12);
  tipGeo.translate(0, 1.26, 0);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), spots.length);
  const tips = new THREE.InstancedMesh(tipGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const c = new THREE.Color();
  const wood = new THREE.Color();
  spots.forEach((s, i) => {
    // leicht schief und gedreht, jeder Pfosten etwas anders
    const r1 = Math.sin(i * 12.9898) * 43758.5453 % 1, r2 = Math.sin(i * 78.233) * 12345.678 % 1;
    q.setFromEuler(e.set(r1 * 0.06, r2 * 3.14, r2 * 0.06));
    m.compose(pos.set(s.x, heightAt(s.x, s.d), -s.d), q, one);
    poles.setMatrixAt(i, m);
    tips.setMatrixAt(i, m);
    wood.setHSL(0.08, 0.38, 0.27 + Math.abs(r1) * 0.08);
    poles.setColorAt(i, wood);
    c.set(s.color);
    tips.setColorAt(i, c);
  });
  for (const im of [poles, tips]) { im.computeBoundingSphere(); group.add(im); }
  group.userData.noAO = true;
  return group;
}
