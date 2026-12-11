// ==========================================================================
// avatar.js – der eigene Fahrer im Hauptmenü
// Eigener kleiner Renderer mit transparentem Hintergrund, damit der Fahrer
// scharf bleibt, während die Park-Szene dahinter unscharf ist.
// Mit der Maus (oder dem Finger) lässt er sich drehen.
// ==========================================================================

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
// Menü-Stand (Wunsch des Besitzers): aufrecht und stark – Beine fast gestreckt
// (crouch negativ hebt die Grundbeugung des Skischuhs auf), Oberkörper wie im Modell
const STAND_CROUCH = -0.13;
const STAND_LEAN = 0;
const STAND_HEAD = 0;       // Kopf gerade (wie im Modell)
const STAND_STANCE = 0;
const POLE_TILT = 0.17;     // Stöcke ~10° nach aussen
import { buildRider, basePose, applyPose, applyOutfit, syncRig, keepPolesAbove, polesBesideSkis, modelsVersion } from './player.js';
import { COLORS } from './park.js';
import { outfit, resolveOutfit } from './outfit.js';
import { settings } from './settings.js';

// Leichter Modus für Menü-Fahrer (schwache Geräte oder Grafik "Low"): ohne
// Schatten, normale Auflösung, 30 Bilder pro Sekunde – die Menüs bleiben flüssig
const WEAK_DEVICE = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const lightMode = () => WEAK_DEVICE || settings.get('quality') === 'low';
const maxRatio = () => (lightMode() ? 1 : 1.5);
/** true = dieses Bild auslassen (30 statt 60 Bilder/s im leichten Modus) */
function skipFrame(self, dt) {
  if (!lightMode()) { self._acc = 0; return false; }
  self._acc = (self._acc || 0) + dt;
  if (self._acc < 1 / 30) return true;
  return false;
}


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
  // nur ein weicher, runder Kontaktschatten unter den Ski (keine Kanten,
  // kein Schneefleck, kein harter Schattenwurf)
  flat(grad([[0, 'rgba(10,14,28,0.55)'], [0.35, 'rgba(10,14,28,0.35)'], [0.7, 'rgba(10,14,28,0.12)'], [1, 'rgba(10,14,28,0)']], 128, 128), radius * 2.0, radius * 1.1, 0.004);
  return g;
}

const _X = new THREE.Vector3(1, 0, 0);
const _Y = new THREE.Vector3(0, 1, 0);

export class Avatar {
  /** dist: Kameraabstand (kleiner = Fahrer grösser im Bild) */
  /**
   * outfitIds: Outfit eines anderen Fahrers (Profilseite eines Freundes);
   * ohne: der eigene Fahrer (folgt dem Locker)
   */
  constructor(canvas, { dist = 5.2, carry = false, outfitIds = null, turn = -0.45, still = false } = {}) {
    // still (Home, Wunsch des Besitzers): steht ruhig, schaut gerade nach vorne, nicht drehbar
    this.still = still;
    this.canvas = canvas;
    // carry: Fahrer steht in den Skischuhen, Ski in der einen Hand, Stöcke in der anderen (Startseite)
    this.carry = carry;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !lightMode();
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    // Weiches Studiolicht als Umgebung: Brillenglas und Helm spiegeln
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.15 * dist / 5.2, dist);
    // Blick etwas höher: Fahrer steht unten im Bild (Ski nahe am unteren Rand)
    this._look0 = dist < 4 ? 0.86 : dist < 5.2 ? 0.96 : 0.98;   // Home (gross): etwas höher im Bild, Ski unten nicht abgeschnitten
    this.camera.lookAt(0, this._look0, 0);

    // Licht: warmes Führungslicht von vorne links, kühles Gegenlicht
    this.hemi = new THREE.HemisphereLight(COLORS.ice, COLORS.snow, 1.15);   // weiches Fülllicht: hell, wenig harte Schatten
    this.scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xfff0dc, 2.1);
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
    this.floor = softFloor(dist < 5.2 ? 0.75 : 1.1);
    this.scene.add(this.floor);

    // Fahrer
    this._buildRig(outfitIds ? resolveOutfit(outfitIds) : outfit.get());
    if (!outfitIds) outfit.subscribe((o) => applyOutfit(this.rig, o));

    // Figur schaut in -Z: um 180° drehen, damit sie zur Kamera schaut, plus leicht schräg
    // (turn > 0: schaut nach rechts, z. B. auf Home zum Drop in)
    this.homeYaw = Math.PI + turn;
    this.yaw = this.homeYaw;
    this.yawVel = 0;
    this.dragging = false;
    this.t = 0;
    if (!still) this._bindDrag();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  _buildRig(data) {
    if (this.rig) this.scene.remove(this.rig.root);
    this.rig = buildRider(data);
    this.rig.root.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
      if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.6;
    });
    this.scene.add(this.rig.root);
    this.pose = { ...basePose(), crouch: 0.06, lean: 0.02, lsx: 0.04, lsz: -0.12, lel: 0.16, rsx: 0.04, rsz: 0.12, rel: 0.16, poleOff: -0.55 };
    if (this.carry) this._setupCarry();
  }

  /**
   * Shop: nur ein Teil zeigen (ohne Körper), drehbar – oder null für den
   * ganzen Fahrer. piece = { slots, cut, at, dist, dy, ly, extra } wie
   * PIECES in portrait.js; slots über mehrere Teile = ganzes Set.
   */
  setPiece(piece) {
    this.piece = piece || null;
    this._applyPiece();
    this._needFit = !!this.piece;   // Mitte und Grösse beim nächsten Bild ausmessen
  }

  /**
   * Teil genau in die Bildmitte und auf gleiche Grösse bringen: einmal klein
   * in ein Hilfsbild rendern, die sichtbaren Pixel ausmessen und Kamera so
   * setzen, dass das Teil mittig steht und etwa die halbe Höhe füllt. Funktioniert
   * für jedes Teil und Set gleich (keine Werte von Hand pro Teil).
   */
  _fitPiece() {
    this._needFit = false;
    // zweimal ausmessen: erst weit (findet das Teil), dann nah (genau)
    let fit = this._measure(0, 0.9, 6);
    if (!fit) return;
    fit = this._measure(fit.cx, fit.cy, fit.dist) || fit;
    this._fit = { look: new THREE.Vector3(fit.cx, fit.cy, 0), pos: new THREE.Vector3(fit.cx, fit.cy + fit.dist * 0.12, fit.dist) };
  }

  /** Teil von (lx, ly, D) gerade von vorne klein rendern und ausmessen */
  _measure(lx, ly, D) {
    const S = 128;
    const rt = this._fitRT || (this._fitRT = new THREE.WebGLRenderTarget(S, S));
    const cam = this._fitCam || (this._fitCam = new THREE.PerspectiveCamera(30, 1, 0.05, 50));
    cam.position.set(lx, ly, D);
    cam.lookAt(lx, ly, 0);
    cam.updateMatrixWorld();
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    const bg = this.scene.background;
    this.scene.background = null;
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, cam);
    const px = new Uint8Array(S * S * 4);
    r.readRenderTargetPixels(rt, 0, 0, S, S, px);
    r.setRenderTarget(prevRT);
    r.setClearColor(prevClear, prevAlpha);
    this.scene.background = bg;
    let x0 = S; let x1 = -1; let y0 = S; let y1 = -1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (px[(y * S + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    // Pixel → Welt (Ebene durch den Fahrer im Abstand D)
    const half = D * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const cx = lx + ((x0 + x1 + 1) / 2 / S * 2 - 1) * half;
    const cy = ly + ((y0 + y1 + 1) / 2 / S * 2 - 1) * half;   // readPixels: y von unten
    const w = (x1 - x0 + 1) / S * 2 * half;
    const h = (y1 - y0 + 1) / S * 2 * half;
    const aspect = this.camera.aspect || 1;
    const vfov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // so weit weg, dass das Teil etwa die Hälfte der Höhe bzw. Breite füllt (Platz für die Pfeile)
    const fill = h < 0.45 ? 0.38 : 0.5;   // kleine Teile (Helm, Brille) nicht riesig aufblasen
    const dist = Math.max(h / (2 * vfov * fill), w / (2 * vfov * aspect * (fill + 0.02)), 0.6);
    return { cx, cy, dist };
  }

  _applyPiece() {
    const rig = this.rig;
    const P = this.piece;
    const C = rig.slotColors;
    if (C && C.only) {
      const sl = P ? P.slots : [];
      C.only.value.set(sl[0] || 0, sl[1] || 0, sl[2] || 0, sl[3] || 0);
      C.cut.value.set(...(P && P.cut ? P.cut : [0, 0]));
    }
    for (const S of ['L', 'R']) {
      rig.legs[S].ski.visible = !rig.isBoard && (!P || P.extra === 'skis');
      rig.arms[S].pole.visible = !P && !rig.noPoles;
    }
    if (rig.gaiter) {
      if (P && rig._gaiterOn === undefined) rig._gaiterOn = rig.gaiter.visible;
      if (!P && rig._gaiterOn !== undefined) { rig.gaiter.visible = rig._gaiterOn; rig._gaiterOn = undefined; }
      else if (P) rig.gaiter.visible = false;
    }
    if (this.floor) this.floor.visible = !P;
    // nur der bemalte Fahrer (und bei Ski die Ski) – andere kleine Teile aus
    rig.root.traverse((m) => {
      if (!m.isMesh) return;
      const rider = m.material && m.material.customProgramCacheKey && m.material.customProgramCacheKey() === 'rider-recolor';
      let onSki = false;
      for (let o = m; o; o = o.parent) if (o === rig.legs.L.ski || o === rig.legs.R.ski || o === rig.board) onSki = true;
      if (rider || onSki) return;
      if (P && m.userData.vis0 === undefined) { m.userData.vis0 = m.visible; m.visible = false; }
      else if (!P && m.userData.vis0 !== undefined) { m.visible = m.userData.vis0; m.userData.vis0 = undefined; }
    });
    // Snowboard: nur ohne Teil-Ansicht oder bei Gear zeigen
    if (rig.board) rig.board.visible = !!rig.isBoard && (!P || P.extra === 'skis');
    // Innenseiten (Kragen, Ärmel, Bund) im Teil-Modus sichtbar
    // (Meshes mit mehreren Materialien: jedes einzeln, Ausgangsseite am Material gemerkt)
    rig.root.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!mat || !mat.userData || mat.userData.keepSide) continue;
        if (mat.userData.side0 === undefined) mat.userData.side0 = mat.side;
        const want = P ? THREE.DoubleSide : mat.userData.side0;
        if (mat.side !== want) { mat.side = want; mat.needsUpdate = true; }
      }
    });
  }

  /** Anderen Fahrer zeigen (Outfit-IDs eines Freundes) */
  setRider(outfitIds) {
    const key = JSON.stringify(outfitIds || {});
    if (key === this._riderKey) return;
    this._riderKey = key;
    this._buildRig(resolveOutfit(outfitIds || {}));
    if (this.piece) { this._applyPiece(); this._needFit = true; }
  }

  /**
   * Ski abschnallen: beide Ski senkrecht in die rechte Hand (Enden auf dem
   * Boden), beide Stöcke in die linke Hand. Lage wird jedes Bild nach der
   * Pose gesetzt (_placeCarry), damit alles in der Hand bleibt.
   */
  _setupCarry() {
    const rig = this.rig;
    // Snowboard: Fahrer schaut zur Kamera und hält das Board aufrecht (statt quer darauf zu stehen)
    rig.boardHeld = true;
    rig.body.rotation.y = 0;
    this.carrySkis = ['L', 'R'].map((S) => {
      const ski = rig.legs[S].ski;
      if (ski.parent) ski.parent.remove(ski);
      rig.root.add(ski);
      if (rig.legs[S].skiBend) rig.legs[S].skiBend.value.x = rig.legs[S].skiBend.value.y = 0;
      // Bindung ohne Schuh: schlanker (sie ist auf die Schuhbreite gebaut),
      // die Metallplatte unter dem Schuh weg
      // Belag-Mitte am Skiende (im Ski-Koordinatensystem): daran wird der Ski
      // aufgestellt, so liegen die Beläge der beiden Ski genau aufeinander
      const body = ski.children[0];
      if (!body.geometry.boundingBox) body.geometry.computeBoundingBox();
      const bb0 = body.geometry.boundingBox;
      ski.userData.baseTail = new THREE.Vector3(0, body.position.y + bb0.min.y * body.scale.y, body.position.z + bb0.max.z * body.scale.z);
      for (const c of ski.children.slice(1)) {
        if (!c.geometry) continue;
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        const bb = c.geometry.boundingBox;
        if (bb.max.z - bb.min.z > 0.18) { c.visible = false; continue; }   // Platte
        c.scale.x = 0.62;
        c.scale.y = 0.75;
      }
      return ski;
    });
    // rechter Stock in die linke Hand, direkt neben den linken
    const lp = rig.arms.L.pole;
    const rp = rig.arms.R.pole;
    this._grip = lp.position.clone();    // Griff sitzt so in der linken Faust
    this._gripR = rp.position.clone();   // … und so in der rechten (gespiegelt)
    this.skiFace = 0.25;   // Oberseite leicht zur Kamera gedreht (zeigt die Ski)
    if (rp.parent) rp.parent.remove(rp);
    rig.arms.L.hand.add(rp);
    this.carryPoles = [lp, rp];
    // Pose: aufrecht in den Schuhen; links Ellbogen ~90° (Stöcke), rechts
    // Arm leicht seitlich (Ski stehen neben dem Fahrer)
    Object.assign(this.pose, { crouch: 0.05, lean: 0, lsx: 0.06, lsz: -0.34, lel: 0.15, rsx: 0.12, rsz: 0.36, rel: 0.45, poleOff: 0 });
    this._m4 = new THREE.Matrix4();
    this._v = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
  }

  _placeCarry() {
    const rig = this.rig;
    rig.root.updateMatrixWorld(true);
    const inv = this._m4.copy(rig.root.matrixWorld).invert();
    // --- Ski: senkrecht, Belag an Belag ohne Lücke, Enden auf dem Boden; die
    // rechte Faust sitzt mittig auf den Ski (gleicher Griffpunkt wie bei den Stöcken)
    const grip = rig.arms.R.hand.localToWorld(this._v.copy(this._gripR)).applyMatrix4(inv);
    const axisTail = this._tail || (this._tail = new THREE.Vector3());
    axisTail.set(grip.x, 0.006, grip.z);
    const qUp = this._q1.setFromAxisAngle(_X, Math.PI / 2);   // Spitze (−z) nach oben, Ende (+z) unten
    this.carrySkis.forEach((ski, i) => {
      // der eine Ski zeigt die Oberseite nach vorne, der andere nach hinten
      ski.quaternion.copy(this._q2.setFromAxisAngle(_Y, this.skiFace + (i ? Math.PI : 0))).multiply(qUp);
      // Punkt "Belag-Mitte am Skiende" im Ski: genau auf die Achse am Boden
      const B = this._B || (this._B = new THREE.Vector3());
      B.copy(ski.userData.baseTail).applyQuaternion(ski.quaternion);
      ski.position.copy(axisTail).sub(B);
    });
    // --- Stöcke: in der linken Hand, Spitzen leicht zur Seite (Wunsch des Besitzers), auf dem Boden
    const hq = rig.arms.L.hand.getWorldQuaternion(this._q1).invert();
    const rq = rig.root.getWorldQuaternion(this._q2).multiply(this._poleTilt || (this._poleTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -POLE_TILT)));
    const tipY = rig.poleTip ?? -1.1;
    this.carryPoles.forEach((pole, i) => {
      pole.quaternion.copy(hq).multiply(rq);
      pole.position.copy(this._grip);
      if (i) pole.position.x += 0.035;
      // durch die Hand rutschen lassen, bis die Spitze auf dem Boden steht
      pole.updateMatrixWorld(true);
      const tip = this._v.set(0, tipY, 0).applyMatrix4(pole.matrixWorld);
      const dy = THREE.MathUtils.clamp(0.012 - tip.y, -0.3, 0.3);
      const up = new THREE.Vector3(0, dy, 0).applyQuaternion(hq.clone().multiply(rq));
      pole.position.add(up);
    });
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio()));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Pro Frame aufrufen, solange der Home-Screen sichtbar ist */
  render(dt) {
    if (!this.canvas.clientWidth) return;
    if (skipFrame(this, dt)) return;
    dt = this._acc || dt;
    this._acc = 0;
    // Canvas war evtl. versteckt (Locker) → Grösse bei Bedarf nachziehen
    if (this.canvas.clientWidth !== this._w || this.canvas.clientHeight !== this._h) this.resize();
    this.t += dt;
    // Nach dem Ziehen ausrollen, sonst langsam zurück in die Grundstellung pendeln
    if (this.still) this.yaw = this.homeYaw;
    else if (!this.dragging) {
      this.yawVel *= Math.exp(-4 * dt);
      this.yaw += this.yawVel * dt * 0.02;
      if (Math.abs(this.yawVel) < 2) this.yaw += (this.homeYaw + Math.sin(this.t * 0.35) * 0.18 - this.yaw) * (1 - Math.exp(-dt * 0.8));
    }
    this.rig.root.rotation.y = this.yaw;

    // Ruhiges Atmen und leichtes Gewichtverlagern
    const p = this.pose;
    if (this.still) {
      // ruhig: keine Bewegung
      p.lean = STAND_LEAN; p.crouch = STAND_CROUCH; p.twist = 0; p.stance = STAND_STANCE;
    } else if (this.carry) {
      // aufrecht in den Skischuhen, nur leises Atmen
      p.lean = STAND_LEAN + Math.sin(this.t * 1.6) * 0.008;
      p.crouch = STAND_CROUCH + Math.sin(this.t * 0.8) * 0.008;
      p.stance = STAND_STANCE;
      p.twist = Math.sin(this.t * 0.45) * 0.03;
    } else {
      // lockerer Freestyle-Stand: Knie leicht gebeugt, Gewicht wippt
      p.lean = STAND_LEAN + Math.sin(this.t * 1.6) * 0.015;
      p.crouch = STAND_CROUCH + Math.sin(this.t * 0.8) * 0.01;   // aufrecht stehen
      p.stance = STAND_STANCE;
      p.twist = Math.sin(this.t * 0.45) * 0.08;
    }
    applyPose(this.rig, p);
    this.rig.head.rotation.x = STAND_HEAD;
    this.rig.head.rotation.y = this.still ? 0 : Math.sin(this.t * 0.6) * 0.15;
    syncRig(this.rig);
    if (this.carry) {
      this._placeCarry();
    } else {
      // Stockspitzen auf dem Podest aufsetzen, nicht hineinstecken (Oberkante y = 0)
      polesBesideSkis(this.rig);
      keepPolesAbove(this.rig, 0.012);
    }

    if (this.piece && this._needFit) this._fitPiece();
    this._frame(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Kamera: ganzer Fahrer oder nah ans gezeigte Teil (weich überblenden) */
  _frame(dt) {
    if (!this._cam0) {
      this._cam0 = { pos: this.camera.position.clone(), look: new THREE.Vector3(0, this._look0 || 0.98, 0) };
      this._camPos = this._cam0.pos.clone();
      this._camLook = this._cam0.look.clone();
    }
    const P = this.piece;
    let gp = this._cam0.pos;
    let gl = this._cam0.look;
    if (P && this._fit) {
      gl = this._fit.look;
      gp = this._fit.pos;
    }
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 7);
    this._camPos.lerp(gp, k);
    this._camLook.lerp(gl, k);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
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
    if (skipFrame(this, dt)) return;
    dt = this._acc || dt;
    this._acc = 0;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio()));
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
    this.renderer.shadowMap.enabled = !lightMode();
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
          pose: { ...basePose(), crouch: 0.06, lean: 0.02, lsx: 0.04, lsz: -0.12, lel: 0.16, rsx: 0.04, rsz: 0.12, rel: 0.16, poleOff: -0.55 },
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
    if (skipFrame(this, dt)) return;
    dt = this._acc || dt;
    this._acc = 0;
    if (w !== this._w || h !== this._h) {
      this._w = w;
      this._h = h;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio()));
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
      p.lean = STAND_LEAN + Math.sin(t * 1.6) * 0.015;
      p.crouch = STAND_CROUCH + Math.sin(t * 0.8) * 0.01;
      p.stance = STAND_STANCE;
      p.twist = Math.sin(t * 0.45) * 0.08;
      applyPose(rig, p);
      rig.head.rotation.y = Math.sin(t * 0.6) * 0.2;
      syncRig(rig);
      polesBesideSkis(rig);
      keepPolesAbove(rig, 0.012);
      // Namensschild über dem Kopf
      v.set(r.x, r.row ? 2.12 : 1.8, rig.root.position.z).project(this.camera);
      r.label.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
    }
    this.renderer.render(this.scene, this.camera);
  }
}

// ==========================================================================
// CrewStage – Startseite in einer Crew (Wunsch des Besitzers): alle Fahrer
// der Crew stehen wie der eigene Fahrer allein (Ski in der Hand, gleiche
// Kamera, gleiches Licht), alle gleich gross und auf derselben Höhe in einer
// Reihe. Passen nicht alle in Originalgrösse ins Bild, rückt die Kamera
// gleichmässig zurück (alle werden gleich viel kleiner, die Füsse bleiben auf
// derselben Höhe wie beim Einzel-Fahrer).
// ==========================================================================

const STAGE_GAP = 0.85;   // Abstand der Fahrer (m)
const STAGE_RISE = 0.72;  // hintere Reihe steht so viel höher (m) – nutzt den Platz oben

export class CrewStage extends Avatar {
  constructor(canvas, labels) {
    super(canvas, { dist: 4.2, carry: true, outfitIds: {} });
    this.labels = labels;
    this.rig.root.visible = false;   // Platzhalter des Avatars wird nicht gebraucht
    this.floor.visible = false;      // jeder Fahrer hat seinen eigenen Schatten
    this.crew = new Map();           // id → { rig, pose, floor, label, key, … }
  }

  /** list: [{ id, name, outfit, status, me, host, riding }] */
  setMembers(list, resolve) {
    this._last = [list, resolve];
    const ver = modelsVersion();
    if (ver !== this._ver) {
      this._ver = ver;
      for (const id of [...this.crew.keys()]) this._drop(id);
    }
    const keep = new Set(list.map((m) => m.id));
    for (const id of [...this.crew.keys()]) if (!keep.has(id)) this._drop(id);
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    // bis 4 Fahrer eine Reihe; mehr: die übrigen hinten, etwas erhöht (gleich gross).
    // Eigener Fahrer vorne in der Mitte, die anderen abwechselnd links/rechts daneben.
    const n = list.length;
    const front = n > 4 ? Math.ceil(n / 2) : n;
    const slot = (k, count) => {
      const o = [];
      for (let i = 0; i < count; i++) o.push(i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.ceil(i / 2));
      return o[k] - (Math.min(...o) + Math.max(...o)) / 2;
    };
    const back = n - front;
    this._front = front;
    this._back = back;
    list.forEach((m, i) => {
      const key = JSON.stringify(m.outfit || {});
      let r = this.crew.get(m.id);
      if (r && r.key !== key) { this._drop(m.id); r = null; }
      if (!r) {
        const rig = buildRider(resolve(m.outfit));
        rig.root.traverse((o) => {
          if (o.isMesh) o.castShadow = true;
          if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.6;
        });
        this.scene.add(rig.root);
        r = { rig, key, phase: Math.random() * 10, pose: { ...basePose(), crouch: 0.06, lean: 0.02, lsx: 0.04, lsz: -0.12, lel: 0.16, rsx: 0.04, rsz: 0.12, rel: 0.16, poleOff: -0.55 } };
        Avatar.prototype._setupCarry.call(r);   // gleiche Pose wie allein: Ski in der Hand
        r.floor = softFloor(0.75);
        this.scene.add(r.floor);
        r.label = document.createElement('div');
        this.labels.appendChild(r.label);
        this.crew.set(m.id, r);
      }
      const row = i < front ? 0 : 1;
      r.row = row;
      r.x = row ? (slot(i - front, back) + (back === front ? 0.5 : 0)) * STAGE_GAP : slot(i, front) * STAGE_GAP - (back && back === front ? 0 : 0);
      r.y = row ? STAGE_RISE : 0;
      r.z = row ? -0.35 : 0;
      r.label.className = `lineup__tag${m.me ? ' is-me' : ''}${m.riding ? ' is-riding' : ''}${n > 2 ? ' is-small' : ''}`;
      r.label.innerHTML = `<b>${esc(m.name)}</b><span class="mono">${m.host ? 'Host · ' : ''}${esc(m.status || '')}</span>`;
    });
    this._n = n;
  }

  _drop(id) {
    const r = this.crew.get(id);
    if (!r) return;
    this.scene.remove(r.rig.root);
    this.scene.remove(r.floor);
    r.label.remove();
    this.crew.delete(id);
  }

  render(dt) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w) return;
    if (skipFrame(this, dt)) return;
    dt = this._acc || dt;
    this._acc = 0;
    if (w !== this._w || h !== this._h) this.resize();
    this.t += dt;
    if (this._last && modelsVersion() !== this._ver) this.setMembers(...this._last);
    // Kamera wie beim Einzel-Fahrer (Abstand 4.2), nur weiter weg, wenn nicht alle passen
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const wide = Math.max(this._front || 1, (this._back || 0) + (this._back && this._back === this._front ? 0.5 : 0));
    const halfW = (wide - 1) * STAGE_GAP / 2 + 0.42;
    const k = Math.max(this._back ? 1.38 : 1, halfW / (tv * this.camera.aspect) / 4.2);
    this.camera.position.set(0, 0.93 * k, 4.2 * k);
    this.camera.lookAt(0, 0.96 * k, 0);
    const v = this._v2 || (this._v2 = new THREE.Vector3());
    for (const r of this.crew.values()) {
      const t = this.t + r.phase;
      const rig = r.rig;
      rig.root.position.set(r.x, r.y || 0, r.z || 0);
      r.floor.position.set(r.x, r.y || 0, r.z || 0);
      // leicht schräg zur Kamera wie allein, ruhiges Atmen
      rig.root.rotation.y = Math.PI - r.x * 0.05 + Math.sin(t * 0.35) * 0.08;   // schaut nach vorne (wie allein)
      const p = r.pose;
      p.lean = STAND_LEAN + Math.sin(t * 1.6) * 0.008;
      p.crouch = STAND_CROUCH + Math.sin(t * 0.8) * 0.008;
      p.stance = STAND_STANCE;
      p.twist = Math.sin(t * 0.45) * 0.03;
      applyPose(rig, p);
      rig.head.rotation.y = Math.sin(t * 0.6) * 0.15;
      syncRig(rig);
      Avatar.prototype._placeCarry.call(r);
      // Namensschild über dem Kopf
      v.set(r.x, (r.y || 0) + 2.02, r.z || 0).project(this.camera);
      r.label.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
