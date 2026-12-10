import '../../ui/src/styles.css'
import { html, nothing, type TemplateResult } from 'lit'
import { api, requestKey } from '../../ui/src/api'
import { Page, startPublic, trapField } from '../../ui/src/page'
import { fieldText } from '../../ui/src/elements'
import { pageMessage } from '../../ui/src/errors'
import { instant } from '../../ui/src/format'

interface Text {
  fassung: number
  inhalt: string
}
export interface Field {
  art: 'text' | 'langtext' | 'zahl' | 'auswahl' | 'mehrfach' | 'janein'
  beschriftung: string
  pflicht: boolean
  werte?: string[]
}
interface Survey {
  kennung: string
  titel: string
  einleitung: string
  fassung: number
  frist?: string
  felder: Field[]
  offen: boolean
  datenschutz?: Text
}

type Value = string | number | boolean | string[] | null

class AbUmfrage extends Page {
  static properties = { slug: {} }
  declare slug: string
  s: Survey | null = null
  values: Value[] = []
  key = requestKey()
  trap = ''
  consent = false
  missingConsent = false
  done = false
  async load() {
    this.s = await api.get<Survey>(`/abfragen/${encodeURIComponent(this.slug)}`)
    if (this.values.length !== this.s.felder.length) this.values = this.s.felder.map(() => null)
  }
  hasData() {
    return !!this.s
  }
  /** Field errors stand at their question, so the box above shows only the message. */
  messages() {
    return html`${this.actionError ? html`<fv-meldung kind="fehler">${pageMessage(this.actionError, { word: 'Die Antwort' })}</fv-meldung>` : nothing}`
  }
  private set(i: number, v: Value) {
    this.values[i] = v
    this.requestUpdate()
  }
  private field(f: Field, i: number): TemplateResult {
    const err = fieldText(this.actionError?.fields[`werte.${i}`], `werte.${i}`)
    const label = f.beschriftung + (f.pflicht ? ' *' : '')
    const v = this.values[i]
    const choice = (name: string, opts: [string, Value][]) => html`<fieldset><legend>${label}</legend>
      ${opts.map(([text, val]) => html`<label class="check"><input type="radio" name=${name} .checked=${v === val} @change=${() => this.set(i, val)} /><span>${text}</span></label>`)}
      ${err ? html`<p class="error-text">${err}</p>` : nothing}</fieldset>`
    switch (f.art) {
      case 'text':
      case 'langtext':
        return html`<fv-feld label=${label} type=${f.art === 'langtext' ? 'textarea' : 'text'} maxlength=${f.art === 'text' ? 500 : 5000}
          .value=${(v as string) ?? ''} .error=${err} @input=${(e: Event) => this.set(i, (e.target as HTMLInputElement).value || null)}></fv-feld>`
      case 'zahl':
        return html`<fv-feld label=${label} type="number" .value=${v == null ? '' : String(v)} .error=${err}
          @input=${(e: Event) => { const t = (e.target as HTMLInputElement).value; this.set(i, t === '' ? null : Number(t)) }}></fv-feld>`
      case 'auswahl':
        return choice(`f${i}`, (f.werte ?? []).map((w) => [w, w]))
      case 'janein':
        return choice(`f${i}`, [['ja', true], ['nein', false]])
      case 'mehrfach': {
        const list = (v as string[]) ?? []
        return html`<fieldset><legend>${label}</legend>
          ${(f.werte ?? []).map((w) => html`<label class="check"><input type="checkbox" .checked=${list.includes(w)}
            @change=${(e: Event) => this.set(i, (e.target as HTMLInputElement).checked ? [...list, w] : list.filter((x) => x !== w))} /><span>${w}</span></label>`)}
          ${err ? html`<p class="error-text">${err}</p>` : nothing}</fieldset>`
      }
    }
  }
  private send() {
    this.missingConsent = !this.consent
    if (this.missingConsent) return this.requestUpdate()
    const s = this.s!
    void this.act(async () => {
      await api.post(`/abfragen/${encodeURIComponent(s.kennung)}/antworten`, {
        vorgang: this.key, fassung: s.fassung, werte: this.values, datenschutz_fassung: s.datenschutz?.fassung ?? 0, webseite: this.trap || undefined,
      })
      this.done = true
    }, '', false)
  }
  view() {
    const s = this.s!
    if (this.done)
      return html`<h1>${s.titel}</h1><div class="result"><h2>Vielen Dank</h2><p>Ihre Antwort ist eingegangen.</p></div>`
    if (!s.offen) return html`<h1>${s.titel}</h1><fv-meldung kind="fehler">Diese Umfrage ist beendet.</fv-meldung>`
    return html`<h1>${s.titel}</h1>
      ${s.einleitung ? html`<pre class="text">${s.einleitung}</pre>` : nothing}
      ${s.frist ? html`<p>Antworten bis ${instant(s.frist)}.</p>` : nothing}
      <p class="hint">Die Umfrage braucht kein Konto. Bitte geben Sie keine Gesundheitsdaten, Bankdaten oder Angaben über Kinder an.</p>
      <form @submit=${(e: Event) => { e.preventDefault(); this.send() }} novalidate>
        ${s.felder.map((f, i) => this.field(f, i))}
        ${s.datenschutz?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${s.datenschutz.inhalt}</pre></details>` : nothing}
        <label class="check"><input type="checkbox" .checked=${this.consent} @change=${(e: Event) => (this.consent = (e.target as HTMLInputElement).checked)} />
          <span>Ich habe die Datenschutzhinweise gelesen.</span></label>
        ${this.missingConsent ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}
        ${trapField(this)}
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Absenden</button></p>
      </form>`
  }
}

class FvPrivacy extends Page {
  text: Text | null = null
  async load() {
    this.text = await api.get<Text>('/datenschutz')
  }
  view() {
    return html`<h1>Datenschutz</h1>${this.text?.inhalt ? html`<pre class="text">${this.text.inhalt}</pre>` : html`<p>Die Hinweise werden gerade überarbeitet.</p>`}`
  }
}

for (const [n, c] of [['ab-umfrage', AbUmfrage], ['fv-datenschutz', FvPrivacy]] as const) customElements.define(n, c)

startPublic('Umfragen · Förderverein', [
  { path: '/', render: () => html`<h1>Umfragen</h1><p>Den Link zu einer Umfrage erhalten Sie per E-Mail vom Verein.</p>` },
  { path: '/umfrage/:slug', render: (p) => html`<ab-umfrage .slug=${p.slug}></ab-umfrage>` },
  { path: '/datenschutz', render: () => html`<fv-datenschutz></fv-datenschutz>` },
])
