// ==========================================================================
// music-ui.js – Musik-Popup (Wunsch des Besitzers)
//
// Im Menü: Knopf oben rechts links neben Friends. Beim Fahren: unten rechts
// steht immer der laufende Song (Titel + Künstler), Klick öffnet das Popup.
// Popup: kleiner Player – jetzt läuft, Fortschritt, Play/Pause, Skip, Lautstärke.
// ==========================================================================

import { soundtrack, TRACKS } from './soundtrack.js';
import { settings } from './settings.js';

const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z"/></svg>';
const ICON_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 5.5v13l9-6.5zM16 5.5h2.5v13H16z"/></svg>';
const ICON_VOL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" class="f"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const EQ = '<span class="np__eq" aria-hidden="true"><i></i><i></i><i></i></span>';
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function initMusicUI() {
  const panel = document.getElementById('mus-panel');
  const strip = document.getElementById('mus-strip');   // Home: Streifen unten in der Karte rechts
  const hbtn = document.getElementById('mus-hud');
  if (strip) strip.innerHTML = `
    <span class="mus-strip__cov" aria-hidden="true">${EQ}</span>
    <span class="mus-strip__meta"><b></b><span class="mono"></span><i class="mus-strip__bar"><i></i></i></span>
    <button class="mus-strip__btn mus-strip__play" type="button" aria-label="Play / pause"></button>
    <button class="mus-strip__btn mus-strip__next" type="button" aria-label="Next song">${ICON_NEXT}</button>`;
  // Lodge: Musik ganz im Streifen (kein extra Popup mehr); Popup nur beim Fahren über den HUD-Knopf
  const btns = [hbtn].filter(Boolean);
  if (!panel || !TRACKS.length) { btns.forEach((b) => { b.hidden = true; }); if (strip) strip.hidden = true; return; }

  panel.innerHTML = `
    <div class="mus__top">${EQ}<span class="mus__label mono">Now playing</span>
      <button class="mus__x" type="button" aria-label="Close">✕</button></div>
    <b class="mus__title"></b>
    <span class="mus__artist mono"></span>
    <div class="mus__bar"><i></i></div>
    <div class="mus__time mono"><span class="mus__t0">0:00</span><span class="mus__t1">0:00</span></div>
    <div class="mus__ctrl">
      <label class="mus__vol">${ICON_VOL}<input type="range" min="0" max="1" step="0.05" aria-label="Music volume"></label>
      <button class="mus__play" type="button" aria-label="Play / pause"></button>
      <button class="mus__next" type="button" aria-label="Next song">${ICON_NEXT}</button>
    </div>`;
  if (hbtn) hbtn.innerHTML = `${EQ}<span class="mus-hud__meta"><b></b><span class="mono"></span></span>`;

  const $ = (s) => panel.querySelector(s);
  const vol = $('.mus__vol input');
  const audio = soundtrack.audio;

  const on = () => soundtrack.enabled && soundtrack.started && !audio.paused;
  const paint = () => {
    const t = soundtrack.current;
    const play = on();
    const title = !soundtrack.enabled ? 'Music off' : t ? t.title : 'Press play';
    const who = t && soundtrack.enabled ? `${t.artist} · ${t.license}` : 'Tap to start';
    panel.classList.toggle('is-off', !play);
    $('.mus__title').textContent = title;
    $('.mus__artist').textContent = who;
    $('.mus__play').innerHTML = play ? ICON_PAUSE : ICON_PLAY;
    vol.value = settings.get('music') ?? 0.6;
    for (const b of [hbtn, strip]) {
      if (!b) continue;
      b.classList.toggle('is-off', !play);
      b.querySelector('b').textContent = title;
      b.querySelector('.mono').textContent = t && soundtrack.enabled ? t.artist : 'Music';
    }
    if (strip) strip.querySelector('.mus-strip__play').innerHTML = play ? ICON_PAUSE : ICON_PLAY;
    // Lodge-Knopf beim Fahren: laufender Song klein unter "Lodge"
    const np = document.getElementById('lodge-np');
    if (np) {
      np.classList.toggle('is-off', !play);
      np.querySelector('b').textContent = t && soundtrack.enabled ? `${t.title} · ${t.artist}` : title;
    }
    time();
  };
  const time = () => {
    if (strip) {
      const d0 = audio.duration || 0;
      const bar = strip.querySelector('.mus-strip__bar i');
      if (bar) bar.style.transform = `scaleX(${d0 ? Math.min(1, audio.currentTime / d0) : 0})`;
    }
    if (panel.hidden) return;
    const d = audio.duration || 0;
    $('.mus__bar i').style.transform = `scaleX(${d ? Math.min(1, audio.currentTime / d) : 0})`;
    $('.mus__t0').textContent = mmss(audio.currentTime);
    $('.mus__t1').textContent = mmss(d);
  };

  window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'music') close(); });
  const open = (fromHud) => {
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'music' }));
    panel.classList.toggle('is-hud', fromHud);
    // Home: Popup direkt über der Karte unten rechts
    panel.classList.toggle('is-card', !fromHud && !!strip);
    if (!fromHud && strip) {
      // Lodge oben: Player direkt unter dem Panel
      const r = (strip.closest('.lodge') || strip.closest('.sidecard') || strip).getBoundingClientRect();
      const below = r.bottom + 8 + 170 < window.innerHeight;   // sonst links daneben
      panel.style.setProperty('top', `${Math.round(below ? r.bottom + 8 : Math.max(8, r.bottom - 170))}px`, 'important');
      panel.style.setProperty('bottom', 'auto', 'important');
      panel.style.setProperty('right', `${Math.round(below ? window.innerWidth - r.right : window.innerWidth - r.left + 8)}px`, 'important');
      panel.style.setProperty('width', `${Math.round(r.width)}px`, 'important');
    } else {
      ['top', 'bottom', 'right', 'width'].forEach((k) => panel.style.removeProperty(k));
    }
    panel.hidden = false;
    panel.classList.remove('is-in'); void panel.offsetWidth; panel.classList.add('is-in');
    btns.forEach((b) => b.setAttribute('aria-expanded', 'true'));
    paint();
  };
  const close = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    btns.forEach((b) => b.setAttribute('aria-expanded', 'false'));
  };

  btns.forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const hud = b === hbtn;
    if (panel.hidden || panel.classList.contains('is-hud') !== hud) open(hud); else close();
    b.blur();
  }));
  $('.mus__x').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  const playPause = () => {
    if (!soundtrack.enabled) soundtrack.toggle();
    else if (!soundtrack.started) soundtrack.start();
    else if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  };
  const next = () => {
    if (!soundtrack.enabled) soundtrack.toggle();
    if (soundtrack.started) soundtrack.next(); else soundtrack.start();
  };
  $('.mus__play').addEventListener('click', playPause);
  $('.mus__next').addEventListener('click', next);
  if (strip) {
    strip.querySelector('.mus-strip__play').addEventListener('click', (e) => { e.stopPropagation(); playPause(); e.currentTarget.blur(); });
    strip.querySelector('.mus-strip__next').addEventListener('click', (e) => { e.stopPropagation(); next(); e.currentTarget.blur(); });
  }
  $('.mus__bar').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (audio.duration) audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
  });
  vol.addEventListener('input', () => settings.set('music', Number(vol.value)));

  // Klick daneben oder Esc schliesst
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btns.some((b) => b.contains(e.target)) && !(strip && strip.contains(e.target))) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);
  const hud = document.getElementById('hud');
  if (hud) new MutationObserver(() => { if (hud.hidden && panel.classList.contains('is-hud')) close(); }).observe(hud, { attributes: true, attributeFilter: ['hidden'] });

  audio.addEventListener('timeupdate', time);
  audio.addEventListener('loadedmetadata', time);
  audio.addEventListener('play', paint);
  audio.addEventListener('pause', paint);
  soundtrack.subscribe(paint);
  settings.subscribe(() => { if (document.activeElement !== vol) paint(); });
  paint();
}
