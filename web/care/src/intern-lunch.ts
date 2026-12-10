// Internal lunch pages: school years, registrations, day list and meal counts.

import { html, nothing } from 'lit'
import { api, query } from '../../ui/src/api'
import { Page, stamp } from '../../ui/src/page'
import { day, instant, today, weekdays, weekdayDay, localInput, fromLocalInput } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import type { Column } from '../../ui/src/elements'
import { confirmDialog } from '../../ui/src/feedback'
import { emptyEntry, entryBody, entrySummary, type Entry } from './entry'
import { planSummary, mealLabel, type Plan } from './plan'
import { isLead, loadGroups, reminderFields, type Group, type Reminder, statusButtons, statusLabel, windowText, val, type Year } from './common'
import { keyed } from 'lit/directives/keyed.js'
import { crumbs, toolbar, searchField, filterChips, queryState, writeQuery, debounce, badge } from '../../ui/src/list'
import { childMatch, yearTabs, periodBadge } from './common'

const regStatus: Record<string, string> = { eingegangen: 'eingegangen', uebernommen: 'übernommen', abgelehnt: 'abgelehnt', beendet: 'beendet' }
const regLabel: Record<string, string> = { eingegangen: 'Eingegangen', uebernommen: 'Übernommen', abgelehnt: 'Abgelehnt', beendet: 'Beendet' }
const regBadge = (s: string) => badge(s, regLabel[s] ?? s)

export class BtSchoolYears extends Page {
  years: Year[] = []
  form = { kennung: '', bezeichnung: '', beginn: '', ende: '' }
  async load() {
    this.years = await api.get<Year[]>('/internal/lunch/school-years')
  }
  hasData() {
    return this.years.length > 0
  }
  private openCreate() {
    this.form = { kennung: '', bezeichnung: '', beginn: '', ende: '' }
    this.formKey++
    this.openDialog('neu')
  }
  formKey = 0
  view() {
    return html`<div class="page-head"><h1>Mittagsbetreuung</h1>
        ${isLead() ? html`<p class="buttons"><button type="button" class="primary" @click=${() => this.openCreate()}>Neues Schuljahr</button></p>` : nothing}</div>
      <fv-tabelle label="Schuljahre" empty="Noch kein Schuljahr." .rowKey=${(y: Year) => y.id} .rowHref=${(y: Year) => `/internal/lunch/${y.kennung}`} .columns=${[
        { key: 'bezeichnung', label: 'Schuljahr' },
        { key: 'beginn', label: 'Zeitraum', value: (y: Year) => `${day(y.beginn)} bis ${day(y.ende)}`, sortValue: (y: Year) => y.beginn },
        { key: 'status', label: 'Status', render: (y: Year) => periodBadge(y.status), value: (y: Year) => statusLabel[y.status] ?? y.status },
        { key: 'x', label: '', sort: false, render: (y: Year) => html`<span class="row-actions"><a href=${`/internal/lunch/${y.kennung}/day/${today()}`}>Tagesliste</a> <a href=${`/internal/lunch/${y.kennung}/registrations`}>Anmeldungen</a></span>` },
      ] as Column<Year>[]} .rows=${this.years}></fv-tabelle>
      <fv-dialog id="neu" heading="Neues Schuljahr">${keyed(this.formKey, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.create() }}>
        <fv-feld label="Kennung" required hint="zum Beispiel 2027-28. Teil des Links zum Formular." .error=${this.fe('kennung')} @input=${(e: Event) => (this.form.kennung = val(e))}></fv-feld>
        <fv-feld label="Bezeichnung" required hint="Schuljahr 2027/28" .error=${this.fe('bezeichnung')} @input=${(e: Event) => (this.form.bezeichnung = val(e))}></fv-feld>
        <fv-feld label="Erster Schultag" type="date" required .error=${this.fe('beginn')} @input=${(e: Event) => (this.form.beginn = val(e))}></fv-feld>
        <fv-feld label="Letzter Schultag" type="date" required .error=${this.fe('ende')} @input=${(e: Event) => (this.form.ende = val(e))}></fv-feld>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Schuljahr anlegen</button>
          <button type="button" @click=${() => this.closeDialog('neu')}>Abbrechen</button></p>
      </form>`)}</fv-dialog>`
  }
  private async create() {
    let slug = ''
    const ok = await this.act(async () => {
      slug = (await api.post<Year>('/internal/lunch/school-years', this.form)).kennung
    }, '', false)
    if (ok) navigate(`/internal/lunch/${slug}`)
  }
}

export class BtSchoolYear extends Page {
  static properties = { slug: {} }
  declare slug: string
  y: Year | null = null
  f: Record<string, string> = {}
  times: Record<string, string> = {}
  mealDays = new Set<string>()
  groups: Group[] = []
  reminder: Reminder = { zielgruppe: '', tage_vorher: 3 }
  async load() {
    this.y = await api.get<Year>(`/internal/lunch/school-years/${this.slug}`)
    const y = this.y
    this.reminder = { zielgruppe: y.erinnerung.zielgruppe, tage_vorher: y.erinnerung.tage_vorher || 3 }
    if (isLead()) this.groups = await loadGroups()
    this.f = { bezeichnung: y.bezeichnung, beginn: y.beginn, ende: y.ende, von: localInput(y.anmeldung_von), bis: localInput(y.anmeldung_bis), hinweis: y.hinweis, schliesstage: y.schliesstage.join(', ') }
    this.times = Object.fromEntries(weekdays.map(([wd]) => [wd, (y.zeiten_je_tag[wd] ?? []).join(', ')]))
    this.mealDays = new Set(y.essenstage)
  }
  hasData() {
    return !!this.y
  }
  private save() {
    const ends: Record<string, string[]> = {}
    for (const [wd] of weekdays) {
      const t = this.times[wd].split(/[ ,;]+/).map((s) => s.trim()).filter(Boolean)
      if (t.length) ends[wd] = t
    }
    return this.act(() => api.patch(`/internal/lunch/school-years/${this.y!.id}`, {
      bezeichnung: this.f.bezeichnung, beginn: this.f.beginn, ende: this.f.ende, hinweis: this.f.hinweis,
      anmeldung_von: fromLocalInput(this.f.von), anmeldung_bis: fromLocalInput(this.f.bis), zeiten_je_tag: ends, essenstage: [...this.mealDays], erinnerung: this.reminder,
      schliesstage: this.f.schliesstage.split(/[ ,;]+/).map((s) => s.trim()).filter(Boolean),
    }), 'Gespeichert.')
  }
  view() {
    const y = this.y!
    const lead = isLead() && y.status !== 'archiviert'
    const inp = (k: string) => (e: Event) => (this.f[k] = val(e))
    return html`<h1>${y.bezeichnung}</h1>
      <p>Status: <strong>${statusLabel[y.status]}</strong> · Anmeldung: ${windowText(y)} · <a href=${`/mittag/${y.kennung}`}>öffentliches Formular</a></p>
      ${statusButtons(y.status, (to) => this.act(() => api.post(`/internal/lunch/school-years/${y.id}/status`, { status: to }), 'Status geändert.'))}
      <p class="buttons no-print">
        <a class="button" href=${`/internal/lunch/${y.kennung}/registrations`}>Anmeldungen</a>
        <a class="button" href=${`/internal/lunch/${y.kennung}/day/${today()}`}>Tagesliste</a>
        <a class="button" href=${`/internal/lunch/${y.kennung}/meals/${today()}`}>Essensmengen</a>
      </p>
      ${lead
        ? html`<h2>Einstellungen</h2>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
            <fv-feld label="Bezeichnung" required .value=${this.f.bezeichnung} .error=${this.fe('bezeichnung')} @input=${inp('bezeichnung')}></fv-feld>
            <div class="row">
              <fv-feld label="Erster Schultag" type="date" .value=${this.f.beginn} .error=${this.fe('beginn')} @input=${inp('beginn')}></fv-feld>
              <fv-feld label="Letzter Schultag" type="date" .value=${this.f.ende} .error=${this.fe('ende')} @input=${inp('ende')}></fv-feld>
            </div>
            <div class="row">
              <fv-feld label="Anmeldung ab" type="datetime-local" .value=${this.f.von} @input=${inp('von')}></fv-feld>
              <fv-feld label="Anmeldung bis" type="datetime-local" .value=${this.f.bis} .error=${this.fe('anmeldung_bis')} @input=${inp('bis')}></fv-feld>
            </div>
            <fieldset><legend>Endzeiten je Wochentag und Essenstage</legend>
              ${weekdays.map(([wd, name]) => html`<div class="row">
                <fv-feld label=${`${name}: Endzeiten`} hint="durch Komma getrennt, z. B. 13:00, 14:00, 16:00" .value=${this.times[wd]} @input=${(e: Event) => (this.times[wd] = val(e))}></fv-feld>
                <label class="check"><input type="checkbox" .checked=${this.mealDays.has(wd)} @change=${(e: Event) => ((e.target as HTMLInputElement).checked ? this.mealDays.add(wd) : this.mealDays.delete(wd))} /><span>Mittagessen am ${name}</span></label>
              </div>`)}
              ${this.fe('zeiten_je_tag') ? html`<p class="error-text">Bitte Zeiten im Format HH:MM angeben.</p>` : nothing}
            </fieldset>
            <fv-feld label="Hinweis" type="textarea" .value=${this.f.hinweis} @input=${inp('hinweis')}></fv-feld>
            <fv-feld label="Schließtage" hint="Tage ohne Betreuung und ohne Essen, z. B. 2027-05-07, 2027-05-28" .value=${this.f.schliesstage} .error=${this.fe('schliesstage')} @input=${inp('schliesstage')}></fv-feld>
            ${reminderFields(this.reminder, this.groups, (k) => this.fe(k))}
            <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p>
          </form>`
        : html`<dl class="details"><dt>Zeitraum</dt><dd>${day(y.beginn)} bis ${day(y.ende)}</dd>
            ${weekdays.map(([wd, name]) => html`<dt>${name}</dt><dd>${(y.zeiten_je_tag[wd] ?? []).join(', ') || 'keine Betreuung'}${y.essenstage.includes(wd) ? ', mit Essen' : ''}</dd>`)}</dl>`}`
  }
}

interface RegRow {
  id: string
  vorname: string
  nachname: string
  klasse: string
  kontakt: string
  email: string
  telefon: string
  status: string
  beginn: string
  beendet_zum?: string
  aktueller_plan?: { gueltig_ab: string; wochenplan: Plan }
  eingang: string
}

export class BtRegistrations extends Page {
  static properties = { slug: {} }
  declare slug: string
  y: Year | null = null
  rows: RegRow[] = []
  defaults = { status: '', suche: '', sortierung: 'nachname', wochentag: '', ende: '', datum: today() }
  q = queryState(this.defaults)
  /** firstStatus is the preset filter: "eingegangen" when there are new ones, else "uebernommen". */
  firstStatus = ''
  more = !!(this.q.wochentag || this.q.ende || this.q.datum !== this.defaults.datum)
  private typed = debounce((v: string) => this.set({ suche: v }))
  async load() {
    const server = { wochentag: this.q.wochentag, ende: this.q.ende, datum: this.q.datum }
    ;[this.y, this.rows] = await Promise.all([
      api.get<Year>(`/internal/lunch/school-years/${this.slug}`),
      api.get<RegRow[]>(`/internal/lunch/school-years/${this.slug}/registrations${query(server)}`),
    ])
    this.firstStatus = this.rows.some((r) => r.status === 'eingegangen') ? 'eingegangen' : 'uebernommen'
    if (!this.q.status) this.q.status = this.firstStatus
  }
  hasData() {
    return !!this.y
  }
  private set(change: Partial<typeof this.q>, server = false) {
    Object.assign(this.q, change)
    writeQuery(this.q, { ...this.defaults, status: this.firstStatus })
    if (server) void this.reload()
    else this.requestUpdate()
  }
  private shown() {
    return this.rows.filter((r) => (this.q.status === 'alle' || r.status === this.q.status) && childMatch(r, this.q.suche))
  }
  view() {
    const y = this.y!
    const set = (k: 'wochentag' | 'ende' | 'datum') => (e: Event) => this.set({ [k]: val(e) }, true)
    const planText = (r: RegRow) =>
      r.aktueller_plan ? weekdays.filter(([wd]) => r.aktueller_plan!.wochenplan[wd]).map(([wd, n]) => `${n.slice(0, 2)} ${r.aktueller_plan!.wochenplan[wd].ende}`).join(', ') : ''
    const count = (s: string) => this.rows.filter((r) => r.status === s).length
    const rows = this.shown()
    const filtered = this.q.suche || this.q.status !== this.firstStatus || this.more
    const times = [...new Set(Object.values(y.zeiten_je_tag).flat())].sort()
    const exportQuery = { schuljahr: this.slug, kind: this.q.suche, status: this.q.status === 'alle' ? '' : this.q.status, wochentag: this.q.wochentag, ende: this.q.ende, datum: this.q.datum }
    return html`${crumbs([{ label: 'Mittag', href: '/internal/lunch' }, { label: y.bezeichnung, href: `/internal/lunch/${y.kennung}` }, { label: 'Anmeldungen' }])}
      <div class="page-head"><h1>Anmeldungen</h1>
        ${y.status !== 'archiviert' ? html`<p class="buttons"><a class="button primary" href=${`/internal/lunch/${this.slug}/registrations/new`}>Anmeldung erfassen</a></p>` : nothing}</div>
      ${yearTabs(this.slug, count('eingegangen'))}
      ${toolbar(
        html`${searchField('Kind suchen', this.q.suche, (v) => this.typed(v))}
          ${filterChips('Status', 'status', [
            ...['eingegangen', 'uebernommen', 'abgelehnt', 'beendet'].map((s) => ({ value: s, label: regLabel[s], count: count(s) })),
            { value: 'alle', label: 'Alle', count: this.rows.length },
          ], this.q.status, (v) => this.set({ status: v }))}
          <button type="button" class="link no-print" aria-expanded=${this.more ? 'true' : 'false'} @click=${() => { this.more = !this.more; this.requestUpdate() }}>Weitere Filter</button>
          ${filtered ? html`<button type="button" class="link reset no-print" @click=${() => { this.more = false; this.set({ ...this.defaults, status: this.firstStatus }, true) }}>Filter zurücksetzen</button>` : nothing}`,
        `${rows.length} ${rows.length === 1 ? 'Eintrag' : 'Einträge'}`,
        html`<button type="button" class="no-print" @click=${() => window.print()}>Drucken</button>
          ${isLead() ? html`<a class="button no-print" href=${`/api/v1/internal/lunch/export/registrations.xlsx${query(exportQuery)}`} download>Export (.xlsx)</a>` : nothing}`,
      )}
      ${this.more
        ? html`<div class="more-filters no-print">
            <fv-auswahl label="Wochentag" .value=${this.q.wochentag} .options=${[{ value: '', label: 'alle' }, ...weekdays.map(([v, l]) => ({ value: v, label: l }))]} @change=${set('wochentag')}></fv-auswahl>
            <fv-auswahl label="Endzeit" .value=${this.q.ende} .options=${[{ value: '', label: 'alle' }, ...times.map((t) => ({ value: t, label: t }))]} @change=${set('ende')}></fv-auswahl>
            <fv-feld label="Plan am" type="date" .value=${this.q.datum} @change=${set('datum')}></fv-feld>
          </div>`
        : nothing}
      ${stamp()}
      <fv-tabelle label="Anmeldungen" .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(r: RegRow) => r.id} .rowHref=${(r: RegRow) => `/internal/lunch/${this.slug}/registrations/${r.id}`}
        .empty=${this.rows.length === 0
          ? 'Noch keine Anmeldungen.'
          : html`Kein Treffer${this.q.suche ? ` für ‚${this.q.suche}‘` : ''}. <button type="button" class="link" @click=${() => this.set({ suche: '', status: 'alle' })}>Alle zeigen</button>`}
        .columns=${[
          { key: 'nachname', label: 'Kind', value: (r: RegRow) => `${r.nachname}, ${r.vorname}` },
          { key: 'klasse', label: 'Klasse' },
          { key: 'status', label: 'Status', render: (r: RegRow) => regBadge(r.status), value: (r: RegRow) => regLabel[r.status] ?? r.status },
          { key: 'beginn', label: 'Beginn', value: (r: RegRow) => day(r.beginn), sortValue: (r: RegRow) => r.beginn, numeric: true },
          { key: 'plan', label: 'Plan', value: planText },
          { key: 'kontakt', label: 'Kontakt', value: (r: RegRow) => `${r.kontakt} ${r.telefon}`, priority: 3 },
          { key: 'eingang', label: 'Eingang', value: (r: RegRow) => instant(r.eingang), sortValue: (r: RegRow) => r.eingang, priority: 3, numeric: true },
        ] as Column<RegRow>[]} .rows=${rows}></fv-tabelle>`
  }
}

interface RegDetail extends Entry {
  id: string
  status: string
  beginn: string
  beendet_zum: string
  quelle: string
  eingang: string
  schuljahr: Year
  plaene: { id: string; gueltig_ab: string; wochenplan: Plan; erfasst_von: string }[]
}

export class BtRegistration extends Page {
  static properties = { slug: {}, rid: {} }
  declare slug: string
  declare rid: string
  r: RegDetail | null = null
  edit: Entry | null = null
  plan: Plan = {}
  validFrom = today()
  lastDay = today()
  async load() {
    this.r = await api.get<RegDetail>(`/internal/lunch/registrations/${this.rid}`)
  }
  hasData() {
    return !!this.r
  }
  view() {
    const r = this.r!
    const y = r.schuljahr
    const writable = y.status !== 'archiviert'
    return html`<h1>${r.kind.vorname} ${r.kind.nachname}</h1>
      <p><a href=${`/internal/lunch/${this.slug}/registrations`}>Alle Anmeldungen</a> · ${y.bezeichnung}</p>
      <dl class="details"><dt>Status</dt><dd>${regStatus[r.status] ?? r.status}</dd><dt>Beginn</dt><dd>${day(r.beginn)}</dd>
        ${r.beendet_zum ? html`<dt>Letzter Tag</dt><dd>${day(r.beendet_zum)}</dd>` : nothing}
        <dt>Eingang</dt><dd>${instant(r.eingang)} (${r.quelle === 'team' ? 'Team' : 'Formular'})</dd></dl>
      ${entrySummary(r)}
      ${writable && r.status === 'eingegangen' && isLead()
        ? html`<p class="buttons"><button class="primary" @click=${() => this.act(() => api.post(`/internal/lunch/registrations/${r.id}/accept`), 'Übernommen. Die Familie erhält eine Mail.')}>Übernehmen</button>
            <button @click=${async () => (await confirmDialog({ title: 'Anmeldung ablehnen?', text: `Anmeldung von ${r.kind.vorname} ${r.kind.nachname} ablehnen? Die Familie erhält eine Mail.`, confirm: 'Anmeldung ablehnen', danger: true })) && this.act(() => api.post(`/internal/lunch/registrations/${r.id}/reject`), 'Abgelehnt. Die Familie erhält eine Mail.')}>Ablehnen</button></p>`
        : nothing}
      <h2>Wochenpläne</h2>
      ${r.plaene.map((p) => html`<h3>ab ${weekdayDay(p.gueltig_ab)}${p.erfasst_von ? ` (erfasst von ${p.erfasst_von})` : ''}</h3>${planSummary(p.wochenplan, y.essenstage)}`)}
      ${writable
        ? html`<details class="no-print"><summary>Plan ändern ab Datum</summary>
            <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/internal/lunch/registrations/${r.id}/plans`, { gueltig_ab: this.validFrom, wochenplan: this.plan }), 'Neuer Plan gespeichert.') }}>
              <fv-feld label="Gültig ab" type="date" required .value=${this.validFrom} .error=${this.fe('gueltig_ab')} @input=${(e: Event) => (this.validFrom = val(e))}></fv-feld>
              <bt-wochenplan .plan=${this.plan} .endTimes=${y.zeiten_je_tag} .mealDays=${y.essenstage} .errors=${this.actionError?.fields ?? {}}></bt-wochenplan>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Plan speichern</button></p>
            </form></details>
          ${r.status === 'uebernommen'
            ? html`<details class="no-print"><summary>Betreuung beenden</summary>
                <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/internal/lunch/registrations/${r.id}/end`, { letzter_tag: this.lastDay }), 'Ende gespeichert.') }}>
                  <fv-feld label="Letzter Betreuungstag" type="date" required .value=${this.lastDay} .error=${this.fe('letzter_tag')} @input=${(e: Event) => (this.lastDay = val(e))}></fv-feld>
                  <p class="buttons"><button ?disabled=${this.busy}>Beenden</button></p>
                </form></details>`
            : nothing}
          <details class="no-print" @toggle=${() => { if (!this.edit) { this.edit = structuredClone({ kind: r.kind, kontakte: r.kontakte, bemerkung: r.bemerkung }); this.requestUpdate() } }}>
            <summary>Angaben korrigieren</summary>
            ${this.edit
              ? html`<form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.patch(`/internal/lunch/registrations/${r.id}`, entryBody(this.edit!)), 'Angaben korrigiert.') }}>
                  <bt-kontakte section="kind" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <bt-kontakte section="kontakte" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p></form>`
              : nothing}
          </details>`
        : html`<p>Das Schuljahr ist archiviert und nur lesbar.</p>`}`
  }
}

/** Staff enters a registration for parents on the phone: the same function as the public form. */
export class BtLunchEntry extends Page {
  static properties = { slug: {} }
  declare slug: string
  y: Year | null = null
  entry: Entry = emptyEntry()
  plan: Plan = {}
  start = ''
  key = crypto.randomUUID()
  async load() {
    this.y = await api.get<Year>(`/internal/lunch/school-years/${this.slug}`)
    this.start ||= this.y.beginn > today() ? this.y.beginn : today()
  }
  hasData() {
    return !!this.y
  }
  view() {
    const y = this.y!
    const errs = this.actionError?.fields ?? {}
    return html`<h1>Anmeldung erfassen: ${y.bezeichnung}</h1>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }} novalidate>
        <bt-kontakte section="kind" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <bt-kontakte section="kontakte" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <fv-feld label="Erster Betreuungstag" type="date" required .value=${this.start} .error=${this.fe('beginn')} @input=${(e: Event) => (this.start = val(e))}></fv-feld>
        <bt-wochenplan .plan=${this.plan} .endTimes=${y.zeiten_je_tag} .mealDays=${y.essenstage} .errors=${errs}></bt-wochenplan>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Anmeldung speichern</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const ok = await this.act(async () => {
      id = (await api.post<{ id: string }>(`/internal/lunch/school-years/${this.y!.id}/registrations`, {
        vorgang: this.key, ...entryBody(this.entry), beginn: this.start, wochenplan: this.plan, datenschutz_fassung: 0,
      })).id
    }, '', false)
    if (ok) navigate(`/internal/lunch/${this.slug}/registrations/${id}`)
  }
}

interface Participant {
  anmeldung: string
  vorname: string
  nachname: string
  klasse: string
  ende: string
  essen: string
  telefon: string
}
interface Meals {
  datum: string
  vegetarisch: number
  nicht_vegetarisch: number
  gesamt: number
  kinder: number
  geschlossen: boolean
}

export class BtDayList extends Page {
  static properties = { slug: {}, date: {} }
  declare slug: string
  declare date: string
  data: { datum: string; erstellt: string; teilnehmer: Participant[]; essen: Meals } | null = null
  async load() {
    this.data = await api.get(`/internal/lunch/day-list${query({ schuljahr: this.slug, datum: this.date })}`)
  }
  view() {
    const d = this.data!
    let lastEnd = ''
    return html`<h1>Mittagsbetreuung ${weekdayDay(d.datum)}</h1>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Datum" type="date" .value=${d.datum} @change=${(e: Event) => navigate(`/internal/lunch/${this.slug}/day/${val(e)}`)}></fv-feld>
      </form>
      ${stamp(d.erstellt)}
      ${d.essen.geschlossen ? html`<fv-meldung kind="info">Schließtag: An diesem Tag findet keine Betreuung statt.</fv-meldung>` : nothing}
      <p><strong>${d.teilnehmer.length} Kinder</strong> · Essen: ${d.essen.vegetarisch} vegetarisch, ${d.essen.nicht_vegetarisch} nicht vegetarisch</p>
      <div class="table-frame"><table>
        <thead><tr><th>Ende</th><th>Kind</th><th>Klasse</th><th>Essen</th><th>Telefon</th><th>Anwesend</th></tr></thead>
        <tbody>${d.teilnehmer.length === 0
          ? html`<tr><td colspan="6">An diesem Tag ist kein Kind angemeldet.</td></tr>`
          : d.teilnehmer.map((p) => {
              const head = p.ende !== lastEnd
              lastEnd = p.ende
              return html`<tr class=${head ? 'group' : ''}><td>${head ? `${p.ende} Uhr` : ''}</td><td>${p.nachname}, ${p.vorname}</td><td>${p.klasse}</td><td>${mealLabel(p.essen)}</td><td>${p.telefon}</td><td>☐</td></tr>`
            })}</tbody>
      </table></div>
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/lunch/export/day-list.xlsx${query({ schuljahr: this.slug, datum: d.datum })}`}>Export (.xlsx)</a>
        <a class="button" href=${`/internal/lunch/${this.slug}/meals/${d.datum}`}>Essensmengen der Woche</a>
      </p>`
  }
}

export class BtMealList extends Page {
  static properties = { slug: {}, date: {} }
  declare slug: string
  declare date: string
  data: { woche: string; erstellt: string; tage: Meals[] } | null = null
  async load() {
    this.data = await api.get(`/internal/lunch/meals${query({ schuljahr: this.slug, woche: this.date })}`)
  }
  view() {
    const d = this.data!
    const sum = d.tage.reduce((a, m) => ({ v: a.v + m.vegetarisch, n: a.n + m.nicht_vegetarisch }), { v: 0, n: 0 })
    return html`<h1>Essensmengen Woche ab ${day(d.woche)}</h1>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Tag der Woche" type="date" .value=${this.date} @change=${(e: Event) => navigate(`/internal/lunch/${this.slug}/meals/${val(e)}`)}></fv-feld>
      </form>
      ${stamp(d.erstellt)}
      <div class="table-frame"><table>
        <thead><tr><th>Tag</th><th>vegetarisch</th><th>nicht vegetarisch</th><th>gesamt</th></tr></thead>
        <tbody>${d.tage.map((m) => html`<tr><td>${weekdayDay(m.datum)}${m.geschlossen ? ' (Schließtag)' : ''}</td><td>${m.vegetarisch}</td><td>${m.nicht_vegetarisch}</td><td>${m.gesamt}</td></tr>`)}
          <tr><th>Woche</th><th>${sum.v}</th><th>${sum.n}</th><th>${sum.v + sum.n}</th></tr></tbody>
      </table></div>
      <p class="hint">Kinder mit „kein Essen“ zählen nicht. Die Liste enthält keine Namen.</p>
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/lunch/export/meals.xlsx${query({ schuljahr: this.slug, woche: d.woche })}`}>Export (.xlsx)</a>
      </p>`
  }
}

for (const [n, c] of [
  ['bt-schuljahre', BtSchoolYears], ['bt-schuljahr', BtSchoolYear], ['bt-anmeldungen', BtRegistrations], ['bt-anmeldung', BtRegistration],
  ['bt-mittag-erfassen', BtLunchEntry], ['bt-tagesliste', BtDayList], ['bt-essensliste', BtMealList],
] as const)
  customElements.define(n, c)
