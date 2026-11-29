// ==========================================================================
// music-ui.js – Musik in der Lodge (Neudesign des Besitzers)
//
// Player-Leiste (immer sichtbar, Home unten links, beim Fahren/Pause unten
// rechts): Cover mit Equalizer, Titel, Künstler, Fortschritt, Play/Weiter.
// Grosser Player im Lodge-Panel (Reiter «Music»): grosses Cover, Titel,
// Fortschritt zum Spulen, Zurück/Play/Weiter, Lautstärke und die Songliste.
// ==========================================================================

import { soundtrack, TRACKS } from './soundtrack.js';
import { settings } from './settings.js';

const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z"/></svg>';
const ICON_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 5.5v13l9-6.5zM16 5.5h2.5v13H16z"/></svg>';
const ICON_PREV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.5 5.5v13l-9-6.5zM8 5.5H5.5v13H8z"/></svg>';
const ICON_VOL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" class="f"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const EQ = '<span class="np__eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initMusicUI() {
  const bar = document.getElementById('lodge-btn');
  const big = document.getElementById('lx-music');
  if (!bar || !big) return;
  if (!TRACKS.length) { bar.querySelectorAll('.lx-bar__btn').forEach((b) => { b.hidden = true; }); return; }

  big.innerHTML = `
    <div class="lxm__art">${EQ}<span class="lxm__no"></span></div>
    <div class="lxm__now">
      <span class="lxm__label">Now playing</span>
      <b class="lxm__title"></b>
      <span class="lxm__artist"></span>
    </div>
    <div class="lxm__seek" role="slider" aria-label="Song position" tabindex="0"><i></i></div>
    <div class="lxm__time"><span class="lxm__t0">0:00</span><span class="lxm__t1">0:00</span></div>
    <div class="lxm__ctrl">
      <button class="lxm__btn lxm__prev" type="button" aria-label="Previous song">${ICON_PREV}</button>
      <button class="lxm__btn lxm__play" type="button" aria-label="Play / pause"></button>
      <button class="lxm__btn lxm__next" type="button" aria-label="Next song">${ICON_NEXT}</button>
    </div>
    <label class="lxm__vol">${ICON_VOL}<input type="range" min="0" max="1" step="0.05" aria-label="Music volume"></label>
    <span class="lxm__h">Tracks</span>
    <ol class="lxm__list">${TRACKS.map((t, i) => `
      <li><button class="lxm__track" type="button" data-i="${i}"><span class="lxm__tn">${String(i + 1).padStart(2, '0')}</span><span class="lxm__tt"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span>${EQ}</button></li>`).join('')}
    </ol>`;
  bar.querySelector('.lx-bar__next').innerHTML = ICON_NEXT;

  const $ = (s) => big.querySelector(s);
  const vol = $('.lxm__vol input');
  const audio = soundtrack.audio;
  const on = () => soundtrack.enabled && soundtrack.started && !audio.paused;

  const paint = () => {
    const t = soundtrack.current;
    const play = on();
    const title = !soundtrack.enabled ? 'Music off' : t ? t.title : 'Press play';
    const who = t && soundtrack.enabled ? t.artist : 'Tap to start';
    bar.classList.toggle('is-off', !play);
    big.classList.toggle('is-off', !play);
    bar.querySelector('.lx-bar__title').textContent = title;
    bar.querySelector('.lx-bar__artist').textContent = who;
    bar.querySelector('.lx-bar__play').innerHTML = play ? ICON_PAUSE : ICON_PLAY;
    $('.lxm__title').textContent = title;
    $('.lxm__artist').textContent = t && soundtrack.enabled ? `${t.artist} · ${t.license}` : 'Tap play to start the soundtrack';
    $('.lxm__play').innerHTML = play ? ICON_PAUSE : ICON_PLAY;
    const ci = t ? TRACKS.indexOf(t) : -1;
    $('.lxm__no').textContent = ci >= 0 ? String(ci + 1).padStart(2, '0') : '';
    for (const b of big.querySelectorAll('.lxm__track')) {
      const cur = Number(b.dataset.i) === ci;
      b.classList.toggle('is-on', cur);
      b.classList.toggle('is-playing', cur && play);
    }
    if (document.activeElement !== vol) vol.value = settings.get('music') ?? 0.6;
    time();
  };
  const time = () => {
    const d = audio.duration || 0;
    const k = d ? Math.min(1, audio.currentTime / d) : 0;
    bar.querySelector('.lx-bar__prog i').style.transform = `scaleX(${k.toFixed(4)})`;
    if (big.offsetParent === null) return;   // Panel zu: nur die Leiste
    $('.lxm__seek i').style.transform = `scaleX(${k.toFixed(4)})`;
    $('.lxm__t0').textContent = mmss(audio.currentTime);
    $('.lxm__t1').textContent = mmss(d);
  };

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
  const prev = () => {
    // nach 3 s: Song neu starten, sonst der vorherige
    if (audio.currentTime > 3 || soundtrack.index <= 0) { audio.currentTime = 0; if (audio.paused) playPause(); return; }
    soundtrack.play(soundtrack.order[soundtrack.index - 1]);
  };
  // Leiste: Knöpfe spielen, Klick sonst öffnet die Lodge (lodge.js)
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); e.currentTarget.blur(); };
  bar.querySelector('.lx-bar__play').addEventListener('click', stop(playPause));
  bar.querySelector('.lx-bar__next').addEventListener('click', stop(next));
  $('.lxm__play').addEventListener('click', playPause);
  $('.lxm__next').addEventListener('click', next);
  $('.lxm__prev').addEventListener('click', prev);
  big.querySelector('.lxm__list').addEventListener('click', (e) => {
    const b = e.target.closest('.lxm__track');
    if (!b) return;
    const i = Number(b.dataset.i);
    if (TRACKS[i] === soundtrack.current && soundtrack.enabled) playPause();
    else soundtrack.play(i);
  });
  const seek = (clientX) => {
    const r = $('.lxm__seek').getBoundingClientRect();
    if (audio.duration) audio.currentTime = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * audio.duration;
    time();
  };
  $('.lxm__seek').addEventListener('pointerdown', (e) => {
    seek(e.clientX);
    const mv = (ev) => seek(ev.clientX);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  $('.lxm__seek').addEventListener('keydown', (e) => {
    if (!audio.duration) return;
    if (e.code === 'ArrowRight') audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
    else if (e.code === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 5);
    else return;
    e.preventDefault();
    time();
  });
  vol.addEventListener('input', () => settings.set('music', Number(vol.value)));

  audio.addEventListener('timeupdate', time);
  audio.addEventListener('loadedmetadata', time);
  audio.addEventListener('play', paint);
  audio.addEventListener('pause', paint);
  soundtrack.subscribe(paint);
  settings.subscribe(() => paint());
  window.addEventListener('steezers:lodge', paint);   // Panel geht auf: Zeiten gleich zeigen
  paint();
}
