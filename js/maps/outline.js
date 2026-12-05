// ==========================================================================
// outline.js – organische Umrisse für Bowls und Snake Runs (ohne Three.js)
//
// Ein Umriss ist eine geschlossene Linie [{ x, z }] = Oberkante (Coping).
// withNormals() hängt die Richtung «nach aussen» (ox, oz) an; transition.js
// baut daraus die Wand nach innen (Fuss = Coping − out · run).
// Regel: konvexe Stellen brauchen einen Krümmungsradius > run, sonst faltet
// sich die Wand (minConvexRadius prüft das).
// ==========================================================================

/** Umriss um eine Mitte: Radius je Winkel (θ von +x Richtung +z) */
export function polarOutline(cx, cz, rFn, n = 240) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = rFn(a);
    pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  return pts;
}

/** Catmull-Rom (zentripetal) durch Punkte [[x, z]], offen, dicht abgetastet */
function catmull(ctrl, step = 0.25) {
  const P = ctrl.map(([x, z]) => ({ x, z }));
  const ext = [
    { x: 2 * P[0].x - P[1].x, z: 2 * P[0].z - P[1].z }, ...P,
    { x: 2 * P[P.length - 1].x - P[P.length - 2].x, z: 2 * P[P.length - 1].z - P[P.length - 2].z },
  ];
  const out = [];
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const d = (a, b) => Math.pow(Math.hypot(b.x - a.x, b.z - a.z), 0.5) || 1e-4;
    const t1 = d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const L = (a, b, ta, tb) => ({ x: (a.x * (tb - t) + b.x * (t - ta)) / (tb - ta), z: (a.z * (tb - t) + b.z * (t - ta)) / (tb - ta) });
      const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, 0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  out.push({ x: P[P.length - 1].x, z: P[P.length - 1].z });
  return out;
}

/** Snake Run: Mittellinie [[x, z]], halbe Breite w → geschlossener Umriss mit runden Enden */
export function channelOutline(ctrl, w, step = 0.3) {
  const c = catmull(ctrl, 0.2);
  const n = c.length;
  const nrm = c.map((p, i) => {
    const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1;
    return { tx: tx / l, tz: tz / l, nx: -tz / l, nz: tx / l };
  });
  const left = c.map((p, i) => ({ x: p.x + nrm[i].nx * w, z: p.z + nrm[i].nz * w }));
  const right = c.map((p, i) => ({ x: p.x - nrm[i].nx * w, z: p.z - nrm[i].nz * w }));
  const cap = (p, t, sgn) => {
    const pts = [];
    const a0 = Math.atan2(t.nz, t.nx);
    for (let k = 1; k < 24; k++) {
      const a = a0 - (sgn * Math.PI * k) / 24;
      pts.push({ x: p.x + Math.cos(a) * w, z: p.z + Math.sin(a) * w });
    }
    return pts;
  };
  const pts = [...left, ...cap(c[n - 1], nrm[n - 1], 1), ...right.reverse(), ...cap(c[0], { nx: -nrm[0].nx, nz: -nrm[0].nz }, 1)];
  return resample(pts, step);
}

/** gleichmässig neu abtasten (geschlossen) */
export function resample(pts, step) {
  const n = pts.length;
  let total = 0;
  const acc = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.z - a.z);
    acc.push(total);
  }
  const m = Math.max(8, Math.round(total / step));
  const out = [];
  let j = 0;
  for (let k = 0; k < m; k++) {
    const s = (k / m) * total;
    while (acc[j + 1] < s) j++;
    const a = pts[j % n], b = pts[(j + 1) % n];
    const t = (s - acc[j]) / Math.max(1e-6, acc[j + 1] - acc[j]);
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
}

function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

/** Richtung nach aussen (ox, oz) je Punkt, weich aus den Nachbarn */
export function withNormals(pts) {
  const sgn = area(pts) > 0 ? 1 : -1;
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 2 + n) % n], b = pts[(i + 2) % n];
    const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1;
    return { x: p.x, z: p.z, ox: (sgn * tz) / l, oz: (-sgn * tx) / l };
  });
}

/** Punkt im Umriss? */
export function inside(x, z, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

/** kleinster Abstand zum Umriss */
export function distTo(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const ex = a.x + dx * t - x, ez = a.z + dz * t - z;
    const d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** kleinster Krümmungsradius an konvexen Stellen (Prüfung: muss > run sein) */
export function minConvexRadius(pts) {
  const sgn = area(pts) > 0 ? 1 : -1;
  let best = Infinity;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 3 + n) % n], b = pts[i], c = pts[(i + 3) % n];
    const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
    const cross = (ux * vz - uz * vx) * sgn;
    if (cross <= 0) continue;   // konkav (nach innen gewölbt) ist erlaubt
    const la = Math.hypot(ux, uz), lb = Math.hypot(vx, vz), lc = Math.hypot(c.x - a.x, c.z - a.z);
    const R = (la * lb * lc) / (2 * Math.abs(ux * vz - uz * vx));
    if (R < best) best = R;
  }
  return best;
}
