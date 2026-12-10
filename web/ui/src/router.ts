// A small router on the History API. Patterns use ":name" parts, e.g. "/internal/folders/:id".

import type { TemplateResult } from 'lit'

export type Params = Record<string, string>
export interface Route {
  path: string
  render: (p: Params) => TemplateResult
}

type Listener = () => void
const listeners = new Set<Listener>()

function match(pattern: string, path: string): Params | null {
  const a = pattern.split('/').filter(Boolean)
  const b = path.split('/').filter(Boolean)
  if (a.length !== b.length) return null
  const out: Params = {}
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i])
    else if (a[i] !== b[i]) return null
  }
  return out
}

const aliases: [string, string][] = []

/** alias keeps a moved path working: a visit to "from" continues at "to". Both may use ":name" parts. */
export function alias(from: string, to: string): void {
  aliases.push([from, to])
}

function followAlias(): void {
  for (const [from, to] of aliases) {
    const p = match(from, location.pathname)
    if (!p) continue
    const target = to
      .split('/')
      .map((s) => (s.startsWith(':') ? encodeURIComponent(p[s.slice(1)] ?? '') : s))
      .join('/')
    history.replaceState(null, '', target + location.search)
    return
  }
}

/** resolve finds the first route matching the current location. */
export function resolve(routes: Route[]): TemplateResult | null {
  followAlias()
  for (const r of routes) {
    const p = match(r.path, location.pathname)
    if (p) return r.render(p)
  }
  return null
}

let focusPending = false
let scrollBack: number | null = null

export function navigate(to: string, replace = false): void {
  if (replace) history.replaceState(null, '', to)
  else {
    // The way back restores the scroll position of the list (see takeScroll).
    history.replaceState({ ...(history.state ?? {}), scroll: window.scrollY }, '')
    history.pushState(null, '', to)
  }
  window.scrollTo(0, 0)
  focusPending = true
  listeners.forEach((l) => l())
}

/** setQuery writes list filters into the address without a new history entry and without a redraw. */
export function setQuery(params: Record<string, string>): void {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  const s = q.toString()
  history.replaceState(history.state, '', location.pathname + (s ? '?' + s : ''))
}

/** takeScroll returns the scroll position saved for this history entry once, after "back". */
export function takeScroll(): number | null {
  const y = scrollBack
  scrollBack = null
  return y
}

/** trackHeading keeps document.title at "h1 · service". After a page change the focus moves to the
 * new h1, so screen readers announce it. The first load keeps the focus where the browser put it. */
export function trackHeading(service: string): void {
  const update = () => {
    const h1 = document.querySelector<HTMLElement>('fv-seite h1')
    if (!h1) return
    const title = `${h1.textContent?.replace(/\s+/g, ' ').trim()} · ${service}`
    if (document.title !== title) document.title = title
    if (focusPending) {
      focusPending = false
      if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1')
      h1.focus({ preventScroll: true })
    }
  }
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true, characterData: true })
  update()
}

/** onRoute calls fn on every navigation and returns the unsubscribe function. */
export function onRoute(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** searchParam reads one query value of the current location. */
export function searchParam(name: string): string {
  return new URLSearchParams(location.search).get(name) ?? ''
}

window.addEventListener('popstate', () => {
  focusPending = true
  scrollBack = typeof history.state?.scroll === 'number' ? history.state.scroll : null
  listeners.forEach((l) => l())
})

// Same-origin links navigate without reload. Downloads and new tabs keep the browser default.
document.addEventListener('click', (ev) => {
  if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
  const a = ev.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement)
  if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return
  const p = a.pathname
  if (p.startsWith('/api/') || p.startsWith('/auth/')) return
  // Public and internal pages are separate bundles: crossing needs a full load.
  if (p.startsWith('/internal') !== location.pathname.startsWith('/internal')) return
  ev.preventDefault()
  navigate(p + a.search)
})
