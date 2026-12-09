# Seiten und Schnittstellen

Teil des [Implementierungsplans](README.md). Jeder Dienst liefert zwei Oberflächen aus: öffentliche Formulare ohne Anmeldung und eine Verwaltung unter `/intern/`. Alle Schnittstellen liegen unter `/api/v1/` desselben Dienstes. Pfade in geschweiften Klammern sind Platzhalter.

## Anmeldung (in jedem Dienst gleich)

| Route | Wirkung |
|---|---|
| `GET /anmelden` | Leitet zu Pocket ID weiter. Merkt sich die Zielseite. |
| `GET /anmelden/rueckruf` | Prüft die Antwort, liest die Gruppen, legt die Sitzung an, setzt das Cookie. Ohne passende Gruppe: Hinweisseite, keine Sitzung. |
| `POST /abmelden` | Löscht die Sitzung und antwortet mit `{"ziel": …}`, der Abmeldeseite von Pocket ID. Die Seite geht selbst dorthin. |
| `GET /api/v1/intern/ich` | Name, Rollen und CSRF-Wert der eigenen Sitzung. `401` ohne Sitzung. |

Jede schreibende interne Route verlangt den CSRF-Wert als Kopfzeile und eine `Origin` des eigenen Dienstes.

## Rollen

Die Rolle ist der Name der Gruppe in Pocket ID.

| Dienst | Rolle | Darf |
|---|---|---|
| S2 | `mitglied-vorstand` | Anträge und Kündigungen bearbeiten, Mitglieder und Ehemalige ansehen, ändern und ohne Bankdaten exportieren, Rundmail senden, Texte pflegen, Betriebsseite |
| S2 | `mitglied-mandat` (zusätzlich) | Bankverbindung ansehen und ändern, Export mit Bankdaten |
| S3 | `betreuung-team` | Tages- und Essenslisten ansehen, drucken und exportieren; Anmeldungen laufender Zeiträume ansehen und korrigieren; Ferienplätze stornieren, umbuchen und für Eltern erfassen |
| S3 | `betreuung-leitung` | Alles aus `betreuung-team`, dazu Zeiträume, Kapazitäten, Fristen und Texte pflegen, Mittagsanmeldungen übernehmen oder ablehnen, Gesamtexport, Rundmail, archivierte Zeiträume, Betriebsseite |
| S5 | `gruppe-…` | Was die Freigaben der Gruppe erlauben |
| S5 | `dokumente-verwaltung` | Bereiche, Ordner und Freigaben überall ändern, Ordnerexport, Betriebsseite |

## S2 Mitgliedschaft

### Seitenbaum

```text
/                               Übersicht: Mitglied werden, Kündigen
/beitritt                       Antrag: Angaben → Familie → Mandat → Prüfen → Eingang bestätigt
/kuendigung                     Kündigung: Angaben → Prüfen → Eingang bestätigt
/datenschutz                    Datenschutzhinweise in der gültigen Fassung

/intern/                        Übersicht: offene Anträge, offene Kündigungen, anstehende Austritte, Zustellfehler
/intern/antraege                Liste mit Filter nach Status
/intern/antraege/{id}           Prüfen: Angaben, Hinweis auf mögliche Dublette, Aufnehmen oder Ablehnen
/intern/mitglieder              Aktive Liste: Suche, Filter, Sortierung, Export
/intern/mitglieder/neu          Erfassung eines Papierantrags
/intern/mitglieder/{id}         Akte: Stammdaten, Angehörige, Bankverbindung, Kündigung, Verlauf
/intern/kuendigungen            Liste mit Filter nach Status
/intern/kuendigungen/{id}       Zuordnen, Ende festlegen, bestätigen oder zurückweisen
/intern/ehemalige               Liste: Suche, Sortierung, Export
/intern/post                    Rundmails
/intern/post/neu                Verfassen → Testversand an mich → Empfängerzahl → Senden
/intern/post/{id}               Zustellstand und Fehler
/intern/texte                   Formular- und Rechtstexte mit Fassungen
/intern/betrieb                 Fristen, Löschläufe, Sitzungen, Postausgang, Änderungsprotokoll
```

### Routen

| Route | Rolle | Wirkung |
|---|---|---|
| `GET /api/v1/formulare/beitritt` | öffentlich | Texte und Fassungen für das Formular |
| `POST /api/v1/antraege` | öffentlich | `202`, Antrag im Zustand „eingegangen“. Keine Auskunft über bestehende Mitgliedschaft. |
| `GET /api/v1/formulare/kuendigung` | öffentlich | Texte und Hinweis zur Frist |
| `POST /api/v1/kuendigungen` | öffentlich | `202`, Kündigung im Zustand „eingegangen“ |
| `GET /api/v1/intern/uebersicht` | vorstand | Zahlen für die Startseite |
| `GET /api/v1/intern/antraege`, `…/{id}` | vorstand | Liste und Einzelansicht mit Hinweis auf mögliche Dubletten |
| `POST /api/v1/intern/antraege/{id}/pruefen` | vorstand | Setzt „in_pruefung“, etwa bei einer Rückfrage. Notiz im Körper. |
| `POST /api/v1/intern/antraege/{id}/aufnehmen` | vorstand | Eintrittsdatum im Körper. Legt Mitglied, Angehörige und Mandat an. |
| `POST /api/v1/intern/antraege/{id}/ablehnen` | vorstand | Leert die Bankdaten, setzt die Löschfrist |
| `GET /api/v1/intern/mitglieder` | vorstand | Suche, Filter, Sortierung, Blättern |
| `POST /api/v1/intern/mitglieder` | vorstand | Erfassung ohne Formular |
| `GET`, `PATCH /api/v1/intern/mitglieder/{id}` | vorstand | Akte ohne Bankdaten lesen, Stammdaten ändern |
| `PUT /api/v1/intern/mitglieder/{id}/angehoerige` | vorstand | Angehörige ersetzen |
| `GET /api/v1/intern/mitglieder/{id}/mandat` | mandat | Volle IBAN. Schreibt ins Protokoll. |
| `PUT /api/v1/intern/mitglieder/{id}/mandat` | mandat | Neues Mandat, das bisherige wird „ersetzt“ |
| `POST /api/v1/intern/mitglieder/{id}/kuendigung-zuruecknehmen` | vorstand | Zurück auf „aktiv“ vor dem Austrittstag |
| `GET`, `POST /api/v1/intern/kuendigungen` | vorstand | Liste; Erfassung einer Kündigung auf Papier |
| `POST /api/v1/intern/kuendigungen/{id}/zuordnen` | vorstand | Mitglied im Körper |
| `POST /api/v1/intern/kuendigungen/{id}/bestaetigen` | vorstand | Wirksames Ende im Körper |
| `POST /api/v1/intern/kuendigungen/{id}/zurueckweisen` | vorstand | |
| `GET /api/v1/intern/ehemalige` | vorstand | Suche, Sortierung |
| `GET /api/v1/intern/export/mitglieder.xlsx` | vorstand, mit `?bank=1` mandat | Gefilterte aktive Liste |
| `GET /api/v1/intern/export/ehemalige.xlsx` | vorstand | |
| `GET`, `POST /api/v1/intern/sendungen` | vorstand | Liste; Entwurf anlegen |
| `POST /api/v1/intern/sendungen/{id}/test` | vorstand | Eine Mail an die eigene Adresse |
| `POST /api/v1/intern/sendungen/{id}/senden` | vorstand | Ermittelt die Empfänger und legt die Aufträge an |
| `GET`, `POST /api/v1/intern/texte` | vorstand | Fassungen lesen, neue Fassung veröffentlichen |
| `GET /api/v1/intern/betrieb` | vorstand | Kennzahlen, Fristen, Läufe |
| `POST /api/v1/intern/betrieb/sitzungen-beenden` | vorstand | Alle Sitzungen einer Person löschen |

## S3 Betreuung

### Seitenbaum

```text
/                                         Offene Anmeldungen: Mittag, Ferien
/mittag                                   Offenes Schuljahr, Auswahl oder Hinweis auf die Frist
/mittag/{schuljahr}                       Kind → Kontakte → Wochenplan → Prüfen → Eingang bestätigt
/ferien                                   Offene Zeiträume oder Hinweis auf die Frist
/ferien/{zeitraum}                        Tage wählen → Kind → Kontakte → Prüfen → Zusage oder Konflikt
/datenschutz                              Datenschutzhinweise in der gültigen Fassung

/intern/                                  Heute: Tagesliste, Essensmengen, neue Anmeldungen, nächste Ferientage
/intern/mittag                            Schuljahre
/intern/mittag/{schuljahr}                Einstellungen: Fenster, Zeiten je Wochentag, Essenstage, Texte
/intern/mittag/{schuljahr}/anmeldungen    Tabelle: Filter nach Kind, Wochentag, Ende, Status; Export
/intern/mittag/{schuljahr}/anmeldungen/{id}   Übernehmen, ablehnen, Plan ändern ab Datum, beenden
/intern/mittag/{schuljahr}/tag/{datum}    Teilnehmerliste nach Betreuungsende, Druck, Export
/intern/mittag/{schuljahr}/essen/{datum}  Bestellmengen je Variante, Tag oder Woche, Druck
/intern/ferien                            Zeiträume
/intern/ferien/{zeitraum}                 Einstellungen: Tage, Kapazität, Zeiten, Fenster, Texte
/intern/ferien/{zeitraum}/belegung        Je Tag: gebucht, frei, Warteliste
/intern/ferien/{zeitraum}/buchungen       Tabelle: Filter nach Kind, Tag, Ende; Export
/intern/ferien/{zeitraum}/buchungen/neu   Erfassung für Eltern am Telefon
/intern/ferien/{zeitraum}/buchungen/{id}  Tage stornieren oder umbuchen, Angaben korrigieren
/intern/ferien/{zeitraum}/tag/{datum}     Teilnehmerliste, Druck, Export
/intern/post, /intern/texte, /intern/betrieb    wie in S2
```

`{schuljahr}` und `{zeitraum}` sind die Kennungen aus dem Datenmodell, etwa `2027-28` oder `ostern-2027`. Die Startseite `/intern/` führt zur Tagesliste des laufenden Schuljahrs.

### Öffentliche Routen

| Route | Wirkung |
|---|---|
| `GET /api/v1/mittag` | Offene Schuljahre mit Frist |
| `GET /api/v1/mittag/{schuljahr}` | Zeiten je Wochentag, Essenstage, Texte |
| `POST /api/v1/mittag/{schuljahr}/anmeldungen` | `201` mit Anmeldung im Zustand „eingegangen“ und erstem Wochenplan. `409` bei geschlossenem Schuljahr. |
| `GET /api/v1/ferien` | Offene Zeiträume mit Frist |
| `GET /api/v1/ferien/{zeitraum}/tage` | Je Tag Datum, Kapazität, freie Plätze, wählbare Zeiten. `Cache-Control: no-store`. Keine Namen. |
| `POST /api/v1/ferien/{zeitraum}/buchungen` | `201` mit Buchungsnummer nach dem Commit. `409` mit den vollen Tagen und frischer Verfügbarkeit. |

### Interne Routen

Alle unter `/api/v1/intern`. „team“ steht für `betreuung-team` und `betreuung-leitung`, „leitung“ nur für `betreuung-leitung`.

| Route | Rolle | Wirkung |
|---|---|---|
| `GET /heute` | team | Zahlen und Listen für die Startseite |
| `GET`, `POST /mittag/schuljahre`; `PATCH …/{id}` | leitung | Anlegen und Einstellungen |
| `POST /mittag/schuljahre/{id}/status` | leitung | Öffnen, schließen, archivieren. Öffnen verlangt eine gesetzte Löschfrist. |
| `GET /mittag/schuljahre/{id}/anmeldungen` | team | Filter nach Kind, Wochentag, Ende, Status (E8, E9, F3) |
| `POST /mittag/schuljahre/{id}/anmeldungen` | team | Erfassung für Eltern |
| `GET`, `PATCH /mittag/anmeldungen/{id}` | team | Angaben korrigieren (E12) |
| `POST /mittag/anmeldungen/{id}/uebernehmen`, `…/ablehnen` | leitung | |
| `POST /mittag/anmeldungen/{id}/plaene` | team | Neuer Wochenplan mit „gültig ab“ |
| `POST /mittag/anmeldungen/{id}/beenden` | team | Letzter Betreuungstag im Körper |
| `GET /mittag/tagesliste?datum=` | team | Teilnehmer mit Ende und Essen (F4) |
| `GET /mittag/essen?datum=` oder `?woche=` | team | Mengen je Variante (E10, F5) |
| `GET /mittag/export/{liste}.xlsx` | team, Gesamtliste leitung | Anmeldungen, Tagesliste, Essensliste (E11) |
| `GET`, `POST /ferien/zeitraeume`; `PATCH …/{id}`; `POST …/{id}/status` | leitung | Wie beim Schuljahr |
| `PUT /ferien/zeitraeume/{id}/tage` | leitung | Tage und Kapazitäten setzen (D11) |
| `PATCH /ferien/tage/{id}` | leitung | Kapazität ändern. `409`, wenn sie unter die Belegung fiele (D17). |
| `GET /ferien/zeitraeume/{id}/belegung` | team | Gebucht und frei je Tag (F11) |
| `GET /ferien/zeitraeume/{id}/buchungen` | team | Filter nach Kind, Tag, Ende (D6, F3) |
| `POST /ferien/zeitraeume/{id}/buchungen` | team | Ruft dieselbe Buchungsfunktion wie das Formular auf |
| `GET`, `PATCH /ferien/buchungen/{id}` | team | Angaben korrigieren (D9) |
| `POST /ferien/buchungen/{id}/storno` | team | Tage im Körper. Wiederholung ändert nichts (D16). |
| `POST /ferien/buchungen/{id}/umbuchen` | team | Von-Tag und Nach-Tag. Ganz oder gar nicht. |
| `GET /ferien/tagesliste?tag=` | team | Teilnehmerliste (D7) |
| `GET /ferien/export/{liste}.xlsx` | team, Gesamtliste leitung | D8 |
| `…/sendungen`, `…/texte`, `…/betrieb` | leitung | Wie in S2. Zielgruppen: Mittag eines Schuljahrs, Ferien eines Zeitraums, einzelner Ferientag. |

### Beispiel: Ferienbuchung

Anfrage:

```json
{
  "vorgang": "6f1c1c0e-2f0b-4e0a-9d3e-0b6f5a1c7d42",
  "kind": { "vorname": "Mia", "nachname": "Beispiel", "klasse": "2b" },
  "kontakte": [
    { "name": "Erika Beispiel", "telefon": "0151 0000000", "email": "erika@example.org" }
  ],
  "tage": [
    { "tag": "TAG_ID_MONTAG", "ende": "14:00" },
    { "tag": "TAG_ID_DIENSTAG", "ende": "14:00" }
  ],
  "bemerkung": "",
  "datenschutz_fassung": 3
}
```

Antwort bei Erfolg (`201`): `{"buchungsnummer": "K7M2QX4D", "tage": ["2027-03-30", "2027-03-31"]}`

Antwort bei vollem Tag (`409`): `{"fehler": "ausgebucht", "tage": ["2027-03-30"], "verfuegbarkeit": [ … ]}`. Es wurde nichts gebucht, auch nicht der Dienstag.

## S5 Dokumente

### Seitenbaum

```text
/                               Weiterleitung zur Anmeldung, kein öffentlicher Inhalt

/intern/                        Meine Bereiche, zuletzt geändert
/intern/ordner/{id}             Inhalt, Hochladen, Unterordner anlegen, Freigaben
/intern/dokumente/{id}          Angaben, Versionen, neue Version, Herunterladen, Freigaben
/intern/suche                   Suche nach Titel, Dateiname, Schlagwort und Pfad
/intern/papierkorb              Gelöschte Dokumente wiederherstellen
/intern/verwaltung              Bereiche, Gruppen, Speicherbelegung, Ordnerexport, Betrieb
```

### Routen

Alle unter `/api/v1/intern`. Das verlangte Recht ist das wirksame Recht auf das Objekt (siehe [Datenmodell](datenmodell.md#s5-dokumente)).

| Route | Recht | Wirkung |
|---|---|---|
| `GET /bereiche` | angemeldet | Ordner der obersten Ebene, auf die ein Leserecht besteht |
| `GET /ordner/{id}` | lesen | Unterordner und Dokumente. Ohne Recht `404`, damit auch die Existenz verborgen bleibt. |
| `POST /ordner`, `PATCH`, `DELETE /ordner/{id}` | schreiben am Elternordner; Bereiche nur verwaltung | |
| `POST /ordner/{id}/dokumente` | schreiben | Datei und Titel. Legt Dokument und Version 1 an. |
| `GET`, `PATCH /dokumente/{id}` | lesen, schreiben | Titel, Schlagworte, Verschieben |
| `DELETE /dokumente/{id}`; `POST …/wiederherstellen` | schreiben | Papierkorb |
| `POST /dokumente/{id}/versionen` | schreiben | Datei und Nummer der Ausgangsversion. `409`, wenn inzwischen eine neuere Version existiert. |
| `GET /dokumente/{id}/versionen/{nummer}/inhalt` | lesen | Datei als Anhang, nie zur Anzeige im Browser |
| `POST /dokumente/{id}/versionen/{nummer}/aktuell` | schreiben | Legt eine neue Version mit dem alten Inhalt an (G9) |
| `GET /suche?q=` | angemeldet | Nur Treffer mit Leserecht (G10) |
| `GET`, `POST`, `DELETE /freigaben` | schreiben am Objekt | Für Gruppe oder Person (G12) |
| `GET /personen?q=` | schreiben an einem Objekt | Bekannte Personen für eine Einzelfreigabe |
| `GET /ordner/{id}/export.zip` | verwaltung | Ordnerbaum mit aktuellen Versionen |

Hochladen ist auf eine Höchstgröße und eine Liste von Dateitypen begrenzt. Dateien werden mit `Content-Disposition: attachment` und `X-Content-Type-Options: nosniff` ausgeliefert. Eine hochgeladene HTML- oder SVG-Datei kann so kein Skript unter der Adresse des Dienstes ausführen. Freigaben an Einzelne sind nur für Personen möglich, die sich schon einmal an S5 angemeldet haben.

## Fehlerformat

Alle Dienste antworten bei Fehlern mit demselben Aufbau:

```json
{ "fehler": "validierung", "meldung": "Bitte prüfen Sie die markierten Felder.", "felder": { "kind.vorname": "pflicht" } }
```

| `fehler` | Status | Bedeutung | Verhalten der Oberfläche |
|---|---|---|---|
| `validierung` | 422 | Eingabe unvollständig oder ungültig | Meldung am Feld, Eingaben bleiben erhalten |
| `geschlossen` | 409 | Zeitraum nicht offen oder Frist abgelaufen | Hinweis mit Frist, kein erneutes Absenden |
| `ausgebucht` | 409 | Mindestens ein Tag ist voll | Zurück zur Tageswahl mit frischer Verfügbarkeit |
| `konflikt` | 409 | Stand hat sich geändert oder Vorgangsschlüssel mit anderem Inhalt | Neu laden und Änderung wiederholen |
| `nicht_angemeldet` | 401 | Keine gültige Sitzung | Zur Anmeldung |
| `verboten` | 403 | Rolle fehlt | Hinweis ohne Daten |
| `zu_viele_anfragen` | 429 | Begrenzung erreicht | Hinweis mit Wartezeit |
| `stoerung` | 503 | Vorübergehender Fehler | Derselbe Vorgang darf mit demselben Schlüssel wiederholt werden |

## Bausteine der Oberfläche

| Paket | Komponenten | Zweck |
|---|---|---|
| `web/ui` | `fv-seite`, `fv-feld`, `fv-auswahl`, `fv-schritte`, `fv-meldung`, `fv-tabelle`, `fv-dialog`, dazu `api.ts` und `router.ts` | Layout, beschriftete Eingabe mit Fehlertext, Schrittfolge, sortier- und filterbare Tabelle, Aufruf der Schnittstelle mit CSRF-Wert und Fehlerformat |
| `web/mitglied` | `mv-beitritt`, `mv-familie`, `mv-mandat`, `mv-kuendigung`; intern `mv-antrag`, `mv-akte`, `mv-bank`, `mv-kuendigung-pruefen` | `mv-bank` lädt die IBAN erst auf Anforderung |
| `web/betreuung` | `bt-kontakte`, `bt-wochenplan`, `bt-tageswahl`, `bt-ergebnis`; intern `bt-tagesliste`, `bt-essensliste`, `bt-belegung`, `bt-zeitraum`, `bt-buchung` | `bt-tageswahl` zeigt freie Plätze und sperrt volle Tage. `bt-ergebnis` unterscheidet Zusage, Konflikt und Störung. |
| `web/dokumente` | `dk-ordner`, `dk-dokument`, `dk-hochladen`, `dk-freigaben`, `dk-suche` | `dk-hochladen` sendet die Ausgangsversion mit |

Jedes Formular hat drei unterscheidbare Zustände: Eingabe, Prüfung der Zusammenfassung, verbindliches Ergebnis. Der Vorgangsschlüssel entsteht beim Öffnen des Formulars und bleibt bis zum Ergebnis derselbe.
