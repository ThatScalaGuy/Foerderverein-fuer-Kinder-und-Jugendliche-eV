import '../../ui/src/styles.css'
import { html, nothing, type TemplateResult } from 'lit'
import { api, requestKey } from '../../ui/src/api'
import { live } from 'lit/directives/live.js'
import { Page, startPublic, trapField, asError } from '../../ui/src/page'
import { fieldText } from '../../ui/src/elements'
import { isTechnical, pageMessage } from '../../ui/src/errors'
import '../../ui/src/chips'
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

/** short: a choice with up to 4 short values shows as chips. Longer lists stay radio buttons below each other. */
const asChips = (f: Field) => f.art === 'janein' || (f.art === 'auswahl' && (f.werte ?? []).length <= 4 && (f.werte ?? []).every((w) => w.length <= 20))

class AbUmfrage extends Page {
  static properties = { slug: {} }
  declare slug: string
  s: Survey | null = null
  values: Value[] = []
  key = requestKey()
  trap = ''
  consent = false
  missingConsent = false
  sending = false
  done = false
  async load() {
    this.s = await api.get<Survey>(`/abfragen/${encodeURIComponent(this.slug)}`)
    if (this.values.length !== this.s.felder.length) this.values = this.s.felder.map(() => null)
  }
  hasData() {
    return !!this.s
  }
  /** Errors stand at their question and in the box above the button. */
  messages() {
    return html``
  }
  private set(i: number, v: Value) {
    this.values[i] = v
    this.requestUpdate()
  }
  private err(i: number) {
    return fieldText(this.actionError?.fields[`werte.${i}`], `werte.${i}`)
  }
  private field(f: Field, i: number): TemplateResult {
    const err = this.err(i)
    const label = f.beschriftung + (f.pflicht ? ' *' : '')
    const v = this.values[i]
    const id = `frage-${i}`
    if (asChips(f)) {
      const opts: [string, Value][] = f.art === 'janein' ? [['ja', true], ['nein', false]] : (f.werte ?? []).map((w) => [w, w])
      return html`<fv-chips id=${id} label=${f.beschriftung} ?required=${f.pflicht} .value=${live(opts.find(([, x]) => x === v)?.[0] ?? '')} .error=${err}
        .options=${opts.map(([t]) => ({ value: t, label: t }))}
        @change=${(e: Event) => { const t = (e.currentTarget as HTMLElement & { value: string }).value; this.set(i, opts.find(([x]) => x === t)![1]) }}></fv-chips>`
    }
    const choice = (name: string, opts: [string, Value][]) => html`<fieldset id=${id}><legend>${label}</legend>
      ${opts.map(([text, val]) => html`<label class="check"><input type="radio" name=${name} .checked=${v === val} aria-invalid=${err ? 'true' : 'false'} @change=${() => this.set(i, val)} /><span>${text}</span></label>`)}
      ${err ? html`<p class="error-text">${err}</p>` : nothing}</fieldset>`
    switch (f.art) {
      case 'text':
      case 'langtext':
        return html`<fv-feld id=${id} label=${label} type=${f.art === 'langtext' ? 'textarea' : 'text'} maxlength=${f.art === 'text' ? 500 : 5000}
          .value=${(v as string) ?? ''} .error=${err} @input=${(e: Event) => this.set(i, (e.target as HTMLInputElement).value || null)}></fv-feld>`
      case 'zahl':
        return html`<fv-feld id=${id} label=${label} type="number" .value=${v == null ? '' : String(v)} .error=${err}
          @input=${(e: Event) => { const t = (e.target as HTMLInputElement).value; this.set(i, t === '' ? null : Number(t)) }}></fv-feld>`
      case 'auswahl':
      case 'janein':
        return choice(`f${i}`, (f.werte ?? []).map((w) => [w, w]))
      case 'mehrfach': {
        const list = (v as string[]) ?? []
        return html`<fieldset id=${id}><legend>${label}</legend>
          ${(f.werte ?? []).map((w) => html`<label class="check"><input type="checkbox" .checked=${list.includes(w)} aria-invalid=${err ? 'true' : 'false'}
            @change=${(e: Event) => this.set(i, (e.target as HTMLInputElement).checked ? [...list, w] : list.filter((x) => x !== w))} /><span>${w}</span></label>`)}
          ${err ? html`<p class="error-text">${err}</p>` : nothing}</fieldset>`
      }
    }
  }
  /** goTo moves the focus to the first input of a question. The router would treat the link as a page change. */
  private goTo(e: Event, i: number) {
    e.preventDefault()
    const q = this.querySelector<HTMLElement>(`#frage-${i}`)
    q?.querySelector<HTMLElement>('input, textarea, select')?.focus()
    q?.scrollIntoView({ block: 'center' })
  }
  private async send() {
    this.missingConsent = !this.consent
    this.actionError = null
    if (this.missingConsent) {
      this.requestUpdate()
      await this.updateComplete
      return this.querySelector<HTMLElement>('input[name="datenschutz"]')?.focus()
    }
    const s = this.s!
    this.sending = true
    this.requestUpdate()
    try {
      await api.post(`/abfragen/${encodeURIComponent(s.kennung)}/antworten`, {
        vorgang: this.key, fassung: s.fassung, werte: this.values, datenschutz_fassung: s.datenschutz?.fassung ?? 0, webseite: this.trap || undefined,
      })
      this.done = true
    } catch (e) {
      this.actionError = asError(e)
      this.sending = false
      this.requestUpdate()
      await this.updateComplete
      await new Promise((r) => requestAnimationFrame(r))
      // The first question with an error gets the focus; without one, the box does.
      const first = this.querySelector<HTMLElement>('[aria-invalid="true"]') ?? this.querySelector<HTMLElement>('.send-error')
      first?.focus()
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }
  private errorBox() {
    const e = this.actionError
    if (!e) return nothing
    const s = this.s!
    const list = Object.entries(e.fields)
      .filter(([k, v]) => /^werte\.\d+$/.test(k) && !isTechnical(k, v))
      .map(([k, v]) => [Number(k.split('.')[1]), v] as const)
      .sort((a, b) => a[0] - b[0])
    return html`<fv-meldung kind="fehler" class="send-error" tabindex="-1"><p>${pageMessage(e, { word: 'Die Antwort' })}</p>
      ${list.length
        ? html`<ul>${list.map(([i, code]) => html`<li><a href=${`#frage-${i}`} @click=${(ev: Event) => this.goTo(ev, i)}>${s.felder[i]?.beschriftung ?? `Frage ${i + 1}`}</a>: ${fieldText(code, `werte.${i}`)}</li>`)}</ul>`
        : nothing}</fv-meldung>`
  }
  view() {
    const s = this.s!
    if (this.done)
      return html`<h1>${s.titel}</h1><div class="result"><h2>Vielen Dank</h2><p>Ihre Antwort ist eingegangen.</p></div>`
    if (!s.offen) return html`<h1>${s.titel}</h1><fv-meldung kind="fehler">Diese Umfrage ist beendet.</fv-meldung>`
    const required = s.felder.filter((f) => f.pflicht).length
    return html`<h1>${s.titel}</h1>
      ${s.felder.length >= 8 ? html`<p class="lead">${s.felder.length} Fragen, davon ${required} Pflicht</p>` : nothing}
      ${s.einleitung ? html`<pre class="text">${s.einleitung}</pre>` : nothing}
      ${s.frist ? html`<p>Antworten bis ${instant(s.frist)}.</p>` : nothing}
      <p class="hint">Die Umfrage braucht kein Konto. Bitte geben Sie keine Gesundheitsdaten, Bankdaten oder Angaben über Kinder an.</p>
      ${required ? html`<p class="hint">* Pflichtfeld</p>` : nothing}
      <form @submit=${(e: Event) => { e.preventDefault(); void this.send() }} novalidate>
        ${s.felder.map((f, i) => this.field(f, i))}
        ${s.datenschutz?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${s.datenschutz.inhalt}</pre></details>` : nothing}
        <label class="check"><input type="checkbox" name="datenschutz" .checked=${this.consent} aria-invalid=${this.missingConsent ? 'true' : 'false'}
          @change=${(e: Event) => (this.consent = (e.target as HTMLInputElement).checked)} />
          <span>Ich habe die Datenschutzhinweise gelesen.<span aria-hidden="true"> *</span></span></label>
        ${this.missingConsent ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}
        ${trapField(this)}
        ${this.errorBox()}
        <p class="buttons"><button class="primary" ?disabled=${this.sending} aria-busy=${this.sending ? 'true' : 'false'}>${this.sending ? 'Wird gesendet …' : 'Absenden'}</button></p>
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
