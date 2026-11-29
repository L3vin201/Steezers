// ==========================================================================
// pistes.js – Pistenmarkierungen am offenen Berg
//
// Stangen links und rechts jeder Piste (Farbe = Schwierigkeit: blau, rot,
// schwarz), alle 26 m, damit man von weitem sieht, wo die Pisten verlaufen.
// Eine einzige InstancedMesh für alle Stangen (ein Zeichnen-Aufruf), die
// farbigen Spitzen als zweite.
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
    const pts = p.pts;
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
  const poleGeo = new THREE.CylinderGeometry(0.045, 0.05, 1.5, 6);
  poleGeo.translate(0, 0.75, 0);
  const tipGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.45, 6);
  tipGeo.translate(0, 1.72, 0);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), spots.length);
  const tips = new THREE.InstancedMesh(tipGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, emissive: 0x222222 }), spots.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  const white = new THREE.Color(0xf2f2f2);
  spots.forEach((s, i) => {
    m.makeTranslation(s.x, heightAt(s.x, s.d) - 0.15, -s.d);
    poles.setMatrixAt(i, m);
    tips.setMatrixAt(i, m);
    c.set(s.color);
    poles.setColorAt(i, c);
    tips.setColorAt(i, i % 2 ? c : white.clone().lerp(c, 0.15));
  });
  for (const im of [poles, tips]) { im.computeBoundingSphere(); group.add(im); }
  group.userData.noAO = true;
  return group;
}
