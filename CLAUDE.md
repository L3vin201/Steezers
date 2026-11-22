# STEEZERS – Hinweise für Claude

Arbeitsweise, Sprache und Kosten-Regeln stehen in der Aufgabe des Besitzers;
hier steht, was für alle Sitzungen gilt.

## Maps: allgemein

- Jede Map wird zuerst mit dem Besitzer geplant (grober Plan von ihm, dann
  umsetzen). Nicht selber eine ganze Map erfinden.
- Cork7 ist nur Inspiration, nie nachbauen.
- Prüfen: mit dem Test-Fahrer (keine Stürze, alle Rails rasten ein) UND mit
  Bildern aus mehreren Blickwinkeln, bevor ich es als fertig melde.

## Timberline (Waldrun) – Wünsche des Besitzers

Gilt nur für diese Map, nicht für alle. Neu gebaut am 18.11.2026 nach dem Plan
des Besitzers: **wenige, grosse Features**, drei Spuren (links / Mitte / rechts),
immer Gefälle, alles flüssig mit Tempo, lange gerade Anfahrten, keine Bäume
auf der Piste, mittelbreite Piste, **hohe schmale grüne Fichten** (`treeKind:
'spruce'`). **Genug Abstand** zwischen den Abschnitten (~80–100 m frei),
**leichte Kurven** dort, aber **nichts in den Kurven**: Anlauf, Feature und
ganze Landung gerade (`straightLandings`). Formen: Wände kantig bis zum
Boden (`crispWalls`), Tisch und Landung als ein glatter Hügel (`roundTables`).
Ablauf: (1) Kicker M | grosse Plattform mit Rail | frei · (2) Step-up auf
Plattform mit grosser Rail | Kicker L | kleiner Kicker ohne Hügel · (3) drei
breite Erhöhungen mit verschiedenen Rails · (4) kleiner Kicker | Pop-up auf
lange Rail bis an die Kante | kleiner Kicker · (5) Kicker M mit langer Tube in
der Landung · (6) Finale: drei Doppelkicker XL hintereinander.
„Kicker ohne Hügel“ = Gelände-Kicker (`terrain: true`).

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
- **Spielmenü-Stil, nicht Webseite:** Titel, Zahlen, Knöpfe, Tabs in **Anton**
  (gerade, Grossbuchstaben), kleine Texte in **Inter**. Kein Knewave mehr im Menü
  (nur Startbildschirm). Das HUD beim Fahren bleibt wie es ist.
- **Eine Akzentfarbe: Eisblau `--acc` #38c8ff** (Schrift darauf `--acc-ink`), sonst
  Schwarz/Weiss. Kein Orange, keine bunten Verlaufs-Karten (wirkt nach KI) – Farbe
  kommt aus echten Bildern (Parks, News).
- Flächen und Knöpfe **eckig mit schräg abgeschnittener Ecke** (`--cut`, `--cut-s`),
  keine runden Ecken, keine Schatten, nichts durchsichtig.
- **Leiste oben** (früher Dock unten): Play · Locker · Shop · Rankings · Replays · News,
  rechts Steez, Level, Konto. Auf Home ☰ ganz links (Menü geht **links** auf),
  rechts Lodge und Freunde. Kein Logo oben links. Beim Fahren/Pause keine Leiste.
- **Home:** Fahrer links (schaut nach rechts), links sonst frei, Nachtdorf kaum
  abgedunkelt. Rechts „Happening now“ (Advent, Weekly, Daily shop mit Bildern),
  darunter Park-Karte (Klick → Park-Auswahl `js/park-picker.js` mit Vorschau,
  Pfeilen, Select), Solo/Crew, grosses **Drop in** (fährt direkt los).
  Unten links klein Privacy · How to play.
- Seiten wie in den Entwürfen: Seitenkopf `.pg-hd` (grosser Titel + Untertitel).
  Locker: Bühne links (Ski/Snowboard, Outfits), rechts Rider|Gear, Teile als
  Reiter, Farben darunter. Shop: grosses Set mit Fahrer, Today, alle Teile.
  Rankings: Parks als Reiter, Podest, Liste, rechts Weekly rewards.
  Replays: zwei Spalten, Bild links. News: links grosser Beitrag, rechts Liste.
  Pause: links Knöpfe untereinander, rechts „This run“. Ergebnis: Fahrer vor der Wand.
- **Lodge** (`js/lodge.js`, Inhalt in `js/crew-ui.js`): Knopf oben rechts (beim
  Fahren oben rechts, Pause oben links), Tabs Crew · Chat · Activity · Board.
  Beim Fahren kein Crew-Board/Chat-Feld rechts, T öffnet den Chat.
  Popups schliessen sich gegenseitig (Event `steezers:popup`).
- Menü-Hintergrund: immer das Nachtbild `assets/bg/default/night.jpg`
  (`ALWAYS_NIGHT` in `js/menubg.js`), auf Inhaltsseiten dunkler.
- Neue Seiten/Popups **immer in diesem Stil** – nichts Eigenes erfinden.

## Neue Kleidung (Wunsch des Besitzers)

- Neue Kleidungsstücke bekommen eine **eigene Form**, nicht die Grundform der
  Basis-Kleider (z. B. Baggy-Hose, Oversize-Jacke). Umsetzung im Vertex-Shader
  des Fahrers (`player.js`, Muster-Nummer = `kind` in `outfit.js`).
- Die Verschiebung nur aus der Lage berechnen (Rumpf-, Arm-, Beinachse), **nie
  aus der Normale**: an Nähten liegen Punkte doppelt, sonst reisst das Modell auf.
- Immer **clean**: keine Löcher, keine Fäden an Handgelenk/Saum, Übergang
  Jacke ↔ Hose weich. Prüfen mit Bildern von vorne, schräg und hinten.


## Stand & Erfahrungen (für neue Sitzungen)

- **Crew statt Party:** Freunde lädt man in der Freundesliste mit „+ Crew" ein,
  jeder fährt über Drop in seinen Park selbst, gleicher Park = zusammen.
  Logik in `js/party.js` (Tabelle `party_sessions`/`party_invites`, Realtime-Kanal
  `party:<id>`), Home-Karte + Einladungs-Popup in `js/crew-ui.js`, Freunde-Popup
  mit Tabs Friends/Requests/Invites in `js/friends-ui.js`. Der alte Party-Tab ist
  weg (`party-ui.js` nur noch Rest). Live-Hinweise (Einladung, Anfrage) laufen
  über den `online`-Kanal: `auth.ping(to, kind)` / `auth.onPing(fn)`.
- **Online-Fahrer** (`js/remote.js`): Pause = Material-Tausch gegen vorkompilierte
  durchsichtige Kopien – nie `transparent` umschalten (Shader neu → Ruckeln).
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
- **Rails:** Einrasten nur über der Rail (Rail 0.42 m, Tube 0.62 m), Rest gleitet als
  Feder, kein Vorschieben auf den Anfang, am Ende ohne Sprungtaste kein Stoss.
  Test-Fahrer-Szenen fürs neue Timberline: `rail1`, `rail1off`, `tube1`, `transfer`,
  `rail1pop`, `rail1end`, `rail1spin`, `downkink`, `freeturn`; die Ausgabe zeigt den
  Ruck bei jedem Übergang (Einrasten, Ende, Landung). Alte Szenen `rails`,
  `railhold`, `railend`, `railhopend` treffen seit dem Neubau keine Rail mehr.
- **Ghost/Replay:** gespeicherte Best Runs, die nicht mehr beim Ziel enden (Park
  umgebaut), gelten als veraltet und werden vom nächsten Run ersetzt (`stale` in `js/ghost.js`).

- **Hinweis-Seite „big update“** (`js/gate.js`): auf `main` `GATE = true` (nur Big Air als
  reiner Gast), auf `dev` `GATE = false` (neues Menü testen). Beim Release-PR geht sie aus.

## Als Nächstes (Wunsch des Besitzers)

- **Grosses Physik-Update.** Vor dem Umsetzen mit dem Besitzer planen, was genau
  (Fahrgefühl, Tempo, Kurven, Sprünge, Landungen, Rails …), dann mit dem Test-Fahrer prüfen.
