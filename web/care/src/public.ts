import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, requestKey, ApiError } from '../../ui/src/api'
import { Page, startPublic } from '../../ui/src/page'
import { SectionForm, type SectionDef } from '../../ui/src/sections'
import { navigate } from '../../ui/src/router'
import { day, instant, today, weekdayDay } from '../../ui/src/format'
import { contactSummary, emptyEntry, entryBody, missing, type Entry } from './entry'
import { choiceErrors, choiceSummary, commonPick, euro, homeworkSummary, mealsSummary, planErrors, quote, quoteText, shortDay, timesSummary, type Choice, type Offer, type Plan, type Pricing, type Day } from './plan'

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
  hausaufgaben_tage: string[]
  preise: Pricing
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
  /** member is the answer to "Mitglied im Förderverein?"; null until chosen. Only asked when the year has tariffs. */
  member: boolean | null = null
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
  private get priced() {
    return this.year!.preise.tarife.length > 0
  }
  /** tariffLine is the sticky line under the plan: the tariff and the monthly amount, updated with each click. */
  private tariffLine(): string | undefined {
    if (!this.priced) return undefined
    if (!Object.values(this.plan).some((d) => d.ende)) return 'Noch kein Tag gewählt'
    const q = quote(this.plan, this.year!.preise, this.member ?? true)
    if (!q) return 'Kein Tarif passt zu dieser Auswahl'
    return `${quoteText(q)}${this.member === null && this.year!.preise.aufpreis_nichtmitglied_cent ? ' (Mitgliedspreis)' : ''}`
  }
  sections(): SectionDef[] {
    const y = this.year!
    const pricing = y.preise
    return [
      {
        id: 'zeiten', title: 'Betreuungstage und Zeiten', prefixes: [/^wochenplan(\.[a-z]+\.(ende|hausaufgaben))?$/, 'beginn', 'mitglied'],
        validate: () => {
          const f = planErrors(this.plan, this.offer, 'zeiten')
          if (!this.start || this.start < y.beginn || this.start > y.ende) f['beginn'] = 'ausserhalb'
          if (this.priced && this.member === null) f['mitglied'] = 'pflicht'
          if (!f['wochenplan'] && quote(this.plan, pricing, true) === null) f['wochenplan'] = 'kein_tarif'
          return f
        },
        summary: () => {
          const q = quote(this.plan, pricing, this.member ?? true)
          return [`${timesSummary(this.plan)}, ab ${day(this.start)}`, homeworkSummary(this.plan), q ? `Tarif ${q.name}` : ''].filter(Boolean).join(' · ')
        },
        status: this.priced ? () => this.tariffLine()! : undefined,
        body: () => html`<bt-wochenplan show="zeiten" .plan=${this.plan} .endTimes=${y.zeiten} .mealDays=${y.essenstage} .homeworkDays=${y.hausaufgaben_tage} .pricing=${pricing} .errors=${this.errors}
            @plan-change=${() => this.requestUpdate()}></bt-wochenplan>
          <fv-feld label="Erster Betreuungstag" type="date" required .min=${y.beginn} .max=${y.ende} .value=${this.start}
            hint=${this.start === y.beginn ? 'Vorbelegt: erster Schultag' : 'Vorbelegt: heute'}
            .error=${this.errors['beginn'] ? `Der erste Betreuungstag muss im Schuljahr liegen (${day(y.beginn)} bis ${day(y.ende)}).` : ''}
            @input=${(e: Event) => (this.start = (e.target as HTMLInputElement).value)}></fv-feld>
          ${this.priced
            ? html`<fv-chips label="Mitglied im Förderverein?" required .value=${this.member === null ? '' : this.member ? 'ja' : 'nein'}
                .options=${[{ value: 'ja', label: 'Ja' }, { value: 'nein', label: 'Nein' }]}
                .hint=${pricing.aufpreis_nichtmitglied_cent ? `Nichtmitglieder zahlen ${euro(pricing.aufpreis_nichtmitglied_cent)} mehr im Monat.` : ''}
                .error=${this.errors['mitglied'] ? 'Bitte Ja oder Nein wählen.' : ''}
                @change=${(e: Event) => { this.member = (e.currentTarget as HTMLElement & { value: string }).value === 'ja'; this.requestUpdate() }}></fv-chips>`
            : nothing}`,
      },
      {
        id: 'essen', title: 'Mittagessen', prefixes: [/^wochenplan\.[a-z]+\.essen$/],
        validate: () => planErrors(this.plan, this.offer, 'essen'),
        summary: () => {
          const q = quote(this.plan, pricing, this.member ?? true)
          return [mealsSummary(this.plan, this.offer), q ? quoteText(q) : ''].filter(Boolean).join(' · ')
        },
        status: this.priced ? () => this.tariffLine()! : undefined,
        body: () => html`<bt-wochenplan show="essen" .plan=${this.plan} .endTimes=${y.zeiten} .mealDays=${y.essenstage} .homeworkDays=${y.hausaufgaben_tage} .pricing=${pricing} .errors=${this.errors}
          @plan-change=${() => this.requestUpdate()}></bt-wochenplan>`,
        auto: () => !Object.keys(this.plan).some((wd) => y.essenstage.includes(wd)),
      },
      ...childSections(this),
    ]
  }
  async send() {
    await api.post(`/mittag/${encodeURIComponent(this.slug)}/anmeldungen`, {
      vorgang: this.key, webseite: this.trap || undefined, ...entryBody(this.entry), beginn: this.start, wochenplan: this.plan,
      mitglied: this.priced ? this.member : undefined, datenschutz_fassung: this.year!.datenschutz?.fassung ?? 0,
    })
    this.sent = quote(this.plan, this.year!.preise, this.member ?? true) ?? null
    this.done = true
  }
  /** sent is the quote at sending, for the result page. */
  private sent: ReturnType<typeof quote> | null = null
  private another() {
    this.done = false
    this.entry = newChild(this.entry)
    this.restart(['zeiten', 'essen', 'kontakt'])
  }
  view() {
    const y = this.year!
    if (this.done)
      return html`<h1>${y.bezeichnung}</h1><div class="result"><h2>Anmeldung eingegangen</h2>
          <p>Die Anmeldung für ${this.entry.kind.vorname} ist eingegangen. Sie erhalten eine Bestätigung per E-Mail. Die Betreuungsleitung prüft die Anmeldung und meldet sich.</p>
          ${this.sent ? html`<p>${quoteText(this.sent)}. Die Beträge sind eine Information, abgerechnet wird außerhalb dieses Formulars.</p>` : nothing}</div>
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

const berlinTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })

class BtHolidayForm extends SectionForm {
  static properties = { slug: {} }
  declare slug: string
  period: Holiday | null = null
  days: Day[] = []
  choice: Choice = new Map()
  waitlist = false
  entry: Entry = emptyEntry()
  result: BookingResult | null = null
  word = 'Die Buchung'
  submitLabel = 'Verbindlich buchen'
  /** asOf is the time of the last fetch of free places; stale is true when the last refresh failed. */
  asOf = ''
  stale = false
  notice = ''
  changed = new Set<string>()
  private timer = 0
  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.open === 'tage' && !this.result) void this.refresh()
  }
  connectedCallback() {
    super.connectedCallback()
    // Free places change while parents fill in the form: refresh every minute while the days are open (B8).
    this.timer = window.setInterval(() => this.onVisible(), 60_000)
    document.addEventListener('visibilitychange', this.onVisible)
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    clearInterval(this.timer)
    document.removeEventListener('visibilitychange', this.onVisible)
  }
  async load() {
    const s = encodeURIComponent(this.slug)
    ;[this.period, this.days] = await Promise.all([api.get<Holiday>(`/ferien/${s}`), api.get<Day[]>(`/ferien/${s}/tage`)])
    this.asOf = berlinTime.format(new Date())
  }
  hasData() {
    return !!this.period
  }
  privacyText() {
    return this.period?.datenschutz
  }
  private get onWaitlist() {
    return !!this.period?.warteliste && this.waitlist
  }
  /** refresh loads the free places again. A failure keeps the old numbers and says so. */
  async refresh() {
    let days: Day[]
    try {
      days = await api.get<Day[]>(`/ferien/${encodeURIComponent(this.slug)}/tage`)
    } catch {
      this.stale = true
      this.requestUpdate()
      return
    }
    this.stale = false
    this.asOf = berlinTime.format(new Date())
    this.useDays(days)
  }
  /** useDays takes fresh numbers. A chosen day that is full now leaves the choice, unless the waitlist is on. */
  private useDays(days: Day[]) {
    const before = new Map(this.days.map((d) => [d.id, d.frei]))
    this.changed = new Set(days.filter((d) => before.has(d.id) && before.get(d.id) !== d.frei).map((d) => d.id))
    this.days = days
    const dropped = this.onWaitlist ? [] : days.filter((d) => d.frei <= 0 && this.choice.has(d.id))
    for (const d of dropped) this.choice.delete(d.id)
    // A day the staff removed cannot be booked.
    for (const id of [...this.choice.keys()]) if (!days.some((d) => d.id === id)) this.choice.delete(id)
    // A pickup time the staff removed must be chosen again, or the server refuses the booking.
    let retimed = false
    for (const d of days) {
      const t = this.choice.get(d.id)
      if (t && !d.zeiten.includes(t)) { this.choice.set(d.id, ''); retimed = true }
    }
    if (retimed && this.states['tage'] === 'fertig') this.mark('tage', 'Eine Abholzeit gibt es nicht mehr. Bitte neu wählen.')
    this.choice = new Map(this.choice)
    if (dropped.length) {
      const names = dropped.map((d) => shortDay(d.datum)).join(', ')
      this.notice = `${names} ${dropped.length === 1 ? 'ist' : 'sind'} inzwischen voll und wurde${dropped.length === 1 ? '' : 'n'} aus Ihrer Auswahl genommen.`
      if (this.states['tage'] === 'fertig') this.mark('tage', this.notice)
    }
    this.requestUpdate()
  }
  /** clearChoice uses a new Map so the grid sees the change, and moves the focus to the grid, because the button goes away. */
  private async clearChoice() {
    this.choice = new Map()
    this.requestUpdate()
    await this.updateComplete
    await new Promise((r) => requestAnimationFrame(r))
    this.querySelector<HTMLElement>('bt-tageswahl input:not(:disabled)')?.focus()
  }
  async beforeFinal() {
    await this.refresh()
  }
  private status(): string {
    const chosen = this.days.filter((d) => this.choice.has(d.id))
    if (chosen.length === 0) return 'Noch kein Tag gewählt'
    const wait = chosen.filter((d) => d.frei <= 0).length
    const n = (k: number) => `${k} ${k === 1 ? 'Tag' : 'Tage'}`
    const count = wait ? `${n(chosen.length - wait)}, ${n(wait)} Warteliste` : `${n(chosen.length)} gewählt`
    const t = commonPick(this.choice)
    const all = [...this.choice.values()].every(Boolean)
    return `${count} · ${t && all ? `Abholung ${t}` : all ? 'Abholung je Tag' : 'Abholung fehlt'}`
  }
  sections(): SectionDef[] {
    const p = this.period!
    return [
      {
        id: 'tage', title: 'Tage und Abholzeit', prefixes: ['tage', 'warteliste'],
        validate: () => choiceErrors(this.choice),
        summary: () => `${choiceSummary(this.choice, this.days)}${this.days.some((d) => this.choice.has(d.id) && d.frei <= 0) ? ' (volle Tage auf der Warteliste)' : ''}`,
        status: () => this.status(),
        body: () => html`<p class="as-of-line"><span>Freie Plätze: Stand ${this.asOf} Uhr${this.stale ? ', Aktualisierung nicht möglich' : ' (wird laufend aktualisiert)'}</span>
            ${this.choice.size ? html`<button type="button" class="link" @click=${() => this.clearChoice()}>Auswahl leeren</button>` : nothing}</p>
          ${this.notice && this.reasons['tage'] !== this.notice ? html`<fv-meldung>${this.notice}</fv-meldung>` : nothing}
          <bt-tageswahl .days=${this.days} .choice=${this.choice} ?waitlist=${this.onWaitlist} .errors=${this.errors} .changed=${this.changed}
            @choice-change=${() => { this.notice = ''; this.requestUpdate() }}></bt-tageswahl>
          ${p.warteliste
            ? html`<label class="check"><input type="checkbox" .checked=${this.waitlist} @change=${(e: Event) => {
                this.waitlist = (e.target as HTMLInputElement).checked
                if (!this.waitlist) for (const d of this.days) if (d.frei <= 0) this.choice.delete(d.id)
                this.requestUpdate()
              }} /><span>Volle Tage auf die Warteliste setzen. Sonst wird bei einem vollen Tag nichts gebucht.</span></label>`
            : nothing}
          <p class="hint">Alle gewählten Tage werden zusammen gebucht. Ist ein Tag voll, wird keiner gebucht.</p>`,
      },
      ...childSections(this),
    ]
  }
  finalNote() {
    return this.period?.bestaetigung_per_link
      ? html`<p><strong>Nach dem Senden erhalten Sie eine E-Mail. Die Plätze sind erst mit Ihrem Klick auf den Link darin gebucht.</strong></p>`
      : nothing
  }
  async send() {
    this.result = await api.post<BookingResult>(`/ferien/${encodeURIComponent(this.slug)}/buchungen`, {
      vorgang: this.key, webseite: this.trap || undefined, ...entryBody(this.entry),
      tage: [...this.choice].map(([tag, ende]) => ({ tag, ende })),
      warteliste: this.waitlist || undefined,
      datenschutz_fassung: this.period!.datenschutz?.fassung ?? 0,
    })
  }
  applyServerError(err: ApiError) {
    if (err.code !== 'ausgebucht') return super.applyServerError(err)
    // Nothing was booked. Show the fresh numbers and let the family choose again with a new request key.
    const full = (err.extra['tage'] as string[]) ?? []
    this.actionError = null
    this.notice = ''
    const days = (err.extra['verfuegbarkeit'] as Day[]) ?? this.days
    this.days = days
    if (!this.onWaitlist) for (const d of days) if (d.frei <= 0) this.choice.delete(d.id)
    this.key = requestKey()
    this.mark('tage', `Nicht gebucht. Inzwischen voll: ${full.map(shortDay).join(', ')}. Es wurde kein Tag gebucht. Bitte wählen Sie neu.`)
    this.edit('tage')
  }
  private another() {
    this.result = null
    this.entry = newChild(this.entry)
    this.restart(['tage', 'kontakt'])
    void this.refresh()
  }
  view() {
    const p = this.period!
    const r = this.result
    if (r)
      return html`<h1>${p.bezeichnung}</h1><bt-ergebnis>
          <div class="result">
            <h2>${r.vorlaeufig ? 'Bitte bestätigen' : r.tage.length ? 'Zusage' : 'Auf der Warteliste'}</h2>
            <p>Buchungsnummer</p><p class="number">${r.buchungsnummer}</p>
            ${r.tage.length ? html`<p>Zugesagt: ${r.tage.map(weekdayDay).join(', ')}</p>` : nothing}
            ${r.warteliste?.length ? html`<p>Warteliste (noch keine Zusage): ${r.warteliste.map(weekdayDay).join(', ')}</p>` : nothing}
            ${r.vorlaeufig
              ? html`<p><strong>Die Plätze sind nur reserviert.</strong> Bitte bestätigen Sie die Buchung über den Link in der E-Mail bis ${instant(r.bestaetigen_bis)}. Ohne Bestätigung verfallen die Plätze.</p>`
              : html`<p>Sie erhalten eine Bestätigung per E-Mail. Für Änderungen nennen Sie bitte die Buchungsnummer.</p>`}
          </div></bt-ergebnis>
          <p class="buttons"><button type="button" class="primary" @click=${() => this.another()}>Weiteres Kind buchen</button> <a href="/">Zur Übersicht</a></p>`
    if (!p.offen) return closed(p)
    return html`<h1>${p.bezeichnung}</h1>
      <p class="lead">Ferienbetreuung buchen${p.anmeldung_bis ? html` · Anmeldung bis ${instant(p.anmeldung_bis)}` : nothing}</p>
      ${p.hinweis ? html`<p class="hint">${p.hinweis}</p>` : nothing}
      ${p.hinweis_text?.inhalt ? html`<pre class="text">${p.hinweis_text.inhalt}</pre>` : nothing}
      <p class="hint">* Pflichtfeld</p>
      ${this.renderSections()}`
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
