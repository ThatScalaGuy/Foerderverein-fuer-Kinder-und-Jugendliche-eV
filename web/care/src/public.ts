import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, requestKey, ApiError } from '../../ui/src/api'
import { Page, startPublic, asError, stepOf, trapField, onlyFieldErrors } from '../../ui/src/page'
import { SectionForm, type SectionDef } from '../../ui/src/sections'
import { navigate } from '../../ui/src/router'
import { pageMessage } from '../../ui/src/errors'
import { day, instant, today, weekdayDay } from '../../ui/src/format'
import { contactSummary, emptyEntry, entryBody, entrySummary, missing, type Entry } from './entry'
import { mealsSummary, planErrors, timesSummary, type Offer, type Plan, type Day } from './plan'

interface Text {
  fassung: number
  inhalt: string
}
interface Period {
  id: string
  kennung: string
  bezeichnung: string
  status: string
  hinweis: string
  anmeldung_von?: string
  anmeldung_bis?: string
  offen?: boolean
  datenschutz?: Text
  hinweis_text?: Text
}
interface Year extends Period {
  beginn: string
  ende: string
  zeiten: Record<string, string[]>
  essenstage: string[]
}
interface Holiday extends Period {
  zeiten: string[]
  warteliste: boolean
  letzter_tag: string
  bestaetigung_per_link?: boolean
}
interface Overview {
  offen: Period[]
  demnaechst: Period[]
}

function overview(kind: 'mittag' | 'ferien', o: Overview) {
  const label = kind === 'mittag' ? 'Mittagsbetreuung' : 'Ferienbetreuung'
  return html`${o.offen.length === 0 ? html`<p>Zurzeit ist keine Anmeldung zur ${label} offen.</p>` : nothing}
    ${o.offen.map((p) => html`<div class="card"><h3>${p.bezeichnung}</h3>${p.anmeldung_bis ? html`<p>Anmeldung bis ${instant(p.anmeldung_bis)}</p>` : nothing}
      <a class="button primary" href=${`/${kind}/${p.kennung}`}>Zur Anmeldung</a></div>`)}
    ${o.demnaechst.map((p) => html`<div class="card"><h3>${p.bezeichnung}</h3><p>Anmeldung ab ${instant(p.anmeldung_von)}</p></div>`)}`
}

class BtStart extends Page {
  lunch: Overview | null = null
  holiday: Overview | null = null
  async load() {
    ;[this.lunch, this.holiday] = await Promise.all([api.get<Overview>('/mittag'), api.get<Overview>('/ferien')])
  }
  view() {
    return html`<h1>Betreuung anmelden</h1>
      <h2>Mittagsbetreuung</h2><div class="cards">${overview('mittag', this.lunch!)}</div>
      <h2>Ferienbetreuung</h2><div class="cards">${overview('ferien', this.holiday!)}</div>`
  }
}

class BtList extends Page {
  static properties = { kind: {} }
  declare kind: 'mittag' | 'ferien'
  data: Overview | null = null
  async load() {
    this.data = await api.get<Overview>('/' + this.kind)
    // With exactly one open period the list is one click too many. Replace, so "back" does not bounce.
    if (this.data.offen.length === 1) navigate(`/${this.kind}/${encodeURIComponent(this.data.offen[0].kennung)}`, true)
  }
  view() {
    return html`<h1>${this.kind === 'mittag' ? 'Mittagsbetreuung' : 'Ferienbetreuung'}</h1><div class="cards">${overview(this.kind, this.data!)}</div>`
  }
}

/** Common flow: input steps, review, binding result. The request key lives until the result. */
abstract class Form extends Page {
  static properties = { slug: {} }
  declare slug: string
  step = 0
  key = requestKey()
  trap = ''
  entry: Entry = emptyEntry()
  consent = false
  errors: Record<string, string> = {}
  sending = false
  abstract steps: string[]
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
      <button type="submit" class="primary" ?disabled=${this.sending}>${nextLabel}</button>
    </p>`
  }
  /** sibling starts the next child: contacts and choices stay until the page is closed. */
  sibling(childStep: number) {
    this.entry = { ...this.entry, kind: { vorname: '', nachname: '', klasse: this.entry.kind.klasse }, bemerkung: '' }
    this.key = requestKey()
    this.consent = false
    this.actionError = null
    this.go(childStep)
  }
  privacy(text?: Text) {
    return html`${text?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${text.inhalt}</pre></details>` : nothing}
      <label class="check"><input type="checkbox" .checked=${this.consent} @change=${(e: Event) => (this.consent = (e.target as HTMLInputElement).checked)} />
        <span>Ich habe die Datenschutzhinweise gelesen.</span></label>
      ${this.errors['datenschutz'] ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}`
  }
}

/** childSections are "Kind" and "Kontakt", the same in both care forms. */
function childSections(f: SectionForm & { entry: Entry }): SectionDef[] {
  return [
    {
      id: 'kind', title: 'Kind', prefixes: ['kind'],
      validate: () => missing(f.entry, 'kind'),
      summary: () => `${f.entry.kind.vorname} ${f.entry.kind.nachname}, Klasse ${f.entry.kind.klasse}`,
      body: () => html`<bt-kontakte section="kind" .data=${f.entry} .errors=${f.errors}></bt-kontakte>`,
    },
    {
      id: 'kontakt', title: 'Kontakt', prefixes: ['kontakte', 'bemerkung'],
      validate: () => missing(f.entry, 'kontakte'),
      summary: () => contactSummary(f.entry),
      body: () => html`<bt-kontakte section="kontakte" .data=${f.entry} .errors=${f.errors}></bt-kontakte>`,
    },
  ]
}

/** newChild empties the child for the next registration. The class stays, siblings are often in the same one. */
function newChild(e: Entry): Entry {
  return { ...e, kind: { vorname: '', nachname: '', klasse: e.kind.klasse }, bemerkung: '' }
}

function closed(p: Period) {
  return html`<h1>${p.bezeichnung}</h1><fv-meldung>Die Anmeldung ist geschlossen.${p.anmeldung_bis ? ` Sie lief bis ${instant(p.anmeldung_bis)}.` : ''}</fv-meldung>
    <p><a href="/">Zur Übersicht</a></p>`
}

class BtLunchForm extends SectionForm {
  static properties = { slug: {} }
  declare slug: string
  year: Year | null = null
  entry: Entry = emptyEntry()
  plan: Plan = {}
  start = ''
  done = false
  word = 'Die Anmeldung'
  submitLabel = 'Verbindlich anmelden'
  async load() {
    this.year = await api.get<Year>(`/mittag/${encodeURIComponent(this.slug)}`)
    // The later of today and the first school day (B5).
    if (!this.start) this.start = this.year.beginn > today() ? this.year.beginn : today()
  }
  hasData() {
    return !!this.year
  }
  privacyText() {
    return this.year?.datenschutz
  }
  private get offer(): Offer {
    return { times: this.year!.zeiten, mealDays: this.year!.essenstage }
  }
  sections(): SectionDef[] {
    const y = this.year!
    return [
      {
        id: 'zeiten', title: 'Betreuungstage und Zeiten', prefixes: [/^wochenplan(\.[a-z]+\.ende)?$/, 'beginn'],
        validate: () => {
          const f = planErrors(this.plan, this.offer, 'zeiten')
          if (!this.start || this.start < y.beginn || this.start > y.ende) f['beginn'] = 'ausserhalb'
          return f
        },
        summary: () => `${timesSummary(this.plan)}, ab ${day(this.start)}`,
        body: () => html`<bt-wochenplan show="zeiten" .plan=${this.plan} .endTimes=${y.zeiten} .mealDays=${y.essenstage} .errors=${this.errors}></bt-wochenplan>
          <fv-feld label="Erster Betreuungstag" type="date" required .min=${y.beginn} .max=${y.ende} .value=${this.start}
            hint=${this.start === y.beginn ? 'Vorbelegt: erster Schultag' : 'Vorbelegt: heute'}
            .error=${this.errors['beginn'] ? `Der erste Betreuungstag muss im Schuljahr liegen (${day(y.beginn)} bis ${day(y.ende)}).` : ''}
            @input=${(e: Event) => (this.start = (e.target as HTMLInputElement).value)}></fv-feld>`,
      },
      {
        id: 'essen', title: 'Mittagessen', prefixes: [/^wochenplan\.[a-z]+\.essen$/],
        validate: () => planErrors(this.plan, this.offer, 'essen'),
        summary: () => mealsSummary(this.plan, this.offer),
        body: () => html`<bt-wochenplan show="essen" .plan=${this.plan} .endTimes=${y.zeiten} .mealDays=${y.essenstage} .errors=${this.errors}></bt-wochenplan>`,
        auto: () => !Object.keys(this.plan).some((wd) => y.essenstage.includes(wd)),
      },
      ...childSections(this),
    ]
  }
  async send() {
    await api.post(`/mittag/${encodeURIComponent(this.slug)}/anmeldungen`, {
      vorgang: this.key, webseite: this.trap || undefined, ...entryBody(this.entry), beginn: this.start, wochenplan: this.plan, datenschutz_fassung: this.year!.datenschutz?.fassung ?? 0,
    })
    this.done = true
  }
  private another() {
    this.done = false
    this.entry = newChild(this.entry)
    this.restart(['zeiten', 'essen', 'kontakt'])
  }
  view() {
    const y = this.year!
    if (this.done)
      return html`<h1>${y.bezeichnung}</h1><div class="result"><h2>Anmeldung eingegangen</h2>
          <p>Die Anmeldung für ${this.entry.kind.vorname} ist eingegangen. Sie erhalten eine Bestätigung per E-Mail. Die Betreuungsleitung prüft die Anmeldung und meldet sich.</p></div>
          <p class="buttons"><button type="button" class="primary" @click=${() => this.another()}>Weiteres Kind anmelden</button> <a href="/">Zur Übersicht</a></p>`
    if (!y.offen) return closed(y)
    return html`<h1>${y.bezeichnung}</h1>
      <p class="lead">Mittagsbetreuung anmelden${y.anmeldung_bis ? html` · Anmeldung bis ${instant(y.anmeldung_bis)}` : nothing}</p>
      ${y.hinweis ? html`<p class="hint">${y.hinweis}</p>` : nothing}
      ${y.hinweis_text?.inhalt ? html`<pre class="text">${y.hinweis_text.inhalt}</pre>` : nothing}
      <p class="hint">* Pflichtfeld</p>
      ${this.renderSections()}`
  }
}

interface BookingResult {
  buchungsnummer: string
  tage: string[]
  warteliste?: string[]
  vorlaeufig?: boolean
  bestaetigen_bis?: string
}

class BtHolidayForm extends Form {
  period: Holiday | null = null
  days: Day[] = []
  choice = new Map<string, string>()
  waitlist = false
  result: BookingResult | null = null
  full: string[] = []
  steps = ['Tage', 'Kind', 'Kontakte', 'Prüfen', 'Ergebnis']
  async load() {
    const s = encodeURIComponent(this.slug)
    ;[this.period, this.days] = await Promise.all([api.get<Holiday>(`/ferien/${s}`), api.get<Day[]>(`/ferien/${s}/tage`)])
  }
  hasData() {
    return !!this.period
  }
  private async send() {
    this.sending = true
    this.actionError = null
    this.requestUpdate()
    try {
      this.result = await api.post<BookingResult>(`/ferien/${encodeURIComponent(this.slug)}/buchungen`, {
        vorgang: this.key, webseite: this.trap || undefined, ...entryBody(this.entry),
        tage: [...this.choice].map(([tag, ende]) => ({ tag, ende })),
        warteliste: this.waitlist || undefined,
        datenschutz_fassung: this.period!.datenschutz?.fassung ?? 0,
      })
      this.go(4)
    } catch (e) {
      const err = asError(e)
      if (err instanceof ApiError && err.code === 'ausgebucht') {
        // Nothing was booked. Show the fresh availability and let the family choose again.
        this.full = (err.extra['tage'] as string[]) ?? []
        this.days = (err.extra['verfuegbarkeit'] as Day[]) ?? this.days
        for (const d of this.days) if (d.frei <= 0 && !this.waitlist) this.choice.delete(d.id)
        this.key = requestKey()
        this.actionError = err
        this.go(0)
        return
      }
      this.actionError = err
      this.errors = err.fields
      const s = stepOf(err.fields, [['tage', 0], ['kind', 1], ['kontakte', 2], ['bemerkung', 2]])
      if (s !== null) this.go(s)
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }
  private dropFull() {
    for (const d of this.days) if (d.frei <= 0) this.choice.delete(d.id)
  }
  private chosen() {
    return this.days.filter((d) => this.choice.has(d.id))
  }
  view() {
    const p = this.period!
    if (!p.offen && this.step < 4) {
      return html`<h1>${p.bezeichnung}</h1><fv-meldung>Die Anmeldung ist geschlossen.${p.anmeldung_bis ? ` Sie lief bis ${instant(p.anmeldung_bis)}.` : ''}</fv-meldung>`
    }
    const submit = (fn: () => void) => (e: Event) => {
      e.preventDefault()
      fn()
    }
    let body
    switch (this.step) {
      case 0:
        body = html`<form @submit=${submit(() => this.next(this.choice.size === 0 ? { tage: 'pflicht' } : {}))} novalidate>
          ${p.hinweis ? html`<p class="hint">${p.hinweis}</p>` : nothing}
          ${p.hinweis_text?.inhalt ? html`<pre class="text">${p.hinweis_text.inhalt}</pre>` : nothing}
          ${this.full.length ? html`<fv-meldung kind="fehler"><strong>Nicht gebucht.</strong> Inzwischen ausgebucht: ${this.full.map(weekdayDay).join(', ')}. Es wurde kein Tag gebucht. Bitte wählen Sie erneut.</fv-meldung>` : nothing}
          <bt-tageswahl .days=${this.days} .choice=${this.choice} ?waitlist=${p.warteliste && this.waitlist} .errors=${this.errors}></bt-tageswahl>
          ${p.warteliste
            ? html`<label class="check"><input type="checkbox" .checked=${this.waitlist} @change=${(e: Event) => { this.waitlist = (e.target as HTMLInputElement).checked; if (!this.waitlist) this.dropFull(); this.requestUpdate() }} />
                <span>Volle Tage auf die Warteliste setzen. Sonst wird bei einem vollen Tag nichts gebucht.</span></label>`
            : html`<p class="hint">Alle gewählten Tage werden zusammen gebucht. Ist ein Tag voll, wird keiner gebucht.</p>`}
          ${this.nav()}</form>`
        break
      case 1:
        body = html`<form @submit=${submit(() => this.next(missing(this.entry, 'kind')))} novalidate>
          <bt-kontakte section="kind" .data=${this.entry} .errors=${this.errors}></bt-kontakte>${this.nav()}</form>`
        break
      case 2:
        body = html`<form @submit=${submit(() => this.next(missing(this.entry, 'kontakte')))} novalidate>
          <bt-kontakte section="kontakte" .data=${this.entry} .errors=${this.errors}></bt-kontakte>${this.nav()}</form>`
        break
      case 3:
        body = html`<form @submit=${submit(() => {
          if (!this.consent) return this.next({ datenschutz: 'pflicht' })
          void this.send()
        })} novalidate>
          <h2>Bitte prüfen</h2>
          ${entrySummary(this.entry)}
          <h3>Tage</h3>
          <ul>${this.chosen().map((d) => html`<li>${weekdayDay(d.datum)}, Abholung ${this.choice.get(d.id)} Uhr${d.frei <= 0 ? ' (Warteliste)' : ''}</li>`)}</ul>
          ${this.privacy(p.datenschutz)}
          ${this.nav('Verbindlich buchen')}</form>`
        break
      default:
        body = html`<bt-ergebnis>
          <div class="result">
            <h2>${this.result!.vorlaeufig ? 'Bitte bestätigen' : this.result!.tage.length ? 'Zusage' : 'Auf der Warteliste'}</h2>
            <p>Buchungsnummer</p><p class="number">${this.result!.buchungsnummer}</p>
            ${this.result!.tage.length ? html`<p>Zugesagt: ${this.result!.tage.map(weekdayDay).join(', ')}</p>` : nothing}
            ${this.result!.warteliste?.length ? html`<p>Warteliste (noch keine Zusage): ${this.result!.warteliste.map(weekdayDay).join(', ')}</p>` : nothing}
            ${this.result!.vorlaeufig
              ? html`<p><strong>Die Plätze sind nur reserviert.</strong> Bitte bestätigen Sie die Buchung über den Link in der E-Mail bis ${instant(this.result!.bestaetigen_bis)}. Ohne Bestätigung verfallen die Plätze.</p>`
              : html`<p>Sie erhalten eine Bestätigung per E-Mail. Für Änderungen nennen Sie bitte die Buchungsnummer.</p>`}
          </div></bt-ergebnis>
          <p class="buttons"><button type="button" class="primary" @click=${() => { this.result = null; this.full = []; this.sibling(1); void this.reload() }}>Weiteres Kind buchen</button> <a href="/">Zur Übersicht</a></p>`
    }
    return html`<h1>${p.bezeichnung}</h1>
      <fv-schritte .steps=${this.steps} .current=${this.step}></fv-schritte>
      ${this.actionError && this.step < 4 && !onlyFieldErrors(this.actionError) && this.actionError.code !== 'ausgebucht'
        ? html`<fv-meldung kind="fehler">${pageMessage(this.actionError, { word: 'Die Buchung' })}</fv-meldung>`
        : nothing}
      ${body}`
  }
  render() {
    if (this.loading && !this.period) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return this.loadError()
    return this.view()
  }
}

/** bt-bestaetigen confirms a held booking. The token comes from the URL fragment; a mail scanner that
 * opens the link sends nothing, because confirming needs the click. */
class BtConfirm extends Page {
  token = location.hash.slice(1)
  result: BookingResult | null = null
  async load() {}
  view() {
    if (this.result)
      return html`<h1>Buchung bestätigt</h1><div class="result"><p>Buchungsnummer</p><p class="number">${this.result.buchungsnummer}</p>
        ${this.result.tage.length ? html`<p>Zugesagt: ${this.result.tage.map(weekdayDay).join(', ')}</p>` : nothing}
        ${this.result.warteliste?.length ? html`<p>Warteliste (noch keine Zusage): ${this.result.warteliste.map(weekdayDay).join(', ')}</p>` : nothing}
        <p>Sie erhalten eine Bestätigung per E-Mail.</p></div>`
    if (!this.token) return html`<h1>Buchung bestätigen</h1><fv-meldung kind="fehler">Der Link ist unvollständig. Bitte öffnen Sie den Link aus der E-Mail.</fv-meldung>`
    return html`<h1>Buchung bestätigen</h1>
      <p>Mit dem Klick wird Ihre Ferienbuchung verbindlich.</p>
      <p class="buttons"><button class="primary" ?disabled=${this.busy} @click=${() => this.act(async () => {
        try {
          this.result = await api.post<BookingResult>('/ferien/bestaetigung', { token: this.token })
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) throw new ApiError(404, e.code, 'Der Link ist ungültig. Bitte prüfen Sie, ob Sie den vollständigen Link aus der E-Mail geöffnet haben.')
          throw e
        }
      }, '', false)}>Buchung bestätigen</button></p>`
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

for (const [n, c] of [
  ['bt-start', BtStart], ['bt-liste', BtList], ['bt-mittag-formular', BtLunchForm], ['bt-ferien-formular', BtHolidayForm],
  ['fv-datenschutz', FvPrivacy], ['bt-ergebnis', class extends HTMLElement {}], ['bt-bestaetigen', BtConfirm],
] as const)
  customElements.define(n, c)

startPublic('Betreuung · Förderverein', [
  { path: '/', render: () => html`<bt-start></bt-start>` },
  { path: '/mittag', render: () => html`<bt-liste kind="mittag"></bt-liste>` },
  { path: '/mittag/:slug', render: (p) => html`<bt-mittag-formular .slug=${p.slug}></bt-mittag-formular>` },
  { path: '/ferien', render: () => html`<bt-liste kind="ferien"></bt-liste>` },
  { path: '/ferien/bestaetigen', render: () => html`<bt-bestaetigen></bt-bestaetigen>` },
  { path: '/ferien/:slug', render: (p) => html`<bt-ferien-formular .slug=${p.slug}></bt-ferien-formular>` },
  { path: '/datenschutz', render: () => html`<fv-datenschutz></fv-datenschutz>` },
])
