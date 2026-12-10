import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, requestKey } from '../../ui/src/api'
import { Page, startPublic, asError, stepOf, trapField, onlyFieldErrors } from '../../ui/src/page'
import { pageMessage } from '../../ui/src/errors'
import { day, today } from '../../ui/src/format'
import { emptyPerson, personMissing, relativesMissing, bankMissing, roleLabel, masked, val, type Person, type Relative, type Bank } from './forms'

interface Text {
  fassung: number
  inhalt: string
}

const submit = (fn: () => void) => (e: Event) => {
  e.preventDefault()
  fn()
}

/** Common three-state form flow: input steps, review, result. The request key lives until the result. */
abstract class Form extends Page {
  step = 0
  key = requestKey()
  trap = ''
  consent = false
  errors: Record<string, string> = {}
  sending = false
  /** word names what the request key protects, for the text after a network error. */
  word = 'Der Antrag'
  go(step: number) {
    this.step = step
    this.requestUpdate()
    window.scrollTo(0, 0)
  }
  next(errors: Record<string, string>) {
    this.errors = errors
    if (Object.keys(errors).length === 0) this.go(this.step + 1)
    else this.requestUpdate()
  }
  nav(nextLabel = 'Weiter') {
    return html`${trapField(this)}<p class="buttons">
      ${this.step > 0 ? html`<button type="button" @click=${() => this.go(this.step - 1)}>Zurück</button>` : nothing}
      <button type="submit" class="primary" ?disabled=${this.sending}>${nextLabel}</button></p>`
  }
  privacy(text?: Text) {
    return html`${text?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${text.inhalt}</pre></details>` : nothing}
      <label class="check"><input type="checkbox" .checked=${this.consent} @change=${(e: Event) => (this.consent = (e.target as HTMLInputElement).checked)} />
        <span>Ich habe die Datenschutzhinweise gelesen.</span></label>
      ${this.errors['datenschutz'] ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}`
  }
  async send(fn: () => Promise<unknown>, order: [string, number][], done: number) {
    this.sending = true
    this.actionError = null
    this.requestUpdate()
    try {
      await fn()
      this.go(done)
    } catch (e) {
      const err = asError(e)
      this.actionError = err
      this.errors = err.fields
      const s = stepOf(err.fields, order)
      if (s !== null) this.go(s)
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }
  errorBox(done: number) {
    if (!this.actionError || this.step >= done || onlyFieldErrors(this.actionError)) return nothing
    return html`<fv-meldung kind="fehler">${pageMessage(this.actionError, { word: this.word })}</fv-meldung>`
  }
  render() {
    if (this.loading && !this.hasData()) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return this.loadError()
    return this.view()
  }
}

class MvJoin extends Form {
  texts: { datenschutz: Text; mandat: Text; hinweis: Text } | null = null
  person: Person = emptyPerson()
  family: Relative[] = []
  bank: Bank = { kontoinhaber: '', iban: '', mandat_zustimmung: false }
  start = ''
  steps = ['Mitglied', 'Familie', 'Mandat', 'Prüfen', 'Eingang']
  async load() {
    this.texts = await api.get('/formulare/beitritt')
  }
  hasData() {
    return !!this.texts
  }
  view() {
    const t = this.texts!
    let body
    switch (this.step) {
      case 0:
        body = html`<form @submit=${submit(() => this.next(personMissing(this.person)))} novalidate>
          ${t.hinweis?.inhalt ? html`<pre class="text">${t.hinweis.inhalt}</pre>` : nothing}
          <mv-person .data=${this.person} .errors=${this.errors}></mv-person>
          <fv-feld label="Gewünschter Beginn (freiwillig)" type="date" .value=${this.start} @input=${(e: Event) => (this.start = val(e))}></fv-feld>
          ${this.nav()}</form>`
        break
      case 1:
        body = html`<form @submit=${submit(() => this.next(relativesMissing(this.family)))} novalidate>
          <p>Hier können Sie weitere Personen Ihrer Familie angeben. Das ist freiwillig.</p>
          <mv-familie .data=${this.family} .errors=${this.errors}></mv-familie>${this.nav()}</form>`
        break
      case 2:
        if (!this.bank.kontoinhaber) this.bank.kontoinhaber = `${this.person.vorname} ${this.person.nachname}`.trim()
        body = html`<form @submit=${submit(() => this.next(bankMissing(this.bank)))} novalidate>
          <mv-mandat .data=${this.bank} .text=${t.mandat?.inhalt ?? ''} .errors=${this.errors}></mv-mandat>${this.nav()}</form>`
        break
      case 3:
        body = html`<form @submit=${submit(() => {
          if (!this.consent) return this.next({ datenschutz: 'pflicht' })
          void this.send(
            () => api.post('/antraege', {
              vorgang: this.key, webseite: this.trap || undefined, ...this.person, angehoerige: this.family, ...this.bank, iban: this.bank.iban.replace(/\s+/g, ''),
              mandat_fassung: t.mandat?.fassung ?? 0, datenschutz_fassung: t.datenschutz?.fassung ?? 0, eintritt_wunsch: this.start,
            }),
            [['angehoerige', 1], ['kontoinhaber', 2], ['iban', 2], ['mandat', 2], ['', 0]],
            4,
          )
        })} novalidate>
          <h2>Bitte prüfen</h2>
          <dl class="details">
            <dt>Mitglied</dt><dd>${this.person.vorname} ${this.person.nachname}<br />${this.person.strasse}, ${this.person.plz} ${this.person.ort}<br />${this.person.email}${this.person.telefon ? `, ${this.person.telefon}` : ''}</dd>
            ${this.start ? html`<dt>Beginn</dt><dd>${day(this.start)}</dd>` : nothing}
            ${this.family.map((r) => html`<dt>${roleLabel(r.rolle)}</dt><dd>${r.vorname} ${r.nachname}${r.email ? `, ${r.email}` : ''}</dd>`)}
            <dt>Konto</dt><dd>${this.bank.kontoinhaber}, ${masked(this.bank.iban)}</dd>
          </dl>
          ${this.privacy(t.datenschutz)}
          ${this.nav('Antrag verbindlich senden')}</form>`
        break
      default:
        body = html`<div class="result"><h2>Antrag eingegangen</h2>
          <p>Vielen Dank. Sie erhalten eine Eingangsbestätigung per E-Mail. Der Vorstand prüft den Antrag und meldet sich.</p></div>`
    }
    return html`<h1>Mitglied werden</h1><fv-schritte .steps=${this.steps} .current=${this.step}></fv-schritte>${this.errorBox(4)}${body}`
  }
}

class MvCancellation extends Form {
  texts: { datenschutz: Text; hinweis: Text } | null = null
  f = { vorname: '', nachname: '', anschrift: '', email: '', mitgliedsnummer: '', ende_wunsch: '' }
  steps = ['Angaben', 'Prüfen', 'Eingang']
  word = 'Die Kündigung'
  async load() {
    this.texts = await api.get('/formulare/kuendigung')
  }
  hasData() {
    return !!this.texts
  }
  view() {
    const t = this.texts!
    const inp = (k: keyof typeof this.f) => (e: Event) => (this.f[k] = val(e))
    let body
    if (this.step === 0) {
      body = html`<form @submit=${submit(() => {
        const e: Record<string, string> = {}
        for (const k of ['vorname', 'nachname', 'anschrift', 'email'] as const) if (!this.f[k].trim()) e[k] = 'pflicht'
        if (this.f.ende_wunsch && this.f.ende_wunsch < today()) e['ende_wunsch'] = 'vergangenheit'
        this.next(e)
      })} novalidate>
        ${t.hinweis?.inhalt ? html`<pre class="text">${t.hinweis.inhalt}</pre>` : nothing}
        <div class="row">
          <fv-feld label="Vorname" required .value=${this.f.vorname} .error=${this.fe2('vorname')} @input=${inp('vorname')}></fv-feld>
          <fv-feld label="Nachname" required .value=${this.f.nachname} .error=${this.fe2('nachname')} @input=${inp('nachname')}></fv-feld>
        </div>
        <fv-feld label="Anschrift" required .value=${this.f.anschrift} .error=${this.fe2('anschrift')} @input=${inp('anschrift')}></fv-feld>
        <fv-feld label="E-Mail" type="email" required hint="An diese Adresse geht die Bestätigung." .value=${this.f.email} .error=${this.fe2('email')} @input=${inp('email')}></fv-feld>
        <fv-feld label="Mitgliedsnummer (falls bekannt)" .value=${this.f.mitgliedsnummer} @input=${inp('mitgliedsnummer')}></fv-feld>
        <fv-feld label="Gewünschtes Ende (freiwillig)" type="date" hint="Ohne Angabe gilt die Satzung, in der Regel das Jahresende." .value=${this.f.ende_wunsch} .error=${this.fe2('ende_wunsch')} @input=${inp('ende_wunsch')}></fv-feld>
        ${this.nav()}</form>`
    } else if (this.step === 1) {
      body = html`<form @submit=${submit(() => {
        if (!this.consent) return this.next({ datenschutz: 'pflicht' })
        void this.send(() => api.post('/kuendigungen', { vorgang: this.key, webseite: this.trap || undefined, ...this.f }), [['', 0]], 2)
      })} novalidate>
        <h2>Bitte prüfen</h2>
        <dl class="details"><dt>Name</dt><dd>${this.f.vorname} ${this.f.nachname}</dd><dt>Anschrift</dt><dd>${this.f.anschrift}</dd><dt>E-Mail</dt><dd>${this.f.email}</dd>
          ${this.f.mitgliedsnummer ? html`<dt>Mitgliedsnummer</dt><dd>${this.f.mitgliedsnummer}</dd>` : nothing}
          <dt>Ende</dt><dd>${this.f.ende_wunsch ? day(this.f.ende_wunsch) : 'laut Satzung'}</dd></dl>
        ${this.privacy(t.datenschutz)}
        ${this.nav('Kündigung senden')}</form>`
    } else {
      body = html`<div class="result"><h2>Kündigung eingegangen</h2>
        <p>Sie erhalten eine Eingangsbestätigung per E-Mail. Die Kündigung wird erst wirksam, wenn der Vorstand sie bestätigt. Darüber informieren wir Sie gesondert.</p></div>`
    }
    return html`<h1>Mitgliedschaft kündigen</h1><fv-schritte .steps=${this.steps} .current=${this.step}></fv-schritte>${this.errorBox(2)}${body}`
  }
  private fe2(k: string) {
    return this.errors[k] ? (this.errors[k] === 'vergangenheit' ? 'Das Datum liegt in der Vergangenheit.' : this.fe(k) || 'Bitte ausfüllen.') : ''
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
