import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../js/config.js';
import { GATE, OWNER_ONLY } from '../js/gate.js';

const cookieName = '__Host-steezers-early-access';
const cookieOptions = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const validToken = (token) => typeof token === 'string' && token.length <= 3500 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token);

function cookieToken(header = '') {
  const cookie = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(cookieName + '='));
  return cookie?.slice(cookieName.length + 1);
}

async function access(token) {
  if (!validToken(token)) return 401;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return 503;
  try {
    const response = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (response.status === 401 || response.status === 403) return 401;
    if (!response.ok) return 503;
    const user = await response.json();
    if (!(user?.id && !user.is_anonymous && user.email_confirmed_at)) return 403;
    if (!OWNER_ONLY) return 200;
    // Sperre: nur Konten aus der Tabelle «admins» (Zeile sichtbar nur für den Besitzer selbst, RLS)
    const admin = await fetch(SUPABASE_URL + '/rest/v1/admins?select=user_id&user_id=eq.' + encodeURIComponent(user.id), {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (!admin.ok) return 503;
    const rows = await admin.json();
    return Array.isArray(rows) && rows.length > 0 ? 200 : 403;
  } catch {
    return 503;
  }
}

export default async function entry(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'DELETE') {
    if (req.headers['sec-fetch-site'] === 'cross-site') { res.statusCode = 403; return res.end(); }
    res.setHeader('Set-Cookie', cookieName + '=; Max-Age=0; ' + cookieOptions);
    res.statusCode = 204;
    return res.end();
  }
  if (req.method === 'POST') {
    const token = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1];
    const status = await access(token);
    if (status === 200) {
      res.setHeader('Set-Cookie', cookieName + '=' + token + '; Max-Age=3600; ' + cookieOptions);
    }
    res.statusCode = status === 200 ? 204 : status;
    return res.end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, POST, DELETE');
    res.statusCode = 405;
    return res.end();
  }
  const token = cookieToken(req.headers.cookie);
  const allowed = !GATE || await access(token) === 200;
  const filename = allowed ? 'index.html' : 'onboarding.html';
  const html = await readFile(join(process.cwd(), filename));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.end(req.method === 'HEAD' ? undefined : html);
}
