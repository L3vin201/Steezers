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

-- ==========================================================================
-- Freunde und Statistiken
-- ==========================================================================

-- Freundschaften: Anfrage (pending) → angenommen (accepted)
create table if not exists public.friendships (
  requester uuid not null references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

alter table public.friendships enable row level security;

-- Nur die beiden Beteiligten sehen eine Freundschaft
drop policy if exists "friendships visible to both" on public.friendships;
create policy "friendships visible to both" on public.friendships
  for select using (auth.uid() in (requester, addressee));

-- Anfragen nur im eigenen Namen, immer als "pending"
drop policy if exists "send request" on public.friendships;
create policy "send request" on public.friendships
  for insert with check (auth.uid() = requester and status = 'pending');

-- Annehmen kann nur, wer gefragt wurde
drop policy if exists "accept request" on public.friendships;
create policy "accept request" on public.friendships
  for update using (auth.uid() = addressee) with check (auth.uid() = addressee and status = 'accepted');

-- Entfernen / ablehnen / zurückziehen: beide dürfen
drop policy if exists "remove friendship" on public.friendships;
create policy "remove friendship" on public.friendships
  for delete using (auth.uid() in (requester, addressee));

-- Sind zwei Accounts befreundet?
create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- Statistiken: nur für dich selbst und deine Freunde lesbar
create table if not exists public.profile_stats (
  id uuid primary key references public.profiles on delete cascade,
  stats jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profile_stats enable row level security;

drop policy if exists "stats for me and friends" on public.profile_stats;
create policy "stats for me and friends" on public.profile_stats
  for select using (auth.uid() = id or public.are_friends(auth.uid(), id));

drop policy if exists "own stats insert" on public.profile_stats;
create policy "own stats insert" on public.profile_stats
  for insert with check (auth.uid() = id);

drop policy if exists "own stats update" on public.profile_stats;
create policy "own stats update" on public.profile_stats
  for update using (auth.uid() = id) with check (auth.uid() = id);

drop trigger if exists profile_stats_touch on public.profile_stats;
create trigger profile_stats_touch before update on public.profile_stats
  for each row execute function public.touch_updated_at();

-- ==========================================================================
-- Community-Parks (Park Builder): jeder darf lesen, nur der Ersteller ändern
-- ==========================================================================
create table if not exists public.community_parks (
  id text primary key,
  owner uuid not null references public.profiles on delete cascade,
  author text not null default '',
  name text not null check (char_length(name) between 1 and 28),
  mood text not null default 'golden',
  shape text not null default 'classic',
  features int not null default 0,
  spec jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_parks enable row level security;

drop policy if exists "parks readable by everyone" on public.community_parks;
create policy "parks readable by everyone" on public.community_parks
  for select using (true);

drop policy if exists "own parks insert" on public.community_parks;
create policy "own parks insert" on public.community_parks
  for insert with check (auth.uid() = owner);

drop policy if exists "own parks update" on public.community_parks;
create policy "own parks update" on public.community_parks
  for update using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists "own parks delete" on public.community_parks;
create policy "own parks delete" on public.community_parks
  for delete using (auth.uid() = owner);

drop trigger if exists community_parks_touch on public.community_parks;
create trigger community_parks_touch before update on public.community_parks
  for each row execute function public.touch_updated_at();

create index if not exists community_parks_new on public.community_parks (created_at desc);
