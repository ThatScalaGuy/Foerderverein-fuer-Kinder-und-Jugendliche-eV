// Error texts for the API error format {fehler, meldung, felder}. Keys and codes come from web.Fields in internal/.
// No Lit or DOM imports, so tests can load this file directly.

export const WEEKDAYS: Record<string, string> = { mo: 'Montag', tu: 'Dienstag', we: 'Mittwoch', th: 'Donnerstag', fr: 'Freitag' }

/** GENERIC is the text for a code without a more precise entry. */
export const GENERIC = 'Bitte prüfen Sie die Eingabe.'

/** fieldTexts: "path.code" keys, "*" stands for one or more path parts. Exact keys win, then patterns (longest first), then the code alone. */
export const fieldTexts: Record<string, string> = {
  pflicht: 'Bitte ausfüllen.',
  '*.email.pflicht': 'Bitte eine E-Mail-Adresse eingeben. Dorthin geht die Bestätigung.',
  'email.pflicht': 'Bitte eine E-Mail-Adresse eingeben. Dorthin geht die Bestätigung.',
  '*.email.ungueltig': 'Bitte eine gültige E-Mail-Adresse eingeben, zum Beispiel name@beispiel.de.',
  'email.ungueltig': 'Bitte eine gültige E-Mail-Adresse eingeben, zum Beispiel name@beispiel.de.',
  '*.email.nur_erziehungsberechtigte': 'Eine E-Mail-Adresse ist nur bei Erziehungsberechtigten möglich.',
  'email.nur_erziehungsberechtigte': 'Eine E-Mail-Adresse ist nur bei Erziehungsberechtigten möglich.',
  'plz.ungueltig': 'Die PLZ hat 5 Ziffern.',
  'iban.pruefziffer': 'Die IBAN ist nicht gültig. Bitte prüfen Sie die Ziffern.',
  pruefziffer: 'Die IBAN ist nicht gültig. Bitte prüfen Sie die Ziffern.',
  'mandat_zustimmung.pflicht': 'Bitte erteilen Sie das Mandat.',
  'wochenplan.pflicht': 'Bitte mindestens einen Betreuungstag wählen.',
  'wochenplan.*.ende.ungueltig': 'Diese Endzeit gibt es am {Wochentag} nicht. Bitte neu wählen.',
  'wochenplan.*.ende.pflicht': 'Bitte für {Wochentag} eine Zeit wählen.',
  'wochenplan.*.essen.pflicht': 'Bitte für {Wochentag} ein Essen oder ‚kein Essen‘ wählen.',
  'wochenplan.*.essen.kein_essenstag': 'Am {Wochentag} gibt es kein Mittagessen.',
  'wochenplan.*.essen.ohne_betreuung': 'Essen gibt es nur an Tagen mit Betreuung.',
  'wochenplan.*.hausaufgaben.ohne_betreuung': 'Hausaufgabenbetreuung gibt es nur an Tagen mit Betreuung.',
  'wochenplan.*.hausaufgaben.nicht_moeglich': 'Am {Wochentag} gibt es zu dieser Zeit keine Hausaufgabenbetreuung.',
  'wochenplan.kein_tarif': 'Für diese Auswahl gibt es keinen Tarif. Bitte weniger Tage oder kürzere Zeiten wählen.',
  'mitglied.pflicht': 'Bitte Ja oder Nein wählen.',
  'beginn.pflicht': 'Der erste Betreuungstag muss im Schuljahr liegen.',
  'beginn.ungueltig': 'Der erste Betreuungstag muss im Schuljahr liegen.',
  'beginn.ausserhalb': 'Der erste Betreuungstag muss im Schuljahr liegen.',
  'gueltig_ab.ausserhalb': 'Das Datum muss im Schuljahr liegen.',
  'gueltig_ab.vergangenheit': 'Das Datum liegt in der Vergangenheit.',
  'tage.pflicht': 'Bitte mindestens einen Tag wählen.',
  'tage.zu_viele': 'Höchstens 60 Tage je Buchung.',
  'tage.ungueltig': 'Bitte für jeden gewählten Tag eine Abholzeit wählen.',
  'tage.zeit_ungueltig': 'Diese Abholzeit gibt es an einem der gewählten Tage nicht. Bitte neu wählen.',
  'ende.zeit_ungueltig': 'Diese Abholzeit gibt es an einem der gewählten Tage nicht. Bitte neu wählen.',
  'bemerkung.zu_lang': 'Höchstens 300 Zeichen.',
  'kind.*.zu_lang': 'Die Eingabe ist zu lang.',
  '*.zu_lang': 'Die Eingabe ist zu lang.',
  zu_lang: 'Die Eingabe ist zu lang.',
  'kontakte.zu_viele': 'Zu viele Einträge.',
  'angehoerige.zu_viele': 'Zu viele Einträge.',
  zu_viele: 'Zu viele Einträge.',
  'kennung.pflicht': 'Bitte eine Kennung eingeben. Sie wird Teil des Links.',
  'kennung.ungueltig': 'Bitte nur Kleinbuchstaben, Ziffern und Bindestrich verwenden.',
  'kennung.vergeben': 'Diesen Namen gibt es schon. Bitte einen anderen wählen.',
  'name.vergeben': 'Diesen Namen gibt es schon. Bitte einen anderen wählen.',
  vergeben: 'Diesen Namen gibt es schon. Bitte einen anderen wählen.',
  'anmeldung_bis.vor_beginn': 'Das Ende liegt vor dem Beginn.',
  'ende.vor_beginn': 'Das Ende liegt vor dem Beginn.',
  'letzter_tag.vor_beginn': 'Der letzte Tag liegt vor dem ersten Betreuungstag.',
  vor_beginn: 'Das Ende liegt vor dem Beginn.',
  'wirksam_zum.vor_eingang': 'Das Datum liegt vor dem Eingang der Kündigung.',
  vor_eingang: 'Das Datum liegt vor dem Eingang der Kündigung.',
  'ende_wunsch.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'eintritt_wunsch.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'eintritt_am.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'wirksam_zum.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'beschlossen_am.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'datum.ungueltig': 'Bitte ein gültiges Datum wählen.',
  'zeiten.ungueltig': 'Bitte Uhrzeiten im Format 14:00 angeben.',
  'zeiten_je_tag.ungueltig': 'Bitte Uhrzeiten im Format 14:00 angeben.',
  'schliesstage.ungueltig': 'Bitte gültige Tage angeben.',
  'kapazitaet.ungueltig': 'Bitte eine Zahl von 0 bis 1000 eingeben.',
  'haltezeit_stunden.ungueltig': 'Bitte 1 bis 168 Stunden angeben.',
  'erinnerung.tage_vorher.ungueltig': 'Bitte 1 bis 60 Tage angeben.',
  'zielgruppe.ungueltig': 'Bitte eine Empfängergruppe wählen.',
  'erinnerung.zielgruppe.ungueltig': 'Bitte eine Empfängergruppe wählen.',
  'mitglied.unbekannt': 'Dieses Mitglied gibt es nicht in der aktiven Liste.',
  'empfaenger.unbekannt': 'Diese Person hat sich noch nie angemeldet.',
  'empfaenger.ungueltig': 'Bitte eine Gruppe oder Person wählen.',
  'eltern.unbekannt': 'Den übergeordneten Ordner gibt es nicht mehr.',
  'eltern.zyklus': 'Ein Ordner kann nicht in sich selbst liegen.',
  'datei.pflicht': 'Bitte eine Datei wählen.',
  'datei.leer': 'Die Datei ist leer.',
  leer: 'Die Datei ist leer.',
  'datei.typ_nicht_erlaubt': 'Dieser Dateityp ist nicht erlaubt.',
  typ_nicht_erlaubt: 'Dieser Dateityp ist nicht erlaubt.',
  'datei.name_ungueltig': 'Der Dateiname enthält nicht erlaubte Zeichen.',
  name_ungueltig: 'Der Dateiname enthält nicht erlaubte Zeichen.',
  'q.zu_kurz': 'Bitte mindestens 2 Zeichen eingeben.',
  zu_kurz: 'Bitte mindestens 2 Zeichen eingeben.',
  'felder.pflicht': 'Bitte 1 bis 50 Fragen angeben.',
  'felder.ungueltig': 'Bitte 1 bis 50 Fragen angeben.',
  'felder.*.werte.ungueltig': 'Bitte 2 bis 30 Antwortmöglichkeiten angeben, eine je Zeile.',
  'felder.*.werte.zu_lang': 'Eine Antwortmöglichkeit hat höchstens 100 Zeichen.',
  'frist.ungueltig': 'Bitte Datum und Uhrzeit angeben.',
  ausserhalb: 'Das Datum liegt außerhalb des Zeitraums.',
  vergangenheit: 'Das Datum liegt in der Vergangenheit.',
  kein_essenstag: 'An diesem Tag gibt es kein Mittagessen.',
  ohne_betreuung: 'Essen gibt es nur an Tagen mit Betreuung.',
  unbekannt: 'Diesen Eintrag gibt es nicht mehr.',
  nur_erziehungsberechtigte: 'Eine E-Mail-Adresse ist nur bei Erziehungsberechtigten möglich.',
  zeit_ungueltig: 'Diese Uhrzeit gibt es an diesem Tag nicht. Bitte neu wählen.',
  zyklus: 'Ein Ordner kann nicht in sich selbst liegen.',
  ungueltig: GENERIC,
}

/** technical: keys that no field on the page shows. They become a message for the whole page. */
export const technical: Record<string, string> = {
  'vorgang.ungueltig': 'Im Formular ist ein technischer Fehler aufgetreten. Bitte laden Sie die Seite neu.',
  'datenschutz_fassung.ungueltig': 'Die Hinweise wurden inzwischen geändert. Bitte laden Sie die Seite neu und bestätigen Sie erneut.',
  'mandat_fassung.ungueltig': 'Die Hinweise wurden inzwischen geändert. Bitte laden Sie die Seite neu und bestätigen Sie erneut.',
  'werte.ungueltig': 'Die Fragen wurden inzwischen geändert. Bitte laden Sie die Seite neu.',
  'status.ungueltig': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
  'sortierung.ungueltig': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
  'art.ungueltig': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
  'ziel.ordner_oder_dokument': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
  'basis.pflicht': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
  'schluessel.ungueltig': 'Diese Aktion ist so nicht möglich. Bitte laden Sie die Seite neu.',
}

// The longest pattern is the most precise one and is tried first.
const patterns = Object.keys(fieldTexts)
  .filter((k) => k.includes('*'))
  .sort((a, b) => b.replace('*', '').length - a.replace('*', '').length)
  .map((k) => [new RegExp('^' + k.split('*').map((p) => p.replace(/[.]/g, '\\.')).join('.+') + '$'), k] as const)

function fill(text: string, path: string): string {
  const wd = path.split('.').find((p) => p in WEEKDAYS)
  return text.replace('{Wochentag}', wd ? WEEKDAYS[wd] : 'diesen Tag')
}

/** fieldMessage turns a field key and code into a sentence. overrides of the page win over the table. */
export function fieldMessage(path: string, code: string | undefined, overrides: Record<string, string> = {}): string {
  if (!code) return ''
  const key = path ? `${path}.${code}` : code
  if (overrides[key]) return fill(overrides[key], path)
  if (fieldTexts[key]) return fill(fieldTexts[key], path)
  for (const [re, k] of patterns) if (path && re.test(key)) return fill(fieldTexts[k], path)
  return fill(overrides[code] ?? fieldTexts[code] ?? GENERIC, path)
}

const labels: Record<string, string> = {
  vorname: 'Vorname', nachname: 'Nachname', name: 'Name', email: 'E-Mail', telefon: 'Telefon', strasse: 'Straße und Hausnummer',
  plz: 'PLZ', ort: 'Ort', anschrift: 'Anschrift', klasse: 'Klasse', bemerkung: 'Bemerkung', iban: 'IBAN', kontoinhaber: 'Kontoinhaber',
  mandat_zustimmung: 'Mandat', datenschutz: 'Datenschutzhinweise', beginn: 'Beginn', ende: 'Ende', wochenplan: 'Wochenplan', tage: 'Tage',
  kennung: 'Kennung', bezeichnung: 'Bezeichnung', titel: 'Titel', einleitung: 'Einleitung', frist: 'Frist', felder: 'Fragen',
  beschriftung: 'Frage', werte: 'Antwortmöglichkeiten', zeiten: 'Zeiten', zeiten_je_tag: 'Endzeiten', essenstage: 'Essenstage',
  schliesstage: 'Schließtage', kapazitaet: 'Plätze', haltezeit_stunden: 'Plätze reserviert für (Stunden)', anmeldung_von: 'Anmeldung ab',
  anmeldung_bis: 'Anmeldung bis', letzter_tag: 'Letzter Tag', gueltig_ab: 'Gültig ab', eintritt_am: 'Eintritt am',
  eintritt_wunsch: 'Gewünschter Beginn', ende_wunsch: 'Gewünschtes Ende', wirksam_zum: 'Wirksam zum', beschlossen_am: 'Beschlossen am',
  mitglied: 'Mitglied', mitgliedsnummer: 'Mitgliedsnummer', zielgruppe: 'Empfänger', tage_vorher: 'Tage vorher', betreff: 'Betreff',
  text: 'Text', inhalt: 'Inhalt', notiz: 'Notiz', datei: 'Datei', eltern: 'Ordner', empfaenger: 'Empfänger', recht: 'Recht',
  schlagworte: 'Schlagworte', kommentar: 'Kommentar', q: 'Suche', datum: 'Datum', rolle: 'Rolle', kind: 'Kind', kontakte: 'Kontakte',
  angehoerige: 'Weitere Personen', erinnerung: 'Erinnerung', essen: 'Essen', tage_liste: 'Tage',
  hausaufgaben: 'Hausaufgaben', hausaufgaben_tage: 'Hausaufgabentage', tarife: 'Tarife', kurz_bis: 'Lange Tage enden nach',
  lange_tage: 'davon lange Tage', preis_cent: 'Euro im Monat', aufpreis_nichtmitglied_cent: 'Aufpreis Nichtmitglieder',
  essen_je_tag_cent: 'Essen je Essenstag',
}
const ordinal = ['erster', 'zweiter', 'dritter', 'vierter', 'fünfter']

/** fieldLabel turns a field key into the label people see, e.g. "kontakte.0.email" into "E-Mail (erster Kontakt)". */
export function fieldLabel(path: string): string {
  const p = path.split('.')
  const last = p[p.length - 1]
  if (p[0] === 'wochenplan' && p.length === 3 && WEEKDAYS[p[1]]) return `${p[2] === 'essen' ? 'Essen' : p[2] === 'hausaufgaben' ? 'Hausaufgaben' : 'Endzeit'} am ${WEEKDAYS[p[1]]}`
  if (p[0] === 'kontakte' && p.length === 3) return `${labels[last] ?? 'Angabe'} (${ordinal[Number(p[1])] ?? 'weiterer'} Kontakt)`
  if (p[0] === 'angehoerige' && p.length === 3) return `${labels[last] ?? 'Angabe'} (Person ${Number(p[1]) + 1})`
  if (p[0] === 'werte' && p.length === 2) return `Frage ${Number(p[1]) + 1}`
  if (p[0] === 'felder' && p.length >= 2 && /^\d+$/.test(p[1])) return `${p.length > 2 ? labels[last] ?? 'Frage' : 'Frage'} (Frage ${Number(p[1]) + 1})`
  if (p[0] === 'erinnerung' && p.length === 2) return `${labels[last] ?? 'Angabe'} (Erinnerung)`
  if (p[0] === 'bank' && p.length === 2) return labels[last] ?? 'Bankdaten'
  return labels[path] ?? labels[last] ?? 'Eingabe'
}

export interface ErrorLike {
  status: number
  code: string
  message: string
  fields: Record<string, string>
  extra?: Record<string, unknown>
}

export interface MessageContext {
  /** word names what a request key protects ("Die Buchung", "Der Antrag"); empty when the form has none. */
  word?: string
  intern?: boolean
}

/** technicalMessages lists the page messages for field keys no field shows. */
export function technicalMessages(fields: Record<string, string>): string[] {
  const out = new Set<string>()
  for (const [k, c] of Object.entries(fields)) if (technical[`${k}.${c}`]) out.add(technical[`${k}.${c}`])
  return [...out]
}

/** isTechnical is true for a field key that no field on the page shows. */
export const isTechnical = (path: string, code: string) => !!technical[`${path}.${code}`]

/** serverDefaults are the general texts of internal/platform/web/errors.go. */
const serverDefaults = { verboten: 'Dafür fehlt Ihnen die Berechtigung.', nicht_gefunden: 'Nicht gefunden.' }

/** pageMessage is the sentence for the whole page, by the top-level code of the answer. */
export function pageMessage(e: ErrorLike, ctx: MessageContext = {}): string {
  const fields = Object.keys(e.fields)
  switch (e.code) {
    case 'validierung': {
      if (fields.length === 0) return e.message
      const tech = technicalMessages(e.fields)
      if (tech.length && tech.length === fields.length) return tech.join(' ')
      return 'Bitte prüfen Sie die markierten Felder.'
    }
    case 'ausgebucht':
      return 'Nicht gebucht. Mindestens ein gewählter Tag ist inzwischen voll. Es wurde kein Tag gebucht. Bitte wählen Sie neu.'
    case 'nicht_angemeldet':
      return 'Ihre Sitzung ist abgelaufen. Nach der Anmeldung müssen Sie die Eingaben auf dieser Seite wiederholen.'
    // A page may raise these codes with a more precise text than the server default.
    case 'verboten':
      return e.message && e.message !== serverDefaults.verboten ? e.message : 'Dafür fehlt Ihnen die Berechtigung. Zuständig ist die Leitung oder der Vorstand.'
    case 'nicht_gefunden':
      return e.message && e.message !== serverDefaults.nicht_gefunden ? e.message : 'Diesen Eintrag gibt es nicht, oder Sie haben keinen Zugriff.'
    case 'zu_viele_anfragen':
      return `${e.message} Ihre Eingaben bleiben erhalten.`
    case 'stoerung':
      return (
        'Der Dienst antwortet gerade nicht. Ihre Eingaben bleiben erhalten.' +
        (ctx.word ? ` Sie können erneut senden: ${ctx.word} wird nicht doppelt angelegt.` : '')
      )
    case 'geschlossen':
    case 'konflikt':
    default:
      return e.message || GENERIC
  }
}

/** pageCodes are the top-level codes of the API. Each has a text in pageMessage. */
export const pageCodes = ['validierung', 'geschlossen', 'ausgebucht', 'konflikt', 'nicht_angemeldet', 'verboten', 'nicht_gefunden', 'zu_viele_anfragen', 'stoerung']
