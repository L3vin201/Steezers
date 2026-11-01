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

const keyOf = (ids = {}) => OUTFIT_KEYS.map((k) => ids[k] || '').join('|');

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
  if (!stage) stage = setup();
  const { renderer, scene, camera, rig } = stage;
  applyOutfit(rig, resolveOutfit(ids));
  syncRig(rig);
  rig.root.updateMatrixWorld(true);
  const head = rig.head.getWorldPosition(new THREE.Vector3());
  // Kopf mit Helm füllt das Bild, etwas Platz oben, Kinn/Kragen unten angeschnitten
  camera.position.set(head.x + 0.08, head.y + 0.05, head.z + 0.92);
  camera.lookAt(head.x, head.y + 0.02, head.z);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
}

/** Profilbild für ein Outfit (Promise<dataURL>, null wenn WebGL fehlt) */
export function portrait(ids = {}) {
  const key = keyOf(ids);
  if (!cache.has(key)) {
    // nacheinander rendern (ein gemeinsamer Fahrer)
    const job = queue.then(modelsReady).then(() => {
      try { return render(ids); } catch (err) { return null; }
    });
    queue = job.catch(() => {});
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
