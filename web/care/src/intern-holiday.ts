// Internal holiday pages: periods, days and capacity, occupancy, bookings, day list.

import { html, nothing } from 'lit'
import { api, query, ApiError } from '../../ui/src/api'
import { Page, stamp } from '../../ui/src/page'
import { instant, weekdayDay, localInput, fromLocalInput, addDays } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import type { Column } from '../../ui/src/elements'
import { confirmDialog } from '../../ui/src/feedback'
import { emptyEntry, entryBody, entrySummary, type Entry } from './entry'
import { checkChoice, type Day } from './plan'
import { isLead, loadGroups, reminderFields, type Group, type Reminder, statusButtons, statusLabel, windowText, val, type Holiday, type DayInfo } from './common'
import { keyed } from 'lit/directives/keyed.js'
import { crumbs, toolbar, searchField, filterChips, queryState, writeQuery, debounce, badge } from '../../ui/src/list'
import { childMatch, periodTabs, periodBadge } from './common'

const placeStatus: Record<string, string> = { belegt: 'belegt', storniert: 'storniert', warteliste: 'Warteliste' }

export class BtPeriods extends Page {
  list: Holiday[] = []
  form = { kennung: '', bezeichnung: '' }
  async load() {
    this.list = await api.get<Holiday[]>('/internal/holiday/periods')
  }
  hasData() {
    return this.list.length > 0
  }
  formKey = 0
  private openCreate() {
    this.form = { kennung: '', bezeichnung: '' }
    this.formKey++
    this.openDialog('neu')
  }
  view() {
    return html`<div class="page-head"><h1>Ferienbetreuung</h1>
        ${isLead() ? html`<p class="buttons"><button type="button" class="primary" @click=${() => this.openCreate()}>Neuer Zeitraum</button></p>` : nothing}</div>
      <fv-tabelle label="Ferienzeiträume" empty="Noch kein Zeitraum." .rowKey=${(p: Holiday) => p.id} .rowHref=${(p: Holiday) => `/internal/holiday/${p.kennung}`} .columns=${[
        { key: 'bezeichnung', label: 'Zeitraum' },
        { key: 'tage', label: 'Tage', value: (p: Holiday) => p.tage.length ? `${weekdayDay(p.tage[0].datum)} bis ${weekdayDay(p.tage.at(-1)!.datum)}` : 'noch keine Tage', sortValue: (p: Holiday) => p.tage[0]?.datum ?? '' },
        { key: 'status', label: 'Status', render: (p: Holiday) => periodBadge(p.status), value: (p: Holiday) => statusLabel[p.status] ?? p.status },
        { key: 'x', label: '', sort: false, render: (p: Holiday) => html`<span class="row-actions"><a href=${`/internal/holiday/${p.kennung}/occupancy`}>Belegung</a> <a href=${`/internal/holiday/${p.kennung}/bookings`}>Buchungen</a></span>` },
      ] as Column<Holiday>[]} .rows=${this.list}></fv-tabelle>
      <fv-dialog id="neu" heading="Neuer Zeitraum">${keyed(this.formKey, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.create() }}>
        <fv-feld label="Kennung" required hint="zum Beispiel ostern-2027. Teil des Links zum Formular." .error=${this.fe('kennung')} @input=${(e: Event) => (this.form.kennung = val(e))}></fv-feld>
        <fv-feld label="Bezeichnung" required hint="zum Beispiel Osterferien 2027" .error=${this.fe('bezeichnung')} @input=${(e: Event) => (this.form.bezeichnung = val(e))}></fv-feld>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Zeitraum anlegen</button>
          <button type="button" @click=${() => this.closeDialog('neu')}>Abbrechen</button></p>
      </form>`)}</fv-dialog>`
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
  gen = { von: '', bis: '', plaetze: '10', werktage: true }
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
  /** generate adds every day from von to bis that is not in the list yet. Nothing is saved until "Tage speichern". */
  private generate() {
    const { von, bis, plaetze, werktage } = this.gen
    if (!von || !bis || bis < von) return
    const have = new Set(this.specs.map((s) => s.datum))
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const wd = new Date(d + 'T00:00:00Z').getUTCDay()
      if (werktage && (wd === 0 || wd === 6)) continue
      if (!have.has(d)) this.specs.push({ datum: d, kapazitaet: plaetze, zeiten: '' })
    }
    this.specs.sort((a, b) => (a.datum || '9').localeCompare(b.datum || '9'))
    this.requestUpdate()
  }
  view() {
    const p = this.p!
    const lead = isLead() && p.status !== 'archiviert'
    const inp = (k: string) => (e: Event) => (this.f[k] = val(e))
    return html`${crumbs([{ label: 'Ferien', href: '/internal/holiday' }, { label: p.bezeichnung }])}
      <div class="detail-head"><h1>${p.bezeichnung}</h1>${periodBadge(p.status)}
        ${statusButtons(p.status, (to) => this.act(() => api.post(`/internal/holiday/periods/${p.id}/status`, { status: to }), 'Status geändert.'))}</div>
      <p class="subtitle">Anmeldung: ${windowText(p)} · <a href=${`/ferien/${p.kennung}`}>öffentliches Formular</a></p>
      ${periodTabs(p.kennung)}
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
          <fieldset class="no-print"><legend>Tage erzeugen</legend>
            <div class="row">
              <fv-feld label="Von" type="date" .value=${this.gen.von} @input=${(e: Event) => { this.gen.von = val(e); this.requestUpdate() }}></fv-feld>
              <fv-feld label="Bis" type="date" .value=${this.gen.bis} @input=${(e: Event) => { this.gen.bis = val(e); this.requestUpdate() }}></fv-feld>
              <fv-feld label="Plätze je Tag" type="number" min="0" .value=${this.gen.plaetze} @input=${(e: Event) => (this.gen.plaetze = val(e))}></fv-feld>
            </div>
            <label class="check"><input type="checkbox" .checked=${this.gen.werktage} @change=${(e: Event) => (this.gen.werktage = (e.target as HTMLInputElement).checked)} /><span>nur Montag bis Freitag</span></label>
            <p class="buttons"><button type="button" ?disabled=${!this.gen.von || !this.gen.bis || this.gen.bis < this.gen.von} @click=${() => this.generate()}>Tage hinzufügen</button>
              <span class="hint">Gespeichert wird erst mit „Tage speichern“.</span></p>
          </fieldset>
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
            <p class="buttons"><button type="button" @click=${() => { this.specs.push({ datum: '', kapazitaet: '10', zeiten: '' }); this.requestUpdate() }}>Einzelnen Tag hinzufügen</button>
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

const bookingFilters: Record<string, (b: BookingRow) => boolean> = {
  alle: () => true,
  unbestaetigt: (b) => !!b.unbestaetigt,
  doppelt: (b) => b.moegliche_doppelbuchung,
  warteliste: (b) => b.plaetze.some((x) => x.status === 'warteliste'),
}

export class BtBookings extends Page {
  static properties = { slug: {} }
  declare slug: string
  p: Holiday | null = null
  rows: BookingRow[] = []
  defaults = { filter: 'alle', suche: '', sortierung: 'nachname', tag: '', ende: '' }
  q = queryState(this.defaults)
  more = !!(this.q.tag || this.q.ende)
  marked = new Set<string>()
  private typed = debounce((v: string) => this.set({ suche: v }))
  async load() {
    ;[this.p, this.rows] = await Promise.all([
      api.get<Holiday>(`/internal/holiday/periods/${this.slug}`),
      api.get<BookingRow[]>(`/internal/holiday/periods/${this.slug}/bookings${query({ tag: this.q.tag, ende: this.q.ende })}`),
    ])
    const ids = new Set(this.rows.map((r) => r.id))
    for (const id of this.marked) if (!ids.has(id)) this.marked.delete(id)
  }
  hasData() {
    return !!this.p
  }
  private set(change: Partial<typeof this.q>, server = false) {
    Object.assign(this.q, change)
    writeQuery(this.q, this.defaults)
    // Bulk actions act only on rows the user can see.
    const seen = new Set(this.shown().map((r) => r.id))
    if ([...this.marked].some((id) => !seen.has(id))) this.marked = new Set([...this.marked].filter((id) => seen.has(id)))
    if (server) void this.reload()
    else this.requestUpdate()
  }
  private shown() {
    const s = this.q.suche.trim().toLowerCase()
    return this.rows.filter((b) => (bookingFilters[this.q.filter] ?? bookingFilters.alle)(b) && (childMatch(b, s) || b.buchungsnummer.toLowerCase().includes(s)))
  }
  private async cancelMarked() {
    const n = this.marked.size
    const ok = await confirmDialog({ title: 'Buchungen stornieren?', text: `${n} ${n === 1 ? 'Buchung' : 'Buchungen'} vollständig stornieren? Alle Tage werden frei, jede Familie erhält eine Mail.`, confirm: 'Buchungen stornieren', danger: true })
    if (!ok) return
    await this.act(async () => {
      await api.post('/internal/holiday/bulk-cancel', { buchungen: [...this.marked] })
      this.marked = new Set()
    }, `${n} ${n === 1 ? 'Buchung' : 'Buchungen'} storniert. Die Familien erhalten eine Mail.`)
  }
  view() {
    const p = this.p!
    const set = (k: 'tag' | 'ende') => (e: Event) => this.set({ [k]: val(e) }, true)
    const rows = this.shown()
    const lead = isLead()
    const count = (k: string) => this.rows.filter(bookingFilters[k]).length
    const filtered = this.q.suche || this.q.filter !== 'alle' || this.q.tag || this.q.ende
    const cols: Column<BookingRow>[] = [
      { key: 'nachname', label: 'Kind', value: (b) => `${b.nachname}, ${b.vorname}` },
      { key: 'buchungsnummer', label: 'Nummer' },
      { key: 'hinweis', label: 'Hinweis', sort: false, render: (b) => html`${b.moegliche_doppelbuchung ? badge('doppelt', 'mögliche Doppelbuchung') : nothing} ${b.unbestaetigt ? badge('unbestaetigt', 'unbestätigt') : nothing}` },
      { key: 'klasse', label: 'Klasse' },
      { key: 'plaetze', label: 'Tage', value: (b) => b.plaetze.map((x) => `${weekdayDay(x.datum)} ${x.ende}${x.status !== 'belegt' ? ` (${placeStatus[x.status]})` : ''}`).join(', ') },
      { key: 'kontakt', label: 'Kontakt', value: (b) => `${b.kontakt} ${b.telefon}`, priority: 3 },
      { key: 'quelle', label: 'Quelle', value: (b) => (b.quelle === 'team' ? 'Team' : 'Formular'), priority: 3 },
      { key: 'eingang', label: 'Eingang', value: (b) => instant(b.eingang), sortValue: (b) => b.eingang, priority: 3, numeric: true },
    ]
    return html`${crumbs([{ label: 'Ferien', href: '/internal/holiday' }, { label: p.bezeichnung, href: `/internal/holiday/${p.kennung}` }, { label: 'Buchungen' }])}
      <div class="page-head"><h1>Buchungen</h1>
        ${p.status !== 'archiviert' ? html`<p class="buttons"><a class="button primary" href=${`/internal/holiday/${this.slug}/bookings/new`}>Buchung erfassen</a></p>` : nothing}</div>
      ${periodTabs(this.slug)}
      ${toolbar(
        html`${searchField('Kind oder Nummer', this.q.suche, (v) => this.typed(v))}
          ${filterChips('Hinweis', 'filter', [
            { value: 'alle', label: 'Alle', count: this.rows.length },
            { value: 'unbestaetigt', label: 'Unbestätigt', count: count('unbestaetigt') },
            { value: 'doppelt', label: 'Mögliche Doppelbuchung', count: count('doppelt') },
            { value: 'warteliste', label: 'Warteliste', count: count('warteliste') },
          ], this.q.filter, (v) => this.set({ filter: v }))}
          <button type="button" class="link no-print" aria-expanded=${this.more ? 'true' : 'false'} @click=${() => { this.more = !this.more; this.requestUpdate() }}>Weitere Filter</button>
          ${filtered ? html`<button type="button" class="link reset no-print" @click=${() => { this.more = false; this.set({ ...this.defaults, sortierung: this.q.sortierung }, true) }}>Filter zurücksetzen</button>` : nothing}`,
        `${rows.length} ${rows.length === 1 ? 'Buchung' : 'Buchungen'}`,
        html`<button type="button" class="no-print" @click=${() => window.print()}>Drucken</button>
          ${lead ? html`<a class="button no-print" download href=${`/api/v1/internal/holiday/export/bookings.xlsx${query({ zeitraum: this.slug, kind: this.q.suche, tag: this.q.tag, ende: this.q.ende })}`}>Export (.xlsx)</a>` : nothing}`,
      )}
      ${this.more
        ? html`<div class="more-filters no-print">
            <fv-auswahl label="Tag" .value=${this.q.tag} .options=${[{ value: '', label: 'alle' }, ...p.tage.map((d) => ({ value: d.id, label: weekdayDay(d.datum) }))]} @change=${set('tag')}></fv-auswahl>
            <fv-auswahl label="Abholung" .value=${this.q.ende} .options=${[{ value: '', label: 'alle' }, ...p.zeiten.map((t) => ({ value: t, label: t }))]} @change=${set('ende')}></fv-auswahl>
          </div>`
        : nothing}
      ${stamp()}
      <fv-tabelle label="Buchungen" .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(b: BookingRow) => b.id} .rowHref=${(b: BookingRow) => `/internal/holiday/${this.slug}/bookings/${b.id}`}
        ?selectable=${lead} .selected=${this.marked} .rowLabel=${(b: BookingRow) => `${b.nachname}, ${b.vorname} auswählen`} @selection=${() => this.requestUpdate()}
        .empty=${filtered ? html`Kein Treffer. <button type="button" class="link" @click=${() => this.set({ ...this.defaults }, true)}>Filter zurücksetzen</button>` : 'Noch keine Buchungen.'}
        .columns=${cols} .rows=${rows}></fv-tabelle>
      ${lead && this.marked.size
        ? html`<div class="bulk-bar no-print" role="region" aria-label="Auswahl">
            <strong>${this.marked.size} ausgewählt</strong>
            <button type="button" class="danger" ?disabled=${this.busy} @click=${() => this.cancelMarked()}>Stornieren …</button>
            <button type="button" class="link" @click=${() => { this.marked = new Set(); this.requestUpdate() }}>Auswahl aufheben</button>
          </div>`
        : nothing}`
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
  /** dlg renews a dialog form on each opening, so no old typed text stays in its fields. */
  dlg = 0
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
    const open = b.plaetze.filter((x) => x.status !== 'storniert')
    return html`${crumbs([{ label: 'Ferien', href: '/internal/holiday' }, { label: p.bezeichnung, href: `/internal/holiday/${p.kennung}` }, { label: 'Buchungen', href: `/internal/holiday/${this.slug}/bookings` }, { label: `Nr. ${b.buchungsnummer}` }])}
      <div class="detail-head"><h1>${b.kind.vorname} ${b.kind.nachname} <small>Buchung ${b.buchungsnummer}</small></h1>
        <span class="meta">Eingang ${instant(b.eingang)}, ${b.quelle === 'team' ? 'Team' : 'Formular'}</span></div>
      ${!writable ? html`<fv-meldung kind="warnung">Der Zeitraum ist archiviert und nur lesbar.</fv-meldung>` : nothing}
      <div class="detail-grid"><div>
      <section><h2>Tage</h2>
        <fv-tabelle label="Gebuchte Tage" .rowKey=${(x: Place) => x.id} .columns=${[
          { key: 'datum', label: 'Tag', value: (x: Place) => weekdayDay(x.datum) },
          { key: 'ende', label: 'Abholung' },
          { key: 'status', label: 'Status', render: (x: Place) => badge(x.status, placeStatus[x.status] ?? x.status), value: (x: Place) => placeStatus[x.status] ?? x.status },
          { key: 'aktion', label: 'Aktionen', render: (x: Place) => writable && x.status !== 'storniert'
            ? html`<span class="row-actions no-print">
                ${x.status === 'belegt' ? html`<button type="button" @click=${() => this.openMove(x)}>Umbuchen<span class="visually-hidden">: ${weekdayDay(x.datum)}</span></button>` : nothing}
                ${x.status === 'warteliste' ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/holiday/places/${x.id}/promote`), 'Nachgerückt. Die Familie erhält eine Mail.')}>Nachrücken<span class="visually-hidden">: ${weekdayDay(x.datum)}</span></button>` : nothing}
                <button type="button" class="link" @click=${async () => (await confirmDialog({ title: 'Tag stornieren?', text: `${weekdayDay(x.datum)} stornieren? Der Platz wird frei, die Familie erhält eine Mail.`, confirm: 'Tag stornieren', danger: true })) && this.act(() => api.post(`/internal/holiday/bookings/${b.id}/cancel`, { tage: [x.tag] }), 'Storniert. Die Familie erhält eine Mail.')}>Stornieren …<span class="visually-hidden"> ${weekdayDay(x.datum)}</span></button>
              </span>`
            : '' },
        ] as Column<Place>[]} .rows=${b.plaetze}></fv-tabelle></section>
      <section><h2>Angaben</h2>${entrySummary(b)}</section>
      </div>
      ${writable
        ? html`<aside class="action-panel no-print" aria-label="Aktionen">
            <h2>Aktionen</h2>
            ${open.length > 1
              ? html`<p class="buttons"><button type="button" class="danger" @click=${async () => (await confirmDialog({ title: 'Ganze Buchung stornieren?', text: `Alle ${open.length} Tage der Buchung ${b.buchungsnummer} stornieren? Die Plätze werden frei, die Familie erhält eine Mail.`, confirm: 'Alle Tage stornieren', danger: true })) && this.act(() => api.post(`/internal/holiday/bookings/${b.id}/cancel`, { tage: open.map((x) => x.tag) }), 'Storniert. Die Familie erhält eine Mail.')}>Ganze Buchung stornieren …</button></p>`
              : nothing}
            <p class="rare"><button type="button" class="link" @click=${() => { this.edit = structuredClone({ kind: b.kind, kontakte: b.kontakte, bemerkung: b.bemerkung }); this.openDialog('korrigieren') }}>Angaben korrigieren …</button></p>
          </aside>`
        : nothing}
      </div>
      <fv-dialog id="umbuchen" heading="Umbuchen">
        ${keyed(this.dlg, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.moveDay() }}>
          <p>Von ${this.move.von ? weekdayDay(b.plaetze.find((x) => x.tag === this.move.von)?.datum ?? '') : ''}</p>
          <fv-auswahl label="Nach Tag" .value=${this.move.nach} .error=${this.fe('nach')} .options=${[{ value: '', label: 'Bitte wählen' }, ...p.tage.filter((d) => d.id !== this.move.von).map((d) => ({ value: d.id, label: `${weekdayDay(d.datum)} (${d.frei} frei)`, disabled: d.frei <= 0 }))]} @change=${(e: Event) => (this.move.nach = val(e))}></fv-auswahl>
          <fv-auswahl label="Abholung" .value=${this.move.ende} .options=${[{ value: '', label: 'wie bisher' }, ...p.zeiten.map((t) => ({ value: t, label: t }))]} @change=${(e: Event) => (this.move.ende = val(e))}></fv-auswahl>
          <p class="hint">Die Familie erhält eine Mail.</p>
          <p class="buttons"><button class="primary" ?disabled=${this.busy}>Umbuchen</button><button type="button" @click=${() => this.closeDialog('umbuchen')}>Abbrechen</button></p>
        </form>`)}
      </fv-dialog>
      <fv-dialog id="korrigieren" heading="Angaben korrigieren">
        ${this.edit
          ? keyed(this.edit, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.correct() }}>
              <bt-kontakte section="kind" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
              <bt-kontakte section="kontakte" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button><button type="button" @click=${() => this.closeDialog('korrigieren')}>Abbrechen</button></p></form>`)
          : nothing}
      </fv-dialog>`
  }
  private openMove(x: Place) {
    this.move = { von: x.tag, nach: '', ende: x.ende }
    this.dlg++
    this.openDialog('umbuchen')
  }
  private async moveDay() {
    if (await this.act(() => api.post(`/internal/holiday/bookings/${this.b!.id}/move`, this.move), 'Umgebucht. Die Familie erhält eine Mail.')) this.closeDialog('umbuchen')
  }
  private async correct() {
    if (await this.act(() => api.patch(`/internal/holiday/bookings/${this.b!.id}`, entryBody(this.edit!)), 'Angaben korrigiert.')) this.closeDialog('korrigieren')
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
