// ==========================================================================
// main.js – Einstiegspunkt
// Startet Renderer + Park-Szene, Menü, Spiel, Audio und die Hauptschleife.
// Zwei Modi: 'menu' (Kamerafahrt hinter dem Menü) und 'game' (Fahren).
// ==========================================================================

import * as THREE from 'three';
import { settings, QUALITY, mouseRadPerPx } from './settings.js';
import { buildPark, setLine, LINE, COLORS, loadRailModel } from './park.js';
import { lineById, loadLineId, MOODS } from './lines.js';
import { registerStoredParks } from './parkbuilder.js';

registerStoredParks();
import { Snow } from './snow.js';
import { hasParkPhoto, captureParkPhoto } from './parkphoto.js';
import { MenuCamera } from './camera.js';
import { Menu } from './menu.js';
import { Game } from './game.js';
import { Avatar, KeyArt } from './avatar.js';
import { loadRiderModel, loadSkiModel, loadPoleModel } from './player.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { auth } from './auth.js';
import { createPost } from './post.js';
import { soundtrack } from './soundtrack.js';
import { initMusicUI } from './music-ui.js';
import { initSideMenu } from './side-menu.js';
import { crewHome } from './crew-home.js';
import { initHomeCards } from './home-cards.js';
import { party } from './party.js';
import { RemoteRiders, PartyBoard } from './remote.js';
import { crewGame } from './crew-game.js';
import { lodge } from './lodge.js';
import { ghost } from './ghost.js';
import { CrewChat } from './crew-chat.js';
import { enableTouch, updateTouch, endTouchFrame } from './touch.js';
import { VideoExport } from './videoexport.js';
import { MenuVillage } from './menuvillage.js';
import { holdPortraits } from './portrait.js';
import { GATE, GATE_PARK } from './gate.js';
import { RELEASE_AT } from './news.js';
import { initAdvent } from './advent.js';
import { levelInfo, fmtXp } from './xp.js';

initAdvent();
import { setMenuBg, showMenuBg, menuBgCovers, setLoaderBg, loaderHasImage } from './menubg.js';

const ui = document.getElementById('ui');
const canvas = document.getElementById('scene');
const fadeEl = document.querySelector('.scene-fade');
const fpsEl = document.getElementById('fps');
const clockEl = document.getElementById('clock');

// Nur echte Touch-Geräte ohne Maus (Laptops mit Touchscreen haben eine Maus).
// Sobald eine Taste gedrückt wird, ist klar: Tastatur vorhanden → Hinweis weg.
const touchState = { on: !window.matchMedia('(any-pointer: fine)').matches };
if (touchState.on) {
  const setTouch = (on) => {
    touchState.on = on;
    document.body.classList.toggle('is-touch', on);
    enableTouch(on);
  };
  setTouch(true);
  // Tippen in Textfelder (Party-Code, Name, Chat) oder auf der Bildschirm-
  // Tastatur zählt nicht als echte Tastatur – sonst wäre die Touch-Steuerung weg
  window.addEventListener('keydown', (e) => {
    if (!touchState.on) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (!e.key || e.key === 'Unidentified' || e.key === 'Process' || e.isComposing) return;
    setTouch(false);
  });
  // Wieder Bildschirm berührt: Touch-Steuerung zurück
  window.addEventListener('touchstart', () => { if (!touchState.on) setTouch(true); }, { passive: true });
}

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
window.addEventListener('steezers:run', () => auth.track('run_finish'));
// jeder Run zählt (auch Neustart mit R und neuer Run nach dem Lift) – vorher
// nur der Drop in, darum war die Finish-Rate zu hoch (bis über 100 %)
window.addEventListener('steezers:runStart', () => auth.track(party.isCrew ? 'party_ride' : 'run_start'));
window.addEventListener('keydown', unlockAudio);
audio.setVolumes(settings.get('master'), settings.get('sfx'));

// --------------------------------------------------------------------------
// Uhrzeit in der Infozeile
// --------------------------------------------------------------------------

function tickClock() {
  const d = new Date();
  clockEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
tickClock();
setInterval(tickClock, 15000);

// --------------------------------------------------------------------------
// 3D-Szene
// --------------------------------------------------------------------------

// --------------------------------------------------------------------------
// Himmel: Verlauf Boden → Horizont → Mitte → oben, weicher Sonnenhof in der
// Farbe der Stimmung, bei Nacht Sterne. Wird auch als Umgebungslicht genutzt.
// Farben kommen aus der Stimmung der Line (lines.js, setSkyMood).
// --------------------------------------------------------------------------

function buildSky(sunDir) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x7fb2c8) },
      mid: { value: new THREE.Color(0xa9cad6) },
      horizon: { value: new THREE.Color(COLORS.sky) },
      bottom: { value: new THREE.Color(0xeef1ee) },
      glow: { value: new THREE.Color(0xfff5e0) },
      stars: { value: 0 },
      moon: { value: 0 },
      clouds: { value: 0 },
      sunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // immer ganz hinten
      }`,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 mid;
      uniform vec3 horizon;
      uniform vec3 bottom;
      uniform vec3 glow;
      uniform float stars;
      uniform float moon;
      uniform float clouds;
      uniform vec3 sunDir;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 sd = normalize(sunDir);
        float s = max(dot(d, sd), 0.0);
        vec3 col;
        if (h > 0.0) {
          // Luftschicht: am Horizont dichter Dunst, nach oben schnell tiefes Blau
          float t = pow(h, 0.45);
          col = mix(horizon, mid, smoothstep(0.0, 0.42, t));
          col = mix(col, top, smoothstep(0.35, 1.0, t));
        } else {
          col = mix(horizon, bottom, smoothstep(0.0, -0.25, h));
        }
        // Streulicht: zur Sonne hin heller und wärmer (nahe am Horizont am stärksten)
        col = mix(col, horizon * 1.08, pow(s, 5.0) * 0.4 * (1.0 - smoothstep(0.0, 0.7, h)));
        // Wolken: dünne Schleier in der Höhe, von der Sonne angestrahlt
        if (clouds > 0.0 && h > 0.0) {
          vec2 uv = d.xz / (h + 0.12) * 1.3;
          float n = fbm(uv + vec2(3.7, 1.2));
          float wisp = fbm(uv * vec2(3.5, 0.9) + n * 1.6);
          float cov = smoothstep(0.52 - 0.18 * clouds, 0.85, wisp * 0.6 + n * 0.55) * clouds;
          cov *= smoothstep(0.06, 0.3, h) * (1.0 - smoothstep(0.6, 0.95, h) * 0.5);
          vec3 lit = mix(vec3(0.86, 0.88, 0.92), glow, 0.35) + glow * pow(s, 6.0) * 0.6;
          vec3 shade = mix(horizon, mid, 0.5) * 0.85;
          vec3 cc = mix(shade, lit, smoothstep(0.3, 0.9, n));
          col = mix(col, cc, cov * 0.7);
        }
        // Sterne: einzelne Zellen hoch am Himmel (mehr Sterne bei stars > 1)
        if (stars > 0.0) {
          vec3 cell = floor(d * 260.0);
          float st = step(1.0 - 0.0025 * stars, hash(cell)) * smoothstep(0.08, 0.45, h);
          col += vec3(0.9, 0.92, 1.0) * st * min(stars, 1.0) * (0.45 + 0.55 * hash(cell + 7.0));
        }
        if (moon > 0.0) {
          // Mond: Scheibe mit Kratern und Randabdunklung, weicher Hof drumherum
          vec3 t1 = normalize(cross(sd, vec3(0.0, 1.0, 0.0)));
          vec3 t2 = cross(t1, sd);
          vec2 uv = vec2(dot(d, t1), dot(d, t2)) / 0.03;
          float r = length(uv);
          float disc = (1.0 - smoothstep(0.96, 1.0, r)) * step(0.0, dot(d, sd));
          float crater = 0.0;
          crater += 1.0 - smoothstep(0.16, 0.2, length(uv - vec2(-0.32, 0.25)));
          crater += 1.0 - smoothstep(0.1, 0.13, length(uv - vec2(0.3, -0.18)));
          crater += 1.0 - smoothstep(0.22, 0.27, length(uv - vec2(0.12, 0.45)));
          crater += 1.0 - smoothstep(0.08, 0.1, length(uv - vec2(-0.1, -0.5)));
          vec3 moonCol = vec3(0.96, 0.97, 1.0) * (1.0 - 0.18 * crater) * (1.0 - 0.25 * r * r);
          col = mix(col, moonCol * 1.25, disc * moon);
          col += glow * (pow(s, 120.0) * 0.45 + pow(s, 12.0) * 0.12) * moon;
        } else {
          // Sonne: helle Scheibe (wird vom Tonemapping weiss) + enger Glanz
          float disc = smoothstep(0.99955, 0.9998, s);
          col += glow * (disc * 18.0 + pow(s, 600.0) * 1.5 + pow(s, 48.0) * 0.25 + pow(s, 8.0) * 0.08);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

function createRenderer() {
  try {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    // AgX: neutrales Weiss im Schnee, Lichter laufen weich aus (ACES färbte
    // Schnee rosa/lila und machte Schatten zu dunkel)
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.2;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    return r;
  } catch (err) {
    document.body.classList.add('no-webgl');
    return null;
  }
}

// Startbildschirm (index.html): Fortschritt melden und am Ende ausblenden
// Grosses Update: Hinweis-Seite mit nur Big Air (Schalter in js/gate.js)
const UPDATE_GATE = GATE;
let showGate = () => {};

const bootStep = (p, label) => window.bootProgress && window.bootProgress(p, label);
let booted = false;
const bootDone = (onLeave) => {
  booted = true;
  if (window.bootDone) window.bootDone(onLeave);
  else if (onLeave) onLeave();
};

/** Anonyme Besuchszahlen: Besuch, Besucher des Tages, neuer Besucher, Handy */
function countVisit() {
  auth.track('visit');
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem('steezers.seen.day') !== today) {
      localStorage.setItem('steezers.seen.day', today);
      auth.track('visitor');
      if (!localStorage.getItem('steezers.seen.first')) {
        localStorage.setItem('steezers.seen.first', today);
        auth.track('new_visitor');
      }
      // Handy: einmal pro Spieler und Tag (vorher bei jedem Neuladen)
      if (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820) auth.track('mobile');
    }
  } catch (err) { /* Speicher gesperrt: nur der Besuch zählt */ }
}

/**
 * Wochen-Belohnung (Top 3 der Weekly-Rangliste): Popup auf Home, sobald der
 * Ladebildschirm weg ist und nichts anderes offen ist.
 */
function weeklyRewardPopup(menu) {
  const show = (detail) => {
    if (!detail || detail.shown) return;
    detail.shown = true;
    const { gained, rewards } = detail;
    if (!gained) return;
    const best = (rewards || []).slice().sort((a, b) => a.rank - b.rank)[0];
    const name = best ? (lineById(best.park) || {}).name || best.park : '';
    const text = best ? `#${best.rank} on ${name} last week` : 'Weekly podium';
    const more = rewards.length > 1;
    const t0 = performance.now();
    const tick = () => {
      if (performance.now() - t0 > 600000) return;
      const boot = document.getElementById('boot');
      if ((boot && boot.isConnected) || menu.busy || menu.introRunning || menu.inGame || !document.getElementById('confirm').hidden) { setTimeout(tick, 800); return; }
      menu.confirm(text, { steez: gained, sub: `${more ? `For ${rewards.length} podiums. ` : ''}New week, new board – go defend it.`, ok: 'Nice', no: 'Close' });
    };
    setTimeout(tick, 1200);
  };
  window.addEventListener('steezers:weekly', (e) => show(e.detail));
  show(auth.weeklyPending);   // schon abgeholt, bevor das Menü bereit war
}

/**
 * Geschenk vom Admin: Popup "From Steezers" mit Steez und Nachricht
 * (eins nach dem anderen, sobald nichts anderes offen ist)
 */
function giftPopup(menu) {
  const queue = [];
  let busy = false;
  const next = () => {
    if (busy || !queue.length) return;
    const boot = document.getElementById('boot');
    if ((boot && boot.isConnected) || menu.busy || menu.introRunning || menu.inGame || !document.getElementById('confirm').hidden) { setTimeout(next, 800); return; }
    busy = true;
    const g = queue.shift();
    menu.confirm('From Steezers', { steez: g.amount, sub: g.message || 'A little gift from the Steezers team.', ok: 'Thanks!', no: 'Close' })
      .then(() => { busy = false; setTimeout(next, 300); });
  };
  const add = (list) => { if (!Array.isArray(list) || list.shown) return; list.shown = true; queue.push(...list); setTimeout(next, 1200); };
  window.addEventListener('steezers:gifts', (e) => add(e.detail));
  add(auth.giftsPending);
}

/**
 * Einmaliges Popup auf Home (Wunsch des Besitzers): beim ersten Öffnen nach
 * einem grossen Update. Neue Meldung = neue id (dann sieht es jeder wieder einmal).
 */
const HOME_NOTE = { id: 'timberline-rebuilt-2026-11', line: 'timberline', text: 'Timberline got an update', sub: 'Rebuilt into the terrain – try it yourself.', ok: 'Ride Timberline', no: 'Later' };
function homeNoteOnce(menu) {
  const key = `steezers.note.${HOME_NOTE.id}`;
  try { if (localStorage.getItem(key)) return; } catch (err) { return; }
  const t0 = performance.now();
  const tick = () => {
    if (performance.now() - t0 > 120000) return;
    const boot = document.getElementById('boot');
    const loading = !!(boot && boot.isConnected);   // Ladebildschirm noch da
    if (loading || menu.current !== 'main' || menu.busy || menu.introRunning || menu.inGame || !document.getElementById('confirm').hidden) { setTimeout(tick, 600); return; }
    try { localStorage.setItem(key, '1'); } catch (err) { /* egal */ }
    menu.confirm(HOME_NOTE.text, { sub: HOME_NOTE.sub, ok: HOME_NOTE.ok, no: HOME_NOTE.no }).then((yes) => {
      if (!yes) return;
      menu.selectLine(HOME_NOTE.line, true);
      menu.startGame();
    });
  };
  setTimeout(tick, 1500);   // erst nach dem Ladebildschirm und dem Menü-Intro
}

async function boot() {
  countVisit();
  bootStep(30, 'Loading');
  await fontsReady();
  bootStep(40, 'Building the park');

  let mode = 'menu';
  let game = null;
  let selectLine = () => {};
  let frameCamera = () => {};
  let applyResolution = () => {};
  let vexport = null;   // Video-Export (Replay → MP4)

  // Im Menü ist die Szene unscharf: dann reicht eine geringere Auflösung
  const setMenuLook = (on) => {
    canvas.classList.toggle('is-blurred', on);
    showMenuBg(on);
    applyResolution();
  };

  const menu = new Menu(ui, {
    touchState,
    onSelectLine: (id) => selectLine(id),
    onStartGame: (lineId) => {
      // Park beim ersten Drop in bauen (beim Seitenstart nur aufgeschoben)
      selectLine(lineId || shownDef.id, true);
      mode = 'game';
      setMenuLook(false);
      frameCamera();
      game.start();
      // Crew: jeder fährt seinen Park – wer im gleichen Park ist, sieht die anderen
      party.setState('riding', LINE.id);
      auth.setActivity({ act: 'riding', park: LINE.id });
      board.render();
      audio.setAmbience(0.05);
      // Park erst hier vorwärmen (hinter dem Ladebildschirm), nicht beim Start
      // der Seite: im Menü steht das Dorf, der Park wird dort nicht gebraucht
      if (warmedDef !== shownDef) warmPark();
      // fertig geladen = alle Shader kompiliert und ein paar Bilder gezeichnet
      // (dabei landen auch Texturen und Geometrie auf der Grafikkarte)
      return (async () => {
        try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (err) { /* egal */ }
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
      })();
    },
    onExitGame: () => {
      showGate(true);   // während des Updates zurück auf die Hinweis-Seite
      mode = 'menu';
      game.paused = false;
      game.stop();
      party.setState('lobby', '');
      auth.setActivity({ act: 'menu', park: '' });
      setMenuLook(true);
      frameCamera();
      audio.setAmbience(0);   // im Menü/Lobby still: kein Rauschen, das wie Fahren klingt
    },
    onResume: () => {
      game.paused = false;
    },
    onRestart: () => {
      // nach dem Ziel ("Ride again"): mit dem Lift hoch, sonst neu am Start
      if (game.phase === 'base') game.takeLift();
      else game.restart();
    },
    // Replay aus der Pause oder nach dem Ziel; beim Verlassen zurück dorthin
    onReplay: (origin) => (auth.track('replay'), game.replay.start(() => {
      menu.replaying = false;
      if (origin === 'results') menu.openResults(game.results());
      else menu.openPause(game.stats());
    })),
  });

  // Vorschaubilder (Shop, Locker, Profil) erst nach dem Start rendern und nie
  // während Intro, Ladebildschirm oder Fahrt – sonst hängt es auf schwachen Geräten
  holdPortraits(() => !booted || menu.introRunning || menu.busy || menu.inGame);

  const renderer = createRenderer();
  if (!renderer) {
    bootDone(() => menu.startIntro());
    return;
  }

  // Performance auf sehr schwachen Geräten: einmal automatisch auf "lite" (ohne Schatten/Nachbearbeitung)
  const LITE_KEY = 'steezers.lite.v1';
  let liteMode = false;
  try { liteMode = localStorage.getItem(LITE_KEY) === '1'; } catch (err) { /* */ }
  const quality = () => {
    const k = settings.get('quality');
    if (k === 'low' && liteMode) return QUALITY.lite;
    return QUALITY[k] || QUALITY.mid;
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.sky, 90, 520);

  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 2500);
  // Nachbearbeitung (Bloom, Farbkorrektur, Umgebungsverdeckung) je nach Grafikstufe
  const post = createPost(renderer, scene, camera);

  // Licht: kühler Himmel, warme tiefe Sonne
  const SUN_OFFSET = new THREE.Vector3(-62, 34, 22); // wird von der Stimmung gesetzt
  const hemi = new THREE.HemisphereLight(COLORS.ice, COLORS.snow, 0.7);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.9);

  // Himmel + daraus gerechnetes Umgebungslicht (weiche Reflexe auf Schnee, Metall, Brille)
  const sky = buildSky(SUN_OFFSET);
  scene.add(sky);
  const envScene = new THREE.Scene();
  const envSky = buildSky(SUN_OFFSET);
  envScene.add(envSky);

  // Stimmung der Line: Himmel, Sonne, Nebel, Umgebungslicht, Belichtung
  function applyMood(mood) {
    post.setMood(Object.keys(MOODS).find((k) => MOODS[k] === mood));
    for (const m of [sky.material, envSky.material]) {
      const u = m.uniforms;
      u.top.value.setHex(mood.sky.top);
      u.mid.value.setHex(mood.sky.mid);
      u.horizon.value.setHex(mood.sky.horizon);
      u.bottom.value.setHex(mood.sky.bottom);
      u.glow.value.setHex(mood.sky.glow);
      u.stars.value = mood.sky.stars;
      u.moon.value = mood.sky.moon || 0;
      u.clouds.value = mood.sky.clouds || 0;
      u.sunDir.value.set(...mood.sun.dir).normalize();
    }
    SUN_OFFSET.set(...mood.sun.dir);
    sun.color.setHex(mood.sun.color);
    sun.intensity = mood.sun.intensity;
    hemi.color.setHex(mood.hemi.sky);
    hemi.groundColor.setHex(mood.hemi.ground);
    hemi.intensity = mood.hemi.intensity;
    scene.background.setHex(mood.fog.color);
    scene.fog.color.setHex(mood.fog.color);
    scene.fog.near = mood.fog.near;
    scene.fog.far = mood.fog.far;
    renderer.toneMappingExposure = mood.exposure;
    try { snow.setMood(mood); } catch (err) { /* Schneefall noch nicht gebaut */ }
    // Blende (Kamera-Schnitte, Respawn) in der Nebelfarbe des Parks statt immer weiss
    document.documentElement.style.setProperty('--scene-fog', `#${mood.fog.color.toString(16).padStart(6, '0')}`);
    const pmrem = new THREE.PMREMGenerator(renderer);
    if (scene.environment) scene.environment.dispose();
    scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    pmrem.dispose();
  }
  sun.shadow.camera.left = -55;
  sun.shadow.camera.right = 55;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Gespeicherte Line zuerst setzen, damit der Park gleich richtig gebaut wird
  let shownDef = lineById(loadLineId());
  let warmedDef = null;   // für welchen Park warmPark zuletzt lief
  setLine(shownDef);
  // Rail-Modell (Stützen, Endkappen) vor dem Park laden; ohne Modell: gebaute Ständer
  await loadRailModel().catch((err) => console.warn('Rail model not loaded, using fallback', err));
  // Mit Menü-Dorf ist der Park im Menü nicht zu sehen: erst beim Drop in bauen
  const deferPark = !new URLSearchParams(location.search).has('cam');
  const park = buildPark(scene, quality(), { defer: deferPark });
  const snow = new Snow(scene, QUALITY.high.snow);
  // Debug: ?cam=0.5 startet die Kamerafahrt in der Mitte
  const camStart = Number(new URLSearchParams(location.search).get('cam')) || 0;
  const menuCam = new MenuCamera(park, camStart);
  // Startseite: Skidorf statt Kamerafahrt durch den Park (?cam=… zeigt weiter den Park)
  const menuVillage = new URLSearchParams(location.search).has('cam') ? null : new MenuVillage(scene);
  if (menuVillage) menuVillage.setMood(LINE.mood);
  // Hintergrundbild der Menüs (assets/bg/…/home.jpg); ohne Bild bleibt das 3D-Dorf
  setMenuBg();
  setLoaderBg();
  showMenuBg(mode === 'menu');
  bootStep(62, 'Waxing skis');
  // Fahrer-Modell aus Blender laden (ohne Modell bleibt der Code-Fahrer)
  // Fahrer- und Ski-Modell parallel laden (ohne Modell bleibt der Code-Fahrer bzw. -Ski)
  await Promise.all([
    loadRiderModel().catch((err) => console.warn('Rider model not loaded, using fallback', err)),
    loadSkiModel().catch((err) => console.warn('Ski model not loaded, using fallback', err)),
    loadPoleModel().catch((err) => console.warn('Pole model not loaded, using fallback', err)),
  ]);
  bootStep(88, 'Fitting your rider');
  game = new Game({
    scene,
    park,
    onFinish: (results) => {
      // Ziel: Spiel anhalten, Ergebnis zeigen
      game.paused = true;
      menu.openResults(results);
    },
  });

  // XP eines abgebrochenen Runs (R halten / Neustart): kurz im HUD zeigen.
  // Runs im Ziel zeigt der Ergebnis-Screen.
  window.addEventListener('steezers:xp', (e) => {
    const d = e.detail;
    if (d.finished || !d.gained || mode !== 'game') return;
    const a = levelInfo(d.before);
    const b = levelInfo(d.after);
    if (b.level > a.level) { game.hud.notify(`Level ${b.level}`, 'Level up', `+${fmtXp(d.gained)} XP`); audio.play('finish'); }
    else game.hud.notify(`+${fmtXp(d.gained)} XP`, 'Run aborted', '');
  });

  // Replay als Video in voller Qualität (Bild für Bild, MP4)
  vexport = new VideoExport({
    renderer, post, camera, canvas,
    // während des Exports volle Grafik: Nachbearbeitung und scharfe Schatten
    highQuality: () => {
      post.setQuality('high');
      shadowEvery = 1;
      renderer.shadowMap.autoUpdate = true;
      if (!renderer.shadowMap.enabled || sun.shadow.mapSize.x < 2048) {
        if (!renderer.shadowMap.enabled) scene.traverse((o) => {
          if (!o.material) return;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
        });
        renderer.shadowMap.enabled = true;
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    },
    restore: () => { applyQuality(); frameCamera(); },
  });
  game.replay.exporter = vexport;

  // Party: die anderen Fahrer im Park + Live-Board im HUD
  const remotes = new RemoteRiders(scene, renderer, camera);
  const board = new PartyBoard(document.getElementById('hud-party'), () => party.active && party.members.some((m) => m.id !== party.myId && m.park && m.park === party.myPark));
  // Crew-Games (Score Battle): Host startet auf der Crew-Karte
  crewGame.init(menu, game);
  // Ghost: eigener Bestwert fährt mit (js/ghost.js)
  ghost.init(scene, renderer, camera);
  // Replays-Seite → „Watch replay“: Park laden, Bestwert als Replay abspielen,
  // danach zurück auf die Replays-Seite
  window.addEventListener('steezers:watch', async (e) => {
    const park = e.detail;
    if (!park || menu.busy) return;
    menu.selectLine(park, true);
    await menu.startGame();
    game.paused = true;
    const ok = await ghost.toReplay(game, park);
    if (!ok) { game.paused = false; menu.confirm('No replay yet', { sub: 'Finish a run in this park first – your best run is saved as a replay.', ok: 'OK', no: 'Close' }); return; }
    auth.track('replay');
    menu.replaying = true;
    game.replay.start(async () => {
      menu.replaying = false;
      await menu.exitGame();
      menu.openTab('replays');
    });
  });

  // Eigener Fahrer im Hauptmenü (eigener Renderer, bleibt scharf)
  let avatar = null;
  let lockerAvatar = null;
  let profAvatar = null;
  let accAvatar = null;
  let resAvatar = null;   // Ergebnis-Screen: eigener Fahrer vor der Sponsorenwand (erst beim ersten Ergebnis gebaut)
  let shopAvatar = null;
  let shopTry = null;
  let keyArt = null;
  try {
    avatar = new Avatar(document.getElementById('avatar'), { dist: 4.2, carry: true });
    lockerAvatar = new Avatar(document.getElementById('avatar-locker'));
    // Profilseite eines Freundes: sein Fahrer, gleich wie auf Home
    profAvatar = new Avatar(document.getElementById('prof-avatar'), { dist: 4.2, carry: true, outfitIds: {} });
    menu.friendsView.avatar = profAvatar;
    // eigene Profilseite: der eigene Fahrer mit Skin
    accAvatar = new Avatar(document.getElementById('acc-avatar'), { dist: 4.0, carry: true });
    accAvatar.setMood(MOODS[LINE.mood]);
    crewHome.setMood(MOODS[LINE.mood]);
    profAvatar.setMood(MOODS[LINE.mood]);
    keyArt = new KeyArt(document.getElementById('loader-rider'));
    // Shop: Teil am eigenen Fahrer (Canvas wird beim Öffnen des Shops gebaut)
    window.addEventListener('steezers:shop-try', (e) => {
      shopTry = e.detail;
      if (!shopTry) return;
      const cv = document.getElementById('sz-avatar');
      if (!cv) return;
      if (!shopAvatar || shopAvatar.canvas !== cv) {
        // Shop wurde neu gezeichnet: alten Renderer freigeben (keine WebGL-Kontexte sammeln)
        if (shopAvatar) { shopAvatar.renderer.dispose(); shopAvatar.renderer.forceContextLoss(); }
        shopAvatar = new Avatar(cv, { dist: 4.6, outfitIds: shopTry.ids || shopTry });
        shopAvatar.setMood(MOODS[LINE.mood]);
      }
      shopAvatar.setRider(shopTry.ids || shopTry);
      shopAvatar.setPiece(shopTry.piece || null);
      shopAvatar.resize();
    });
    keyArt.setMood(MOODS[LINE.mood]);
    avatar.setMood(MOODS[LINE.mood]);
    lockerAvatar.setMood(MOODS[LINE.mood]);
  } catch (err) {
    avatar = null;
  }

  // Ergebnis-Screen: eigener Fahrer vor der Sponsorenwand (erst beim ersten Ergebnis gebaut)
  const renderResults = (dt) => {
    if (menu.current !== 'results') return;
    if (resAvatar === null) {
      try { resAvatar = new Avatar(document.getElementById('res-avatar'), { dist: 4.0, carry: true }); resAvatar.setMood(MOODS[LINE.mood]); } catch { resAvatar = false; }
    }
    if (resAvatar) resAvatar.render(dt);
  };

  // Umgebungslicht vom Himmel: hellt Schatten im Schnee hellblau auf (wie echt),
  // Metall (Rails) spiegelt den Himmel deutlich
  const tuneEnv = () => scene.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (m.isMeshStandardMaterial && !m.userData.keepEnv) m.envMapIntensity = m.metalness > 0.5 ? 1.25 : 0.8;
  });
  tuneEnv();
  applyMood(MOODS[LINE.mood]);

  // Line wechseln (vor einem Run, hinter dem Ladebildschirm)
  /**
   * Park vorwärmen: alle Teile (auch ausserhalb des Bildes und ferne Baum-
   * Varianten) einmal zeichnen, damit Geometrie, Texturen, Shader und Schatten
   * auf der Grafikkarte sind. Der Bildschirm zeigt dabei Startbild oder Menü.
   */
  const warmPark = () => {
    if (!park.root) return;
    warmedDef = shownDef;
    const saved = [];
    // ganze Szene (Park, Fahrer, Ski, Schnee, Himmel): im Menü ist vieles versteckt
    scene.traverse((o) => {
      if (o.isMesh || o.isGroup) {
        saved.push([o, o.visible, o.frustumCulled]);
        o.visible = true;
        o.frustumCulled = false;
      }
    });
    const cx = park.centerX(20);
    const cy = park.heightAt(cx, 20);
    const pos = camera.position.clone();
    const quat = camera.quaternion.clone();
    camera.position.set(cx, cy + 6, -10);
    camera.lookAt(cx, cy, -60);
    try {
      if (renderer.compile) renderer.compile(scene, camera);
      // genau wie im Spiel zeichnen (Schatten + Nachbearbeitung), damit auch
      // diese Shader und Puffer schon bereit sind
      post.render(0);
    } catch (err) { /* egal */ }
    for (const [o, v, f] of saved) { o.visible = v; o.frustumCulled = f; }
    camera.position.copy(pos);
    camera.quaternion.copy(quat);
  };

  selectLine = (id, now = false) => {
    // Fahrer im Menü, im Locker und auf dem Ladebildschirm im Licht des Parks
    for (const r of [keyArt, avatar, lockerAvatar, profAvatar, accAvatar, crewHome]) if (r) r.setMood(MOODS[lineById(id).mood]);
    // eigene Parks: nach jeder Änderung im Builder neu aufbauen (neues def-Objekt)
    const def = lineById(id);
    if (menuVillage) menuVillage.setMood(def.mood);
    if (def === shownDef && park.root) return;
    // Im Menü steht das Dorf vor dem Park: den Park erst beim Losfahren bauen
    // (hinter dem Ladebildschirm). Vorher wurde er bei jedem Seitenwechsel
    // gebaut und vorgewärmt – das liess schwache Laptops sekundenlang hängen.
    if (menuVillage && mode === 'menu' && !now) return;
    shownDef = def;
    park.load(def);
    menuCam.rebuild(park);
    applyMood(MOODS[def.mood]);
    tuneEnv();
    // neuer Park im Menü: kurz danach vorwärmen (der Klick reagiert sofort)
    if (mode === 'menu') setTimeout(() => { if (warmedDef !== shownDef) warmPark(); }, 60);
  };

  // --- Grafikqualität anwenden -------------------------------------------
  // Dynamische Auflösung: läuft es nicht flüssig, rendert das Spiel mit
  // etwas weniger Pixeln (bis 75 %) und geht wieder hoch, sobald Luft ist.
  // Bringt weniger Pixel nichts (Bildrate von etwas anderem begrenzt, z. B.
  // Energiesparmodus), geht es sofort zurück auf volle Schärfe und versucht
  // es eine Weile nicht mehr. Umgestellt wird vor dem Zeichnen (kein Flackern).
  const DYNAMIC_RES = false;   // aus (Flackern/Hänger beim Umschalten), Qualität regelt autoQuality
  const dyn = { scale: 1, t: 0, frames: 0, good: 0, bad: 0, warm: 0, pending: null, probe: null, pause: 0 };
  applyResolution = () => {
    const q = quality();
    const full = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    const base = mode === 'menu' ? Math.min(full, 1) : full;
    const pr = Math.max(0.75, base * dyn.scale);
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    post.setSize(window.innerWidth, window.innerHeight, pr);
  };
  const dynamicResolution = (realDt) => {
    if (dyn.pause > 0) { dyn.pause -= realDt; return; }
    // Pause, Ladebildschirm und verdecktes Menü zählen nicht
    if ((mode === 'game' && (game.paused || !menu.loaderEl.hidden)) || (mode === 'menu' && menuBgCovers()) || document.hidden) {
      dyn.t = 0; dyn.frames = 0; dyn.warm = 0;
      return;
    }
    if (dyn.warm < 2) { dyn.warm += realDt; return; }  // Shader kompilieren
    dyn.t += realDt;
    dyn.frames++;
    if (dyn.t < 1.5) return;
    const fps = dyn.frames / dyn.t;
    dyn.t = 0;
    dyn.frames = 0;
    // Hat das letzte Absenken geholfen? Sonst zurück auf volle Schärfe
    if (dyn.probe) {
      const helped = fps > dyn.probe.fps * 1.12;
      if (!helped) { dyn.pending = 1; dyn.pause = 40; dyn.bad = 0; }
      dyn.probe = null;
      return;
    }
    if (fps < 48) {
      if (++dyn.bad >= 2 && dyn.scale > 0.76) {
        dyn.probe = { fps };
        dyn.pending = Math.max(0.75, dyn.scale - 0.125);
        dyn.bad = 0;
      }
      dyn.good = 0;
    } else {
      dyn.bad = 0;
      if (fps > 57 && dyn.scale < 1 && ++dyn.good >= 3) { dyn.pending = Math.min(1, dyn.scale + 0.125); dyn.good = 0; }
    }
  };
  /** vor dem Zeichnen aufrufen: geänderte Auflösung übernehmen */
  const applyPendingResolution = () => {
    if (dyn.pending == null) return;
    if (Math.abs(dyn.pending - dyn.scale) > 0.01) {
      // Hin und Her (runter, wieder rauf …) erkennen: dann lange Ruhe. Jeder
      // Wechsel legt die Bildpuffer neu an – auf manchen Laptops blitzt das
      // schwarz auf, darum selten wechseln.
      const up = dyn.pending > dyn.scale;
      if (dyn.lastDir != null && up !== dyn.lastDir) dyn.flips = (dyn.flips || 0) + 1;
      dyn.lastDir = up;
      dyn.scale = dyn.pending;
      applyResolution();
      dyn.pause = Math.max(dyn.pause, (dyn.flips || 0) >= 2 ? 120 : 10);
    }
    dyn.pending = null;
  };

  let shadowEvery = 1;
  let shadowFrame = 0;
  function applyQuality() {
    const q = quality();
    post.setQuality(q.post || settings.get('quality'));
    applyResolution();

    const size = q.shadowSize || 512;
    const type = q.softShadows === false ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    if (renderer.shadowMap.enabled !== q.shadows || sun.shadow.mapSize.x !== size || renderer.shadowMap.type !== type) {
      renderer.shadowMap.enabled = q.shadows;
      renderer.shadowMap.type = type;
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
    // Performance: Schatten nur jedes 2. Bild neu berechnen (Landschaft steht still)
    shadowEvery = q.shadows && q.shadowEvery ? q.shadowEvery : 1;
    renderer.shadowMap.autoUpdate = shadowEvery === 1;
    // Performance: Fahrer wirft keinen Schatten (sein Schatten hinkte sonst ein Bild hinterher)
    if (game && game.player && game.player.rig) game.player.rig.root.traverse((o) => { if (o.isMesh) o.castShadow = shadowEvery === 1; });
    renderer.shadowMap.needsUpdate = true;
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

  // Im Menü: Bildmitte nach rechts verschieben, damit die Kamerafahrt neben
  // dem Menü-Panel stattfindet. Im Spiel: normale, zentrierte Kamera.
  frameCamera = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    if (mode === 'menu') {
      camera.fov = 48;
      if (w > 760) camera.setViewOffset(w, h, -w * 0.15, 0, w, h);
      else camera.clearViewOffset();
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  };
  frameCamera();

  window.addEventListener('resize', () => {
    frameCamera();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  // --- Umschauen: rechte Maustaste halten und Maus bewegen -------------------
  // Maus wird dabei gefangen (Pointer Lock), damit sie nicht aus dem Fenster läuft.
  // Loslassen → Kamera gleitet zurück hinter den Fahrer.
  const canLook = () => mode === 'game' && !game.paused && menu.inGame && game.phase !== 'lift';
  window.addEventListener('contextmenu', (e) => { if (mode === 'game') e.preventDefault(); });
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 2 || !canLook()) return;
    e.preventDefault();
    game.chase.orbiting = true;
    try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* ohne Lock geht es auch */ }
  });
  const stopLook = () => {
    if (!game || !game.chase.orbiting) return;
    game.chase.orbiting = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };
  window.addEventListener('mouseup', (e) => { if (e.button === 2) stopLook(); });
  // Esc (Pause) hebt den Pointer Lock auf: dann auch das Umschauen beenden
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas) stopLook(); });
  window.addEventListener('blur', stopLook);
  window.addEventListener('mousemove', (e) => {
    if (!game || !game.chase.orbiting || !canLook()) return;
    const k = mouseRadPerPx(settings.get('mouseSens'));
    game.chase.orbit(e.movementX * k, e.movementY * k);
  });

  // Grafik "Low": keine Glas-Weichzeichner im Menü (kosten auf schwachen
  // Grafikchips viel und flackerten dort teils schwarz)
  const syncQualityClass = () => document.documentElement.classList.toggle('q-low', settings.get('quality') === 'low');
  settings.subscribe(syncQualityClass);
  syncQualityClass();

  // --- Grafik automatisch (nur einmal, beim ersten Run) --------------------
  // Läuft das Spiel zu langsam, eine Stufe runter. Nie, wenn die Grafik schon
  // von Hand eingestellt wurde.
  const AUTOQ_KEY = 'steezers.autoq.v1';
  let autoQ = null;
  try { if (!localStorage.getItem(AUTOQ_KEY)) autoQ = { t: 0, frames: 0, warm: 0 }; } catch (err) { /* */ }
  const autoQDone = (why) => { autoQ = null; try { localStorage.setItem(AUTOQ_KEY, why); } catch (err) { /* */ } };
  settings.subscribe((key) => { if ((key === 'quality' || key === null) && autoQ && !autoQ.applying) autoQDone('user'); });
  const noteEl = document.getElementById('hud-note');
  const showNote = (text) => {
    if (!noteEl) return;
    noteEl.textContent = text;
    noteEl.classList.add('is-on');
    setTimeout(() => noteEl.classList.remove('is-on'), 5000);
  };
  // Performance mit Licht/Schatten zu langsam? Einmal messen und dann auf "lite"
  const LITECHECK_KEY = 'steezers.litecheck.v1';
  let liteQ = null;
  try { if (!localStorage.getItem(LITECHECK_KEY) && !liteMode) liteQ = { t: 0, frames: 0, warm: 0 }; } catch (err) { /* */ }
  settings.subscribe((key) => {
    // Grafik von Hand gewählt: neu messen dürfen
    if (key === 'quality' && !(autoQ && autoQ.applying) && !(liteQ && liteQ.applying)) {
      const was = liteMode;
      liteMode = false;
      try { localStorage.removeItem(LITE_KEY); localStorage.removeItem(LITECHECK_KEY); } catch (err) { /* */ }
      liteQ = { t: 0, frames: 0, warm: 0 };
      if (was) applyQuality();
    }
  });
  const liteCheck = (realDt) => {
    if (!liteQ || autoQ || settings.get('quality') !== 'low' || mode !== 'game' || game.paused || menu.busy || game.phase === 'lift') return;
    if (liteQ.warm < 2) { liteQ.warm += realDt; return; }
    liteQ.t += realDt;
    liteQ.frames++;
    if (liteQ.t < 5) return;
    const fps = liteQ.frames / liteQ.t;
    if (fps < 26) {
      liteMode = true;
      try { localStorage.setItem(LITE_KEY, '1'); } catch (err) { /* */ }
      applyQuality();
      showNote('Graphics simplified for smoother riding · change it in Settings');
    }
    try { localStorage.setItem(LITECHECK_KEY, fps < 26 ? 'lite' : 'ok'); } catch (err) { /* */ }
    liteQ = null;
  };
  const autoQuality = (realDt) => {
    if (!autoQ || mode !== 'game' || game.paused || menu.busy || game.phase === 'lift') return;
    // die ersten 2 s überspringen (Shader kompilieren, Laden)
    if (autoQ.warm < 2) { autoQ.warm += realDt; return; }
    autoQ.t += realDt;
    autoQ.frames++;
    if (autoQ.t < 5) return;
    const fps = autoQ.frames / autoQ.t;
    const q = settings.get('quality');
    let next = null;
    if (fps < 26 && q !== 'low') next = 'low';
    else if (fps < 40 && q === 'high') next = 'mid';
    else if (fps < 40 && q === 'mid') next = 'low';
    if (next) {
      autoQ.applying = true;
      settings.set('quality', next);
      showNote(`Graphics set to ${next === 'low' ? 'Performance' : 'Balanced'} for smoother riding · change it in Settings`);
    }
    autoQDone(next ? `auto-${next}` : 'ok');
  };

  // --- Hauptschleife -----------------------------------------------------
  let last = performance.now();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  const texel = 110 / 2048;

  function frame(now) {
    const realDt = Math.max(0, (now - last) / 1000);
    // Video-Export: feste Zeit pro Bild (30 oder 60 fps), egal wie schnell das Gerät rendert
    const exportStep = !!(vexport && vexport.active && vexport.ready && !vexport.busy);
    const dt = vexport && vexport.active ? (exportStep ? vexport.dt : 0) : Math.min(0.05, realDt);
    last = now;
    elapsed += dt;

    input.poll(dt);

    let focus;
    let fade;
    if (mode === 'game') {
      if (game.replay.active) {
        ghost.hide();
        if (!(vexport && vexport.active) || exportStep) game.replay.update(dt, camera);
      } else if (!game.paused) {
        const controls = input.gameControls();
        if (controls.pause && !menu.busy && menu.inGame) {
          // Esc / Start: Pause statt direkt raus
          game.paused = true;
          menu.openPause(game.stats());
        } else {
          // rechter Stick: umschauen, solange er ausgelenkt ist
          if (!game.chase.orbiting || game.chase._byStick) {
            const stick = Math.abs(controls.lookX) + Math.abs(controls.lookY) > 0;
            game.chase.orbiting = stick;
            game.chase._byStick = stick;
            if (stick) game.chase.orbit(controls.lookX * dt * 2.6, controls.lookY * dt * 1.8);
          }
          game.audible = menu.inGame;
          game.update(dt, camera, controls);
          ghost.tick(dt, game);
        }
      }
      // Party: eigene Position senden (auch in der Pause, sonst verschwindet man), andere zeigen
      // Party-Run: senden und die anderen zeigen. Solo-Run (von der Startseite):
      // nichts senden, niemand anderes im Park, kein Live-Board
      if (party.active) {
        if (party.state !== 'lobby') party.setState(game.paused ? 'paused' : 'riding');
        party.tick(dt, game);
        remotes.update(dt);
      } else if (remotes.list.size) remotes.clear();
      if (!game.replay.active) renderResults(dt);
      crewGame.tick();
      // Lodge: beim Fahren oben rechts, im Pausenmenü oben links (Unterseiten der Pause: weg)
      lodge.sync(menu.busy || game.replay.active ? '' : game.paused ? (menu.current === 'pause' ? 'pause' : '') : menu.inGame ? 'game' : '');
      focus = game.replay.active ? game.replay.focus : game.focus;
      fade = game.replay.active ? 0 : game.fade;
    } else {
      if (menuVillage) menuVillage.update(dt, camera);
      else menuCam.update(dt, camera, elapsed);
      if (menu.current === 'main' && !menu.inGame) {
        // in einer Crew: alle Fahrer der Crew statt nur dem eigenen
        if (crewHome.on) crewHome.render(dt);
        else if (avatar) avatar.render(dt);
      }
      if (lockerAvatar && menu.current === 'locker') lockerAvatar.render(dt);
      if (profAvatar && menu.current === 'profile') profAvatar.render(dt);
      if (accAvatar && menu.current === 'account' && auth.signedIn) accAvatar.render(dt);
      renderResults(dt);
      crewGame.tick();
      lodge.sync(menu.current === 'main' && !menu.inGame && !menu.busy ? 'home' : '');   // auch im Intro (blendet mit ein)
      // Shop verlassen: Fahrer-Renderer freigeben (ältere Handys erlauben nur
      // wenige 3D-Ansichten gleichzeitig, sonst bleiben Seiten leer)
      if (shopAvatar && menu.current !== 'shop') {
        const cv = shopAvatar.canvas;
        shopAvatar.renderer.dispose();
        shopAvatar.renderer.forceContextLoss();
        // frische Leinwand: auf einer verlorenen lässt sich kein neuer Renderer bauen
        if (cv && cv.isConnected) cv.replaceWith(cv.cloneNode(false));
        shopAvatar = null;
        shopTry = null;
      }
      if (shopAvatar && shopTry && menu.current === 'shop') shopAvatar.render(dt);
      if (menu.current === 'party') menu.partyView.renderFrame(dt);
      if (remotes.list.size) remotes.clear();
      focus = menuVillage ? menuVillage.focus : menuCam.focus;
      fade = menuVillage ? 0 : menuCam.fade;
    }
    fadeEl.style.opacity = fade.toFixed(3);
    soundtrack.setDuck(mode === 'game' && !game.paused ? 0.8 : 1);
    // Ladebildschirm: Fahrer im Sprung
    if (keyArt && !menu.loaderEl.hidden && !loaderHasImage()) keyArt.render(dt);

    if (menuVillage) {
      const inMenu = mode === 'menu';
      menuVillage.setActive(inMenu);
      if (park.root) park.root.visible = !inMenu;
    }
    // Menü mit Hintergrundbild: 3D-Szene ist verdeckt → nichts berechnen
    const hidden3d = mode === 'menu' && menuBgCovers();
    canvas.style.visibility = hidden3d ? 'hidden' : '';
    if (!hidden3d) {
      park.update(dt, elapsed, camera.position);
      snow.update(dt, camera.position, elapsed, renderer);
    }
    sky.position.copy(camera.position);

    // Sonne folgt dem Bildausschnitt (auf Texel gerastert gegen Flimmern)
    sun.target.position.set(Math.round(focus.x / texel) * texel, focus.y, Math.round(focus.z / texel) * texel);
    sun.position.copy(sun.target.position).add(SUN_OFFSET);

    // Menü mit Hintergrundbild: die 3D-Szene ist verdeckt, Rendern sparen
    if (!(vexport && vexport.active)) applyPendingResolution();
    if (shadowEvery > 1 && ++shadowFrame % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    if (!hidden3d) post.render(dt);
    // eigener / Community-Park ohne Foto: im ersten guten Sprung ein Bild machen
    // (direkt nach dem Zeichnen, sonst ist das Bild schon gelöscht)
    if (mode === 'game' && LINE.id && !game.paused && game.player.state === 'air' && game.player.airTime > 0.45) {
      const def = lineById(LINE.id);
      if (def && def.custom && !def.photo && !hasParkPhoto(LINE.id)) captureParkPhoto(LINE.id, renderer.domElement);
    }
    if (exportStep) vexport.capture();
    // Touch-Knöpfe nur beim Fahren (nicht in Pause, Replay, Ladebildschirm, Ergebnis)
    updateTouch(mode === 'game' && !game.paused && !game.replay.active && menu.inGame && menu.loaderEl.hidden && !menu.busy);
    input.endFrame();
    endTouchFrame();

    if (!(vexport && vexport.active)) {
      autoQuality(realDt);
      liteCheck(realDt);
      // Dynamische Auflösung aus: jedes Umschalten legt die Bildpuffer neu an –
      // das gab schwarzes Flackern und kurze Hänger auf manchen Laptops
      if (DYNAMIC_RES) dynamicResolution(realDt);
    }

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

  // Shader vorab übersetzen und ein paar Bilder rendern, solange der
  // Startbildschirm noch steht – sonst ruckelt der Übergang. Erst dann
  // ausblenden; das Menü-Intro startet, während der Startbildschirm verblasst.
  // Ohne Menü-Dorf ist der Park im Menü zu sehen: dann schon jetzt vorwärmen.
  // Mit Dorf erst beim Drop in (hinter dem Ladebildschirm) – die Seite ist so
  // auf schwachen Geräten deutlich schneller im Menü.
  if (!menuVillage) warmPark();
  if (menuVillage) menuVillage.update(0, camera);
  else menuCam.update(0, camera, 0);
  if (renderer.compile) renderer.compile(scene, camera);
  renderer.render(scene, camera);
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
    let warm = 0;
    const settle = () => {
      if (++warm < 4) { requestAnimationFrame(settle); return; }
      bootDone(() => menu.startIntro());
    };
    requestAnimationFrame(settle);
  });

  // Tab gewechselt oder Fenster verlassen: automatisch Pause
  const autoPause = () => {
    if (mode === 'game' && !game.paused && !menu.busy && menu.inGame) {
      game.paused = true;
      menu.openPause(game.stats());
    }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

  // Soundtrack: startet mit dem ersten Klick / Tastendruck (Autoplay-Sperre),
  // M = Musik an/aus, N = nächster Song; neuer Song wird kurz eingeblendet
  const npEl = document.getElementById('np');
  let npTimer = 0;
  const showNow = () => {
    const t = soundtrack.current;
    if (!t) return;
    npEl.querySelector('.np__title').textContent = soundtrack.enabled ? t.title : 'Music off';
    npEl.querySelector('.np__artist').textContent = soundtrack.enabled ? `${t.artist}${t.license ? ` · ${t.license}` : ''}` : 'Press M to turn it back on';
    npEl.classList.toggle('is-off', !soundtrack.enabled);
    npEl.classList.add('is-on');
    clearTimeout(npTimer);
    npTimer = setTimeout(() => npEl.classList.remove('is-on'), 5000);
  };
  soundtrack.subscribe(() => showNow());
  initMusicUI();
  lodge.init(menu);
  // Grosses Update (Wunsch des Besitzers): Hinweis-Seite vor dem Menü, nur
  // Big Air (City Air) spielbar, auch als Gast. Konto und Fortschritt bleiben.
  const gateEl = document.getElementById('gate');
  showGate = (on) => {
    if (!UPDATE_GATE || !gateEl) return;
    gateEl.hidden = !on;
    document.body.classList.toggle('gate-on', on);
    if (on) menu.lineId = GATE_PARK;   // nicht speichern: nach dem Update gilt wieder der eigene Park
  };
  // Während des Updates gibt es keine Lodge (reiner Gast, keine Crew)
  if (UPDATE_GATE) document.body.classList.add('gate-mode');
  const gatePlay = () => {
    if (menu.busy || menu.inGame) return;
    menu.lineId = GATE_PARK;
    // Hinweis-Seite erst ausblenden, wenn der Ladebildschirm steht – sonst
    // blitzt kurz das alte Menü dahinter auf
    const hideWhenLoading = () => {
      if (menu.loaderEl && !menu.loaderEl.hidden) { showGate(false); return; }
      if (!menu.busy && !menu.inGame && menu.loaderEl && menu.loaderEl.hidden && performance.now() - t0 > 3000) return;
      requestAnimationFrame(hideWhenLoading);
    };
    const t0 = performance.now();
    menu.startGame();
    requestAnimationFrame(hideWhenLoading);
  };
  document.getElementById('gate-play')?.addEventListener('click', gatePlay);
  // Countdown zum Release auf der Hinweis-Seite (jede Sekunde, nur solange sie offen ist)
  {
    const clock = document.getElementById('gate-clock');
    const at = Date.parse(RELEASE_AT);
    const when = document.getElementById('gate-when');
    if (when) {
      const d = new Date(at);
      when.textContent = `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} your time`;
    }
    const pad = (n) => String(n).padStart(2, '0');
    const tick = () => {
      if (!clock || !gateEl || gateEl.hidden) return;
      const left = Math.max(0, at - Date.now());
      const t = Math.floor(left / 1000);
      const v = { d: Math.floor(t / 86400), h: Math.floor(t / 3600) % 24, m: Math.floor(t / 60) % 60, s: t % 60 };
      for (const b of clock.querySelectorAll('b[data-k]')) {
        const txt = pad(v[b.dataset.k]);
        if (b.textContent !== txt) { b.textContent = txt; b.classList.remove('is-tick'); void b.offsetWidth; b.classList.add('is-tick'); }
      }
      clock.classList.toggle('is-out', left <= 0);
    };
    tick();
    setInterval(tick, 1000);
  }
  // Tasten gehen nicht ans versteckte Menü dahinter; Enter / Leertaste = Play
  window.addEventListener('keydown', (e) => {
    if (!gateEl || gateEl.hidden) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); gatePlay(); }
    e.stopImmediatePropagation();
  }, true);
  showGate(true);
  // Lodge-Knopf sofort zeigen (nicht erst mit dem nächsten Bild – auf schwachen Geräten dauerte das)
  lodge.sync(menu.current === 'main' && !menu.inGame && !menu.busy ? 'home' : '');
  initSideMenu();
  initHomeCards();
  const kick = () => soundtrack.start();
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', (e) => {
    kick();
    if (e.repeat || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
    if (e.code === 'KeyM') soundtrack.toggle();
    else if (e.code === 'KeyN' && soundtrack.enabled) soundtrack.next();
  });
  window.addEventListener('blur', autoPause);

  // Debug-Zugriff in der Konsole (z. B. steezers.game.player)
  window.steezers = { crewHome, ghost, game, park, settings, camera, menu, party, renderer, scene, audio, selectLine: (id) => selectLine(id, true) };
  // homeNoteOnce(menu);   // Hinweis "Timberline got an update" nicht mehr nötig (Wunsch des Besitzers)
  weeklyRewardPopup(menu);
  giftPopup(menu);
  // Crew-Chat: auf Home über der Crew-Karte, im Spiel rechts beim Crew-Board
  // Chat-Feld beim Fahren weg (Wunsch des Besitzers): der Chat steht in der Lodge, T öffnet ihn
  const chatHud = new CrewChat(document.getElementById('crew-chat-hud'), { hud: true, visible: () => false });
  const chatRender = () => chatHud.render();   // Home: Chat steht in der Crew-Karte (Reiter Chat)
  party.subscribe(() => { auth.setActivity({ crew: party.isCrew }); chatRender(); });
  auth.setActivity({ crew: party.isCrew });
  // Modus wechselt (Menü ↔ Spiel): Sichtbarkeit nachführen
  let chatMode = '';
  setInterval(() => { const k = `${mode}|${menu.inGame}`; if (k !== chatMode) { chatMode = k; chatRender(); } }, 400);
  // im Spiel: T = in den Crew-Chat schreiben
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = document.activeElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (mode === 'game' && menu.inGame && !game.paused && party.isCrew) { e.preventDefault(); lodge.openTab('chat'); }
  });
  setMenuLook(true);
}

// Fehler beim Start: Startbildschirm trotzdem weg, sonst hängt man fest
boot().catch((err) => { console.error(err); bootDone(); });
