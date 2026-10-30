// ==========================================================================
// parkmap.js – gezeichnete Bergkarte für die Parkauswahl (SVG)
//
// Ein Massiv mit vier Gipfeln, je Gipfel eine Line. Jede Line bekommt die
// Farben ihrer Stimmung (Lichthof, Linie). Tannen und Lift werden mit festem
// Zufall verteilt, damit die Karte immer gleich aussieht.
// Koordinaten im viewBox 1600 × 900.
// ==========================================================================

import { MOODS } from './lines.js';

// Verlauf jeder Line am Berg + Platz für das Schild (Prozent der Fläche)
export const MAP_LINES = {
  grauhorn: { path: 'M 312 236 C 280 380, 380 520, 330 770', peak: [300, 170], orb: [455, 205], pin: [19, 31] },
  eisbach: { path: 'M 680 166 C 640 330, 740 480, 670 790', peak: [680, 96], orb: [800, 70], pin: [43, 19] },
  bigsky: { path: 'M 1058 220 C 1100 380, 1000 540, 1050 780', peak: [1060, 150], orb: [1180, 130], pin: [66, 31] },
  mondhorn: { path: 'M 1398 178 C 1442 360, 1340 520, 1400 780', peak: [1400, 110], orb: [1530, 80], pin: [88, 21] },
};

// Gipfel des Massivs (für Fels und Schatten)
const PEAKS = Object.values(MAP_LINES).map((m) => m.peak);

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

function tree(x, y, s) {
  const w = 11 * s;
  const h = 26 * s;
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <path d="M0 ${-h} L${w} 0 L${-w} 0 Z" class="mt-tree"/>
    <path d="M0 ${-h} L${w * 0.42} ${-h * 0.58} L0 ${-h * 0.5} L${-w * 0.42} ${-h * 0.58} Z" class="mt-cap"/>
  </g>`;
}

/** SVG-Markup der Karte (ohne Schilder; die sind HTML-Buttons darüber) */
export function mapSVG(lines) {
  const r = rng(2627);

  // Lichthof je Line in der Farbe ihrer Stimmung
  const glows = lines.map((l) => {
    const m = MAP_LINES[l.id];
    const mood = MOODS[l.mood];
    return `<radialGradient id="glow-${l.id}" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${hex(mood.sky.horizon)}" stop-opacity=".95"/>
        <stop offset=".55" stop-color="${hex(mood.sky.mid)}" stop-opacity=".45"/>
        <stop offset="1" stop-color="${hex(mood.sky.mid)}" stop-opacity="0"/>
      </radialGradient>
      <ellipse cx="${m.peak[0]}" cy="${m.peak[1] + 40}" rx="330" ry="260" fill="url(#glow-${l.id})" class="mt-glow" data-line="${l.id}"/>`;
  });

  // Sonne / Mond über den Gipfeln
  const orbs = lines.map((l) => {
    const m = MAP_LINES[l.id];
    const mood = MOODS[l.mood];
    const [x, y] = m.orb;
    if (mood.sky.moon) {
      // Nacht: Vollmond mit Kratern und viele Sterne
      let stars = '';
      for (let i = 0; i < 34; i++) stars += `<circle cx="${(x - 220 + r() * 300).toFixed(0)}" cy="${(y - 60 + r() * 220).toFixed(0)}" r="${(0.8 + r() * 1.8).toFixed(1)}" class="mt-star"/>`;
      return `${stars}<circle cx="${x}" cy="${y}" r="46" fill="#E6ECFF" opacity=".25"/>
        <circle cx="${x}" cy="${y}" r="32" fill="#F4F6FF"/>
        <circle cx="${x - 10}" cy="${y - 8}" r="7" fill="#D5DBF2"/><circle cx="${x + 11}" cy="${y + 6}" r="5" fill="#D5DBF2"/><circle cx="${x + 4}" cy="${y - 15}" r="3.5" fill="#D5DBF2"/>`;
    }
    if (mood.sky.stars) {
      let stars = '';
      for (let i = 0; i < 14; i++) stars += `<circle cx="${(x - 200 + r() * 320).toFixed(0)}" cy="${(y - 60 + r() * 120).toFixed(0)}" r="${(1 + r() * 1.6).toFixed(1)}" class="mt-star"/>`;
      return `${stars}<circle cx="${x}" cy="${y}" r="26" fill="#FFF1D6"/><circle cx="${x + 11}" cy="${y - 7}" r="22" fill="${hex(mood.sky.mid)}"/>`;
    }
    return `<circle cx="${x}" cy="${y}" r="30" fill="${hex(mood.sky.glow)}" opacity=".95"/>`;
  });

  // Hintere Bergkette
  let far = 'M0 470';
  for (let x = 0; x <= 1600; x += 80) far += ` L${x} ${(330 + r() * 90 + Math.sin(x * 0.01) * 30).toFixed(0)}`;
  far += ' L1600 900 L0 900 Z';

  // Tannen in Gruppen zwischen den Lines und am Fuss
  const trees = [];
  const zones = [[30, 230, 540, 860], [410, 590, 480, 860], [780, 960, 470, 860], [1150, 1300, 470, 860], [1470, 1590, 580, 860], [150, 1450, 790, 880]];
  for (const [x0, x1, y0, y1] of zones) {
    for (let i = 0; i < 26; i++) {
      const x = x0 + r() * (x1 - x0);
      const y = y0 + r() * (y1 - y0);
      trees.push([x, y, 0.7 + (y - 450) / 450 * 0.8 + r() * 0.3]);
    }
  }
  trees.sort((a, b) => a[1] - b[1]);

  // Lift: von unten zur Mitte zwischen zwei Lines
  const lift = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const x = 505 + t * 10;
    const y = 840 - t * 560;
    lift.push(`<rect x="${x - 2}" y="${y - 14}" width="4" height="16" class="mt-ink"/>`);
  }

  const paths = lines.map((l) => {
    const m = MAP_LINES[l.id];
    const mood = MOODS[l.mood];
    return `<g class="mt-line" data-line="${l.id}">
      <path d="${m.path}" class="mt-piste"/>
      <path d="${m.path}" class="mt-trail" stroke="${mood.ui.a}"/>
    </g>`;
  });

  return `<svg class="map__art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mt-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#C9D3F2"/>
        <stop offset=".55" stop-color="#EDE6EE"/>
        <stop offset="1" stop-color="#F2EFE8"/>
      </linearGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#mt-sky)"/>
    ${glows.join('')}
    ${orbs.join('')}
    <path d="${far}" class="mt-far"/>
    <path d="M0 900 L0 560 L300 170 L460 330 L680 96 L880 320 L1060 150 L1230 330 L1400 110 L1600 430 L1600 900 Z" class="mt-snow"/>
    <path d="M300 170 L460 330 L420 500 L345 330 Z M680 96 L880 320 L815 520 L720 300 Z M1060 150 L1230 330 L1175 520 L1095 330 Z M1400 110 L1600 430 L1600 620 L1450 380 Z" class="mt-shade"/>
    <path d="${PEAKS.map(([x, y]) => `M${x} ${y} L${x - 26} ${y + 70} L${x + 10} ${y + 52} L${x + 22} ${y + 90} L${x + 44} ${y + 44} Z`).join(' ')}" class="mt-rock"/>
    <path d="M0 900 L0 700 C 300 640, 600 760, 800 720 C 1000 680, 1300 760, 1600 690 L1600 900 Z" class="mt-valley"/>
    ${paths.join('')}
    ${lift.join('')}
    <path d="M505 840 L515 280" class="mt-cable"/>
    ${trees.map(([x, y, s]) => tree(x, y, s)).join('')}
    <g class="mt-base">
      <rect x="455" y="812" width="110" height="44" rx="4" class="mt-ink"/>
      <path d="M443 816 L510 778 L577 816 Z" class="mt-roof"/>
      <rect x="481" y="828" width="16" height="14" fill="#FFD9A0"/>
      <rect x="521" y="828" width="16" height="14" fill="#FFD9A0"/>
    </g>
  </svg>`;
}
