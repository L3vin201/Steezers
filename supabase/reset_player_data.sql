-- Run manually in the Supabase SQL Editor after a backup.
-- The final ROLLBACK makes the first run a preview. To apply, change only the
-- final line to COMMIT and run again.
begin;

do $$
begin
  if not exists (
    select 1 from public.admins a
    join auth.users u on u.id = a.user_id
    join public.profiles p on p.id = a.user_id
  ) then
    raise exception 'Reset stopped: no complete administrator account found';
  end if;
end;
$$;

-- Delete Storage files through the Storage dashboard before the real reset.
-- Directly deleting from storage.objects would leave the physical files behind.
select count(*) as ghost_files_to_delete_in_storage
from storage.objects where bucket_id = 'ghosts';

-- Delete ordinary accounts. Account and profile foreign keys clear associated
-- sign-ins, invitations, friendships, parks and other user-owned rows.
with removed as (
  delete from auth.users u
  where not exists (select 1 from public.admins a where a.user_id = u.id)
  returning u.id
)
select count(*) as removed_player_accounts from removed;

-- Clear game data belonging to remaining admin accounts, and aggregate counters.
-- Public schema, policies, RPCs, admin memberships and shop configuration stay.
delete from public.crew_battle_results;
delete from public.crew_messages;
delete from public.party_invites;
delete from public.party_sessions;
delete from public.friendships;
delete from public.community_parks;
delete from public.my_parks;
delete from public.profile_stats;
delete from public.weekly_bests;
delete from public.gifts;
delete from public.steez_ledger;
delete from public.steez_wallets;
delete from public.unlocks;
delete from public.user_settings;
delete from public.daily_stats;

-- Preserve admin identity and username. These guards normally protect scores and
-- XP from client updates. The score guard is restored in the same transaction.
alter table public.profiles disable trigger profiles_guard_bests;
select set_config('steezers.xp_ok', 'on', true);
update public.profiles
set bests = '{}'::jsonb, xp = 0, last_xp_at = null, outfit = '{}'::jsonb;
alter table public.profiles enable trigger profiles_guard_bests;

-- Remove known retired built-in IDs from the reward rotation.
delete from public.weekly_reward_parks
where park in ('timberline', 'skyline', 'glasshouse', 'skyridge', 'sunsethills', 'cityair');
insert into public.weekly_reward_parks (park) values ('skatepark') on conflict do nothing;

-- An old invitation list may still exist in projects that used email gating.
-- No current route reads it. Keep the legacy schema available for rollback.
do $$
begin
  if to_regclass('public.early_access_emails') is not null then
    execute 'delete from public.early_access_emails';
  end if;
end;
$$;

select (select count(*) from auth.users) as remaining_accounts,
       (select count(*) from public.admins) as remaining_admins,
       (select count(*) from public.profiles) as remaining_profiles;

rollback;
