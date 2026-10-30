// ==========================================================================
// snow.js – leichter Schneefall als Partikel
// Die Flocken leben in einer Box um die Kamera und werden am Rand
// umgebrochen, so schneit es überall, ohne mehr Partikel zu brauchen.
// ==========================================================================

import * as THREE from 'three';

const HALF = { x: 32, y: 18, z: 32 };

function flakeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Snow {
  constructor(scene, max = 5000) {
    this.max = max;
    this.count = max;
    this.positions = new Float32Array(max * 3);
    this.speed = new Float32Array(max);
    this.phase = new Float32Array(max);

    for (let i = 0; i < max; i++) {
      this.positions[i * 3] = (Math.random() * 2 - 1) * HALF.x;
      this.positions[i * 3 + 1] = (Math.random() * 2 - 1) * HALF.y;
      this.positions[i * 3 + 2] = (Math.random() * 2 - 1) * HALF.z;
      this.speed[i] = 0.7 + Math.random() * 1.1;
      this.phase[i] = Math.random() * Math.PI * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.PointsMaterial({
      size: 0.13,
      map: flakeTexture(),
      transparent: true,
      depthWrite: false,
      color: 0xffffff,
      opacity: 0.9,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setCount(n) {
    this.count = Math.min(this.max, n);
    this.geometry.setDrawRange(0, this.count);
  }

  update(dt, center, t) {
    const p = this.positions;
    const windX = Math.sin(t * 0.13) * 0.6 + 0.4;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      p[k] += (windX + Math.sin(t * 0.9 + this.phase[i]) * 0.35) * dt;
      p[k + 1] -= this.speed[i] * dt;
      p[k + 2] += Math.cos(t * 0.7 + this.phase[i]) * 0.25 * dt;

      // Um die Kamera herum umbrechen
      let dx = p[k] - center.x;
      if (dx < -HALF.x) p[k] += HALF.x * 2; else if (dx > HALF.x) p[k] -= HALF.x * 2;
      let dy = p[k + 1] - center.y;
      if (dy < -HALF.y) p[k + 1] += HALF.y * 2; else if (dy > HALF.y) p[k + 1] -= HALF.y * 2;
      let dz = p[k + 2] - center.z;
      if (dz < -HALF.z) p[k + 2] += HALF.z * 2; else if (dz > HALF.z) p[k + 2] -= HALF.z * 2;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }
}
