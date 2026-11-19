-- Outfit-Presets im Konto (nur Neues dazu, ändert nichts Bestehendes).
-- Gleich wie in schema.sql – reicht, wenn schema.sql schon ausgeführt ist.
alter table public.user_settings add column if not exists presets jsonb;
