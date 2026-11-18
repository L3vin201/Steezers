-- ==========================================================================
-- Prüfung nach schema.sql (nur lesen, ändert nichts): SQL Editor → Run.
-- Jede Zeile = ein Teil der Datenbank. Alles muss "ok" sein.
-- ==========================================================================
with want(kind, name) as (values
  ('table', 'profiles'), ('table', 'friendships'), ('table', 'profile_stats'), ('table', 'community_parks'),
  ('table', 'party_sessions'), ('table', 'party_invites'), ('table', 'crew_messages'), ('table', 'crew_battle_results'),
  ('table', 'my_parks'), ('table', 'exclusive_items'), ('table', 'item_codes'), ('table', 'unlocks'),
  ('table', 'user_settings'), ('table', 'daily_stats'), ('table', 'admins'), ('table', 'shop_items'), ('table', 'shop_sets'),
  ('table', 'steez_wallets'), ('table', 'steez_ledger'), ('table', 'weekly_bests'), ('table', 'weekly_reward_parks'), ('table', 'gifts'),
  ('function', 'are_friends'), ('function', 'park_leaderboard'), ('function', 'redeem_code'), ('function', 'delete_my_account'),
  ('function', 'track'), ('function', 'stats_overview'), ('function', 'award_run_xp'), ('function', 'my_steez'),
  ('function', 'claim_run_steez'), ('function', 'buy_item'), ('function', 'buy_set'), ('function', 'submit_weekly'),
  ('function', 'weekly_leaderboard'), ('function', 'claim_weekly_rewards'), ('function', 'admin_send_steez'), ('function', 'claim_gifts'),
  ('function', 'crew_member'), ('function', 'party_invited'), ('function', 'party_hosted_by'), ('function', 'week_key'),
  ('trigger', 'on_auth_user_created'), ('trigger', 'profiles_guard_bests'), ('trigger', 'profiles_guard_outfit'),
  ('trigger', 'profiles_guard_xp'), ('trigger', 'profiles_touch'),
  ('column', 'profiles.last_seen'), ('column', 'profiles.last_xp_at'), ('column', 'party_sessions.riders'),
  ('bucket', 'ghosts')
)
select w.kind, w.name,
  case when case w.kind
    when 'table' then exists (select 1 from pg_tables t where t.schemaname = 'public' and t.tablename = w.name and t.rowsecurity)
    when 'function' then exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = w.name)
    when 'trigger' then exists (select 1 from pg_trigger g where g.tgname = w.name and not g.tgisinternal)
    when 'column' then exists (select 1 from information_schema.columns c where c.table_schema = 'public'
                               and c.table_name = split_part(w.name, '.', 1) and c.column_name = split_part(w.name, '.', 2))
    when 'bucket' then exists (select 1 from storage.buckets b where b.id = w.name)
  end then 'ok' else 'FEHLT' end as status
from want w
order by status, w.kind, w.name;
