// ==========================================================================
// park-picker.js – Park-Auswahl auf Home (Wunsch des Besitzers, Neudesign Nov 2026)
//
// Klick auf die Park-Karte über Drop in öffnet eine grosse Vorschau:
// Pfeile (oder ←/→) blättern durch die Parks, unten liegen alle Parks als Bild,
// Select (oder Enter) übernimmt den Park. Esc / Close schliesst.
// "Community & my parks" führt zur bisherigen Park-Seite (Community, eigene Parks).
// ==========================================================================

import { LINES, lineById } from './lines.js';
import { parkPhoto } from './parkphoto.js';
import { loadBest } from './tricks.js';
import { audio } from './audio.js';

// Parks ohne eigenes Foto: passendes Bild aus den News
const FALLBACK = { bigair: 'assets/news/graphics-kicker.jpg' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');

/** Bild eines Parks (Foto aus dem Park, sonst Ersatzbild) */
export function parkImage(line) {
  return line.photo || parkPhoto(line.id) || FALLBACK[line.id] || 'assets/news/graphics-kicker.jpg';
}

class ParkPicker {
  init(menu) {
    this.menu = menu;
    this.el = document.getElementById('pp');
    if (!this.el) return;
    this.i = 0;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pp]');
      if (b) { this._act(b.dataset.pp, b); return; }
      if (e.target === this.el) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      const k = e.code;
      if (k === 'Escape') this.close();
      else if (k === 'ArrowLeft' || k === 'KeyA') this.step(-1);
      else if (k === 'ArrowRight' || k === 'KeyD') this.step(1);
      else if (k === 'Enter' || k === 'Space') this.select();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'parks') this.close(); });
  }

  get isOpen() { return !!(this.el && !this.el.hidden); }

  open() {
    if (!this.el) return;
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'parks' }));
    this.lines = LINES.slice();
    const cur = this.lines.findIndex((l) => l.id === this.menu.lineId);
    this.i = Math.max(0, cur);
    this.el.hidden = false;
    this.el.classList.toggle('is-single', this.lines.length < 2);
    this._renderStrip();
    this._render();
    audio.play('confirm');
  }

  close() {
    if (!this.isOpen) return;
    this.el.hidden = true;
    audio.play('back');
    const btn = document.querySelector('.hm-park');
    if (btn) btn.focus({ preventScroll: true });
  }

  step(d) {
    const n = this.lines.length;
    this.i = (this.i + d + n) % n;
    audio.play('tick');
    this._render();
  }

  select() {
    const line = this.lines[this.i];
    if (line) this.menu.selectLine(line.id, true);
    this.close();
  }

  _act(a, b) {
    if (a === 'prev') this.step(-1);
    else if (a === 'next') this.step(1);
    else if (a === 'select') this.select();
    else if (a === 'close') this.close();
    else if (a === 'pick') { this.i = Number(b.dataset.i) || 0; audio.play('tick'); this._render(); }
    else if (a === 'more') { this.el.hidden = true; this.menu.openParks({ tab: 'community' }); }
  }

  _renderStrip() {
    const strip = this.el.querySelector('#pp-strip');
    strip.innerHTML = this.lines.map((l, i) => `
      <button class="pp__th" type="button" data-pp="pick" data-i="${i}" style="background-image:url('${esc(parkImage(l))}')">
        ${l.id === this.menu.lineId ? '<small class="pp__cur">Current</small>' : ''}
        <span>${esc(l.name)}</span>
      </button>`).join('');
  }

  _render() {
    const l = this.lines[this.i];
    if (!l) return;
    const $ = (id) => this.el.querySelector(id);
    $('#pp-big').style.backgroundImage = `url('${parkImage(l)}')`;
    $('#pp-cnt').textContent = `${this.i + 1} / ${this.lines.length}`;
    $('#pp-eyebrow').textContent = `Park ${l.num} · ${l.style} · ${l.level}`;
    $('#pp-name').textContent = l.name;
    const best = loadBest(l.id);
    $('#pp-facts').innerHTML = `
      <div><dt>Features</dt><dd>${l.features.length}</dd></div>
      <div><dt>Your best</dt><dd>${best ? fmt(best) : '–'}</dd></div>
      <div><dt>Length</dt><dd>${fmt(l.finish)} m</dd></div>`;
    const sel = $('.pp__sel');
    const isCur = l.id === this.menu.lineId;
    sel.textContent = isCur ? 'Selected' : 'Select';
    sel.classList.toggle('is-cur', isCur);
    for (const th of this.el.querySelectorAll('.pp__th')) th.classList.toggle('is-on', Number(th.dataset.i) === this.i);
  }
}

export const parkPicker = new ParkPicker();

/** Park wird gewechselt: Home-Karte zeigt sein Bild */
export function paintParkCard(line) {
  const img = document.querySelector('.hm-park__img');
  if (img) img.style.backgroundImage = `url('${parkImage(line || lineById())}')`;
}
