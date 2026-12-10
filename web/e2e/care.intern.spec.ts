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

test('"Plan ändern" starts with the current plan and sends the change with the other days', async ({ page }) => {
  const times = ['13:00', '14:00', '16:00']
  const schuljahr = {
    id: 'y1', kennung: '2026', bezeichnung: 'Schuljahr 2026/27', status: 'offen', hinweis: '', beginn: '2026-09-14', ende: '2027-07-30',
    zeiten_je_tag: { mo: times, tu: times, we: times, th: times, fr: ['13:00'] }, essenstage: ['mo', 'tu', 'we', 'th'], schliesstage: [],
    erinnerung: { zielgruppe: '', tage_vorher: 0 },
  }
  const veg = { ende: '14:00', essen: 'vegetarisch' }
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/registrations/r1': {
      id: 'r1', status: 'uebernommen', beginn: '2026-09-14', beendet_zum: '', quelle: 'formular', eingang: '2026-06-01T08:00:00Z', schuljahr,
      kind: { vorname: 'Mia', nachname: 'Muster', klasse: '2b' }, kontakte: [{ name: 'Eva Muster', telefon: '1', email: 'eva@example.org' }], bemerkung: '',
      plaene: [
        { id: 'p1', gueltig_ab: '2026-09-14', wochenplan: { mo: { ende: '13:00', essen: 'kein' } }, erfasst_von: '' },
        { id: 'p2', gueltig_ab: '2026-10-01', wochenplan: { mo: veg, tu: veg }, erfasst_von: 'Lea' },
      ],
    },
    'POST /internal/lunch/registrations/r1/plans': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return route.fulfill({ status: 201, json: { id: 'p3' } })
    },
  })
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00Z'))
  await page.goto('/internal/lunch/2026/registrations/r1')
  await page.getByText('Plan ändern ab Datum').click()
  await expect(page.getByRole('checkbox', { name: 'Montag' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Dienstag' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Mittwoch' })).not.toBeChecked()
  await expect(page.getByRole('radio', { name: '14:00' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Mittwoch' }).check()
  await page.getByRole('button', { name: 'Plan speichern' }).click()
  await expect(page.getByText('Neuer Plan gespeichert.')).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0].wochenplan).toEqual({ mo: veg, tu: veg, we: veg })
})

test('staff lunch entry: a day without a time is not sent', async ({ page }) => {
  const times = ['13:00', '14:00']
  const sent: unknown[] = []
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2026': {
      id: 'y1', kennung: '2026', bezeichnung: 'Schuljahr 2026/27', status: 'offen', hinweis: '', beginn: '2026-09-14', ende: '2027-07-30',
      zeiten_je_tag: { mo: times, tu: times, we: times, th: times, fr: ['13:00'] }, essenstage: ['mo'], schliesstage: [], erinnerung: { zielgruppe: '', tage_vorher: 0 },
    },
    'POST /internal/lunch/school-years/y1/registrations': (route: Route, body: unknown) => {
      sent.push(body)
      return route.fulfill({ status: 201, json: { id: 'r9' } })
    },
  })
  await page.goto('/internal/lunch/2026/registrations/new')
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await page.getByLabel('Name').first().fill('Eva Muster')
  await page.getByLabel('Telefon').first().fill('1')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await page.getByRole('button', { name: 'Alle Tage' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await page.getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await page.getByRole('button', { name: 'Anmeldung speichern' }).click()
  await expect(page.getByText('Bitte für Freitag eine Zeit wählen.').first()).toBeVisible()
  expect(sent).toHaveLength(0)
})

test('staff holiday booking uses the week grid and needs a pickup time', async ({ page }) => {
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods/sommer': holiday,
    'POST /internal/holiday/periods/p1/bookings': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return route.fulfill({ status: 201, json: { id: 'b1' } })
    },
    'GET /internal/holiday/bookings/b1': { id: 'b1' },
  })
  await page.goto('/internal/holiday/sommer/bookings/new')
  const cell = page.getByRole('checkbox', { name: 'Mo, 02.08.2027, 9 Plätze frei, 1 gebucht' })
  await cell.check()
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await page.getByLabel('Name').first().fill('Eva Muster')
  await page.getByLabel('Telefon').first().fill('1')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await page.getByRole('button', { name: 'Buchen' }).click()
  await expect(page.getByText('Bitte für jeden gewählten Tag eine Abholzeit wählen.').first()).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.getByRole('radio', { name: '12:00' }).click()
  await page.getByRole('button', { name: 'Buchen' }).click()
  await expect(page).toHaveURL(/\/bookings\/b1$/)
  expect(sent[0].tage).toEqual([{ tag: 'd1', ende: '12:00' }])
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
