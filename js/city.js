// ==========================================================================
// city.js – City Air: Big Air mitten in einer modernen Schweizer Stadt
//
// Die Rampe steht auf einem Stahlgerüst (Piste liegt LINE.city.drop Meter
// über der Strasse), daneben Strassen, moderne Häuser mit beleuchteten
// Fenstern, hohe Flutlichtmasten an der Rampe (wie bei echten City Big Airs),
// Tribünen mit Zuschauern entlang der Landung, weiter hinten höhere Bauten.
//   LINE.city = { from, to, drop }
// Der Fahrer prallt am Gerüstrand ab (fällt nicht auf die Strasse).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fassade mit Fensterraster: Farbe + (emissiv) erleuchtete Fenster */
function facadeTextures(base, seed) {
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const g = c.getContext('2d');
  const ge = e.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const r = rng(seed);
  // 4 Fenster × 4 Stockwerke pro Kachel (Kachel = 12 m × 12.8 m)
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const px = x * 64 + 10, py = y * 64 + 14, w = 44, h = 34;
      const lit = r() < 0.55;
      g.fillStyle = lit ? '#2a2418' : '#1b2230';
      g.fillRect(px, py, w, h);
      // Fensterrahmen
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fillRect(px, py + h, w, 3);
      if (lit) {
        const warm = r() < 0.8;
        ge.fillStyle = warm ? `rgb(${230 + r() * 25 | 0},${170 + r() * 40 | 0},${90 + r() * 40 | 0})` : '#9fc4ff';
        ge.fillRect(px + 2, py + 2, w - 4, h - 4);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  const te = new THREE.CanvasTexture(e);
  for (const x of [t, te]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; }
  return [t, te];
}

/** Box mit Fassaden-UVs in Metern (Kachel 12 × 12.8 m) */
function buildingGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // Reihenfolge: +x, -x, +y, -y, +z, -z (je 4 Ecken)
  const dims = [[d, h], [d, h], [0, 0], [0, 0], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [sx, sy] = dims[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * sx / 12, uv.getY(k) * sy / 12.8);
    }
  }
  return g;
}

export function buildCity({ heightAt, baseHeight, centerX, halfAt, LINE }) {
  const C = LINE.city;
  const group = new THREE.Group();
  group.name = 'city';
  const r = rng(5151);
  const from = C.from ?? -60;
  const to = C.to ?? LINE.end + 60;
  const DROP = C.drop ?? 6;
  const street = (d) => baseHeight(d) - DROP;   // Strassenhöhe neben der Rampe
  const side = LINE.lift >= 0 ? 1 : -1;         // Lift-Seite (dort Platz lassen)

  const parts = {};
  const add = (k, g) => { (parts[k] || (parts[k] = [])).push(g); };
  const box = (k, w, h, d, x, y, z, ry = 0) => {
    const g = k.startsWith('fac') ? buildingGeo(w, h, d) : new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    add(k, g);
  };

  // --- Materialien ---------------------------------------------------------
  const FACADES = ['#d9d6cf', '#bfc3c7', '#e6e1d6', '#8b8f96', '#a98f74', '#5d6168'];
  const M = {
    steel: new THREE.MeshStandardMaterial({ color: 0x8c949e, roughness: 0.45, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.6, metalness: 0.4 }),
    banner: new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.8 }),
    bannerHi: new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.6, emissive: 0x6b6a66, emissiveIntensity: 0.6 }),
    asphalt: new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.95 }),
    walk: new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3a3d43, roughness: 0.9 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 3 }),
    beam: new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    seat: new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.8 }),
    crowd: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    led: new THREE.MeshStandardMaterial({ color: 0x0b0d12, emissive: 0x9fb8ff, emissiveIntensity: 1.6 }),
  };
  // Banden: weiss mit schwarzer Schrift, abwechselnd schwarz mit weisser
  const bandTex = (bg, fg) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = fg; g.font = 'italic 900 58px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STEEZERS', 256, 52);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  M.bandW = new THREE.MeshStandardMaterial({ map: bandTex('#f4f2ee', '#111111'), roughness: 0.6, emissive: 0x333333 });
  M.bandB = new THREE.MeshStandardMaterial({ map: bandTex('#121418', '#f4f2ee'), roughness: 0.6, emissive: 0x222222 });
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,248,230,1)'); gr.addColorStop(0.25, 'rgba(255,240,210,.35)'); gr.addColorStop(1, 'rgba(255,235,200,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 });
  const spots = [];

  FACADES.forEach((col, i) => {
    const [t, te] = facadeTextures(col, 100 + i);
    M[`fac${i}`] = new THREE.MeshStandardMaterial({ map: t, emissiveMap: te, emissive: 0xffffff, emissiveIntensity: 1.25, roughness: 0.85 });
  });

  // --- Strassen / Plätze neben der Rampe -------------------------------------
  const STEP = 6;
  for (let d = from; d < to; d += STEP) {
    for (const s of [-1, 1]) {
      const half = halfAt(d);
      const u0 = s * (half + 0.4), u1 = s * (half + 180);
      const y0 = street(d), y1 = street(d + STEP);
      const g = new THREE.BufferGeometry();
      const x0 = centerX(d), x1 = centerX(d + STEP);
      const P = [
        x0 + u0, y0 + 0.04, -d, x0 + u1, y0 + 0.04, -d, x1 + u1, y1 + 0.04, -(d + STEP),
        x0 + u0, y0 + 0.04, -d, x1 + u1, y1 + 0.04, -(d + STEP), x1 + u0, y1 + 0.04, -(d + STEP),
      ];
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.computeVertexNormals();
      if (g.attributes.normal.getY(0) < 0) g.index = null;
      add(s > 0 ? 'asphalt' : 'asphalt', g);
      // Trottoir direkt am Gerüst
      box('walk', 3.2, 0.18, STEP, centerX(d + STEP / 2) + s * (half + 2), street(d + STEP / 2) + 0.12, -(d + STEP / 2));
    }
  }

  // --- Gerüst an beiden Rampenrändern (Stützen, Riegel, Banner) --------------
  const BAY = 3;
  const lip = (LINE.features.find((f) => f.type === 'kicker') || {}).lip ?? 0;
  for (let d = Math.max(from, 4); d < Math.min(to, LINE.end - 2); d += BAY) {
    for (const s of [-1, 1]) {
      const half = halfAt(d);
      const x = centerX(d) + s * (half + 0.25);
      const top = heightAt(centerX(d) + s * (half - 0.4), d);
      const bot = street(d);
      const H = Math.max(0.5, top - bot);
      box('steel', 0.18, H + 1.2, 0.18, x, bot + (H + 1.2) / 2, -d);              // Stütze (bis Geländer)
      for (let y = bot + 2; y < top - 0.4; y += 2.2) box('steel', 0.08, 0.08, BAY, x, y, -(d + BAY / 2)); // Riegel
      // feste Banden oben am Rand (abwechselnd weiss / schwarz)
      const bx = centerX(d + BAY / 2) + s * (half - 0.05);
      box(Math.round(d / BAY) % 2 ? 'bandW' : 'bandB', 0.12, 1.1, BAY - 0.04, bx, heightAt(bx - s * 0.3, d + BAY / 2) + 0.55, -(d + BAY / 2));
      // Banner (Steezers schwarz/weiss) an jedem zweiten Feld
      if (Math.round(d / BAY) % 2 === 0 && H > 1.6) {
        const bh = Math.min(2.2, H - 0.8);
        box(Math.round(d / BAY) % 4 === 0 ? 'bannerHi' : 'banner', 0.04, bh, BAY - 0.3, x + s * 0.12, top - 0.4 - bh / 2, -(d + BAY / 2));
      }
    }
  }
  // Gerüst unter dem Kicker: dichte Stützen über die ganze Breite (sieht aus wie echt)
  const kick = LINE.features.find((f) => f.type === 'kicker');
  if (kick) {
    for (let d = kick.lip - kick.length - 4; d <= kick.lip + 2; d += 2.5) {
      for (const s of [-1, 1]) {
        const half = halfAt(d);
        const x = centerX(d) + s * (half + 0.6);
        const top = heightAt(centerX(d), d);
        const bot = street(d);
        box('dark', 0.24, top - bot, 0.24, x, (top + bot) / 2, -d);
        box('dark', 0.14, 0.14, (half + 0.6) * 2, centerX(d), (top + bot) / 2, -d, Math.PI / 2);
      }
    }
  }

  // --- Flutlichtmasten an der Rampe (hoch, Licht auf die Rampe) --------------
  const MAST = 30;
  for (let d = 6; d < LINE.end - 10; d += 30) {
    for (const s of [-1, 1]) {
      if (s === side && d > LINE.finish - 40) continue;  // Lift unten frei
      const half = halfAt(d);
      const u = s * (half + 9);
      const x = centerX(d) + u;
      const y0 = street(d);
      box('dark', 0.6, MAST, 0.6, x, y0 + MAST / 2, -d);
      // Lampen-Batterie (4 × 3), zur Rampe geneigt
      const head = new THREE.Group();
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.25), M.lamp);
        m.position.set((i - 1.5) * 1.0, (j - 1) * 0.8, 0);
        head.add(m);
      }
      const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.8, 0.4), M.dark);
      frame.position.z = -0.25;
      head.add(frame);
      head.position.set(x, y0 + MAST + 1, -d);
      head.lookAt(centerX(d + 20), baseHeight(d + 20), -(d + 20));
      group.add(head);
      const glow = new THREE.Sprite(glowMat);
      glow.position.copy(head.position);
      glow.scale.set(5, 5, 1);
      group.add(glow);
      // Lichtkegel auf der Rampe (Shader im Gelände, wie bei den Laternen)
      for (const k of [8, 20]) {
        const sx = centerX(d + k) + s * halfAt(d + k) * 0.3;
        spots.push(new THREE.Vector3(sx, heightAt(sx, d + k), -(d + k)));
      }
    }
  }

  // --- Tribünen entlang der Landung (beide Seiten) --------------------------
  const crowd = [];
  const COLS = [0xe8505b, 0x2e6bd8, 0xf2c14e, 0x22a05a, 0xf4f2ee, 0x1b1e26, 0x9b59b6, 0xff8a3d];
  if (kick) {
    for (const s of [-1, 1]) {
      if (s === side) continue;   // Lift-Seite frei
      for (let d = kick.lip + 20; d < LINE.finish - 10; d += 8) {
        const half = halfAt(d);
        const y0 = street(d);
        for (let row = 0; row < 6; row++) {
          const u = s * (half + 6 + row * 1.2);
          const x = centerX(d) + u;
          box('seat', 1.2, 0.5 + row * 0.55, 8, x, y0 + (0.5 + row * 0.55) / 2, -(d + 4));
          for (let k = 0; k < 7; k++) {
            if (r() < 0.25) continue;
            crowd.push([x, y0 + 0.5 + row * 0.55 + 0.45, -(d + 0.6 + k * 1.1), COLS[Math.floor(r() * COLS.length)]]);
          }
        }
      }
    }
  }
  // Viele Zuschauer im Ziel: Streifen am Rand (nicht Lift-Seite) und quer hinten
  {
    const s = -side;
    for (let d = LINE.finish - 15; d < LINE.end - 4; d += 0.9) {
      const half = halfAt(d);
      for (let a = half - 6; a < half - 0.6; a += 0.75) {
        if (r() < 0.2) continue;
        const x = centerX(d) + s * a + (r() - 0.5) * 0.3;
        crowd.push([x, heightAt(x, d) + 0.85, -d, COLS[Math.floor(r() * COLS.length)], 1.7]);
      }
    }
    // innere Bande vor den Zuschauern
    for (let d = LINE.finish - 15; d < LINE.end - 4; d += BAY) {
      const bx = centerX(d + BAY / 2) + s * (halfAt(d) - 6.4);
      box(Math.round(d / BAY) % 2 ? 'bandB' : 'bandW', 0.12, 1.1, BAY - 0.04, bx, heightAt(bx, d + BAY / 2) + 0.55, -(d + BAY / 2));
    }
    // hinten quer (Lift-Station links frei lassen)
    for (let d = LINE.end - 7; d < LINE.end - 1; d += 0.9) {
      const half = halfAt(d);
      for (let u = -2; u < half - 0.6; u += 0.75) {
        if (r() < 0.2) continue;
        const x = centerX(d) + s * u;
        crowd.push([x, heightAt(x, d) + 0.85, -d, COLS[Math.floor(r() * COLS.length)], 1.7]);
      }
    }
    for (let u = -2; u < halfAt(LINE.end - 8) - 6.4; u += BAY) {
      const d = LINE.end - 8;
      box('bandW', BAY - 0.04, 1.1, 0.12, centerX(d) + s * (u + BAY / 2), heightAt(centerX(d) + s * u, d) + 0.55, -d);
    }
  }
  if (crowd.length) {
    const g = new THREE.BoxGeometry(0.45, 0.9, 0.35);
    const mesh = new THREE.InstancedMesh(g, M.crowd, crowd.length);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    const sc = new THREE.Vector3();
    const qq = new THREE.Quaternion();
    const pp = new THREE.Vector3();
    crowd.forEach(([x, y, z, c, hgt], i) => {
      sc.set(1, (hgt || 0.9) / 0.9, 1);
      m.compose(pp.set(x, y, z), qq, sc);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setHex(c));
    });
    mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  // --- LED-Leinwand im Ziel ---------------------------------------------------
  {
    const d = LINE.finish + 30;
    const s = -side;
    const x = centerX(d) + s * (halfAt(d) + 16);
    const y0 = street(d);
    box('dark', 0.6, 12, 0.6, x - 5, y0 + 6, -d);
    box('dark', 0.6, 12, 0.6, x + 5, y0 + 6, -d);
    box('led', 14, 8, 0.4, x, y0 + 14, -d);
  }

  // --- Häuser: moderne Schweizer Stadt am Hang -------------------------------
  const occupied = [];
  const free = (x, z, w, d) => !occupied.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 4 && Math.abs(o.z - z) < (o.d + d) / 2 + 4);
  const house = (x, d, w, dep, floors, ry) => {
    const y0 = baseHeight(d) - DROP - 1.5;   // Fundament etwas im Boden (Hang)
    const h = floors * 3.2 + 1.5;
    const fi = Math.floor(r() * FACADES.length);
    box(`fac${fi}`, w, h, dep, x, y0 + h / 2, -d, ry);
    // Flachdach mit Rand, ab und zu Aufbau
    box('roof', w + 0.4, 0.5, dep + 0.4, x, y0 + h + 0.25, -d, ry);
    if (r() < 0.5) box('roof', w * 0.3, 2.2, dep * 0.3, x + (r() - 0.5) * w * 0.3, y0 + h + 1.4, -d, ry);
  };
  // Nahe Reihen (an den Strassen), dann weiter hinten, ganz hinten Hochhäuser
  const rows = [[34, 4, 7], [62, 4, 8], [95, 5, 10], [140, 7, 16]];
  for (const s of [-1, 1]) {
    for (const [dist, fMin, fMax] of rows) {
      const extra = s === side ? 22 : 0;   // Lift-Seite: Platz für die Liftschneise
      for (let d = from + 10; d < to; ) {
        const w = 14 + r() * 16;
        const dep = 12 + r() * 10;
        const u = s * (halfAt(d) + dist + extra + r() * 10);
        const x = centerX(d) + u;
        if (free(x, d, w, dep) && !(d > LINE.finish - 20 && Math.abs(u) < 70 + extra)) {
          house(x, d, w, dep, Math.round(fMin + r() * (fMax - fMin)), (r() - 0.5) * 0.12);
          occupied.push({ x, z: d, w, d: dep });
        }
        d += dep + 6 + r() * 10;
      }
    }
  }

  // --- Zusammenführen ---------------------------------------------------------
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))), M[k]);
    mesh.castShadow = !['asphalt', 'walk', 'lamp', 'led', 'beam'].includes(k) && !k.startsWith('fac');
    mesh.receiveShadow = true;
    mesh.userData.noAO = true;
    group.add(mesh);
  }

  /** Fahrer am Gerüstrand: bleibt auf der Rampe (fällt nicht auf die Strasse) */
  function collide(pos, vel) {
    const d = -pos.z;
    if (d < Math.max(from, 4) || d > LINE.end) return 0;
    const u = pos.x - centerX(d);
    const s = Math.sign(u) || 1;
    // im Ziel: auf der Zuschauer-Seite schon vor der inneren Bande
    const lim = halfAt(d) - (d > LINE.finish - 15 && s === -side ? 6.9 : 0.5);
    if (Math.abs(u) <= lim) return 0;
    pos.x = centerX(d) + s * lim;
    const vn = vel.x * s;
    if (vn > 0) { vel.x -= s * vn; vel.z *= 0.92; return vn; }
    return 0;
  }

  return { group, collide, spots };
}
