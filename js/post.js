// ==========================================================================
// post.js – Nachbearbeitung des Bildes (je nach Grafikstufe)
//
//   low:  direkt rendern (wie bisher)
//   mid:  Bloom (Lichter, Fenster, Sonne und Schneeglitzern leuchten weich)
//         + Farbkorrektur je Park + Vignette
//   high: wie mid (GTAO ist aus: machte den Schnee fleckig-dunkel und
//         malte auf Distanz dunkle Rechtecke)
// Reihenfolge: Szene → GTAO → Bloom → Tonemapping/sRGB → Farbkorrektur
// ==========================================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Farbkorrektur: Schatten und Lichter leicht einfärben (Split Toning),
// Sättigung, Kontrast, Vignette. Arbeitet im fertigen sRGB-Bild.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    shadowTint: { value: new THREE.Color(0.2, 0.2, 0.5) },
    highTint: { value: new THREE.Color(1, 0.85, 0.7) },
    saturation: { value: 1.08 },
    contrast: { value: 1.05 },
    vignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 shadowTint;
    uniform vec3 highTint;
    uniform float saturation;
    uniform float contrast;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = (c - 0.5) * contrast + 0.5;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      // Split Toning: Schatten kühler/farbiger, Lichter wärmer
      c += (shadowTint - 0.5) * (1.0 - smoothstep(0.0, 0.55, l)) * 0.12;
      c += (highTint - 0.5) * smoothstep(0.45, 1.0, l) * 0.06;
      // Vignette (oval, weich)
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.82);
      c *= 1.0 - vignette * smoothstep(0.28, 0.78, length(d));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// Stimmung je Park: Bloom (Schwelle im HDR-Bild vor dem Tonemapping) und Farben
const LOOKS = {
  skate: { bloom: [0.14, 0.45, 3.0], shadow: [0.46, 0.48, 0.58], high: [1.0, 0.93, 0.8], sat: 1.14, contrast: 1.06, vignette: 0.14 },   // Kerbside: warm, satt
  street: { bloom: [0.14, 0.45, 3.0], shadow: [0.52, 0.5, 0.52], high: [1.0, 0.94, 0.82], sat: 1.12, contrast: 1.07, vignette: 0.16 },   // Hill Street: warm, Schatten neutral
  pinkdusk: { bloom: [0.22, 0.42, 2.8], shadow: [0.46, 0.36, 0.6], high: [1.0, 0.88, 0.9], sat: 1.22, contrast: 1.14, vignette: 0.22 },   // Gap Yard: pinker Abend, Schatten lila
  day: { bloom: [0.1, 0.4, 4.0], shadow: [0.5, 0.54, 0.6], high: [1.0, 0.99, 0.97], sat: 1.0, contrast: 1.0, vignette: 0.1 },   // sanfter, kühler (eine Farbwelt)
  sunrise: { bloom: [0.12, 0.45, 3.2], shadow: [0.46, 0.49, 0.56], high: [1.0, 0.95, 0.88], sat: 1.08, contrast: 1.06, vignette: 0.12 },
  sunset: { bloom: [0.22, 0.5, 2.2], shadow: [0.44, 0.44, 0.56], high: [1.0, 0.86, 0.72], sat: 1.1, contrast: 1.08, vignette: 0.2 },
  goldenhour: { bloom: [0.18, 0.5, 2.6], shadow: [0.44, 0.46, 0.6], high: [1.0, 0.9, 0.74], sat: 1.12, contrast: 1.08, vignette: 0.16 },   // Timberline: goldener Abend
  aurora: { bloom: [0.32, 0.55, 1.1], shadow: [0.34, 0.42, 0.6], high: [0.9, 1.0, 0.95], sat: 1.12, contrast: 1.08, vignette: 0.26 },   // Nacht mit Polarlichtern
  night: { bloom: [0.4, 0.5, 1.0], shadow: [0.36, 0.42, 0.6], high: [1.0, 0.86, 0.66], sat: 1.0, contrast: 1.1, vignette: 0.3 },
};

export function createPost(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const gtao = new GTAOPass(scene, camera, size.x, size.y);
  gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.6, thickness: 1.5, scale: 1.0, samples: 12 });
  gtao.blendIntensity = 0.6;   // weniger: sonst schmutzig-dunkle Flecken im Schnee
  composer.addPass(gtao);
  // Durchsichtiges (Sprites, Schneeflocken, Glas, Nebel) für die AO-Berechnung
  // ausblenden – sonst wirft es dunkle Rechtecke
  let hideList = [];
  let hideAge = 1e9;
  const gtaoRender = gtao.render.bind(gtao);
  gtao.render = (...args) => {
    if (hideAge++ > 90) {
      hideAge = 0;
      hideList = [];
      scene.traverse((o) => {
        // auch Unsichtbares (Kollisions-Körper: material.visible = false) –
        // der AO-Pass zeichnet mit eigenem Material und würde sie sonst als
        // dunkle Rechtecke ins Bild bringen
        const m = o.material && !Array.isArray(o.material) ? o.material : null;
        if (o.userData.noAO || o.isSprite || o.isPoints || o.isLine || (m && (m.transparent || m.alphaTest > 0 || m.visible === false || m.colorWrite === false))) hideList.push(o);
      });
    }
    const was = hideList.map((o) => o.visible);
    for (const o of hideList) o.visible = false;
    gtaoRender(...args);
    hideList.forEach((o, i) => { o.visible = was[i]; });
  };

  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.5, 2.5);
  // Bloom in halber Auflösung: weiches Leuchten sieht gleich aus, kostet ein Viertel
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
  composer.addPass(bloom);
  // Tonwerte (OutputPass) und Farbstimmung in EINEM Durchgang (Leistung: ein
  // ganzer Bild-Durchgang weniger pro Bild). Die Farbstimmung rechnet wie vorher
  // auf dem fertigen sRGB-Bild, nur ohne Zwischenbild.
  const output = new OutputPass();
  for (const k of ['shadowTint', 'highTint', 'saturation', 'contrast', 'vignette']) {
    output.uniforms[k] = { value: GradeShader.uniforms[k].value.clone ? GradeShader.uniforms[k].value.clone() : GradeShader.uniforms[k].value };
  }
  output.material.fragmentShader = output.material.fragmentShader
    .replace('varying vec2 vUv;', `varying vec2 vUv;
    uniform vec3 shadowTint;
    uniform vec3 highTint;
    uniform float saturation;
    uniform float contrast;
    uniform float vignette;`)
    .replace(/}\s*$/, `
      vec3 c = gl_FragColor.rgb;
      c = (c - 0.5) * contrast + 0.5;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c += (shadowTint - 0.5) * (1.0 - smoothstep(0.0, 0.55, l)) * 0.12;
      c += (highTint - 0.5) * smoothstep(0.45, 1.0, l) * 0.06;
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.82);
      c *= 1.0 - vignette * smoothstep(0.28, 0.78, length(d));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`);
  composer.addPass(output);
  const grade = { uniforms: output.uniforms };

  let on = true;
  let scale = 1;
  let size0 = null;
  return {
    /** Grafikstufe: 'low' | 'mid' | 'high' */
    setQuality(level) {
      // 'off' = ganz ohne Nachbearbeitung, 'lite' = Farbstimmung ohne Bloom (Performance)
      on = level !== 'off';
      bloom.enabled = level !== 'lite';
      // GTAO aus: machte Mulden und Ecken im Schnee schmutzig-dunkel und
      // malte auf Distanz dunkle Rechtecke über die Berge
      gtao.enabled = false;
    },
    /** Stimmung des Parks (Schlüssel aus MOODS) */
    setMood(key) {
      const L = LOOKS[key] || LOOKS.day;
      [bloom.strength, bloom.radius, bloom.threshold] = L.bloom;
      const u = grade.uniforms;
      u.shadowTint.value.setRGB(...L.shadow);
      u.highTint.value.setRGB(...L.high);
      u.saturation.value = L.sat;
      u.contrast.value = L.contrast;
      u.vignette.value = L.vignette;
    },
    setSize(w, h, pixelRatio) {
      size0 = [w, h, pixelRatio];
      composer.setPixelRatio(pixelRatio * scale);
      composer.setSize(w, h);
    },
    /**
     * Interne Auflösung der Szene (0.5..1, dynamische Auflösung für konstant 60 FPS).
     * Nur die Zwischenbilder werden kleiner, der Canvas bleibt gleich gross –
     * darum kein schwarzes Aufblitzen wie beim alten Umschalten der Canvas-Grösse.
     */
    setScale(k) {
      k = Math.max(0.5, Math.min(1, k));
      if (Math.abs(k - scale) < 0.01) return;
      scale = k;
      if (size0) { composer.setPixelRatio(size0[2] * scale); composer.setSize(size0[0], size0[1]); }
    },
    get scale() { return scale; },
    get active() { return on && !this.forceOff; },
    forceOff: false,   // Leistungs-Anzeige (F3): Bildeffekte zum Vergleich aus
    render(dt) {
      if (on && !this.forceOff) composer.render(dt);
      else renderer.render(scene, camera);
    },
  };
}
