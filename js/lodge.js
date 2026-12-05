// ==========================================================================
// lodge.js – Pocket (früher «Lodge», Name + Rahmen-Bilder des Besitzers): überall dasselbe Gerät
//
// Zugeklappt: Leiste im Sticker-Rahmen. Offen: Skater-Handy mit Kabel, Inhalt im Bildschirm,
// Apps unten als Leiste, Home-Knopf des Handys klappt zu.
//
// Unten die Player-Leiste (music-ui.js): Song, Fortschritt, Play/Weiter.
// Home unten links, beim Fahren und in der Pause unten rechts.
// Klick auf die Leiste öffnet darüber das Panel:
//   allein       → grosser Musik-Player (ohne Reiter)
//   in einer Crew → Reiter Music · Chat · Crew (Crew/Chat aus crew-ui.js)
//   Multiplayer  → Reiter Music · Chat · Players (öffentlicher Park)
// Ungelesene Nachrichten als Zahl an der Leiste. Klick daneben oder Esc schliesst.
// ==========================================================================

import { party, publicRide } from './party.js';
import { auth } from './auth.js';
import { OUTFIT_OPTIONS } from './outfit.js';

const TAB_KEY = 'steezers.lodge.tab.v2';
const ICONS = {
  music: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  chat: '<path d="M4.5 6.5h15v9h-8l-4 3.5v-3.5h-3z"/>',
  crew: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 19.5c.6-3.4 3.2-5.4 6.2-5.4s5.6 2 6.2 5.4"/><circle cx="17" cy="9" r="2.6"/><path d="M15.6 14.3c2.9-.4 5.1 1.3 5.6 4.4"/>',
  players: '<circle cx="12" cy="8" r="3.4"/><path d="M5.5 19.5c.6-3.4 3.3-5.4 6.5-5.4s5.9 2 6.5 5.4"/><path d="M3 12h2M19 12h2"/>',
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function jacketColor(o) {
  const item = OUTFIT_OPTIONS.jacket.options.find((x) => x.id === (o && o.jacket));
  const c = item && item.color;
  return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : null;
}

class Lodge {
  init(menu) {
    this.menu = menu;
    this.el = document.getElementById('lodge');
    this.btn = document.getElementById('lodge-btn');
    this.wrap = document.getElementById('lodge-wrap');
    this.tabsEl = document.getElementById('lx-tabs');
    this.pchatEl = document.getElementById('lx-pchat');
    this.playersEl = document.getElementById('lx-players');
    if (!this.el || !this.btn || !this.wrap) return;
    try { this._tab = localStorage.getItem(TAB_KEY) || 'music'; } catch (err) { this._tab = 'music'; }
    this._pchatSeen = Date.now();
    this._crewUnread = 0;

    const toggle = (e) => {
      if (e.target.closest('.lx-bar__btn')) return;   // Play/Weiter: nur Musik
      e.stopPropagation();
      this.toggle();
    };
    this.btn.addEventListener('click', toggle);
    const home = document.getElementById('lx-home');
    if (home) home.addEventListener('click', (e) => { e.stopPropagation(); this.close(); this.btn.focus({ preventScroll: true }); });
    this._clock = document.getElementById('lx-clock');
    this.btn.addEventListener('keydown', (e) => { if ((e.code === 'Enter' || e.code === 'Space') && e.target === this.btn) { e.preventDefault(); this.toggle(); } });
    this.tabsEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lx-tab]');
      if (b) { this.setTab(b.dataset.lxTab); b.blur(); }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      const t = e.target;
      // drin, an der Leiste oder in einem Bestätigen-Popup: offen lassen
      if (this.el.contains(t) || this.btn.contains(t) || t.closest('.confirm, .cg-pop, [data-action="pause-lodge"]')) return;
      this.close();
    });
    // ein anderes Popup geht auf (Friends, Menü, Account) → Lodge zu
    window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'lodge') this.close(); });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.code !== 'Escape') return;
      if (document.getElementById('confirm') && !document.getElementById('confirm').hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
    }, true);
    // Crew / Multiplayer ändern sich → Reiter und Inhalt nachführen
    party.subscribe(() => this.refresh());
    publicRide.subscribe(() => this.refresh());
    auth.subscribe(() => this.refresh());
    this._buildPublicChat();
    this.refresh();
    setInterval(() => { if (this.isOpen && this.mode === 'multi') this.refresh(); }, 2000);
  }

  get isOpen() { return !!(this.el && !this.el.hidden && this.wrap && !this.wrap.hidden); }

  /** allein / Crew / Multiplayer (öffentlicher Park) */
  get mode() {
    if (party.isCrew) return 'crew';
    if (publicRide.active) return 'multi';
    return 'solo';
  }

  /** Reiter je nach Lage */
  get tabs() {
    if (this.mode === 'crew') return [['music', 'Music'], ['chat', 'Chat'], ['crew', 'Crew']];
    if (this.mode === 'multi') return [['music', 'Music'], ['chat', 'Chat'], ['players', 'Players']];
    return [['music', 'Music']];
  }

  /**
   * Jedes Bild (main.js): wo ist die Lodge zu sehen?
   * where = 'home' | 'game' | 'pause' | '' (versteckt: Replay, andere Seiten)
   */
  sync(where) {
    if (!this.wrap || where === this._where) return;
    this._where = where;
    if (!where) this.close();
    this.wrap.hidden = !where;
    this.wrap.classList.toggle('in-home', where === 'home');
    this.wrap.classList.toggle('in-game', where === 'game' || where === 'pause');
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  open() {
    if (!this.el || !this.wrap || this.wrap.hidden) return;
    const fv = this.menu && this.menu.friendsView;
    if (fv?.isOpen && !fv.embedded) fv.close();
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'lodge' }));
    this.el.hidden = false;
    this.wrap.classList.add('is-open');
    this.el.classList.remove('is-in');
    void this.el.offsetWidth;
    this.el.classList.add('is-in');
    this.btn.setAttribute('aria-expanded', 'true');
    if (this._clock) { const d = new Date(); this._clock.textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
    this.refresh();
    window.dispatchEvent(new CustomEvent('steezers:lodge'));
  }

  /** Lodge öffnen und gleich einen Bereich zeigen (z. B. T beim Fahren → Chat) */
  openTab(tab) {
    if (!this.wrap || this.wrap.hidden) return;
    if (!this.isOpen) this.open();
    this.setTab(tab);
    if (tab === 'chat') setTimeout(() => { const i = this.el.querySelector('.lx-pane:not([hidden]) input[type="text"]'); if (i) i.focus({ preventScroll: true }); }, 30);
  }

  setTab(tab) {
    this._tab = tab;
    try { localStorage.setItem(TAB_KEY, tab); } catch (err) { /* */ }
    this.refresh();
    window.dispatchEvent(new CustomEvent('steezers:lodge'));
  }

  close() {
    if (!this.el || this.el.hidden) return;
    const a = document.activeElement;
    if (a && this.el.contains(a)) a.blur();
    this.el.hidden = true;
    this.wrap.classList.remove('is-open');
    this.btn.setAttribute('aria-expanded', 'false');
  }

  /** Reiter, sichtbarer Bereich und Inhalt nachführen */
  refresh() {
    if (!this.el) return;
    const mode = this.mode;
    const tabs = this.tabs;
    let tab = tabs.some(([id]) => id === this._tab) ? this._tab : 'music';
    this.wrap.dataset.mode = mode;
    // Reiter (nur in Crew / Multiplayer)
    const key = tabs.map(([id]) => id).join();
    if (this.tabsEl.dataset.k !== key) {
      this.tabsEl.dataset.k = key;
      this.tabsEl.innerHTML = tabs.map(([id, label]) => `
        <button class="lx-tab" type="button" role="tab" data-lx-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id === 'crew' ? 'crew' : id]}</svg><span>${label}</span><i class="lx-tab__dot" hidden></i></button>`).join('');
    }
    this.tabsEl.hidden = tabs.length < 2;
    for (const b of this.tabsEl.querySelectorAll('.lx-tab')) {
      const on = b.dataset.lxTab === tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    // Bereich: Crew-Chat und Crew kommen aus crew-ui.js (#crewbar), Multiplayer hat eigene
    const pane = tab === 'music' ? 'music' : mode === 'crew' ? 'crew' : tab === 'chat' ? 'pchat' : 'players';
    for (const p of this.el.querySelectorAll('.lx-pane')) p.hidden = p.dataset.pane !== pane;
    const cb = this.menu && this.menu.crewBar;
    if (mode === 'crew' && cb && tab !== 'music' && cb.tab !== tab) cb.action('cr-tab', { dataset: { tab } });
    if (pane === 'pchat') this._renderPublicChat();
    if (pane === 'players') this._renderPlayers();
    // Ungelesen: Crew (crew-ui) oder öffentlicher Chat
    if (mode === 'multi' && this.isOpen && tab === 'chat') this._pchatSeen = Date.now();
    const pub = mode === 'multi' ? publicRide.chat.filter((m) => m.id !== publicRide.myId && m.at > this._pchatSeen).length : 0;
    const crew = mode === 'crew' ? this._crewUnread : 0;
    const chatDot = this.tabsEl.querySelector('[data-lx-tab="chat"] .lx-tab__dot');
    if (chatDot) chatDot.hidden = !(pub || crew);
    const n = pub + crew;
    const b = document.getElementById('lodge-n');
    if (b) { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }
  }

  // ------------------------------------------------------------------------
  // Multiplayer (öffentlicher Park): Chat und Spielerliste
  // ------------------------------------------------------------------------

  _buildPublicChat() {
    if (!this.pchatEl) return;
    this.pchatEl.innerHTML = `
      <ol class="lg-chat lx-chat__list" aria-live="polite"></ol>
      <form class="lg-input lx-chat__form" autocomplete="off">
        <input class="cchat__input" type="text" maxlength="140" enterkeyhint="send" placeholder="Message everyone in this park …" aria-label="Park chat">
        <button class="lg-btn" type="submit">Send</button>
      </form>`;
    const form = this.pchatEl.querySelector('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const i = form.querySelector('input');
      if (publicRide.sendChat(i.value)) { i.value = ''; this._renderPublicChat(); }
    });
    // Tasten im Eingabefeld nicht ans Spiel geben
    form.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Escape') e.target.blur(); });
    publicRide.subscribe((what) => { if (what === 'chat') this.refresh(); });
  }

  _renderPublicChat() {
    const ol = this.pchatEl && this.pchatEl.querySelector('.lx-chat__list');
    if (!ol) return;
    const msgs = publicRide.chat.filter((m) => (m.kind || 'chat') === 'chat');
    const key = `${msgs.length}:${msgs.length ? msgs[msgs.length - 1].mid : ''}`;
    if (ol.dataset.k === key) return;
    ol.dataset.k = key;
    const me = publicRide.myId;
    ol.innerHTML = msgs.length
      ? msgs.map((m) => (m.id === me
        ? `<li class="lg-msg is-me">${esc(m.text)}</li>`
        : `<li class="lg-msg"><small>${esc(m.name)}</small>${esc(m.text)}</li>`)).join('')
      : '<li class="lg-empty">Say hi to everyone riding this park.</li>';
    ol.scrollTop = ol.scrollHeight;
  }

  _renderPlayers() {
    const el = this.playersEl;
    if (!el) return;
    const me = publicRide.myId;
    const list = [...publicRide.members].sort((a, b) => (b.id === me) - (a.id === me) || (a.name || '').localeCompare(b.name || ''));
    const key = JSON.stringify(list.map((m) => [m.id, m.name, m.state, m.outfit && m.outfit.jacket]));
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.innerHTML = `
      <div class="lg-h"><b>In this park</b><span>${list.length} rider${list.length === 1 ? '' : 's'}</span></div>
      <ul class="lg-list">${list.map((m) => {
        const col = jacketColor(m.outfit);
        const state = m.state === 'paused' ? 'Paused' : m.state === 'riding' ? 'Riding' : 'In the lift';
        return `
        <li class="lg-rider${m.id === me ? ' is-me' : ''}">
          <span class="lg-face is-on"${col ? ` style="--c:${col}"` : ''}>${esc((m.name || '?')[0])}</span>
          <span class="lg-rider__txt"><b>${esc(m.name || 'Rider')}${m.id === me ? ' <i>you</i>' : ''}</b><span class="${m.state === 'riding' ? 'is-riding' : ''}">${state}</span></span>
        </li>`;
      }).join('') || '<li class="lg-empty">Nobody else here yet.</li>'}</ul>`;
  }

  // ------------------------------------------------------------------------
  // von crew-ui.js
  // ------------------------------------------------------------------------

  /** kleine Angabe an der Leiste (z. B. "Invite sent") */
  setStatus(t) {
    const el = document.getElementById('lodge-status');
    if (el && el.textContent !== t) el.textContent = t;
  }

  /** kleine farbige Punkte an der Leiste: die anderen Fahrer der Crew (Jackenfarbe) */
  setDots(colors) {
    const el = document.getElementById('lodge-dots');
    if (!el) return;
    const key = colors.slice(0, 5).join();
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.innerHTML = colors.slice(0, 5).map((c) => `<i style="--c:${c}"></i>`).join('');
    el.hidden = !colors.length;
  }

  /** ungelesene Crew-Nachrichten (crew-ui) */
  setUnread(n) {
    if (this._crewUnread === n) return;
    this._crewUnread = n;
    this.refresh();
  }
}

export const lodge = new Lodge();
