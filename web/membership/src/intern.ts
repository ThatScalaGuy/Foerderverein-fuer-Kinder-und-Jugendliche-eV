import '../../ui/src/styles.css'
import '../../ui/src/intern.css'
import { html, nothing } from 'lit'
import { api, query, hasRole, requestKey, ApiError } from '../../ui/src/api'
import { Page, startIntern, stamp, shared, asError, errorContent } from '../../ui/src/page'
import { day, instant, today } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import { badge, toolbar, searchField, filterChips, queryState, writeQuery, debounce } from '../../ui/src/list'
import { actionLabel, fieldLabels } from '../../ui/src/labels'
import { defineOps, opsRoutes, opsNav, failedMails, FvTexts } from '../../ui/src/ops'
import type { Hit } from '../../ui/src/search'
import '../../ui/src/search'
import { toast, confirmDialog } from '../../ui/src/feedback'
import type { Column } from '../../ui/src/elements'
import { emptyPerson, roleLabel, masked, val, type Person, type Relative } from './forms'

const BOARD = ['mitglied-vorstand']
const MANDATE = ['mitglied-mandat']
/** OPS is the only group that sees the operations pages (D32). */
const OPS = ['mitglied-betrieb']
const canBank = () => hasRole(...MANDATE)

/** mandateVersion is the mandate text version shown to the member now; it is stored with every mandate. */
const mandateVersion = async (): Promise<number | null> => {
  try {
    return (await api.get<{ mandat: { fassung: number } }>('/formulare/beitritt')).mandat.fassung
  } catch {
    return null // unknown: saving a mandate waits, the rest of the page still works
  }
}

const statusLabel: Record<string, string> = {
  aktiv: 'aktiv', gekuendigt: 'gekündigt', eingegangen: 'eingegangen', in_pruefung: 'in Prüfung', aufgenommen: 'aufgenommen',
  abgelehnt: 'abgelehnt', zurueckgezogen: 'zurückgezogen', zugeordnet: 'zugeordnet', bestaetigt: 'bestätigt', zurueckgewiesen: 'zurückgewiesen',
}
const label = (s: string) => statusLabel[s] ?? s

interface MemberRow extends Person {
  id: string
  mitgliedsnummer: number
  status: string
  eintritt_am: string
  austritt_am?: string
  quelle: string
}
interface Duplicate {
  art: 'mitglied' | 'antrag'
  id: string
  name: string
  mitgliedsnummer?: number
  grund: string
}

interface Overview {
  offene_antraege: number
  offene_kuendigungen: number
  mitglieder: number
  zustellfehler: number
  anstehende_austritte: MemberRow[]
}
/** overview is shared by the start page and the sidebar counters, so a start asks only once. */
const overview = shared(() => api.get<Overview>('/internal/overview'))

/** block shows one list of the start page, or its own load error, so one failed list keeps the rest. */
function block<T>(title: string, rows: T[] | Error | null, all: string, allLabel: string, none: string, table: (rows: T[]) => unknown) {
  return html`<div class="block-head"><h2>${title}${Array.isArray(rows) ? ` (${rows.length})` : ''}</h2><a href=${all}>${allLabel}</a></div>
    ${rows instanceof Error
      ? html`<fv-meldung kind="fehler">${errorContent(rows as ApiError)}</fv-meldung>`
      : rows === null
        ? nothing
        : rows.length === 0
          ? html`<p class="empty-note">${none}</p>`
          : table(rows)}`
}

class MvOverview extends Page {
  d: Overview | null = null
  apps: AppRow[] | Error | null = null
  cancels: Cancellation[] | Error | null = null
  async load() {
    const lists = Promise.all([
      api.get<AppRow[]>('/internal/applications').then((r) => r.filter(openApp), asError),
      api.get<Cancellation[]>('/internal/cancellations').then((r) => r.filter(openCancel), asError),
    ])
    this.d = await overview()
    ;[this.apps, this.cancels] = await lists
  }
  view() {
    const d = this.d!
    return html`<h1>Übersicht</h1>${stamp()}
      <p class="quick no-print">
        <a class="button" href="/internal/members/new">Papierantrag erfassen</a>
        <a class="button" href="/internal/cancellations/new">Papierkündigung erfassen</a>
        <a class="button" href="/internal/mailings/new">Neue Rundmail</a>
      </p>
      ${d.zustellfehler
        ? html`<fv-meldung kind="warnung">${d.zustellfehler === 1 ? '1 Mail konnte' : `${d.zustellfehler} Mails konnten`} nicht zugestellt werden.
            ${hasRole(...OPS) ? html`<a href="/internal/ops/outbox">Postausgang ansehen</a>` : 'Bitte die Betriebsgruppe informieren.'}</fv-meldung>`
        : nothing}
      ${block('Offene Anträge', this.apps, '/internal/applications', 'Alle Anträge', 'Keine offenen Anträge.', (rows) => html`<fv-tabelle label="Offene Anträge"
          .rowKey=${(a: AppRow) => a.id} .rowHref=${(a: AppRow) => `/internal/applications/${a.id}`} .columns=${appColumns} .rows=${rows}></fv-tabelle>`)}
      ${block('Offene Kündigungen', this.cancels, '/internal/cancellations', 'Alle Kündigungen', 'Keine offenen Kündigungen.', (rows) => html`<fv-tabelle label="Offene Kündigungen"
          .rowKey=${(c: Cancellation) => c.id} .rowHref=${(c: Cancellation) => `/internal/cancellations/${c.id}`} .columns=${cancelColumns} .rows=${rows}></fv-tabelle>`)}
      <div class="block-head"><h2>Austritte in den nächsten 60 Tagen (${d.anstehende_austritte.length})</h2><span>Mitglieder gesamt: ${d.mitglieder}</span></div>
      ${d.anstehende_austritte.length === 0
        ? html`<p class="empty-note">Keine Austritte in den nächsten 60 Tagen.</p>`
        : html`<ul>${d.anstehende_austritte.map((m) => html`<li>${day(m.austritt_am!)} <a href=${`/internal/members/${m.id}`}>${m.nachname}, ${m.vorname}</a> (${m.mitgliedsnummer})</li>`)}</ul>`}`
  }
}

interface AppRow extends Person {
  id: string
  status: string
  eingang: string
  angehoerige: Relative[]
  eintritt_wunsch: string
  notiz: string
  entschieden_von: string
  entschieden_am?: string
  bankdaten_vorhanden: boolean
  mitglied: string
  kontoinhaber?: string
  iban_ende?: string
  mandat_fassung: number
  moegliche_dubletten?: Duplicate[]
}

const openApp = (a: { status: string }) => a.status === 'eingegangen' || a.status === 'in_pruefung'
const openCancel = (c: { status: string }) => c.status === 'eingegangen' || c.status === 'zugeordnet'
const statusBadge = (s: string) => badge(s, label(s))
const appColumns: Column<AppRow>[] = [
  { key: 'nachname', label: 'Name', value: (a) => `${a.nachname}, ${a.vorname}` },
  { key: 'eingang', label: 'Eingang', value: (a) => instant(a.eingang), sortValue: (a) => a.eingang, numeric: true },
  { key: 'status', label: 'Status', render: (a) => statusBadge(a.status), value: (a) => label(a.status) },
  { key: 'ort', label: 'Ort', value: (a) => `${a.plz} ${a.ort}` },
]
const cancelColumns: Column<Cancellation>[] = [
  { key: 'nachname', label: 'Name', value: (c) => `${c.nachname}, ${c.vorname}` },
  { key: 'eingang', label: 'Eingang', value: (c) => instant(c.eingang), sortValue: (c) => c.eingang, numeric: true },
  { key: 'status', label: 'Status', render: (c) => statusBadge(c.status), value: (c) => label(c.status) },
  { key: 'mitgliedsnummer_angabe', label: 'Angabe', value: (c) => (c.mitgliedsnummer_angabe ? `Nr. ${c.mitgliedsnummer_angabe}` : '') },
  { key: 'quelle', label: 'Quelle', value: (c) => (c.quelle === 'papier' ? 'Papier' : c.quelle === 'formular' ? 'Formular' : c.quelle), priority: 3 },
]

/** StatusList is a list with a name search and status chips, filtered in the browser. */
abstract class StatusList<T extends { status: string; vorname: string; nachname: string }> extends Page {
  rows: T[] = []
  defaults = { status: 'offen', suche: '', sortierung: '-eingang' }
  q = queryState(this.defaults)
  private typed = debounce((v: string) => this.set({ suche: v }))
  abstract isOpen: (r: T) => boolean
  abstract statuses: string[]
  abstract text: (r: T) => string
  hasData() {
    return true
  }
  set(change: Partial<typeof this.q>) {
    Object.assign(this.q, change)
    writeQuery(this.q, this.defaults)
    this.requestUpdate()
  }
  shown() {
    const s = this.q.suche.trim().toLowerCase()
    return this.rows.filter((r) => (this.q.status === 'alle' || (this.q.status === 'offen' ? this.isOpen(r) : r.status === this.q.status)) && this.text(r).toLowerCase().includes(s))
  }
  bar(searchLabel: string) {
    const rows = this.shown()
    const count = (s: string) => this.rows.filter((r) => r.status === s).length
    return toolbar(
      html`${searchField(searchLabel, this.q.suche, (v) => this.typed(v))}
        ${filterChips('Status', 'status', [
          { value: 'offen', label: 'Offen', count: this.rows.filter((r) => this.isOpen(r)).length },
          { value: 'alle', label: 'Alle', count: this.rows.length },
          ...this.statuses.map((s) => ({ value: s, label: label(s).replace(/^./, (c) => c.toUpperCase()), count: count(s) })),
        ], this.q.status, (v) => this.set({ status: v }))}
        ${this.q.suche || this.q.status !== 'offen' ? html`<button type="button" class="link reset" @click=${() => this.set({ ...this.defaults, sortierung: this.q.sortierung })}>Filter zurücksetzen</button>` : nothing}`,
      `${rows.length} ${rows.length === 1 ? 'Eintrag' : 'Einträge'}`,
    )
  }
  empty(none: string) {
    return this.rows.length === 0 || (!this.q.suche && this.q.status === 'offen')
      ? none
      : html`Kein Treffer${this.q.suche ? ` für ‚${this.q.suche}‘` : ''}. <button type="button" class="link" @click=${() => this.set({ ...this.defaults, status: 'alle' })}>Filter zurücksetzen</button>`
  }
}

class MvApplications extends StatusList<AppRow> {
  statuses = ['eingegangen', 'in_pruefung', 'aufgenommen', 'abgelehnt', 'zurueckgezogen']
  isOpen = openApp
  text = (a: AppRow) => `${a.vorname} ${a.nachname} ${a.nachname}, ${a.vorname} ${a.plz} ${a.ort}`
  async load() {
    this.rows = await api.get<AppRow[]>('/internal/applications')
  }
  view() {
    return html`<div class="page-head"><h1>Anträge</h1><p class="buttons"><a class="button primary" href="/internal/members/new">Papierantrag erfassen</a></p></div>
      ${this.bar('Name oder Ort')}
      <fv-tabelle label="Anträge" .empty=${this.empty('Keine offenen Anträge.')} .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(a: AppRow) => a.id} .rowHref=${(a: AppRow) => `/internal/applications/${a.id}`} .columns=${appColumns} .rows=${this.shown()}></fv-tabelle>`
  }
}

class MvApplication extends Page {
  static properties = { aid: {} }
  declare aid: string
  a: AppRow | null = null
  note = ''
  joined = today()
  async load() {
    this.a = await api.get<AppRow>(`/internal/applications/${this.aid}`)
    this.note = this.a.notiz
  }
  hasData() {
    return !!this.a
  }
  view() {
    const a = this.a!
    const open = a.status === 'eingegangen' || a.status === 'in_pruefung'
    return html`<h1>Antrag ${a.vorname} ${a.nachname}</h1>
      <p><a href="/internal/applications">Alle Anträge</a> · Status: <strong>${label(a.status)}</strong> · Eingang ${instant(a.eingang)}</p>
      ${a.moegliche_dubletten?.length
        ? html`<fv-meldung kind="fehler"><strong>Mögliche Dublette:</strong> ${a.moegliche_dubletten.map((d) => html`<a href=${d.art === 'mitglied' ? `/internal/members/${d.id}` : `/internal/applications/${d.id}`}>${d.name}${d.mitgliedsnummer ? ` (${d.mitgliedsnummer})` : ''}</a> `)}</fv-meldung>`
        : nothing}
      <dl class="details">
        <dt>Anschrift</dt><dd>${a.strasse}, ${a.plz} ${a.ort}</dd>
        <dt>Kontakt</dt><dd>${a.email}${a.telefon ? `, ${a.telefon}` : ''}</dd>
        ${a.eintritt_wunsch ? html`<dt>Beginn gewünscht</dt><dd>${day(a.eintritt_wunsch)}</dd>` : nothing}
        ${a.angehoerige.map((r) => html`<dt>${roleLabel(r.rolle)}</dt><dd>${r.vorname} ${r.nachname}${r.email ? `, ${r.email}` : ''}${r.im_verteiler ? ' (Verteiler)' : ''}</dd>`)}
        <dt>Mandat</dt><dd>${a.bankdaten_vorhanden ? (a.kontoinhaber ? `${a.kontoinhaber}, IBAN endet auf ${a.iban_ende}` : 'Bankdaten vorhanden') : 'keine Bankdaten'} (Fassung ${a.mandat_fassung})</dd>
        ${a.entschieden_von ? html`<dt>Entschieden</dt><dd>${a.entschieden_von}${a.entschieden_am ? `, ${instant(a.entschieden_am)}` : ''}</dd>` : nothing}
        ${a.mitglied ? html`<dt>Mitglied</dt><dd><a href=${`/internal/members/${a.mitglied}`}>Zur Akte</a></dd>` : nothing}
      </dl>
      ${open
        ? html`<fv-feld label="Notiz" type="textarea" .value=${this.note} @input=${(e: Event) => (this.note = val(e))}></fv-feld>
          <p class="buttons">
            ${a.status === 'eingegangen' ? html`<button @click=${() => this.act(() => api.post(`/internal/applications/${a.id}/check`, { notiz: this.note }), 'In Prüfung.')}>In Prüfung nehmen</button>` : nothing}
            <button class="danger" @click=${async () => (await confirmDialog({ title: 'Antrag ablehnen?', text: 'Antrag ablehnen? Die Bankdaten werden gelöscht.', confirm: 'Antrag ablehnen', danger: true })) && this.act(() => api.post(`/internal/applications/${a.id}/reject`, { notiz: this.note }), 'Abgelehnt.')}>Ablehnen</button>
            <button @click=${async () => (await confirmDialog({ title: 'Antrag schließen?', text: 'Antrag als zurückgezogen schließen? Die Bankdaten werden gelöscht.', confirm: 'Als zurückgezogen schließen', danger: true })) && this.act(() => api.post(`/internal/applications/${a.id}/withdraw`, { notiz: this.note }), 'Geschlossen.')}>Zurückgezogen</button>
          </p>
          <form class="row" @submit=${(e: Event) => { e.preventDefault(); void this.admit() }}>
            <fv-feld label="Eintritt am" type="date" required .value=${this.joined} .error=${this.fe('eintritt_am')} @input=${(e: Event) => (this.joined = val(e))}></fv-feld>
            <p class="buttons"><button class="primary" ?disabled=${this.busy}>Aufnehmen</button></p>
          </form>`
        : nothing}`
  }
  private async admit() {
    let no = 0
    await this.act(async () => {
      no = (await api.post<{ mitgliedsnummer: number }>(`/internal/applications/${this.a!.id}/admit`, { eintritt_am: this.joined })).mitgliedsnummer
    }, '')
    if (no) toast(`Aufgenommen mit Mitgliedsnummer ${no}. Die Begrüßung geht per E-Mail raus.`)
  }
}

interface LogEntry {
  zeit: string
  person: string
  aktion: string
  felder: string[] | null
}

class MvMembers extends Page {
  rows: MemberRow[] = []
  total = 0
  defaults = { suche: '', status: 'alle', sortierung: 'nachname' }
  q = queryState(this.defaults)
  private typed = debounce((v: string) => this.set({ suche: v }, true))
  /** server are the filters the API and the export take. */
  private server() {
    return { suche: this.q.suche.trim(), status: this.q.status === 'alle' ? '' : this.q.status, sortierung: this.q.sortierung }
  }
  async load() {
    const r = await api.get<{ eintraege: MemberRow[]; gesamt: number }>(`/internal/members${query(this.server())}`)
    this.rows = r.eintraege
    this.total = r.gesamt
  }
  hasData() {
    return true
  }
  private set(change: Partial<typeof this.q>, server = false) {
    Object.assign(this.q, change)
    writeQuery(this.q, this.defaults)
    if (server) void this.reload()
    else this.requestUpdate()
  }
  view() {
    return html`<div class="page-head"><h1>Mitglieder</h1><p class="buttons"><a class="button primary" href="/internal/members/new">Papierantrag erfassen</a></p></div>
      ${toolbar(
        html`${searchField('Suche', this.q.suche, (v) => this.typed(v), 'Name, Nummer, E-Mail oder Ort')}
          ${filterChips('Status', 'status', [{ value: 'aktiv', label: 'Aktiv' }, { value: 'gekuendigt', label: 'Gekündigt' }, { value: 'alle', label: 'Alle' }], this.q.status, (v) => this.set({ status: v }, true))}
          ${this.q.suche || this.q.status !== 'alle' ? html`<button type="button" class="link reset" @click=${() => this.set({ ...this.defaults, sortierung: this.q.sortierung }, true)}>Filter zurücksetzen</button>` : nothing}`,
        `${this.total} Mitglieder`,
        html`<button type="button" @click=${() => window.print()}>Drucken</button>
          <a class="button" download href=${`/api/v1/internal/export/members.xlsx${query(this.server())}`}>Export (.xlsx)</a>
          ${canBank() ? html`<a class="button" download href=${`/api/v1/internal/export/members.xlsx${query({ ...this.server(), bank: '1' })}`}>Export mit Bankdaten</a>` : nothing}`,
      )}
      ${stamp()}
      <fv-tabelle label="Mitglieder" .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .empty=${this.q.suche || this.q.status !== 'alle' ? html`Kein Treffer${this.q.suche ? ` für ‚${this.q.suche}‘` : ''}. <button type="button" class="link" @click=${() => this.set({ ...this.defaults }, true)}>Filter zurücksetzen</button>` : 'Noch keine Mitglieder.'}
        .rowKey=${(m: MemberRow) => m.id} .rowHref=${(m: MemberRow) => `/internal/members/${m.id}`} .columns=${[
          { key: 'nachname', label: 'Name', value: (m: MemberRow) => `${m.nachname}, ${m.vorname}` },
          { key: 'mitgliedsnummer', label: 'Nr.', numeric: true },
          { key: 'ort', label: 'Anschrift', value: (m: MemberRow) => `${m.strasse}, ${m.plz} ${m.ort}`, sortValue: (m: MemberRow) => `${m.ort} ${m.strasse}` },
          { key: 'email', label: 'E-Mail', priority: 3 },
          { key: 'eintritt_am', label: 'Eintritt', value: (m: MemberRow) => day(m.eintritt_am), sortValue: (m: MemberRow) => m.eintritt_am, numeric: true, priority: 3 },
          { key: 'status', label: 'Status', render: (m: MemberRow) => html`${statusBadge(m.status)}${m.austritt_am ? ` zum ${day(m.austritt_am)}` : ''}`, value: (m: MemberRow) => label(m.status), sortValue: (m: MemberRow) => m.status },
        ] as Column<MemberRow>[]} .rows=${this.rows}></fv-tabelle>`
  }
}

interface Cancellation {
  id: string
  status: string
  eingang: string
  vorname: string
  nachname: string
  anschrift: string
  email: string
  mitgliedsnummer_angabe: string
  ende_wunsch: string
  mitglied: string
  wirksam_zum: string
  notiz: string
  entschieden_von: string
  quelle: string
  ende_vorschlag: string
  vorschlaege?: Duplicate[]
}

interface MemberFile {
  mitglied: MemberRow
  notiz: string
  angehoerige: Relative[]
  mandat?: { mandatsreferenz: string; erteilt_am: string; kontoinhaber?: string; iban_ende?: string }
  kuendigungen: Cancellation[] | null
}

class MvRecord extends Page {
  static properties = { mid: {} }
  declare mid: string
  d: MemberFile | null = null
  edit: (Person & { eintritt_am: string; notiz: string }) | null = null
  family: Relative[] | null = null
  history: LogEntry[] = []
  async load() {
    ;[this.d, this.history] = await Promise.all([
      api.get<MemberFile>(`/internal/members/${this.mid}`),
      api.get<LogEntry[]>(`/internal/ops/log${query({ objekt_art: 'members', objekt_id: this.mid })}`),
    ])
  }
  hasData() {
    return !!this.d
  }
  view() {
    const d = this.d!
    const m = d.mitglied
    return html`<h1>${m.vorname} ${m.nachname} <small>(${m.mitgliedsnummer})</small></h1>
      <p><a href="/internal/members">Alle Mitglieder</a> · Status: <strong>${label(m.status)}</strong>${m.austritt_am ? ` zum ${day(m.austritt_am)}` : ''}</p>
      <dl class="details">
        <dt>Anschrift</dt><dd>${m.strasse}, ${m.plz} ${m.ort}</dd>
        <dt>Kontakt</dt><dd>${m.email}${m.telefon ? `, ${m.telefon}` : ''}</dd>
        <dt>Eintritt</dt><dd>${day(m.eintritt_am)}</dd>
        ${d.notiz ? html`<dt>Notiz</dt><dd>${d.notiz}</dd>` : nothing}
        ${d.angehoerige.map((r) => html`<dt>${roleLabel(r.rolle)}</dt><dd>${r.vorname} ${r.nachname}${r.email ? `, ${r.email}` : ''}${r.im_verteiler ? ' (Verteiler)' : ''}</dd>`)}
        <dt>Mandat</dt><dd>${d.mandat ? html`${d.mandat.mandatsreferenz}, erteilt ${instant(d.mandat.erteilt_am)}${d.mandat.kontoinhaber ? html`<br />${d.mandat.kontoinhaber}, IBAN endet auf ${d.mandat.iban_ende}` : nothing}` : 'kein aktives Mandat'}</dd>
      </dl>
      ${m.status === 'gekuendigt' && m.austritt_am && m.austritt_am >= today()
        ? html`<p class="buttons"><button @click=${async () => (await confirmDialog({ title: 'Kündigung zurücknehmen?', text: 'Kündigung zurücknehmen? Die Mitgliedschaft läuft dann weiter.', confirm: 'Kündigung zurücknehmen' })) && this.act(() => api.post(`/internal/members/${m.id}/withdraw-cancellation`), 'Kündigung zurückgenommen.')}>Kündigung zurücknehmen</button></p>`
        : nothing}
      ${canBank() ? html`<mv-bank .mid=${m.id} @saved=${() => this.reload()}></mv-bank>` : nothing}
      <details class="no-print" @toggle=${() => { if (!this.edit) { this.edit = { ...m, telefon: m.telefon ?? '', notiz: d.notiz }; this.requestUpdate() } }}>
        <summary>Stammdaten ändern</summary>
        ${this.edit
          ? html`<form @submit=${(e: Event) => { e.preventDefault(); const x = this.edit!; void this.act(() => api.patch(`/internal/members/${m.id}`, { vorname: x.vorname, nachname: x.nachname, strasse: x.strasse, plz: x.plz, ort: x.ort, email: x.email, telefon: x.telefon, eintritt_am: x.eintritt_am, notiz: x.notiz }), 'Gespeichert.') }}>
              <mv-person .data=${this.edit} .errors=${this.actionError?.fields ?? {}}></mv-person>
              <fv-feld label="Eintritt am" type="date" .value=${this.edit.eintritt_am} @input=${(e: Event) => (this.edit!.eintritt_am = val(e))}></fv-feld>
              <fv-feld label="Notiz" type="textarea" .value=${this.edit.notiz} @input=${(e: Event) => (this.edit!.notiz = val(e))}></fv-feld>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p></form>`
          : nothing}
      </details>
      <details class="no-print" @toggle=${() => { if (!this.family) { this.family = structuredClone(d.angehoerige); this.requestUpdate() } }}>
        <summary>Angehörige ändern</summary>
        ${this.family
          ? html`<form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.put(`/internal/members/${m.id}/relatives`, this.family), 'Angehörige gespeichert.') }}>
              <mv-familie .data=${this.family} .errors=${this.actionError?.fields ?? {}}></mv-familie>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button></p></form>`
          : nothing}
      </details>
      ${d.kuendigungen?.length
        ? html`<h2>Kündigungen</h2><ul>${d.kuendigungen.map((c) => html`<li><a href=${`/internal/cancellations/${c.id}`}>${instant(c.eingang)}</a>: ${label(c.status)}${c.wirksam_zum ? ` zum ${day(c.wirksam_zum)}` : ''}</li>`)}</ul>`
        : nothing}
      <h2>Verlauf</h2>
      ${this.history.length
        ? html`<ul>${this.history.map((h) => html`<li>${instant(h.zeit)}: ${actionLabel(h.aktion)}${h.felder?.length ? ` (${fieldLabels(h.felder)})` : ''}, ${h.person || 'System'}</li>`)}</ul>`
        : html`<p>Noch keine Einträge.</p>`}`
  }
}

/** mv-bank loads the full IBAN only on request. Each view is logged on the server. */
class MvBank extends Page {
  static properties = { mid: {} }
  declare mid: string
  full: { mandatsreferenz: string; kontoinhaber: string; iban: string; erteilt_am: string; mandat_fassung: number } | null = null
  form = { kontoinhaber: '', iban: '' }
  open = false
  version: number | null = null
  async load() {
    this.version = await mandateVersion()
  }
  hasData() {
    return true
  }
  view() {
    return html`<h2>Bankdaten</h2>
      ${this.full
        ? html`<dl class="details"><dt>Mandatsreferenz</dt><dd>${this.full.mandatsreferenz}</dd><dt>Kontoinhaber</dt><dd>${this.full.kontoinhaber}</dd><dt>IBAN</dt><dd>${this.full.iban}</dd></dl>
            <p><button type="button" @click=${() => { this.full = null; this.requestUpdate() }}>IBAN ausblenden</button></p>`
        : html`<p><button type="button" ?disabled=${this.busy} @click=${() => this.act(async () => { this.full = await api.get(`/internal/members/${this.mid}/mandate`) }, '', false)}>Vollständige IBAN anzeigen</button>
            <span class="hint">Der Abruf wird protokolliert.</span></p>`}
      <details @toggle=${(e: Event) => (this.open = (e.target as HTMLDetailsElement).open)}>
        <summary>Neues Mandat erfassen</summary>
        <form @submit=${(e: Event) => { e.preventDefault(); void this.replace() }}>
          <p class="hint">Das bisherige Mandat wird beendet. Es entsteht eine neue Mandatsreferenz.</p>
          <fv-feld label="Kontoinhaber" required .value=${this.form.kontoinhaber} .error=${this.fe('kontoinhaber')} @input=${(e: Event) => (this.form.kontoinhaber = val(e))}></fv-feld>
          <fv-feld label="IBAN" required .value=${this.form.iban} .error=${this.fe('iban')} @input=${(e: Event) => (this.form.iban = val(e))}></fv-feld>
          <p class="hint">${this.version === null ? 'Die Fassung des Mandatstexts ist gerade nicht abrufbar. Bitte Seite neu laden.' : `Gespeichert wird die Fassung ${this.version} des Mandatstexts.`}</p>
          <p class="buttons"><button class="primary" ?disabled=${this.busy || this.version === null}>Mandat speichern</button></p>
        </form>
      </details>`
  }
  private async replace() {
    let ref = ''
    const ok = await this.act(async () => {
      ref = (await api.put<{ mandatsreferenz: string }>(`/internal/members/${this.mid}/mandate`, { kontoinhaber: this.form.kontoinhaber, iban: this.form.iban.replace(/\s+/g, ''), mandat_fassung: this.version })).mandatsreferenz
    }, '', false)
    if (ok) {
      toast(`Neues Mandat ${ref} gespeichert. IBAN ${masked(this.form.iban)}.`)
      this.form = { kontoinhaber: '', iban: '' }
      this.full = null
      this.dispatchEvent(new Event('saved', { bubbles: true }))
      this.requestUpdate()
    }
  }
}

class MvMemberNew extends Page {
  person: Person = emptyPerson()
  family: Relative[] = []
  joined = today()
  note = ''
  bank = { kontoinhaber: '', iban: '' }
  version: number | null = 0
  async load() {
    if (canBank()) this.version = await mandateVersion()
  }
  hasData() {
    return true
  }
  view() {
    const errs = this.actionError?.fields ?? {}
    return html`<h1>Papierantrag erfassen</h1>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }} novalidate>
        <mv-person .data=${this.person} .errors=${errs}></mv-person>
        <fv-feld label="Eintritt am" type="date" required .value=${this.joined} .error=${this.fe('eintritt_am')} @input=${(e: Event) => (this.joined = val(e))}></fv-feld>
        <mv-familie .data=${this.family} .errors=${errs}></mv-familie>
        ${canBank()
          ? html`<fieldset><legend>Mandat (freiwillig)</legend>
              <fv-feld label="Kontoinhaber" .value=${this.bank.kontoinhaber} .error=${this.fe('bank.kontoinhaber') || this.fe('kontoinhaber')} @input=${(e: Event) => (this.bank.kontoinhaber = val(e))}></fv-feld>
              <fv-feld label="IBAN" .value=${this.bank.iban} .error=${this.fe('bank.iban') || this.fe('iban')} @input=${(e: Event) => (this.bank.iban = val(e))}></fv-feld></fieldset>`
          : html`<p class="hint">Bankdaten erfasst nur, wer die Rolle für Mandate hat.</p>`}
        <fv-feld label="Notiz" type="textarea" .value=${this.note} @input=${(e: Event) => (this.note = val(e))}></fv-feld>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Mitglied anlegen</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const bank = this.bank.iban ? { kontoinhaber: this.bank.kontoinhaber, iban: this.bank.iban.replace(/\s+/g, ''), mandat_zustimmung: true } : undefined
    if (bank && this.version === null) this.version = await mandateVersion()
    if (bank && this.version === null) {
      this.actionError = new ApiError(0, 'stoerung', 'Die Fassung des Mandatstexts ist gerade nicht abrufbar. Bitte erneut versuchen.')
      return this.requestUpdate()
    }
    const ok = await this.act(async () => {
      id = (await api.post<MemberRow>('/internal/members', { ...this.person, angehoerige: this.family, eintritt_am: this.joined, notiz: this.note, bank, mandat_fassung: this.version })).id
    }, '', false)
    if (ok) navigate(`/internal/members/${id}`)
  }
}

class MvCancellations extends StatusList<Cancellation> {
  statuses = ['eingegangen', 'zugeordnet', 'bestaetigt', 'zurueckgewiesen']
  isOpen = openCancel
  text = (c: Cancellation) => `${c.vorname} ${c.nachname} ${c.nachname}, ${c.vorname} ${c.mitgliedsnummer_angabe}`
  async load() {
    this.rows = await api.get<Cancellation[]>('/internal/cancellations')
  }
  view() {
    return html`<div class="page-head"><h1>Kündigungen</h1><p class="buttons"><a class="button primary" href="/internal/cancellations/new">Papierkündigung erfassen</a></p></div>
      ${this.bar('Name')}
      <fv-tabelle label="Kündigungen" .empty=${this.empty('Keine offenen Kündigungen.')} .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(c: Cancellation) => c.id} .rowHref=${(c: Cancellation) => `/internal/cancellations/${c.id}`} .columns=${cancelColumns} .rows=${this.shown()}></fv-tabelle>`
  }
}

/** mv-kuendigung-pruefen: assign to a member, then confirm with the effective date or refuse. */
class MvCancellationReview extends Page {
  static properties = { cid: {} }
  declare cid: string
  c: Cancellation | null = null
  member = ''
  effective = ''
  note = ''
  async load() {
    this.c = await api.get<Cancellation>(`/internal/cancellations/${this.cid}`)
    this.member = this.c.mitglied || this.c.vorschlaege?.[0]?.id || ''
    this.effective = this.c.wirksam_zum || this.c.ende_wunsch || this.c.ende_vorschlag
  }
  hasData() {
    return !!this.c
  }
  view() {
    const c = this.c!
    const open = c.status === 'eingegangen' || c.status === 'zugeordnet'
    return html`<h1>Kündigung ${c.vorname} ${c.nachname}</h1>
      <p><a href="/internal/cancellations">Alle Kündigungen</a> · Status: <strong>${label(c.status)}</strong> · Eingang ${instant(c.eingang)} (${c.quelle})</p>
      <dl class="details"><dt>Anschrift</dt><dd>${c.anschrift}</dd><dt>E-Mail</dt><dd>${c.email}</dd>
        ${c.mitgliedsnummer_angabe ? html`<dt>Angegebene Nummer</dt><dd>${c.mitgliedsnummer_angabe}</dd>` : nothing}
        <dt>Gewünschtes Ende</dt><dd>${c.ende_wunsch ? day(c.ende_wunsch) : 'keine Angabe'}</dd>
        ${c.mitglied ? html`<dt>Mitglied</dt><dd><a href=${`/internal/members/${c.mitglied}`}>Zur Akte</a></dd>` : nothing}
        ${c.wirksam_zum ? html`<dt>Wirksam zum</dt><dd>${day(c.wirksam_zum)}</dd>` : nothing}
        ${c.notiz ? html`<dt>Notiz</dt><dd>${c.notiz}</dd>` : nothing}</dl>
      ${open
        ? html`<h2>1. Mitglied zuordnen</h2>
          ${c.vorschlaege?.length ? nothing : html`<p>Kein passendes Mitglied gefunden. Bitte die Mitglieds-ID aus der Akte eintragen.</p>`}
          <form class="row" @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/internal/cancellations/${c.id}/assign`, { mitglied: this.member }), 'Zugeordnet.') }}>
            ${c.vorschlaege?.length
              ? html`<fv-auswahl label="Vorschlag" .value=${this.member} @change=${(e: Event) => (this.member = val(e))}
                  .options=${c.vorschlaege.map((d) => ({ value: d.id, label: `${d.name}${d.mitgliedsnummer ? ` (${d.mitgliedsnummer})` : ''}` }))}></fv-auswahl>`
              : html`<fv-feld label="Mitglieds-ID" .value=${this.member} @input=${(e: Event) => (this.member = val(e))}></fv-feld>`}
            <p class="buttons"><button ?disabled=${this.busy || !this.member}>Zuordnen</button></p>
          </form>
          <h2>2. Bestätigen oder zurückweisen</h2>
          <form class="row" @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post(`/internal/cancellations/${c.id}/confirm`, { wirksam_zum: this.effective }), 'Bestätigt. Die Bestätigung geht per E-Mail raus.') }}>
            <fv-feld label="Wirksam zum" type="date" required hint=${`Vorschlag laut Satzung: ${day(c.ende_vorschlag)}`} .value=${this.effective} .error=${this.fe('wirksam_zum')} @input=${(e: Event) => (this.effective = val(e))}></fv-feld>
            <p class="buttons"><button class="primary" ?disabled=${this.busy || c.status !== 'zugeordnet'}>Bestätigen</button></p>
          </form>
          <fv-feld label="Grund für Zurückweisung" type="textarea" .value=${this.note} @input=${(e: Event) => (this.note = val(e))}></fv-feld>
          <p class="buttons"><button class="danger" ?disabled=${this.busy} @click=${async () => (await confirmDialog({ title: 'Kündigung zurückweisen?', text: `Kündigung von ${c.vorname} ${c.nachname} zurückweisen? Die Mitgliedschaft läuft weiter.`, confirm: 'Kündigung zurückweisen', danger: true })) && this.act(() => api.post(`/internal/cancellations/${c.id}/refuse`, { notiz: this.note }), 'Zurückgewiesen.')}>Zurückweisen</button></p>`
        : nothing}`
  }
}

class MvCancellationNew extends Page {
  f = { vorname: '', nachname: '', anschrift: '', email: '', mitgliedsnummer: '', ende_wunsch: '' }
  key = requestKey()
  async load() {}
  hasData() {
    return true
  }
  view() {
    const inp = (k: keyof typeof this.f) => (e: Event) => (this.f[k] = val(e))
    return html`<h1>Papierkündigung erfassen</h1>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }} novalidate>
        <div class="row">
          <fv-feld label="Vorname" required .error=${this.fe('vorname')} @input=${inp('vorname')}></fv-feld>
          <fv-feld label="Nachname" required .error=${this.fe('nachname')} @input=${inp('nachname')}></fv-feld>
        </div>
        <fv-feld label="Anschrift" required .error=${this.fe('anschrift')} @input=${inp('anschrift')}></fv-feld>
        <fv-feld label="E-Mail (falls vorhanden)" type="email" .error=${this.fe('email')} @input=${inp('email')}></fv-feld>
        <fv-feld label="Mitgliedsnummer" @input=${inp('mitgliedsnummer')}></fv-feld>
        <fv-feld label="Gewünschtes Ende" type="date" .error=${this.fe('ende_wunsch')} @input=${inp('ende_wunsch')}></fv-feld>
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>Erfassen</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const ok = await this.act(async () => {
      id = (await api.post<{ id: string }>('/internal/cancellations', { vorgang: this.key, ...this.f })).id
    }, '', false)
    if (ok) navigate(`/internal/cancellations/${id}`)
  }
}

interface FormerRow {
  id: string
  mitgliedsnummer: number
  vorname: string
  nachname: string
  eintritt_am: string
  austritt_am: string
}

class MvFormerMembers extends Page {
  rows: FormerRow[] = []
  defaults = { suche: '', sortierung: '-austritt_am' }
  q = queryState(this.defaults)
  private typed = debounce((v: string) => this.set({ suche: v }, true))
  private server() {
    return { suche: this.q.suche.trim(), sortierung: this.q.sortierung }
  }
  async load() {
    this.rows = (await api.get<{ eintraege: FormerRow[] }>(`/internal/former${query(this.server())}`)).eintraege
  }
  hasData() {
    return true
  }
  private set(change: Partial<typeof this.q>, server = false) {
    Object.assign(this.q, change)
    writeQuery(this.q, this.defaults)
    if (server) void this.reload()
    else this.requestUpdate()
  }
  view() {
    return html`<h1>Ehemalige Mitglieder</h1>
      <p class="hint">Nur Name, Nummer und Zeitraum bleiben für die Aufbewahrungsfrist erhalten.</p>
      ${toolbar(
        searchField('Suche', this.q.suche, (v) => this.typed(v), 'Name oder Nummer'),
        `${this.rows.length} ${this.rows.length === 1 ? 'Eintrag' : 'Einträge'}`,
        html`<button type="button" @click=${() => window.print()}>Drucken</button>
          <a class="button" download href=${`/api/v1/internal/export/former.xlsx${query(this.server())}`}>Export (.xlsx)</a>`,
      )}
      ${stamp()}
      <fv-tabelle label="Ehemalige" .empty=${this.q.suche ? `Kein Treffer für ‚${this.q.suche}‘.` : 'Keine Einträge.'} .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(r: FormerRow) => r.id} .columns=${[
          { key: 'nachname', label: 'Name', value: (r: FormerRow) => `${r.nachname}, ${r.vorname}` },
          { key: 'mitgliedsnummer', label: 'Nr.', numeric: true },
          { key: 'eintritt_am', label: 'Eintritt', value: (r: FormerRow) => day(r.eintritt_am), sortValue: (r: FormerRow) => r.eintritt_am, numeric: true },
          { key: 'austritt_am', label: 'Austritt', value: (r: FormerRow) => day(r.austritt_am), sortValue: (r: FormerRow) => r.austritt_am, numeric: true },
        ] as Column<FormerRow>[]} .rows=${this.rows}></fv-tabelle>`
  }
}

for (const [n, c] of [
  ['mv-uebersicht', MvOverview], ['mv-antraege', MvApplications], ['mv-antrag', MvApplication], ['mv-mitglieder', MvMembers],
  ['mv-akte', MvRecord], ['mv-bank', MvBank], ['mv-mitglied-neu', MvMemberNew], ['mv-kuendigungen', MvCancellations],
  ['mv-kuendigung-pruefen', MvCancellationReview], ['mv-kuendigung-neu', MvCancellationNew], ['mv-ehemalige', MvFormerMembers],
] as const)
  customElements.define(n, c)
defineOps(OPS)
FvTexts.labels = { privacy: 'Datenschutzhinweise', mandate: 'Mandatstext', application_notice: 'Hinweis Beitrittsformular', cancellation_notice: 'Hinweis Kündigungsformular' }

const counts = { antraege: 0, kuendigungen: 0, fehler: 0 }

/** memberHits are the suggestions of the header search: up to 8 members, then the way to the former members. */
async function memberHits(q: string): Promise<Hit[]> {
  const r = await api.get<{ eintraege: MemberRow[] }>(`/internal/members${query({ suche: q, seite: '1', groesse: '8' })}`)
  return [
    ...r.eintraege.map((m) => ({ label: `${m.nachname}, ${m.vorname}`, detail: `Nr. ${m.mitgliedsnummer} · ${m.ort}`, href: `/internal/members/${m.id}` })),
    { label: 'In Ehemaligen suchen', detail: `‚${q}‘`, href: `/internal/former${query({ suche: q })}` },
  ]
}

void startIntern(
  'Mitglieder intern',
  () => [
    {
      label: 'Arbeit',
      roles: BOARD,
      items: [
        { href: '/internal/', label: 'Übersicht' },
        { href: '/internal/applications', label: 'Anträge', count: counts.antraege },
        { href: '/internal/cancellations', label: 'Kündigungen', count: counts.kuendigungen },
        { href: '/internal/members', label: 'Mitglieder' },
        { href: '/internal/former', label: 'Ehemalige' },
      ],
    },
    {
      label: 'Kommunikation',
      roles: BOARD,
      items: [
        { href: '/internal/mailings', label: 'Rundmail' },
        { href: '/internal/texts', label: 'Texte' },
      ],
    },
    opsNav(OPS, counts.fehler),
  ],
  [
    { path: '/internal', render: () => html`<mv-uebersicht></mv-uebersicht>` },
    { path: '/internal/applications', render: () => html`<mv-antraege></mv-antraege>` },
    { path: '/internal/applications/:aid', render: (p) => html`<mv-antrag .aid=${p.aid}></mv-antrag>` },
    { path: '/internal/members', render: () => html`<mv-mitglieder></mv-mitglieder>` },
    { path: '/internal/members/new', render: () => html`<mv-mitglied-neu></mv-mitglied-neu>` },
    { path: '/internal/members/:mid', render: (p) => html`<mv-akte .mid=${p.mid}></mv-akte>` },
    { path: '/internal/cancellations', render: () => html`<mv-kuendigungen></mv-kuendigungen>` },
    { path: '/internal/cancellations/new', render: () => html`<mv-kuendigung-neu></mv-kuendigung-neu>` },
    { path: '/internal/cancellations/:cid', render: (p) => html`<mv-kuendigung-pruefen .cid=${p.cid}></mv-kuendigung-pruefen>` },
    { path: '/internal/former', render: () => html`<mv-ehemalige></mv-ehemalige>` },
    ...opsRoutes(true, true),
  ],
  [...BOARD, ...OPS],
  {
    refresh: async () => {
      const [o, f] = await Promise.all([
        hasRole(...BOARD) ? overview().catch(() => null) : null,
        hasRole(...OPS) ? failedMails().catch(() => 0) : 0,
      ])
      if (o) Object.assign(counts, { antraege: o.offene_antraege, kuendigungen: o.offene_kuendigungen })
      counts.fehler = f
    },
    search: () =>
      hasRole(...BOARD)
        ? html`<fv-suchfeld label="Mitglieder suchen" hideLabel clear placeholder="Suche: Name, Nummer, E-Mail, Ort ( / )" .load=${memberHits}
            @hit=${(e: CustomEvent<Hit>) => navigate(e.detail.href!)}
            @query=${(e: CustomEvent<string>) => navigate(`/internal/members${query({ suche: e.detail })}`)}></fv-suchfeld>`
        : html``,
  },
)
