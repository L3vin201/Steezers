// Mega Ramp: Holzbelag auf einer Stahlkonstruktion, mit freiem Gap und Quarterpipe.
import * as THREE from 'three';
import { kicker } from './parts.js';
import { buildCityBlocks } from './skatepark.js';

const lip = 62;
const landingStart = 75.5;
const landingEnd = 103;
const quarterStart = 111;
const radius = 9.4;
const quarterLip = quarterStart + 8.85;
const deckExit = quarterLip + 3;
const finish = 146;
const deckBase = 0.56;
const deckWidth = 12;
const landingWidth = 17;

function heightBetween(d, from, to, y0, y1, slope0, slope1) {
  const length = to - from;
  const t = (d - from) / length;
  const rise = y1 - y0;
  return y0 + rise * t * t * (3 - 2 * t)
    + length * t * (1 - t) * ((1 - t) * slope0 - t * slope1);
}

function approachHeight(d) {
  if (d <= 5) return 24;
  if (d < 26) return heightBetween(d, 5, 26, 24, 9.2, 0, -0.67);
  if (d < 46) return heightBetween(d, 26, 46, 9.2, deckBase, -0.67, 0);
  if (d < 49) return deckBase;
  return heightBetween(d, 49, lip, deckBase, 4.55, 0, 0.46);
}

function quarterHeight(d) {
  const u = Math.min(Math.max(0, d - quarterStart), quarterLip - quarterStart);
  return deckBase + radius - Math.sqrt(radius * radius - u * u);
}

function landingHeight(d) {
  if (d < landingEnd) return heightBetween(d, landingStart, landingEnd, 5.25, deckBase, -0.32, 0);
  if (d <= deckExit) return quarterHeight(d);
  if (d >= finish) return deckBase;
  return heightBetween(d, deckExit, finish, quarterHeight(quarterLip), deckBase, 0, 0);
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

function buildRamp(ctx) {
  const group = buildCityBlocks(ctx);
  const wood = new THREE.MeshStandardMaterial({ map: plywoodTexture(), roughness: 0.79 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x272b32, roughness: 0.68, metalness: 0.35 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xc84125, roughness: 0.66 });
  const coping = new THREE.MeshStandardMaterial({ color: 0xb4b5b5, roughness: 0.38, metalness: 0.65 });
  const extensions = [];
  const boxes = new Map([[steel, []], [edge, []], [coping, []]]);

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
  group.add(ridingSurface(finish + 2.9, finish + 3.1, landingWidth - 0.3, landingHeight, edge, 0, 0.012));

  // Coping, erhöhte Startbrüstung und dunkle Einfassungen am Gap.
  for (const [d, width, y, material] of [
    [lip, deckWidth, approachHeight(lip), coping],
    [quarterLip, landingWidth, quarterHeight(quarterLip), coping],
    [-7.9, deckWidth, 25, steel],
  ]) {
    beam(new THREE.Vector3(-width / 2, y, -d), new THREE.Vector3(width / 2, y, -d), 0.08, 0.09, material);
  }
  for (const side of [-1, 1]) {
    const x = side * deckWidth / 2;
    for (const d of [-8, -4, 0, 4]) {
      beam(new THREE.Vector3(x, 24, -d), new THREE.Vector3(x, 25, -d), 0.11, 0.11, steel);
    }
    beam(new THREE.Vector3(x, 25, 8), new THREE.Vector3(x, 25, -4), 0.14, 0.14, steel);
    // Publikumsstufen öffnen den Blick auf Absprung und Landung.
    for (let tier = 0; tier < 5; tier++) {
      const aisle = side * (13 + tier * 0.95);
      for (const d of [59, 83]) {
        const seat = new THREE.BoxGeometry(0.88, 0.45 + tier * 0.32, 19);
        seat.translate(aisle, (0.45 + tier * 0.32) * 0.5, -d);
        boxes.get(tier % 2 ? steel : edge).push(seat);
      }
    }
    for (const d of [43, 94]) {
      const pole = side * 19;
      beam(new THREE.Vector3(pole, 0, -d), new THREE.Vector3(pole, 12, -d), 0.25, 0.25, steel);
      const fixture = new THREE.BoxGeometry(3.2, 0.49, 0.33);
      fixture.translate(pole, 11.9, -d);
      boxes.get(coping).push(fixture);
    }
  }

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
  mood: 'goldenhour',
  style: 'Big Air',
  level: 'Expert',
  alt: 24,
  desc: 'A 24 m roll-in drops into a 13.5 m gap, a wide landing and a full-width quarterpipe.',
  width: 24,
  slope: 0,
  sides: 'open',
  bareFinish: true,
  finish,
  end: 171,
  features: [
    kicker('mega-gap', '01', 'Mega Gap', 'XS', lip, 0, {
      length: lip - 49, height: approachHeight(lip), width: deckWidth,
      landing: landingEnd - lip, gap: landingStart - lip, keepTerrain: true, customMesh: true,
    }),
    kicker('mega-quarter', '02', 'Quarterpipe', 'XS', quarterLip, 0, {
      length: quarterLip - quarterStart, height: quarterHeight(quarterLip),
      width: landingWidth, landing: 8, keepTerrain: true, customMesh: true,
    }),
  ],
  terrain: () => ({
    slope: () => 0,
    startSlope: 0,
    height: () => 0,
    segX: 72,
    decor: buildRamp,
  }),
};
