// Internal holiday pages: periods, days and capacity, occupancy, bookings, day list.

import { html, nothing } from 'lit'
import { api, query, ApiError } from '../../ui/src/api'
import { Page, stamp } from '../../ui/src/page'
import { instant, weekdayDay, localInput, fromLocalInput } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import type { Column } from '../../ui/src/elements'
import { confirmDialog } from '../../ui/src/feedback'
import { emptyEntry, entryBody, entrySummary, type Entry } from './entry'
import { checkChoice, type Day } from './plan'
import { isLead, loadGroups, reminderFields, type Group, type Reminder, statusButtons, statusLabel, windowText, val, type Holiday, type DayInfo } from './common'

const placeStatus: Record<string, string> = { belegt: 'belegt', storniert: 'storniert', warteliste: 'Warteliste' }

export class BtPeriods extends Page {
  list: Holiday[] = []
  form = { kennung: '', bezeichnung: '' }
  async load() {
    this.list = await api.get<Holiday[]>('/internal/holiday/periods')
  }
  view() {
    return html`<h1>Ferienbetreuung</h1>
      <fv-tabelle .columns=${[
        { key: 'bezeichnung', label: 'Zeitraum', render: (p: Holiday) => html`<a href=${`/internal/holiday/${p.kennung}`}>${p.bezeichnung}</a>`, value: (p: Holiday) => p.bezeichnung },
        { key: 'tage', label: 'Tage', value: (p: Holiday) => p.tage.length ? `${weekdayDay(p.tage[0].datum)} bis ${weekdayDay(p.tage.at(-1)!.datum)}` : '' },
        { key: 'status', label: 'Status', value: (p: Holiday) => statusLabel[p.status] ?? p.status },
        { key: 'x', label: '', sort: false, render: (p: Holiday) => html`<a href=${`/internal/holiday/${p.kennung}/occupancy`}>Belegung</a> · <a href=${`/internal/holiday/${p.kennung}/bookings`}>Buchungen</a>` },
      ] as Column<Holiday>[]} .rows=${this.list}></fv-tabelle>
      ${isLead()
        ? html`<h2>Neuer Zeitraum</h2>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.create() }}>
            <div class="row">
              <fv-feld label="Kennung" required hint="zum Beispiel ostern-2027" .error=${this.fe('kennung')} @input=${(e: Event) => (this.form.kennung = val(e))}></fv-feld>
              <fv-feld label="Bezeichnung" required .error=${this.fe('bezeichnung')} @input=${(e: Event) => (this.form.bezeichnung = val(e))}></fv-feld>
            </div>
            <p class="buttons"><button class="primary" ?disabled=${this.busy}>Anlegen</button></p>
          </form>`
        : nothing}`
  }
  private async create() {
    let slug = ''
    const ok = await this.act(async () => {
      slug = (await api.post<Holiday>('/internal/holiday/periods', this.form)).kennung
    }, '', false)
    if (ok) navigate(`/internal/holiday/${slug}`)
  }
}

interface DaySpec {
  datum: string
  kapazitaet: string
  zeiten: string
}

export class BtPeriod extends Page {
  fieldOverrides = { 'tage.ungueltig': 'Bitte prüfen Sie die Tage: jedes Datum nur einmal, Plätze von 0 bis 1000.' }
  static properties = { slug: {} }
  declare slug: string
  p: Holiday | null = null
  f: Record<string, string> = {}
  waitlist = false
  byLink = false
  specs: DaySpec[] = []
  groups: Group[] = []
  reminder: Reminder = { zielgruppe: '', tage_vorher: 3 }
  async load() {
    const p = (this.p = await api.get<Holiday>(`/internal/holiday/periods/${this.slug}`))
    this.reminder = { zielgruppe: p.erinnerung.zielgruppe, tage_vorher: p.erinnerung.tage_vorher || 3 }
    if (isLead()) this.groups = await loadGroups()
    this.f = { bezeichnung: p.bezeichnung, von: localInput(p.anmeldung_von), bis: localInput(p.anmeldung_bis), hinweis: p.hinweis, zeiten: p.zeiten.join(', '), halte: String(p.haltezeit_stunden) }
    this.waitlist = p.warteliste
    this.byLink = p.bestaetigung_per_link
    this.specs = p.tage.map((d) => ({ datum: d.datum, kapazitaet: String(d.kapazitaet), zeiten: d.zeiten.join(', ') === p.zeiten.join(', ') ? '' : d.zeiten.join(', ') }))
  }
  hasData() {
    return !!this.p
  }
  private times(s: string) {
    return s.split(/[ ,;]+/).map((x) => x.trim()).filter(Boolean)
  }
  view() {
    const p = this.p!
    const lead = isLead() && p.status !== 'archiviert'
    const inp = (k: string) => (e: Event) => (this.f[k] = val(e))
    return html`<h1>${p.bezeichnung}</h1>
      <p>Status: <strong>${statusLabel[p.status]}</strong> · Anmeldung: ${windowText(p)} · <a href=${`/ferien/${p.kennung}`}>öffentliches Formular</a></p>
      ${statusButtons(p.status, (to) => this.act(() => api.post(`/internal/holiday/periods/${p.id}/status`, { status: to }), 'Status geändert.'))}
      <p class="buttons no-print">
        <a class="button" href=${`/internal/holiday/${p.kennung}/occupancy`}>Belegung</a>
        <a class="button" href=${`/internal/holiday/${p.kennung}/bookings`}>Buchungen</a>
        ${p.status !== 'archiviert' ? html`<a class="button" href=${`/internal/holiday/${p.kennung}/bookings/new`}>Buchung erfassen</a>` : nothing}
      </p>
      ${lead
        ? html`<h2>Einstellungen</h2>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.patch(`/internal/holiday/periods/${p.id}`, {
            bezeichnung: this.f.bezeichnung, hinweis: this.f.hinweis, anmeldung_von: fromLocalInput(this.f.von), anmeldung_bis: fromLocalInput(this.f.bis),
            zeiten: this.times(this.f.zeiten), warteliste: this.waitlist, erinnerung: this.reminder,
            bestaetigung_per_link: this.byLink, haltezeit_stunden: Number(this.f.halte) }), 'Gespeichert.') }}>
            <fv-feld label="Bezeichnung" required .value=${this.f.bezeichnung} .error=${this.fe('bezeichnung')} @input=${inp('bezeichnung')}></fv-feld>
            <div class="row">
              <fv-feld label="Anmeldung ab" type="datetime-local" .value=${this.f.von} @input=${inp('von')}></fv-feld>
              <fv-feld label="Anmeldung bis" type="datetime-local" .value=${this.f.bis} .error=${this.fe('anmeldung_bis')} @input=${inp('bis')}></fv-feld>
            </div>
            <fv-feld label="Abholzeiten" hint="durch Komma getrennt, z. B. 12:00, 14:00, 16:00" .value=${this.f.zeiten} .error=${this.fe('zeiten')} @input=${inp('zeiten')}></fv-feld>
            <label class="check"><input type="checkbox" .checked=${this.waitlist} @change=${(e: Event) => (this.waitlist = (e.target as HTMLInputElement).checked)} /><span>Warteliste für volle Tage anbieten</span></label>
            <label class="check"><input type="checkbox" .checked=${this.byLink} @change=${(e: Event) => { this.byLink = (e.target as HTMLInputElement).checked; this.requestUpdate() }} /><span>Buchungen aus dem Formular per Link bestätigen lassen</span></label>
            ${this.byLink ? html`<fv-feld label="Plätze reserviert für (Stunden)" type="number" min="1" max="168" .value=${this.f.halte} .error=${this.fe('haltezeit_stunden')} @input=${inp('halte')}
              hint="Ohne Bestätigung in dieser Zeit verfallen die Plätze."></fv-feld>` : nothing}
            <fv-feld label="Hinweis" type="textarea" .value=${this.f.hinweis} @input=${inp('hinweis')}></fv-feld>
            ${reminderFields(this.reminder, this.groups, (k) => this.fe(k))}
            <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p>
          </form>
          <h2>Tage und Kapazität</h2>
          <p class="hint">Eine Kapazität unter der aktuellen Belegung wird abgelehnt. Tage mit Buchungen lassen sich nicht entfernen.</p>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.put(`/internal/holiday/periods/${p.id}/days`,
            this.specs.map((s) => ({ datum: s.datum, kapazitaet: Number(s.kapazitaet), zeiten: s.zeiten ? this.times(s.zeiten) : undefined }))), 'Tage gespeichert.') }}>
            <div class="table-frame"><table><thead><tr><th>Datum</th><th>Plätze</th><th>Abweichende Zeiten</th><th>Belegt</th><th></th></tr></thead><tbody>
              ${this.specs.map((s, i) => {
                const info = p.tage.find((d) => d.datum === s.datum)
                return html`<tr>
                  <td><input type="date" aria-label="Datum" .value=${s.datum} @input=${(e: Event) => (s.datum = val(e))} /></td>
                  <td><input type="number" min="0" aria-label="Plätze" .value=${s.kapazitaet} @input=${(e: Event) => (s.kapazitaet = val(e))} /></td>
                  <td><input aria-label="Zeiten" .value=${s.zeiten} @input=${(e: Event) => (s.zeiten = val(e))} /></td>
                  <td>${info?.gebucht ?? 0}</td>
                  <td><button type="button" @click=${() => { this.specs.splice(i, 1); this.requestUpdate() }}>Entfernen</button></td></tr>`
              })}</tbody></table></div>
            <p class="buttons"><button type="button" @click=${() => { this.specs.push({ datum: '', kapazitaet: '10', zeiten: '' }); this.requestUpdate() }}>Tag hinzufügen</button>
              <button class="primary" ?disabled=${this.busy}>Tage speichern</button></p>
          </form>`
        : html`<ul>${p.tage.map((d) => html`<li>${weekdayDay(d.datum)}: ${d.kapazitaet} Plätze</li>`)}</ul>`}`
  }
}

export class BtOccupancy extends Page {
  static properties = { slug: {} }
  declare slug: string
  data: { erstellt: string; tage: DayInfo[] } | null = null
  async load() {
    this.data = await api.get(`/internal/holiday/periods/${this.slug}/occupancy`)
  }
  view() {
    const d = this.data!
    return html`<h1>Belegung</h1>
      <p class="no-print"><a href=${`/internal/holiday/${this.slug}`}>Zeitraum</a> · <a href=${`/internal/holiday/${this.slug}/bookings`}>Buchungen</a></p>
      ${stamp(d.erstellt)}
      <div class="table-frame"><table>
        <thead><tr><th>Tag</th><th>Plätze</th><th>gebucht</th><th>frei</th><th>Warteliste</th><th class="no-print"></th></tr></thead>
        <tbody>${d.tage.map((t) => html`<tr class=${t.frei <= 0 ? 'full' : ''}>
          <td>${weekdayDay(t.datum)}</td><td>${t.kapazitaet}</td><td>${t.gebucht ?? 0}</td><td>${t.frei}</td><td>${t.warteliste ?? 0}</td>
          <td class="no-print"><a href=${`/internal/holiday/${this.slug}/day/${t.datum}`}>Tagesliste</a></td></tr>`)}</tbody>
      </table></div>
      <p class="buttons no-print"><button type="button" @click=${() => window.print()}>Drucken</button></p>`
  }
}

interface Place {
  id: string
  tag: string
  datum: string
  ende: string
  status: string
}
interface BookingRow {
  id: string
  buchungsnummer: string
  vorname: string
  nachname: string
  klasse: string
  kontakt: string
  email: string
  telefon: string
  quelle: string
  plaetze: Place[]
  moegliche_doppelbuchung: boolean
  eingang: string
  unbestaetigt?: boolean
}

export class BtBookings extends Page {
  static properties = { slug: {} }
  declare slug: string
  p: Holiday | null = null
  rows: BookingRow[] = []
  filter = { kind: '', tag: '', ende: '' }
  marked = new Set<string>()
  async load() {
    ;[this.p, this.rows] = await Promise.all([
      api.get<Holiday>(`/internal/holiday/periods/${this.slug}`),
      api.get<BookingRow[]>(`/internal/holiday/periods/${this.slug}/bookings${query(this.filter)}`),
    ])
  }
  hasData() {
    return !!this.p
  }
  view() {
    const p = this.p!
    const set = (k: keyof typeof this.filter) => (e: Event) => {
      this.filter[k] = val(e)
      void this.reload()
    }
    const cols: Column<BookingRow>[] = [
      ...(isLead() ? [{ key: 'm', label: '', sort: false, render: (b: BookingRow) => html`<input type="checkbox" aria-label="markieren" .checked=${this.marked.has(b.id)}
          @change=${(e: Event) => { (e.target as HTMLInputElement).checked ? this.marked.add(b.id) : this.marked.delete(b.id); this.requestUpdate() }} />` }] : []),
      { key: 'buchungsnummer', label: 'Nummer', render: (b) => html`<a href=${`/internal/holiday/${this.slug}/bookings/${b.id}`}>${b.buchungsnummer}</a>`, value: (b) => b.buchungsnummer },
      { key: 'nachname', label: 'Kind', value: (b) => `${b.nachname}, ${b.vorname}`, render: (b) => html`${b.nachname}, ${b.vorname}${b.moegliche_doppelbuchung ? html` <strong class="full" title="gleiches Kind mehrfach gebucht">mögliche Doppelbuchung</strong>` : nothing}${b.unbestaetigt ? html` <em>noch nicht bestätigt</em>` : nothing}` },
      { key: 'klasse', label: 'Klasse' },
      { key: 'plaetze', label: 'Tage', value: (b) => b.plaetze.map((x) => `${weekdayDay(x.datum)} ${x.ende}${x.status !== 'belegt' ? ` (${placeStatus[x.status]})` : ''}`).join(', ') },
      { key: 'kontakt', label: 'Kontakt', value: (b) => `${b.kontakt} ${b.telefon}` },
      { key: 'quelle', label: 'Quelle', value: (b) => (b.quelle === 'team' ? 'Team' : 'Formular') },
      { key: 'eingang', label: 'Eingang', value: (b) => instant(b.eingang) },
    ]
    return html`<h1>Buchungen ${p.bezeichnung}</h1>
      <p class="no-print"><a href=${`/internal/holiday/${this.slug}`}>Zeitraum</a> · <a href=${`/internal/holiday/${this.slug}/occupancy`}>Belegung</a> · <a href=${`/internal/holiday/${this.slug}/bookings/new`}>Buchung erfassen</a></p>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Kind" type="search" .value=${this.filter.kind} @change=${set('kind')}></fv-feld>
        <fv-auswahl label="Tag" .value=${this.filter.tag} .options=${[{ value: '', label: 'alle' }, ...p.tage.map((d) => ({ value: d.id, label: weekdayDay(d.datum) }))]} @change=${set('tag')}></fv-auswahl>
        <fv-auswahl label="Ende" .value=${this.filter.ende} .options=${[{ value: '', label: 'alle' }, ...p.zeiten.map((t) => ({ value: t, label: t }))]} @change=${set('ende')}></fv-auswahl>
      </form>
      ${stamp()}
      <fv-tabelle .columns=${cols} .rows=${this.rows}></fv-tabelle>
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        ${isLead()
          ? html`<a class="button" download href=${`/api/v1/internal/holiday/export/bookings.xlsx${query({ zeitraum: this.slug, ...this.filter })}`}>Export (.xlsx)</a>
              <button type="button" class="danger" ?disabled=${this.marked.size === 0 || this.busy}
                @click=${async () => (await confirmDialog({ title: 'Buchungen stornieren?', text: `${this.marked.size} Buchungen vollständig stornieren? Alle Tage werden frei, jede Familie erhält eine Mail.`, confirm: 'Buchungen stornieren', danger: true })) && this.act(async () => {
                  await api.post('/internal/holiday/bulk-cancel', { buchungen: [...this.marked] })
                  this.marked.clear()
                }, 'Markierte Buchungen storniert.')}>Markierte stornieren</button>`
          : nothing}
      </p>`
  }
}

interface BookingDetail extends Entry {
  id: string
  buchungsnummer: string
  quelle: string
  eingang: string
  zeitraum: Holiday
  plaetze: Place[]
}

export class BtBooking extends Page {
  static properties = { slug: {}, bid: {} }
  declare slug: string
  declare bid: string
  b: BookingDetail | null = null
  edit: Entry | null = null
  move = { von: '', nach: '', ende: '' }
  async load() {
    this.b = await api.get<BookingDetail>(`/internal/holiday/bookings/${this.bid}`)
  }
  hasData() {
    return !!this.b
  }
  view() {
    const b = this.b!
    const p = b.zeitraum
    const writable = p.status !== 'archiviert'
    const booked = b.plaetze.filter((x) => x.status === 'belegt')
    return html`<h1>Buchung ${b.buchungsnummer}</h1>
      <p><a href=${`/internal/holiday/${this.slug}/bookings`}>Alle Buchungen</a> · ${p.bezeichnung} · Eingang ${instant(b.eingang)} (${b.quelle === 'team' ? 'Team' : 'Formular'})</p>
      ${entrySummary(b)}
      <h2>Tage</h2>
      <div class="table-frame"><table><thead><tr><th>Tag</th><th>Ende</th><th>Status</th><th class="no-print"></th></tr></thead><tbody>
        ${b.plaetze.map((x) => html`<tr><td>${weekdayDay(x.datum)}</td><td>${x.ende}</td><td>${placeStatus[x.status] ?? x.status}</td><td class="no-print">
          ${writable && x.status !== 'storniert'
            ? html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Tag stornieren?', text: `${weekdayDay(x.datum)} stornieren? Der Platz wird frei, die Familie erhält eine Mail.`, confirm: 'Tag stornieren', danger: true })) && this.act(() => api.post(`/internal/holiday/bookings/${b.id}/cancel`, { tage: [x.tag] }), 'Storniert. Die Familie erhält eine Mail.')}>Stornieren</button>`
            : nothing}
          ${writable && x.status === 'warteliste'
            ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/holiday/places/${x.id}/promote`), 'Nachgerückt. Die Familie erhält eine Mail.')}>Nachrücken</button>`
            : nothing}</td></tr>`)}
      </tbody></table></div>
      ${writable && booked.length
        ? html`<details class="no-print"><summary>Umbuchen</summary>
            <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/internal/holiday/bookings/${b.id}/move`, this.move), 'Umgebucht. Die Familie erhält eine Mail.') }}>
              <fv-auswahl label="Von Tag" .value=${this.move.von} .options=${[{ value: '', label: 'Bitte wählen' }, ...booked.map((x) => ({ value: x.tag, label: weekdayDay(x.datum) }))]} @change=${(e: Event) => (this.move.von = val(e))}></fv-auswahl>
              <fv-auswahl label="Nach Tag" .value=${this.move.nach} .options=${[{ value: '', label: 'Bitte wählen' }, ...p.tage.map((d) => ({ value: d.id, label: `${weekdayDay(d.datum)} (${d.frei} frei)`, disabled: d.frei <= 0 }))]} @change=${(e: Event) => (this.move.nach = val(e))}></fv-auswahl>
              <fv-auswahl label="Abholung" .value=${this.move.ende} .options=${[{ value: '', label: 'wie bisher' }, ...p.zeiten.map((t) => ({ value: t, label: t }))]} @change=${(e: Event) => (this.move.ende = val(e))}></fv-auswahl>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Umbuchen</button></p>
            </form></details>`
        : nothing}
      ${writable
        ? html`<details class="no-print" @toggle=${() => { if (!this.edit) { this.edit = structuredClone({ kind: b.kind, kontakte: b.kontakte, bemerkung: b.bemerkung }); this.requestUpdate() } }}>
            <summary>Angaben korrigieren</summary>
            ${this.edit
              ? html`<form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.patch(`/internal/holiday/bookings/${b.id}`, entryBody(this.edit!)), 'Angaben korrigiert.') }}>
                  <bt-kontakte section="kind" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <bt-kontakte section="kontakte" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p></form>`
              : nothing}
          </details>`
        : nothing}`
  }
}

/** Staff books for parents on the phone: the same booking function as the form, also after the deadline. */
export class BtBookingEntry extends Page {
  static properties = { slug: {} }
  declare slug: string
  p: Holiday | null = null
  entry: Entry = emptyEntry()
  choice = new Map<string, string>()
  waitlist = false
  key = crypto.randomUUID()
  async load() {
    this.p = await api.get<Holiday>(`/internal/holiday/periods/${this.slug}`)
  }
  hasData() {
    return !!this.p
  }
  view() {
    const p = this.p!
    const errs = this.actionError?.fields ?? {}
    const full = this.actionError?.code === 'ausgebucht' ? ((this.actionError.extra['tage'] as string[]) ?? []) : []
    return html`<h1>Buchung erfassen: ${p.bezeichnung}</h1>
      ${full.length ? html`<p class="full">Ausgebucht: ${full.map(weekdayDay).join(', ')}. Es wurde nichts gebucht.</p>` : nothing}
      <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }} novalidate>
        <bt-tageswahl staff .days=${p.tage as Day[]} .choice=${this.choice} ?waitlist=${p.warteliste && this.waitlist} .errors=${errs}></bt-tageswahl>
        ${p.warteliste ? html`<label class="check"><input type="checkbox" .checked=${this.waitlist} @change=${(e: Event) => { this.waitlist = (e.target as HTMLInputElement).checked; if (!this.waitlist) for (const d of p.tage) if (d.frei <= 0) this.choice.delete(d.id); this.requestUpdate() }} /><span>Volle Tage auf die Warteliste</span></label>` : nothing}
        <bt-kontakte section="kind" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <bt-kontakte section="kontakte" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Buchen</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const ok = await this.act(async () => {
      checkChoice(this.choice)
      id = (await api.post<{ id: string }>(`/internal/holiday/periods/${this.p!.id}/bookings`, {
        vorgang: this.key, ...entryBody(this.entry), tage: [...this.choice].map(([tag, ende]) => ({ tag, ende })), warteliste: this.waitlist || undefined, datenschutz_fassung: 0,
      })).id
    }, '', false)
    if (ok) navigate(`/internal/holiday/${this.slug}/bookings/${id}`)
    else if (this.actionError?.code === 'ausgebucht') {
      this.key = crypto.randomUUID()
      await this.reload()
    }
  }
}

interface HolidayParticipant {
  buchung: string
  buchungsnummer: string
  vorname: string
  nachname: string
  klasse: string
  ende: string
  kontakt: string
  telefon: string
  telefon2?: string
  status: string
}

/** bt-ferien-tag shows the list of one day. The URL holds the date; the API takes the day id. */
export class BtHolidayDay extends Page {
  static properties = { slug: {}, date: {} }
  declare slug: string
  declare date: string
  day = ''
  d: { datum: string; zeitraum: string; kapazitaet: number; gebucht: number; frei: number; erstellt: string; teilnehmer: HolidayParticipant[] } | null = null
  async load() {
    const p = await api.get<Holiday>(`/internal/holiday/periods/${this.slug}`)
    const t = p.tage.find((x) => x.datum === this.date)
    if (!t) throw new ApiError(404, 'nicht_gefunden', 'An diesem Datum hat der Zeitraum keinen Betreuungstag.')
    this.day = t.id
    this.d = await api.get(`/internal/holiday/day-list${query({ tag: this.day })}`)
  }
  view() {
    const d = this.d!
    const booked = d.teilnehmer.filter((p) => p.status === 'belegt')
    const waiting = d.teilnehmer.filter((p) => p.status === 'warteliste')
    let lastEnd = ''
    return html`<h1>${d.zeitraum}: ${weekdayDay(d.datum)}</h1>
      <p class="no-print"><a href=${`/internal/holiday/${this.slug}/occupancy`}>Belegung</a></p>
      ${stamp(d.erstellt)}
      <p><strong>${d.gebucht} von ${d.kapazitaet} Plätzen belegt</strong>, ${d.frei} frei</p>
      <div class="table-frame"><table>
        <thead><tr><th>Ende</th><th>Kind</th><th>Klasse</th><th>Kontakt</th><th>Telefon</th><th>Buchung</th><th>Anwesend</th></tr></thead>
        <tbody>${booked.map((p) => {
          const head = p.ende !== lastEnd
          lastEnd = p.ende
          return html`<tr><td>${head ? `${p.ende} Uhr` : ''}</td><td>${p.nachname}, ${p.vorname}</td><td>${p.klasse}</td><td>${p.kontakt}</td><td>${p.telefon}${p.telefon2 ? html`<br />${p.telefon2}` : nothing}</td><td>${p.buchungsnummer}</td><td>☐</td></tr>`
        })}</tbody>
      </table></div>
      ${waiting.length ? html`<h2>Warteliste</h2><ol>${waiting.map((p) => html`<li>${p.nachname}, ${p.vorname} (${p.buchungsnummer})</li>`)}</ol>` : nothing}
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/holiday/export/day-list.xlsx${query({ tag: this.day })}`}>Export (.xlsx)</a>
      </p>`
  }
}

for (const [n, c] of [
  ['bt-zeitraeume', BtPeriods], ['bt-zeitraum', BtPeriod], ['bt-belegung', BtOccupancy], ['bt-buchungen', BtBookings],
  ['bt-buchung', BtBooking], ['bt-buchung-erfassen', BtBookingEntry], ['bt-ferien-tag', BtHolidayDay],
] as const)
  customElements.define(n, c)
