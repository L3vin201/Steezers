// ==========================================================================
// config.js – Verbindung zum Supabase-Projekt (Accounts)
//
// URL und "anon public" Key findest du in Supabase unter
// Project Settings → API. Der anon Key darf im Browser stehen: Zugriff
// regeln die Row Level Security Policies (supabase/schema.sql).
// Leer = Accounts aus, das Spiel läuft trotzdem.
// ==========================================================================

export const SUPABASE_URL = 'https://coolemotmuogewfshcei.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvb2xlbW90bXVvZ2V3ZnNoY2VpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNzMwODQsImV4cCI6MjEwODk0OTA4NH0.O1e1FVQ8tBXmJSKeMUHpEn5xpXOVFJxW0hY1atN16go';

// --------------------------------------------------------------------------
// Spotify (eigene Musik im Spiel)
// Client ID aus https://developer.spotify.com/dashboard → deine App.
// Dort unter "Redirect URIs" die genaue Adresse des Spiels eintragen
// (z. B. https://steezers.vercel.app/ – mit Schrägstrich am Ende, so wie sie
// im Browser steht). Leer = Musik-Bereich zeigt "kommt bald".
// --------------------------------------------------------------------------
export const SPOTIFY_CLIENT_ID = '';
