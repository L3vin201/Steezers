// ==========================================================================
// crew-ui.js – Crew auf Home (statt eigener Party-Seite)
//
// CrewBar: kleine Karte auf Home. Ohne Crew: Hinweis + "Invite friends"
// (öffnet die Freundesliste, dort hat jeder Freund "+ Crew"). In einer Crew:
// alle Mitglieder mit Skin-Avatar und wo sie gerade fahren, dazu Invite und
// Leave. Gefahren wird ganz normal über "Drop in": wer den gleichen Park
// wählt, ist zusammen auf der Piste.
//
// InviteWatcher: fragt regelmässig nach Einladungen und zeigt ein Popup
// ("Join" tritt direkt der Crew bei; ist man schon in einer, wird gefragt).
// ==========================================================================

import { auth } from './auth.js';
import { party, PARTY_MAX } from './party.js';
import { lineById } from './lines.js';
import { OUTFIT_OPTIONS } from './outfit.js';
import { crewGame } from './crew-game.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const POLL = 20000; // ms – sparsam: Supabase-Gratisplan

function jacketColor(o) {
  const item = OUTFIT_OPTIONS.jacket.options.find((x) => x.id === (o && o.jacket));
  const c = item && item.color;
  return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : null;
}

/** Parkname, auch für Community-Parks, die (noch) nicht geladen sind */
function parkName(id) {
  if (!id) return '';
  try {
    const l = lineById(id);
    if (l && l.id === id) return l.name;
  } catch (err) { /* unbekannt */ }
  return 'Community park';
}

/** "Timberline" / "In menu" / "Reconnecting" */
function where(m) {
  if (m.away) return 'Reconnecting …';
  if (!m.park || m.state === 'lobby') return 'In menu';
  return `${m.state === 'paused' ? 'Paused · ' : ''}${parkName(m.park)}`;
}

export class CrewBar {
  constructor(menu) {
    this.menu = menu;
    this.el = document.getElementById('crewbar');
    this.watch = new InviteWatcher(menu);
    party.subscribe((what) => {
      this.render();
      // vom Host aus der Crew geworfen: kurz Bescheid geben
      if (what === 'kicked') this.menu.confirm('You left the crew', { sub: 'The host removed you from the crew. You can keep riding solo or join another crew.', ok: 'OK', no: 'Close' });
    });
    auth.subscribe(() => this.render());
    this.render();
  }

  render() {
    const el = this.el;
    if (!el) return;
    el.hidden = false;
    if (!auth.signedIn) {
      // nicht angemeldet: Karte trotzdem zeigen, mit Weg zum Anmelden
      this._key = '';
      el.classList.remove('is-live');
      el.innerHTML = `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono">Ride with friends</span>
        </div>
        <p class="crewbar__hint mono">Sign in to add friends, build a crew and ride the same park together.</p>
        <button class="menu__item chip chip--small chip--ok crewbar__btn" data-action="cr-signin">Sign in</button>`;
      return;
    }
    if (!party.active) {
      el.classList.remove('is-live');
      el.innerHTML = `
        <div class="crewbar__head">
          <span class="crewbar__title">Crew</span>
          <span class="crewbar__count mono">Ride with friends</span>
        </div>
        <p class="crewbar__hint mono">Invite friends, then everyone drops in. Same park = same slope.</p>
        <button class="menu__item chip chip--small chip--ok crewbar__btn" data-action="cr-invite">+ Invite friends</button>`;
      return;
    }
    const me = party.myId;
    const list = [...party.members].sort((a, b) => (b.id === me) - (a.id === me) || a.name.localeCompare(b.name));
    const key = JSON.stringify([party.isHost, crewGame.running, list.map((m) => [m.id, m.name, m.state, m.park, !!m.away, m.outfit, !!m.host])]);
    if (key === this._key && el.classList.contains('is-live')) return;
    this._key = key;
    el.classList.add('is-live');
    const here = party.myPark && party.state !== 'lobby' ? party.myPark : '';
    el.innerHTML = `
      <div class="crewbar__head">
        <span class="crewbar__title">Crew</span>
        <span class="crewbar__count mono">${list.length}/${PARTY_MAX}</span>
        <button class="menu__item crewbar__leave mono" data-action="cr-leave">Leave</button>
      </div>
      <ul class="crewbar__list">${list.map((m) => {
        const col = jacketColor(m.outfit);
        const together = here && m.park === here && m.id !== me;
        return `
        <li class="crewbar__m${m.away ? ' is-away' : ''}${m.park && m.state !== 'lobby' ? ' is-riding' : ''}">
          <span class="fr-avatar crewbar__av"${col ? ` style="--av:${col}"` : ''} data-outfit="${esc(JSON.stringify(m.outfit || {}))}">${esc((m.name || '?')[0])}</span>
          <span class="crewbar__txt"><b>${esc(m.name)}${m.host ? ' <em class="crewbar__host mono">Host</em>' : ''}${m.id === me ? ' <i class="mono">you</i>' : ''}</b><span class="mono">${esc(where(m))}${together ? ' · with you' : ''}</span></span>
          ${party.isHost && m.id !== me ? `<button class="menu__item crewbar__kick mono" data-action="cr-kick" data-id="${esc(m.id)}" data-name="${esc(m.name)}" title="Remove from crew" aria-label="Remove ${esc(m.name)} from the crew">Kick</button>` : ''}
        </li>`;
      }).join('')}</ul>
      <div class="crewbar__btns">
        ${party.isHost && list.length > 1 ? `<button class="menu__item chip chip--small chip--ok crewbar__btn crewbar__game" data-action="cr-game">${crewGame.running ? 'Stop battle' : 'Crew game'}</button>` : ''}
        ${list.length < PARTY_MAX ? '<button class="menu__item chip chip--small crewbar__btn" data-action="cr-invite">+ Invite</button>' : ''}
      </div>`;
  }

  async action(action, el) {
    if (action === 'cr-invite') {
      // Freundesliste öffnen – dort hat jeder Freund "+ Crew"
      const fv = this.menu.friendsView;
      if (fv && !fv.isOpen) fv.open();
      return true;
    }
    if (action === 'cr-game') {
      if (crewGame.running) {
        const ok = await this.menu.confirm('Stop the battle?', { ok: 'Stop', sub: 'The Score Battle ends for everyone.' });
        if (ok) crewGame._hostCancel();
      } else crewGame.openSetup();
      this._key = ''; this.render();
      return true;
    }
    if (action === 'cr-signin') {
      this.menu.openTab('account');
      return true;
    }
    if (action === 'cr-kick') {
      const name = (el && el.dataset.name) || 'this rider';
      const ok = await this.menu.confirm(`Kick ${name}?`, { ok: 'Kick', sub: `${name} leaves the crew. You can invite them again later.` });
      if (ok) { await party.kick(el.dataset.id); this._key = ''; this.render(); }
      return true;
    }
    if (action === 'cr-leave') {
      const ok = await this.menu.confirm('Leave the crew?', { ok: 'Leave', sub: 'The others keep riding. A friend can invite you again.' });
      if (ok) { await party.leave(); this._key = ''; this.render(); }
      return true;
    }
    return false;
  }
}

// --------------------------------------------------------------------------
// Einladungen bemerken (Popup unten), auch während man fährt
// --------------------------------------------------------------------------

class InviteWatcher {
  constructor(menu) {
    this.menu = menu;
    this.el = document.getElementById('invite');
    this.pending = [];         // offene Einladungen (Sessions)
    this.seen = new Set();     // schon als Popup gezeigt
    this.current = null;
    if (!this.el) return;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-inv]');
      if (!b) return;
      if (b.dataset.inv === 'join') this._join();
      else this._hide();
    });
    // Enter / Esc, solange das Popup im Menü offen ist
    window.addEventListener('keydown', (e) => {
      if (this.el.hidden || this.el.classList.contains('is-game') || this.menu.inGame) return;
      if (e.key === 'Escape' || e.key === 'Enter') {
        if (!document.getElementById('confirm').hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') this._join(); else this._hide();
      }
    }, true);
    setInterval(() => this.poll(), POLL);
    auth.subscribe(() => this.poll());
    // Einladung live gemeldet: sofort nachfragen
    auth.onPing((kind) => { if (kind === 'invite') this.poll(); });
    party.subscribe((what) => { if (what === 'joined' && this.current && party.session && this.current.id === party.session.id) this._hide(); });
    setTimeout(() => this.poll(), 1500);
  }

  async poll() {
    if (document.hidden) return; // Tab im Hintergrund: nicht fragen
    if (this._busy) { this._again = true; return; } // läuft schon: danach gleich nochmal
    if (!auth.signedIn) { this.pending = []; return; }
    this._busy = true;
    try { this.take(await party.listOpen()); } catch (err) { /* nächster Versuch */ } finally { this._busy = false; }
    if (this._again) { this._again = false; this.poll(); }
  }

  take(r) {
    if (!r || r.error) return;
    const mine = party.session ? party.session.id : null;
    const before = this.pending.map((s) => s.id).join();
    this.pending = r.sessions.filter((s) => r.invites.has(s.id) && s.id !== mine);
    if (this.pending.map((s) => s.id).join() !== before) this._changed();
    // aktuelles Popup: Crew gibt es nicht mehr → weg
    if (this.current && !this.pending.some((s) => s.id === this.current.id)) this._hide();
    if (this.current && !this.el.hidden) return;
    const next = this.pending.find((s) => !this.seen.has(s.id));
    if (next) this._show(next);
  }

  _show(s) {
    this.seen.add(s.id);
    this.current = s;
    const inGame = this.menu.inGame;
    const host = s.host_name || 'A friend';
    this.el.querySelector('.invite__eyebrow').textContent = 'Crew invite';
    this.el.querySelector('#invite-av').textContent = host[0];
    this.el.querySelector('#invite-text').textContent = `${host}'s crew wants you in`;
    this.el.querySelector('#invite-meta').textContent = inGame
      ? 'Join from the menu after your run'
      : `${Math.max(1, s.riders || 1)}/${PARTY_MAX} riders · then drop in anywhere`;
    this.el.querySelector('[data-inv=join]').textContent = 'Join';
    this.el.classList.toggle('is-game', inGame);
    this.el.hidden = false;
    clearTimeout(this._timer);
    // im Spiel nur kurz einblenden (später im Menü nochmal); im Menü bleibt es
    if (inGame) {
      this._timer = setTimeout(() => { this.seen.delete(s.id); this._hide(); }, 6000);
    }
  }

  _hide() {
    clearTimeout(this._timer);
    this.el.hidden = true;
    this.current = null;
    // nächste offene Einladung gleich zeigen
    if (!this.menu.inGame) setTimeout(() => { if (!this.current) this.take({ sessions: this.pending, invites: new Set(this.pending.map((s) => s.id)) }); }, 400);
  }

  async _join() {
    const s = this.current;
    if (!s || this.menu.inGame) return;
    this.el.hidden = true;
    clearTimeout(this._timer);
    const r = await this._enter(s);
    this.current = null;
    if (r.cancel) { this._hide(); return; }
    if (!r.ok) this.menu.confirm('Could not join', { sub: r.error || 'Please try again.', ok: 'OK' });
  }

  /** Einer Crew beitreten (fragt, wenn man schon in einer ist) */
  async _enter(s) {
    if (party.active) {
      const ok = await this.menu.confirm('Switch crew?', { ok: 'Switch', sub: `You leave your current crew and join ${s.host_name || 'your friend'}'s.` });
      if (!ok) return { ok: false, cancel: true };
      await party.leave();
    }
    const r = await party.join(s);
    if (r.ok) { this.pending = this.pending.filter((x) => x.id !== s.id); this._changed(); }
    return r;
  }

  /** aus der Freundesliste (Tab Invites) */
  async joinRow(id) {
    const s = this.pending.find((x) => x.id === id);
    if (!s) return { ok: false, error: 'This crew is gone.' };
    if (this.current && this.current.id === id) { this.el.hidden = true; this.current = null; }
    return this._enter(s);
  }

  /** Einladung ablehnen: Zeile in der Datenbank löschen */
  async decline(id) {
    this.pending = this.pending.filter((x) => x.id !== id);
    this.seen.add(id);
    if (this.current && this.current.id === id) this._hide();
    try { await auth.client.from('party_invites').delete().eq('session_id', id).eq('invitee', auth.user.id); } catch (err) { /* egal */ }
    this._changed();
  }

  /** Freundesliste neu zeichnen (Tab Invites, Zahl am Knopf) */
  _changed() {
    const fv = this.menu.friendsView;
    if (fv && fv._loaded !== undefined) fv._renderList();
  }
}
