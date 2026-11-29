# STEEZERS – Hinweise für Claude

Arbeitsweise, Sprache und Kosten-Regeln stehen in der Aufgabe des Besitzers;
hier steht, was für alle Sitzungen gilt.

## Maps: allgemein

- Jede Map wird zuerst mit dem Besitzer geplant (grober Plan von ihm, dann
  umsetzen). Nicht selber eine ganze Map erfinden.
- Cork7 ist nur Inspiration, nie nachbauen.
- Prüfen: mit dem Test-Fahrer (keine Stürze, alle Rails rasten ein) UND mit
  Bildern aus mehreren Blickwinkeln, bevor ich es als fertig melde.

## Maps: Neubau (Entscheid des Besitzers, Nov 2026)

Alle alten Maps (Timberline, Skyline, Glasshouse, Shape Lab) und ihre Technik
(Wald/Bäume, Skihalle, Bauminseln, Decks, Banks, Kugeln, Steilstücke,
Gelände-Kicker, Lane-Schilder, Dorf-/Contest-/Festival-Deko) sind gelöscht.
Geblieben: **Kicker (Modell), Rails, Boxen, Tubes** – die Formen sind abgenommen.
Lift, Start/Ziel-Gebäude und Bergen-Band in `park.js`/`lift.js` sind noch im Code,
werden vom offenen Berg aber nicht mehr gebraucht (er zeichnet sein Gelände selbst);
sie fliegen raus, sobald der Besitzer es freigibt. Neue Maps und neue Technik
werden mit dem Besitzer geplant und neu gebaut.

**Jede Map ist anders (Regel des Besitzers):** kein festes Schema für alle Maps –
nicht immer drei Lines, nicht immer Kicker, nicht immer gleicher Flow, gleiche
Bäume, Umgebung, Breite oder Steilheit. Jede Map wird so, wie sie sein muss.
**Jede Map hat eine eigene Datei** in `js/maps/` (`openberg.js`);
Bausteine (Kicker-Grössen, Rails, Boxen, Pillows …) in `js/maps/parts.js`,
`lines.js` sammelt nur noch (`LINES`, Stimmungen, Auswahl).
Eigenes Gelände: `terrain: (def) => ({ slope(d), height(u, d), decor(ctx),
snowMaterial(bump), segX, rockFaces })` in der Map-Datei, park.js ruft das auf
(sonst das alte Pistenband).

**Offener Berg** (id `openberg`, einzige Map, Nov 2026): Aurora Hills ist gelöscht.
Die Karte ist kein Band mehr, sondern ein ganzer Berg mit Skidorf (Details im Abschnitt
«Open World» am Ende dieser Datei). `js/maps/sunsethills.js`, `js/city.js`, `js/town.js`
und `js/gate.js` sind entfernt; der Himmel-Shader mit Polarlichtern lebt in `js/main.js`,
die Stimmung `aurora` in `js/lines.js`.
Multiplayer-Worker (`multiplayer/worker.mjs`) kennt nur noch `openberg` (muss neu deployt werden).

**Community-Parks und der Park-Builder sind gelöscht** (Entscheid des Besitzers,
Nov 2026): `js/parkbuilder.js`, `js/builder-ui.js`, `js/parks-ui.js`,
`js/park-picker.js`, `js/parkpreview.js`, `js/parkphoto.js`, `js/featuredraw.js`
und `js/party-ui.js` sind weg, ebenso Builder-/Community-Seite, Park-Auswahl und
der Party-Tab. Es gibt nur noch den offenen Berg; `lineById` fällt für alte
Park-IDs auf ihn zurück. **Die Supabase-Tabellen der Community-Parks bleiben
stehen** (nichts löschen/umbenennen) – der Code liest und schreibt sie einfach
nicht mehr. `path`, `tight`, `stairs`/`handrail`, `wallride`, `liftGap` sind
noch als Bausteine im Code (Old-Town-Technik), `js/town.js` ist gelöscht.

## Kicker: Form ist fix (Entscheid des Besitzers)

Die Kicker kommen aus `assets/models/kicker.glb` (Modell des Besitzers) und
sind so abgenommen. Die **Form** von Absprung und Hügel nie mehr ändern, ausser
der Besitzer bestätigt es ausdrücklich. Ohne Rückfrage erlaubt sind nur
Grösse, Breite und Länge (z. B. pro Kicker skalieren, Tisch/Landung länger).

## Shapes immer gekantet (Wunsch des Besitzers)

Alle gebauten Schnee-Shapes (Kicker-Hügel, Erhöhungen für Rails/Tubes, Decks
usw.) sind **schön gekantet**: steile Seitenwände, scharfe Kante oben, kein
langer weicher Auslauf nach aussen. Breite: etwas breiter als das Feature
darauf, nicht viel mehr. Erhöhungen: `deck(…, { sharp: true, noFence: true })`.

## Arbeitsablauf (Wunsch des Besitzers)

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
- **Home:** Rider vor dem sonnigen Skigebiet. Rechts oben eine kompakte Saison-
  oder Newskarte, darunter Wochen-Challenge und Tages-Shop nebeneinander.
  Rechts unten die anthrazitfarbenen Moduskarten mit Petrol für Solo und Violett
  für Multiplayer. **Drop in** öffnet die Skikarte und bleibt schneeweiss.
  Unten links klein Privacy · How to play.
- Seiten wie in den Entwürfen: Seitenkopf `.pg-hd` (grosser Titel + Untertitel).
  Locker: Bühne links (Ski/Snowboard, Outfits), rechts Rider|Gear, Teile als
  Reiter, Farben darunter. Shop: grosses Set mit Fahrer, Today, alle Teile.
  Rankings: Parks als Reiter, Podest, Liste, rechts Weekly rewards.
  Replays: zwei Spalten, Bild links. News: links grosser Beitrag, rechts Liste.
  Pause: links Knöpfe untereinander, rechts „This run“. Ergebnis: Fahrer vor der Wand.
- **Lodge** (Neudesign des Besitzers, `js/lodge.js`, `js/music-ui.js`, `css/lodge.css`, Crew-Inhalt aus
  `js/crew-ui.js`): **überall dasselbe Gerät** – unten die Player-Leiste (Cover mit Equalizer, Titel, Künstler,
  Fortschritt, Play/Weiter; Home unten links über «Privacy · How to play», Fahren/Pause unten rechts, Handy
  beim Fahren oben rechts). Klick auf die Leiste öffnet darüber das Panel: **allein** = grosser Musik-Player
  (Cover, Spulen, Zurück/Play/Weiter, Lautstärke – keine Songliste); Panel hat eine feste Höhe, gleich für alle Reiter; **Crew** = Reiter Music · Chat · Crew (Chat zeigt
  auch die Activity-Meldungen); **Multiplayer** (öffentlicher Park) = Music · Chat · Players. Öffentlicher Chat
  läuft über den Multiplayer-Server (`worker.mjs`: `chat` für Park-Fahrer, 1/s) – Worker muss neu deployt werden.
  Ungelesene Nachrichten als rote Zahl an der Leiste. T beim Fahren öffnet den Chat. Popups schliessen sich
  gegenseitig (Event `steezers:popup`).
- **Menü-Fahrer** (`js/avatar.js`, Wunsch des Besitzers: aufrecht, nicht eingeknickt): Kürzung `torsoK`/`armK`
  bleibt, Kamera und Stand wie gehabt; nur Beine gestreckt (`STAND_CROUCH` −0.13 hebt die Skischuh-Grundbeugung auf),
  Oberkörper gerade, Stock-Arm gestreckt (`lsz` −0.34, `lel` 0.15), Stöcke ~10° zur Seite (`POLE_TILT` 0.17).
- Menü-Hintergrund: immer `assets/bg/default/home.jpg` (gemaltes Skigebiet mit
  Lifthütte und Nachmittagslicht; `BG_MODE` in `js/menubg.js`:
  'day' / 'night' / 'time', beim Bildtausch `BG_VER` hochzählen), auf Inhaltsseiten dunkler.
- Neue Seiten/Popups **immer in diesem Stil** – nichts Eigenes erfinden.

## Fahrer-Modell (Nov 2026)

- **Snowbound** (`assets/models/rider_snowbound.glb`, Modell des Besitzers aus Meshy):
  Skelett selbst gebaut (`tools/blender/rig_rider.py`, Blender als Python-Modul,
  Mixamo-Namen, Gewichte nach Lage + Bemalung), Textur ausgeblutet
  (`tools/meshy/bleed_texture.py`), dann `repack_color.py` + `quantize.py`, zuletzt
  Maske `tools/meshy/build_mask_snowbound.py` (ändert auch die Textur im GLB).
  Optionen in `RIDER_MODELS`: `noFit` (keine Baggy-Verformung – der Schnitt ist im
  Modell), `shadeMin`, `vertexSlots` (Farbzone pro Punkt, keine Sprenkel).
- **Arctic** (`assets/models/rider_arctic.glb`, Nov 2026, aktuell im Spiel): Meshy-Modell
  des Besitzers **mit Meshy-Skelett** (kein eigenes Riggen nötig): `bleed_texture.py` →
  `repack_color.py` → `quantize.py` → `GOG=1.42 HELM=1.45 HELMB=1.53 WRIST=0.80 build_mask_snowbound.py` (Modell 1.70 m) → `fix_arm_weights.py`. `wristY` im Shader: gerade Grenze Fäustling/Ärmel.
  `armMinK` 0.35 (Arme nah am Körper). Danach `fix_arm_weights.py`: Jacken-Seiten hängen im Meshy-Skelett an den Armen (Jacke wurde in der Mitte schmal wie eine Frauenjacke) → alles innen ausserhalb der gemessenen Ärmeldicke (je Stelle am Arm, ~5–10 cm) auf den Rumpf; Arme beim Fahren locker am Körper (`RIDE_POSE` sz 0.13, el 0.42), Oberkörper und Arme etwas kürzer (`torsoK` 0.92, `armK` 0.92 in `RIDER_MODELS`: Gelenk-Abstände kürzer + Knochen gestaucht), `legSpread` 0 + `hipWiden` 0.04 (Beine fast senkrecht, Hosenbeine berühren sich unten nicht). Ski 1.61 m
  (`SKI_LEN_K`, Spitze etwa auf Kopfhöhe).
- **Schultern rund** (Wunsch des Besitzers, von hinten waren sie eckig): `shoulderShader` (player.js, Option
  `shoulder` in `RIDER_MODELS` Arctic) senkt Jacke + Kragen nach aussen zunehmend (bis 5.2 cm, lange weiche Übergänge – kein Einknick, vom Kragen schräg
  abfallend) und rundet die Ecke ab – nur aus der Lage (Ruhestellung), Nähte bleiben zu. Stärker (7 cm) war zu viel.
- **Kopf pro Bildpunkt** (`headZones` in `RIDER_MODELS`, `headZonesShader`): Helm, Brillenband,
  Glas, Gesicht, Nacken/Haaransatz (→ Helmrand) und Kragen aus Bemalung + Lage – glatte Grenzen
  statt Zacken pro Dreieck. Höhen für Arctic: top 1.585, band 1.43, hair 1.488.
- **Kein Baggy-Schalter mehr** (Wunsch des Besitzers): im Locker ist alles normal geschnitten
  (`jacketCut`/`pantsCut` bleiben nur in alten Outfits stehen, `slotFit` immer 0). Baggy sind nur
  bestimmte Shop-Teile mit festem Schnitt: Jacke L3vin201 (8), Park Rat (11); Hose L3vin201 (8),
  Park Rat (11), Kitty Lounge (13). Form für Arctic: `fitGeoShader` (glatt, ohne Falten, nur aus
  der Lage: Bein-/Rumpf-/Armachse, `fitGeo` in `RIDER_MODELS`).
- **Start-Outfit** (Wunsch des Besitzers): Schwarz-Weiss, viel Weiss – Jacke `snow` mit Muster
  `chevron` (kind 14: Schultern schwarz, Spitze auf der Brust, helle Trennlinie), Hose
  und Helm weiss, Kragen/Fäustlinge schwarz.
- **Muster im Locker** (Wunsch des Besitzers): nur noch das Start-Muster `chevron` (Jacke) und `solid`
  (Hose); alle anderen normalen Muster sind entfernt, es bleiben die exklusiven Shop-Teile.
- Altes Modell `rider_sentinel.glb` und `rider_snowbound.glb` bleiben als Ersatz im Ordner.

## Neue Kleidung (Wunsch des Besitzers)

- Neue Kleidungsstücke bekommen eine **eigene Form**, nicht die Grundform der
  Basis-Kleider (z. B. Baggy-Hose, Oversize-Jacke). Umsetzung im Vertex-Shader
  des Fahrers (`player.js`, Muster-Nummer = `kind` in `outfit.js`).
- Die Verschiebung nur aus der Lage berechnen (Rumpf-, Arm-, Beinachse), **nie
  aus der Normale**: an Nähten liegen Punkte doppelt, sonst reisst das Modell auf.
- Immer **clean**: keine Löcher, keine Fäden an Handgelenk/Saum, Übergang
  Jacke ↔ Hose weich. Prüfen mit Bildern von vorne, schräg und hinten.


## Stand & Erfahrungen (für neue Sitzungen)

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
  immer als InstancedMesh **in Abschnitten** (120 m, siehe `js/world/forest.js`), sonst wird die ganze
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
- **Fahrer-Darstellung (Wunsch des Besitzers):** locker und lebendig wie ein
  Freestyler, nie wie ein Rennfahrer. Arme/Oberkörper federn weicher nach (Trägheit
  in `_blendPose`, bleibt so), aufrechte Freestyle-Haltung (`RIDE_POSE`,
  `SKI_LEAN_VIS`), in der Luft Arme locker (nicht steif anziehen, nicht hochreissen).
  Seit dem neuen Fahrer (Nov 2026): aufrecht, Knie nur leicht gebeugt (`rideCrouch` 0.2),
  Arme locker eng am Körper, Stöcke schräg nach hinten (Vorlage des Besitzers).
  Hocke (W, Vorlage des Besitzers): nur leicht in die Knie (`TUCK_CROUCH` 0.3, Stöcke aussen an den Beinen vorbei `TUCK_PSPLAY` 0.5 – V egal), Pop laden ebenfalls nur halb (`POP_CROUCH` 0.45), nur der Oberkörper ist neu: vor mit rundem Rücken (`lean` 0.62), Hände vor dem Körper auf den Knien (`lsx` 0.62, `lsz` ±0.26 nach innen, `lel` 0.55; `rig.armFree` hebt dafür die Jacken-Abstand-Regel `armMin` auf). Landung unverändert.
  Landung (Wunsch des Besitzers, nicht übertreiben): Knie am Boden höchstens `crouch` 0.7 (Grenze in `_blendPose`,
  ausser Pop laden), Arme sacken kaum nach, Oberkörper geht etwas ein, Ski gehen auseinander (`stance`).
  Pop laden: Arme nur leicht vor, Ski bleiben zusammen; nur mit A/D (Eindrehen) gehen die Ski leicht auseinander (`stance` +0.06, beim Pop `_popSpread` 0.4), Arme nur angedeutet (45 %).
  Pop loslassen (Wunsch des Besitzers): explosiv strecken (`_popExt`: Hocke bis −0.05, in der Luft kurz schnellere
  Haltungs-Feder `popRate` bis 34, Abklingen 4.2/s), Arme gehen etwas vom Körper weg zur Seite (`lsz` ±0.58), bleiben
  aber unten (`lsx` 0.24). Test-Fahrer-Szene `popjump`.
  Weniger robotisch (Wunsch des Besitzers): Pop laden etwas tiefer (`POP_CROUCH` 0.58), Hände an der Hüfte nah am Körper (`lsz` ±0.24, `lsx` 0.17); Unterarme hängen immer nach unten, Hände zeigen zum Boden (`FOREARM_DOWN` 0.8: Ellbogen-z dreht das Abspreizen der Schulter zurück, Grab-IK setzt es auf 0); Luft: Knie fast gestreckt, nur minimal gebeugt (`crouch` 0.2→0.1, `tuckLegs` ~0.08, auch im Spin; Strecken nach dem Pop klingt mit 5.5/s ab);
  aus der Hocke lösen sich die Hände weich von den Knien (`tuckArm = tuck·(1−charge)`). Drehen in der Luft: Oberarme weiter
  aussen (`lsz` ±0.78), Ellbogen gebeugt (`lel` 0.95) → Unterarme vorne-unten, nicht aussen; Kopf deutlich in die
  Drehrichtung (`_poseSpin·0.12`, max 0.85). Landung etwas tiefer (Grenze `crouch` 0.7). Szene `tuckpop`.
  Switch: Ski leicht versetzt (`SWITCH_LEAD` 0.15, der Ski auf der Blickseite führt), Blick über die Schulter.
- **Luft ohne Eingabe** (Wunsch des Besitzers, clean): der Spin läuft zuerst normal aus, dann
  dreht er langsam (`SPIN_ALIGN_MAX` 1.8 rad/s) auf die NÄCHSTE saubere Stellung (Vielfache von
  180°, unter 90° zurück). Flip richtet sich wie bisher auf. Landung schräg: am Boden ruhig
  ausdrehen, knapp überdreht zurück statt weiter (`LAND_BACK`). Kopf schaut in die Landung.
- **Drehen fliessend** (Wunsch des Besitzers, «ineinander verflossen»): Spin läuft weich an (`spinAccel` 48),
  runder Schub bis 1.12 × Tempo (`spinBoostK`, sin²-Bogen, keine Stufen). Loslassen: kein harter Stopp mehr –
  läuft mit Schwung aus (`SPIN_RELEASE_DECEL` 15, Bremskurve √(2·a·Rest)) bis in die Stellung, wo er natürlich
  anhält; mit Schwung nie rückwärts, nie näher als sanft erreichbar.
- **Spin-Boost + Speed effects** (Wunsch des Besitzers): Schub siehe oben. Genau beim Hochschnellen (nur bei echten Sprüngen: Kicker oder > 1.5 m über dem Boden, nie bei Hüpfern am Boden) setzt der Fahrer
  `fxKick`, die Kamera macht einen Weitwinkel-Stoss (`FOV_KICK` 7.5, Spitze ~6°, schnell auf, hält in der Luft,
  in den letzten ~0.45 s vor dem Boden (Zeit bis Boden aus Höhe/Fallgeschwindigkeit) weich zurück, am Boden sofort normal).
  Schalter «Speed effects» in den Einstellungen (Camera, `speedFx`, Standard an).
- **Grabs (Wunsch des Besitzers, 5 Stück):** Mute, Japan, **Truck Driver** (Slot `safety`: beide Hände an
  beiden Spitzen, zweite Hand über `second` → Arm-IK), **Blunt** (Slot `tail`: Hand ganz hinten am Ski-Ende,
  Ski fast senkrecht neben dem Körper), **Iron Cross** (X in der Mitte an der Bindung: linker Fuss höher, sein Ski geht über den rechten Schuh; `yaw` −55). Die Slot-Namen
  bleiben (gespeicherte Tasten, Replays), nur Pose und Name sind neu. Snowboard-Grabs unverändert.
  Test-Fahrer-Szene `grabpose` (GRAB=…).
- **Punktesystem (neu, Wunsch des Besitzers, `js/tricks.js`):** kein Streak/Combo-Topf mehr – jeder Trick
  zählt sofort. Punkte ~10× höher (Top-Run Aurora ~200–400k). Zählt: Drehung/Flip/Off-Axis, Grab (Art: Truck
  Driver/Blunt/Cross mehr wert, Haltedauer, Wechsel, Double, im Spin), Amplitude (Höhe + Weite als Faktor bis
  +60 %, «Big air»), Airtime, Late Spin, Switch, «Both ways», «Sweet spot» (steil gelandet), Abwechslung (Repeat
  weniger). Landung (Wunsch des Besitzers, keine Wörter wie Perfect/Sketchy): Trick-Punkte weiss, darunter
  **grün** «+X Clean landing» (vorwärts/switch, +10/20 %) oder **rot** «−X Grund» (−30/−60/−80 %, nie alles; over-/under-rotated,
  backseat, nose heavy, hard, flat landing; Daten aus `_land` in player.js). **Live:** `tricks.livePoints(player)`,
  das HUD zählt die Punkte in der Luft hoch. Tricks am Boden (Butter, Hüpfer < `airMinTime` 0.8 s) geben nichts. Ziel: Clean run
  +5000, Variety. Sturz und Respawn: keine Minuspunkte (nur der Sprung zählt nicht). **XP/Steez = Punkte ÷ `SCORE_SCALE` (10)** → Wirtschaft gleich. DB-Grenzen
  (Wochenliste, Profil-Bestwerte) 10 Mio: `supabase/score_limit.sql` (vom Besitzer auszuführen).
- **Replay-Kamera «Gameplay»** (Wunsch des Besitzers): das Replay nimmt pro Bild die echte Spielkamera
  mit auf (Position, Drehung, Bildwinkel; `record(dt, camera)` nach `chase.update`) und spielt sie genau
  so ab. Ghost-Replays ohne Kameraaufnahme fallen auf «Follow» zurück.
- **Sturz → Aufstehen** (Wunsch des Besitzers): kein Abblenden. Nach `crashTime` steht er im selben
  Bild auf (`recover`, `_getUp` blendet Liegelage → Fahrhaltung in `GETUP_T` 0.8 s, Ski gleiten vom
  Liegeplatz an die Füsse), fährt mit dem Rest-Tempo weiter, mindestens `GETUP_SPEED` 7 m/s.
- **Rails:** Einrasten nur über der Rail (Rail 0.42 m, Tube 0.62 m), Rest gleitet als
  Feder, kein Vorschieben auf den Anfang, am Ende ohne Sprungtaste kein Stoss.
- **Test-Fahrer:** die Szenen in `tools/testdriver/drive.js` zeigen jetzt auf den offenen
  Berg; alte Szenen für gelöschte Maps (Test Run, Sky Ridge, City Air, Sunset Hills) sind weg.
- **Ghost/Replay:** gespeicherte Best Runs, die nicht mehr zum Park passen, gelten als
  veraltet und werden vom nächsten Run ersetzt (`stale` in `js/ghost.js`). Im offenen
  Berg gibt es kein Ziel – Replays werden zu Clips (siehe Auftrag des Besitzers).

## Als Nächstes (Wunsch des Besitzers)

- **Grosses Physik-Update.** Vor dem Umsetzen mit dem Besitzer planen, was genau
  (Fahrgefühl, Tempo, Kurven, Sprünge, Landungen, Rails …), dann mit dem Test-Fahrer prüfen.

## Open World (offener Berg)

**Ziel:** STEEZERS ist ein offener Berg statt einzelner Bänder. Einzige Map `openberg`
(`js/maps/openberg.js`), kein `testOnly` mehr, keine Park-Auswahl: Play / Drop in startet
im Skidorf.

**Entscheide (mit dem Besitzer abgestimmt bzw. festgelegt):**
- Koordinaten bleiben: `d = -pos.z`, der Berg wächst mit steigendem `d`, Gipfel bei
  `d ≈ 1880` (~1125 m). Start bei `d = 100` vor der Lodge (heading 0 = bergwärts);
  `park.js` übernimmt `def.start` nur für `area`-Maps.
- **Skidorf im Kessel (Plan des Besitzers):** `VILLAGE` in `mountain.js` (Mitte `d = 40`,
  flacher Boden bis r 150, Rand bis r 360, hinten ~78 m hoch), nach vorne (bergwärts) offen.
  In der Mitte die **runde Lodge** (r 15, Terrasse rundum, Kegeldach, Türmchen), runder Platz,
  Ringstrasse (r 70) mit Laternen + Lichterketten, zwei Ringe Chalets (r ~100 / ~143), die zur
  Mitte schauen (Giebel, Balkone, warme Fenster). Kollision: gedrehte Kästen + Kreis.
- **Berg = Mix aus Alpen und Voralpen (Wunsch des Besitzers):** unten sanft mit Wald,
  oben steiler mit Graten (`ridgeA/ridgeB` in `mountainHeight`) und Fels (Vertexfarbe,
  oben schon ab flacheren Hängen).
- **Pisten sind Daten** (`PISTES` in `mountain.js`: Mittellinie + Breite + Farbe):
  `pisteInfo(x, d)` gibt Abstand zum Rand und Seitenlage. Auf der Piste ist das Gelände
  gewalzt (kleine Formen weg), Rillen im Schnee-Shader (`pisteMask`/`pisteU`), Wald rahmt
  die Pisten ein, Markierungsstangen in `js/world/pistes.js`.
- **Tiefschnee neben den Pisten (Wunsch des Besitzers):** Map liefert `powder(x, d)` 0..1
  (`openberg.js`; 0 auf Pisten, im Dorf, an der Kessel-Öffnung) → `park.powderAt`. Physik in
  `player.js`: bremst `powderBase + v²·powderDrag` (max `powderMax`), Fahrer **sinkt ein**
  (`_sink`, nur Darstellung nach `_skiLift`: 0.36 m langsam → 0.13 m schnell, Ski verschwinden
  im Pulver). Pulverfahne (`SnowSpray.powder`, grosse Flocken), breitere Spuren, im Shader
  weiche Windwellen neben der Piste (Piste bleibt glatt mit Kordsamt). Szenen `powder`,
  `pisteride` (Start mit `heading: Math.PI` = bergab).
- **Furchen im Tiefschnee (Wunsch des Besitzers: Schnee geht auf, Spuren bleiben):**
  `SkiTracks._buildTrench` – eine Furche pro Fahrer (Querschnitt 6 Punkte: aufgeworfener
  Rand, schattige Rinne), Ringpuffer 9000 Stücke (~3 km), `DoubleSide`. Liegt auf dem
  **gezeichneten** Netz (`park.surfaceAt` = `renderedHeight` in `mountain.js`: gleiche
  4-m-Dreiecke wie `terrainfield.js`) – das Netz weicht vom Höhenfeld bis ~34 cm ab, sonst
  verschwinden Spuren darin. Normale Spuren auch auf dem Netz, max. 12000 Stücke.
- **Pisten quer waagrecht (Wunsch des Besitzers):** wie eine Strasse in den Hang gebaut –
  `mountainHeight` = natürliches Gelände (`naturalHeight`), auf der Piste die Höhe der
  Mittellinie (`pisteInfo` gibt `cx/cd`), daneben Böschung (`PISTE_SHOULDER` 13 m).
  Bergab dürfen sie steil sein. Mittellinie als Catmull-Rom (`p.path`, ~8 m), sonst kippt
  die Piste in Knicken. `pisteInfo` mit 40-m-Raster (`GRID`) – schnell genug fürs Bauen.
- **Pistenmarkierung = Holzpfosten** mit farbigem Kopf (blau/rot/schwarz), keine Laternen
  vor dem Dorf (sahen aus wie Markierungen).
- **Lifte:** `liftline.js` rechnet die Seilführung über Stützpunkte (`makePath`): Stützen
  ≥ 8.5 m, nur höher, wo das Gelände sonst zu nah kommt; Seil hängt dazwischen durch.
  (Vorher: Seil als gerade Linie Tal→Berg = 40-m-Masten, und vertauschte Koordinaten = Fächer.)
- Wald: `heightAt(x, d)` – **nicht** `-d` (war ein Fehler, Bäume standen falsch).
- Höhenfeld mit Fritsch-Carlson-Profil (keine Überschwinger), Rinnen/Kuppen (`KNOLLS`),
  flacher Dorf-Teller unten, Gipfelplateau oben.
- LOD: Kacheln 240 m, 3 Stufen (4/8/16 m Maschenweite) je nach Entfernung, Ferne ab 4200 m
  als grobe Silhouette (80-m-Raster). Weit weg = billig, nah = fein.
- Tageszeit: ein Spieltag = 24 echte Minuten, `spielStunde = (Date.now()/60000) % 24`
  (`js/daylight.js`) – für alle Spieler gleich, ohne Server. Stützpunkte
  Nacht/Morgen/Tag/Abendsonne/Nacht, weich interpoliert; nur Werte werden gesetzt, keine
  Shader neu übersetzt. Himmel-Umgebungslicht wird pro Stimmung **einmal** gerechnet und
  gecacht (`envCache` in `js/main.js`).
- Lifte und Gebiete sind **Daten** (`AREAS`, `LIFTS` in `js/world/mountain.js`), gebaut werden
  sie erst in Etappe 4 – die Lage der Lifte wird vorher mit dem Besitzer festgelegt.

**Dateien:**
- `js/world/mountain.js` – Höhenfeld, Bergprofil, Kessel `VILLAGE`, `PISTES`/`pisteInfo`, `AREAS`, `LIFTS`/`liftDist`, `AREA`, `slopeAt`
- `js/world/terrainfield.js` – Kacheln + LOD, Ferne-Streifen, Vertexfarben (Pisten/Steine)
- `js/world/skivillage.js` – Kessel-Dorf: runde Lodge, Platz, Ringstrasse, Chalets, Laternen, Lichterketten, Leute, Tanne, Schild, `villageCollide`, `setNight`
- `js/world/pistes.js` – Pistenmarkierungen
- `js/world/liftline.js` – Lifte (Stationen, Stützen, Seile, Sessel, Fahr-Schnittstelle)
- `js/world/forest.js` – Wald als Instanzen in Abschnitten (Modellbäume + billige Kegel)
- `js/daylight.js` – Spieluhr und Stimmungen
- `js/maps/openberg.js` – Map-Definition (`area`, `start: 100`, `finish: 1e9`, `bounds`)

**Wichtig beim Weiterbauen:**
- `heightAt(x, d)` will `d`; wer mit Welt-`z` rechnet, übergibt `-z`
  (`H = (x, z) => height(x, -z)`). Genau hier lag ein Spiegelungsfehler (Berg hinter dem Dorf).
- `mats.snow` braucht die Attribute `pisteMask`, `pisteU`, `color`, `normal`, `uv`.
- Lampen-Lichtpflocken (`lampSpots`) sind **`THREE.Vector3`** – nackte Zahlen machen die
  Lichtstärke `NaN` und die ganze Szene wird schwarz (im Dorf behoben, `park.js` hat jetzt
  ein Sicherheitsnetz).
- Messwerte offene Welt (F3): 82 Draws/157k Dreiecke in der Mitte, 28/88k hoch oben,
  132/222k im Dorf bei Nacht – deutlich unter der alten Map (~470k).
- Dev-Test: `?line=openberg&ride=1` (startet direkt im Dorf), Spieluhr im Test per
  `addInitScript` verschieben (24-Minuten-Tag).

**Offene Fragen an den Besitzer (nicht selbst entscheiden):**
1. Was liegt zwischen den ersten Liften: Park (Kicker/Rails)? (Pisten sind gebaut)
2. ~~Aurora Hills~~ – gelöscht (Entscheid des Besitzers).
3. Wie sollen Rangliste, Bestwerte, Replays und Ghost im offenen Berg funktionieren
   (pro Abfahrt, pro Park, Aufgaben)?
4. ~~Lage der Lifte~~ – zwei Sessellifte von der Kessel-Öffnung zur Mittelstation (d ≈ 665).

### Clips statt Replays (Entscheid des Besitzers, Nov 2026)

- Das Spiel nimmt **immer die letzten 20 Sekunden** auf (`js/replay.js`, 30 Bilder/s,
  Ringspeicher – kein Aufnahme-Knopf). Abgespielt wird im Spiel (Kamera Auto/Gameplay/
  Follow/Lens/Orbit), exportiert als Video wie bisher.
- **Speichern** nur im Pausenmenü: «Save clip». **5 Plätze**, lokal in IndexedDB
  (`js/clips.js`), nicht in der Datenbank. Ist alles voll, fragt das Spiel, ob der
  älteste Clip ersetzt wird.
- Die Seite **Replays** (`js/replays-ui.js`) zeigt die Clips: Vorschaubild, Datum, Länge,
  «Play & export» (läuft im Spiel, dort Video-Export) und «Delete». Leere Plätze werden
  als «Free slot» angezeigt.
- Aufnahme-Format: alle Gelenke des Fahrers (7 Werte je Gelenk) + Tempo/Zustand/Spielzeit
  + Spielkamera. Ein Clip braucht ~40 kB bei 20 s. `stride` ändert sich mit dem Fahrer-
  Modell – Clips eines anderen Modells werden nicht abgespielt (Meldung statt Absturz).
- Rückmeldung über das kleine Toast unten (`#toast`, `.toast` in `css/hudx.css`).
- Noch offen: Rangliste-Ersatz weggelassen (Entscheid), Multiplayer-Räume ohne eigene
  Seite (nur Popup nach «Drop in» im Modus Multiplayer).

### Lifte (Etappe 4, Stand)

- Zwei Lifte als **Daten** in `js/world/mountain.js` (`LIFTS`: base/top als (x, d),
  Stützenzahl, Seilhöhe). Gebaut in `js/world/liftline.js` (`buildLiftLine`):
  Stationen mit Dach, 10 Stützen mit Traverse, zwei Seile, Sessel als ein
  InstancedMesh. Keine Objekte pro Bild, alles statisch.
- `park.lifts` hält die Liste (Basis, Berg, Länge, yaw) für den nächsten Schritt:
  Einsteigen/Talstation, Fahren (Sessel sichtbar), Aussteigen oben.
- **Noch offen:** Fahren, Pisten mit kleinen Kickern/Rails, Freeride daneben,
  Tiefschnee-Gefühl abseits der Piste (einsinken, keine Rillen), Karte/Teleport.
