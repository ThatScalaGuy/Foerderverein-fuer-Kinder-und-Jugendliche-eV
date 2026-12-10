// Page base and app shells. A page loads its data when it connects and renders loading and error states.

import { html, render, nothing, type TemplateResult } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { ApiError, loadMe, currentMe, hasRole, signOut } from './api'
import { LightElement, type FvDialog } from './elements'
import { fieldLabel, fieldMessage, isTechnical, pageMessage, type MessageContext } from './errors'
import { toast } from './feedback'
import { resolve, onRoute, trackHeading, takeScroll, type Route } from './router'

export function asError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError(0, 'stoerung', 'Unerwarteter Fehler.')
}

/** onlyFieldErrors is true when the error is a validation error that the fields show themselves. */
export function onlyFieldErrors(e: ApiError): boolean {
  const f = Object.entries(e.fields)
  return e.code === 'validierung' && f.length > 0 && f.every(([k, v]) => !isTechnical(k, v))
}

/** stepOf finds the form step that holds the first field with an error. An empty prefix matches everything. */
export function stepOf(fields: Record<string, string>, order: [string, number][]): number | null {
  for (const k of Object.keys(fields)) for (const [prefix, step] of order) if (k.startsWith(prefix)) return step
  return null
}

export abstract class Page extends LightElement {
  loading = true
  error: ApiError | null = null
  actionError: ApiError | null = null
  busy = false
  /** fieldOverrides change a field text for this page, e.g. "tage.ungueltig" means something else in settings. */
  fieldOverrides: Record<string, string> = {}
  /** placed holds the error box that act() put above the button that started the action. */
  private placed: HTMLElement | null = null
  private loadedOnce = false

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
      if (!this.loadedOnce) {
        this.loadedOnce = true
        const y = takeScroll()
        if (y) void this.updateComplete.then(() => requestAnimationFrame(() => window.scrollTo(0, y)))
      }
    }
  }

  /** act runs a change. Success shows a note at the bottom of the screen and reloads the page data.
   * An error stands above the button that started the action and gets the focus. */
  async act(fn: () => Promise<unknown>, success = '', reload = true): Promise<boolean> {
    const active = document.activeElement
    const trigger = active instanceof HTMLElement && active !== this && this.contains(active) ? active : null
    this.busy = true
    this.actionError = null
    this.clearPlaced()
    this.requestUpdate()
    try {
      await fn()
      toast(success)
      // The frame reloads its counters.
      document.dispatchEvent(new Event('fv-changed'))
      if (reload) await this.reload()
      return true
    } catch (e) {
      this.actionError = asError(e)
      if (trigger?.isConnected) this.place(trigger)
      else void this.updateComplete.then(() => this.querySelector<HTMLElement>('.top-error')?.focus())
      return false
    } finally {
      this.busy = false
      this.requestUpdate()
    }
  }

  protected clearPlaced() {
    this.placed?.remove()
    this.placed = null
  }

  /** openDialog shows a fv-dialog of this page (by id) without the error of an earlier action. */
  openDialog(id: string) {
    this.actionError = null
    this.clearPlaced()
    this.requestUpdate()
    void this.updateComplete.then(() => this.querySelector<FvDialog>(`#${id}`)?.show())
  }

  closeDialog(id: string) {
    this.querySelector<FvDialog>(`#${id}`)?.close()
  }

  private place(trigger: HTMLElement) {
    const anchor = trigger.closest('.buttons') ?? trigger.closest('form')?.querySelector('.buttons') ?? trigger
    const box = document.createElement('div')
    box.className = 'action-error'
    anchor.before(box)
    render(html`<fv-meldung kind="fehler" tabindex="-1">${errorContent(this.actionError!, this.messageContext(), this.fieldOverrides)}</fv-meldung>`, box)
    this.placed = box
    box.querySelector<HTMLElement>('fv-meldung')?.focus()
  }

  /** messageContext names what a request key protects, for the text after a network error. */
  messageContext(): MessageContext {
    return {}
  }

  /** fe returns the error text of one field from the last failed action. */
  fe(name: string): string {
    return fieldMessage(name, this.actionError?.fields[name], this.fieldOverrides)
  }

  /** messages shows an action error at the top when no button started the action. */
  messages(): TemplateResult {
    return html`${this.actionError && !this.placed ? html`<fv-meldung kind="fehler" class="top-error" tabindex="-1">${errorContent(this.actionError, this.messageContext(), this.fieldOverrides)}</fv-meldung>` : nothing}`
  }

  /** loadError replaces the content when loading failed. The frame stays usable. */
  loadError(): TemplateResult {
    const e = this.error!
    const parts = location.pathname.split('/').filter(Boolean)
    const parent = parts.length >= 2 ? '/' + parts.slice(0, -1).join('/') : ''
    return html`<h1>Seite nicht geladen</h1>
      <fv-meldung kind="fehler"><p>${pageMessage(e)}</p>
        <p class="buttons"><button type="button" class="primary" @click=${() => this.reload()}>Erneut versuchen</button>
          ${parent ? html`<a class="button" href=${parent}>Zurück zur Liste</a>` : nothing}</p>
        <p class="error-code">Fehlercode: ${e.code}</p></fv-meldung>`
  }

  render() {
    if (this.loading && !this.hasData()) return html`<p class="loading">Wird geladen …</p>`
    if (this.error) return this.loadError()
    return html`${this.messages()}${this.view()}`
  }

  /** hasData keeps the old view visible while reloading. */
  hasData(): boolean {
    return false
  }

  abstract view(): TemplateResult<1>
}

/** errorContent is the page message and the list of fields by their labels. */
export function errorContent(e: ApiError, ctx: MessageContext = {}, overrides: Record<string, string> = {}): TemplateResult {
  const entries = Object.entries(e.fields).filter(([k, v]) => !isTechnical(k, v))
  return html`${pageMessage(e, ctx)}${entries.length
    ? html`<ul>${entries.map(([k, v]) => html`<li>${fieldLabel(k)}: ${fieldMessage(k, v, overrides)}</li>`)}</ul>`
    : nothing}`
}

/** stamp is the creation line every list and print view shows. */
export function stamp(created?: string): TemplateResult {
  const t = created ? new Date(created) : new Date()
  const s = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(t)
  return html`<p class="as-of">Stand: ${s}</p>`
}

export interface NavItem {
  href: string
  label: string
  roles?: string[]
  /** exact marks the entry active only on its own path, not on paths below it. */
  exact?: boolean
  /** match replaces the default rule for the active entry, e.g. for links that carry a date. */
  match?: (path: string) => boolean
  /** count is work that waits, shown as a number next to the label. */
  count?: number
}

/** NavGroup is one block of the sidebar. variant "ops" is the dark "Betrieb" block at the end. */
export interface NavGroup {
  label: string
  items: NavItem[]
  roles?: string[]
  variant?: 'ops'
  /** note stands under the title, e.g. the chosen school year with a link to change it. */
  note?: TemplateResult
}

const allowed = (roles?: string[]) => !roles || hasRole(...roles)

function isActive(n: NavItem, p: string): boolean {
  if (n.match) return n.match(p)
  const href = n.href.replace(/\/$/, '')
  if (href === '/internal' || n.exact) return p.replace(/\/$/, '') === href
  return p === href || p.startsWith(href + '/')
}

/** startPublic renders the public bundle. */
export function startPublic(service: string, routes: Route[]) {
  const draw = () => {
    const content = resolve(routes) ?? html`<h1>Seite nicht gefunden</h1><p><a href="/">Zur Startseite</a></p>`
    render(
      html`<fv-seite service=${service} variant="public">
        ${keyed(location.pathname, content)}
        <span slot="footer"><a href="/datenschutz">Datenschutz</a> · <a class="footer-small" href="/internal/">Anmeldung für Mitarbeitende</a></span>
      </fv-seite>`,
      document.body,
    )
  }
  onRoute(draw)
  draw()
  trackHeading(service)
}

export interface InternOptions {
  /** refresh loads counters and other data of the sidebar: at the start and after every change (event "fv-changed"). */
  refresh?: () => Promise<void>
  /** search is the search field in the header. */
  search?: () => TemplateResult
}

/** startIntern loads the person, then renders the sidebar and the internal routes. nav may be a function
 * when entries depend on loaded data. */
export async function startIntern(service: string, nav: NavGroup[] | (() => NavGroup[]), routes: Route[], roles: string[], opts: InternOptions = {}) {
  const body = document.body
  trackHeading(service)
  let me
  try {
    me = await loadMe()
  } catch (e) {
    render(html`<fv-seite service=${service} variant="intern"><fv-meldung kind="fehler">${asError(e).message}</fv-meldung></fv-seite>`, body)
    return
  }
  if (!me) {
    location.href = '/auth/login?ziel=' + encodeURIComponent(location.pathname + location.search)
    return
  }
  if (!hasRole(...roles)) {
    render(
      html`<fv-seite service=${service} variant="intern">
        <h1>Kein Zugriff</h1>
        <p>Ihr Konto (${me.name}) gehört zu keiner Gruppe dieses Dienstes. Bitte wenden Sie sich an den Vorstand.</p>
        <span slot="account" class="account"><button type="button" class="header-link" @click=${signOut}>Abmelden</button></span>
      </fv-seite>`,
      body,
    )
    return
  }
  const groupsNow = () =>
    (typeof nav === 'function' ? nav() : nav)
      .filter((g) => allowed(g.roles))
      .map((g) => ({ ...g, items: g.items.filter((n) => allowed(n.roles)) }))
      .filter((g) => g.items.length > 0)
  const first = groupsNow()[0]?.items[0]?.href
  // The page is keyed by the address at navigation time. Filters written with setQuery and redraws
  // for new counters keep the page and its state.
  let key = ''
  let navs = 0
  let content: TemplateResult | null = null
  const route = () => {
    // People with only the ops group have no start page of their own.
    if ((location.pathname === '/internal' || location.pathname === '/internal/') && first && first !== '/internal/') history.replaceState(null, '', first)
    content = resolve(routes) ?? html`<h1>Seite nicht gefunden</h1>`
    // A new key on every navigation: setQuery changes the address without one, so the address alone
    // can match a page that has since changed its filters.
    key = String(++navs)
    draw()
  }
  const draw = () => {
    const groups = groupsNow()
    const p = location.pathname
    render(
      html`<fv-seite service=${service} variant="intern">
        <nav slot="nav" class="side-nav" aria-label="Hauptmenü">
          ${groups.map(
            (g, i) => html`<div class="nav-group ${g.variant ?? ''}">
              <span class="nav-title" id=${`nav-${i}`}>${g.label}</span>${g.note ? html`<span class="nav-note">${g.note}</span>` : nothing}
              <ul aria-labelledby=${`nav-${i}`}>
                ${g.items.map((n) => html`<li><a href=${n.href} aria-current=${isActive(n, p) ? 'page' : 'false'}>${n.label}${n.count ? html` <span class="nav-count">${n.count}<span class="visually-hidden"> offen</span></span>` : nothing}</a></li>`)}
              </ul>
            </div>`,
          )}
        </nav>
        ${opts.search ? html`<div slot="search" class="header-search">${opts.search()}</div>` : nothing}
        <span slot="account" class="account">${currentMe()?.name}
          <button type="button" class="header-link" @click=${signOut}>Abmelden</button></span>
        ${keyed(key, content)}
      </fv-seite>`,
      body,
    )
  }
  onRoute(route)
  route()
  if (opts.refresh) {
    const refresh = opts.refresh
    const again = () => void refresh().then(draw, draw)
    document.addEventListener('fv-changed', again)
    again()
  }
}

/** shared lets the frame and a page that ask the same thing at the same moment use one request. */
export function shared<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null
  return () => (p ??= fn().finally(() => (p = null)))
}

/** trapField is the hidden "webseite" field. People never see it; bots that fill every input do, and the server rejects them. */
export function trapField(host: { trap: string }) {
  return html`<label class="trap" aria-hidden="true">Webseite <input name="webseite" tabindex="-1" autocomplete="off" .value=${host.trap} @input=${(e: Event) => (host.trap = (e.target as HTMLInputElement).value)} /></label>`
}
