// ==========================================================================
// goal.js – Zieltor für Line-Maps (LINE.goal, Wunsch des Besitzers für Ranked)
// Zwei kantige Pfeiler, Querbalken mit «FINISH»-Banner, Schachbrett-Streifen
// quer über den Boden. Reine Kulisse (kein Collider): die Pfeiler stehen
// ausserhalb der Fahrfläche bzw. an der Wand.
// ==========================================================================
import * as THREE from 'three';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function bannerTex(sub) {
  return canvasTex(1024, 160, (g, w, h) => {
    g.fillStyle = '#15171c';
    g.fillRect(0, 0, w, h);
    // Schachbrett-Kanten oben und unten
    for (let x = 0; x < w / 16; x++) for (const y of [0, h - 16]) {
      g.fillStyle = (x + (y ? 1 : 0)) % 2 ? '#15171c' : '#f7f8fa';
      g.fillRect(x * 16, y, 16, 16);
    }
    g.fillStyle = '#f7f8fa';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic 800 92px Impact, "Arial Narrow", sans-serif';
    g.fillText('FINISH', w / 2, h / 2 + 4);
    if (sub) {
      g.font = '600 24px monospace';
      g.globalAlpha = 0.8;
      g.textAlign = 'left';
      g.fillText(sub, 40, h / 2);
      g.textAlign = 'right';
      g.fillText(sub, w - 40, h / 2);
    }
  });
}

function checkerTex() {
  const t = canvasTex(256, 32, (g) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#15171c' : '#f6f7f9';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/**
 * Zieltor bei d (Meter, z = −d) von x0 bis x1. ground(x, d) = Bodenhöhe.
 * h = lichte Höhe, sub = kleine Schrift im Banner (Map-Name).
 */
export function goalGate({ d, x0, x1, ground, h = 4.6, sub = '' }) {
  const group = new THREE.Group();
  group.name = 'goal';
  const z = -d;
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const top = Math.max(ground(x0, d), ground(x1, d), ground(cx, d)) + h;
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2427, roughness: 0.55, metalness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.6 });
  // Pfeiler (kantig) mit weissem Sockel
  for (const x of [x0, x1]) {
    const y0 = ground(x, d) - 0.3;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, top + 0.9 - y0, 0.6).translate(x, (top + 0.9 + y0) / 2, z), dark);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9).translate(x, y0 + 0.75, z), white);
    p.castShadow = s.castShadow = true;
    group.add(p, s);
  }
  // Querbalken + Banner (vorne und hinten)
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 1.5, 0.4).translate(cx, top + 0.75, z), dark);
  beam.castShadow = true;
  group.add(beam);
  const tex = bannerTex(sub.toUpperCase());
  const bm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 });
  for (const sz of [1, -1]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w, 1.3 * 6.4), 1.3), bm);
    b.position.set(cx, top + 0.75, z + sz * 0.21);
    if (sz < 0) b.rotation.y = Math.PI;
    group.add(b);
  }
  // Schachbrett quer über den Boden (folgt dem Gelände)
  const segs = Math.max(8, Math.round(w / 1.5));
  const g = new THREE.PlaneGeometry(w, 1.4, segs, 1).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = cx + p.getX(i), dd = d - p.getZ(i);
    p.setXYZ(i, x, ground(x, dd) + 0.025, -dd);
  }
  g.computeVertexNormals();
  const ct = checkerTex();
  ct.repeat.set(Math.round(w / 1.4), 1);
  const line = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: ct, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  line.receiveShadow = true;
  group.add(line);
  return group;
}
