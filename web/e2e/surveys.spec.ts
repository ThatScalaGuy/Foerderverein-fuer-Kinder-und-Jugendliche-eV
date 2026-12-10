import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, text, me, phoneNav } from './mock'

const survey = {
  kennung: 'sommerfest', titel: 'Sommerfest', einleitung: 'Wir planen das Fest.', fassung: 2, offen: true, datenschutz: text('privacy', 'Hinweise'),
  felder: [
    { art: 'auswahl', beschriftung: 'Welcher Termin?', pflicht: true, werte: ['Samstag', 'Sonntag'] },
    { art: 'mehrfach', beschriftung: 'Wobei helfen Sie?', pflicht: false, werte: ['Kuchen', 'Kasse'] },
    { art: 'janein', beschriftung: 'Kommen Sie?', pflicht: true },
    { art: 'zahl', beschriftung: 'Wie viele Personen?', pflicht: false },
  ],
}

test('survey: answers are sent with the version and field errors are shown', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  let tries = 0
  await mockApi(page, {
    'GET /abfragen/sommerfest': survey,
    'POST /abfragen/sommerfest/antworten': (route: Route, body: Record<string, unknown>) => {
      sent = body
      if (tries++ === 0) return route.fulfill({ status: 422, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { 'werte.2': 'pflicht' } } })
      return route.fulfill({ status: 201, json: { status: 'eingegangen' } })
    },
  })
  await page.goto('/umfrage/sommerfest')
  await page.getByLabel('Sonntag').check()
  await page.getByLabel('Kasse').check()
  await page.getByLabel('Wie viele Personen?').fill('3')
  await page.getByRole('button', { name: 'Absenden' }).click()
  await expect(page.getByText('Bitte bestätigen Sie die Datenschutzhinweise.')).toBeVisible()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Absenden' }).click()
  await expect(page.getByText('Bitte ausfüllen.', { exact: true })).toBeVisible()
  const key = (sent as unknown as { vorgang: string }).vorgang
  await page.getByLabel('ja', { exact: true }).check()
  await noSideScroll(page)
  await page.getByRole('button', { name: 'Absenden' }).click()
  await expect(page.getByRole('heading', { name: 'Vielen Dank' })).toBeVisible()
  expect(sent).toMatchObject({ vorgang: key, fassung: 2, werte: ['Sonntag', ['Kasse'], true, 3], datenschutz_fassung: 1 })
})

test('survey: the focus jumps to the first question with an error, the box links to each one', async ({ page }) => {
  const felder = [
    ...survey.felder,
    ...['Name', 'Klasse', 'Ort', 'Uhrzeit'].map((b) => ({ art: 'text', beschriftung: b, pflicht: false })),
  ]
  await mockApi(page, {
    'GET /abfragen/sommerfest': { ...survey, felder },
    'POST /abfragen/sommerfest/antworten': (route: Route) =>
      route.fulfill({ status: 422, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { 'werte.2': 'pflicht', 'werte.0': 'pflicht' } } }),
  })
  await page.goto('/umfrage/sommerfest')
  await expect(page.getByText('8 Fragen, davon 2 Pflicht')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Samstag' })).toBeVisible()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Absenden' }).click()
  await expect(page.getByRole('radio', { name: 'Samstag' })).toBeFocused()
  await page.getByRole('link', { name: 'Kommen Sie?' }).click()
  await expect(page.getByRole('radio', { name: 'ja' })).toBeFocused()
  await expect(page).toHaveURL(/\/umfrage\/sommerfest$/)
})

test('survey: a closed survey takes no answers', async ({ page }) => {
  await mockApi(page, { 'GET /abfragen/sommerfest': { ...survey, offen: false } })
  await page.goto('/umfrage/sommerfest')
  await expect(page.getByText('Diese Umfrage ist beendet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Absenden' })).toHaveCount(0)
})

test('internal area on a phone: the menu opens as a drawer', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me(['abfragen-pflege']), 'GET /internal/surveys': [] })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await phoneNav(page, 'Texte')
})
