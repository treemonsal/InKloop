# Prüfungen

## Automatisch

`npm test` und `npm run build` laufen in der CI bei jedem Pull Request.

| Bereich    | Datei                        | Was geprüft wird                                                                                                             |
| ---------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Daten      | `tests/model.test.ts`        | Sicherungen hin und zurück, kaputte und doppelte Datensätze, sichere Chat-Links, Radierer, Antworten der KI, Auftragstext    |
| Änderungen | `tests/edits.test.ts`        | Hefte und Seiten anlegen, löschen, zurückholen, zwei Fenster zusammenführen, Dateinamen                                      |
| Auswahl    | `tests/selection.test.ts`    | Was das Lasso trifft, Verschieben bis zum Rand, Umfärben, Platz für Kopien                                                   |
| Schreiben  | `tests/app/writing.test.tsx` | Stift, Finger, Handballen, Radierer, Auswählen, Rückgängig, Abgabe mit eigenem Stand, Handschriftproben                      |
| Speichern  | `tests/app/saving.test.tsx`  | Übernahme alter Daten, abgerissene Verbindung, erneuter Versuch, App im Hintergrund, zweites Fenster                         |
| Chat       | `tests/app/chat.test.tsx`    | Antworten und Aufgaben aus dem Plugin, Senden nach Offline und nach Fehlern                                                  |
| Server     | `tests/server.test.mjs`      | Anmeldung, Trennung der Nutzer, fremde Herkunft, Antworten und Aufgaben schreiben, Reihenfolge der Ereignisse, MCP-Werkzeuge |
| Offline    | `scripts/postbuild.mjs`      | vollständige Dateiliste für den Service Worker, Version je Build                                                             |

## Was diese Prüfungen nicht zeigen

Zeichenfläche, Zwischenablage und Teilen sind in den Tests nachgebaut, der Server schreibt in einen Speicher im Arbeitsspeicher. Ungeprüft bleiben darum Schreibgefühl und Handballen auf einem echten iPad, das Einfügen des Bildes in die Chat-Apps, die Installation auf dem Home-Bildschirm und ein Werkzeugaufruf aus einem echten ChatGPT-Chat. Zur Erkennungsquote der Handschrift gibt es keine Messung.

## Gerätetest auf dem iPad

1. Inkloop über das Symbol auf dem Home Bildschirm öffnen. Im FRW Lernheft eine Testseite mit der Aufgabe «Kaufe Büromaterial für CHF 120 auf Rechnung. Buche den Geschäftsfall.» anlegen.
2. Eine Tabelle mit Soll, Haben und Betrag mit dem Apple Pencil schreiben. Den Handballen dabei auflegen und beim Schreiben verschieben. Prüfen, ob er keine Striche setzt und nicht blättert, ob zwei Finger der anderen Hand weiterhin blättern und ob die Tabelle vollständig im Bild sichtbar ist.
3. Flugmodus aktivieren und die Antwort abgeben. Inkloop erneut öffnen und prüfen, ob die Abgabe in der Liste lokal gespeichert ist.
4. Wieder online gehen. Bei der Abgabe (Zustand «Lokal gespeichert» oder «Übertragung fehlgeschlagen») «An ChatGPT senden» bzw. «Erneut senden» wählen. Den Auftrag in den bestehenden Chat mit aktivem Inkloop Plugin kopieren. Prüfen, ob nach der Rückmeldung genau eine Abgabe mit Abschrift und Feedback vorhanden ist.
5. Nur auf der Testseite die Option zum Löschen mit Serverkopien ausführen. Im Chat prüfen, ob dieselbe Abgabe über ihre ID nicht mehr aus Inkloop geladen werden kann.
