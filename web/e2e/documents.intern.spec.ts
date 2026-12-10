import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, loadErrorRetry } from './mock'

const me = { sub: 'u1', name: 'Anna', email: 'anna@example.org', rollen: ['gruppe-vorstand'], csrf: 'tok' }
const folder = { id: 'f1', name: 'Protokolle', pfad: 'Vorstand/Protokolle', eltern: 'f0', recht: 'schreiben' }
const doc = { id: 'x1', ordner: 'f1', titel: 'Sitzung Mai', schlagworte: '', aktuelle_version: 2, erstellt_von: 'Anna', geaendert: '2026-05-02 10:00:00.000Z', pfad: 'Vorstand/Protokolle', dateiname: 'mai.pdf', groesse: 2048, recht: 'schreiben' }

test('upload of a new version handles the version conflict', async ({ page }) => {
  const bases: string[] = []
  await mockApi(page, {
    'GET /internal/me': me,
    'GET /internal/documents/x1': { ...doc, versionen: [{ nummer: 2, dateiname: 'mai.pdf', groesse: 2048, pruefsumme: 'a', hochgeladen_von: 'Anna', kommentar: '', hochgeladen_am: '2026-05-02T10:00:00Z' }] },
    'GET /internal/shares': [],
    'POST /internal/documents/x1/versions': (route: Route) => {
      const csrf = route.request().headers()['x-csrf']
      expect(csrf).toBe('tok')
      const raw = route.request().postData() ?? ''
      bases.push(/name="basis"\r\n\r\n(\d+)/.exec(raw)?.[1] ?? '')
      if (bases.length === 1) return route.fulfill({ status: 409, json: { fehler: 'konflikt', meldung: 'Es gibt eine neuere Version.', aktuelle_version: 3 } })
      return route.fulfill({ status: 201, json: { nummer: 4 } })
    },
  })
  await page.goto('/internal/documents/x1')
  await expect(page.getByRole('heading', { name: 'Sitzung Mai' })).toBeVisible()
  await page.getByText('Neue Version hochladen').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'mai2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await page.getByRole('button', { name: 'Hochladen' }).click()
  await expect(page.getByText('Inzwischen gibt es Version 3.')).toBeVisible()
  await page.getByRole('button', { name: 'Trotzdem als neue Version hochladen' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'mai2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await page.getByRole('button', { name: 'Hochladen' }).click()
  await expect.poll(() => bases).toEqual(['2', '3'])
  await noSideScroll(page)
})

test('forbidden file types are refused before upload', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me, 'GET /internal/folders/f1': { ordner: folder, pfad_teile: [], unterordner: [], dokumente: [doc] }, 'GET /internal/shares': [] })
  await page.goto('/internal/folders/f1')
  await page.getByText('Dokument hochladen').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'x.html', mimeType: 'text/html', buffer: Buffer.from('<b>') })
  await page.getByRole('button', { name: 'Hochladen' }).click()
  await expect(page.getByText('Dieser Dateityp ist nicht erlaubt.')).toBeVisible()
})

test('signed-out visitors are sent to the login', async ({ page }) => {
  await page.route('**/api/v1/internal/me', (r) => r.fulfill({ status: 401, json: { fehler: 'anmeldung', meldung: 'Bitte anmelden.' } }))
  await page.route('**/auth/login**', (r) => r.fulfill({ status: 200, body: 'login' }))
  await page.goto('/internal/folders/f1')
  await expect(page).toHaveURL(/\/auth\/login\?ziel=%2Finternal%2Ffolders%2Ff1/)
})

test('a load error can be retried with one click', async ({ page }) => {
  const folders = { 'GET /internal/me': me, 'GET /internal/folders/f1': { ordner: folder, pfad_teile: [], unterordner: [], dokumente: [doc] }, 'GET /internal/shares': [] }
  await loadErrorRetry(page, folders, 'GET /internal/folders/f1', '/internal/folders/f1', 'Protokolle')
})
