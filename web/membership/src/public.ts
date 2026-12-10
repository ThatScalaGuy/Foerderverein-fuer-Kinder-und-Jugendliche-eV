import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, requestKey } from '../../ui/src/api'
import { Page, startPublic, asError, trapField, onlyFieldErrors } from '../../ui/src/page'
import { SectionForm, type SectionDef } from '../../ui/src/sections'
import { fieldMessage, isTechnical, pageMessage } from '../../ui/src/errors'
import { day, today } from '../../ui/src/format'
import { emptyPerson, personMissing, relativesMissing, bankMissing, masked, val, type Person, type Relative, type Bank } from './forms'

interface Text {
  fassung: number
  inhalt: string
}

class MvJoin extends SectionForm {
  texts: { datenschutz: Text; mandat: Text; hinweis: Text } | null = null
  person: Person = emptyPerson()
  family: Relative[] = []
  bank: Bank = { kontoinhaber: '', iban: '', mandat_zustimmung: false }
  start = ''
  done = false
  private holderSet = false
  word = 'Der Antrag'
  submitLabel = 'Antrag verbindlich senden'
  async load() {
    this.texts = await api.get('/formulare/beitritt')
  }
  hasData() {
    return !!this.texts
  }
  privacyText() {
    return this.texts?.datenschutz
  }
  sections(): SectionDef[] {
    const t = this.texts!
    const p = this.person
    return [
      {
        id: 'mitglied', title: 'Mitglied', prefixes: [''],
        validate: () => personMissing(p),
        summary: () => [`${p.vorname} ${p.nachname}`, p.strasse, `${p.plz} ${p.ort}`, p.email, p.telefon, this.start ? `Beginn ${day(this.start)}` : ''].filter(Boolean).join(', '),
        body: () => html`${t.hinweis?.inhalt ? html`<pre class="text">${t.hinweis.inhalt}</pre>` : nothing}
          <mv-person .data=${p} .errors=${this.errors}></mv-person>
          <fv-feld label="Gewünschter Beginn (freiwillig)" type="date" .value=${this.start} .error=${this.fieldError('eintritt_wunsch')} @input=${(e: Event) => (this.start = val(e))}></fv-feld>`,
      },
      {
        id: 'familie', title: 'Familie (freiwillig)', prefixes: ['angehoerige'],
        validate: () => relativesMissing(this.family),
        summary: () =>
          this.family.length
            ? this.family.map((r) => `${r.rolle === 'kind' ? 'Kind' : 'Erziehungsberechtigt'}: ${r.vorname} ${r.nachname}${r.im_verteiler ? ' (Vereinsinfos per E-Mail)' : ''}`).join(' · ')
            : 'Keine weiteren Personen',
        nextLabel: () => (this.family.length ? 'Weiter' : 'Ohne weitere Personen weiter'),
        body: () => html`<p>Weitere Personen Ihrer Familie. Das ist freiwillig.</p>
          <mv-familie .data=${this.family} .errors=${this.errors} @click=${() => this.requestUpdate()}></mv-familie>`,
      },
      {
        id: 'mandat', title: 'SEPA-Lastschriftmandat', prefixes: ['kontoinhaber', 'iban', 'mandat_zustimmung'],
        validate: () => bankMissing(this.bank),
        summary: () => `${this.bank.kontoinhaber}, ${masked(this.bank.iban)}, Mandat erteilt`,
        body: () => {
          // Prefill the holder once; a cleared field stays empty.
          if (!this.holderSet) {
            this.holderSet = true
            this.bank.kontoinhaber = `${p.vorname} ${p.nachname}`.trim()
          }
          return html`<mv-mandat .data=${this.bank} .text=${t.mandat?.inhalt ?? ''} .errors=${this.errors}></mv-mandat>`
        },
      },
    ]
  }
  async send() {
    const t = this.texts!
    await api.post('/antraege', {
      vorgang: this.key, webseite: this.trap || undefined, ...this.person, angehoerige: this.family, ...this.bank, iban: this.bank.iban.replace(/\s+/g, ''),
      mandat_fassung: t.mandat?.fassung ?? 0, datenschutz_fassung: t.datenschutz?.fassung ?? 0, eintritt_wunsch: this.start,
    })
    this.done = true
  }
  view() {
    if (this.done)
      return html`<h1>Mitglied werden</h1><div class="result"><h2>Antrag eingegangen</h2>
        <p>Vielen Dank. Sie erhalten eine Eingangsbestätigung per E-Mail. Der Vorstand prüft den Antrag und meldet sich.</p></div>`
    return html`<h1>Mitglied werden</h1><p class="hint">* Pflichtfeld</p>${this.renderSections()}`
  }
}

/** mv-kuendigung: six fields need no sections and no review page (M7). */
class MvCancellation extends Page {
  texts: { datenschutz: Text; hinweis: Text } | null = null
  f = { vorname: '', nachname: '', anschrift: '', email: '', mitgliedsnummer: '', ende_wunsch: '' }
  key = requestKey()
  trap = ''
  consent = false
  errors: Record<string, string> = {}
  sending = false
  done = false
  async load() {
    this.texts = await api.get('/formulare/kuendigung')
  }
  hasData() {
    return !!this.texts
  }
  /** Errors stand at the fields and in the box above the button. */
  messages() {
    return html``
  }
  private err(k: string) {
    return fieldMessage(k, this.errors[k])
  }
  private async focusError() {
    await this.updateComplete
    await new Promise((r) => requestAnimationFrame(r))
    this.querySelector<HTMLElement>('[aria-invalid="true"], .send-error')?.focus()
  }
  private async send() {
    const e: Record<string, string> = {}
    for (const k of ['vorname', 'nachname', 'anschrift', 'email'] as const) if (!this.f[k].trim()) e[k] = 'pflicht'
    if (this.f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.f.email.trim())) e['email'] = 'ungueltig'
    if (this.f.ende_wunsch && this.f.ende_wunsch < today()) e['ende_wunsch'] = 'vergangenheit'
    if (!this.consent) e['datenschutz'] = 'pflicht'
    this.errors = e
    this.actionError = null
    if (Object.keys(e).length) {
      this.requestUpdate()
      return this.focusError()
    }
    this.sending = true
    this.requestUpdate()
    try {
      await api.post('/kuendigungen', { vorgang: this.key, webseite: this.trap || undefined, ...this.f })
      this.done = true
    } catch (x) {
      this.actionError = asError(x)
      this.errors = Object.fromEntries(Object.entries(this.actionError.fields).filter(([k, v]) => !isTechnical(k, v)))
      this.sending = false
      this.requestUpdate()
      void this.focusError()
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }
  view() {
    if (this.done)
      return html`<h1>Mitgliedschaft kündigen</h1><div class="result"><h2>Kündigung eingegangen</h2>
        <p>Sie erhalten eine Eingangsbestätigung per E-Mail. Die Kündigung wird erst wirksam, wenn der Vorstand sie bestätigt. Darüber informieren wir Sie gesondert.</p></div>`
    const t = this.texts!
    const inp = (k: keyof typeof this.f) => (e: Event) => (this.f[k] = val(e))
    const fieldErrors = Object.keys(this.errors).some((k) => k !== 'datenschutz')
    const box = this.actionError && !onlyFieldErrors(this.actionError)
      ? html`<fv-meldung kind="fehler" class="send-error" tabindex="-1">${pageMessage(this.actionError, { word: 'Die Kündigung' })}</fv-meldung>`
      : fieldErrors ? html`<fv-meldung kind="fehler">Bitte prüfen Sie die markierten Felder.</fv-meldung>` : nothing
    return html`<h1>Mitgliedschaft kündigen</h1>
      ${t.hinweis?.inhalt ? html`<pre class="text">${t.hinweis.inhalt}</pre>` : nothing}
      <p class="hint">* Pflichtfeld</p>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.send() }} novalidate>
        <div class="row">
          <fv-feld label="Vorname" required maxlength="200" autocomplete="given-name" .value=${this.f.vorname} .error=${this.err('vorname')} @input=${inp('vorname')}></fv-feld>
          <fv-feld label="Nachname" required maxlength="200" autocomplete="family-name" .value=${this.f.nachname} .error=${this.err('nachname')} @input=${inp('nachname')}></fv-feld>
        </div>
        <fv-feld label="Anschrift" required maxlength="500" autocomplete="street-address" .value=${this.f.anschrift} .error=${this.err('anschrift')} @input=${inp('anschrift')}></fv-feld>
        <fv-feld label="E-Mail" type="email" required maxlength="200" autocomplete="email" hint="An diese Adresse geht die Bestätigung." .value=${this.f.email} .error=${this.err('email')} @input=${inp('email')}></fv-feld>
        <fv-feld label="Mitgliedsnummer (freiwillig)" maxlength="20" .value=${this.f.mitgliedsnummer} .error=${this.err('mitgliedsnummer')} @input=${inp('mitgliedsnummer')}></fv-feld>
        <fv-feld label="Gewünschtes Ende (freiwillig)" type="date" hint="Ohne Angabe gilt die Satzung, in der Regel das Jahresende." .value=${this.f.ende_wunsch} .error=${this.err('ende_wunsch')} @input=${inp('ende_wunsch')}></fv-feld>
        ${t.datenschutz?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${t.datenschutz.inhalt}</pre></details>` : nothing}
        <label class="check"><input type="checkbox" .checked=${this.consent} aria-invalid=${this.errors['datenschutz'] ? 'true' : 'false'} @change=${(e: Event) => (this.consent = (e.target as HTMLInputElement).checked)} />
          <span>Ich habe die Datenschutzhinweise gelesen.<span aria-hidden="true"> *</span></span></label>
        ${this.errors['datenschutz'] ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}
        <p>Die Kündigung wird erst wirksam, wenn der Vorstand sie bestätigt.</p>
        ${trapField(this)}
        ${box}
        <p class="buttons"><button type="submit" class="primary" ?disabled=${this.sending} aria-busy=${this.sending ? 'true' : 'false'}>${this.sending ? 'Wird gesendet …' : 'Kündigung senden'}</button></p>
      </form>`
  }
}

class MvStart extends Page {
  async load() {}
  view() {
    return html`<h1>Mitgliedschaft im Förderverein</h1>
      <div class="cards">
        <div class="card"><h2>Mitglied werden</h2><p>Antrag mit SEPA-Lastschriftmandat online stellen.</p><a class="button primary" href="/beitritt">Zum Antrag</a></div>
        <div class="card"><h2>Kündigen</h2><p>Mitgliedschaft schriftlich kündigen.</p><a class="button" href="/kuendigung">Zur Kündigung</a></div>
      </div>`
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

for (const [n, c] of [['mv-start', MvStart], ['mv-beitritt', MvJoin], ['mv-kuendigung', MvCancellation], ['fv-datenschutz', FvPrivacy]] as const) customElements.define(n, c)

startPublic('Mitgliedschaft · Förderverein', [
  { path: '/', render: () => html`<mv-start></mv-start>` },
  { path: '/beitritt', render: () => html`<mv-beitritt></mv-beitritt>` },
  { path: '/kuendigung', render: () => html`<mv-kuendigung></mv-kuendigung>` },
  { path: '/datenschutz', render: () => html`<fv-datenschutz></fv-datenschutz>` },
])
