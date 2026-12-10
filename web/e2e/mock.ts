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

/** dialog finds an open fv-dialog by its title; its buttons are slotted, so search them here. */
export const dialog = (page: Page, title: string) => page.locator(`fv-dialog[heading="${title}"]`)

export const me = (rollen: string[], name = 'Test') => ({ sub: name.toLowerCase(), name, email: 'test@example.org', rollen, csrf: 'tok' })

/** phoneNav checks the internal frame on a phone: "Menü" opens the drawer, Esc closes it, nothing scrolls sideways at 360px. */
export async function phoneNav(page: Page, entry: string) {
  await page.setViewportSize({ width: 360, height: 740 })
  const link = page.getByRole('navigation', { name: 'Hauptmenü' }).getByRole('link', { name: entry, exact: true })
  await expect(link).toBeHidden()
  await page.getByRole('button', { name: 'Menü' }).click()
  await expect(page.getByRole('dialog', { name: 'Menü' })).toBeVisible()
  await expect(link).toBeVisible()
  await noSideScroll(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Menü' })).toBeHidden()
  await noSideScroll(page)
  // A chosen entry closes the drawer.
  await page.getByRole('button', { name: 'Menü' }).click()
  await link.click()
  await expect(page.getByRole('dialog', { name: 'Menü' })).toBeHidden()
}

/** loadErrorRetry: the first call of key fails with 503, "Erneut versuchen" loads again and shows the page. */
export async function loadErrorRetry(page: Page, table: Record<string, unknown>, key: string, path: string, heading: string) {
  let calls = 0
  const ok = table[key]
  await mockApi(page, {
    ...table,
    [key]: (route: Route) => (calls++ === 0 ? route.fulfill({ status: 503, json: { fehler: 'stoerung', meldung: 'Vorübergehende Störung.' } }) : route.fulfill({ json: ok })),
  })
  await page.goto(path)
  await expect(page.getByText('Der Dienst antwortet gerade nicht.')).toBeVisible()
  await expect(page.getByText('Fehlercode: stoerung')).toBeVisible()
  await page.getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  expect(calls).toBe(2)
}

/** noPricing is a school year without tariffs. */
export const noPricing = { tarife: [] as object[], kurz_bis: '', aufpreis_nichtmitglied_cent: 0, essen_je_tag_cent: 0 }
