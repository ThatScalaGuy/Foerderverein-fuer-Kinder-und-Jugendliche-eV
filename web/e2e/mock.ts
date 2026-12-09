import { expect, type Page, type Route } from '@playwright/test'

export type Handler = (route: Route, body: unknown) => unknown | Promise<unknown>

/** mockApi answers /api/v1 requests from a table "METHOD /path" → handler or JSON. Unknown calls fail the test. */
export async function mockApi(page: Page, table: Record<string, unknown>) {
  const unknown: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const key = `${req.method()} ${url.pathname.replace('/api/v1', '')}`
    if (!(key in table)) {
      unknown.push(key)
      return route.fulfill({ status: 404, json: { fehler: 'nicht_gefunden', meldung: 'Nicht gefunden.' } })
    }
    const h = table[key]
    let body: unknown = null
    try {
      body = req.postDataJSON()
    } catch {
      body = req.postData()
    }
    if (typeof h === 'function') return (h as Handler)(route, body)
    return route.fulfill({ json: h })
  })
  return { unknown }
}

/** noSideScroll fails when the page is wider than the phone screen. */
export async function noSideScroll(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(scroll).toBeLessThanOrEqual(inner)
}

export const text = (key: string, inhalt = '') => ({ schluessel: key, fassung: 1, inhalt, gueltig_ab: '2026-01-01T00:00:00Z', erstellt_von: 'test' })
