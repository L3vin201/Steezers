# Supabase für einen Neustart leeren

Das ist ein Reset der Spielerdaten im aktuellen Supabase-Projekt. Er löscht reguläre Konten, Fortschritt, Highscores, Freundschaften, Crew-Daten, Parks, Outfits, Freischaltungen und Statistiken. Admin-Logins und Einträge in `public.admins` bleiben erhalten. Auch bei Admin-Konten wird der Spielstand zurückgesetzt. Tabellen, Regeln, Funktionen, Shop-Katalog und konfigurierte Gutscheincodes bleiben verfügbar.

## Im Browser

1. Öffne dein Supabase-Projekt. Sichere die Datenbank unter **Database → Backups** und lade erhaltenswerte Dateien aus **Storage → ghosts** separat herunter. Die Datenbanksicherung enthält die Storage-Dateien selbst nicht. Pausiere während des Resets Spielzugriffe, damit laufende Sitzungen die Daten nicht gleich wieder hochladen.
2. Öffne **SQL Editor → New query**. Kopiere `reset_player_data.sql` vollständig in den Editor und klicke **Run**. Mit der letzten Zeile `rollback;` rechnet die Abfrage den Reset probeweise durch und verwirft ihn. Prüfe `remaining_accounts` und `remaining_admins`. Beide Zahlen sollten der Anzahl der Admin-Konten entsprechen.
3. Öffne **Storage → ghosts** und lösche den Inhalt des Buckets. Der Bucket samt Zugriffsregeln bleibt bestehen. Prüfe weitere Buckets nur dann, wenn du selbst zusätzliche Dateien angelegt hast.
4. Gehe zur Abfrage zurück. Ersetze **nur die letzte Zeile** `rollback;` durch `commit;` und klicke erneut **Run**. Dadurch werden die Konten und Spielerdaten endgültig gelöscht.
5. Öffne **Authentication → Users** und prüfe die verbleibenden Admin-Konten. Melde dich auf Steezers einmal mit einem Admin-Konto an und prüfe den Menüpunkt **Admin**. Für einen sauberen lokalen Test verwende ein privates Fenster oder lösche die Websitedaten für Steezers. Lokal gespeicherte Parks und Replays werden vom Supabase-Reset nicht gelöscht.

Die optionale alte E-Mail-Warteliste wird geleert, falls sie im Projekt vorhanden ist. Der Cloudflare-Worker nutzt eigene, kurzlebige Räume für die Verbindung. Historische Crew-Nachrichten liegen in Supabase und werden vom Skript erfasst.
