import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, text } from './mock'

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
      if (tries++ === 0) return route.fulfill({ status: 422, json: { fehler: 'ungueltig', meldung: 'Bitte prüfen.', felder: { 'werte.2': 'pflicht' } } })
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
  await expect(page.getByText('Bitte ausfüllen.')).toBeVisible()
  const key = (sent as unknown as { vorgang: string }).vorgang
  await page.getByLabel('ja', { exact: true }).check()
  await noSideScroll(page)
  await page.getByRole('button', { name: 'Absenden' }).click()
  await expect(page.getByRole('heading', { name: 'Vielen Dank' })).toBeVisible()
  expect(sent).toMatchObject({ vorgang: key, fassung: 2, werte: ['Sonntag', ['Kasse'], true, 3], datenschutz_fassung: 1 })
})

test('survey: a closed survey takes no answers', async ({ page }) => {
  await mockApi(page, { 'GET /abfragen/sommerfest': { ...survey, offen: false } })
  await page.goto('/umfrage/sommerfest')
  await expect(page.getByText('Diese Umfrage ist beendet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Absenden' })).toHaveCount(0)
})

const editor = { sub: 'e1', name: 'Eva', email: 'eva@example.org', rollen: ['abfragen-pflege'], csrf: 'tok' }

test('survey editor: a new survey is sent with its questions', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /internal/me': editor,
    'POST /internal/surveys': (route: Route, body: Record<string, unknown>) => {
      sent = body
      return route.fulfill({ status: 201, json: { id: 's1' } })
    },
    'GET /internal/surveys/s1': { id: 's1', kennung: 'fest', titel: 'Fest', einleitung: '', status: 'entwurf', fassung: 1, felder: [], antworten: 0 },
  })
  await page.goto('/internal/new')
  await page.getByLabel('Titel').fill('Fest')
  await page.getByLabel('Kennung').fill('fest')
  await page.getByRole('textbox', { name: 'Frage', exact: true }).fill('Welcher Tag?')
  await page.getByLabel('Antwortmöglichkeiten').fill('Samstag\nSonntag')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/internal\/surveys\/s1$/)
  expect(sent).toMatchObject({ titel: 'Fest', kennung: 'fest', felder: [{ art: 'auswahl', beschriftung: 'Welcher Tag?', pflicht: true, werte: ['Samstag', 'Sonntag'] }] })
})

test('survey evaluation shows counts per version', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': editor,
    'GET /internal/surveys/s1/evaluation': { erstellt: '2027-03-01T08:00:00Z', titel: 'Fest', fassungen: [
      { fassung: 1, antworten: 2, ergebnisse: [{ art: 'auswahl', beschriftung: 'Welcher Tag?', pflicht: true, werte: ['Samstag', 'Sonntag'], beantwortet: 2, zaehlung: { Samstag: 1, Sonntag: 1 } }] },
    ] },
  })
  await page.goto('/internal/surveys/s1/evaluation')
  await expect(page.getByRole('heading', { name: 'Fassung 1: 2 Antworten' })).toBeVisible()
  await expect(page.getByText('Samstag: 1')).toBeVisible()
})
