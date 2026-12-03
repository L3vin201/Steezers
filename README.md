# STEEZERS

Skateboarding im Browser. Fahre Solo, im Multiplayer oder mit deiner Crew.

Vanilla HTML/CSS/JS (ES Modules), Three.js r160 über eine Import-Map, kein Build-Tool.

## Lokal starten

Module brauchen einen Webserver (`file://` geht nicht). Im Projektordner:

```bash
python3 -m http.server 8080
```

oder

```bash
npx serve .
```

Dann im Browser `http://localhost:8080` öffnen. Internet wird gebraucht (Three.js und Schriften kommen vom CDN).

Debug: `http://localhost:8080/?cam=0.5` startet die Menü-Kamerafahrt in der Mitte. In der Konsole ist `steezers.game.player` erreichbar.

## Deploy

Auf Vercel baut `vercel.json` die statischen Dateien nach `dist`. Der Einstieg und der Early-Access-Check laufen über `api/entry.mjs`. Mit einem reinen lokalen Dateiserver wird das Spiel direkt geladen.

## Accounts (Supabase)

Ohne Einrichtung läuft das Spiel normal, die Account-Seite zeigt dann „bald“.
So schaltest du Accounts ein:

1. In Supabase: **SQL Editor → New query**, den Inhalt von `supabase/schema.sql` einfügen und **Run**.
   Das legt die Tabellen `profiles` (Name, Outfit, Bestwerte, XP), `friendships` (Freundschaften)
   und `profile_stats` (Statistiken, nur für dich und deine Freunde lesbar) mit Row Level Security an.
   Das Skript kann nach Updates einfach nochmal ausgeführt werden.
2. **Project Settings → API**: Project URL und den `anon` / `publishable` Key in `js/config.js` eintragen.
   Der Key darf öffentlich sein, den Zugriff regeln die Policies.
3. **Authentication → URL Configuration**: Vercel-Adressen (Produktion + Vorschau) als Site URL / Redirect URLs eintragen,
   damit der Bestätigungslink aus der E-Mail zurück ins Spiel führt.

## Early Access während der Entwicklung

Bei `GATE = true` in `js/gate.js` sehen Gäste die Seite „Steezers is in development“. Nach der Anmeldung prüft der Server die Supabase-Sitzung und die E-Mail-Bestätigung. In Supabase müssen neue Registrierungen und die E-Mail-Bestätigung aktiviert sein. Für den öffentlichen Start die Entwicklungsseite per `GATE = false` abschalten.

Falls das alte Einladungs-Skript `supabase/early_access.sql` ausgeführt wurde, nach dem Deploy die beiden alten Funktionen unter **Authentication → Hooks** deaktivieren. Das betrifft **Before User Created** mit `public.early_access_before_user_created` und **Custom Access Token** mit `public.early_access_access_token`. Bei kombinierten Hooks nur die Einladungsprüfung entfernen. Danach mit einer frischen Adresse testen und die alte Einladungs-Tabelle im SQL Editor löschen.

```sql
drop function if exists public.has_early_access();
drop function if exists public.early_access_before_user_created(jsonb);
drop function if exists public.early_access_access_token(jsonb);
drop table if exists public.early_access_emails;
```

## Multiplayer und Crew auf Cloudflare

**Multiplayer → Drop in** verbindet angemeldete Fahrer in öffentlichen Räumen der offiziellen Parks. Jeder Raum fasst zwölf Fahrer. Private Crews, ihre Einladungen und der Chatverlauf bleiben in Supabase gespeichert. Cloudflare überträgt Live-Posen und Anwesenheit in beiden Modi sowie Chat und Crew-Games in privaten Crews.

1. Mit Wrangler im Cloudflare-Konto anmelden und in [multiplayer/wrangler.toml](multiplayer/wrangler.toml) die exakten erlaubten Adressen unter `ALLOWED_ORIGINS` prüfen. Für eine Vercel-Branch-Vorschau deren Origin ergänzen.
2. Den Worker aus der Projektwurzel bereitstellen und den Supabase-Anon-Key als Worker-Secret setzen. Der Worker prüft Crew-Zugriff mit dem Login-Token des Fahrers über die bestehenden Supabase-Policies.

   ```sh
   npx wrangler deploy --config multiplayer/wrangler.toml
   npx wrangler secret put SUPABASE_ANON_KEY --config multiplayer/wrangler.toml
   ```

3. Die HTTPS-Adresse des Workers als `MULTIPLAYER_URL` in [js/config.js](js/config.js) auf `dev` eintragen. Mit zwei Konten in denselben Park fahren und danach eine Crew-Einladung, Wiederverbindung und den Crew-Chat prüfen.

Mit leerer `MULTIPLAYER_URL` funktioniert Solo und die Crew nutzt die bisherige Supabase-Verbindung. Der öffentliche Multiplayer wird mit der Worker-Adresse aktiviert. Beim Testen können Worker und Spiel lokal gestartet werden. Die exakte lokale Origin muss dann ebenfalls in `ALLOWED_ORIGINS` stehen.

Cloudflare-PR-Builds verwenden `npx wrangler preview` und die Einstellungen unter `previews`. Für WebSocket-Tests an einer eigenen Worker-Vorschau den `SUPABASE_ANON_KEY` in Cloudflare unter **Settings → Variables and secrets → Previews Base** setzen.

## Spielen

- **W** anschieben, **S** per Powerslide bremsen, **A/D** lenken.
- **Leertaste** halten und loslassen, um einen Ollie zu machen.
- **Q, E, F, C, V** lösen direkt einen Ollie mit Boardflip aus. Halte die Trick-Taste für weitere Boarddrehungen, solange genug Zeit zum Fangen bleibt. Für mehr Airtime den Ollie mit der **Leertaste** aufladen. In der Luft **A/D** zum Drehen halten oder mit **Shift** plus einer Trick-Taste einen Grab machen.
- Für Frontflips und Backflips an einer Rampe abspringen. In der Luft **W** für einen Frontflip oder **S** für einen Backflip halten. Beim Loslassen bremst die Drehung ab. Die Landehilfe gleicht kurz vor dem Aufsetzen kleine Winkelfehler aus.
- **Shift + W** startet einen Nose Manual, **Shift + S** einen Manual. Während des Manuals löst **A/D** einen 180°-Pivot aus.
- Für einen Grind längs auf dem Rail oder der Kante einer Ledge aufsetzen, für einen Boardslide quer. **Leertaste** löst einen Hop auf dem Hindernis aus. Beim Hop ist mit **A/D** ein Wechsel der Grind-Stellung möglich. Am Ende kannst du mit der Leertaste vom Hindernis abspringen.
- **R** zwei Sekunden halten, um den Run neu zu starten. **Esc** pausiert.
- Am Ziel erscheint die Zusammenfassung mit Score, Tempo, Airtime und dem besten Trick. **Ride again** startet wieder oben.
- Controller werden unterstützt. Die Belegung steht im Spiel unter **How to play**.

## Level & XP

Nur mit Account. Jeder Run gibt XP: 1 XP je 200 Style-Punkte (höchstens 1000), +50 im Ziel,
+75 für einen neuen Bestwert; ein abgebrochener Run (R halten, Hauptmenü) gibt die halben Punkte-XP.
50 Level, Level 2 nach ein paar Runs, Level 50 bei rund 420'000 XP (`js/xp.js`).
Die XP vergibt der Server (`award_run_xp` in `supabase/schema.sql`, mit Obergrenzen und
höchstens einem Run alle 20 s); das Profil selbst kann `xp` nicht ändern.
Nach dem Update **`supabase/schema.sql` einmal neu ausführen**, sonst werden keine XP gespeichert.

## Struktur

```
index.html
css/menu.css      Menü, Untermenüs, Pause, Ergebnis, Ladebildschirm
css/hud.css       HUD im Spiel
js/main.js        Einstieg: Renderer, Szene, Himmel, Hauptschleife
js/menu.js        Menülogik, Navigation, Pause, Ergebnis, Ladebildschirm
js/avatar.js      3D-Avatar im Hauptmenü (eigener Renderer)
js/park.js        Gelände, Beton, Rampen, Ledges und Rails
js/camera.js      Kamerafahrt im Menü + Verfolgerkamera
js/skateboard.js  Deck, Trucks, Stance und Boardflips
js/player.js      Fahrer-Figur + Physik (Feintuning in TUNING)
js/outfit.js      Locker: Ausrüstung, Farben, Speicherung
js/lines.js       Parks: Breite, Gefälle, Kurven, Ränder, Features (mit Lanes) und Stimmung
js/post.js        Nachbearbeitung je Grafikstufe: Bloom, Farbkorrektur je Park, Vignette, GTAO
js/sfx.js         Spielsounds, beim Start physikalisch berechnet (Metall, Schnee, Grinden)
js/village.js     Start- und Zielbereich je Park: Restaurant, Hütten, Container-Bar, Lodge, Sternwarte …
js/auth.js        Accounts (Supabase): Login, Profil, Outfit-/Bestwert-/Statistik-Abgleich, Freunde
js/stats.js       Statistiken des Fahrers (Runs, Tricks, Airtime, Rails, Distanz, Topspeed …)
js/friends-ui.js  Freunde-Seite: Suche, Anfragen, Liste, Vergleich der Statistiken, Party (bald)
js/config.js      Supabase-URL und Key
supabase/schema.sql   Datenbank für Accounts
js/park-picker.js Parkauswahl mit Panorama und interaktiven Parkkarten
assets/models/rider.glb   Fahrer-Modell (Blender, mit Skelett)
tools/blender/build_rider.py   baut das Modell in Blender (Anleitung im Kopf der Datei)
js/tricks.js      Trick-Erkennung, Style-Score, Combo (Feintuning in SCORING)
js/game.js        Ablauf eines Runs
js/hud.js         HUD im Spiel
js/input.js       Tastatur + Gamepad, Tastenbelegung
js/audio.js       Alle Sounds (Web Audio API, generiert)
js/settings.js    Einstellungen + localStorage
js/xp.js          Level-Kurve (50 Level) und XP-Formel eines Runs
tools/testdriver/drive.js   Test-Fahrer: fährt Szenen (Kurven, Kicker, Spin, Rails) im echten Spiel, misst und macht Bilder
tools/testdriver/perf.js    Performance: Spiellogik pro Bild (aufgeteilt, schlimmstes Bild) und Dreiecke/Zeichenaufrufe
```
