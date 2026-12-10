import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, loadErrorRetry, dialog } from './mock'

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
  await page.getByRole('button', { name: 'Neue Version' }).click()
  const d = dialog(page, 'Neue Version hochladen')
  await d.locator('input[type=file]').setInputFiles({ name: 'mai2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await d.getByRole('button', { name: 'Hochladen' }).click()
  await expect(d.getByText('Inzwischen gibt es Version 3.')).toBeVisible()
  await d.getByRole('button', { name: 'Trotzdem als neue Version hochladen' }).click()
  await d.locator('input[type=file]').setInputFiles({ name: 'mai2.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await d.getByRole('button', { name: 'Hochladen' }).click()
  await expect.poll(() => bases).toEqual(['2', '3'])
  await noSideScroll(page)
})

test('forbidden file types are refused before upload', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me, 'GET /internal/folders/f1': { ordner: folder, pfad_teile: [], unterordner: [], dokumente: [doc] }, 'GET /internal/shares': [] })
  await page.goto('/internal/folders/f1')
  await page.getByRole('button', { name: 'Hochladen' }).click()
  const d = dialog(page, 'Dokument hochladen')
  await d.locator('input[type=file]').setInputFiles({ name: 'x.html', mimeType: 'text/html', buffer: Buffer.from('<b>') })
  await d.getByRole('button', { name: 'Hochladen' }).click()
  await expect(d.getByText('Dieser Dateityp ist nicht erlaubt.')).toBeVisible()
})

test('find and download a document in 2 clicks from the start page', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': me,
    'GET /internal/areas': { bereiche: [{ ...folder, id: 'f0', name: 'Vorstand', pfad: 'Vorstand', eltern: '' }], freigegebene_ordner: [], freigegebene_dokumente: [], zuletzt: [], verwaltung: false },
    'GET /internal/search': [doc],
    'GET /internal/documents/x1': { ...doc, versionen: [] },
    'GET /internal/shares': [],
  })
  await page.goto('/internal/')
  await expect(page.getByRole('link', { name: 'Vorstand' })).toBeVisible()
  await expect(page.getByText('Ihr Recht: lesen und schreiben')).toBeVisible()
  const box = page.getByRole('combobox', { name: 'Dokumente suchen' })
  await box.click() // 1
  await box.pressSequentially('mai')
  await page.getByRole('option', { name: /Sitzung Mai/ }).click() // 2
  await expect(page.getByRole('link', { name: 'Herunterladen' })).toHaveAttribute('href', '/api/v1/internal/documents/x1/versions/2/content')
  // In lists every row has its own download.
  await page.goto('/internal/search?q=mai')
  await expect(page.getByRole('link', { name: 'Sitzung Mai herunterladen' })).toHaveAttribute('download', '')
})

test('folder: subfolders are the first rows, a new folder is a dialog', async ({ page }) => {
  let created: unknown = null
  await mockApi(page, {
    'GET /internal/me': me,
    'GET /internal/folders/f1': { ordner: folder, pfad_teile: [{ ...folder, id: 'f0', name: 'Vorstand' }], unterordner: [{ ...folder, id: 'f2', name: 'Zeta' }], dokumente: [{ ...doc, titel: 'Agenda' }] },
    'GET /internal/shares': [],
    'POST /internal/folders': (route: Route, body: unknown) => ((created = body), route.fulfill({ status: 201, json: { ...folder, id: 'f3' } })),
  })
  await page.goto('/internal/folders/f1')
  const rows = page.getByRole('table', { name: 'Inhalt von Protokolle' }).getByRole('row')
  await expect(rows.nth(1)).toContainText('Zeta')
  await expect(rows.nth(2)).toContainText('Agenda')
  await page.getByRole('button', { name: 'Neuer Ordner' }).click()
  const d = dialog(page, 'Neuer Ordner')
  await d.getByLabel('Name').fill('2027')
  await d.getByRole('button', { name: 'Ordner anlegen' }).click()
  await expect(page.getByText('Ordner angelegt.')).toBeVisible()
  expect(created).toEqual({ name: '2027', eltern: 'f1' })
})

test('share to an own group without typing, to a person by name', async ({ page }) => {
  const sent: unknown[] = []
  await mockApi(page, {
    'GET /internal/me': me,
    'GET /internal/folders/f1': { ordner: folder, pfad_teile: [], unterordner: [], dokumente: [] },
    'GET /internal/shares': [],
    'GET /internal/people': [{ sub: 'sub-77', name: 'Berta Beispiel' }],
    'POST /internal/shares': (route: Route, body: unknown) => (sent.push(body), route.fulfill({ status: 201, json: {} })),
  })
  await page.goto('/internal/folders/f1')
  await page.getByRole('button', { name: 'Freigaben' }).click()
  const d = dialog(page, 'Freigaben')
  await d.getByLabel('Gruppe').selectOption({ label: 'Vorstand' })
  await d.getByRole('button', { name: 'Freigeben' }).click()
  await expect.poll(() => sent).toEqual([{ ordner: 'f1', art: 'gruppe', empfaenger: 'gruppe-vorstand', recht: 'lesen' }])
  await d.getByLabel('Art').selectOption('person')
  const person = d.getByRole('combobox', { name: 'Person' })
  await person.click()
  await person.pressSequentially('ber')
  await page.getByRole('option', { name: /Berta Beispiel/ }).click()
  await expect(person).toHaveValue('Berta Beispiel')
  // Editing the text after a pick drops the pick.
  await person.press('Backspace')
  await expect(d.getByRole('button', { name: 'Freigeben' })).toBeDisabled()
  await person.press('l')
  await page.getByRole('option', { name: /Berta Beispiel/ }).click()
  await d.getByRole('button', { name: 'Freigeben' }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]).toEqual({ ordner: 'f1', art: 'person', empfaenger: 'sub-77', recht: 'lesen' })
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
