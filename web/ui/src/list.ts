// Small render helpers for lists and details: toolbar, filter chips, status badges, tabs, breadcrumbs
// and the filter state in the address. No own elements.

import { html, nothing, type TemplateResult } from 'lit'
import { searchParam, setQuery } from './router'

export interface Crumb {
  label: string
  href?: string
}

/** crumbs is the path above the h1 from the second level on. The last entry is the current page. */
export function crumbs(items: Crumb[]): TemplateResult {
  return html`<nav class="crumbs no-print" aria-label="Brotkrumen"><ol>
    ${items.map((c, i) => html`<li>${c.href && i < items.length - 1 ? html`<a href=${c.href}>${c.label}</a>` : html`<span aria-current=${i === items.length - 1 ? 'page' : nothing}>${c.label}</span>`}</li>`)}
  </ol></nav>`
}

export interface Tab {
  href: string
  label: string
  count?: number
  /** prefix marks the tab active on every path below it, e.g. day lists of other dates. */
  prefix?: string
}

/** tabs are links to the sub-pages of one object, directly under the h1. */
export function tabs(label: string, items: Tab[]): TemplateResult {
  const here = location.pathname.replace(/\/$/, '')
  const active = (t: Tab) => (t.prefix ? here.startsWith(t.prefix) : here === t.href.split('?')[0])
  return html`<nav class="tabs no-print" aria-label=${label}>
    ${items.map((t) => html`<a href=${t.href} aria-current=${active(t) ? 'page' : nothing}>${t.label}${t.count ? html` <span class="count">${t.count}<span class="visually-hidden"> neu</span></span>` : nothing}</a>`)}
  </nav>`
}

export type Tone = 'grey' | 'blue' | 'green' | 'red' | 'yellow'

/** tones give each status word its colour (2.5). Unknown words stay grey. */
const tones: Record<string, Tone> = {
  entwurf: 'grey', beendet: 'grey', archiviert: 'grey', geschlossen: 'grey', storniert: 'grey', zurueckgezogen: 'grey', ehemalig: 'grey',
  eingegangen: 'blue', offen: 'blue', zugeordnet: 'blue',
  uebernommen: 'green', aktiv: 'green', bestaetigt: 'green', aufgenommen: 'green', belegt: 'green', versendet: 'green', done: 'green',
  abgelehnt: 'red', zurueckgewiesen: 'red', failed: 'red', abandoned: 'red', fehler: 'red',
  in_pruefung: 'yellow', warteliste: 'yellow', unbestaetigt: 'yellow', gekuendigt: 'yellow', doppelt: 'yellow', draft: 'grey',
}

/** badge shows a status as word and colour. */
export function badge(status: string, text: string): TemplateResult {
  return html`<span class="badge ${tones[status] ?? 'grey'}">${text}</span>`
}

export interface ChipOption {
  value: string
  label: string
  count?: number
}

/** filterChips is one choice of a list filter as a row of radio buttons. */
export function filterChips(legend: string, name: string, options: ChipOption[], value: string, pick: (v: string) => void): TemplateResult {
  return html`<fieldset class="filter-chips no-print"><legend class="visually-hidden">${legend}</legend>
    ${options.map((o) => html`<label class="filter-chip"><input type="radio" name=${name} .checked=${o.value === value} @change=${() => pick(o.value)} />
      <span>${o.label}${o.count != null ? html` <span class="chip-count">${o.count}</span>` : nothing}</span></label>`)}
  </fieldset>`
}

/** searchField filters while typing. The page passes a debounced handler. */
export function searchField(label: string, value: string, input: (v: string) => void, hint = ''): TemplateResult {
  return html`<label class="list-search no-print"><span>${label}</span>
    <input type="search" .value=${value} @input=${(e: Event) => input((e.target as HTMLInputElement).value)} />
    ${hint ? html`<small class="hint">${hint}</small>` : nothing}</label>`
}

/** toolbar: search and filters left, count and actions right. */
export function toolbar(left: TemplateResult | typeof nothing, count: string, right: TemplateResult | typeof nothing = nothing): TemplateResult {
  return html`<div class="toolbar">
    <div class="toolbar-left">${left}</div>
    <div class="toolbar-right"><span class="toolbar-count" role="status">${count}</span>${right}</div>
  </div>`
}

/** queryState reads list filters from the address; values missing there keep their default. */
export function queryState<T extends Record<string, string>>(defaults: T): T {
  const out: Record<string, string> = { ...defaults }
  for (const k of Object.keys(defaults)) if (searchParam(k)) out[k] = searchParam(k)
  return out as T
}

/** writeQuery puts the filters into the address. Values equal to the default are left out, so filter
 * choices use a word like "alle" instead of an empty value. */
export function writeQuery<T extends Record<string, string>>(state: T, defaults: T): void {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(state)) if (v !== defaults[k]) out[k] = v
  setQuery(out)
}

/** debounce calls fn once the calls stop for ms. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms = 250): (...a: A) => void {
  let t: ReturnType<typeof setTimeout> | undefined
  return (...a: A) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}
