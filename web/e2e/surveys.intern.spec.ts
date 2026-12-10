import { test, expect, type Route } from '@playwright/test'
import { mockApi, loadErrorRetry } from './mock'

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

test('a load error can be retried with one click', async ({ page }) => {
  await loadErrorRetry(page, { 'GET /internal/me': editor, 'GET /internal/surveys': [] }, 'GET /internal/surveys', '/internal/', 'Umfragen')
})
