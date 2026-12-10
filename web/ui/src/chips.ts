// fv-chips: a group of choices as pills. Native radio or checkbox inputs, so arrow keys and space work without own code.

import { html, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import { LightElement } from './elements'

export interface ChipOption {
  value: string
  label: string
  hint?: string
  disabled?: boolean
  /** name is the accessible name when the visible label is short, e.g. "Mo, 02.08.2027, 3 Plätze frei". */
  name?: string
}

let seq = 0

/** fv-chips: single choice (radio) or, with multiple, several (checkbox). value is a string or a list.
 * Listen to the native "change" event; value is already updated when it reaches the element. */
export class FvChips extends LightElement {
  static properties = {
    label: {}, name: {}, options: { attribute: false }, value: { attribute: false }, multiple: { type: Boolean },
    required: { type: Boolean }, error: {}, hint: {},
  }
  declare label: string
  declare name: string
  declare options: ChipOption[]
  declare value: string | string[]
  declare multiple: boolean
  declare required: boolean
  declare error: string
  declare hint: string
  private uid = `fv-chips-${++seq}`
  constructor() {
    super()
    this.label = ''
    this.options = []
    this.value = ''
    this.multiple = false
    this.required = false
    this.error = ''
    this.hint = ''
  }
  private on(v: string): boolean {
    return Array.isArray(this.value) ? this.value.includes(v) : this.value === v
  }
  private pick(o: ChipOption, checked: boolean) {
    if (this.multiple) {
      const list = Array.isArray(this.value) ? this.value : []
      this.value = checked ? [...list.filter((x) => x !== o.value), o.value] : list.filter((x) => x !== o.value)
    } else if (checked) this.value = o.value
  }
  render() {
    const desc = `${this.uid}-d`
    const name = this.name || this.uid
    return html`<fieldset class="chips ${this.error ? 'has-error' : ''}" aria-describedby=${desc}>
      <legend>${this.label}${this.required ? html`<span aria-hidden="true"> *</span>` : nothing}</legend>
      <div class="chip-list">
        ${this.options.map(
          (o) => html`<label class="chip">
            <input type=${this.multiple ? 'checkbox' : 'radio'} name=${name} .value=${o.value} .checked=${live(this.on(o.value))}
              ?disabled=${!!o.disabled} aria-label=${o.name || nothing} aria-invalid=${this.error ? 'true' : 'false'}
              @change=${(e: Event) => this.pick(o, (e.target as HTMLInputElement).checked)} />
            <span class="chip-mark" aria-hidden="true"></span><span class="chip-text">${o.label}${o.hint ? html`<small>${o.hint}</small>` : nothing}</span>
          </label>`,
        )}
      </div>
      <p id=${desc} class=${this.error ? 'error-text' : 'hint'}>${this.error || this.hint}</p>
    </fieldset>`
  }
}

if (!customElements.get('fv-chips')) customElements.define('fv-chips', FvChips)
