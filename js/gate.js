// Sperre (Wunsch des Besitzers, Nov 2026): Im Live-Spiel (steezers.app, Vercel
// «production») kommt nur rein, wer in der Tabelle «admins» steht – alle anderen
// sehen die Entwicklungsseite. Auf dem Test-Link (Vercel-Vorschau) und lokal ist offen.
// Gleiche Datei auf dev und main: entschieden wird nach Umgebung, nicht pro Zweig.
// Server (api/entry.mjs): VERCEL_ENV · Browser (js/main.js): Adresse der Seite
const env = typeof process !== 'undefined' && process.env ? process.env.VERCEL_ENV : null;
const host = typeof location !== 'undefined' ? location.hostname : '';
export const GATE = env != null ? env === 'production' : host === 'steezers.app' || host === 'www.steezers.app';
// Nur Admins (Besitzer) – nicht jedes angemeldete Konto
export const OWNER_ONLY = true;
