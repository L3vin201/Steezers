-- ==========================================================================
-- Neues Punktesystem (Nov 2026): Punkte sind ~10× höher.
-- Wochen-Rangliste nimmt jetzt Runs bis 10 000 000 Punkte an (vorher 1 000 000).
-- Nur die Grenze wird gelockert – nichts gelöscht oder umbenannt, alter Code
-- funktioniert weiter. Einmal in Supabase (SQL Editor) ausführen.
-- ==========================================================================

alter table public.weekly_bests drop constraint if exists weekly_bests_score_check;
alter table public.weekly_bests add constraint weekly_bests_score_check check (score > 0 and score <= 10000000);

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

-- Bestwerte im Profil: ebenfalls bis 10 000 000 (sonst würden neue Bestwerte über 1 Mio verworfen)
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

