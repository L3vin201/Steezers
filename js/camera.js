// ==========================================================================
// camera.js – Kameras
// MenuCamera: filmische Fahrt durch den Park (Intro eines Ski-Movies).
// Die Verfolgerkamera hinter dem Fahrer kommt in Schritt 02 dazu.
// ==========================================================================

import * as THREE from 'three';

// Einstellungen der Fahrt: [x, Höhe über Gelände, d] für Position und Blickziel.
// d = Distanz entlang der Linie (bergab).
const SHOTS = [
  // Position             Blickziel
  [[0, 9, -26], [0, 1, 40]],      // Hinter dem Starttor, Blick die Linie hinunter
  [[-5, 2.4, 30], [0, 1, 70]],    // Tief auf den kleinen Kicker zu
  [[6, 1.6, 66], [0, 1.6, 80]],   // Seitlich an der Kante vorbei
  [[-3, 3.2, 104], [0, 0.6, 142]],
  [[3.5, 1.1, 132], [0, 0.6, 150]], // Ganz tief neben der Box
  [[-7, 3, 166], [0, 1.5, 203]],
  [[5, 4.5, 200], [0, 0, 236]],   // Über die Kante des mittleren Kickers
  [[-6, 2.2, 252], [0, 0.9, 280]],
  [[2.5, 1.3, 274], [0, 0.9, 292]], // Entlang der Rail
  [[-10, 6, 312], [0, 2.5, 348]],
  [[0, 7, 344], [0, -2, 400]],    // Über den grossen Kicker hinaus
  [[7, 4, 395], [0, 3, 445]],
  [[0, 9, 430], [0, 4, 520]],     // Durchs Ziel ins Tal
];

const DURATION = 78; // Sekunden für eine ganze Fahrt
const FADE = 0.025;  // Anteil am Anfang/Ende für die Blende

export class MenuCamera {
  constructor(park, startU = 0) {
    const pos = [];
    const look = [];
    for (const [[px, py, pd], [lx, ly, ld]] of SHOTS) {
      pos.push(new THREE.Vector3(px, park.heightAt(px, pd) + py, -pd));
      look.push(new THREE.Vector3(lx, park.heightAt(lx, ld) + ly, -ld));
    }
    this.posCurve = new THREE.CatmullRomCurve3(pos, false, 'centripetal');
    this.lookCurve = new THREE.CatmullRomCurve3(look, false, 'centripetal');
    this.u = startU % 1;
    this.focus = new THREE.Vector3();
    this.fade = 1;
    this._look = new THREE.Vector3();
    this._smoothedLook = null;
  }

  update(dt, camera, t) {
    this.u += dt / DURATION;
    if (this.u >= 1) {
      this.u -= 1;
      this._smoothedLook = null; // harter Schnitt zurück an den Start
    }

    // Gleichmässige Geschwindigkeit entlang der Kamerafahrt,
    // Blickziel nutzt denselben Kurvenparameter (bleibt synchron)
    const tt = this.posCurve.getUtoTmapping(this.u);
    this.posCurve.getPoint(tt, camera.position);
    this.lookCurve.getPoint(tt, this._look);

    // Leichtes Handkamera-Schwanken
    camera.position.x += Math.sin(t * 0.53) * 0.22 + Math.sin(t * 1.37) * 0.05;
    camera.position.y += Math.sin(t * 0.71) * 0.14;

    if (!this._smoothedLook) this._smoothedLook = this._look.clone();
    this._smoothedLook.lerp(this._look, 1 - Math.exp(-dt * 3));
    camera.lookAt(this._smoothedLook);
    camera.rotateZ(Math.sin(t * 0.31) * 0.018);

    this.focus.copy(this._smoothedLook);

    // Blende zum Schnitt am Ende/Anfang
    const u = this.u;
    this.fade = u < FADE ? 1 - u / FADE : u > 1 - FADE ? (u - (1 - FADE)) / FADE : 0;
  }
}
