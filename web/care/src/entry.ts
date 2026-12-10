// Child and contact details: the same fields in every registration (public form and staff entry).

import { html, nothing } from 'lit'
import { LightElement, fieldText } from '../../ui/src/elements'

export interface Child {
  vorname: string
  nachname: string
  klasse: string
}
export interface Contact {
  name: string
  telefon: string
  email?: string
}
export interface Entry {
  kind: Child
  kontakte: Contact[]
  bemerkung: string
}

export function emptyEntry(): Entry {
  return { kind: { vorname: '', nachname: '', klasse: '' }, kontakte: [{ name: '', telefon: '', email: '' }], bemerkung: '' }
}

/** entryBody drops an empty second contact before sending. */
export function entryBody(e: Entry) {
  const contacts = e.kontakte.filter((c, i) => i === 0 || c.name || c.telefon).map((c, i) => (i === 0 ? c : { name: c.name, telefon: c.telefon }))
  return { kind: e.kind, kontakte: contacts, bemerkung: e.bemerkung }
}

/** missing reports required fields of a part before the next step. The server checks everything again. */
export function missing(e: Entry, part: 'kind' | 'kontakte'): Record<string, string> {
  const f: Record<string, string> = {}
  if (part === 'kind') {
    if (!e.kind.vorname.trim()) f['kind.vorname'] = 'pflicht'
    if (!e.kind.nachname.trim()) f['kind.nachname'] = 'pflicht'
    if (!e.kind.klasse.trim()) f['kind.klasse'] = 'pflicht'
  } else {
    const c = e.kontakte[0]
    if (!c.name.trim()) f['kontakte.0.name'] = 'pflicht'
    if (!c.telefon.trim()) f['kontakte.0.telefon'] = 'pflicht'
    if (!c.email?.trim()) f['kontakte.0.email'] = 'pflicht'
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email.trim())) f['kontakte.0.email'] = 'ungueltig'
    if (e.bemerkung.length > 300) f['bemerkung'] = 'zu_lang'
  }
  return f
}

const val = (ev: Event) => (ev.target as HTMLInputElement).value

/** bt-kontakte edits one part (section) of an entry in place: "kind" or "kontakte". */
export class BtContacts extends LightElement {
  static properties = { data: { attribute: false }, errors: { attribute: false }, section: {} }
  declare data: Entry
  declare errors: Record<string, string>
  declare section: 'kind' | 'kontakte'
  constructor() {
    super()
    this.errors = {}
    this.section = 'kind'
  }
  private err(k: string) {
    return fieldText(this.errors[k], k)
  }
  render() {
    const d = this.data
    if (this.section === 'kind') {
      return html`<fieldset>
        <legend>Kind</legend>
        <div class="row">
          <fv-feld label="Vorname" required autocomplete="off" .value=${d.kind.vorname} .error=${this.err('kind.vorname')} @input=${(e: Event) => (d.kind.vorname = val(e))}></fv-feld>
          <fv-feld label="Nachname" required autocomplete="off" .value=${d.kind.nachname} .error=${this.err('kind.nachname')} @input=${(e: Event) => (d.kind.nachname = val(e))}></fv-feld>
        </div>
        <fv-feld label="Klasse" required hint="zum Beispiel 2b" .value=${d.kind.klasse} .error=${this.err('kind.klasse')} @input=${(e: Event) => (d.kind.klasse = val(e))}></fv-feld>
      </fieldset>`
    }
    if (d.kontakte.length < 2) d.kontakte.push({ name: '', telefon: '' })
    const [a, b] = d.kontakte
    return html`<fieldset>
        <legend>Erster Kontakt</legend>
        <p class="hint">An diese E-Mail-Adresse geht die Bestätigung.</p>
        <fv-feld label="Name" required autocomplete="name" .value=${a.name} .error=${this.err('kontakte.0.name')} @input=${(e: Event) => (a.name = val(e))}></fv-feld>
        <div class="row">
          <fv-feld label="Telefon" type="tel" required autocomplete="tel" .value=${a.telefon} .error=${this.err('kontakte.0.telefon')} @input=${(e: Event) => (a.telefon = val(e))}></fv-feld>
          <fv-feld label="E-Mail" type="email" required autocomplete="email" .value=${a.email ?? ''} .error=${this.err('kontakte.0.email')} @input=${(e: Event) => (a.email = val(e))}></fv-feld>
        </div>
      </fieldset>
      <fieldset>
        <legend>Zweiter Kontakt (freiwillig)</legend>
        <div class="row">
          <fv-feld label="Name" .value=${b.name} .error=${this.err('kontakte.1.name')} @input=${(e: Event) => (b.name = val(e))}></fv-feld>
          <fv-feld label="Telefon" type="tel" .value=${b.telefon} .error=${this.err('kontakte.1.telefon')} @input=${(e: Event) => (b.telefon = val(e))}></fv-feld>
        </div>
      </fieldset>
      <fv-feld label="Bemerkung" type="textarea" maxlength="300" hint="Höchstens 300 Zeichen. Bitte keine Angaben zur Gesundheit." .value=${d.bemerkung} .error=${this.err('bemerkung')}
        @input=${(e: Event) => (d.bemerkung = val(e))}></fv-feld>`
  }
}

/** summary shows the entry on the review step. */
export function entrySummary(e: Entry) {
  const b = e.kontakte[1]
  return html`<dl class="details">
    <dt>Kind</dt><dd>${e.kind.vorname} ${e.kind.nachname}, Klasse ${e.kind.klasse}</dd>
    <dt>Erster Kontakt</dt><dd>${e.kontakte[0].name}, ${e.kontakte[0].telefon}, ${e.kontakte[0].email}</dd>
    ${b && (b.name || b.telefon) ? html`<dt>Zweiter Kontakt</dt><dd>${b.name}, ${b.telefon}</dd>` : nothing}
    ${e.bemerkung ? html`<dt>Bemerkung</dt><dd>${e.bemerkung}</dd>` : nothing}
  </dl>`
}

if (!customElements.get('bt-kontakte')) customElements.define('bt-kontakte', BtContacts)
