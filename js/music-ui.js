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
  const mbtn = document.getElementById('mus-btn');
  const hbtn = document.getElementById('mus-hud');
  const btns = [mbtn, hbtn].filter(Boolean);
  if (!panel || !TRACKS.length) { btns.forEach((b) => { b.hidden = true; }); return; }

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
    if (hbtn) {
      hbtn.classList.toggle('is-off', !play);
      hbtn.querySelector('b').textContent = title;
      hbtn.querySelector('.mono').textContent = t && soundtrack.enabled ? t.artist : 'Music';
    }
    time();
  };
  const time = () => {
    if (panel.hidden) return;
    const d = audio.duration || 0;
    $('.mus__bar i').style.transform = `scaleX(${d ? Math.min(1, audio.currentTime / d) : 0})`;
    $('.mus__t0').textContent = mmss(audio.currentTime);
    $('.mus__t1').textContent = mmss(d);
  };

  const open = (fromHud) => {
    panel.classList.toggle('is-hud', fromHud);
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
  $('.mus__play').addEventListener('click', () => {
    if (!soundtrack.enabled) soundtrack.toggle();
    else if (!soundtrack.started) soundtrack.start();
    else if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  });
  $('.mus__next').addEventListener('click', () => {
    if (!soundtrack.enabled) soundtrack.toggle();
    if (soundtrack.started) soundtrack.next(); else soundtrack.start();
  });
  $('.mus__bar').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (audio.duration) audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
  });
  vol.addEventListener('input', () => settings.set('music', Number(vol.value)));

  // Klick daneben oder Esc schliesst
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btns.some((b) => b.contains(e.target))) close();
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
