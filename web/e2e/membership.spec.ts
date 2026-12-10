import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, text, me, phoneNav } from './mock'

const forms = { datenschutz: text('privacy', 'Hinweise'), mandat: text('mandate', 'Ich ermächtige den Verein …'), hinweis: text('application_notice') }

test('application: IBAN is checked before sending and the masked IBAN is shown for review', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /formulare/beitritt': forms,
    'POST /antraege': (route: Route, body: Record<string, unknown>) => {
      sent = body
      return route.fulfill({ status: 202, json: { status: 'eingegangen' } })
    },
  })
  await page.goto('/beitritt')
  await page.getByLabel('Vorname').fill('Max')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Straße und Hausnummer').fill('Hauptstr. 1')
  await page.getByLabel('PLZ').fill('97276')
  await page.getByLabel('Ort').fill('Margetshöchheim')
  await page.getByLabel('E-Mail').fill('max@example.org')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Kind hinzufügen' }).click()
  await page.getByLabel('Vorname').fill('Lea')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByRole('button', { name: 'Weiter' }).click()

  await page.getByLabel('IBAN').fill('DE89 3704 0044 0532 0130 01')
  await page.getByLabel('Ich erteile das SEPA-Lastschriftmandat.').check()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Die IBAN ist nicht gültig.')).toBeVisible()
  await page.getByLabel('IBAN').fill('DE89 3704 0044 0532 0130 00')
  await page.getByRole('button', { name: 'Weiter' }).click()

  await expect(page.getByText('DE** **** **** **** 3000')).toBeVisible()
  await expect(page.getByText('DE89370400440532013000')).toHaveCount(0)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await noSideScroll(page)
  await page.getByRole('button', { name: 'Antrag verbindlich senden' }).click()
  await expect(page.getByRole('heading', { name: 'Antrag eingegangen' })).toBeVisible()
  expect(sent).toMatchObject({ iban: 'DE89370400440532013000', mandat_fassung: 1, datenschutz_fassung: 1, mandat_zustimmung: true })
  expect((sent as unknown as { angehoerige: unknown[] }).angehoerige).toHaveLength(1)
})

test('server field errors lead back to the step with the field', async ({ page }) => {
  await mockApi(page, {
    'GET /formulare/beitritt': forms,
    'POST /antraege': (route: Route) => route.fulfill({ status: 422, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { plz: 'ungueltig' } } }),
  })
  await page.goto('/beitritt')
  for (const [l, v] of [['Vorname', 'Max'], ['Nachname', 'Muster'], ['Straße und Hausnummer', 'A 1'], ['PLZ', '97276'], ['Ort', 'X'], ['E-Mail', 'm@example.org']])
    await page.getByLabel(l).fill(v)
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByLabel('IBAN').fill('DE89370400440532013000')
  await page.getByLabel('Ich erteile das SEPA-Lastschriftmandat.').check()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Antrag verbindlich senden' }).click()
  await expect(page.getByLabel('PLZ')).toBeVisible()
  await expect(page.getByText('Bitte prüfen Sie die Eingabe.').first()).toBeVisible()
  // The field shows the error; no second box repeats the server message.
  await expect(page.getByText('Bitte prüfen.')).toHaveCount(0)
})

test('cancellation form sends and explains that the board confirms', async ({ page }) => {
  await mockApi(page, { 'GET /formulare/kuendigung': { datenschutz: text('privacy'), hinweis: text('cancellation_notice') }, 'POST /kuendigungen': { status: 'eingegangen' } })
  await page.goto('/kuendigung')
  await page.getByLabel('Vorname').fill('Max')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Anschrift').fill('Hauptstr. 1, 97276 Margetshöchheim')
  await page.getByLabel('E-Mail').fill('max@example.org')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByText('erst wirksam, wenn der Vorstand sie bestätigt')).toBeVisible()
})

test('public header has no link to the internal area, the footer has the sign-in', async ({ page }) => {
  await mockApi(page, { 'GET /formulare/kuendigung': { datenschutz: text('privacy'), hinweis: text('cancellation_notice') } })
  await page.goto('/kuendigung')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Interner Bereich')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Anmeldung für Mitarbeitende' })).toHaveAttribute('href', '/internal/')
})

test('internal area on a phone: the menu opens as a drawer', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me(['mitglied-vorstand']), 'GET /internal/overview': { offene_antraege: 0, offene_kuendigungen: 0, mitglieder: 0, zustellfehler: 0, anstehende_austritte: [] } })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible()
  await phoneNav(page, 'Anträge')
})
