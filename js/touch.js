// ==========================================================================
// touch.js – Steuerung auf Handy und Tablet
// Links: Daumen-Stick (wie WASD, stufenlos), erscheint dort, wo der Daumen
// aufsetzt. Rechts: Pop-Knopf, darum im Bogen die Grabs. Oben: Pause und
// Respawn. Lift / Überspringen / Kamera nur, wenn sie gebraucht werden.
// Schreibt in einen Zustand, den input.gameControls() mit Tastatur und
// Controller zusammenführt.
// ==========================================================================

const STICK_R = 46;        // Radius, bei dem der Stick voll ausgelenkt ist (px)
const DEADZONE = 0.16;

export const touch = {
  on: false,
  steer: 0,
  pitch: 0,
  jump: false,
  grab: null,
  grabMode: false,
  respawnHeld: false,
  edges: new Set(),        // in diesem Frame angetippt: respawn, pause, lift, skip, cam
};

const TRICKS = [
  ['mute', 'Kickflip', 'Indy'],
  ['safety', 'Shove-it', 'Melon'],
  ['japan', 'Heelflip', 'Method'],
  ['tail', '360 Flip', 'Tail Grab'],
  ['cross', 'Varial', 'Stalefish'],
];

let root = null;
let stick = null;          // { id, x0, y0 }
const held = new Map();    // pointerId → Knopf-Element

function build() {
  root = document.createElement('div');
  root.className = 'touch';
  root.hidden = true;
  root.innerHTML = `
    <div class="touch__zone" data-zone="stick"></div>
    <div class="touch__stick" aria-hidden="true"><span class="touch__knob"></span></div>
    <div class="touch__top">
      <button class="touch__btn touch__btn--sys mono" type="button" data-tap="pause" aria-label="Pause">II</button>
      <button class="touch__btn touch__btn--sys mono" type="button" data-hold="respawn" aria-label="Hold to restart the run">↺</button>
      <button class="touch__btn touch__btn--sys touch__btn--grab-mode mono" type="button" data-tap="grab-mode" aria-pressed="false">Grab</button>
    </div>
    <div class="touch__ctx">
      <button class="touch__btn touch__btn--ctx mono" type="button" data-tap="cam" data-show="ride">Camera</button>
      <button class="touch__btn touch__btn--ctx mono" type="button" data-tap="skip" data-show="ride">Skip</button>
      <button class="touch__btn touch__btn--ctx mono" type="button" data-tap="lift" data-show="hint">Lift</button>
    </div>
    <div class="touch__pad">
      ${TRICKS.map(([id, name], i) => `<button class="touch__btn touch__btn--grab mono" type="button" data-grab="${id}" style="--i:${i}">${name}</button>`).join('')}
      <button class="touch__btn touch__btn--pop mono" type="button" data-hold="jump">Ollie</button>
    </div>`;
  document.body.appendChild(root);

  root.addEventListener('pointerdown', down, { passive: false });
  root.addEventListener('pointermove', move, { passive: false });
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', up);
  root.addEventListener('lostpointercapture', up);
  // kein Kontextmenü / Lupe bei langem Drücken
  root.addEventListener('contextmenu', (e) => e.preventDefault());
}

function down(e) {
  e.preventDefault();
  const t = e.target.closest('[data-zone], [data-tap], [data-hold], [data-grab]');
  if (!t) return;
  try { t.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
  if (t.dataset.zone === 'stick') {
    if (stick) return;
    stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
    const s = root.querySelector('.touch__stick');
    s.style.left = `${e.clientX}px`;
    s.style.top = `${e.clientY}px`;
    s.classList.add('is-active');
    setKnob(0, 0);
    return;
  }
  if (t.dataset.tap === 'grab-mode') {
    setGrabMode(!touch.grabMode);
    return;
  }
  held.set(e.pointerId, t);
  t.classList.add('is-down');
  if (t.dataset.tap) touch.edges.add(t.dataset.tap);
  if (t.dataset.grab) touch.edges.add(t.dataset.grab);
  if (t.dataset.hold === 'jump') { touch.edges.add('jump'); touch.edges.add('skip'); }   // Pop überspringt auch die Liftfahrt
  refresh();
}

function move(e) {
  if (!stick || e.pointerId !== stick.id) return;
  e.preventDefault();
  let dx = (e.clientX - stick.x0) / STICK_R;
  let dy = (e.clientY - stick.y0) / STICK_R;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  setKnob(dx, dy);
  const dz = (v) => (Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE));
  touch.steer = dz(dx);
  touch.pitch = -dz(dy);   // nach oben schieben = vor / Hocke / Frontflip
}

function up(e) {
  if (stick && e.pointerId === stick.id) {
    stick = null;
    touch.steer = 0;
    touch.pitch = 0;
    root.querySelector('.touch__stick').classList.remove('is-active');
    return;
  }
  const t = held.get(e.pointerId);
  if (!t) return;
  held.delete(e.pointerId);
  t.classList.remove('is-down');
  refresh();
}

function setKnob(dx, dy) {
  root.querySelector('.touch__knob').style.transform = `translate(${dx * STICK_R}px, ${dy * STICK_R}px)`;
}

/** gehaltene Knöpfe → Zustand */
function refresh() {
  const list = [...held.values()];
  touch.jump = list.some((t) => t.dataset.hold === 'jump');
  touch.respawnHeld = list.some((t) => t.dataset.hold === 'respawn');
  const g = list.reverse().find((t) => t.dataset.grab);   // zuletzt gedrückter Grab zählt
  touch.grab = g ? g.dataset.grab : null;
}

function setGrabMode(on) {
  touch.grabMode = on;
  root.querySelector('[data-tap="grab-mode"]').setAttribute('aria-pressed', String(on));
  for (const [slot, flip, grab] of TRICKS) {
    root.querySelector(`[data-grab="${slot}"]`).textContent = on ? grab : flip;
  }
}

/** alles loslassen (Pause, Menü) */
function release() {
  for (const t of held.values()) t.classList.remove('is-down');
  held.clear();
  stick = null;
  touch.steer = touch.pitch = 0;
  touch.jump = touch.respawnHeld = false;
  touch.grab = null;
  touch.edges.clear();
  if (root) {
    root.querySelector('.touch__stick').classList.remove('is-active');
    setGrabMode(false);
  }
}

/**
 * Jedes Bild aus der Hauptschleife: ein-/ausblenden und die passenden
 * Zusatzknöpfe zeigen (Lift am Ziel, Skip/Kamera auf der Liftfahrt).
 */
export function updateTouch(active) {
  if (!touch.on) return;
  if (!root) build();
  if (root.hidden === active) {
    root.hidden = !active;
    if (!active) release();
  }
  if (!active) return;
  const hud = document.getElementById('hud');
  const hint = document.getElementById('hud-lifthint');
  const riding = !!(hud && hud.classList.contains('is-lift'));
  root.dataset.ctx = riding ? 'ride' : hint && hint.classList.contains('is-active') ? 'hint' : '';
}

/** nach dem Auslesen: Antipp-Ereignisse gelten nur ein Bild */
export function endTouchFrame() {
  touch.edges.clear();
}

// Texte im HUD, die sonst Tasten nennen
const TOUCH_TEXT = {
  'hud-slide': 'Rail ahead: push the stick sideways in the air to spin on',
};
const keyText = new Map();

export function enableTouch(on) {
  touch.on = on;
  for (const [id, txt] of Object.entries(TOUCH_TEXT)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (!keyText.has(id)) keyText.set(id, el.innerHTML);
    el.textContent = on ? txt : '';
    if (!on) el.innerHTML = keyText.get(id);
  }
  const bal = document.querySelector('.hud__balance-keys');
  if (bal) {
    if (!keyText.has('bal')) keyText.set('bal', bal.innerHTML);
    bal.innerHTML = on ? 'Stick <b>←→</b> swap · <b>↑↓</b> press · <b>Pop</b> hop · stick + <b>Pop</b> off' : keyText.get('bal');
  }
  if (on && !document.querySelector('.rotate-note')) {
    const n = document.createElement('div');
    n.className = 'rotate-note mono';
    n.innerHTML = '<span class="rotate-note__icon"></span>Turn your device sideways';
    document.body.appendChild(n);
  }
  document.body.classList.toggle('has-touch-ui', on);
  if (!on && root) { root.hidden = true; release(); }
}
