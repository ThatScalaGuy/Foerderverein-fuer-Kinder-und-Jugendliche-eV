import { test, expect, type Route } from '@playwright/test'
import { mockApi, me, loadErrorRetry, text, dialog } from './mock'

const board = me(['mitglied-vorstand'], 'Anna')
const ops = me(['mitglied-betrieb'], 'Otto')
const overview = { offene_antraege: 1, offene_kuendigungen: 0, mitglieder: 3, zustellfehler: 2, anstehende_austritte: [] }
const opsData = { postausgang: [{ status: 'failed', anzahl: 2 }], fristen: [], sitzungen: [] }

test('sidebar: groups, title per page, focus on the heading and the skip link', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/applications': [] })
  await page.goto('/internal/')
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('list', { name: 'Arbeit' })).toBeVisible()
  await expect(nav.getByRole('list', { name: 'Kommunikation' })).toBeVisible()
  await expect(nav.getByText('Betrieb')).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Übersicht' })).toHaveAttribute('aria-current', 'page')
  await expect(page).toHaveTitle('Übersicht · Mitglieder intern')
  // The overview links to the ops pages only for the ops group.
  await expect(page.getByRole('link', { name: 'Betrieb' })).toHaveCount(0)

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Zum Inhalt' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeFocused()

  await nav.getByRole('link', { name: 'Anträge' }).click()
  await expect(page).toHaveURL(/\/internal\/applications$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Anträge' })).toBeFocused()
  await expect(page).toHaveTitle('Anträge · Mitglieder intern')
  await expect(nav.getByRole('link', { name: 'Anträge' })).toHaveAttribute('aria-current', 'page')
})

test('sidebar: the ops group sees only "Betrieb" and starts there', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': ops, 'GET /internal/ops': opsData, 'GET /internal/outbox/failed': [], 'GET /internal/ops/log': [] })
  await page.goto('/internal/')
  await expect(page).toHaveURL(/\/internal\/ops$/)
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('list', { name: 'Betrieb' })).toBeVisible()
  await expect(nav.getByRole('list', { name: 'Arbeit' })).toHaveCount(0)
  await expect(nav.getByRole('list', { name: 'Kommunikation' })).toHaveCount(0)
})

test('old mailing paths lead to /internal/mailings', async ({ page }) => {
  const mailing = { id: 'm1', betreff: 'Sommerfest', text: 'Hallo', zielgruppe: 'mitglieder', zielgruppe_name: 'Mitglieder', status: 'done',
    empfaenger_anzahl: 3, erstellt_von: 'Anna', erstellt: '2027-03-01T08:00:00Z', zustellung: [], fehler: [{ id: 'o1', empfaenger: 'x@example.org', status: 'failed', fehlercode: 'timeout' }] }
  await mockApi(page, { 'GET /internal/me': board, 'GET /internal/mailings': [mailing], 'GET /internal/mailings/m1': mailing })
  await page.goto('/internal/outbox')
  await expect(page).toHaveURL(/\/internal\/mailings$/)
  await expect(page.getByRole('link', { name: 'Sommerfest' })).toBeVisible()
  await page.goto('/internal/outbox/m1')
  await expect(page).toHaveURL(/\/internal\/mailings\/m1$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sommerfest' })).toBeVisible()
  // Retrying a delivery is an ops action.
  await expect(page.getByText('x@example.org: timeout')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Erneut' })).toHaveCount(0)
})

test('a load error can be retried with one click', async ({ page }) => {
  await loadErrorRetry(page, { 'GET /internal/me': board, 'GET /internal/overview': overview }, 'GET /internal/overview', '/internal/', 'Übersicht')
})

test('success shows a note at the bottom that goes after 6 seconds', async ({ page }) => {
  await page.clock.install()
  let sent: unknown = null
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/texts': { privacy: [text('privacy', 'Alt')] },
    'POST /internal/texts': (route: Route, body: unknown) => {
      sent = body
      return route.fulfill({ status: 201, json: text('privacy', 'Neu') })
    },
  })
  await page.goto('/internal/texts')
  await page.getByLabel('Inhalt').fill('Neu')
  await page.getByRole('button', { name: 'Als neue Fassung veröffentlichen' }).click()
  const note = page.locator('fv-hinweise').getByText('Neue Fassung veröffentlicht.')
  await expect(note).toBeVisible()
  await expect(page.locator('fv-hinweise')).toHaveAttribute('role', 'status')
  expect(sent).toMatchObject({ schluessel: 'privacy', inhalt: 'Neu' })
  await page.clock.fastForward(5000)
  await expect(note).toBeVisible()
  await page.clock.fastForward(1500)
  await expect(note).toHaveCount(0)
})

test('an expired session on a write asks before leaving the page', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/texts': { privacy: [text('privacy', 'Alt')] },
    'POST /internal/texts': (route: Route) => route.fulfill({ status: 401, json: { fehler: 'nicht_angemeldet', meldung: 'Bitte melden Sie sich an.' } }),
  })
  await page.goto('/internal/texts')
  await page.getByLabel('Inhalt').fill('Mein langer Text')
  await page.getByRole('button', { name: 'Als neue Fassung veröffentlichen' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzung abgelaufen' })).toBeVisible()
  const ask = dialog(page, 'Sitzung abgelaufen')
  await expect(ask).toContainText('Nach der Anmeldung müssen Sie die Eingaben auf dieser Seite wiederholen.')
  await expect(ask.getByRole('button', { name: 'Neu anmelden' })).toBeVisible()
  await ask.getByRole('button', { name: 'Auf der Seite bleiben' }).click()
  await expect(ask).toHaveCount(0)
  await expect(page).toHaveURL(/\/internal\/texts$/)
  await expect(page.getByLabel('Inhalt')).toHaveValue('Mein langer Text')
})

test('ops: ending sessions and releasing a deletion run send only after the confirmation', async ({ page }) => {
  const posts: string[] = []
  const data = {
    ...opsData,
    fristen: [{ datenart: 'members', beschreibung: 'Ehemalige', tage: 365, freigegeben: false, faellig: 4, letzte_anzahl: 0 }],
    sitzungen: [{ person: 'p2', name: 'Bea', anzahl: 2, zuletzt_genutzt: '2027-03-01T08:00:00Z' }],
  }
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': data, 'GET /internal/outbox/failed': [], 'GET /internal/ops/log': [],
    'POST /internal/ops/end-sessions': (route: Route) => {
      posts.push('end')
      return route.fulfill({ status: 403, json: { fehler: 'verboten', meldung: 'Dafür fehlt Ihnen die Berechtigung.' } })
    },
    'POST /internal/ops/retention/members/release': (route: Route) => {
      posts.push('release')
      return route.fulfill({ status: 204 })
    },
  })
  await page.goto('/internal/ops')
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzungen beenden?' })).toBeVisible()
  const ask = dialog(page, 'Sitzungen beenden?')
  await expect(ask).toContainText('Alle Sitzungen von Bea beenden?')
  await ask.getByRole('button', { name: 'Abbrechen' }).click()
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzungen beenden?' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page, 'Sitzungen beenden?')).toHaveCount(0)
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await dialog(page, 'Sitzungen beenden?').getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect.poll(() => posts).toEqual(['end'])
  // The error stands at the button and has the focus.
  const err = page.locator('.action-error fv-meldung')
  await expect(err).toContainText('Dafür fehlt Ihnen die Berechtigung. Zuständig ist die Leitung oder der Vorstand.')
  await expect(err).toBeFocused()

  await page.getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await expect(dialog(page, 'Löschlauf freigeben?')).toContainText('Heute fällig: 4.')
  await dialog(page, 'Löschlauf freigeben?').getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await expect.poll(() => posts).toEqual(['end', 'release'])
  await expect(page.getByText('Löschlauf freigegeben.')).toBeVisible()
})
