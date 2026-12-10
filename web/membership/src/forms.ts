// Shared form parts of S2: person, family and mandate.

import { html, nothing } from 'lit'
import { LightElement, fieldText } from '../../ui/src/elements'

export interface Person {
  vorname: string
  nachname: string
  strasse: string
  plz: string
  ort: string
  email: string
  telefon: string
}
export interface Relative {
  rolle: 'erziehungsberechtigt' | 'kind'
  vorname: string
  nachname: string
  email?: string
  im_verteiler?: boolean
}
export interface Bank {
  kontoinhaber: string
  iban: string
  mandat_zustimmung: boolean
}

export const emptyPerson = (): Person => ({ vorname: '', nachname: '', strasse: '', plz: '', ort: '', email: '', telefon: '' })
export const roleLabel = (r: string) => (r === 'kind' ? 'Kind' : 'Erziehungsberechtigte Person')
export const val = (e: Event) => (e.target as HTMLInputElement).value
const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function personMissing(p: Person): Record<string, string> {
  const f: Record<string, string> = {}
  for (const k of ['vorname', 'nachname', 'strasse', 'plz', 'ort', 'email'] as const) if (!p[k].trim()) f[k] = 'pflicht'
  if (p.plz && !/^\d{5}$/.test(p.plz.trim())) f['plz'] = 'ungueltig'
  if (p.email && !email.test(p.email.trim())) f['email'] = 'ungueltig'
  return f
}

export function relativesMissing(rs: Relative[]): Record<string, string> {
  const f: Record<string, string> = {}
  rs.forEach((r, i) => {
    if (!r.vorname.trim()) f[`angehoerige.${i}.vorname`] = 'pflicht'
    if (!r.nachname.trim()) f[`angehoerige.${i}.nachname`] = 'pflicht'
    if (r.email && !email.test(r.email.trim())) f[`angehoerige.${i}.email`] = 'ungueltig'
  })
  return f
}

/** ibanValid runs the mod 97 check like the server. */
export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false
  const moved = s.slice(4) + s.slice(0, 4)
  let rest = 0
  for (const ch of moved) {
    const n = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of n) rest = (rest * 10 + Number(d)) % 97
  }
  return rest === 1
}

/** ibanGroups shows an IBAN in groups of four, in capitals. */
export const ibanGroups = (raw: string) => raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ')

/** ibanProblem is the exact text for a wrong IBAN, or "" when it is fine or empty. */
export function ibanProblem(raw: string): string {
  const s = raw.replace(/\s+/g, '').toUpperCase()
  if (!s) return ''
  if (s.startsWith('DE') && s.length !== 22)
    return s.length < 22 ? `Eine deutsche IBAN hat 22 Stellen. Es fehlen ${22 - s.length}.` : `Eine deutsche IBAN hat 22 Stellen. Es sind ${s.length - 22} zu viel.`
  return ibanValid(s) ? '' : 'Die IBAN ist nicht gültig. Bitte prüfen Sie die Ziffern.'
}

export function bankMissing(b: Bank): Record<string, string> {
  const f: Record<string, string> = {}
  if (!b.kontoinhaber.trim()) f['kontoinhaber'] = 'pflicht'
  if (!b.iban.trim()) f['iban'] = 'pflicht'
  else if (!ibanValid(b.iban)) f['iban'] = 'pruefziffer'
  if (!b.mandat_zustimmung) f['mandat_zustimmung'] = 'pflicht'
  return f
}

/** mv-person edits name, address and contact in place. */
export class MvPerson extends LightElement {
  static properties = { data: { attribute: false }, errors: { attribute: false } }
  declare data: Person
  declare errors: Record<string, string>
  constructor() {
    super()
    this.errors = {}
  }
  render() {
    const p = this.data
    const f = (k: keyof Person, label: string, opts: { type?: string; ac?: string; req?: boolean; max?: number; mode?: string } = {}) =>
      html`<fv-feld label=${label} type=${opts.type ?? 'text'} autocomplete=${opts.ac ?? 'off'} ?required=${opts.req ?? true} .value=${p[k]}
        maxlength=${opts.max ?? 200} inputmode=${opts.mode ?? ''} .error=${fieldText(this.errors[k], k)} @input=${(e: Event) => (p[k] = val(e))}></fv-feld>`
    return html`<fieldset><legend>Mitglied</legend>
      <div class="row">${f('vorname', 'Vorname', { ac: 'given-name' })}${f('nachname', 'Nachname', { ac: 'family-name' })}</div>
      ${f('strasse', 'Straße und Hausnummer', { ac: 'street-address' })}
      <div class="row">${f('plz', 'PLZ', { ac: 'postal-code', max: 5, mode: 'numeric' })}${f('ort', 'Ort', { ac: 'address-level2' })}</div>
      <div class="row">${f('email', 'E-Mail', { type: 'email', ac: 'email' })}${f('telefon', 'Telefon (freiwillig)', { type: 'tel', ac: 'tel', req: false, max: 50 })}</div>
    </fieldset>`
  }
}

/** mv-familie edits the list of relatives in place. */
export class MvFamily extends LightElement {
  static properties = { data: { attribute: false }, errors: { attribute: false } }
  declare data: Relative[]
  declare errors: Record<string, string>
  constructor() {
    super()
    this.errors = {}
  }
  private add(rolle: Relative['rolle']) {
    this.data.push({ rolle, vorname: '', nachname: '', email: '', im_verteiler: false })
    this.requestUpdate()
  }
  render() {
    return html`${this.data.map((r, i) => html`<fieldset>
        <legend>${roleLabel(r.rolle)}</legend>
        <div class="row">
          <fv-feld label="Vorname" required maxlength="200" .value=${r.vorname} .error=${fieldText(this.errors[`angehoerige.${i}.vorname`], `angehoerige.${i}.vorname`)} @input=${(e: Event) => (r.vorname = val(e))}></fv-feld>
          <fv-feld label="Nachname" required maxlength="200" .value=${r.nachname} .error=${fieldText(this.errors[`angehoerige.${i}.nachname`], `angehoerige.${i}.nachname`)} @input=${(e: Event) => (r.nachname = val(e))}></fv-feld>
        </div>
        ${r.rolle === 'erziehungsberechtigt'
          ? html`<fv-feld label="E-Mail (freiwillig)" type="email" maxlength="200" .value=${r.email ?? ''} .error=${fieldText(this.errors[`angehoerige.${i}.email`], `angehoerige.${i}.email`)} @input=${(e: Event) => (r.email = val(e))}></fv-feld>
              <label class="check"><input type="checkbox" .checked=${!!r.im_verteiler} @change=${(e: Event) => (r.im_verteiler = (e.target as HTMLInputElement).checked)} /><span>Diese Person bekommt die Vereinsinfos per E-Mail.</span></label>`
          : nothing}
        <p><button type="button" @click=${() => { this.data.splice(i, 1); this.requestUpdate() }}>Entfernen</button></p>
      </fieldset>`)}
      <p class="buttons">
        <button type="button" @click=${() => this.add('erziehungsberechtigt')}>Erziehungsberechtigte Person hinzufügen</button>
        <button type="button" @click=${() => this.add('kind')}>Kind hinzufügen</button>
      </p>`
  }
}

let pointerDown = false
document.addEventListener('pointerdown', () => (pointerDown = true), true)
document.addEventListener('pointerup', () => (pointerDown = false), true)
document.addEventListener('pointercancel', () => (pointerDown = false), true)

/** mv-mandat edits holder and IBAN; shows the mandate text and the consent box.
 * The IBAN is grouped while typing and checked when the field is left. */
export class MvMandate extends LightElement {
  static properties = { data: { attribute: false }, errors: { attribute: false }, text: {}, ibanError: { state: true } }
  declare data: Bank
  declare errors: Record<string, string>
  declare text: string
  declare ibanError: string
  constructor() {
    super()
    this.errors = {}
    this.text = ''
    this.ibanError = ''
  }
  private typeIban(e: Event) {
    const el = e.target as HTMLInputElement
    // Keep the caret behind the same character after the spaces move.
    const before = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/[^0-9A-Za-z]/g, '').length
    const out = ibanGroups(el.value)
    el.value = out
    let i = 0
    for (let n = 0; i < out.length && n < before; i++) if (out[i] !== ' ') n++
    el.setSelectionRange(i, i)
    this.data.iban = out
    // An error goes away as soon as the field changes.
    delete this.errors['iban']
    this.ibanError = ''
  }
  /** leaveIban checks the IBAN. During a click the text waits until the click is done, or the
   * new line would move the target away under the pointer. */
  private leaveIban() {
    const show = () => (this.ibanError = ibanProblem(this.data.iban))
    if (pointerDown) {
      const done = () => {
        document.removeEventListener('pointerup', done)
        document.removeEventListener('pointercancel', done)
        setTimeout(show)
      }
      document.addEventListener('pointerup', done)
      document.addEventListener('pointercancel', done)
    }
    else show()
  }
  render() {
    const b = this.data
    return html`<fieldset><legend>SEPA-Lastschriftmandat</legend>
      ${this.text ? html`<pre class="text">${this.text}</pre>` : nothing}
      <fv-feld label="Kontoinhaber" required autocomplete="name" maxlength="200" .value=${b.kontoinhaber} .error=${fieldText(this.errors['kontoinhaber'], 'kontoinhaber')} @input=${(e: Event) => (b.kontoinhaber = val(e))}></fv-feld>
      <fv-feld label="IBAN" required autocomplete="off" autocapitalize="characters" maxlength="42" .value=${b.iban} .error=${this.ibanError || fieldText(this.errors['iban'], 'iban')}
        @input=${(e: Event) => this.typeIban(e)} @focusout=${() => this.leaveIban()}></fv-feld>
      <label class="check"><input type="checkbox" .checked=${b.mandat_zustimmung} @change=${(e: Event) => { b.mandat_zustimmung = (e.target as HTMLInputElement).checked }} />
        <span>Ich erteile das SEPA-Lastschriftmandat.</span></label>
      ${this.errors['mandat_zustimmung'] ? html`<p class="error-text">Bitte erteilen Sie das Mandat.</p>` : nothing}
    </fieldset>`
  }
}

/** masked shows only the last four IBAN digits. */
export const masked = (iban: string) => {
  const s = iban.replace(/\s+/g, '')
  return s.length > 4 ? `${s.slice(0, 2)}** **** **** **** ${s.slice(-4)}` : s
}

for (const [n, c] of [['mv-person', MvPerson], ['mv-familie', MvFamily], ['mv-mandat', MvMandate]] as const) if (!customElements.get(n)) customElements.define(n, c)
