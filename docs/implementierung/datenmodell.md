# Datenmodell

Teil des [Implementierungsplans](README.md). Jede Tabelle ist eine PocketBase-Collection in der Datenbank genau eines Dienstes. Es gibt keine Beziehung über Dienstgrenzen hinweg und keine gemeinsame Kennung für Personen.

## Konventionen

- Jede Tabelle hat `id`, `erstellt` und `geaendert` (von PocketBase gesetzt). Sie sind unten nicht aufgeführt.
- Alle Zugriffsregeln sind leer. Gelesen und geschrieben wird nur über Go-Funktionen.
- **Tag** bedeutet Textfeld im Format `JJJJ-MM-TT`. **Zeitpunkt** bedeutet Datumsfeld in UTC.
- **Auswahl** nennt die erlaubten Werte. Der erste Wert ist der Anfangszustand.
- Felder mit dem Vermerk *Vorschlag* gehören zur Feldliste, die der Vorstand bestätigt (Review B6).
- `vorgang` ist der Vorgangsschlüssel aus dem Browser, `inhalt_hash` die Prüfsumme der Eingabe. Zusammen erkennen sie ein wiederholtes Absenden.

## Tabellen des Kerns

Jeder Dienst legt diese Tabellen in seiner eigenen Datenbank an.

| Tabelle | Felder | Regel |
|---|---|---|
| `personen` | `sub` (Text, eindeutig), `name`, `email`, `zuletzt_angemeldet` (Zeitpunkt) | Entsteht bei der ersten Anmeldung. `sub` ist die Kennung aus Pocket ID. Dient der Anzeige im Protokoll und in S5 der Freigabe an Einzelne. |
| `sitzungen` | `schluessel_hash` (eindeutig), `person` (→ personen), `rollen` (JSON-Liste), `csrf`, `zuletzt_genutzt`, `laeuft_ab` (Zeitpunkte) | Der Sitzungsschlüssel selbst steht nur im Cookie. Abgelaufene Sitzungen löscht ein stündlicher Lauf. |
| `postausgang` | `schluessel` (eindeutig), `empfaenger` (E-Mail), `vorlage`, `daten` (JSON), `sendung` (→ sendungen, optional), `status` (Auswahl: offen, gesendet, fehler, aufgegeben), `versuche` (Zahl), `naechster_versuch`, `gesendet_am` (Zeitpunkte), `fehlercode` | `schluessel` benennt den Anlass, etwa `ferien:<Buchung>:zusage`. Ein zweiter Auftrag mit demselben Schlüssel wird abgewiesen. `daten` enthält nur, was die Vorlage braucht. Index auf `status, naechster_versuch`. |
| `sendungen` | `betreff`, `text`, `zielgruppe`, `status` (Auswahl: entwurf, in_zustellung, abgeschlossen, abgebrochen), `empfaenger_anzahl`, `erstellt_von`, `gesendet_am` | Eine Rundmail. Die Empfänger stehen nicht hier, sondern als einzelne Aufträge im Postausgang. |
| `aenderungen` | `person_sub`, `person_name`, `aktion`, `objekt_art`, `objekt_id`, `felder` (JSON-Liste von Feldnamen) | Wird nur angefügt. Keine Feldwerte. |
| `texte` | `schluessel`, `fassung` (Zahl), `inhalt`, `gueltig_ab` (Zeitpunkt), `erstellt_von` | Eindeutig je `schluessel, fassung`. Eine veröffentlichte Fassung wird nicht mehr geändert. Schlüssel sind etwa `mandat`, `datenschutz_beitritt`, `hinweis_ferien`. |
| `fristen` | `datenart` (eindeutig), `tage` (Zahl), `beschlossen_am` (Tag), `beschreibung` | Eine Zeile je Datenart. Ohne Zeile lässt sich der zugehörige Zeitraum nicht öffnen. |
| `loeschlaeufe` | `datenart`, `anzahl`, `ausgeloest` (Auswahl: lauf, manuell) | Nachweis ohne Inhalte. |
| `geloescht` | `objekt_art`, `objekt_id` | Manuelle Löschungen. Wird nach einer Wiederherstellung erneut angewendet. |

## S2 Mitgliedschaft

```mermaid
erDiagram
    ANTRAEGE |o--o| MITGLIEDER : "wird bei Aufnahme zu"
    MITGLIEDER ||--o{ ANGEHOERIGE : hat
    MITGLIEDER ||--o{ MANDATE : erteilt
    KUENDIGUNGEN }o--o| MITGLIEDER : "wird zugeordnet"
    MITGLIEDER |o--o| EHEMALIGE : "wird am Austrittstag zu"
```

### `antraege`

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `status` | Auswahl: eingegangen, in_pruefung, aufgenommen, abgelehnt, zurueckgezogen | Übergänge siehe [Workflows](workflows.md#mitgliedsantrag). |
| `vorgang`, `inhalt_hash` | Text | `vorgang` eindeutig. |
| `vorname`, `nachname`, `strasse`, `plz`, `ort`, `email`, `telefon` | Text, E-Mail | Antragstellende Person (B3). |
| `angehoerige` | JSON | Liste aus Rolle (erziehungsberechtigt, kind), Vorname, Nachname. *Vorschlag.* |
| `kontoinhaber` | Text | |
| `iban_chiffre`, `iban_ende` | Text | Verschlüsselte IBAN und ihre letzten vier Stellen. Die Prüfziffer wird vor dem Speichern geprüft. |
| `mandat_fassung`, `datenschutz_fassung` | Zahl | Fassung der angezeigten Texte. |
| `eintritt_wunsch` | Tag, optional | |
| `notiz`, `entschieden_von`, `entschieden_am` | Text, Text, Zeitpunkt | Prüfung durch den Vorstand. |
| `mitglied` | → mitglieder, optional | Gesetzt bei Aufnahme. |
| `loeschen_ab` | Tag | Gesetzt bei Ablehnung, Rückzug und nach Aufnahme. Bankdaten werden bei Ablehnung sofort geleert. |

### `mitglieder` (aktive Liste)

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `mitgliedsnummer` | Zahl, eindeutig | Aus `zaehler`, vergeben in der Aufnahmetransaktion (B7). |
| `status` | Auswahl: aktiv, gekuendigt | „gekuendigt“ heißt: Ende steht fest, Mitglied ist bis dahin aktiv. |
| `vorname`, `nachname`, `strasse`, `plz`, `ort`, `email`, `telefon` | Text, E-Mail | Index auf `nachname`. |
| `eintritt_am` | Tag | |
| `austritt_am` | Tag, leer | Gesetzt, wenn eine Kündigung bestätigt ist. |
| `quelle` | Auswahl: formular, manuell, import | |
| `antrag` | → antraege, optional | |
| `notiz` | Text | |

### `angehoerige`

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `mitglied` | → mitglieder | Wird mit dem Mitglied gelöscht. |
| `rolle` | Auswahl: erziehungsberechtigt, kind | B2. |
| `vorname`, `nachname` | Text | |
| `email`, `im_verteiler` | E-Mail optional, Ja/Nein | Weitere Erziehungsberechtigte können Mitgliederpost erhalten. *Vorschlag.* |

### `mandate`

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `mitglied` | → mitglieder, optional | Leer nach dem Austritt. |
| `mitgliedsnummer` | Zahl | Bleibt für den Nachweis erhalten. |
| `mandatsreferenz` | Text, eindeutig | Gebildet aus der Mitgliedsnummer. |
| `kontoinhaber`, `iban_chiffre`, `iban_ende` | Text | Lesbar nur mit Rolle `mitglied-mandat`. Jeder Abruf der vollen IBAN steht im Protokoll. |
| `erteilt_am`, `mandat_fassung`, `nachweis` | Zeitpunkt, Zahl, JSON | Nachweis der Erteilung: Antrag, Eingangszeit, Textfassung. Die erforderliche Form klärt der Vorstand mit der Bank. |
| `status` | Auswahl: aktiv, ersetzt, beendet | Je Mitglied höchstens ein aktives Mandat (eindeutiger Teilindex auf `mitglied` bei `status = aktiv`). |
| `beendet_am`, `loeschen_ab` | Tag | |

### `kuendigungen`

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `status` | Auswahl: eingegangen, zugeordnet, bestaetigt, zurueckgewiesen, zurueckgezogen | |
| `vorgang`, `inhalt_hash` | Text | `vorgang` eindeutig. |
| `vorname`, `nachname`, `anschrift`, `email`, `mitgliedsnummer_angabe` | Text | Angaben zur Identifizierung (B12). Keine IBAN. |
| `ende_wunsch` | Tag, optional | |
| `mitglied` | → mitglieder, optional | Zuordnung durch den Vorstand. |
| `wirksam_zum` | Tag | Tatsächliches Ende (B16). Der Eingang steht in `erstellt`. |
| `entschieden_von`, `entschieden_am`, `notiz` | Text, Zeitpunkt, Text | |
| `loeschen_ab` | Tag | |

### `ehemalige` und `zaehler`

| Tabelle | Felder | Regel |
|---|---|---|
| `ehemalige` | `mitgliedsnummer` (eindeutig), `vorname`, `nachname`, `eintritt_am`, `austritt_am`, `loeschen_ab` (Tage) | Nur diese Felder (B18). Der eindeutige Index verhindert eine zweite Akte, wenn der Austrittslauf wiederholt wird. |
| `zaehler` | `name` (eindeutig), `wert` (Zahl) | Eine Zeile `mitgliedsnummer`. |

## S3 Betreuung

```mermaid
erDiagram
    SCHULJAHRE ||--o{ MITTAG_ANMELDUNGEN : hat
    MITTAG_ANMELDUNGEN ||--|{ MITTAG_PLAENE : "gilt ab"
    FERIENZEITRAEUME ||--|{ FERIENTAGE : hat
    FERIENZEITRAEUME ||--o{ FERIENBUCHUNGEN : hat
    FERIENBUCHUNGEN ||--|{ FERIENPLAETZE : belegt
    FERIENTAGE ||--o{ FERIENPLAETZE : "zählt zur Belegung"
```

Kind und Kontakte werden in jeder Anmeldung neu gespeichert. Es gibt keine Tabelle „Kinder“ oder „Familien“.

### Gemeinsame Felder der Anmeldungen

`mittag_anmeldungen` und `ferienbuchungen` enthalten dieselben Angaben. *Vorschlag.*

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `kind_vorname`, `kind_nachname`, `klasse` | Text | Kein Geburtsdatum. |
| `kontakt1_name`, `kontakt1_telefon`, `kontakt1_email` | Text, E-Mail | Pflicht. Die E-Mail erhält Bestätigungen und Rundmails. |
| `kontakt2_name`, `kontakt2_telefon` | Text, optional | |
| `bemerkung` | Text, höchstens 300 Zeichen | Hinweis am Feld: keine Gesundheitsdaten. |
| `datenschutz_fassung` | Zahl | |
| `quelle` | Auswahl: formular, team | |
| `vorgang`, `inhalt_hash` | Text | `vorgang` eindeutig. |

### `schuljahre`

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `kennung` | Text, eindeutig | Bestandteil der Adresse, etwa `2027-28`. Nur Kleinbuchstaben, Ziffern und Bindestrich. |
| `bezeichnung` | Text | Etwa „Schuljahr 2027/28“. |
| `beginn`, `ende` | Tag | |
| `anmeldung_von`, `anmeldung_bis` | Zeitpunkt | |
| `status` | Auswahl: entwurf, offen, geschlossen, archiviert | Annahme nur bei „offen“ und innerhalb des Fensters. |
| `enden` | JSON | Je Wochentag die wählbaren Betreuungsenden, etwa `{"mo":["14:00","15:00","16:00"],"fr":["14:00"]}` (E4). |
| `essenstage` | JSON-Liste | Wochentage mit Essensangebot (E5). |
| `hinweis`, `datenschutz_fassung`, `loeschen_ab` | Text, Zahl, Tag | |

### `mittag_anmeldungen`

Gemeinsame Felder und zusätzlich:

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `schuljahr` | → schuljahre | |
| `status` | Auswahl: eingegangen, uebernommen, abgelehnt, beendet | Nur „uebernommen“ erscheint in Listen. |
| `beginn` | Tag | Erster Betreuungstag, frühestens Beginn des Schuljahrs. |
| `beendet_zum` | Tag, leer | Letzter Betreuungstag bei vorzeitigem Ende. |

### `mittag_plaene`

Ein Wochenplan mit Gültigkeitsbeginn. Eine Änderung legt einen neuen Plan an und lässt den alten stehen. So bleiben frühere Tageslisten richtig (E12).

| Feld | Typ | Bedeutung und Regel |
|---|---|---|
| `anmeldung` | → mittag_anmeldungen | Wird mit der Anmeldung gelöscht. |
| `gueltig_ab` | Tag | Eindeutig je `anmeldung, gueltig_ab`. |
| `mo_ende` … `fr_ende` | Text `HH:MM`, leer | Leer heißt: an diesem Wochentag keine Betreuung (E3, E4). |
| `mo_essen` … `fr_essen` | Auswahl: kein, vegetarisch, nicht_vegetarisch | Nur wählbar, wenn das Ende gesetzt ist und der Wochentag ein Essenstag ist (E5, E6). |
| `erfasst_von` | Text | Leer bei Eingang über das Formular. |

Zehn feste Spalten statt einer Untertabelle: Die Woche hat immer fünf Tage, die Werte sind im Dashboard lesbar, und es gibt nichts zu verknüpfen.

### `ferienzeitraeume` und `ferientage`

| Tabelle | Felder | Regel |
|---|---|---|
| `ferienzeitraeume` | `kennung` (eindeutig, etwa `ostern-2027`), `bezeichnung`, `anmeldung_von`, `anmeldung_bis` (Zeitpunkte), `status` (Auswahl: entwurf, offen, geschlossen, archiviert), `enden` (JSON-Liste), `hinweis`, `datenschutz_fassung`, `loeschen_ab`, `warteliste`, `bestaetigung_per_link` (Ja/Nein, Ausbau) | Ein Formular je Zeitraum (D1). |
| `ferientage` | `zeitraum` (→ ferienzeitraeume), `datum` (Tag), `kapazitaet` (Zahl ab 0), `enden` (JSON-Liste, optional) | Eindeutig je `zeitraum, datum`. `enden` überschreibt die Zeiten des Zeitraums für diesen Tag. Die Belegung wird nicht gespeichert, sondern gezählt. |

### `ferienbuchungen` und `ferienplaetze`

Eine Buchung gilt für ein Kind. Geschwister werden nacheinander angemeldet; das Formular behält dafür die Kontaktangaben bis zum Schließen der Seite.

| Tabelle | Felder | Regel |
|---|---|---|
| `ferienbuchungen` | Gemeinsame Felder, `zeitraum` (→ ferienzeitraeume), `buchungsnummer` (Text, eindeutig) | Die Buchungsnummer ist ein kurzer Zufallswert für Rückfragen. Sie gewährt keinen Zugriff. |
| `ferienplaetze` | `buchung` (→ ferienbuchungen), `tag` (→ ferientage), `ende` (Text `HH:MM`), `status` (Auswahl: belegt, storniert, warteliste), `geaendert_von`, `storniert_am` | Eindeutig je `buchung, tag`. Index auf `tag, status`. |

**Belegung eines Tages** ist die Zahl der Plätze mit diesem `tag` und `status = belegt`. Anzeige, Buchung, Tagesliste und Export zählen dieselben Zeilen. Eine Buchung ohne belegten Platz gilt als storniert.

## S5 Dokumente

```mermaid
erDiagram
    ORDNER |o--o{ ORDNER : "enthält Unterordner"
    ORDNER ||--o{ DOKUMENTE : "enthält"
    DOKUMENTE ||--|{ VERSIONEN : hat
    ORDNER ||--o{ FREIGABEN : "gilt für"
    DOKUMENTE ||--o{ FREIGABEN : "gilt für"
```

| Tabelle | Felder | Regel |
|---|---|---|
| `ordner` | `name`, `eltern` (→ ordner, optional), `pfad` (Text) | Eindeutig je `eltern, name`. `pfad` ist der volle Pfad für Suche und Anzeige. Ordner ohne `eltern` sind die Bereiche (G3, G7). |
| `dokumente` | `ordner` (→ ordner), `titel`, `schlagworte`, `aktuelle_version` (Zahl), `erstellt_von`, `geloescht_am` (Zeitpunkt, leer) | Gelöschte Dokumente liegen bis zur Frist im Papierkorb. |
| `versionen` | `dokument` (→ dokumente), `nummer` (Zahl), `datei` (Datei, geschützt), `dateiname`, `groesse`, `pruefsumme`, `hochgeladen_von`, `kommentar` | Eindeutig je `dokument, nummer`. Eine Version wird nie überschrieben (G9). |
| `freigaben` | `ordner` oder `dokument` (genau eines), `art` (Auswahl: gruppe, person), `empfaenger` (Gruppenname oder `sub`), `recht` (Auswahl: lesen, schreiben), `erteilt_von` | G4, G12. |

**Wirksames Recht** auf ein Dokument ist das stärkste Recht aus den Freigaben des Dokuments, seines Ordners und aller übergeordneten Ordner. Es gibt keine Verbote. Die Rolle `dokumente-verwaltung` darf Ordner und Freigaben überall ändern und hat damit Zugriff auf alles. Liste, Suche, Versionsverlauf und Abruf prüfen dasselbe Recht.

## S4 Abfragen (Ausbau)

Nur als Skizze, damit der spätere Dienst keine Annahmen der anderen bricht.

| Tabelle | Felder | Regel |
|---|---|---|
| `abfragen` | `titel`, `status`, `frist`, `fassung`, `felder` (JSON: Liste aus Art, Beschriftung, Pflicht, Auswahlwerten) | Eine Änderung der Felder nach der ersten Antwort erhöht die Fassung. |
| `antworten` | `abfrage`, `fassung`, `werte` (JSON), `vorgang` | Keine Verknüpfung zu Mitgliedern oder Betreuungsanmeldungen. |

## Datenarten und Löschauslöser

Die Dauer legt der Vorstand in `fristen` fest. Der Auslöser steht hier fest.

| Dienst | Datenart | Frist läuft ab |
|---|---|---|
| S2 | Abgelehnte und zurückgezogene Anträge | Entscheidung |
| S2 | Aufgenommene Anträge (Rohdaten) | Aufnahme |
| S2 | Kündigungen | wirksames Ende oder Zurückweisung |
| S2 | Beendete Mandate | Ende des Mandats |
| S2 | Ehemalige | Austritt |
| S3 | Mittagsanmeldungen eines Schuljahrs | Ende des Schuljahrs |
| S3 | Ferienbuchungen eines Zeitraums | letzter Tag des Zeitraums |
| S5 | Papierkorb | Löschung des Dokuments |
| alle | Postausgang, Sendungen, Änderungsprotokoll, Löschläufe | Erstellung des Eintrags |
