# STEEZERS

Freestyle-Ski im Browser. Beta v0.5, Saison 26/27.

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

1. `supabase/early_access.sql` im Supabase SQL Editor ausführen. Das Skript legt die Tabellen und Funktionen an. Die Auth-Sperre ist zunächst inaktiv.
2. Im Table Editor die eingeladenen E-Mail-Adressen kleingeschrieben in `early_access_emails` eintragen. Unter **Authentication → Providers → Email** die E-Mail-Bestätigung aktivieren, damit Spieler ihre Adresse beim Registrieren bestätigen müssen.
3. Unter **Authentication → Hooks** den Hook **Before User Created** mit `public.early_access_before_user_created` und **Custom Access Token** mit `public.early_access_access_token` konfigurieren. Bestehende Hooks zuerst prüfen und bei Bedarf mit den Prüfungen kombinieren.
4. In `early_access_settings` bei der einzigen Zeile `restrict_until` auf das Ende der Early-Access-Phase setzen. Solange der Zeitpunkt in der Zukunft liegt, gelten die Prüfungen für neue Registrierungen und die Ausgabe neuer bzw. erneuerter Sitzungs-Tokens im gesamten Supabase-Projekt, also auch auf `dev`. Bereits ausgestellte Tokens können bis zu ihrem Ablauf gültig bleiben.
5. Vor dem Live-Deploy Registrierung und Login jeweils mit einer eingeladenen und einer anderen Adresse testen. Bei `GATE = true` in `js/gate.js` zeigt Vercel Gästen die Seite „Steezers is in development“. Nach der Anmeldung prüft der Server das Konto über `has_early_access()` und liefert das Spielmenü für freigegebene Sitzungen.

Mit `restrict_until = NULL` oder nach Ablauf des Zeitpunkts werden Registrierungen und Anmeldungen wieder normal verarbeitet. Für den öffentlichen Start die Early-Access-Seite per `GATE = false` abschalten.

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

- **W** Stockschub / Hocke, **S** bremsen, **A/D** carven
- **Leertaste** halten = Absprung laden, loslassen = Pop
- In der Luft: **A/D** halten = Spin, **W/S** halten = Front-/Backflip, loslassen = sauber stoppen
- **Q E F C V** Grabs (Mute, Safety, Japan, Tail, Iron Cross). Loslassen und den nächsten drücken = Grab-Wechsel („Mute to Japan“), zwei gleichzeitig = Double Grab („Mute + Japan“)
- **A/D + W/S** gleichzeitig in der Luft = schräge Achse: **Cork** (rückwärts 360/720/1080), **Rodeo** (rückwärts 540/900), **Misty** (vorwärts)
- **Shift** (Controller **LB**) halten = **Butter**: W auf die Spitze, S aufs Ende, A/D dreht auf dem Schnee; loslassen = in die nächste saubere Stellung (vorwärts oder switch). Butters halten die Combo zwischen den Features am Leben, Pop aus dem Butter nimmt die Drehung mit
- Rails: von der Seite mit den Enden zuerst drauf = **Lipslide**; gegen die Drehrichtung wieder runter = **Pretzel** (z. B. Pretzel 270 Out)
- Rails, Boxen und Tubes rasten automatisch ein (kein Balancieren). In der Luft vorher andrehen = **90 / 270 On**
- Viele Formen: dünne und dicke Rails, breite Boxen, Tubes, Kinks (Flat-Down, Down-Flat-Down), A-Frame, Rainbow, Mega-Rails und Gap-Rails mit Lücken zum Drüberspringen
- Auf der Rail: **A/D** antippen = Swap (2× = Switch-up), **A/D** halten = frei drehen, **W/S** halten = Nose-/Tail-Press, **Leertaste** antippen = Sprung auf der Rail (man bleibt drauf), Hindernisse werden immer fertig gefahren: Leertaste halten = am Ende mit Pop abspringen (mit **A/D** in der Luft z. B. **270 Out**)
- Vor Kickern bremst man ohne Hocke automatisch auf ideales Tempo (Speed-Check); mit **W** volles Tempo
- **A/D** schon beim Pop halten = vorgedreht abspringen (schnellerer Spin)
- **R** 2 s halten = Run neu starten (einen Respawn per Taste gibt es nicht), **Esc** Pause
- Ziel: Durch den Zielbogen fahren, dann kommt die Zusammenfassung (Punkte, Aufschlüsselung, Topspeed, Airtime, bester Trick). **Ride again** = mit dem Lift hoch; auf dem Lift **Leertaste** oder **Skip lift** = überspringen, **C** wechselt die Kamera
- Controller (Standard-Layout) wird unterstützt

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
js/park.js        Gelände (Höhenfunktion), Schnee-Shader, Kicker, Box, Rail, Tannen, Lift
js/camera.js      Kamerafahrt im Menü + Verfolgerkamera
js/player.js      Fahrer-Figur + Physik (Feintuning in TUNING)
js/outfit.js      Locker: Ausrüstung, Farben, Speicherung
js/lines.js       Parks: Breite, Gefälle, Kurven, Ränder, Features (mit Lanes) und Stimmung
js/post.js        Nachbearbeitung je Grafikstufe: Bloom, Farbkorrektur je Park, Vignette, GTAO
js/sfx.js         Spielsounds, beim Start physikalisch berechnet (Metall, Schnee, Grinden)
js/village.js     Start- und Zielbereich je Park: Restaurant, Hütten, Container-Bar, Lodge, Sternwarte …
js/lift.js        Lifte: 4er-Sessellift oder Schlepplift (Adlerhorst) entlang dem Pistenrand: Masthöhen aus dem Gelände, Winkelmasten, Stationen, Einstiegsbereich, synchrone Liftfahrt
js/auth.js        Accounts (Supabase): Login, Profil, Outfit-/Bestwert-/Statistik-Abgleich, Freunde
js/stats.js       Statistiken des Fahrers (Runs, Tricks, Airtime, Rails, Distanz, Topspeed …)
js/friends-ui.js  Freunde-Seite: Suche, Anfragen, Liste, Vergleich der Statistiken, Party (bald)
js/config.js      Supabase-URL und Key
supabase/schema.sql   Datenbank für Accounts
js/parkmap3d.js   Parkauswahl als 3D-Bergmodell (Pisten, Features, Lifte)
assets/models/rider.glb   Fahrer-Modell (Blender, mit Skelett)
tools/blender/build_rider.py   baut das Modell in Blender (Anleitung im Kopf der Datei)
js/tricks.js      Trick-Erkennung, Style-Score, Combo (Feintuning in SCORING)
js/game.js        Ablauf eines Runs
js/hud.js         HUD im Spiel
js/effects.js     Skispuren + Schneespray
js/snow.js        Schneefall
js/input.js       Tastatur + Gamepad, Tastenbelegung
js/audio.js       Alle Sounds (Web Audio API, generiert)
js/settings.js    Einstellungen + localStorage
js/xp.js          Level-Kurve (50 Level) und XP-Formel eines Runs
tools/testdriver/drive.js   Test-Fahrer: fährt Szenen (Kurven, Kicker, Spin, Rails) im echten Spiel, misst und macht Bilder
tools/testdriver/grablab.js Grab-Labor: jeder Grab aus mehreren Winkeln, misst ob ein Ski durch ein Bein geht (auch im Spin/Flip)
tools/testdriver/perf.js    Performance: Spiellogik pro Bild (aufgeteilt, schlimmstes Bild) und Dreiecke/Zeichenaufrufe
```
