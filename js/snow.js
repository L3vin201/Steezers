// ==========================================================================
// snow.js – Schneefall
//
// Die Flocken leben in einer Box um die Kamera; die ganze Bewegung rechnet
// die Grafikkarte (Vertex-Shader), der Prozessor setzt nur Zeit und Wind.
//  - jede Flocke eigene Grösse, Fallgeschwindigkeit und Taumel-Takt
//  - Wind in Böen (aufintegriert, damit nichts springt)
//  - weiches Ein-/Ausblenden am Rand der Box (kein Aufploppen) und direkt
//    vor der Kamera (keine grossen Flecken im Bild)
//  - Farbe/Helligkeit aus der Stimmung des Parks (Sonne + Himmel)
// ==========================================================================

import * as THREE from 'three';

const HALF = new THREE.Vector3(22, 12, 22);

/** Flocke: weicher Kern mit feinen Kristall-Armen (6 Strahlen) */
function flakeTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const m = S / 2;
  const core = g.createRadialGradient(m, m, 0, m, m, m);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.28, 'rgba(255,255,255,.85)');
  core.addColorStop(0.6, 'rgba(255,255,255,.22)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.lineWidth = 2;
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    g.beginPath();
    g.moveTo(m, m);
    g.lineTo(m + Math.cos(a) * m * 0.82, m + Math.sin(a) * m * 0.82);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const vertexShader = /* glsl */ `
  attribute vec4 seed;      // xyz: Startlage in der Box (-1..1), w: Grösse (m)
  attribute vec4 motion;    // x: Fallgeschw. (m/s), y: Taumel-Takt, z: Taumel-Weite, w: Phase
  uniform float uTime;
  uniform vec3 uCenter;
  uniform vec3 uHalf;
  uniform vec2 uWind;       // aufintegrierter Wind (m)
  uniform vec3 uRush;       // aufintegrierter Fahrtwind (m): Flocken kommen schneller entgegen
  uniform vec3 uRel;        // Geschwindigkeit der Flocken relativ zur Kamera (m/s)
  uniform float uHalfH;     // halbe Bildhöhe in Pixeln
  uniform vec2 uHalfV;      // halbe Bildgrösse in Pixeln
  varying float vAlpha;
  varying vec2 vStreak;     // Streifen in Pixeln (Richtung * Länge)
  varying float vSize;      // Durchmesser der Flocke in Pixeln
  void main() {
    float t = uTime;
    vec3 p = seed.xyz * uHalf;
    p.y -= motion.x * t;
    p.x += uWind.x * (0.75 + 0.5 * fract(motion.w * 7.13));
    p.z += uWind.y * (0.75 + 0.5 * fract(motion.w * 3.71));
    // Taumeln: kleine Kreise und Pendeln, jede Flocke anders
    float ph = t * motion.y + motion.w;
    p.x += sin(ph) * motion.z + sin(ph * 2.3 + 1.7) * motion.z * 0.3;
    p.z += cos(ph * 0.8) * motion.z * 0.7;
    p += uRush;
    // um die Kamera umbrechen (Box wandert mit)
    vec3 rel = mod(p - uCenter + uHalf, 2.0 * uHalf) - uHalf;
    vec3 world = uCenter + rel;
    vec4 mv = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = -mv.z;
    // Grösse in Pixeln (perspektivisch), nah nicht riesig, fern nicht kleiner als ~1 px
    float px = clamp(seed.w * projectionMatrix[1][1] * uHalfH / max(dist, 0.1), 1.5, 24.0);
    // Bewegungsstreifen: wo die Flocke vor ~1/40 s im Bild war
    vec3 back = world - (uRel + vec3(0.0, -motion.x, 0.0)) * 0.025;
    vec4 cb = projectionMatrix * viewMatrix * vec4(back, 1.0);
    vec2 a = gl_Position.xy / max(gl_Position.w, 0.01);
    vec2 b = cb.xy / max(cb.w, 0.01);
    vec2 st = (a - b) * uHalfV;
    float len = length(st);
    st *= min(len, 28.0) / max(len, 0.001);
    vStreak = st;
    vSize = px;
    gl_PointSize = px + length(st);
    // Ausblenden: am Rand der Box, ganz nah vor der Kamera, winzige Punkte schwächer
    vec3 e = abs(rel) / uHalf;
    float edge = 1.0 - smoothstep(0.78, 1.0, max(max(e.x, e.y), e.z));
    float nearF = smoothstep(0.5, 2.2, dist);
    float tiny = clamp(px / 2.0, 0.4, 1.0);
    // lange Streifen verteilen das Licht: etwas schwächer
    vAlpha = edge * nearF * tiny / (1.0 + length(st) / max(px, 1.0) * 0.35);
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  varying vec2 vStreak;
  varying float vSize;
  void main() {
    float S = vSize + length(vStreak);
    // Lage im Punkt (Pixel, Mitte = 0; y nach oben wie im Bild)
    vec2 q = (gl_PointCoord - 0.5) * vec2(1.0, -1.0) * S;
    float L = length(vStreak);
    float tex;
    if (L < 1.5) {
      tex = texture2D(uMap, gl_PointCoord).a;
    } else {
      // Streifen: Abstand zur Strecke (Kapsel), weich auslaufend
      vec2 h = vStreak * 0.5;
      float t = clamp(dot(q + h, vStreak) / (L * L), 0.0, 1.0);
      float dd = length(q + h - vStreak * t) / max(vSize * 0.5, 0.75);
      tex = 1.0 - smoothstep(0.25, 1.0, dd);
    }
    float a = tex * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Snow {
  constructor(scene, max = 5000) {
    this.max = max;
    this.count = max;
    const seed = new Float32Array(max * 4);
    const motion = new Float32Array(max * 4);
    const pos = new Float32Array(max * 3);   // nur für three.js (Bounding), Lage kommt aus dem Shader
    for (let i = 0; i < max; i++) {
      seed[i * 4] = Math.random() * 2 - 1;
      seed[i * 4 + 1] = Math.random() * 2 - 1;
      seed[i * 4 + 2] = Math.random() * 2 - 1;
      // Grösse: meist kleine Flocken, ab und zu eine grosse (verteilt wie echt)
      const r = Math.random();
      seed[i * 4 + 3] = 0.06 + r * r * 0.11;
      // grosse Flocken fallen etwas langsamer und taumeln mehr
      motion[i * 4] = 0.75 + Math.random() * 0.75 - r * 0.25;
      motion[i * 4 + 1] = 0.6 + Math.random() * 1.1;
      motion[i * 4 + 2] = 0.12 + Math.random() * 0.3 + r * 0.25;
      motion[i * 4 + 3] = Math.random() * 100;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.geometry.setAttribute('motion', new THREE.BufferAttribute(motion, 4));
    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uHalf: { value: HALF.clone() },
      uWind: { value: new THREE.Vector2() },
      uRush: { value: new THREE.Vector3() },
      uRel: { value: new THREE.Vector3() },
      uHalfH: { value: 400 },
      uHalfV: { value: new THREE.Vector2(640, 400) },
      uMap: { value: flakeTexture() },
      uColor: { value: new THREE.Color(1, 1, 1) },
      uOpacity: { value: 0.9 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.userData.noAO = true;
    scene.add(this.points);
    this._wind = new THREE.Vector2();
    this._size = new THREE.Vector2();
    this._rush = new THREE.Vector3();
    this._camVel = new THREE.Vector3();
    this._prevCenter = null;
  }

  setCount(n) {
    this._base = n;
    this.count = Math.min(this.max, Math.round(n * (this._mult || 1)));   // mood.snow: dichter Schneefall (Powder)
    this.geometry.setDrawRange(0, this.count);
  }

  /** Farbe und Helligkeit aus der Stimmung (Sonne + Himmelslicht) */
  setMood(mood) {
    this.points.visible = !mood.noSnow;   // z. B. in der Skihalle kein Schneefall
    this._mult = mood.snow || 1;
    if (this._base != null) this.setCount(this._base);
    const c = this.uniforms.uColor.value;
    const sun = new THREE.Color(mood.sun.color).multiplyScalar(mood.sun.intensity * 0.22);
    const sky = new THREE.Color(mood.hemi.sky).multiplyScalar(mood.hemi.intensity * 0.6);
    c.copy(sun).add(sky);
    // nie farbiger als ein Hauch: Schneeflocken bleiben fast weiss
    const l = (c.r + c.g + c.b) / 3;
    c.lerp(new THREE.Color(l, l, l), 0.55);
  }

  update(dt, center, t, renderer) {
    const u = this.uniforms;
    u.uTime.value = t;
    u.uCenter.value.copy(center);
    // Wind: langsam drehend, mit Böen; als Weg aufintegriert (kein Springen)
    const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.11 + 1.3);
    const wx = (Math.sin(t * 0.13) * 0.6 + 0.4) * (0.6 + gust);
    const wz = Math.cos(t * 0.09 + 0.8) * 0.35 * (0.6 + gust);
    this._wind.x += wx * dt;
    this._wind.y += wz * dt;
    // grosse Werte vermeiden (Genauigkeit im Shader): um die Box-Breite zurücksetzen
    if (Math.abs(this._wind.x) > 1e4) this._wind.x %= HALF.x * 2;
    if (Math.abs(this._wind.y) > 1e4) this._wind.y %= HALF.z * 2;
    u.uWind.value.copy(this._wind);
    // Fahrtwind: die Flocken kommen beim schnellen Fahren schneller entgegen
    // (zusätzlich zur echten Relativbewegung, wie es sich auf Ski anfühlt)
    if (this._prevCenter && dt > 0) {
      const v = this._tmpV || (this._tmpV = new THREE.Vector3());
      v.copy(center).sub(this._prevCenter).divideScalar(dt);
      if (v.lengthSq() > 60 * 60) v.set(0, 0, 0);   // Schnitt/Respawn: kein Sprung
      this._camVel.lerp(v, 1 - Math.exp(-dt * 8));
    } else this._camVel.set(0, 0, 0);
    (this._prevCenter || (this._prevCenter = new THREE.Vector3())).copy(center);
    const RUSH = 0.7;   // 0.7 = 70 % schneller entgegen als die echte Fahrt
    this._rush.addScaledVector(this._camVel, -RUSH * dt);
    for (const k of ['x', 'y', 'z']) if (Math.abs(this._rush[k]) > 1e4) this._rush[k] %= HALF[k] * 2;
    u.uRush.value.copy(this._rush);
    // für die Streifen: Bewegung der Flocke relativ zur Kamera
    u.uRel.value.copy(this._camVel).multiplyScalar(-(1 + RUSH));
    u.uRel.value.x += wx;
    u.uRel.value.z += wz;
    if (renderer) {
      renderer.getDrawingBufferSize(this._size);
      u.uHalfH.value = this._size.y / 2;
      u.uHalfV.value.set(this._size.x / 2, this._size.y / 2);
    }
  }
}
