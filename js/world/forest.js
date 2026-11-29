// ==========================================================================
// forest.js – Wald am Berg (Open World)
//
// Zwei Stufen (Leistung):
//  • Nah: echte Baum-Modelle des Spiels (ctx.treeGeometry), in Abschnitten von
//    200 m als InstancedMesh – fällt als Ganzes aus dem Bild.
//  • Fern: einfache Nadelbaum-Kegel (12 Dreiecke), in Abschnitten von 300 m.
// Die Bäume stehen auf dem Höhenfeld (heightAt(x, d)), meiden steile Flächen,
// Pisten, Liftschneisen und den Kesselboden; oben ist eine Waldgrenze.
// Wald in Gruppen (Rauschen), nicht gleichmässig verstreut.
// ==========================================================================

import * as THREE from 'three';
import { pisteInfo, liftDist, villageRadius, VILLAGE } from './mountain.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();

function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export function buildForest({ heightAt, treeGeometry, treeMaterials, TREE_VARIANTS }) {
  const group = new THREE.Group();
  group.name = 'forest';
  const rnd = seeded(90210);
  const slopeAt = (x, d) => {
    const e = 2.5;
    const hx = (heightAt(x + e, d) - heightAt(x - e, d)) / (2 * e);
    const hd = (heightAt(x, d + e) - heightAt(x, d - e)) / (2 * e);
    return Math.hypot(hx, hd);
  };

  // Darf hier ein Baum stehen? (Pisten, Lifte, Dorf frei; Waldgrenze; Gruppen)
  const pi = { dist: Infinity, u: 0 };
  const TREE_LINE = 470;
  const free = (x, d, y) => {
    const vr = villageRadius(x, d);
    if (vr < VILLAGE.floor + 22) return false;                 // Kesselboden (Dorf)
    if (d > 150 && d < 215 && Math.abs(x) < 150) return false;  // Kessel-Öffnung (Liftstationen)
    if (pisteInfo(x, d, pi).dist < 5 + (x * 7.3 + d * 3.1) % 4) return false;   // Pistenrand leicht unruhig
    if (liftDist(x, d) < 11) return false;                     // Liftschneise
    if (y > TREE_LINE + 60) return false;
    if (y > TREE_LINE && rnd() < (y - TREE_LINE) / 60) return false;   // Waldgrenze weich
    // Wald in Gruppen: Rauschen entscheidet, wo dichter Wald und wo Lichtungen sind
    const n = Math.sin(x * 0.011 + d * 0.006) * 0.55 + Math.sin(x * 0.027 - d * 0.019 + 1.3) * 0.3 + Math.sin(d * 0.041 + 2.1) * 0.15;
    // Pisten sind von dichtem Wald eingerahmt (man sieht, wo es langgeht)
    const edge = pi.dist < 45 ? 1 - Math.max(0, pi.dist - 8) / 37 : 0;
    const k = Math.max(edge * 0.9, Math.min(1, Math.max(0, (n + 0.05) / 0.45)));
    return rnd() < 0.04 + 0.96 * k * k;
  };

  // ---- nahe Bäume: echte Modelle -------------------------------------
  if (TREE_VARIANTS && TREE_VARIANTS.length) {
    const geos = TREE_VARIANTS.map((v) => treeGeometry(v));
    const mats = treeMaterials();
    const bins = new Map();
    let placed = 0;
    // nah = um den Kessel und am unteren Berg (dort fährt man)
    for (let i = 0; i < 60000 && placed < 2400; i++) {
      const x = -620 + rnd() * 1240;
      const d = -330 + rnd() * 1080;
      if (slopeAt(x, d) > 1.05) continue;             // zu steil für Bäume
      if (!free(x, d, heightAt(x, d))) continue;
      const v = rnd() < 0.5 ? 2 : rnd() < 0.5 ? 0 : 1;
      const s0 = 0.85 + rnd() * 0.75;
      _q.setFromAxisAngle(UP, rnd() * 6.283);
      _s.set(s0, s0 * (0.9 + rnd() * 0.3), s0);
      const y = heightAt(x, d) - 0.35;
      const m = _m.compose(_p.set(x, y, -d), _q, _s).clone();
      const key = `${Math.floor(x / 200)}|${Math.floor(d / 200)}|${v}`;
      if (!bins.has(key)) bins.set(key, { v, list: [] });
      bins.get(key).list.push(m);
      placed++;
    }
    for (const { v, list } of bins.values()) {
      const tm = mats[TREE_VARIANTS[v].snow] || { mat: Object.values(mats)[0].mat };
      const inst = new THREE.InstancedMesh(geos[v], tm.mat, list.length);
      list.forEach((m, i) => inst.setMatrixAt(i, m));
      if (tm.depth) inst.customDepthMaterial = tm.depth;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  // ---- ferne Bäume: ein Kegel je Baum ---------------------------------
  {
    const geo = new THREE.ConeGeometry(2.6, 8.5, 6, 1);
    geo.translate(0, 4.2, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const bins = new Map();
    let placed = 0;
    // fern = ausserhalb des nahen Bereichs (Talwände, Kesselrand hinten, weiter oben)
    for (let i = 0; i < 60000 && placed < 4200; i++) {
      const x = -950 + rnd() * 1900;
      const d = -600 + rnd() * 1700;
      if (Math.abs(x) < 620 && d > -330 && d < 750) continue;   // dort stehen die nahen Bäume
      if (slopeAt(x, d) > 1.2) continue;
      if (!free(x, d, heightAt(x, d))) continue;
      const s0 = 0.8 + rnd() * 0.9;
      _q.setFromAxisAngle(UP, rnd() * 6.283);
      _s.set(s0 * (0.9 + rnd() * 0.3), s0, s0 * (0.9 + rnd() * 0.3));
      const y = heightAt(x, d) - 0.4;
      const m = _m.compose(_p.set(x, y, -d), _q, _s).clone();
      const key = `${Math.floor(x / 300)}|${Math.floor(d / 300)}`;
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(m);
      placed++;
    }
    for (const list of bins.values()) {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => {
        inst.setMatrixAt(i, m);
        // leicht unterschiedliche Grüntöne (sonst wirkt der Wald wie eine Fläche)
        _col.setHSL(0.32 + (i % 7) * 0.004, 0.32, 0.16 + (i % 5) * 0.012);
        inst.setColorAt(i, _col);
      });
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  group.userData.noAO = true;
  return group;
}
