// ==========================================================================
// city.js – City Air: City Big Air mitten in einer modernen Schweizer Stadt
//
// Wie ein echter City Big Air: die Rampe ist ein hohes Stahlgerüst (oben
// ~30 m über der Strasse, im Ziel ebenerdig). Die Stadt liegt am Hang
// darunter – Strassenblöcke mit 3–6-stöckigen Häusern (Flachdach oder
// Satteldach), beleuchtete Fenster, Strassenlampen, weiter weg ein Lichter-
// meer bis zum Horizont. An der Rampe hohe Flutlichtmasten, überall feste
// Banden, im Ziel viele Zuschauer.
//   LINE.city = { from, to, keep, shelf }
//     keep   Anteil des Rampengefälles, den die Stadt mitmacht (0.85 → Gerüst
//            oben ~15 % der Gesamthöhe hoch, im Ziel ebenerdig)
//     shelf  Breite des Lift-Decks neben der Rampe (auf Rampenhöhe)
// Der Fahrer prallt an den Banden ab (fällt nicht vom Gerüst).
// ==========================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Strassenhöhe der Stadt bei d (die Stadt liegt am Hang unter der Rampe) */
export function cityGround(LINE, baseHeight, d) {
  const C = LINE.city;
  const dF = LINE.finish + 10;
  const fin = baseHeight(dF);
  const keep = C.keep ?? 0.85;
  const b = baseHeight(Math.max(-40, Math.min(dF, d)));
  // unterhalb des Ziels: sanft weiter bergab (Stadtebene)
  const extra = d > dF ? (d - dF) * 0.04 : 0;
  return fin + (b - fin) * keep - 1.6 - extra;
}

/** Breite des Decks auf Rampenhöhe neben der Piste (nur Lift-Seite) */
export function cityShelf(LINE, s) {
  const side = LINE.lift >= 0 ? 1 : -1;
  return s === side ? (LINE.city.shelf ?? 0) : 0;
}

/** Fassade mit Fensterraster: Farbe + (emissiv) erleuchtete Fenster */
export function facadeTextures(base, seed, wood = false) {
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const g = c.getContext('2d');
  const ge = e.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  if (wood) {
    g.fillStyle = 'rgba(0,0,0,.12)';
    for (let x = 0; x < W; x += 8) g.fillRect(x, 0, 2, H);
  }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const r = rng(seed);
  // 4 Fenster × 4 Stockwerke pro Kachel (Kachel = 12 m × 12 m)
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const px = x * 64 + 12, py = y * 64 + 16, w = 40, h = 32;
      const lit = r() < 0.5;
      g.fillStyle = lit ? '#3a3022' : '#1d2532';
      g.fillRect(px, py, w, h);
      g.fillStyle = 'rgba(255,255,255,.22)';          // Fensterbank
      g.fillRect(px - 3, py + h, w + 6, 3);
      g.fillStyle = 'rgba(0,0,0,.18)';                // Sturz
      g.fillRect(px, py - 3, w, 3);
      if (lit) {
        const warm = r() < 0.85;
        ge.fillStyle = warm ? `rgb(${215 + r() * 40 | 0},${150 + r() * 50 | 0},${80 + r() * 40 | 0})` : '#a9c8ff';
        ge.fillRect(px + 2, py + 2, w - 4, h - 4);
        // halb zugezogener Vorhang
        if (r() < 0.4) { ge.fillStyle = '#000'; ge.fillRect(px + 2, py + 2, (w - 4) * (0.3 + r() * 0.4), h - 4); }
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  const te = new THREE.CanvasTexture(e);
  for (const x of [t, te]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 4; }
  return [t, te];
}

/** Box mit Fassaden-UVs in Metern (Kachel 12 × 12 m), Dach/Boden ohne Fenster */
export function buildingGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [0, 0], [0, 0], [w, h], [w, h]];   // +x −x +y −y +z −z
  for (let f = 0; f < 6; f++) {
    const [sx, sy] = dims[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * sx / 12, uv.getY(k) * sy / 12);
    }
  }
  return g;
}

/** Satteldach (Prisma) über w × dep, First in Längsrichtung (z) */
export function gableGeo(w, dep, h) {
  const hw = w / 2 + 0.4, hd = dep / 2 + 0.4;
  const P = [
    -hw, 0, -hd, 0, h, hd, 0, h, -hd, -hw, 0, -hd, -hw, 0, hd, 0, h, hd,
    hw, 0, -hd, 0, h, -hd, 0, h, hd, hw, 0, -hd, 0, h, hd, hw, 0, hd,
    -hw, 0, hd, hw, 0, hd, 0, h, hd,
    hw, 0, -hd, -hw, 0, -hd, 0, h, -hd,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((P.length / 3) * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}

export function buildCity({ heightAt, baseHeight, centerX, halfAt, LINE }) {
  const C = LINE.city;
  const group = new THREE.Group();
  group.name = 'city';
  const r = rng(5151);
  const from = C.from ?? -60;
  const to = C.to ?? LINE.end + 100;
  const ground = (d) => cityGround(LINE, baseHeight, d);
  const side = LINE.lift >= 0 ? 1 : -1;         // Lift-Seite
  const shelf = (s) => cityShelf(LINE, s);
  const kick = LINE.features.find((f) => f.type === 'kicker');

  const parts = {};
  const add = (k, g) => { (parts[k] || (parts[k] = [])).push(g.index ? g.toNonIndexed() : g); };
  const box = (k, w, h, d, x, y, z, ry = 0) => {
    const g = k.startsWith('fac') ? buildingGeo(w, h, d) : new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    add(k, g);
  };
  const beam = (k, a, b, t = 0.12) => {
    // Rohr zwischen zwei Punkten
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(t, t, len);
    g.applyMatrix4(new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0)));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(k, g);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const BAY = 3;
  const SCRIM = 2.6;      // Netz so weit aussen, dass es die steile Geländekante ganz verdeckt
  /** Bande (1.3 m, 3 m lang) dem Gefälle nach, Höhe gemessen bei xs */
  const band = (k, xs, x, dm) => {
    const y0 = heightAt(xs, dm - BAY / 2), y1 = heightAt(xs, dm + BAY / 2);
    const g = new THREE.BoxGeometry(0.14, 1.3, BAY - 0.04);
    g.rotateX(Math.atan2(y1 - y0, BAY));
    g.translate(x, (y0 + y1) / 2 + 0.6, -dm);
    add(k, g);
  };

  // --- Materialien ---------------------------------------------------------
  const FACADES = [['#e9e5dc'], ['#d6d3cc'], ['#c9ccd0'], ['#efe8da'], ['#9fa3a8'], ['#b78f68', true], ['#6e7176'], ['#dcd0bb']];
  const M = {
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.4, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.55, metalness: 0.5 }),
    asphalt: new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.9 }),
    tile: new THREE.MeshStandardMaterial({ color: 0x5e3d33, roughness: 0.85, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 3.2 }),
    streetLamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffc985, emissiveIntensity: 2.6 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.8 }),
    scrim: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.95, side: THREE.DoubleSide }),
    crowd: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    led: new THREE.MeshStandardMaterial({ color: 0x0b0d12, emissive: 0x2a3f8a, emissiveIntensity: 1.2 }),
  };
  FACADES.forEach(([col, wood], i) => {
    const [t, te] = facadeTextures(col, 100 + i, wood);
    M[`fac${i}`] = new THREE.MeshStandardMaterial({ map: t, emissiveMap: te, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.85 });
  });
  // Banden: weiss mit schwarzer Schrift / schwarz mit weisser, leuchten leicht
  const bandTex = (bg, fg) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.fillStyle = fg; g.font = 'italic 900 78px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STEEZERS', 256, 68);
    g.fillStyle = '#e8505b'; g.fillRect(0, 0, 512, 10);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  };
  const tw = bandTex('#f4f2ee', '#111111');
  const tb = bandTex('#121418', '#f4f2ee');
  M.bandW = new THREE.MeshStandardMaterial({ map: tw, emissiveMap: tw, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.6 });
  M.bandB = new THREE.MeshStandardMaterial({ map: tb, emissiveMap: tb, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.6 });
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

  // --- Stadtboden weit draussen (ausserhalb des Geländes) --------------------
  // Nur ausserhalb des Geländes (Gelände: |u| < LINE.half + 260, d −150 … end + 300),
  // sonst läge er über einer tiefer gegrabenen Landung (schwarze Fläche)
  const farY = (d, a) => ground(Math.max(from, Math.min(to, d))) - 0.6 - Math.max(0, a - 300) * 0.05;
  {
    const IN = LINE.half + 255, A = 2200, D0 = from - 1200, D1 = to + 1400;
    const T0 = -150 + 5, T1 = LINE.end + 300 - 5;
    const farMat = new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 1, side: THREE.DoubleSide });
    const strip = (u0, u1, d0, d1, nu, nd) => {
      const g = new THREE.PlaneGeometry(1, 1, nu, nd);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = u0 + (p.getX(i) + 0.5) * (u1 - u0);
        const d = d0 + (p.getY(i) + 0.5) * (d1 - d0);
        p.setXYZ(i, centerX(Math.max(from, Math.min(to, d))) + u, farY(d, Math.abs(u)), -d);
      }
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, farMat);
      mesh.frustumCulled = false;
      group.add(mesh);
    };
    strip(-A, -IN, D0, D1, 20, 40);
    strip(IN, A, D0, D1, 20, 40);
    strip(-IN, IN, D0, T0, 6, 12);
    strip(-IN, IN, T1, D1, 6, 12);
  }

  // --- Gerüst unter der Rampe + Banden oben ----------------------------------
  const D0 = -150;        // Anfang des Geländes (hinter dem Start)
  {
    // Netz quer hinten am Startplateau
    const y0 = ground(D0) - 0.2, y1 = baseHeight(D0) - 0.12;
    const hw = halfAt(D0) + SCRIM;
    const xc = centerX(D0);
    box('scrim', hw * 2, y1 - y0, 0.1, xc, (y0 + y1) / 2, -D0);
  }
  for (let d = D0; d < LINE.end - 1; d += BAY) {
    const dm = d + BAY / 2;
    const n = Math.round(d / BAY);
    for (const s of [-1, 1]) {
      const half = halfAt(d);
      // Banden 1.3 m (abwechselnd weiss / schwarz) – überall von Start bis Ziel
      const bx = centerX(dm) + s * (halfAt(dm) - 0.08);
      if (d >= 0) band(n % 2 ? 'bandW' : 'bandB', bx - s * 0.4, bx, dm);
      // Gerüst aussen (Lift-Seite: aussen am Deck)
      const ux = half + shelf(s) + SCRIM + 0.3;
      const x = centerX(d) + s * ux;
      const top = baseHeight(d) - 0.3;
      const bot = ground(d);
      const H = top - bot;
      if (H < 0.8) continue;
      box('steel', 0.24, H, 0.24, x, bot + H / 2, -d);
      if (n % 2 === 0) {
        for (let y = bot + 4; y < top - 0.5; y += 4) box('steel', 0.1, 0.1, BAY * 2, x, y, -(d + BAY));
        if (H > 4) beam('steel', V(x, bot + 0.3, -d), V(x, Math.min(top - 0.3, bot + 4), -(d + BAY * 2)), 0.08);
      }
      // Querträger unter der Rampe
      if (n % 4 === 0 && s > 0) box('dark', halfAt(d) * 2 + shelf(1) + shelf(-1) + 0.6, 0.35, 0.35, centerX(d) + (shelf(1) - shelf(-1)) / 2, top - 0.5, -d);
    }
    // dunkles Netz aussen am Gerüst (verdeckt die Seitenwand der Rampe)
    for (const s of [-1, 1]) {
      const d1 = d + BAY;
      const p = (dd, top) => {
        const x = centerX(dd) + s * (halfAt(dd) + shelf(s) + SCRIM);
        return [x, top ? baseHeight(dd) - 0.12 : ground(dd) - 0.2, -dd];
      };
      if (baseHeight(d) - ground(d) < 0.6) continue;
      const P = [...p(d, false), ...p(d1, false), ...p(d1, true), ...p(d, false), ...p(d1, true), ...p(d, true)];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
      g.computeVertexNormals();
      add('scrim', g);
    }
    // innere Stützen (unter der Pistenmitte), alle 12 m
    if (n % 4 === 0) {
      const top = baseHeight(d) - 0.6, bot = ground(d);
      if (top - bot > 1) for (const u of [-halfAt(d) * 0.5, halfAt(d) * 0.5]) box('dark', 0.35, top - bot, 0.35, centerX(d) + u, (top + bot) / 2, -d);
    }
  }
  // unter dem Kicker: dichte Stützen über die ganze Breite
  if (kick) {
    for (let d = kick.lip - (kick.length || 26) - 4; d <= kick.lip + 2; d += 2.5) {
      const top = heightAt(centerX(d), d) - 0.3;
      const bot = ground(d);
      for (const u of [-9, -4.5, 0, 4.5, 9]) box('dark', 0.3, top - bot, 0.3, centerX(d) + u, (top + bot) / 2, -d);
    }
  }

  // --- Flutlichtmasten an der Rampe: 20 m über der Rampe ---------------------
  for (let d = 6; d < LINE.finish; d += 30) {
    for (const s of [-1, 1]) {
      const x = centerX(d) + s * (halfAt(d) + shelf(s) + 6);
      const y0 = ground(d);
      const yTop = baseHeight(d) + 20;
      box('dark', 0.7, yTop - y0, 0.7, x, (y0 + yTop) / 2, -d);
      const head = new THREE.Group();
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.25), M.lamp);
        m.position.set((i - 1.5) * 1.0, (j - 1) * 0.8, 0);
        head.add(m);
      }
      const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.8, 0.4), M.dark);
      frame.position.z = -0.25;
      head.add(frame);
      head.position.set(x, yTop + 1, -d);
      head.lookAt(centerX(d + 20), baseHeight(d + 20), -(d + 20));
      group.add(head);
      const glow = new THREE.Sprite(glowMat);
      glow.position.copy(head.position);
      glow.scale.set(5, 5, 1);
      group.add(glow);
      for (const k of [8, 22]) {
        const sx = centerX(d + k) + s * halfAt(d + k) * 0.3;
        spots.push(new THREE.Vector3(sx, heightAt(sx, d + k), -(d + k)));
      }
    }
  }

  // --- Zuschauer ---------------------------------------------------------------
  const people = [];
  const COLS = [0xe8505b, 0x2e6bd8, 0xf2c14e, 0x22a05a, 0xf4f2ee, 0x1b1e26, 0x9b59b6, 0xff8a3d, 0x3a3f4a, 0x8a5a3c];
  const person = (x, y, z, ry = r() * 6.28) => people.push([x, y, z, COLS[Math.floor(r() * COLS.length)], 0.92 + r() * 0.16, ry]);
  // Ziel: Zuschauer dicht an einer Bande entlang des Zielkorridors (Nicht-Lift-
  // Seite); dahinter füllen sie den ganzen Zielraum bis zum Rand
  const fanFrom = LINE.finish - 4;
  const fanU = LINE.half + 0.4;           // Lage der Bande (quer zur Pistenmitte)
  const fanBack = LINE.end - 8;           // Bande quer hinten (Ende des Auslaufs)
  const fan = (x, d, s) => person(x, heightAt(x, d) - 0.05, -d - (r() - 0.5) * 0.2, s);
  for (const s of [-1, 1]) {
    // Seiten: von der Bande bis an den Rand des Zielplatzes
    for (let d = fanFrom + 0.5; d < LINE.end + 8; d += 0.75) {
      const half = halfAt(d);
      for (let a = fanU + 0.55; a < half - 0.5; a += 0.68) {
        if (r() < 0.1 + 0.5 * smooth(fanU + 6, half, a)) continue;   // hinten lockerer
        fan(centerX(d) + s * a + (r() - 0.5) * 0.2, d, -s * Math.PI / 2 + (r() - 0.5) * 0.8);
      }
    }
    for (let d = fanFrom; d < fanBack - 0.5; d += BAY) {
      const dm = Math.min(d + BAY / 2, fanBack - BAY / 2);
      const bx = centerX(dm) + s * fanU;
      band(Math.round(d / BAY) % 2 ? 'bandB' : 'bandW', bx - s * 0.4, bx, dm);
    }
  }
  // quer hinten: Bande über die ganze Breite, dahinter Zuschauer
  for (let u = -fanU; u < fanU - 0.1; u += BAY) {
    const w = Math.min(BAY, fanU - u);
    const x = centerX(fanBack) + u + w / 2;
    box(Math.round(u / BAY) % 2 ? 'bandB' : 'bandW', w - 0.04, 1.3, 0.14, x, heightAt(x, fanBack) + 0.6, -fanBack);
  }
  for (let d = fanBack + 0.6; d < LINE.end + 8; d += 0.72) {
    for (let u = -fanU + 0.3; u < fanU - 0.3; u += 0.68) {
      if (r() < 0.1 + 0.4 * smooth(fanBack + 4, LINE.end + 8, d)) continue;
      fan(centerX(d) + u + (r() - 0.5) * 0.2, d, Math.PI + (r() - 0.5) * 0.8);
    }
  }
  // Tribüne gegenüber dem Lift entlang der Landung (auf der Strasse)
  if (kick) {
    const s = -side;
    for (let d = kick.lip + 20; d < LINE.finish - 6; d += 6) {
      const half = halfAt(d);
      const y0 = ground(d);
      const topY = baseHeight(d) - 1.5;
      const rows = Math.max(0, Math.min(16, Math.floor((topY - y0) / 0.6)));
      for (let row = 0; row < rows; row++) {
        const x = centerX(d) + s * (half + SCRIM + 0.9 + row * 0.9);
        const hy = y0 + 0.6 + row * 0.6;
        box('seat', 0.9, hy - y0, 6, x, (hy + y0) / 2, -(d + 3));
        for (let k = 0; k < 6; k++) if (r() > 0.25) person(x, hy, -(d + 0.5 + k), -s * Math.PI / 2 + (r() - 0.5) * 0.6);
      }
    }
  }
  if (people.length) {
    const body = new THREE.BoxGeometry(0.46, 1.25, 0.3); body.translate(0, 0.62, 0);
    const head = new THREE.SphereGeometry(0.13, 8, 6); head.translate(0, 1.4, 0);
    const geo = mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]);
    const mesh = new THREE.InstancedMesh(geo, M.crowd, people.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    people.forEach(([x, y, z, c, h, ry], i) => {
      m.compose(p.set(x, y, z), q.setFromAxisAngle(up, ry), sc.set(1, h, 1));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setHex(c));
    });
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  // --- LED-Wand im Ziel (Nicht-Lift-Seite, auf der Strasse) -------------------
  {
    const d = LINE.finish + 8;
    const s = -side;
    const x = centerX(d) + s * (halfAt(d) + 3);
    const y0 = ground(d);
    box('dark', 0.6, 15, 0.6, x, y0 + 7.5, -(d - 7));
    box('dark', 0.6, 15, 0.6, x, y0 + 7.5, -(d + 7));
    box('led', 0.4, 8, 15, x, y0 + 15, -d);
  }

  // --- Stadt: Blöcke mit Strassen, Häuser 3–6 Stockwerke -------------------
  const lamps = [];
  const house = (x, d, w, dep, floors) => {
    // Hanglage: Sockel bis zum tiefsten Punkt
    const gHi = Math.max(ground(d - dep / 2), ground(d + dep / 2));
    const gLo = Math.min(ground(d - dep / 2), ground(d + dep / 2));
    const h = floors * 3 + 1;
    const fi = Math.floor(r() * FACADES.length);
    const y0 = gLo - 0.5, yR = gHi + h;
    box(`fac${fi}`, w, yR - y0, dep, x, (y0 + yR) / 2, -d);
    if (r() < 0.45) {
      const g = gableGeo(w, dep, 2.5 + r() * 2.5);
      g.translate(x, yR, -d);
      add('tile', g);
    } else {
      box('roof', w + 0.3, 0.45, dep + 0.3, x, yR + 0.2, -d);
      if (r() < 0.5) box('roof', w * 0.3, 2, dep * 0.3, x + (r() - 0.5) * w * 0.3, yR + 1.2, -(d + (r() - 0.5) * dep * 0.3));
    }
  };
  const BLOCK = 48;       // Blocklänge (entlang der Rampe) inkl. Querstrasse
  const STREET = 12;
  const ROWS = [[30, 22], [70, 24], [112, 26], [156, 28], [202, 30], [250, 34]];  // [Abstand, Tiefe] der Häuserreihen
  for (const s of [-1, 1]) {
    for (const [off, deep] of ROWS) {
      const a0 = off + shelf(s);
      for (let b = Math.floor(from / BLOCK); b * BLOCK < to; b++) {
        const dB = b * BLOCK;
        // Strassenlampen an der Längsstrasse
        for (let k = 0; k < 3; k++) {
          const ld = dB + 6 + k * 16;
          lamps.push([centerX(ld) + s * (halfAt(ld) + a0 - 5), ground(ld), -ld]);
        }
        // Häuser im Block: entlang der Strasse, dahinter eine zweite Reihe
        for (const back of [0, 1]) {
          let d = dB + 2;
          while (d < dB + BLOCK - STREET) {
            const w = back ? 9 + r() * 6 : 11 + r() * 7;
            const dep = 10 + r() * 7;
            if (d + dep > dB + BLOCK - STREET + 2) break;
            const u = s * (halfAt(d) + a0 + (back ? deep - w / 2 : w / 2 + 1));
            const nearFinish = (d > LINE.finish - 30 && a0 < 40) || d > LINE.end + 8;   // hinter dem Ziel: eigene Blöcke
            if (!nearFinish && r() > 0.08) {
              const floors = 3 + Math.floor(r() * 4);
              house(centerX(d) + u, d + dep / 2, w, dep, floors);
            }
            d += dep + 1 + r() * 3;
          }
        }
      }
    }
  }
  // Zielraum rundum geschlossen: Häuser dicht an beiden Seiten, dahinter geht
  // die Stadt in Blöcken weiter (wie ein Platz mitten in der Stadt)
  {
    const row = (s, d0, d1, gap) => {
      let d = d0;
      while (d < d1) {
        const dep = 11 + r() * 6, w = 12 + r() * 5;
        const u = s * (halfAt(d + dep / 2) + gap + w / 2);
        house(centerX(d) + u, d + dep / 2, w, dep, 4 + Math.floor(r() * 3));
        d += dep + 0.4;
      }
    };
    row(-side, LINE.finish - 6, LINE.end + 2, 7);   // Zuschauer-Seite
    row(side, LINE.finish - 6, LINE.end + 2, 4);
    // hinter dem Auslauf: Blöcke (je 2 × 2 Häuser), dazwischen Strassen
    const hw = halfAt(LINE.end) + 290;
    for (let dB = LINE.end + 22; dB < to - 20; dB += 44) {
      for (let uB = -hw; uB < hw; uB += 46) {
        for (const [du, dd] of [[0, 0], [17, 0], [0, 15], [17, 15]]) {
          if (r() < 0.08) continue;
          const w = 13 + r() * 3, dep = 12 + r() * 2;
          house(centerX(dB) + uB + du + w / 2, dB + dd + dep / 2, w, dep, 3 + Math.floor(r() * 4));
        }
        lamps.push([centerX(dB) + uB - 4, ground(dB - 4), -(dB - 4)]);
      }
    }
  }
  // Strassenlampen (Instanzen)
  if (lamps.length) {
    const pole = new THREE.CylinderGeometry(0.07, 0.09, 6, 6); pole.translate(0, 3, 0);
    const poles = new THREE.InstancedMesh(pole, M.dark, lamps.length);
    const bulb = new THREE.SphereGeometry(0.3, 8, 6); bulb.translate(0, 6.1, 0);
    const bulbs = new THREE.InstancedMesh(bulb, M.streetLamp, lamps.length);
    const m = new THREE.Matrix4();
    lamps.forEach(([x, y, z], i) => { m.makeTranslation(x, y, z); poles.setMatrixAt(i, m); bulbs.setMatrixAt(i, m); });
    poles.frustumCulled = bulbs.frustumCulled = false;
    group.add(poles, bulbs);
  }
  // Lichtermeer weiter weg (bis zum Horizont): Häuser mit beleuchteten Fenstern
  {
    const N = 5000;
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const far = new THREE.InstancedMesh(geo, M.fac3, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < N; i++) {
      const s = r() < 0.5 ? -1 : 1;
      const a = 280 + Math.pow(r(), 0.9) * 1500;
      const d = from - 900 + r() * (to - from + 2000);
      const dc = Math.max(from, Math.min(to, d));
      const x = centerX(dc) + s * a;
      const y = farY(d, a) - 1;
      m.compose(p.set(x, y, -d), q.setFromAxisAngle(up, r() * 0.3), sc.set(10 + r() * 14, 8 + r() * 16, 8 + r() * 10));
      far.setMatrixAt(i, m);
    }
    far.frustumCulled = false;
    group.add(far);
  }

  // --- Zusammenführen ---------------------------------------------------------
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), M[k]);
    mesh.castShadow = ['steel', 'dark', 'bandW', 'bandB', 'seat'].includes(k);
    mesh.receiveShadow = true;
    mesh.userData.noAO = true;
    group.add(mesh);
  }

  /** Fahrer an den Banden: bleibt auf der Rampe */
  function collide(pos, vel) {
    const d = -pos.z;
    if (d < 0 || d > LINE.end) return 0;
    const u = pos.x - centerX(d);
    const s = Math.sign(u) || 1;
    let hit = 0;
    // Bande quer hinten: dort ist Schluss
    if (d > fanBack - 0.6) {
      pos.z = -(fanBack - 0.6);
      if (vel.z < 0) vel.z = 0;            // nach dem Ziel: anhalten, kein Sturz
    }
    const lim = d > fanFrom ? Math.min(halfAt(d) - 0.6, fanU - 0.4) : halfAt(d) - 0.6;
    if (Math.abs(u) <= lim) return hit;
    pos.x = centerX(d) + s * lim;
    const vn = vel.x * s;
    if (vn > 0) { vel.x -= s * vn; vel.z *= 0.92; return Math.max(hit, vn); }
    return hit;
  }

  return { group, collide, spots };
}
