// ==========================================================================
// finish.js – Zielbereich jedes Parks
//
// Grosser Zielbogen über die ganze Piste (Gitterstützen, Banner "FINISH"),
// Ziellinie im Schnee (Schachbrett + Farbstreifen der Stimmung), Netze mit
// Pfosten und Fahnen links und rechts, Anzeigetafel mit dem Park-Namen.
// Fährt man durch den Bogen, kommt die Zusammenfassung (game.js).
// Alles nach Material zusammengeführt (wenige Draw-Calls).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOODS } from './lines.js';

/** Schrift-Banner als Textur */
function bannerTexture(text, sub, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  // feine Streifen am Rand
  g.fillStyle = 'rgba(255,255,255,.18)';
  g.fillRect(0, 8, c.width, 4);
  g.fillRect(0, c.height - 12, c.width, 4);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 700 88px Anton, Impact, "Arial Narrow", sans-serif';
  g.fillText(text, c.width / 2, c.height / 2 + 4);
  if (sub) {
    g.font = '600 22px "IBM Plex Mono", monospace';
    g.globalAlpha = 0.85;
    g.textAlign = 'left';
    g.fillText(sub, 36, c.height / 2);
    g.textAlign = 'right';
    g.fillText(sub, c.width - 36, c.height / 2);
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d');
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#15171c' : '#f6f7f9';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/**
 * @param {{ LINE, heightAt, centerX, halfAt }} ctx
 */
export function buildFinishArena({ LINE, heightAt, centerX, halfAt }) {
  const group = new THREE.Group();
  group.name = 'finish';
  const mood = MOODS[LINE.mood] || MOODS.day;
  const lit = !!mood.lamps;
  const accent = new THREE.Color(mood.ui ? mood.ui.a : 0xff4f1f);
  const accentHex = `#${accent.getHexString()}`;

  const M = {
    truss: new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.45, metalness: 0.6 }),
    accent: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.6 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6 }),
    pole: new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.35, metalness: 0.5 }),
    net: new THREE.MeshStandardMaterial({ color: accent, roughness: 0.8, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
    dye: new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  const parts = {};
  for (const k of Object.keys(M)) parts[k] = [];
  const box = (mat, w, h, d, x, y, z, ry = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    parts[mat].push(g);
  };
  const cyl = (mat, r, h, x, y, z) => {
    const g = new THREE.CylinderGeometry(r, r, h, 8);
    g.translate(x, y + h / 2, z);
    parts[mat].push(g);
  };

  const dF = LINE.finish;
  const cx = centerX(dF);
  const zF = -dF;
  const half = halfAt(dF);
  const span = half * 2 + 6;          // Bogen etwas breiter als die Piste
  const H = 9;                        // lichte Höhe
  const gy = heightAt(cx, dF);

  // --- Zielbogen: zwei Gitterstützen + Querträger mit Banner -----------------
  for (const sx of [-1, 1]) {
    const x = cx + sx * span / 2;
    const y0 = heightAt(x, dF);
    // vier Eckrohre, Sprossen und Diagonalen
    for (const [ox, oz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) box('truss', 0.12, H + 2 + (gy - y0), 0.12, x + ox, (y0 + gy + H + 2) / 2, zF + oz);
    for (let y = y0 + 0.6; y < gy + H + 1.6; y += 1.1) {
      box('truss', 1.2, 0.07, 0.07, x, y, zF - 0.55);
      box('truss', 1.2, 0.07, 0.07, x, y, zF + 0.55);
      box('truss', 0.07, 0.07, 1.2, x - 0.55, y, zF);
      box('truss', 0.07, 0.07, 1.2, x + 0.55, y, zF);
    }
    // Sockel (Betonblock mit Schnee) und Stütze in Parkfarbe unten
    box('white', 2.2, 0.8, 2.2, x, y0 + 0.2, zF);
    box('accent', 1.3, 2.4, 1.3, x, y0 + 1.6, zF);
  }
  // Querträger (Fachwerk) oben
  const yT = gy + H;
  for (const oy of [0, 2]) for (const oz of [-0.6, 0.6]) box('truss', span, 0.12, 0.12, cx, yT + oy, zF + oz);
  for (let x = -span / 2; x <= span / 2; x += 1.6) {
    box('truss', 0.08, 2, 0.08, cx + x, yT + 1, zF - 0.6);
    box('truss', 0.08, 2, 0.08, cx + x, yT + 1, zF + 0.6);
  }
  // Banner vorne und hinten
  const bannerW = Math.min(span - 3, 34);
  const tex = bannerTexture('FINISH', LINE.name ? LINE.name.toUpperCase() : '', accentHex, '#ffffff');
  const bannerMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: lit ? 0.55 : 0.12 });
  for (const sz of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(bannerW, bannerW / 8), bannerMat);
    b.position.set(cx, yT + 1, zF + sz * 0.72);
    b.rotation.y = sz > 0 ? 0 : Math.PI;
    group.add(b);
  }

  // --- Ziellinie: Schachbrett quer über die Piste, Farbstreifen davor/danach --
  const strip = (mat, d0, depth, w, lift) => {
    const segs = Math.max(8, Math.round(w / 1.5));
    const geo = new THREE.PlaneGeometry(w, depth, segs, 1);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = cx + p.getX(i);
      const d = d0 - p.getZ(i);
      p.setXYZ(i, x, heightAt(x, d) + lift, -d);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const checker = checkerTexture();
  checker.repeat.set(Math.round(span / 2), 1);
  const lineMat = new THREE.MeshBasicMaterial({ map: checker, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
  const lineMesh = new THREE.Mesh(strip(null, dF, 1.6, half * 2, 0.04), lineMat);
  group.add(lineMesh);
  parts.dye.push(strip(null, dF - 2.2, 0.6, half * 2, 0.04), strip(null, dF + 2.2, 0.6, half * 2, 0.04));
  // breite Bögen im Auslauf (gesprüht)
  for (const off of [14, 22]) parts.dye.push(strip(null, dF + off, 0.5, half * 1.6, 0.04));

  // --- Netze mit Pfosten und Fahnen links und rechts --------------------------
  const r = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let d = dF - 60; d <= dF + 46; d += 3) pts.push(d);
    for (let i = 0; i < pts.length; i++) {
      const d = pts[i];
      const x = centerX(d) + sx * (halfAt(d) + 0.6);
      const y = heightAt(x, d);
      cyl('pole', 0.05, 1.5, x, y - 0.1, -d);
      if (i > 0) {
        // Netzfeld zwischen zwei Pfosten, folgt dem Gelände
        const d0 = pts[i - 1];
        const x0 = centerX(d0) + sx * (halfAt(d0) + 0.6);
        const y0 = heightAt(x0, d0);
        const geo = new THREE.BufferGeometry();
        const v = new Float32Array([x0, y0 + 0.25, -d0, x, y + 0.25, -d, x, y + 1.3, -d, x0, y0 + 1.3, -d0]);
        geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
        geo.setIndex([0, 1, 2, 0, 2, 3]);
        geo.computeVertexNormals();
        parts.net.push(geo);
      }
      // Fahnen (Beachflags) alle ~15 m, abwechselnd Parkfarbe / Weiss
      if (i % 5 === 2) {
        const fx = x + sx * 1.2;
        const fy = heightAt(fx, d);
        cyl('pole', 0.035, 4.4, fx, fy - 0.1, -d);
        const sh = new THREE.Shape();
        sh.moveTo(0, 0);
        sh.quadraticCurveTo(0.9, 0.3, 0.85, 2.6);
        sh.quadraticCurveTo(0.4, 3.2, 0, 3.4);
        const fg = new THREE.ShapeGeometry(sh, 6);
        fg.rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2);
        fg.translate(fx, fy + 0.9, -d);
        parts[(i / 5) % 2 < 1 ? 'accent' : 'white'].push(fg);
      }
    }
  }

  // --- Anzeigetafel neben dem Auslauf ----------------------------------------
  {
    const side = (LINE.lift >= 0 ? -1 : 1);       // gegenüber vom Lift
    const d = dF + 18;
    const x = centerX(d) + side * (halfAt(d) + 7);
    const y = heightAt(x, d);
    const yaw = side > 0 ? -Math.PI / 2 + 0.35 : Math.PI / 2 - 0.35;
    for (const o of [-2.4, 2.4]) {
      const lx = x + Math.cos(yaw) * o;
      const lz = -d - Math.sin(yaw) * o;
      box('truss', 0.25, 4.2, 0.25, lx, y + 2.1, lz);
    }
    box('truss', 7.2, 3.9, 0.5, x, y + 5.9, -d, yaw);
    const sTex = bannerTexture(LINE.name ? LINE.name.toUpperCase() : 'STEEZERS', 'RUN COMPLETE', '#0f131b', '#ffffff');
    const sMat = new THREE.MeshStandardMaterial({ map: sTex, emissive: 0xffffff, emissiveMap: sTex, emissiveIntensity: lit ? 0.9 : 0.45, roughness: 0.5 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 0.85 * 3.6 * 0.55), sMat);
    screen.position.set(x - Math.sin(yaw) * -0.27, y + 5.9, -d + Math.cos(yaw) * -0.27 * -1);
    screen.position.set(x + Math.sin(yaw) * 0.27, y + 5.9, -d + Math.cos(yaw) * 0.27);
    screen.rotation.y = yaw;
    group.add(screen);
    box('accent', 7.4, 0.3, 0.6, x, y + 7.95, -d, yaw);
  }

  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
    for (const g of geos) { g.deleteAttribute('uv'); if (!g.attributes.normal) g.computeVertexNormals(); }
    const mesh = new THREE.Mesh(mergeGeometries(geos), M[k]);
    mesh.castShadow = k === 'truss' || k === 'accent' || k === 'white';
    mesh.receiveShadow = k !== 'dye' && k !== 'net';
    group.add(mesh);
  }
  return group;
}

/**
 * Park-Ausstattung: Schild mit Nummer neben jedem Feature (Farbe nach
 * Schwierigkeit: grün / blau / schwarz) und Fahnen an den Kicker-Lippen.
 * @param {{ LINE, heightAt, centerX }} ctx
 */
export function buildParkDecor({ LINE, heightAt, centerX }) {
  const group = new THREE.Group();
  group.name = 'park-decor';
  const mood = MOODS[LINE.mood] || MOODS.day;
  const accent = new THREE.Color(mood.ui ? mood.ui.a : 0xff4f1f);
  const lit = !!mood.lamps;
  const level = (f) => {
    if (f.type === 'kicker') return f.height < 1.5 ? 0 : f.height < 3 ? 1 : 2;
    const h = f.launch ? f.launch.h + f.height : f.height;
    return f.profile || f.parts || f.bend || h > 1.2 ? 1 : 0;
  };
  const LEVEL_COL = ['#2e9d57', '#2f6fd1', '#15171c'];
  // Schild-Textur je Feature (Nummer + Farbe), gemeinsamer Atlas
  const N = LINE.features.length;
  const cols = 8;
  const rows = Math.ceil(N / cols);
  const cw = 128;
  const ch = 96;
  const c = document.createElement('canvas');
  c.width = cols * cw;
  c.height = rows * ch;
  const g = c.getContext('2d');
  LINE.features.forEach((f, i) => {
    const x0 = (i % cols) * cw;
    const y0 = Math.floor(i / cols) * ch;
    g.fillStyle = '#f4f5f7';
    g.fillRect(x0, y0, cw, ch);
    g.fillStyle = LEVEL_COL[level(f)];
    g.fillRect(x0, y0, cw, 26);
    g.fillStyle = '#15171c';
    g.font = 'italic 700 58px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(parseInt(f.num, 10) || f.num), x0 + cw / 2, y0 + 62);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const signMat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: lit ? 0.35 : 0.04 });
  const signGeos = [];
  const posts = [];
  const flags = [];
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.quadraticCurveTo(0.55, 0.2, 0.5, 1.5);
  flagShape.quadraticCurveTo(0.25, 1.9, 0, 2.0);
  LINE.features.forEach((f, i) => {
    const d0 = f.type === 'kicker' ? f.lip - f.length - 3 : f.start - (f.launch ? f.launch.len + f.launch.gap : 0) - 3;
    const halfW = f.type === 'kicker' ? f.width / 2 + 1.2 : (f.width || 0.6) / 2 + 1.6;
    const side = (f.x || 0) >= 0 ? 1 : -1;            // Schild an der Aussenseite der Line
    const x = centerX(d0) + (f.x || 0) + side * halfW;
    const y = heightAt(x, d0);
    // Pfosten + Schild (quer zur Fahrtrichtung, zum Fahrer gedreht)
    const post = new THREE.CylinderGeometry(0.04, 0.05, 1.9, 6);
    post.translate(x, y + 0.95, -d0);
    posts.push(post);
    const sg = new THREE.PlaneGeometry(0.95, 0.71);
    const uv = sg.attributes.uv;
    const u0 = (i % cols) / cols;
    const v0 = 1 - (Math.floor(i / cols) + 1) / rows;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / cols, v0 + uv.getY(k) / rows);
    sg.rotateY(side * 0.35);
    sg.translate(x, y + 1.85, -d0 + 0.03);
    signGeos.push(sg);
    // Fahnen links und rechts an der Kicker-Lippe
    if (f.type === 'kicker') {
      for (const s of [-1, 1]) {
        const fx = centerX(f.lip) + f.x + s * (f.width / 2 + kickerApronOf(f) + 0.6);
        const fy = heightAt(fx, f.lip);
        const pole = new THREE.CylinderGeometry(0.03, 0.03, 3.2, 6);
        pole.translate(fx, fy + 1.6, -f.lip);
        posts.push(pole);
        const fg = new THREE.ShapeGeometry(flagShape, 6);
        fg.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2);
        fg.translate(fx, fy + 1.15, -f.lip);
        flags.push(fg);
      }
    }
  });
  const nonIdx = (list) => list.map((gg) => (gg.index ? gg.toNonIndexed() : gg));
  if (signGeos.length) group.add(new THREE.Mesh(mergeGeometries(signGeos), signMat));
  if (posts.length) {
    const m = new THREE.Mesh(mergeGeometries(nonIdx(posts).map((gg) => { gg.deleteAttribute('uv'); return gg; })), new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.5, metalness: 0.5 }));
    m.castShadow = true;
    group.add(m);
  }
  if (flags.length) {
    const m = new THREE.Mesh(mergeGeometries(nonIdx(flags).map((gg) => { gg.deleteAttribute('uv'); return gg; })), new THREE.MeshStandardMaterial({ color: accent, roughness: 0.7, side: THREE.DoubleSide }));
    m.castShadow = true;
    group.add(m);
  }
  return group;
}

// gleiche Formel wie kickerApron in park.js (Tisch breiter als der Kicker)
const kickerApronOf = (f) => Math.max(1.5, f.width * 0.45);
