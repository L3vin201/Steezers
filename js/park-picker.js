import { LINES } from './lines.js';
import { parkPhoto } from './parkphoto.js';
import { audio } from './audio.js';

// Spots auf der Kerbside-Karte, in Prozent der Bildbreite und Bildhöhe.
export const PARK_POINTS = {
  hillstreet: { x: 46, y: 48 },
  gapyard: { x: 64, y: 62 },
};

// Mitgelieferte Bilder der Spots
const PARK_IMAGES = { hillstreet: 'assets/maps/hillstreet.webp', gapyard: 'assets/maps/gapyard.webp' };

/** Bild eines Parks (Foto aus dem Park, sonst Ersatzbild) */
export function parkImage(line) {
  return line.photo || parkPhoto(line.id) || PARK_IMAGES[line.id] || null;
}

class ParkPicker {
  init(menu) {
    this.menu = menu;
    this.el = document.getElementById('pp');
    if (!this.el) return;
    this.releaseFocus = () => { this.restoringFocus = false; };
    this.rideButton = this.el.querySelector('[data-pp="ride"]');
    this.name = this.el.querySelector('#pp-name');
    this.style = this.el.querySelector('#pp-style');
    this.lines = LINES.filter((line) => Object.hasOwn(PARK_POINTS, line.id));
    this.pins = this.lines.map((line, index) => this._makePin(line, index));
    this.el.querySelector('#pp-pins').append(...this.pins);
    this.el.addEventListener('click', (event) => {
      const button = event.target.closest('[data-pp]');
      if (!button) return;
      switch (button.dataset.pp) {
        case 'close':
          this.close();
          break;
        case 'pick':
          this._pick(Number(button.dataset.i));
          break;
        case 'ride':
          this.menu.selectLine(this.lines[this.i].id);
          this.close(false);
          this.menu.startGame();
          break;
        case 'more':
          this.close(false);
          this.menu.openParks({ tab: 'community' });
          break;
      }
    });
    this.el.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
    window.addEventListener('steezers:popup', (event) => {
      if (event.detail !== 'parks') this.close();
    });
  }

  get isOpen() { return Boolean(this.el?.open); }

  open(opener = document.querySelector('.hm-drop')) {
    if (!this.el || this.isOpen) return;
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'parks' }));
    this.opener = opener;
    this.i = Math.max(0, this.lines.findIndex((line) => line.id === this.menu.lineId));
    this._render();
    this.el.showModal();
    audio.play('confirm');
  }

  close(cancelled = true) {
    if (!this.isOpen) return;
    // When the dialog disappears, the stationary pointer can land on another Home button.
    this.restoringFocus = true;
    window.addEventListener('pointermove', this.releaseFocus, { once: true });
    this.el.close();
    if (cancelled) audio.play('back');
    this.opener?.focus({ preventScroll: true });
  }

  navigate(action) {
    const active = document.activeElement;
    switch (action) {
      case 'back':
        this.close();
        break;
      case 'left':
      case 'right': {
        const dir = action === 'right' ? 1 : -1;
        this._pick((this.i + dir + this.lines.length) % this.lines.length);
        if (this.pins.includes(active)) this.pins[this.i].focus();
        break;
      }
      case 'up':
      case 'down': {
        const buttons = Array.from(this.el.querySelectorAll('button'));
        const dir = action === 'down' ? 1 : -1;
        const index = buttons.indexOf(active);
        buttons[(index + dir + buttons.length) % buttons.length].focus();
        break;
      }
      case 'confirm':
        (this.el.contains(active) ? active : this.rideButton).click();
        break;
    }
  }

  _makePin(line, index) {
    const { x, y } = PARK_POINTS[line.id];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pp__pin';
    button.dataset.pp = 'pick';
    button.dataset.i = index;
    button.style.setProperty('--pin-x', `${x}%`);
    button.style.setProperty('--pin-y', `${y}%`);

    const name = document.createElement('strong');
    name.className = 'pp__pin-name';
    name.textContent = line.name;
    const style = document.createElement('small');
    style.className = 'pp__pin-style';
    style.textContent = line.style;
    button.append(name, style);
    return button;
  }

  _pick(index) {
    if (index === this.i) return;
    this.i = index;
    this._render();
    audio.play('tick');
  }

  _render() {
    const line = this.lines[this.i];
    this.name.textContent = line.name;
    this.style.textContent = line.style;
    this.pins.forEach((pin, index) => pin.setAttribute('aria-pressed', index === this.i));
  }
}

export const parkPicker = new ParkPicker();
