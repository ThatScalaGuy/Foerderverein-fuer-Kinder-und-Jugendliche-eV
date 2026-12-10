// Parent forms as one page with numbered sections (UX concept 4.1). Only the open section has fields in the DOM.

import { html, nothing, type TemplateResult } from 'lit'
import { requestKey } from './api'
import { Page, asError, trapField, onlyFieldErrors } from './page'
import { fieldLabel, fieldMessage, isTechnical, pageMessage } from './errors'
import type { ApiError } from './api'

export interface SectionDef {
  id: string
  title: string
  /** prefixes of the server field keys that belong here. "" takes every key no other section claims. */
  prefixes: (string | RegExp)[]
  /** validate returns field errors (key to code) of this section. */
  validate(): Record<string, string>
  summary(): TemplateResult | string
  body(): TemplateResult
  nextLabel?(): string
  /** status is a short line next to "Weiter". With it the button row stays at the bottom of the screen. */
  status?(): string
  /** auto: the section has nothing to choose and is done as soon as it is reached. */
  auto?(): boolean
}

export type SectionState = 'wartet' | 'offen' | 'fertig' | 'pruefen'

export interface Text {
  fassung: number
  inhalt: string
}

const FINAL = 'absenden'
const stateWord: Record<SectionState, string> = { wartet: 'wartet', offen: 'offen', fertig: 'fertig', pruefen: 'bitte prüfen' }

/** SectionForm holds sections, the open one, the state of each, field errors, request key, trap field and consent. */
export abstract class SectionForm extends Page {
  key = requestKey()
  trap = ''
  consent = false
  sending = false
  /** errors are field errors from the client check or the server, by field key. */
  errors: Record<string, string> = {}
  open = ''
  states: Record<string, SectionState> = {}
  /** reasons say in one sentence why a section needs a check. Shown in its summary and when it opens. */
  reasons: Record<string, string> = {}
  started = new Set<string>()
  /** word names what the request key protects, e.g. "Die Anmeldung". */
  abstract word: string
  abstract submitLabel: string
  abstract sections(): SectionDef[]
  /** send posts the form. It throws the API error. */
  abstract send(): Promise<void>

  /** note stands above the send button. */
  finalNote(): TemplateResult | typeof nothing {
    return nothing
  }
  /** beforeFinal runs once before the last section opens, e.g. to load fresh numbers. */
  async beforeFinal(): Promise<void> {}

  private defs(): SectionDef[] {
    return this.sections()
  }
  stateOf(id: string): SectionState {
    if (!this.states[id]) this.states[id] = this.defs()[0]?.id === id ? 'offen' : 'wartet'
    if (!this.open) this.open = this.defs()[0]?.id ?? FINAL
    return this.states[id]
  }
  private ownerOf(key: string): string | null {
    const defs = this.defs()
    for (const d of defs) for (const p of d.prefixes) if (p !== '' && (typeof p === 'string' ? key === p || key.startsWith(p + '.') : p.test(key))) return d.id
    return defs.find((d) => d.prefixes.includes(''))?.id ?? null
  }
  /** dropErrors removes the errors of one section. A new object, so child elements see the change. */
  private dropErrors(id: string) {
    this.errors = Object.fromEntries(Object.entries(this.errors).filter(([k]) => this.ownerOf(k) !== id))
  }

  /** confirm checks the open section. Valid: it is done and the next section that needs work opens. */
  async confirm(id: string) {
    const def = this.defs().find((d) => d.id === id)
    if (!def) return
    const errs = def.validate()
    this.dropErrors(id)
    if (Object.keys(errs).length) {
      this.errors = { ...this.errors, ...errs }
      this.requestUpdate()
      await this.focusError()
      return
    }
    this.states[id] = 'fertig'
    this.started.delete(id)
    delete this.reasons[id]
    let next = this.nextOpen()
    if (next === FINAL) {
      await this.beforeFinal()
      next = this.nextOpen()
    }
    this.openSection(next)
  }

  /** nextOpen marks done sections that are no longer valid and returns the first one that needs work. */
  private nextOpen(): string {
    for (const d of this.defs()) {
      const s = this.stateOf(d.id)
      if (s === 'fertig') {
        const errs = d.validate()
        const first = Object.entries(errs)[0]
        if (first) {
          this.states[d.id] = 'pruefen'
          this.reasons[d.id] ??= fieldMessage(first[0], first[1])
          return d.id
        }
        continue
      }
      if (s === 'wartet' && d.auto?.() && Object.keys(d.validate()).length === 0) {
        this.states[d.id] = 'fertig'
        continue
      }
      return d.id
    }
    return FINAL
  }

  private openSection(id: string) {
    this.open = id
    if (id !== FINAL) this.states[id] = 'offen'
    this.requestUpdate()
    void this.updateComplete.then(() => this.focusHeading(id))
  }

  /** edit opens a done section. The open one closes and keeps its input. */
  edit(id: string) {
    this.leaveOpen()
    this.dropErrors(id)
    const def = this.defs().find((d) => d.id === id)
    if (def && this.reasons[id]) this.errors = { ...this.errors, ...this.serverErrorsOf(id) }
    this.openSection(id)
  }

  private leaveOpen() {
    const cur = this.defs().find((d) => d.id === this.open)
    if (!cur) return
    if (Object.keys(cur.validate()).length === 0) this.states[cur.id] = this.reasons[cur.id] ? 'pruefen' : 'fertig'
    else {
      this.states[cur.id] = 'wartet'
      this.started.add(cur.id)
    }
  }

  private serverErrorsOf(id: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(this.actionError?.fields ?? {})) if (!isTechnical(k, v) && this.ownerOf(k) === id) out[k] = v
    return out
  }

  /** mark sets a section to "Bitte prüfen" with a reason, e.g. after fresh numbers. */
  mark(id: string, reason: string) {
    const s = this.stateOf(id)
    this.reasons[id] = reason
    if (s === 'fertig') this.states[id] = 'pruefen'
    this.requestUpdate()
  }

  /** submit sends the form after the consent check. The request key stays the same until a result. */
  async submit() {
    if (!this.consent) {
      this.errors = { ...this.errors, datenschutz: 'pflicht' }
      this.requestUpdate()
      await this.updateComplete
      this.querySelector<HTMLElement>('.section[data-open] input[name="datenschutz"]')?.focus()
      return
    }
    this.sending = true
    this.actionError = null
    this.requestUpdate()
    try {
      await this.send()
      this.actionError = null
      window.scrollTo(0, 0)
    } catch (e) {
      this.applyServerError(asError(e))
    } finally {
      this.sending = false
      this.requestUpdate()
    }
  }

  /** applyServerError: field errors mark their sections and open the first. Other errors stand above the send button. */
  applyServerError(err: ApiError) {
    this.actionError = err
    if (!onlyFieldErrors(err) && !Object.entries(err.fields).some(([k, v]) => !isTechnical(k, v))) {
      void this.updateComplete.then(() => this.querySelector<HTMLElement>('.section[data-open] .send-error')?.focus())
      return
    }
    this.errors = {}
    let first: string | null = null
    for (const d of this.defs()) {
      const own = this.serverErrorsOf(d.id)
      if (Object.keys(own).length === 0) continue
      Object.assign(this.errors, own)
      this.states[d.id] = 'pruefen'
      this.reasons[d.id] = 'Bitte prüfen Sie die markierten Felder.'
      first ??= d.id
    }
    if (!first) return
    this.open = first
    this.states[first] = 'offen'
    this.requestUpdate()
    void this.focusError()
  }

  /** restart begins the next child: sections in keep stay done, the others are empty and wait. */
  restart(keep: string[]) {
    this.key = requestKey()
    this.consent = false
    this.actionError = null
    this.errors = {}
    this.reasons = {}
    this.started.clear()
    for (const d of this.defs()) this.states[d.id] = keep.includes(d.id) ? 'fertig' : 'wartet'
    this.openSection(this.nextOpen())
  }

  private async focusError() {
    await this.updateComplete
    // Child elements render after the form; wait one frame so their fields exist.
    await new Promise((r) => requestAnimationFrame(r))
    const el = this.querySelector<HTMLElement>('.section[data-open] [aria-invalid="true"]')
    el?.focus()
    el?.scrollIntoView({ block: 'center', behavior: smooth() })
  }

  private focusHeading(id: string) {
    const h = this.querySelector<HTMLElement>(`#${this.hid(id)}`)
    if (!h) return
    h.focus({ preventScroll: true })
    h.closest('section')?.scrollIntoView({ block: 'start', behavior: smooth() })
  }

  private hid(id: string) {
    return `sec-${id}`
  }

  /** privacy is the text and the consent box of the last section. */
  privacy(text?: Text) {
    return html`${text?.inhalt ? html`<details><summary>Datenschutzhinweise lesen</summary><pre class="text">${text.inhalt}</pre></details>` : nothing}
      <label class="check"><input type="checkbox" name="datenschutz" .checked=${this.consent} aria-invalid=${this.errors['datenschutz'] ? 'true' : 'false'}
        @change=${(e: Event) => {
          this.consent = (e.target as HTMLInputElement).checked
          if (this.consent && this.errors['datenschutz']) {
            delete this.errors['datenschutz']
            this.requestUpdate()
          }
        }} />
        <span>Ich habe die Datenschutzhinweise gelesen.<span aria-hidden="true"> *</span></span></label>
      ${this.errors['datenschutz'] ? html`<p class="error-text">Bitte bestätigen Sie die Datenschutzhinweise.</p>` : nothing}`
  }
  abstract privacyText(): Text | undefined

  /** fieldError is the text for one field key of the open section. */
  fieldError(key: string): string {
    return fieldMessage(key, this.errors[key], this.fieldOverrides)
  }

  private head(d: { id: string; title: string }, n: number, total: number, state: SectionState) {
    const done = state === 'fertig' || state === 'pruefen'
    return html`<div class="section-head">
      <h2 id=${this.hid(d.id)} tabindex="-1">
        <span class="section-num" aria-hidden="true">${done ? '' : n}</span>
        ${d.title}<span class="visually-hidden"> (Abschnitt ${n} von ${total}, ${stateWord[state]}${this.started.has(d.id) && state === 'wartet' ? ', angefangen' : ''})</span>
      </h2>
      ${done ? html`<button type="button" class="link" aria-label=${`${d.title} ändern`} @click=${() => this.edit(d.id)}>Ändern</button>` : nothing}
    </div>`
  }

  /** renderSections draws all sections and the last one, "Prüfen und absenden". */
  renderSections(): TemplateResult {
    const defs = this.defs()
    const total = defs.length + 1
    const finalOpen = defs.every((d) => this.stateOf(d.id) === 'fertig') && this.open === FINAL
    return html`<div class="sections">
      ${defs.map((d, i) => {
        const s = this.stateOf(d.id)
        const isOpen = s === 'offen'
        return html`<section class="section" data-state=${s} ?data-open=${isOpen} aria-labelledby=${this.hid(d.id)} aria-disabled=${s === 'wartet' ? 'true' : 'false'}>
          ${this.head(d, i + 1, total, s)}
          ${s === 'fertig' || s === 'pruefen'
            ? html`<div class="section-summary">${s === 'pruefen' ? html`<p class="check-mark"><strong>Bitte prüfen</strong> ${this.reasons[d.id] ?? ''}</p>` : nothing}${d.summary()}</div>`
            : nothing}
          ${isOpen ? this.openBody(d) : nothing}
        </section>`
      })}
      <section class="section" data-state=${finalOpen ? 'offen' : 'wartet'} ?data-open=${finalOpen} aria-labelledby=${this.hid(FINAL)} aria-disabled=${finalOpen ? 'false' : 'true'}>
        ${this.head({ id: FINAL, title: 'Prüfen und absenden' }, total, total, finalOpen ? 'offen' : 'wartet')}
        ${finalOpen ? this.finalBody() : nothing}
      </section>
    </div>`
  }

  private openBody(d: SectionDef) {
    const reason = this.reasons[d.id]
    const status = d.status?.()
    const list = Object.entries(this.errors).filter(([k]) => k !== 'datenschutz' && this.ownerOf(k) === d.id)
    return html`<form class="section-body" novalidate @submit=${(e: Event) => { e.preventDefault(); void this.confirm(d.id) }}>
      ${reason ? html`<fv-meldung kind="fehler">${reason}</fv-meldung>` : nothing}
      ${d.body()}
      ${list.length && this.actionError ? html`<fv-meldung kind="fehler"><p>Bitte prüfen Sie die markierten Felder.</p><ul>${list.map(([k, v]) => html`<li>${fieldLabel(k)}: ${fieldMessage(k, v, this.fieldOverrides)}</li>`)}</ul></fv-meldung>` : nothing}
      ${trapField(this)}
      <div class="buttons section-buttons ${status !== undefined ? 'sticky-bar' : ''}">
        ${status !== undefined ? html`<span class="bar-status" role="status">${status}</span>` : nothing}
        <button type="submit" class="primary">${d.nextLabel?.() ?? 'Weiter'}</button>
      </div>
    </form>`
  }

  private finalBody() {
    const err = this.actionError
    const box = err && !onlyFieldErrors(err) ? html`<fv-meldung kind="fehler" class="send-error" tabindex="-1">${pageMessage(err, { word: this.word })}</fv-meldung>` : nothing
    return html`<form class="section-body" novalidate @submit=${(e: Event) => { e.preventDefault(); void this.submit() }}>
      <p>Bitte prüfen Sie die Angaben oben. Mit „Ändern“ können Sie jeden Abschnitt korrigieren.</p>
      ${this.privacy(this.privacyText())}
      ${this.finalNote()}
      ${trapField(this)}
      ${box}
      <p class="buttons"><button type="submit" class="primary" ?disabled=${this.sending} aria-busy=${this.sending ? 'true' : 'false'}>${this.sending ? 'Wird gesendet …' : this.submitLabel}</button></p>
    </form>`
  }

  render() {
    if (this.loading && !this.hasData()) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return this.loadError()
    return this.view()
  }
}

const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
