import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, requestKey, ApiError } from '../../ui/src/api'
import { Page, startPublic, asError, stepOf, trapField, onlyFieldErrors } from '../../ui/src/page'
import { day, instant, weekdayDay } from '../../ui/src/format'
import { emptyEntry, entryBody, entrySummary, missing, type Entry } from './entry'
import { planSummary, type Plan, type Day } from './plan'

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

class BtLunchForm extends Form {
  year: Year | null = null
  plan: Plan = {}
  start = ''
  steps = ['Kind', 'Kontakte', 'Wochenplan', 'Prüfen', 'Eingang']
  async load() {
    this.year = await api.get<Year>(`/mittag/${encodeURIComponent(this.slug)}`)
    if (!this.start) this.start = this.year.beginn
  }
  hasData() {
    return !!this.year
  }
  private async send() {
    this.sending = true
    this.actionError = null
    this.requestUpdate()
    try {
      await api.post(`/mittag/${encodeURIComponent(this.slug)}/anmeldungen`, {
        vorgang: this.key, webseite: this.trap || undefined, ...entryBody(this.entry), beginn: this.start, wochenplan: this.plan, datenschutz_fassung: this.year!.datenschutz?.fassung ?? 0,
      })
      this.go(4)
    } catch (e) {
      const err = asError(e)
      this.actionError = err
      this.errors = err.fields
      const s = stepOf(err.fields, [['kind', 0], ['kontakte', 1], ['bemerkung', 1], ['wochenplan', 2], ['beginn', 2]])
      if (s !== null) this.go(s)
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }
  view() {
    const y = this.year!
    if (!y.offen && this.step < 4) {
      return html`<h1>${y.bezeichnung}</h1><fv-meldung>Die Anmeldung ist geschlossen.${y.anmeldung_bis ? ` Sie lief bis ${instant(y.anmeldung_bis)}.` : ''}</fv-meldung>`
    }
    const submit = (fn: () => void) => (e: Event) => {
      e.preventDefault()
      fn()
    }
    let body
    switch (this.step) {
      case 0:
        body = html`<form @submit=${submit(() => this.next(missing(this.entry, 'kind')))} novalidate>
          ${y.hinweis ? html`<p class="hint">${y.hinweis}</p>` : nothing}
          ${y.hinweis_text?.inhalt ? html`<pre class="text">${y.hinweis_text.inhalt}</pre>` : nothing}
          <bt-kontakte section="kind" .data=${this.entry} .errors=${this.errors}></bt-kontakte>${this.nav()}</form>`
        break
      case 1:
        body = html`<form @submit=${submit(() => this.next(missing(this.entry, 'kontakte')))} novalidate>
          <bt-kontakte section="kontakte" .data=${this.entry} .errors=${this.errors}></bt-kontakte>${this.nav()}</form>`
        break
      case 2:
        body = html`<form @submit=${submit(() => {
          const f: Record<string, string> = {}
          if (Object.keys(this.plan).length === 0) f['wochenplan'] = 'pflicht'
          for (const [wd, d] of Object.entries(this.plan)) if (y.essenstage.includes(wd) && !d.essen) f[`wochenplan.${wd}.essen`] = 'pflicht'
          if (!this.start || this.start < y.beginn || this.start > y.ende) f['beginn'] = 'ausserhalb'
          this.next(f)
        })} novalidate>
          <fv-feld label="Erster Betreuungstag" type="date" required .min=${y.beginn} .max=${y.ende} .value=${this.start}
            .error=${this.errors['beginn'] ? 'Bitte ein Datum im Schuljahr wählen.' : ''} @input=${(e: Event) => (this.start = (e.target as HTMLInputElement).value)}></fv-feld>
          <bt-wochenplan .plan=${this.plan} .endTimes=${y.zeiten} .mealDays=${y.essenstage} .errors=${this.errors}></bt-wochenplan>${this.nav()}</form>`
        break
      case 3:
        body = html`<form @submit=${submit(() => {
          if (!this.consent) return this.next({ datenschutz: 'pflicht' })
          void this.send()
        })} novalidate>
          <h2>Bitte prüfen</h2>
          ${entrySummary(this.entry)}
          <h3>Ab ${day(this.start)}</h3>
          ${planSummary(this.plan, y.essenstage)}
          ${this.privacy(y.datenschutz)}
          ${this.nav('Verbindlich anmelden')}</form>`
        break
      default:
        body = html`<div class="result"><h2>Anmeldung eingegangen</h2>
          <p>Die Anmeldung für ${this.entry.kind.vorname} ist eingegangen. Sie erhalten eine Bestätigung per E-Mail. Die Betreuungsleitung prüft die Anmeldung und meldet sich.</p></div>
          <p class="buttons"><button type="button" class="primary" @click=${() => this.sibling(0)}>Weiteres Kind anmelden</button> <a href="/">Zur Übersicht</a></p>`
    }
    return html`<h1>${y.bezeichnung}</h1>
      <fv-schritte .steps=${this.steps} .current=${this.step}></fv-schritte>
      ${this.actionError && this.step < 4 && !onlyFieldErrors(this.actionError) ? html`<fv-meldung kind="fehler">${this.actionError.message}</fv-meldung>` : nothing}
      ${body}`
  }
  render() {
    if (this.loading && !this.year) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return html`<fv-meldung kind="fehler">${this.error.message}</fv-meldung>`
    return this.view()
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
        ? html`<fv-meldung kind="fehler">${this.actionError.message} ${this.actionError.code === 'stoerung' ? 'Sie können erneut senden: Die Buchung wird nicht doppelt angelegt.' : ''}</fv-meldung>`
        : nothing}
      ${body}`
  }
  render() {
    if (this.loading && !this.period) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return html`<fv-meldung kind="fehler">${this.error.message}</fv-meldung>`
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
