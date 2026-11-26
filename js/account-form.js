export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// Fehlermeldungen von Supabase in kurze, verständliche Sätze übersetzen
export function friendly(err) {
  const m = (err && (err.message || String(err))) || 'Something went wrong';
  if (/invalid login credentials/i.test(m)) return 'Email or password is wrong.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first. Check your inbox.';
  if (/already registered|already exists/i.test(m)) return 'There is already an account with this email.';
  if (/password should be at least/i.test(m)) return 'Password needs at least 6 characters.';
  if (/database error saving new user|duplicate key/i.test(m)) return 'That rider name is taken.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/failed to fetch|network/i.test(m)) return 'No connection to the server.';
  return m;
}

export async function nameAvailable(client, name) {
  if (!client) return null;
  const { data, error } = await client.from('profiles').select('id').ilike('username', name).limit(1);
  return error ? null : data.length === 0;
}

export async function signUpAccount(client, { username, email, password }) {
  if (!client) return { ok: false, error: 'Accounts are not connected yet.' };
  if (!USERNAME_RE.test(username)) return { ok: false, error: 'Rider name: 3–16 letters, numbers or _.' };
  if (await nameAvailable(client, username) === false) return { ok: false, error: 'That rider name is taken.' };
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { username }, emailRedirectTo: window.location.origin + window.location.pathname },
  });
  if (error) return { ok: false, error: friendly(error) };
  return { ok: true, confirm: !data.session, session: data.session };
}

export async function signInAccount(client, { email, password }) {
  if (!client) return { ok: false, error: 'Accounts are not connected yet.' };
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  return error ? { ok: false, error: friendly(error) } : { ok: true, session: data?.session };
}
