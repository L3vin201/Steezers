// Auf main bleibt der Countdown bis zum Release sichtbar. Eingeladene
// Spieler kommen nach Anmeldung und Prüfung durch Supabase ins normale Menü.
export const GATE = false;

export function setupEarlyAccess(auth, ui) {
  if (!GATE) return () => true;

  const gate = document.getElementById('gate');
  const play = document.getElementById('gate-play');
  const dialog = document.getElementById('gate-account');
  const form = dialog.querySelector('form');
  const name = form.elements.username;
  const email = form.elements.email;
  const password = form.elements.password;
  const submit = dialog.querySelector('#gate-submit');
  const switchMode = dialog.querySelector('#gate-account-mode');
  const message = dialog.querySelector('#gate-account-status');
  let mode = 'signin';
  let accessUser = null;

  const showGate = (locked) => {
    gate.hidden = !locked;
    ui.inert = locked;
    document.body.classList.toggle('gate-on', locked);
    if (!locked && dialog.open) dialog.close();
  };

  const setMode = (value) => {
    mode = value;
    const signup = mode === 'signup';
    name.closest('label').hidden = !signup;
    name.disabled = !signup;
    name.required = signup;
    password.minLength = signup ? 6 : 1;
    password.autocomplete = signup ? 'new-password' : 'current-password';
    submit.textContent = signup ? 'Create account' : 'Sign in';
    switchMode.textContent = signup ? 'Already have an account? Sign in' : 'Create an account';
    message.textContent = '';
  };

  const enter = async () => {
    const res = await auth.checkEarlyAccess();
    if (!res.ok) return res.error;
    accessUser = res.userId;
    showGate(false);
    ui.querySelector('[data-action="drive"]')?.focus({ preventScroll: true });
    return '';
  };

  showGate(true);
  play.addEventListener('click', async () => {
    play.disabled = true;
    let error = '';
    try {
      await auth.ready;
      if (auth.user) error = await enter();
    } catch {
      error = 'Could not connect. Please try again.';
    } finally {
      play.disabled = false;
    }
    if (!accessUser) {
      setMode('signin');
      message.textContent = error;
      dialog.showModal();
    }
  });

  switchMode.addEventListener('click', () => setMode(mode === 'signin' ? 'signup' : 'signin'));
  dialog.querySelector('#gate-account-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { password.value = ''; });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = switchMode.disabled = true;
    message.textContent = mode === 'signup' ? 'Creating your account…' : 'Signing in…';
    try {
      const credentials = { email: email.value.trim(), password: password.value };
      const res = mode === 'signup'
        ? await auth.signUp({ ...credentials, username: name.value.trim() })
        : await auth.signIn(credentials);
      password.value = '';
      if (!res.ok) message.textContent = res.error;
      else if (res.confirm) {
        setMode('signin');
        message.textContent = 'Confirm your email, then sign in.';
      } else if (dialog.open) {
        message.textContent = await enter();
      }
    } catch {
      message.textContent = 'Could not connect. Please try again.';
    } finally {
      submit.disabled = switchMode.disabled = false;
    }
  });

  auth.subscribe(() => {
    if (accessUser && auth.user?.id !== accessUser) {
      accessUser = null;
      showGate(true);
    }
  });

  // Das Spiel hinter dem Countdown nimmt keine Tastatureingaben an.
  window.addEventListener('keydown', (e) => {
    if (!gate.hidden && !dialog.open && !gate.contains(e.target)) e.stopImmediatePropagation();
  }, true);

  return () => Boolean(accessUser);
}
