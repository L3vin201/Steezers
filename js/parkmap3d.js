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
];

// Je Line: Gipfel, an dem sie startet, und seitliche Schwingung der Piste
const LINE_LAYOUT = {
  grauhorn: { peak: 0, swing: 14, endX: -150 },
  eisbach: { peak: 1, swing: -12, endX: -48 },
  bigsky: { peak: 2, swing: 16, endX: 62 },
  mondhorn: { peak: 3, swing: -14, endX: 168 },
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
    this.scene.fog = new THREE.Fog(0xdfe3f3, 600, 1200);
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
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
  }

  _buildFarRange() {
    // Hintere Bergkette im Dunst
    const r = rng(77);
    const mat = new THREE.MeshStandardMaterial({ color: 0xd9dbef, roughness: 1, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const h = 70 + r() * 80;
      const geo = new THREE.ConeGeometry(70 + r() * 50, h, 5 + Math.floor(r() * 3));
      const m = new THREE.Mesh(geo, mat);
      m.position.set(-520 + i * 68 + r() * 30, h / 2 - 10, -400 - r() * 90);
      m.rotation.y = r() * Math.PI;
      this.scene.add(m);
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
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x3a3d47, roughness: 0.5, metalness: 0.4 });
    const towers = 8;
    const cable = [];
    for (let i = 0; i <= towers; i++) {
      const p = bottom.clone().lerp(top, i / towers);
      p.y = terrainH(p.x, p.z);
      const h = 9;
      const tw = new THREE.Mesh(new THREE.BoxGeometry(0.6, h, 0.6), towerMat);
      tw.position.set(p.x, p.y + h / 2, p.z);
      tw.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(4, 0.4, 0.4), towerMat);
      arm.position.set(p.x, p.y + h, p.z);
      arm.lookAt(top.x, p.y + h, top.z);
      arm.rotateY(Math.PI / 2);
      group.add(tw, arm);
      cable.push(new THREE.Vector3(p.x, p.y + h - 0.4, p.z));
    }
    const cableCurve = new THREE.CatmullRomCurve3(cable);
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(cableCurve.getPoints(80)), new THREE.LineBasicMaterial({ color: 0x2a2a30 })));
    const chairMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
    const chairs = [];
    for (let i = 0; i < 10; i++) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.2), chairMat);
      ch.castShadow = true;
      group.add(ch);
      chairs.push({ mesh: ch, u: i / 10 });
    }
    const hutMat = new THREE.MeshStandardMaterial({ color: 0x3b3f4c, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xff4f1f, roughness: 0.7, flatShading: true });
    for (const p of [bottom, top]) {
      const hut = new THREE.Mesh(new THREE.BoxGeometry(8, 4.5, 6), hutMat);
      hut.position.set(p.x, p.y + 2.2, p.z);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 3, 4), roofMat);
      roof.position.set(p.x, p.y + 6, p.z);
      roof.rotation.y = Math.PI / 4;
      for (const m of [hut, roof]) m.castShadow = true;
      group.add(hut, roof);
    }

    // Sonne bzw. Mond über dem Gipfel in den Farben der Stimmung
    const peak = PEAKS[L.peak];
    const orbTex = circleTexture((g) => {
      if (mood.sky.moon || mood.sky.stars) {
        g.fillStyle = '#F4F6FF';
        g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2); g.fill();
        g.fillStyle = mood.sky.moon ? '#D5DBF2' : `#${mood.sky.mid.toString(16).padStart(6, '0')}`;
        if (mood.sky.moon) {
          for (const [x, y, rr] of [[48, 52, 10], [80, 74, 7], [70, 40, 5]]) { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); }
        } else {
          g.beginPath(); g.arc(86, 50, 40, 0, Math.PI * 2); g.fill();
        }
      } else {
        const grad = g.createRadialGradient(64, 64, 20, 64, 64, 64);
        const c = `#${mood.sky.glow.toString(16).padStart(6, '0')}`;
        grad.addColorStop(0, c);
        grad.addColorStop(0.6, c);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
      }
    });
    const orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, fog: false, transparent: true }));
    orb.scale.set(26, 26, 1);
    orb.position.set(peak.x + 38, peak.h + 62, peak.z - 30);
    group.add(orb);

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
    this.selected = id;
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

    // Kamera: leichtes Schweben, schaut etwas zur gewählten Line
    const sel = this.lineObjs[this.selected];
    this.lookX += (sel.pts[0].x * 0.35 - this.lookX) * k;
    const portrait = w / h < 1;
    const dist = portrait ? 1.35 : 1;
    this.camera.position.set(this.lookX * 0.5 + Math.sin(this.t * 0.12) * 10, 330 * dist, 610 * dist);
    this.target.set(this.lookX * 0.8, 46, -70);
    this.camera.lookAt(this.target);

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
    for (const [id, el] of pins) {
      v.copy(this.lineObjs[id].anchor).project(this.camera);
      el.style.left = `${((v.x + 1) / 2) * w}px`;
      el.style.top = `${((1 - v.y) / 2) * h}px`;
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
