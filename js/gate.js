// Early Access (Wunsch des Besitzers, Dez 2026): Im Live-Spiel (steezers.app, Vercel
// «production») kommt jedes angemeldete Konto mit bestätigter E-Mail rein – ohne
// Konto sieht man die Early-Access-Seite (Anmelden / Konto erstellen). Auf dem Test-Link (Vercel-Vorschau) und lokal ist offen.
// Gleiche Datei auf dev und main: entschieden wird nach Umgebung, nicht pro Zweig.
// Server (api/entry.mjs): VERCEL_ENV · Browser (js/main.js): Adresse der Seite
const env = typeof process !== 'undefined' && process.env ? process.env.VERCEL_ENV : null;
const host = typeof location !== 'undefined' ? location.hostname : '';
export const GATE = env != null ? env === 'production' : host === 'steezers.app' || host === 'www.steezers.app';
// false = alle Konten (Early Access) · true = nur Admins (Tabelle «admins»)
export const OWNER_ONLY = false;
