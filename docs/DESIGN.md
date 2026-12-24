# Gestaltung

Inkloop ist ein Werkzeug. Das Blatt ist der Inhalt, alles andere tritt zurück.

## Feste Regeln

Von Tim. Vor jeder sichtbaren Änderung lesen. Wer davon abweichen will, fragt zuerst.

Prüffrage: Name zudecken. Erkennt man Inkloop trotzdem sofort?

### Was nur diese App hat

Schwarzes Blatt, deine Tinte. Bunt ist nur, was du schreibst.

Immer:

- Die Seite bekommt den Platz, die Werkzeuge eine Zeile
- Blau heisst: neue Antwort oder ausgewählt
- Auf der Schreibseite ist nur der Knopf zum Abgeben weiss gefüllt

Nie:

- Papierfarbe, Ringbindung, Schatten unter dem Blatt
- Bunte Werkzeugsymbole

### Kommt in keiner App vor

- Kein Creme, kein Papier, kein Ziegelrot. Neutrales Grau, die Farbe bringt der Inhalt.
- Keine Serifen im Titel. Eine klare, fette Schrift.
- Kein kleines Etikett über dem Titel. Der Titel sagt es selber.
- Kein Farbstrich am Rand einer Box. Die ganze Fläche oder gar nichts.
- Kein Glitzerstern für Claude. Der Knopf sagt, was passiert.
- Keine 3D-Kante, kein Stempel, kein Wachssiegel. Flach.
- Keine drei gleichen Kärtchen mit Symbol. Eine Liste, die man lesen kann.
- Kein Verlauf, kein Leuchten, kein Glas als Schmuck. Eine Farbe, ganz.

### Gilt in jeder App

- Pro Ansicht ein voll gefüllter Hauptknopf.
- Eine Akzentfarbe. Farben mit fester Bedeutung zählen als Inhalt.
- Eine Schriftfamilie. Der Titel ist gross, fett und linksbündig.
- Grautöne sind neutral: Rot, Grün und Blau liegen höchstens 6 von 255 auseinander.
- Tippflächen mindestens 44 px. Abstände 4, 8, 12, 16, 24, 32.
- Bewegung höchstens 300 ms und nur als Antwort auf den Finger. Ausgenommen sind Figuren und Bewegung, die etwas zeigt. Bei reduzierter Bewegung steht alles still.

### Ausnahmen heute

- Die Schrift hat den Hauch Blau von iOS, das Punktpapier besteht aus Punkten. Beides steht mit Grund in `scripts/design-rules.json`. Eine neue Ausnahme kommt nur dazu, wenn Tim zugestimmt hat.

### Prüfen

`npm run design` findet verbotene Farben, Schriften, Kanten, Verläufe, Sterne und Emojis. Es läuft mit den Tests in der CI, und bei Rot wird nicht gemergt. Aufbau, Titel und Hauptknopf prüft man am Bild, auf dem Handy und breit.

## Farbe

Dunkel, schwarz, grau, weiss und genau eine Akzentfarbe.

| Token                              | Wert                  | Rolle                                  |
| ---------------------------------- | --------------------- | -------------------------------------- |
| `--bg`                             | `#000000`             | Fläche hinter allem                    |
| `--paper`                          | `#121214`             | Blatt                                  |
| `--surface`                        | `#1c1c1e`             | Lernbereich, Seitenleiste, Dialoge     |
| `--raised`                         | `#2c2c2e`             | Felder, gedrückte und gewählte Flächen |
| `--text` / `--text-2` / `--text-3` | Weiss 100 / 60 / 32 % | Text in drei Stufen                    |
| `--accent`                         | `#0a84ff`             | Auswahl, aktives Werkzeug, Feedback    |
| `--danger`                         | `#ff453a`             | nur Fehler und Löschen                 |

Primäre Knöpfe sind weiss mit schwarzer Schrift. Der Akzent markiert Zustand, nie Dekoration. Es gibt nur die dunkle Darstellung.

## Schrift

Systemschrift. Feste Stufen: 12, 13, 15, 16 (Lesetext), 17, 22, 34 px. Gewichte 400, 500, 600, 700. Keine Grossbuchstaben-Labels.

## Raster

Abstände 4, 8, 12, 16, 20, 24, 32. Rundungen: 10 (Felder), 14 (Gruppen, Karten), 22 (Dialoge, Leisten), rund (Werkzeuge, Pillen). Jede Bedienfläche misst mindestens 44 × 44 px. Symbole: Lucide, 20 px, Strich 1.75; in Knöpfen mit Text 18 px.

## Material

Eine einzige durchscheinende Schicht: die obere Leiste. Das Blatt läuft darunter durch. Lernbereich, Seitenleiste und Dialoge sind deckend, damit Aufgaben und Feedback lesbar bleiben. Bei reduzierter Transparenz wird die Leiste deckend.

## Bewegung

| Art        | Dauer  | Kurve                                          |
| ---------- | ------ | ---------------------------------------------- |
| Druck      | 100 ms | sofort beim Berühren                           |
| Zustand    | 180 ms | `--ease-out`                                   |
| Einblenden | 280 ms | `--ease-out` = `cubic-bezier(0.16, 1, 0.3, 1)` |
| Ausblenden | 200 ms | `--ease-in`                                    |

Was hereinkommt, geht auf demselben Weg hinaus. Seitenleiste und Lernbereich folgen beim Wischen dem Finger und entscheiden nach Geschwindigkeit. Übergänge sind unterbrechbar und blockieren keine Eingabe. Bei reduzierter Bewegung gibt es Überblendungen statt Bewegung.

## Klecks

Klecks ist ein Tintentropfen, dessen Spitze eine Schlaufe schreibt (`src/Klecks.tsx`, `src/klecks.css`). Er zeigt etwas, das stimmt: Er jubelt bei neuem Feedback, schreibt, wenn eine Seite angefangen ist, schläft nach 23 Uhr und ist traurig, wenn nicht gespeichert wurde. Angetippt macht er etwas anderes.

- Er steht im Regal, in leeren Ansichten, beim Laden, bei der Anmeldung, bei Fehlern und nach dem Abgeben. Nie auf der Schreibfläche.
- Pro Ansicht höchstens eine Figur. Seine Farben gehören nur ihm, der Akzent der Oberfläche bleibt `--accent`.
- Er tut nie so, als denke eine KI.
- Bei reduzierter Bewegung steht er still.

## Zustände einer Abgabe

| Zustand                    | Bedeutung                         |
| -------------------------- | --------------------------------- |
| Lokal gespeichert          | nur auf diesem Gerät              |
| Abgegeben                  | an das ChatGPT-Plugin übertragen  |
| Übertragung fehlgeschlagen | erneut senden möglich             |
| Feedback erhalten          | Abschrift oder Feedback liegt vor |

Blaue Punkte und das Schild im Regal zeigen nur ungelesene Antworten. Sobald eine Antwort auf dem Bildschirm war, verschwinden sie.

Ein gespeicherter Chat-Link ist nur ein Link. Als verbunden gilt allein das erreichbare Plugin.

## Schreibfläche

Stiftdarstellung, Glättung nach der Schreibpause, Auswahlschutz und Zwei-Finger-Gesten liegen in `Canvas.tsx` und `ink.ts`. Gestaltungsarbeit ändert diese Dateien nicht und behält `touch-action: none` sowie `user-select: none` auf `.paper-scroll`, `.sample-surface` und der Leinwand.

Ausgewähltes hat einen blauen Rahmen. Die Leiste dazu steht unter der Tinte, wo das Blatt meist noch leer ist, sonst darüber, und verschwindet beim Verschieben. Sie hat keinen Schatten, weil er auf der Schrift läge.
