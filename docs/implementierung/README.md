# Implementierungsplan

Technische Umsetzung des [Konzepts](../technisches-konzept.md) nach dem [Review](../review.md) vom 09.12.2026. Dieses Dokument legt Aufbau, gemeinsame Regeln, Betrieb und Arbeitspakete fest. Die Einzelheiten stehen in drei weiteren Dokumenten:

- [Datenmodell](datenmodell.md): Tabellen, Felder, Indizes und Beziehungen je Dienst
- [Seiten und Schnittstellen](seiten-und-api.md): Seitenbaum, Lit-Komponenten, Routen und Rechte
- [Workflows](workflows.md): Zustände, Abläufe und zeitgesteuerte Läufe

Alles hier ist Plan. Es gibt noch keinen Code.

## Zielbild

```mermaid
flowchart TB
    E[Eltern ohne Konto]
    P[Mitarbeitende mit Passkey]
    subgraph A["Server A"]
        CA[Caddy] --> ID[Pocket ID]
        CA --> S2[fv-mitglied]
    end
    subgraph B["Server B"]
        CB[Caddy] --> S3[fv-betreuung]
        CB --> S5[fv-dokumente]
    end
    E --> CA
    E --> CB
    P --> CA
    P --> CB
    S2 -. Anmeldung .-> ID
    S3 -. Anmeldung .-> ID
    S5 -. Anmeldung .-> ID
    S2 --> M[Mailversand]
    S3 --> M
```

| Dienst | Adresse (Platzhalter) | Programm | Öffentlich erreichbar | Pocket-ID-Gruppen |
|---|---|---|---|---|
| Anmeldung | `login.verein.example` | Pocket ID | Anmeldeseite | – |
| S2 Mitgliedschaft | `mitglied.verein.example` | `fv-mitglied` | `/beitritt`, `/kuendigung` | `mitglied-vorstand`, `mitglied-mandat`, `mitglied-betrieb` |
| S3 Betreuung | `betreuung.verein.example` | `fv-betreuung` | `/mittag`, `/ferien` | `betreuung-leitung`, `betreuung-team`, `betreuung-betrieb` |
| S5 Dokumente | `dokumente.verein.example` | `fv-dokumente` | nichts | `dokumente-verwaltung`, `dokumente-betrieb`, `gruppe-…` |
| S4 Abfragen (Ausbau) | `abfragen.verein.example` | `fv-abfragen` | einzelne Umfragen | `abfragen-pflege`, `abfragen-betrieb` |

Jeder Dienst ist ein eigenes Programm mit eigenem Datenverzeichnis, eigenem Betriebssystemnutzer, eigenem Pocket-ID-Client und eigener Sicherung. Die Dienste rufen einander nicht auf. Server A trägt die Bankdaten und den Anmeldedienst, Server B die Dienste mit dem meisten öffentlichen Verkehr. Die Sparvariante mit einem Server ist möglich; dann trennen nur Betriebssystemnutzer und systemd-Einschränkungen die Dienste, und wer den Server übernimmt, hat alles.

## Repository und Build

Ein Repository, ein Go-Modul, ein Programm je Dienst.

```text
cmd/
  mitglied/         Startpunkt fv-mitglied
  betreuung/        Startpunkt fv-betreuung
  dokumente/        Startpunkt fv-dokumente
internal/
  kern/             gemeinsamer Code ohne Fachdaten (siehe unten)
  mitglied/         Fachlogik, Routen und Migrationen von S2
  betreuung/
    mittag/         Wochenplan, Tageslisten, Essensmengen
    ferien/         Kapazität, Buchung, Storno
    ...             Routen und Migrationen von S3
  dokumente/        Fachlogik, Routen und Migrationen von S5
web/
  ui/               gemeinsame Lit-Bausteine, nur Darstellung
  mitglied/         src/oeffentlich und src/intern
  betreuung/
  dokumente/
deploy/             Caddyfile, systemd-Units, Sicherungsskripte
docs/
```

- `internal/mitglied`, `internal/betreuung` und `internal/dokumente` importieren einander nie. Ein Test im Repository prüft das. Das Programm der Betreuung enthält damit keinen Code, der die Tabellen der Mitgliedschaft kennt.
- Jede Web-Anwendung baut mit Vite zwei Bündel: `oeffentlich` für die Formulare und `intern` für die Verwaltung. Das öffentliche Bündel enthält keinen Verwaltungscode.
- Die gebauten Dateien werden mit `go:embed` in das Programm eingebettet und über `apis.Static` ausgeliefert. Ausgeliefert wird also eine Datei je Dienst.
- Versionen von Go, PocketBase, Lit und Vite sind in `go.mod` und `package-lock.json` festgeschrieben.

## Gemeinsamer Kern

`internal/kern` enthält Code, den alle Dienste brauchen. Er kennt keine Fachtabellen. Die Tabellen des Kerns legt jeder Dienst in seiner eigenen Datenbank an.

| Paket | Aufgabe | Festlegung |
|---|---|---|
| `kern/app` | PocketBase starten, Einstellungen aus der Umgebung lesen, Routen und Läufe registrieren | Fehlt eine Pflichteinstellung, startet der Dienst nicht. |
| `kern/anmeldung` | OIDC gegen Pocket ID, Sitzungen, Schutz vor CSRF | Bibliotheken `go-oidc` und `oauth2`. Geprüft werden Signatur, Aussteller, Empfänger, Ablauf, `state` und `nonce`. Cookie `__Host-sitzung`, `Secure`, `HttpOnly`, `SameSite=Lax`. In der Datenbank steht nur der Hash des Sitzungsschlüssels. |
| `kern/rechte` | Gruppen aus dem Claim `groups` als Rollen, Prüfung je Route | Jede interne Route nennt die verlangte Rolle. Eine Route ohne Angabe ist gesperrt. |
| `kern/post` | Postausgang, Vorlagen, Versand, Wiederholung | Auftrag und fachliche Änderung werden in derselben Transaktion gespeichert. Versand über `app.NewMailClient()`. Jede Mail hat genau einen Empfänger. |
| `kern/protokoll` | Änderungsprotokoll (T16) | Wer, wann, welche Aktion, welches Objekt, welche Feldnamen. Keine Werte von Bankdaten. |
| `kern/schutz` | Schutz öffentlicher Formulare | Begrenzung je Absender über den Rate-Limiter von PocketBase, dazu Begrenzung je Empfängeradresse, Sperrfeld, Größenlimit, Prüfung von `Origin`, Vorgangsschlüssel. |
| `kern/geheim` | Feldverschlüsselung | AES-256-GCM, Schlüssel aus der Umgebung, Schlüsselkennung im Wert für einen späteren Wechsel. Nur S2 nutzt das Paket. |
| `kern/tabelle` | Export als `.xlsx` | Bibliothek `excelize`. Exporte werden erzeugt und gesendet, nicht gespeichert. Jeder Export steht im Protokoll. |
| `kern/fristen` | Rahmen für Archiv- und Löschläufe | Jeder Dienst meldet seine Datenarten an. Der Lauf schreibt Zeitpunkt, Datenart und Anzahl, keine Inhalte. |
| `kern/web` | JSON-Antworten, Fehlerformat, eingebettete Dateien, Sicherheitskopfzeilen | Ein Fehlerformat für alle Dienste (siehe [Seiten und Schnittstellen](seiten-und-api.md#fehlerformat)). |

Sitzungsdauer als Vorschlag: höchstens 10 Stunden, Abmeldung nach 60 Minuten ohne Aktivität. Die Gruppen werden nur bei der Anmeldung gelesen. Ein Entzug in Pocket ID wirkt deshalb spätestens nach 10 Stunden, sofort über „Sitzungen beenden“.

## Regeln für alle Dienste

**PocketBase ist Bibliothek, nicht Schnittstelle.**

- Alle Tabellen haben leere Zugriffsregeln (`nil`). Damit darf über die eingebaute Schnittstelle nur ein Administrator zugreifen.
- Der Browser spricht nur mit eigenen Go-Routen unter `/api/v1/`. Das JavaScript-SDK von PocketBase wird nicht verwendet.
- Caddy leitet nur `/`, die eingebetteten Dateien, `/api/v1/*`, `/anmelden*` und `/abmelden` weiter. Alle anderen Pfade unter `/api/` und das Dashboard unter `/_/` sind von außen gesperrt.
- Das Dashboard ist nur über einen SSH-Tunnel erreichbar und dient dem Betrieb. Die Anmeldung als Administrator ist auf `127.0.0.1` beschränkt.
- Migrationen sind Go-Code im Dienst und laufen beim Start.

**Schreiben.**

- Jede fachliche Änderung ist eine Go-Funktion mit einer Transaktion (`app.RunInTransaction`). Innerhalb der Transaktion wird nur `txApp` verwendet.
- Öffentliches Formular und interne Bearbeitung rufen dieselbe Funktion auf. Es gibt keinen zweiten Schreibweg.
- Mailversand, Export und Dateiübertragung laufen außerhalb der Transaktion.
- Je Datenverzeichnis läuft genau ein Prozess.

**Zeit.**

- Kalendertage (Betreuungstag, Eintritt, Austritt, „gültig ab“) sind Text im Format `JJJJ-MM-TT`.
- Zeitpunkte (Eingang, Fristen) sind Datumsfelder in UTC. Angezeigt und ausgewertet werden sie in Europe/Berlin.
- Fachfunktionen bekommen die Uhr übergeben, damit Tests einen Stichtag setzen können.

**Öffentliche Formulare.**

- Kein Konto, kein persönlicher Link, keine vorbelegten Daten.
- Jeder Vorgang trägt einen zufälligen Vorgangsschlüssel, den der Browser erzeugt. Derselbe Schlüssel mit demselben Inhalt liefert dasselbe Ergebnis, mit anderem Inhalt einen Konflikt.
- Die Antwort verrät nie, ob eine Person bereits Mitglied oder angemeldet ist.
- Eingaben werden nicht im Browser-Speicher abgelegt. Keine fremden Skripte, Schriften oder Zähldienste.

**Oberfläche.**

- Lit mit TypeScript, native Eingabefelder mit Beschriftung, Fehlermeldung am Feld.
- Ein kleiner eigener Router auf Basis der History-Schnittstelle im Paket `web/ui`. Keine weitere Rahmenbibliothek.
- Inhaltssicherheitsrichtlinie ohne Inline-Skripte und ohne fremde Quellen.
- Listen werden über die Druckansicht des Browsers gedruckt. Jede Druckansicht zeigt Datum und Erstellungszeit. Es werden keine PDF-Dateien erzeugt.

## Betrieb

| Thema | Festlegung |
|---|---|
| Prozesse | Je Dienst eine systemd-Unit mit eigenem Nutzer, Schreibrecht nur auf das eigene Datenverzeichnis, Bindung an `127.0.0.1`. Caddy davor für TLS. |
| Einstellungen | Je Dienst eine Datei unter `/etc/fv/`, lesbar nur für den Dienst: Adresse, Pocket-ID-Client und Geheimnis, SMTP-Zugang, bei S2 der Feldschlüssel. |
| Mailversand | Eigener Absender und eigener SMTP-Zugang je Dienst, etwa `mitglied@…` und `betreuung@…`. SPF, DKIM und DMARC für die Domain. |
| Sicherung | Täglich die eingebaute Sicherung von PocketBase (ZIP des Datenverzeichnisses), danach mit restic verschlüsselt auf getrennten Speicher. Je Dienst eigenes Ziel und eigenes Passwort. Pocket ID wird ebenso gesichert. |
| Feldschlüssel | Liegt nicht in der Sicherung von S2. Zwei Vorstandsmitglieder verwahren je eine Kopie offline. Ohne Schlüssel sind die IBAN nicht lesbar. |
| Wiederherstellung | Sicherung auf eine Testinstanz einspielen, Löschlauf und Liste manueller Löschungen erneut anwenden, Sitzungen verwerfen, Belegung prüfen, erst dann freigeben. Geübt wird das in Paket 2 und von der Vertretung in Paket 6. |
| Auslieferung | Version markieren, in der CI bauen und testen, Sicherung ziehen, Programm tauschen, Dienst neu starten, Erreichbarkeit prüfen. Zurück geht es mit dem vorigen Programm und, falls eine Migration lief, mit der Sicherung. |
| Überwachung | Je Dienst eine Betriebsseite: Alter des ältesten offenen Postauftrags, letzter Sicherungs- und Löschlauf, abgewiesene Buchungen nach Grund. Ohne Namen und Inhalte. |
| Updates | Monatlich Betriebssystem, Pocket ID, Go, PocketBase und Lit prüfen. PocketBase-Updates zuerst gegen eine Kopie mit Testdaten. |

## Tests

| Ebene | Werkzeug | Was geprüft wird |
|---|---|---|
| Fachlogik | Go-Tests mit gesetzter Uhr | Zustandsübergänge, Fristen, Tagesliste zu einem Datum, Austritt am Stichtag |
| Dienst | Go-Tests gegen eine echte PocketBase-Instanz im temporären Verzeichnis | Buchung unter Last, Wiederholung, Rechte je Route, Migrationen, Löschlauf |
| Oberfläche | Playwright im Smartphone-Format | Formular bis zum Ergebnis, Feldfehler, Konflikt, Abbruch der Verbindung, Bedienung mit Tastatur |
| Betrieb | Skript | Sicherung einspielen, Dienst starten, Stichproben vergleichen |

Der wichtigste Test steht am Anfang: 50 gleichzeitige Anfragen auf einen Tag mit einem freien Platz ergeben genau eine Zusage und 49 Konflikte. Derselbe Test läuft mit mehreren Tagen je Anfrage und nach einem Neustart.

## Arbeitspakete

Die Nummern entsprechen den Lieferpaketen im [Liefer- und Abnahmeplan](../umsetzungsplanung.md). Der Umfang ist relativ zueinander angegeben, nicht in Zeit. Eine Zeitschätzung ist erst nach Paket 1 sinnvoll, wenn das Team sein Tempo kennt.

| Paket | Umfang | Aufgaben | Fertig, wenn |
|---|---|---|---|
| **0 · Voraussetzungen** | klein | Domain und Subdomains. Server. Mailabsender mit SPF, DKIM, DMARC. Verantwortliche und Vertretung benennen. Repository mit Go-Modul, Makefile und CI. Die Entscheidungen des Vorstands aus dem Review anstoßen. | Ein leeres Programm baut in der CI und lässt sich auf dem Testserver starten. |
| **1 · Ferienbuchung als Durchstich** | mittel | `cmd/betreuung` mit Migration für Zeitraum, Tag, Buchung und Platz. Funktion `ferien.Buchen`. Routen für Verfügbarkeit und Buchung. Lit-Formular mit Tageswahl, Zusage und Konfliktanzeige. Befehl, der einen Testzeitraum anlegt. Lasttest. | Der Lasttest besteht. Zwei Browser sehen bei gleichzeitiger Buchung des letzten Platzes eine Zusage und einen Konflikt. Nach Neustart ist der Bestand gleich. Nur Testdaten. |
| **2 · Kern und Betrieb** | groß | Pakete `anmeldung`, `rechte`, `post`, `protokoll`, `schutz`, `tabelle`, `fristen`, `web`. Pocket ID auf dem Testserver mit einem Client je Dienst und den Gruppen. Caddy, systemd, Einstellungen. Sicherung und Wiederherstellung als Skript. Anmeldung für die Entwicklung nur in Entwicklungsbauten. | Anmeldung mit Passkey funktioniert. Ein Konto ohne passende Gruppe erhält keine Daten. „Sitzungen beenden“ wirkt beim nächsten Aufruf. Bei abgeschaltetem Pocket ID bleiben die öffentlichen Formulare erreichbar. Eine Sicherung wurde auf einer zweiten Instanz eingespielt. |
| **3 · Mitgliedschaft** | groß | Migrationen von S2. Öffentlich: Antrag und Kündigung. Intern: Prüfung, Aufnahme, Mitgliederakte, Mandat mit Feldverschlüsselung, Kündigung, Austrittslauf, Ehemalige, Exporte, Rundmail, Texte. Import des Anfangsbestands mit Probelauf. | Abnahmefall „Mitgliedschaft“ besteht. Der Verteiler enthält am Stichtag genau die aktiven Mitglieder. Ein Konto ohne Mandatsrecht bekommt die IBAN weder angezeigt noch exportiert. |
| **4 · Betreuung im Alltag** | groß | Mittag: Schuljahr, Formular, Übernahme, Planänderung ab Datum, Tagesliste, Essensmengen, Druck, Export. Ferien: Zeitraumpflege, Belegung, Listen, Erfassung durch das Team, Storno, Umbuchung, Kapazitätsänderung. Rundmail an Gruppen. Archiv und Löschlauf. | Abnahmefälle „Ferien“ und „Mittag und Listen“ bestehen. Ansicht, Ausdruck und Export zeigen denselben Stand. |
| **5 · Dokumente** | mittel | Migrationen von S5. Ordner, Hochladen, Versionen mit Konfliktprüfung, Herunterladen, Freigaben für Gruppen und Personen, Suche, Papierkorb, Ordnerexport als ZIP. | Abnahmefall „Dokumente“ besteht. Ein Direktaufruf ohne Recht liefert keine Datei und keinen Namen. |
| **6 · Übergabe** | klein | Betriebshandbuch. Schulung. Die Vertretung spielt eine Sicherung ein, führt ein Update durch, sperrt ein Konto und legt einen neuen Zeitraum an. Pilot je Verfahren mit begrenztem Kreis. | Die Vertretung hat alle vier Aufgaben ohne Hilfe erledigt. |
| **7 · Ausbau** | je Thema | Warteliste und Nachrücken. Erinnerungen an Fristen. Bestätigung der Buchung per Link. Schließtage. S4 Abfragen. Vorschaubilder in S5. | Je Thema eigene Abnahme. |

Paket 3 und Paket 4 können nach Paket 2 parallel laufen. Paket 5 hängt nur an Paket 2.
