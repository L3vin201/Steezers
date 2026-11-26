import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';
import { signInAccount, signUpAccount } from './account-form.js';
import { RELEASE_AT } from './news.js';

const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const play = document.getElementById('gate-play');
const dialog = document.getElementById('gate-account');
const form = dialog.querySelector('form');
const { username, email, password } = form.elements;
const submit = document.getElementById('gate-submit');
const switchMode = document.getElementById('gate-account-mode');
const message = document.getElementById('gate-account-status');
let signup = false;

function setMode(value) {
  signup = value;
  username.closest('label').hidden = !signup;
  username.disabled = !signup;
  username.required = signup;
  password.minLength = signup ? 6 : 1;
  password.autocomplete = signup ? 'new-password' : 'current-password';
  submit.textContent = signup ? 'Create account' : 'Sign in';
  switchMode.textContent = signup ? 'Already have an account? Sign in' : 'Create an account';
  message.textContent = '';
}

async function enter(session) {
  if (!session?.access_token) return 'Sign in with your invited email address.';
  const response = await fetch('/api/entry', {
    method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token },
  });
  if (response.status === 204) {
    location.replace('/');
    return '';
  }
  if (response.status === 403) return 'Early access requires a confirmed, invited email address.';
  if (response.status === 401) return 'Your session expired. Sign in again.';
  return 'Could not verify early access. Please try again.';
}

play.addEventListener('click', async () => {
  play.disabled = true;
  let error;
  try {
    const { data } = await client.auth.getSession();
    error = data.session ? await enter(data.session) : 'Sign in with your invited email address.';
  } catch {
    error = 'Could not connect. Please try again.';
  } finally {
    play.disabled = false;
  }
  if (!error) return;
  setMode(false);
  message.textContent = error;
  dialog.showModal();
});

switchMode.addEventListener('click', () => setMode(!signup));
document.getElementById('gate-account-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { password.value = ''; });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = switchMode.disabled = true;
  message.textContent = signup ? 'Creating your account…' : 'Signing in…';
  try {
    const credentials = { username: username.value.trim(), email: email.value.trim(), password: password.value };
    const result = signup ? await signUpAccount(client, credentials) : await signInAccount(client, credentials);
    if (!result.ok) {
      message.textContent = result.error;
    } else if (result.confirm) {
      setMode(false);
      message.textContent = 'Confirm your email, then sign in.';
    } else {
      const session = result.session || (await client.auth.getSession()).data.session;
      message.textContent = await enter(session);
    }
  } catch {
    message.textContent = 'Could not connect. Please try again.';
  } finally {
    password.value = '';
    submit.disabled = switchMode.disabled = false;
  }
});

const clock = document.getElementById('gate-clock');
const release = new Date(RELEASE_AT);
document.getElementById('gate-when').textContent =
  `${release.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${release.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} your time`;
function tick() {
  const seconds = Math.max(0, Math.floor((release - Date.now()) / 1000));
  const values = { d: Math.floor(seconds / 86400), h: Math.floor(seconds / 3600) % 24, m: Math.floor(seconds / 60) % 60, s: seconds % 60 };
  for (const digit of clock.querySelectorAll('[data-k]')) {
    const text = String(values[digit.dataset.k]).padStart(2, '0');
    if (digit.textContent === text) continue;
    digit.textContent = text;
    digit.classList.remove('is-tick');
    void digit.offsetWidth;
    digit.classList.add('is-tick');
  }
  clock.classList.toggle('is-out', seconds === 0);
}
tick();
setInterval(tick, 1000);
