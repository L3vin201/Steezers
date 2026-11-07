// ==========================================================================
// avatar.js – der eigene Fahrer im Hauptmenü
// Eigener kleiner Renderer mit transparentem Hintergrund, damit der Fahrer
// scharf bleibt, während die Park-Szene dahinter unscharf ist.
// Mit der Maus (oder dem Finger) lässt er sich drehen.
// ==========================================================================

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRider, basePose, applyPose, applyOutfit, syncRig, keepPolesAbove, polesBesideSkis, modelsVersion } from './player.js';
import { COLORS } from './park.js';
import { outfit } from './outfit.js';


/**
 * Unsichtbarer Boden unter dem Fahrer: zeigt nur den Schatten der Figur und
 * einen weichen Kontaktschatten (statt eines weissen Schneesockels).
 */
function softFloor(radius) {
  const g = new THREE.Group();
  const grad = (stops, w = 256, h = 256) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const gr = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const flat = (tex, w, d, y, opts = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, ...opts }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    g.add(m);
    return m;
  };
  // weicher Schneefleck, läuft nach aussen ins Bild aus
  flat(grad([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(245,248,255,0.95)'], [0.72, 'rgba(236,242,252,0.55)'], [1, 'rgba(230,238,252,0)']]), radius * 3.6, radius * 2.0, 0, { toneMapped: false });
  // Schatten der Figur (vom Licht)
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.4, 48), new THREE.ShadowMaterial({ opacity: 0.5 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  shadow.receiveShadow = true;
  g.add(shadow);
  // Kontaktschatten direkt unter den Ski
  flat(grad([[0, 'rgba(20,26,44,0.6)'], [0.5, 'rgba(20,26,44,0.28)'], [1, 'rgba(20,26,44,0)']], 128, 128), radius * 1.5, radius * 0.9, 0.004);
  return g;
}

export class Avatar {
  /** dist: Kameraabstand (kleiner = Fahrer grösser im Bild) */
  constructor(canvas, { dist = 5.2 } = {}) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    // Weiches Studiolicht als Umgebung: Brillenglas und Helm spiegeln
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.15 * dist / 5.2, dist);
    // Blick etwas höher: Fahrer steht unten im Bild (Ski nahe am unteren Rand)
    this.camera.lookAt(0, dist < 5.2 ? 0.96 : 0.98, 0);

    // Licht: warmes Führungslicht von vorne links, kühles Gegenlicht
    this.hemi = new THREE.HemisphereLight(COLORS.ice, COLORS.snow, 0.7);
    this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    this.key = key;
    key.position.set(-2.5, 4, 3.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -2;
    key.shadow.camera.right = 2;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -1;
    key.shadow.bias = -0.0005;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(COLORS.ice, 1.4);
    this.rim = rim;
    rim.position.set(3, 2.5, -3);
    this.scene.add(rim);

    // Kein Sockel mehr: nur ein weicher Schatten auf dem (unsichtbaren) Boden
    this.scene.add(softFloor(dist < 5.2 ? 0.75 : 1.1));

    // Fahrer
    this.rig = buildRider(outfit.get());
    this.rig.root.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
      if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.6;
    });
    outfit.subscribe((o) => applyOutfit(this.rig, o));
    this.scene.add(this.rig.root);
    this.pose = { ...basePose(), crouch: 0.05, lean: 0.05, lsx: 0.15, lsz: -0.18, lel: 0.35, rsx: 0.15, rsz: 0.18, rel: 0.35, poleOff: 0.55 };

    // Figur schaut in -Z: um 180° drehen, damit sie zur Kamera schaut, plus leicht schräg
    this.homeYaw = Math.PI - 0.45;
    this.yaw = this.homeYaw;
    this.yawVel = 0;
    this.dragging = false;
    this.t = 0;
    this._bindDrag();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Licht an die Stimmung des gewählten Parks anpassen (sanft, Fahrer bleibt gut lesbar) */
  setMood(mood) {
    const white = new THREE.Color(0xffffff);
    this.key.color.setHex(mood.sun.color).lerp(white, 0.45);
    this.hemi.color.setHex(mood.hemi.sky).lerp(white, 0.3);
    this.hemi.groundColor.setHex(mood.hemi.ground).lerp(white, 0.4);
    this.rim.color.setHex(mood.sky.horizon);
  }

  _bindDrag() {
    let lastX = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      lastX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.yaw += dx * 0.012;
      this.yawVel = dx * 0.6;
    });
    const stop = () => { this.dragging = false; };
    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this._w = this.canvas.clientWidth;
    this._h = this.canvas.clientHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Pro Frame aufrufen, solange der Home-Screen sichtbar ist */
  render(dt) {
    if (!this.canvas.clientWidth) return;
    // Canvas war evtl. versteckt (Locker) → Grösse bei Bedarf nachziehen
    if (this.canvas.clientWidth !== this._w || this.canvas.clientHeight !== this._h) this.resize();
    this.t += dt;
    // Nach dem Ziehen ausrollen, sonst langsam zurück in die Grundstellung pendeln
    if (!this.dragging) {
      this.yawVel *= Math.exp(-4 * dt);
      this.yaw += this.yawVel * dt * 0.02;
      if (Math.abs(this.yawVel) < 2) this.yaw += (this.homeYaw + Math.sin(this.t * 0.35) * 0.18 - this.yaw) * (1 - Math.exp(-dt * 0.8));
    }
    this.rig.root.rotation.y = this.yaw;

    // Ruhiges Atmen und leichtes Gewichtverlagern
    const p = this.pose;
    p.lean = 0.05 + Math.sin(this.t * 1.6) * 0.02;
    p.crouch = 0.06 + Math.sin(this.t * 0.8) * 0.02;
    p.twist = Math.sin(this.t * 0.45) * 0.08;
    applyPose(this.rig, p);
    this.rig.head.rotation.y = Math.sin(this.t * 0.6) * 0.15;
    syncRig(this.rig);
    // Stockspitzen auf dem Podest aufsetzen, nicht hineinstecken (Oberkante y = 0)
    polesBesideSkis(this.rig, 0.3);
    keepPolesAbove(this.rig, 0.012);

    this.renderer.render(this.scene, this.camera);
  }
}

// ==========================================================================
// KeyArt – der eigene Fahrer im Sprung für den Ladebildschirm.
// Gleiches Modell und Outfit wie im Spiel, Licht in den Farben der Stimmung
// des gewählten Parks. Hintergrund ist eine gezeichnete Szene (CSS/SVG).
// ==========================================================================

export class KeyArt {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    this.camera.position.set(0, 1.3, 6.4);
    this.camera.lookAt(0, 1.15, 0);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.8);
    this.key = new THREE.DirectionalLight(0xffffff, 2.8);
    this.key.position.set(3, 3, 3);
    this.rim = new THREE.DirectionalLight(0xffffff, 2.2);
    this.rim.position.set(-3, 2, -3);
    this.scene.add(this.hemi, this.key, this.rim);

    this.rig = buildRider(outfit.get());
    this.rig.root.traverse((o) => {
      if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.5;
    });
    outfit.subscribe((o) => applyOutfit(this.rig, o));
    this.scene.add(this.rig.root);

    // Ruhige Sprung-Haltung: Knie leicht angezogen, Ski parallel, Arme offen
    this.pose = {
      ...basePose(), crouch: 0.32, tuckLegs: 0.4, lean: 0.3, twist: 0.1,
      lsx: 0.55, lsz: -0.75, lel: 0.35, rsx: 0.55, rsz: 0.75, rel: 0.35, legBack: 0, skiSplay: 0, skiPitch: 0.08,
    };
    this.t = 0;
  }

  /** Licht an die Stimmung des Parks anpassen */
  setMood(mood) {
    this.key.color.setHex(mood.sun.color);
    this.hemi.color.setHex(mood.hemi.sky);
    this.hemi.groundColor.setHex(mood.hemi.ground);
    this.rim.color.setHex(mood.sky.horizon);
  }

  render(dt) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w) return;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;
    // Langsames Schweben, als hinge er in der Luft
    const root = this.rig.root;
    root.rotation.y = 2.1 + Math.sin(this.t * 0.5) * 0.08;
    root.position.y = Math.sin(this.t * 1.1) * 0.04;
    this.rig.pivot.rotation.set(-0.12 + Math.sin(this.t * 0.7) * 0.02, 0, 0.12);
    applyPose(this.rig, this.pose);
    this.renderer.render(this.scene, this.camera);
  }
}

// ==========================================================================
// Lineup – Party-Lobby: alle Fahrer der Session nebeneinander in ihren Skins.
// Eigener Renderer (transparent). Namen + Status als HTML-Schilder darüber,
// die Position wird pro Frame aus 3D projiziert.
// ==========================================================================

const LINEUP_MAX = 8;

export class Lineup {
  constructor(canvas, labels) {
    this.canvas = canvas;
    this.labels = labels;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

    this.hemi = new THREE.HemisphereLight(COLORS.ice, COLORS.snow, 0.75);
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    key.position.set(-3, 5, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 1024);
    Object.assign(key.shadow.camera, { left: -6, right: 6, top: 4, bottom: -2 });
    key.shadow.bias = -0.0005;
    this.key = key;
    const rim = new THREE.DirectionalLight(COLORS.ice, 1.3);
    rim.position.set(3, 2.5, -3);
    this.rim = rim;
    this.scene.add(this.hemi, key, rim);

    // gemeinsamer Boden: nur weicher Schatten (kein weisser Sockel)
    this.base = softFloor(1.2);
    this.scene.add(this.base);

    this.riders = new Map(); // id → { rig, key, pose, phase, label }
    this.t = 0;
  }

  setMood(mood) {
    const white = new THREE.Color(0xffffff);
    this.key.color.setHex(mood.sun.color).lerp(white, 0.45);
    this.hemi.color.setHex(mood.hemi.sky).lerp(white, 0.3);
    this.hemi.groundColor.setHex(mood.hemi.ground).lerp(white, 0.4);
    this.rim.color.setHex(mood.sky.horizon);
  }

  /** members: [{ id, name, outfit (ids), state, best, host, me }] */
  setMembers(members, resolve) {
    this._last = [members, resolve];
    // Modelle erst nach dem Aufbau fertig geladen: Fahrer neu bauen (sonst bleibt der Ersatz-Fahrer)
    const ver = modelsVersion();
    if (ver !== this._ver) {
      this._ver = ver;
      for (const r of this.riders.values()) { this.scene.remove(r.rig.root); r.label.remove(); }
      this.riders.clear();
    }
    const list = members.slice(0, LINEUP_MAX);
    const keep = new Set(list.map((m) => m.id));
    for (const [id, r] of this.riders) {
      if (keep.has(id)) continue;
      this.scene.remove(r.rig.root);
      r.label.remove();
      this.riders.delete(id);
    }
    // Bis 4 Fahrer eine Reihe, sonst zwei versetzte Reihen (wie ein Gruppenfoto).
    // Host vorne in der Mitte, die anderen abwechselnd links/rechts daneben.
    const n = list.length;
    const gap = 1.3;
    const front = n > 4 ? Math.ceil(n / 2) : n;
    const back = n - front;
    const centerOut = (k, count) => {
      // Platz k (0 = Mitte) → Index in der Reihe von links
      const order = [];
      for (let i = 0; i < count; i++) order.push(i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2));
      const min = Math.min(...order);
      const max = Math.max(...order);
      return order[k] - (min + max) / 2;
    };
    const shift = front === back ? gap * 0.25 : 0;
    this._span = Math.max(1, front) * gap; // gleich viele: Reihen gegeneinander versetzen
    const slots = [];
    for (let i = 0; i < n; i++) {
      if (i < front) slots.push({ x: centerOut(i, front) * gap - shift, z: 0, row: 0 });
      else slots.push({ x: centerOut(i - front, back) * gap + shift, z: -1.2, row: 1 });
    }
    this.rows = back ? 2 : 1;
    list.forEach((m, i) => {
      const outfitKey = JSON.stringify(m.outfit || {});
      let r = this.riders.get(m.id);
      if (r && r.key !== outfitKey) {
        this.scene.remove(r.rig.root);
        r.label.remove();
        this.riders.delete(m.id);
        r = null;
      }
      if (!r) {
        const rig = buildRider(resolve(m.outfit));
        rig.root.traverse((o) => {
          if (o.isMesh) o.castShadow = true;
          if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.6;
        });
        this.scene.add(rig.root);
        const label = document.createElement('div');
        label.className = 'lineup__tag';
        this.labels.appendChild(label);
        r = {
          rig, key: outfitKey, label, phase: Math.random() * 10, x: 0,
          pose: { ...basePose(), crouch: 0.05, lean: 0.05, lsx: 0.15, lsz: -0.18, lel: 0.35, rsx: 0.15, rsz: 0.18, rel: 0.35, poleOff: 0.55 },
        };
        r.x = slots[i].x;
        this.riders.set(m.id, r);
      }
      r.target = slots[i].x;
      r.z = slots[i].z;
      r.row = slots[i].row;
      const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      r.label.className = `lineup__tag${m.me ? ' is-me' : ''}${m.state !== 'lobby' ? ' is-riding' : ''}${n > 4 ? ' is-small' : ''}${r.row ? ' is-back' : ''}`;
      r.label.innerHTML = `<b>${esc(m.name)}</b><span class="mono">${m.host ? 'Host · ' : ''}${m.away ? 'Reconnecting …' : m.state === 'riding' ? 'Riding' : m.state === 'paused' ? 'Paused' : 'Lobby'}</span>`;
    });
    // Kamera und Sockel an die Anzahl anpassen
    const span = Math.max(1, front) * gap;
    this.base.scale.set(Math.max(0.7, span * 0.6), 1, back ? 1.5 : 0.85);
    this.base.position.z = back ? -0.5 : 0;
    this._dist = 5.6 + span * 1.05 + (back ? 0.8 : 0);
  }

  render(dt) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w) return;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;
    if (this._last && modelsVersion() !== this._ver) this.setMembers(...this._last);
    // Kamera: so weit weg, dass alle ins Bild passen (auch im Hochformat)
    // so nah, dass die Gruppe die Fläche füllt (Breite und Höhe)
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfW = (this._span || 1.3) / 2 + 0.75;
    const halfH = this.rows === 2 ? 1.75 : 1.45;
    const d = Math.max(halfW / (tv * this.camera.aspect), halfH / tv) + (this.rows === 2 ? 0.5 : 0);
    // zwei Reihen: Kamera etwas höher, damit die hintere Reihe über die vordere schaut
    const two = this.rows === 2;
    this.camera.position.set(Math.sin(this.t * 0.15) * 0.4, 1.1 + d * 0.1 + (two ? 0.9 : 0), d);
    this.camera.lookAt(0, two ? 0.9 : 1.0, two ? -0.5 : 0);
    const v = new THREE.Vector3();
    // Schmaler Bildschirm (Handy): Schilder würden sich überdecken → ausblenden,
    // die Namen stehen dann im Live-Board darunter
    if (this.riders.size > 1) {
      const a = v.set(0, 1.98, 0).project(this.camera).x;
      const b = v.set(1.3, 1.98, 0).project(this.camera).x;
      this.labels.classList.toggle('is-hidden', Math.abs(b - a) / 2 * w < 92);
    } else this.labels.classList.remove('is-hidden');
    for (const r of this.riders.values()) {
      r.x += (r.target - r.x) * (1 - Math.exp(-dt * 5));
      const t = this.t + r.phase;
      const rig = r.rig;
      rig.root.position.set(r.x, 0, r.z || 0);
      // zur Kamera schauen, leicht zur Mitte gedreht
      rig.root.rotation.y = Math.PI - r.x * 0.12 + Math.sin(t * 0.35) * 0.12;
      const p = r.pose;
      p.lean = 0.05 + Math.sin(t * 1.6) * 0.02;
      p.crouch = 0.06 + Math.sin(t * 0.8) * 0.02;
      p.twist = Math.sin(t * 0.45) * 0.08;
      applyPose(rig, p);
      rig.head.rotation.y = Math.sin(t * 0.6) * 0.2;
      syncRig(rig);
      polesBesideSkis(rig, 0.3);
      keepPolesAbove(rig, 0.012);
      // Namensschild über dem Kopf
      v.set(r.x, r.row ? 2.3 : 1.98, rig.root.position.z).project(this.camera);
      r.label.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
