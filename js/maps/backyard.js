// ==========================================================================
// Backyard – erster Spot in Kerbside (Plan des Besitzers: Hinterhof-Park nach
// seinem Referenzbild, eigenes Layout, kein Nachbau)
//
// Ein Hinterhof hinter Häusern, rundherum Holzzaun und Palmen:
//   – Beton-Bowl im Boden (links hinten) mit Coping und Deck
//   – Mini-Ramp aus Holz (rechts)
//   – zwei Holz-Quarterpipes (hinten, rechts hinten)
//   – Beton-Ledges, eine Flat Rail
//   – Insel mit Feuerstelle und Stühlen in der Mitte
// Koordinaten: u = x (quer), d = −z (nach hinten). Start bei d 0 Mitte.
// ==========================================================================
import * as THREE from 'three';
import { box, rail } from './parts.js';
import { concreteMaterial } from './materials.js';
import { quarterpipe, miniRamp, bowl, arc } from './transition.js';

const HALF = 24;            // Zaun links/rechts (u)
const BACK = 56;            // Zaun hinten (d)
const FRONT = -3;           // Zaun vorne (d)

// Bowl (im Boden): Mitte, halbe Masse des flachen Bodens, Ecke, Tiefe
const BOWL = { x: -8, d: 36, ax: 4, az: 6, c: 2.5, r: 2.6, depth: 2.4, deck: 2.6 };
const BOWL_RUN = arc(BOWL.r, BOWL.depth).run;

/** Abstand vom flachen Bowl-Boden (0 = drin) */
function bowlDist(u, d) {
  const qx = Math.max(0, Math.abs(u - BOWL.x) - (BOWL.ax - BOWL.c));
  const qz = Math.max(0, Math.abs(d - BOWL.d) - (BOWL.az - BOWL.c));
  return Math.max(0, Math.hypot(qx, qz) - BOWL.c);
}

const wood = () => new THREE.MeshStandardMaterial({ color: 0xb98d5c, roughness: 0.78 });
const steel = () => new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.32, metalness: 0.85 });

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// --------------------------------------------------------------------------
// Rampen und Bowl
// --------------------------------------------------------------------------
function buildRamps(ctx, bump) {
  const group = new THREE.Group();
  const colliders = [];
  const plyFace = new THREE.MeshStandardMaterial({ color: 0x8f7a63, roughness: 0.62 });   // Skatelite/Masonite
  const ply = wood();
  const cop = steel();
  const conc = concreteMaterial(bump);
  const woodMats = { face: plyFace, deck: ply, coping: cop, side: ply };
  const add = (b) => { group.add(b.group); colliders.push(...b.colliders); };

  // Bowl
  add(bowl({ x: BOWL.x, z: -BOWL.d, ax: BOWL.ax, az: BOWL.az, c: BOWL.c, r: BOWL.r, depth: BOWL.depth, deck: BOWL.deck,
    y0: 0.004, mats: { face: conc, deck: conc, coping: cop } }));
  // Mini-Ramp rechts (entlang d)
  add(miniRamp({ x: 15, z: -23.5, ox: 0, oz: -1, w: 6, r: 2.2, h: 1.3, flat: 3, deck: 1.6, mats: woodMats }));
  // Quarterpipe hinten (man fährt nach hinten hoch)
  add(quarterpipe({ x: 8, z: -49, ox: 0, oz: -1, w: 7, r: 2.8, h: 2.0, deck: 1.8, mats: woodMats }));
  // Quarterpipe rechts hinten (man fährt nach rechts hoch)
  add(quarterpipe({ x: 19, z: -40, ox: 1, oz: 0, w: 6, r: 2.6, h: 1.8, deck: 1.6, mats: woodMats }));
  for (const c of colliders) c.userData.spot = 'ramp';
  return { group, colliders };
}

// --------------------------------------------------------------------------
// Insel mit Feuerstelle, Stühle
// --------------------------------------------------------------------------
function buildFirePit(colliders) {
  const g = new THREE.Group();
  const cx = 8, cz = -38;
  const stone = new THREE.MeshStandardMaterial({ color: 0x8b8680, roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1f1c1a, roughness: 1 });
  const ember = new THREE.MeshStandardMaterial({ color: 0x3a1a0c, emissive: 0xff5a1a, emissiveIntensity: 1.6, roughness: 1 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.42, 28).translate(cx, 0.21, cz), stone);
  base.castShadow = base.receiveShadow = true;
  g.add(base);
  colliders.push(base);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.12, 8, 20).rotateX(Math.PI / 2).translate(cx, 0.48, cz), dark);
  g.add(ring);
  const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.06, 16).translate(cx, 0.45, cz), ember);
  g.add(coals);
  // Stühle rund um die Insel (einfach: Sitz, Lehne, Beine)
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x2f5d62, roughness: 0.7 });
  const parts = [];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4;
    const px = cx + Math.cos(a) * 1.5, pz = cz + Math.sin(a) * 1.5;
    const m = new THREE.Matrix4().makeRotationY(-a + Math.PI / 2).setPosition(px, 0.42, pz);
    parts.push(new THREE.BoxGeometry(0.5, 0.06, 0.5).translate(0, 0.42, 0).applyMatrix4(m));
    parts.push(new THREE.BoxGeometry(0.5, 0.5, 0.06).translate(0, 0.7, 0.24).applyMatrix4(m));
    for (const [lx, lz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
      parts.push(new THREE.BoxGeometry(0.04, 0.42, 0.04).translate(lx, 0.21, lz).applyMatrix4(m));
    }
  }
  return { g, parts, chairMat };
}

// --------------------------------------------------------------------------
// Umgebung: Zaun, Palmen, Häuser
// --------------------------------------------------------------------------
function buildDecor(ctx) {
  const { mergeGeometries } = ctx;
  const group = new THREE.Group();
  const colliders = [];
  const bump = null;

  const ramps = buildRamps(ctx, bump);
  group.add(ramps.group);
  colliders.push(...ramps.colliders);

  const pit = buildFirePit(colliders);
  group.add(pit.g);

  // Holzzaun (Bretter) rundherum, 1.9 m
  const fenceGeo = [], post = [];
  const fenceH = 1.9;
  const runs = [
    [-HALF, -FRONT, HALF, -FRONT], [HALF, -FRONT, HALF, -BACK], [HALF, -BACK, -HALF, -BACK], [-HALF, -BACK, -HALF, -FRONT],
  ];
  const fenceCol = [];
  for (const [x0, z0, x1, z1] of runs) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const tx = (x1 - x0) / len, tz = (z1 - z0) / len;
    const ang = Math.atan2(-tz, tx);
    for (let s = 0; s < len; s += 0.16) {
      const h = fenceH + (rnd() - 0.5) * 0.06;
      const m = new THREE.Matrix4().makeRotationY(ang).setPosition(x0 + tx * (s + 0.07), h / 2, z0 + tz * (s + 0.07));
      fenceGeo.push(new THREE.BoxGeometry(0.14, h, 0.025).applyMatrix4(m));
    }
    for (let s = 0; s <= len; s += 2.4) {
      post.push(new THREE.BoxGeometry(0.1, fenceH + 0.1, 0.1).translate(x0 + tx * s, (fenceH + 0.1) / 2, z0 + tz * s));
    }
    // Querlatten
    for (const y of [0.35, fenceH - 0.3]) {
      const m = new THREE.Matrix4().makeRotationY(ang).setPosition((x0 + x1) / 2, y, (z0 + z1) / 2);
      post.push(new THREE.BoxGeometry(len, 0.09, 0.03).translate(0, 0, 0.03).applyMatrix4(m));
    }
    // Collider: dünne Wand (fest, kein Rand zum Draufspringen)
    const col = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, fenceH, 0.3).applyMatrix4(
      new THREE.Matrix4().makeRotationY(ang).setPosition((x0 + x1) / 2, fenceH / 2, (z0 + z1) / 2)));
    col.visible = false;
    fenceCol.push(col);
  }
  const fenceWood = new THREE.MeshStandardMaterial({ color: 0x8a6243, roughness: 0.9 });
  const fm = new THREE.Mesh(mergeGeometries(fenceGeo), fenceWood);
  fm.castShadow = fm.receiveShadow = true;
  group.add(fm);
  const pm = new THREE.Mesh(mergeGeometries(post), new THREE.MeshStandardMaterial({ color: 0x6d4c33, roughness: 0.9 }));
  pm.castShadow = pm.receiveShadow = true;
  group.add(pm);
  for (const c of fenceCol) { group.add(c); colliders.push(c); }

  // Palmen: leicht gebogener Stamm, Wedel als gebogene Blätter
  const trunk = [], fronds = [];
  const palm = (x, z, h) => {
    const lean = (rnd() - 0.5) * 0.5, leanZ = (rnd() - 0.5) * 0.5;
    const segs = 7;
    let px = x, pz = z;
    for (let i = 0; i < segs; i++) {
      const t = i / segs, t2 = (i + 1) / segs;
      const y0 = t * h, y1 = t2 * h;
      const nx = x + lean * t2 * t2 * h * 0.3, nz = z + leanZ * t2 * t2 * h * 0.3;
      const seg = new THREE.CylinderGeometry(0.17 - t2 * 0.05, 0.19 - t * 0.05, y1 - y0 + 0.05, 7);
      const dir = new THREE.Vector3(nx - px, y1 - y0, nz - pz).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      seg.applyQuaternion(q).translate((px + nx) / 2, (y0 + y1) / 2, (pz + nz) / 2);
      trunk.push(seg);
      px = nx; pz = nz;
    }
    const n = 9;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.4;
      const len = 2.4 + rnd() * 0.8;
      // Blatt: schmale Fläche, die nach aussen hängt
      const geo = new THREE.PlaneGeometry(len, 0.55, 6, 1);
      const P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const u = (P.getX(i) + len / 2) / len;
        P.setXYZ(i, u * len, -u * u * 1.3 + 0.25 * u, P.getY(i) * (1 - u * 0.7));
      }
      geo.computeVertexNormals();
      geo.rotateY(-a).translate(px, h, pz);
      fronds.push(geo);
    }
  };
  for (const [x, d] of [[-21, 2], [21, 4], [-21, 20], [21.5, 30], [-21, 52], [2, 53], [21, 52], [-1, 24], [13, 44]]) palm(x, -d, 6.5 + rnd() * 3);
  const tm = new THREE.Mesh(mergeGeometries(trunk), new THREE.MeshStandardMaterial({ color: 0x7a6650, roughness: 0.95 }));
  tm.castShadow = true;
  group.add(tm);
  const frm = new THREE.Mesh(mergeGeometries(fronds), new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.8, side: THREE.DoubleSide }));
  frm.castShadow = true;
  group.add(frm);
  // Stämme sind fest
  for (const [x, d] of [[-1, 24], [13, 44]]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 3, 6).translate(x, 1.5, -d));
    c.visible = false;
    group.add(c);
    colliders.push(c);
  }

  // Stühle
  const cm = new THREE.Mesh(mergeGeometries(pit.parts), pit.chairMat);
  cm.castShadow = true;
  group.add(cm);

  // Häuser rundherum (hinter dem Zaun)
  const facade = [], roof = [], win = [];
  const house = (x, z, w, dpt, h, rot) => {
    const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
    facade.push(new THREE.BoxGeometry(w, h, dpt).translate(0, h / 2, 0).applyMatrix4(m));
    // Satteldach
    const r = new THREE.CylinderGeometry(0.01, dpt * 0.62, 2.2, 4, 1).rotateY(Math.PI / 4).scale(w / dpt * 0.71 / 0.71, 1, 1);
    roof.push(new THREE.BoxGeometry(w + 0.6, 0.3, dpt + 0.6).translate(0, h + 0.15, 0).applyMatrix4(m));
    roof.push(r.translate(0, h + 1.4, 0).applyMatrix4(m));
    for (let fy = 1.6; fy < h - 1; fy += 3) {
      for (let fx = -w / 2 + 1.6; fx < w / 2 - 1; fx += 2.6) {
        win.push(new THREE.BoxGeometry(1.2, 1.4, 0.1).translate(fx, fy, dpt / 2 + 0.03).applyMatrix4(m));
      }
    }
  };
  house(-4, -(BACK + 9), 16, 10, 6.5, Math.PI);
  house(14, -(BACK + 10), 12, 9, 5.8, Math.PI);
  house(-(HALF + 9), -12, 14, 10, 6, Math.PI / 2);
  house(-(HALF + 10), -40, 12, 9, 7, Math.PI / 2);
  house(HALF + 9, -18, 14, 10, 5.5, -Math.PI / 2);
  house(HALF + 9, -44, 12, 10, 6.8, -Math.PI / 2);
  house(0, -(FRONT - 12), 20, 12, 7.5, 0);
  for (const [list, mat] of [
    [facade, new THREE.MeshStandardMaterial({ color: 0xe8dcc6, roughness: 0.9 })],
    [roof, new THREE.MeshStandardMaterial({ color: 0x9a4f3a, roughness: 0.8 })],
    [win, new THREE.MeshStandardMaterial({ color: 0x2d3a48, roughness: 0.25, metalness: 0.3, emissive: 0x18222c })],
  ]) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = list !== win;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  group.userData.colliders = colliders;
  return group;
}

export const backyard = {
  id: 'backyard',
  noStretch: true,
  num: '01',
  name: 'Backyard',
  city: 'Kerbside',
  mood: 'skate',
  style: 'Backyard park',
  level: 'Easy',
  alt: 40,
  desc: 'A sunny backyard in Kerbside: concrete bowl, wooden mini ramp and quarterpipes, ledges, a rail and a fire pit in the middle.',
  width: HALF * 2,
  slope: 0,
  curve: [],
  sides: 'open',
  start: 7,               // Startpunkt im Hof (Kamera nicht hinter dem Zaun)
  finish: 2000,           // freies Fahren: kein Ziel (Zaun rundherum)
  end: 80,
  bareFinish: true,
  noArch: true,
  features: [
    box('l1', '01', 'Ledge', 6, 9, 7, { height: 0.45, width: 0.6, fixed: true }),
    box('l2', '02', 'Bench Ledge', 8, 7, -15, { height: 0.5, width: 0.8, fixed: true }),
    rail('r1', '03', 'Flat Rail', 12, 8, -3, { height: 0.5, noStep: true, fixed: true }),
  ],
  terrain: () => ({
    slope: () => 0,
    startSlope: 0,
    // Bowl im Boden: innen tiefer; die Stufe liegt unter dem Deck (sichtbar bleibt das Deck)
    height: (u, d) => (bowlDist(u, d) < BOWL_RUN + BOWL.deck * 0.5 ? -BOWL.depth : 0),
    segX: 200,
    groundMaterial: (bump) => concreteMaterial(bump),
    decor: buildDecor,
  }),
};
