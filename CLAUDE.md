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

Gilt nur für diese Map, nicht für alle:
dichter, breiter Wald neben der Strecke, Bauminseln auf der Strecke (mit
Kollision), viele verschiedene Rails und Kicker, wechselnde Steilheit mit
Drops, saubere Rail-zu-Rail-Transfers.

## Kicker: Form ist fix (Entscheid des Besitzers)

Die Kicker kommen aus `assets/models/kicker.glb` (Modell des Besitzers) und
sind so abgenommen. Die **Form** von Absprung und Hügel nie mehr ändern, ausser
der Besitzer bestätigt es ausdrücklich. Ohne Rückfrage erlaubt sind nur
Grösse, Breite und Länge (z. B. pro Kicker skalieren, Tisch/Landung länger).

## Arbeitsablauf (Wunsch des Besitzers)

- Nach jeder fertigen Änderung: committen, pushen und **immer gleich einen
  Pull Request auf `main` erstellen** (nicht erst nachfragen).
- Gameplay-Änderungen mit dem Test-Fahrer prüfen
  (`node tools/testdriver/drive.js <szene>`, Szenen stehen in der Datei).
- Nach Änderungen an CSS oder JS in `index.html` die Version `?v=` bei den
  CSS-Dateien und `js/main.js` hochzählen (sonst alte Dateien aus dem Cache).
