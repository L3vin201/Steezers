// ==========================================================================
// main.js – Einstiegspunkt
// Startet Renderer + Park-Szene, Menü, Spiel, Audio und die Hauptschleife.
// Zwei Modi: 'menu' (Kamerafahrt hinter dem Menü) und 'game' (Fahren).
// ==========================================================================

import { createPerfHud } from './perfhud.js';
import { createDynRes } from './dynres.js';
import * as THREE from 'three';
import { settings, QUALITY, mouseRadPerPx } from './settings.js';
import { buildPark, setLine, LINE, COLORS, loadRailModel } from './park.js';
import { lineById, loadLineId, MOODS, LINES } from './lines.js';
import * as clips from './clips.js';

// Kurze Rückmeldung («Clip saved»)
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function toast(text) {
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.hidden = false;
  toastEl.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-on');
    setTimeout(() => { toastEl.hidden = true; }, 220);
  }, 1900);
}
import { sample as sampleDay, gameHour } from './daylight.js';
import { Snow } from './snow.js';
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
import { crewHome } from './crew-home.js';
import { initHomeCards } from './home-cards.js';
import { initAdvent } from './advent.js';
import { party, publicRide } from './party.js';
import { RemoteRiders, PartyBoard } from './remote.js';
import { crewGame } from './crew-game.js';
import { lodge } from './lodge.js';
import { ghost } from './ghost.js';
import { CrewChat } from './crew-chat.js';
import { enableTouch, updateTouch, endTouchFrame } from './touch.js';
import { VideoExport } from './videoexport.js';
import { MenuVillage } from './menuvillage.js';
import { holdPortraits } from './portrait.js';
import { levelInfo, fmtXp } from './xp.js';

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
audio.setVolumes(settings.masterVolume, settings.get('sfx'));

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
      aurora: { value: 0 },
      time: { value: 0 },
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
      uniform float aurora;
      uniform float time;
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
      // günstiger (3 Stufen) für die Polarlichter – sieht gleich weich aus, halbe Arbeit
      float fbm3(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 3; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
        return v * 1.14;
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
        // Polarlichter (Stimmung aurora): grüne Vorhänge mit feinen senkrechten
        // Strahlen, unten scharf, nach oben violett ausblendend, langsam wogend
        if (aurora > 0.0 && h > 0.0) {
          float az = atan(d.x, -d.z);
          float tt = time * 0.04;
          for (int k = 0; k < 2; k++) {
            float fk = float(k);
            float band = 0.06 + fk * 0.08 + 0.04 * sin(az * 1.7 + tt * 1.3 + fk * 2.1) + 0.035 * sin(az * 4.3 - tt * 2.1 + fk);
            float dy = h - band;
            float base = smoothstep(-0.012, 0.004, dy) * (1.0 - smoothstep(0.0, 0.22 - fk * 0.06, dy));
            // Leistung: Rauschen nur dort rechnen, wo dieses Band überhaupt sichtbar ist
            if (base < 0.002) continue;
            float rays = 0.55 + 0.45 * sin(az * (110.0 + fk * 40.0) + fbm3(vec2(az * 5.0 + fk * 3.0, tt)) * 7.0);
            float n = fbm3(vec2(az * 2.2 + tt * 0.7 + fk * 9.0, fk));
            float a = base * rays * smoothstep(0.32, 0.62, n);
            vec3 c = mix(vec3(0.12, 1.0, 0.42), vec3(0.5, 0.22, 0.85), smoothstep(0.03, 0.2, dy));
            col += c * a * aurora * (1.0 - fk * 0.35);
          }
          // grüner Schimmer am Himmel
          col += vec3(0.02, 0.09, 0.05) * aurora * smoothstep(0.02, 0.25, h) * (1.0 - smoothstep(0.4, 0.8, h));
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
    // antialias aus (konstant 60 FPS): das Bild läuft über die Bildeffekte (Zwischenbild ohne MSAA),
    // die Kantenglättung des Canvas hat dort nichts gebracht, aber Speicherbandbreite gekostet
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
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
  let countedRide = false;

  const publishRide = (active = countedRide) => {
    countedRide = active;
    const rideMode = publicRide.active || party.isCrew ? 'multiplayer' : 'solo';
    auth.setActivity({
      act: active ? 'riding' : 'menu',
      park: active ? LINE.id : '',
      rideMode: active ? rideMode : null,
      crew: party.isCrew,
    });
  };

  // Im Menü ist die Szene unscharf: dann reicht eine geringere Auflösung
  const setMenuLook = (on) => {
    canvas.classList.toggle('is-blurred', on);
    showMenuBg(on);
    applyResolution();
  };

  const menu = new Menu(ui, {
    touchState,
    onSelectLine: (id) => selectLine(id),
    onStartGame: (lineId, watchingReplay) => {
      // Park beim ersten Drop in bauen (beim Seitenstart nur aufgeschoben)
      selectLine(lineId || shownDef.id, true);
      mode = 'game';
      setMenuLook(false);
      frameCamera();
      game.start();
      // Crew: jeder fährt seinen Park – wer im gleichen Park ist, sieht die anderen
      const ride = publicRide.active ? publicRide : party;
      ride.setState('riding', LINE.id);
      publishRide(!watchingReplay);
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
      mode = 'menu';
      game.paused = false;
      game.stop();
      party.setState('lobby', '');
      publicRide.leave();
      publishRide(false);
      setMenuLook(true);
      frameCamera();
      audio.setAmbience(0);   // im Menü/Lobby still: kein Rauschen, das wie Fahren klingt
    },
    onResume: () => {
      game.paused = false;
      publishRide(true);
    },
    onRestart: () => {
      // nach dem Ziel ("Ride again"): mit dem Lift hoch, sonst neu am Start
      if (game.phase === 'base') game.takeLift();
      else game.restart();
    },
    // Replay aus der Pause oder nach dem Ziel; beim Verlassen zurück dorthin
    onReplay: (origin) => {
      auth.track('replay');
      const started = game.replay.start(() => {
        menu.replaying = false;
        if (origin === 'results') menu.openResults(game.results());
        else {
          menu.openPause(game.stats());
          publishRide(true);
        }
      });
      if (started) publishRide(false);
      return started;
    },
    // «Save clip» in der Pause: die letzten 20 s lokal ablegen (5 Plätze)
    onSaveClip: async () => {
      const score = (() => { try { return game.stats().total || 0; } catch (err) { return 0; } })();
      const res = await game.replay.saveClip({ score });
      if (res.ok) { toast('Clip saved · Replays'); return; }
      if (res.empty) { toast('Ride a few seconds first'); return; }
      if (res.full) {
        const oldest = res.clips[res.clips.length - 1];
        const replace = await menu.confirm('5 clips saved', {
          sub: `Replace the oldest one (${Math.round(oldest.dur)} s, ${new Date(oldest.at).toLocaleDateString()})?`,
          ok: 'Replace',
          no: 'Cancel',
        });
        if (!replace) return;
        const again = await game.replay.saveClip({ score, replaceId: oldest.id });
        toast(again.ok ? 'Oldest clip replaced' : 'Could not save');
      }
    },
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

  // Stimmung: Himmel, Sonne, Nebel, Umgebungslicht, Belichtung.
  // Setzt nur Werte (kein neuer Shader, keine neuen Objekte) – so kann die
  // Tageszeit sie jedes Bild weich überblenden, ohne Ruckler.
  let envKey = null;
  const envCache = new Map();   // Umgebungslicht je Stimmung: einmal gerechnet, dann getauscht
  function applyMoodFast(mood, key) {
    // auch versteckte Stimmungen (z. B. goldenhour) finden: getOwnPropertyNames statt keys
    const k = key || Object.getOwnPropertyNames(MOODS).find((x) => MOODS[x] === mood) || 'day';
    const u = sky.material.uniforms;
    u.top.value.setHex(mood.sky.top);
    u.mid.value.setHex(mood.sky.mid);
    u.horizon.value.setHex(mood.sky.horizon);
    u.bottom.value.setHex(mood.sky.bottom);
    u.glow.value.setHex(mood.sky.glow);
    u.stars.value = mood.sky.stars || 0;
    u.moon.value = mood.sky.moon || 0;
    u.clouds.value = mood.sky.clouds || 0;
    u.aurora.value = mood.sky.aurora || 0;
    u.sunDir.value.set(mood.sun.dir[0], mood.sun.dir[1], mood.sun.dir[2]).normalize();
    SUN_OFFSET.set(mood.sun.dir[0], mood.sun.dir[1], mood.sun.dir[2]);
    sun.color.setHex(mood.sun.color);
    sun.intensity = mood.sun.intensity;
    hemi.color.setHex(mood.hemi.sky);
    hemi.groundColor.setHex(mood.hemi.ground);
    hemi.intensity = mood.hemi.intensity;
    scene.background.setHex(mood.fog.color);
    scene.fog.color.setHex(mood.fog.color);
    // offener Berg: viel weitere Sicht, damit Gipfel und Bergketten im Bild sind
    const fogK = LINE.area ? 4.2 : 1;   // offener Berg: Gipfel bis ~2 km weit sichtbar
    scene.fog.near = mood.fog.near * fogK;
    scene.fog.far = mood.fog.far * fogK;
    renderer.toneMappingExposure = mood.exposure;
    // Grobe Dinge nur beim Stimmungswechsel (nicht jedes Bild): Farbstimmung,
    // Schneeflocken-Farbe, Umgebungslicht, Blendenfarbe
    if (k !== envKey) applyMoodFull(mood, k);
  }
  function applyMoodFull(mood, k) {
    envKey = k;
    post.setMood(k);
    try { snow.setMood(mood); } catch (err) { /* Schneefall noch nicht gebaut */ }
    // Blende (Kamera-Schnitte, Respawn) in der Nebelfarbe des Parks statt immer weiss
    document.documentElement.style.setProperty('--scene-fog', `#${mood.fog.color.toString(16).padStart(6, '0')}`);
    let tex = envCache.get(k);
    if (!tex) {
      const u = envSky.material.uniforms;
      u.top.value.setHex(mood.sky.top);
      u.mid.value.setHex(mood.sky.mid);
      u.horizon.value.setHex(mood.sky.horizon);
      u.bottom.value.setHex(mood.sky.bottom);
      u.glow.value.setHex(mood.sky.glow);
      u.stars.value = mood.sky.stars || 0;
      u.moon.value = mood.sky.moon || 0;
      u.clouds.value = mood.sky.clouds || 0;
      u.aurora.value = mood.sky.aurora || 0;
      u.sunDir.value.set(mood.sun.dir[0], mood.sun.dir[1], mood.sun.dir[2]).normalize();
      const pmrem = new THREE.PMREMGenerator(renderer);
      tex = pmrem.fromScene(envScene, 0.02).texture;
      pmrem.dispose();
      envCache.set(k, tex);
    }
    scene.environment = tex;
  }
  function applyMood(mood) {
    envKey = null;
    applyMoodFast(mood);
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
  const snow = new Snow(scene, QUALITY.high.snow * 2);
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
      publishRide(false);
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
    await menu.startGame(false, { watchingReplay: true });
    game.paused = true;
    const ok = await ghost.toReplay(game, park);
    if (!ok) {
      game.paused = false;
      publishRide(true);
      menu.confirm('No replay yet', { sub: 'Finish a run in this park first – your best run is saved as a replay.', ok: 'OK', no: 'Close' });
      return;
    }
    auth.track('replay');
    menu.replaying = true;
    game.replay.start(async () => {
      menu.replaying = false;
      await menu.exitGame();
      menu.openTab('replays');
    });
  });

  // Clip von der Replays-Seite abspielen (läuft im Spiel, dort auch Video-Export)
  window.addEventListener('steezers:clip-play', async (e) => {
    const id = e.detail;
    if (!id || menu.busy || menu.inGame) return;
    const clip = await clips.getClip(id);
    if (!clip) return;
    await menu.startGame(false, { watchingReplay: true });
    game.paused = true;
    if (!game.replay.loadClip(clip)) {
      game.paused = false;
      publishRide(true);
      menu.confirm('Clip can not be played', { sub: 'It was recorded with an older rider model.', ok: 'OK', no: 'Close' });
      return;
    }
    menu.replaying = true;
    game.replay.start(async () => {
      menu.replaying = false;
      await menu.exitGame();
      menu.openTab('replays');
    });
  });

  window.addEventListener('steezers:clip-del', async (e) => {
    const id = e.detail;
    if (!id) return;
    await clips.deleteClip(id);
    toast('Clip deleted');
    if (menu.current === 'replays') menu._show('replays');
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
    avatar = new Avatar(document.getElementById('avatar'), { dist: 3.75, carry: true, turn: 0, still: true });   // Home: Fahrer gross und vorne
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
    avatar.rim.color.setHex(0xa8dbff);
    avatar.rim.intensity = 2.05;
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
    // auch Partikel/Sprites/Linien (Landungs-Schnee, Effekte) und alle
    // Detailstufen (LOD) – sonst lädt/übersetzt die Grafikkarte sie erst beim
    // ersten Auftauchen während der Fahrt (Ruckler)
    const lods = [];
    scene.traverse((o) => {
      if (o.isLOD) { lods.push([o, o.autoUpdate]); o.autoUpdate = false; }
      if (o.isMesh || o.isGroup || o.isPoints || o.isSprite || o.isLine || o.isLOD) {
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
      // diese Shader und Puffer schon bereit sind – Schatten-Durchgang erzwingen
      // (auf Performance läuft er sonst nur jedes 2. Bild)
      renderer.shadowMap.needsUpdate = true;
      post.render(0);
    } catch (err) { /* egal */ }
    for (const [o, v, f] of saved) { o.visible = v; o.frustumCulled = f; }
    for (const [o, a] of lods) o.autoUpdate = a;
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
    // offener Berg: viel weitere Sicht (Gipfel und umliegende Ketten im Bild)
    camera.far = def.area ? 8000 : 2500;
    camera.updateProjectionMatrix();
    const skyScale = def.area ? 4 : 1;
    sky.scale.setScalar(skyScale);
    envSky.scale.setScalar(skyScale);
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
  let perfScale = 1;   // Leistungs-Anzeige (F3, Taste 6): halbe Auflösung zum Vergleich
  applyResolution = () => {
    const q = quality();
    const full = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    const base = mode === 'menu' ? Math.min(full, 1) : full;
    const pr = Math.max(0.75 * perfScale, base * dyn.scale * perfScale);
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
    if (key === 'master' || key === 'muted' || key === 'sfx' || key === null) audio.setVolumes(settings.masterVolume, settings.get('sfx'));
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
  publicRide.subscribe((event) => {
    if (mode !== 'game') return;
    publishRide();
    if (event === 'reconnecting') showNote('Reconnecting to multiplayer…');
    if (event === 'reconnected') showNote('Multiplayer connected');
    if (event === 'ended') showNote('Multiplayer disconnected');
  });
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
  // dynamische Auflösung für konstant 60 FPS (dynres.js) – misst auch die GPU-Zeit
  const dynRes = createDynRes({ renderer, post });
  const perfHud = createPerfHud({ renderer, scene, post, sky, snow, onResolution: (k) => { perfScale = k; applyResolution(); }, gpu: () => dynRes.gpuMs, dyn: dynRes });
  let singlePassAge = 1e9;
  let inGameClass = false;
  let last = performance.now();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  const texel = 110 / 2048;

  // Takt des Bildschirms schätzen (Median der letzten Bildzeiten, z. B. 16.7 ms bei 60 Hz)
  const paceHist = new Float32Array(31);
  let paceN = 0;
  let paceInterval = 1 / 60;
  let paceDebt = 0;
  const paceSorted = new Float32Array(31);
  function paceDt(raw) {
    if (raw > 0.002 && raw < 0.1) {
      paceHist[paceN++ % paceHist.length] = raw;
      if (paceN % 15 === 0 && paceN >= paceHist.length) {
        paceSorted.set(paceHist);
        paceSorted.sort();
        paceInterval = paceSorted[15];
      }
    }
    if (!(Math.abs(raw - paceInterval) < paceInterval * 0.18)) { paceDebt = 0; return raw; }
    // kleine Unterschiede sammeln und ausgleichen, damit die Spielzeit nicht wegläuft
    paceDebt += raw - paceInterval;
    const fix = Math.max(-0.0003, Math.min(0.0003, paceDebt));   // höchstens 0.3 ms pro Bild: unsichtbar
    paceDebt -= fix;
    return paceInterval + fix;
  }

  function frame(now) {
    perfHud.begin();
    const realDt = Math.max(0, (now - last) / 1000);
    // Video-Export: feste Zeit pro Bild (30 oder 60 fps), egal wie schnell das Gerät rendert
    const exportStep = !!(vexport && vexport.active && vexport.ready && !vexport.busy);
    // Gleichmässige Bewegung (konstant 60 FPS): Bildzeiten schwanken auch bei
    // stabilen 60 FPS um ±1–2 ms (Zeitstempel des Browsers) – das gab feines
    // Ruckeln. Liegt ein Bild nahe am Takt des Bildschirms, nehmen wir genau den
    // Takt; ausgefallene Bilder (doppelte Zeit) zählen mit ihrer echten Zeit.
    const paced = paceDt(realDt);
    const dt = vexport && vexport.active ? (exportStep ? vexport.dt : 0) : Math.min(0.05, paced);
    last = now;
    elapsed += dt;

    input.poll(dt);

    // Tageszeit (offener Berg): ein Spieltag = 24 echte Minuten, für alle
    // Spieler gleich (js/daylight.js). Überblendet nur Werte.
    if (LINE.dynamicTime) {
      const day = sampleDay(gameHour());
      applyMoodFast(day, day.key);
      park.setNight(day.night);
    }

    let focus;
    let fade;
    if (mode === 'game') {
      if (game.replay.active) {
        ghost.hide();
        if (!(vexport && vexport.active) || exportStep) game.replay.update(dt, camera);
      } else if (!game.paused) {
        const controls = input.gameControls();
        const openingPause = controls.pause && pauseRide();
        if (!openingPause) {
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
      // Pro Fahrt nur Fahrer aus dem gewählten Raum anzeigen.
      const ride = publicRide.active ? publicRide : party;
      if (ride.active && ride.state !== 'lobby') {
        ride.setState(game.paused ? 'paused' : 'riding');
        ride.tick(dt, game);
        remotes.update(dt, ride);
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
      if (remotes.list.size) remotes.clear();
      focus = menuVillage ? menuVillage.focus : menuCam.focus;
      fade = menuVillage ? 0 : menuCam.fade;
    }
    perfHud.logicDone();
    // Klasse am body: wird gefahren (z. B. Uhren im Home ruhen dann, home-cards.js)
    if ((mode === 'game') !== inGameClass) { inGameClass = mode === 'game'; document.body.classList.toggle('is-ingame', inGameClass); }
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
    sky.material.uniforms.time.value = performance.now() / 1000;

    // Sonne folgt dem Bildausschnitt (auf Texel gerastert gegen Flimmern)
    sun.target.position.set(Math.round(focus.x / texel) * texel, focus.y, Math.round(focus.z / texel) * texel);
    sun.position.copy(sun.target.position).add(SUN_OFFSET);

    // Menü mit Hintergrundbild: die 3D-Szene ist verdeckt, Rendern sparen
    if (!(vexport && vexport.active)) applyPendingResolution();
    if (shadowEvery > 1 && ++shadowFrame % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    // Leistungs-Anzeige (Taste 2): Schatten-Durchgang zum Vergleich auslassen
    if (perfHud.shadowsOff) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; }
    else if (shadowEvery === 1 && !renderer.shadowMap.autoUpdate) renderer.shadowMap.autoUpdate = true;
    // Leistung: durchsichtige doppelseitige Materialien zeichnet Three.js sonst in
    // zwei Durchgängen und stellt dabei jedes Bild den Shader neu ein (teuer).
    // Einmal pro Sekunde neue Objekte nachführen.
    if (++singlePassAge > 60) {
      singlePassAge = 0;
      scene.traverse((o) => {
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : null;
        if (ms) for (const m of ms) if (m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true;
      });
    }
    if (!hidden3d) { dynRes.begin(); post.render(dt); dynRes.end(); }
    perfHud.end(realDt);
    // nur beim Fahren nachregeln (Menü, Pause, Laden, Replay zählen nicht)
    dynRes.update(realDt, mode === 'game' && !game.paused && !game.replay.active && menu.inGame && menu.loaderEl.hidden && !menu.busy && !document.hidden);
    // eigener / Community-Park ohne Foto: im ersten guten Sprung ein Bild machen
    // (direkt nach dem Zeichnen, sonst ist das Bild schon gelöscht)
    if (mode === 'game' && LINE.id && !game.paused && game.player.state === 'air' && game.player.airTime > 0.45) {
      const def = lineById(LINE.id);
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

  function pauseRide() {
    if (mode !== 'game' || game.paused || game.replay.active || menu.busy || !menu.inGame) return false;
    game.paused = true;
    menu.openPause(game.stats());
    return true;
  }
  document.getElementById('hud-menu').addEventListener('click', pauseRide);
  document.getElementById('hud-friends').addEventListener('click', () => {
    if (pauseRide()) menu.friendsView.open(menu.screens.pause.querySelector('[data-action="fr-toggle"]'));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRide(); });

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
  // Lodge-Knopf sofort zeigen (nicht erst mit dem nächsten Bild – auf schwachen Geräten dauerte das)
  lodge.sync(menu.current === 'main' && !menu.inGame && !menu.busy ? 'home' : '');
  initHomeCards();
  initAdvent();
  const kick = () => soundtrack.start();
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', (e) => {
    kick();
    if (e.repeat || /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
    if (e.code === 'KeyM') soundtrack.toggle();
    else if (e.code === 'KeyN' && soundtrack.enabled) soundtrack.next();
  });
  window.addEventListener('blur', pauseRide);

  // Debug-Zugriff in der Konsole (z. B. steezers.game.player)
  window.steezers = { crewHome, ghost, game, park, settings, camera, menu, party, renderer, scene, audio, selectLine: (id) => selectLine(id, true) };
  weeklyRewardPopup(menu);
  giftPopup(menu);
  // Crew-Chat: auf Home über der Crew-Karte, im Spiel rechts beim Crew-Board
  // Chat-Feld beim Fahren weg (Wunsch des Besitzers): der Chat steht in der Lodge, T öffnet ihn
  const chatHud = new CrewChat(document.getElementById('crew-chat-hud'), { hud: true, visible: () => false });
  const chatRender = () => chatHud.render();   // Home: Chat steht in der Crew-Karte (Reiter Chat)
  party.subscribe(() => { publishRide(); chatRender(); });
  publishRide();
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

  // Test-Zugang zur offenen Welt: ?line=openberg (mit &ride=1 direkt losfahren)
  const devParams = new URLSearchParams(location.search);
  const devLine = devParams.get('line');
  if (devLine && LINES.some((l) => l.id === devLine)) {
    menu.selectLine(devLine, true);
    selectLine(devLine, true);
    if (devParams.has('ride')) menu.startGame();
  }
}

// Fehler beim Start: Startbildschirm trotzdem weg, sonst hängt man fest
boot().catch((err) => { console.error(err); bootDone(); });
