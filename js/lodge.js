// ==========================================================================
// lodge.js – Lodge (Wunsch des Besitzers)
//
// Knopf oben rechts (Home: links neben Friends, beim Fahren: ganz rechts).
// Klappt ein Panel nach unten auf:
// Crew · Chat · Activity · Board (crew-ui.js) und unten die Musik
// (music-ui.js). Ungelesene Nachrichten stehen als Zahl am Knopf.
// Klick daneben oder Esc schliesst.
// ==========================================================================

class Lodge {
  init(menu) {
    this.menu = menu;
    this.el = document.getElementById('lodge');
    this.btn = document.getElementById('lodge-btn');
    this.wrap = document.getElementById('lodge-wrap');
    if (!this.el || !this.btn || !this.wrap) return;
    this.btn.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); this.btn.blur(); });
    this.el.addEventListener('click', (e) => { if (e.target.closest('[data-lodge="close"]')) this.close(); });
    document.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      const t = e.target;
      // drin, am Knopf, im Musik-Player oder in einem Bestätigen-Popup: offen lassen
      if (this.el.contains(t) || this.btn.contains(t) || t.closest('#mus-panel, .confirm, .cg-pop')) return;
      this.close();
    });
    // ein anderes Popup geht auf (Friends, Menü, Account, Musik) → Lodge zu
    window.addEventListener('steezers:popup', (e) => { if (e.detail !== 'lodge') this.close(); });
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.code !== 'Escape') return;
      if (document.getElementById('confirm') && !document.getElementById('confirm').hidden) return;
      const mus = document.getElementById('mus-panel');
      if (mus && !mus.hidden) return;   // zuerst schliesst der Musik-Player
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
    }, true);
  }

  get isOpen() { return !!(this.el && !this.el.hidden && this.wrap && !this.wrap.hidden); }

  /**
   * Jedes Bild (main.js): wo ist die Lodge zu sehen?
   * where = 'home' | 'game' | 'pause' (oben links) | '' (versteckt: Replay, andere Seiten)
   */
  sync(where) {
    if (!this.wrap || where === this._where) return;
    this._where = where;
    if (!where) this.close();
    this.wrap.hidden = !where;
    this.wrap.classList.toggle('in-game', where === 'game');
    this.wrap.classList.toggle('in-pause', where === 'pause');
    // Fahren und Home: gleiches «Funkgerät» (Player + Lasche, wächst nach oben)
    this.wrap.classList.toggle('is-device', where === 'game' || where === 'home');
    this.wrap.classList.toggle('in-home', where === 'home');
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  open() {
    if (!this.el) return;
    const fv = this.menu && this.menu.friendsView;
    if (fv && fv.isOpen) fv.close();
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'lodge' }));
    this.el.hidden = false;
    this.wrap.classList.add('is-open');   // beim Fahren: Funkgerät klappt auf
    this.el.classList.remove('is-in');
    void this.el.offsetWidth;
    this.el.classList.add('is-in');
    this.btn.setAttribute('aria-expanded', 'true');
    // offener Bereich gilt jetzt als gelesen
    if (this.menu && this.menu.crewBar) { this.menu.crewBar._key = ''; this.menu.crewBar.render(); }
  }

  /** Lodge öffnen und gleich einen Bereich zeigen (z. B. T beim Fahren → Chat) */
  openTab(tab) {
    if (!this.wrap || this.wrap.hidden) return;
    if (!this.isOpen) this.open();
    const cb = this.menu && this.menu.crewBar;
    if (cb) cb.action('cr-tab', { dataset: { tab } });
    if (tab === 'chat') setTimeout(() => { const i = this.el.querySelector('.crewbar__form input'); if (i) i.focus({ preventScroll: true }); }, 30);
  }

  close() {
    if (!this.el || this.el.hidden) return;
    const a = document.activeElement;
    if (a && this.el.contains(a)) a.blur();
    this.el.hidden = true;
    this.wrap.classList.remove('is-open');
    this.btn.setAttribute('aria-expanded', 'false');
  }

  /** kleine Angabe am Knopf (z. B. "Crew 3") */
  setStatus(t) {
    const el = document.getElementById('lodge-status');
    if (el && el.textContent !== t) el.textContent = t;
  }

  /** kleine farbige Punkte am Knopf: die anderen Fahrer der Crew (Jackenfarbe) */
  setDots(colors) {
    const el = document.getElementById('lodge-dots');
    if (!el) return;
    const key = colors.slice(0, 5).join();
    if (el.dataset.k === key) return;
    el.dataset.k = key;
    el.innerHTML = colors.slice(0, 5).map((c) => `<i style="--c:${c}"></i>`).join('');
    el.hidden = !colors.length;
  }

  /** Zahl am Knopf (ungelesene Chat-/Activity-Meldungen) */
  setUnread(n) {
    const b = document.getElementById('lodge-n');
    if (!b) return;
    b.hidden = !n;
    b.textContent = n > 9 ? '9+' : String(n);
  }
}

export const lodge = new Lodge();
