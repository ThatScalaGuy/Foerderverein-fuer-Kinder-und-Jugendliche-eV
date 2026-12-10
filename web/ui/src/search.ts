// fv-suchfeld: search field with suggestions (combobox pattern).

import { html, nothing } from 'lit'
import { LightElement } from './elements'

export interface Hit {
  label: string
  /** detail is shown after the label in smaller text. */
  detail?: string
  href?: string
  /** id is the chosen thing when the field picks a value instead of opening a page. */
  id?: string
}

let seq = 0

/** fv-suchfeld loads hits from 2 characters on, 250 ms after the last key. Arrows choose, Enter opens,
 * Enter without a choice fires "query" with the text, Esc closes. "hit" carries the chosen hit. Own names,
 * because the input fires native "select" events that bubble. */
export class FvSearchBox extends LightElement {
  static properties = {
    label: {}, placeholder: {}, value: {}, minLength: { type: Number }, hideLabel: { type: Boolean }, clear: { type: Boolean },
    hits: { state: true }, active: { state: true }, open: { state: true }, failed: { state: true },
  }
  declare label: string
  declare placeholder: string
  declare value: string
  declare minLength: number
  declare hideLabel: boolean
  /** clear empties the field after a choice, as in the header. Otherwise the chosen label stays. */
  declare clear: boolean
  declare hits: Hit[]
  declare active: number
  declare open: boolean
  declare failed: boolean
  load: (q: string) => Promise<Hit[]> = async () => []
  private uid = `such-${++seq}`
  private timer = 0
  private asked = 0

  constructor() {
    super()
    this.label = 'Suche'
    this.placeholder = ''
    this.value = ''
    this.minLength = 2
    this.hideLabel = false
    this.clear = false
    this.hits = []
    this.active = -1
    this.open = false
    this.failed = false
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.timer)
  }

  private input(e: Event) {
    this.value = (e.target as HTMLInputElement).value
    // "edit" tells a page that picked a hit that the text no longer names it.
    this.dispatchEvent(new CustomEvent('edit', { detail: this.value, bubbles: true }))
    clearTimeout(this.timer)
    const q = this.value.trim()
    if (q.length < this.minLength) {
      this.asked++
      this.hits = []
      this.open = false
      return
    }
    this.timer = window.setTimeout(() => void this.fetch(q), 250)
  }

  private async fetch(q: string) {
    const n = ++this.asked
    try {
      const hits = await this.load(q)
      if (n !== this.asked) return
      this.hits = hits
      this.failed = false
    } catch {
      if (n !== this.asked) return
      this.hits = []
      this.failed = true
    }
    this.active = -1
    this.open = true
  }

  private key(e: KeyboardEvent) {
    const n = this.hits.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!this.open || n === 0) return
      e.preventDefault()
      this.active = e.key === 'ArrowDown' ? (this.active + 1) % n : (this.active - 1 + n) % n
    } else if (e.key === 'Escape') {
      if (this.open) {
        e.preventDefault()
        e.stopPropagation()
        this.open = false
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (this.open && this.active >= 0) this.choose(this.hits[this.active])
      else if (this.value.trim()) this.finish('query', this.value.trim())
    }
  }

  private choose(h: Hit) {
    this.finish('hit', h)
  }

  private finish(type: 'hit' | 'query', detail: Hit | string) {
    clearTimeout(this.timer)
    this.asked++
    this.open = false
    this.active = -1
    this.value = this.clear ? '' : typeof detail === 'string' ? detail : detail.label
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }))
  }

  render() {
    const list = `${this.uid}-liste`
    const opt = (i: number) => `${this.uid}-${i}`
    const q = this.value.trim()
    return html`<div class="search-box" @focusout=${(e: FocusEvent) => { if (!this.contains(e.relatedTarget as Node)) this.open = false }}>
      <label for=${this.uid} class=${this.hideLabel ? 'visually-hidden' : ''}>${this.label}</label>
      <input id=${this.uid} type="search" role="combobox" autocomplete="off" aria-autocomplete="list" aria-controls=${list}
        aria-expanded=${this.open ? 'true' : 'false'} aria-activedescendant=${this.open && this.active >= 0 ? opt(this.active) : nothing}
        placeholder=${this.placeholder || nothing} .value=${this.value} @input=${this.input} @keydown=${this.key} />
      <ul id=${list} role="listbox" aria-label=${`Treffer: ${this.label}`} ?hidden=${!this.open}>
        ${this.hits.map((h, i) => html`<li id=${opt(i)} role="option" aria-selected=${i === this.active ? 'true' : 'false'}
            @mousedown=${(e: Event) => e.preventDefault()} @click=${() => this.choose(h)}>
            <span class="hit-label">${h.label}</span>${h.detail ? html` <span class="hit-detail">${h.detail}</span>` : nothing}</li>`)}
        ${this.open && this.hits.length === 0 ? html`<li class="none" role="presentation">${this.failed ? 'Die Suche ist gerade nicht möglich.' : `Kein Treffer für ‚${q}‘.`}</li>` : nothing}
      </ul>
      <span class="visually-hidden" role="status">${this.open ? (this.failed ? 'Die Suche ist gerade nicht möglich.' : `${this.hits.length} Treffer`) : ''}</span>
    </div>`
  }
}

customElements.define('fv-suchfeld', FvSearchBox)
