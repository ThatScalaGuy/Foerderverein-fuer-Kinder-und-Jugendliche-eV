// Shared presentation elements. Form elements render into the light DOM so labels, inputs and
// global styles work as plain HTML. Layout and dialog use shadow DOM with slots.

import { LitElement, html, css, nothing, type TemplateResult } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { fieldMessage } from './errors'

export class LightElement extends LitElement {
  createRenderRoot() {
    return this
  }
}

let seq = 0
const nextId = () => `fv-${++seq}`

/** fv-seite: page frame. variant "public": narrow header and content. variant "intern": sidebar from 900px,
 * drawer below. Slots: default (content), nav, search, account, footer. */
export class FvLayout extends LitElement {
  static properties = { service: {}, variant: {}, wide: { state: true }, searchOpen: { state: true } }
  declare service: string
  declare variant: 'public' | 'intern'
  declare wide: boolean
  declare searchOpen: boolean
  private media = matchMedia('(min-width: 900px)')
  private onMedia = () => (this.wide = this.media.matches)
  /** "/" puts the focus into the header search when no field is active. */
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
    const a = document.activeElement as HTMLElement | null
    if (a && (a.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName))) return
    if (!this.querySelector('[slot="search"]')) return
    e.preventDefault()
    void this.focusSearch()
  }
  static styles = css`
    :host { display: block; min-height: 100vh; }
    .skip { position: absolute; left: 0.5rem; top: -4rem; z-index: 10; background: #fff; color: var(--fv-primary, #1d5c63); padding: 0.6rem 1rem; border: 2px solid var(--fv-primary, #1d5c63); border-radius: 0.4rem; }
    .skip:focus { top: 0.5rem; outline: 3px solid var(--fv-accent, #b5520e); outline-offset: 2px; }
    header { background: var(--fv-primary, #1d5c63); color: #fff; padding: 0.5rem 1rem; display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; align-items: center; min-height: 3.25rem; }
    .service { font-weight: 600; }
    .spacer { flex: 1; }
    main { max-width: 40rem; margin: 0 auto; padding: 1rem; }
    main:focus { outline: none; }
    footer { max-width: 40rem; margin: 2rem auto 1rem; padding: 0 1rem; color: var(--fv-muted, #4b555b); font-size: 0.875rem; }
    :host([variant='intern']) main, :host([variant='intern']) footer { max-width: 76rem; }
    :host([variant='intern']) { background: #fff; }
    .frame { display: grid; grid-template-columns: 15rem minmax(0, 1fr); min-height: 100vh; }
    aside { background: var(--fv-surface, #f5f7f8); border-right: 1px solid var(--fv-line, #c9cfd3); }
    .brand { background: var(--fv-primary-dark, #154449); color: #fff; font-weight: 700; padding: 0 1rem; min-height: 4.25rem; display: flex; align-items: center; }
    .column { min-width: 0; }
    button { font: inherit; min-height: 2.75rem; padding: 0.4rem 0.9rem; border-radius: 0.3rem; cursor: pointer; }
    header button { background: transparent; color: #fff; border: 1px solid rgb(255 255 255 / 0.7); }
    button:focus-visible, a:focus-visible { outline: 3px solid var(--fv-accent, #b5520e); outline-offset: 2px; }
    dialog.drawer { margin: 0; padding: 0; border: none; width: min(20rem, 85vw); max-width: none; height: 100%; max-height: none; background: var(--fv-surface, #f5f7f8); }
    dialog.drawer::backdrop { background: rgb(0 0 0 / 0.4); }
    .drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; background: var(--fv-primary-dark, #154449); color: #fff; padding: 0.4rem 0.5rem 0.4rem 1rem; font-weight: 700; }
    .drawer-head button { background: transparent; color: #fff; border: 1px solid rgb(255 255 255 / 0.7); }
    .search-row { background: var(--fv-primary, #1d5c63); padding: 0 1rem 0.6rem; }
    .search-row[hidden] { display: none; }
    @media print { header, footer, aside, .skip { display: none; } .frame { display: block; } main { max-width: none; padding: 0; } }
  `
  constructor() {
    super()
    this.service = 'Förderverein'
    this.variant = 'public'
    this.wide = this.media.matches
    this.searchOpen = false
  }
  connectedCallback() {
    super.connectedCallback()
    this.media.addEventListener('change', this.onMedia)
    document.addEventListener('keydown', this.onKey)
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    this.media.removeEventListener('change', this.onMedia)
    document.removeEventListener('keydown', this.onKey)
  }
  /** focusSearch opens the search row on small screens and focuses its input. */
  async focusSearch() {
    this.searchOpen = true
    await this.updateComplete
    this.querySelector<HTMLElement>('[slot="search"] input')?.focus()
  }
  /** skip moves the focus to the page heading. Fragments do not reach into the shadow DOM. */
  private skip(e: Event) {
    e.preventDefault()
    const target = this.querySelector<HTMLElement>('h1') ?? this.renderRoot.querySelector<HTMLElement>('main')
    if (!target) return
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
    target.focus()
  }
  private drawer() {
    return this.renderRoot.querySelector<HTMLDialogElement>('dialog.drawer')
  }
  /** A click on a link in the drawer closes it. */
  private navClick(e: Event) {
    if (e.composedPath().some((n) => n instanceof HTMLAnchorElement)) this.drawer()?.close()
  }
  render() {
    const skip = html`<a class="skip" href="#inhalt" @click=${this.skip}>Zum Inhalt</a>`
    const main = html`<main id="inhalt" tabindex="-1"><slot></slot></main>
      <footer><slot name="footer"></slot></footer>`
    if (this.variant !== 'intern') return html`${skip}<header><span class="service">${this.service}</span></header>${main}`
    if (this.wide)
      return html`${skip}<div class="frame">
          <aside><div class="brand">${this.service}</div><slot name="nav"></slot></aside>
          <div class="column"><header><slot name="search"></slot><span class="spacer"></span><slot name="account"></slot></header>${main}</div>
        </div>`
    const hasSearch = !!this.querySelector('[slot="search"]')
    return html`${skip}<header>
        <button type="button" class="menu" aria-haspopup="dialog" @click=${() => this.drawer()?.showModal()}>Menü</button>
        <span class="service">${this.service}</span><span class="spacer"></span>
        ${hasSearch ? html`<button type="button" aria-expanded=${this.searchOpen ? 'true' : 'false'} @click=${() => (this.searchOpen ? (this.searchOpen = false) : void this.focusSearch())}>Suche</button>` : nothing}
        <slot name="account"></slot>
      </header>
      <div class="search-row" ?hidden=${!this.searchOpen}><slot name="search"></slot></div>
      <dialog class="drawer" aria-label="Menü" @click=${this.navClick}>
        <div class="drawer-head"><span>${this.service}</span><button type="button" @click=${() => this.drawer()?.close()}>Schließen</button></div>
        <slot name="nav"></slot>
      </dialog>
      ${main}`
  }
}

/** fv-feld: labelled native input with hint and error below. Listen to the native "input" event. */
export class FvField extends LightElement {
  static properties = {
    label: {}, name: {}, type: {}, value: {}, error: {}, hint: {}, required: { type: Boolean },
    maxlength: { type: Number }, autocomplete: {}, min: {}, max: {}, disabled: { type: Boolean }, inputmode: {}, autocapitalize: {},
  }
  declare label: string
  declare name: string
  declare type: string
  declare value: string
  declare error: string
  declare hint: string
  declare required: boolean
  declare maxlength: number
  declare autocomplete: string
  declare min: string
  declare max: string
  declare disabled: boolean
  declare inputmode: string
  declare autocapitalize: string
  private uid = nextId()
  constructor() {
    super()
    this.type = 'text'
    this.value = ''
    this.error = ''
    this.hint = ''
    this.required = false
    this.disabled = false
  }
  render() {
    const desc = `${this.uid}-d`
    const input =
      this.type === 'textarea'
        ? html`<textarea id=${this.uid} name=${this.name} .value=${this.value ?? ''} ?required=${this.required} ?disabled=${this.disabled}
            maxlength=${this.maxlength || nothing} aria-invalid=${this.error ? 'true' : 'false'} aria-describedby=${desc}></textarea>`
        : html`<input id=${this.uid} name=${this.name} type=${this.type} .value=${this.value ?? ''} ?required=${this.required} ?disabled=${this.disabled}
            maxlength=${this.maxlength || nothing} autocomplete=${this.autocomplete || nothing} min=${this.min || nothing} max=${this.max || nothing}
            inputmode=${this.inputmode || nothing} autocapitalize=${this.autocapitalize || nothing} aria-invalid=${this.error ? 'true' : 'false'} aria-describedby=${desc} />`
    return html`<div class="field ${this.error ? 'has-error' : ''}">
      <label for=${this.uid}>${this.label}${this.required ? html`<span aria-hidden="true"> *</span>` : nothing}</label>
      ${input}
      <p id=${desc} class=${this.error ? 'error-text' : 'hint'}>${this.error || this.hint}</p>
    </div>`
  }
}

export interface Option {
  value: string
  label: string
  disabled?: boolean
}

/** fv-auswahl: labelled select. Listen to the native "change" event. */
export class FvSelect extends LightElement {
  static properties = { label: {}, name: {}, value: {}, options: { attribute: false }, error: {}, hint: {}, required: { type: Boolean } }
  declare label: string
  declare name: string
  declare value: string
  declare options: Option[]
  declare error: string
  declare hint: string
  declare required: boolean
  private uid = nextId()
  constructor() {
    super()
    this.value = ''
    this.options = []
    this.error = ''
    this.hint = ''
    this.required = false
  }
  render() {
    const desc = `${this.uid}-d`
    return html`<div class="field ${this.error ? 'has-error' : ''}">
      <label for=${this.uid}>${this.label}${this.required ? html`<span aria-hidden="true"> *</span>` : nothing}</label>
      <select id=${this.uid} name=${this.name} ?required=${this.required} aria-invalid=${this.error ? 'true' : 'false'} aria-describedby=${desc}>
        ${this.options.map((o) => html`<option value=${o.value} ?selected=${o.value === this.value} ?disabled=${!!o.disabled}>${o.label}</option>`)}
      </select>
      <p id=${desc} class=${this.error ? 'error-text' : 'hint'}>${this.error || this.hint}</p>
    </div>`
  }
}

/** fv-schritte: shows the steps of a form and marks the current one. */
export class FvSteps extends LightElement {
  static properties = { steps: { attribute: false }, current: { type: Number } }
  declare steps: string[]
  declare current: number
  constructor() {
    super()
    this.steps = []
    this.current = 0
  }
  render() {
    return html`<ol class="steps">
      ${this.steps.map(
        (s, i) => html`<li class=${i < this.current ? 'done' : i === this.current ? 'active' : ''} aria-current=${i === this.current ? 'step' : 'false'}>${s}</li>`,
      )}
    </ol>`
  }
}

/** fv-meldung: notice box. art = info, erfolg, fehler. Content are the children. */
export class FvNotice extends HTMLElement {
  connectedCallback() {
    this.setAttribute('role', this.getAttribute('kind') === 'fehler' ? 'alert' : 'status')
  }
}

export interface Column<T> {
  key: string
  label: string
  value?: (row: T) => string | number
  /** sortValue orders the column when the shown value does not sort right (dates as dd.mm.yyyy). */
  sortValue?: (row: T) => string | number
  render?: (row: T) => TemplateResult | string
  sort?: boolean
  /** priority 3 is left out on small screens (cards below 640px, narrow tables below 900px). */
  priority?: 1 | 2 | 3
  /** numeric aligns numbers and dates to the right. */
  numeric?: boolean
}

/** fv-tabelle: table with click-to-sort headers, an optional text filter, row links and row selection.
 * rowKey keys the rows, so content that belongs to a row (an error box) moves with it when sorting.
 * rowHref makes the whole row a link: the first cell holds a real link that CSS stretches over the row.
 * selectable adds a first column with check boxes; the table changes "selected" in place and fires "selection". */
export class FvTable<T extends object = Record<string, unknown>> extends LightElement {
  static properties = {
    columns: { attribute: false }, rows: { attribute: false }, filter: { type: Boolean }, empty: {}, label: {}, query: {}, sort: {},
    rowKey: { attribute: false }, rowHref: { attribute: false }, selectable: { type: Boolean }, selected: { attribute: false },
    canSelect: { attribute: false }, rowLabel: { attribute: false }, text: { state: true },
  }
  declare columns: Column<T>[]
  declare rows: T[]
  declare filter: boolean
  declare empty: string | TemplateResult
  declare label: string
  /** query filters the rows like the built-in filter, but comes from a search field of the page. */
  declare query: string
  /** sort is the column key, "-key" for descending. */
  declare sort: string
  declare rowKey: ((row: T) => string) | undefined
  declare rowHref: ((row: T) => string) | undefined
  declare selectable: boolean
  declare selected: Set<string>
  declare canSelect: (row: T) => boolean
  declare rowLabel: (row: T) => string
  declare text: string
  constructor() {
    super()
    this.columns = []
    this.rows = []
    this.filter = false
    this.empty = 'Keine Einträge.'
    this.label = ''
    this.query = ''
    this.sort = ''
    this.selectable = false
    this.selected = new Set()
    this.canSelect = () => true
    this.rowLabel = () => 'Zeile auswählen'
    this.text = ''
  }
  private val(row: T, c: Column<T>): string | number {
    if (c.value) return c.value(row)
    const v = (row as Record<string, unknown>)[c.key]
    return typeof v === 'number' ? v : String(v ?? '')
  }
  private key(row: T): string {
    return this.rowKey ? this.rowKey(row) : String((row as Record<string, unknown>)['id'] ?? '')
  }
  /** shown are the rows after filter and sort, as on the screen. */
  shown(): T[] {
    let rows = this.rows
    for (const q of [this.text, this.query].map((x) => (x ?? '').trim().toLowerCase()).filter(Boolean))
      rows = rows.filter((r) => this.columns.some((c) => String(this.val(r, c)).toLowerCase().includes(q)))
    const desc = this.sort.startsWith('-')
    const col = this.columns.find((c) => c.key === this.sort.replace(/^-/, ''))
    if (col) {
      rows = [...rows].sort((a, b) => {
        const x = col.sortValue ? col.sortValue(a) : this.val(a, col)
        const y = col.sortValue ? col.sortValue(b) : this.val(b, col)
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de')
        return desc ? -r : r
      })
    }
    return rows
  }
  private toggle(keys: string[], on: boolean) {
    for (const k of keys) on ? this.selected.add(k) : this.selected.delete(k)
    this.requestUpdate()
    this.dispatchEvent(new CustomEvent('selection', { detail: this.selected }))
  }
  render() {
    const rows = this.shown()
    const desc = this.sort.startsWith('-')
    const sortKey = this.sort.replace(/^-/, '')
    const sel = this.selectable
    const pickable = sel ? rows.filter((r) => this.canSelect(r)).map((r) => this.key(r)) : []
    const picked = pickable.filter((k) => this.selected.has(k)).length
    const cls = (c: Column<T>) => [c.priority === 3 ? 'prio-3' : '', c.numeric ? 'num' : ''].join(' ').trim() || nothing
    const width = this.columns.length + (sel ? 1 : 0)
    return html`${this.filter
        ? html`<div class="field table-filter no-print"><label>Filter <input type="search" .value=${this.text} @input=${(e: Event) => (this.text = (e.target as HTMLInputElement).value)} /></label></div>`
        : nothing}
      <div class="table-frame list-frame">
        <table class="list">
          ${this.label ? html`<caption class="visually-hidden">${this.label}</caption>` : nothing}
          <thead>
            <tr>
              ${sel
                ? html`<th scope="col" class="select no-print"><label class="select-all"><input type="checkbox" .checked=${pickable.length > 0 && picked === pickable.length}
                    .indeterminate=${picked > 0 && picked < pickable.length} ?disabled=${pickable.length === 0}
                    @change=${(e: Event) => this.toggle(pickable, (e.target as HTMLInputElement).checked)} /><span class="select-all-text">Alle auswählen</span></label></th>`
                : nothing}
              ${this.columns.map((c) =>
                c.sort === false
                  ? html`<th scope="col" class=${cls(c)}>${c.label}</th>`
                  : html`<th scope="col" class=${cls(c)} aria-sort=${sortKey === c.key ? (desc ? 'descending' : 'ascending') : 'none'}>
                      <button type="button" class="sort" @click=${() => this.sortBy(c.key)}>${c.label}${sortKey === c.key ? (desc ? ' ▼' : ' ▲') : ''}</button>
                    </th>`,
              )}
            </tr>
          </thead>
          <tbody>
            ${rows.length === 0
              ? html`<tr class="empty"><td colspan=${width}>${this.empty}</td></tr>`
              : repeat(rows, (r, i) => this.key(r) || i, (r) => {
                  const href = this.rowHref?.(r)
                  const k = this.key(r)
                  return html`<tr class=${href ? 'linked' : nothing} aria-selected=${sel ? (this.selected.has(k) ? 'true' : 'false') : nothing}>
                    ${sel
                      ? html`<td class="select no-print">${this.canSelect(r)
                          ? html`<input type="checkbox" aria-label=${this.rowLabel(r)} .checked=${this.selected.has(k)} @change=${(e: Event) => this.toggle([k], (e.target as HTMLInputElement).checked)} />`
                          : nothing}</td>`
                      : nothing}
                    ${this.columns.map((c, i) => {
                      const content = c.render ? c.render(r) : this.val(r, c)
                      return html`<td class=${cls(c)} data-label=${c.label || nothing}>${i === 0 && href ? html`<a class="row-link" href=${href}>${content}</a>` : content}</td>`
                    })}
                  </tr>`
                })}
          </tbody>
        </table>
      </div>`
  }
  private sortBy(key: string) {
    this.sort = this.sort === key ? '-' + key : key
    // Pages with an export or an address pass the order on, so the file matches the screen.
    this.dispatchEvent(new CustomEvent('sort', { detail: this.sort }))
  }
}

/** fv-dialog: modal dialog around the native <dialog>. Call show() and close(). */
export class FvDialog extends LitElement {
  static properties = { heading: {} }
  declare heading: string
  static styles = css`
    dialog { border: 1px solid #888; border-radius: 0.5rem; max-width: min(36rem, 95vw); padding: 1rem 1.25rem; }
    dialog::backdrop { background: rgb(0 0 0 / 0.4); }
    h2 { margin-top: 0; font-size: 1.2rem; }
  `
  constructor() {
    super()
    this.heading = ''
  }
  show() {
    this.renderRoot.querySelector('dialog')?.showModal()
  }
  close() {
    this.renderRoot.querySelector('dialog')?.close()
  }
  render() {
    // The native close event does not leave the shadow root; hosts listen to "close" on fv-dialog.
    return html`<dialog aria-labelledby="title" @close=${() => this.dispatchEvent(new Event('close'))}><h2 id="title">${this.heading}</h2><slot></slot></dialog>`
  }
}

export function define() {
  const els: [string, CustomElementConstructor][] = [
    ['fv-seite', FvLayout], ['fv-feld', FvField], ['fv-auswahl', FvSelect], ['fv-schritte', FvSteps],
    ['fv-meldung', FvNotice], ['fv-tabelle', FvTable], ['fv-dialog', FvDialog],
  ]
  for (const [n, c] of els) if (!customElements.get(n)) customElements.define(n, c)
}
define()

/** fieldText turns an error code of the API into a short German sentence. path is the field key, e.g. "kontakte.0.email". */
export function fieldText(code: string | undefined, path = ''): string {
  return fieldMessage(path, code)
}
