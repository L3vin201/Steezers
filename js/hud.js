// ==========================================================================
// hud.js – HUD im Spiel
// Oben links Style-Score + Combo, Mitte Trick-Namen, unten Tempo, Pop,
// Balance. DOM wird nur angefasst, wenn sich ein Wert wirklich ändert.
// ==========================================================================

const STATE_LABELS = { ground: 'Ground', air: 'Air', rail: 'Rail', crash: 'Crash' };
import { offAxisName } from './tricks.js';
import { LINE } from './park.js';
import { BOARD_GRAB_NAMES, SKATE } from './snowboard.js';
// Slots bleiben (gespeicherte Tasten, Replays), Ski-Grabs neu (Wunsch des Besitzers): safety = Truck Driver, tail = Blunt
const GRAB_NAMES = { mute: 'Mute', safety: 'Truck Driver', japan: 'Japan', tail: 'Blunt', cross: 'Iron Cross' };

/** 12345 → "12,345" */
const fmt = (n) => {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `−${s}` : s;
};

export class Hud {
  constructor(el) {
    this.el = el;
    const q = (id) => el.querySelector(`#${id}`);
    this.speedEl = q('hud-speed');
    this.stateEl = q('hud-state');
    this.hintEl = q('hud-hint');
    this.popEl = q('hud-pop');
    this.popFill = q('hud-pop-fill');
    this.balanceEl = q('hud-balance');
    this.balanceTrack = q('hud-balance-track');
    this.railLabelEl = this.balanceEl.querySelector('.hud__balance-label');
    this.slideEl = q('hud-slide');
    this.scoreEl = q('hud-score');
    this.comboEl = q('hud-combo');
    this.comboPot = q('hud-combo-pot');
    this.comboMult = q('hud-combo-mult');
    this.comboFill = q('hud-combo-fill');
    this.deltaEl = q('hud-delta');
    this.liveEl = q('hud-live');
    this.trickEl = q('hud-trick');
    this.trickName = q('hud-trick-name');
    this.trickRating = q('hud-trick-rating');
    this.trickPts = q('hud-trick-pts');
    this.liftHintEl = q('hud-lifthint');
    // neues HUD
    this.mapEl = q('hx-map');
    this.nextEl = q('hx-next');
    this.bestEl = q('hx-best');
    this.chainEl = q('hx-chain');
    this.statEl = q('hx-stat');
    this.statLbl = q('hx-stat-lbl');
    this.statN = q('hx-stat-n');
    this.statU = q('hx-stat-u');
    this.statFill = q('hx-stat-fill');
    this.rowA = q('hx-row-a');
    this.timeEl = q('hx-time');
    this.progFill = q('hx-prog-fill');
    this.progDot = q('hx-prog-dot');
    this.progMarks = q('hx-prog-marks');
    this.progM = q('hx-prog-m');
    this._trickUntil = 0;
    this.liftCard = q('liftcard');

    this._last = {};
    this._shownScore = 0;
    this._crashReason = 'Crash';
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

  resetScore() {
    this._shownScore = 0;
    this._last = {};
    this._trickUntil = 0;
    this.trickEl.classList.remove('is-on', 'is-live', 'is-bad');
    this.scoreEl.textContent = '0';
    this.scoreEl.classList.remove('is-minus');
  }

  setCrashReason(text) {
    this._crashReason = text;
  }

  /** Setzt einen Wert nur, wenn er sich geändert hat */
  _set(key, value, fn) {
    if (this._last[key] === value) return;
    this._last[key] = value;
    fn(value);
  }

  // ------------------------------------------------------------------------
  // Pro Frame
  // ------------------------------------------------------------------------

  update(player, nearRail, tricks, game = null) {
    // Tempo & Zustand
    // Anzeige (nur die Zahl, Physik unverändert): ~20 % höher als das echte
    // Tempo, weich nachgeführt (zeitbasiert, gleich bei 30 und 144 fps), ohne
    // Zittern: die Zahl springt erst, wenn sie sich wirklich ändert (Hysterese).
    {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - (this._kmhT || now)) / 1000));
      this._kmhT = now;
      const goal = Math.max(0, (player.shownSpeed ?? player.speed) * 3.6 * 1.2);
      if (this._kmh == null) { this._kmh = goal; this._kmhV = 0; }
      // kritisch gedämpfte Feder: folgt flüssig, ohne Überschiessen
      // in kleinen Schritten (sonst wird die Feder bei wenigen Bildern pro
      // Sekunde instabil und die Zahl springt auf Unsinn wie 4626 km/h)
      const w = 9;
      for (let left = dt; left > 1e-6;) {
        const h = Math.min(left, 1 / 120);
        const a = w * w * (goal - this._kmh) - 2 * w * this._kmhV;
        this._kmhV += a * h;
        this._kmh += this._kmhV * h;
        left -= h;
      }
      if (this._kmhShown == null || Math.abs(this._kmh - this._kmhShown) >= 0.65) this._kmhShown = Math.round(this._kmh);
      const shown = Math.max(0, this._kmhShown);
      this._set('speed', shown, (v) => { this.speedEl.textContent = String(v); });
    }
    const base = player.state === 'rail' && player.rail?.kind !== 'rail' ? (player.rail.kind === 'tube' ? 'Tube' : SKATE ? 'Ledge' : 'Box') : STATE_LABELS[player.state];
    const label = base + (player.switch && (player.state === 'ground' || player.state === 'rail') ? ' · Switch' : '');
    this._set('state', label, (v) => {
      this.stateEl.textContent = v;
      this.stateEl.classList.toggle('is-air', player.state === 'air' || player.state === 'rail');
      this.stateEl.classList.toggle('is-crash', player.state === 'crash');
    });

    // Pop-Balken
    const charge = player.state === 'crash' ? 0 : Math.round(player.charge * 100) / 100;
    this._set('popActive', charge > 0.01, (v) => this.popEl.classList.toggle('is-active', v));
    if (charge > 0.01) {
      this._set('charge', charge, (v) => {
        this.popFill.style.transform = `scaleX(${v})`;
        this.popEl.classList.toggle('is-full', v >= 1);
      });
    }

    // Rail/Box: aktueller Trick + wie weit man schon gerutscht ist
    const onRail = player.state === 'rail';
    this._set('railActive', onRail, (v) => this.balanceEl.classList.toggle('is-active', v));
    if (onRail) {
      this._set('railLabel', player.railLabel, (v) => { this.railLabelEl.textContent = v; });
      const k = Math.max(0, Math.min(1, player.railS / player.rail.len));
      this.balanceTrack.style.transform = `scaleX(${k.toFixed(3)})`;
    }
    this._set('slideHint', nearRail && !onRail, (v) => this.slideEl.classList.toggle('is-active', v));

    // Live-Anzeige in der Luft: bisherige Rotation (abgerundet) + Grab
    let live = '';
    if (player.state === 'air' && player.airTime > 0.15) {
      const parts = [];
      const deg = Math.floor(Math.abs(player.spin) / Math.PI + 0.15) * 180;
      const flips = Math.floor(Math.abs(player.flip) / (Math.PI * 2) + 0.2);
      const off = offAxisName(deg, flips * Math.sign(player.flip || 1));
      if (off) parts.push(off);
      else {
        if (deg >= 180) parts.push(String(deg));
        if (flips > 0) parts.push(player.flip > 0 ? 'Front' : 'Back');
      }
      // Snowboard: Board-Namen (Indy, Melon …)
      const GN = player.rig && player.rig.isBoard ? BOARD_GRAB_NAMES : GRAB_NAMES;
      if (player.grab) parts.push(GN[player.grab] + (player.grab2 ? ` + ${GN[player.grab2]}` : ''));
      if (player.flipTrick) parts.push(GN[player.flipTrick.slot]);
      live = parts.join(' · ');
    } else if (player.state === 'ground' && player.butter && player.butter.time > 0.15) {
      // Butter live: Ende + bisher gedrehte Grad
      const B = player.butter;
      const deg = Math.floor(Math.abs(B.yaw) / Math.PI + 0.2) * 180;
      const name = SKATE
        ? (B.pivot ? (B.end > 0 ? 'Nose Pivot' : 'Tail Pivot') : (B.end > 0 ? 'Nose Manual' : 'Manual'))
        : (B.end > 0 ? 'Nose Butter' : 'Tail Butter');
      live = SKATE || !deg ? name : `${name} ${deg}`;
    }
    // Rail: aktueller Rail-Trick live (Boardslide, 270 On …)
    if (onRail && player.railLabel) live = player.railLabel;
    // Live-Punkte des Sprungs (zählen in der Luft sichtbar hoch)
    const livePts = player.state === 'air' && tricks.livePoints ? tricks.livePoints(player) : 0;
    this._updateX(player, tricks, game, live, livePts);

    // Score zählt sichtbar hoch/runter
    const target = tricks.total;
    if (this._shownScore !== target) {
      const diff = target - this._shownScore;
      const step = Math.sign(diff) * Math.max(10, Math.abs(diff) * 0.12);
      this._shownScore = Math.abs(step) >= Math.abs(diff) ? target : this._shownScore + step;
      this.scoreEl.textContent = fmt(this._shownScore);
      this.scoreEl.classList.toggle('is-minus', this._shownScore < 0);
    }

    // Combo-Topf
    const combo = tricks.combo;
    this._set('comboActive', !!combo, (v) => this.comboEl.classList.toggle('is-active', v));
    if (combo) {
      this._set('pot', combo.pot, (v) => { this.comboPot.textContent = fmt(v); });
      this._set('mult', tricks.multiplier, (v) => {
        this.comboMult.textContent = `×${v}`;
        this._restart(this.comboMult, 'is-bump');
      });
      this._set('comboTime', Math.round(tricks.comboTimeLeft * 100) / 100, (v) => {
        this.comboFill.style.transform = `scaleX(${v})`;
      });
    } else {
      this._last.pot = undefined;
      this._last.mult = undefined;
    }
  }

  // ------------------------------------------------------------------------
  // Meldungen aus dem Trick-System
  // ------------------------------------------------------------------------

  /** Hinweis im Zielbereich: zum Lift fahren */
  /** R halten: Fortschritt zum Neustart (0 = ausgeblendet) */
  setRestart(k) {
    const el = this.restartEl || (this.restartEl = document.getElementById('hud-restart'));
    if (!el) return;
    const on = k > 0;
    if (on !== this._restartOn) { el.classList.toggle('is-on', on); this._restartOn = on; }
    if (on) {
      el.style.setProperty('--k', Math.min(1, k).toFixed(3));
      const left = Math.max(0, Math.ceil(3 * (1 - Math.min(1, k)) - 0.001));
      const t = left > 0 ? `${left}` : '';
      if (t !== this._restartTxt) { el.querySelector('.hud__restart-n').textContent = t; this._restartTxt = t; }
    }
  }

  setLiftHint(on) {
    this._set('liftHint', on, (v) => this.liftHintEl.classList.toggle('is-active', v));
  }

  /** Liftfahrt: Karte mit der letzten Fahrt links anzeigen */
  showLiftCard(r, lineName) {
    const q = (id) => this.liftCard.querySelector(`#${id}`);
    const min = Math.floor(r.time / 60);
    q('lc-line').textContent = lineName;
    q('lc-time').textContent = `${min}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    q('lc-score').textContent = fmt(r.score);
    q('lc-badge').hidden = !r.newBest;
    q('lc-tricks').textContent = String(r.trickCount);
    q('lc-falls').textContent = String(r.falls);
    q('lc-combo').textContent = String(r.perfect || 0);   // Perfect-Landungen (statt Max combo)
    q('lc-best').textContent = fmt(r.best);
    q('lc-besttrick').textContent = r.bestTrick || '—';
    // Die besten Tricks (Stürze bleiben drin, damit man sieht, was es gekostet hat)
    const list = r.tricks.filter((t) => t.quality !== 'bank' && t.quality !== 'bonus').sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, 5);
    q('lc-list').innerHTML = list.length
      ? list.map((t) => `<li class="${t.quality === 'fail' ? 'is-fail' : ''}"><span>${t.name}</span><b>${t.points > 0 ? '+' : ''}${fmt(t.points)}</b></li>`).join('')
      : '<li><span>No tricks this run</span><b>0</b></li>';
    q('lc-progress').style.width = '0%';
    this.el.classList.add('is-lift');
    this.liftCard.classList.add('is-active');
    this.setLiftHint(false);
  }

  /** Liftfahrt: nur ein Knopf zum Überspringen (mit Fortschritt) */
  showLiftSkip(lineName, onSkip) {
    if (!this.liftSkip) {
      this.liftSkip = document.createElement('div');
      this.liftSkip.className = 'liftskip';
      this.liftSkip.innerHTML = `
        <span class="liftskip__info mono"><span class="liftskip__line"></span> · Lift up</span>
        <button class="liftskip__btn mono" type="button">Skip lift <b>Space</b></button>
        <span class="liftskip__bar"><span class="liftskip__fill"></span></span>`;
      this.el.appendChild(this.liftSkip);
      this.liftSkip.querySelector('.liftskip__btn').addEventListener('click', () => { if (this._onSkip) this._onSkip(); });
    }
    this._onSkip = onSkip;
    this.liftSkip.querySelector('.liftskip__line').textContent = lineName;
    this.liftSkip.querySelector('.liftskip__fill').style.transform = 'scaleX(0)';
    this.el.classList.add('is-lift');
    this.liftSkip.classList.add('is-active');
    this.setLiftHint(false);
  }

  hideLiftSkip() {
    if (!this.liftSkip) return;
    this.liftSkip.classList.remove('is-active');
    this.el.classList.remove('is-lift');
  }

  setLiftProgress(k) {
    this.liftCard.querySelector('#lc-progress').style.width = `${(k * 100).toFixed(1)}%`;
    if (this.liftSkip) this.liftSkip.querySelector('.liftskip__fill').style.transform = `scaleX(${k.toFixed(3)})`;
  }

  hideLiftCard() {
    this.el.classList.remove('is-lift');
    this.liftCard.classList.remove('is-active');
  }

  feed(f) {
    switch (f.type) {
      case 'trick': {
        // Wunsch des Besitzers: Trick-Punkte weiss, darunter die Landung –
        // sauber = grün dazu, schlecht = rot abgezogen (keine Wörter wie Perfect/Sketchy)
        const plus = f.landPts >= 0;
        const land = `${plus ? '+' : '−'}${fmt(Math.abs(f.landPts))} ${f.landLabel}`;
        this._extras = (f.extras || []).join(' · ');
        this._showTrick(f.name, land, `+${fmt(f.trickPts)}`, null, false, plus ? 'plus' : 'minus');
        this._restart(this.scoreEl, 'is-pulse');
        break;
      }
      case 'bonus':
        this._delta(`+${fmt(f.points)} · ${f.name}`, false);
        this._restart(this.scoreEl, 'is-pulse');
        break;
      case 'bank':
        this._delta(`+${fmt(f.points)}${f.count > 1 ? ` · Combo ×${f.multiplier}` : ''}`, false);
        this._restart(this.scoreEl, 'is-pulse');
        break;
      case 'fail': {
        const title = f.label === 'Respawn' ? 'Respawn' : this._crashReason;
        // Sturz ohne Minuspunkte: nur der Grund, keine Zahl
        this._showTrick(title, '', f.penalty > 0 ? `−${fmt(f.penalty)}` : '', 'fail', true);
        if (f.penalty > 0) this._delta(`−${fmt(f.penalty)}`, true);
        break;
      }
      case 'finish':
        this._showTrick('Finish', f.newBest ? 'New personal best' : `Best ${fmt(f.best)}`, fmt(f.total), f.newBest ? 'perfect' : 'clean', false);
        break;
      default:
        break;
    }
  }

  /** Kurze Meldung im Trick-Feld (z. B. XP nach einem abgebrochenen Run) */
  notify(title, sub = '', pts = '') {
    this._showTrick(title, sub, pts, 'perfect', false);
  }

  _showTrick(name, rating, pts, quality, bad, tone = null) {
    this._last.liveName = undefined;
    if (!tone) this._extras = '';
    this.trickName.textContent = name;
    this.trickRating.textContent = rating;
    this.trickRating.classList.toggle('is-perfect', quality === 'perfect' && !tone);
    this.trickRating.classList.toggle('is-sketchy', false);
    // Landung: grün = Bonus dazu, rot = Abzug
    this.trickRating.classList.toggle('is-plus', tone === 'plus');
    this.trickRating.classList.toggle('is-minus', tone === 'minus');
    this.trickPts.textContent = pts;
    this.trickEl.classList.toggle('is-bad', bad);
    this.trickEl.classList.remove('is-live');
    this.trickEl.classList.add('is-on');
    this._trickUntil = performance.now() + 2400;
    this._restart(this.trickEl, 'is-pop');
  }

  // ------------------------------------------------------------------------
  // Neues HUD: Map/Feature, Trick live, Wechsel-Anzeige, Fortschritt
  // ------------------------------------------------------------------------

  _buildMarks() {
    this._marksFor = LINE.id;
    const fin = LINE.finish || 1;
    const html = [];
    for (const f of LINE.features) {
      if (!['kicker', 'rail', 'box', 'tube', 'stairs', 'wall'].includes(f.type)) continue;
      const fd = f.type === 'kicker' ? f.lip : f.start;
      if (fd < 0 || fd > fin) continue;
      html.push(`<i class="${f.type === 'kicker' ? 'is-kick' : 'is-jib'}" style="left:${((fd / fin) * 100).toFixed(2)}%"></i>`);
    }
    this.progMarks.innerHTML = html.join('');
  }

  _nextFeature(player) {
    if (player.state === 'crash') return '';
    const d = player.d;
    const u = player.pos.x - player.park.centerX(d);
    let best = null;
    let bestDist = 70;
    for (const f of LINE.features) {
      if (!f.name || !['kicker', 'rail', 'box', 'tube', 'stairs', 'wall'].includes(f.type)) continue;
      const fd = f.type === 'kicker' ? f.lip - (f.length || 8) : f.start;
      const dist = fd - d;
      if (dist < -1 || dist > bestDist) continue;
      if (Math.abs(u - (f.x || 0)) > (f.width || 3) / 2 + 9) continue;
      best = f;
      bestDist = dist;
    }
    return best ? best.name : '';
  }

  _updateX(player, tricks, game, live, livePts = 0) {
    const now = performance.now();
    // oben links: Map + nächstes Feature
    this._set('map', LINE.name || '', (v) => { this.mapEl.textContent = v; });
    this._set('next', this._nextFeature(player), (v) => {
      this.nextEl.textContent = v;
      this.nextEl.classList.toggle('is-on', v !== '');
    });
    // oben rechts: Bestwert
    this._set('best', tricks.best || 0, (v) => { this.bestEl.textContent = v > 0 ? `Best ${fmt(v)}` : ''; });

    // Fortschritt bis ins Ziel (links)
    if (LINE.id !== this._marksFor) this._buildMarks();
    const fin = LINE.finish || 1;
    const d = Math.max(0, player.d);
    const k = Math.max(0, Math.min(1, d / fin));
    this._set('prog', Math.round(k * 400), () => {
      this.progFill.style.transform = `scaleX(${k.toFixed(3)})`;
      this.progDot.style.left = `${(k * 100).toFixed(2)}%`;
    });
    this._set('progM', Math.max(0, Math.round(fin - d)), (v) => { this.progM.textContent = v > 0 ? `${fmt(v)} m` : 'Finish'; });

    // Wechsel-Anzeige unten rechts: Luft = Airtime, Rail = Rail-Zeit, sonst Tempo
    const kmh = Math.max(0, this._kmhShown || 0);
    let mode = 'speed', lbl = 'Speed', n = String(kmh), unit = 'km/h', bar = Math.min(1, kmh / 130), row = '';
    if (player.state === 'air' && player.airTime > 0.12) {
      const h = Math.max(0, player.pos.y - player.park.heightAt(player.pos.x, -player.pos.z));
      mode = 'air'; lbl = 'Air time'; n = player.airTime.toFixed(1); unit = 's';
      bar = Math.min(1, player.airTime / 3);
      row = `${h.toFixed(1)} m · ${kmh} km/h`;
    } else if (player.state === 'rail' && player.rail) {
      mode = 'rail';
      lbl = player.rail.kind === 'tube' ? 'Tube' : player.rail.kind === 'box' ? (SKATE ? 'Ledge' : 'Box') : 'Rail';
      n = (player.railTime || 0).toFixed(1); unit = 's';
      bar = Math.max(0, Math.min(1, player.railS / player.rail.len));
      row = `${kmh} km/h`;
    }
    this._set('statMode', mode, (v) => { this.statEl.dataset.mode = v; });
    this._set('statLbl', lbl, (v) => { this.statLbl.textContent = v; });
    this._set('statN', n, (v) => { this.statN.textContent = v; });
    this._set('statU', unit, (v) => { this.statU.textContent = v; });
    this._set('statBar', Math.round(bar * 200), () => { this.statFill.style.transform = `scaleX(${bar.toFixed(3)})`; });
    this._set('row', row, (v) => { this.rowA.textContent = v; });
    const t = game && Number.isFinite(game.runTime) ? game.runTime : 0;
    this._set('time', Math.floor(t), (v) => { this.timeEl.textContent = `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; });

    // Trick: live in der Luft / auf der Rail, nach der Landung der fertige Trick
    if (live) {
      this.trickEl.classList.add('is-on', 'is-live');
      this.trickEl.classList.remove('is-bad');
      this._set('liveName', live, (v) => {
        this.trickName.textContent = v;
        this.trickRating.textContent = '';
      });
      // Punkte zählen live hoch (weich nachgeführt, nicht springend)
      if (!this._liveOn) this._livePtsShown = 0;
      const goal = livePts || 0;
      const cur = this._livePtsShown || 0;
      this._livePtsShown = goal <= cur ? goal : cur + Math.max(10, (goal - cur) * 0.18);
      const shown = Math.round(this._livePtsShown / 10) * 10;
      this._set('livePts', shown, (v) => { this.trickPts.textContent = v > 0 ? `+${fmt(v)}` : ''; });
      this._liveOn = true;
    } else {
      if (this._liveOn) {
        this._liveOn = false;
        this._last.liveName = undefined;
        this._last.livePts = undefined;
        this.trickEl.classList.remove('is-live');
        if (now > this._trickUntil) this.trickEl.classList.remove('is-on');
      } else if (now > this._trickUntil && this.trickEl.classList.contains('is-on')) {
        this.trickEl.classList.remove('is-on');
      }
    }
    // Zeile über dem Namen: Boni des gelandeten Tricks (Late · Big air · Sweet spot …)
    const chain = live ? '' : (this._extras || '');
    this._set('chain', chain, (v) => { this.chainEl.textContent = v; });
  }

  _delta(text, minus) {
    this.deltaEl.textContent = text;
    this.deltaEl.classList.toggle('is-plus', !minus);
    this.deltaEl.classList.toggle('is-minus', minus);
    this._restart(this.deltaEl, 'is-show');
  }

  /** CSS-Animation neu starten */
  _restart(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }
}
