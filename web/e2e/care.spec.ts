import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, text } from './mock'

const period = {
  id: 'p1', kennung: 'sommer', bezeichnung: 'Sommerferien 2027', status: 'offen', hinweis: '', offen: true,
  zeiten: ['12:00', '16:00'], warteliste: false, letzter_tag: '2027-08-06',
  datenschutz: text('privacy', 'Hinweise'), hinweis_text: text('holiday_notice'),
}
const days = [
  { id: 'd1', datum: '2027-08-02', kapazitaet: 10, frei: 3, zeiten: ['12:00', '16:00'] },
  { id: 'd2', datum: '2027-08-03', kapazitaet: 10, frei: 1, zeiten: ['12:00', '16:00'] },
]

async function fillChild(page: import('@playwright/test').Page) {
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByLabel('Name').first().fill('Eva Muster')
  await page.getByLabel('Telefon').first().fill('0931 1234')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await page.getByRole('button', { name: 'Weiter' }).click()
}

test('holiday booking: full day books nothing, retry with a fresh choice succeeds', async ({ page }) => {
  const keys: string[] = []
  let calls = 0
  await mockApi(page, {
    'GET /ferien/sommer': period,
    'GET /ferien/sommer/tage': days,
    'POST /ferien/sommer/buchungen': (route: import('@playwright/test').Route, body: { vorgang: string; tage: { tag: string }[] }) => {
      keys.push(body.vorgang)
      calls++
      if (calls === 1)
        return route.fulfill({ status: 409, json: { fehler: 'ausgebucht', meldung: 'Ausgebucht.', tage: ['2027-08-03'], verfuegbarkeit: [days[0], { ...days[1], frei: 0 }] } })
      expect(body.tage.map((t) => t.tag)).toEqual(['d1'])
      return route.fulfill({ status: 201, json: { buchungsnummer: 'F-ABCD-1234', tage: ['2027-08-02'] } })
    },
  })
  await page.goto('/ferien/sommer')
  await expect(page.getByRole('heading', { name: 'Sommerferien 2027' })).toBeVisible()
  await page.getByRole('checkbox', { name: /Mo, 02\.08\.2027|02\.08\.2027/ }).check()
  await page.getByRole('checkbox', { name: /03\.08\.2027/ }).check()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await fillChild(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await noSideScroll(page)
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()

  await expect(page.getByText('Nicht gebucht.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /03\.08\.2027/ })).toBeDisabled()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()

  await expect(page.getByText('F-ABCD-1234')).toBeVisible()
  expect(keys[0]).not.toEqual(keys[1])
  await noSideScroll(page)
})

test('holiday booking: a network error keeps the request key for the retry', async ({ page }) => {
  const keys: string[] = []
  await mockApi(page, {
    'GET /ferien/sommer': period,
    'GET /ferien/sommer/tage': days,
    'POST /ferien/sommer/buchungen': (route: import('@playwright/test').Route, body: { vorgang: string }) => {
      keys.push(body.vorgang)
      if (keys.length === 1) return route.abort('failed')
      return route.fulfill({ status: 201, json: { buchungsnummer: 'F-ABCD-1234', tage: ['2027-08-02'] } })
    },
  })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await fillChild(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()
  await expect(page.getByText('nicht doppelt angelegt')).toBeVisible()
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()
  await expect(page.getByText('F-ABCD-1234')).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[0]).toEqual(keys[1])
})

test('closed period shows the deadline and no form', async ({ page }) => {
  await mockApi(page, { 'GET /ferien/sommer': { ...period, offen: false, anmeldung_bis: '2027-07-01T10:00:00Z' }, 'GET /ferien/sommer/tage': days })
  await page.goto('/ferien/sommer')
  await expect(page.getByText('Die Anmeldung ist geschlossen.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Weiter' })).toHaveCount(0)
})

test('full days are selectable only after choosing the waitlist', async ({ page }) => {
  await mockApi(page, {
    'GET /ferien/sommer': { ...period, warteliste: true },
    'GET /ferien/sommer/tage': [days[0], { ...days[1], frei: 0 }],
  })
  await page.goto('/ferien/sommer')
  const full = page.getByRole('checkbox', { name: /03\.08\.2027/ })
  await expect(full).toBeDisabled()
  await page.getByLabel(/Volle Tage auf die Warteliste setzen/).check()
  await expect(full).toBeEnabled()
  await full.check()
  await page.getByLabel(/Volle Tage auf die Warteliste setzen/).uncheck()
  await expect(full).not.toBeChecked()
  await expect(full).toBeDisabled()
})

test('confirmation link: opening the page sends nothing, the click confirms', async ({ page }) => {
  const sent: unknown[] = []
  await mockApi(page, {
    'POST /ferien/bestaetigung': (route: Route, body: unknown) => {
      sent.push(body)
      return route.fulfill({ json: { buchungsnummer: 'AB12CD34', tage: ['2027-03-29'], vorlaeufig: false } })
    },
  })
  await page.goto('/ferien/bestaetigen#token-abcdefghijklmnopqrstuvwxyz')
  await expect(page.getByRole('button', { name: 'Buchung bestätigen' })).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.getByRole('button', { name: 'Buchung bestätigen' }).click()
  await expect(page.getByRole('heading', { name: 'Buchung bestätigt' })).toBeVisible()
  await expect(page.getByText('AB12CD34')).toBeVisible()
  expect(sent).toEqual([{ token: 'token-abcdefghijklmnopqrstuvwxyz' }])
})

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
