// ==========================================================================
// music-ui.js – Musik-Popup (Wunsch des Besitzers)
//
// Im Menü: runder Knopf oben rechts links neben Friends. Beim Fahren: kleiner
// Knopf unten rechts. Beide öffnen dasselbe Popup: jetzt läuft, Play/Pause,
// nächster Song und Lautstärke (klein, ohne Songliste).
// ==========================================================================

import { soundtrack, TRACKS } from './soundtrack.js';
import { settings } from './settings.js';

const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z"/></svg>';
const ICON_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5.5v13l9-6.5zM16.5 5.5h2.5v13h-2.5z"/></svg>';

export function initMusicUI() {
  const panel = document.getElementById('mus-panel');
  const btns = [document.getElementById('mus-btn'), document.getElementById('mus-hud')].filter(Boolean);
  if (!panel || !TRACKS.length) { btns.forEach((b) => { b.hidden = true; }); return; }

  panel.innerHTML = `
    <header class="crew-panel__head">
      <h3 class="crew-panel__title">Music</h3>
      <span class="crew-panel__count mono"></span>
      <button class="crew-panel__close" type="button" aria-label="Close">✕</button>
    </header>
    <div class="mus__now">
      <span class="np__eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="mus__meta"><b class="mus__title"></b><span class="mus__artist mono"></span></span>
    </div>
    <div class="mus__ctrl">
      <button class="mus__play" type="button" aria-label="Play / pause"></button>
      <button class="mus__next" type="button" aria-label="Next song">${ICON_NEXT}</button>
      <label class="mus__vol mono">Vol<input type="range" min="0" max="1" step="0.05" aria-label="Music volume"></label>
    </div>
    <p class="mus__hint mono">M = on/off · N = next</p>`;

  const $ = (s) => panel.querySelector(s);
  const vol = $('.mus__vol input');

  const paint = () => {
    const t = soundtrack.current;
    const on = soundtrack.enabled && soundtrack.started;
    panel.classList.toggle('is-off', !on);
    $('.mus__title').textContent = !soundtrack.enabled ? 'Music off' : t ? t.title : 'Press play';
    $('.mus__artist').textContent = t && soundtrack.enabled ? `${t.artist} · ${t.license}` : 'Tap play to start';
    $('.mus__play').innerHTML = on ? ICON_PAUSE : ICON_PLAY;
    vol.value = settings.get('music') ?? 0.6;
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
    if (panel.hidden || panel.classList.contains('is-hud') !== (b.id === 'mus-hud')) open(b.id === 'mus-hud'); else close();
    b.blur();
  }));
  $('.crew-panel__close').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  $('.mus__play').addEventListener('click', () => {
    if (!soundtrack.enabled || !soundtrack.started) {
      if (!soundtrack.enabled) soundtrack.toggle(); else soundtrack.start();
    } else soundtrack.toggle();
  });
  $('.mus__next').addEventListener('click', () => {
    if (!soundtrack.enabled) soundtrack.toggle();
    if (soundtrack.started) soundtrack.next(); else soundtrack.start();
  });
  vol.addEventListener('input', () => settings.set('music', Number(vol.value)));
  // Klick daneben oder Esc schliesst
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btns.some((b) => b.contains(e.target))) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);
  // HUD-Knopf weg (z. B. Rennen vorbei) → Popup im Spiel zu
  const hud = document.getElementById('hud');
  if (hud) new MutationObserver(() => { if (hud.hidden && panel.classList.contains('is-hud')) close(); }).observe(hud, { attributes: true, attributeFilter: ['hidden'] });

  soundtrack.subscribe(() => { if (!panel.hidden) paint(); });
  settings.subscribe(() => { if (!panel.hidden && document.activeElement !== vol) paint(); });
}
