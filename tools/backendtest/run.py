# ==========================================================================
# Backend-Test: supabase/schema.sql in einer lokalen Postgres-Datenbank (nie
# die echte!) und alle Spieler-Aktionen als Rolle "authenticated" wie supabase-js.
#
#   1. Postgres starten (Socket-Ordner = PGTEST_DIR, Port 54329), z. B.:
#        initdb -D $DIR/data -A trust -U postgres
#        pg_ctl -D $DIR/data -o "-k $DIR -p 54329 -c listen_addresses=" start
#   2. createdb t; psql -d t -f tools/backendtest/stub.sql   (Supabase nachgebaut)
#      psql -d t -f supabase/schema.sql   (zweimal: muss wiederholbar sein)
#   3. python3 tools/backendtest/run.py
# ==========================================================================
import subprocess, sys, os
D=os.environ.get('PGTEST_DIR', '/var/tmp/steezers-pgtest')
A='11111111-1111-1111-1111-111111111111'; B='22222222-2222-2222-2222-222222222222'; C='33333333-3333-3333-3333-333333333333'
ok=fail=0
def q(sql, user=None, admin=False):
    pre = '' if admin else ("set role authenticated; select set_config('request.jwt.claim.sub', '%s', false);\n" % (user or '') if user else "set role anon;\n")
    r = subprocess.run(['psql','-h',D,'-p','54329','-U','postgres','-d','t','-At','-q','-v','ON_ERROR_STOP=1'], input=pre+sql, capture_output=True, text=True)
    lines=[l for l in r.stdout.strip().split('\n') if l and l != (user or '')]
    return r.returncode==0, '\n'.join(lines), r.stderr.strip().split('\n')[-1] if r.stderr.strip() else ''
def t(name, sql, user=None, expect_ok=True, expect=None, admin=False):
    global ok, fail
    good, out, err = q(sql, user, admin)
    res = good == expect_ok and (expect is None or (expect(out) if callable(expect) else out.strip().split('\n')[-1] == str(expect)))
    if res: ok+=1; print('  OK   ', name)
    else: fail+=1; print('  FAIL ', name, '| out:', out[-200:], '| err:', err[-200:])
def sec(s): print('\n==', s)

sec('Konten anlegen (Trigger handle_new_user)')
t('3 Konten registrieren', f"""insert into auth.users (id, email, raw_user_meta_data) values
 ('{A}','a@x','{{"username":"alpha"}}'), ('{B}','b@x','{{"username":"bravo"}}'), ('{C}','c@x','{{}}');
 select count(*) from public.profiles;""", admin=True, expect=3)
t('Name ohne Angabe -> rider_xxxxxx', f"select username from public.profiles where id='{C}'", admin=True, expect='rider_333333')
t('Doppelter Name (anders geschrieben) wird abgelehnt', "insert into auth.users (id, raw_user_meta_data) values ('44444444-4444-4444-4444-444444444444','{\"username\":\"ALPHA\"}')", admin=True, expect_ok=False)

sec('Profil: Outfit, Bestwerte, XP-Schutz, last_seen')
t('Profil lesen (eigenes)', f"select username from public.profiles where id='{A}'", A, expect='alpha')
t('Outfit speichern', f"""update public.profiles set outfit='{{"jacket":"signal","skis":"base"}}' where id='{A}';
 select outfit->>'jacket' from public.profiles where id='{A}'""", A, expect='signal')
t('Fremdes Profil ändern geht nicht', f"""update public.profiles set outfit='{{"jacket":"x"}}' where id='{B}';
 select coalesce(outfit->>'jacket','-') from public.profiles where id='{B}'""", A, expect='-')
t('Exklusives Teil ohne Freischaltung wird entfernt', f"""update public.profiles set outfit='{{"jacket":"signal","headwear":"pro"}}' where id='{A}';
 select coalesce(outfit->>'headwear','weg') from public.profiles where id='{A}'""", A, expect='weg')
t('Bestwert speichern (wird gerundet)', f"""update public.profiles set bests='{{"skatepark":12345.6}}' where id='{A}';
 select bests->>'skatepark' from public.profiles where id='{A}'""", A, expect='12346')
t('Bestwert kann nicht sinken', f"""update public.profiles set bests='{{"skatepark":100}}' where id='{A}';
 select bests->>'skatepark' from public.profiles where id='{A}'""", A, expect='12346')
t('Neuer Park dazu, alter bleibt', f"""update public.profiles set bests='{{"example-park":5000}}' where id='{A}';
 select (bests->>'skatepark')||','||(bests->>'example-park') from public.profiles where id='{A}'""", A, expect='12346,5000')
t('Unplausibler Bestwert (> 1 Mio.) wird verworfen', f"""update public.profiles set bests=bests||'{{"glasshouse":5000000}}' where id='{A}';
 select coalesce(bests->>'glasshouse','weg') from public.profiles where id='{A}'""", A, expect='weg')
t('XP direkt setzen geht nicht', f"""update public.profiles set xp=999999 where id='{A}';
 select xp from public.profiles where id='{A}'""", A, expect=0)
t('last_seen speichern', f"""update public.profiles set last_seen=now() where id='{A}';
 select last_seen is not null from public.profiles where id='{A}'""", A, expect='t')
t('Rangliste Park (anon)', "select username||':'||score from public.park_leaderboard('skatepark', 10)", None, expect='alpha:12346')

sec('XP & Steez nach einem Run')
t('XP für Run (fertig, neuer Bestwert)', "select (award_run_xp(20000, true, true))->>'gained'", A, expect=225)
t('XP gespeichert', f"select xp from public.profiles where id='{A}'", A, expect=225)
t('Zweiter Run sofort danach: too_soon', "select award_run_xp(20000, true, false)->>'reason'", A, expect='too_soon')
t('Steez-Konto: Startguthaben 500', "select my_steez()->>'balance'", A, expect=500)
t('Steez für Run (+20 Ziel +50 Tag +20 Punkte)', "select claim_run_steez(20000, true)->>'gained'", A, expect=90)
t('Kontostand danach', "select my_steez()->>'balance'", A, expect=590)
t('Abgebrochener Run: halbe XP (anderer Fahrer)', "select (award_run_xp(20000, false, false))->>'gained'", B, expect=50)

sec('Shop & Freischaltungen')
t('Teil kaufen ohne genug Steez wird abgelehnt', "select buy_item('skis:flames')", A, expect_ok=False)
t('Kontostand unverändert nach Ablehnung', "select my_steez()->>'balance'", A, expect=590)
t('Günstiges Teil kaufen (400)', "select buy_item('pantsPrint:kitty')->>'balance'", A, expect=190)
t('Freischaltung sichtbar', "select string_agg(item, ',') from public.unlocks", A, expect='pantsPrint:kitty')
t('Gekauftes Teil darf getragen werden', f"""update public.profiles set outfit=outfit||'{{"pantsPrint":"kitty"}}' where id='{A}';
 select outfit->>'pantsPrint' from public.profiles where id='{A}'""", A, expect='kitty')
t('Nicht gekauftes Shop-Teil wird entfernt (B)', f"""update public.profiles set outfit='{{"pantsPrint":"kitty"}}' where id='{B}';
 select coalesce(outfit->>'pantsPrint','weg') from public.profiles where id='{B}'""", B, expect='weg')
t('Doppelt kaufen geht nicht', "select buy_item('pantsPrint:kitty')", A, expect_ok=False)
t('Fremde Freischaltungen unsichtbar', "select count(*) from public.unlocks", B, expect=0)
t('Wallet direkt ändern geht nicht', f"update public.steez_wallets set balance=99999 where user_id='{A}'; select balance from public.steez_wallets where user_id='{A}'", A, expect=190)
t('Hilfsfunktion _steez_wallet gesperrt', f"select public._steez_wallet('{A}')", A, expect_ok=False)
t('Item-Codes nicht lesbar', "select count(*) from public.item_codes", A, expect=0)
t('Code einlösen', "insert into public.item_codes (code, items, max_uses) values ('TEST-1', array['headwear:pro'], 1); select 1", admin=True, expect=1)
t('Code einlösen (A)', "select array_to_string(redeem_code('test-1'), ',')", A, expect='headwear:pro')
t('Code zweimal: gleiche Teile, zählt nicht doppelt', "select array_to_string(redeem_code('TEST-1'), ',')", A, expect='headwear:pro')
t('Code aufgebraucht für B', "select redeem_code('TEST-1')", B, expect_ok=False)
t('Pro-Helm jetzt tragbar', f"""update public.profiles set outfit=outfit||'{{"headwear":"pro"}}' where id='{A}';
 select outfit->>'headwear' from public.profiles where id='{A}'""", A, expect='pro')

sec('Statistiken & Einstellungen')
t('Stats hochladen (upsert, neu)', f"""insert into public.profile_stats (id, stats) values ('{A}', '{{"runs":3}}') on conflict (id) do update set stats=excluded.stats;
 select stats->>'runs' from public.profile_stats where id='{A}'""", A, expect=3)
t('Stats hochladen (upsert, Update)', f"""insert into public.profile_stats (id, stats) values ('{A}', '{{"runs":4}}') on conflict (id) do update set stats=excluded.stats;
 select stats->>'runs' from public.profile_stats where id='{A}'""", A, expect=4)
t('Stats eines Nicht-Freundes unsichtbar', f"select count(*) from public.profile_stats where id='{A}'", B, expect=0)
t('Tastenbelegung speichern (upsert)', f"""insert into public.user_settings (id, keys) values ('{A}', '{{"jump":"Space"}}') on conflict (id) do update set keys=excluded.keys;
 select keys->>'jump' from public.user_settings where id='{A}'""", A, expect='Space')
t('Fremde Einstellungen unsichtbar', "select count(*) from public.user_settings", B, expect=0)
t('Presets speichern (upsert nur presets, Tasten bleiben)', f"""insert into public.user_settings (id, presets) values ('{A}', '[{{"jacket":"sage"}},null]') on conflict (id) do update set presets=excluded.presets;
 select (presets->0->>'jacket')||','||(keys->>'jump') from public.user_settings where id='{A}'""", A, expect='sage,Space')
t('Fremde Presets nicht schreibbar', f"insert into public.user_settings (id, presets) values ('{A}', '[]') on conflict (id) do update set presets=excluded.presets", B, expect_ok=False)

sec('Freunde')
t('Anfrage A -> B', f"insert into public.friendships (requester, addressee) values ('{A}', '{B}'); select count(*) from public.friendships", A, expect=1)
t('Anfrage gleich als angenommen geht nicht', f"insert into public.friendships (requester, addressee, status) values ('{A}', '{C}', 'accepted')", A, expect_ok=False)
t('A kann eigene Anfrage nicht annehmen', f"update public.friendships set status='accepted' where requester='{A}' and addressee='{B}'; select status from public.friendships", A, expect='pending')
t('B nimmt an', f"update public.friendships set status='accepted' where requester='{A}' and addressee='{B}'; select status from public.friendships", B, expect='accepted')
t('Jetzt sieht B die Stats von A', f"select stats->>'runs' from public.profile_stats where id='{A}'", B, expect=4)
t('C sieht die Freundschaft nicht', "select count(*) from public.friendships", C, expect=0)

sec('Crew: Session, Einladung, Chat, Battle')
SID='aaaaaaaa-0000-4000-8000-000000000001'
t('A erstellt Crew-Session', f"insert into public.party_sessions (id, host, host_name, access, park, status) values ('{SID}', '{A}', 'alpha', 'invite', 'skatepark', 'open'); select count(*) from public.party_sessions", A, expect=1)
t('A lädt Freund B ein', f"insert into public.party_invites (session_id, invitee) values ('{SID}', '{B}'); select count(*) from public.party_invites", A, expect=1)
t('A kann Nicht-Freund C nicht einladen', f"insert into public.party_invites (session_id, invitee) values ('{SID}', '{C}')", A, expect_ok=False)
t('B sieht Session und Einladung', f"select (select count(*) from public.party_sessions)||','||(select count(*) from public.party_invites)", B, expect='1,1')
t('C sieht nichts', f"select (select count(*) from public.party_sessions)||','||(select count(*) from public.party_invites)", C, expect='0,0')
t('B schreibt Chat', f"insert into public.crew_messages (id, session_id, user_id, name, kind, body) values (gen_random_uuid(), '{SID}', '{B}', 'bravo', 'chat', 'yo'); select count(*) from public.crew_messages", B, expect=1)
t('A liest Chat', "select body from public.crew_messages", A, expect='yo')
t('Chat im Namen eines anderen geht nicht', f"insert into public.crew_messages (session_id, user_id, body) values ('{SID}', '{A}', 'fake')", B, expect_ok=False)
t('C kann nicht in die Crew schreiben', f"insert into public.crew_messages (session_id, user_id, body) values ('{SID}', '{C}', 'x')", C, expect_ok=False)
t('Feed-Text 200 Zeichen ok', f"insert into public.crew_messages (session_id, user_id, kind, body) values ('{SID}', '{A}', 'feed', repeat('x',200)); select 1", A, expect=1)
t('Battle-Ergebnis B', f"insert into public.crew_battle_results (battle_id, session_id, user_id, name, park, dur_s, score) values ('bbbbbbbb-0000-4000-8000-000000000001', '{SID}', '{B}', 'bravo', 'skatepark', 180, 4321); select count(*) from public.crew_battle_results", B, expect=1)
t('Battle-Ergebnis A', f"insert into public.crew_battle_results (battle_id, session_id, user_id, name, park, dur_s, score) values ('bbbbbbbb-0000-4000-8000-000000000001', '{SID}', '{A}', 'alpha', 'skatepark', 180, 5000); select count(*) from public.crew_battle_results", A, expect=2)
t('Host aktualisiert Park/Fahrer', f"update public.party_sessions set park='example-park', riders=2 where id='{SID}'; select park from public.party_sessions", A, expect='example-park')
t('Mitglied kann Session nicht ändern', f"update public.party_sessions set status='ended' where id='{SID}'; select status from public.party_sessions", B, expect='open')
t('B verlässt Crew (Einladung löschen)', f"delete from public.party_invites where session_id='{SID}' and invitee='{B}'; select count(*) from public.party_invites", B, expect=0)
t('Host beendet', f"update public.party_sessions set status='ended' where id='{SID}'; select status from public.party_sessions", A, expect='ended')

sec('Parks: eigene und Community')
t('Eigenen Park speichern (my_parks upsert)', f"""insert into public.my_parks (owner, id, spec, updated_at) values ('{A}', 'p1', '{{"name":"Test"}}', now()) on conflict (owner, id) do update set spec=excluded.spec;
 insert into public.my_parks (owner, id, spec, updated_at) values ('{A}', 'p1', '{{"name":"Test2"}}', now()) on conflict (owner, id) do update set spec=excluded.spec;
 select spec->>'name' from public.my_parks""", A, expect='Test2')
t('Fremde eigene Parks unsichtbar', "select count(*) from public.my_parks", B, expect=0)
t('Park veröffentlichen', f"""insert into public.community_parks (id, owner, author, name, mood, shape, features, spec) values ('cp1', '{A}', 'alpha', 'Sunset Laps', 'day', 'classic', 3, '{{}}')
 on conflict (id) do update set name=excluded.name; select count(*) from public.community_parks""", A, expect=1)
t('Community-Park für Gäste lesbar', "select name from public.community_parks", None, expect='Sunset Laps')
t('Fremden Community-Park überschreiben geht nicht', f"insert into public.community_parks (id, owner, author, name, spec) values ('cp1', '{B}', 'bravo', 'Hack', '{{}}') on conflict (id) do update set name=excluded.name", B, expect_ok=False)
t('Park-Name leer wird abgelehnt', f"insert into public.community_parks (id, owner, name, spec) values ('cp2', '{A}', '', '{{}}')", A, expect_ok=False)

sec('Weekly')
t('Weekly-Run eintragen', "select submit_weekly('skatepark', 8000); select score from public.weekly_bests", A, expect=8000)
t('Schlechterer Run überschreibt nicht', "select submit_weekly('skatepark', 7000); select score from public.weekly_bests", A, expect=8000)
t('Besserer Run zählt', "select submit_weekly('skatepark', 9000); select score from public.weekly_bests", A, expect=9000)
t('Weekly-Rangliste (anon)', "select username||':'||score from public.weekly_leaderboard('skatepark', 10)", None, expect='alpha:9000')
t('Weekly direkt schreiben geht nicht', f"insert into public.weekly_bests (user_id, park, week, score) values ('{A}', 'x', '2000-01-02', 5)", A, expect_ok=False)
t('Belohnung letzte Woche (Platz 1 = 1000)', f"insert into public.weekly_bests (user_id, park, week, score) values ('{A}', 'example-park', public.week_key(now() - interval '7 days'), 5000); select 1", admin=True, expect=1)
t('Belohnung abholen', "select claim_weekly_rewards()->>'gained'", A, expect=1000)
t('Nicht doppelt abholen', "select claim_weekly_rewards()->>'gained'", A, expect=0)
t('Kontostand mit Belohnung', "select my_steez()->>'balance'", A, expect=1190)

sec('Geschenke (Admin)')
t('Nicht-Admin darf nicht schenken', "select admin_send_steez('bravo', 100, 'hi')", B, expect_ok=False)
t('A als Admin eintragen', f"insert into public.admins (user_id) values ('{A}'); select 1", admin=True, expect=1)
t('Admin schenkt B 300', "select admin_send_steez('BRAVO', 300, 'Danke!')->>'ok'", A, expect='true')
t('B holt Geschenk ab', "select claim_gifts()->0->>'amount'", B, expect=300)
t('Nur einmal', "select jsonb_array_length(claim_gifts())", B, expect=0)
t('B Kontostand 500+300', "select my_steez()->>'balance'", B, expect=800)
t('Admin-Statistik', "select (stats_overview(30)->>'accounts')", A, expect=3)
t('Nicht-Admin keine Statistik', "select stats_overview(30)", B, expect_ok=False)

sec('Ghosts (Storage)')
t('Eigenen Ghost hochladen', f"insert into storage.objects (bucket_id, name) values ('ghosts', '{A}/skatepark.bin'); select count(*) from storage.objects", A, expect=1)
t('In fremden Ordner hochladen geht nicht', f"insert into storage.objects (bucket_id, name) values ('ghosts', '{A}/x.bin')", B, expect_ok=False)
t('Fremde Ghosts unsichtbar', "select count(*) from storage.objects", B, expect=0)

sec('Zähler (anon)')
t('Besuch zählen als Gast', "select track('visit'); select track('visit'); select 1", None, expect=1)
t('Zähler steht auf 2', "select value from public.daily_stats where metric='visit'", admin=True, expect=2)
t('Unbekannter Zähler wird ignoriert', "select track('hack'); select count(*) from public.daily_stats where metric='hack'", admin=True, expect=0)
t('Zähler direkt lesen als Gast geht nicht', "select count(*) from public.daily_stats", None, expect=0)

sec('Konto löschen')
t('B löscht Konto', "select delete_my_account(); select 1", B, expect=1)
t('Alles von B ist weg', f"""select (select count(*) from public.profiles where id='{B}') + (select count(*) from public.steez_wallets where user_id='{B}')
 + (select count(*) from public.gifts where user_id='{B}') + (select count(*) from public.friendships where '{B}' in (requester, addressee))
 + (select count(*) from public.crew_messages where user_id='{B}') + (select count(*) from public.weekly_bests where user_id='{B}')""", admin=True, expect=0)

print(f'\nErgebnis: {ok} OK, {fail} FAIL')
sys.exit(1 if fail else 0)
