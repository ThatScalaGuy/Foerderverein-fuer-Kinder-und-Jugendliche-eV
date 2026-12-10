import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api, query, hasRole, requestKey, ApiError } from '../../ui/src/api'
import { Page, startIntern, stamp } from '../../ui/src/page'
import { day, instant, today } from '../../ui/src/format'
import { navigate, searchParam } from '../../ui/src/router'
import { defineOps, opsRoutes, FvTexts } from '../../ui/src/ops'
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

class MvOverview extends Page {
  d: { offene_antraege: number; offene_kuendigungen: number; mitglieder: number; zustellfehler: number; anstehende_austritte: MemberRow[] } | null = null
  async load() {
    this.d = await api.get('/internal/overview')
  }
  view() {
    const d = this.d!
    return html`<h1>Übersicht</h1>${stamp()}
      <div class="cards">
        <div class="card"><h2>Offene Anträge</h2><p class="figure">${d.offene_antraege}</p><a href="/internal/applications">Anträge</a></div>
        <div class="card"><h2>Offene Kündigungen</h2><p class="figure">${d.offene_kuendigungen}</p><a href="/internal/cancellations">Kündigungen</a></div>
        <div class="card"><h2>Mitglieder</h2><p class="figure">${d.mitglieder}</p><a href="/internal/members">Mitgliederliste</a></div>
        ${d.zustellfehler ? html`<div class="card"><h2>Zustellfehler</h2><p class="figure full">${d.zustellfehler}</p>${hasRole(...OPS) ? html`<a href="/internal/ops">Betrieb</a>` : nothing}</div>` : nothing}
      </div>
      <h2>Austritte in den nächsten 60 Tagen</h2>
      ${d.anstehende_austritte.length === 0 ? html`<p>Keine.</p>` : html`<ul>${d.anstehende_austritte.map((m) => html`<li>${day(m.austritt_am!)}: <a href=${`/internal/members/${m.id}`}>${m.nachname}, ${m.vorname}</a> (${m.mitgliedsnummer})</li>`)}</ul>`}`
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

class MvApplications extends Page {
  rows: AppRow[] = []
  status = searchParam('status') || 'offen'
  async load() {
    const all = await api.get<AppRow[]>(`/internal/applications${query({ status: this.status === 'offen' ? '' : this.status })}`)
    this.rows = this.status === 'offen' ? all.filter((a) => a.status === 'eingegangen' || a.status === 'in_pruefung') : all
  }
  view() {
    return html`<h1>Anträge</h1>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-auswahl label="Status" .value=${this.status} @change=${(e: Event) => { this.status = val(e); void this.reload() }}
          .options=${[{ value: 'offen', label: 'offen' }, { value: '', label: 'alle' }, ...['eingegangen', 'in_pruefung', 'aufgenommen', 'abgelehnt', 'zurueckgezogen'].map((s) => ({ value: s, label: label(s) }))]}></fv-auswahl>
      </form>
      <fv-tabelle empty="Keine Anträge." .columns=${[
        { key: 'nachname', label: 'Name', render: (a: AppRow) => html`<a href=${`/internal/applications/${a.id}`}>${a.nachname}, ${a.vorname}</a>`, value: (a: AppRow) => `${a.nachname} ${a.vorname}` },
        { key: 'ort', label: 'Ort', value: (a: AppRow) => `${a.plz} ${a.ort}` },
        { key: 'status', label: 'Status', value: (a: AppRow) => label(a.status) },
        { key: 'eingang', label: 'Eingang', value: (a: AppRow) => instant(a.eingang) },
      ] as Column<AppRow>[]} .rows=${this.rows}></fv-tabelle>`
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
  q = { suche: searchParam('suche'), status: '', sortierung: 'nachname' }
  async load() {
    const r = await api.get<{ eintraege: MemberRow[]; gesamt: number }>(`/internal/members${query(this.q)}`)
    this.rows = r.eintraege
    this.total = r.gesamt
  }
  hasData() {
    return true
  }
  view() {
    const set = (k: keyof typeof this.q) => (e: Event) => {
      this.q[k] = val(e)
      void this.reload()
    }
    return html`<h1>Mitglieder</h1>
      <p class="no-print"><a href="/internal/members/new">Papierantrag erfassen</a> · <a href="/internal/former">Ehemalige</a></p>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Suche" type="search" hint="Name, Nummer, E-Mail oder Ort" .value=${this.q.suche} @change=${set('suche')}></fv-feld>
        <fv-auswahl label="Status" .value=${this.q.status} .options=${[{ value: '', label: 'alle' }, { value: 'aktiv', label: 'aktiv' }, { value: 'gekuendigt', label: 'gekündigt' }]} @change=${set('status')}></fv-auswahl>
      </form>
      ${stamp()}<p>${this.total} Mitglieder</p>
      <fv-tabelle empty="Keine Mitglieder gefunden." .columns=${[
        { key: 'mitgliedsnummer', label: 'Nr.' },
        { key: 'nachname', label: 'Name', render: (m: MemberRow) => html`<a href=${`/internal/members/${m.id}`}>${m.nachname}, ${m.vorname}</a>`, value: (m: MemberRow) => `${m.nachname} ${m.vorname}` },
        { key: 'ort', label: 'Anschrift', value: (m: MemberRow) => `${m.strasse}, ${m.plz} ${m.ort}`, sortValue: (m: MemberRow) => `${m.ort} ${m.strasse}` },
        { key: 'email', label: 'E-Mail' },
        { key: 'eintritt_am', label: 'Eintritt', value: (m: MemberRow) => day(m.eintritt_am), sortValue: (m: MemberRow) => m.eintritt_am },
        { key: 'status', label: 'Status', value: (m: MemberRow) => `${label(m.status)}${m.austritt_am ? ` zum ${day(m.austritt_am)}` : ''}`, sortValue: (m: MemberRow) => m.status },
      ] as Column<MemberRow>[]} .rows=${this.rows} @sort=${(e: CustomEvent<string>) => { this.q.sortierung = e.detail; this.requestUpdate() }}></fv-tabelle>
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/export/members.xlsx${query(this.q)}`}>Export (.xlsx)</a>
        ${canBank() ? html`<a class="button" download href=${`/api/v1/internal/export/members.xlsx${query({ ...this.q, bank: '1' })}`}>Export mit Bankdaten</a>` : nothing}
      </p>`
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
        ? html`<ul>${this.history.map((h) => html`<li>${instant(h.zeit)}: ${h.aktion.replaceAll('_', ' ')}${h.felder?.length ? ` (${h.felder.join(', ')})` : ''}, ${h.person || 'System'}</li>`)}</ul>`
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

class MvCancellations extends Page {
  rows: Cancellation[] = []
  status = 'offen'
  async load() {
    const all = await api.get<Cancellation[]>(`/internal/cancellations${query({ status: this.status === 'offen' ? '' : this.status })}`)
    this.rows = this.status === 'offen' ? all.filter((c) => c.status === 'eingegangen' || c.status === 'zugeordnet') : all
  }
  view() {
    return html`<h1>Kündigungen</h1>
      <p class="no-print"><a href="/internal/cancellations/new">Papierkündigung erfassen</a></p>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-auswahl label="Status" .value=${this.status} @change=${(e: Event) => { this.status = val(e); void this.reload() }}
          .options=${[{ value: 'offen', label: 'offen' }, { value: '', label: 'alle' }, ...['eingegangen', 'zugeordnet', 'bestaetigt', 'zurueckgewiesen'].map((s) => ({ value: s, label: label(s) }))]}></fv-auswahl>
      </form>
      <fv-tabelle empty="Keine Kündigungen." .columns=${[
        { key: 'nachname', label: 'Name', render: (c: Cancellation) => html`<a href=${`/internal/cancellations/${c.id}`}>${c.nachname}, ${c.vorname}</a>`, value: (c: Cancellation) => `${c.nachname} ${c.vorname}` },
        { key: 'status', label: 'Status', value: (c: Cancellation) => label(c.status) },
        { key: 'quelle', label: 'Quelle' },
        { key: 'eingang', label: 'Eingang', value: (c: Cancellation) => instant(c.eingang) },
      ] as Column<Cancellation>[]} .rows=${this.rows}></fv-tabelle>`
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
  search = ''
  order = '-austritt_am'
  async load() {
    this.rows = (await api.get<{ eintraege: FormerRow[] }>(`/internal/former${query({ suche: this.search, sortierung: this.order })}`)).eintraege
  }
  hasData() {
    return true
  }
  view() {
    return html`<h1>Ehemalige Mitglieder</h1>
      <p class="hint">Nur Name, Nummer und Zeitraum bleiben für die Aufbewahrungsfrist erhalten.</p>
      <form class="row no-print" @submit=${(e: Event) => e.preventDefault()}>
        <fv-feld label="Suche" type="search" .value=${this.search} @change=${(e: Event) => { this.search = val(e); void this.reload() }}></fv-feld>
      </form>
      <fv-tabelle empty="Keine Einträge." .columns=${[
        { key: 'mitgliedsnummer', label: 'Nr.' },
        { key: 'nachname', label: 'Name', value: (r: FormerRow) => `${r.nachname}, ${r.vorname}` },
        { key: 'eintritt_am', label: 'Eintritt', value: (r: FormerRow) => day(r.eintritt_am), sortValue: (r: FormerRow) => r.eintritt_am },
        { key: 'austritt_am', label: 'Austritt', value: (r: FormerRow) => day(r.austritt_am), sortValue: (r: FormerRow) => r.austritt_am },
      ] as Column<FormerRow>[]} .rows=${this.rows} @sort=${(e: CustomEvent<string>) => { this.order = e.detail; this.requestUpdate() }}></fv-tabelle>
      ${stamp()}
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/export/former.xlsx${query({ suche: this.search, sortierung: this.order })}`}>Export (.xlsx)</a>
      </p>`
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

void startIntern(
  'Mitglieder intern',
  [
    {
      label: 'Arbeit',
      roles: BOARD,
      items: [
        { href: '/internal/', label: 'Übersicht' },
        { href: '/internal/applications', label: 'Anträge' },
        { href: '/internal/cancellations', label: 'Kündigungen' },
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
    { label: 'Betrieb', roles: OPS, variant: 'ops', items: [{ href: '/internal/ops', label: 'Status' }] },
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
)
