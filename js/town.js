// ==========================================================================
// town.js – Old Town: Street-Kurs durch eine steile Altstadt (Plan des Besitzers)
//
// Häuser stehen dicht an beiden Seiten der Strecke (Fassaden mit erleuchteten
// Fenstern, verschneite Satteldächer), über der Strasse hängen Lichterketten,
// am Rand Strassenlampen. Dazu die gebauten Teile des Kurses:
//   Start-Turm: Holzgeländer am Start und im steilen Anlauf
//   Wallride:   Holzwand an der Aussenseite der Kurve (Feature 'wall')
//   Holzgerüst: Start-Turm und Stege über die Querstrassen (LINE.town.decks = [[von, bis, Tiefe], …])
//   Videowand:  grosser Bildschirm am Ziel
// Der Fahrer bleibt in der Strasse (collide: Häuser/Geländer sind Wände).
//   LINE.town = { from, decks }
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
  const DECKS = T.decks || [];
  const deckAt = (d, pad = 0) => DECKS.find(([a, b]) => d > a - pad && d < b + pad);
  const onBridge = (d, pad = 0) => !!deckAt(d, pad);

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

  // --- Rahmen der Strecke: auch in harten Querfahrten quer zur Fahrtrichtung --
  const HP = LINE.half;                                   // halbe Breite quer zur Strecke
  const slopeX = (d) => (centerX(d + 0.5) - centerX(d - 0.5));
  /** Punkt neben der Strecke: Abstand o quer zur Fahrtrichtung (+ = rechts) */
  const pt = (d, o) => {
    const m = slopeX(d), L = Math.sqrt(1 + m * m);
    return [centerX(d) + o / L, d - (m * o) / L];
  };
  /** Teil an Weltlage (X, D) mit Ausrichtung der Strecke bei dRef */
  const placeW = (k, g, X, y, D, dRef = D) => {
    g.rotateY(-Math.atan(slopeX(dRef)));
    g.translate(X, y, -D);
    add(k, g);
  };
  /** nächster Abstand eines Punkts zur Mittellinie (für Häuser in Ecken) */
  const distToTrack = (X, D) => {
    let best = Infinity;
    for (let d = D - 45; d <= D + 45; d += 1) best = Math.min(best, Math.hypot(X - centerX(d), D - d));
    return best;
  };
  /** einen Schritt (m) entlang der Strecke weiter */
  const stepArc = (d, len) => { const m = slopeX(d); return d + len / Math.sqrt(1 + m * m); };

  const house = (s, dm, o, len, dep, front, extra) => {
    const [X, D] = pt(dm, s * (o + dep / 2));
    // nicht in die Strecke (Ecken der Querfahrten): alle Ecken frei?
    const m = slopeX(dm), L = Math.sqrt(1 + m * m);
    const tx = m / L, td = 1 / L, nx = 1 / L, nd = -m / L;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      const cx = X + tx * a * len / 2 + nx * b * dep / 2, cd = D + td * a * len / 2 + nd * b * dep / 2;
      if (distToTrack(cx, cd) < HP + 0.25) return null;
    }
    let y0 = Infinity;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx = X + tx * a * len / 2 + nx * b * dep / 2, cd = D + td * a * len / 2 + nd * b * dep / 2;
      y0 = Math.min(y0, heightAt(cx, cd));
    }
    y0 -= 1.2;
    const floors = 3 + Math.floor(r() * 4);
    const h = 1.6 + floors * 3.1 + (extra || 0);
    placeW(`fac${Math.floor(r() * FACADES.length)}`, buildingGeo(dep, h, len), X, y0 + h / 2, D, dm);
    const rh = 2.4 + r() * 2.4;
    const roof = gableGeo(len, dep, rh); roof.rotateY(Math.PI / 2);
    placeW('tile', roof, X, y0 + h, D, dm);
    const sn = gableGeo(len * 0.98, dep * 0.98, rh * 0.98); sn.rotateY(Math.PI / 2);
    placeW('snow', sn, X, y0 + h + 0.12, D, dm);
    if (r() < 0.6) {
      const [kx, kd] = [X + tx * (r() - 0.5) * len * 0.5, D + td * (r() - 0.5) * len * 0.5];
      placeW('stone', new THREE.BoxGeometry(0.8, 2.6, 0.8), kx, y0 + h + rh * 0.6, kd, dm);
    }
    if (front) {
      // Steinsockel, Schaufenster, Balkone auf der Seite zur Gasse
      const [fx, fd] = pt(dm, s * (o + 0.06));
      const ys = heightAt(fx, fd);
      const [sx, sd] = pt(dm, s * (o + 0.16));
      placeW('stone', new THREE.BoxGeometry(0.3, ys - y0 + 2.6, len - 0.4), sx, (y0 + ys + 2.6) / 2, sd, dm);
      if (r() < 0.6) { const [wx, wd] = pt(dm, s * (o - 0.01)); placeW('shop', new THREE.BoxGeometry(0.08, 1.4, Math.min(4, len - 3)), wx, ys + 1.3, wd, dm); }
      for (let f = 1; f < floors; f++) {
        if (r() > 0.35) continue;
        const by = y0 + 1.6 + f * 3.1 + 0.3;
        if (by < ys + 3) continue;
        const bl = 2.2 + r() * 2;
        const [bx, bd] = pt(dm, s * (o - 0.45));
        placeW('wood', new THREE.BoxGeometry(1.0, 0.16, bl), bx, by, bd, dm);
        const [rx, rd] = pt(dm, s * (o - 0.95));
        placeW('wood', new THREE.BoxGeometry(0.08, 0.9, bl), rx, by + 0.5, rd, dm);
      }
      // Strassenlampe an der Hausecke
      if (r() < 0.5) {
        const [lx, ld] = pt(dm, s * (o - 0.2));
        const ly = heightAt(lx, ld);
        placeW('dark', new THREE.BoxGeometry(0.12, 4.2, 0.12), lx, ly + 2.1, ld, dm);
        const [hx, hd] = pt(dm, s * (o - 1.0));
        placeW('lamp', new THREE.BoxGeometry(0.34, 0.24, 0.34), hx, ly + 4.05, hd, dm);
      }
    }
    return true;
  };

  // --- Häuser: vordere Reihe dicht an der Gasse, dahinter drei weitere Reihen --
  for (const s of [-1, 1]) {
    for (const row of [0, 1, 2, 3]) {
      let d = from - (row ? 20 : 0) + r() * 4;
      while (d < to + (row ? 40 : 0)) {
        const len = row ? 10 + r() * 8 : 8 + r() * 6;
        const dm = stepArc(d, len / 2);
        const bridge = onBridge(dm, 4);
        if (!row && dm > LINE.finish - 6 && dm < LINE.finish + 30) { d = stepArc(d, len + 1); continue; }   // Zielbogen frei
        const dep = row ? 10 + r() * 5 : 9 + r() * 4;
        const fin = dm > LINE.finish - 70;                    // vor dem Ziel: Platz für Zuschauer
        const dk = deckAt(dm, 4);
        const o = row ? HP + 14 + (row - 1) * 18 + r() * 3 : HP + (bridge ? 10 : fin ? 4.5 : 0.15 + r() * 0.35);
        house(s, dm, o, len, dep, row === 0 && !bridge, bridge && !row ? (dk ? dk[2] : 7) : 0);
        d = stepArc(d, len + (row ? 1 + r() * 3 : 0.3 + r() * 1.2));
      }
    }
  }

  // --- Lichterketten quer über die Gasse -----------------------------------
  for (let d = 30; d < LINE.finish + 20; d = stepArc(d, 18 + r() * 8)) {
    if (onBridge(d, 8)) continue;
    const w = HP + 0.8;
    const [xl, dl] = pt(d, -w), [xr, dr] = pt(d, w);
    const yl = heightAt(xl, dl) + 6.5, yr = heightAt(xr, dr) + 6.5;
    const n = 18;
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const [x, dd] = pt(d, -w + 2 * w * t);
      const y = yl + (yr - yl) * t - 1.4 * 4 * t * (1 - t);
      placeW(i % 3 === 1 ? 'bulbB' : 'bulb', new THREE.SphereGeometry(0.1, 6, 4), x, y - 0.12, dd, d);
      if (prev) {
        const len = Math.hypot(x - prev[0], y - prev[1], dd - prev[2]);
        const g = new THREE.BoxGeometry(0.025, 0.025, len);
        g.lookAt(new THREE.Vector3(x - prev[0], y - prev[1], -(dd - prev[2])));
        g.translate((x + prev[0]) / 2, (y + prev[1]) / 2, -(dd + prev[2]) / 2);
        add('wire', g);
      }
      prev = [x, y, dd];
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
      for (let d = 34; d < LINE.finish - 8;) {
        const d2 = stepArc(d, 3);
        if (onBridge(d, 5) || LINE.features.some((f) => f.type === 'wall' && f.side === s && d > f.start - 3 && d < f.start + f.length + 3)) { d = d2; continue; }
        const [x0, z0] = pt(d, s * (HP - 0.12)), [x1, z1] = pt(d2, s * (HP - 0.12));
        const y0 = heightAt(x0, z0), y1 = heightAt(x1, z1);
        const len = Math.hypot(x1 - x0, z1 - z0);
        const gb = new THREE.BoxGeometry(0.1, 1.0, Math.max(0.5, len - 0.04));
        gb.rotateX(Math.atan2(y1 - y0, len));
        gb.rotateY(-Math.atan2(x1 - x0, z1 - z0));
        gb.translate((x0 + x1) / 2, (y0 + y1) / 2 + 0.45, -(z0 + z1) / 2);
        add('band', gb);
        d = d2;
      }
    }
  }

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

  // --- Holzgerüst: Start-Turm und Stege über die Querstrassen ---------------
  //     (Stützen, Diagonalen, Querbalken, Bretterkante, Geländer; folgt der Strecke)
  const beam = (k, A, B, t = 0.22) => {
    const len = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
    const g = new THREE.BoxGeometry(t, t, len);
    g.lookAt(new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]));
    g.translate((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2);
    add(k, g);
  };
  for (const [a0, a1, drop] of DECKS) {
    let prev = null;
    for (let d = a0; d <= a1;) {
      const row = [];
      for (const s of [-1, 1]) {
        const [x, dd] = pt(d, s * (HP - 0.3));
        const yT = heightAt(x, dd);
        const yB = yT - drop - 1;
        placeW('wood', new THREE.BoxGeometry(0.4, yT - yB, 0.4), x, (yT + yB) / 2, dd, d);
        row.push([x, yT, -dd, yB]);
      }
      // Querbalken unter dem Boden und unten
      beam('wood', [row[0][0], row[0][1] - 0.6, row[0][2]], [row[1][0], row[1][1] - 0.6, row[1][2]], 0.35);
      beam('wood', [row[0][0], row[0][3] + drop * 0.45, row[0][2]], [row[1][0], row[1][3] + drop * 0.45, row[1][2]], 0.2);
      if (prev) for (let i = 0; i < 2; i++) {
        beam('wood', [prev[i][0], prev[i][3] + 0.5, prev[i][2]], [row[i][0], row[i][1] - 0.8, row[i][2]], 0.18);   // Diagonale
        beam('wood', [prev[i][0], prev[i][3] + drop * 0.45, prev[i][2]], [row[i][0], row[i][3] + drop * 0.45, row[i][2]], 0.18);
      }
      prev = row;
      d = stepArc(d, 4);
    }
    // Bretterkante und Geländer entlang des Stegs
    for (const s of [-1, 1]) {
      for (let d = a0 - 2; d < a1 + 2;) {
        const d2 = stepArc(d, 2);
        const [x0, z0] = pt(d, s * (HP - 0.05)), [x1, z1] = pt(d2, s * (HP - 0.05));
        const y0 = heightAt(x0, z0), y1 = heightAt(x1, z1);
        beam('woodLight', [x0, y0 - 0.45, -z0], [x1, y1 - 0.45, -z1], 0.9);
        const [rx0, rz0] = pt(d, s * (HP - 0.2)), [rx1, rz1] = pt(d2, s * (HP - 0.2));
        placeW('wood', new THREE.BoxGeometry(0.12, 1.1, 0.12), rx0, heightAt(rx0, rz0) + 0.55, rz0, d);
        beam('wood', [rx0, heightAt(rx0, rz0) + 1.05, -rz0], [rx1, heightAt(rx1, rz1) + 1.05, -rz1], 0.1);
        beam('wood', [rx0, heightAt(rx0, rz0) + 0.55, -rz0], [rx1, heightAt(rx1, rz1) + 0.55, -rz1], 0.08);
        d = d2;
      }
    }
  }

  // --- Zuschauer: vor dem Ziel hinter den Banden, auf den Stegen-Rändern ------
  {
    const COLORS = [0xe94b3c, 0x2f6fed, 0xf2c14e, 0x3ccf7a, 0xffffff, 0x14161c, 0x8a3fd1, 0xff7a3d, 0x38c8ff];
    const geoBody = new THREE.CylinderGeometry(0.22, 0.26, 1.15, 6);
    const geoHead = new THREE.SphereGeometry(0.17, 6, 4);
    const bodies = [], heads = [];
    for (const s of [-1, 1]) {
      for (let d = LINE.finish - 66; d < LINE.finish - 8;) {
        for (let rr = 0; rr < 3; rr++) {
          if (r() < 0.25) continue;
          const [x, dd] = pt(d, s * (HP + 0.6 + rr * 0.9 + r() * 0.3));
          const y = heightAt(x, dd) + rr * 0.35;
          bodies.push([x, y + 0.58, -dd, COLORS[Math.floor(r() * COLORS.length)]]);
          heads.push([x, y + 1.32 + r() * 0.05, -dd]);
        }
        d = stepArc(d, 0.75 + r() * 0.3);
      }
    }
    const mb = new THREE.InstancedMesh(geoBody, new THREE.MeshStandardMaterial({ roughness: 0.9 }), bodies.length);
    const mh = new THREE.InstancedMesh(geoHead, new THREE.MeshStandardMaterial({ color: 0xd9b199, roughness: 0.9 }), heads.length);
    const mx = new THREE.Matrix4(), col = new THREE.Color();
    bodies.forEach(([x, y, z, c], i) => { mx.makeTranslation(x, y, z); mb.setMatrixAt(i, mx); mb.setColorAt(i, col.setHex(c)); });
    heads.forEach(([x, y, z], i) => { mx.makeTranslation(x, y, z); mh.setMatrixAt(i, mx); });
    group.add(mb, mh);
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
