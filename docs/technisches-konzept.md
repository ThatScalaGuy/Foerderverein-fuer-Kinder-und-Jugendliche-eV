# Technisches Konzept für den Förderverein Margetshöchheim

**Entscheidungsvorschlag für den Vorstand · 09.12.2026**

Grundlage: *Anforderungsliste zur Digitalisierung des Fördervereins*, V3.1 vom 08.12.2026, Abschnitte 1–3 und 5–6; Abschnitt 4 bleibt unberücksichtigt. **Fortgeschriebene Zielvorgabe: Der Verein implementiert die Fachanwendungen selbst, mit Go, PocketBase als eingebettetem Go-SDK und Lit im Frontend. Die Homepage ist ein separates Vorhaben.** Damit ändert sich die bisherige Auslegung von T1/T2: Standardbausteine für Infrastruktur, eigener Code für Vereinsabläufe, keine individuell gebaute Gesamtplattform. Einfache Bedienung, Kosten und Übergabefähigkeit bleiben Abnahmekriterien.

Die [User Stories](user-stories.md) beschreiben den Nutzen und die überprüfbaren Ergebnisse. Der [Liefer- und Abnahmeplan](umsetzungsplanung.md) legt fest, was zuerst entwickelt wird und wann echte Daten verwendet werden dürfen. Das [Review](review.md) vom 09.12.2026 begründet drei Änderungen an diesem Konzept: Versand in den Fachdiensten statt eines zentralen Maildienstes, Rollen aus Pocket-ID-Gruppen und eine Dokumentenablage ohne gleichzeitiges Bearbeiten. Der [Implementierungsplan](implementierung/README.md) beschreibt Datenmodell, Seiten, Schnittstellen und Workflows.

## Entscheidung: getrennte Datenbestände, drei Fachanwendungen

Der Verein sollte **Website, Mitgliederverwaltung, Betreuung und interne Dokumente** als getrennte Verantwortungs- und Zugriffsbereiche betreiben. Kommunikation ist kein eigener Bereich: Mitgliedschaft und Betreuung schreiben jeweils nur ihre eigenen Empfänger an. Der wichtigste Schnitt liegt nicht zwischen zwei Webseiten, sondern zwischen den Datenbeständen: Wer einen Ferienplatz einträgt, braucht keinen Zugriff auf das SEPA-Mandat der Familie. Wer einen Bericht veröffentlicht, braucht auf keinen der beiden Bestände Zugriff.

Neben der Homepage (S1) gibt es **drei unabhängig auslieferbare Fachanwendungen**: Mitgliedschaft (S2), Betreuung (S3) und Dokumente (S5). Die Kennung S4 bleibt für einen späteren kleinen Dienst für allgemeine Abfragen frei. Jede Anwendung läuft als eigener Go-Prozess mit eigener PocketBase-Instanz, SQLite-Datenbank, Datenverzeichnis, Dienstidentität und Sicherung. Kein Prozess darf die Datenverzeichnisse oder Schlüssel der anderen lesen. Drei Prozesse sind nicht zwingend drei Maschinen: Ein gemeinsamer Host spart Betriebskosten, aber sein Ausfall oder die Übernahme seiner Administration betrifft alle dort betriebenen Dienste. Für S2 mit den Mandatsdaten ist ein getrennter Host zu bevorzugen.

**Mittags- und Ferienbetreuung teilen S3**, weil beide vom Betreuungsteam geführt werden und Tageslisten benötigen. Im Dienst bleiben sie getrennte Verfahren mit eigenen Datensätzen, Berechtigungen und Fristen. Die Ferienbuchung benötigt eine Transaktion, das jährliche Mittagsformular ein Wochenmuster. Für beides ist weder ein fünfter Fachdienst noch eine gemeinsame Familienkartei nötig.

## Was von der bestehenden Website bleibt

Die öffentliche [Vereinsseite](https://margetshoechheimfoerderverein.wordpress.com/) enthält Berichte und Fotos; unter [Downloads](https://margetshoechheimfoerderverein.wordpress.com/foerderverein/downloads/) sind Satzung und Beitrittsformular verlinkt. Die [Ferienseite](https://margetshoechheimfoerderverein.wordpress.com/foerderverein/ferienbetreuung/) beschreibt die bisherige Verteilung von Anmeldeunterlagen über SchoolFox bzw. den E-Mail-Verteiler. Die [Seite zum Mittagessen](https://margetshoechheimfoerderverein.wordpress.com/mittagsbetreuung-gs/mittagessen-gs/) erläutert unter anderem Beiträge und den Umgang mit Unverträglichkeiten. Das sind Beobachtungen an öffentlichen Seiten, keine Aussagen über interne Systeme.

Die Bestandsseite kann für den Pilot als Wegweiser bestehen bleiben. Redaktion und Vorstand prüfen anschließend Aktualität, Bildrechte, mobile Bedienung und Pflegeaufwand und entscheiden über Weiterbetrieb oder Umzug. Öffentliche Informationen dürfen übernommen werden, alte Kinderbilder und PDFs nicht ungeprüft. Historische Preise, Zeiten und Platzzahlen sind **keine** Konfigurationsvorgaben. Atteste und Abrechnungen sind kein Bestandteil der neuen Formulare.

**Einziger technischer Vertrag mit der Homepage:** S2 stellt die stabilen Einstiege `/beitritt` und `/kuendigung`, S3 die Einstiege `/mittag` und `/ferien` auf ihren jeweiligen Domains bereit. Bei mehreren offenen Zeiträumen bietet der Fachdienst die Auswahl an; ist keiner offen, zeigt er die Fristinformation. E-Mail und Homepage können dieselben URLs verwenden. S1 bekommt weder API-Schlüssel noch Zugriff auf Verfügbarkeit, Anmeldungen oder Sitzungen. Ein Wechsel des CMS und ein Release der Buchungslogik sind unabhängig möglich. Für die Homepage ist kein Go-, PocketBase- oder Lit-Einsatz vorgeschrieben.

## Systemgrenzen und erlaubte Datenflüsse

| Bereich | Führender Bestand und Nutzer | Was die Grenze passieren darf |
|---|---|---|
| **S1 · Öffentliche Website** | Redaktion pflegt Nachrichten, freigegebene Bilder, Aktionen, Satzung, Termine, Fristen und vier beschriftete Formularlinks ohne Programmierung. | Eltern wechseln per normalem Link zum zuständigen Formular. Keine eingebetteten Formulare, Formularantworten, Fachzugangsdaten oder Datenbankverbindungen im CMS. |
| **S2 · Mitgliederverwaltung** | Vorstand: Anträge, Familienzuordnung, Kontaktdaten, Mitgliedsnummer, Eintritt, Status, Kündigung und Ende. Bankverbindung und Mandatsnachweis nur für eigens befugte Personen. | Öffentlich nur Antrag und Kündigung einreichen. S2 versendet Bestätigungen und Mitgliederpost selbst, jede Nachricht an genau eine Adresse. Kein Datenfluss zu S3. |
| **S3 · Betreuung** | Berechtigtes Team: Anmeldungen je Schuljahr bzw. Ferienzeitraum, Kontakte, Tagesauswahl, Zeiten, Essenswahl und Ferienkapazität. Keine IBAN, Mandate oder Mitgliedsnummern. | Öffentlich nur neue Anmeldung und bei Ferien aggregierte Plätze je Tag. S3 versendet Bestätigungen und Nachrichten an Betreuungsgruppen selbst. An die Küche nur Bestellmengen je Variante und Tag. |
| **S4 · Allgemeine Abfragen (Ausbau)** | Beauftragte erstellen Umfragen und werten die Antworten aus. Der Dienst kennt weder Mitglieder noch Betreuungsanmeldungen und führt keine Empfängerlisten. | Den Link zu einer Umfrage verschicken S2 oder S3 an ihre eigene Zielgruppe. Keine Fachformulare und keine sensiblen Angaben in Umfragen. |
| **S5 · Geschützte Dokumentenablage** | Cloud-Arbeitsräume für Vorstand, Mittagsbetreuung, Ferien und Aktionen, jeweils mit eigener Gruppe. Hier liegen z. B. Protokolle und Dienstpläne, nicht Kopien der Fachdatenbanken. | Bearbeitung und Freigabe nur an benannte Personen/Gruppen. Redaktion überträgt für Veröffentlichungen nur die ausdrücklich freigegebene Fassung nach S1; keine öffentliche Freigabe eines internen Ordners. |

```mermaid
flowchart LR
    P[Eltern ohne Konto] --> W[S1 Website]
    W -. Formularlink im Browser .-> M[S2 Mitgliedschaft]
    W -. Formularlink im Browser .-> B[S3 Betreuung]
    M -->|Bestätigung und Mitgliederpost, je Adresse einzeln| P
    B -->|Bestätigung und Gruppenpost, je Adresse einzeln| P
    B -->|Tag und Mengen je Variante| E[Küche]
    D[S5 interne Dokumente] -. redaktionell freigegebene Kopie .-> W
```

Die gestrichelten Pfeile sind **keine Systemschnittstellen**. Links enthalten weder Namen noch Kennungen. Formulare sind mobil, ohne Konto und unabhängig von S1 pflegbar. Eltern geben bei jeder Betreuungsanmeldung alle nötigen Angaben neu ein: keine Vorbelegung, individuellen Familienlinks oder automatische Prüfung der Mitgliedschaft. Mitgliedschaft und Betreuung nutzen keine gemeinsame Personen-ID. Keine Beitragsermittlung, Gebühren, Lastschrifteinreichung, Zahlungen oder Buchhaltung.

Öffentliche Formulare und interne Verwaltung sind auch **innerhalb** von S2 und S3 getrennt: Die öffentliche Schnittstelle darf einen Vorgang anlegen bzw. aggregierte Verfügbarkeit liefern, aber keine Einzelakte abrufen, exportieren oder ändern. Diese Rechte prüft der Dienst selbst, nicht nur die Benutzeroberfläche. Website, Versand und Datensicherung verwenden keine gemeinsamen Administratorkonten oder Schlüssel.

## Wie die Fachanwendungen gebaut werden

**Backend.** Pro Dienst startet ein eigenes Go-Binary PocketBase als Bibliothek. Beim Start registriert es über `OnServe` seine HTTP-Routen. Die Route liest nur die für den Vorgang zugelassenen Felder, prüft Identität und Berechtigung und ruft die Fachfunktion auf. Erst diese schreibt über das SDK. So nutzen z. B. das Ferienformular und die interne Umbuchung dieselbe Platzlogik. PocketBase ist weder ein zentraler Datenserver noch eine vom Browser benutzte CRUD-API. Direkte Collection-, Datei-, Realtime- und Dashboard-Routen sind am öffentlichen Eingang nicht freigegeben; Collection-Regeln bleiben für unbenutzte Zugriffe gesperrt. Eigene Go-Routen müssen ihre Rechte selbst prüfen.

**Frontend.** Jede Anwendung liefert ihr Lit-/TypeScript-Bundle und die eigene Fach-API unter derselben Origin aus. Öffentliche Formulare nutzen native beschriftete Eingabefelder und Lit-Komponenten, z. B. `wochenplan-eingabe` oder `ferien-tageswahl`. Auswahl → Prüfung → verbindliches Ergebnis sind unterscheidbare Zustände. Ein Kapazitätskonflikt führt zur Tagesauswahl mit verständlicher Meldung, nicht zum Verlust der übrigen Eingaben. Fehler werden dem jeweiligen Feld zugeordnet und per Tastatur und Screenreader erreichbar. Nur Darstellung, Feldtypen und Layout werden als Quellcode geteilt. Keine personenbezogenen Entwürfe im Local Storage, keine fremden Tracking-Skripte, kein PocketBase-Administratortoken im Browser.

**Formularpflege ohne Release.** Die vier Fachformulare sind fest programmiert. In S2 und S3 pflegen berechtigte Personen Zeiträume, Fristen, Betreuungszeiten, Kapazitäten und Texte im Lit-Verwaltungsbereich. Rechtstexte wie Mandat und Datenschutzhinweis sind versioniert; jede gespeicherte Eingabe merkt sich die angezeigte Fassung. Fachpflichten wie Mandatsnachweis oder Kapazitätsprüfung sind Go-Regeln und nicht abschaltbar. Frei gestaltbare Abfragen kommen erst mit S4 und nehmen keine sensiblen Eingaben entgegen.

**Personalzugang – Pocket ID als zentrale Anmeldung.** Für Mitarbeitende soll [Pocket ID](https://pocket-id.org/docs/introduction) als selbst gehosteter OpenID-Connect-(OIDC)-Provider verwendet werden. Jeder Fachdienst hat einen eigenen OIDC-Client mit exakten Rückruf-URLs; keine gemeinsame Client-Identität, kein Client-Secret im Lit-Bundle und keine Anmeldung als PocketBase-Superuser über den Browser. **Die Gruppen in Pocket ID sind die Rollen.** Pocket ID lässt nur Mitglieder der zugeordneten Gruppen zu einem Dienst. Der Go-Dienst liest die Gruppen bei der Anmeldung aus dem Token und prüft bei jedem Zugriff die für die Route verlangte Rolle. Eine Person wird über das stabile OIDC-`sub` erkannt, nicht über die E-Mail-Adresse. Im Dienst selbst werden nur Rechte gepflegt, die an einem Objekt hängen, etwa die Freigabe eines Dokumentordners. Eltern erhalten weder Pocket-ID-Konten noch internen Zugang. Pocket ID ist damit das schutzbedürftigste System: Wer es verwaltet, kann sich Zugang zu jedem Dienst verschaffen.

Go validiert die OIDC-Antwort nach dem Standard (Signatur/Issuer, Audience, Ablaufzeit und `state`/`nonce`), erstellt eine dienstlokale, widerrufbare Sitzung und setzt ein kurzlebiges `Secure`-/`HttpOnly`-Cookie ohne gemeinsame Cookie-Domain. Schreibzugriffe sind gegen CSRF geschützt. Ein Entzug in Pocket ID sperrt die nächste Anmeldung. Laufende Sitzungen enden spätestens nach der maximalen Sitzungsdauer (Vorschlag: 10 Stunden) oder sofort, wenn im betroffenen Dienst „Sitzungen beenden“ ausgelöst wird. Ohne diesen Schritt gibt es keine sofortige Sperrwirkung über alle Dienste. Pocket ID ist keine gemeinsame Fachdatenbank.

Die zentrale Anmeldung ist ein möglicher **Verfügbarkeitsengpass für neue Mitarbeitersitzungen**: Wenn Pocket ID oder sein Host ausfällt, schlagen neue Logins an mehreren Diensten fehl. Öffentliche Formulare, bereits unabhängige Elternsitzungen und gespeicherte Anmeldungen hängen nicht von Pocket ID ab; Verfügbarkeit und Fortführung bereits angemeldeter Mitarbeitender während eines Ausfalls sind je Dienst festzulegen und zu testen. Betrieb braucht eine zweite verantwortliche Person, wiederherstellbare Pocket-ID-Konfiguration und eine getestete Wiederherstellung von Provider und Fachdiensten. Ein Notfallkonto darf nur pro Dienst, stark abgesichert, versiegelt und überwacht sein und ausschließlich für die Wiederherstellung dienen; es ist kein gemeinsam genutztes Alltagslogin. PocketBase-Superuser bleiben ebenfalls im getrennten Betriebszugang.

### Datenmodell: Wer führt welche Datensätze?

| Dienst | Kerndaten und Beziehungen | Datenregel |
|---|---|---|
| S2 Mitgliedschaft | Antrag mit Familienangaben; Mitglied mit eindeutiger Mitgliedsnummer; separater Mandatsnachweis; Kündigung mit Eingangs- und Enddatum; reduzierte Ehemaligenakte | Nur die Aufnahme erzeugt eine Mitgliedsnummer. Operative Bankdaten und befristet aufzubewahrende Nachweise haben eigene Zugriffs- und Löschregeln. Der Austrittslauf ist wiederholbar; der Versand prüft das wirksame Ende selbst, auch bei verspätetem Lauf. |
| S3 Mittag | Schuljahr → Anmeldung mit neu erhobenen Kontakten → Wochenplan mit Gültigkeitsbeginn, je Wochentag Betreuungsende und Essensvariante | Je Anmeldung und Gültigkeitsbeginn genau ein Wochenplan. Änderungen mit Startdatum dürfen frühere Tageslisten nicht umdeuten. |
| S3 Ferien | Zeitraum → Betreuungstag mit Datum und Kapazität; Buchung mit neu erhobenen Kontakten → belegte Buchungstage mit Betreuungsende | Ein Kind belegt je Buchung und Tag einen Platz, unabhängig von der Endzeit. Eindeutiger Vorgangsschlüssel gegen wiederholtes Absenden; keine dienstübergreifende Kinder-ID. |
| S2 und S3 Versand | Postausgang mit einem Auftrag je Empfänger und Anlass; Rundmail mit Zielgruppe und Zustellstand | Bestätigungen enthalten keine Kopie des Formulars. Der Postausgang ist kein Verteiler und wird nach Frist gelöscht. |
| S4 Abfragen (Ausbau) | Abfrage mit Feldliste und Fassung → Antworten | Keine Verknüpfung zu Mitgliedern oder Betreuungsanmeldungen. Eine spätere Änderung einer Frage verändert nicht die Bedeutung früherer Antworten. |
| S5 Dokumente | Gruppe → Ordner → Dokument → Version mit privater Datei; Lese-/Schreibfreigabe für Gruppe oder Person | Metadaten, Suche, Download und ältere Versionen verwenden dieselbe serverseitige Berechtigungsprüfung. Ein Dateiname oder Speicherpfad ist keine Berechtigung. |

Alle Tabellen mit Feldern, Indizes und Löschauslösern stehen im [Datenmodell](implementierung/datenmodell.md).

### Schnittstellen und Fehlerfälle

Die folgenden Pfade sind Beispiele auf der Origin des jeweiligen Dienstes, getrennt von den vier lesbaren Einstiegsseiten. Die vollständige Liste steht unter [Seiten und Schnittstellen](implementierung/seiten-und-api.md). Keine universelle API zum Abfragen beliebiger Tabellen.

| Aufrufer → Dienst | Beispielroute | Sichtbares Ergebnis |
|---|---|---|
| Eltern → S2 | `POST /api/v1/antraege` oder `/api/v1/kuendigungen` | Gültige Eingabe: `202` (zur Prüfung eingegangen), keine Auskunft über eine bestehende Mitgliedschaft. Ungültige Eingabe: `422` mit Feldfehlern. |
| Eltern → S3 | `POST /api/v1/mittag/{schuljahr}/anmeldungen` | `201` nach Speicherung des vollständigen Wochenmusters; bei geschlossenem Zeitraum keine Speicherung. |
| Eltern → S3 | `GET /api/v1/ferien/{zeitraum}/tage` | Öffentliche Tagesauswahl mit erlaubten Zeiten und Restplätzen, ohne Namen oder Buchungskennungen. Nicht aus einem alten Cache bedienen. |
| Eltern → S3 | `POST /api/v1/ferien/{zeitraum}/buchungen` | `201` nach Commit; `409` für nicht mehr verfügbare Tage. Ein Wiederholungsversuch mit demselben Vorgangsschlüssel liefert dasselbe Ergebnis einer erfolgreichen Buchung, keine zweite Zusage. |
| Personal → eigener Dienst | z. B. `GET /api/v1/intern/mittag/tagesliste?datum=…` (S3), `GET /api/v1/intern/dokumente/{id}/versionen/{nummer}/inhalt` (S5) | `401` ohne Sitzung; ohne Fachrecht keine Daten. Auch Export, Ausdruck und Dateidownload prüfen Objekt-/Zeitraumrechte, nicht nur das Recht zur Anmeldung. |

**Betrieb und Grenzen der Technik.** Je Dienst ein aktiver Schreiber auf lokalem persistentem Speicher; keine gemeinsam geöffnete SQLite-Datei über mehrere Hosts. Versionen von Go, PocketBase und Lit festschreiben, Schemaänderungen als Go-Migrationen je Dienst versionieren. Die [PocketBase-Dokumentation](https://pocketbase.io/docs/) warnt vor inkompatiblen Änderungen vor Version 1.0; Versionswechsel deshalb zuerst gegen eine Testkopie mit synthetischen Daten und inklusive Rücksicherung erproben. Wiederanlauf bedeutet bei inkompatibler Migration: vorige Anwendung **und** passende Datensicherung gemeinsam herstellen, spätere Eingänge vor Wiederöffnung abgleichen. Dateien und Rechte von S5 müssen denselben Sicherungsstand haben. Betriebsmetriken: fehlgeschlagene Buchungen nach Fehlerart, Alter offener Zustellungen, letzter erfolgreicher Sicherungs-/Löschlauf – ohne Namen, Formularinhalte oder Tokens.

Technische Referenz: [Go-Erweiterung](https://pocketbase.io/docs/go-overview/), [Transaktionen](https://pocketbase.io/docs/go-database/) und [Lit-Komponenten](https://lit.dev/docs/components/overview/).

## Fachabläufe und Datenregeln

### Mitglied werden und kündigen

Ein Antrag legt genau einen prüfbaren Vorgang mit Eingangszeit an. Der Vorstand klärt unklare oder doppelte Einträge, ohne dass das öffentliche Formular Auskunft über bestehende Mitglieder gibt. Bei Aufnahme vergibt S2 eine eindeutige Mitgliedsnummer und führt die Familie mit Eintrittsdatum in der aktiven Liste. Berechtigte Vorstandsmitglieder können Stammdaten korrigieren, beide Listen filtern, sortieren und **getrennt als Excel-Datei (.xlsx)** exportieren. Die Standardansicht und der Standardexport enthalten keine Bankdaten; dafür ist eine gesonderte Berechtigung erforderlich. Mandatstext, Fassung, Zeitpunkt und Nachweis der Erteilung bleiben in S2; die akzeptierte digitale Nachweisform ist vor Start mit der Bank zu klären.

Eine Kündigung wird mit minimalen Identifikationsangaben, **ohne IBAN**, erfasst. S2 benachrichtigt den Vorstand; eine Eingangsbestätigung ist keine Zusage des Austrittsdatums. Bei Zweifeln prüft der Vorstand über einen bereits hinterlegten Kontakt. Eingang, Entscheidung und tatsächliches Ende sind getrennte Felder. Bis zum wirksamen Ende bleibt das Mitglied aktiv. Zum Austritt wechselt es automatisch und genau einmal in die Ehemaligenliste (Nummer, Name, Eintritt, Austritt); es entfällt gleichzeitig als Empfänger des regulären Mitgliederverteilers. Weitere Daten bleiben nur für einen dokumentierten, befristeten Zweck und mit separatem Zugriff erhalten. Ein Austritt ändert **keine** Betreuungsliste.

### Verteiler und Rückmeldungen

Der Verteiler ist eine Abfrage, keine zweite Adresskartei. Die beauftragte Person wählt in S2 „aktive Mitglieder“ oder in S3 eine Betreuungsgruppe. Der Dienst bestimmt die Empfänger beim Senden aus dem gültigen Bestand und legt je Adresse einen eigenen Versandauftrag an. Ein- und Austritte wirken deshalb ohne Abgleich von Adresslisten; bereits an den Mailserver übergebene Nachrichten sind nicht rückrufbar. Die Zustellhistorie ist kein wiederverwendbarer Verteiler und wird nach Frist gelöscht.

S2 und S3 speichern fachliches Ergebnis und Versandauftrag gemeinsam (Outbox). Nach dem Commit übergibt ein Lauf im selben Dienst den Auftrag an den Mailserver; dessen Ausfall macht eine gültige Anmeldung nicht rückgängig. Endgültige Zustellfehler erscheinen in der Verwaltung zur Nachbearbeitung. Der eindeutige Schlüssel eines Auftrags verhindert doppelte Aufträge, garantiert aber keine exakt einmalige Zustellung durch einen externen Mailserver. Jeder Dienst hat einen eigenen Absender und eigene Zugangsdaten zum Mailversand. Erinnerungen und Bestätigungen enthalten weder sensible Antworten noch personalisierte Formularlinks. Allgemeine Abfragen mit auswertbaren Antworten folgen als Ausbau in S4.

### Mittagsbetreuung: Wochenmuster statt Einzelbuchungen

Je Schuljahr gibt es ein eigenes Formular für Kind und Erziehungsberechtigte. Für Montag bis Freitag wird jeweils Teilnahme ja/nein erfasst; nur bei Teilnahme sind Betreuungsende und eine der drei Varianten *vegetarisch / nicht vegetarisch / kein Essen* wählbar. Zulässige Zeiten legt das Team je Zeitraum fest. S3 erzeugt automatisch eine filterbare Tabelle sowie Teilnehmerlisten nach Tag und Zeit. Für die Küchenbestellung zählt es die Portionen je Variante; „kein Essen“ bleibt für die Betreuung sichtbar, erzeugt aber keine Bestellung. Berechtigte können Anmeldungen mit Gültigkeitsdatum korrigieren, Listen als `.xlsx` exportieren und drucken. Der Ausdruck zeigt Datum und Erstellungsstand, damit eine Korrektur nicht neben einer veralteten Liste unbemerkt bleibt.

### Ferienbetreuung: Ein angezeigter Platz ist noch keine Zusage

Jeder Ferienzeitraum hat ein eigenes Formular, pro Kalendertag eine Kapazität. Eltern wählen Tage und zulässige Betreuungszeiten; unterschiedliche Endzeiten erzeugen **keine** zusätzlichen Plätze. Öffentlich erscheinen nur Datum, freie Plätze oder „ausgebucht“. Quelle für Anzeige, Belegung und die interne Tagesliste ist derselbe Buchungsbestand, nicht ein periodisch aktualisiertes Tabellenblatt.

Beim Absenden startet S3 eine kurze `app.RunInTransaction`-Transaktion. Alle Datenbankoperationen darin verwenden das übergebene `txApp`. Zuerst wird der zufällige Vorgangsschlüssel geprüft: Nach erfolgreichem Commit liefert dieselbe Eingabe eine neutrale Bestätigung, bei geändertem Inhalt unter demselben Schlüssel einen Konflikt. Der Schlüssel ist kein Familienlink oder Leserecht. Dann prüft Go Frist, zulässige Zeit und Belegung **für jeden gewählten Tag** und speichert Buchung, Tagespositionen, Vorgangsschlüssel und Outbox-Auftrag gemeinsam. Die Datenbank erzwingt die Eindeutigkeit des Schlüssels und der Tagesposition je Buchung. Ist ein Tag voll, wird die Transaktion zurückgerollt: kein teilweise gebuchter Zeitraum und kein Mailauftrag. Bei einem vorübergehenden Datenbankfehler keine Zusage erteilen; der Client kann denselben Vorgang wiederholen.

Auch manuelle Einträge, Storno und Umbuchung durchlaufen diesen Schreibpfad. Die Anzeige im Browser ist eine Momentaufnahme. Die Zusage hängt nur vom Ergebnis der Transaktion ab, nie von einer vorab gelesenen Zahl. Mailversand und Excel-Export erfolgen außerhalb der Schreibtransaktion.

Storno gibt den Platz genau einmal frei; Umbuchen prüft die Zielkapazität, bevor der alte Platz aufgegeben wird. Eine Senkung unter bereits belegte Plätze wird abgewiesen. Eine optionale Warteliste zählt nicht zur Belegung; Nachrücken nutzt dieselbe Kapazitätsprüfung. Das Team sieht gebuchte und freie Plätze je Tag, filtert nach Kind, Tag und Zeit und kann Teilnehmerlisten exportieren und drucken. Ein allgemeines Formular mit nachgelagerter Tabellenprüfung genügt nicht: Es könnte zwei Familien denselben letzten Platz zusagen.

### Dokumente und Redaktion

S5 gliedert sich nach Gruppe, Thema und Jahr. Der Vorstand verwaltet Gruppen und gezielte Ausnahmen für einzelne Dokumente; Suche, Direktlinks und Versionsverlauf müssen dieselben Leserechte beachten wie der Ordner. Mitglieder einer Gruppe können freigegebene Dokumente per Computer, Tablet oder Smartphone finden, hoch- und herunterladen und bearbeiten. Dateien liegen nicht im öffentlichen Webverzeichnis. Der Go-Download prüft das Dokumentrecht vor dem Ausliefern; Uploads sind auf benötigte Typen und Größen beschränkt. Beim Speichern einer Bearbeitung wird die Ausgangsversion geprüft: Hat sich das Dokument inzwischen geändert, sieht die zweite Person einen Konflikt statt die erste Änderung zu überschreiben.

Jede hochgeladene Fassung bleibt als Version erhalten und lässt sich wieder zur aktuellen machen. Gleichzeitiges gemeinsames Bearbeiten (G6) baut S5 nicht: Berechtigte arbeiten nacheinander, und die Konfliktprüfung verhindert stilles Überschreiben. Stellt sich gleichzeitiges Bearbeiten als wichtig heraus, ersetzt ein gehostetes Nextcloud hinter Pocket ID den Dienst S5; dafür exportiert S5 seinen Ordnerbaum. Versionierung ersetzt keine Sicherung. Fachlisten bleiben in S2/S3; Ausdruck oder Export ist eine befristete Arbeitskopie, kein Archiv.

S1 bündelt Mitgliedsantrag, Kündigung, Mittag und Ferien unter klar erkennbaren Links. Die Redaktion pflegt öffentliche Dokumente, aktuelle Fristen und optional einen Kalender. Abgelaufene **Anmelde**zeiträume werden auch am Formular selbst geschlossen, damit ein alter E-Mail-Link keine Buchung mehr erlaubt. Der Kündigungsweg bleibt erreichbar; Kündigungsfristen bestimmen das wirksame Ende, nicht die Entgegennahme.

## Bedrohungen, Rechte und Betrieb

| Wenn … | So wird der mögliche Schaden begrenzt |
|---|---|
| ein Redaktionskonto übernommen oder ein Formularlink ausgetauscht wird | Keine Fachzugänge oder gemeinsam gültigen Sitzungen im CMS. MFA für die Redaktion, Formularziele auf bekannte Domains beschränken, Linkänderungen durch zweite Person prüfen. Die Trennung schützt Bestände, verhindert aber allein keine Umleitung neuer Eingaben. |
| jemand ein öffentliches Formular missbraucht | Nur Einreichen sowie anonyme Kapazitätsanzeige erlauben; nie Suchen, Lesen oder Bearbeiten fremder Eingaben. Serverseitige Feldprüfung, Mengenbegrenzung, Missbrauchsmeldung, manuelle Klärung verdächtiger Buchungen und Kündigungen. Keine sensiblen Daten in URLs, Analysewerkzeugen, Fehlerprotokollen oder Mailbestätigungen. |
| ein Teamkonto verloren geht oder eine Person ausscheidet | Persönliche Konten mit MFA, zeitnaher Entzug von Rollen und Sitzungen. Betreuungsteam nur für laufende Zeiträume, Bank-/Exportrecht separat, Gruppenleitung nur im eigenen Dokumentenraum. Technische Administration nicht als Alltagskonto nutzen. |
| ein Export, Ausdruck oder eine Freigabe weitergegeben wird | Spalten je Rolle begrenzen, Export und Freigabe nachvollziehbar machen, keine offenen Dokumentenlinks. Lokale Dateien nur auf geschützten Vereinsgeräten, Ausdrucke nach Gebrauch einsammeln und vernichten. Küche erhält Mengen, keine Kinder- oder Kontaktliste. |
| ein Dienst ausfällt oder Daten versehentlich gelöscht werden | Verschlüsselte Übertragung, geschützte Speicherung und getrennt berechtigte Sicherungen pro Bereich. Wiederherstellung einschließlich Rechte und Buchungsstand erproben. Bei unklarem Ferienbestand keine weiteren Zusagen; Papiernotizen sind nur Anfragen. |

**Vor dem ersten Echtdatensatz** dokumentiert der Vorstand je Zweck die erforderlichen Felder, Rechtsgrundlage, Empfänger, Zuständigkeit, Fristbeginn und Löschfrist. Dazu gehören verständliche Datenschutzhinweise am jeweiligen Formular, Verzeichnis der Verarbeitungstätigkeiten, Prüfung der Auftragsverarbeitung, Unterauftragnehmer, Verarbeitungsorte und etwaiger Drittlandtransfers. Wegen der Daten von Kindern ist auch die Notwendigkeit einer Datenschutz-Folgenabschätzung begründet zu prüfen. Ein Hostingstandort allein ist kein Konformitätsnachweis.

| Datenklasse | Auslöser und vorgesehene Behandlung |
|---|---|
| Offene Anträge, aktive Mitgliedsakten, Mandate, Ehemalige | Bei Ablehnung, Austritt oder Ende des Nachweiszwecks getrennte Fristen anwenden. Bank-/Familiendaten nicht in die Ehemaligenliste kopieren. Vorstand genehmigt die konkreten Fristen und kontrolliert den Löschlauf. |
| Betreuung, Empfängergruppen, Umfragen und Arbeitskopien | Mit Ende von Schuljahr, Ferienzeitraum bzw. Abfrage Zugriff einschränken, zweckgebundene Verteiler schließen, nach festgelegter Frist löschen. Archivieren bedeutet nicht unbegrenzt aufbewahren. |
| Bilder und interne Unterlagen | Vor Veröffentlichung Zweck, Medium und Berechtigung dokumentieren; bei Kindern Einwilligung der Berechtigten prüfen und Freigabe dem konkreten Bild zuordnen. Ohne Nachweis nicht veröffentlichen. Bei Widerruf eigene öffentliche Kopien und Vorschaubilder entfernen, Maßnahme dokumentieren. Protokolle getrennt nach ihrem Zweck aufbewahren. |
| Protokolle, Versionen und Backups | Fristen auch hierfür festlegen; Protokolle enthalten Vorgang, Rolle, Zeitpunkt und Änderung, keine alten IBAN im Klartext. Sicherungen laufen kontrolliert aus. Nach Wiederherstellung Löschungen und Rechteentzüge vor Wiederfreigabe nachziehen. |

Der Verein benennt pro Bereich eine fachverantwortliche Person und eine Vertretung. Beide erhalten eine Kurzanleitung für Berechtigungen, Fristenwechsel, Export, Rücksicherung und Anbieterwechsel. Verträge, Domain und Wiederherstellungszugänge gehören dem Verein, nicht privaten Konten. Bei Datenschutzvorfällen: betroffenen Zugang sperren, Umfang je System ermitteln, Belege geschützt sichern und die zuständige Person unverzüglich zur Prüfung der Melde- und Benachrichtigungspflichten einschalten. Auskunft, Berichtigung und Löschung werden gezielt in den einschlägigen Systemen bearbeitet – ohne dafür einen dauerhaften Datenabgleich einzuführen.
