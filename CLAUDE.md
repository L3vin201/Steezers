# STEEZERS – Hinweise für Claude

Arbeitsweise, Sprache und Kosten-Regeln stehen in der Aufgabe des Besitzers;
hier steht, was für alle Sitzungen gilt.

## Neustart als PC-Spiel (Entscheid des Besitzers, 10. Dez 2026)

- Steezers wird **komplett neu gebaut als richtiges PC-Spiel in Godot 4** (kein Browser-Spiel mehr).
  Grund für Godot statt Unreal: alles ist Text (Szenen, Code), läuft in der Cloud-Sitzung ohne Grafikkarte,
  fertige .exe lässt sich hier bauen. Godot lässt sich hier von GitHub laden (godotengine/godot Releases).
- **Download nur über unsere Website** (steezers.app), **kein Steam**. Zuerst nur Windows (Mac braucht
  Apple-Entwicklerkonto). Ohne Signatur-Zertifikat warnt Windows beim ersten Start – am Anfang ok.
- Die Web-Version ist **nicht mehr live**: Alter Web-Code (Three.js-Spiel, Menü, Locker, Shop, Multiplayer-Worker,
  Park-Builder, Test-Fahrer …) ist gelöscht und steht nur noch in der Git-Geschichte (letzter Stand vor dem
  Aufräumen: Commit `8c035e9`). Nicht wieder einbauen; Ideen daraus darf man nachschauen.
- **Auch die UI wird komplett neu gemacht** (im Spiel, in Godot). Alte UI-Entwürfe sind keine Vorgabe mehr.
- Geblieben sind: Fahrer-Skin `game/assets/models/rider_park.glb` (+ Werkzeuge in `tools/meshy/`), Ski
  `game/assets/models/ski.glb`, Stöcke `game/assets/models/pole.glb`, Kicker-Modell `game/assets/models/kicker.glb`,
  die Supabase-Datenbank (`supabase/`) und die Website (`site/`).

## Aufbau des Repos

- `site/` – **Homepage** des Spiels (statisch, kein Build-Tool): `index.html`, `privacy.html`, `css/site.css`,
  `img/` (Hero-Bild, freigestellter Fahrer `rider.webp`, og.jpg, Logos). Vercel kopiert `site/` nach `dist/`
  (`vercel.json`). Neue Seiten einfach in `site/` legen. Nach CSS-Änderungen `?v=` hochzählen.
- `game/assets/models/` – Modelle fürs Spiel (GLB, ohne Meshopt-Kompression – Godot liest die nicht).
- `tools/meshy/` – Skin-Werkzeuge: `build_zones_park.py` teilt `rider_park_src.glb` in Farbzonen
  (Attribut `_SLOTID`, Dijkstra über die Kanten, Grenzen an Falten) → `rider_park.glb`.
- `supabase/` – Datenbank-Schema und SQL. `config.txt` = URL + öffentlicher anon Key (liest auch der
  Keep-alive in `.github/workflows/`).
- `game/` – das Godot-4.5-Projekt (Forward+, Physik 120 Hz). Skripte in `game/scripts/`:
  `park.gd` (Steezers Park als Daten + Gelände-Formel `height(x,z)`, Kicker/Rails/Boxen/Anfahrten),
  `world.gd` (Bild: Gelände, Kicker aus `kicker.glb`, Rails, Wald, Berge, Tore), `rider.gd` (eigene Physik:
  Boden, Luft, Rail mit Balance-Pendel, Sturz, Aufstehen, Marker), `rider_body.gd` (Skin, Ski, Stöcke,
  Haltung über Knochen), `chase_cam.gd`, `hud.gd`, `controls.gd` (Autoload `Ctl`), `main.gd`.
  Koordinaten: d = Meter talwärts = −z, Y oben. Godot-Flächen: Vorderseite **im Uhrzeigersinn**.
- Godot in der Cloud-Sitzung: Binary von GitHub-Releases (godotengine/godot), Export-Templates nach
  `~/.local/share/godot/export_templates/<version>/`. Tests ohne Bild: `godot --headless --fixed-fps 120
  --path game -- --d=150 --x=-6 --v=6 --log --quit=4 --sim="jump@0.8-1.15,steer:1@1.0-1.3"`.
  Bilder: `xvfb-run -a godot --path game -- --shots="2.0:/pfad/a.png" --quit=2.2 --nohud [--cam=side|wide]`
  (braucht `mesa-vulkan-drivers`).
- **Test-Builds (dev, intern):** `.github/workflows/game-dev-build.yml` baut bei jedem Push auf `dev`
  `Steezers-dev.exe` + `game.pck` + `version.json` und legt sie in den Vorab-Release `dev-latest`
  (nirgends verlinkt, nicht auf der Website). Das Spiel startet mit `scenes/boot.tscn`: prüft dort
  `version.json`, lädt neuere `game.pck` nach `user://update/` und startet sich mit `--main-pack` neu.
  Die .exe muss man nur neu laden, wenn sich die Godot-Version ändert. `build.json` setzt der Build.

## Homepage (Neudesign Dez 2026)

- Stil wie das Spiel: Anthrazit (`--bg` #12171a, Karten #1d2427), Akzent **Schneeweiss** #f7f8fa, Titel und
  Hauptknöpfe in **Permanent Marker**, Rest **Inter**, leicht gerundete Rechtecke (3 / 5 / 7 px).
- Aufbau: Leiste oben, Hero (gemaltes Skigebiet + Fahrer gross rechts, Titel STEEZERS, «Download for Windows»),
  «The game» (4 Karten), Download-Block (weiss), Fuss mit Privacy. Handy: alles untereinander, kein
  waagrechtes Scrollen.
- Download-Knopf steht auf «Coming soon», bis es eine erste .exe gibt. Grosse Spieldateien nicht ins Repo/
  Vercel (Grenzen) – dafür später GitHub Releases o. ä. nutzen und von der Homepage verlinken.

## Spiel-Ziele (Wunsch des Besitzers)

- **Realistisches Ski-Freestyle-Spiel**: gute Grafik, realistische Physik, Tempo und Verhalten, kein Arcade,
  nicht wie Cork7 (Cork7 nur Inspiration, nie nachbauen).
- Physik einzeln für Beine, Füsse und Ski; lange, fliessende Animationen.
- Rails **ohne Einrasten**, echtes Balancieren, keine Balance-Anzeige.
- **Keine Punkte.** Nach Sturz: Marker setzen (X) oder Startpunkt; Restart geht zum Marker.
- Parks langsamer und skill-basiert. Erster Park **Steezers Park** (Einsteiger: kleine Kicker, Boxen,
  kleine und grössere Rails, sanfter Hang).
- Kleider flattern im Wind. Locker: **nur Farben ändern**, keine Muster.
- Fahrer-Darstellung: locker und lebendig wie ein Freestyler, aufrecht, Knie leicht gebeugt, Arme locker
  nah am Körper, Stöcke schräg nach hinten – nie wie ein Rennfahrer.

## Fahrer-Skin `rider_park.glb` (Modell des Besitzers aus Meshy)

- Ein Mesh (16978 Punkte), ohne Textur, Mixamo-Skelett **ohne** `mixamorig:`-Präfix, schaut nach +Z, 1.90 m.
- Inhalt: Helm, Brille, Sturmhaube (Gesicht nie als Haut färben), Kapuzenjacke (Saum ~y 0.848), Baggy-Hose,
  Schuhe, Handschuhe.
- **Farben wie das Vorlage-Bild des Besitzers** (die GLB selbst ist grau, ohne Textur): Jacke hellgrau mit
  schwarzem Reissverschluss, Brust- und Handtaschen-Zippern und schwarzem Kapuzenfutter; Hose, Handschuhe,
  Schuhe, Helm (matt), Sturmhaube schwarz; Brille rot-orange verspiegelt mit schwarzem Rahmen. **Kein Muster.**
  Kleider matt (Rauheit ~0.9), nicht glänzend.
- `rider_park.glb` hat **eine Fläche (Primitive) mit eigenem Material pro Zone**: jacket, trim (schwarze Details),
  pants, gloves, helmet, lens, goggle_frame, boots, balaclava – plus Attribut `_SLOTID` (1 Jacke, 2 Details,
  3 Hose, 4 Handschuhe, 5 Helm, 6 Glas, 7 Rahmen, 10 Schuhe, 11 Sturmhaube). Jedes Dreieck gehört genau einer
  Zone (keine Zacken). Brille (`goggle.py`) und Zipper (`trim.py`) sind fein unterteilt und folgen glatten Linien.
  Neu bauen: `python3 tools/meshy/build_zones_park.py tools/meshy tools/meshy/rider_park_src.glb game/assets/models/rider_park.glb`.
- Kleidung neu formen nur aus der Lage (Rumpf-/Arm-/Beinachse), **nie aus der Normale** (an Nähten
  liegen Punkte doppelt → reisst auf). Immer clean: keine Löcher, keine Fäden.

## Maps

- Jede Map wird zuerst mit dem Besitzer geplant. Nicht selber eine ganze Map erfinden.
- Jede Map ist anders (kein festes Schema, nicht immer drei Lines, nicht immer gleiche Umgebung).
- **Kicker: Form ist fix** (`kicker.glb`, Modell des Besitzers). Ohne Rückfrage nur Grösse, Breite, Länge ändern.
- **Shapes immer gekantet**: steile Seitenwände, scharfe Kante oben, kein langer weicher Auslauf;
  etwas breiter als das Feature darauf.

## Arbeitsablauf (Wunsch des Besitzers)

- **Entwicklungsphase: alles gleich auf `main`.** Nach jeder fertigen Änderung PR auf `main` erstellen und
  selbst mergen, danach `main` auch nach `dev` bringen (PR + mergen). News nur, wenn er danach fragt.
- Vercel baut `main` (steezers.app) und `dev` (https://steezersdev-git-dev-l3vin201.vercel.app).
- Vor jedem Commit prüfen, ob der letzte PR schon gemergt ist.
- Force-Push geht nicht: nur normale Pushes.
- **Datenbank:** Supabase ist live mit echten Konten aus der Browser-Version. Änderungen an
  `supabase/schema.sql` nur additiv (nichts umbenennen/löschen) und vorher mit dem Besitzer absprechen.
  Tests nie gegen die echte Datenbank schreiben.
- **Item-Codes** nie ins Repo schreiben, nur im Chat geben.
- Bilder von Änderungen dem Besitzer schicken (vorne / schräg / hinten bei Fahrer und Kleidern).
