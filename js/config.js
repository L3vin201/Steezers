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

// HTTPS-URL des Multiplayer-Workers. Leer lässt bestehende Crews auf Supabase.
export const MULTIPLAYER_URL = 'https://steezers-multiplayer.levinweiss11.workers.dev';
