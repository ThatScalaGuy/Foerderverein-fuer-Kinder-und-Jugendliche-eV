// Internal pages every service shares: operations, texts and mailings.

import { html, nothing } from 'lit'
import { api, hasRole } from './api'
import { Page, stamp } from './page'
import { instant, fromLocalInput } from './format'
import { navigate, alias } from './router'
import { confirmDialog } from './feedback'
import type { Column, FvDialog } from './elements'

interface Retention {
  datenart: string
  beschreibung: string
  tage: number | null
  freigegeben: boolean
  faellig: number
  letzter_lauf?: string
  letzte_anzahl: number
}
interface Ops {
  postausgang: { status: string; anzahl: number }[]
  aeltester_offener_auftrag_minuten?: number
  letzte_sicherung?: string
  fristen: Retention[]
  sitzungen: { person: string; name: string; anzahl: number; zuletzt_genutzt: string }[]
  dienst?: Record<string, unknown>
}
interface Failed {
  id: string
  empfaenger: string
  vorlage: string
  status: string
  versuche: number
  fehlercode: string
  erstellt: string
}
interface Entry {
  zeit: string
  person: string
  aktion: string
  objekt_art: string
  objekt_id: string
  felder: string[]
}

/** opsRoles may retry deliveries; set by defineOps. */
let opsRoles: string[] = []

const outboxStatus: Record<string, string> = { open: 'offen', sent: 'zugestellt', failed: 'Fehler, neuer Versuch folgt', abandoned: 'aufgegeben' }

export class FvOperations extends Page {
  data: Ops | null = null
  failed: Failed[] = []
  log: Entry[] = []
  logPage = 0
  edit: Retention | null = null
  form = { tage: '', beschlossen_am: '', beschreibung: '' }

  async load() {
    ;[this.data, this.failed, this.log] = await Promise.all([
      api.get<Ops>('/internal/ops'),
      api.get<Failed[]>('/internal/outbox/failed'),
      api.get<Entry[]>(`/internal/ops/log?seite=${this.logPage}`),
    ])
  }
  hasData() {
    return !!this.data
  }
  private openEdit(r: Retention) {
    this.edit = r
    this.form = { tage: r.tage == null ? '' : String(r.tage), beschlossen_am: '', beschreibung: r.beschreibung }
    this.requestUpdate()
    void this.updateComplete.then(() => this.querySelector<FvDialog>('#frist')?.show())
  }
  private async saveRetention() {
    const r = this.edit!
    const ok = await this.act(
      () => api.put(`/internal/ops/retention/${r.datenart}`, { tage: Number(this.form.tage), beschlossen_am: this.form.beschlossen_am, beschreibung: this.form.beschreibung }),
      'Frist gespeichert.',
    )
    if (ok) this.querySelector<FvDialog>('#frist')?.close()
  }
  view() {
    const d = this.data!
    const retCols: Column<Retention>[] = [
      { key: 'datenart', label: 'Datenart', render: (r) => html`<strong>${r.datenart}</strong><br /><small>${r.beschreibung}</small>` },
      { key: 'tage', label: 'Frist (Tage)', value: (r) => r.tage ?? '' },
      { key: 'freigegeben', label: 'Löschlauf', value: (r) => (r.freigegeben ? 'freigegeben' : 'nicht freigegeben') },
      { key: 'faellig', label: 'Fällig' },
      { key: 'letzter_lauf', label: 'Letzter Lauf', value: (r) => (r.letzter_lauf ? `${instant(r.letzter_lauf)} (${r.letzte_anzahl})` : '') },
      {
        key: 'aktion', label: '', sort: false,
        render: (r) => html`<button type="button" @click=${() => this.openEdit(r)}>Frist ändern</button>
          ${!r.freigegeben && r.tage != null
            ? html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Löschlauf freigeben?', text: `Löschlauf für ‚${r.datenart}‘ freigeben? Ab der nächsten Nacht werden fällige Datensätze endgültig gelöscht. Heute fällig: ${r.faellig}.`, confirm: 'Löschlauf freigeben', danger: true })) && this.act(() => api.post(`/internal/ops/retention/${r.datenart}/release`), 'Löschlauf freigegeben.')}>Löschlauf freigeben</button>`
            : nothing}`,
      },
    ]
    return html`<h1>Betrieb</h1>
      ${stamp()}
      <section>
        <h2>Kennzahlen</h2>
        <dl class="stats">
          ${d.postausgang.map((p) => html`<dt>Postausgang ${outboxStatus[p.status] ?? p.status}</dt><dd>${p.anzahl}</dd>`)}
          <dt>Ältester offener Auftrag</dt><dd>${d.aeltester_offener_auftrag_minuten == null ? 'keiner' : `${d.aeltester_offener_auftrag_minuten} Minuten`}</dd>
          <dt>Letzte Sicherung</dt><dd>${d.letzte_sicherung ? instant(d.letzte_sicherung) : 'keine gefunden'}</dd>
          ${Object.entries(d.dienst ?? {}).map(([k, v]) => html`<dt>${k.replaceAll('_', ' ')}</dt><dd>${typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>`)}
        </dl>
      </section>
      <section>
        <h2>Fristen und Löschläufe</h2>
        <p>Ein Löschlauf läuft erst, wenn der Vorstand die Frist beschlossen und freigegeben hat.</p>
        <fv-tabelle .columns=${retCols} .rows=${d.fristen}></fv-tabelle>
      </section>
      <section>
        <h2>Zustellfehler</h2>
        <fv-tabelle
          .columns=${[
            { key: 'empfaenger', label: 'Empfänger' },
            { key: 'vorlage', label: 'Vorlage' },
            { key: 'status', label: 'Status', value: (f: Failed) => outboxStatus[f.status] ?? f.status },
            { key: 'fehlercode', label: 'Fehler' },
            { key: 'erstellt', label: 'Erstellt', value: (f: Failed) => instant(f.erstellt) },
            { key: 'x', label: '', sort: false, render: (f: Failed) => html`<button type="button" @click=${() => this.act(() => api.post(`/internal/outbox/${f.id}/retry`), 'Neuer Versuch geplant.')}>Erneut senden</button>` },
          ] as Column<Failed>[]}
          .rows=${this.failed}
          empty="Keine Zustellfehler."
        ></fv-tabelle>
      </section>
      <section>
        <h2>Sitzungen</h2>
        <fv-tabelle
          .columns=${[
            { key: 'name', label: 'Person' },
            { key: 'anzahl', label: 'Sitzungen' },
            { key: 'zuletzt_genutzt', label: 'Zuletzt', value: (s: Ops['sitzungen'][0]) => instant(s.zuletzt_genutzt) },
            { key: 'x', label: '', sort: false, render: (s: Ops['sitzungen'][0]) => html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Sitzungen beenden?', text: `Alle Sitzungen von ${s.name} beenden? Die Person wird sofort abgemeldet und verliert nicht gespeicherte Eingaben.`, confirm: 'Sitzungen beenden', danger: true })) && this.act(() => api.post('/internal/ops/end-sessions', { person: s.person }), 'Sitzungen beendet.')}>Sitzungen beenden</button>` },
          ] as Column<Ops['sitzungen'][0]>[]}
          .rows=${d.sitzungen}
        ></fv-tabelle>
      </section>
      <section>
        <h2>Änderungsprotokoll</h2>
        <fv-tabelle
          filter
          .columns=${[
            { key: 'zeit', label: 'Zeit', value: (e: Entry) => instant(e.zeit) },
            { key: 'person', label: 'Person' },
            { key: 'aktion', label: 'Vorgang' },
            { key: 'objekt_art', label: 'Objekt', value: (e: Entry) => `${e.objekt_art} ${e.objekt_id}` },
            { key: 'felder', label: 'Felder', value: (e: Entry) => e.felder.join(', ') },
          ] as Column<Entry>[]}
          .rows=${this.log}
        ></fv-tabelle>
        <p class="no-print">
          <button type="button" ?disabled=${this.logPage === 0} @click=${() => { this.logPage--; void this.reload() }}>Neuere</button>
          <button type="button" ?disabled=${this.log.length < 100} @click=${() => { this.logPage++; void this.reload() }}>Ältere</button>
        </p>
      </section>
      <fv-dialog id="frist" heading=${`Frist für ${this.edit?.datenart ?? ''}`}>
        <form @submit=${(e: Event) => { e.preventDefault(); void this.saveRetention() }}>
          <fv-feld label="Frist in Tagen" type="number" min="0" required .value=${this.form.tage} .error=${this.fe('tage')} @input=${(e: Event) => (this.form.tage = (e.target as HTMLInputElement).value)}></fv-feld>
          <fv-feld label="Beschlossen am" type="date" required .value=${this.form.beschlossen_am} .error=${this.fe('beschlossen_am')} @input=${(e: Event) => (this.form.beschlossen_am = (e.target as HTMLInputElement).value)}></fv-feld>
          <fv-feld label="Beschreibung" .value=${this.form.beschreibung} @input=${(e: Event) => (this.form.beschreibung = (e.target as HTMLInputElement).value)}></fv-feld>
          <p class="buttons"><button type="submit" class="primary" ?disabled=${this.busy}>Speichern</button>
            <button type="button" @click=${() => this.querySelector<FvDialog>('#frist')?.close()}>Abbrechen</button></p>
        </form>
      </fv-dialog>`
  }
}

interface TextVersion {
  schluessel: string
  fassung: number
  inhalt: string
  gueltig_ab: string
  erstellt_von: string
}

export class FvTexts extends Page {
  static labels: Record<string, string> = {}
  data: Record<string, TextVersion[]> = {}
  key = ''
  content = ''
  from = ''
  async load() {
    this.data = await api.get<Record<string, TextVersion[]>>('/internal/texts')
    if (!this.key) this.key = Object.keys(this.data)[0] ?? ''
    const cur = (this.data[this.key] ?? [])[0] // newest first
    this.content = cur?.inhalt ?? ''
  }
  hasData() {
    return Object.keys(this.data).length > 0
  }
  view() {
    const versions = this.data[this.key] ?? []
    return html`<h1>Texte</h1>
      <p>Jede Änderung wird als neue Fassung veröffentlicht. Formulare speichern die Fassung, die angezeigt wurde.</p>
      <fv-auswahl label="Text" .value=${this.key}
        .options=${Object.keys(this.data).map((k) => ({ value: k, label: FvTexts.labels[k] ?? k }))}
        @change=${(e: Event) => { this.key = (e.target as HTMLSelectElement).value; void this.reload() }}></fv-auswahl>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.post('/internal/texts', { schluessel: this.key, inhalt: this.content, gueltig_ab: fromLocalInput(this.from) }), 'Neue Fassung veröffentlicht.') }}>
        <fv-feld label="Inhalt" type="textarea" required .value=${this.content} .error=${this.fe('inhalt')} @input=${(e: Event) => (this.content = (e.target as HTMLTextAreaElement).value)}></fv-feld>
        <fv-feld label="Gültig ab (leer: sofort)" type="datetime-local" .value=${this.from} @input=${(e: Event) => (this.from = (e.target as HTMLInputElement).value)}></fv-feld>
        <p class="buttons"><button type="submit" class="primary" ?disabled=${this.busy}>Als neue Fassung veröffentlichen</button></p>
      </form>
      <h2>Fassungen</h2>
      ${versions.length === 0 ? html`<p>Noch keine Fassung.</p>` : nothing}
      ${versions.map((v) => html`<details><summary>Fassung ${v.fassung}, gültig ab ${instant(v.gueltig_ab)}, ${v.erstellt_von}</summary><pre class="text">${v.inhalt}</pre></details>`)}`
  }
}

interface Mailing {
  id: string
  betreff: string
  text: string
  zielgruppe: string
  zielgruppe_name: string
  status: string
  empfaenger_anzahl: number
  erstellt_von: string
  erstellt: string
  gesendet_am?: string
  zustellung?: { status: string; anzahl: number }[]
  fehler?: { id: string; empfaenger: string; status: string; fehlercode: string }[]
}
const mailingStatus: Record<string, string> = { draft: 'Entwurf', sending: 'wird versendet', done: 'versendet', cancelled: 'abgebrochen' }

export class FvMailingList extends Page {
  list: Mailing[] = []
  async load() {
    this.list = await api.get<Mailing[]>('/internal/mailings')
  }
  view() {
    return html`<h1>Rundmails</h1>
      <p><a class="button primary" href="/internal/mailings/new">Neue Rundmail</a></p>
      <fv-tabelle
        .columns=${[
          { key: 'betreff', label: 'Betreff', render: (m: Mailing) => html`<a href=${`/internal/mailings/${m.id}`}>${m.betreff}</a>` , value: (m: Mailing) => m.betreff },
          { key: 'zielgruppe_name', label: 'Empfänger' },
          { key: 'status', label: 'Status', value: (m: Mailing) => mailingStatus[m.status] ?? m.status },
          { key: 'empfaenger_anzahl', label: 'Anzahl' },
          { key: 'erstellt', label: 'Erstellt', value: (m: Mailing) => instant(m.erstellt) },
        ] as Column<Mailing>[]}
        .rows=${this.list}
        empty="Noch keine Rundmail."
      ></fv-tabelle>`
  }
}

export class FvMailingNew extends Page {
  groups: { id: string; name: string }[] = []
  subject = ''
  text = ''
  group = ''
  count: number | null = null
  async load() {
    this.groups = await api.get<{ id: string; name: string }[]>('/internal/mailings/audiences')
    if (!this.group && this.groups.length) await this.pick(this.groups[0].id)
  }
  hasData() {
    return this.groups.length > 0
  }
  private async pick(g: string) {
    this.group = g
    this.count = null
    this.requestUpdate()
    const r = await api.get<{ anzahl: number }>(`/internal/mailings/recipients?zielgruppe=${encodeURIComponent(g)}`)
    this.count = r.anzahl
    this.requestUpdate()
  }
  view() {
    return html`<h1>Neue Rundmail</h1>
      <fv-schritte .steps=${['Verfassen', 'Testversand', 'Senden']} current="0"></fv-schritte>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
        <fv-auswahl label="Empfänger" required .value=${this.group} .options=${this.groups.map((g) => ({ value: g.id, label: g.name }))}
          @change=${(e: Event) => this.pick((e.target as HTMLSelectElement).value)}></fv-auswahl>
        <p>${this.count == null ? 'Empfänger werden gezählt …' : `Derzeit ${this.count} Empfänger. Die Liste wird beim Senden neu ermittelt.`}</p>
        <fv-feld label="Betreff" required maxlength="200" .value=${this.subject} .error=${this.fe('betreff')} @input=${(e: Event) => (this.subject = (e.target as HTMLInputElement).value)}></fv-feld>
        <fv-feld label="Text" type="textarea" required .value=${this.text} .error=${this.fe('text')} @input=${(e: Event) => (this.text = (e.target as HTMLTextAreaElement).value)}></fv-feld>
        <p class="buttons"><button type="submit" class="primary" ?disabled=${this.busy}>Entwurf speichern</button></p>
      </form>`
  }
  private async save() {
    let id = ''
    const ok = await this.act(async () => {
      id = (await api.post<Mailing>('/internal/mailings', { betreff: this.subject, text: this.text, zielgruppe: this.group })).id
    }, '', false)
    if (ok) navigate(`/internal/mailings/${id}`)
  }
}

export class FvMailingDetail extends Page {
  static properties = { ident: {} }
  declare ident: string
  m: Mailing | null = null
  count: number | null = null
  async load() {
    this.m = await api.get<Mailing>(`/internal/mailings/${this.ident}`)
  }
  /** confirm counts the recipients right before sending; a draft may be days old. */
  private async confirmSend() {
    this.count = null
    this.querySelector<FvDialog>('#senden')?.show()
    this.requestUpdate()
    try {
      this.count = (await api.get<{ anzahl: number }>(`/internal/mailings/recipients?zielgruppe=${encodeURIComponent(this.m!.zielgruppe)}`)).anzahl
    } catch {
      this.count = -1
    }
    this.requestUpdate()
  }
  hasData() {
    return !!this.m
  }
  view() {
    const m = this.m!
    const draft = m.status === 'draft'
    return html`<h1>${m.betreff}</h1>
      <fv-schritte .steps=${['Verfassen', 'Testversand', 'Senden']} current=${draft ? 1 : 3}></fv-schritte>
      <dl class="details">
        <dt>Empfänger</dt><dd>${m.zielgruppe_name}</dd>
        <dt>Status</dt><dd>${mailingStatus[m.status] ?? m.status}${m.gesendet_am ? `, ${instant(m.gesendet_am)}` : ''}</dd>
        <dt>Erstellt</dt><dd>${instant(m.erstellt)}, ${m.erstellt_von}</dd>
        ${!draft ? html`<dt>Empfänger beim Senden</dt><dd>${m.empfaenger_anzahl}</dd>` : nothing}
      </dl>
      <pre class="text">${m.text}</pre>
      ${draft
        ? html`<p class="buttons">
            <button type="button" ?disabled=${this.busy} @click=${() => this.act(() => api.post(`/internal/mailings/${m.id}/test`), 'Testmail an Ihre Adresse gesendet.')}>Testversand an mich</button>
            <button type="button" class="primary" ?disabled=${this.busy} @click=${() => this.confirmSend()}>Senden …</button>
          </p>
          <fv-dialog id="senden" heading="Rundmail senden?">
            <p><strong>${this.count === null ? 'Empfänger werden gezählt …' : this.count < 0 ? 'Die Empfänger lassen sich gerade nicht zählen.' : `Derzeit ${this.count} Empfänger.`}</strong></p>
            <p>Beim Senden wird die Liste noch einmal ermittelt. Die Mail geht an jede Adresse genau einmal. Das lässt sich nicht zurücknehmen.</p>
            <p class="buttons"><button type="button" class="primary" @click=${async () => { this.querySelector<FvDialog>('#senden')?.close(); await this.act(() => api.post(`/internal/mailings/${m.id}/send`), 'Die Rundmail wird versendet.') }}>Jetzt senden</button>
            <button type="button" @click=${() => this.querySelector<FvDialog>('#senden')?.close()}>Abbrechen</button></p>
          </fv-dialog>`
        : html`<h2>Zustellung</h2>
            <ul>${(m.zustellung ?? []).map((z) => html`<li>${outboxStatus[z.status] ?? z.status}: ${z.anzahl}</li>`)}</ul>
            ${(m.fehler ?? []).length
              ? html`<h3>Fehler</h3><ul>${m.fehler!.map((f) => html`<li>${f.empfaenger}: ${f.fehlercode} ${hasRole(...opsRoles) ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/outbox/${f.id}/retry`), 'Neuer Versuch geplant.')}>Erneut</button>` : nothing}</li>`)}</ul>`
              : nothing}`}
      <p><a href="/internal/mailings">Zurück zur Übersicht</a></p>`
  }
}

/** opsRoutes are the shared internal routes. Mailings only where the service has audiences. */
export function defineOps(ops: string[]) {
  opsRoles = ops
  for (const [n, c] of [['fv-betrieb', FvOperations], ['fv-texte', FvTexts], ['fv-post-liste', FvMailingList], ['fv-post-neu', FvMailingNew], ['fv-post-detail', FvMailingDetail]] as const)
    if (!customElements.get(n)) customElements.define(n, c)
}

export function opsRoutes(withMail: boolean, withTexts: boolean) {
  if (withMail) {
    // Mailings lived under /internal/outbox until the outbox moved to the operations pages.
    alias('/internal/outbox', '/internal/mailings')
    alias('/internal/outbox/:id', '/internal/mailings/:id')
  }
  return [
    { path: '/internal/ops', render: () => html`<fv-betrieb></fv-betrieb>` },
    ...(withTexts ? [{ path: '/internal/texts', render: () => html`<fv-texte></fv-texte>` }] : []),
    ...(withMail
      ? [
          { path: '/internal/mailings', render: () => html`<fv-post-liste></fv-post-liste>` },
          { path: '/internal/mailings/new', render: () => html`<fv-post-neu></fv-post-neu>` },
          { path: '/internal/mailings/:id', render: (p: Record<string, string>) => html`<fv-post-detail .ident=${p.id}></fv-post-detail>` },
        ]
      : []),
  ]
}

