-- Early Access. Installiert die Liste und die Hooks, aktiviert die Sperre aber
-- erst, wenn early_access_settings.restrict_until gesetzt ist.
begin;

create table if not exists public.early_access_emails (
  email text primary key check (email = lower(btrim(email)) and position('@' in email) > 1)
);

create table if not exists public.early_access_settings (
  singleton boolean primary key default true check (singleton),
  restrict_until timestamptz
);
insert into public.early_access_settings (singleton) values (true) on conflict do nothing;

alter table public.early_access_emails enable row level security;
alter table public.early_access_settings enable row level security;
revoke all on public.early_access_emails, public.early_access_settings from public, anon, authenticated;

create or replace function public.has_early_access()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join public.early_access_emails a on a.email = lower(btrim(u.email))
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;

create or replace function public.early_access_before_user_created(event jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.early_access_settings where restrict_until > now())
    and not exists (
      select 1 from public.early_access_emails
      where email = lower(btrim(event #>> '{user,email}'))
    )
  then
    return '{"error":{"http_code":403,"message":"Early access is invite-only. Use your invited email address."}}'::jsonb;
  end if;
  return '{}'::jsonb;
end;
$$;

create or replace function public.early_access_access_token(event jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.early_access_settings where restrict_until > now())
    and not exists (
      select 1
      from auth.users u
      join public.early_access_emails a on a.email = lower(btrim(u.email))
      where u.id = (event ->> 'user_id')::uuid and u.email_confirmed_at is not null
    )
  then
    return '{"error":{"http_code":403,"message":"Early access requires a confirmed, invited email address."}}'::jsonb;
  end if;
  return jsonb_build_object('claims', event -> 'claims');
end;
$$;

revoke execute on function public.has_early_access() from public, anon, authenticated;
grant execute on function public.has_early_access() to authenticated;
revoke execute on function public.early_access_before_user_created(jsonb),
  public.early_access_access_token(jsonb) from public, anon, authenticated;
grant execute on function public.early_access_before_user_created(jsonb),
  public.early_access_access_token(jsonb) to supabase_auth_admin;

commit;
