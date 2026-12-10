import { test, expect } from '@playwright/test'
import { mockApi, me } from './mock'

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
