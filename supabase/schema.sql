-- ==========================================================================
-- Steezers – Datenbank für Accounts
-- In Supabase: SQL Editor → New query → alles einfügen → Run.
-- Kann mehrfach ausgeführt werden.
-- ==========================================================================

-- Profil je Account: Name, Outfit, Bestwerte; XP/Level für später
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null
    check (char_length(username) between 3 and 16 and username ~ '^[A-Za-z0-9_]+$'),
  rider_no bigint generated always as identity,
  outfit jsonb not null default '{}'::jsonb,
  bests jsonb not null default '{}'::jsonb,
  xp integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Namen sind eindeutig, egal ob gross oder klein geschrieben
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

alter table public.profiles enable row level security;

-- Profile sind öffentlich lesbar (für Namen-Check und später Freunde/Ranglisten)
drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles
  for select using (true);

-- Nur das eigene Profil darf geändert werden
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- updated_at automatisch setzen
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Beim Registrieren automatisch ein Profil anlegen (Name aus den Signup-Daten)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', 'rider_' || substr(new.id::text, 1, 6)));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
