// Page base and app shells. A page loads its data when it connects and renders loading and error states.

import { html, render, nothing, type TemplateResult } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { ApiError, loadMe, currentMe, hasRole, signOut } from './api'
import { LightElement, fieldText } from './elements'
import { resolve, onRoute, type Route } from './router'

export function asError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError(0, 'stoerung', 'Unerwarteter Fehler.')
}

/** stepOf finds the form step that holds the first field with an error. An empty prefix matches everything. */
export function stepOf(fields: Record<string, string>, order: [string, number][]): number | null {
  for (const k of Object.keys(fields)) for (const [prefix, step] of order) if (k.startsWith(prefix)) return step
  return null
}

export abstract class Page extends LightElement {
  loading = true
  error: ApiError | null = null
  notice = ''
  actionError: ApiError | null = null
  busy = false

  connectedCallback() {
    super.connectedCallback()
    void this.reload()
  }

  abstract load(): Promise<void>

  async reload() {
    this.loading = true
    this.error = null
    this.requestUpdate()
    try {
      await this.load()
    } catch (e) {
      this.error = asError(e)
    } finally {
      this.loading = false
      this.requestUpdate()
    }
  }

  /** act runs a change, shows its result and reloads the page data on success. */
  async act(fn: () => Promise<unknown>, success = '', reload = true): Promise<boolean> {
    this.busy = true
    this.actionError = null
    this.notice = ''
    this.requestUpdate()
    try {
      await fn()
      this.notice = success
      if (reload) await this.reload()
      return true
    } catch (e) {
      this.actionError = asError(e)
      return false
    } finally {
      this.busy = false
      this.requestUpdate()
    }
  }

  /** field returns the error text of one field from the last failed action. */
  fe(name: string): string {
    return fieldText(this.actionError?.fields[name])
  }

  messages(): TemplateResult {
    return html`${this.notice ? html`<fv-meldung art="erfolg">${this.notice}</fv-meldung>` : nothing}
    ${this.actionError ? html`<fv-meldung art="fehler">${this.actionError.message}${fieldList(this.actionError)}</fv-meldung>` : nothing}`
  }

  render() {
    if (this.loading && !this.hasData()) return html`<p class="laden">Wird geladen …</p>`
    if (this.error) return html`<fv-meldung art="fehler">${this.error.message}</fv-meldung>`
    return html`${this.messages()}${this.view()}`
  }

  /** hasData keeps the old view visible while reloading. */
  hasData(): boolean {
    return false
  }

  abstract view(): TemplateResult<1>
}

function fieldList(e: ApiError) {
  const entries = Object.entries(e.fields)
  if (entries.length === 0) return nothing
  return html`<ul>${entries.map(([k, v]) => html`<li>${k}: ${fieldText(v)}</li>`)}</ul>`
}

/** stamp is the creation line every list and print view shows. */
export function stamp(created?: string): TemplateResult {
  const t = created ? new Date(created) : new Date()
  const s = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(t)
  return html`<p class="stand">Stand: ${s}</p>`
}

export interface NavItem {
  href: string
  label: string
  roles?: string[]
}

/** startPublic renders the public bundle. */
export function startPublic(dienst: string, routes: Route[]) {
  const draw = () =>
    render(
      html`<fv-seite dienst=${dienst}>
        <a slot="konto" class="kopflink" href="/intern/">Interner Bereich</a>
        ${keyed(location.pathname, resolve(routes) ?? html`<h1>Seite nicht gefunden</h1><p><a href="/">Zur Startseite</a></p>`)}
        <span slot="fuss"><a href="/datenschutz">Datenschutz</a></span>
      </fv-seite>`,
      document.body,
    )
  onRoute(draw)
  draw()
}

/** startIntern loads the person, then renders navigation and the internal routes. */
export async function startIntern(dienst: string, nav: NavItem[], routes: Route[], roles: string[]) {
  const body = document.body
  let me
  try {
    me = await loadMe()
  } catch (e) {
    render(html`<fv-seite dienst=${dienst}><fv-meldung art="fehler">${asError(e).message}</fv-meldung></fv-seite>`, body)
    return
  }
  if (!me) {
    location.href = '/anmelden?ziel=' + encodeURIComponent(location.pathname + location.search)
    return
  }
  if (!hasRole(...roles)) {
    render(
      html`<fv-seite dienst=${dienst}>
        <h1>Kein Zugriff</h1>
        <p>Ihr Konto (${me.name}) gehört zu keiner Gruppe dieses Dienstes. Bitte wenden Sie sich an den Vorstand.</p>
        <button slot="konto" type="button" class="kopflink" @click=${signOut}>Abmelden</button>
      </fv-seite>`,
      body,
    )
    return
  }
  const draw = () => {
    const p = location.pathname
    render(
      html`<fv-seite dienst=${dienst}>
        <ul slot="nav" class="hauptnav">
          ${nav
            .filter((n) => !n.roles || hasRole(...n.roles))
            .map((n) => {
              const active = n.href === '/intern/' ? p === '/intern/' || p === '/intern' : p.startsWith(n.href)
              return html`<li><a href=${n.href} aria-current=${active ? 'page' : 'false'}>${n.label}</a></li>`
            })}
        </ul>
        <span slot="konto" class="konto">${currentMe()?.name}
          <button type="button" class="kopflink" @click=${signOut}>Abmelden</button></span>
        ${keyed(p + location.search, resolve(routes) ?? html`<h1>Seite nicht gefunden</h1>`)}
      </fv-seite>`,
      body,
    )
  }
  onRoute(draw)
  draw()
}
