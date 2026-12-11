// Sperre (Wunsch des Besitzers, Nov 2026): Im Live-Spiel (steezers.app, Vercel
// «production») kommt nur rein, wer in der Tabelle «admins» steht – alle anderen
// sehen die Entwicklungsseite. Auf dem Test-Link (Vercel-Vorschau) und lokal ist offen.
// Gleiche Datei auf dev und main: entschieden wird nach Umgebung, nicht pro Zweig.
// Server (api/entry.mjs): VERCEL_ENV · Browser (js/main.js): Adresse der Seite
const env = typeof process !== 'undefined' && process.env ? process.env.VERCEL_ENV : null;
const host = typeof location !== 'undefined' ? location.hostname : '';
export const GATE = env != null ? env === 'production' : host === 'steezers.app' || host === 'www.steezers.app';
// Early Access (Wunsch des Besitzers, 11. Dez 2026): jedes Konto mit bestätigter E-Mail
// false = alle Konten · true = nur Admins (Tabelle «admins»)
export const OWNER_ONLY = false;
