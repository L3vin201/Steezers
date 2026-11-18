// ==========================================================================
// portrait.js – Profilbilder: Kopf des Fahrers im eigenen Skin
//
// Ein kleiner, gemeinsamer Renderer zeichnet Kopf mit Helm/Mütze, Brille und
// Gesicht im Outfit eines Spielers und liefert ein Bild (data URL).
// Gleiche Outfits werden nur einmal gerendert (Cache).
//
// Benutzung: Element mit data-outfit='{"jacket":"signal",…}' versehen
// (oder setPortrait(el, ids)) – ein MutationObserver füllt es automatisch.
// Bis das Bild da ist, bleibt der Buchstabe stehen.
// ==========================================================================

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRider, basePose, applyPose, applyOutfit, syncRig, modelsVersion } from './player.js';
import { resolveOutfit, OUTFIT_KEYS } from './outfit.js';

const SIZE = 192;
const cache = new Map();   // Outfit-Schlüssel → Promise<dataURL>
let stage = null;          // { renderer, scene, camera, rig }
let queue = Promise.resolve();
// Zwischen zwei Bildern dem Browser Luft lassen: jedes Bild ist ein eigener
// kurzer Schritt statt einer langen Kette (sonst friert die Seite beim Öffnen
// von Shop/Locker auf schwächeren Geräten sekundenlang ein)
const breather = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 150 }) : setTimeout(r, 16)));
// Schwächere Geräte: Einzelteile kleiner rendern (weniger Pixel lesen)
const WEAK = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;

const keyOf = (ids = {}) => OUTFIT_KEYS.map((k) => ids[k] || '').join('|');

// Nicht rendern, solange das Spiel startet, geladen wird oder läuft (jedes Bild
// kostet auf schwachen Geräten spürbar Zeit – Ruckler nach dem Drop-in).
// main.js setzt die Bedingung; bis dahin (Start der Seite) wird gewartet.
let holdFn = () => true;
export function holdPortraits(fn) { holdFn = fn; }
const free = () => new Promise((resolve) => {
  const check = () => {
    let hold = false;
    try { hold = holdFn(); } catch (err) { hold = false; }
    if (hold) setTimeout(check, 400); else resolve();
  };
  check();
});

// Bild als Blob-URL statt PNG-data-URL: das PNG wird im Hintergrund kodiert
// (toDataURL hält die Seite pro Bild bis zu einer Sekunde an). Das Bild wird
// sofort nach dem Zeichnen abgegriffen, darum bleibt es korrekt.
const grab = (canvas) => new Promise((resolve) => {
  if (!canvas.toBlob) { resolve(canvas.toDataURL('image/png')); return; }
  canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), 'image/png');
});

/** Warten, bis das Fahrermodell geladen ist (sonst würde der Ersatz-Fahrer gezeichnet) */
function modelsReady() {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const check = () => {
      if (modelsVersion() & 1 || performance.now() - t0 > 15000) resolve();
      else setTimeout(check, 250);
    };
    check();
  });
}

function setup() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xdfe9ff, 0xf3ece2, 0.8));
  const key = new THREE.DirectionalLight(0xfff2e2, 2.4);
  key.position.set(-1.5, 2, 2.5);
  const rim = new THREE.DirectionalLight(0xbcd6ff, 1.2);
  rim.position.set(2, 1.5, -2);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
  const rig = buildRider(resolveOutfit({}));
  rig.root.traverse((o) => {
    if (o.material && o.material.isMeshStandardMaterial && !o.material.userData.keepEnv) o.material.envMapIntensity = 0.6;
  });
  scene.add(rig.root);
  // Blick leicht schräg zur Kamera (3/4-Ansicht wirkt lebendiger)
  rig.root.rotation.y = Math.PI - 0.38;
  const pose = { ...basePose(), crouch: 0.02, lean: 0.02 };
  applyPose(rig, pose);
  rig.head.rotation.y = 0.12;
  syncRig(rig);
  return { renderer, scene, camera, rig };
}

function render(ids) {
  if (stage && stage.ver !== modelsVersion()) { stage.renderer.dispose(); stage = null; }
  if (!stage) { stage = setup(); stage.ver = modelsVersion(); }
  const { renderer, scene, camera, rig } = stage;
  applyOutfit(rig, resolveOutfit(ids));
  syncRig(rig);
  rig.root.updateMatrixWorld(true);
  const head = rig.head.getWorldPosition(new THREE.Vector3());
  // Kopf mit Helm füllt das Bild, etwas Platz oben, Kinn/Kragen unten angeschnitten
  camera.position.set(head.x + 0.08, head.y + 0.13, head.z + 1.1);
  camera.lookAt(head.x, head.y + 0.1, head.z);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  return grab(renderer.domElement);
}

// --------------------------------------------------------------------------
// Locker-Karten: dasselbe Outfit, je Teil anders gerahmt (Helm, Brille, Jacke …)
// --------------------------------------------------------------------------
const PART_W = 240;
const PART_H = 180;
let partStage = null;
const partCache = new Map();
// Rahmen je Teil: Gelenk, Blickrichtung (rad, 0 = von vorne), Abstand, Höhe
const PARTS = {
  helmet: { at: 'head', yaw: -0.6, dist: 0.75, dy: 0.12, ly: 0.08 },
  goggles: { at: 'head', yaw: -0.25, dist: 0.5, dy: 0.06, ly: 0.07 },
  skin: { at: 'head', yaw: 0.35, dist: 0.62, dy: 0.04, ly: 0.02 },
  gaiter: { at: 'head', yaw: 0.45, dist: 0.62, dy: -0.02, ly: -0.04 },
  jacket: { at: 'torso', yaw: -0.45, dist: 1.55, dy: 0.12, ly: 0.12 },
  jacketPrint: { at: 'torso', yaw: Math.PI - 0.35, dist: 1.45, dy: 0.12, ly: 0.12 },
  gloves: { at: 'handR', yaw: -0.35, dist: 0.36, dy: 0.08, ly: -0.04 },
  pants: { at: 'hips', yaw: -0.4, dist: 1.6, dy: -0.25, ly: -0.38 },
  pantsPrint: { at: 'hips', yaw: Math.PI - 0.4, dist: 1.6, dy: -0.25, ly: -0.38 },
  boots: { at: 'feet', yaw: -0.75, dist: 0.8, dy: 0.32, ly: 0.1 },
  skis: { at: 'feet', yaw: -1.1, dist: 1.25, dy: 1.25, ly: 0 },
  poles: { at: 'handR', yaw: -0.5, dist: 1.1, dy: 0.1, ly: -0.3 },
  full: { at: 'hips', yaw: -0.45, dist: 3.4, dy: 0.25, ly: 0.12 },   // ganzer Fahrer (Shop: Featured-Set)
};

function partSetup() {
  const canvas = document.createElement('canvas');
  canvas.width = PART_W;
  canvas.height = PART_H;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(PART_W, PART_H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xdfe9ff, 0xf3ece2, 0.9));
  const key = new THREE.DirectionalLight(0xfff2e2, 2.2);
  key.position.set(-1.5, 2.5, 2.5);
  const rim = new THREE.DirectionalLight(0xbcd6ff, 1.1);
  rim.position.set(2, 1.5, -2);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(30, PART_W / PART_H, 0.05, 30);
  const rig = buildRider(resolveOutfit({}));
  scene.add(rig.root);
  rig.root.rotation.y = Math.PI;
  applyPose(rig, { ...basePose(), crouch: 0.12, lean: 0.06 });
  syncRig(rig);
  return { renderer, scene, camera, rig };
}

// Shop: einzelne Teile ohne Körper. slots = Zonen der Fahrer-Maske, die
// sichtbar bleiben (siehe SLOTS in player.js), extra = Teile des Rigs, die
// mit gezeigt werden (Ski, Masken-Köpfe)
export const PIECES = {
  jacketPrint: { slots: [1, 2], cut: [0.86, 0], at: 'torso', yaw: -0.5, dist: 1.95, dy: 0.16, ly: 0.1 },
  pantsPrint: { slots: [3], cut: [0, 0.16], at: 'hips', yaw: -0.45, dist: 1.75, dy: -0.25, ly: -0.42 },
  headwear: { slots: [5, 9, 6, 7], cut: [0, 1.49], at: 'head', yaw: -0.65, dist: 0.95, dy: 0.32, ly: 0.2 },
  goggles: { slots: [6, 7], at: 'head', yaw: -0.4, dist: 0.85, dy: 0.2, ly: 0.17 },
  skis: { slots: [99], at: 'feet', yaw: -1.25, dist: 2.6, dy: 1.7, ly: 0, extra: 'skis' },
};
const PIECE_W = WEAK ? 264 : 360;
const PIECE_H = WEAK ? 220 : 300;

function renderPiece(ids, key) {
  const { renderer, camera, rig } = partStage;
  const P = PIECES[key];
  const o = resolveOutfit(ids);
  const mask = o.headwear.type === 'cowhead' || o.headwear.type === 'sahurhead';
  const only = rig.slotColors && rig.slotColors.only;
  // nur das Teil: Körper-Zonen ausblenden, Rig-Teile ein-/ausblenden
  const keep = [];
  const hideObj = (obj, show) => { if (obj) { keep.push([obj, obj.visible]); obj.visible = show; } };
  for (const S of ['L', 'R']) {
    hideObj(rig.legs[S].ski, P.extra === 'skis' && !rig.isBoard);
    hideObj(rig.arms[S].pole, false);
  }
  hideObj(rig.gaiter, false);
  if (rig.board) hideObj(rig.board, P.extra === 'skis' && !!rig.isBoard);
  // alle anderen kleinen Teile (Brillen-/Stockreste, Bindungsteile …) aus –
  // nur der bemalte Fahrer und bei Ski die Ski bleiben (sonst Sprenkel in der Luft)
  rig.root.traverse((m) => {
    if (!m.isMesh || !m.visible) return;
    const rider = m.material && m.material.customProgramCacheKey && m.material.customProgramCacheKey() === 'rider-recolor';
    let onSki = false;
    for (let o = m; o; o = o.parent) if (o === rig.legs.L.ski || o === rig.legs.R.ski || o === rig.board) onSki = true;
    if (!rider && !(onSki && P.extra === 'skis')) hideObj(m, false);
  });
  hideObj(rig.cowHead, key === 'headwear' && o.headwear.type === 'cowhead');
  hideObj(rig.sahurHead, key === 'headwear' && o.headwear.type === 'sahurhead');
  if (only) {
    const sl = key === 'headwear' && mask ? [99] : P.slots;
    only.value.set(sl[0] || 0, sl[1] || 0, sl[2] || 0, sl[3] || 0);
    if (rig.slotColors.cut) rig.slotColors.cut.value.set(...(P.cut || [0, 0]));
  }
  const v = new THREE.Vector3();
  if (P.at === 'feet') rig.root.getWorldPosition(v);
  else rig[P.at].getWorldPosition(v);
  const zoom = key === 'headwear' && mask ? 1.6 : 1;
  const up = key === 'headwear' && mask ? 0.1 : 0;
  // Innenseiten zeigen (Kragen, Ärmel, Bund): Material beidseitig – bleibt so,
  // solange Einzelteile gerendert werden (Umschalten zwingt die Shader neu)
  setDoubleSided(partStage, true);
  renderer.setSize(PIECE_W, PIECE_H, false);
  camera.aspect = PIECE_W / PIECE_H;
  camera.updateProjectionMatrix();
  camera.position.set(v.x + Math.sin(P.yaw) * P.dist * zoom, v.y + P.dy + up, v.z + Math.cos(P.yaw) * P.dist * zoom);
  camera.lookAt(v.x, v.y + P.ly + up, v.z);
  renderer.render(partStage.scene, camera);
  const url = grab(renderer.domElement);
  // zurück auf den Normalzustand
  for (const [obj, vis] of keep) obj.visible = vis;
  if (only) only.value.set(0, 0, 0, 0);
  if (rig.slotColors && rig.slotColors.cut) rig.slotColors.cut.value.set(0, 0);
  renderer.setSize(PART_W, PART_H, false);
  camera.aspect = PART_W / PART_H;
  camera.updateProjectionMatrix();
  return url;
}

function setDoubleSided(stage, on) {
  if (!!stage.doubleSided === on) return;
  stage.doubleSided = on;
  stage.rig.root.traverse((m) => {
    if (!m.isMesh || !m.material) return;
    if (m.userData.side0 === undefined) m.userData.side0 = m.material.side;
    const want = on ? THREE.DoubleSide : m.userData.side0;
    if (m.material.side !== want) { m.material.side = want; m.material.needsUpdate = true; }
  });
}

function renderPart(ids, part) {
  // Grafikkontext verloren (Tab lange im Hintergrund, GPU-Reset): neu aufbauen
  if (partStage && partStage.renderer.getContext().isContextLost()) {
    partStage.renderer.dispose();
    partStage = null;
  }
  // Modelle inzwischen (fertig) geladen: Fahrer neu bauen
  if (partStage && partStage.ver !== modelsVersion()) { partStage.renderer.dispose(); partStage = null; }
  if (!partStage) { partStage = partSetup(); partStage.ver = modelsVersion(); }
  const { renderer, scene, camera, rig } = partStage;
  applyOutfit(rig, resolveOutfit(ids));
  syncRig(rig);
  rig.root.updateMatrixWorld(true);
  if (part.startsWith('piece:')) return renderPiece(ids, part.slice(6));
  setDoubleSided(partStage, false);
  // Kuhkopf: Brille und Gesicht stecken darin – den Kopf von aussen zeigen
  const ht = resolveOutfit(ids).headwear.type;
  const cow = ht === 'cowhead' || ht === 'sahurhead';   // grosse Masken-Köpfe
  const f = PARTS[cow && (part === 'goggles' || part === 'skin') ? 'helmet' : part];
  const v = new THREE.Vector3();
  if (f.at === 'feet') rig.root.getWorldPosition(v);
  else if (f.at === 'handR') rig.arms.R.hand.getWorldPosition(v);
  else rig[f.at].getWorldPosition(v);
  // Fahrer schaut nach +z (umgedreht): Kamera kreist um den Punkt
  // grosser Kuhkopf: Kopf-Karten weiter weg und etwas höher
  const zoom = cow && f.at === 'head' ? 1.75 : 1;
  const up = cow && f.at === 'head' ? 0.1 : 0;
  camera.position.set(v.x + Math.sin(f.yaw) * f.dist * zoom, v.y + f.dy + up, v.z + Math.cos(f.yaw) * f.dist * zoom);
  camera.lookAt(v.x, v.y + f.ly + up, v.z);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  return grab(renderer.domElement);
}

/** Vorschaubild eines Teils im Outfit (Promise<dataURL|null>) */
export function partPreview(ids = {}, part) {
  if (!PARTS[part] && !(part.startsWith('piece:') && PIECES[part.slice(6)])) return Promise.resolve(null);
  const key = `${part}:${keyOf(ids)}`;
  if (!partCache.has(key)) {
    if (partCache.size > 240) partCache.delete(partCache.keys().next().value);
    const job = queue.then(modelsReady).then(free).then(() => {
      try { return renderPart(ids, part); } catch (err) {
        console.warn('Locker preview failed', part, err);
        partStage = null;
        return null;
      }
    });
    queue = job.catch(() => {}).then(breather);
    partCache.set(key, job);
    // fehlgeschlagen: nicht im Cache lassen, damit es beim nächsten Mal neu versucht wird
    job.then((url) => { if (!url) partCache.delete(key); });
  }
  return partCache.get(key);
}

/** Profilbild für ein Outfit (Promise<dataURL>, null wenn WebGL fehlt) */
export function portrait(ids = {}) {
  const key = keyOf(ids);
  if (!cache.has(key)) {
    // nacheinander rendern (ein gemeinsamer Fahrer)
    const job = queue.then(modelsReady).then(free).then(() => {
      try { return render(ids); } catch (err) { return null; }
    });
    queue = job.catch(() => {}).then(breather);
    cache.set(key, job);
  }
  return cache.get(key);
}

/** Element mit dem Profilbild füllen (Buchstabe bleibt, bis das Bild da ist) */
export function setPortrait(el, ids) {
  if (!el) return;
  el.dataset.outfit = JSON.stringify(ids || {});
  hydrate(el);
}

/** Profilbild entfernen (wieder Buchstabe) */
export function clearPortrait(el) {
  if (!el) return;
  delete el.dataset.outfit;
  el._portraitKey = null;
  el.classList.remove('has-portrait');
  el.style.removeProperty('--portrait');
}

function hydrate(el) {
  let ids;
  try { ids = JSON.parse(el.dataset.outfit || '{}'); } catch (err) { return; }
  const key = keyOf(ids);
  if (el._portraitKey === key) return;
  el._portraitKey = key;
  portrait(ids).then((url) => {
    if (!url || el._portraitKey !== key) return;
    el.style.setProperty('--portrait', `url("${url}")`);
    el.classList.add('has-portrait');
  });
}

// Alles mit data-outfit automatisch füllen (Listen werden oft neu gezeichnet)
function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.dataset && root.dataset.outfit !== undefined) hydrate(root);
  for (const el of root.querySelectorAll('[data-outfit]')) hydrate(el);
}
const mo = new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'attributes') hydrate(m.target);
    else for (const n of m.addedNodes) scan(n);
  }
});
mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-outfit'] });
scan(document.body);
