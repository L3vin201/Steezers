import { LINES, lineById } from './lines.js';
import { PARK_POINTS, parkImage } from './park-picker.js';
import { weeklyResetIn } from './boards-ui.js';

const ZOOM_LEVELS = [1, 1.28, 1.65, 2.1];

export class PauseMenu {
  constructor(root, friends) {
    this.root = root;
    this.friends = friends;
    this.stage = root.querySelector('.pause-map__stage');
    this.art = root.querySelector('.pause-map__art');
    this.pins = root.querySelector('.pause-map__pins');
    this.pages = Array.from(root.querySelectorAll('[data-pause-page]'));
    this.tabs = Array.from(root.querySelectorAll('.pause-menu__nav button'));
    this.lines = LINES.filter((line) => Object.hasOwn(PARK_POINTS, line.id));
    for (const line of this.lines) {
      const pin = document.createElement('button');
      pin.className = 'menu__item pause-map__pin';
      pin.type = 'button';
      pin.dataset.action = 'pause-park';
      pin.dataset.park = line.id;
      pin.textContent = line.name;
      pin.style.setProperty('--pin-x', `${PARK_POINTS[line.id].x}%`);
      pin.style.setProperty('--pin-y', `${PARK_POINTS[line.id].y}%`);
      this.pins.append(pin);
    }
    this.stage.addEventListener('pointerdown', (event) => {
      if (!this.zoom || event.button !== 0 || event.target.closest('button')) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.stage.setPointerCapture(event.pointerId);
    });
    this.stage.addEventListener('pointermove', (event) => {
      if (this.drag?.id !== event.pointerId) return;
      this.x += event.clientX - this.drag.x;
      this.y += event.clientY - this.drag.y;
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
      this.paintMap();
    });
    this.stage.addEventListener('lostpointercapture', () => { this.drag = null; });
    new ResizeObserver(() => this.paintMap()).observe(this.stage);
  }

  reset(park, { testRide, online }) {
    this.current = park;
    this.testRide = testRide;
    this.zoom = 0;
    this.x = 0;
    this.y = 0;
    const location = this.root.querySelector('.pause-map__location');
    location.firstChild.textContent = online ? 'Online · ' : 'You’re in ';
    location.querySelector('b').textContent = lineById(park).name;
    this.pick(park);
    this.show('map');
    this.root.querySelector('.pause-map__side').scrollTop = 0;
  }

  show(page) {
    this.page = page;
    if (this.friends.embedded && page !== 'friends') this.friends.close();
    for (const section of this.pages) section.hidden = section.dataset.pausePage !== page;
    for (const tab of this.tabs) {
      if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    if (page === 'friends') {
      this.friends.open(this.tabs.find((tab) => tab.dataset.page === page), this.root.querySelector('#pause-friends'));
    } else if (page === 'quests') {
      const duration = Math.max(0, Math.floor(weeklyResetIn() / 60000));
      this.root.querySelector('#pause-quest-time').textContent = `Resets in ${Math.floor(duration / 1440)}d ${Math.floor(duration % 1440 / 60)}h ${duration % 60}m`;
      this.root.querySelector('#pause-quest-park').textContent = this.weeklyPark.name;
    }
  }

  get weeklyPark() {
    return this.lines.find((line) => line.id === this.selected) || this.lines[0];
  }

  pick(park) {
    const line = lineById(park);
    this.selected = line.id;
    const photo = this.root.querySelector('.pause-map__photo');
    const image = parkImage(line);
    photo.hidden = !image;
    if (image) photo.src = image;
    else photo.removeAttribute('src');
    this.root.querySelector('#pause-park-name').textContent = line.name;
    this.root.querySelector('#pause-park-style').textContent = [line.city, line.level].filter(Boolean).join(' · ') || line.style || 'Community park';
    this.root.querySelector('#pause-park-desc').textContent = line.desc || '';
    this.root.querySelector('.pause-map__here').hidden = line.id !== this.current;
    const change = this.testRide || line.id === this.current;
    this.root.querySelector('[data-action="change-park"]').hidden = change;
    this.root.querySelector('.pause-map__warning').hidden = change;
    for (const pin of this.pins.children) {
      pin.classList.toggle('is-current', pin.dataset.park === this.current);
      pin.setAttribute('aria-pressed', String(pin.dataset.park === line.id));
    }
  }

  zoomBy(step) {
    this.zoom = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, this.zoom + step));
    if (!this.zoom) this.x = this.y = 0;
    this.paintMap();
  }

  paintMap() {
    if (!this.stage.clientWidth || !Number.isInteger(this.zoom)) return;
    const scale = ZOOM_LEVELS[this.zoom];
    const maxX = Math.max(0, (this.art.offsetWidth * scale - this.stage.clientWidth) / 2);
    const maxY = Math.max(0, (this.art.offsetHeight * scale - this.stage.clientHeight) / 2);
    this.x = Math.max(-maxX, Math.min(maxX, this.x));
    this.y = Math.max(-maxY, Math.min(maxY, this.y));
    this.art.style.setProperty('--map-x', `${this.x}px`);
    this.art.style.setProperty('--map-y', `${this.y}px`);
    this.art.style.setProperty('--map-zoom', scale);
    this.stage.classList.toggle('is-zoomed', this.zoom > 0);
    const [out, into] = this.root.querySelectorAll('[data-action="pause-zoom"]');
    out.setAttribute('aria-disabled', String(this.zoom === 0));
    into.setAttribute('aria-disabled', String(this.zoom === ZOOM_LEVELS.length - 1));
  }
}
