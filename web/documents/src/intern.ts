import '../../ui/src/styles.css'
import '../../ui/src/intern.css'
import { html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { api, query, hasRole, currentMe, SIGNED_IN } from '../../ui/src/api'
import { Page, startIntern, asError } from '../../ui/src/page'
import { instant, bytes } from '../../ui/src/format'
import { navigate, searchParam } from '../../ui/src/router'
import { defineOps, opsRoutes, opsNav, failedMails } from '../../ui/src/ops'
import type { Hit } from '../../ui/src/search'
import '../../ui/src/search'
import { confirmDialog, toast } from '../../ui/src/feedback'
import { crumbs } from '../../ui/src/list'
import { LightElement, fieldText, type Column } from '../../ui/src/elements'

const ADMIN = 'dokumente-verwaltung'
/** OPS is the only group that sees the operations pages (D32). */
const OPS = 'dokumente-betrieb'
const MAX_UPLOAD = 25 << 20
const EXTENSIONS = ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.pptx', '.odt', '.ods', '.odp', '.txt', '.csv', '.md', '.jpg', '.jpeg', '.png']
const val = (e: Event) => (e.target as HTMLInputElement).value

interface Folder {
  id: string
  name: string
  pfad: string
  eltern: string
  recht: string
}
interface Doc {
  id: string
  ordner?: string // missing when only the document is shared
  titel: string
  schlagworte: string
  aktuelle_version: number
  erstellt_von: string
  geaendert: string
  pfad?: string
  dateiname: string
  groesse: number
  recht: string
  geloescht_am?: string
}
interface Version {
  nummer: number
  dateiname: string
  groesse: number
  pruefsumme: string
  hochgeladen_von: string
  kommentar: string
  hochgeladen_am: string
}

/** checkFile mirrors the server limits so the user learns early. The server checks again. */
function checkFile(f: File | undefined): string {
  if (!f) return 'Bitte eine Datei wählen.'
  if (f.size === 0) return 'Die Datei ist leer.'
  if (f.size > MAX_UPLOAD) return `Die Datei ist größer als ${bytes(MAX_UPLOAD)}.`
  const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase()
  if (!EXTENSIONS.includes(ext)) return 'Dieser Dateityp ist nicht erlaubt.'
  return ''
}

const fileError = (code: string | undefined) =>
  ({ typ_nicht_erlaubt: 'Dieser Dateityp ist nicht erlaubt.', name_ungueltig: 'Der Dateiname ist ungültig.', leer: 'Die Datei ist leer.', zu_gross: 'Die Datei ist zu groß.' })[code ?? ''] ??
  fieldText(code, 'datei')

const content = (d: Doc) => `/api/v1/internal/documents/${d.id}/versions/${d.aktuelle_version}/content`
const download = (d: Doc) => html`<a class="button no-print" download aria-label=${`${d.titel} herunterladen`} href=${content(d)}>Herunterladen</a>`

const docColumns: Column<Doc>[] = [
  { key: 'titel', label: 'Titel', render: (d) => html`<a href=${`/internal/documents/${d.id}`}>${d.titel}</a>`, value: (d) => d.titel },
  { key: 'pfad', label: 'Ordner', priority: 3 },
  { key: 'dateiname', label: 'Datei', value: (d) => `${d.dateiname} (${bytes(d.groesse)})`, priority: 3 },
  { key: 'geaendert', label: 'Geändert', value: (d) => instant(d.geaendert), sortValue: (d) => d.geaendert, numeric: true },
  { key: 'laden', label: 'Aktionen', sort: false, render: download },
]

const rightLabel: Record<string, string> = { lesen: 'lesen', schreiben: 'lesen und schreiben', verwalten: 'verwalten' }
const folderCards = (rows: Folder[], name: (f: Folder) => string) => html`<ul class="tiles folder-cards">
  ${rows.map((f) => html`<li class="card"><a href=${`/internal/folders/${f.id}`}><strong>${name(f)}</strong></a><span class="hint">Ihr Recht: ${rightLabel[f.recht] ?? f.recht}</span></li>`)}</ul>`

class DkStart extends Page {
  d: { bereiche: Folder[]; freigegebene_ordner: Folder[]; freigegebene_dokumente: Doc[]; zuletzt: Doc[]; verwaltung: boolean } | null = null
  name = ''
  /** dlg renews a dialog form on each opening, so no old typed text stays in its fields. */
  dlg = 0
  async load() {
    this.d = await api.get('/internal/areas')
  }
  hasData() {
    return !!this.d
  }
  view() {
    const d = this.d!
    const nothingVisible = !d.bereiche.length && !d.freigegebene_ordner.length && !d.freigegebene_dokumente.length
    return html`<div class="page-head"><h1>Dokumente</h1>
        ${d.verwaltung ? html`<p class="buttons no-print"><button type="button" @click=${() => { this.name = ''; this.dlg++; this.openDialog('bereich') }}>Neuer Bereich</button></p>` : nothing}</div>
      <dk-suche></dk-suche>
      ${nothingVisible ? html`<p>Für Sie sind noch keine Dokumente freigegeben.</p>` : nothing}
      ${d.bereiche.length ? html`<h2>Bereiche</h2>${folderCards(d.bereiche, (f) => f.name)}` : nothing}
      ${d.freigegebene_ordner.length || d.freigegebene_dokumente.length
        ? html`<h2>Für Sie freigegeben</h2>
          ${d.freigegebene_ordner.length ? folderCards(d.freigegebene_ordner, (f) => f.pfad) : nothing}
          ${d.freigegebene_dokumente.length ? html`<fv-tabelle label="Für Sie freigegebene Dokumente" .rowKey=${(x: Doc) => x.id} .columns=${docColumns} .rows=${d.freigegebene_dokumente}></fv-tabelle>` : nothing}`
        : nothing}
      ${d.zuletzt.length ? html`<h2>Zuletzt geändert</h2><fv-tabelle label="Zuletzt geändert" .rowKey=${(x: Doc) => x.id} .columns=${docColumns} .rows=${d.zuletzt}></fv-tabelle>` : nothing}
      <fv-dialog id="bereich" heading="Neuer Bereich">
        ${keyed(this.dlg, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.create() }}>
          <fv-feld label="Name" required .value=${this.name} .error=${this.fe('name')} @input=${(e: Event) => (this.name = val(e))}></fv-feld>
          <p class="buttons"><button class="primary" ?disabled=${this.busy}>Bereich anlegen</button><button type="button" @click=${() => this.closeDialog('bereich')}>Abbrechen</button></p>
        </form>`)}
      </fv-dialog>`
  }
  private async create() {
    let id = ''
    if (await this.act(async () => { id = (await api.post<{ id: string }>('/internal/folders', { name: this.name, eltern: '' })).id }, 'Bereich angelegt.', false)) {
      this.closeDialog('bereich')
      if (id) navigate(`/internal/folders/${id}`)
      else await this.reload()
    }
  }
}

/** dk-suche: search field that leads to the result page. */
class DkSearch extends LightElement {
  render() {
    return html`<form class="row search no-print" role="search" @submit=${(e: Event) => {
      e.preventDefault()
      const q = ((e.target as HTMLFormElement).elements.namedItem('q') as HTMLInputElement).value.trim()
      if (q) navigate(`/internal/search?q=${encodeURIComponent(q)}`)
    }}>
      <label class="field"><span>Suche in Titel, Schlagworten und Dateinamen</span><input name="q" type="search" minlength="2" .value=${searchParam('q') ?? ''} /></label>
      <p class="buttons"><button>Suchen</button></p>
    </form>`
  }
}

class DkSearchResult extends Page {
  rows: Doc[] = []
  async load() {
    this.rows = await api.get<Doc[]>(`/internal/search${query({ q: searchParam('q') ?? '' })}`)
  }
  view() {
    return html`<h1>Suche</h1><dk-suche></dk-suche>
      <fv-tabelle empty="Keine Treffer." .columns=${docColumns} .rows=${this.rows}></fv-tabelle>`
  }
}

type Item = (Folder & { ordnerZeile: true }) | (Doc & { ordnerZeile?: false })

class DkFolder extends Page {
  static properties = { fid: {} }
  declare fid: string
  d: { ordner: Folder; pfad_teile: Folder[]; unterordner: Folder[]; dokumente: Doc[] } | null = null
  sub = ''
  rename = ''
  /** dlg renews a dialog form on each opening, so no old typed text stays in its fields. */
  dlg = 0
  async load() {
    this.d = await api.get(`/internal/folders/${this.fid}`)
    this.rename = this.d!.ordner.name
  }
  hasData() {
    return !!this.d
  }
  view() {
    const d = this.d!
    const f = d.ordner
    const write = f.recht === 'schreiben'
    const admin = hasRole(ADMIN)
    // Subfolders come first, also when sorted by name.
    const items: Item[] = [...d.unterordner.map((x) => ({ ...x, ordnerZeile: true as const })), ...d.dokumente]
    return html`${crumbs([{ label: 'Dokumente', href: '/internal/' }, ...d.pfad_teile.map((a) => ({ label: a.name, href: `/internal/folders/${a.id}` })), { label: f.name }])}
      <div class="page-head"><h1>${f.name}</h1><span class="hint">Ihr Recht: ${rightLabel[f.recht] ?? f.recht}</span></div>
      ${write || admin
        ? html`<div class="toolbar no-print"><div class="toolbar-left">
            ${write
              ? html`<button type="button" class="primary" @click=${() => this.openDialog('hochladen')}>Hochladen</button>
                <button type="button" @click=${() => { this.sub = ''; this.dlg++; this.openDialog('ordner') }}>Neuer Ordner</button>
                <button type="button" @click=${() => this.openDialog('freigaben')}>Freigaben</button>`
              : nothing}</div>
            <div class="toolbar-right">
              ${write
                ? html`<button type="button" class="link" @click=${() => { this.rename = f.name; this.dlg++; this.openDialog('umbenennen') }}>Umbenennen …</button>
                  <button type="button" class="link" ?disabled=${this.busy} @click=${async () => (await confirmDialog({ title: 'Ordner löschen?', text: `Ordner „${f.name}“ löschen? Das geht nur, wenn er leer ist.`, confirm: 'Ordner löschen', danger: true })) && this.deleteFolder()}>Löschen …</button>`
                : nothing}
              ${admin ? html`<a class="button link" download href=${`/api/v1/internal/folders/${f.id}/export.zip`}>Als ZIP exportieren</a>` : nothing}
            </div></div>`
        : nothing}
      <fv-tabelle label=${`Inhalt von ${f.name}`} empty="In diesem Ordner liegen keine Dokumente." .rowKey=${(x: Item) => x.id} .columns=${[
        { key: 'titel', label: 'Name', value: (x: Item) => (x.ordnerZeile ? x.name : x.titel), sortValue: (x: Item) => (x.ordnerZeile ? `0${x.name}` : `1${x.titel}`),
          render: (x: Item) => x.ordnerZeile
            ? html`<a class="folder-link" href=${`/internal/folders/${x.id}`}><span aria-hidden="true">▸ </span>${x.name}<span class="visually-hidden"> (Ordner)</span></a>`
            : html`<a href=${`/internal/documents/${x.id}`}>${x.titel}</a>` },
        { key: 'dateiname', label: 'Datei', value: (x: Item) => (x.ordnerZeile ? 'Ordner' : `${x.dateiname} (${bytes(x.groesse)})`), priority: 3 },
        { key: 'geaendert', label: 'Geändert', value: (x: Item) => (x.ordnerZeile ? '' : instant(x.geaendert)), sortValue: (x: Item) => (x.ordnerZeile ? '' : x.geaendert), numeric: true },
        { key: 'laden', label: 'Aktionen', sort: false, render: (x: Item) => (x.ordnerZeile ? '' : download(x)) },
      ] as Column<Item>[]} .rows=${items}></fv-tabelle>
      ${write
        ? html`<fv-dialog id="hochladen" heading="Dokument hochladen">
            <dk-hochladen .fid=${f.id} @saved=${() => this.uploaded('hochladen')}></dk-hochladen>
          </fv-dialog>
          <fv-dialog id="ordner" heading="Neuer Ordner">
            ${keyed(this.dlg, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.createSub() }}>
              <fv-feld label="Name" required .value=${this.sub} .error=${this.fe('name')} @input=${(e: Event) => (this.sub = val(e))}></fv-feld>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Ordner anlegen</button><button type="button" @click=${() => this.closeDialog('ordner')}>Abbrechen</button></p>
            </form>`)}
          </fv-dialog>
          <fv-dialog id="umbenennen" heading="Ordner umbenennen">
            ${keyed(this.dlg, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.doRename() }}>
              <fv-feld label="Name" required .value=${this.rename} .error=${this.fe('name')} @input=${(e: Event) => (this.rename = val(e))}></fv-feld>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Umbenennen</button><button type="button" @click=${() => this.closeDialog('umbenennen')}>Abbrechen</button></p>
            </form>`)}
          </fv-dialog>
          <fv-dialog id="freigaben" heading="Freigaben">
            <dk-freigaben target="ordner" .ident=${f.id}></dk-freigaben>
            <p class="buttons"><button type="button" @click=${() => this.closeDialog('freigaben')}>Schließen</button></p>
          </fv-dialog>`
        : nothing}`
  }
  private async uploaded(id: string) {
    this.closeDialog(id)
    toast('Hochgeladen.')
    await this.reload()
  }
  private async createSub() {
    if (await this.act(() => api.post('/internal/folders', { name: this.sub, eltern: this.fid }), 'Ordner angelegt.')) this.closeDialog('ordner')
  }
  private async doRename() {
    if (await this.act(() => api.patch(`/internal/folders/${this.fid}`, { name: this.rename }), 'Umbenannt.')) this.closeDialog('umbenennen')
  }
  private async deleteFolder() {
    const parent = this.d!.ordner.eltern
    if (await this.act(() => api.del(`/internal/folders/${this.fid}`), 'Ordner gelöscht.', false)) navigate(parent ? `/internal/folders/${parent}` : '/internal/')
  }
}

/** dk-hochladen: new document in a folder (fid) or new version of a document (did with base version). */
class DkUpload extends LightElement {
  static properties = { fid: {}, did: {}, baseVersion: { type: Number } }
  declare fid: string
  declare did: string
  declare baseVersion: number
  title = ''
  tags = ''
  comment = ''
  file: File | undefined
  error = ''
  fields: Record<string, string> = {}
  busy = false
  conflict = 0
  render() {
    const isVersion = !!this.did
    return html`<form @submit=${(e: Event) => { e.preventDefault(); void this.send() }}>
        ${this.error ? html`<fv-meldung kind="fehler">${this.error}</fv-meldung>` : nothing}
        ${this.conflict
          ? html`<p>Inzwischen gibt es Version ${this.conflict}. <button type="button" @click=${() => { this.baseVersion = this.conflict; this.conflict = 0; this.error = ''; this.requestUpdate() }}>Trotzdem als neue Version hochladen</button></p>`
          : nothing}
        <label class="field"><span>Datei</span>
          <input type="file" accept=${EXTENSIONS.join(',')} @change=${(e: Event) => { this.file = (e.target as HTMLInputElement).files?.[0]; if (!this.title && this.file) this.title = this.file.name.replace(/\.[^.]+$/, ''); this.requestUpdate() }} />
          <small class="hint">Höchstens ${bytes(MAX_UPLOAD)}. Erlaubt: ${EXTENSIONS.join(' ')}</small>
          ${this.fields['datei'] ? html`<span class="error-text">${fileError(this.fields['datei'])}</span>` : nothing}
        </label>
        ${isVersion
          ? html`<fv-feld label="Kommentar (freiwillig)" .value=${this.comment} @input=${(e: Event) => (this.comment = val(e))}></fv-feld>`
          : html`<fv-feld label="Titel" required .value=${this.title} .error=${fieldText(this.fields['titel'], 'titel')} @input=${(e: Event) => (this.title = val(e))}></fv-feld>
              <fv-feld label="Schlagworte (freiwillig)" .value=${this.tags} @input=${(e: Event) => (this.tags = val(e))}></fv-feld>`}
        <p class="buttons"><button class="primary" ?disabled=${this.busy}>${this.busy ? 'Wird hochgeladen …' : 'Hochladen'}</button></p>
      </form>`
  }
  private async send() {
    this.error = checkFile(this.file)
    this.fields = {}
    if (this.error) return this.requestUpdate()
    const form = new FormData()
    form.append('datei', this.file!)
    if (this.did) {
      form.append('basis', String(this.baseVersion))
      form.append('kommentar', this.comment)
    } else {
      form.append('titel', this.title)
      form.append('schlagworte', this.tags)
    }
    this.busy = true
    this.requestUpdate()
    try {
      await api.upload(this.did ? `/internal/documents/${this.did}/versions` : `/internal/folders/${this.fid}/documents`, form)
      this.title = this.tags = this.comment = ''
      this.file = undefined
      ;(this.querySelector('input[type=file]') as HTMLInputElement).value = ''
      this.dispatchEvent(new Event('saved', { bubbles: true }))
    } catch (e) {
      const err = asError(e)
      this.error = err.message
      this.fields = err.fields
      this.conflict = err.code === 'konflikt' ? Number(err.extra['aktuelle_version'] ?? 0) : 0
    } finally {
      this.busy = false
      this.requestUpdate()
    }
  }
}

class DkDocument extends Page {
  static properties = { did: {} }
  declare did: string
  d: (Doc & { versionen: Version[] }) | null = null
  edit = { titel: '', schlagworte: '' }
  /** dlg renews a dialog form on each opening, so no old typed text stays in its fields. */
  dlg = 0
  async load() {
    this.d = await api.get(`/internal/documents/${this.did}`)
    this.edit = { titel: this.d!.titel, schlagworte: this.d!.schlagworte }
  }
  hasData() {
    return !!this.d
  }
  view() {
    const d = this.d!
    const write = d.recht === 'schreiben'
    const live = write && !d.geloescht_am
    const href = (n: number) => `/api/v1/internal/documents/${d.id}/versions/${n}/content`
    return html`${crumbs([{ label: 'Dokumente', href: '/internal/' }, d.ordner ? { label: d.pfad ?? '', href: `/internal/folders/${d.ordner}` } : { label: 'Einzeln freigegeben' }, { label: d.titel }])}
      <div class="page-head"><h1>${d.titel}</h1>
        <p class="buttons no-print"><a class="button primary" download href=${href(d.aktuelle_version)}>Herunterladen</a>
          ${live
            ? html`<button type="button" @click=${() => this.openDialog('version')}>Neue Version</button>
              <button type="button" @click=${() => this.openDialog('freigaben')}>Freigaben</button>
              <button type="button" class="link" @click=${() => { this.edit = { titel: d.titel, schlagworte: d.schlagworte }; this.dlg++; this.openDialog('umbenennen') }}>Umbenennen …</button>
              <button type="button" class="link" ?disabled=${this.busy} @click=${async () => (await confirmDialog({ title: 'In den Papierkorb legen?', text: `„${d.titel}“ in den Papierkorb legen? Von dort lässt es sich wiederherstellen, bis die Frist abläuft.`, confirm: 'In den Papierkorb legen', danger: true })) && this.trash()}>In den Papierkorb …</button>`
            : nothing}
          ${write && d.geloescht_am ? html`<button type="button" @click=${() => this.act(() => api.post(`/internal/documents/${d.id}/restore`), 'Aus dem Papierkorb geholt.')}>Wiederherstellen</button>` : nothing}</p></div>
      ${d.geloescht_am ? html`<fv-meldung kind="fehler">Dieses Dokument liegt im Papierkorb.</fv-meldung>` : nothing}
      <dl class="details"><dt>Aktuelle Version</dt><dd>${d.aktuelle_version}: ${d.dateiname} (${bytes(d.groesse)})</dd>
        ${d.schlagworte ? html`<dt>Schlagworte</dt><dd>${d.schlagworte}</dd>` : nothing}
        <dt>Angelegt von</dt><dd>${d.erstellt_von}</dd><dt>Geändert</dt><dd>${instant(d.geaendert)}</dd></dl>
      ${/\.(jpe?g|png|gif)$/i.test(d.dateiname)
        ? html`<img class="preview" alt=${`Vorschau von ${d.titel}`} src=${`/api/v1/internal/documents/${d.id}/versions/${d.aktuelle_version}/preview`} />`
        : nothing}
      <h2>Versionen</h2>
      <div class="table-frame"><table><thead><tr><th>Nr.</th><th>Datei</th><th>Von</th><th>Am</th><th>Kommentar</th><th class="no-print"></th></tr></thead><tbody>
        ${d.versionen.map((v) => html`<tr><td>${v.nummer}${v.nummer === d.aktuelle_version ? ' (aktuell)' : ''}</td><td>${v.dateiname} (${bytes(v.groesse)})</td><td>${v.hochgeladen_von}</td><td>${instant(v.hochgeladen_am)}</td><td>${v.kommentar}</td>
          <td class="no-print"><a download href=${href(v.nummer)}>Laden</a>
            ${live && v.nummer !== d.aktuelle_version
              ? html` · <button type="button" @click=${async () => (await confirmDialog({ title: 'Version wiederherstellen?', text: `Version ${v.nummer} als neue aktuelle Version übernehmen?`, confirm: 'Version wiederherstellen' })) && this.act(() => api.post(`/internal/documents/${d.id}/versions/${v.nummer}/current`), 'Wiederhergestellt als neue Version.')}>Wiederherstellen</button>`
              : nothing}</td></tr>`)}
      </tbody></table></div>
      ${live
        ? html`<fv-dialog id="version" heading="Neue Version hochladen">
            <dk-hochladen .did=${d.id} .baseVersion=${d.aktuelle_version} @saved=${() => this.uploaded()}></dk-hochladen>
          </fv-dialog>
          <fv-dialog id="umbenennen" heading="Titel und Schlagworte ändern">
            ${keyed(this.dlg, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
              <fv-feld label="Titel" required .value=${this.edit.titel} .error=${this.fe('titel')} @input=${(e: Event) => (this.edit.titel = val(e))}></fv-feld>
              <fv-feld label="Schlagworte" .value=${this.edit.schlagworte} .error=${this.fe('schlagworte')} @input=${(e: Event) => (this.edit.schlagworte = val(e))}></fv-feld>
              <p class="buttons"><button class="primary" ?disabled=${this.busy}>Speichern</button><button type="button" @click=${() => this.closeDialog('umbenennen')}>Abbrechen</button></p>
            </form>`)}
          </fv-dialog>
          <fv-dialog id="freigaben" heading="Freigaben">
            <dk-freigaben target="dokument" .ident=${d.id}></dk-freigaben>
            <p class="buttons"><button type="button" @click=${() => this.closeDialog('freigaben')}>Schließen</button></p>
          </fv-dialog>`
        : nothing}`
  }
  private async uploaded() {
    this.closeDialog('version')
    toast('Neue Version hochgeladen.')
    await this.reload()
  }
  private async save() {
    if (await this.act(() => api.patch(`/internal/documents/${this.did}`, this.edit), 'Gespeichert.')) this.closeDialog('umbenennen')
  }
  private async trash() {
    const folder = this.d!.ordner
    if (await this.act(() => api.del(`/internal/documents/${this.did}`), '', false)) navigate(folder ? `/internal/folders/${folder}` : '/internal/')
  }
}

const OTHER = 'andere'
/** ownGroups are the groups of the signed-in person; a share to them needs no typing (D3). */
const ownGroups = () => (currentMe()?.rollen ?? []).filter((r) => r.startsWith('gruppe-'))
const groupLabel = (g: string) => {
  const rest = g.replace(/^gruppe-/, '').replace(/-/g, ' ')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

interface Share {
  id: string
  art: 'gruppe' | 'person'
  empfaenger: string
  recht: string
  erteilt_von: string
}

/** dk-freigaben lists and edits the shares of one folder or document. */
class DkShares extends Page {
  static properties = { target: {}, ident: {} }
  declare target: 'ordner' | 'dokument'
  declare ident: string
  rows: Share[] = []
  form = { art: 'gruppe', empfaenger: '', recht: 'lesen' }
  /** picked is the name shown in the person field; the request sends the sub. */
  picked = ''
  otherGroup = false
  names: Record<string, string> = {}
  async load() {
    this.rows = await api.get<Share[]>(`/internal/shares${query({ [this.target]: this.ident })}`)
  }
  hasData() {
    return true
  }
  view() {
    const groups = ownGroups()
    const other = this.form.art === 'gruppe' && (this.otherGroup || groups.length === 0)
    return html`${this.rows.length === 0 ? html`<p>Keine eigenen Freigaben. Rechte werden vom übergeordneten Ordner geerbt.</p>` : nothing}
      <ul class="share-list">${this.rows.map((s) => html`<li>${s.art === 'gruppe' ? `Gruppe ${groupLabel(s.empfaenger)}` : `Person ${this.names[s.empfaenger] ?? s.empfaenger}`}: ${s.recht}
        <button type="button" class="link" @click=${() => this.act(() => api.del(`/internal/shares/${s.id}`), 'Freigabe entfernt.')}>Entfernen</button></li>`)}</ul>
      <form @submit=${(e: Event) => { e.preventDefault(); void this.share() }}>
        <fv-auswahl label="Art" .value=${this.form.art} .options=${[{ value: 'gruppe', label: 'Gruppe' }, { value: 'person', label: 'Person' }]} @change=${(e: Event) => { this.form.art = val(e); this.form.empfaenger = ''; this.picked = ''; this.requestUpdate() }}></fv-auswahl>
        ${this.form.art === 'gruppe'
          ? html`${groups.length
              ? html`<fv-auswahl label="Gruppe" .value=${this.otherGroup ? OTHER : this.form.empfaenger} .error=${other ? '' : this.fe('empfaenger')}
                  .options=${[{ value: '', label: 'Bitte wählen' }, ...groups.map((g) => ({ value: g, label: groupLabel(g) })), { value: OTHER, label: 'Andere Gruppe …' }]}
                  @change=${(e: Event) => { const v = val(e); this.otherGroup = v === OTHER; this.form.empfaenger = this.otherGroup ? '' : v; this.requestUpdate() }}></fv-auswahl>`
              : nothing}
            ${other ? html`<fv-feld label="Name der Gruppe" hint="so wie in Pocket ID, zum Beispiel gruppe-kasse" .value=${this.form.empfaenger} .error=${this.fe('empfaenger')} @input=${(e: Event) => { this.form.empfaenger = val(e); this.requestUpdate() }}></fv-feld>` : nothing}`
          : html`<fv-suchfeld label="Person" placeholder="Name oder E-Mail" .value=${this.picked} .load=${(q: string) => this.findPeople(q)}
              @hit=${(e: CustomEvent<Hit>) => { this.form.empfaenger = e.detail.id!; this.picked = e.detail.label; this.names[e.detail.id!] = e.detail.label; this.requestUpdate() }}
              @edit=${(e: CustomEvent<string>) => { if (this.form.empfaenger) { this.form.empfaenger = ''; this.picked = e.detail; this.requestUpdate() } }}></fv-suchfeld>
            <p class="hint">Nur Personen, die sich schon einmal angemeldet haben.</p>
            ${this.fe('empfaenger') ? html`<p class="error-text">${this.fe('empfaenger')}</p>` : nothing}`}
        <fv-auswahl label="Recht" .value=${this.form.recht} .options=${[{ value: 'lesen', label: 'lesen' }, { value: 'schreiben', label: 'lesen und schreiben' }]} @change=${(e: Event) => (this.form.recht = val(e))}></fv-auswahl>
        <p class="buttons"><button class="primary" ?disabled=${this.busy || !this.form.empfaenger}>Freigeben</button></p>
      </form>`
  }
  private async share() {
    if (await this.act(() => api.post('/internal/shares', { [this.target]: this.ident, ...this.form }), 'Freigabe gespeichert.')) {
      this.form = { ...this.form, empfaenger: '' }
      this.picked = ''
      this.otherGroup = false
    }
  }
  private async findPeople(q: string): Promise<Hit[]> {
    const rows = await api.get<{ sub: string; name: string }[]>(`/internal/people${query({ q })}`)
    return rows.map((p) => ({ label: p.name, id: p.sub }))
  }
}

class DkTrash extends Page {
  rows: Doc[] = []
  async load() {
    this.rows = await api.get<Doc[]>('/internal/trash')
  }
  view() {
    return html`<h1>Papierkorb</h1>
      <p class="hint">Gelöschte Dokumente bleiben eine Zeit lang hier und werden dann endgültig entfernt.</p>
      <fv-tabelle empty="Der Papierkorb ist leer." .columns=${[
        ...docColumns.slice(0, 2),
        { key: 'geloescht_am', label: 'Gelöscht', value: (d: Doc) => instant(d.geloescht_am) },
        { key: 'x', label: '', sort: false, render: (d: Doc) => html`<button type="button" @click=${() => this.act(() => api.post(`/internal/documents/${d.id}/restore`), 'Wiederhergestellt.')}>Wiederherstellen</button>` },
      ] as Column<Doc>[]} .rows=${this.rows}></fv-tabelle>`
  }
}

interface AdminShare {
  id: string
  art: string
  empfaenger: string
  name?: string
  recht: string
  ordner?: string
  dokument?: string
  ziel?: string
}

/** dk-verwaltung lists every share. On a staff change, remove the person's single shares here. */
class DkAdmin extends Page {
  rows: AdminShare[] = []
  async load() {
    this.rows = await api.get<AdminShare[]>('/internal/admin/shares')
  }
  view() {
    return html`<h1>Verwaltung</h1>
      <p><a href="/internal/ops">Betrieb</a> (Speicherbelegung, Sicherung, Löschläufe) · Ordnerexport auf der Seite eines Bereichs.</p>
      <h2>Alle Freigaben</h2>
      <p class="hint">Bei einem Personalwechsel die Gruppe in Pocket ID entziehen und hier die Einzelfreigaben der Person entfernen.</p>
      <fv-tabelle filter empty="Keine Freigaben." .columns=${[
        { key: 'empfaenger', label: 'Empfänger', value: (x: AdminShare) => `${x.name ?? x.empfaenger} (${x.art})` },
        { key: 'ziel', label: 'Ordner oder Dokument', render: (x: AdminShare) => html`<a href=${x.ordner ? `/internal/folders/${x.ordner}` : `/internal/documents/${x.dokument}`}>${x.ziel ?? ''}</a>` },
        { key: 'recht', label: 'Recht' },
        { key: 'x', label: '', sort: false, render: (x: AdminShare) => html`<button type="button" class="danger" @click=${async () => (await confirmDialog({ title: 'Freigabe entziehen?', text: `${x.name ?? x.empfaenger} verliert den Zugriff auf „${x.ziel ?? ''}“.`, confirm: 'Freigabe entziehen', danger: true })) && this.act(() => api.del(`/internal/shares/${x.id}`), 'Freigabe entzogen.')}>Entziehen</button>` },
      ] as Column<AdminShare>[]} .rows=${this.rows}></fv-tabelle>`
  }
}

for (const [n, c] of [
  ['dk-verwaltung', DkAdmin],
  ['dk-start', DkStart], ['dk-suche', DkSearch], ['dk-suchergebnis', DkSearchResult], ['dk-ordner', DkFolder], ['dk-hochladen', DkUpload],
  ['dk-dokument', DkDocument], ['dk-freigaben', DkShares], ['dk-papierkorb', DkTrash],
] as const)
  customElements.define(n, c)
defineOps([OPS])

let failed = 0

/** docHits are the suggestions of the header search, with the folder path. */
async function docHits(q: string): Promise<Hit[]> {
  const rows = await api.get<Doc[]>(`/internal/search${query({ q })}`)
  return rows.slice(0, 8).map((d) => ({ label: d.titel, detail: d.pfad || d.dateiname, href: `/internal/documents/${d.id}` }))
}

void startIntern(
  'Dokumente',
  () => [
    {
      label: 'Arbeit',
      items: [
        { href: '/internal/', label: 'Dokumente' },
        { href: '/internal/trash', label: 'Papierkorb' },
      ],
    },
    { label: 'Verwaltung', roles: [ADMIN], items: [{ href: '/internal/admin', label: 'Freigaben' }] },
    opsNav([OPS], failed),
  ],
  [
    { path: '/internal', render: () => html`<dk-start></dk-start>` },
    { path: '/internal/search', render: () => html`<dk-suchergebnis></dk-suchergebnis>` },
    { path: '/internal/folders/:fid', render: (p) => html`<dk-ordner .fid=${p.fid}></dk-ordner>` },
    { path: '/internal/documents/:did', render: (p) => html`<dk-dokument .did=${p.did}></dk-dokument>` },
    { path: '/internal/trash', render: () => html`<dk-papierkorb></dk-papierkorb>` },
    { path: '/internal/admin', render: () => html`<dk-verwaltung></dk-verwaltung>` },
    ...opsRoutes(false, false),
  ],
  [SIGNED_IN],
  {
    refresh: async () => {
      if (hasRole(OPS)) failed = await failedMails().catch(() => 0)
    },
    search: () => html`<fv-suchfeld label="Dokumente suchen" hideLabel clear placeholder="Suche: Titel, Schlagwort, Dateiname ( / )" .load=${docHits}
      @hit=${(e: CustomEvent<Hit>) => navigate(e.detail.href!)} @query=${(e: CustomEvent<string>) => navigate(`/internal/search${query({ q: e.detail })}`)}></fv-suchfeld>`,
  },
)
