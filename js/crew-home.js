// ==========================================================================
// crew-home.js – Crew auf der Startseite (Wunsch des Besitzers)
//
// Ist man in einer Crew (2–8 Fahrer), stehen statt dem eigenen Fahrer alle
// Fahrer der Crew in ihren Skins nebeneinander, mit Name und Aktivität
// ("In menu", "Timberline", "Paused · Glasshouse" …). Nutzt die Lineup-Ansicht
// (eigener 3D-Renderer, erst gebaut, wenn man das erste Mal in einer Crew ist).
// ==========================================================================

import { party } from './party.js';
import { auth } from './auth.js';
import { outfit, resolveOutfit } from './outfit.js';
import { CrewStage } from './avatar.js';
import { MOODS, lineById } from './lines.js';

function parkName(id) {
  try {
    const l = lineById(id);
    if (l && l.id === id) return l.name;
  } catch (err) { /* unbekannt */ }
  return 'Community park';
}

function where(m) {
  if (m.away) return 'Reconnecting …';
  if (!m.park || m.state === 'lobby') return 'In menu';
  return `${m.state === 'paused' ? 'Paused · ' : 'Riding '}${parkName(m.park)}`;
}

class CrewHome {
  constructor() {
    this.box = document.getElementById('crewshow');
    this.screen = this.box ? this.box.closest('[data-screen]') : null;
    this.lineup = null;
    this.preview = null;   // Testliste (nur für Bilder/Tests)
    this.mood = null;
    if (!this.box) return;
    party.subscribe(() => this.update());
    auth.subscribe(() => this.update());
    outfit.subscribe(() => this.update());
    window.addEventListener('resize', () => { if (this.on) this._place(); });
  }

  /** Liste der Fahrer (eigener Fahrer mit dem aktuellen Outfit) */
  _list() {
    if (this.preview) return this.preview;
    if (!party.active || !auth.signedIn || party.members.length < 2) return null;
    const me = party.myId;
    return [...party.members]
      .sort((a, b) => (b.id === me) - (a.id === me) || (b.host - a.host) || a.name.localeCompare(b.name))
      .map((m) => ({ ...m, me: m.id === me, host: !!m.host, riding: !!m.park && m.state !== 'lobby' && !m.away, outfit: m.id === me ? { ...outfit.ids } : m.outfit, status: where(m) }));
  }

  get on() { return !!(this.box && !this.box.hidden); }

  update() {
    if (!this.box) return;
    const list = this._list();
    const show = !!list;
    this.box.hidden = !show;
    if (this.screen) this.screen.classList.toggle('has-crew', show);
    if (!show) return;
    if (!this.lineup) {
      try { this.lineup = new CrewStage(this.box.querySelector('#crew-lineup'), this.box.querySelector('#crew-lineup-tags')); }
      catch { this.box.hidden = true; if (this.screen) this.screen.classList.remove('has-crew'); return; }
      if (this.mood) this.lineup.setMood(this.mood);
    }
    this._place();
    this.lineup.setMembers(list, resolveOutfit);
  }

  /** Bühne: oben/unten wie das Bild des Einzel-Fahrers, links bis zum Hub, rechts bis zum Rand (hinter der Crew-Karte) */
  _place() {
    const cv = document.getElementById('avatar');
    const hub = this.screen && this.screen.querySelector('.hub');
    if (!cv || !this.screen) return;
    const sr = this.screen.getBoundingClientRect();
    const a = cv.getBoundingClientRect();
    if (!a.height) return;
    const left = hub ? hub.getBoundingClientRect().right + 12 : a.left;
    // rechts bis an den Rand: die Crew-Karte liegt davor (Wunsch des Besitzers)
    const right = sr.right - 8;
    Object.assign(this.box.style, { top: `${a.top - sr.top}px`, height: `${a.height}px`, left: `${left - sr.left}px`, width: `${Math.max(a.width, right - left)}px`, right: 'auto', bottom: 'auto' });
  }

  setMood(mood) {
    this.mood = mood;
    if (this.lineup) this.lineup.setMood(mood);
  }

  render(dt) {
    if (this.on && this.lineup) this.lineup.render(dt);
  }

  /** Test: Crew mit n Fahrern zeigen (ohne echte Crew), null = aus */
  test(list) {
    this.preview = list;
    this.update();
  }
}

export const crewHome = new CrewHome();
