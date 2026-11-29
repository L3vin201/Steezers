// ==========================================================================
// forest.js – Wald am Berg (Open World)
//
// Zwei Stufen (Leistung):
//  • Nah: echte Baum-Modelle des Spiels (ctx.treeGeometry), in Abschnitten von
//    200 m als InstancedMesh – fällt als Ganzes aus dem Bild.
//  • Fern: einfache Nadelbaum-Kegel (12 Dreiecke), in Abschnitten von 300 m.
// Die Bäume stehen auf dem Höhenfeld, meiden steile Flächen und die
// Hauptabfahrt in der Mitte (freie Schneise zum Fahren).
// ==========================================================================

import * as THREE from 'three';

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
    const hx = (heightAt(x + e, -d) - heightAt(x - e, -d)) / (2 * e);
    const hd = (heightAt(x, -(d + e)) - heightAt(x, -(d - e))) / (2 * e);
    return Math.hypot(hx, hd);
  };

  // ---- nahe Bäume: echte Modelle -------------------------------------
  if (TREE_VARIANTS && TREE_VARIANTS.length) {
    const geos = TREE_VARIANTS.map((v) => treeGeometry(v));
    const mats = treeMaterials();
    const bins = new Map();
    let placed = 0;
    for (let i = 0; i < 4000 && placed < 380; i++) {
      const x = -780 + rnd() * 1560;
      const d = 225 + rnd() * 300;
      const ax = Math.abs(x);
      if (ax < 150 && d < 520) continue;              // freie Schneise (Abfahrt)
      if (slopeAt(x, d) > 1.05) continue;             // zu steil für Bäume
      const v = rnd() < 0.5 ? 2 : rnd() < 0.5 ? 0 : 1;
      const s0 = 0.85 + rnd() * 0.75;
      _q.setFromAxisAngle(UP, rnd() * 6.283);
      _s.set(s0, s0 * (0.9 + rnd() * 0.3), s0);
      const y = heightAt(x, -d) - 0.35;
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
    for (let i = 0; i < 20000 && placed < 1900; i++) {
      const x = -940 + rnd() * 1880;
      const d = 320 + rnd() * 1130;
      const ax = Math.abs(x);
      if (ax < 170) continue;                          // Schneise
      if (d > 1150 && rnd() < (d - 1150) / 300) continue;   // Baumgrenze
      if (slopeAt(x, d) > 1.2) continue;
      const s0 = 0.8 + rnd() * 0.9;
      _q.setFromAxisAngle(UP, rnd() * 6.283);
      _s.set(s0 * (0.9 + rnd() * 0.3), s0, s0 * (0.9 + rnd() * 0.3));
      const y = heightAt(x, -d) - 0.4;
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
