# User Stories für den Förderverein

Backlog zum [technischen Konzept](technisches-konzept.md) und zur [Lieferplanung](umsetzungsplanung.md). Die IDs bleiben bei der Umsetzung erhalten. **Muss** = Voraussetzung für den produktiven Start des betreffenden Verfahrens; **Ausbau** = mittlere Priorität aus V3.1. Die Beispiele sind fiktiv. Die Kriterien beschreiben gewünschtes Verhalten, keinen bereits implementierten Stand.

## Homepage – eigener Auftrag, keine Abhängigkeit vom CMS

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| WEB-01 · Muss · A1–A5, A7–A12, T12 | Als Redakteurin möchte ich Berichte, freigegebene Fotos, Dokumente, Fristen und die vier Formularlinks ohne Code pflegen, damit Familien aktuelle Informationen finden. | Am Smartphone führen „Mitglied werden“ und „Kündigen“ zu S2, „Mittag“ und „Ferien“ zu S3. Ein Linkwechsel benötigt keinen Release der Fachanwendung. Ohne Freigabenachweis erscheint ein Kinderbild nicht online. |
| WEB-02 · Ausbau · A6, A13 | Als Elternteil möchte ich Termine und Anmeldeschluss sehen, damit ich nicht auf ein vermeintlich offenes Angebot vertraue. | Ein geschlossener Ferienzeitraum ist als solcher erkennbar. Auch ein alter Link aus einer E-Mail kann keine Anmeldung mehr erzeugen. Kündigungen bleiben davon unabhängig möglich. |

## Mitgliedschaft – Entscheidung beim Vorstand

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| MIT-01 · Muss · B1–B7, T3–T4, T14 | Als erziehungsberechtigte Person möchte ich meine Familie ohne Konto anmelden und das Mandat erteilen, damit ich keinen Papierantrag nachreichen muss. | Ein vollständiger Antrag mit fiktiver IBAN erzeugt einen Prüfvorgang mit Mandatsfassung und Eingangszeit. Erst bei Aufnahme erscheint die Familie einmal mit eindeutiger Nummer in der aktiven Liste. Keine Bankdaten in Bestätigung oder Log. |
| MIT-02 · Muss · B8–B10, B21–B27, F9 | Als Vorstandsmitglied möchte ich Stammdaten korrigieren und aktive oder ehemalige Mitglieder getrennt auswerten, damit ich nicht zwei Tabellen von Hand pflegen muss. | Suche, Sortierung und `.xlsx`-Export entsprechen der gewählten Liste. Ein Konto ohne Mandatsrecht sieht weder in der Ansicht noch im Export die IBAN; eine Betreuungskraft erhält keinen Mitgliederexport. |
| MIT-03 · Muss · B11–B19, B22–B23, B28, T15 | Als Mitglied möchte ich kündigen; als Vorstand möchte ich den Eingang prüfen und das wirksame Ende erfassen, damit niemand vorzeitig oder zu spät aus dem Verteiler fällt. | Eine Eingabe informiert den Vorstand, beendet aber nicht automatisch die Mitgliedschaft. Vor dem festgelegten Ende bleibt die Person aktiv; danach ist sie nur im reduzierten Ehemaligenbestand und nicht mehr im regulären Versand. Ein erneut gestarteter Austrittslauf legt keine zweite Akte an. |
| MIT-04 · Ausbau · B20, T16 | Als Sachbearbeiter möchte ich den Kündigungseingang bestätigen und Änderungen nachvollziehen können, damit ich Rückfragen beantworten kann. | Bestätigung bezeichnet den **Eingang**, nicht das Ende. Das Änderungsprotokoll nennt Vorgang, Zeitpunkt und bearbeitende Person, ohne vollständige Mandatsdaten zu duplizieren. |

## Mittagsbetreuung – von der Anmeldung zur Bestellung

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| MITTAG-01 · Muss · E1–E7, T3–T5 | Als Elternteil möchte ich je Schuljahr für jeden Wochentag Betreuung, Endzeit und Essen angeben, damit die Wochenplanung meines Kindes stimmt. | Montag mit Betreuung verlangt eine gültige Endzeit und eine der drei Essensvarianten. Dienstag ohne Betreuung erzeugt weder Teilnehmer noch Portion. Im neuen Schuljahr ist das Formular leer, auch wenn dieselbe Familie schon Mitglied ist. |
| MITTAG-02 · Muss · E8–E12, F1–F9 | Als Betreuungskraft möchte ich ab einem Datum korrigieren und Tageslisten filtern, damit Team und Küche nach dem aktuellen Plan arbeiten. | Montags drei Kinder, davon eines vegetarisch, eines nicht vegetarisch, eines ohne Essen: Teilnehmerliste drei Namen, Bestellung zwei Portionen, aufgeteilt eins/eins. Änderung ab nächstem Montag verändert die frühere Liste nicht. Filter, Druck und `.xlsx` zeigen denselben Stand; die Küche erhält nur Mengen. |

## Ferien – eine Zusage muss belastbar sein

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| FER-01 · Muss · D1–D7, D11–D15, F11, T17–T19 | Als Elternteil möchte ich freie Plätze je Ferientag sehen und mehrere Tage mit Endzeiten gemeinsam buchen, damit ich weiß, für welche Tage die Betreuung gesichert ist. | Zwei Familien fordern gleichzeitig den letzten Montagsplatz mit verschiedenen Endzeiten an. Genau eine Buchung gelingt; die andere sieht den Konflikt. Enthielt ihr Wunsch auch den freien Dienstag, wird dort **kein** Platz belegt. Ein Doppelklick auf die erfolgreiche Anfrage belegt nichts zusätzlich. |
| FER-02 · Muss · D6–D9, D16, F2–F4, F6–F8, F11, T20 | Als Ferienleitung möchte ich Buchungen korrigieren, stornieren und je Tag ausgeben, damit die Teilnehmerliste mit den belegten Plätzen übereinstimmt. | Umbuchen auf einen vollen Tag lässt die alte Buchung unberührt. Zweimaliges Stornieren derselben Buchung gibt nur einen Platz frei. Öffentliche Restplätze, interne Liste, Ausdruck und Export spiegeln dasselbe Ergebnis. |
| FER-03 · Ausbau · D10, D17–D18, T21 | Als Ferienleitung möchte ich Kapazitäten anpassen und bei Bedarf eine Warteliste nutzen, damit ich frei werdende Plätze vergeben kann. | Bei fünf Zusagen lässt sich die Kapazität nicht auf vier senken. Ein Wartelistenplatz zählt nicht als Zusage. Nachrücken und Bestätigung erfolgen erst nach erfolgreicher Platzprüfung; eine fehlgeschlagene E-Mail legt keine zweite Buchung an. |

## Kommunikation – die Gruppe bestimmt den Empfängerkreis

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| KOM-01 · Muss · C1–C3, C11, B19, B27 | Als Versandbeauftragte möchte ich aktive Mitglieder oder meine Betreuungsgruppe anschreiben, damit Informationen nur die zuständigen Familien erreichen. | Ein ehemaliges Mitglied mit aktueller Mittagsanmeldung erhält die Betreuungsmail, **nicht** die Mitgliedermail. Adressen anderer Familien sind nicht sichtbar. Ist der aktuelle Bestand nicht lesbar, wird nicht aus einer alten Liste versandt. |
| KOM-02 · Muss · C4–C7, A11 | Als Leitung oder Vorstand möchte ich Zeiträume, Fristen, Auswahlwerte und Texte der Formulare ohne Website-Release pflegen und die Eingaben auswerten, damit ich Rückmeldungen nicht übertragen muss. | Eine berechtigte Person legt einen Ferienzeitraum mit Tagen, Zeiten und Frist an, ändert den Hinweistext und filtert die Eingaben für `.xlsx`. Jede Eingabe bleibt der Fassung von Mandats- und Datenschutztext zugeordnet, die angezeigt wurde. Pflichtfelder für Mandat und Buchungsprüfung lassen sich nicht abschalten. |
| KOM-03 · Ausbau · C8–C10 | Als Organisatorin möchte ich allgemeine Umfragen, Fristerinnerungen und Eingangsbestätigungen versenden, damit weniger Rückfragen offenbleiben. | Eine Umfrage im Dienst S4 nimmt Antworten ohne Konto an; eine Erinnerung enthält nur den allgemeinen Link. Eine Eingangsbestätigung gibt keine eingegebenen Kinder- oder Bankdaten wieder. |

## Dokumente – Zusammenarbeit ohne öffentliche Freigabelinks

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| DOK-01 · Muss · G1–G5, G7–G14, T22–T23, T25–T26 | Als Gruppenmitglied möchte ich Unterlagen hochladen, finden und als neue Version bearbeiten; als Vorstand möchte ich einzelne Dokumente gezielt freigeben, damit nicht jedes Protokoll vereinsweit sichtbar ist. | Die Aktionsgruppe sieht das freigegebene Dokument auch auf dem Tablet, aber das Vorstandsprotokoll weder in der Suche noch über dessen Direktlink. Lädt eine zweite Person eine Fassung auf Basis einer überholten Version hoch, erhält sie einen Konflikt. Eine frühere Version lässt sich wieder zur aktuellen machen. Nach Gruppenentzug endet auch der bisher erlaubte Download. Gesicherte Dateien werden mit den richtigen Rechten wiederhergestellt. |
| DOK-02 · Ausbau · G6, T24 | Als Protokollführerin möchte ich gleichzeitig mit anderen an einem Dokument arbeiten, damit wir ein Protokoll in der Sitzung gemeinsam fertigstellen. | Im Eigenbau nicht vorgesehen. Bestätigt der Vorstand den Bedarf, ersetzt ein gehostetes Nextcloud hinter Pocket ID den Dienst S5. Abnahme dann: Zwei Berechtigte bearbeiten dasselbe Dokument gleichzeitig, die Gruppen aus Pocket ID gelten, und der bestehende Ordnerbaum ist übernommen. |

## Betrieb, Datenschutz und Übergabe

| ID · Priorität · Bezug | User Story | Abnahmebeispiel |
|---|---|---|
| BET-01 · Muss · F1, F9, G14, T6–T8, T11 | Als Vorstand möchte ich Aufgaben an einer Stelle zuweisen und entziehen, damit eine Personaländerung keine offenen Zugänge hinterlässt. | Die Zuordnung zu einer Gruppe in Pocket ID genügt für den Zugang. Eine Betreuungskraft darf nur laufende Zeiträume bearbeiten, kein Mandat lesen und kein Vorstandsprotokoll herunterladen. Nach Entzug der Gruppe ist keine neue Anmeldung möglich; nach „Sitzungen beenden“ schlägt auch der nächste Zugriff aus einer bereits offenen Sitzung fehl. |
| BET-02 · Muss · B28, T6, T9–T11, T13, T25 | Als Vertretung möchte ich einen Dienst wiederherstellen, Daten exportieren und fällige Datensätze löschen können, damit der Verein nicht von einer einzelnen Person abhängt. | Mit der Betriebsanleitung eine synthetische Sicherung separat einspielen, Buchungsstand und Rechte abgleichen, zwischenzeitliche Löschungen und Sperren nachziehen und erst danach freigeben. Ein Gesamtexport je Dienst ist möglich, ein unbeschränkter fachübergreifender Export nicht. |
| BET-03 · Ausbau · F10 | Als Betreuungsleitung möchte ich abgeschlossene Zeiträume schreibgeschützt archivieren, damit ich berechtigte Rückfragen bis zum Ablauf der Frist beantworten kann. | Archivierte Zeiträume nehmen keine Anmeldungen an und erscheinen nicht in aktuellen Listen. Nur Befugte können sie lesen; am festgelegten Fristende greift der Löschlauf auch für das Archiv. |
| BET-04 · Muss · T6, T7, T19 | Als Betreuungsleitung möchte ich, dass öffentliche Formulare nicht massenhaft missbraucht werden können, damit Plätze nicht durch erfundene Buchungen verloren gehen. | Nach Erreichen der Begrenzung weist das Formular weitere Absendungen desselben Absenders ab. Viele Buchungen in kurzer Zeit lösen eine Meldung an die Leitung aus. Die Leitung storniert markierte Buchungen in einem Schritt; die Plätze sind danach wieder frei. |
