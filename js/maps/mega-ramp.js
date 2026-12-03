// Mega Ramp: Holzbelag auf einer Stahlkonstruktion, mit freiem Gap und Quarterpipe.
import * as THREE from 'three';
import { kicker } from './parts.js';

const towerHeight = 70;
const rollInEnd = 74;
const launchBase = 8.65;
const lip = 106;
const lipHeight = 23.5;
const lipSlope = 0.61;
const landingStart = lip + 36;
const landingEnd = landingStart + 60;
const quarterStart = landingEnd + 14;
const radius = 13.4;
const quarterLip = quarterStart + 12.9;
const deckExit = quarterLip + 4;
const finish = quarterStart + 49;
const deckBase = 0.65;
const deckWidth = 46;
const landingWidth = deckWidth;

function heightBetween(d, from, to, y0, y1, slope0, slope1) {
  const length = to - from;
  const t = (d - from) / length;
  const rise = y1 - y0;
  return y0 + rise * t * t * (3 - 2 * t)
    + length * t * (1 - t) * ((1 - t) * slope0 - t * slope1);
}

function approachHeight(d) {
  if (d <= 10) return towerHeight;
  if (d < 41) return heightBetween(d, 10, 41, towerHeight, 31, 0, -0.89);
  if (d < 70) return heightBetween(d, 41, 70, 31, launchBase, -0.89, 0);
  if (d < rollInEnd) return launchBase;
  return heightBetween(d, rollInEnd, lip, launchBase, lipHeight, 0, lipSlope);
}

function popScale(x, d) {
  // Die steile Lippe gibt bereits viel Auftrieb. Ein Ollie setzt etwas Höhe
  // drauf, ohne die Landung bei vollem Laden zu überschiessen.
  const onLaunch = Math.abs(x) <= deckWidth / 2 && d >= rollInEnd - 3 && d <= lip + 1;
  return onLaunch ? THREE.MathUtils.lerp(1, 0.19, THREE.MathUtils.smoothstep(d, rollInEnd - 3, rollInEnd + 3)) : 1;
}

function quarterHeight(d) {
  const u = Math.min(Math.max(0, d - quarterStart), quarterLip - quarterStart);
  return deckBase + radius - Math.sqrt(radius * radius - u * u);
}

function landingHeight(d) {
  // Die mittlere Schräge läuft weit über den normalen Aufsetzpunkt hinaus.
  const steepStart = landingStart + 13;
  const runoff = landingStart + 42;
  if (d < steepStart) return heightBetween(d, landingStart, steepStart, 23.4, 18.25, -0.34, -0.44);
  if (d < runoff) return heightBetween(d, steepStart, runoff, 18.25, 3.75, -0.44, -0.49);
  if (d < landingEnd) return heightBetween(d, runoff, landingEnd, 3.75, deckBase, -0.49, 0);
  if (d <= deckExit) return quarterHeight(d);
  if (d >= finish) return deckBase;
  return heightBetween(d, deckExit, finish, quarterHeight(quarterLip), deckBase, 0, 0);
}

function deckHeight(x, d) {
  if (d >= -8 && d <= lip && Math.abs(x) <= deckWidth / 2) return approachHeight(d);
  if (d >= landingStart && d <= finish + 8 && Math.abs(x) <= landingWidth / 2) return landingHeight(d);
  return null;
}

function plywoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#bf8b57';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 2) {
    const light = 0.035 + 0.055 * Math.sin(x * 0.31) ** 2;
    ctx.fillStyle = `rgba(105,64,38,${light})`;
    ctx.fillRect(x, 0, 1, 256);
  }
  ctx.fillStyle = '#a9784d';
  ctx.fillRect(0, 0, 256, 2);
  ctx.fillRect(0, 0, 2, 256);
  ctx.fillStyle = '#664c35';
  for (const x of [8, 248]) for (const y of [8, 248]) {
    ctx.beginPath();
    ctx.arc(x, y, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function arenaHeight(x, d) {
  const rise = THREE.MathUtils.smoothstep(Math.abs(x), 58, 145);
  const back = THREE.MathUtils.smoothstep(d, 291, 430);
  return rise * (3 + 12 * Math.sin(x * 0.025 + d * 0.022) ** 2)
    + back * (6 + 12 * Math.sin(x * 0.031 + d * 0.008) ** 2);
}

function arenaTrees(group) {
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.26, 1, 7);
  const crownGeo = new THREE.SphereGeometry(1, 9, 6);
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x665044 }), 124);
  const crown = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 248);
  const tree = new THREE.Object3D();
  const colors = [0x536a46, 0x485c3e, 0x667647, 0x435b4a].map(c => new THREE.Color(c));
  for (let i = 0; i < 124; i++) {
    const side = i % 2 ? -1 : 1;
    const d = -30 + (i % 62) * 5.35;
    const x = side * (55 + 36 * (0.5 + 0.5 * Math.sin(i * 2.73)));
    const size = 2.7 + 2.3 * (0.5 + 0.5 * Math.cos(i * 3.19));
    const y = arenaHeight(x, d);
    tree.position.set(x, y + size * 0.47, -d);
    tree.scale.setScalar(size);
    tree.updateMatrix();
    trunk.setMatrixAt(i, tree.matrix);
    for (let part = 0; part < 2; part++) {
      tree.position.set(x + side * part * size * 0.25, y + size * (0.97 + part * 0.27), -d + 0.7 * part);
      tree.scale.set(size * (0.48 - part * 0.13), size * 0.48, size * 0.52);
      tree.updateMatrix();
      crown.setMatrixAt(i * 2 + part, tree.matrix);
      crown.setColorAt(i * 2 + part, colors[(i + part) % colors.length]);
    }
  }
  trunk.castShadow = crown.castShadow = true;
  group.add(trunk, crown);
}

function venueSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17212c';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = '#df6239';
  ctx.fillRect(0, 0, 21, 256);
  ctx.fillRect(1003, 0, 21, 256);
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 117px sans-serif';
  ctx.fillStyle = '#f7ecd9';
  ctx.fillText('MEGA RAMP', 510, 144);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = '#ee9a6b';
  ctx.fillText('STEEZERS SKATE ARENA', 512, 200);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(22, 5.5),
    new THREE.MeshStandardMaterial({ map, roughness: 0.84 }),
  );
}

function ridingSurface(from, to, width, height, material, offset = 0, lift = 0) {
  const geometry = new THREE.PlaneGeometry(width, to - from, 1, Math.ceil((to - from) / 0.22));
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const d = (from + to) * 0.5 - p.getZ(i);
    const x = p.getX(i) + offset;
    p.setXYZ(i, x, height(d) + lift, -d);
    uv.setXY(i, x / 2.4, d / 2.4);
  }
  geometry.computeVertexNormals();
  geometry.setAttribute('pn', geometry.attributes.normal);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function landingShell(material) {
  const faces = [];
  const half = landingWidth / 2;
  const bottom = 0.03;
  const segments = Math.ceil((landingEnd - landingStart) / 0.22);
  const face = (a, b, c, d) => faces.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < segments; i++) {
    const a = THREE.MathUtils.lerp(landingStart, landingEnd, i / segments);
    const b = THREE.MathUtils.lerp(landingStart, landingEnd, (i + 1) / segments);
    const yA = landingHeight(a) - 0.025;
    const yB = landingHeight(b) - 0.025;
    face([-half, bottom, -a], [-half, yA, -a], [-half, yB, -b], [-half, bottom, -b]);
    face([half, bottom, -b], [half, yB, -b], [half, yA, -a], [half, bottom, -a]);
  }
  const top = landingHeight(landingStart) - 0.025;
  face([-half, bottom, -landingStart], [half, bottom, -landingStart], [half, top, -landingStart], [-half, top, -landingStart]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
  geometry.computeVertexNormals();
  const shell = new THREE.Mesh(geometry, material);
  shell.castShadow = shell.receiveShadow = true;
  return shell;
}

function buildRamp(ctx) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ map: plywoodTexture(), roughness: 0.79, side: THREE.DoubleSide });
  const steel = new THREE.MeshStandardMaterial({ color: 0x252d34, roughness: 0.68, metalness: 0.35 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xb94425, roughness: 0.66 });
  const coping = new THREE.MeshStandardMaterial({ color: 0xb4b5b5, roughness: 0.38, metalness: 0.65 });
  const stands = new THREE.MeshStandardMaterial({ color: 0x3f5359, roughness: 0.8 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x96998e, roughness: 0.96 });
  const freshPaint = new THREE.MeshStandardMaterial({ color: 0xe9ddc6, roughness: 0.78 });
  const extensions = [];
  const boxes = new Map([[steel, []], [edge, []], [coping, []], [stands, []], [concrete, []], [freshPaint, []]]);

  function block(x, y, z, width, height, depth, material) {
    boxes.get(material).push(new THREE.BoxGeometry(width, height, depth).translate(x, y, z));
  }

  function beam(a, b, width, depth, material) {
    const delta = new THREE.Vector3().subVectors(b, a);
    const geo = new THREE.BoxGeometry(width, delta.length(), depth);
    const center = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    geo.applyMatrix4(new THREE.Matrix4().compose(center,
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()),
      new THREE.Vector3(1, 1, 1)));
    boxes.get(material).push(geo);
  }

  function support(section) {
    const { from, to, width, height } = section;
    const top = (x, d) => new THREE.Vector3(x, height(d) - 0.22, -d);
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.32);
      extensions.push(ridingSurface(from, to, 0.15, height, edge, side * (width / 2 - 0.10), 0.012));
      for (let d = from + 0.6; d < to - 0.3; d += 5) {
        const bottom = new THREE.Vector3(x, 0.13, -d);
        const upper = top(x, d);
        beam(bottom, upper, 0.22, 0.24, steel);
        if (side > 0) beam(top(-x, d), upper, 0.23, 0.28, steel);
        const next = d + 5;
        if (next < to - 0.3 && height(d) > 2.1) beam(bottom, top(x, next), 0.14, 0.14, steel);
      }
      for (let d = from; d < to; d += 0.8) {
        beam(top(x, d), top(x, Math.min(d + 0.8, to)), 0.24, 0.26, edge);
      }
    }
  }

  const sections = [
    { from: -8, to: lip, width: deckWidth, height: approachHeight },
    { from: landingStart, to: finish + 8, width: landingWidth, height: landingHeight },
  ];
  group.userData.colliders = sections.map((section) => {
    const { from, to, width, height } = section;
    support(section);
    const deck = ridingSurface(from, to, width, height, wood);
    deck.castShadow = true;
    group.add(deck);
    return deck;
  });
  group.add(...extensions);
  group.add(landingShell(new THREE.MeshStandardMaterial({ color: 0x3b454a, roughness: 0.82, side: THREE.DoubleSide })));
  group.add(ridingSurface(finish + 2.9, finish + 3.1, landingWidth - 0.3, landingHeight, edge, 0, 0.012));
  block(0, 0.014, -124, 103, 0.029, 316, concrete);
  for (const side of [-1, 1]) {
    block(side * 24.8, 0.037, -125, 0.16, 0.035, 295, freshPaint);
    block(side * 44.4, 0.038, -131, 0.21, 0.035, 269, freshPaint);
  }
  arenaTrees(group);

  // Coping, erhöhte Startbrüstung und dunkle Einfassungen am Gap.
  for (const [d, width, y, material] of [
    [lip, deckWidth, lipHeight, coping],
    [quarterLip, landingWidth, quarterHeight(quarterLip), coping],
    [-7.9, deckWidth, towerHeight + 1, steel],
  ]) {
    beam(new THREE.Vector3(-width / 2, y, -d), new THREE.Vector3(width / 2, y, -d), 0.08, 0.09, material);
  }
  for (const side of [-1, 1]) {
    const x = side * deckWidth / 2;
    const guardHeight = towerHeight + 1;
    for (const d of [-8, -4, 0, 4, 8]) {
      beam(new THREE.Vector3(x, towerHeight, -d), new THREE.Vector3(x, guardHeight, -d), 0.11, 0.11, steel);
    }
    beam(new THREE.Vector3(x, guardHeight, 8), new THREE.Vector3(x, guardHeight, -8), 0.14, 0.14, steel);
    // Publikumsstufen öffnen den Blick auf Absprung und Landung.
    for (const d of [96, 154, 196]) {
      for (let tier = 0; tier < 8; tier++) {
        const aisle = side * (30.4 + tier * 1.24);
        const standHeight = 0.42 + tier * 0.49;
        for (const offset of [-6.3, 6.3]) {
          block(aisle, standHeight * 0.5, -d + offset, 1.2, standHeight, 11, stands);
          block(aisle, standHeight + 0.13, -d + offset, 0.55, 0.26, 10.7, tier === 0 || tier === 7 ? edge : steel);
        }
        block(aisle, standHeight * 0.5 - 0.09, -d, 1.24, standHeight - 0.18, 1.55, concrete);
      }
      for (const offset of [-12, 12]) {
        const far = side * 40.2;
        beam(new THREE.Vector3(far, 4.6, -d + offset), new THREE.Vector3(far, 7.5, -d + offset), 0.17, 0.17, steel);
        beam(new THREE.Vector3(far, 7.5, -d + offset), new THREE.Vector3(side * 31.7, 7.02, -d + offset), 0.22, 0.23, steel);
      }
      block(side * 36.15, 7.33, -d, 9.1, 0.19, 25.3, freshPaint);
    }
    for (const d of [57, 167, 224]) {
      const pole = side * 47;
      beam(new THREE.Vector3(pole, 0, -d), new THREE.Vector3(pole, 19, -d), 0.43, 0.43, steel);
      block(pole, 18.8, -d, 4.2, 0.81, 0.62, steel);
      for (let lamp = -1; lamp <= 1; lamp++) block(pole + lamp * 1.24, 18.79, -d + 0.32, 1.0, 0.57, 0.12, freshPaint);
    }
  }

  // Service-Stufen am Roll-in und Arena-Anzeige oberhalb der Quarterpipe.
  const stairX = deckWidth / 2 + 1.35;
  for (let d = 8; d < 70; d += 0.59) {
    const y = approachHeight(d);
    block(stairX, y - 0.09, -d, 2.35, 0.18, 0.63, steel);
    if (Math.round((d - 8) / 0.59) % 4 === 0) {
      beam(new THREE.Vector3(stairX + 1.14, y - 0.02, -d), new THREE.Vector3(stairX + 1.14, y + 1.04, -d), 0.08, 0.08, coping);
    }
  }
  for (let d = 8; d < 70; d += 1.2) {
    const x = stairX + 1.14;
    beam(new THREE.Vector3(x, approachHeight(d) + 1.04, -d),
      new THREE.Vector3(x, approachHeight(d + 1.2) + 1.04, -d - 1.2), 0.09, 0.09, coping);
  }
  const sign = venueSign();
  const signD = quarterLip + 15;
  sign.position.set(0, 16.0, -signD);
  group.add(sign);
  for (const x of [-10.8, 10.8]) {
    beam(new THREE.Vector3(x, 0, -signD - 0.8), new THREE.Vector3(x, 18.75, -signD - 0.8), 0.48, 0.58, steel);
  }
  block(0, 16, -signD - 0.36, 22.2, 5.7, 0.64, steel);

  for (const [material, geometries] of boxes) {
    const mesh = new THREE.Mesh(ctx.mergeGeometries(geometries), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

export const megaRamp = {
  id: 'mega-ramp',
  noStretch: true,
  num: '02',
  name: 'Mega Ramp',
  mood: 'mega',
  style: 'Big Air',
  level: 'Expert',
  alt: towerHeight,
  desc: 'A full-width launch over a 36 m gap. The 60 m landing leads into a full-width quarterpipe.',
  width: deckWidth + 4,
  slope: 0,
  dragK: 0.56,
  sides: 'open',
  bareFinish: true,
  finish,
  end: finish + 26,
  features: [
    kicker('mega-gap', '01', 'Mega Gap', 'XS', lip, 0, {
      length: lip - rollInEnd, height: lipHeight, width: deckWidth,
      landing: landingEnd - lip, gap: landingStart - lip,
      speed: 13, keepTerrain: true, customMesh: true,
    }),
    kicker('mega-quarter', '02', 'Quarterpipe', 'XS', quarterLip, 0, {
      length: quarterLip - quarterStart, height: quarterHeight(quarterLip),
      width: landingWidth, landing: 8, keepTerrain: true, customMesh: true,
    }),
  ],
  terrain: () => ({
    slope: () => 0,
    startSlope: 0,
    height: arenaHeight,
    deckHeight,
    maxSurfaceHeight: towerHeight,
    popScale,
    segX: 56,
    lod: false,
    groundMaterial: (bumpMap) => new THREE.MeshStandardMaterial({ color: 0x7b8a61, bumpMap, bumpScale: 0.04, roughness: 1 }),
    decor: buildRamp,
  }),
};
