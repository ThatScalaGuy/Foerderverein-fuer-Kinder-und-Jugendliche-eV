// A small router on the History API. Patterns use ":name" parts, e.g. "/intern/ordner/:id".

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

/** resolve finds the first route matching the current location. */
export function resolve(routes: Route[]): TemplateResult | null {
  for (const r of routes) {
    const p = match(r.path, location.pathname)
    if (p) return r.render(p)
  }
  return null
}

export function navigate(to: string, replace = false): void {
  if (replace) history.replaceState(null, '', to)
  else history.pushState(null, '', to)
  window.scrollTo(0, 0)
  listeners.forEach((l) => l())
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

window.addEventListener('popstate', () => listeners.forEach((l) => l()))

// Same-origin links navigate without reload. Downloads and new tabs keep the browser default.
document.addEventListener('click', (ev) => {
  if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
  const a = ev.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement)
  if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return
  const p = a.pathname
  if (p.startsWith('/api/') || p.startsWith('/anmelden') || p.startsWith('/abmelden')) return
  // Public and internal pages are separate bundles: crossing needs a full load.
  if (p.startsWith('/intern') !== location.pathname.startsWith('/intern')) return
  ev.preventDefault()
  navigate(p + a.search)
})
