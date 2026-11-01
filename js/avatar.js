// ==========================================================================
// avatar.js – der eigene Fahrer im Hauptmenü
// Eigener kleiner Renderer mit transparentem Hintergrund, damit der Fahrer
// scharf bleibt, während die Park-Szene dahinter unscharf ist.
// Mit der Maus (oder dem Finger) lässt er sich drehen.
// ==========================================================================

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRider, basePose, applyPose, applyOutfit, syncRig, keepPolesAbove, polesBesideSkis } from './player.js';
import { COLORS } from './park.js';
import { outfit } from './outfit.js';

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
    this.camera.lookAt(0, dist < 5.2 ? 0.8 : 0.92, 0);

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

    // Kleiner Schneehügel als Sockel (empfängt den Schatten)
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.25, 0.18, 40),
      new THREE.MeshStandardMaterial({ color: COLORS.snow, roughness: 0.9 }),
    );
    base.position.y = -0.09;
    // nähere Kamera (Hauptmenü): Sockel schmaler, damit er nicht am Bildrand abgeschnitten wird
    const ps = dist < 5.2 ? 0.56 : 1;
    base.scale.set(ps, 1, ps);
    base.receiveShadow = true;
    this.scene.add(base);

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

    // Schneebank als gemeinsamer Sockel
    this.base = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1.12, 0.18, 48),
      new THREE.MeshStandardMaterial({ color: COLORS.snow, roughness: 0.9 }),
    );
    this.base.position.y = -0.09;
    this.base.receiveShadow = true;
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
    const list = members.slice(0, LINEUP_MAX);
    const keep = new Set(list.map((m) => m.id));
    for (const [id, r] of this.riders) {
      if (keep.has(id)) continue;
      this.scene.remove(r.rig.root);
      r.label.remove();
      this.riders.delete(id);
    }
    // Reihenfolge: Host in der Mitte, dann abwechselnd links/rechts
    const n = list.length;
    const gap = 1.15;
    const slots = [];
    for (let i = 0; i < n; i++) slots.push(i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2));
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
        r.x = slots[i] * gap;
        this.riders.set(m.id, r);
      }
      r.target = slots[i] * gap;
      r.slot = slots[i];
      const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      r.label.className = `lineup__tag${m.me ? ' is-me' : ''}${m.state === 'riding' ? ' is-riding' : ''}`;
      r.label.innerHTML = `<b>${esc(m.name)}</b><span class="mono">${m.host ? 'Host · ' : ''}${m.state === 'riding' ? 'Riding' : 'Lobby'}</span>`;
    });
    // Kamera und Sockel an die Anzahl anpassen
    const span = Math.max(1, n) * gap;
    this.base.scale.set(Math.max(0.7, span * 0.55), 1, 0.85);
    this._dist = 5.6 + span * 1.05;
  }

  render(dt) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w) return;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;
    // Kamera: so weit weg, dass alle ins Bild passen (auch im Hochformat)
    const d = (this._dist || 5) * Math.max(1, 1.1 / this.camera.aspect);
    this.camera.position.set(Math.sin(this.t * 0.15) * 0.4, 1.1 + d * 0.1, d);
    this.camera.lookAt(0, 1.0, 0);
    const v = new THREE.Vector3();
    for (const r of this.riders.values()) {
      r.x += (r.target - r.x) * (1 - Math.exp(-dt * 5));
      const t = this.t + r.phase;
      const rig = r.rig;
      rig.root.position.set(r.x, 0, -Math.abs(r.slot || 0) * 0.18);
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
      v.set(r.x, 1.98, rig.root.position.z).project(this.camera);
      r.label.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
