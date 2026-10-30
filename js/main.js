// ==========================================================================
// main.js – Einstiegspunkt
// Startet Renderer + Park-Szene, Menü, Audio und die Hauptschleife.
// ==========================================================================

import * as THREE from 'three';
import { settings, QUALITY } from './settings.js';
import { buildPark, COLORS } from './park.js';
import { Snow } from './snow.js';
import { MenuCamera } from './camera.js';
import { Menu } from './menu.js';
import { input } from './input.js';
import { audio } from './audio.js';

const ui = document.getElementById('ui');
const canvas = document.getElementById('scene');
const fadeEl = document.querySelector('.scene-fade');
const fpsEl = document.getElementById('fps');
const clockEl = document.getElementById('clock');

const isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
if (isTouch) document.body.classList.add('is-touch');

// --------------------------------------------------------------------------
// Schriften abwarten (Canvas-Texturen im Park nutzen Anton/Plex Mono),
// aber nie länger als 2 s – lieber Fallback-Font als schwarzer Screen.
// --------------------------------------------------------------------------

async function fontsReady() {
  if (!document.fonts) return;
  const loads = Promise.all([
    document.fonts.load('400 100px "Anton"'),
    document.fonts.load('500 12px "IBM Plex Mono"'),
    document.fonts.load('600 12px "IBM Plex Mono"'),
  ]).catch(() => {});
  await Promise.race([loads, new Promise((r) => setTimeout(r, 2000))]);
}

// --------------------------------------------------------------------------
// Audio: erst nach einer Nutzeraktion erlaubt
// --------------------------------------------------------------------------

const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
audio.setVolumes(settings.get('master'), settings.get('sfx'));

// --------------------------------------------------------------------------
// Uhrzeit in der Infozeile
// --------------------------------------------------------------------------

function tickClock() {
  const d = new Date();
  clockEl.textContent = `Ortszeit ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
tickClock();
setInterval(tickClock, 15000);

// --------------------------------------------------------------------------
// 3D-Szene
// --------------------------------------------------------------------------

function createRenderer() {
  try {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.2;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    return r;
  } catch (err) {
    document.body.classList.add('no-webgl');
    return null;
  }
}

async function boot() {
  await fontsReady();

  const menu = new Menu(ui, { isTouch });

  const renderer = createRenderer();
  if (!renderer) {
    menu.startIntro();
    return;
  }

  const quality = () => QUALITY[settings.get('quality')] || QUALITY.mid;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.sky, 70, 420);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 2500);

  // Licht: kühler Himmel, warme tiefe Sonne
  const hemi = new THREE.HemisphereLight(COLORS.ice, COLORS.snow, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1df, 2.4);
  const SUN_OFFSET = new THREE.Vector3(-40, 62, 30);
  sun.shadow.camera.left = -55;
  sun.shadow.camera.right = 55;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const park = buildPark(scene, quality());
  const snow = new Snow(scene, QUALITY.high.snow);
  // Debug: ?cam=0.5 startet die Kamerafahrt in der Mitte
  const camStart = Number(new URLSearchParams(location.search).get('cam')) || 0;
  const menuCam = new MenuCamera(park, camStart);

  // --- Grafikqualität anwenden -------------------------------------------
  function applyQuality() {
    const q = quality();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight, false);

    const size = q.shadowSize || 512;
    if (renderer.shadowMap.enabled !== q.shadows || sun.shadow.mapSize.x !== size) {
      renderer.shadowMap.enabled = q.shadows;
      sun.castShadow = q.shadows;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      // Shader müssen neu kompiliert werden, wenn Schatten an/aus gehen
      scene.traverse((o) => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
      });
    }
    snow.setCount(q.snow);
    park.setQuality(q);
  }
  applyQuality();

  settings.subscribe((key) => {
    if (key === 'quality' || key === null) applyQuality();
    if (key === 'master' || key === 'sfx' || key === null) audio.setVolumes(settings.get('master'), settings.get('sfx'));
    if (key === 'showFps' || key === null) fpsEl.hidden = !settings.get('showFps');
  });
  fpsEl.hidden = !settings.get('showFps');

  // Bildmitte nach rechts verschieben, damit die Kamerafahrt neben dem
  // Menü-Panel stattfindet und nicht dahinter (auf schmalen Screens nicht)
  function frameCamera() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    if (w > 760) camera.setViewOffset(w, h, -w * 0.17, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  frameCamera();

  window.addEventListener('resize', () => {
    frameCamera();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  // --- Hauptschleife -----------------------------------------------------
  let last = performance.now();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  const texel = 110 / 2048;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;

    input.poll(dt);
    menuCam.update(dt, camera, elapsed);
    fadeEl.style.opacity = menuCam.fade.toFixed(3);
    park.update(dt, elapsed);
    snow.update(dt, camera.position, elapsed);

    // Sonne folgt dem Bildausschnitt (auf Texel gerastert gegen Flimmern)
    const f = menuCam.focus;
    sun.target.position.set(Math.round(f.x / texel) * texel, f.y, Math.round(f.z / texel) * texel);
    sun.position.copy(sun.target.position).add(SUN_OFFSET);

    renderer.render(scene, camera);

    // FPS-Anzeige
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      if (!fpsEl.hidden) fpsEl.textContent = `${Math.round(fpsFrames / fpsTime)} FPS`;
      fpsFrames = 0;
      fpsTime = 0;
    }

    requestAnimationFrame(frame);
  }

  // Ersten Frame rendern, dann Intro starten (Szene steht schon hinter dem Menü)
  menuCam.update(0, camera, 0);
  renderer.render(scene, camera);
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
    menu.startIntro();
  });
}

boot();
