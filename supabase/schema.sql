-- ==========================================================================
-- Steezers – Datenbank für Accounts
-- In Supabase: SQL Editor → New query → alles einfügen → Run.
-- Kann mehrfach ausgeführt werden.
-- ==========================================================================

-- Profil je Account: Name, Outfit, Bestwerte, XP (Level wird daraus berechnet)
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

-- Zuletzt online (für die Freundesliste; "gerade online" kommt live über Realtime Presence)
alter table public.profiles add column if not exists last_seen timestamptz;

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
  mood text not null default 'day',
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

-- ==========================================================================
-- Party: Sessions (der Host fährt mit Freunden im gleichen Park)
-- access: 'invite' = nur Eingeladene, 'friends' = alle Freunde des Hosts
-- Live-Daten (wer ist da, Positionen, Bestwerte) laufen über Realtime-
-- Kanäle "party:<id>"; hier liegt nur die Session selbst.
-- ==========================================================================
create table if not exists public.party_sessions (
  id uuid primary key,
  host uuid not null references public.profiles on delete cascade,
  host_name text not null default '',
  access text not null default 'friends' check (access in ('invite', 'friends')),
  park text not null default 'grauhorn',
  park_spec jsonb,
  status text not null default 'open' check (status in ('open', 'ended')),
  riders int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.party_sessions add column if not exists riders int not null default 1;

create table if not exists public.party_invites (
  session_id uuid not null references public.party_sessions on delete cascade,
  invitee uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, invitee)
);

alter table public.party_sessions enable row level security;
alter table public.party_invites enable row level security;

-- Hilfsfunktionen (security definer, sonst rufen sich die beiden Policies
-- gegenseitig auf → "infinite recursion detected in policy")
create or replace function public.party_invited(sid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.party_invites where session_id = sid and invitee = uid);
$$;
create or replace function public.party_hosted_by(sid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.party_sessions where id = sid and host = uid);
$$;

-- Sehen: Host, bei 'friends' alle Freunde des Hosts, sonst Eingeladene
drop policy if exists "see party" on public.party_sessions;
create policy "see party" on public.party_sessions for select using (
  auth.uid() = host
  or (access = 'friends' and public.are_friends(auth.uid(), host))
  or public.party_invited(id, auth.uid())
);
drop policy if exists "host creates party" on public.party_sessions;
create policy "host creates party" on public.party_sessions for insert with check (auth.uid() = host);
drop policy if exists "host updates party" on public.party_sessions;
create policy "host updates party" on public.party_sessions for update using (auth.uid() = host) with check (auth.uid() = host);
drop policy if exists "host deletes party" on public.party_sessions;
create policy "host deletes party" on public.party_sessions for delete using (auth.uid() = host);

drop trigger if exists party_sessions_touch on public.party_sessions;
create trigger party_sessions_touch before update on public.party_sessions
  for each row execute function public.touch_updated_at();

-- Einladungen: Host lädt Freunde ein; sehen dürfen Host und Eingeladener
drop policy if exists "see invites" on public.party_invites;
create policy "see invites" on public.party_invites for select using (
  auth.uid() = invitee
  or public.party_hosted_by(session_id, auth.uid())
);
drop policy if exists "host invites friends" on public.party_invites;
create policy "host invites friends" on public.party_invites for insert with check (
  public.party_hosted_by(session_id, auth.uid())
  and public.are_friends(auth.uid(), invitee)
);
-- Crew: jedes Mitglied (wer selbst eingeladen ist) darf eigene Freunde dazuholen
drop policy if exists "crew members invite friends" on public.party_invites;
create policy "crew members invite friends" on public.party_invites for insert with check (
  public.party_invited(session_id, auth.uid())
  and public.are_friends(auth.uid(), invitee)
);
drop policy if exists "remove invite" on public.party_invites;
create policy "remove invite" on public.party_invites for delete using (
  auth.uid() = invitee
  or public.party_hosted_by(session_id, auth.uid())
);

-- ==========================================================================
-- Crew: Chat + Feed und Score-Battle-Ergebnisse (nur neue Tabellen)
-- Lesen/schreiben dürfen nur Mitglieder der Crew (Host oder eingeladen).
-- Live kommt alles weiter über den Kanal "party:<id>"; hier liegt der Verlauf.
-- ==========================================================================
create or replace function public.crew_member(sid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.party_hosted_by(sid, uid) or public.party_invited(sid, uid);
$$;

create table if not exists public.crew_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.party_sessions on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null default '' check (char_length(name) <= 24),
  kind text not null default 'chat' check (kind in ('chat', 'feed')),
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists crew_messages_session on public.crew_messages (session_id, created_at desc);
alter table public.crew_messages enable row level security;
drop policy if exists "crew reads messages" on public.crew_messages;
create policy "crew reads messages" on public.crew_messages for select using (public.crew_member(session_id, auth.uid()));
drop policy if exists "crew writes messages" on public.crew_messages;
create policy "crew writes messages" on public.crew_messages for insert with check (
  auth.uid() = user_id and public.crew_member(session_id, auth.uid())
);

create table if not exists public.crew_battle_results (
  battle_id uuid not null,
  session_id uuid not null references public.party_sessions on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null default '' check (char_length(name) <= 24),
  mode text not null default 'score' check (char_length(mode) <= 16),
  park text not null default '' check (char_length(park) <= 80),
  dur_s int not null default 180 check (dur_s between 30 and 900),
  score int not null default 0 check (score between -100000 and 10000000),
  created_at timestamptz not null default now(),
  primary key (battle_id, user_id)
);
create index if not exists crew_battle_results_session on public.crew_battle_results (session_id, created_at desc);
alter table public.crew_battle_results enable row level security;
drop policy if exists "crew reads battles" on public.crew_battle_results;
create policy "crew reads battles" on public.crew_battle_results for select using (public.crew_member(session_id, auth.uid()));
drop policy if exists "crew writes own result" on public.crew_battle_results;
create policy "crew writes own result" on public.crew_battle_results for insert with check (
  auth.uid() = user_id and public.crew_member(session_id, auth.uid())
);

-- ==========================================================================
-- Ghosts: eigener bester Run pro Park als Datei im Storage (Bucket "ghosts",
-- Pfad <user-id>/<park>.bin, privat, max. 2 MB). Nur der Besitzer liest/schreibt.
-- ==========================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('ghosts', 'ghosts', false, 2097152)
on conflict (id) do nothing;

drop policy if exists "ghosts read own" on storage.objects;
create policy "ghosts read own" on storage.objects for select to authenticated
  using (bucket_id = 'ghosts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ghosts insert own" on storage.objects;
create policy "ghosts insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'ghosts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ghosts update own" on storage.objects;
create policy "ghosts update own" on storage.objects for update to authenticated
  using (bucket_id = 'ghosts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'ghosts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ghosts delete own" on storage.objects;
create policy "ghosts delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'ghosts' and (storage.foldername(name))[1] = auth.uid()::text);

-- ==========================================================================
-- Park Builder: eigene Parks im Konto (automatisch gespeichert, max. 30).
-- Nur der Besitzer sieht und ändert sie. Teilen läuft weiter über community_parks.
-- ==========================================================================
create table if not exists public.my_parks (
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  id text not null check (char_length(id) <= 64),
  spec jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);
alter table public.my_parks enable row level security;
drop policy if exists "own parks read" on public.my_parks;
create policy "own parks read" on public.my_parks for select using (auth.uid() = owner);
drop policy if exists "own parks insert" on public.my_parks;
create policy "own parks insert" on public.my_parks for insert with check (auth.uid() = owner);
drop policy if exists "own parks update" on public.my_parks;
create policy "own parks update" on public.my_parks for update using (auth.uid() = owner) with check (auth.uid() = owner);
drop policy if exists "own parks delete" on public.my_parks;
create policy "own parks delete" on public.my_parks for delete using (auth.uid() = owner);

-- ==========================================================================
-- Rangliste pro Park: bester Run jedes Fahrers (aus profiles.bests)
-- Funktioniert für offizielle und Community-Parks (Park-ID als Schlüssel).
-- ==========================================================================
create or replace function public.park_leaderboard(park text, lim int default 50)
returns table (id uuid, username text, rider_no bigint, outfit jsonb, score int)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.rider_no, p.outfit, round((p.bests->>park)::numeric)::int as score
  from public.profiles p
  where p.bests ? park
    and (p.bests->>park) ~ '^[0-9]+(\.[0-9]+)?$'
    and (p.bests->>park)::numeric > 0
  order by score desc, p.username
  limit least(greatest(lim, 1), 100);
$$;
grant execute on function public.park_leaderboard(text, int) to anon, authenticated;

-- ==========================================================================
-- Schutz der Bestwerte (Ranglisten)
-- Jeder darf nur sein eigenes Profil ändern – aber nicht beliebige Zahlen
-- eintragen: neue Bestwerte müssen plausibel sein (0 < Wert ≤ 10'000'000, neues Punktesystem),
-- und ein Bestwert kann nur steigen, nie überschrieben oder gelöscht werden.
-- Unplausible Einträge werden still verworfen (der Rest des Updates bleibt).
-- ==========================================================================
create or replace function public.guard_bests()
returns trigger language plpgsql set search_path = public as $$
declare
  k text;
  v jsonb;
  n numeric;
  cleaned jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' and new.bests is not distinct from old.bests then
    return new;
  end if;
  -- bisherige Werte behalten, aber nur die plausiblen
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into cleaned
    from jsonb_each(coalesce(old.bests, '{}'::jsonb)) e
    where char_length(e.key) <= 64 and jsonb_typeof(e.value) = 'number'
      and (e.value #>> '{}')::numeric > 0 and (e.value #>> '{}')::numeric <= 10000000;
  end if;
  for k, v in select * from jsonb_each(coalesce(new.bests, '{}'::jsonb)) loop
    continue when char_length(k) > 64 or jsonb_typeof(v) <> 'number';
    n := (v #>> '{}')::numeric;
    continue when n <= 0 or n > 10000000;
    if (cleaned ->> k) is null or (cleaned ->> k)::numeric < n then
      cleaned := jsonb_set(cleaned, array[k], to_jsonb(round(n)::int), true);
    end if;
  end loop;
  -- höchstens 300 Parks pro Profil (gegen Datenmüll)
  if (select count(*) from jsonb_object_keys(cleaned)) > 300 then
    return old;
  end if;
  new.bests := cleaned;
  return new;
end;
$$;

drop trigger if exists profiles_guard_bests on public.profiles;
create trigger profiles_guard_bests before insert or update on public.profiles
  for each row execute function public.guard_bests();

-- Bereits eingetragene unplausible Werte aufräumen (einmalig, beim Ausführen):
-- leeres Update → der Trigger behält nur die plausiblen bisherigen Werte
update public.profiles p
set bests = '{}'::jsonb
where exists (
  select 1 from jsonb_each(p.bests) e
  where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric <= 0 or (e.value #>> '{}')::numeric > 10000000
);


-- ==========================================================================
-- Exklusive Teile und Codes
-- Manche Teile (z. B. das Miuch-Set) gibt es nur mit einem Code. Ein Code
-- schaltet eine Liste von Teilen frei ("Kategorie:id", wie im Outfit) und ist
-- nur so oft gültig wie max_uses. Codes sind für Spieler nicht lesbar, sie
-- werden nur über redeem_code() eingelöst. Beim Speichern des Outfits prüft
-- ein Trigger, ob man die exklusiven Teile wirklich besitzt.
-- ==========================================================================
create table if not exists public.exclusive_items (
  item text primary key            -- z. B. 'jacketPrint:miuch'
);
alter table public.exclusive_items enable row level security;
drop policy if exists "exclusive items readable" on public.exclusive_items;
create policy "exclusive items readable" on public.exclusive_items for select using (true);

create table if not exists public.item_codes (
  code text primary key,
  items text[] not null,
  max_uses int not null default 1,
  uses int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
alter table public.item_codes enable row level security;   -- keine Policy: nur über redeem_code()

create table if not exists public.unlocks (
  user_id uuid not null references auth.users on delete cascade,
  item text not null,
  code text,
  created_at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.unlocks enable row level security;
drop policy if exists "own unlocks" on public.unlocks;
create policy "own unlocks" on public.unlocks for select using (auth.uid() = user_id);

create or replace function public.redeem_code(p_code text)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  c public.item_codes;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select * into c from public.item_codes where code = upper(trim(p_code)) for update;
  if not found then
    raise exception 'invalid code';
  end if;
  -- schon eingelöst: einfach die Teile zurückgeben (zählt nicht nochmal)
  if exists (select 1 from public.unlocks u where u.user_id = auth.uid() and u.code = c.code) then
    return c.items;
  end if;
  if c.uses >= c.max_uses then
    raise exception 'code used';
  end if;
  insert into public.unlocks (user_id, item, code)
    select auth.uid(), i, c.code from unnest(c.items) as i
    on conflict (user_id, item) do nothing;
  update public.item_codes set uses = uses + 1 where code = c.code;
  return c.items;
end;
$$;
revoke all on function public.redeem_code(text) from public;
grant execute on function public.redeem_code(text) to authenticated;

-- Outfit speichern: exklusive Teile ohne Freischaltung werden entfernt
create or replace function public.guard_outfit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  k text;
  v text;
begin
  if new.outfit is null or jsonb_typeof(new.outfit) <> 'object' then
    return new;
  end if;
  for k, v in select key, value #>> '{}' from jsonb_each(new.outfit) loop
    if exists (select 1 from public.exclusive_items e where e.item = k || ':' || v)
       and not exists (select 1 from public.unlocks u where u.user_id = new.id and u.item = k || ':' || v) then
      new.outfit := new.outfit - k;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists profiles_guard_outfit on public.profiles;
create trigger profiles_guard_outfit before insert or update on public.profiles
  for each row execute function public.guard_outfit();

-- Miuch-Set (Kuh): Jacke, Hose, Kopf
insert into public.exclusive_items (item) values
  ('jacketPrint:miuch'), ('pantsPrint:miuch'), ('headwear:miuch')
on conflict do nothing;

-- Pro-Team-Helm
insert into public.exclusive_items (item) values ('headwear:pro') on conflict do nothing;

-- L3vin201-Set (Jacke + Baggy-Hose, ganz weiss mit roten Details)
insert into public.exclusive_items (item) values
  ('jacketPrint:l3vin'), ('pantsPrint:l3vin')
on conflict do nothing;

-- Tung-Tung-Sahur-Set (Limited: Holz-Jacke, Holz-Hose, Holzkopf)
insert into public.exclusive_items (item) values
  ('jacketPrint:sahur'), ('pantsPrint:sahur'), ('headwear:sahur'), ('skis:sahur')
on conflict do nothing;

-- Codes NICHT hier ins Repo schreiben (sonst kann sie jeder lesen), sondern
-- direkt im Supabase SQL Editor anlegen, z. B.:
--   insert into public.item_codes (code, items, max_uses, note) values
--     ('MIUCH-XXXX-XXXX', array['jacketPrint:miuch', 'pantsPrint:miuch', 'headwear:miuch'], 1, 'Miuch-Set');


-- ==========================================================================
-- Konto löschen (Datenschutz): löscht den eigenen Auth-Benutzer. Alles, was
-- mit "on delete cascade" daran hängt (Profil, Statistiken, Freundschaften,
-- Parks, Partys, Freischaltungen), wird mitgelöscht.
-- ==========================================================================
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;


-- ==========================================================================
-- Eigene Einstellungen pro Konto (z. B. Tastenbelegung). Nur für einen
-- selbst sichtbar – anders als profiles, die alle lesen dürfen.
-- Wird mit dem Konto gelöscht (Kette über profiles).
-- ==========================================================================
create table if not exists public.user_settings (
  id uuid primary key references public.profiles on delete cascade,
  keys jsonb,
  updated_at timestamptz not null default now()
);
-- Outfit-Presets (3 Plätze) im Konto statt nur im Browser – nur Neues dazu
alter table public.user_settings add column if not exists presets jsonb;
alter table public.user_settings enable row level security;
drop policy if exists "own settings" on public.user_settings;
create policy "own settings" on public.user_settings
  for all using (auth.uid() = id) with check (auth.uid() = id);

-- ==========================================================================
-- Nutzungszahlen (anonym): Zähler pro Tag, z. B. Besuche, Besucher, Runs.
-- Keine IP, keine Benutzer-ID – nur Zahlen. Jeder darf zählen (track),
-- lesen darf nur, wer in "admins" steht (Stats-Seite stats.html).
-- ==========================================================================
create table if not exists public.daily_stats (
  day date not null,
  metric text not null,
  value bigint not null default 0,
  primary key (day, metric)
);
alter table public.daily_stats enable row level security;   -- keine Policy: nur über die Funktionen

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "see own admin row" on public.admins;
create policy "see own admin row" on public.admins for select using (auth.uid() = user_id);

create or replace function public.track(p_metric text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_metric not in ('visit', 'visitor', 'new_visitor', 'mobile', 'run_start', 'run_finish', 'party_ride', 'replay', 'locker') then
    return;
  end if;
  insert into public.daily_stats (day, metric, value) values (current_date, p_metric, 1)
  on conflict (day, metric) do update set value = public.daily_stats.value + 1;
end;
$$;
revoke all on function public.track(text) from public;
grant execute on function public.track(text) to anon, authenticated;

create or replace function public.stats_overview(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  res jsonb;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception 'not allowed';
  end if;
  select jsonb_build_object(
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'metric', metric, 'value', value) order by day)
                       from public.daily_stats where day > current_date - greatest(1, least(p_days, 365))), '[]'::jsonb),
    'accounts', (select count(*) from public.profiles),
    'accounts_new', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'value', n) order by d) from (
                       select created_at::date d, count(*) n from public.profiles
                       where created_at > now() - make_interval(days => greatest(1, least(p_days, 365))) group by 1) x), '[]'::jsonb),
    'parks', (select count(*) from public.community_parks),
    'friendships', (select count(*) from public.friendships where status = 'accepted'),
    'parties_live', (select count(*) from public.party_sessions where status <> 'ended')
  ) into res;
  return res;
end;
$$;
revoke all on function public.stats_overview(int) from public;
grant execute on function public.stats_overview(int) to authenticated;

-- Dich selbst als Admin eintragen (einmal, im SQL Editor; E-Mail anpassen):
--   insert into public.admins (user_id) select id from auth.users where email = 'deine@mail.ch';

-- ==========================================================================
-- Level & XP
-- XP gibt es nur über award_run_xp() (Server rechnet, mit Obergrenzen). Das
-- Profil selbst darf xp nicht ändern – ein Trigger setzt sonst den alten Wert
-- zurück. Formel = js/xp.js (XP_RULES): 1 XP je 200 Punkte (max. 1000),
-- abgebrochen die Hälfte, +50 im Ziel, +75 für einen neuen Bestwert.
-- ==========================================================================
alter table public.profiles add column if not exists last_xp_at timestamptz;

create or replace function public.guard_xp()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('steezers.xp_ok', true), '') <> 'on' then
    new.xp := old.xp;
    new.last_xp_at := old.last_xp_at;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_xp on public.profiles;
create trigger profiles_guard_xp before update on public.profiles
  for each row execute function public.guard_xp();

create or replace function public.award_run_xp(p_score integer, p_finished boolean, p_new_best boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cur integer;
  last timestamptz;
  pts integer;
  fin integer;
  best integer;
  gained integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select xp, last_xp_at into cur, last from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'no profile';
  end if;
  -- ein Run dauert länger: so schnell hintereinander gibt es nichts
  if last is not null and last > now() - interval '20 seconds' then
    return jsonb_build_object('gained', 0, 'xp', cur, 'reason', 'too_soon');
  end if;
  pts := least(1000, greatest(0, coalesce(p_score, 0)) / 200);
  if not coalesce(p_finished, false) then
    pts := pts / 2;
  end if;
  fin := case when coalesce(p_finished, false) then 50 else 0 end;
  best := case when coalesce(p_finished, false) and coalesce(p_new_best, false) then 75 else 0 end;
  gained := pts + fin + best;
  if gained <= 0 then
    return jsonb_build_object('gained', 0, 'xp', cur);
  end if;
  perform set_config('steezers.xp_ok', 'on', true);
  update public.profiles set xp = xp + gained, last_xp_at = now() where id = auth.uid();
  perform set_config('steezers.xp_ok', 'off', true);
  return jsonb_build_object('gained', gained, 'xp', cur + gained, 'points', pts, 'finish', fin, 'best', best);
end;
$$;
revoke all on function public.award_run_xp(integer, boolean, boolean) from public;
grant execute on function public.award_run_xp(integer, boolean, boolean) to authenticated;

-- ==========================================================================
-- Shop & Steez (eigene Spiel-Währung, nur verdient – kein echtes Geld)
-- Alles wird auf dem Server gerechnet und geprüft:
--  - Kontostand und Buchungen liest nur der Spieler selbst, ändern geht nur
--    über die Funktionen unten (keine Insert/Update-Policies).
--  - Preise stehen in shop_items/shop_sets, nicht im Browser.
--  - Gekaufte Teile landen in unlocks (wie Code-Items) und sind exklusiv
--    (exclusive_items): guard_outfit lässt sie nur Besitzern.
-- Formel = js/steez.js (STEEZ_RULES): Punkte / 1000 (max. 120), abgebrochen
-- die Hälfte, +20 im Ziel, +50 erster Run des Tages (UTC), höchstens 800 pro
-- Tag aus Runs; +100 je neues Level; Startguthaben 500.
-- Nur Neues: alter Code merkt nichts davon.
-- ==========================================================================
create table if not exists public.shop_items (
  item text primary key,             -- z. B. 'jacketPrint:parkrat'
  price integer not null check (price > 0),
  rarity text not null default 'common',
  set_id text,                       -- gehört zu einem Set (Bundle)
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.shop_items enable row level security;
drop policy if exists "shop items readable" on public.shop_items;
create policy "shop items readable" on public.shop_items for select using (true);

create table if not exists public.shop_sets (
  id text primary key,               -- z. B. 'parkrat'
  name text not null,
  price integer not null check (price > 0),   -- Bundle-Preis (günstiger als einzeln)
  active boolean not null default true
);
alter table public.shop_sets enable row level security;
drop policy if exists "shop sets readable" on public.shop_sets;
create policy "shop sets readable" on public.shop_sets for select using (true);

create table if not exists public.steez_wallets (
  user_id uuid primary key references auth.users on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  last_level integer not null default 1,     -- bis hierhin gab es den Level-Bonus schon
  last_run_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.steez_wallets enable row level security;
drop policy if exists "own wallet" on public.steez_wallets;
create policy "own wallet" on public.steez_wallets for select using (auth.uid() = user_id);

create table if not exists public.steez_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  amount integer not null,           -- + verdient, − ausgegeben
  reason text not null,              -- 'start' | 'run' | 'daily' | 'level' | 'buy:<item>' | 'set:<id>'
  created_at timestamptz not null default now()
);
create index if not exists steez_ledger_user_time on public.steez_ledger (user_id, created_at);
alter table public.steez_ledger enable row level security;
drop policy if exists "own ledger" on public.steez_ledger;
create policy "own ledger" on public.steez_ledger for select using (auth.uid() = user_id);

-- Level aus XP (gleiche Formel wie js/xp.js)
create or replace function public.level_of_xp(p_xp integer)
returns integer language plpgsql immutable as $$
declare
  lvl integer := 1;
  need integer;
  acc bigint := 0;
begin
  while lvl < 50 loop
    need := round((600 + 60 * power(lvl - 1, 1.5)) / 50.0) * 50;
    exit when coalesce(p_xp, 0) < acc + need;
    acc := acc + need;
    lvl := lvl + 1;
  end loop;
  return lvl;
end;
$$;

-- Konto holen (beim ersten Mal anlegen: 500 Steez Startguthaben, Level-Bonus
-- erst ab dem jetzigen Level)
create or replace function public._steez_wallet(p_uid uuid)
returns public.steez_wallets language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
begin
  select * into w from public.steez_wallets where user_id = p_uid for update;
  if not found then
    insert into public.steez_wallets (user_id, balance, last_level)
      values (p_uid, 500, public.level_of_xp((select xp from public.profiles where id = p_uid)))
      on conflict (user_id) do nothing;
    insert into public.steez_ledger (user_id, amount, reason) values (p_uid, 500, 'start');
    select * into w from public.steez_wallets where user_id = p_uid for update;
  end if;
  return w;
end;
$$;
revoke all on function public._steez_wallet(uuid) from public;
-- Supabase gibt neuen Funktionen automatisch Rechte für anon/authenticated:
-- die Hilfsfunktion darf nur von den Shop-Funktionen benutzt werden
revoke execute on function public._steez_wallet(uuid) from anon, authenticated;

-- Kontostand und was man besitzt (für die Shop-Seite)
create or replace function public.my_steez()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  w := public._steez_wallet(auth.uid());
  return jsonb_build_object('balance', w.balance);
end;
$$;
revoke all on function public.my_steez() from public;
grant execute on function public.my_steez() to authenticated;

-- Steez nach einem Run (nach award_run_xp aufrufen, damit ein Level-up zählt)
create or replace function public.claim_run_steez(p_score integer, p_finished boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
  lvl integer;
  run integer;
  fin integer;
  daily integer := 0;
  lvlb integer;
  today integer;
  room integer;
  total integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  w := public._steez_wallet(auth.uid());
  -- ein Run dauert länger: so schnell hintereinander gibt es nichts
  if w.last_run_at is not null and w.last_run_at > now() - interval '20 seconds' then
    return jsonb_build_object('gained', 0, 'balance', w.balance, 'reason', 'too_soon');
  end if;
  run := least(120, greatest(0, coalesce(p_score, 0)) / 1000);
  if not coalesce(p_finished, false) then
    run := run / 2;
  end if;
  fin := case when coalesce(p_finished, false) then 20 else 0 end;
  -- erster Run des Tages (UTC)
  if not exists (select 1 from public.steez_ledger l where l.user_id = auth.uid() and l.reason = 'daily'
                 and l.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') then
    daily := 50;
  end if;
  -- Tagesgrenze für Runs (inkl. Tagesbonus)
  select coalesce(sum(amount), 0) into today from public.steez_ledger l
    where l.user_id = auth.uid() and l.reason in ('run', 'daily')
      and l.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  room := greatest(0, 800 - today);
  daily := least(daily, room);
  run := least(run + fin, room - daily);
  -- Level-up: 100 je neues Level (nicht begrenzt)
  lvl := public.level_of_xp((select xp from public.profiles where id = auth.uid()));
  lvlb := 100 * greatest(0, lvl - w.last_level);
  total := run + daily + lvlb;
  update public.steez_wallets
    set balance = balance + total, last_level = greatest(last_level, lvl), last_run_at = now()
    where user_id = auth.uid();
  if run > 0 then insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), run, 'run'); end if;
  if daily > 0 then insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), daily, 'daily'); end if;
  if lvlb > 0 then insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), lvlb, 'level'); end if;
  return jsonb_build_object('gained', total, 'balance', w.balance + total, 'run', run, 'daily', daily, 'level', lvlb);
end;
$$;
revoke all on function public.claim_run_steez(integer, boolean) from public;
grant execute on function public.claim_run_steez(integer, boolean) to authenticated;

-- Ein Teil kaufen
create or replace function public.buy_item(p_item text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
  it public.shop_items;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select * into it from public.shop_items where item = p_item and active;
  if not found then
    raise exception 'not for sale';
  end if;
  if exists (select 1 from public.unlocks u where u.user_id = auth.uid() and u.item = p_item) then
    raise exception 'already owned';
  end if;
  w := public._steez_wallet(auth.uid());
  if w.balance < it.price then
    raise exception 'not enough steez';
  end if;
  update public.steez_wallets set balance = balance - it.price where user_id = auth.uid();
  insert into public.unlocks (user_id, item, code) values (auth.uid(), p_item, 'shop');
  insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), -it.price, 'buy:' || p_item);
  return jsonb_build_object('balance', w.balance - it.price, 'items', jsonb_build_array(p_item));
end;
$$;
revoke all on function public.buy_item(text) from public;
grant execute on function public.buy_item(text) to authenticated;

-- Ein ganzes Set kaufen (Bundle). Hat man schon Teile davon, wird der Preis
-- im Verhältnis kleiner (man zahlt nur die fehlenden Teile, mit Rabatt).
create or replace function public.buy_set(p_set text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
  s public.shop_sets;
  full_sum integer;
  miss_sum integer;
  cost integer;
  missing text[];
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select * into s from public.shop_sets where id = p_set and active;
  if not found then
    raise exception 'not for sale';
  end if;
  select coalesce(sum(price), 0) into full_sum from public.shop_items where set_id = p_set and active;
  select coalesce(array_agg(item), '{}'), coalesce(sum(price), 0) into missing, miss_sum
    from public.shop_items i where i.set_id = p_set and i.active
      and not exists (select 1 from public.unlocks u where u.user_id = auth.uid() and u.item = i.item);
  if cardinality(missing) = 0 then
    raise exception 'already owned';
  end if;
  cost := ceil(s.price * miss_sum::numeric / greatest(1, full_sum));
  w := public._steez_wallet(auth.uid());
  if w.balance < cost then
    raise exception 'not enough steez';
  end if;
  update public.steez_wallets set balance = balance - cost where user_id = auth.uid();
  insert into public.unlocks (user_id, item, code) select auth.uid(), m, 'shop' from unnest(missing) as m
    on conflict (user_id, item) do nothing;
  insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), -cost, 'set:' || p_set);
  return jsonb_build_object('balance', w.balance - cost, 'items', to_jsonb(missing));
end;
$$;
revoke all on function public.buy_set(text) from public;
grant execute on function public.buy_set(text) to authenticated;

-- Start-Sortiment (Preise: Common 300, Rare 600, Epic 1000; Sets −20 %)
insert into public.shop_sets (id, name, price) values
  ('parkrat', 'Park Rat', 1760),
  ('nightglow', 'Night Glow', 1600)
on conflict (id) do update set name = excluded.name, price = excluded.price;
insert into public.shop_items (item, price, rarity, set_id) values
  ('jacketPrint:parkrat', 1000, 'epic', 'parkrat'),
  ('pantsPrint:parkrat', 600, 'rare', 'parkrat'),
  ('headwear:parkrat', 600, 'rare', 'parkrat'),
  ('jacketPrint:nightglow', 1000, 'epic', 'nightglow'),
  ('pantsPrint:nightglow', 1000, 'epic', 'nightglow'),
  ('skis:flames', 600, 'rare', null),
  ('skis:logo', 600, 'rare', null),
  ('pantsPrint:kitty', 400, 'rare', null)
on conflict (item) do update set price = excluded.price, rarity = excluded.rarity, set_id = excluded.set_id;
-- Shop-Teile sind exklusiv: nur wer sie gekauft hat, darf sie tragen
insert into public.exclusive_items (item) select item from public.shop_items on conflict do nothing;

-- ==========================================================================
-- Wochen-Ranglisten (Weekly) – nur Neues dazu, nichts Bestehendes geändert.
-- Woche: Sonntag 20:00 Schweizer Zeit bis Sonntag 20:00 (Wunsch des Besitzers).
-- Bestwert pro Fahrer, Park und Woche; die Top 3 der offiziellen Parks
-- bekommen nach dem Reset Steez (#1 1000, #2 500, #3 250), abgeholt beim
-- nächsten Einloggen (claim_weekly_rewards, nie doppelt: steht im Ledger).
-- ==========================================================================

-- Beginn der Woche (Schweizer Ortszeit) als Schlüssel 'YYYY-MM-DD' (Datum des Sonntags)
create or replace function public.week_key(p_ts timestamptz default now())
returns text language sql stable as $$
  select to_char(date_trunc('week', (p_ts at time zone 'Europe/Zurich') + interval '4 hours') - interval '4 hours', 'YYYY-MM-DD');
$$;

create table if not exists public.weekly_bests (
  user_id uuid not null references auth.users on delete cascade,
  park text not null check (char_length(park) between 1 and 64),
  week text not null,
  score integer not null check (score > 0 and score <= 10000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, park, week)
);
-- Neues Punktesystem (~10× höhere Punkte): Grenze 1 Mio → 10 Mio (gleich wie runs.score)
alter table public.weekly_bests drop constraint if exists weekly_bests_score_check;
alter table public.weekly_bests add constraint weekly_bests_score_check check (score > 0 and score <= 10000000);
create index if not exists weekly_bests_board on public.weekly_bests (park, week, score desc);
alter table public.weekly_bests enable row level security;
drop policy if exists "weekly readable" on public.weekly_bests;
create policy "weekly readable" on public.weekly_bests for select using (true);
-- schreiben nur über submit_weekly (keine insert/update-Policy)

-- Parks mit Wochen-Belohnung (nur offizielle; neue Maps hier eintragen)
create table if not exists public.weekly_reward_parks (
  park text primary key
);
alter table public.weekly_reward_parks enable row level security;
drop policy if exists "reward parks readable" on public.weekly_reward_parks;
create policy "reward parks readable" on public.weekly_reward_parks for select using (true);
insert into public.weekly_reward_parks (park) values ('timberline'), ('skyline'), ('glasshouse')
  on conflict (park) do nothing;

-- Run eintragen (nur wenn besser als der Wochenbestwert)
create or replace function public.submit_weekly(p_park text, p_score integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  wk text := public.week_key(now());
begin
  if auth.uid() is null then return; end if;
  if p_park is null or char_length(p_park) not between 1 and 64 then return; end if;
  if p_score is null or p_score <= 0 or p_score > 10000000 then return; end if;
  insert into public.weekly_bests (user_id, park, week, score) values (auth.uid(), p_park, wk, p_score)
    on conflict (user_id, park, week) do update
      set score = excluded.score, updated_at = now()
      where public.weekly_bests.score < excluded.score;
end;
$$;
revoke all on function public.submit_weekly(text, integer) from public;
grant execute on function public.submit_weekly(text, integer) to authenticated;

-- Rangliste der laufenden Woche (gleiche Spalten wie park_leaderboard)
create or replace function public.weekly_leaderboard(park text, lim int default 50)
returns table (id uuid, username text, rider_no bigint, outfit jsonb, score int)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.rider_no, p.outfit, w.score
  from public.weekly_bests w join public.profiles p on p.id = w.user_id
  where w.park = weekly_leaderboard.park and w.week = public.week_key(now())
  order by w.score desc, w.updated_at asc
  limit least(greatest(lim, 1), 100);
$$;
grant execute on function public.weekly_leaderboard(text, int) to anon, authenticated;

-- Belohnungen der vergangenen Wochen abholen (Top 3 je offiziellem Park).
-- Gleichstand: wer den Wert zuerst gefahren ist, steht vorne.
create or replace function public.claim_weekly_rewards()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w public.steez_wallets;
  r record;
  amt integer;
  tag text;
  total integer := 0;
  list jsonb := '[]'::jsonb;
  cur text := public.week_key(now());
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  w := public._steez_wallet(auth.uid());
  for r in
    select x.park, x.week, x.rnk from (
      select b.user_id, b.park, b.week,
             row_number() over (partition by b.park, b.week order by b.score desc, b.updated_at asc) as rnk
      from public.weekly_bests b
      where b.week < cur and b.week >= to_char(now() - interval '8 weeks', 'YYYY-MM-DD')
        and b.park in (select park from public.weekly_reward_parks)
        and exists (select 1 from public.weekly_bests m where m.user_id = auth.uid() and m.park = b.park and m.week = b.week)
    ) x
    where x.user_id = auth.uid() and x.rnk <= 3
  loop
    amt := case r.rnk when 1 then 1000 when 2 then 500 else 250 end;
    tag := 'weekly:' || r.week || ':' || r.park;
    if not exists (select 1 from public.steez_ledger l where l.user_id = auth.uid() and l.reason = tag) then
      insert into public.steez_ledger (user_id, amount, reason) values (auth.uid(), amt, tag);
      total := total + amt;
      list := list || jsonb_build_object('park', r.park, 'week', r.week, 'rank', r.rnk, 'amount', amt);
    end if;
  end loop;
  if total > 0 then
    update public.steez_wallets set balance = balance + total where user_id = auth.uid();
  end if;
  return jsonb_build_object('gained', total, 'balance', w.balance + total, 'rewards', list);
end;
$$;
revoke all on function public.claim_weekly_rewards() from public;
grant execute on function public.claim_weekly_rewards() to authenticated;

-- ==========================================================================
-- Geschenke vom Admin (Wunsch des Besitzers): Steez + Nachricht an einen
-- Fahrer schicken. Die Steez kommen sofort aufs Konto, der Fahrer sieht beim
-- nächsten Öffnen ein Popup „From Steezers“ mit der Nachricht.
-- Nur Neues dazu, nichts Bestehendes geändert.
-- ==========================================================================
create table if not exists public.gifts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  amount integer not null check (amount > 0 and amount <= 100000),
  message text not null default '' check (char_length(message) <= 200),
  seen boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists gifts_user_unseen on public.gifts (user_id) where not seen;
alter table public.gifts enable row level security;
drop policy if exists "own gifts" on public.gifts;
create policy "own gifts" on public.gifts for select using (auth.uid() = user_id);

-- Admin: Steez an einen Fahrer (per Fahrername) schicken
create or replace function public.admin_send_steez(p_username text, p_amount integer, p_message text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  target uuid;
  gid bigint;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception 'not allowed';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'amount 1–100000';
  end if;
  select id into target from public.profiles where lower(username) = lower(trim(p_username)) limit 1;
  if target is null then
    raise exception 'rider not found';
  end if;
  perform public._steez_wallet(target);
  insert into public.gifts (user_id, amount, message) values (target, p_amount, left(coalesce(p_message, ''), 200)) returning id into gid;
  update public.steez_wallets set balance = balance + p_amount where user_id = target;
  insert into public.steez_ledger (user_id, amount, reason) values (target, p_amount, 'gift:' || gid);
  return jsonb_build_object('ok', true, 'gift', gid);
end;
$$;
revoke all on function public.admin_send_steez(text, integer, text) from public;
grant execute on function public.admin_send_steez(text, integer, text) to authenticated;

-- Fahrer: neue Geschenke abholen (für das Popup), danach als gesehen markiert
create or replace function public.claim_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  res jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  with g as (
    update public.gifts set seen = true where user_id = auth.uid() and not seen
    returning amount, message, created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('amount', amount, 'message', message) order by created_at), '[]'::jsonb) into res from g;
  return res;
end;
$$;
revoke all on function public.claim_gifts() from public;
grant execute on function public.claim_gifts() to authenticated;

-- ==========================================================================
-- Admin-Statistik: Parks & Runs (Seite /l3vin201). Nur lesen, nur für Admins.
-- Nur Neues dazu, nichts Bestehendes geändert.
--  - parks: pro Park (offiziell + Community) wie viele Fahrer einen Bestwert
--    haben, bester Wert + Name, dazu die laufende Weekly-Woche
--  - weeks: Weekly-Teilnahme pro Woche und Park (letzte 8 Wochen)
--  - community_new: die 20 neuesten Community-Parks
-- ==========================================================================
create or replace function public.stats_parks()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb;
  wk text := public.week_key(now());
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception 'not allowed';
  end if;
  with b as (
    select e.key as park, p.username, (e.value #>> '{}')::numeric as score
    from public.profiles p, jsonb_each(coalesce(p.bests, '{}'::jsonb)) e
    where jsonb_typeof(e.value) = 'number' and (e.value #>> '{}')::numeric > 0
  ), agg as (
    select park, count(*) as riders, max(score) as top,
           (array_agg(username order by score desc))[1] as top_name
    from b group by park
  ), w as (
    select wb.park, count(*) as riders, max(wb.score) as top,
           (array_agg(p.username order by wb.score desc, wb.updated_at asc))[1] as top_name
    from public.weekly_bests wb join public.profiles p on p.id = wb.user_id
    where wb.week = wk group by wb.park
  ), hist as (
    select week, park, count(*) as riders from public.weekly_bests
    where week >= to_char(now() - interval '8 weeks', 'YYYY-MM-DD')
    group by week, park
  )
  select jsonb_build_object(
    'week', wk,
    'parks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'park', a.park, 'riders', a.riders, 'top', a.top, 'top_name', a.top_name,
        'week_riders', coalesce(w.riders, 0), 'week_top', w.top, 'week_top_name', w.top_name,
        'community', cp.id is not null, 'name', cp.name, 'author', cp.author, 'created_at', cp.created_at
      ) order by a.riders desc, a.park)
      from agg a left join w on w.park = a.park left join public.community_parks cp on cp.id = a.park), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', week, 'park', park, 'riders', riders) order by week, park) from hist), '[]'::jsonb),
    'community_new', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'author', c.author, 'features', c.features, 'created_at', c.created_at) order by c.created_at desc)
      from (select * from public.community_parks order by created_at desc limit 20) c), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;
revoke all on function public.stats_parks() from public;
grant execute on function public.stats_parks() to authenticated;
