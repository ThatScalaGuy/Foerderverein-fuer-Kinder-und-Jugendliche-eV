// Internal pages every service shares: operations (see betrieb.ts), texts and mailings.

import { html, nothing } from 'lit'
import { api, hasRole } from './api'
import { Page } from './page'
import { instant, fromLocalInput } from './format'
import { navigate, alias } from './router'
import { opsPages, opsPageRoutes, outboxStatus } from './betrieb'
import { badge, toolbar, searchField, filterChips, queryState, writeQuery, debounce } from './list'
import { mailError } from './labels'
import type { Column, FvDialog } from './elements'

export { opsNav, failedMails } from './betrieb'

/** opsRoles may retry deliveries; set by defineOps. */
let opsRoles: string[] = []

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

const mailingFilter: Record<string, (m: Mailing) => boolean> = { alle: () => true, entwurf: (m) => m.status === 'draft', versendet: (m) => m.status === 'done' || m.status === 'sending' }

export class FvMailingList extends Page {
  list: Mailing[] = []
  defaults = { status: 'alle', suche: '', sortierung: '-erstellt' }
  q = queryState(this.defaults)
  private typed = debounce((v: string) => this.set({ suche: v }))
  async load() {
    this.list = await api.get<Mailing[]>('/internal/mailings')
  }
  hasData() {
    return this.list.length > 0
  }
  private set(change: Partial<typeof this.q>) {
    Object.assign(this.q, change)
    writeQuery(this.q, this.defaults)
    this.requestUpdate()
  }
  view() {
    const s = this.q.suche.trim().toLowerCase()
    const rows = this.list.filter((m) => (mailingFilter[this.q.status] ?? mailingFilter.alle)(m) && m.betreff.toLowerCase().includes(s))
    return html`<div class="page-head"><h1>Rundmails</h1><p class="buttons"><a class="button primary" href="/internal/mailings/new">Neue Rundmail</a></p></div>
      ${toolbar(
        html`${searchField('Betreff', this.q.suche, (v) => this.typed(v))}
          ${filterChips('Status', 'status', [
            { value: 'alle', label: 'Alle', count: this.list.length },
            { value: 'entwurf', label: 'Entwurf', count: this.list.filter(mailingFilter.entwurf).length },
            { value: 'versendet', label: 'Versendet', count: this.list.filter(mailingFilter.versendet).length },
          ], this.q.status, (v) => this.set({ status: v }))}`,
        `${rows.length} ${rows.length === 1 ? 'Rundmail' : 'Rundmails'}`,
      )}
      <fv-tabelle label="Rundmails" .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(m: Mailing) => m.id} .rowHref=${(m: Mailing) => `/internal/mailings/${m.id}`}
        .columns=${[
          { key: 'betreff', label: 'Betreff' },
          { key: 'zielgruppe_name', label: 'Empfänger' },
          { key: 'status', label: 'Status', render: (m: Mailing) => badge(m.status, mailingStatus[m.status] ?? m.status), value: (m: Mailing) => mailingStatus[m.status] ?? m.status },
          { key: 'empfaenger_anzahl', label: 'Anzahl', numeric: true },
          { key: 'erstellt', label: 'Erstellt', value: (m: Mailing) => instant(m.erstellt), sortValue: (m: Mailing) => m.erstellt, numeric: true, priority: 3 },
        ] as Column<Mailing>[]}
        .rows=${rows}
        .empty=${this.list.length ? `Kein Treffer${s ? ` für ‚${this.q.suche}‘` : ''}.` : 'Noch keine Rundmail.'}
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
              ? html`<h3>Fehler</h3><ul>${m.fehler!.map((f) => html`<li>${f.empfaenger}: ${mailError(f.fehlercode)} <small class="raw">(${f.fehlercode})</small> ${hasRole(...opsRoles) ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/outbox/${f.id}/retry`), 'Neuer Versuch geplant.')}>Erneut</button>` : nothing}</li>`)}</ul>`
              : nothing}`}
      <p><a href="/internal/mailings">Zurück zur Übersicht</a></p>`
  }
}

/** opsRoutes are the shared internal routes. Mailings only where the service has audiences. */
export function defineOps(ops: string[]) {
  opsRoles = ops
  for (const [n, c] of [...opsPages, ['fv-texte', FvTexts], ['fv-post-liste', FvMailingList], ['fv-post-neu', FvMailingNew], ['fv-post-detail', FvMailingDetail]] as const)
    if (!customElements.get(n)) customElements.define(n, c)
}

export function opsRoutes(withMail: boolean, withTexts: boolean) {
  if (withMail) {
    // Mailings lived under /internal/outbox until the outbox moved to the operations pages.
    alias('/internal/outbox', '/internal/mailings')
    alias('/internal/outbox/:id', '/internal/mailings/:id')
  }
  return [
    ...opsPageRoutes,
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

