# Workflows

Teil des [Implementierungsplans](README.md). Zustände heißen wie die Werte im [Datenmodell](datenmodell.md). Jeder Übergang ist eine Go-Funktion mit einer Transaktion und einem Eintrag im Änderungsprotokoll, wenn ihn eine angemeldete Person auslöst.

## Anmeldung der Mitarbeitenden

```mermaid
sequenceDiagram
    participant B as Browser
    participant D as Dienst
    participant I as Pocket ID
    B->>D: Seite unter /intern/ ohne gültiges Cookie
    D-->>B: Weiterleitung zu /anmelden
    B->>D: GET /anmelden
    D-->>B: Weiterleitung zu Pocket ID mit state, nonce und PKCE
    B->>I: Anmeldung mit Passkey
    I-->>B: Weiterleitung zu /anmelden/rueckruf mit Code
    B->>D: GET /anmelden/rueckruf
    D->>I: Code gegen Token tauschen
    I-->>D: ID-Token mit sub, name, email und groups
    D->>D: Token prüfen, Gruppen als Rollen übernehmen, Sitzung speichern
    D-->>B: Cookie setzen, Weiterleitung zur Zielseite
```

- Lässt Pocket ID die Person nicht zu diesem Dienst, endet der Ablauf dort. Hat sie keine der Gruppen des Dienstes, zeigt der Dienst einen Hinweis und legt keine Sitzung an.
- Bei jedem internen Aufruf prüft der Dienst Cookie, Ablauf und die für die Route verlangte Rolle.
- Fällt Pocket ID aus, sind neue Anmeldungen nicht möglich. Bestehende Sitzungen laufen bis zu ihrem Ablauf weiter. Die öffentlichen Formulare sind nicht betroffen.

## Mitgliedsantrag

```mermaid
stateDiagram-v2
    [*] --> eingegangen: Formular abgesendet
    eingegangen --> in_pruefung: Vorstand vermerkt eine Rückfrage
    eingegangen --> aufgenommen: Aufnehmen mit Eintrittsdatum
    in_pruefung --> aufgenommen: Aufnehmen mit Eintrittsdatum
    eingegangen --> abgelehnt: Ablehnen
    in_pruefung --> abgelehnt: Ablehnen
    eingegangen --> zurueckgezogen: Rückzug auf Wunsch
    in_pruefung --> zurueckgezogen: Rückzug auf Wunsch
    aufgenommen --> [*]
    abgelehnt --> [*]
    zurueckgezogen --> [*]
```

**Eingang** (`POST /api/v1/antraege`):

1. Felder und Prüfziffer der IBAN prüfen, IBAN verschlüsseln.
2. In einer Transaktion: Antrag speichern, Postauftrag „Eingang bestätigt“ an die antragstellende Person, Postauftrag „Neuer Antrag“ an das Vorstandspostfach.
3. Antwort `202`. Beide Mails nennen keine Angaben aus dem Formular.

**Prüfung:** Die Einzelansicht zeigt dem Vorstand mögliche Dubletten (gleiche E-Mail oder gleicher Nachname mit gleicher Postleitzahl unter Mitgliedern und offenen Anträgen). Das öffentliche Formular zeigt sie nie.

**Aufnahme** (eine Transaktion):

1. Zähler `mitgliedsnummer` erhöhen.
2. Mitglied mit Status „aktiv“ und Eintrittsdatum anlegen.
3. Angehörige aus dem Antrag anlegen.
4. Mandat mit Mandatsreferenz und Nachweis anlegen, Bankdaten im Antrag leeren.
5. Antrag auf „aufgenommen“ setzen, Mitglied verknüpfen, Löschfrist der Rohdaten setzen.
6. Postauftrag „Willkommen“ mit Mitgliedsnummer und Mandatsreferenz.

Schlägt ein Schritt fehl, bleibt der Antrag unverändert, und es ist keine Nummer vergeben.

**Ablehnung und Rückzug:** Bankdaten sofort leeren, Löschfrist setzen. Ob die Person benachrichtigt wird, entscheidet der Vorstand im Einzelfall.

## Kündigung und Austritt

```mermaid
stateDiagram-v2
    [*] --> eingegangen: Formular oder Erfassung durch den Vorstand
    eingegangen --> zugeordnet: Mitglied zugeordnet
    zugeordnet --> bestaetigt: Wirksames Ende festgelegt
    eingegangen --> zurueckgewiesen: nicht zuordenbar oder nicht berechtigt
    zugeordnet --> zurueckgewiesen: nicht berechtigt
    bestaetigt --> zurueckgezogen: Rücknahme vor dem Austrittstag
```

```mermaid
stateDiagram-v2
    [*] --> aktiv: Aufnahme
    aktiv --> gekuendigt: Kündigung bestätigt
    gekuendigt --> aktiv: Kündigung zurückgenommen
    gekuendigt --> ehemalig: Austrittslauf nach dem letzten Tag
    ehemalig --> [*]: Löschfrist abgelaufen
```

1. **Eingang:** Kündigung speichern, Eingangsbestätigung an die genannte Adresse (B20), Hinweis an das Vorstandspostfach (B14). Die Bestätigung nennt kein Enddatum.
2. **Zuordnen:** Der Vorstand wählt das Mitglied. Vorschläge kommen aus Name und angegebener Mitgliedsnummer. Bei Zweifeln fragt er über den in der Akte gespeicherten Kontakt nach, nicht über die Adresse aus dem Formular.
3. **Bestätigen:** Der Vorstand setzt das wirksame Ende. Das Formular schlägt ein Datum nach der hinterlegten Kündigungsregel vor. In einer Transaktion: Kündigung „bestaetigt“, Mitglied „gekuendigt“ mit `austritt_am`, Postauftrag „Kündigung bestätigt zum …“.
4. **Bis zum Ende** bleibt das Mitglied in der aktiven Liste und im Verteiler. `austritt_am` ist der letzte Tag der Mitgliedschaft.
5. **Austrittslauf** (täglich und bei jedem Start): Für jedes Mitglied mit `austritt_am` vor dem heutigen Tag in einer Transaktion Ehemaligenakte anlegen, Mandat beenden und vom Mitglied lösen, Angehörige und Mitglied löschen. Existiert die Ehemaligenakte schon, wird sie nicht doppelt angelegt.

**Verteiler:** Empfänger der Mitgliederpost sind alle Einträge in `mitglieder`, deren `austritt_am` leer ist oder nicht vor heute liegt, dazu Angehörige mit `im_verteiler`. Die Regel wird beim Senden ausgewertet. Fällt der Austrittslauf aus, erhält ein ausgeschiedenes Mitglied trotzdem keine Post (B19, C11).

## Mittagsbetreuung

```mermaid
stateDiagram-v2
    [*] --> eingegangen: Formular oder Erfassung durch das Team
    eingegangen --> uebernommen: Leitung übernimmt
    eingegangen --> abgelehnt: Leitung lehnt ab
    uebernommen --> beendet: Letzter Betreuungstag erreicht
    beendet --> [*]
    abgelehnt --> [*]
```

**Eingang:** Anmeldung und erster Wochenplan (`gueltig_ab` = Beginn der Anmeldung) in einer Transaktion, dazu der Postauftrag „Eingang bestätigt“. Die Route lehnt Zeiten ab, die das Schuljahr für den Wochentag nicht anbietet, und Essen an Tagen ohne Essensangebot.

**Änderung im laufenden Jahr:** Das Team legt einen neuen Wochenplan mit „gültig ab“ an. Bestehende Pläne werden nicht verändert. Ein Plan mit einem Datum in der Vergangenheit ist nur der Leitung erlaubt.

**Tagesliste für ein Datum:**

1. Wochentag bestimmen. Samstag und Sonntag ergeben eine leere Liste.
2. Alle Anmeldungen im Zustand „uebernommen“ nehmen, deren `beginn` nicht nach dem Datum liegt und deren `beendet_zum` leer ist oder nicht davor.
3. Je Anmeldung den Plan mit dem spätesten `gueltig_ab` wählen, das nicht nach dem Datum liegt.
4. Ist das Ende für den Wochentag leer, nimmt das Kind an diesem Tag nicht teil.
5. Ausgabe: Kind, Klasse, Betreuungsende, Essen. Sortiert nach Ende, dann Name.

**Essensbestellung** ist dieselbe Liste, gezählt nach „vegetarisch“ und „nicht_vegetarisch“. „kein“ zählt nicht. Die Bestellung enthält Mengen, keine Namen. Tagesliste, Essensliste, Export und Ausdruck verwenden dieselbe Funktion.

## Ferienbuchung

```mermaid
sequenceDiagram
    participant E as Eltern
    participant R as Route
    participant F as ferien.Buchen
    participant DB as Datenbank
    E->>R: GET /api/v1/ferien/{zeitraum}/tage
    R-->>E: freie Plätze je Tag
    E->>R: POST /api/v1/ferien/{zeitraum}/buchungen
    R->>R: Größe, Begrenzung, Sperrfeld und Felder prüfen
    R->>F: Buchen mit Eingabe und Uhr
    F->>DB: Transaktion beginnen
    F->>DB: Vorgangsschlüssel suchen
    F->>DB: Zeitraum, Frist und Zeiten prüfen
    F->>DB: je gewähltem Tag belegte Plätze zählen
    alt alle Tage frei
        F->>DB: Buchung, Plätze und Postauftrag speichern
        F->>DB: Commit
        R-->>E: 201 mit Buchungsnummer
    else mindestens ein Tag voll
        F->>DB: Rollback
        R-->>E: 409 ausgebucht mit frischer Verfügbarkeit
    end
```

Regeln in der Transaktion, in dieser Reihenfolge:

1. **Vorgangsschlüssel bekannt und Inhalt gleich:** gespeichertes Ergebnis zurückgeben, nichts schreiben. **Inhalt anders:** `konflikt`.
2. **Zeitraum** hat Status „offen“, und der Zeitpunkt liegt im Anmeldefenster. Sonst `geschlossen`. Für Erfassungen durch das Team gilt das Fenster nicht.
3. **Jeder gewählte Tag** gehört zum Zeitraum, und das gewählte Ende ist für den Tag erlaubt. Sonst `validierung`.
4. **Belegung:** Für jeden Tag die Plätze mit `status = belegt` zählen. Ist die Zahl nicht kleiner als die Kapazität, kommt der Tag auf die Liste der vollen Tage.
5. **Volle Tage vorhanden:** Fehler `ausgebucht`, die Transaktion wird zurückgerollt. Es gibt keine Teilbuchung.
6. **Sonst** Buchung mit Buchungsnummer, je Tag ein Platz „belegt“ und der Postauftrag „Zusage“ mit Buchungsnummer, Tagen und Kontaktweg für Änderungen.

PocketBase führt je Instanz nur eine schreibende Transaktion gleichzeitig aus. Zwei Anfragen auf den letzten Platz laufen deshalb nacheinander: Die zweite zählt den Platz der ersten mit. Voraussetzung ist ein Prozess je Datenverzeichnis.

**Storno** (Team): Die genannten Plätze der Buchung von „belegt“ auf „storniert“ setzen. Plätze, die schon storniert sind, bleiben unverändert. Postauftrag „Storno bestätigt“.

**Umbuchung** (Team): In einer Transaktion Belegung des Zieltags prüfen, neuen Platz „belegt“ anlegen, alten Platz „storniert“ setzen. Ist der Zieltag voll, bleibt alles wie es war.

**Kapazität ändern** (Leitung): In einer Transaktion Belegung zählen. Läge die neue Kapazität darunter, antwortet der Dienst mit `konflikt` und der aktuellen Belegung.

**Mögliche Doppelbuchung:** Stimmen Vorname, Nachname und Klasse eines Kindes an einem Tag in zwei Buchungen überein, markiert die Buchungsliste beide. Der Dienst lehnt nicht ab, weil er ohne Konto nicht wissen kann, ob es dasselbe Kind ist.

**Warteliste** (Ausbau): Ist sie für den Zeitraum eingeschaltet, können Eltern für volle Tage einen Platz „warteliste“ anlegen. Er zählt nicht zur Belegung. Wird ein Platz frei, sieht das Team die Wartenden in Reihenfolge des Eingangs und löst das Nachrücken aus. Nachrücken ist eine Buchung desselben Tags in einer Transaktion mit Kapazitätsprüfung und eigener Zusage.

## Schuljahre und Ferienzeiträume

```mermaid
stateDiagram-v2
    [*] --> entwurf: Leitung legt an
    entwurf --> offen: Öffnen, Löschfrist ist gesetzt
    offen --> geschlossen: Frist abgelaufen oder von Hand
    geschlossen --> offen: Wieder öffnen
    geschlossen --> archiviert: Zeitraum ist vorbei
    archiviert --> [*]: Löschlauf nach Frist
```

- Angenommen wird nur bei Status „offen“ und innerhalb des Fensters. Die Route prüft das bei jeder Anfrage. Ein alter Link aus einer E-Mail kann deshalb nach Fristende nichts mehr anlegen (A13).
- „geschlossen“ sperrt nur das öffentliche Formular. Das Team kann weiter erfassen, stornieren und Listen ausgeben.
- „archiviert“ ist schreibgeschützt und nur für die Leitung sichtbar (F10).
- Die stabilen Einstiege `/mittag` und `/ferien` zeigen den offenen Zeitraum, bei mehreren eine Auswahl, sonst die nächste bekannte Frist.

## Postausgang und Rundmail

```mermaid
stateDiagram-v2
    [*] --> offen: Auftrag in der Fachtransaktion gespeichert
    offen --> gesendet: Übergabe an den Mailserver
    offen --> fehler: Übergabe gescheitert
    fehler --> offen: Wartezeit abgelaufen
    fehler --> aufgegeben: Höchstzahl der Versuche erreicht
    aufgegeben --> offen: Von Hand erneut auslösen
```

- Ein Lauf sendet jede Minute die fälligen Aufträge, höchstens so viele, wie der Mailanbieter je Minute erlaubt.
- Die Wartezeit wächst mit jedem Versuch. Aufgegebene Aufträge stehen auf der Übersicht der Verwaltung.
- „gesendet“ heißt: vom Mailserver angenommen. Ob die Mail ankommt, weiß der Dienst nicht.
- Ein Ausfall des Mailversands macht keine Anmeldung ungültig. Die Zusage steht auf dem Bildschirm.

**Rundmail:**

1. Entwurf mit Betreff, Text und Zielgruppe anlegen.
2. Testversand an die eigene Adresse.
3. Vor dem Senden zeigt der Dienst die aktuelle Empfängerzahl.
4. „Senden“ ermittelt die Empfänger in einer Transaktion aus dem Bestand, entfernt doppelte Adressen und legt je Adresse einen Postauftrag an.
5. Die Übersicht der Sendung zeigt gesendet, offen und fehlgeschlagen.

Zielgruppen in S2: aktive Mitglieder. In S3: Mittag eines Schuljahrs, Ferien eines Zeitraums, ein einzelner Ferientag. Es gibt keine gespeicherte Adressliste, die veralten könnte.

## Dokumente

```mermaid
sequenceDiagram
    participant A as Person A
    participant B as Person B
    participant S as S5
    A->>S: Version 3 herunterladen
    B->>S: Version 3 herunterladen
    A->>S: Neue Version hochladen, Ausgangsversion 3
    S-->>A: Version 4 gespeichert
    B->>S: Neue Version hochladen, Ausgangsversion 3
    S-->>B: 409 Konflikt, aktuelle Version ist 4
```

- **Hochladen:** Recht „schreiben“ am Ordner prüfen, Typ und Größe prüfen, Prüfsumme bilden, Dokument und Version 1 in einer Transaktion speichern.
- **Abruf:** Wirksames Recht prüfen, dann die Datei als Anhang senden. Ohne Recht `404`.
- **Rückgriff:** Eine alte Version wird als neue Version mit höherer Nummer angelegt. Der Verlauf bleibt vollständig.
- **Löschen:** Das Dokument erhält `geloescht_am` und verschwindet aus Liste und Suche. Bis zur Frist lässt es sich wiederherstellen, danach löscht der Lauf Dokument, Versionen und Dateien.
- **Freigabe:** Wer am Objekt schreiben darf, kann es einer Gruppe oder Person zum Lesen oder Schreiben freigeben. Die Freigabe eines Ordners gilt für alles darunter.
- **Veröffentlichung auf der Homepage:** Die Redaktion lädt die freigegebene Fassung herunter und stellt sie im CMS ein. S5 hat keine öffentlichen Links.

## Zeitgesteuerte Läufe

Registriert über `app.Cron()`. Jeder Lauf darf mehrfach laufen, ohne etwas doppelt zu tun.

| Lauf | Wann | Dienst | Wirkung |
|---|---|---|---|
| Post senden | jede Minute | S2, S3 | Fällige Postaufträge senden |
| Sitzungen aufräumen | stündlich | alle | Abgelaufene Sitzungen löschen |
| Austritt | täglich nachts und bei jedem Start | S2 | Mitglieder nach dem letzten Tag in die Ehemaligenliste überführen |
| Zeiträume schließen | täglich nachts | S3 | Status nach Fristende auf „geschlossen“ setzen. Die Annahme prüft die Frist ohnehin selbst. |
| Anmeldungen beenden | täglich nachts | S3 | Mittagsanmeldungen nach dem letzten Betreuungstag auf „beendet“ setzen |
| Löschen | täglich nachts | alle | Je Datenart alles löschen, dessen Frist abgelaufen ist, und Anzahl in `loeschlaeufe` schreiben |
| Sicherung | täglich nachts | alle, auch Pocket ID | Sicherung erstellen und verschlüsselt auslagern |
| Erinnerung (Ausbau) | täglich | S3 | Hinweis vor Fristende an eine Zielgruppe (C9) |

Vor dem ersten Löschlauf einer Datenart zeigt die Betriebsseite, wie viele Einträge fällig wären. Der Vorstand gibt die Datenart einmal frei.

## Personalwechsel

**Neue Person:**

1. Verwalter legt das Konto in Pocket ID an und ordnet die Gruppen zu.
2. Die Person erhält einen Einmalcode und richtet ihren Passkey ein.
3. Bei der ersten Anmeldung an einem Dienst entsteht dort der Eintrag in `personen`.
4. In S5 reicht die Gruppe für alle Ordner, die für die Gruppe freigegeben sind.

**Ausscheidende Person:**

1. Verwalter entfernt die Gruppen oder sperrt das Konto in Pocket ID. Neue Anmeldungen sind damit sofort nicht mehr möglich.
2. In jedem Dienst, in dem die Person eine Rolle hatte: „Sitzungen beenden“. Ohne diesen Schritt enden ihre Sitzungen spätestens nach der maximalen Sitzungsdauer.
3. In S5 Einzelfreigaben der Person entfernen. Die Verwaltungsseite listet sie.
4. Bei einem Wechsel im Vorstand zusätzlich: Verwalterrechte in Pocket ID, Zugang zu den Servern, Verwahrung des Feldschlüssels und der Sicherungspasswörter prüfen.

## Schutz der öffentlichen Formulare

Die Schwellen sind Vorschläge und werden mit dem Pilotbetrieb angepasst.

| Maßnahme | Regel |
|---|---|
| Begrenzung je Absender | Höchstens 10 abgesendete Formulare je Stunde und IP-Adresse. Darüber `zu_viele_anfragen`. |
| Begrenzung je Empfänger | Höchstens 5 Bestätigungen je Tag an dieselbe E-Mail-Adresse. Die Anmeldung wird trotzdem gespeichert. |
| Sperrfeld | Ein für Menschen unsichtbares Feld. Ist es ausgefüllt, lehnt der Dienst die Anfrage sichtbar ab. Eine vorgetäuschte Zusage wäre für Eltern mit automatisch ausgefüllten Feldern schlimmer als ein Hinweis an ein Skript. |
| Herkunft | Schreibende Anfragen nur als JSON und nur mit der `Origin` des eigenen Dienstes. |
| Auffälligkeit | Mehr als 10 Ferienbuchungen in 10 Minuten lösen eine Mail an die Leitung aus. |
| Sammelstorno | Die Leitung kann mehrere Buchungen in der Liste markieren und in einem Schritt stornieren. |
| Bestätigung per Link (Ausbau) | Je Zeitraum einschaltbar. Der Platz ist dann bis zur Bestätigung nur für begrenzte Zeit gehalten. |
