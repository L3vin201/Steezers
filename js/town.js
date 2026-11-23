// ==========================================================================
// town.js – Old Town: Street-Kurs durch eine steile Altstadt (Plan des Besitzers)
//
// Häuser stehen dicht an beiden Seiten der Strecke (Fassaden mit erleuchteten
// Fenstern, verschneite Satteldächer), über der Strasse hängen Lichterketten,
// am Rand Strassenlampen. Dazu die gebauten Teile des Kurses:
//   Start-Turm: Holzgeländer am Start und im steilen Anlauf
//   Wallride:   Holzwand an der Aussenseite der Kurve (Feature 'wall')
//   Holzbrücke: Steg auf Stützen über die Strasse (LINE.town.bridge = [von, bis])
//   Videowand:  grosser Bildschirm am Ziel
// Der Fahrer bleibt in der Strasse (collide: Häuser/Geländer sind Wände).
//   LINE.town = { from, bridge }
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingGeo, gableGeo, rng } from './city.js';

/**
 * Altstadt-Fassade (Kachel 12 × 12 m = 4 Stockwerke × 5 Fenster): kleine
 * Fenster mit Holzläden, Sims, unten ein Steinsockel. Nachts sind die meisten
 * Fenster warm erleuchtet (emissive).
 */
function townFacade(base, seed, wood) {
  const W = 320, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const g = c.getContext('2d'), ge = e.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  if (wood) { g.fillStyle = 'rgba(0,0,0,.14)'; for (let x = 0; x < W; x += 7) g.fillRect(x, 0, 2, H); }
  // feine Putz-Struktur
  const r = rng(seed);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.04})`; g.fillRect(r() * W, r() * H, 2, 2); }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const shutter = ['#3f5a3a', '#5b3326', '#2f4559', '#6b5332'][Math.floor(r() * 4)];
  for (let y = 0; y < 4; y++) {
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, y * 64 + 58, W, 3);             // Gurtgesims
    for (let x = 0; x < 5; x++) {
      const px = x * 64 + 22, py = y * 64 + 14, w = 20, h = 30;
      const lit = r() < 0.7;
      g.fillStyle = '#d8d2c6'; g.fillRect(px - 3, py - 3, w + 6, h + 6);          // Fensterrahmen
      g.fillStyle = lit ? '#4a3620' : '#1a2230'; g.fillRect(px, py, w, h);
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(px + w / 2 - 1, py, 2, h); g.fillRect(px, py + h / 2 - 1, w, 2);
      if (r() < 0.75) { g.fillStyle = shutter; g.fillRect(px - 11, py - 2, 8, h + 4); g.fillRect(px + w + 3, py - 2, 8, h + 4); }
      if (lit) {
        ge.fillStyle = `rgb(${230 + r() * 25 | 0},${150 + r() * 50 | 0},${70 + r() * 40 | 0})`;
        ge.fillRect(px + 1, py + 1, w - 2, h - 2);
        ge.fillStyle = '#000'; ge.fillRect(px + w / 2 - 1, py, 2, h); ge.fillRect(px, py + h / 2 - 1, w, 2);
      }
    }
  }
  const t = new THREE.CanvasTexture(c), te = new THREE.CanvasTexture(e);
  for (const x of [t, te]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; }
  return [t, te];
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildTown({ heightAt, baseHeight, centerX, halfAt, LINE }) {
  const T = LINE.town;
  const group = new THREE.Group();
  group.name = 'town';
  const r = rng(7311);
  const from = T.from ?? -40;
  const to = LINE.end + 60;
  const [b0, b1] = T.bridge || [1e9, -1e9];
  const onBridge = (d, pad = 0) => d > b0 - pad && d < b1 + pad;

  const parts = {};
  const add = (k, g) => { (parts[k] || (parts[k] = [])).push(g.index ? g.toNonIndexed() : g); };
  /** Box in Strecken-Koordinaten: Mitte (u quer zur Mitte, d), gedreht mit der Strecke */
  const yawAt = (d) => Math.atan((centerX(d + 1) - centerX(d - 1)) / 2);
  const place = (k, g, u, y, d, yaw = yawAt(d)) => {
    g.rotateY(-yaw);
    g.translate(centerX(d) + u, y, -d);
    add(k, g);
  };

  // --- Materialien ---------------------------------------------------------
  // Altstadt-Farben: Kalk, Ocker, Rosé, Salbei, Holz
  const FACADES = [['#efe6d6'], ['#e6cfa6'], ['#d9b9a4'], ['#c8cdb8'], ['#dcd3c2'], ['#a5774f', true], ['#e9dfcc'], ['#cfb08a']];
  const M = {
    wood: new THREE.MeshStandardMaterial({ color: 0x7a5233, roughness: 0.85 }),
    woodLight: new THREE.MeshStandardMaterial({ color: 0xa8774c, roughness: 0.8 }),
    tile: new THREE.MeshStandardMaterial({ color: 0x5b3a2e, roughness: 0.85, side: THREE.DoubleSide }),
    snow: new THREE.MeshStandardMaterial({ color: 0xf6f3ee, roughness: 0.85, side: THREE.DoubleSide }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8e8880, roughness: 0.95 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.6, metalness: 0.4 }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffc77a, emissiveIntensity: 3 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 2.6 }),
    wire: new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.8 }),
    shop: new THREE.MeshStandardMaterial({ color: 0x2a1e12, emissive: 0xffa24a, emissiveIntensity: 0.9 }),
    bulbB: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x7fd6ff, emissiveIntensity: 3 }),
  };
  FACADES.forEach(([col, wood], i) => {
    const [t, te] = townFacade(col, 300 + i, wood);
    M[`fac${i}`] = new THREE.MeshStandardMaterial({ map: t, emissiveMap: te, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.85 });
  });

  // --- Häuser links und rechts --------------------------------------------
  const fronts = [];   // für die Lichterketten: Höhe der Häuser je Seite
  for (const s of [-1, 1]) {
    let d = from + r() * 4;
    while (d < to) {
      const len = 8 + r() * 6;                       // Hausbreite entlang der Strasse
      const dm = d + len / 2;
      const bridge = onBridge(dm, 4);
      const half = halfAt(dm);
      if (dm > LINE.finish - 6 && dm < LINE.finish + 30) { d += len + 1; continue; }   // Zielbogen frei lassen
      const dep = 9 + r() * 4;
      const set = bridge ? 12 : 0.15 + r() * 0.35;   // eng an der Gasse; unter der Brücke weiter weg (Strasse dazwischen)
      const u = s * (half + set + dep / 2);
      // Fuss: tiefster Punkt vorne (etwas eingegraben), Höhe 2–5 Stockwerke
      let y0 = Infinity;
      for (const dd of [d, dm, d + len]) y0 = Math.min(y0, heightAt(centerX(dd) + s * (half + set + 0.3), dd));
      y0 -= 1.2;
      const floors = 3 + Math.floor(r() * 4);
      const h = 1.6 + floors * 3.1 + (bridge ? 7 : 0);
      const fi = Math.floor(r() * FACADES.length);
      place(`fac${fi}`, buildingGeo(dep, h, len), u, y0 + h / 2, dm);
      // Satteldach (First quer zur Strasse) mit Schnee
      const rh = 2.4 + r() * 2.2;
      const roof = gableGeo(len, dep, rh);
      roof.rotateY(Math.PI / 2);
      place('tile', roof, u, y0 + h, dm);
      const sn = gableGeo(len * 0.98, dep * 0.98, rh * 0.98);
      sn.rotateY(Math.PI / 2);
      place('snow', sn, u, y0 + h + 0.12, dm);
      fronts.push({ s, d: dm, top: y0 + h });
      // Steinsockel (Erdgeschoss) etwas vorstehend, mit leuchtendem Schaufenster
      const fu = s * (half + set + 0.06);
      const ys = heightAt(centerX(dm) + fu, dm);
      place('stone', new THREE.BoxGeometry(0.3, ys - y0 + 2.6, len - 0.4), fu + s * 0.1, (y0 + ys + 2.6) / 2, dm);
      if (!bridge && r() < 0.6) place('shop', new THREE.BoxGeometry(0.08, 1.5, Math.min(4, len - 3)), fu - s * 0.07, ys + 1.3, dm + (r() - 0.5) * 2);
      // Holzbalkone an der Front
      for (let f = 1; f < floors; f++) {
        if (r() > 0.35) continue;
        const by = y0 + 1.6 + f * 3.1 + 0.3;
        if (by < ys + 3) continue;
        const bl = 2.2 + r() * 2;
        const bd = dm + (r() - 0.5) * (len - bl - 1);
        place('wood', new THREE.BoxGeometry(1.0, 0.16, bl), fu - s * 0.45, by, bd);
        place('wood', new THREE.BoxGeometry(0.08, 0.9, bl), fu - s * 0.95, by + 0.5, bd);
      }
      // Kamin
      if (r() < 0.6) place('stone', new THREE.BoxGeometry(0.8, 2.6, 0.8), u + (r() - 0.5) * dep * 0.4, y0 + h + rh * 0.6, dm + (r() - 0.5) * len * 0.5);
      // Strassenlampe an der Hausecke
      if (!bridge && r() < 0.5) {
        const lu = s * (half + set - 0.2);
        const ly = heightAt(centerX(d + 0.5) + lu, d + 0.5);
        place('dark', new THREE.BoxGeometry(0.12, 4.2, 0.12), lu, ly + 2.1, d + 0.5);
        place('dark', new THREE.BoxGeometry(1.1, 0.1, 0.1), lu - s * 0.5, ly + 4.2, d + 0.5);
        place('lamp', new THREE.BoxGeometry(0.34, 0.24, 0.34), lu - s * 1.0, ly + 4.05, d + 0.5);
      }
      d += len + 0.3 + r() * 1.2;
    }
  }

  // --- Hintere Häuserreihen: die Stadt geht weiter (sieht man von oben/in Kurven)
  for (const s of [-1, 1]) {
    for (const row of [1, 2, 3]) {
      let d = from - 20 + r() * 10;
      while (d < to + 40) {
        const len = 10 + r() * 8;
        const dm = d + len / 2;
        const half = halfAt(dm);
        const dep = 10 + r() * 5;
        const off = half + 14 + (row - 1) * 18 + r() * 3;   // Querstrasse (~4 m) zwischen den Reihen
        const u = s * (off + dep / 2);
        let y0 = Infinity;
        for (const dd of [d, dm, d + len]) y0 = Math.min(y0, heightAt(centerX(dd) + u, dd));
        y0 -= 1.5;
        const h = 1.6 + (3 + Math.floor(r() * 4)) * 3.1;
        place(`fac${Math.floor(r() * FACADES.length)}`, buildingGeo(dep, h, len), u, y0 + h / 2, dm);
        const rh = 2.6 + r() * 2.4;
        const roof = gableGeo(len, dep, rh); roof.rotateY(Math.PI / 2);
        place('tile', roof, u, y0 + h, dm);
        const sn = gableGeo(len * 0.98, dep * 0.98, rh * 0.98); sn.rotateY(Math.PI / 2);
        place('snow', sn, u, y0 + h + 0.12, dm);
        if (r() < 0.5) place('stone', new THREE.BoxGeometry(0.8, 2.6, 0.8), u, y0 + h + rh * 0.6, dm + (r() - 0.5) * len * 0.5);
        d += len + 1 + r() * 3;
      }
    }
  }

  // --- Lichterketten quer über die Strasse ---------------------------------
  for (let d = 30; d < LINE.finish + 20; d += 18 + r() * 8) {
    if (onBridge(d, 8)) continue;
    const half = halfAt(d) + 0.8;
    const yl = heightAt(centerX(d) - half, d) + 6.5;
    const yr = heightAt(centerX(d) + half, d) + 6.5;
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = -half + 2 * half * t;
      const sag = 1.4 * 4 * t * (1 - t);
      const y = yl + (yr - yl) * t - sag;
      place(i % 3 === 1 ? 'bulbB' : 'bulb', new THREE.SphereGeometry(0.1, 6, 4), u, y - 0.12, d);
      if (i < n) {
        const t2 = (i + 1) / n;
        const y2 = yl + (yr - yl) * t2 - 1.4 * 4 * t2 * (1 - t2);
        const g = new THREE.BoxGeometry(2 * half / n + 0.02, 0.025, 0.025);
        g.rotateZ(Math.atan2(y2 - y, 2 * half / n));
        place('wire', g, u + half / n, (y + y2) / 2, d);
      }
    }
  }

  // --- Banden am Rand der Gasse (wie bei einem Contest) --------------------
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = '#0b0d12'; g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#38c8ff'; g.fillRect(0, 0, 512, 6);
    g.fillStyle = '#ffffff'; g.font = '900 60px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STEEZERS', 256, 54);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    M.band = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.6 });
    for (const s of [-1, 1]) {
      for (let d = 34; d < LINE.finish - 8; d += 3) {
        if (onBridge(d, 5)) continue;
        if (LINE.features.some((f) => f.type === 'wall' && f.side === s && d > f.start - 3 && d < f.start + f.length + 3)) continue;
        const u = s * (halfAt(d + 1.5) - 0.12);
        const y0 = heightAt(centerX(d) + u, d), y1 = heightAt(centerX(d + 3) + u, d + 3);
        const gb = new THREE.BoxGeometry(0.1, 1.0, 2.96);
        gb.rotateX(Math.atan2(y1 - y0, 3));
        place('band', gb, u, (y0 + y1) / 2 + 0.45, d + 1.5);
      }
    }
  }

  // --- Holzgeländer: Start-Turm und steiler Anlauf ------------------------
  const railing = (s, dA, dB, k = 'wood') => {
    for (let d = dA; d < dB; d += 2) {
      const u = s * (halfAt(d) - 0.15);
      const y0 = heightAt(centerX(d) + u, d);
      const y1 = heightAt(centerX(d + 2) + u, d + 2);
      place(k, new THREE.BoxGeometry(0.14, 1.1, 0.14), u, y0 + 0.55, d);
      const g = new THREE.BoxGeometry(0.1, 0.12, 2.05);
      g.rotateX(Math.atan2(y1 - y0, 2));
      place(k, g, u, (y0 + y1) / 2 + 1.05, d + 1);
      const g2 = g.clone(); g2.translate(0, -0.5, 0);
      place(k, g2, u, (y0 + y1) / 2 + 1.05, d + 1);
    }
  };
  for (const s of [-1, 1]) railing(s, from + 5, 34);
  // Start-Plattform: Holzboden-Kante und Starthäuschen
  {
    const d = -14;
    const y = heightAt(centerX(d), d);
    place('wood', new THREE.BoxGeometry(4.2, 3, 3.2), -(halfAt(d) - 2.6), y + 1.5, d - 4);
    const roof = gableGeo(4.2, 3.2, 1.4);
    place('tile', roof, -(halfAt(d) - 2.6), y + 3, d - 4);
  }

  // --- Wallride: Holzwand auf der hochgebogenen Piste ---------------------
  for (const f of LINE.features) {
    if (f.type !== 'wall') continue;
    const s = f.side;
    const pos = [];
    const steps = Math.ceil(f.length);
    const ks = [0.25, 0.5, 0.75, 1.0, 1.12];
    for (let i = 0; i < steps; i++) {
      const dA = f.start + i, dB = dA + 1;
      for (let j = 0; j < ks.length - 1; j++) {
        const P = (dd, k) => {
          const u = s * (halfAt(dd) - f.width + k * f.width);
          return [centerX(dd) + u, heightAt(centerX(dd) + u, dd) + 0.04, -dd];
        };
        const a = P(dA, ks[j]), b = P(dB, ks[j]), c = P(dB, ks[j + 1]), e = P(dA, ks[j + 1]);
        pos.push(...a, ...b, ...c, ...a, ...c, ...e);
      }
      // Bretterkante oben
      const u = s * (halfAt(dA + 0.5) - f.width + 1.12 * f.width);
      const y = heightAt(centerX(dA + 0.5) + u, dA + 0.5);
      if (y - baseHeight(dA + 0.5) > 0.3) place('wood', new THREE.BoxGeometry(0.2, 0.25, 1.02), u, y + 0.1, dA + 0.5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const mat = M.woodLight.clone();
    mat.side = THREE.DoubleSide;
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
  }

  // --- Holzbrücke: Stützen, Querbalken, Geländer --------------------------
  if (T.bridge) {
    for (let d = b0; d <= b1; d += 6) {
      for (const s of [-1, 1]) {
        const u = s * (halfAt(d) - 0.3);
        const yTop = heightAt(centerX(d) + u, d);
        const yBot = yTop - 8;
        place('wood', new THREE.BoxGeometry(0.45, yTop - yBot, 0.45), u, (yTop + yBot) / 2, d);
        const brace = new THREE.BoxGeometry(0.2, 0.2, 8.4);
        brace.rotateX(Math.atan2(5, 6));
        place('wood', brace, u, yTop - 3.2, d + 3);
      }
      const y = heightAt(centerX(d), d);
      place('wood', new THREE.BoxGeometry(halfAt(d) * 2, 0.5, 0.5), 0, y - 0.6, d);
    }
    // Brückenboden-Kante (sichtbar von der Seite)
    for (let d = b0 - 4; d < b1 + 4; d += 2) {
      for (const s of [-1, 1]) {
        const u = s * (halfAt(d) - 0.05);
        const y = heightAt(centerX(d) + u, d);
        place('woodLight', new THREE.BoxGeometry(0.25, 0.9, 2.05), u, y - 0.45, d + 1);
      }
    }
    for (const s of [-1, 1]) railing(s, b0 - 4, b1 + 4, 'wood');
  }

  // --- Videowand am Ziel ----------------------------------------------------
  {
    const d = LINE.finish - 14;
    const s = 1;
    const u = s * (halfAt(d) + 1.5);
    const y = heightAt(centerX(d) + u, d);
    const c = document.createElement('canvas'); c.width = 512; c.height = 288;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 512, 288);
    gr.addColorStop(0, '#0b0d12'); gr.addColorStop(1, '#16324a');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 288);
    g.fillStyle = '#38c8ff'; g.fillRect(0, 250, 512, 38);
    g.fillStyle = '#ffffff'; g.font = '900 96px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STEEZERS', 256, 128);
    g.fillStyle = '#0b0d12'; g.font = '700 26px Inter, sans-serif';
    g.fillText('OLD TOWN · STREET SESSION', 256, 270);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(9, 5.06), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.2 }));
    const yaw = yawAt(d);
    scr.position.set(centerX(d) + u, y + 6, -d);
    scr.rotation.y = -Math.PI / 2 * s - yaw;
    group.add(scr);
    place('dark', new THREE.BoxGeometry(0.6, 5.7, 9.6), u + s * 0.35, y + 6, d);
    place('dark', new THREE.BoxGeometry(0.3, 3.5, 0.3), u + s * 0.35, y + 1.75, d - 3);
    place('dark', new THREE.BoxGeometry(0.3, 3.5, 0.3), u + s * 0.35, y + 1.75, d + 3);
  }

  // --- Zusammenführen ---------------------------------------------------------
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), M[k]);
    mesh.castShadow = !['bulb', 'bulbB', 'lamp', 'shop'].includes(k);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  /** Fahrer bleibt in der Strasse: Häuser, Geländer und Brücke sind Wände */
  function collide(pos, vel) {
    const d = -pos.z;
    if (d < from || d > LINE.finish - 8) return 0;
    const u = pos.x - centerX(d);
    const s = Math.sign(u) || 1;
    const lim = halfAt(d) - 0.5;
    if (Math.abs(u) <= lim) return 0;
    pos.x = centerX(d) + s * lim;
    const vn = vel.x * s;
    if (vn > 0) { vel.x -= s * vn; vel.z *= 0.95; return vn; }
    return 0;
  }

  return { group, collide };
}
