# STEEZERS

Freestyle-Ski im Browser. Prototyp v0.1, Saison 26/27.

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

Statischer Ordner, läuft so wie er ist auf Vercel, Netlify oder Cloudflare Pages (kein Build-Befehl, Output-Verzeichnis = Projektwurzel).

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

## Spielen

- **W** Stockschub / Hocke, **S** bremsen, **A/D** carven
- **Leertaste** halten = Absprung laden, loslassen = Pop
- In der Luft: **A/D** halten = Spin, **W/S** halten = Front-/Backflip, loslassen = sauber stoppen
- **J K L I** Grabs (Mute, Safety, Japan, Tail)
- Rails, Boxen und Tubes rasten automatisch ein (kein Balancieren). In der Luft vorher andrehen = **90 / 270 On**
- Viele Formen: dünne und dicke Rails, breite Boxen, Tubes, Kinks (Flat-Down, Down-Flat-Down), A-Frame, Rainbow, Mega-Rails und Gap-Rails mit Lücken zum Drüberspringen
- Auf der Rail: **A/D** antippen = Swap (2× = Switch-up), **A/D** halten = frei drehen, **W/S** halten = Nose-/Tail-Press, **Leertaste** = Pop (jederzeit runter), dabei **A/D** = seitlich weg bzw. **270 Out**
- Vor Kickern bremst man ohne Hocke automatisch auf ideales Tempo (Speed-Check); mit **W** volles Tempo
- **A/D** schon beim Pop halten = vorgedreht abspringen (schnellerer Spin)
- **R** Respawn, **Esc** Pause
- Nach dem Ziel: in den farbigen Bereich vor der Talstation fahren oder **E** = Sessellift. Während der Liftfahrt zeigt links eine Karte die letzte Fahrt; **C** wechselt die Kamera, **Leertaste** überspringt, oben startet der nächste Run
- Controller (Standard-Layout) wird unterstützt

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
```

## Musik (Spotify)

Spieler können ihr Spotify verbinden und im Menü, auf dem Lift und beim Fahren ihre eigene Musik hören (Taste `M` = Play/Pause, `N` = nächster Song). Abspielen im Spiel braucht Spotify Premium; ohne Premium zeigt das Spiel an, was auf einem anderen Gerät läuft.

Einrichten (einmalig):

1. Auf https://developer.spotify.com/dashboard einloggen → **Create app**.
2. **Redirect URIs**: die genaue Adresse des Spiels eintragen, so wie sie im Browser steht (z. B. `https://steezers.vercel.app/`). Für lokale Tests `http://127.0.0.1:8080/` (Spotify erlaubt `localhost` nicht).
3. Bei **Which API/SDKs** „Web API“ und „Web Playback SDK“ ankreuzen.
4. Die **Client ID** in `js/config.js` bei `SPOTIFY_CLIENT_ID` eintragen.
5. Solange die App im „Development mode“ ist, dürfen sich nur Spotify-Konten verbinden, die im Dashboard unter **User Management** eingetragen sind (bis 25). Für alle Spieler muss man bei Spotify eine Freigabe („Extended quota“) beantragen.
