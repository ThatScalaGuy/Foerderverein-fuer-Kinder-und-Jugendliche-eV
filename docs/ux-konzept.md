# UX-Konzept: interner Bereich und Elternformulare

Stand 10.12.2026. Grundlage: Code auf dem Branch `feat/implementation` (Commit 9dcc1a1), die Live-Formulare unter `fvm.cloud-app.de`, `docs/user-stories.md`, `docs/technisches-konzept.md` und `DESICCIONS.md` (D16, D17, D20, D31). Dieses Dokument ändert keinen Code. Es beschreibt, was gebaut werden soll, so genau, dass eine zweite Person danach umsetzen kann.

Auftrag des Auftraggebers:

1. Interne Bereiche (`/internal/*`): sauber, professionell, effizient. Alles in 1 bis 2 Klicks. Klare, genaue Fehlermeldungen. „Betrieb“ (`/internal/ops`) getrennt von der Facharbeit.
2. Elternformulare: eine Seite, die mitwächst. Erst Zeiten wählen, dann Essen. Fertige Abschnitte bleiben sichtbar, gesperrt und zusammengefasst, und lassen sich wieder öffnen.

Kurzfassung des Konzepts:

- Elternformulare werden zu einer Seite mit Abschnitten. Der Wochenplan für Mo bis Do mit Essen braucht 3 Auswahlen statt 16 Klicks.
- Der interne Bereich bekommt eine Seitenleiste mit Gruppen, eine Startseite als Arbeitsliste, eine Suche im Kopf und Sammelaktionen.
- „Betrieb“ wird ein eigener, optisch abgesetzter Block mit Unterseiten. Rundmail und Texte gehören nicht mehr dazu.
- Fehlermeldungen kommen aus einer zentralen Tabelle: Feld plus Code ergibt einen genauen deutschen Satz.
- Für den Kernumfang ist keine API-Änderung nötig. Fünf kleine Änderungen sind möglich und in 5.4 genau benannt.

## 0. Zählweise

Damit „vorher“ und „nachher“ vergleichbar sind:

- **Klick**: ein Tippen oder Mausklick. Ein natives Auswahlfeld (`select`) zählt 2 Klicks (öffnen, wählen). Enter in einem Suchfeld zählt 1 Klick.
- **Feld**: ein Textfeld, in das getippt wird. Felder zähle ich getrennt, weil sie sich nicht vermeiden lassen.
- **Seitenwechsel**: der sichtbare Inhalt wird ganz ersetzt.

## 1. Befunde

### 1.1 Klickzahlen heute und Ziel

| Nr. | Aufgabe | Weg heute | Heute | Ziel |
|---|---|---|---|---|
| K1 | Mittag anmelden: Mo bis Do, gleiche Endzeit, gleiches Essen, 1 Kind. Start `/mittag` | Liste (1), Kind (3 Felder, Weiter), Kontakte (3 Felder, Weiter), Wochenplan (4 Tage mal 2 Auswahlfelder = 16, Weiter), Prüfen (Häkchen, Senden) | 22 Klicks, 6 Felder, 5 Seitenwechsel | 9 Klicks, 6 Felder, 0 Seitenwechsel |
| K1a | davon nur der Wochenplan | je Tag: Endzeit (2) und Essen (2) | 16 Klicks | 3 Klicks |
| K2 | Ferien buchen: 5 Tage einer Woche, Abholung nicht zur frühesten Zeit. Start `/ferien` | Liste (1), 5 Häkchen, 5 Auswahlfelder Abholzeit (10), Weiter, Kind (Weiter), Kontakte (Weiter), Prüfen (2) | 21 Klicks, 6 Felder, 5 Seitenwechsel | 7 Klicks, 6 Felder, 0 Seitenwechsel |
| K2a | Ferien: nach „ausgebucht“ ohne den vollen Tag neu senden | zurück auf Schritt 1, dreimal Weiter durch unveränderte Schritte, Senden | 4 Klicks | 2 Klicks |
| K3 | Mitglied finden (angemeldet, Start Übersicht) | Navigation „Mitglieder“, Klick ins Suchfeld, tippen, Enter, Klick auf den Namen | 4 Klicks | 1 bis 2 Klicks |
| K4 | Antrag aufnehmen (Start Übersicht) | Kachel „Anträge“, Name, „Aufnehmen“ | 3 Klicks | 2 Klicks |
| K5 | 12 neue Mittagsanmeldungen übernehmen | „Prüfen“, dann je Anmeldung: Name, „Übernehmen“, zurück, Statusfilter neu setzen | 37 bis 61 Klicks | 4 Klicks |
| K6 | Wochenplan eines Kindes an einem Tag ändern | Mittag, Anmeldungen, Kind, „Plan ändern“ aufklappen, alle Tage neu eingeben, Speichern | ab 21 Klicks | 5 Klicks |
| K7 | Ferien-Tagesliste des nächsten Ferientags | Ferien, Belegung, Tagesliste | 3 Klicks | 1 Klick |
| K8 | Kündigung bestätigen, Mitglied wurde vorgeschlagen | Kachel, Name, „Zuordnen“, „Bestätigen“ | 4 Klicks | 2 Klicks |
| K9 | Kündigung zuordnen ohne Vorschlag | Mitglieds-ID von Hand aus der Adresszeile einer anderen Seite kopieren | praktisch nicht bedienbar | Suche im Feld, 2 Klicks |

Die Zahlen für „Ziel“ sind in Abschnitt 3 und 4 hergeleitet.

### 1.2 Alle Dienste

| Nr. | Befund | Fundstelle |
|---|---|---|
| A1 | **Navigation ohne Gruppen.** Bis zu 7 gleichrangige Links in der Kopfzeile. „Betrieb“ steht neben der täglichen Arbeit. Auf dem Telefon bricht die Zeile mehrfach um. | `web/ui/src/page.ts:154` (`main-nav`), `web/membership/src/intern.ts:536`, `web/care/src/intern.ts:56` |
| A2 | **„Rundmail“ liegt unter `/internal/outbox`**, Zustellfehler (der echte Postausgang) liegen auf der Betriebsseite. Die Begriffe sind vertauscht. | `web/ui/src/ops.ts:350` (`opsRoutes`), `web/ui/src/ops.ts:112` |
| A3 | **Betrieb ist eine einzige lange Seite** mit 5 Blöcken: Kennzahlen, Fristen, Zustellfehler, Sitzungen, Protokoll. Dienst-Kennzahlen stehen als rohe Schlüssel und JSON da. | `web/ui/src/ops.ts:47` (`FvOperations`), `:103` |
| A4 | **Gefährliche Aktionen ohne Rückfrage:** „Löschlauf freigeben“, „Sitzungen beenden“, „Ablehnen“ (Mittag), „Zurückweisen“ (Kündigung). Andere Stellen nutzen das Browserfenster `confirm()` (11 Stellen). Kein einheitliches Muster. | `web/ui/src/ops.ts:91`, `:133`, `web/care/src/intern-lunch.ts:224`, `web/membership/src/intern.ts:449` |
| A5 | **Rückmeldung steht oben auf der Seite**, die Aktion oft unten. Nach „Speichern“ sieht man auf langen Seiten nichts. | `web/ui/src/page.ts:72` (`messages`) |
| A6 | **Fehlerliste zeigt technische Schlüssel**, zum Beispiel „kontakte.0.email: Bitte ausfüllen.“ | `web/ui/src/page.ts:91` (`fieldList`) |
| A7 | **Fehlertexte sind allgemein.** `ungueltig` wird immer zu „Bitte prüfen Sie die Eingabe.“, egal ob E-Mail, PLZ oder Uhrzeit. Codes `zeit_ungueltig`, `zu_kurz`, `zyklus`, `ordner_oder_dokument` fehlen in der Tabelle und fallen auf denselben Satz. | `web/ui/src/elements.ts:266` (`codes`) |
| A8 | **Falscher Fehlercode im Frontend.** Der Server sendet bei Feldfehlern `validierung` (`internal/platform/web/errors.go`, `Invalid`). Das Frontend prüft auf `ungueltig`. Die Prüfung greift nie. Die e2e-Mocks senden ebenfalls `ungueltig` und verdecken das. | `web/care/src/public.ts:203`, `:333`, `web/membership/src/public.ts:66`, `web/e2e/membership.spec.ts:48`, `web/e2e/surveys.spec.ts:21` |
| A9 | **Ladefehler ohne Ausweg.** Die ganze Seite wird durch einen roten Kasten ersetzt. Kein „Erneut versuchen“, kein Weg zurück. | `web/ui/src/page.ts:79` |
| A10 | **Abgelaufene Sitzung verwirft Eingaben.** Bei 401 leitet die Seite sofort zur Anmeldung um. | `web/ui/src/api.ts`, Funktion `send` |
| A11 | **Filter und Suche** starten erst bei Enter oder beim Verlassen des Felds (`change`). Es gibt keinen Suchknopf und keinen Hinweis. Der Zustand steht nicht in der Adresse. Der Rückweg aus der Detailseite verliert den Filter. | `web/care/src/intern-lunch.ts:163`, `web/membership/src/intern.ts:184` |
| A12 | **Tabellen:** nur der Name ist ein Link, nicht die Zeile. Status ist reiner Text. Auf dem Telefon scrollen 7 Spalten seitlich. Der Inhalt ist auf 60rem begrenzt, auch für breite Listen. | `web/ui/src/elements.ts:161` (`FvTable`), `:25` |
| A13 | **Liste und Anlegen gemischt.** „Neues Schuljahr“, „Neuer Zeitraum“ und „Neuer Bereich“ stehen als Formular unter der Liste. | `web/care/src/intern-lunch.ts:30`, `web/care/src/intern-holiday.ts:30`, `web/documents/src/intern.ts:84` |
| A14 | **Aktionen versteckt in `<details>`** am Seitenende: Plan ändern, Betreuung beenden, Angaben korrigieren, Stammdaten ändern, Umbuchen, Hochladen. | `web/care/src/intern-lunch.ts:229`, `web/membership/src/intern.ts:265`, `web/care/src/intern-holiday.ts:275` |
| A15 | **Kein Seitentitel je Seite, kein Fokuswechsel.** `document.title` bleibt gleich. Nach Navigation springt die Seite nach oben, der Fokus bleibt auf dem alten Element. Screenreader erfahren den Wechsel nicht. | `web/ui/src/router.ts:38` |
| A16 | **`fv-auswahl` verknüpft den Fehlertext nicht** mit dem Feld (`aria-describedby` fehlt, bei `fv-feld` ist es da). | `web/ui/src/elements.ts`, Klasse `FvSelect` |
| A17 | **Öffentliche Kopfzeile zeigt Eltern den Knopf „Interner Bereich“.** Er nimmt auf dem Telefon eine eigene Zeile ein. | `web/ui/src/page.ts:115` |
| A18 | **Zwei fast gleiche `Form`-Basisklassen** in Betreuung und Mitgliedschaft. Jede Änderung am Ablauf muss doppelt gemacht werden. | `web/care/src/public.ts:76`, `web/membership/src/public.ts:19` |

### 1.3 fv-betreuung, öffentliche Formulare

| Nr. | Befund | Fundstelle |
|---|---|---|
| B1 | **`/mittag` und `/ferien` sind nur Listen.** Auch wenn genau ein Zeitraum offen ist, braucht es einen Klick auf „Zur Anmeldung“. | `web/care/src/public.ts:42` (`overview`), `BtList` |
| B2 | **Assistent mit 5 Seiten.** Jeder Schritt ersetzt die Seite. Frühere Eingaben sind nicht sichtbar. „Zurück“ geht nur einen Schritt. Die Schrittleiste ist nicht anklickbar. | `web/care/src/public.ts:123`, `:228`, `web/ui/src/elements.ts:125` (`FvSteps`) |
| B3 | **Wochenplan: 5 Kästen mit je 2 Auswahlfeldern.** Endzeit und Essen müssen für jeden Tag einzeln gewählt werden. Es gibt kein „für alle Tage“. Das ist der Satz des Auftraggebers: 4 bis 5 Klicks für ein Mittagessen. | `web/care/src/plan.ts:16` (`BtWeekPlan`), `:42`, `:46` |
| B4 | **Reihenfolge passt nicht zum Anliegen.** Mittag fragt erst Kind und Kontakte, dann den Plan. Ferien fragt erst die Tage. Eltern wollen zuerst sehen, ob und wann es passt. | `web/care/src/public.ts:123`, `:228` |
| B5 | **Erster Betreuungstag** ist mit dem Schuljahresbeginn vorbelegt, auch wenn der schon vorbei ist. | `web/care/src/public.ts:126` |
| B6 | **Ferien: Tage als lange Liste von Häkchen.** Kein Kalender, keine Wochenwahl, keine Summe. | `web/care/src/plan.ts:74` (`BtDayChoice`) |
| B7 | **Ferien: Abholzeit wird still auf die früheste Zeit gesetzt.** Wer nicht jedes Auswahlfeld prüft, bucht 12:00 statt 16:00. | `web/care/src/plan.ts:97` |
| B8 | **Freie Plätze sind nur so aktuell wie der Seitenaufruf.** Wer 10 Minuten für Kind und Kontakte braucht, sieht alte Zahlen. | `web/care/src/public.ts`, `BtHolidayForm.load` |
| B9 | **Nach „ausgebucht“ zurück auf Schritt 1** und dann dreimal „Weiter“ durch unveränderte Schritte. | `web/care/src/public.ts:257`, `web/e2e/care.spec.ts:52` |
| B10 | **Zweiter Kontakt ist immer als Kasten sichtbar**, obwohl freiwillig. Das Formular wirkt länger als es ist. | `web/care/src/entry.ts:78`, `:90` |
| B11 | **Kein Preis im System.** Weder Datenmodell noch API kennen einen Preis. `docs/technisches-konzept.md` schließt Gebühren ausdrücklich aus. „Preis live“ geht heute nicht. Siehe 4.3 und offene Frage 1. | `internal/care/holiday/holiday.go` (`DayInfo`), `docs/technisches-konzept.md:46` |
| B12 | **Öffentliche Formulare zählen gegen das Limit von 10 Sendungen je Stunde und Absender.** Jeder vermeidbare Fehlversuch kostet einen davon. Prüfung vor dem Senden ist deshalb Pflicht. | `internal/platform/guard/guard.go:84` |

### 1.4 fv-betreuung, intern

| Nr. | Befund | Fundstelle |
|---|---|---|
| B20 | **„Heute“ zeigt neue Anmeldungen nur für das laufende Schuljahr.** Anmeldungen für das nächste Schuljahr kommen vor dessen Beginn. Genau dann zeigt die Startseite sie nicht. | `internal/care/routes_internal.go:257` (`/today`), `web/care/src/intern.ts:22` (`BtToday`) |
| B21 | **Nächste Ferientage ohne Link** zur Tagesliste. | `web/care/src/intern.ts:46` |
| B22 | **Drei Ebenen bis zur Arbeit:** Mittag, Schuljahr wählen, dann Knopfzeile. Es gibt fast immer genau ein laufendes Schuljahr. Zwischen den Seiten eines Schuljahrs führen lose Textlinks. | `web/care/src/intern-lunch.ts:15`, `:53`, `:161` |
| B23 | **Keine Sammel-Übernahme.** Jede Anmeldung muss einzeln geöffnet und übernommen werden (K5). | `web/care/src/intern-lunch.ts:142` (`BtRegistrations`), `:223` |
| B24 | **„Plan ändern“ beginnt mit einem leeren Plan.** Für eine Änderung an einem Tag muss die ganze Woche neu eingegeben werden (K6). | `web/care/src/intern-lunch.ts:197` (`BtRegistration`, Feld `plan`) |
| B25 | **Einstellungen als Freitext:** Endzeiten als kommagetrennte Liste, Schließtage als Liste im Format `2027-05-07`. | `web/care/src/intern-lunch.ts:110`, `:118` |
| B26 | **Ferientage einzeln anlegen.** Für 3 Wochen sind das 15 Zeilen mit je Datum und Plätzen. | `web/care/src/intern-holiday.ts:112` |
| B27 | **Umbuchen mit drei Auswahlfeldern** in einem zugeklappten Bereich, ohne Bezug zur Zeile des Tages. | `web/care/src/intern-holiday.ts:275` |
| B28 | **Hinweise „mögliche Doppelbuchung“ und „noch nicht bestätigt“** stehen als Text im Namensfeld und lassen sich nicht filtern. | `web/care/src/intern-holiday.ts:178` (`BtBookings`) |

### 1.5 fv-mitglied

| Nr. | Befund | Fundstelle |
|---|---|---|
| M1 | **Übersicht zeigt nur Zahlen.** Wer „3 offene Anträge“ sieht, muss erst zur Liste. | `web/membership/src/intern.ts:46` (`MvOverview`) |
| M2 | **Keine Suche im Kopf.** Mitglied finden heißt: Liste öffnen, Feld anklicken, tippen, Enter (K3). | `web/membership/src/intern.ts:164` (`MvMembers`) |
| M3 | **Kündigung: Zuordnen und Bestätigen sind zwei Formulare.** Ohne Vorschlag wird eine „Mitglieds-ID“ verlangt, die nur in der Adresszeile der Akte steht (K9). | `web/membership/src/intern.ts:407` (`MvCancellationReview`), `:435` |
| M4 | **Antrag: Entscheidung am Seitenende**, vier Knöpfe in zwei Gruppen, Erfolgsmeldung oben. Nach der Aufnahme kein Weg zum nächsten Antrag. | `web/membership/src/intern.ts:104` (`MvApplication`), `:143` |
| M5 | **„Ehemalige“ und „Papierantrag erfassen“** sind nur als Textlink auf der Mitgliederliste erreichbar. | `web/membership/src/intern.ts:182` |
| M6 | **Beitritt: 5 Seiten.** Familie ist ein eigener Pflichtschritt, obwohl freiwillig. Die IBAN wird ohne Gliederung eingegeben und erst bei „Weiter“ geprüft. | `web/membership/src/public.ts:76` (`MvJoin`), `web/membership/src/forms.ts:145` |
| M7 | **Kündigung: eigene Prüfseite für 6 Felder.** Sie wiederholt nur, was eine Seite vorher stand. | `web/membership/src/public.ts:140` (`MvCancellation`) |

### 1.6 fv-dokumente

| Nr. | Befund | Fundstelle |
|---|---|---|
| D1 | **Hochladen, Unterordner, Umbenennen, Freigaben** liegen als zugeklappte Bereiche unter der Dateiliste. | `web/documents/src/intern.ts:119` (`DkFolder`), `:167` (`DkUpload`) |
| D2 | **Herunterladen braucht die Detailseite.** In der Liste gibt es keinen Knopf dafür. | `web/documents/src/intern.ts:60` (`docColumns`) |
| D3 | **Freigabe an eine Gruppe verlangt den technischen Gruppennamen** als Freitext („gruppe-vorstand“). | `web/documents/src/intern.ts:320` |
| D4 | **Freigabe an eine Person:** nach der Wahl steht die technische Kennung (`sub`) im Feld, nicht der Name. | `web/documents/src/intern.ts:323` |
| D5 | **Ordner als Emoji-Liste**, Papierkorb doppelt (Navigation und Textlink). | `web/documents/src/intern.ts:67` (`DkStart`) |

### 1.7 fv-abfragen

| Nr. | Befund | Fundstelle |
|---|---|---|
| U1 | **Auswertung liegt 2 Klicks tief** (Liste, Umfrage, Auswertung). | `web/surveys/src/intern.ts:31` (`AbList`), `:53` |
| U2 | **Link zum Verschicken steht als Text da**, ohne „Kopieren“. | `web/surveys/src/intern.ts:98` |
| U3 | **Auswertung ohne Balken und Anteile**, nur „Samstag: 1“. | `web/surveys/src/intern.ts:148` (`AbResults`) |
| U4 | **Umfrage öffentlich ist schon eine Seite.** Es fehlen: Sprung zum ersten Fehler, Fehlerliste, Fortschritt bei langen Umfragen. | `web/surveys/src/public.ts:31` (`AbUmfrage`) |

### 1.8 Was gut ist und bleiben muss

- Der Vorgangsschlüssel (`vorgang`) bleibt bis zum Ergebnis gleich. Ein Netzfehler erzeugt keine zweite Buchung. Nach „ausgebucht“ gibt es einen neuen Schlüssel.
- Sperrfeld `webseite`, Fassung von Datenschutz und Mandat im Auftrag.
- „Weiteres Kind anmelden“ behält Kontakte und Plan.
- Bestätigung per Link sendet erst beim Klick (`BtConfirm`).
- Labels, Fokusrahmen, `role="alert"`, Druckansichten, kein seitliches Scrollen auf dem Telefon (e2e `noSideScroll`).
- Maskierte IBAN in der Prüfung, volle IBAN nur auf Abruf.

## 2. Gestaltungsgrundsätze und kleines Designsystem

### 2.1 Grundsätze

1. **Eine Hauptaktion je Ansicht.** Sie ist der einzige gefüllte Knopf und steht immer an derselben Stelle (intern: oben rechts, Formular: am Ende des offenen Abschnitts).
2. **Auswählen statt aufklappen.** Wo es 2 bis 5 feste Werte gibt, stehen sie als Chips da. Auswahlfelder (`select`) nur ab 6 Werten.
3. **Erst der häufige Fall, dann die Ausnahme.** „Für alle Tage“ ist die erste Wahl. „Je Tag anders“ ist eine aufklappbare Ergänzung.
4. **Nichts still annehmen, was verbindlich ist.** Endzeit, Abholzeit und Essen werden nie ohne Tippen gesetzt.
5. **Rückmeldung dort, wo die Hand ist.** Erfolg als kurzer Hinweis unten am Bildschirm, Fehler am Feld und am Knopf.
6. **Der Weg zurück ist immer sichtbar.** Brotkrumen intern, „Ändern“ an jedem fertigen Abschnitt im Formular.
7. **Gleiche Dinge sehen gleich aus.** Listen, Details, Dialoge und Status nutzen in allen vier Diensten dieselben Bausteine aus `web/ui/src`.

### 2.2 Gestaltungswerte (Tokens)

Alle Werte als CSS-Variablen in `web/ui/src/styles.css`. Vorhandene Namen bleiben.

| Variable | Wert | Zweck |
|---|---|---|
| `--fv-primary` | `#1d5c63` (bleibt) | Hauptaktion, Links, gewählter Chip |
| `--fv-primary-dark` | `#154449` | Hover, Kopf der Seitenleiste |
| `--fv-accent` | `#b5520e` (bleibt) | Fokusrahmen |
| `--fv-error` | `#a4161a` (bleibt) | Fehler, gefährliche Aktion |
| `--fv-ok` | `#2b6a2f` (bleibt) | Erfolg, erledigt |
| `--fv-warn` | `#7a4f00` auf `#fff4d6` | Warnung, „letzter Platz“ |
| `--fv-ops` | `#39404a` | Band und Block „Betrieb“ |
| `--fv-text` | `#1b1f22` | Text |
| `--fv-muted` | `#4b555b` | Hinweise, Nebentext |
| `--fv-line` | `#c9cfd3` (bleibt) | Linien |
| `--fv-surface` | `#f5f7f8` | Seitenhintergrund intern, gesperrte Abschnitte |
| `--fv-space-1` bis `-6` | 0.25, 0.5, 0.75, 1, 1.5, 2rem | Abstände |
| `--fv-radius` | 0.4rem, Karten 0.6rem | Ecken |
| Schrift | Systemschrift (bleibt), Größen 0.875 / 1 / 1.125 / 1.375 / 1.75rem | Text klein, Text, h3, h2, h1 |
| Zielgröße | mindestens 2.75rem hoch (bleibt) | Knöpfe, Chips, Felder |
| Umbruchpunkte | 640px, 900px | Tabellen als Karten unter 640px, Seitenleiste ab 900px |

Farbe ist nie das einzige Merkmal. Gewählte Chips haben zusätzlich ein Häkchen, Status hat immer ein Wort. Alle Paare erfüllen mindestens Kontrast 4.5 zu 1.

### 2.3 Seitenrahmen

Es gibt zwei Rahmen, beide in `fv-seite` (`FvLayout`), gesteuert über ein Attribut `variant`.

**Öffentlich (`variant="public"`):** schmale Kopfzeile nur mit Vereinsname und Dienst. Kein Knopf „Interner Bereich“ (A17). Inhalt höchstens 40rem breit. Fußzeile: Datenschutz, klein „Anmeldung für Mitarbeitende“.

**Intern (`variant="intern"`):** ab 900px Seitenleiste links (15rem), Kopfzeile mit Suche und Konto, Inhalt bis 76rem. Unter 900px: Kopfzeile mit Menüknopf, die Seitenleiste öffnet als Schublade (natives `<dialog>`). Skizze in 3.1.

Jede Seite hat genau eine `h1`. Bei jedem Seitenwechsel setzt der Router `document.title` auf „h1 · Dienst“ und den Fokus auf die `h1` (A15).

### 2.4 Navigation

- Gruppen mit Überschrift: Arbeit, Kommunikation, Einstellungen, Betrieb. Höchstens 7 Einträge je Gruppe.
- Der aktive Eintrag trägt `aria-current="page"` und einen Balken links.
- Zähler an Einträgen, wenn Arbeit wartet („Anträge 3“). Der Zähler ist Text, kein reiner Farbpunkt.
- Unterseiten eines Objekts (Schuljahr, Zeitraum, Umfrage) haben Reiter direkt unter der `h1`. Reiter sind Links (`<nav>` mit `aria-current`), keine ARIA-Tabs. So bleiben sie verlinkbar.
- Brotkrumen über der `h1` ab der zweiten Ebene: „Mittag / Schuljahr 2027/28 / Anmeldungen / Mia Muster“.

### 2.5 Tabellen und Listen

- Werkzeugzeile über der Tabelle: links Suche und Filter-Chips, rechts Anzahl, Export, Drucken, Hauptaktion.
- Die ganze Zeile ist anklickbar. Technisch bleibt der Link in der ersten Spalte ein echtes `<a>`. Er wird per CSS über die Zeile gestreckt.
- Status als Abzeichen: Wort plus Farbe. Farben: grau (Entwurf, beendet), blau (eingegangen, offen), grün (übernommen, aktiv, bestätigt), rot (abgelehnt, Fehler), gelb (in Prüfung, Warteliste, unbestätigt).
- Kopfzeile bleibt beim Scrollen stehen. Sortieren per Klick auf die Spalte (vorhanden).
- Auswahlspalte nur, wenn es Sammelaktionen gibt. Die Aktionsleiste erscheint erst bei mindestens einer gewählten Zeile.
- Unter 640px wird jede Zeile zu einer Karte. Spalten haben eine Wichtigkeit 1 bis 3. Stufe 3 entfällt auf dem Telefon.
- Zahlen und Daten rechtsbündig, Datum immer `TT.MM.JJJJ`, mit Wochentag wo es um Tage geht.

### 2.6 Formulare

- Eine Spalte, Label über dem Feld, Feldbreite höchstens 32rem (bleibt).
- Pflichtfelder mit Stern, darüber einmal „* Pflichtfeld“. Freiwillige Felder tragen „(freiwillig)“ im Label.
- Freiwillige Gruppen sind zugeklappt hinter einem Textknopf („Zweiten Kontakt hinzufügen“).
- Prüfung: Formatfelder (E-Mail, PLZ, IBAN, Datum) beim Verlassen des Felds. Alles andere beim Klick auf „Weiter“ oder „Speichern“. Nie beim Tippen.
- Passende Tastatur auf dem Telefon: `type="email"`, `type="tel"`, `inputmode="numeric"` für PLZ, `autocapitalize="characters"` für IBAN. `autocomplete` wie heute.
- `maxlength` an jedem Textfeld passend zur Servergrenze (Vorname 100, Klasse 20, Telefon 50, Bemerkung 300). Dann kann `zu_lang` nicht mehr auftreten.

### 2.7 Schaltflächen

| Art | Aussehen | Einsatz |
|---|---|---|
| Hauptaktion | gefüllt, `--fv-primary` | genau eine je Ansicht: „Weiter“, „Speichern“, „Antrag aufnehmen“ |
| Nebenaktion | Rahmen, weißer Grund | „Drucken“, „Export“, „Abbrechen“ |
| Textknopf | wie Link | „Ändern“, „Je Tag anders wählen“ |
| Gefahr | gefüllt rot, nur im Dialog | „Stornieren“, „Ablehnen“, „Löschen“ |
| Chip | Pille, gewählt: gefüllt mit Häkchen | Auswahl von Tagen, Zeiten, Essen, Filtern |

Beschriftung: Verb plus Gegenstand („Buchung stornieren“, nicht „OK“). Während des Sendens: Knopf gesperrt, Text „Wird gespeichert …“, `aria-busy="true"`. Knöpfe werden sonst nicht gesperrt. Fehlt etwas, erklärt ein Klick, was fehlt.

### 2.8 Zustände

| Zustand | Muster |
|---|---|
| Leer | Ein Satz, was hier stehen wird, und die nächste Aktion: „Noch keine Anmeldungen. [Anmeldung erfassen]“. Bei aktivem Filter: „Kein Treffer für ‚meier‘. [Filter zurücksetzen]“ |
| Laden, erster Aufruf | Nach 300 ms „Wird geladen …“ im Inhaltsbereich (`aria-live="polite"`). Rahmen und Navigation stehen sofort. |
| Laden, erneut | Alte Daten bleiben sichtbar, dünner Balken oben im Inhalt (`hasData()` gibt es schon). |
| Ladefehler | Kasten mit Meldung, Knopf „Erneut versuchen“, Link zurück zur Liste. Klein darunter der Code, zum Beispiel „Fehlercode: stoerung“. Der Rahmen bleibt bedienbar (A9). |
| Erfolg | Hinweis unten am Bildschirm (`fv-hinweise`), 6 Sekunden, mit `role="status"`. Text sagt, was geschah und was folgt: „Übernommen. Die Familie erhält eine Mail.“ |
| Aktionsfehler | Meldung direkt über dem Knopf oder im Dialog, Fokus auf der Meldung. Feldfehler am Feld. |

### 2.9 Fehlermeldungen

**Regel für jeden Text:** sagen, was falsch ist und was zu tun ist. Kein technischer Schlüssel, kein „ungültig“ ohne Grund.

**Feldebene**

- Text steht unter dem Feld, rot, mit Symbol und Wort („Fehler:“ für Screenreader), verknüpft über `aria-describedby`, Feld mit `aria-invalid="true"`.
- Der Fehler verschwindet, sobald das Feld geändert wird.
- Nach „Weiter“ oder „Speichern“ springt der Fokus auf das erste fehlerhafte Feld.

**Seitenebene**

- Fehlerkasten über der Hauptaktion mit Überschrift und Liste. Jeder Eintrag ist ein Link zum Feld und nennt das Label, nicht den Schlüssel: „E-Mail (erster Kontakt): Bitte eine gültige Adresse eingeben.“
- Im Formular mit Abschnitten öffnet sich der erste Abschnitt mit Fehler. Die anderen tragen die Marke „Bitte prüfen“.
- Fehler ohne Feldbezug (Störung, Konflikt, Limit) stehen nur im Kasten, mit der passenden Aktion.

**Zuordnung der Server-Codes (oberste Ebene, Feld `fehler`)**

| Code | Status | Anzeige | Aktion |
|---|---|---|---|
| `validierung` mit `felder` | 422 | „Bitte prüfen Sie die markierten Felder.“ plus Liste | Fokus auf erstes Feld |
| `validierung` ohne `felder` | 422, 413, 415 | Text `meldung` vom Server (zum Beispiel Sperrfeld, „Die Anfrage ist zu groß.“) | keine |
| `geschlossen` | 409 | Text `meldung` vom Server (er ist schon genau, zum Beispiel „Die Frist zur Bestätigung ist abgelaufen. Die Plätze sind wieder frei.“) | öffentlich: „Zur Übersicht“. Intern: keine |
| `ausgebucht` | 409 | „Nicht gebucht. Inzwischen voll: Di 03.08. Es wurde kein Tag gebucht. Bitte wählen Sie neu.“ | Abschnitt Tage öffnet sich mit neuen Zahlen (4.3) |
| `konflikt` | 409 | Text `meldung` vom Server (er ist schon genau) | intern: „Neu laden“. Dokumente: Sonderfall Version (bleibt) |
| `nicht_angemeldet` | 401 | Dialog „Ihre Sitzung ist abgelaufen. Nach der Anmeldung müssen Sie die Eingaben auf dieser Seite wiederholen.“ | „Neu anmelden“ (statt sofort umzuleiten, A10) |
| `verboten` | 403 | „Dafür fehlt Ihnen die Berechtigung. Zuständig ist die Leitung oder der Vorstand.“ | „Zurück“ |
| `nicht_gefunden` | 404 | „Diesen Eintrag gibt es nicht, oder Sie haben keinen Zugriff.“ | Link zur Liste |
| `zu_viele_anfragen` | 429 | Text `meldung` vom Server, ergänzt um „Ihre Eingaben bleiben erhalten.“ | „In einigen Minuten erneut senden“ |
| `stoerung` | 503 oder kein Netz | „Der Dienst antwortet gerade nicht. Ihre Eingaben bleiben erhalten. Sie können erneut senden: Die Buchung wird nicht doppelt angelegt.“ Der letzte Satz nur bei Formularen mit `vorgang`, mit dem passenden Wort (Buchung, Anmeldung, Antrag). | „Erneut senden“ |

**Zuordnung der Feld-Codes (Feld `felder`)**

Die Suche läuft in drei Stufen: genauer Schlüssel `feld.code`, dann Muster mit `*`, dann nur der Code. Die Tabelle ersetzt `codes` in `web/ui/src/elements.ts` und zieht nach `web/ui/src/errors.ts`. Die Codes stammen aus dem Go-Code (`web.Fields` in `internal/`).

| Schlüssel | Text |
|---|---|
| `pflicht` | „Bitte ausfüllen.“ |
| `*.email.pflicht`, `email.pflicht` | „Bitte eine E-Mail-Adresse eingeben. Dorthin geht die Bestätigung.“ |
| `*.email.ungueltig`, `email.ungueltig` | „Bitte eine gültige E-Mail-Adresse eingeben, zum Beispiel name@beispiel.de.“ |
| `email.nur_erziehungsberechtigte` | „Eine E-Mail-Adresse ist nur bei Erziehungsberechtigten möglich.“ |
| `plz.ungueltig` | „Die PLZ hat 5 Ziffern.“ |
| `iban.pruefziffer` | „Die IBAN ist nicht gültig. Bitte prüfen Sie die Ziffern.“ |
| `mandat_zustimmung.pflicht` | „Bitte erteilen Sie das Mandat.“ |
| `wochenplan.pflicht` | „Bitte mindestens einen Betreuungstag wählen.“ |
| `wochenplan.*.ende.ungueltig` | „Diese Endzeit gibt es am {Wochentag} nicht. Bitte neu wählen.“ |
| `wochenplan.*.essen.pflicht` | „Bitte für {Wochentag} ein Essen oder ‚kein Essen‘ wählen.“ |
| `wochenplan.*.essen.kein_essenstag` | „Am {Wochentag} gibt es kein Mittagessen.“ |
| `wochenplan.*.essen.ohne_betreuung` | „Essen gibt es nur an Tagen mit Betreuung.“ |
| `wochenplan.*.hausaufgaben.ohne_betreuung` | „Hausaufgabenbetreuung gibt es nur an Tagen mit Betreuung.“ |
| `wochenplan.*.hausaufgaben.nicht_moeglich` | „Am {Wochentag} gibt es zu dieser Zeit keine Hausaufgabenbetreuung.“ |
| `wochenplan.kein_tarif` | „Für diese Auswahl gibt es keinen Tarif. Bitte weniger Tage oder kürzere Zeiten wählen.“ |
| `mitglied.pflicht` | „Bitte Ja oder Nein wählen.“ |
| `beginn.pflicht`, `beginn.ungueltig`, `beginn.ausserhalb` | „Der erste Betreuungstag muss im Schuljahr liegen ({Beginn} bis {Ende}).“ |
| `gueltig_ab.ausserhalb` | „Das Datum muss im Schuljahr liegen.“ |
| `gueltig_ab.vergangenheit` | „Das Datum liegt in der Vergangenheit.“ |
| `tage.pflicht` | „Bitte mindestens einen Tag wählen.“ |
| `tage.zu_viele` | „Höchstens 60 Tage je Buchung.“ |
| `tage.ungueltig` (Buchung) | „Bitte für jeden gewählten Tag eine Abholzeit wählen.“ |
| `tage.zeit_ungueltig`, `ende.zeit_ungueltig` | „Diese Abholzeit gibt es an einem der gewählten Tage nicht. Bitte neu wählen.“ |
| `tage.ungueltig` (Einstellungen des Zeitraums) | „Bitte prüfen Sie die Tage: jedes Datum nur einmal, Plätze von 0 bis 1000.“ |
| `kind.*.zu_lang`, `*.zu_lang`, `zu_lang` | „Die Eingabe ist zu lang.“ (tritt mit `maxlength` nicht mehr auf) |
| `bemerkung.zu_lang` | „Höchstens 300 Zeichen.“ |
| `kontakte.zu_viele`, `angehoerige.zu_viele`, `zu_viele` | „Zu viele Einträge.“ |
| `kennung.pflicht` | „Bitte eine Kennung eingeben. Sie wird Teil des Links.“ |
| `kennung.ungueltig` | „Bitte nur Kleinbuchstaben, Ziffern und Bindestrich verwenden.“ |
| `kennung.vergeben`, `name.vergeben`, `vergeben` | „Diesen Namen gibt es schon. Bitte einen anderen wählen.“ |
| `anmeldung_bis.vor_beginn`, `ende.vor_beginn` | „Das Ende liegt vor dem Beginn.“ |
| `letzter_tag.vor_beginn` | „Der letzte Tag liegt vor dem ersten Betreuungstag.“ |
| `wirksam_zum.vor_eingang` | „Das Datum liegt vor dem Eingang der Kündigung.“ |
| `ende_wunsch.ungueltig`, `eintritt_wunsch.ungueltig`, `eintritt_am.ungueltig`, `wirksam_zum.ungueltig`, `beschlossen_am.ungueltig`, `datum.ungueltig` | „Bitte ein gültiges Datum wählen.“ |
| `zeiten.ungueltig`, `zeiten_je_tag.ungueltig` | „Bitte Uhrzeiten im Format 14:00 angeben.“ |
| `schliesstage.ungueltig` | „Bitte gültige Tage angeben.“ (tritt mit dem Datumsfeld aus 3.5 nicht mehr auf) |
| `kapazitaet.ungueltig` | „Bitte eine Zahl von 0 bis 1000 eingeben.“ |
| `haltezeit_stunden.ungueltig` | „Bitte 1 bis 168 Stunden angeben.“ |
| `erinnerung.tage_vorher.ungueltig` | „Bitte 1 bis 60 Tage angeben.“ |
| `zielgruppe.ungueltig`, `erinnerung.zielgruppe.ungueltig` | „Bitte eine Empfängergruppe wählen.“ |
| `mitglied.unbekannt` | „Dieses Mitglied gibt es nicht in der aktiven Liste.“ |
| `empfaenger.unbekannt` | „Diese Person hat sich noch nie angemeldet.“ |
| `empfaenger.ungueltig` | „Bitte eine Gruppe oder Person wählen.“ |
| `eltern.unbekannt` | „Den übergeordneten Ordner gibt es nicht mehr.“ |
| `eltern.zyklus` | „Ein Ordner kann nicht in sich selbst liegen.“ |
| `datei.pflicht` | „Bitte eine Datei wählen.“ |
| `datei.leer` | „Die Datei ist leer.“ |
| `datei.typ_nicht_erlaubt` | „Dieser Dateityp ist nicht erlaubt. Erlaubt sind: {Liste}.“ |
| `datei.name_ungueltig` | „Der Dateiname enthält nicht erlaubte Zeichen.“ |
| `q.zu_kurz` | „Bitte mindestens 2 Zeichen eingeben.“ |
| `felder.pflicht`, `felder.ungueltig` | „Bitte 1 bis 50 Fragen angeben.“ |
| `felder.*.werte.ungueltig` | „Bitte 2 bis 30 Antwortmöglichkeiten angeben, eine je Zeile.“ |
| `felder.*.werte.zu_lang` | „Eine Antwortmöglichkeit hat höchstens 100 Zeichen.“ |
| `frist.ungueltig` | „Bitte Datum und Uhrzeit angeben.“ |
| `ungueltig` (Rest) | „Bitte prüfen Sie die Eingabe.“ |

Technische Felder werden nie am Feld gezeigt, sondern als Seitenmeldung:

| Schlüssel | Seitenmeldung |
|---|---|
| `vorgang.ungueltig` | „Im Formular ist ein technischer Fehler aufgetreten. Bitte laden Sie die Seite neu.“ |
| `datenschutz_fassung.ungueltig`, `mandat_fassung.ungueltig` | „Die Hinweise wurden inzwischen geändert. Bitte laden Sie die Seite neu und bestätigen Sie erneut.“ |
| `werte.ungueltig` (Antwort auf eine Umfrage) | „Die Fragen wurden inzwischen geändert. Bitte laden Sie die Seite neu.“ |
| `status.ungueltig`, `sortierung.ungueltig`, `art.ungueltig`, `ziel.ordner_oder_dokument`, `basis.pflicht` | „Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.“ |

Derselbe Schlüssel kann je Seite etwas anderes bedeuten (`tage` in der Buchung und in den Einstellungen). Deshalb nimmt die Funktion eine kleine Tabelle mit Abweichungen der Seite entgegen, die zuerst gilt.

Für die Liste auf Seitenebene gibt es eine zweite kleine Tabelle `fieldLabel`: `kontakte.0.email` wird zu „E-Mail (erster Kontakt)“, `kind.klasse` zu „Klasse“, `wochenplan.mo.essen` zu „Essen am Montag“.

### 2.10 Fokus und Tastatur

- Sprunglink „Zum Inhalt“ als erstes Element.
- Sichtbarer Fokusrahmen bleibt (3px, `--fv-accent`).
- Chips sind native `input type="radio"` oder `type="checkbox"` in einem `fieldset` mit `legend`. Pfeiltasten und Leertaste wirken ohne eigenen Code.
- Enter in einem offenen Abschnitt wirkt wie „Weiter“.
- Dialoge sind native `<dialog>` (`fv-dialog`). Esc schließt, der Fokus kehrt zum Auslöser zurück.
- Intern: Taste `/` setzt den Fokus in die Suche im Kopf, wenn kein Feld aktiv ist.
- Nach „Weiter“ geht der Fokus auf die Überschrift des nächsten Abschnitts. Nach „Ändern“ auf die Überschrift des geöffneten Abschnitts.
- Bewegung (Scrollen zum Abschnitt) ist weich, außer bei `prefers-reduced-motion`.

### 2.11 Mobil

- Elternformulare werden zuerst für 360px Breite entworfen. Alle Chips einer Gruppe passen in höchstens 2 Zeilen.
- Lange Abschnitte (Ferienkalender) haben eine Leiste am unteren Rand des Bildschirms mit Summe und „Weiter“.
- Intern: Schublade statt Seitenleiste, Tabellen als Karten, Sammelaktionen als Leiste am unteren Rand.
- Der Test `noSideScroll` gilt weiter für jede Seite.

## 3. Interner Bereich

### 3.1 Rahmen

Ab 900px Breite:

```
+----------------------+-----------------------------------------------------+
| Förderverein         | [ Suche: Name, Nummer, E-Mail, Ort        ( / ) ]   |
| Mitglieder           |                                   Anna Vorstand  v  |
+----------------------+-----------------------------------------------------+
|                      | Übersicht                         Stand 10.12. 14:32|
| ARBEIT               |                                                     |
| > Übersicht          |  (Inhalt, höchstens 76rem breit)                    |
|   Anträge        3   |                                                     |
|   Kündigungen    1   |                                                     |
|   Mitglieder         |                                                     |
|   Ehemalige          |                                                     |
|                      |                                                     |
| KOMMUNIKATION        |                                                     |
|   Rundmail           |                                                     |
|   Texte              |                                                     |
|                      |                                                     |
|======================|                                                     |
| BETRIEB              |                                                     |
|   Status         !   |                                                     |
|   Postausgang    2   |                                                     |
|   Fristen            |                                                     |
|   Sitzungen          |                                                     |
|   Protokoll          |                                                     |
+----------------------+-----------------------------------------------------+
```

Unter 900px:

```
+------------------------------------------+
| [Menü]  Mitglieder             [Suche]   |
+------------------------------------------+
| Übersicht                                |
| ...                                      |
+------------------------------------------+
```

„Menü“ öffnet die Seitenleiste als Schublade von links. Ein Klick auf einen Eintrag schließt sie. „Suche“ klappt das Suchfeld über die volle Breite auf.

Regeln:

- Die Seitenleiste zeigt nur, was die Rolle darf (wie heute über `roles` je Eintrag).
- Das Konto-Menü oben rechts enthält Name, Rollen in Klartext („Betreuungsleitung“) und „Abmelden“.
- Die Suche im Kopf gibt es in fv-mitglied (Mitglieder) und fv-dokumente (Dokumente). In fv-betreuung sucht sie Kinder im aktuellen Schuljahr und im aktuellen Ferienzeitraum. In fv-abfragen entfällt sie.

### 3.2 Navigation je Dienst

Seitenpfade bleiben englisch (D31). Neu sind nur Pfade im Frontend. Der Server liefert für jeden Pfad unter `/internal/` dieselbe Seite aus (`internal/platform/web/web.go`, `UI`), dort ist nichts zu ändern.

**fv-mitglied** (Rolle `mitglied-vorstand`, Bankdaten zusätzlich `mitglied-mandat`)

| Gruppe | Eintrag | Pfad | Zähler |
|---|---|---|---|
| Arbeit | Übersicht | `/internal` | |
| | Anträge | `/internal/applications` | offene Anträge |
| | Kündigungen | `/internal/cancellations` | offene Kündigungen |
| | Mitglieder | `/internal/members` | |
| | Ehemalige | `/internal/former` | |
| Kommunikation | Rundmail | `/internal/mailings` (neu, bisher `/internal/outbox`) | |
| | Texte | `/internal/texts` | |
| Betrieb | siehe 3.8 | `/internal/ops/...` | Zustellfehler |

Zähler kommen aus `GET /internal/overview` (vorhanden). Der Rahmen lädt sie beim Start und nach jeder Aktion neu.

| Aufgabe | Weg | Klicks |
|---|---|---|
| Mitglied finden | Taste `/` oder Klick in die Suche, tippen, Enter auf dem ersten Treffer | 1 bis 2 |
| Antrag aufnehmen | Übersicht: Zeile des Antrags, „Antrag aufnehmen“ | 2 |
| Kündigung bestätigen | Übersicht: Zeile, „Zuordnen und bestätigen“ | 2 |
| Papierantrag erfassen | Übersicht: Schnellaktion „Papierantrag“ | 1 |
| Papierkündigung erfassen | Übersicht: Schnellaktion „Papierkündigung“ | 1 |
| Rundmail schreiben | Seitenleiste „Rundmail“, „Neue Rundmail“ | 2 |
| Mitgliederliste exportieren | Seitenleiste „Mitglieder“, „Export“ | 2 |
| Zustellfehler ansehen | Seitenleiste „Postausgang“ | 1 |

**fv-betreuung** (Rollen `betreuung-team`, `betreuung-leitung`)

| Gruppe | Eintrag | Pfad | Rolle |
|---|---|---|---|
| | Heute | `/internal` | Team |
| Mittag, mit Name des Schuljahrs und „wechseln“ | Tagesliste | `/internal/lunch/:slug/day/:heute` | Team |
| | Anmeldungen (Zähler: eingegangen) | `/internal/lunch/:slug/registrations` | Team |
| | Essensmengen | `/internal/lunch/:slug/meals/:heute` | Team |
| | Einstellungen | `/internal/lunch/:slug` | Leitung |
| Ferien, mit Name des Zeitraums und „wechseln“ | Belegung | `/internal/holiday/:slug/occupancy` | Team |
| | Buchungen | `/internal/holiday/:slug/bookings` | Team |
| | Einstellungen | `/internal/holiday/:slug` | Leitung |
| Kommunikation | Rundmail | `/internal/mailings` | Leitung |
| | Texte | `/internal/texts` | Leitung |
| Betrieb | siehe 3.8 | `/internal/ops/...` | Leitung |

Welches Schuljahr und welcher Zeitraum in der Seitenleiste stehen:

1. Steht ein `:slug` in der Adresse, gilt der.
2. Sonst der zuletzt gewählte (im `sessionStorage` des Tabs).
3. Sonst beim Schuljahr: das laufende, sonst das offene mit dem nächsten Beginn. Beim Zeitraum: der nicht archivierte mit dem nächsten künftigen Tag.

Die Listen kommen aus `GET /internal/lunch/school-years` und `GET /internal/holiday/periods` (vorhanden). „wechseln“ führt auf `/internal/lunch` und `/internal/holiday`. Dort stehen alle Schuljahre und Zeiträume als Liste, mit dem Knopf „Neues Schuljahr“ und „Neuer Zeitraum“ (öffnet einen Dialog, A13).

| Aufgabe | Weg | Klicks |
|---|---|---|
| Tagesliste heute sehen | steht auf „Heute“ | 0 |
| Tagesliste drucken | „Heute“: „Drucken“ | 1 |
| Neue Anmeldungen übernehmen | „Heute“: Kachel „Neue Anmeldungen“, „Alle auswählen“, „Übernehmen“, Rückfrage | 4, davon 2 bis zur Liste |
| Anmeldung am Telefon erfassen | „Heute“: Schnellaktion „Anmeldung erfassen“ | 1 |
| Wochenplan eines Kindes ändern | Seitenleiste „Anmeldungen“, Kind, „Plan ändern“ | 3 bis zum Dialog |
| Essensmengen der Woche | Seitenleiste „Essensmengen“ | 1 |
| Belegung der Ferien | Seitenleiste „Belegung“ | 1 |
| Tagesliste des nächsten Ferientags | „Heute“: Kachel „Nächster Ferientag“ | 1 |
| Buchung stornieren | Suche im Kopf nach dem Kind, Treffer, „Tag stornieren“, Rückfrage | 2 bis zur Buchung |

**fv-dokumente** (jede angemeldete Person, Verwaltung `dokumente-verwaltung`)

| Gruppe | Eintrag | Pfad | Rolle |
|---|---|---|---|
| Arbeit | Dokumente | `/internal` | alle |
| | Papierkorb | `/internal/trash` | alle |
| Verwaltung | Freigaben | `/internal/admin` | Verwaltung |
| Betrieb | siehe 3.8 | `/internal/ops/...` | Verwaltung |

| Aufgabe | Weg | Klicks |
|---|---|---|
| Dokument finden und laden | Suche im Kopf, tippen, Enter, „Herunterladen“ in der Trefferzeile | 2 |
| Dokument hochladen | im Ordner: „Hochladen“, Datei wählen, „Hochladen“ | 2 plus Dateiwahl |
| Neue Version hochladen | Trefferzeile, „Neue Version“ | 2 |
| Ordner freigeben | im Ordner: „Freigaben“, Gruppe wählen, „Freigeben“ | 3 |

**fv-abfragen** (Rolle `abfragen-pflege`)

| Gruppe | Eintrag | Pfad |
|---|---|---|
| Arbeit | Umfragen | `/internal` |
| Einstellungen | Texte | `/internal/texts` |
| Betrieb | siehe 3.8 | `/internal/ops/...` |

| Aufgabe | Weg | Klicks |
|---|---|---|
| Auswertung ansehen | Zeile der Umfrage: „Auswertung“ | 1 |
| Link kopieren | Zeile der Umfrage: „Link kopieren“ | 1 |
| Neue Umfrage | „Neue Umfrage“ | 1 |
| Umfrage beenden | Zeile, „Beenden“, Rückfrage | 3 |

### 3.3 Startseiten

Die Startseite ist eine Arbeitsliste, keine Zahlentafel. Sie beantwortet: Was wartet auf mich? Was mache ich oft?

**fv-mitglied, „Übersicht“**

```
Übersicht                                            Stand 10.12.2026, 14:32
[+ Papierantrag]  [+ Papierkündigung]  [Neue Rundmail]

(!) 2 Mails konnten nicht zugestellt werden.  [Postausgang ansehen]

Offene Anträge (3)                                        [Alle Anträge]
+----------------------+----------------+-------------+------------------+
| Muster, Max          | 08.12., 19:04  | Eingegangen | Margetshöchheim  |
| Beispiel, Eva        | 07.12., 08:15  | In Prüfung  | Würzburg         |
| Test, Tom            | 05.12., 12:40  | Eingegangen | Erlabrunn        |
+----------------------+----------------+-------------+------------------+

Offene Kündigungen (1)                                [Alle Kündigungen]
+----------------------+----------------+-------------+------------------+
| Alt, Anna            | 09.12., 10:22  | Eingegangen | Angabe: Nr. 112  |
+----------------------+----------------+-------------+------------------+

Austritte in den nächsten 60 Tagen (2)          Mitglieder gesamt: 214
  31.12.2026  Alt, Anna (112)
  31.01.2027  Fort, Felix (87)
```

Daten: `GET /internal/overview` (Zahlen und `anstehende_austritte` als Liste für 60 Tage), `GET /internal/applications`, `GET /internal/cancellations` (alle vorhanden, „offen“ wird wie heute im Frontend gefiltert). Die Listen liefern Name, Eingang, Status, Ort und bei Kündigungen `mitgliedsnummer_angabe`. Hinweise auf Dubletten (`moegliche_dubletten`) und Vorschläge für das Mitglied (`vorschlaege`) liefert nur die Detailseite. Sie erscheinen deshalb erst dort. Sollen sie schon in der Liste stehen, braucht es O5 aus 5.4. Jede Zeile führt zur Detailseite. Leere Blöcke zeigen einen Satz („Keine offenen Anträge.“) statt einer leeren Tabelle.

**fv-betreuung, „Heute“**

```
Heute, Do 10.12.2026                                 Stand 10.12.2026, 07:55
[+ Anmeldung erfassen]  [+ Ferienbuchung erfassen]  [Tagesliste drucken]

+---------------------+ +----------------------+ +------------------------+
| Mittag heute        | | Neue Anmeldungen     | | Nächster Ferientag     |
| 23 Kinder           | | 4 in 2027/28         | | Mo 21.12.  8 von 10    |
| Essen: 9 veg.,      | | 0 in 2026/27         | | belegt                 |
| 11 nicht veg.       | | [Prüfen]             | | [Tagesliste]           |
| [Essensmengen]      | |                      | |                        |
+---------------------+ +----------------------+ +------------------------+

Tagesliste Mittag
  bis 13:00   Muster, Mia (2b)       vegetarisch         0931 1234
              Klein, Ben (1a)        kein Essen          0931 5678
  bis 14:00   ...

Nächste Ferientage
  Mo 21.12.  Weihnachtsferien   8 von 10   [Tagesliste]
  Di 22.12.  Weihnachtsferien   10 von 10  voll  [Tagesliste]
```

- „Neue Anmeldungen“ zählt je nicht archiviertem Schuljahr die Anmeldungen im Status „eingegangen“ (B20). Daten: Liste der Schuljahre, dann je offenem Schuljahr `GET /internal/lunch/school-years/{id}/registrations?status=eingegangen`. Das sind 1 bis 2 Abrufe mehr. Keine API-Änderung.
- Der Link zur Ferien-Tagesliste braucht die Kennung des Zeitraums. `GET /internal/today` liefert sie nicht. Das Frontend ordnet den Tag über `GET /internal/holiday/periods` zu (jeder Zeitraum enthält seine Tage mit `id`). Eine kleine API-Ergänzung wäre einfacher, siehe 5.4 (O3).

**fv-dokumente, Start:** Suchfeld groß oben, darunter „Bereiche“ als Karten (Name, Ihr Recht), „Für Sie freigegeben“, „Zuletzt geändert“ als Tabelle mit „Herunterladen“ je Zeile. „Neuer Bereich“ ist ein Knopf oben rechts (nur Verwaltung) und öffnet einen Dialog.

**fv-abfragen, Start:** die Liste der Umfragen ist die Startseite (3.4).

### 3.4 Listenmuster

Jede Liste folgt demselben Aufbau. Beispiel Mittagsanmeldungen:

```
Mittag / Schuljahr 2027/28
Anmeldungen                                        [+ Anmeldung erfassen]
[Tagesliste] [Anmeldungen 4] [Essensmengen] [Einstellungen]

[ Kind suchen ............ ]
(Eingegangen 4) (Übernommen 61) (Abgelehnt 2) (Beendet 3) (Alle 70)
[Weitere Filter v]                           4 Einträge  [Export] [Drucken]

+---+----------------+-----+-------------+----------+-----------------------+
|[ ]| Kind           | Kl. | Status      | Beginn   | Plan                  |
+---+----------------+-----+-------------+----------+-----------------------+
|[x]| Muster, Mia    | 2b  | Eingegangen | 14.09.27 | Mo Di Mi Do bis 14:00 |
|[x]| Klein, Ben     | 1a  | Eingegangen | 14.09.27 | Mo bis Fr bis 13:00   |
|[ ]| ...            |     |             |          |                       |
+---+----------------+-----+-------------+----------+-----------------------+

+--------------------------------------------------------------------------+
| 2 ausgewählt     [Übernehmen]   [Ablehnen ...]     [Auswahl aufheben]    |
+--------------------------------------------------------------------------+
```

Regeln:

- **Suche** filtert beim Tippen, mit 250 ms Verzögerung. Kein Enter nötig (A11).
- **Filter-Chips** für den Status, mit Anzahl, wenn die Liste ganz geladen ist. Der häufigste Arbeitsfilter ist vorgewählt (Anmeldungen: „Eingegangen“, wenn es welche gibt, sonst „Übernommen“).
- **Weitere Filter** (Wochentag, Endzeit, Stichtag „Plan am“) sind zugeklappt. Ein aktiver Filter zeigt sich als Chip mit „x“.
- **Zustand in der Adresse:** `?status=eingegangen&suche=mu&sortierung=-eingang`. Geschrieben wird mit `history.replaceState`, ohne die Seite neu aufzubauen. Der Rückweg aus der Detailseite stellt Filter und Scrollposition wieder her.
- **Zeile** anklickbar, führt zur Detailseite. Aktionen in der Zeile nur, wenn sie ohne Blick auf die Details sicher sind („Herunterladen“, „Link kopieren“, „Erneut senden“).
- **Export und Drucken** nutzen denselben Filter wie die Anzeige (ist heute schon so).
- **Telefon:** Karten statt Tabelle. Karte = Name, Status-Abzeichen, eine Zeile Nebenangaben.

Anwendung je Liste:

| Liste | Suche | Filter-Chips | Hauptaktion | Zeilenaktion | Sammelaktion |
|---|---|---|---|---|---|
| Anträge | Name, Ort | offen, alle, je Status | Papierantrag | keine | keine (jede Aufnahme wird geprüft) |
| Kündigungen | Name | offen, alle, je Status | Papierkündigung | keine | keine |
| Mitglieder | Server-Suche wie heute | aktiv, gekündigt, alle | Papierantrag | keine | keine |
| Ehemalige | Server-Suche | keine | keine | keine | keine |
| Mittagsanmeldungen | Kind | Status | Anmeldung erfassen | keine | Übernehmen, Ablehnen |
| Ferienbuchungen | Kind, Nummer | alle, unbestätigt (`unbestaetigt`), mögliche Doppelbuchung (`moegliche_doppelbuchung`), Warteliste (Status der `plaetze`) | Buchung erfassen | keine | Stornieren (vorhanden) |
| Rundmails | Betreff | Entwurf, versendet | Neue Rundmail | keine | keine |
| Dokumente im Ordner | Titel | keine | Hochladen | Herunterladen | keine |
| Papierkorb | Titel | keine | keine | Wiederherstellen | keine |
| Umfragen | Titel | Entwurf, offen, beendet | Neue Umfrage | Auswertung, Link kopieren | keine |
| Zustellfehler | Empfänger | Fehler, aufgegeben | keine | Erneut senden | Erneut senden |

### 3.5 Detailmuster

```
Anträge / Muster, Max
Antrag Max Muster   [Eingegangen]                eingegangen 08.12.2026, 19:04

(!) Mögliche Dublette: Muster, Maximilian (Nr. 112)  [Akte ansehen]

+-------------------------------------+ +----------------------------------+
| Mitglied                            | | Entscheidung                     |
|  Max Muster                         | |  Eintritt am  [10.12.2026]       |
|  Hauptstr. 1, 97276 Margetshöchheim | |  [ Antrag aufnehmen ]            |
|  max@example.org, 0931 1234         | |  [In Prüfung nehmen]             |
| Familie                             | |  Ablehnen ...   Zurückgezogen ...|
|  Kind: Lea Muster                   | |                                  |
| Mandat                              | |  Notiz                           |
|  Max Muster, IBAN endet auf 3000    | |  [                          ]    |
|  Fassung 3                          | +----------------------------------+
+-------------------------------------+
```

Regeln:

- **Kopf:** Brotkrumen, Titel, Status-Abzeichen, Eingang.
- **Warnungen** (Dublette, Papierkorb, Schließtag) stehen direkt unter dem Kopf.
- **Aktionsfeld** rechts neben den Daten, auf dem Telefon als feste Leiste am unteren Rand. Die Hauptaktion ist ohne Scrollen sichtbar (M4, A14).
- **Seltene und gefährliche Aktionen** sind Textknöpfe mit „...“. Sie öffnen einen Dialog (`fv-dialog`) mit Erklärung, Pflichtangaben und dem roten Knopf.
- **Bearbeiten** öffnet einen Dialog mit dem Formular statt eines zugeklappten Bereichs: „Stammdaten ändern“, „Angehörige ändern“, „Angaben korrigieren“, „Plan ändern“, „Umbuchen“, „Neue Version“, „Freigaben“.
- **Nach der Entscheidung** zeigt die Seite einen grünen Kasten mit dem Ergebnis und dem Knopf „Nächster offener Antrag“. Das spart den Rückweg über die Liste.
- **Verlauf** steht als letzter Block, zugeklappt ab 5 Einträgen.

Einzelne Detailseiten:

| Seite | Änderung |
|---|---|
| Antrag (`MvApplication`) | Aufbau wie oben. „Ablehnen“ und „Zurückgezogen“ als Dialog mit Notiz und dem Hinweis „Die Bankdaten werden gelöscht.“ |
| Kündigung (`MvCancellationReview`) | Ein Aktionsfeld statt zwei Formularen: Mitglied (Vorschlag vorgewählt, sonst Suchfeld nach Name oder Nummer), „Wirksam zum“ (vorbelegt mit dem Vorschlag), Knopf „Zuordnen und bestätigen“. Das Frontend ruft `assign` und danach `confirm` auf. Ist schon zugeordnet, nur `confirm`. Schlägt `confirm` fehl, bleibt der Stand „zugeordnet“ und die Meldung nennt den Grund. „Zurückweisen ...“ als Dialog mit Grund (M3, K8, K9). |
| Akte (`MvRecord`) | Blöcke: Stammdaten, Familie, Mandat, Kündigungen, Verlauf. Je Block ein Textknopf „Ändern“. Bankdaten wie heute nur auf Abruf. |
| Mittagsanmeldung (`BtRegistration`) | Aktionsfeld: „Übernehmen“, „Ablehnen ...“. Der aktuelle Wochenplan steht als Wochenraster da. „Plan ändern“ öffnet den Dialog mit dem Wochenplan aus 4.2, **vorbelegt mit dem aktuellen Plan**, plus „Gültig ab“ (B24, K6). „Betreuung beenden ...“ als Dialog. |
| Ferienbuchung (`BtBooking`) | Je Tag eine Zeile mit „Umbuchen“ und „Stornieren“. „Umbuchen“ öffnet den Dialog mit vorbelegtem „Von“ (B27). „Nachrücken“ bei Warteliste. |
| Schuljahr, Einstellungen (`BtSchoolYear`) | Endzeiten je Wochentag als Liste von Chips mit „x“ und einem Zeitfeld „Hinzufügen“. Essenstage als Chips (Mehrfachwahl). Schließtage als Liste mit Datumsfeld „Hinzufügen“ (B25). Statuswechsel als Knopf im Kopf mit Rückfrage. |
| Ferienzeitraum, Einstellungen (`BtPeriod`) | Über der Tage-Tabelle: „Tage erzeugen: von [Datum] bis [Datum], Plätze [10], [x] nur Mo bis Fr, [Hinzufügen]“. Das füllt die Tabelle im Browser. Gespeichert wird wie heute mit einem `PUT` (B26). |
| Dokument (`DkDocument`) | Kopf mit „Herunterladen“ (Hauptaktion), „Neue Version“, „Freigaben“, „...“ (Umbenennen, Papierkorb). Versionen als Tabelle wie heute. |
| Ordner (`DkFolder`) | Werkzeugzeile: „Hochladen“ (Hauptaktion), „Neuer Ordner“, „Freigaben“, „...“ (Umbenennen, Löschen, ZIP). Unterordner stehen als erste Zeilen in derselben Tabelle wie die Dokumente. Freigabe an Gruppe: Auswahlliste der eigenen Gruppen aus `me.rollen` plus Freitext für andere (D3). Freigabe an Person: Suchfeld zeigt den Namen, gespeichert wird `sub` (D4). |
| Umfrage (`AbEditor`) | Reiter „Fragen“, „Auswertung“. Kopf: Status-Abzeichen, „Öffnen“ oder „Beenden“, „Link kopieren“. Auswertung: je Antwort ein Balken mit Anzahl und Anteil (reines CSS), Freitexte als Liste (U1 bis U3). |

### 3.6 Sammelaktionen

- Auswahl über die erste Spalte. Das Kästchen im Tabellenkopf wählt alle sichtbaren (gefilterten) Zeilen.
- Die Aktionsleiste nennt die Anzahl. Aktionen, die nur für einen Teil der Auswahl gelten, sagen das: „Übernehmen (3 von 5, 2 sind schon entschieden)“.
- Vor dem Ausführen eine Rückfrage mit Folge: „12 Anmeldungen übernehmen? Jede Familie erhält eine Mail.“
- Ohne Sammel-Endpunkt ruft das Frontend die Einzelaktion nacheinander auf (`POST .../accept` je Anmeldung) und zeigt den Fortschritt („7 von 12“). Am Ende steht ein Ergebnis: „11 übernommen. 1 nicht: Muster, Mia: Die Anmeldung wurde bereits entschieden.“ Fehlgeschlagene Zeilen bleiben ausgewählt.
- Das Sammelstorno der Ferien nutzt weiter `POST /internal/holiday/bulk-cancel`.

### 3.7 Suche und Filter

**Suche im Kopf (`fv-suchfeld`)**

- Ab 2 Zeichen, 250 ms nach dem letzten Tastendruck, zeigt eine Liste bis zu 8 Treffer.
- Pfeiltasten wählen, Enter öffnet. Enter ohne Wahl öffnet die volle Liste mit dem Suchwort. Esc schließt.
- fv-mitglied: `GET /internal/members?suche=...&seite=1&groesse=8` (Parameter vorhanden). Treffer: „Muster, Max · Nr. 112 · Margetshöchheim“. Letzte Zeile: „In Ehemaligen suchen“.
- fv-dokumente: `GET /internal/search?q=...` (vorhanden, ab 2 Zeichen). Treffer mit Ordnerpfad.
- fv-betreuung: zwei Abrufe mit dem vorhandenen Parameter `kind`: `GET /internal/lunch/school-years/{id}/registrations?kind=` und `GET /internal/holiday/periods/{id}/bookings?kind=`, jeweils für das aktuelle Schuljahr und den aktuellen Zeitraum. Treffer tragen „Mittag“ oder „Ferien“.
- Dasselbe Bauteil dient in der Kündigung zur Wahl des Mitglieds und in den Freigaben zur Wahl der Person.

**Filter in Listen:** siehe 3.4. „Filter zurücksetzen“ erscheint, sobald ein Filter vom Standard abweicht.

### 3.8 Betrieb

Ziel: Wer Anträge prüft oder Tageslisten druckt, soll nicht versehentlich Sitzungen beenden oder einen Löschlauf freigeben. Betrieb ist Technik und Aufsicht, nicht Tagesarbeit.

**Trennung in drei Schichten**

1. **Navigation:** eigener Block am Ende der Seitenleiste, durch eine Linie abgesetzt, dunkler Grund (`--fv-ops`), Überschrift „Betrieb“. Er erscheint nur für die Rollen aus `OpsRoles` des Dienstes (heute: Leitung in fv-betreuung, Verwaltung in fv-dokumente, Vorstand in fv-mitglied, Pflege in fv-abfragen).
2. **Aussehen:** Jede Seite unter `/internal/ops` trägt oben ein dunkles Band: „Betrieb. Technischer Bereich. Aktionen hier wirken auf den ganzen Dienst.“ Reiter für die Unterseiten. So ist immer klar, wo man ist.
3. **Schutz:** Jede schreibende Aktion im Betrieb hat eine Rückfrage, die die Folge nennt (A4).

**Was nicht mehr „Betrieb“ ist:** Rundmail (Kommunikation) und Texte (Einstellungen). Beide sind Facharbeit. Die Seite der Rundmails zieht von `/internal/outbox` nach `/internal/mailings`. Der alte Pfad leitet weiter (A2).

**Unterseiten**

| Pfad | Inhalt | Daten (vorhanden) |
|---|---|---|
| `/internal/ops` | Status: Kacheln mit Ampel und Klartext | `GET /internal/ops` |
| `/internal/ops/outbox` | Postausgang: Zahlen je Status, Tabelle der Zustellfehler, „Erneut senden“ einzeln und als Sammelaktion | `GET /internal/ops`, `GET /internal/outbox/failed`, `POST /internal/outbox/{id}/retry` |
| `/internal/ops/retention` | Fristen und Löschläufe: Tabelle, „Frist ändern“ (Dialog), „Löschlauf freigeben“ (Rückfrage) | `GET /internal/ops`, `PUT /internal/ops/retention/{art}`, `POST .../release` |
| `/internal/ops/sessions` | Sitzungen je Person, „Sitzungen beenden“ (Rückfrage) | `GET /internal/ops`, `POST /internal/ops/end-sessions` |
| `/internal/ops/log` | Änderungsprotokoll mit Filter und Blättern | `GET /internal/ops/log?seite=` |

```
+--------------------------------------------------------------------------+
| BETRIEB   Technischer Bereich. Aktionen hier wirken auf den ganzen Dienst.|
+--------------------------------------------------------------------------+
[Status] [Postausgang 2] [Fristen] [Sitzungen] [Protokoll]

Status                                               Stand 10.12.2026, 14:32

+------------------+ +------------------+ +------------------+ +-----------+
| Postausgang      | | Sicherung        | | Löschläufe       | | Sitzungen |
| (!) 2 Fehler     | | (ok) heute 02:00 | | (!) 1 Frist      | | 3 Personen|
| 0 offen          | |                  | | nicht freigegeben| |           |
| ältester Auftrag:| |                  | | 14 Datensätze    | |           |
| keiner           | |                  | | fällig           | |           |
| [Ansehen]        | |                  | | [Ansehen]        | | [Ansehen] |
+------------------+ +------------------+ +------------------+ +-----------+

Dienst (Beispiel fv-dokumente)
  Dokumente              412
  Speicher belegt        1,2 GB
```

Alle Werte der Statusseite liefert `GET /internal/ops` schon heute: `postausgang` (Anzahl je Status, darunter `failed` und `abandoned`), `aeltester_offener_auftrag_minuten`, `letzte_sicherung`, `fristen` (je Datenart `tage`, `freigegeben`, `faellig`, `letzter_lauf`, `letzte_anzahl`), `sitzungen` (je Person `anzahl`, `zuletzt_genutzt`) und `dienst`.

Ampelregeln für die Statusseite (nur Anzeige, im Frontend berechnet):

| Kachel | grün | gelb | rot |
|---|---|---|---|
| Postausgang | keine Fehler, ältester offener Auftrag unter 15 Minuten | Status `failed` vorhanden („Fehler, neuer Versuch folgt“) oder Auftrag älter als 15 Minuten | Status `abandoned` vorhanden („aufgegeben“) oder Auftrag älter als 60 Minuten |
| Sicherung | jünger als 26 Stunden | 26 bis 50 Stunden | älter oder „keine gefunden“ |
| Löschläufe | alle Fristen gesetzt (`tage`) und freigegeben | `faellig` größer 0 bei `freigegeben` falsch | eine Datenart ohne `tage` |

Die Schwellen sind Vorschläge und stehen als Konstanten an einer Stelle.

Die Dienst-Kennzahlen (`dienst` in `GET /internal/ops`) bekommen je Dienst eine kleine Tabelle Schlüssel zu Label und Format: `speicher_bytes` wird „Speicher belegt“ in MB oder GB, `abgewiesene_buchungen` wird eine Liste „Grund: Anzahl“, `offene_umfragen` wird „Offene Umfragen“. Unbekannte Schlüssel werden wie heute roh gezeigt, damit nichts verloren geht (A3).

Texte der Rückfragen:

| Aktion | Rückfrage |
|---|---|
| Sitzungen beenden | „Alle Sitzungen von {Name} beenden? Die Person wird sofort abgemeldet und verliert nicht gespeicherte Eingaben.“ |
| Löschlauf freigeben | „Löschlauf für ‚{Datenart}‘ freigeben? Ab der nächsten Nacht werden fällige Datensätze endgültig gelöscht. Heute fällig: {n}.“ |
| Frist ändern | Dialog wie heute, mit dem Hinweis „Beschluss des Vorstands nötig.“ |
| Erneut senden (alle) | „{n} Mails erneut senden?“ |

**Strengere Trennung per Rolle (optional):** In fv-mitglied und fv-abfragen hat heute jede interne Person auch die Betriebsrolle. Dort trennt das Konzept nur Navigation und Aussehen. Eine eigene Rolle je Dienst braucht eine Änderung am Server, siehe 5.4 (O2) und offene Frage 2.

## 4. Elternformulare

### 4.1 Das Abschnittsmodell

Ein Formular ist eine Seite mit nummerierten Abschnitten untereinander. Es gibt keine Schrittleiste mehr. Die Liste der Abschnitte ist die Schrittleiste.

Zeichen in den Skizzen: `( Mo )` ist ein Chip, `(x Mo)` ein gewählter Chip, `[ Weiter ]` ein Knopf, `[ ]` ein Häkchen, `>` ein zugeklappter und `v` ein aufgeklappter Bereich.

**Zustände eines Abschnitts**

| Zustand | Aussehen | Verhalten |
|---|---|---|
| **wartet** | Kopfzeile grau: Nummer und Titel. Kein Inhalt. | Nicht bedienbar. Wird erreichbar, wenn alle Abschnitte davor fertig sind. |
| **offen** | Kopfzeile kräftig, Inhalt sichtbar, am Ende „Weiter“. | Genau ein Abschnitt ist offen. |
| **fertig** | Kopfzeile mit Haken, darunter 1 bis 2 Zeilen Zusammenfassung, rechts „Ändern“. Grund `--fv-surface`. | Gesperrt: keine Felder im DOM. „Ändern“ öffnet ihn wieder. |
| **prüfen** | wie fertig, aber rote Marke „Bitte prüfen“ und Grund in einem Satz. | Entsteht durch einen Serverfehler oder weil eine frühere Änderung ihn ungültig gemacht hat. Öffnet sich von selbst, wenn er an der Reihe ist. |

**Regeln**

1. Beim Laden ist Abschnitt 1 offen. Alle anderen warten.
2. „Weiter“ prüft nur den offenen Abschnitt. Bei Fehlern bleibt er offen, die Fehler stehen an den Feldern, der Fokus geht auf das erste fehlerhafte Feld.
3. Ist der Abschnitt gültig, wird er „fertig“. Dann prüft das Formular alle späteren fertigen Abschnitte neu. Der erste, der nicht mehr gültig ist, wird „prüfen“ und öffnet sich. Sonst öffnet sich der erste Abschnitt, der noch wartet.
4. „Ändern“ an einem fertigen Abschnitt öffnet ihn. Der bisher offene Abschnitt klappt zu. Seine Eingaben bleiben. War er gültig, ist er „fertig“, sonst „wartet“ er mit dem Zusatz „angefangen“.
5. Der letzte Abschnitt heißt immer „Prüfen und absenden“. Er wird erst erreichbar, wenn alle anderen fertig sind. Er enthält keine Wiederholung der Daten, denn die Zusammenfassungen stehen direkt darüber. Er enthält: einen Satz, die Datenschutzhinweise, das Häkchen und den verbindlichen Knopf.
6. Im DOM steht nur der Inhalt des offenen Abschnitts. Das hält die Seite kurz, vermeidet doppelte Labels und unsichtbare Pflichtfelder.
7. Nach dem Senden ersetzt die Ergebnisseite alle Abschnitte (wie heute).

**Zusammenfassung vor dem Absenden**

Die Seite selbst ist die Zusammenfassung. Vor dem Knopf steht:

```
+--------------------------------------------------+
| 5  Prüfen und absenden                           |
|                                                  |
| Bitte prüfen Sie die Angaben oben. Mit „Ändern“  |
| können Sie jeden Abschnitt korrigieren.          |
|                                                  |
| > Datenschutzhinweise lesen                      |
| [ ] Ich habe die Datenschutzhinweise gelesen. *  |
|                                                  |
|                        [ Verbindlich anmelden ]  |
+--------------------------------------------------+
```

**Fehler vom Server**

- Feldfehler (`validierung` mit `felder`): Jeder Schlüssel gehört über sein Präfix zu einem Abschnitt (wie heute `stepOf`). Betroffene Abschnitte werden „prüfen“. Der erste öffnet sich, der Fokus geht auf das erste Feld. Im Abschnitt „Prüfen und absenden“ steht der Fehlerkasten mit Links (2.9).
- Fehler ohne Feld (`stoerung`, `zu_viele_anfragen`, `geschlossen`): Kasten direkt über dem Sendeknopf. Alle Abschnitte bleiben fertig. Der Vorgangsschlüssel bleibt gleich.

**Weiteres Kind**

Nach dem Erfolg: „Weiteres Kind anmelden“. Alle Abschnitte außer „Kind“ bleiben fertig und zeigen ihre Zusammenfassung. „Kind“ ist offen, mit leerem Vornamen und vorbelegter Klasse (wie heute). Das Häkchen Datenschutz ist wieder leer. Es gibt einen neuen Vorgangsschlüssel. Ein zweites Kind kostet so 3 Felder und 3 Klicks.

**Barrierefreiheit des Modells**

- Jeder Abschnitt ist ein `<section>` mit `aria-labelledby` auf seine `h2`. Die `h2` trägt Nummer, Titel und Zustand als Text („Abschnitt 2 von 5, Mittagessen, fertig“; der Zustand ist für Sehende das Symbol, für Screenreader ein verstecktes Wort).
- „Ändern“ heißt für Screenreader „Betreuungstage und Zeiten ändern“ (`aria-label`).
- Der Wechsel des offenen Abschnitts verschiebt den Fokus auf dessen `h2` (`tabindex="-1"`). Es gibt keinen Wechsel ohne Knopfdruck.
- Wartende Abschnitte sind `aria-disabled="true"` und nicht im Tab-Fluss.

### 4.2 `/mittag`

**Einstieg:** Ist genau ein Schuljahr offen, leitet `/mittag` direkt auf `/mittag/{kennung}` (B1). Sonst die Liste wie heute.

**Abschnitte:** 1 Betreuungstage und Zeiten, 2 Mittagessen, 3 Kind, 4 Kontakt, 5 Prüfen und absenden.

**Abschnitt 1, offen (Telefon):**

```
Schuljahr 2027/28
Mittagsbetreuung anmelden                 Anmeldung bis 30.06.2027

+--------------------------------------------------+
| 1  Betreuungstage und Zeiten                     |
|                                                  |
| Schnellwahl                                      |
|   [Alle Tage]   [Mo bis Do]                      |
|                                                  |
| An welchen Tagen? *                              |
|   ( Mo ) ( Di ) ( Mi ) ( Do ) ( Fr )             |
|                                                  |
| Betreuung bis *     für alle gewählten Tage      |
|   ( 13:00 ) ( 14:00 ) ( 16:00 )                  |
|   > Je Tag eine andere Zeit wählen               |
|                                                  |
| Erster Betreuungstag *                           |
|   [ 14.09.2027 ]   Vorbelegt: erster Schultag    |
|                                                  |
|                                       [ Weiter ] |
+--------------------------------------------------+
| 2  Mittagessen                                   |
+--------------------------------------------------+
| 3  Kind                                          |
+--------------------------------------------------+
| 4  Kontakt                                       |
+--------------------------------------------------+
| 5  Prüfen und absenden                           |
+--------------------------------------------------+
```

Regeln für Abschnitt 1:

- **Tage:** Chips zum An- und Abwählen (Mehrfachwahl). Es erscheinen nur Wochentage, für die das Schuljahr Endzeiten hat (`zeiten[wd]` nicht leer).
- **Schnellwahl:** „Alle Tage“ wählt alle angebotenen Tage. „Mo bis Do“ erscheint nur, wenn Mo bis Fr alle angeboten werden. Ein Klick auf eine Schnellwahl ersetzt die Auswahl der Tage.
- **Betreuung bis, für alle:** Chips mit allen Endzeiten, die an mindestens einem gewählten Tag gelten. Ein Klick setzt die Zeit an jedem gewählten Tag, der sie anbietet.
- **Zeit gibt es an einem Tag nicht** (live: Freitag hat kein 16:00): Der Tag bekommt keine Zeit. Die Liste „Je Tag“ klappt von selbst auf und zeigt für diesen Tag einen Hinweis und seine Zeiten. Der Abschnitt ist erst gültig, wenn jeder gewählte Tag eine Zeit hat. Es wird nichts still gesetzt (Grundsatz 4).
- **Je Tag eine andere Zeit:** aufklappbar. Je gewähltem Tag eine Zeile mit seinen Zeiten als Chips. Sind die Zeiten verschieden, zeigt die gemeinsame Zeile keinen gewählten Chip und den Text „je Tag verschieden“.
- **Neuer Tag nach der Zeitwahl:** Er übernimmt die gemeinsame Zeit, wenn es eine gibt und der Tag sie anbietet.
- **Erster Betreuungstag:** vorbelegt mit dem späteren von heute und Schuljahresbeginn (B5). Grenzen `min` und `max` aus dem Schuljahr.
- **Gültig, wenn:** mindestens ein Tag gewählt, jeder gewählte Tag hat eine Zeit, das Datum liegt im Schuljahr.

Der Sonderfall Freitag:

```
| Betreuung bis *     für alle gewählten Tage      |
|   ( 13:00 ) ( 14:00 ) (x 16:00)                  |
|   v Je Tag eine andere Zeit wählen               |
|     Mo  16:00   Di  16:00   Mi  16:00   Do  16:00|
|     Fr  (!) Am Freitag gibt es 16:00 nicht.      |
|         Bitte wählen:  ( 13:00 ) ( 14:00 )       |
```

**Abschnitt 2, offen:**

```
+--------------------------------------------------+
| [ok] 1  Betreuungstage und Zeiten       [Ändern] |
|      Mo, Di, Mi, Do bis 14:00, ab 14.09.2027     |
+--------------------------------------------------+
| 2  Mittagessen                                   |
|                                                  |
| Essen an allen Betreuungstagen *                 |
|   ( vegetarisch )  ( nicht vegetarisch )         |
|   ( kein Essen )                                 |
|   > Je Tag anders wählen                         |
|                                                  |
|                                       [ Weiter ] |
+--------------------------------------------------+
```

Regeln für Abschnitt 2:

- Die gemeinsame Wahl setzt das Essen an allen gewählten Tagen, die Essenstage sind (`essenstage`).
- Gewählte Tage ohne Essensangebot stehen als Satz da: „Am Freitag gibt es kein Mittagessen.“ Für sie wird `kein` gesendet (wie heute).
- **Kein stiller Standard.** Ohne Klick ist kein Essen gewählt. „kein Essen“ ist eine gleichwertige dritte Wahl.
- „Je Tag anders wählen“ zeigt je Essenstag eine Zeile mit den drei Chips. Sind die Werte verschieden, zeigt die gemeinsame Zeile „je Tag verschieden“.
- Ist kein gewählter Tag ein Essenstag, zeigt der Abschnitt nur den Satz und ist sofort fertig.
- **Gültig, wenn:** jeder gewählte Essenstag hat eine der drei Varianten.
- **Folge einer Änderung in Abschnitt 1:** Ein abgewählter Tag verliert sein Essen. Ein neuer Essenstag übernimmt die gemeinsame Wahl, wenn alle bisherigen Tage dieselbe haben. Sonst wird Abschnitt 2 „prüfen“ mit dem Grund „Bitte Essen für Freitag wählen.“

Zusammenfassungen:

- Abschnitt 1: „Mo, Di, Mi, Do bis 14:00, ab 14.09.2027“ oder „Mo, Di bis 16:00 · Fr bis 13:00, ab 14.09.2027“.
- Abschnitt 2: „Mo, Di, Mi, Do: vegetarisch“ oder „Mo, Di: vegetarisch · Mi: kein Essen · Fr: kein Mittagessen angeboten“.

**Abschnitt 3 Kind:** Vorname, Nachname, Klasse (wie heute). Zusammenfassung: „Mia Muster, Klasse 2b“.

**Abschnitt 4 Kontakt:** Name, Telefon, E-Mail. Darunter zwei Textknöpfe: „Zweiten Kontakt hinzufügen“ (zeigt Name und Telefon) und „Bemerkung hinzufügen“ (zeigt das Textfeld mit Zähler „0 von 300“ und dem Hinweis zu Gesundheitsdaten) (B10). Zusammenfassung: „Eva Muster, 0931 1234, eva@example.org“.

**Abschnitt 5:** wie in 4.1, Knopf „Verbindlich anmelden“.

**Gesendete Daten:** unverändert. `beginn` und `wochenplan` mit `ende` und `essen` je Wochentag, dazu `vorgang`, `webseite`, Kind, Kontakte, `bemerkung`, `datenschutz_fassung`. Die neue Oberfläche schreibt in dasselbe Objekt `Plan` wie heute.

**Klicks im häufigen Fall (K1):** Schnellwahl „Mo bis Do“ (1), Zeit „14:00“ (1), Weiter (1), Essen „vegetarisch“ (1), Weiter (1), Kind: 3 Felder, Weiter (1), Kontakt: 3 Felder, Weiter (1), Häkchen (1), „Verbindlich anmelden“ (1). Das sind 9 Klicks. Der Plan selbst sind 3 Auswahlen (K1a).

**Intern wiederverwendet:** „Anmeldung erfassen“ und „Plan ändern“ zeigen dieselben beiden Teile (Zeiten, Essen) untereinander in einem Formular, ohne Abschnitte. Bei „Plan ändern“ vorbelegt mit dem aktuellen Plan.

### 4.3 `/ferien`

**Einstieg:** Ist genau ein Zeitraum offen, leitet `/ferien` direkt auf `/ferien/{kennung}`.

**Abschnitte:** 1 Tage und Abholzeit, 2 Kind, 3 Kontakt, 4 Prüfen und absenden.

**Abschnitt 1, offen (Telefon):**

```
Sommerferien 2027
Ferienbetreuung buchen                    Anmeldung bis 01.07.2027

+--------------------------------------------------+
| 1  Tage und Abholzeit                            |
|                                                  |
| Freie Plätze: Stand 14:32 Uhr       [Auswahl     |
| (wird laufend aktualisiert)           leeren]    |
|                                                  |
| Woche 02.08. bis 06.08.          [Ganze Woche]   |
| +--------+--------+--------+--------+--------+   |
| |   Mo   |   Di   |   Mi   |   Do   |   Fr   |   |
| | 02.08. | 03.08. | 04.08. | 05.08. | 06.08. |   |
| | 3 frei | 1 frei |  voll  | 5 frei | 5 frei |   |
| +--------+--------+--------+--------+--------+   |
|                                                  |
| Woche 09.08. bis 13.08.          [Ganze Woche]   |
| +--------+--------+--------+--------+--------+   |
| |   Mo   |   Di   |   Mi   |   Do   |   Fr   |   |
| | 09.08. | 10.08. | 11.08. | 12.08. |   -    |   |
| | 8 frei | 8 frei | 7 frei | 8 frei |        |   |
| +--------+--------+--------+--------+--------+   |
|                                                  |
| Abholung um *       für alle gewählten Tage      |
|   ( 12:00 ) ( 14:00 ) ( 16:00 )                  |
|   > Je Tag eine andere Abholzeit                 |
|                                                  |
| [ ] Volle Tage auf die Warteliste setzen         |
|                                                  |
| Alle gewählten Tage werden zusammen gebucht.     |
| Ist ein Tag voll, wird keiner gebucht.           |
+--------------------------------------------------+
| 4 Tage gewählt · Abholung 16:00       [ Weiter ] |  <- bleibt am unteren Rand
+--------------------------------------------------+
```

Regeln für Abschnitt 1:

- **Kalender als Wochenraster.** Die Tage eines Zeitraums sind eine feste Liste (`GET /ferien/{zeitraum}/tage`). Das Raster hat je Kalenderwoche eine Zeile und die Spalten Mo bis Fr. Samstag und Sonntag erscheinen nur, wenn der Zeitraum solche Tage hat. Tage ohne Angebot sind leere Zellen.
- **Jede Zelle ist ein natives Häkchen** in einem großen Label. Der zugängliche Name ist „Mo, 02.08.2027, 3 Plätze frei“. Je Woche ein `fieldset` mit `legend`. Das ist ohne ARIA-Raster bedienbar: Tab und Leertaste.
- **Platzanzeige je Zelle:** „5 frei“, „1 frei“ mit der Marke „letzter Platz“ (gelb), „voll“ (grau, gesperrt), mit Warteliste: „voll · Warteliste“ (wählbar, sobald das Häkchen Warteliste gesetzt ist).
- **Schnellwahl:** „Ganze Woche“ wählt alle freien Tage der Woche. Ein zweiter Klick wählt sie ab. Es gibt keinen Bereich zum Ziehen, weil das auf dem Telefon und mit Tastatur schlecht geht.
- **Abholung um, für alle:** wie die Endzeit in 4.2. Tage können eigene Zeiten haben (`zeiten` je Tag). Fehlt die gewählte Zeit an einem Tag, klappt „Je Tag“ auf und verlangt die Wahl.
- **Keine stille Abholzeit.** Heute wird die früheste Zeit gesetzt (B7). Neu ist ohne Klick keine Zeit gewählt.
- **Leiste am unteren Rand:** „4 Tage gewählt · Abholung 16:00“ und „Weiter“. Sie bleibt sichtbar, solange der Abschnitt offen ist. Mit Warteliste: „3 Tage, 1 Tag Warteliste“.
- **Gültig, wenn:** mindestens ein Tag, höchstens 60, jeder gewählte Tag hat eine Abholzeit.

**Freie Plätze live**

- Abruf von `GET /ferien/{zeitraum}/tage` (vorhanden, `no-store`, zählt nicht gegen das Sendelimit): beim Laden, alle 60 Sekunden solange Abschnitt 1 offen und der Tab sichtbar ist, bei Rückkehr in den Tab, und einmal bevor Abschnitt 4 sich öffnet.
- Die Zeile „Stand 14:32 Uhr“ zeigt die Zeit des letzten Abrufs. Schlägt ein Abruf fehl, bleibt der alte Stand stehen, mit „Stand 14:32 Uhr, Aktualisierung nicht möglich“.
- Wird ein **gewählter** Tag voll und die Warteliste ist aus: Der Tag wird abgewählt, die Zelle zeigt „voll“, und über dem Raster steht ein Hinweis (`role="status"`): „Di 03.08. ist inzwischen voll und wurde aus Ihrer Auswahl genommen.“ Steht der Abschnitt schon auf fertig, wird er „prüfen“.
- Zahlen ändern sich ohne Bewegung der Seite. Keine Animation außer einem kurzen Hervorheben der geänderten Zelle.

**Preis**

Das System kennt keinen Preis (B11). `docs/technisches-konzept.md` und die Anforderungsliste schließen Gebühren aus. Darum gilt:

- **Kernumfang:** keine Preisanzeige. Die Leiste zeigt nur Tage und Abholzeit. Ein Kostenhinweis kann heute schon im Feld „Hinweis“ des Zeitraums stehen. Er erscheint dann als Text über dem Raster.
- **Option:** Will der Verein einen Preis je Tag zeigen, braucht es ein neues Feld (5.4, O1). Dann zeigt die Leiste „4 Tage · 4 x 12,00 Euro = 48,00 Euro“ und der Abschnitt 4 den Satz „Der Betrag ist eine Information. Abgerechnet wird außerhalb dieses Formulars.“ Wartelistentage zählen nicht mit. Das ist offene Frage 1.

**Abschnitte 2 und 3:** Kind und Kontakt wie in 4.2.

**Abschnitt 4:** wie in 4.1, Knopf „Verbindlich buchen“. Bei Bestätigung per Link (`bestaetigung_per_link`) steht über dem Knopf: „Nach dem Senden erhalten Sie eine E-Mail. Die Plätze sind erst mit Ihrem Klick auf den Link darin gebucht.“

**Nach „ausgebucht“ (409):** Es wurde nichts gebucht. Abschnitt 1 wird „prüfen“ und öffnet sich. Die Zahlen kommen aus `verfuegbarkeit` der Antwort. Volle Tage sind abgewählt. Oben steht: „Nicht gebucht. Inzwischen voll: Di 03.08. Es wurde kein Tag gebucht. Bitte wählen Sie neu.“ Es gibt einen neuen Vorgangsschlüssel. Abschnitte 2 und 3 und das Häkchen bleiben. Nach „Weiter“ öffnet sich direkt Abschnitt 4. Das sind 2 Klicks statt 4 (K2a): „Weiter“, „Verbindlich buchen“.

**Nach einem Netzfehler:** Meldung über dem Knopf (2.9), derselbe Vorgangsschlüssel, erneut senden.

**Ergebnis:** wie heute (Zusage, Warteliste oder „Bitte bestätigen“ mit Frist), mit Buchungsnummer und „Weiteres Kind buchen“. Beim weiteren Kind bleiben Tage und Kontakt fertig. Die Plätze werden neu geladen. Ist ein Tag jetzt voll, wird Abschnitt 1 „prüfen“.

**Gesendete Daten:** unverändert (`tage` als Liste aus `tag` und `ende`, `warteliste`).

**Klicks im häufigen Fall (K2):** „Ganze Woche“ (1), Abholung „16:00“ (1), Weiter (1), Kind: 3 Felder, Weiter (1), Kontakt: 3 Felder, Weiter (1), Häkchen (1), „Verbindlich buchen“ (1). Das sind 7 Klicks.

**Intern wiederverwendet:** „Buchung erfassen“ nutzt dasselbe Wochenraster mit den internen Zahlen (gebucht, Warteliste).

### 4.4 `/beitritt`

**Abschnitte:** 1 Mitglied, 2 Familie, 3 SEPA-Lastschriftmandat, 4 Prüfen und absenden.

```
+--------------------------------------------------+
| [ok] 1  Mitglied                        [Ändern] |
|      Max Muster, Hauptstr. 1, 97276 Margets-     |
|      höchheim, max@example.org                   |
+--------------------------------------------------+
| 2  Familie (freiwillig)                          |
|                                                  |
| Weitere Personen Ihrer Familie.                  |
|   [+ Erziehungsberechtigte Person]  [+ Kind]     |
|                                                  |
|                  [ Ohne weitere Personen weiter ]|
+--------------------------------------------------+
| 3  SEPA-Lastschriftmandat                        |
+--------------------------------------------------+
| 4  Prüfen und absenden                           |
+--------------------------------------------------+
```

- **Abschnitt 1:** Felder wie heute. „Gewünschter Beginn“ bleibt freiwillig. PLZ mit `inputmode="numeric"`.
- **Abschnitt 2:** Ohne Einträge heißt der Knopf „Ohne weitere Personen weiter“, mit Einträgen „Weiter“. Zusammenfassung: „Keine weiteren Personen“ oder „Kind: Lea Muster · Erziehungsberechtigt: Eva Muster (Vereinsinfos per E-Mail)“ (M6).
- **Abschnitt 3:** Mandatstext, Kontoinhaber (vorbelegt wie heute), IBAN, Häkchen. Die IBAN wird beim Tippen in Vierergruppen gegliedert und in Großbuchstaben gesetzt. Geprüft wird beim Verlassen des Felds, mit genauem Text: „Eine deutsche IBAN hat 22 Stellen. Es fehlen 3.“ oder „Die IBAN ist nicht gültig. Bitte prüfen Sie die Ziffern.“ Zusammenfassung mit maskierter IBAN: „Max Muster, DE** **** **** **** 3000, Mandat erteilt“.
- **Abschnitt 4:** Knopf „Antrag verbindlich senden“.
- **Zuordnung der Serverfehler:** `angehoerige.*` zu Abschnitt 2, `kontoinhaber`, `iban`, `mandat_*` zu Abschnitt 3, alles andere zu Abschnitt 1 (wie heute).

Klicks ohne Familie: Weiter, „Ohne weitere Personen weiter“, Mandat-Häkchen, Weiter, Datenschutz-Häkchen, Senden. Das sind 6 Klicks wie heute, aber ohne Seitenwechsel und mit sichtbaren Eingaben.

### 4.5 `/kuendigung`

Sechs Felder brauchen keine Abschnitte und keine eigene Prüfseite (M7). Die Kündigung wird ein flaches Formular:

```
Mitgliedschaft kündigen

(Hinweistext des Vereins)
* Pflichtfeld

Vorname *            Nachname *
[            ]       [            ]
Anschrift *
[                                 ]
E-Mail *    An diese Adresse geht die Bestätigung.
[                                 ]
Mitgliedsnummer (freiwillig)
[        ]
Gewünschtes Ende (freiwillig)   Ohne Angabe gilt die Satzung,
[  .  .    ]                    in der Regel das Jahresende.

> Datenschutzhinweise lesen
[ ] Ich habe die Datenschutzhinweise gelesen. *

Die Kündigung wird erst wirksam, wenn der Vorstand sie bestätigt.

                                   [ Kündigung senden ]
```

Alle Eingaben bleiben beim Senden sichtbar. Fehler stehen an den Feldern und im Kasten über dem Knopf. 2 Klicks statt 3, 1 Seite statt 2.

### 4.6 `/umfrage`

Die Umfrage ist schon eine Seite und bleibt flach (U4). Änderungen:

- „Ja oder nein“ und „Eine Auswahl“ mit bis zu 4 kurzen Werten als Chips. Längere Listen bleiben Radioknöpfe untereinander.
- Nach „Absenden“ mit Fehlern: Kasten über dem Knopf mit Links zu den Fragen, Fokus auf der ersten fehlerhaften Frage.
- Ab 8 Fragen eine Zeile unter dem Titel: „12 Fragen, davon 5 Pflicht“.
- Datenschutz und Knopf wie in 4.5.
- Gesendete Daten unverändert.

### 4.7 Übrige öffentliche Seiten

- **Startseite `/` von fv-betreuung:** zwei Karten „Mittagsbetreuung“ und „Ferienbetreuung“ mit dem offenen Zeitraum, der Frist und dem Knopf „Anmelden“ oder „Buchen“. Ist nichts offen: der nächste Beginn („Anmeldung ab 01.03.2027“).
- **Geschlossenes Formular:** wie heute der Hinweis mit Frist, dazu ein Link zur Übersicht.
- **`/ferien/bestaetigen`:** bleibt. Der Knopf „Buchung bestätigen“ ist die einzige Aktion. Fehlertexte aus 2.9.
- **Ergebnisseiten:** großer Haken, ein Satz, was jetzt geschieht, Buchungsnummer wo vorhanden, dann die nächste Aktion.

## 5. Technischer Plan

### 5.1 Leitplanken

- Lit 3 bleibt. Keine neue Laufzeit-Abhängigkeit, kein UI-Framework, keine Icon-Schrift. Symbole sind Text oder kleine Inline-SVG.
- D16: keine Dekoratoren. Eigenschaften über `static properties` und `declare`.
- D20: Tag-Namen deutsch mit Präfix (`fv-`, `bt-`, `mv-`, `dk-`, `ab-`), Klassen englisch (`FvChips`). CSS-Klassen englisch.
- Formularteile rendern ins Light DOM (`LightElement`), damit Labels und globale Stile gelten. Shadow DOM nur für Rahmen (`fv-seite`) und Dialog (`fv-dialog`).
- Gemeinsames liegt in `web/ui/src`. Ein Baustein zieht erst dorthin, wenn ihn zwei Dienste brauchen.
- Texte deutsch. JSON-Schlüssel und Fehlercodes unverändert. Öffentliche Pfade deutsch, interne englisch (D31).
- Vorhandene Tag-Namen bleiben (`bt-wochenplan`, `bt-tageswahl`, `bt-kontakte`, `fv-tabelle`). Sie bekommen ein neues Inneres. So bleiben die internen Erfassungsseiten lauffähig.

### 5.2 Bausteine

**Neu in `web/ui/src`**

| Datei | Baustein | Aufgabe |
|---|---|---|
| `chips.ts` | `fv-chips` (`FvChips`) | Chip-Gruppe, Einfach- oder Mehrfachwahl. Eigenschaften: `label`, `name`, `options` (`value`, `label`, `hint`, `disabled`), `value` (Text oder Liste), `multiple`, `required`, `error`, `hint`. Rendert `fieldset`, `legend` und je Option ein `label.chip` mit nativem `input` (Radio oder Häkchen, optisch versteckt, fokussierbar). Meldet das native `change`. Fehlertext über `aria-describedby`. |
| `sections.ts` | `SectionForm` (abstrakt, erbt von `Page`) | Ersetzt die beiden `Form`-Klassen (A18). Hält `sections`, den offenen Abschnitt, den Zustand je Abschnitt, `errors`, `key`, `trap`, `consent`, `sending`. Methoden: `confirm(id)`, `edit(id)`, `submit(send)`, `applyServerError(err)`, `restart(keep)` für das weitere Kind, `renderSections()`, `privacy(text)`. |
| `sections.ts` | `SectionDef` (Typ) | `id`, `title`, `prefixes` (Präfixe der Server-Feldschlüssel), `validate()` gibt Feldfehler zurück, `summary()`, `body()`, optional `nextLabel()`. |
| `feedback.ts` | `fv-hinweise` (`FvToasts`), `toast(text)` | Ein Bereich je Seite, `role="status"`, unten am Bildschirm. |
| `feedback.ts` | `confirmDialog(opts)` | Gibt ein `Promise<boolean>` zurück. Baut einen `fv-dialog` mit Titel, Text, optionalem Pflichtfeld (Notiz), Knopftext und `danger`. Ersetzt alle `confirm()`. |
| `errors.ts` | `fieldMessage(path, code, overrides?)`, `fieldLabel(path)`, `pageMessage(err, context)` | Die Tabellen aus 2.9. `fieldText` aus `elements.ts` wird ein dünner Aufruf darauf und entfällt später. |
| `search.ts` | `fv-suchfeld` (`FvSearchBox`) | Suchfeld mit Vorschlägen nach dem Combobox-Muster (`role="combobox"`, `aria-expanded`, `aria-controls`, Liste mit `role="listbox"`, `aria-activedescendant`). Eigenschaften: `label`, `placeholder`, `load` (Funktion: Suchwort zu Treffern), `minLength`. Ereignisse: `select` (Treffer), `submit` (Suchwort). |
| `list.ts` | `toolbar()`, `badge(status)`, `tabs(items)`, `crumbs(items)`, `queryState()` | Kleine Renderfunktionen ohne eigenes Element. `queryState` liest und schreibt Filter in die Adresse. |

**Geändert in `web/ui/src`**

| Datei | Änderung |
|---|---|
| `elements.ts`, `FvLayout` | Attribut `variant` (`public`, `intern`). Intern: Seitenleiste ab 900px, Schublade darunter, Sprunglink, Slots `nav`, `search`, `account`. Inhalt bis 76rem. |
| `elements.ts`, `FvTable` | `rowHref` (Funktion je Zeile), `selectable` mit Ereignis `selection`, Spaltenoption `priority`, Suchtext von außen (`query`), Karten unter 640px, Kopfzeile bleibt stehen. |
| `elements.ts`, `FvSelect` | `aria-describedby` auf den Fehlertext (A16), `hint`. |
| `elements.ts`, `FvSteps` | Bleibt nur für den Ablauf der Rundmail. Aus den Elternformularen entfernt. |
| `page.ts`, `Page` | `act()` meldet Erfolg über `toast()`. Fehler stehen über dem auslösenden Knopf. `render()` zeigt bei Ladefehlern den Kasten mit „Erneut versuchen“ (ruft `reload()`). `messages()` und `fieldList()` nutzen `fieldLabel`. |
| `page.ts`, `startIntern` | Nimmt Gruppen statt einer flachen Liste: `NavGroup` mit `label`, `items`, `variant` (`ops`), `roles`. Einträge können einen Zähler haben (`badge: () => number`). Optional eine Ladefunktion für dynamische Einträge (Schuljahr, Zeitraum). |
| `page.ts`, `startPublic` | Kein Link „Interner Bereich“ im Kopf. Fußzeile mit Datenschutz und „Anmeldung für Mitarbeitende“. |
| `router.ts` | Nach jedem Wechsel: `document.title` setzen, Fokus auf die `h1`. Neu `setQuery(params)`: schreibt mit `history.replaceState`, ohne die Seite neu zu zeichnen. Neu `alias(from, to)` für umgezogene Pfade. |
| `api.ts`, `send` | Bei 401 auf schreibende Aufrufe: Dialog statt sofortiger Umleitung (A10). Lesende Aufrufe leiten wie heute um. |
| `ops.ts` | `FvOperations` wird in fünf Seiten geteilt: `fv-betrieb` (Status), `fv-betrieb-post`, `fv-betrieb-fristen`, `fv-betrieb-sitzungen`, `fv-betrieb-protokoll`. `opsRoutes` liefert die neuen Pfade und die Aliase für `/internal/outbox`. |
| `styles.css` | Tokens aus 2.2. Neue Blöcke: `.chip`, `.section` mit `data-state`, `.badge`, `.toolbar`, `.tabs`, `.crumbs`, `.action-panel`, `.bulk-bar`, `.ops-band`, `.week-grid`, `.sticky-bar`. |

**fv-betreuung (`web/care/src`)**

| Datei | Änderung |
|---|---|
| `plan.ts`, `BtWeekPlan` (`bt-wochenplan`) | Neue Eigenschaft `part`: `zeiten`, `essen` oder `alles`. Neues Inneres mit `fv-chips` nach 4.2. Bearbeitet weiter das Objekt `Plan` direkt. |
| `plan.ts`, reine Funktionen | `offeredDays(year)`, `setDays(plan, days, year)`, `commonEnd(plan)`, `applyEnd(plan, end, year)`, `commonMeal(plan, year)`, `applyMeal(plan, meal, year)`, `planErrors(plan, year, part)`, `timesSummary(plan)`, `mealsSummary(plan, year)`. Ohne DOM, damit sie sich einzeln prüfen lassen. |
| `plan.ts`, `BtDayChoice` (`bt-tageswahl`) | Wochenraster nach 4.3. Hilfsfunktion `weeksOf(days)`. Gemeinsame Abholzeit und „Je Tag“. Eigenschaft `asOf` für die Zeile „Stand“. Bearbeitet weiter die `Map` `choice`. Neue Tage bekommen keine Zeit mehr (B7). |
| `entry.ts`, `BtContacts` | Zweiter Kontakt und Bemerkung hinter Textknöpfen. `maxlength` an allen Feldern. |
| `public.ts` | `BtLunchForm` und `BtHolidayForm` erben von `SectionForm`. `BtList` leitet bei genau einem offenen Zeitraum weiter. `BtHolidayForm` lädt die Tage nach (Zeitgeber in `connectedCallback`, Abbau in `disconnectedCallback`, `visibilitychange`). |
| `intern.ts` | Gruppen der Seitenleiste nach 3.2, Wahl von Schuljahr und Zeitraum, `BtToday` nach 3.3. |
| `intern-lunch.ts`, `intern-holiday.ts` | Listen nach 3.4, Details und Dialoge nach 3.5, Sammel-Übernahme nach 3.6. |

**fv-mitglied (`web/membership/src`)**

| Datei | Änderung |
|---|---|
| `public.ts` | `MvJoin` erbt von `SectionForm` (4.4). `MvCancellation` wird ein flaches Formular (4.5). Die lokale Klasse `Form` entfällt. |
| `forms.ts` | `MvMandate`: IBAN gliedern, Prüfung beim Verlassen, genaue Texte. `MvFamily`: unverändert bis auf `maxlength`. |
| `intern.ts` | `MvOverview` als Arbeitsliste, Suche im Kopf, `MvApplication` mit Aktionsfeld, `MvCancellationReview` mit einem Schritt und Suchfeld, Listen nach 3.4. |

**fv-dokumente und fv-abfragen**

| Datei | Änderung |
|---|---|
| `web/documents/src/intern.ts` | Werkzeugzeile im Ordner, Hochladen und Freigaben als Dialog, „Herunterladen“ je Zeile, Gruppenwahl, Personenwahl mit `fv-suchfeld`, Suche im Kopf. |
| `web/surveys/src/intern.ts` | Zeilenaktionen „Auswertung“ und „Link kopieren“, Reiter, Balken in der Auswertung. |
| `web/surveys/src/public.ts` | Chips für kurze Auswahlen, Fehlerkasten mit Links, Fokus auf die erste fehlerhafte Frage. |

### 5.3 Zustand

- Keine Zustandsbibliothek. Wie heute: Felder der Seitenklasse plus `requestUpdate()`.
- **Formulare:** `SectionForm` hält alles. Eine Quelle der Wahrheit je Formular (`plan`, `choice`, `entry`). „Für alle“ und „je Tag“ sind zwei Ansichten auf dasselbe Objekt, kein zweiter Zustand. Gemeinsame Werte werden berechnet (`commonEnd`).
- **Listen:** Filter, Suche und Sortierung stehen in der Adresse (`queryState`). Die Auswahl für Sammelaktionen lebt nur in der Seite.
- **Seitenleiste fv-betreuung:** gewähltes Schuljahr und gewählter Zeitraum im `sessionStorage` (nur die Kennung).
- **Zähler der Navigation:** der Rahmen lädt sie beim Start. Seiten lösen nach einer Aktion das Ereignis `fv-changed` am `document` aus, der Rahmen lädt dann neu.
- **Plätze der Ferien:** Zeitgeber in der Formularseite, 60 Sekunden, nur bei sichtbarem Tab.
- **Entwurf (optional, Schritt 12):** Elternformulare schreiben ihren Stand ohne IBAN und ohne Häkchen in den `sessionStorage` des Tabs und lesen ihn beim Neuladen. Der Vorgangsschlüssel gehört dazu. Nach dem Erfolg wird gelöscht.

### 5.4 API

**Für den Kernumfang ist keine Änderung nötig.** Alle neuen Oberflächen nutzen vorhandene Routen und senden dieselben Daten.

Zu ändern sind nur Mocks und Prüfungen im Frontend: Der Code für Feldfehler heißt `validierung`, nicht `ungueltig` (A8).

Mögliche Änderungen, jede einzeln und nur nach Entscheidung:

| Nr. | Zweck | Änderung genau |
|---|---|---|
| O1 | Preis je Ferientag anzeigen (offene Frage 1) | Sammlung `holiday_periods`: neues Feld `price_cents` (Ganzzahl, Standard 0). `PATCH /api/v1/internal/holiday/periods/{id}`: neuer Schlüssel `preis_je_tag_cent` (0 bis 100000, sonst Feldfehler `preis_je_tag_cent: ungueltig`). `GET /api/v1/ferien/{zeitraum}` und `GET /api/v1/internal/holiday/periods/{id}`: liefern `preis_je_tag_cent`. 0 heißt „nicht anzeigen“. Keine Wirkung auf Buchung, Mail oder Export. |
| O2 | Eigene Rolle für Betrieb (offene Frage 2) | Neue Gruppen in Pocket ID: `mitglied-betrieb`, `betreuung-betrieb`, `dokumente-betrieb`, `abfragen-betrieb`, jeweils in `Roles` des Dienstes aufgenommen. `app.Def` bekommt `ContentRoles` (Texte, Rundmail: die heutigen `OpsRoles`). `OpsRoles` nennt nur noch die neue Gruppe. In `internal/platform/app/ops.go` nutzen `registerTexts` und `registerMailings` die `ContentRoles`. `GET /internal/ops/log` bleibt für alle Rollen des Dienstes erlaubt, wenn `objekt_art` und `objekt_id` gesetzt sind, weil die Akte (`MvRecord`) den Verlauf daraus liest. `GET /internal/overview` liefert `zustellfehler` weiter als Zahl. |
| O3 | Startseite „Heute“ mit weniger Abrufen | `GET /api/v1/internal/today`: in `naechste_ferientage` zusätzlich `zeitraum_kennung` und `warteliste` (Anzahl). Zusätzlich `neue_anmeldungen_je_schuljahr` als Liste aus `kennung`, `bezeichnung`, `anzahl` über alle nicht archivierten Schuljahre. Die alten Schlüssel bleiben. |
| O4 | Sammel-Übernahme in einem Aufruf | `POST /api/v1/internal/lunch/bulk-accept` mit `{"anmeldungen": ["id", ...]}`, Antwort `{"uebernommen": ["id", ...], "fehler": [{"id": "...", "meldung": "..."}]}`. Nur nötig, wenn die Einzelaufrufe bei mehr als etwa 50 Anmeldungen zu langsam sind. |
| O5 | Hinweise schon in den Listen von fv-mitglied | `GET /api/v1/internal/applications`: je Eintrag `dublette_moeglich` (wahr oder falsch). `GET /api/v1/internal/cancellations`: je Eintrag `vorschlag` mit `id`, `mitgliedsnummer`, `name` des ersten Vorschlags oder `null`. |

### 5.5 Barrierefreiheit

Prüfliste je Schritt. Ziel ist WCAG 2.1 AA.

- Jede Seite: eine `h1`, eigener Titel, Fokus nach Wechsel auf der `h1`, Sprunglink.
- Alle Bedienelemente mit Tastatur erreichbar, sichtbarer Fokus, Zielgröße mindestens 44 mal 44 CSS-Pixel.
- Chips und Kalenderzellen sind native Eingaben mit sichtbarem Label. Kein `div` mit Klick.
- Zustand nie nur über Farbe: Haken und Wort bei gewählten Chips, Wort im Status-Abzeichen, Wort bei „voll“.
- Fehler: `aria-invalid`, `aria-describedby`, Fokus auf das erste Feld, Kasten mit `role="alert"`.
- Laufende Änderungen (Plätze, Hinweise) über `role="status"`, nie über `alert`.
- Dialoge nativ, mit Titel (`aria-labelledby`), Fokus zurück zum Auslöser.
- Abschnitte nach 4.1: Wechsel nur nach Knopfdruck, Zustand als Text in der Überschrift.
- Kontrast mindestens 4.5 zu 1 für Text, 3 zu 1 für Rahmen von Bedienelementen.
- 200 Prozent Zoom und 320px Breite ohne seitliches Scrollen (`noSideScroll`).
- `prefers-reduced-motion` schaltet weiches Scrollen und Hervorhebungen ab.

### 5.6 e2e-Tests

Die Tests laufen weiter gegen die gemockte API (D17).

**Einrichtung (`web/playwright.config.ts`)**

- Heute gibt es je Dienst nur ein Projekt mit „Pixel 7“. Der interne Bereich braucht zusätzlich eine breite Ansicht.
- Neu je Dienst ein zweites Projekt `{name}-intern` mit `devices['Desktop Chrome']` und `testMatch: '{name}.intern.spec.ts'`.
- Die internen Tests ziehen aus `{name}.spec.ts` nach `{name}.intern.spec.ts`. Je Dienst bleibt ein kurzer Test des internen Bereichs auf dem Telefon: Schublade öffnen, eine Liste als Karten, `noSideScroll`.

**Mocks:** in `membership.spec.ts` und `surveys.spec.ts` `fehler: 'ungueltig'` durch `fehler: 'validierung'` ersetzen (A8).

**Was bricht und angepasst werden muss**

| Datei, Test | Bricht, weil | Anpassung |
|---|---|---|
| `care.spec.ts`, Helfer `fillChild` | Reihenfolge und Knöpfe der Schritte | Neu: Kind ausfüllen, „Weiter“, Kontakt ausfüllen, „Weiter“ nach Abschnitt 1 |
| `care.spec.ts`, „full day books nothing“ | Abholzeit ist Pflichtwahl, nach dem Fehler nur noch 1 mal „Weiter“ | Abholzeit wählen. Drei „Weiter“ durch eins ersetzen. |
| `care.spec.ts`, „network error keeps the request key“ | Abholzeit ist Pflichtwahl | Abholzeit wählen. Die Prüfung auf „nicht doppelt angelegt“ bleibt gültig (Text aus 2.9). |
| `membership.spec.ts`, „server field errors lead back“ | Text am Feld ist jetzt „Die PLZ hat 5 Ziffern.“ | Erwarteten Text ändern. |
| `membership.spec.ts`, „cancellation form“ | Kein „Weiter“ mehr | Klick entfernen. |
| `documents.spec.ts`, beide Upload-Tests | Hochladen ist ein Dialog, zwei Knöpfe mit „Hochladen“ | Auslöser „Neue Version“ oder „Hochladen“ in der Werkzeugzeile, Knopf im Dialog „Datei hochladen“. |
| `care.spec.ts`, „holiday period settings“ | Läuft künftig im breiten Projekt. Erfolg kommt als Hinweis unten. Die Tage-Tabelle bekommt „Tage erzeugen“. | Umzug nach `care.intern.spec.ts`. Die Labels „Buchungen aus dem Formular per Link bestätigen lassen“, „Plätze reserviert für (Stunden)“, „Empfänger“, „Tage vorher“, der Knopf „Speichern“ und der Text „Gespeichert.“ bleiben wörtlich. Dann läuft der Test ohne weitere Änderung. |
| `care.spec.ts`, „holiday day list“ | Läuft künftig im breiten Projekt. | Umzug. Der Aufruf über die Adresse und die Texte bleiben. |
| `surveys.spec.ts`, „survey editor“ | Läuft künftig im breiten Projekt. Die Seite `/internal/new` bleibt eine eigene Seite (kein Dialog), weil der Fragen-Editor lang ist. | Umzug nach `surveys.intern.spec.ts`. Labels „Titel“, „Kennung“, „Frage“, „Antwortmöglichkeiten“ bleiben. |
| `surveys.spec.ts`, „survey evaluation“ | Auswertung zeigt Balken mit Anzahl und Anteil statt „Samstag: 1“. | Erwartung ändern auf den neuen Text, zum Beispiel „Samstag“ mit „1 (50 %)“. |
| `documents.spec.ts`, „signed-out visitors“ | Bricht nicht. | Umzug nach `documents.intern.spec.ts`. |
| alle internen Tests | Navigation steht unter 900px in der Schublade. | Tests im breiten Projekt klicken die Seitenleiste direkt. Der kurze Telefon-Test öffnet erst „Menü“. |

**Was erhalten bleiben muss (Tests bleiben gültig)**

- Ferientage sind Häkchen mit dem Datum im Namen (`getByRole('checkbox', { name: /02\.08\.2027/ })`). Volle Tage sind gesperrt, mit Warteliste wählbar.
- Label „Volle Tage auf die Warteliste setzen“, Text „Nicht gebucht.“, Label „Ich habe die Datenschutzhinweise gelesen.“.
- Neuer Vorgangsschlüssel nach „ausgebucht“, gleicher Schlüssel nach Netzfehler.
- Knopftexte „Weiter“, „Verbindlich buchen“, „Antrag verbindlich senden“, „Kündigung senden“, „Absenden“, „Buchung bestätigen“.
- Maskierte IBAN in der Zusammenfassung, volle IBAN nirgends im DOM nach Abschnitt 3.
- Gesendete Daten Feld für Feld wie heute (`toMatchObject` in allen Tests).
- Weil nur der offene Abschnitt im DOM steht, bleiben `getByLabel('Vorname')` und ähnliche eindeutig.

**Neue Tests**

| Datei | Test |
|---|---|
| `care.spec.ts` | Mittag: „Mo bis Do“, „14:00“, „vegetarisch“ senden den erwarteten `wochenplan` (4 Tage, je `ende` und `essen`). |
| `care.spec.ts` | Mittag: Zeit, die es am Freitag nicht gibt, verlangt eine Wahl für Freitag. Vorher bleibt „Weiter“ ohne Wirkung und zeigt den Hinweis. |
| `care.spec.ts` | Mittag: Tag ohne Essensangebot sendet `kein`. „Je Tag anders“ sendet verschiedene Werte. |
| `care.spec.ts` | Mittag: Abschnitt 1 wieder öffnen, Freitag ergänzen. Abschnitt 2 wird „Bitte prüfen“. |
| `care.spec.ts` | Mittag: Serverfehler `wochenplan.mo.essen: pflicht` öffnet Abschnitt 2 und zeigt „Bitte für Montag ein Essen oder ‚kein Essen‘ wählen.“ |
| `care.spec.ts` | Mittag: ganze Anmeldung nur mit Tastatur. |
| `care.spec.ts` | Mittag und Ferien: „Weiteres Kind“ behält Tage und Kontakt, sendet einen neuen `vorgang`. |
| `care.spec.ts` | `/mittag` mit genau einem offenen Schuljahr leitet auf das Formular. Mit zwei zeigt es die Liste. |
| `care.spec.ts` | Ferien: „Ganze Woche“ wählt nur freie Tage. Die Leiste zeigt die Zahl der Tage. |
| `care.spec.ts` | Ferien: nach 60 Sekunden (`page.clock`) liefert der Mock einen vollen Tag. Der Tag wird abgewählt, der Hinweis erscheint. |
| `care.intern.spec.ts` | Seitenleiste: Team sieht „Betrieb“, „Rundmail“ und „Einstellungen“ nicht. Leitung sieht sie. |
| `care.intern.spec.ts` | Sammel-Übernahme: 3 gewählt, 1 Mock antwortet 409. Ergebnis nennt 2 übernommen und 1 Fehler mit Namen. |
| `care.intern.spec.ts` | „Plan ändern“ ist mit dem aktuellen Plan vorbelegt und sendet nur die Änderung plus die übrigen Tage. |
| `care.intern.spec.ts` | Filter steht in der Adresse und überlebt den Rückweg aus der Detailseite. |
| `membership.spec.ts` | Beitritt: „Ohne weitere Personen weiter“. IBAN wird gegliedert angezeigt und ohne Leerzeichen gesendet. |
| `membership.intern.spec.ts` | Suche im Kopf: Tippen zeigt Treffer, Enter öffnet die Akte. |
| `membership.intern.spec.ts` | Kündigung: „Zuordnen und bestätigen“ ruft `assign` und dann `confirm`. Schlägt `confirm` fehl, steht die Meldung am Knopf. |
| `membership.intern.spec.ts` | Betrieb: „Sitzungen beenden“ und „Löschlauf freigeben“ senden erst nach der Rückfrage. |
| `membership.intern.spec.ts` | Alter Pfad `/internal/outbox` leitet auf `/internal/mailings`. |
| alle `*.intern.spec.ts` | Ladefehler zeigt „Erneut versuchen“. Der zweite Abruf gelingt und zeigt die Seite. |

### 5.7 Schritte in Reihenfolge

Jeder Schritt ist für sich auslieferbar. Die alten Formulare laufen weiter, bis ihr Schritt fertig ist. Nach jedem Schritt: `make check` und `make e2e` grün.

**Schritt 0: Vorarbeit**

- Inhalt: Prüfung auf `validierung` statt `ungueltig` (A8), Mocks anpassen. Playwright-Projekte für die breite Ansicht, interne Tests umziehen.
- Abnahme: Alle bisherigen Tests laufen grün in der neuen Aufteilung. Ein Feldfehler vom Server zeigt in den Formularen keinen doppelten Kasten mehr.

**Schritt 1: Tokens und Rahmen**

- Inhalt: Tokens in `styles.css`. `FvLayout` mit `variant`. Seitenleiste mit Gruppen in allen vier Diensten, Block „Betrieb“ abgesetzt. Titel und Fokus nach Seitenwechsel, Sprunglink. Öffentlicher Kopf ohne „Interner Bereich“. Pfad `/internal/mailings` mit Alias.
- Abnahme: Ab 900px steht die Seitenleiste, darunter öffnet „Menü“ die Schublade und Esc schließt sie. „Betrieb“ ist als eigener Block sichtbar und fehlt für Rollen ohne Recht. Der Browsertitel wechselt je Seite. Mit der Tab-Taste ist der erste Halt „Zum Inhalt“. Kein seitliches Scrollen bei 360px.

**Schritt 2: Rückmeldung und Fehler**

- Inhalt: `errors.ts` mit den Tabellen aus 2.9. `toast()`, `confirmDialog()`. `Page.act` und Ladefehler nach 2.8. Alle 11 `confirm()` ersetzt. Rückfragen ergänzt für: Löschlauf freigeben, Sitzungen beenden, Mittagsanmeldung ablehnen, Kündigung zurückweisen. 401-Dialog. `FvSelect` mit `aria-describedby`.
- Abnahme: Im Code gibt es kein `confirm(` mehr. Keine Meldung zeigt einen technischen Schlüssel. Jeder Code aus der Tabelle in 2.9 hat einen Text (ein Test geht die Liste durch). Erfolg erscheint unten und verschwindet nach 6 Sekunden. Ein Ladefehler lässt sich mit einem Klick wiederholen.

**Schritt 3: Betrieb**

- Inhalt: fünf Unterseiten nach 3.8, Band, Reiter, Ampeln, lesbare Kennzahlen, Sammel-„Erneut senden“.
- Abnahme: `/internal/ops` zeigt nur den Status. Jede Unterseite ist aus der Seitenleiste mit 1 Klick erreichbar. Jede schreibende Aktion fragt nach. Die Akte in fv-mitglied zeigt weiter ihren Verlauf.

**Schritt 4: Bausteine für Formulare**

- Inhalt: `fv-chips`, `SectionForm`, Stile für Abschnitte.
- Abnahme: Eine Chip-Gruppe ist mit Pfeiltasten und Leertaste bedienbar und meldet `change`. `SectionForm` erfüllt die Regeln 1 bis 7 aus 4.1 (geprüft über Schritt 5).

**Schritt 5: `/mittag`**

- Inhalt: Formular nach 4.2, Weiterleitung bei einem offenen Schuljahr, interne Erfassung und „Plan ändern“ mit dem neuen `bt-wochenplan` (vorbelegt).
- Abnahme: K1 braucht 9 Klicks, der Plan 3 Auswahlen. Die gesendeten Daten sind Feld für Feld wie vorher. Die neuen Mittag-Tests aus 5.6 laufen. Ohne Klick ist weder Zeit noch Essen gesetzt. „Plan ändern“ zeigt den aktuellen Plan.

**Schritt 6: `/ferien`**

- Inhalt: Formular nach 4.3 mit Wochenraster, gemeinsamer Abholzeit, Nachladen der Plätze, Leiste am unteren Rand. Interne Buchungserfassung mit demselben Raster.
- Abnahme: K2 braucht 7 Klicks, K2a 2. Ein voll gewordener Tag wird spätestens nach 60 Sekunden abgewählt und gemeldet. „ausgebucht“ bucht nichts und öffnet Abschnitt 1 mit neuem Schlüssel. Ein Netzfehler behält den Schlüssel. Bestätigung per Link unverändert.

**Schritt 7: `/beitritt`, `/kuendigung`, `/umfrage`**

- Inhalt: nach 4.4 bis 4.6. Die lokale Klasse `Form` in `web/membership/src/public.ts` entfällt.
- Abnahme: Beitritt ohne Seitenwechsel, IBAN gegliedert und beim Verlassen geprüft, volle IBAN nach Abschnitt 3 nicht im DOM. Kündigung auf einer Seite mit 2 Klicks. Umfrage springt zum ersten Fehler.

**Schritt 8: Listen**

- Inhalt: `FvTable` erweitert, `list.ts`, alle Listen aus der Tabelle in 3.4 umgestellt, „Neu anlegen“ als Dialog (A13).
- Abnahme: Suche filtert beim Tippen. Filter und Sortierung stehen in der Adresse und überleben den Rückweg. Die ganze Zeile ist klickbar und per Tastatur über den Link erreichbar. Unter 640px Karten ohne seitliches Scrollen. Export und Druck zeigen denselben Stand wie die Liste.

**Schritt 9: Startseiten und Suche**

- Inhalt: `MvOverview` und `BtToday` nach 3.3, `fv-suchfeld` im Kopf, Seitenleiste fv-betreuung mit aktuellem Schuljahr und Zeitraum, Zähler.
- Abnahme: K3 in 1 bis 2 Klicks, K4 in 2, K7 in 1. „Heute“ zeigt neue Anmeldungen auch für ein Schuljahr, das noch nicht begonnen hat. Taste `/` setzt den Fokus in die Suche.

**Schritt 10: Details und Sammelaktionen**

- Inhalt: Detailseiten nach 3.5 (Aktionsfeld, Dialoge statt `<details>`), Kündigung in einem Schritt mit Suchfeld, Sammel-Übernahme nach 3.6, Editoren für Endzeiten, Schließtage und „Tage erzeugen“.
- Abnahme: K5 in 4 Klicks, K6 in 5, K8 in 2, K9 ohne Eingabe einer ID. Die Hauptaktion jeder Detailseite ist bei 1280 mal 800 ohne Scrollen sichtbar. Kein `<details>` enthält mehr ein Formular.

**Schritt 11: Dokumente und Umfragen**

- Inhalt: Rest aus 3.5 für `DkFolder`, `DkDocument`, `DkShares`, `AbList`, `AbEditor`, `AbResults`.
- Abnahme: Dokument finden und laden in 2 Klicks. Freigabe ohne Tippen eines Gruppennamens für eigene Gruppen. Nach der Wahl einer Person steht ihr Name im Feld. Auswertung in 1 Klick, mit Balken und Anteil.

**Schritt 12: Optional, nach Entscheidung**

- Inhalt: O1 bis O5 aus 5.4, Entwurf im `sessionStorage`, Verweise zwischen den vier internen Bereichen.
- Abnahme: je Punkt eigene Kriterien, wenn er beauftragt wird.

## 6. Offene Fragen an den Auftraggeber

1. **Preis in `/ferien`:** Das Konzept des Vereins schließt Gebühren aus, das System kennt keinen Preis. Reicht ein Kostenhinweis als Text, oder soll ein Preis je Tag gepflegt und als Summe gezeigt werden (O1)?
2. **Betrieb:** Reicht die Trennung in Navigation und Aussehen, oder soll es je Dienst eine eigene Gruppe in Pocket ID geben (O2)? Heute sieht in fv-mitglied und fv-abfragen jede interne Person den Betrieb.
3. **Endzeit fehlt an einem Tag** (Freitag ohne 16:00): Eltern wählen für diesen Tag selbst (Vorschlag), oder das Formular nimmt die späteste Zeit des Tages und zeigt das an?
4. **Abholzeit in den Ferien:** Pflichtwahl ohne Vorbelegung (Vorschlag) oder weiter die früheste Zeit vorbelegt?
5. **Direkt ins Formular:** Darf `/mittag` und `/ferien` bei genau einem offenen Zeitraum die Liste überspringen?
6. **Sammel-Übernahme:** Dürfen mehrere Mittagsanmeldungen auf einmal übernommen werden? Jede Familie bekommt sofort ihre Mail.
7. **Kündigung:** Ist die eigene Prüfseite Absicht (Schutz vor versehentlichem Senden), oder darf sie entfallen?
8. **Entwurf im Browser:** Dürfen Elternformulare ihren Stand im Tab zwischenspeichern, damit ein Neuladen nichts löscht? Ohne IBAN, nur bis der Tab schließt.
9. **Verweise zwischen den Diensten:** Soll der interne Bereich Links zu den anderen drei Diensten zeigen? Es wären nur Links, keine gemeinsamen Daten.
10. **Erscheinungsbild:** Gibt es ein Logo und Vereinsfarben, oder bleibt es bei der heutigen Farbe?

### Entscheidungen vom 2026-12-10

1. Preis: nur ein Kostenhinweis als Text. O1 entfällt.
2. Betrieb: eigene Gruppe in Pocket ID je Dienst (O2). Nur diese Gruppe sieht den Betrieb.
3. und 4. Endzeit und Abholzeit: Eltern wählen selbst, ohne Vorbelegung.
5. Bei genau einem offenen Zeitraum geht `/mittag` und `/ferien` direkt ins Formular.
6. Sammel-Übernahme ist erlaubt, mit Bestätigung, die die Zahl der Mails nennt.
7. Die eigene Prüfseite der Kündigung entfällt.
8. bis 10. noch offen. Bis zur Antwort gilt der Vorschlag des Konzepts.
