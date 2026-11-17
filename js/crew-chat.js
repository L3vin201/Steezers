// ==========================================================================
// crew-chat.js – Crew-Chat (Wunsch des Besitzers)
//
// Kleines Feld über der Crew-Karte (Home) und im Spiel (rechts beim
// Crew-Board). Zu: nur die letzte Nachricht. Kommt eine neue Nachricht oder
// tippt man, wächst es nach oben (letzte 5 Nachrichten) und wird nach ein
// paar Sekunden wieder klein. Im Spiel: T zum Schreiben, Enter senden,
// Esc zurück ins Spiel. Nachrichten laufen über den Crew-Kanal (party.js).
// ==========================================================================

import { party } from './party.js';
import { auth } from './auth.js';
import { input } from './input.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const OPEN_MS = 6000;   // so lange bleibt das Feld nach einer neuen Nachricht gross

export class CrewChat {
  /**
   * @param {HTMLElement} el Behälter
   * @param {{ hud?: boolean, visible: () => boolean }} opts hud = Variante im Spiel
   */
  constructor(el, { hud = false, visible }) {
    this.el = el;
    this.hud = hud;
    this.visible = visible;
    if (!el) return;
    el.innerHTML = `
      <ol class="cchat__list" aria-live="polite"></ol>
      <form class="cchat__form" autocomplete="off">
        <input class="cchat__input" type="text" maxlength="140" enterkeyhint="send"
          placeholder="${hud ? 'Message your crew …' : 'Chat with your crew …'}" aria-label="Crew chat">
        ${hud ? '<span class="cchat__key mono">T</span>' : '<button class="cchat__send mono" type="submit">Send</button>'}
      </form>`;
    this.list = el.querySelector('.cchat__list');
    this.inp = el.querySelector('.cchat__input');
    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (party.sendChat(this.inp.value)) this.inp.value = '';
      if (this.hud) this.inp.blur();   // im Spiel gleich weiterfahren
    });
    this.inp.addEventListener('focus', () => { input.keys.clear(); input.pressed.clear(); this._paint(); });
    this.inp.addEventListener('blur', () => this._paint());
    this.inp.addEventListener('keydown', (e) => {
      // Esc: nur das Feld verlassen (nicht Pause/zurück)
      if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); this.inp.blur(); }
    });
    // Klick auf den Verlauf: aufklappen (bleibt offen, ganzer Verlauf zum
    // Hochscrollen); Klick daneben oder Esc klappt wieder zu
    this.list.addEventListener('click', () => { this._pinned = true; this._paint(true); });
    document.addEventListener('pointerdown', (e) => {
      if (this._pinned && !this.el.contains(e.target)) { this._pinned = false; this._paint(); }
    });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && this._pinned) { this._pinned = false; this._paint(); } });
    party.subscribe((what) => { if (what === 'chat' && this._lastKind() === 'chat') this._bump(); this.render(); });
    auth.subscribe(() => this.render());
    this.render();
  }

  /** Feld sichtbar? (Crew aktiv und am richtigen Ort) */
  render() {
    if (!this.el) return;
    const on = !!(party.isCrew && auth.signedIn && this.visible());
    this.el.hidden = !on;
    if (!on) { if (document.activeElement === this.inp) this.inp.blur(); return; }
    this._paint();
  }

  /** Im Spiel: T öffnet das Eingabefeld */
  focus() {
    if (!this.el || this.el.hidden) return false;
    this.inp.focus();
    return true;
  }

  get typing() { return !!this.inp && document.activeElement === this.inp; }

  /** nur echte Chat-Nachrichten (der Feed steht auf der Crew-Karte) */
  _msgs() { return party.chat.filter((m) => m.kind !== 'feed'); }
  _lastKind() { const m = party.chat[party.chat.length - 1]; return m ? m.kind || 'chat' : ''; }

  _bump() {
    this._openUntil = Date.now() + OPEN_MS;
    clearTimeout(this._closeT);
    this._closeT = setTimeout(() => this._paint(), OPEN_MS + 50);
  }

  _paint(toBottom = false) {
    const open = this._pinned || this.typing || Date.now() < (this._openUntil || 0);
    // offen: ganzer Verlauf (5 Zeilen sichtbar, nach oben scrollbar); zu: nur die letzte
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 8;
    const all = this._msgs();
    const msgs = all.slice(open ? 0 : -1);
    const me = party.myId;
    this.el.classList.toggle('is-open', open);
    this.el.classList.toggle('is-empty', !all.length);
    this.list.innerHTML = msgs.map((m) => `
      <li class="${m.id === me ? 'is-me' : ''}"><b>${esc(m.name)}</b><span>${esc(m.text)}</span></li>`).join('');
    // unten bleiben, ausser man hat selbst hochgescrollt
    if (open && (toBottom || atBottom || !this._wasOpen)) this.list.scrollTop = this.list.scrollHeight;
    this._wasOpen = open;
  }
}
