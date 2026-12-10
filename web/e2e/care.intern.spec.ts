import { test, expect, type Route } from '@playwright/test'
import { mockApi, me, loadErrorRetry } from './mock'

const lead = { sub: 'l1', name: 'Lea', email: 'lea@example.org', rollen: ['betreuung-leitung'], csrf: 'tok' }
const holiday = {
  id: 'p1', kennung: 'sommer', bezeichnung: 'Sommerferien 2027', status: 'offen', hinweis: '', zeiten: ['12:00'], warteliste: false,
  bestaetigung_per_link: false, haltezeit_stunden: 48, erinnerung: { zielgruppe: '', tage_vorher: 0, gesendet_fuer: '' },
  tage: [{ id: 'd1', datum: '2027-08-02', kapazitaet: 10, frei: 9, zeiten: ['12:00'], gebucht: 1 }],
}

test('holiday day list: the date in the URL loads the list of that day', async ({ page }) => {
  const asked: string[] = []
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/holiday/day-list': (route: Route) => {
      asked.push(new URL(route.request().url()).searchParams.get('tag') ?? '')
      return route.fulfill({ json: { datum: '2027-08-02', zeitraum: 'Sommerferien 2027', kapazitaet: 10, gebucht: 1, frei: 9, erstellt: '2027-07-01T08:00:00Z',
        teilnehmer: [{ buchungsnummer: 'AB12', vorname: 'Ben', nachname: 'Muster', klasse: '2a', ende: '12:00', kontakt: 'Eltern', telefon: '1', status: 'belegt' }] } })
    },
  })
  await page.goto('/internal/holiday/sommer/day/2027-08-02')
  await expect(page.getByText('Muster, Ben')).toBeVisible()
  expect(asked).toEqual(['d1'])
  await page.goto('/internal/holiday/sommer/day/2027-08-03')
  await expect(page.getByText('An diesem Datum hat der Zeitraum keinen Betreuungstag.')).toBeVisible()
})

test('holiday period settings: reminder and confirmation by link are sent', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/mailings/audiences': [{ id: 'ferien:p1', name: 'Ferienbetreuung Sommerferien 2027' }],
    'PATCH /internal/holiday/periods/p1': (route: Route, body: Record<string, unknown>) => {
      sent = body
      return route.fulfill({ json: holiday })
    },
  })
  await page.goto('/internal/holiday/sommer')
  await page.getByLabel('Buchungen aus dem Formular per Link bestätigen lassen').check()
  await page.getByLabel('Plätze reserviert für (Stunden)').fill('24')
  await page.getByLabel('Empfänger').selectOption('ferien:p1')
  await page.getByLabel('Tage vorher').fill('5')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByText('Gespeichert.')).toBeVisible()
  expect(sent).toMatchObject({ bestaetigung_per_link: true, haltezeit_stunden: 24, erinnerung: { zielgruppe: 'ferien:p1', tage_vorher: 5 } })
})

const today = { datum: '2027-03-01', naechste_ferientage: [] }

for (const [who, rollen, seen, hidden] of [
  ['team', ['betreuung-team'], ['Heute', 'Mittag', 'Ferien'], ['Rundmail', 'Texte', 'Status']],
  ['lead', ['betreuung-leitung'], ['Heute', 'Rundmail', 'Texte'], ['Status']],
  ['ops', ['betreuung-team', 'betreuung-betrieb'], ['Heute', 'Status'], ['Rundmail', 'Texte']],
] as const) {
  test(`sidebar shows only what the ${who} may use`, async ({ page }) => {
    await mockApi(page, { 'GET /internal/me': me([...rollen]), 'GET /internal/today': today })
    await page.goto('/internal/')
    const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    for (const l of seen) await expect(nav.getByRole('link', { name: l, exact: true })).toBeVisible()
    for (const l of hidden) await expect(nav.getByRole('link', { name: l, exact: true })).toHaveCount(0)
    await expect(nav.getByRole('list', { name: 'Betrieb' })).toHaveCount(hidden.includes('Status') ? 0 : 1)
  })
}

test('a load error can be retried with one click', async ({ page }) => {
  await loadErrorRetry(page, { 'GET /internal/me': lead, 'GET /internal/today': today }, 'GET /internal/today', '/internal/', 'Heute')
})
