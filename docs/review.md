# Review des technischen Konzepts

Stand 09.12.2026. Geprüft wurden das [technische Konzept](technisches-konzept.md), die [User Stories](user-stories.md) und der [Liefer- und Abnahmeplan](umsetzungsplanung.md) gegen die Anforderungsliste V3.1 und die Vorgabe Go, PocketBase und Lit.

## Ergebnis

Das Konzept trägt. Drei Entwurfsentscheidungen waren falsch oder zu teuer und sind am 09.12.2026 geändert worden (E1 bis E3). Der [Implementierungsplan](implementierung/README.md) baut auf dem geänderten Stand auf. Das größte verbleibende Risiko ist die dauerhafte Wartung einer Eigenentwicklung durch Ehrenamtliche, nicht die Technik.

| Bereich | Bewertung | Begründung |
|---|---|---|
| Systemschnitt | gut | Mitgliedschaft und Betreuung teilen weder Datenbank noch Personenkennung. Die Homepage kennt nur vier Adressen. |
| Ferienbuchung | gut | Prüfung und Belegung laufen in einer Transaktion, und PocketBase lässt je Instanz nur eine schreibende Transaktion zu. Wiederholtes Absenden ist abgefangen. |
| Kommunikation | geändert (E1) | Der zentrale Versanddienst hätte die Adressen beider Bestände an einer Stelle zusammengeführt. |
| Anmeldung und Rechte | geändert (E2) | Rollenpflege an mehreren Stellen ohne Sicherheitsgewinn. |
| Dokumentenablage | Umfang gekürzt (E3) | Gleichzeitiges Bearbeiten ist als Eigenbau nicht sinnvoll. |
| Schutz öffentlicher Formulare | lückenhaft | Ohne Elternkonto kann jeder Plätze belegen oder eine fremde Kündigung einreichen (B1, B2). |
| Betrieb und Wartung | größtes Risiko | Drei Dienste, ein Anmeldedienst, Sicherungen und Updates brauchen eine verantwortliche Person und eine Vertretung (B8). |
| Datenschutz-Organisation | offen | Feldlisten, Fristen und Rechtsgrundlagen legt der Vorstand fest (B6, B7). |

## Geänderte Entscheidungen

### E1 · Kein zentraler Versanddienst

**Vorher:** Ein eigener Dienst S4 nahm Zustellaufträge von Mitgliedschaft und Betreuung entgegen und versandte sie.

**Problem:** S4 hätte die E-Mail-Adressen der Mitglieder und der Betreuungseltern in einer Zustellhistorie gesammelt. Genau diese Zusammenführung soll die Trennung der Dienste verhindern. Dazu kamen eine interne Schnittstelle, Dienstidentitäten und eine zweite Warteschlange, die im Fehlerfall abzugleichen wäre.

**Jetzt:** Mitgliedschaft und Betreuung versenden selbst. Beide verwenden denselben Go-Code für Postausgang und Vorlagen, aber jeweils eine eigene Tabelle, einen eigenen Absender und eigene SMTP-Zugangsdaten. Wird ein Dienst übernommen, erreicht der Angreifer nur dessen Empfänger. Allgemeine Umfragen (C8, Priorität mittel) werden später ein kleiner eigener Dienst „Abfragen“, der keine Empfängerlisten kennt. Er behält die Kennung S4.

### E2 · Rollen kommen aus Pocket-ID-Gruppen

**Vorher:** Pocket ID bestätigte nur die Identität. Jede Rolle wurde in jedem Dienst einzeln gepflegt.

**Problem:** Bei jedem Personalwechsel wären Rollen an mehreren Stellen zu ändern gewesen (G14, T11). Der Schutz dagegen war gering: Wer Pocket ID verwalten kann, kann sich ohnehin als bestehende Person anmelden und erhält deren lokale Rollen.

**Jetzt:** Die Gruppen aus Pocket ID sind die Rollen. Der Dienst liest sie bei der Anmeldung und speichert sie in der Sitzung. Im Dienst bleiben nur Rechte, die an einem Objekt hängen, etwa die Freigabe eines Ordners. Folgen:

- Pocket ID ist das schutzbedürftigste System. Es braucht zwei Verwalter, eine eigene Sicherung und eine Zugriffsprüfung bei jedem Vorstandswechsel.
- Ein Entzug in Pocket ID wirkt bei der nächsten Anmeldung. Laufende Sitzungen enden spätestens nach der maximalen Sitzungsdauer oder sofort über „Sitzungen beenden“ im Dienst.

### E3 · Dokumentenablage ohne gleichzeitiges Bearbeiten

**Vorher:** Für gemeinsames Bearbeiten (G6, Priorität mittel) sollte ein Editor angebunden werden.

**Problem:** Ein Online-Editor mit gleichzeitiger Bearbeitung ist ein eigenes Produkt. Ihn anzubinden und abzusichern wäre aufwendiger als der Rest der Dokumentenablage.

**Jetzt:** S5 wird als Eigenbau mit Ordnern, Gruppenrechten, Suche, Versionen und Papierkorb gebaut. Bearbeiten heißt: herunterladen, ändern, als neue Version hochladen. Hat inzwischen jemand anderes eine Version hochgeladen, meldet S5 den Konflikt. Damit sind alle Anforderungen der Priorität hoch erfüllt, G6 nicht. Stellt sich gleichzeitiges Bearbeiten als wichtig heraus, ersetzt ein gehostetes Nextcloud hinter Pocket ID den Dienst S5. Deshalb kommt S5 als letztes Paket, und sein Ordnerexport ist Teil der Abnahme.

## Weitere Befunde

| Nr. | Befund | Festlegung im Implementierungsplan |
|---|---|---|
| B1 | **Plätze lassen sich blockieren.** Die Ferienbuchung ist ohne Konto verbindlich. Wer das Formular mit erfundenen Namen absendet, belegt alle Plätze eines Tages. | Begrenzung je Absender und Zeitfenster, Sperrfeld gegen Skripte, Meldung an die Leitung bei auffällig vielen Buchungen, Sammelstorno. Eine Bestätigung per E-Mail-Link wäre wirksamer, kostet aber Eltern einen Schritt und lässt Plätze verfallen. Sie ist als Schalter je Zeitraum vorgesehen und standardmäßig aus. Entscheidung des Vorstands. |
| B2 | **Formulare für Dritte.** Jemand kann eine Kündigung für eine andere Person einreichen, ein Mandat mit fremder IBAN erteilen oder über Eingangsbestätigungen fremde Postfächer füllen. | Kündigung und Antrag wirken erst nach Prüfung durch den Vorstand. Rückfragen gehen an den gespeicherten Kontakt, nicht an den im Formular genannten. Bestätigungen sind je Adresse begrenzt und enthalten keine Formularinhalte. |
| B3 | **Storno durch Eltern war nicht geregelt.** Ohne Konto und ohne persönlichen Link können Eltern nicht selbst stornieren. | Storno und Änderung laufen über das Betreuungsteam. Die Zusage nennt Buchungsnummer und Kontaktweg. |
| B4 | **„Formularfassungen“ waren zu allgemein.** Ein frei konfigurierbarer Formularbaukasten in jedem Dienst wäre ein eigenes Projekt. | Die vier Fachformulare sind fest programmiert. Pflegbar sind Zeiträume, Fristen, Betreuungszeiten, Kapazitäten und Texte. Rechtstexte (Mandat, Datenschutzhinweis) sind versioniert, jede Eingabe merkt sich die Fassung. C4 bis C7 gelten damit als erfüllt. Frei gestaltbare Abfragen folgen mit S4. |
| B5 | **Bankdaten lägen im Klartext in Datenbank und Sicherung.** | IBAN wird im Dienst feldweise verschlüsselt. Der Schlüssel liegt außerhalb der Datenbank und wird getrennt verwahrt. Angezeigt werden die letzten vier Stellen, die volle IBAN nur mit Mandatsrecht und Protokolleintrag. |
| B6 | **Feldlisten fehlten.** Welche Angaben zu Kind und Erziehungsberechtigten erhoben werden, war offen. | Das [Datenmodell](implementierung/datenmodell.md) enthält einen sparsamen Vorschlag. Gesundheitsdaten (Allergien, Atteste) und Abholberechtigte sind bewusst nicht enthalten. Der Vorstand bestätigt oder ändert die Liste. |
| B7 | **Löschfristen waren nicht erzwungen.** | Jede Datenart hat einen Fristeintrag. Ein Zeitraum lässt sich erst öffnen, wenn seine Frist gesetzt ist. Die Dauer legt der Vorstand fest. |
| B8 | **Wartung.** PocketBase ist vor Version 1.0 und kündigt inkompatible Änderungen an. Updates von Go, PocketBase, Lit, Pocket ID und Betriebssystem fallen dauerhaft an. | Eine verantwortliche Person und eine Vertretung sind Voraussetzung für Echtdaten. Die Vertretung führt Wiederherstellung und Update einmal selbst durch (Paket 6). |
| B9 | **Voraussetzungen fehlten.** Der Verein hat keine eigene Domain. Dienste, Mailabsender und Passkeys hängen an ihr. | Paket 0: Domain, Subdomains, Mailabsender mit SPF, DKIM und DMARC, Hosting. Die Adresse von Pocket ID steht fest, bevor die ersten Passkeys angelegt werden. |
| B10 | **PocketBase bringt eine eigene Oberfläche mit.** Dashboard und Tabellenschnittstelle wären ohne Gegenmaßnahme aus dem Internet erreichbar. | Der Reverse Proxy lässt nur die eigenen Pfade durch. Zusätzlich sind alle Tabellen für Nicht-Administratoren gesperrt, und Administratoren dürfen sich nur von freigegebenen Adressen anmelden. |
| B11 | **Kalendertage und Zeitzone.** PocketBase speichert Zeitpunkte in UTC. Ein Betreuungstag oder ein Austrittsdatum darf nicht um Mitternacht verrutschen. | Kalendertage sind Text im Format `JJJJ-MM-TT`. Fristen sind Zeitpunkte und werden in Europe/Berlin ausgewertet. |
| B12 | **Mittagsanmeldung ohne Prüfschritt.** Eine eingegangene Anmeldung wäre sofort auf der Tagesliste erschienen. | Zustand „eingegangen“, dann „übernommen“ durch das Team. Nur übernommene Anmeldungen zählen. Essenstage sind je Schuljahr einstellbar. |
| B13 | **Anfangsbestand.** Die heutigen Mitglieder müssen in die aktive Liste, sonst stimmt der erste Verteiler nicht. | Einmaliger Import mit Probelauf und Abweichungsbericht. Kein Import in die Betreuung. |
| B14 | **Eigene Sitzung statt PocketBase-Anmeldung.** PocketBase kann die OIDC-Anmeldung selbst übernehmen. Das Anmeldetoken liegt dann üblicherweise im Browser-Speicher und lässt sich nicht einzeln zurückziehen. | Geprüft und verworfen. Der Kern führt die OIDC-Anmeldung mit etablierten Go-Bibliotheken durch und setzt ein `HttpOnly`-Cookie. Sitzungen liegen in der Datenbank und lassen sich einzeln beenden. |

## Entscheidungen des Vorstands

Diese Punkte kann die Entwicklung vorbereiten, aber nicht entscheiden. Bis auf den ersten blockieren sie den Beginn nicht.

1. Wer wartet die Anwendungen, wer vertritt, und mit welchem Zeitbudget (B8)?
2. Hosting: zwei kleine Server oder einer mit Prozesstrennung.
3. Feldlisten je Formular und Umgang mit Unverträglichkeiten (B6).
4. Löschfristen je Datenart und Kündigungsregel laut Satzung (B7).
5. Form des SEPA-Mandatsnachweises nach Rücksprache mit der Bank.
6. Bestätigung der Ferienbuchung per E-Mail-Link, ja oder nein (B1).
7. Übernahme des heutigen Mitgliederbestands (B13).
