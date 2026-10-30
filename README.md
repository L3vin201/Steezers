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

Debug: `http://localhost:8080/?cam=0.5` startet die Menü-Kamerafahrt in der Mitte.

## Deploy

Statischer Ordner, läuft so wie er ist auf Netlify oder Cloudflare Pages (kein Build-Befehl, Publish-Verzeichnis = Projektwurzel).

## Struktur

```
index.html
css/menu.css      Menü, Untermenüs, Intro, Wipe
css/hud.css       HUD im Spiel (ab Schritt 04)
js/main.js        Einstieg: Renderer, Szene, Hauptschleife
js/menu.js        Menülogik, Navigation, Einstellungen, Steuerungstafel
js/park.js        Gelände (Höhenfunktion), Kicker, Box, Rail, Tannen, Lift
js/camera.js      Kamerafahrt im Menü (Verfolgerkamera folgt)
js/snow.js        Schneefall-Partikel
js/input.js       Tastatur + Gamepad, Tastenbelegung
js/audio.js       Web-Audio-Sounds (alles generiert)
js/settings.js    Einstellungen + localStorage
js/game.js, js/player.js, js/tricks.js   folgen in Schritt 02–04
assets/           Sounds, Texturen (aktuell leer)
```
