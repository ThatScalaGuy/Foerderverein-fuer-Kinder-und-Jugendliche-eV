import '../../ui/src/styles.css'
import '../../ui/src/intern.css'
import { html, nothing } from 'lit'
import { api, hasRole } from '../../ui/src/api'
import { Page, startIntern, stamp } from '../../ui/src/page'
import { navigate } from '../../ui/src/router'
import { instant, localInput, fromLocalInput } from '../../ui/src/format'
import { defineOps, opsRoutes, opsNav, failedMails } from '../../ui/src/ops'
import { confirmDialog } from '../../ui/src/feedback'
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

class AbList extends Page {
  list: Survey[] = []
  async load() {
    this.list = await api.get<Survey[]>('/internal/surveys')
  }
  hasData() {
    return this.list.length > 0
  }
  view() {
    return html`<h1>Umfragen</h1>
      <p class="buttons"><a class="button primary" href="/internal/new">Neue Umfrage</a></p>
      <div class="table-frame"><table><thead><tr><th>Titel</th><th>Status</th><th>Frist</th><th>Antworten</th></tr></thead><tbody>
        ${this.list.length === 0
          ? html`<tr><td colspan="4">Noch keine Umfrage.</td></tr>`
          : this.list.map((s) => html`<tr><td><a href=${`/internal/surveys/${s.id}`}>${s.titel}</a></td><td>${statusLabel[s.status]}</td>
              <td>${s.frist ? instant(s.frist) : ''}</td><td>${s.antworten}</td></tr>`)}
      </tbody></table></div>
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
    return html`<h1>${s ? s.titel : 'Neue Umfrage'}</h1>
      ${s
        ? html`<p>Status: <strong>${statusLabel[s.status]}</strong> · Fassung ${s.fassung} · ${s.antworten} Antworten
            · <a href=${`/internal/surveys/${s.id}/evaluation`}>Auswertung</a></p>
          ${s.status !== 'entwurf' ? html`<p>Link zum Verschicken: <code>${s.link}</code></p>` : nothing}
          <p class="buttons">
            ${s.status !== 'offen' ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/surveys/${s.id}/status`, { status: 'offen' }), 'Geöffnet.')}>Öffnen</button>` : nothing}
            ${s.status === 'offen' ? html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Umfrage beenden?', text: 'Umfrage jetzt beenden? Danach sind keine Antworten mehr möglich.', confirm: 'Umfrage beenden', danger: true })) && this.act(() => api.post(`/internal/surveys/${s.id}/status`, { status: 'geschlossen' }), 'Beendet.')}>Beenden</button>` : nothing}
            ${s.status !== 'offen' ? html`<button type="button" @click=${async () => (await confirmDialog({ title: 'Umfrage löschen?', text: 'Umfrage mit allen Antworten löschen? Das lässt sich nicht rückgängig machen.', confirm: 'Umfrage löschen', danger: true })) && this.act(async () => { await api.del(`/internal/surveys/${s.id}`); navigate('/internal/') }, '', false)}>Löschen</button>` : nothing}
          </p>`
        : nothing}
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
    return html`<h1>Auswertung: ${d.titel}</h1>${stamp(d.erstellt)}
      ${d.fassungen.map((v) => html`<h2>Fassung ${v.fassung}: ${v.antworten} Antworten</h2>
        ${v.ergebnisse.map((r) => html`<h3>${r.beschriftung}</h3>
          <p class="hint">${r.beantwortet} beantwortet</p>
          ${r.zaehlung ? html`<ul>${Object.entries(r.zaehlung).map(([k, n]) => html`<li>${k}: ${n}</li>`)}</ul>` : nothing}
          ${r.durchschnitt != null ? html`<p>Durchschnitt: ${r.durchschnitt.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</p>` : nothing}
          ${r.texte?.length ? html`<ul>${r.texte.map((t) => html`<li>${t}</li>`)}</ul>` : nothing}`)}`)}
      <p class="buttons no-print">
        <button type="button" @click=${() => window.print()}>Drucken</button>
        <a class="button" download href=${`/api/v1/internal/surveys/${this.sid}/export.xlsx`}>Export (.xlsx)</a>
        <a href=${`/internal/surveys/${this.sid}`}>Zurück zur Umfrage</a>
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
