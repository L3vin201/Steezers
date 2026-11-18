-- Nur der neue Teil für die Admin-Statistik (Parks & Runs). Gleich wie am
-- Ende von schema.sql – reicht, wenn schema.sql schon ausgeführt ist.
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
