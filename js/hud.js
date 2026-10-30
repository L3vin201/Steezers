// ==========================================================================
// hud.js – minimales HUD im Spiel
// Tempo, Zustand, kurze Meldungen. Style-Score & Trick-Namen: Schritt 04.
// ==========================================================================

const STATE_LABELS = { ground: 'Boden', air: 'Luft', crash: 'Sturz' };

export class Hud {
  constructor(el) {
    this.el = el;
    this.speedEl = el.querySelector('#hud-speed');
    this.stateEl = el.querySelector('#hud-state');
    this.msgEl = el.querySelector('#hud-msg');
    this.hintEl = el.querySelector('#hud-hint');
    this.popEl = el.querySelector('#hud-pop');
    this.popFill = el.querySelector('#hud-pop-fill');
    this._lastCharge = -1;
    this._popActive = false;
    this._lastSpeed = -1;
    this._lastState = '';
    this._hintTimer = null;
  }

  show() {
    this.el.hidden = false;
    this.hintEl.classList.remove('is-faded');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => this.hintEl.classList.add('is-faded'), 6000);
  }

  hide() {
    this.el.hidden = true;
  }

  update(player) {
    // DOM nur anfassen, wenn sich etwas ändert
    const kmh = Math.round(player.speed * 3.6);
    if (kmh !== this._lastSpeed) {
      this.speedEl.textContent = String(kmh);
      this._lastSpeed = kmh;
    }
    const label = STATE_LABELS[player.state] + (player.switch && player.state === 'ground' ? ' · Switch' : '');
    if (label !== this._lastState) {
      this.stateEl.textContent = label;
      this.stateEl.classList.toggle('is-air', player.state === 'air');
      this.stateEl.classList.toggle('is-crash', player.state === 'crash');
      this._lastState = label;
    }

    // Pop-Balken: sichtbar, solange geladen wird
    const charge = player.state === 'crash' ? 0 : Math.round(player.charge * 100) / 100;
    const active = charge > 0.01;
    if (active !== this._popActive) {
      this.popEl.classList.toggle('is-active', active);
      this._popActive = active;
    }
    if (active && charge !== this._lastCharge) {
      this.popFill.style.transform = `scaleX(${charge})`;
      this.popEl.classList.toggle('is-full', charge >= 1);
      this._lastCharge = charge;
    }
  }

  /** Kurze Meldung in der Mitte, z. B. "360" oder "Sturz" */
  flash(text, bad = false) {
    const el = this.msgEl;
    el.textContent = text;
    el.classList.toggle('is-bad', bad);
    el.classList.remove('is-show');
    void el.offsetWidth; // Animation neu starten
    el.classList.add('is-show');
  }
}
