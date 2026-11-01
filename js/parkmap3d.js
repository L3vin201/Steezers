// ==========================================================================
// parkmap3d.js – Parkauswahl als 3D-Bergmodell
//
// Ein kleines Diorama: Bergmassiv mit vier Gipfeln, See, Wald. Jede Line ist
// als präparierte Piste am Hang eingezeichnet, mit ihren Kickern, Rails und
// Boxen in Miniatur, dazu Sessellifte mit fahrenden Sesseln und Hütten.
// Die Schilder sind HTML-Buttons (Fokus/Tastatur wie im Menü) und werden
// jedes Frame an ihren Punkt am Berg projiziert.
// Licht und Himmel nehmen die Stimmung des gewählten Parks an.
// ==========================================================================

import * as THREE from 'three';
import { MOODS } from './lines.js';

// Grundriss: x links/rechts, z vorne (+) / hinten (−). 1 Einheit ≈ 1 m im Modell.
const PEAKS = [
  { x: -170, z: -110, h: 118, sx: 70, sz: 62 },
  { x: -55, z: -140, h: 160, sx: 74, sz: 66 },
  { x: 68, z: -122, h: 138, sx: 70, sz: 62 },
  { x: 182, z: -142, h: 172, sx: 72, sz: 64 },
  { x: -262, z: -30, h: 92, sx: 40, sz: 52 },   // Schanzenhang vorne links (Adlerhorst)
];

// Je Line: Gipfel, an dem sie startet, und seitliche Schwingung der Piste
const LINE_LAYOUT = {
  grauhorn: { peak: 0, swing: 14, endX: -150 },
  eisbach: { peak: 1, swing: -12, endX: -48 },
  bigsky: { peak: 2, swing: 16, endX: 62 },
  mondhorn: { peak: 3, swing: -14, endX: 168 },
  bigair: { peak: 4, swing: 6, endX: -272 },
};

const LAKE = { x: -205, z: 95, r: 55 };

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Höhe des Geländes */
function terrainH(x, z) {
  // Talboden vorne, Hang steigt nach hinten an
  let h = 46 * smooth(110, -150, z);
  // Gipfel: spitze Kegel mit weichem Fuss
  for (const p of PEAKS) {
    const dx = (x - p.x) / p.sx;
    const dz = (z - p.z) / p.sz;
    const r = Math.sqrt(dx * dx + dz * dz);
    h = Math.max(h, h * 0.4 + p.h * Math.exp(-Math.pow(r, 1.35) * 1.6));
  }
  // Grate und Rinnen
  h += Math.sin(x * 0.045 + z * 0.02) * 4 + Math.sin(x * 0.11 - z * 0.07) * 2.2 + Math.cos(z * 0.09 + x * 0.03) * 2.5;
  // See vorne links
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = Math.min(h, h * smooth(LAKE.r * 0.7, LAKE.r * 1.25, dl) - 3 * (1 - smooth(LAKE.r * 0.6, LAKE.r, dl)));
  return h;
}

// Rechteck des Dioramas (fein aufgelöstes Gelände); ausserhalb liegt das Umland
const INNER = { x0: -300, x1: 300, z0: -255, z1: 185 };

/** Umland rund ums Diorama: Hügel und Vorberge, die bis zu den Ketten ansteigen */
function outerH(x, z) {
  const ex = Math.max(INNER.x0 - x, x - INNER.x1, 0);
  const ez = Math.max(INNER.z0 - z, z - INNER.z1, 0);
  const e = Math.hypot(ex, ez);
  const n = Math.sin(x * 0.012 + z * 0.008) * 0.5 + Math.sin(x * 0.031 - z * 0.017) * 0.3 + Math.cos(z * 0.021 + x * 0.006) * 0.2;
  // hinten steigen die Vorberge an, vorne bleibt das Tal flach
  const back = smooth(INNER.z1, INNER.z0 - 60, z);
  let h = terrainH(x, z) + e * (0.08 + 0.28 * back) * (0.75 + 0.45 * n) + n * 5 * smooth(0, 60, e);
  // innerhalb des Dioramas knapp darunter (unsichtbar)
  if (e === 0) {
    const inside = Math.min(x - INNER.x0, INNER.x1 - x, z - INNER.z0, INNER.z1 - z);
    h -= 3 * smooth(0, 12, inside);
  }
  return h;
}

/** Pistenverlauf einer Line: vom Gipfel bis ins Tal */
function linePath(id) {
  const L = LINE_LAYOUT[id];
  const p = PEAKS[L.peak];
  const pts = [];
  const z0 = p.z + p.sz * 0.42;
  const z1 = 92;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = THREE.MathUtils.lerp(p.x, L.endX, t) + Math.sin(t * Math.PI * 1.6) * L.swing;
    const z = THREE.MathUtils.lerp(z0, z1, t);
    pts.push(new THREE.Vector3(x, terrainH(x, z) + 0.4, z));
  }
  return pts;
}

/** Punkt + Richtung auf einem Pfad bei Anteil t (0..1) */
function along(pts, t) {
  const f = Math.min(pts.length - 1.001, t * (pts.length - 1));
  const i = Math.floor(f);
  const a = pts[i];
  const b = pts[i + 1];
  const pos = a.clone().lerp(b, f - i);
  const dir = b.clone().sub(a).normalize();
  return { pos, dir };
}

function circleTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ParkMap3D {
  /**
   * @param {HTMLElement} container  #park-map (Canvas wird eingefügt, Pins liegen darüber)
   * @param {Array} lines            LINES aus lines.js
   */
  constructor(container, lines) {
    this.container = container;
    this.lines = lines;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map__canvas';
    container.prepend(this.canvas);

    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xdfe3f3, 900, 2600);
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 4000);
    this.target = new THREE.Vector3(0, 30, -30);
    this.lookX = 0;

    // Licht
    this.hemi = new THREE.HemisphereLight(0xd9e2ff, 0xb8b6d8, 1.1);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    this.sun.position.set(-180, 260, 160);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -320; sc.right = 320; sc.top = 260; sc.bottom = -260; sc.near = 10; sc.far = 900;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.hemi, this.sun);

    this._buildSky();
    this._buildTerrain();
    this._buildFarRange();
    this._buildLake();
    this.lineObjs = {};
    for (const line of lines) this._buildLine(line);
    this._buildTrees();
    this.t = 0;
    this.selected = lines[0].id;
    this._w = 0;
    this._h = 0;
  }

  // ------------------------------------------------------------------------
  // Gelände
  // ------------------------------------------------------------------------

  _buildTerrain() {
    const W = 620;
    const D = 460;
    const geo = new THREE.PlaneGeometry(W, D, 150, 115);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -35);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, terrainH(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    // Farbe: Schnee, in Steilhängen Fels, unten im Tal etwas wärmer
    const cols = new Float32Array(pos.count * 3);
    const snow = new THREE.Color(0xf7f6f3);
    const shade = new THREE.Color(0xdcdcf0);
    const rock = new THREE.Color(0x8b8fae);
    const n = geo.attributes.normal;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const steep = 1 - n.getY(i);
      const y = pos.getY(i);
      c.copy(snow).lerp(shade, smooth(0.1, 0.35, steep) * 0.6);
      if (steep > 0.42 && y > 40) c.lerp(rock, smooth(0.42, 0.6, steep));
      cols.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.scene.add(mesh);

    // Umland (gröber), damit das Diorama nicht in der Luft hängt
    const og = new THREE.PlaneGeometry(3600, 1500, 240, 100);
    og.rotateX(-Math.PI / 2);
    og.translate(0, 0, -100);
    const op = og.attributes.position;
    for (let i = 0; i < op.count; i++) op.setY(i, outerH(op.getX(i), op.getZ(i)));
    og.computeVertexNormals();
    const on = og.attributes.normal;
    const oc = new Float32Array(op.count * 3);
    for (let i = 0; i < op.count; i++) {
      const steep = 1 - on.getY(i);
      c.copy(snow).lerp(shade, smooth(0.08, 0.3, steep) * 0.7);
      if (steep > 0.4) c.lerp(rock, smooth(0.4, 0.6, steep) * 0.8);
      oc.set([c.r, c.g, c.b], i * 3);
    }
    og.setAttribute('color', new THREE.BufferAttribute(oc, 3));
    const outer = new THREE.Mesh(og, mesh.material);
    outer.receiveShadow = true;
    this.scene.add(outer);
  }

  _buildSky() {
    // Himmelskuppel mit Verlauf in den Farben der Stimmung, nachts mit Sternen
    this.skyUni = {
      top: { value: new THREE.Color(0x6f8fd0) },
      horizon: { value: new THREE.Color(0xe6e2f2) },
      bottom: { value: new THREE.Color(0xf2efe8) },
      glow: { value: new THREE.Color(0xfff0dc) },
      stars: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUni,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top, horizon, bottom, glow;
        uniform float stars;
        varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
          float y = vDir.y;
          vec3 c = mix(horizon, top, smoothstep(0.02, 0.55, y));
          c = mix(c, bottom, smoothstep(0.02, -0.15, y));
          // warmer Schein über dem Horizont hinter den Bergen
          c += glow * 0.22 * exp(-abs(y - 0.06) * 9.0);
          if (stars > 0.0) {
            vec3 q = floor(vDir * 260.0);
            float h = hash(q);
            float s = step(0.9965, h) * smoothstep(0.08, 0.35, y);
            c += vec3(s * stars * (0.5 + 0.5 * hash(q + 3.1)));
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1900, 32, 16), mat);
    sky.renderOrder = -10;
    this.sky = sky;
    this.scene.add(sky);
  }

  _buildFarRange() {
    // Mehrere gezackte Bergketten hintereinander, mit Schnee auf den Graten.
    // Je weiter hinten, desto höher und desto mehr im Dunst (Luftperspektive).
    // Kein Szenen-Nebel: der Dunst wird pro Kette im Shader beigemischt.
    this.rangeMats = [];
    const LAYERS = [
      { z: -330, depth: 150, base: 70, amp: 120, width: 1500, seed: 11, haze: 0.06 },
      { z: -500, depth: 200, base: 110, amp: 190, width: 2100, seed: 23, haze: 0.2 },
      { z: -760, depth: 260, base: 130, amp: 220, width: 2900, seed: 37, haze: 0.36 },
      { z: -1080, depth: 300, base: 120, amp: 240, width: 3600, seed: 51, haze: 0.5 },
    ];
    const snow = new THREE.Color(0xf7f7fb);
    const snowShade = new THREE.Color(0xd5d8ee);
    const rock = new THREE.Color(0x6d7190);
    const c = new THREE.Color();
    for (const L of LAYERS) {
      const r = rng(L.seed);
      // Grat: einige Gipfel unterschiedlicher Höhe + feine Zacken
      const peaks = [];
      for (let x = -L.width / 2; x < L.width / 2; x += 70 + r() * 110) {
        peaks.push({ x, h: 0.35 + r() * 0.65, w: 50 + r() * 90 });
      }
      const ph1 = r() * 10;
      const ph2 = r() * 10;
      const ridge = (x) => {
        let h = 0;
        for (const p of peaks) {
          const t = Math.abs(x - p.x) / p.w;
          h = Math.max(h, p.h * Math.max(0, 1 - Math.pow(t, 0.85)));
        }
        const jag = 1 - Math.abs(Math.sin(x * 0.031 + ph1));
        const jag2 = 1 - Math.abs(Math.sin(x * 0.083 + ph2));
        return L.base + L.amp * (h * 0.85 + jag * 0.1 + jag2 * 0.05);
      };
      const nx = Math.round(L.width / 9);
      const nz = 18;
      const geo = new THREE.PlaneGeometry(L.width, L.depth, nx, nz);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        // Querschnitt: Grat in der Mitte, Flanken nach vorne und hinten
        const q = Math.abs(z) / (L.depth / 2);
        const fall = Math.pow(Math.max(0, 1 - q), 1.25);
        const wob = Math.sin(x * 0.05 + z * 0.09 + L.seed) * 6 + Math.sin(x * 0.13 - z * 0.05) * 3;
        pos.setY(i, Math.max(-20, ridge(x + z * 0.35) * fall + wob * fall - 25));
      }
      geo.computeVertexNormals();
      const nrm = geo.attributes.normal;
      const cols = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const steep = 1 - nrm.getY(i);
        const line = L.base * 0.55 + Math.sin(pos.getX(i) * 0.04) * 12; // Schneegrenze
        c.copy(rock);
        if (y > line) c.copy(snow).lerp(snowShade, smooth(0.2, 0.55, steep));
        if (steep > 0.55) c.lerp(rock, smooth(0.55, 0.75, steep) * 0.85);
        cols.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, fog: false });
      const uni = { hazeColor: { value: new THREE.Color(0xdfe3f3) }, haze: { value: L.haze } };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uni);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 hazeColor;\nuniform float haze;')
          .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, haze);');
      };
      mat.customProgramCacheKey = () => 'range';
      this.rangeMats.push({ uni, base: L.haze });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, 0, L.z);
      m.receiveShadow = false;
      this.scene.add(m);
    }

    // Wolkenbänder zwischen den Ketten, ziehen langsam seitwärts
    const cloudTex = circleTexture((g) => {
      const r = rng(5);
      for (let i = 0; i < 9; i++) {
        const x = 24 + r() * 80;
        const y = 58 + r() * 22;
        const rad = 16 + r() * 22;
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, 'rgba(255,255,255,0.9)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
      }
    });
    this.clouds = [];
    const r = rng(91);
    this.cloudMat = new THREE.SpriteMaterial({ map: cloudTex, fog: false, transparent: true, depthWrite: false, opacity: 0.5 });
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(this.cloudMat);
      const sz = 120 + r() * 160;
      s.scale.set(sz * 1.8, sz * 0.7, 1);
      const z = -380 - r() * 520;
      s.position.set(-1100 + r() * 2200, 150 + r() * 160 + (-z - 380) * 0.18, z);
      this.clouds.push({ s, speed: 3 + r() * 5 });
      this.scene.add(s);
    }
  }

  _buildLake() {
    const geo = new THREE.CircleGeometry(LAKE.r * 1.05, 40);
    geo.rotateX(-Math.PI / 2);
    const lake = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x7cc3d6, roughness: 0.15, metalness: 0.1 }));
    lake.position.set(LAKE.x, -0.6, LAKE.z);
    this.scene.add(lake);
  }

  // ------------------------------------------------------------------------
  // Lines: Piste, Features, Lift, Hütten, Sonne/Mond
  // ------------------------------------------------------------------------

  _buildLine(line) {
    const mood = MOODS[line.mood];
    const accent = new THREE.Color(mood.ui.a);
    const group = new THREE.Group();
    const pts = linePath(line.id);

    // Präparierte Piste als Band, Ränder in der Farbe des Parks
    const ribbon = (half, offset, yLift) => {
      const p = [];
      const idx = [];
      for (let i = 0; i < pts.length; i++) {
        const { dir } = along(pts, i / (pts.length - 1));
        const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
        for (const s of [-1, 1]) {
          const q = pts[i].clone().addScaledVector(side, offset + s * half);
          q.y = terrainH(q.x, q.z) + yLift;
          p.push(q.x, q.y, q.z);
        }
        if (i > 0) {
          const a = (i - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const piste = new THREE.Mesh(ribbon(7, 0, 0.35), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide }));
    piste.receiveShadow = true;
    const edgeMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.15, side: THREE.DoubleSide });
    const edges = [ribbon(0.8, -7.6, 0.4), ribbon(0.8, 7.6, 0.4)].map((g) => new THREE.Mesh(g, edgeMat));
    group.add(piste, ...edges);

    // Features in Miniatur an ihrer Stelle entlang der Piste
    // Kicker in einem kühlen Ton, damit sie sich vom Schnee abheben
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xc9d4ee, roughness: 0.75, flatShading: true });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x2d3036, roughness: 0.35, metalness: 0.6 });
    const boxMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 });
    for (const f of line.features) {
      const d = f.type === 'kicker' ? f.lip : f.start + f.length / 2;
      const { pos, dir } = along(pts, 0.06 + 0.86 * (d / line.finish));
      const yaw = Math.atan2(dir.x, dir.z);
      const holder = new THREE.Group();
      holder.position.copy(pos);
      holder.rotation.order = 'YXZ';
      holder.rotation.set(Math.asin(-dir.y), yaw, 0); // dem Hang folgen
      if (f.type === 'kicker') {
        const s = 1.2 + f.height * 0.3;     // grössere Kicker sind grösser
        // Absprung als Keil, dahinter Tisch, Knuckle-Linie in Parkfarbe
        const ramp = new THREE.Shape();
        ramp.moveTo(-3.2 * s, 0);
        ramp.lineTo(0, 1.9 * s);
        ramp.lineTo(0.2 * s, 0);
        const rampGeo = new THREE.ExtrudeGeometry(ramp, { depth: 4.6 * s, bevelEnabled: false });
        rampGeo.translate(0, 0, -2.3 * s);
        rampGeo.rotateY(-Math.PI / 2); // Keil steigt in Fahrtrichtung zur Kante an
        const rm = new THREE.Mesh(rampGeo, snowMat);
        rm.position.z = -1.2 * s;
        const table = new THREE.Mesh(new THREE.BoxGeometry(5.2 * s, 1.5 * s, 4.2 * s), snowMat);
        table.position.set(0, 0.5 * s, 2.0 * s);
        const dye = new THREE.Mesh(new THREE.BoxGeometry(5.3 * s, 0.2, 0.9), boxMat);
        dye.position.set(0, 1.27 * s, 4.1 * s);
        for (const m of [rm, table]) { m.castShadow = true; m.receiveShadow = true; }
        holder.add(rm, table, dye);
      } else if (f.type === 'rail') {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 12), metalMat);
        rail.position.y = 2.6;
        rail.rotation.x = (f.drop || 0) * 0.08;
        holder.add(rail);
        for (const z of [-4.5, 4.5]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.6, 0.5), metalMat);
          leg.position.set(0, 1.3, z);
          holder.add(leg);
        }
        rail.castShadow = true;
      } else if (f.type === 'tube') {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 12, 14), boxMat);
        t.rotation.x = Math.PI / 2;
        t.position.y = 1.6;
        t.castShadow = true;
        holder.add(t);
      } else {
        const box = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 13), boxMat);
        box.position.y = 1.1;
        box.rotation.x = (f.drop || 0) * 0.08;
        box.castShadow = true;
        holder.add(box);
      }
      group.add(holder);
    }

    // Sessellift neben der Piste: Stützen, Seil, fahrende Sessel, Stationen
    const L = LINE_LAYOUT[line.id];
    const liftSide = L.swing > 0 ? -1 : 1;
    const bottom = pts[pts.length - 1].clone().add(new THREE.Vector3(liftSide * 16, 0, -6));
    const top = pts[2].clone().add(new THREE.Vector3(liftSide * 12, 0, 4));
    bottom.y = terrainH(bottom.x, bottom.z);
    top.y = terrainH(top.x, top.z);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.45, metalness: 0.5 });
    // Masten auf dem Gelände, Höhen so, dass das Seil nirgends im Hang steckt
    const towers = 14;
    const posts = [];
    for (let i = 0; i <= towers; i++) {
      const p = bottom.clone().lerp(top, i / towers);
      p.y = terrainH(p.x, p.z);
      posts.push({ p, h: i === 0 || i === towers ? 4 : 6 });
    }
    for (let it = 0; it < 10; it++) {
      for (let i = 0; i < towers; i++) {
        const A = posts[i];
        const B = posts[i + 1];
        for (let k = 1; k < 8; k++) {
          const t = k / 8;
          const x = A.p.x + (B.p.x - A.p.x) * t;
          const z = A.p.z + (B.p.z - A.p.z) * t;
          const cable = (A.p.y + A.h) * (1 - t) + (B.p.y + B.h) * t;
          const def = terrainH(x, z) + 3.5 - cable;
          if (def > 0) {
            if (i > 0) A.h += def * (1 - t) + 0.1;
            if (i + 1 < towers) B.h += def * t + 0.1;
          }
        }
      }
    }
    const cable = [];
    posts.forEach(({ p, h }, i) => {
      if (i > 0 && i < towers) {
        const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, h, 8), towerMat);
        tw.position.set(p.x, p.y + h / 2, p.z);
        tw.castShadow = true;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 0.25), towerMat);
        arm.position.set(p.x, p.y + h, p.z);
        arm.lookAt(top.x, p.y + h, top.z);
        arm.rotateY(Math.PI / 2);
        group.add(tw, arm);
      }
      cable.push(new THREE.Vector3(p.x, p.y + h - 0.3, p.z));
    });
    // gerade Seilabschnitte zwischen den Masten (kein Überschwingen wie bei einer Spline)
    const cableCurve = new THREE.CurvePath();
    for (let i = 1; i < cable.length; i++) cableCurve.add(new THREE.LineCurve3(cable[i - 1], cable[i]));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(cable), new THREE.LineBasicMaterial({ color: 0x2a2a30 })));
    const chairMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
    const chairs = [];
    for (let i = 0; i < 10; i++) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 0.9), chairMat);
      ch.castShadow = true;
      group.add(ch);
      chairs.push({ mesh: ch, u: i / 10 });
    }
    // Stationen: Plattform und flache weisse Haube in der Parkfarbe abgesetzt
    const platMat = new THREE.MeshStandardMaterial({ color: 0xb4b3ad, roughness: 0.9 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0xf2f3f5, roughness: 0.4 });
    for (const p of [bottom, top]) {
      const plat = new THREE.Mesh(new THREE.BoxGeometry(7, 1.2, 9), platMat);
      plat.position.set(p.x, p.y + 0.3, p.z);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(6, 1.6, 7), hoodMat);
      hood.position.set(p.x, p.y + 4.6, p.z);
      const band = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.4, 7.1), chairMat);
      band.position.set(p.x, p.y + 3.9, p.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 3.6, 8), towerMat);
      post.position.set(p.x, p.y + 2, p.z);
      for (const m of [plat, hood, post]) m.castShadow = true;
      group.add(plat, hood, band, post);
    }


    this.scene.add(group);
    this.lineObjs[line.id] = {
      group, pts, edgeMat, chairs, cableCurve, accent,
      anchor: pts[0].clone().add(new THREE.Vector3(0, 16, 0)),
    };
  }

  _buildTrees() {
    // Tannen: Kegel + Schneekappe, per Instancing
    const parts = [];
    const col = (geo, c) => {
      const a = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return geo;
    };
    const pine = new THREE.Color(0x1f3b2e);
    const trunk = new THREE.CylinderGeometry(0.4, 0.5, 2, 5);
    trunk.translate(0, 1, 0);
    parts.push(col(trunk, new THREE.Color(0x2a2522)));
    const c1 = new THREE.ConeGeometry(3, 7, 7);
    c1.translate(0, 5.5, 0);
    parts.push(col(c1, pine));
    const cap = new THREE.ConeGeometry(1.6, 2.6, 7);
    cap.translate(0, 8, 0);
    parts.push(col(cap, new THREE.Color(0xf5f6fb)));
    const geo = mergeSimple(parts);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
    const r = rng(9);
    const spots = [];
    const tooClose = (x, z) => Object.values(this.lineObjs).some((o) => o.pts.some((p) => Math.abs(p.x - x) < 15 && Math.abs(p.z - z) < 12));
    for (let i = 0; i < 4200 && spots.length < 1300; i++) {
      const x = -300 + r() * 600;
      const z = -200 + r() * 330;
      const h = terrainH(x, z);
      if (h < 2 || h > 75) continue;
      const slope = Math.abs(terrainH(x + 2, z) - terrainH(x - 2, z)) + Math.abs(terrainH(x, z + 2) - terrainH(x, z - 2));
      if (slope > 5.5) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.1) continue;
      if (tooClose(x, z)) continue;
      // Gruppen: lieber dort, wo schon Bäume stehen
      if (r() < 0.35 && !spots.some((s) => Math.abs(s[0] - x) < 18 && Math.abs(s[1] - z) < 18) && spots.length > 30) continue;
      spots.push([x, z, h, 0.7 + r() * 0.7]);
    }
    // Wald im Umland: grössere Gruppen an den sanften Hängen
    const inner = spots.length;
    for (let i = 0; i < 9000 && spots.length < inner + 2200; i++) {
      const x = -1400 + r() * 2800;
      const z = -330 + r() * 700;
      if (x > INNER.x0 - 4 && x < INNER.x1 + 4 && z > INNER.z0 - 4 && z < INNER.z1 + 4) continue;
      const h = outerH(x, z);
      const slope = Math.abs(outerH(x + 3, z) - outerH(x - 3, z)) + Math.abs(outerH(x, z + 3) - outerH(x, z - 3));
      if (slope > 7 || h > 150) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.1) continue;
      // Waldflecken über ein grobes Muster
      if (Math.sin(x * 0.02) * Math.cos(z * 0.025) + Math.sin(x * 0.007 + z * 0.01) * 0.6 < 0.15) continue;
      spots.push([x, z, h, 1 + r() * 1.1]);
    }
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    spots.forEach(([x, z, h, s], i) => {
      m.compose(new THREE.Vector3(x, h - 0.3, z), q, new THREE.Vector3(s, s * (0.9 + (i % 5) * 0.06), s));
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    this.scene.add(inst);
  }

  // ------------------------------------------------------------------------
  // Auswahl + Darstellung
  // ------------------------------------------------------------------------

  select(id) {
    // eigene / Community-Parks liegen nicht auf dem Bergmodell
    if (this.lineObjs[id]) this.selected = id;
  }

  /** Pro Frame, solange die Parkauswahl sichtbar ist. pins: Map id → Element */
  render(dt, pins) {
    // Grösse vom Canvas selbst (auf dem Handy liegt er fest hinter der Liste)
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      // Hochkant: weiter weg, damit alle vier Gipfel ins Bild passen
      this.camera.fov = w / h < 1 ? 44 : 32;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;

    // Licht und Dunst halb in Richtung der Stimmung des gewählten Parks
    const mood = MOODS[this.lines.find((l) => l.id === this.selected).mood];
    const k = 1 - Math.exp(-dt * 3);
    this.sun.color.lerp(new THREE.Color(mood.sun.color).lerp(new THREE.Color(0xffffff), 0.45), k);
    this.hemi.color.lerp(new THREE.Color(mood.hemi.sky).lerp(new THREE.Color(0xffffff), 0.35), k);
    this.hemi.intensity += ((mood.sky.moon ? 0.75 : 1.1) - this.hemi.intensity) * k;
    this.sun.intensity += ((mood.sky.moon ? 1.1 : 2.4) - this.sun.intensity) * k;
    this.scene.fog.color.lerp(new THREE.Color(mood.fog.color).lerp(new THREE.Color(0xe6e8f4), 0.5), k);
    // Himmel und Dunst der hinteren Ketten
    const night = mood.sky.moon || mood.sky.stars > 1;
    const u = this.skyUni;
    u.top.value.lerp(new THREE.Color(mood.sky.top).lerp(new THREE.Color(0xffffff), night ? 0.05 : 0.18), k);
    u.horizon.value.lerp(new THREE.Color(mood.sky.horizon).lerp(new THREE.Color(0xffffff), night ? 0.1 : 0.3), k);
    u.bottom.value.lerp(new THREE.Color(mood.fog.color).lerp(new THREE.Color(0xffffff), night ? 0.15 : 0.45), k);
    u.glow.value.lerp(new THREE.Color(mood.sky.glow), k);
    u.stars.value += ((mood.sky.stars ? Math.min(1, mood.sky.stars * 0.5) : 0) - u.stars.value) * k;
    const haze = new THREE.Color(mood.sky.horizon).lerp(new THREE.Color(mood.fog.color), 0.5).lerp(new THREE.Color(0xffffff), night ? 0.05 : 0.25);
    for (const m of this.rangeMats) m.uni.hazeColor.value.lerp(haze, k);
    this.cloudMat.color.lerp(night ? new THREE.Color(0x56608e) : new THREE.Color(mood.sky.glow).lerp(new THREE.Color(0xffffff), 0.6), k);
    for (const cl of this.clouds) {
      cl.s.position.x += cl.speed * dt;
      if (cl.s.position.x > 1200) cl.s.position.x -= 2400;
    }

    // Kamera: leichtes Schweben, fährt etwas näher an die gewählte Line
    const sel = this.lineObjs[this.selected];
    const mid = sel.pts[Math.floor(sel.pts.length * 0.45)];
    // nur ein leichter Schwenk zum gewählten Park (Bild bleibt ruhig)
    this.lookX += (mid.x * 0.07 - this.lookX) * (1 - Math.exp(-dt * 1.5));
    const portrait = w / h < 1;
    const dist = portrait ? 1.35 : 1.0;
    this.camera.position.set(this.lookX * 0.55 + Math.sin(this.t * 0.12) * 4, 330 * dist, 690 * dist);
    this.target.set(this.lookX * 0.9, 100, -60);
    this.camera.lookAt(this.target);
    // Breitbild: rechts liegt das Info-Panel → Bildmitte nach links schieben,
    // damit keine Piste darunter verschwindet
    const panel = portrait ? 0 : Math.min(420, w * 0.34) * 0.5;
    if (panel !== this._panelShift) {
      this._panelShift = panel;
      if (panel) this.camera.setViewOffset(w, h, panel, 0, w, h);
      else this.camera.clearViewOffset();
    }

    // Gewählte Line leuchtet, Sessel fahren
    for (const [id, o] of Object.entries(this.lineObjs)) {
      const on = id === this.selected;
      o.edgeMat.emissiveIntensity = on ? 0.55 + Math.sin(this.t * 4) * 0.25 : 0.12;
      for (const ch of o.chairs) {
        ch.u = (ch.u + dt * 0.02) % 1;
        const p = o.cableCurve.getPointAt(ch.u);
        ch.mesh.position.set(p.x, p.y - 1.6, p.z);
      }
    }

    this.renderer.render(this.scene, this.camera);

    // Schilder an die Startpunkte der Lines heften
    const v = new THREE.Vector3();
    const boxes = [];
    for (const [id, el] of pins) {
      v.copy(this.lineObjs[id].anchor).project(this.camera);
      boxes.push({ id, el, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, w: el.offsetWidth * 1.04, h: el.offsetHeight * 1.04 });
    }
    // Schilder dürfen sich nicht überdecken: überlappende auseinanderschieben
    // (das gewählte bleibt an seinem Punkt, die anderen weichen nach oben aus)
    for (let it = 0; it < 8; it++) {
      let moved = false;
      for (const a of boxes) {
        for (const b of boxes) {
          if (a === b) continue;
          const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
          const oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
          if (ox <= 0 || oy <= 0) continue;
          const mover = b.id === this.selected ? a : a.id === this.selected ? b : (a.y < b.y ? a : b);
          const other = mover === a ? b : a;
          mover.y += (mover.y <= other.y ? -1 : 1) * (oy + 2);
          moved = true;
        }
      }
      if (!moved) break;
    }
    for (const bx of boxes) {
      // nie über den Rand hinaus (Park ganz links/rechts im Bild)
      bx.x = Math.min(w - bx.w / 2 - 8, Math.max(bx.w / 2 + 8, bx.x));
      bx.y = Math.min(h - bx.h / 2 - 8, Math.max(bx.h / 2 + 8, bx.y));
      // weich nachziehen, damit die Schilder nicht springen
      const p = bx.el._pos || (bx.el._pos = { x: bx.x, y: bx.y });
      p.x += (bx.x - p.x) * Math.min(1, dt * 10);
      p.y += (bx.y - p.y) * Math.min(1, dt * 10);
      bx.el.style.left = `${p.x}px`;
      bx.el.style.top = `${p.y}px`;
    }
  }
}

/** Einfaches Zusammenführen nicht-indizierter Geometrien gleicher Attribute */
function mergeSimple(geos) {
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = list.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
