// Internal lunch pages: school years, registrations, day list and meal counts.

import { html, nothing } from 'lit'
import { api, query } from '../../ui/src/api'
import { Page, stamp } from '../../ui/src/page'
import { day, instant, today, weekdays, weekdayDay, localInput, fromLocalInput } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import type { Column } from '../../ui/src/elements'
import { emptyEntry, entryBody, entrySummary, type Entry } from './entry'
import { planSummary, mealLabel, type Plan } from './plan'
import { isLead, statusButtons, statusLabel, windowText, val, type Year } from './common'

const regStatus: Record<string, string> = { eingegangen: 'eingegangen', uebernommen: 'übernommen', abgelehnt: 'abgelehnt', beendet: 'beendet' }

export class BtSchuljahre extends Page {
  years: Year[] = []
  form = { kennung: '', bezeichnung: '', beginn: '', ende: '' }
  async load() {
    this.years = await api.get<Year[]>('/intern/mittag/schuljahre')
  }
  view() {
    return html`<h1>Mittagsbetreuung</h1>
      <fv-tabelle .columns=${[
        { key: 'bezeichnung', label: 'Schuljahr', render: (y: Year) => html`<a href=${`/intern/mittag/${y.kennung}`}>${y.bezeichnung}</a>`, value: (y: Year) => y.bezeichnung },
        { key: 'beginn', label: 'Zeitraum', value: (y: Year) => `${day(y.beginn)} bis ${day(y.ende)}` },
        { key: 'status', label: 'Status', value: (y: Year) => statusLabel[y.status] ?? y.status },
        { key: 'x', label: '', sort: false, render: (y: Year) => html`<a href=${`/intern/mittag/${y.kennung}/tag/${today()}`}>Tagesliste</a> · <a href=${`/intern/mittag/${y.kennung}/anmeldungen`}>Anmeldungen</a>` },
      ] as Column<Year>[]} .rows=${this.years}></fv-tabelle>
      ${isLead()
        ? html`<h2>Neues Schuljahr</h2>
            <form @submit=${(e: Event) => { e.preventDefault(); void this.create() }}>
              <div class="zeile">
                <fv-feld label="Kennung" required hint="zum Beispiel 2027-28" .error=${this.fe('kennung')} @input=${(e: Event) => (this.form.kennung = val(e))}></fv-feld>
                <fv-feld label="Bezeichnung" required hint="Schuljahr 2027/28" .error=${this.fe('bezeichnung')} @input=${(e: Event) => (this.form.bezeichnung = val(e))}></fv-feld>
              </div>
              <div class="zeile">
                <fv-feld label="Erster Schultag" type="date" required .error=${this.fe('beginn')} @input=${(e: Event) => (this.form.beginn = val(e))}></fv-feld>
                <fv-feld label="Letzter Schultag" type="date" required .error=${this.fe('ende')} @input=${(e: Event) => (this.form.ende = val(e))}></fv-feld>
              </div>
              <p class="knoepfe"><button class="primaer" ?disabled=${this.busy}>Anlegen</button></p>
            </form>`
        : nothing}`
  }
  private async create() {
    let slug = ''
    const ok = await this.act(async () => {
      slug = (await api.post<Year>('/intern/mittag/schuljahre', this.form)).kennung
    }, '', false)
    if (ok) navigate(`/intern/mittag/${slug}`)
  }
}

export class BtSchuljahr extends Page {
  static properties = { slug: {} }
  declare slug: string
  y: Year | null = null
  f: Record<string, string> = {}
  times: Record<string, string> = {}
  mealDays = new Set<string>()
  async load() {
    this.y = await api.get<Year>(`/intern/mittag/schuljahre/${this.slug}`)
    const y = this.y
    this.f = { bezeichnung: y.bezeichnung, beginn: y.beginn, ende: y.ende, von: localInput(y.anmeldung_von), bis: localInput(y.anmeldung_bis), hinweis: y.hinweis }
    this.times = Object.fromEntries(weekdays.map(([wd]) => [wd, (y.zeiten_je_tag[wd] ?? []).join(', ')]))
    this.mealDays = new Set(y.essenstage)
  }
  hasData() {
    return !!this.y
  }
  private save() {
    const zeiten: Record<string, string[]> = {}
    for (const [wd] of weekdays) {
      const t = this.times[wd].split(/[ ,;]+/).map((s) => s.trim()).filter(Boolean)
      if (t.length) zeiten[wd] = t
    }
    return this.act(() => api.patch(`/intern/mittag/schuljahre/${this.y!.id}`, {
      bezeichnung: this.f.bezeichnung, beginn: this.f.beginn, ende: this.f.ende, hinweis: this.f.hinweis,
      anmeldung_von: fromLocalInput(this.f.von), anmeldung_bis: fromLocalInput(this.f.bis), zeiten_je_tag: zeiten, essenstage: [...this.mealDays],
    }), 'Gespeichert.')
  }
  view() {
    const y = this.y!
    const lead = isLead() && y.status !== 'archiviert'
    const inp = (k: string) => (e: Event) => (this.f[k] = val(e))
    return html`<h1>${y.bezeichnung}</h1>
      <p>Status: <strong>${statusLabel[y.status]}</strong> · Anmeldung: ${windowText(y)} · <a href=${`/mittag/${y.kennung}`}>öffentliches Formular</a></p>
      ${statusButtons(y.status, (to) => this.act(() => api.post(`/intern/mittag/schuljahre/${y.id}/status`, { status: to }), 'Status geändert.'))}
      <p class="knoepfe no-print">
        <a class="knopf" href=${`/intern/mittag/${y.kennung}/anmeldungen`}>Anmeldungen</a>
        <a class="knopf" href=${`/intern/mittag/${y.kennung}/tag/${today()}`}>Tagesliste</a>
        <a class="knopf" href=${`/intern/mittag/${y.kennung}/essen/${today()}`}>Essensmengen</a>
      </p>
      ${lead
        ? html`<h2>Einstellungen</h2>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
            <fv-feld label="Bezeichnung" required .value=${this.f.bezeichnung} .error=${this.fe('bezeichnung')} @input=${inp('bezeichnung')}></fv-feld>
            <div class="zeile">
              <fv-feld label="Erster Schultag" type="date" .value=${this.f.beginn} .error=${this.fe('beginn')} @input=${inp('beginn')}></fv-feld>
              <fv-feld label="Letzter Schultag" type="date" .value=${this.f.ende} .error=${this.fe('ende')} @input=${inp('ende')}></fv-feld>
            </div>
            <div class="zeile">
              <fv-feld label="Anmeldung ab" type="datetime-local" .value=${this.f.von} @input=${inp('von')}></fv-feld>
              <fv-feld label="Anmeldung bis" type="datetime-local" .value=${this.f.bis} .error=${this.fe('anmeldung_bis')} @input=${inp('bis')}></fv-feld>
            </div>
            <fieldset><legend>Endzeiten je Wochentag und Essenstage</legend>
              ${weekdays.map(([wd, name]) => html`<div class="zeile">
                <fv-feld label=${`${name}: Endzeiten`} hint="durch Komma getrennt, z. B. 13:00, 14:00, 16:00" .value=${this.times[wd]} @input=${(e: Event) => (this.times[wd] = val(e))}></fv-feld>
                <label class="check"><input type="checkbox" .checked=${this.mealDays.has(wd)} @change=${(e: Event) => ((e.target as HTMLInputElement).checked ? this.mealDays.add(wd) : this.mealDays.delete(wd))} /><span>Mittagessen am ${name}</span></label>
              </div>`)}
              ${this.fe('zeiten_je_tag') ? html`<p class="fehlertext">Bitte Zeiten im Format HH:MM angeben.</p>` : nothing}
            </fieldset>
            <fv-feld label="Hinweis" type="textarea" .value=${this.f.hinweis} @input=${inp('hinweis')}></fv-feld>
            <p class="knoepfe"><button class="primaer" ?disabled=${this.busy}>Speichern</button></p>
          </form>`
        : html`<dl class="angaben"><dt>Zeitraum</dt><dd>${day(y.beginn)} bis ${day(y.ende)}</dd>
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

export class BtAnmeldungen extends Page {
  static properties = { slug: {} }
  declare slug: string
  rows: RegRow[] = []
  filter = { kind: '', wochentag: '', ende: '', status: '', datum: today() }
  async load() {
    this.rows = await api.get<RegRow[]>(`/intern/mittag/schuljahre/${this.slug}/anmeldungen${query(this.filter)}`)
  }
  hasData() {
    return true
  }
  view() {
    const set = (k: keyof typeof this.filter) => (e: Event) => {
      this.filter[k] = val(e)
      void this.reload()
    }
    const planText = (r: RegRow) =>
      r.aktueller_plan ? weekdays.filter(([wd]) => r.aktueller_plan!.wochenplan[wd]).map(([wd, n]) => `${n.slice(0, 2)} ${r.aktueller_plan!.wochenplan[wd].ende}`).join(', ') : ''
    return html`<h1>Anmeldungen</h1>
      <p class="no-print"><a href=${`/intern/mittag/${this.slug}`}>Schuljahr</a> · <a href=${`/intern/mittag/${this.slug}/anmeldungen/neu`}>Anmeldung erfassen</a></p>
      <form class="zeile no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Kind" type="search" .value=${this.filter.kind} @change=${set('kind')}></fv-feld>
        <fv-auswahl label="Wochentag" .value=${this.filter.wochentag} .options=${[{ value: '', label: 'alle' }, ...weekdays.map(([v, l]) => ({ value: v, label: l }))]} @change=${set('wochentag')}></fv-auswahl>
        <fv-feld label="Ende" hint="HH:MM" .value=${this.filter.ende} @change=${set('ende')}></fv-feld>
        <fv-auswahl label="Status" .value=${this.filter.status} .options=${[{ value: '', label: 'alle' }, ...Object.entries(regStatus).map(([v, l]) => ({ value: v, label: l }))]} @change=${set('status')}></fv-auswahl>
        <fv-feld label="Plan am" type="date" .value=${this.filter.datum} @change=${set('datum')}></fv-feld>
      </form>
      ${stamp()}
      <fv-tabelle .columns=${[
        { key: 'nachname', label: 'Kind', render: (r: RegRow) => html`<a href=${`/intern/mittag/${this.slug}/anmeldungen/${r.id}`}>${r.nachname}, ${r.vorname}</a>`, value: (r: RegRow) => `${r.nachname} ${r.vorname}` },
        { key: 'klasse', label: 'Klasse' },
        { key: 'status', label: 'Status', value: (r: RegRow) => regStatus[r.status] ?? r.status },
        { key: 'beginn', label: 'Beginn', value: (r: RegRow) => day(r.beginn) },
        { key: 'plan', label: 'Plan', value: planText },
        { key: 'kontakt', label: 'Kontakt', value: (r: RegRow) => `${r.kontakt} ${r.telefon}` },
        { key: 'eingang', label: 'Eingang', value: (r: RegRow) => instant(r.eingang) },
      ] as Column<RegRow>[]} .rows=${this.rows}></fv-tabelle>
      <p class="knoepfe no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        ${isLead() ? html`<a class="knopf" href=${`/api/v1/intern/mittag/export/anmeldungen.xlsx${query({ schuljahr: this.slug, ...this.filter })}`} download>Export (.xlsx)</a>` : nothing}
      </p>`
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

export class BtAnmeldung extends Page {
  static properties = { slug: {}, rid: {} }
  declare slug: string
  declare rid: string
  r: RegDetail | null = null
  edit: Entry | null = null
  plan: Plan = {}
  validFrom = today()
  lastDay = today()
  async load() {
    this.r = await api.get<RegDetail>(`/intern/mittag/anmeldungen/${this.rid}`)
  }
  hasData() {
    return !!this.r
  }
  view() {
    const r = this.r!
    const y = r.schuljahr
    const writable = y.status !== 'archiviert'
    return html`<h1>${r.kind.vorname} ${r.kind.nachname}</h1>
      <p><a href=${`/intern/mittag/${this.slug}/anmeldungen`}>Alle Anmeldungen</a> · ${y.bezeichnung}</p>
      <dl class="angaben"><dt>Status</dt><dd>${regStatus[r.status] ?? r.status}</dd><dt>Beginn</dt><dd>${day(r.beginn)}</dd>
        ${r.beendet_zum ? html`<dt>Letzter Tag</dt><dd>${day(r.beendet_zum)}</dd>` : nothing}
        <dt>Eingang</dt><dd>${instant(r.eingang)} (${r.quelle === 'team' ? 'Team' : 'Formular'})</dd></dl>
      ${entrySummary(r)}
      ${writable && r.status === 'eingegangen' && isLead()
        ? html`<p class="knoepfe"><button class="primaer" @click=${() => this.act(() => api.post(`/intern/mittag/anmeldungen/${r.id}/uebernehmen`), 'Übernommen. Die Familie erhält eine Mail.')}>Übernehmen</button>
            <button @click=${() => this.act(() => api.post(`/intern/mittag/anmeldungen/${r.id}/ablehnen`), 'Abgelehnt.')}>Ablehnen</button></p>`
        : nothing}
      <h2>Wochenpläne</h2>
      ${r.plaene.map((p) => html`<h3>ab ${weekdayDay(p.gueltig_ab)}${p.erfasst_von ? ` (erfasst von ${p.erfasst_von})` : ''}</h3>${planSummary(p.wochenplan, y.essenstage)}`)}
      ${writable
        ? html`<details class="no-print"><summary>Plan ändern ab Datum</summary>
            <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/intern/mittag/anmeldungen/${r.id}/plaene`, { gueltig_ab: this.validFrom, wochenplan: this.plan }), 'Neuer Plan gespeichert.') }}>
              <fv-feld label="Gültig ab" type="date" required .value=${this.validFrom} .error=${this.fe('gueltig_ab')} @input=${(e: Event) => (this.validFrom = val(e))}></fv-feld>
              <bt-wochenplan .plan=${this.plan} .zeiten=${y.zeiten_je_tag} .essenstage=${y.essenstage} .errors=${this.actionError?.fields ?? {}}></bt-wochenplan>
              <p class="knoepfe"><button class="primaer" ?disabled=${this.busy}>Plan speichern</button></p>
            </form></details>
          ${r.status === 'uebernommen'
            ? html`<details class="no-print"><summary>Betreuung beenden</summary>
                <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/intern/mittag/anmeldungen/${r.id}/beenden`, { letzter_tag: this.lastDay }), 'Ende gespeichert.') }}>
                  <fv-feld label="Letzter Betreuungstag" type="date" required .value=${this.lastDay} .error=${this.fe('letzter_tag')} @input=${(e: Event) => (this.lastDay = val(e))}></fv-feld>
                  <p class="knoepfe"><button ?disabled=${this.busy}>Beenden</button></p>
                </form></details>`
            : nothing}
          <details class="no-print" @toggle=${() => { if (!this.edit) { this.edit = structuredClone({ kind: r.kind, kontakte: r.kontakte, bemerkung: r.bemerkung }); this.requestUpdate() } }}>
            <summary>Angaben korrigieren</summary>
            ${this.edit
              ? html`<form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.patch(`/intern/mittag/anmeldungen/${r.id}`, entryBody(this.edit!)), 'Angaben korrigiert.') }}>
                  <bt-kontakte teil="kind" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <bt-kontakte teil="kontakte" .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></bt-kontakte>
                  <p class="knoepfe"><button class="primaer" ?disabled=${this.busy}>Speichern</button></p></form>`
              : nothing}
          </details>`
        : html`<p>Das Schuljahr ist archiviert und nur lesbar.</p>`}`
  }
}

/** Staff enters a registration for parents on the phone: the same function as the public form. */
export class BtMittagErfassen extends Page {
  static properties = { slug: {} }
  declare slug: string
  y: Year | null = null
  entry: Entry = emptyEntry()
  plan: Plan = {}
  start = ''
  key = crypto.randomUUID()
  async load() {
    this.y = await api.get<Year>(`/intern/mittag/schuljahre/${this.slug}`)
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
        <bt-kontakte teil="kind" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <bt-kontakte teil="kontakte" .data=${this.entry} .errors=${errs}></bt-kontakte>
        <fv-feld label="Erster Betreuungstag" type="date" required .value=${this.start} .error=${this.fe('beginn')} @input=${(e: Event) => (this.start = val(e))}></fv-feld>
        <bt-wochenplan .plan=${this.plan} .zeiten=${y.zeiten_je_tag} .essenstage=${y.essenstage} .errors=${errs}></bt-wochenplan>
        <p class="knoepfe"><button class="primaer" ?disabled=${this.busy}>Anmeldung speichern</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const ok = await this.act(async () => {
      id = (await api.post<{ id: string }>(`/intern/mittag/schuljahre/${this.y!.id}/anmeldungen`, {
        vorgang: this.key, ...entryBody(this.entry), beginn: this.start, wochenplan: this.plan, datenschutz_fassung: 0,
      })).id
    }, '', false)
    if (ok) navigate(`/intern/mittag/${this.slug}/anmeldungen/${id}`)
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
}

export class BtTagesliste extends Page {
  static properties = { slug: {}, datum: {} }
  declare slug: string
  declare datum: string
  data: { datum: string; erstellt: string; teilnehmer: Participant[]; essen: Meals } | null = null
  async load() {
    this.data = await api.get(`/intern/mittag/tagesliste${query({ schuljahr: this.slug, datum: this.datum })}`)
  }
  view() {
    const d = this.data!
    let lastEnd = ''
    return html`<h1>Mittagsbetreuung ${weekdayDay(d.datum)}</h1>
      <form class="zeile no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Datum" type="date" .value=${d.datum} @change=${(e: Event) => navigate(`/intern/mittag/${this.slug}/tag/${val(e)}`)}></fv-feld>
      </form>
      ${stamp(d.erstellt)}
      <p><strong>${d.teilnehmer.length} Kinder</strong> · Essen: ${d.essen.vegetarisch} vegetarisch, ${d.essen.nicht_vegetarisch} nicht vegetarisch</p>
      <div class="tabelle-rahmen"><table>
        <thead><tr><th>Ende</th><th>Kind</th><th>Klasse</th><th>Essen</th><th>Telefon</th><th class="no-print">Anwesend</th></tr></thead>
        <tbody>${d.teilnehmer.length === 0
          ? html`<tr><td colspan="6">An diesem Tag ist kein Kind angemeldet.</td></tr>`
          : d.teilnehmer.map((p) => {
              const head = p.ende !== lastEnd
              lastEnd = p.ende
              return html`<tr class=${head ? 'gruppe' : ''}><td>${head ? `${p.ende} Uhr` : ''}</td><td>${p.nachname}, ${p.vorname}</td><td>${p.klasse}</td><td>${mealLabel(p.essen)}</td><td>${p.telefon}</td><td class="no-print">☐</td></tr>`
            })}</tbody>
      </table></div>
      <p class="knoepfe no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="knopf" download href=${`/api/v1/intern/mittag/export/tagesliste.xlsx${query({ schuljahr: this.slug, datum: d.datum })}`}>Export (.xlsx)</a>
        <a class="knopf" href=${`/intern/mittag/${this.slug}/essen/${d.datum}`}>Essensmengen der Woche</a>
      </p>`
  }
}

export class BtEssensliste extends Page {
  static properties = { slug: {}, datum: {} }
  declare slug: string
  declare datum: string
  data: { woche: string; erstellt: string; tage: Meals[] } | null = null
  async load() {
    this.data = await api.get(`/intern/mittag/essen${query({ schuljahr: this.slug, woche: this.datum })}`)
  }
  view() {
    const d = this.data!
    const sum = d.tage.reduce((a, m) => ({ v: a.v + m.vegetarisch, n: a.n + m.nicht_vegetarisch }), { v: 0, n: 0 })
    return html`<h1>Essensmengen Woche ab ${day(d.woche)}</h1>
      <form class="zeile no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Tag der Woche" type="date" .value=${this.datum} @change=${(e: Event) => navigate(`/intern/mittag/${this.slug}/essen/${val(e)}`)}></fv-feld>
      </form>
      ${stamp(d.erstellt)}
      <div class="tabelle-rahmen"><table>
        <thead><tr><th>Tag</th><th>vegetarisch</th><th>nicht vegetarisch</th><th>gesamt</th></tr></thead>
        <tbody>${d.tage.map((m) => html`<tr><td>${weekdayDay(m.datum)}</td><td>${m.vegetarisch}</td><td>${m.nicht_vegetarisch}</td><td>${m.gesamt}</td></tr>`)}
          <tr><th>Woche</th><th>${sum.v}</th><th>${sum.n}</th><th>${sum.v + sum.n}</th></tr></tbody>
      </table></div>
      <p class="hinweis">Kinder mit „kein Essen“ zählen nicht. Die Liste enthält keine Namen.</p>
      <p class="knoepfe no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="knopf" download href=${`/api/v1/intern/mittag/export/essen.xlsx${query({ schuljahr: this.slug, woche: d.woche })}`}>Export (.xlsx)</a>
      </p>`
  }
}

for (const [n, c] of [
  ['bt-schuljahre', BtSchuljahre], ['bt-schuljahr', BtSchuljahr], ['bt-anmeldungen', BtAnmeldungen], ['bt-anmeldung', BtAnmeldung],
  ['bt-mittag-erfassen', BtMittagErfassen], ['bt-tagesliste', BtTagesliste], ['bt-essensliste', BtEssensliste],
] as const)
  customElements.define(n, c)
