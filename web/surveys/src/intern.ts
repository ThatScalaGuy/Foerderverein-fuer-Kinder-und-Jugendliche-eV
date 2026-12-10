import '../../ui/src/styles.css'
import '../../ui/src/intern.css'
import { html, nothing } from 'lit'
import { styleMap } from 'lit/directives/style-map.js'
import { api, hasRole } from '../../ui/src/api'
import { Page, startIntern, stamp } from '../../ui/src/page'
import { navigate } from '../../ui/src/router'
import { instant, localInput, fromLocalInput } from '../../ui/src/format'
import { defineOps, opsRoutes, opsNav, failedMails } from '../../ui/src/ops'
import { confirmDialog, toast } from '../../ui/src/feedback'
import type { Column } from '../../ui/src/elements'
import { badge, crumbs, tabs, toolbar, searchField, filterChips, queryState, writeQuery, debounce } from '../../ui/src/list'
import type { Field } from './public'

const EDITOR = 'abfragen-pflege'
/** OPS is the only group that sees the operations pages (D32). */
const OPS = 'abfragen-betrieb'

interface Survey {
  id: string
  kennung: string
  titel: string
  einleitung: string
  status: string
  fassung: number
  frist?: string
  felder: Field[]
  antworten: number
  link?: string
}

const statusLabel: Record<string, string> = { entwurf: 'Entwurf', offen: 'offen', geschlossen: 'beendet' }
const kindLabel: Record<Field['art'], string> = {
  text: 'Kurzer Text', langtext: 'Langer Text', zahl: 'Zahl', auswahl: 'Eine Auswahl', mehrfach: 'Mehrere Auswahlen', janein: 'Ja oder nein',
}
const val = (e: Event) => (e.target as HTMLInputElement).value

const surveyBadge = (status: string) => badge(status, statusLabel[status] ?? status)
/** The list has no link field; it is the same address the detail page shows. */
const surveyLink = (s: Survey) => s.link ?? `${location.origin}/umfrage/${s.kennung}`

async function copyLink(s: Survey) {
  try {
    await navigator.clipboard.writeText(surveyLink(s))
    toast('Link kopiert.')
  } catch {
    toast(`Kopieren ging nicht. Link: ${surveyLink(s)}`)
  }
}

const surveyTabs = (id: string) =>
  tabs('Umfrage', [
    { href: `/internal/surveys/${id}`, label: 'Fragen' },
    { href: `/internal/surveys/${id}/evaluation`, label: 'Auswertung' },
  ])

class AbList extends Page {
  list: Survey[] = []
  defaults = { status: 'alle', suche: '', sortierung: '' }
  q = queryState(this.defaults)
  private typed = debounce((v: string) => this.set({ suche: v }))
  async load() {
    this.list = await api.get<Survey[]>('/internal/surveys')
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
    const count = (st: string) => this.list.filter((x) => x.status === st).length
    const needle = this.q.suche.trim().toLowerCase()
    const rows = this.list.filter((x) => (this.q.status === 'alle' || x.status === this.q.status) && x.titel.toLowerCase().includes(needle))
    return html`<div class="page-head"><h1>Umfragen</h1><p class="buttons"><a class="button primary" href="/internal/new">Neue Umfrage</a></p></div>
      ${toolbar(
        html`${searchField('Titel suchen', this.q.suche, (v) => this.typed(v))}
          ${filterChips('Status', 'status', [
            { value: 'alle', label: 'Alle', count: this.list.length },
            ...['entwurf', 'offen', 'geschlossen'].map((st) => ({ value: st, label: statusLabel[st], count: count(st) })),
          ], this.q.status, (v) => this.set({ status: v }))}`,
        `${rows.length} ${rows.length === 1 ? 'Umfrage' : 'Umfragen'}`,
      )}
      <fv-tabelle label="Umfragen" .sort=${this.q.sortierung} @sort=${(e: CustomEvent<string>) => this.set({ sortierung: e.detail })}
        .rowKey=${(x: Survey) => x.id} .rowHref=${(x: Survey) => `/internal/surveys/${x.id}`}
        .empty=${this.list.length === 0 ? 'Noch keine Umfrage.' : html`Kein Treffer. <button type="button" class="link" @click=${() => this.set({ ...this.defaults })}>Alle zeigen</button>`}
        .columns=${[
          { key: 'titel', label: 'Titel' },
          { key: 'status', label: 'Status', render: (x: Survey) => surveyBadge(x.status), value: (x: Survey) => statusLabel[x.status] ?? x.status },
          { key: 'frist', label: 'Frist', value: (x: Survey) => (x.frist ? instant(x.frist) : ''), sortValue: (x: Survey) => x.frist ?? '', numeric: true },
          { key: 'antworten', label: 'Antworten', numeric: true, sortValue: (x: Survey) => x.antworten },
          { key: 'aktion', label: 'Aktionen', sort: false, render: (x: Survey) => html`<span class="row-actions no-print">
            <a class="button" href=${`/internal/surveys/${x.id}/evaluation`} aria-label=${`Auswertung ${x.titel}`}>Auswertung</a>
            ${x.status !== 'entwurf' ? html`<button type="button" aria-label=${`Link kopieren ${x.titel}`} @click=${() => copyLink(x)}>Link kopieren</button>` : nothing}</span>` },
        ] as Column<Survey>[]} .rows=${rows}></fv-tabelle>
      <p class="hint">Den Link einer offenen Umfrage verschicken Mitgliederverwaltung oder Betreuung als Rundmail an ihre eigene Gruppe. Dieser Dienst kennt keine Empfänger.</p>`
  }
}

/** ab-editor edits title, deadline and the fields of a new or existing survey. */
class AbEditor extends Page {
  static properties = { sid: {} }
  declare sid: string
  s: Survey | null = null
  f = { kennung: '', titel: '', einleitung: '', frist: '' }
  fields: (Field & { werteText: string })[] = []
  async load() {
    if (!this.sid) {
      if (!this.fields.length) this.fields = [{ art: 'auswahl', beschriftung: '', pflicht: true, werte: [], werteText: '' }]
      return
    }
    const s = (this.s = await api.get<Survey>(`/internal/surveys/${this.sid}`))
    this.f = { kennung: s.kennung, titel: s.titel, einleitung: s.einleitung, frist: localInput(s.frist) }
    this.fields = s.felder.map((x) => ({ ...x, werteText: (x.werte ?? []).join('\n') }))
  }
  hasData() {
    return !this.sid || !!this.s
  }
  private body() {
    return {
      kennung: this.f.kennung, titel: this.f.titel, einleitung: this.f.einleitung, frist: fromLocalInput(this.f.frist) ?? '',
      felder: this.fields.map(({ werteText, ...x }) => ({ ...x, werte: x.art === 'auswahl' || x.art === 'mehrfach' ? werteText.split('\n').map((w) => w.trim()).filter(Boolean) : undefined })),
    }
  }
  private save() {
    return this.act(async () => {
      if (this.s) return api.patch(`/internal/surveys/${this.s.id}`, this.body())
      const s = await api.post<Survey>('/internal/surveys', this.body())
      navigate(`/internal/surveys/${s.id}`)
    }, 'Gespeichert.', !!this.s)
  }
  private move(i: number, d: number) {
    const j = i + d
    if (j < 0 || j >= this.fields.length) return
    ;[this.fields[i], this.fields[j]] = [this.fields[j], this.fields[i]]
    this.requestUpdate()
  }
  view() {
    const s = this.s
    const closed = s?.status === 'geschlossen'
    const set = (k: keyof typeof this.f) => (e: Event) => (this.f[k] = val(e))
    return html`${crumbs([{ label: 'Umfragen', href: '/internal/' }, { label: s ? s.titel : 'Neue Umfrage' }])}
      ${s
        ? html`<div class="detail-head"><h1>${s.titel}</h1>${surveyBadge(s.status)}
            <p class="buttons no-print">
              ${s.status !== 'offen' ? html`<button type="button" class="primary" @click=${() => this.act(() => api.post(`/internal/surveys/${s.id}/status`, { status: 'offen' }), 'Geöffnet.')}>Öffnen</button>` : nothing}
              ${s.status === 'offen' ? html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Umfrage beenden?', text: 'Umfrage jetzt beenden? Danach sind keine Antworten mehr möglich.', confirm: 'Umfrage beenden', danger: true })) && this.act(() => api.post(`/internal/surveys/${s.id}/status`, { status: 'geschlossen' }), 'Beendet.')}>Beenden</button>` : nothing}
              ${s.status !== 'entwurf' ? html`<button type="button" @click=${() => copyLink(s)}>Link kopieren</button>` : nothing}
              ${s.status !== 'offen' ? html`<button type="button" class="link" @click=${async () => (await confirmDialog({ title: 'Umfrage löschen?', text: 'Umfrage mit allen Antworten löschen? Das lässt sich nicht rückgängig machen.', confirm: 'Umfrage löschen', danger: true })) && this.act(async () => { await api.del(`/internal/surveys/${s.id}`); navigate('/internal/') }, '', false)}>Löschen …</button>` : nothing}
            </p></div>
          <p class="subtitle">Fassung ${s.fassung} · ${s.antworten} Antworten${s.status !== 'entwurf' ? html` · Link: <code>${s.link}</code>` : nothing}</p>
          ${surveyTabs(s.id)}`
        : html`<h1>Neue Umfrage</h1>`}
      ${closed
        ? html`<p>Beendete Umfragen werden nach der Löschfrist mit allen Antworten gelöscht. Zum erneuten Öffnen zuerst eine neue Frist setzen.</p>
          <form @submit=${(e: Event) => { e.preventDefault(); void this.act(() => api.patch(`/internal/surveys/${s!.id}`, { frist: fromLocalInput(this.f.frist) ?? '' }), 'Frist gespeichert.') }}>
            <fv-feld label="Antworten bis" type="datetime-local" .value=${this.f.frist} .error=${this.fe('frist')} @input=${set('frist')}></fv-feld>
            <p class="buttons"><button class="primary" ?disabled=${this.busy}>Frist speichern</button></p>
          </form>`
        : html`<form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
          <fv-feld label="Titel" required .value=${this.f.titel} .error=${this.fe('titel')} @input=${set('titel')}></fv-feld>
          <fv-feld label="Kennung" hint="Teil des Links, z. B. sommerfest-2027. Nach dem Öffnen nicht mehr änderbar." required ?disabled=${!!s && s.status !== 'entwurf'}
            .value=${this.f.kennung} .error=${this.fe('kennung')} @input=${set('kennung')}></fv-feld>
          <fv-feld label="Einleitung" type="textarea" .value=${this.f.einleitung} .error=${this.fe('einleitung')} @input=${set('einleitung')}></fv-feld>
          <fv-feld label="Antworten bis" type="datetime-local" .value=${this.f.frist} .error=${this.fe('frist')} @input=${set('frist')}></fv-feld>
          <h2>Fragen</h2>
          ${s && (s.antworten > 0 || s.status === 'offen') ? html`<p class="hint">Eine Änderung der Fragen ergibt jetzt eine neue Fassung. Frühere Antworten bleiben ihrer Fassung zugeordnet.</p>` : nothing}
          ${this.fe('felder') ? html`<p class="error-text">Bitte 1 bis 50 Fragen angeben.</p>` : nothing}
          ${this.fields.map((x, i) => html`<fieldset><legend>Frage ${i + 1}</legend>
            <fv-auswahl label="Art" .value=${x.art} .options=${Object.entries(kindLabel).map(([value, label]) => ({ value, label }))}
              @change=${(e: Event) => { x.art = val(e) as Field['art']; this.requestUpdate() }}></fv-auswahl>
            <fv-feld label="Frage" required .value=${x.beschriftung} .error=${this.fe(`felder.${i}.beschriftung`)} @input=${(e: Event) => (x.beschriftung = val(e))}></fv-feld>
            ${x.art === 'auswahl' || x.art === 'mehrfach'
              ? html`<fv-feld label="Antwortmöglichkeiten" type="textarea" hint="eine pro Zeile, 2 bis 30" .value=${x.werteText} .error=${this.fe(`felder.${i}.werte`)} @input=${(e: Event) => (x.werteText = val(e))}></fv-feld>`
              : nothing}
            <label class="check"><input type="checkbox" .checked=${x.pflicht} @change=${(e: Event) => (x.pflicht = (e.target as HTMLInputElement).checked)} /><span>Pflichtfrage</span></label>
            <p class="buttons">
              <button type="button" @click=${() => this.move(i, -1)}>Nach oben</button>
              <button type="button" @click=${() => this.move(i, 1)}>Nach unten</button>
              <button type="button" @click=${() => { this.fields.splice(i, 1); this.requestUpdate() }}>Entfernen</button>
            </p></fieldset>`)}
          <p class="buttons">
            <button type="button" @click=${() => { this.fields.push({ art: 'text', beschriftung: '', pflicht: false, werteText: '' }); this.requestUpdate() }}>Frage hinzufügen</button>
            <button class="primary" ?disabled=${this.busy}>Speichern</button>
          </p>
        </form>`}`
  }
}

interface Result extends Field {
  beantwortet: number
  zaehlung?: Record<string, number>
  texte?: string[]
  durchschnitt?: number
}

class AbResults extends Page {
  static properties = { sid: {} }
  declare sid: string
  d: { erstellt: string; titel: string; fassungen: { fassung: number; antworten: number; ergebnisse: Result[] }[] } | null = null
  async load() {
    this.d = await api.get(`/internal/surveys/${this.sid}/evaluation`)
  }
  hasData() {
    return !!this.d
  }
  view() {
    const d = this.d!
    const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0)
    return html`${crumbs([{ label: 'Umfragen', href: '/internal/' }, { label: d.titel, href: `/internal/surveys/${this.sid}` }, { label: 'Auswertung' }])}
      <h1>${d.titel}</h1>
      ${surveyTabs(this.sid)}
      ${stamp(d.erstellt)}
      ${d.fassungen.map((v) => html`<h2>Fassung ${v.fassung}: ${v.antworten} Antworten</h2>
        ${v.ergebnisse.map((r) => html`<h3>${r.beschriftung}</h3>
          <p class="hint">${r.beantwortet} beantwortet${r.art === 'mehrfach' ? ', mehrere Antworten möglich' : ''}</p>
          ${r.zaehlung
            ? html`<dl class="bars">${Object.entries(r.zaehlung).map(([k, n]) => html`<div class="bar-row"><dt>${k}</dt>
                <dd><span class="bar" aria-hidden="true"><span style=${styleMap({ width: `${share(n, r.beantwortet)}%` })}></span></span>
                  <span class="bar-value">${n} (${share(n, r.beantwortet)} %)</span></dd></div>`)}</dl>`
            : nothing}
          ${r.durchschnitt != null ? html`<p>Durchschnitt: ${r.durchschnitt.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</p>` : nothing}
          ${r.texte?.length ? html`<ul>${r.texte.map((t) => html`<li>${t}</li>`)}</ul>` : nothing}`)}`)}
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/surveys/${this.sid}/export.xlsx`}>Export (.xlsx)</a>
      </p>`
  }
}

for (const [n, c] of [['ab-liste', AbList], ['ab-editor', AbEditor], ['ab-auswertung', AbResults]] as const) customElements.define(n, c)
defineOps([OPS])

let failed = 0

void startIntern(
  'Umfragen',
  () => [
    { label: 'Arbeit', roles: [EDITOR], items: [{ href: '/internal/', label: 'Umfragen' }] },
    { label: 'Einstellungen', roles: [EDITOR], items: [{ href: '/internal/texts', label: 'Texte' }] },
    opsNav([OPS], failed),
  ],
  [
    { path: '/internal', render: () => html`<ab-liste></ab-liste>` },
    { path: '/internal/new', render: () => html`<ab-editor></ab-editor>` },
    { path: '/internal/surveys/:id', render: (p) => html`<ab-editor .sid=${p.id}></ab-editor>` },
    { path: '/internal/surveys/:id/evaluation', render: (p) => html`<ab-auswertung .sid=${p.id}></ab-auswertung>` },
    ...opsRoutes(false, true),
  ],
  [EDITOR, OPS],
  {
    refresh: async () => {
      if (hasRole(OPS)) failed = await failedMails().catch(() => 0)
    },
  },
)
