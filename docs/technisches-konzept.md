# Technisches Konzept für den Förderverein Margetshöchheim

**Entscheidungsvorschlag für den Vorstand · 09.12.2026**

Grundlage: *Anforderungsliste zur Digitalisierung des Fördervereins*, V3.1 vom 08.12.2026, Abschnitte 1–3 und 5–6. Abschnitt 4 ist bewusst nicht Grundlage der Architektur oder der Produktauswahl. Die [Umsetzungsplanung](umsetzungsplanung.md) beschreibt Auswahl, Reihenfolge, Zuständigkeiten und Abnahme.

## Entscheidung: fünf getrennte Aufgaben, keine fünf eigenen Server

Der Verein sollte **Website, Mitgliederverwaltung, Betreuung, Kommunikation und interne Dokumente** als getrennte Verantwortungs- und Zugriffsbereiche betreiben. Der wichtigste Schnitt liegt nicht zwischen zwei Webseiten, sondern zwischen den Datenbeständen: Wer einen Ferienplatz einträgt, braucht keinen Zugriff auf das SEPA-Mandat der Familie. Wer einen Bericht veröffentlicht, braucht auf keinen der beiden Bestände Zugriff.

Empfohlen sind betreute Standarddienste statt Eigenentwicklung. Mitgliederverwaltung und Betreuung erhalten getrennte Anwendungen oder nachweislich isolierte Mandanten mit eigenen Datenbeständen und Administrationsrechten. Zwei Menüpunkte, Tabellenblätter oder Subdomains im selben frei zugänglichen Datenbestand sind keine Trennung. Kommunikation und Dokumente dürfen aus Kostengründen vom selben Anbieter kommen, wenn Rollen, Freigaben und Zugriffsprotokolle getrennt bleiben. Ein gemeinsamer Anbieter bleibt ein gemeinsames Ausfall- und Administrationsrisiko.

**Mittags- und Ferienbetreuung dürfen dagegen ein System teilen.** Beide benötigen Kind, Kontakt, Betreuungszeit und Tagesliste. Getrennte Verfahren, Berechtigungen und Fristen genügen hier, sofern ein Mittagsformular weder Ferienanmeldungen lesen noch Plätze buchen kann. Nur wenn eine Standardlösung die verbindliche Platzvergabe oder diese Rechtetrennung nicht beherrscht, wird die Ferienbuchung ein eigener Dienst. Keine zentrale Familiendatenbank als Bindeglied.

## Was von der bestehenden Website bleibt

Die öffentliche [Vereinsseite](https://margetshoechheimfoerderverein.wordpress.com/) enthält Berichte und Fotos; unter [Downloads](https://margetshoechheimfoerderverein.wordpress.com/foerderverein/downloads/) sind Satzung und Beitrittsformular verlinkt. Die [Ferienseite](https://margetshoechheimfoerderverein.wordpress.com/foerderverein/ferienbetreuung/) beschreibt die bisherige Verteilung von Anmeldeunterlagen über SchoolFox bzw. den E-Mail-Verteiler. Die [Seite zum Mittagessen](https://margetshoechheimfoerderverein.wordpress.com/mittagsbetreuung-gs/mittagessen-gs/) erläutert unter anderem Beiträge und den Umgang mit Unverträglichkeiten. Das sind Beobachtungen an öffentlichen Seiten, keine Aussagen über interne Systeme.

Die Bestandsseite kann für den Pilot als Wegweiser bestehen bleiben. Redaktion und Vorstand prüfen anschließend Aktualität, Bildrechte, mobile Bedienung und Pflegeaufwand und entscheiden über Weiterbetrieb oder Umzug. Öffentliche Informationen dürfen übernommen werden, alte Kinderbilder und PDFs nicht ungeprüft. Historische Preise, Zeiten und Platzzahlen sind **keine** Konfigurationsvorgaben. Atteste und Abrechnungen sind kein Bestandteil der neuen Formulare.

## Systemgrenzen und erlaubte Datenflüsse

| Bereich | Führender Bestand und Nutzer | Was die Grenze passieren darf |
|---|---|---|
| **S1 · Öffentliche Website** | Redaktion pflegt Nachrichten, freigegebene Bilder, Aktionen, Satzung, Termine, Fristen und vier beschriftete Formularlinks ohne Programmierung. | Eltern wechseln per normalem Link zum zuständigen Formular. Keine eingebetteten Formulare, Formularantworten, Fachzugangsdaten oder Datenbankverbindungen im CMS. |
| **S2 · Mitgliederverwaltung** | Vorstand: Anträge, Familienzuordnung, Kontaktdaten, Mitgliedsnummer, Eintritt, Status, Kündigung und Ende. Bankverbindung und Mandatsnachweis nur für eigens befugte Personen. | Öffentlich nur Antrag und Kündigung einreichen. An S4 nur die für den Mitgliederverteiler nötigen E-Mail-Adressen bzw. Änderungen; für Benachrichtigungen nur Adresse und neutraler Anlass. Kein Datenfluss zu S3. |
| **S3 · Betreuung** | Berechtigtes Team: Anmeldungen je Schuljahr bzw. Ferienzeitraum, Kontakte, Tagesauswahl, Zeiten, Essenswahl und Ferienkapazität. Keine IBAN, Mandate oder Mitgliedsnummern. | Öffentlich nur neue Anmeldung und bei Ferien aggregierte Plätze je Tag. An S4 zweckgebundene Adressen für die jeweilige Elterngruppe oder Bestätigung. An die Küche nur Bestellmengen je Variante und Tag. |
| **S4 · Kommunikation und allgemeine Abfragen** | Beauftragte versenden an freigegebene Gruppen. Für allgemeine Umfragen: eigener Formularbereich mit eingeschränktem Zugriff auf Antworten; kein Sammelpostfach für alle Fachformulare. | Einzelzustellung ohne sichtbare Mitadressaten. Neutrale Nachrichten mit allgemeinen Formularlinks. Keine Mitgliederlisten, Mandate, Kinderlisten oder Formularkopien per E-Mail. |
| **S5 · Geschützte Dokumentenablage** | Cloud-Arbeitsräume für Vorstand, Mittagsbetreuung, Ferien und Aktionen, jeweils mit eigener Gruppe. Hier liegen z. B. Protokolle und Dienstpläne, nicht Kopien der Fachdatenbanken. | Bearbeitung und Freigabe nur an benannte Personen/Gruppen. Redaktion überträgt für Veröffentlichungen nur die ausdrücklich freigegebene Fassung nach S1; keine öffentliche Freigabe eines internen Ordners. |

```mermaid
flowchart LR
    P[Eltern ohne Konto] --> W[S1 Website]
    W -. Formularlink im Browser .-> M[S2 Mitgliedschaft]
    W -. Formularlink im Browser .-> B[S3 Betreuung]
    M -->|aktive E-Mail-Adressen| K[S4 Versand und Abfragen]
    B -->|zweckgebundene E-Mail-Adressen| K
    K -->|Nachricht mit allgemeinem Link| P
    B -->|Tag und Mengen je Variante| E[Küche]
    D[S5 interne Dokumente] -. redaktionell freigegebene Kopie .-> W
```

Die gestrichelten Pfeile sind **keine Systemschnittstellen**. Links enthalten weder Namen noch Kennungen. Formulare sind mobil, ohne Konto und unabhängig von S1 pflegbar. Eltern geben bei jeder Betreuungsanmeldung alle nötigen Angaben neu ein: keine Vorbelegung, individuellen Familienlinks oder automatische Prüfung der Mitgliedschaft. Mitgliedschaft und Betreuung nutzen keine gemeinsame Personen-ID. Keine Beitragsermittlung, Gebühren, Lastschrifteinreichung, Zahlungen oder Buchhaltung.

Öffentliche Formulare und interne Verwaltung sind auch **innerhalb** von S2 und S3 zu trennen: Die öffentliche Schnittstelle darf einen Vorgang anlegen bzw. aggregierte Verfügbarkeit liefern, aber keine Einzelakte abrufen, exportieren oder ändern. Diese Rechte prüft der Dienst selbst, nicht nur die Benutzeroberfläche. Website, Versand und Datensicherung verwenden keine gemeinsamen Administratorkonten oder Schlüssel. Bei der Auswahl muss der Anbieter zeigen, welche Trennung er technisch erzwingt und welche Rechte sein eigener Support behält.

## Fachabläufe und Datenregeln

### Mitglied werden und kündigen

Ein Antrag legt genau einen prüfbaren Vorgang mit Eingangszeit an. Der Vorstand klärt unklare oder doppelte Einträge, ohne dass das öffentliche Formular Auskunft über bestehende Mitglieder gibt. Bei Aufnahme vergibt S2 eine eindeutige Mitgliedsnummer und führt die Familie mit Eintrittsdatum in der aktiven Liste. Berechtigte Vorstandsmitglieder können Stammdaten korrigieren, beide Listen filtern, sortieren und **getrennt als Excel-Datei (.xlsx)** exportieren. Die Standardansicht und der Standardexport enthalten keine Bankdaten; dafür ist eine gesonderte Berechtigung erforderlich. Mandatstext, Fassung, Zeitpunkt und Nachweis der Erteilung bleiben in S2; die akzeptierte digitale Nachweisform ist vor Start mit der Bank zu klären.

Eine Kündigung wird mit minimalen Identifikationsangaben, **ohne IBAN**, erfasst. S2 benachrichtigt den Vorstand; eine Eingangsbestätigung ist keine Zusage des Austrittsdatums. Bei Zweifeln prüft der Vorstand über einen bereits hinterlegten Kontakt. Eingang, Entscheidung und tatsächliches Ende sind getrennte Felder. Bis zum wirksamen Ende bleibt das Mitglied aktiv. Zum Austritt wechselt es automatisch und genau einmal in die Ehemaligenliste (Nummer, Name, Eintritt, Austritt); es entfällt gleichzeitig als Empfänger des regulären Mitgliederverteilers. Weitere Daten bleiben nur für einen dokumentierten, befristeten Zweck und mit separatem Zugriff erhalten. Ein Austritt ändert **keine** Betreuungsliste.

### Verteiler und Rückmeldungen

S2 bestimmt die aktiven Mitglieder, S3 je Zeitraum die berechtigten Betreuungsempfänger. S4 erhält getrennte Verteiler, keine Gesamtsicht auf Familien. Bevorzugt erzeugt die Standardfunktion des Fachsystems die Empfängermenge zum Versandzeitpunkt. Bei einem separaten Versanddienst überträgt ein auf den jeweiligen Verteiler begrenzter Zugang nur Hinzufügungen und Entfernungen; bei fehlgeschlagenem Abgleich wird der betroffene Gruppenversand angehalten und die zuständige Person informiert. Keine manuelle Schattenliste als Ersatz. Allgemeine Abfragen lassen sich ohne Websiteänderung erstellen, tabellarisch erfassen, filtern und als `.xlsx` auswerten. Erinnerungen und Eingangsbestätigungen enthalten weder sensible Antworten noch personalisierte Formularlinks.

### Mittagsbetreuung: Wochenmuster statt Einzelbuchungen

Je Schuljahr gibt es ein eigenes Formular für Kind und Erziehungsberechtigte. Für Montag bis Freitag wird jeweils Teilnahme ja/nein erfasst; nur bei Teilnahme sind Betreuungsende und eine der drei Varianten *vegetarisch / nicht vegetarisch / kein Essen* wählbar. Zulässige Zeiten legt das Team je Zeitraum fest. S3 erzeugt automatisch eine filterbare Tabelle sowie Teilnehmerlisten nach Tag und Zeit. Für die Küchenbestellung zählt es die Portionen je Variante; „kein Essen“ bleibt für die Betreuung sichtbar, erzeugt aber keine Bestellung. Berechtigte können Anmeldungen mit Gültigkeitsdatum korrigieren, Listen als `.xlsx` exportieren und drucken. Der Ausdruck zeigt Datum und Erstellungsstand, damit eine Korrektur nicht neben einer veralteten Liste unbemerkt bleibt.

### Ferienbetreuung: Ein angezeigter Platz ist noch keine Zusage

Jeder Ferienzeitraum hat ein eigenes Formular, pro Kalendertag eine Kapazität. Eltern wählen Tage und zulässige Betreuungszeiten; unterschiedliche Endzeiten erzeugen **keine** zusätzlichen Plätze. Öffentlich erscheinen nur Datum, freie Plätze oder „ausgebucht“. Quelle für Anzeige, Belegung und die interne Tagesliste ist derselbe Buchungsbestand, nicht ein periodisch aktualisiertes Tabellenblatt.

Beim Absenden prüft S3 Frist und Restplätze **serverseitig im selben verbindlichen Buchungsschritt**, in dem die Belegung festgeschrieben wird. Diese Garantie muss der Standarddienst auch für parallele Anfragen, Korrekturen und manuelle Einträge liefern. Vorschlag für mehrere Tage: alle gewählten Tage gemeinsam bestätigen oder keinen; bei Konflikt betroffenen Tag nennen, Verfügbarkeit aktualisieren und neu wählen lassen. Eine veraltete Anzeige darf nie eine Zusage erzwingen. Erneutes Senden desselben Vorgangs erzeugt keine zweite Belegung. Erst nach erfolgreicher Speicherung geht eine Zusage heraus; ein Versandfehler wird nachbearbeitet, ohne neu zu buchen.

Storno gibt den Platz genau einmal frei; Umbuchen prüft die Zielkapazität, bevor der alte Platz aufgegeben wird. Eine Senkung unter bereits belegte Plätze wird abgewiesen. Eine optionale Warteliste zählt nicht zur Belegung; Nachrücken nutzt dieselbe Kapazitätsprüfung. Das Team sieht gebuchte und freie Plätze je Tag, filtert nach Kind, Tag und Zeit und kann Teilnehmerlisten exportieren und drucken. Ein allgemeines Formular mit nachgelagerter Tabellenprüfung genügt nicht: Es könnte zwei Familien denselben letzten Platz zusagen.

### Dokumente und Redaktion

S5 gliedert sich nach Gruppe, Thema und Jahr. Der Vorstand verwaltet Gruppen und gezielte Ausnahmen für einzelne Dokumente; Suche, Direktlinks und Versionsverlauf müssen dieselben Leserechte beachten wie der Ordner. Mitglieder einer Gruppe können freigegebene Dokumente per Computer, Tablet oder Smartphone finden, hoch- und herunterladen und bearbeiten. Gemeinsames Bearbeiten, Versionsrückgriff und Wiederherstellung werden getrennt von der Datensicherung betrachtet. Fachlisten bleiben in S2/S3; Ausdruck oder Export ist eine befristete Arbeitskopie, kein Archiv.

S1 bündelt Mitgliedsantrag, Kündigung, Mittag und Ferien unter klar erkennbaren Links. Die Redaktion pflegt öffentliche Dokumente, aktuelle Fristen und optional einen Kalender. Abgelaufene **Anmelde**zeiträume werden auch am Formular selbst geschlossen, damit ein alter E-Mail-Link keine Buchung mehr erlaubt. Der Kündigungsweg bleibt erreichbar; Kündigungsfristen bestimmen das wirksame Ende, nicht die Entgegennahme.

## Bedrohungen, Rechte und Betrieb

| Wenn … | So wird der mögliche Schaden begrenzt |
|---|---|
| ein Redaktionskonto übernommen oder ein Formularlink ausgetauscht wird | Keine Fachzugänge oder gemeinsam gültigen Sitzungen im CMS. MFA für die Redaktion, Formularziele auf bekannte Domains beschränken, Linkänderungen durch zweite Person prüfen. Die Trennung schützt Bestände, verhindert aber allein keine Umleitung neuer Eingaben. |
| jemand ein öffentliches Formular missbraucht | Nur Einreichen sowie anonyme Kapazitätsanzeige erlauben; nie Suchen, Lesen oder Bearbeiten fremder Eingaben. Serverseitige Feldprüfung, Mengenbegrenzung, Missbrauchsmeldung, manuelle Klärung verdächtiger Buchungen und Kündigungen. Keine sensiblen Daten in URLs, Analysewerkzeugen, Fehlerprotokollen oder Mailbestätigungen. |
| ein Teamkonto verloren geht oder eine Person ausscheidet | Persönliche Konten mit MFA, zeitnaher Entzug von Rollen und Sitzungen. Betreuung nur für zugewiesene Zeiträume, Bank-/Exportrecht separat, Gruppenleitung nur im eigenen Dokumentenraum. Technische Administration nicht als Alltagskonto nutzen. |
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
