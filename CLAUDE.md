# STEEZERS – Hinweise für Claude

Arbeitsweise, Sprache und Kosten-Regeln stehen in der Aufgabe des Besitzers;
hier steht, was für alle Sitzungen gilt.

## Maps: allgemein

- Jede Map wird zuerst mit dem Besitzer geplant (grober Plan von ihm, dann
  umsetzen). Nicht selber eine ganze Map erfinden.
- Cork7 ist nur Inspiration, nie nachbauen.
- Prüfen: mit dem Test-Fahrer (keine Stürze, alle Rails rasten ein) UND mit
  Bildern aus mehreren Blickwinkeln, bevor ich es als fertig melde.

## Maps: Kerbside (Entscheid des Besitzers, Dez 2026)

- Das Spiel spielt in der Stadt **Kerbside** mit einzelnen Spots/Parks – **keine Open World**.
  Später evtl. weitere Städte. Alte Maps (Concrete Plaza, Mega Ramp) sind gelöscht.
- Erster Spot: **Hill Street** (`js/maps/hillstreet.js`, Wunsch des Besitzers Dez 2026: eine lange Line durch die Stadt,
  immer leicht bergab, ~1 Min von oben bis unten; Plaza wurde gelöscht – zu breit, zu kurz). Gefälle als Profil
  (`PROFILE` → `terrain.slope`), Treppen in der Strasse (`STAIRS`, Stufen sichtbar, Rampe unsichtbar, Bank daneben).
  Abschnitte: Start-Platz (Long Curb, Flat Bar, Manual Pad) → Seven Stair (Handrail, Hubba) → Market Street (Rainbow,
  Bänke, Market Rail, Ledge-Wand) → Big Twelve (Big Rail, Handrail, Hubba) → Canal Walk (76 m Canal Ledge, Snake Rail,
  Dock) → Double Set (Double Kink) → Fountain Square (Brunnen-Ring, Blöcke, Plinth, Kerbside Rail) → Last Set (16
  Stufen, Gnarly Rail) → Strasse mit Curbs + Quarterpipe. **Handrails max. ~0.6 m** (Ollie reicht sonst nicht, man
  bleibt daran hängen). Unten: `loopAt` – stehen bleiben oder Restart = zurück nach oben (`game.backToTop`).
  Gelände: `terrain.rowStep` (feinere Zeilen für Treppen), `head`/`tail` (Länge vor/nach). Stimmung `street`
  (lines.js + post.js). Boden `hillGround`, Fassaden `townFacadeMaterial` in materials.js. Bild `assets/maps/hillstreet.webp`.
- **Ziel (Wunsch des Besitzers, Ranked):** Line-Maps haben `goal` (d). In einer Session endet sie im Ziel
  (Ergebnis + Rangliste, `game.js`), Free Skate zeigt «Finish m:ss.s», `goalReturn` = nach x s wieder oben.
  Zieltor `js/maps/goal.js` (`goalGate`). HUD-Fortschritt nutzt `goal`. Hill Street: Ziel d 364.
- Zweiter Spot: **Gap Yard** (`js/maps/gapyard.js`, Plan des Besitzers Dez 2026, umgebaut: mehr Tempo, grosse Treppen
  am Stück, pinker Himmel): Fourteen (Hubba, Handrail, Flat-Down Rail), Twenty (Hubba, Long Rail, Down Box),
  Twenty-Six (Hubba, Gnarly Rail, Snake Down); Strasse Gefälle 0.1/0.08 (Start rollt, `startSlope` 0.07). Vor den
  ersten zwei Treppen Kicker (Betonkeil 0.7 m, Ollie dort ×0.55) über 1.8 m Lücke auf eine Gap Rail (0.75 m; ab ~6 m/s
  sicher – zu langsam = Rail-Anfang ist eine Wand). Danach Drop-in (16 m gerundet, folgt bis ~13 m/s) in eine
  Holzrampe auf Gerüst (`KNOTS` = Gefälle linear, Hof `makeYard`) mit drei grossen Tables, Ziel d 424, Free Skate nach
  3 s wieder oben (`goalReturn`). Sprünge per Simulation: Kicker 0.7, Tisch 12 m, Landung 0.8 über 20 m, Flug ~2–2.4 s,
  ~20–25 m. **Tempo-Fenster an der Lippe** (`terrain.lips` mit `vmin`/`vmax`/`face`, player.js: auf den letzten 5 m
  der Kicker-Fläche wird das Tempo auf 12.5–13.2 m/s gesetzt) – sonst landet man je nach Anlauf im Flachen (Meldung
  des Besitzers). Kanten über `terrain.lips` (Abheben an der Lippe, sonst schnappt man wegen gerundeter Normalen
  zurück), Ollie auf den Kickern gedämpft (`popScale`), `sharpLips` nur auf Objekten (Betonkeile). Stimmung
  `pinkdusk` (lines.js + post.js, eigene Strassenlampen leuchten, keine Flutlichtmasten). Neue Map-Felder in
  `setLine` (park.js) eintragen, sonst fehlen sie in `LINE`. Boden-Shader pro Map eigener Cache-Schlüssel
  (`hillGround(bump, glsl, key)`).
- Rundungen (`js/maps/transition.js`): Fläche ist Collider mit `userData.transition` + Normalen `pn` aus dem Kreis;
  der Fahrer folgt ihr bis senkrecht (`_probeSurface` in player.js), fakie zurück, Air über das Coping. W auf
  Rundungen = **pumpen**. Drop-in über das Coping rollt in die Wand (`_rollIn`), Air von der Wand fliegt zurück
  (`_transAir`), Landehilfe an der Wand bis 100° (`transLandAssist`). W + Ollie an der Wand = Ollie out aufs Deck.
- **Coping = Grind-Kante** (Ketten mit `coping: true`, `inward`), rastet auch schräg von der Wand ein.
- **Grind-Arten (alle Parks):** längs = 50-50, Shift beim Aufkommen = Boardslide/Lipslide (lange Seite),
  W/S auf der Rail = Nose/Tail (Nosegrind/5-0, quer Noseslide/Tailslide; `railPress`, Name in tricks.js `_onRail`).
- Materialien der Spots: `js/maps/materials.js`. Startpunkt je Spot: `start` (d).
- **Drop in** öffnet die Kerbside-Karte (`js/park-picker.js`, Pins in `PARK_POINTS`). Bild
  `assets/maps/kerbside.svg` ist ein Platzhalter, bis das KI-Bild des Besitzers kommt.
- **Free Skate** beim Reinfahren (Punkte werden gezeigt, zählen nicht). Pausenmenü **Start session**
  = 2 Min (`game.startSession`), danach Ergebnis + Rangliste. **Flat-Tricks geben keine Punkte**
  (nur ab Rampe/Rundung/Erhöhtem oder mit Höhenunterschied, `_takeoffObs` in player.js).
- Multiplayer-Worker kennt `hillstreet` und `gapyard` (`multiplayer/worker.mjs`) – Worker neu deployen.
- Eigene und Community-Parks: Park Builder (`js/parkbuilder.js`), Bausteine `js/maps/parts.js`.

## Kicker: Form ist fix (Entscheid des Besitzers)

Die Kicker kommen aus `assets/models/kicker.glb` (Modell des Besitzers) und
sind so abgenommen. Die **Form** von Absprung und Hügel nie mehr ändern, ausser
der Besitzer bestätigt es ausdrücklich. Ohne Rückfrage erlaubt sind nur
Grösse, Breite und Länge (z. B. pro Kicker skalieren, Tisch/Landung länger).

## Shapes immer gekantet (Wunsch des Besitzers)

Rampen und Erhöhungen haben steile Seitenwände und eine klar erkennbare Kante.

## Arbeitsablauf (Wunsch des Besitzers)

- **Entwicklungsphase (Entscheid des Besitzers, Dez 2026): alles gleich auf `main`.** Nach jeder fertigen
  Änderung PR auf `main` erstellen und selbst mergen, danach `main` auch nach `dev` bringen (PR + mergen), damit
  beide gleich bleiben. Die Regeln unten (dev zuerst, Release-PR, News vorher abstimmen) gelten erst wieder, wenn der
  Besitzer es sagt. News-Einträge nur, wenn er danach fragt.
- Zwei Stufen: **`dev` = Testversion**, **`main` = live für alle Spieler**.
  Vercel baut `dev` unter einem festen Test-Link
  (https://steezersdev-git-dev-l3vin201.vercel.app), `main` ist das echte Spiel.
- Nach jeder fertigen Änderung: committen, pushen und **immer gleich einen
  Pull Request auf `dev` erstellen** (nicht erst nachfragen).
- Ausnahme (Wunsch des Besitzers): **kleine Änderungen ohne Risiko fürs
  Gameplay** (z. B. Texte, Google/SEO, Links, Meta-Angaben, kleine
  Schönheitsfehler) gehen mit dem PR **direkt auf `main`**. Dem Besitzer
  dann klar sagen, dass dieser PR direkt live geht. Alles mit Gameplay,
  Physik, Datenbank oder grösseren UI-Umbauten geht über `dev`.
- Live geht es nur mit einem **Release-PR `dev` → `main`**, und den gibt es
  nur, wenn der Besitzer es sagt (nachdem er auf dem Test-Link getestet hat).
  Zum Release gehört ein Eintrag in den News (Updates / Bug fixes in
  `js/news.js`), Text vorher mit dem Besitzer abstimmen.
  Reihenfolge beim Release: (1) News-Text vorschlagen und bestätigen lassen,
  (2) PR mit dem News-Eintrag auf `dev`, (3) Release-PR `dev` → `main`.
  Dem Besitzer sagen: zuerst (2) mergen, dann (3).
- Vor jedem Commit prüfen, ob der letzte PR schon gemergt ist (sonst landet
  der Commit im offenen PR → dann dessen Titel/Text anpassen).
- Achtung Datenbank: Test-Link und Live-Spiel nutzen **dieselbe**
  Supabase-Datenbank. Änderungen an `supabase/schema.sql` wirken sofort auf
  alle Spieler, sobald sie in Supabase ausgeführt werden. Darum nur Änderungen,
  die auch mit dem alten Code funktionieren (nur Neues dazu, nichts
  umbenennen/löschen), und vorher mit dem Besitzer absprechen. Fahrten auf dem
  Test-Link zählen echt (XP, Bestwerte).
- Gameplay-Änderungen mit dem Test-Fahrer prüfen
  (`node tools/testdriver/drive.js <szene>`, Szenen stehen in der Datei).
  **Ausnahme (Wunsch des Besitzers, Kosten):** bei Änderungen an Maps keine
  Test-Fahrten – nur `node --check`, der Besitzer testet selbst auf dem Test-Link.
  Bei allem anderen (Fahrer, Physik, Animationen …) normal prüfen.
- Nach Änderungen an CSS oder JS in `index.html` die Version `?v=` bei den
  CSS-Dateien und `js/main.js` hochzählen (sonst alte Dateien aus dem Cache).

## Design (Neudesign Nov 2026, Wunsch des Besitzers, `css/ui.css`)

- `css/ui.css` wird zuletzt geladen und gilt vor allen älteren Regeln
  (`menu.css`, `theme.css`, `modern.css`). Neue Regeln mit `#ui …` schreiben.
- **Grössen immer mit `var(--u)`** (z. B. `calc(24 * var(--u))`), nicht in festen px:
  so hat das Menü auf jedem Laptop/Monitor die gleichen Proportionen (Referenz 1440 × 900).
  Handy quer hat eigene Regeln in den `@media`-Blöcken (dort `--u: 1px`).
- Seitentitel, Hauptaktionen und die Seitenreiter oben in **Permanent Marker**.
  Kleinere Kartenüberschriften, Bedienelemente, Lesetext und Zahlen in **Inter**.
- **HUD beim Fahren** (`css/hudx.css`, `js/hud.js`, Plan des Besitzers Variante 2, frei auf
  dem Bild, kein Cork7-Nachbau): links oben Map, Score, Bestwert, Zeit; oben Mitte
  Fortschritt-Leiste mit Features + «Next: …»; rechts Mitte Trick gross rechtsbündig
  (Kette, Name live, Wertung-Schild, Punkte in Schneeweiss, Combo mit Balken); links unten
  Wechsel-Anzeige (Tempo / Airtime / Rail).
- **Akzentfarbe: Schneeweiss `--acc` #f7f8fa** für Hauptaktionen, aktive Auswahl und
  Fokus. Schrift darauf nutzt `--acc-ink`. Eventbilder, Item-Seltenheiten und
  Statusmeldungen behalten ihre eigenen Farben.
- Flächen und Knöpfe sind in Menüs, Onboarding und HUD **leicht gerundete Rechtecke**.
  Gemeinsame CSS-Variablen: `--radius-small` (3 px) für Labels, `--radius-control`
  (5 px) für Bedienelemente und `--radius-panel` (7 px) für grössere Flächen.
- **Leiste oben:** Menü, Konto (bei Anmeldung als Fahrerportrait) und Freunde
  links. Rechts Play · Locker · Shop · Rankings · Replays · News frei auf dem
  Hintergrund, aktive Seite unterstrichen. Bei wenig Platz im linken Seitenmenü.
  Beim Fahren/Pause ist die Kopfzeile ausgeblendet.
- **Home** (Neudesign des Besitzers, Dez 2026, eigener Stil – nicht Cork7 nachbauen): Rider gross in der Mitte
  vor dem Skatepark. Rechts oben Farbblöcke: Weekly (weiss, Restzeit rot), darunter Challenges (hellgrün,
  `goalStatus` aus goals.js, Park-Aufgaben) und Daily shop (violett, Bild + Preis). Unten rechts die ruhige
  dunkle Moduskarte (Anthrazit #1d2427): «Game mode · Park», Modus gross, Fahrerzahl, weisser **Drop in**
  (öffnet die Parkauswahl). Klick auf den Modus = Popup `#hm-modes` (dunkel, gewählter Modus weiss): Solo,
  Multiplayer, Crew (öffnet Freundesliste), Change park. Kein Solo/Multi-Schalter direkt auf der Karte.
  In einer Crew zeigt die Karte «Crew». Unten links Lodge-Player und klein Privacy · How to play.
- Seiten wie in den Entwürfen: Seitenkopf `.pg-hd` (grosser Titel + Untertitel).
  **Locker** (Entwurf A des Besitzers, Dez 2026, `_buildLocker` in menu.js, `.lkx` in ui.css): Fahrer gross in
  der Mitte auf dem Park-Bild, links weisse Karten Clothing / Head / Board (Marker-Titel, getragene Namen, Teile
  als Kacheln), rechts Outfits (1–3, Save) + Extras (Randomize, Redeem code). Ein Teil öffnet rechts die
  Fläche mit allen Farben (× / Esc = zurück). Karten dunkel (Anthrazit #1d2427, Wunsch des Besitzers), die Karte mit dem offenen Teil wird weiss. Shop: grosses Set mit Fahrer, Today, alle Teile.
  Rankings: Parks als Reiter, Podest, Liste, rechts Weekly rewards.
  Replays: zwei Spalten, Bild links. News: links grosser Beitrag, rechts Liste.
  **Pause** (Wunsch des Besitzers, Dez 2026, `css/pause.css`, `js/pause-menu.js`): **dunkle** Seitenleiste links
  (Anthrazit #1d2427 wie die Moduskarte der Home, Farben als `--p-…` Variablen): Paused + Park, Resume (weiss),
  dann Sektionen mit kleinem Titel und Kasten: **Ride** (Start session, Restart, Replay) · **Park & crew** (Change
  park, Friends) · **Options** (Settings, Controls) · **This run** (Punkte, Zahlen, Best trick) + Wochen-Challenge,
  unten Ton/Vollbild/Back to Home. Change park und Friends öffnen rechts daneben eine dunkle Fläche (Karte /
  Freundesliste), sonst bleibt das Spielbild sichtbar.
  Filmkorn ist dort aus.
  **Ergebnis** (Entwurf B des Besitzers, Dez 2026, `.rx` in ui.css, `openResults`/`_rsSticker` in menu.js): Fahrer
  vor dem Park, oben «Park · 2:00 session», Score riesig unten (Marker), darunter eine Zeile (Best trick, Max combo,
  Tricks, XP), schräger weisser Sticker = Wochenrang (Gast: «Personal best»), Knöpfe New session (weiss) · Replay ·
  Free skate · Home. **Laufende Session = kein Restart** (`game.sessionLive`), max. 2 Min, dann Ergebnis.
- **Pocket** (früher «Lodge», Name + Rahmen-Bilder des Besitzers, Dez 2026; `js/lodge.js`, `js/music-ui.js`,
  `css/lodge.css` Block POCKET, Crew-Inhalt aus `js/crew-ui.js`): **überall dasselbe Gerät**. Zugeklappt = Leiste im
  Gummi-Rahmen `assets/ui/pocket-bar.webp` (Cover mit Equalizer, Titel, Play/Weiter; Home unten links über
  «Privacy · How to play», Fahren/Pause unten rechts, Handy beim Fahren oben rechts). Klick = Handy
  `assets/ui/pocket-phone.webp` (Kabel hängt unten aus dem Bild), Inhalt liegt im Bildschirm unter dem Rahmen
  (Rahmen = `::after`, Bildschirm-Masse als Prozent im CSS-Kommentar). Statusleiste (Uhr, «Pocket», Akku), unten
  App-Leiste: **allein** nur Musik-Player; **Crew** = Music · Chat · Crew (Chat zeigt auch die Activity-Meldungen);
  **Multiplayer** (öffentlicher Park) = Music · Chat · Players. Home-Knopf des Handys, Esc oder Klick daneben =
  zuklappen. Neue Rahmen-Bilder: grüne Bildschirmfläche per Flood-Fill transparent machen. Öffentlicher Chat
  läuft über den Multiplayer-Server (`worker.mjs`: `chat` für Park-Fahrer, 1/s) – Worker muss neu deployt werden.
  Ungelesene Nachrichten als rote Zahl an der Leiste. T beim Fahren öffnet den Chat. Popups schliessen sich
  gegenseitig (Event `steezers:popup`).
- **Menü-Fahrer** (`js/avatar.js`, Wunsch des Besitzers: aufrecht, nicht eingeknickt): Kürzung `torsoK`/`armK`
  bleibt, Kamera und Stand wie gehabt; nur Beine gestreckt (`STAND_CROUCH` −0.13 hebt die Grundbeugung auf),
  Oberkörper gerade, Board aufrecht neben dem Fahrer.
- Menü-Hintergrund: immer `assets/bg/default/home.jpg` (Beton-Skatepark im
  Abendlicht; `BG_MODE` in `js/menubg.js`:
  'day' / 'night' / 'time', beim Bildtausch `BG_VER` hochzählen), auf Inhaltsseiten dunkler.
- Neue Seiten/Popups **immer in diesem Stil** – nichts Eigenes erfinden.
- **Einzelseiten** `privacy.html` und `howto.html` (How to play, Link unten links im Home) teilen `css/page.css`:
  weiss, schwarze Schrift, Titel Permanent Marker, Leiste oben. Neue Seiten in `tools/vercel-static.mjs` eintragen.

## Fahrer und Board

Die aktiven Modelle liegen unter `assets/models/rider_skater.glb` und `assets/models/skateboard.glb`. `js/player.js` steuert Physik, Posen und Grabs. `js/skateboard.js` lädt das Board und setzt Deckkontakt, Push-Fuss und Boardflips um. Am Sturz löst sich das Board vom Fahrer.

## Skater-Modell clean (Dez 2026)

- In der Maske von `rider_skater.glb` liegen Haare, Brauen und Augen in der **Jacken-Zone**. `hairShader`
  (player.js, cfg `hair` in `RIDER_MODELS`) trennt das aus der Ruhelage: Mützenrand waagrecht (`brim`), Haare
  in fester Haarfarbe, Haaransatz seitlich/hinten als glatte Linie, Augen = Original-Bemalung, Brauen = Haarfarbe.
  Handgelenk (`wrist`, quer zum Unterarm) und Hosensaum (`hem`) als gerade Kanten statt Zacken pro Dreieck.

## Neue Kleidung (Wunsch des Besitzers)

- Neue Kleidungsstücke bekommen eine **eigene Form**, nicht die Grundform der
  Basis-Kleider (z. B. Baggy-Hose, Oversize-Jacke). Umsetzung im Vertex-Shader
  des Fahrers (`player.js`, Muster-Nummer = `kind` in `outfit.js`).
- Die Verschiebung nur aus der Lage berechnen (Rumpf-, Arm-, Beinachse), **nie
  aus der Normale**: an Nähten liegen Punkte doppelt, sonst reisst das Modell auf.
- Immer **clean**: keine Löcher, keine Fäden an Handgelenk/Saum, Übergang
  Jacke ↔ Hose weich. Prüfen mit Bildern von vorne, schräg und hinten.


## Betrieb

- **Home in einer Crew** (Wunsch des Besitzers): statt Solo | Multiplayer nur EINE Moduskarte «Crew» (gleicher
  Stil, `hm-mode__btn--crew`, nur «Crew» + «3 riders · …», keine Profilbilder und kein «Join» (Wunsch des Besitzers)) –
  man fährt nur mit der Crew (`home-cards.js` paintCrew).
- **Crew statt Party:** Freunde lädt man in der Freundesliste mit „+ Crew" ein,
  jeder fährt über Drop in seinen Park selbst, gleicher Park = zusammen.
  Logik in `js/party.js` (Tabelle `party_sessions`/`party_invites`, Realtime-Kanal
  `party:<id>`), Home-Karte + Einladungs-Popup in `js/crew-ui.js`, Freunde-Popup
  mit Tabs Friends/Requests/Invites in `js/friends-ui.js` (Invites zeigt auch «Sent invites» mit Cancel →
  `party.cancelInvite`, letzte Einladung ohne Crew schliesst die Crew). Der alte Party-Tab ist
  weg (`party-ui.js` nur noch Rest). Live-Hinweise (Einladung, Anfrage) laufen
  über den `online`-Kanal: `auth.ping(to, kind)` / `auth.onPing(fn)`.
- **Online-Fahrer** (`js/remote.js`): Pause = Material-Tausch gegen vorkompilierte
  durchsichtige Kopien – nie `transparent` umschalten (Shader neu → Ruckeln).
- **Leistung (Ziel des Besitzers ~100 FPS):** F3 im Spiel = Leistungs-Anzeige (`js/perfhud.js`: FPS, ms,
  langsamste 5 %, Logik vs. Zeichnen, GPU-Zeit falls verfügbar, Draws/Dreiecke; Tasten 1–6 schalten Himmel,
  Schatten, Schnee, Bäume/Deko, Bildeffekte, halbe Auflösung, 7 Gelände aus; B = automatischer Test mit Tabelle). Viele gleiche Objekte (Bäume, Lämpchen)
  immer als InstancedMesh **in Abschnitten** (`chunkedInstances` in sunsethills.js, 120 m), sonst wird die ganze
  Strecke jedes Bild gezeichnet (Kamera und Schatten). Logik braucht ~1 ms/Bild – Bremse ist das Zeichnen.
  Collider (Kicker, Boxen …) bekommen ein Raster für senkrechte Bodenstrahlen (`js/fastray.js`,
  `accelerateCollider` in park.js, ~60× schneller, gleiche Treffer). Tonwerte + Farbstimmung in EINEM
  Durchgang (post.js). Durchsichtige DoubleSide-Materialien bekommen `forceSinglePass` (main.js), sonst
  stellt Three.js jedes Bild den Shader neu ein. `scrollfade.js` reagiert nur auf Listen-Änderungen (HUD
  ändert jedes Bild Klassen). Pro Bild keine neuen Objekte anlegen (Speicher-Aufräumen = Ruckler).
  Vorwärmen (`warmPark` in main.js) zeichnet alles einmal: auch Partikel/Sprites, alle LOD-Stufen und den
  Schatten-Durchgang – sonst lädt/übersetzt die Grafikkarte erst beim ersten Auftauchen (Ruckler).
  Gemessen beim Besitzer (Laptop, 60-Hz-Bildschirm): GPU ~9 ms, 58 FPS = Bildschirm-Grenze.
  **Dynamische Auflösung** (`js/dynres.js`, Ziel konstant 60 FPS): misst Bildzeit + GPU-Zeit (Timer-Query, nur EINE
  gleichzeitig – perfhud liest sie von dort), unter 60 FPS mit bremsender GPU wird die Szene intern in 10-%-Schritten
  kleiner gerechnet (bis 60 %, `post.setScale` – nur die Zwischenbilder, Canvas bleibt → kein schwarzes Aufblitzen),
  mit Luft wieder hoch. Nur beim Fahren. F3 zeigt «render scale».
  Weitere Regeln: Statische Park-Äste werden nach dem Bauen eingefroren (`matrixWorldAutoUpdate = false`, park.js –
  Lift, Dorf, Lampenlicht ausgenommen). Viele gleiche Dinge nie als einzelne Sprites/Meshes: Berg-Nebel = 1 Mesh pro
  Schicht, Flutlicht-Leuchten = 1 Points, Kicker-Fähnchen gemerged. Polarlichter: Rauschen nur wo das Band sichtbar
  ist (`fbm3`). Uhren im Home ruhen beim Fahren (body-Klasse `is-ingame`).
  Gleichmässige Bildzeit (`paceDt` in main.js): Bildzeiten nahe am Bildschirm-Takt werden genau auf den Takt gesetzt
  (Median der letzten 31 Bilder), Rest wird mit max. 0.3 ms/Bild ausgeglichen – kein Mikro-Ruckeln. Renderer ohne
  `antialias` (Bild läuft über das Zwischenbild ohne MSAA, Canvas-MSAA kostete nur Bandbreite). CSS-Animationen beim
  Fahren nur mit `transform`/`opacity` (Equalizer der Lodge: scaleY statt height – height = Layout jedes Bild).
  Schatten auf Performance jedes Bild (`shadowEvery` 1): «jedes 2. Bild» gab abwechselnd schwere/leichte Bilder = Ruckeln.
- **Leistung schwache Geräte:** Kein `backdrop-filter` über dem 3D-Bild im Spiel
  (teuer, flackerte schwarz). Auf Grafik Low ist er überall aus (`html.q-low`).
  Park im Menü nicht bauen (erst in `onStartGame`, hinter dem Ladebildschirm).
- **Three.js liegt im Spiel** (`js/vendor/three-0.160.0/`: `build/three.module.js` + die benutzten
  `examples/jsm`-Module mit Abhängigkeiten, 1.6 MB, Lizenz dabei). Importmap in `index.html`,
  `onboarding.html`, `l3vin201/index.html` zeigt auf `/js/vendor/three-0.160.0/…`. Grund: jsDelivr
  lieferte Three.js ohne CORS-Header → Browser blockt, Spiel hängt im Ladebildschirm. Neues
  `three/addons/…`-Modul nutzen = Datei (und ihre relativen Importe) aus npm three@0.160.0 dazukopieren.
  **Ausweich-Laden** (`index.html`, Inline-Skript vor dem Spiel): testet per HEAD (CORS) nacheinander eigener
  Server → jsDelivr → unpkg, setzt dann die Importmap und lädt erst danach `js/main.js` (kein statisches
  `<script type=module>` mehr; `?v=` steht im Inline-Skript). Beim Besitzer scheiterte erst jsDelivr (CORS),
  dann der eigene Server (Vercel-Firewall «challenge», `x-vercel-mitigated`) – so reicht eine Quelle.
- **Hotfixes:** keinen eigenen Zweig pro Hotfix anlegen (Wunsch des Besitzers) – den
  Arbeitszweig auf `origin/main` bringen und von dort den PR auf `main` machen.
- **Nach Hotfixes direkt auf `main`:** vor dem nächsten PR auf `dev` zuerst
  `origin/main` in den Arbeitszweig mergen (sonst fehlt der Hotfix auf `dev`).
- **Prüfen:** JS-Dateien mit `node --check` als `.mjs` prüfen (als `.js` übersieht
  es Fehler). Browser-Tests mit Playwright und Testdaten (Supabase gemockt), nie
  echte Datenbank-Schreibzugriffe. Bilder dem Besitzer schicken.
- **Item-Codes** (z. B. Freischalt-Codes) nie ins Repo schreiben, nur im Chat geben.
- Force-Push geht nicht (wird blockiert): nur normale Pushes, Zweig bei Bedarf
  neu von `origin/dev` bzw. `origin/main` aufsetzen.
- **Crew nur zu zweit:** allein = keine Crew; Einladen erstellt die Crew erst,
  wenn jemand annimmt; wer allein übrig bleibt, ist automatisch raus (`party.isCrew`).
- **Crew-Chat/Activity:** live per Broadcast `chat` im Crew-Kanal, gespeichert in
  `crew_messages`; Score-Battle (`js/crew-game.js`, Broadcast `cg`), Ergebnisse in
  `crew_battle_results`. Steht alles in der Lodge.
- **Online-Status mit Aktivität:** `auth.setActivity({ act, park, crew })` im
  `online`-Kanal (Presence), Freundesliste zeigt „In menu / Riding X · in a crew“.

## Skate-Gefühl (Dez 2026, Wunsch des Besitzers, Ideen aus Skate-Spielen, kein Nachbau)

- **Stürze = Ragdoll** (`js/ragdoll.js`, Dez 2026 gestrafft: Wirbelsäule steif, Knie/Füsse/Hände nie im Körper,
  Muskel-Spannung `tone` am Anfang, innere Dämpfung, kleiner Start-Stoss): 16 Verlet-Punkte mit Gelenkgrenzen, prallen am echten Boden
  ab (`player.groundAt`), Knie/Ellbogen bleiben Scharniere. Das Brett fliegt eigenständig weiter, rollt
  auf den Rädern, rutscht auf dem Rücken. Danach steht man dort auf, wo man liegt (kein Zurücksetzen).
- **Sturz-Reflexe** (`_reflex` in ragdoll.js, Dez 2026): Beine tragen anfangs noch (kein Zusammensacken), Knie ziehen
  unter den Körper, Hände greifen nach vorne-unten (abfangen), Knie nur nach vorne / Ellbogen nur nach hinten.
  Muskel-Kräfte immer über `_inner` (Gegenkraft auf den ganzen Körper) – sonst zieht ein Reflex den Körper zu Boden.
  Nach vorne: Füsse behalten 85 % Tempo, leichte Drehung über eine Schulter (abrollen statt Bauchklatscher).
- **Tempo realistisch (Wunsch des Besitzers):** Anzeige = echte km/h (früher ×1.2). Anschieben: ein Tritt ≈ 1.2 m/s,
  Anschieben bis ~22 km/h (`skatePushMax` 6.2), bergab etwas langsamer (`drag` 0.0054, `rollFriction` 0.018).
- **Gehen mit Board** (Wunsch des Besitzers, Dez 2026, Taste **G** / L3, Zustand `walk`, `_stepOff`/`_stepOn`/
  `_updateWalk`/`_updateWalkVisual` in player.js): Absteigen = Tail drücken, Board springt unter den rechten Arm,
  man läuft mit dem Schwung aus. W gehen, Shift rennen, S zurück, Stufen bis 45 cm. G = Board vorne ablegen und
  draufstehen, Lauftempo bleibt. `rig.walkBlend` schaltet `placeBoard` und `boardUpperBody` aus. Test: `skatewalk`.
  Online-Fahrer/Replays sehen das Tragen: die 4 reservierten Pose-Plätze (`riderPoseJoints`, je 7 Zahlen) tragen
  Platz 0 = Körper-Drehung + `walkBlend`, Platz 1 = Board-Lage (`captureRig`/`applyCarry` in remote.js, ghost.js);
  alte Clients überspringen sie. Handy: Knopf «Board» oben (touch.js, `data-tap="carry"`).
- **Keine Markierung/Startpunkt** (Entscheid des Besitzers: keine Open World, feste Parks).
- **Line** (`tricks.js`): Tricks zählen sofort, dazu sammelt die Line (×1, jeder weitere Trick +0.5,
  max ×6). 3.2 s am Boden ohne Trick = Line-Bonus gebucht (Manual hält sie). Sturz/Respawn = nur der
  Bonus weg.
- **HUD** (`hud.js`, `css/hudx.css`): unten links Trick-Verlauf der Line (alte grau, aktueller gross mit
  Wertung), darunter Ring = Restzeit der Line mit Multiplikator. Oben links drei Aufgaben
  (`js/goals.js`, pro Park im Browser gespeichert). Oben Mitte Spot-Name (angekommen gross).
- **Gesten** (`js/gesture.js`): linke Maus ziehen / rechter Stick: runter = laden, hoch = Ollie,
  oben-links/-rechts = Kickflip/Heelflip, seitlich und zurück = Shove-it, Halbkreis links/rechts =
  360 Flip/Varial. Tasten bleiben. Umschauen am Controller: rechten Stick drücken + bewegen.
- **Realistischer (Wunsch des Besitzers):** Backflips nur mit viel Airtime (`skateBodyFlipMax` 5, Drehung nur im
  Absprung-Fenster `skateBodyFlipWindow`), Spins max 6 rad/s. «Too hard» seltener: Landehilfe an Kanten (bis 30 cm
  unter der Oberkante kommt man noch drauf, `_featureWalls`), Wand-Sturz ab 8.5 m/s (Luft +2.5), Landung ab 9.5 m/s.
- **Haltung:** Knie klar gebeugt, Arme locker vom Körper, in der Kurve kippt der Oberkörper über
  Zehen/Fersen (`TURN_LEAN`). Grinds bremsen wenig (`skateRailFriction` 0.55).

## Spiel und Daten

- Nutze `tools/testdriver/drive.js` mit `skatepush`, `skateollie`, `skateflip`, `skaterail`, `skateledge`, `skateledgehit`, `skatecruise`, `skateline` (HUD/Line), `skatebail` oder `skatebailair` (Ragdoll), `skatewalk` (Board tragen), `skatebackflip` (H, HOLD: Flip-Tempo), `skateqp` (Quarterpipe unten, SPEED=8 = Air, OUT=1 = Ollie out), `skatestairs` (Seven Stair, D/LANE), `skatehill` (ganze Line, T/LANE), `skaterail` mit D/LANE/SPEED/JT für jede Rail. Alle Szenen: `LINE=gapyard`, `SEQ` (eigene Eingaben), `AFTER` (Prüfung am Ende), Kamera `w:x,h,d,lx,lh,ld` (feste Kamera in der Map), `HIDEUI=1` (Bilder ohne HUD, z. B. Park-Vorschau).
- Beim Hop auf Rail oder Ledge sind Flips, Grabs und Grind-Wechsel möglich. Ein Absprung von der Rail erfolgt an der Endkante.
- Für gespeicherte Outfits und Shop-Artikel bleibt der vorhandene Deck-Schlüssel `skis` gültig. Reservierte Felder in der Multiplayer-Pose erhalten die Kompatibilität mit bestehenden Aufnahmen.
- Die Produktionssperre in `js/gate.js` prüft über `api/entry.mjs`, ob das angemeldete Konto in `public.admins` steht. Die Vorschau bleibt lokal und auf Vercel offen.
- Für einen manuellen Datenreset mit erhaltenen Admin-Konten siehe `supabase/RESET.md`.

## Als Nächstes (Wunsch des Besitzers)

- **Grosses Physik-Update.** Vor dem Umsetzen mit dem Besitzer planen, was genau
  (Fahrgefühl, Tempo, Kurven, Sprünge, Landungen, Rails …), dann mit dem Test-Fahrer prüfen.
