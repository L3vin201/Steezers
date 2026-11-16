// ==========================================================================
// admin-gift.js – Admin-Panel auf der Profilseite (nur für Admins, siehe
// Tabelle admins): einem Fahrer Steez und eine Nachricht schicken. Der
// Fahrer bekommt ein Popup "From Steezers" (main.js, steezers:gifts).
// ==========================================================================

import { auth } from './auth.js';

export function initAdminGift() {
  const box = document.getElementById('adm-gift');
  if (!box) return;
  let built = false;
  const build = () => {
    if (built) return;
    built = true;
    box.innerHTML = `
      <span class="admg__title mono">Admin · send Steez</span>
      <form class="admg__form" autocomplete="off">
        <input class="field__input admg__in" name="user" type="text" maxlength="16" placeholder="Rider name" required>
        <input class="field__input admg__in admg__in--n" name="amount" type="number" min="1" max="100000" step="1" placeholder="Steez" required>
        <input class="field__input admg__in admg__in--msg" name="msg" type="text" maxlength="200" placeholder="Message (shown as “From Steezers”)">
        <button class="menu__item chip chip--ok admg__send" type="submit">Send</button>
      </form>
      <p class="admg__msg mono" role="status"></p>`;
    const form = box.querySelector('form');
    const out = box.querySelector('.admg__msg');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const user = String(f.get('user') || '').trim();
      const amount = Math.round(Number(f.get('amount')));
      if (!user || !(amount > 0)) { out.textContent = 'Rider name and amount needed.'; return; }
      out.textContent = 'Sending …';
      const r = await auth.sendSteez(user, amount, String(f.get('msg') || '').trim());
      out.textContent = r.ok ? `Sent ${amount} Steez to ${user}.` : r.error;
      if (r.ok) form.reset();
    });
  };
  const check = async () => {
    const ok = auth.signedIn && await auth.isAdmin();
    if (ok) build();
    box.hidden = !ok;
  };
  auth.subscribe(() => { check(); });
  check();
}
