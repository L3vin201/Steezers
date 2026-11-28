// ==========================================================================
// Sunset Hills (Plan des Besitzers, Nov 2026) – erste Release-Map, Big Air
//
// Drei grosse Schneehügel hintereinander, auf jedem nur ein Absprung (kein
// Kicker mit Tisch): man fährt den Hügel hoch, springt oben an der Kante ab
// und landet hinten den Hügel hinunter. Die ersten zwei gleich gross, der
// letzte riesig (Finale). Links und rechts Contest-Banden, Sonnenuntergang.
//
// Gelände: normales Pistenband mit Gefälle je Abschnitt (slopeAt). Die
// Absprünge sind kicker(… { rampOnly, noHill }): sie stehen ohne eigenen
// Hügel auf dem Schnee; Anlauf (leicht bergauf = Hügel-Flanke) und Landung
// (steil hinunter = Rückseite des Hügels) macht park.js aus den Kicker-Werten.
// ==========================================================================
import * as THREE from 'three';
import { kicker } from './parts.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Absprünge (Lippe bei d)
const LIPS = [170, 365, 590];
// gross (1 + 2) und riesig (3)
const BIG = { height: 4.5, length: 12, width: 16, landing: 75, speed: 20, rampOnly: true, noHill: true, approachSlope: -0.08 };
const HUGE = { height: 7, length: 17, width: 20, landing: 120, speed: 24, landSlope: 0.6, knuckle: 7, curve: 1.45, rampOnly: true, noHill: true, approachSlope: -0.04 };

// Grundgefälle zwischen den Hügeln: steiler Anlauf, flacher Auslauf im Tal
const SECTIONS = [[0, 0.06], [18, 0.42], [245, 0.12], [265, 0.42], [440, 0.12], [460, 0.42], [720, 0.2], [780, 0.08]];
function slopeAt(d) {
  let s = SECTIONS[0][1];
  for (let i = 1; i < SECTIONS.length; i++) s += (SECTIONS[i][1] - SECTIONS[i - 1][1]) * smooth(SECTIONS[i][0] - 6, SECTIONS[i][0] + 6, d);
  return s;
}

// ---- Contest-Banden links und rechts --------------------------------------
const HALF = 22;
function bannerTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#16181d'; g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#ff7a3c'; g.fillRect(0, 54, 512, 10);
  g.fillStyle = '#f7f8fa';
  g.font = 'italic 900 40px Inter, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('STEEZERS', 24, 28);
  g.fillStyle = '#ff7a3c';
  g.fillText('BIG AIR', 300, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildDecor(ctx) {
  const { heightAt, centerX, LINE } = ctx;
  const group = new THREE.Group();
  const SEG = 3;        // m je Bande
  const H = 1.0;        // Höhe
  const from = 8, to = LINE.finish + 20;
  const n = Math.ceil((to - from) / SEG);
  const pos = [], uv = [], idx = [];
  const back = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const d0 = from + i * SEG, d1 = d0 + SEG - 0.15;
      const x0 = centerX(d0) + side * HALF, x1 = centerX(d1) + side * HALF;
      const y0 = heightAt(x0, d0), y1 = heightAt(x1, d1);
      const b = pos.length / 3;
      // Vorderseite (zur Piste)
      pos.push(x0, y0, -d0, x1, y1, -d1, x1, y1 + H, -d1, x0, y0 + H, -d0);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      if (side < 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      back.push([x0, y0, d0, x1, y1, d1, side]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.6, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  // Pfosten zwischen den Banden
  const postGeo = new THREE.BoxGeometry(0.08, H + 0.15, 0.08);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5 }), back.length);
  const m = new THREE.Matrix4();
  back.forEach(([x0, y0, d0], i) => { m.makeTranslation(x0, y0 + (H + 0.15) / 2, -d0); posts.setMatrixAt(i, m); });
  posts.castShadow = true;
  group.add(posts);
  return group;
}

export const sunsethills = {
  id: 'sunsethills',
  noStretch: true,
  num: '01',
  name: 'Sunset Hills',
  mood: 'sunset',
  style: 'Big air',
  level: 'Medium',
  alt: 2100,
  desc: 'Three massive snow hills at sunset, each with just a takeoff on top. Two big ones to warm up, then the biggest jump in Steezers.',
  width: HALF * 2,
  slope: 0.42,
  slopeAt,
  decor: buildDecor,
  curve: [],
  sides: 'open',
  treeDensity: 0.3,
  lift: -1,
  finish: 760,
  end: 810,
  features: [
    kicker('h1', '01', 'Hill 1', 'L', LIPS[0], 0, BIG),
    kicker('h2', '02', 'Hill 2', 'L', LIPS[1], 0, BIG),
    kicker('h3', '03', 'The Big One', 'L', LIPS[2], 0, HUGE),
  ],
};
