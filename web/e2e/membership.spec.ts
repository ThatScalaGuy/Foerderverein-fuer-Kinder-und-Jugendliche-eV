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
  await expect(page.getByText('Die PLZ hat 5 Ziffern.')).toBeVisible()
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
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByRole('heading', { name: 'Kündigung eingegangen' })).toBeVisible()
  await expect(page.getByText('erst wirksam, wenn der Vorstand sie bestätigt')).toBeVisible()
})

test('cancellation: one page, errors at the fields, 2 clicks to send', async ({ page }) => {
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /formulare/kuendigung': { datenschutz: text('privacy'), hinweis: text('cancellation_notice') },
    'POST /kuendigungen': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return route.fulfill({ status: 202, json: { status: 'eingegangen' } })
    },
  })
  await page.goto('/kuendigung')
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByLabel('Vorname')).toBeFocused()
  await expect(page.getByText('Bitte bestätigen Sie die Datenschutzhinweise.')).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.getByLabel('Vorname').fill('Max')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Anschrift').fill('Hauptstr. 1, 97276 Margetshöchheim')
  await page.getByLabel('E-Mail').fill('max@example.org')
  await page.getByLabel('Mitgliedsnummer (freiwillig)').fill('M-17')
  let clicks = 0
  for (const l of [page.getByLabel('Ich habe die Datenschutzhinweise gelesen.'), page.getByRole('button', { name: 'Kündigung senden' })]) {
    clicks++
    await l.click()
  }
  await expect(page.getByRole('heading', { name: 'Kündigung eingegangen' })).toBeVisible()
  expect(clicks).toBe(2)
  expect(sent[0]).toMatchObject({ vorname: 'Max', nachname: 'Muster', anschrift: 'Hauptstr. 1, 97276 Margetshöchheim', email: 'max@example.org', mitgliedsnummer: 'M-17', ende_wunsch: '' })
  expect(sent[0].vorgang).toBeTruthy()
})

test('cancellation: a server field error goes to the field, a network error keeps the request key', async ({ page }) => {
  const keys: string[] = []
  await mockApi(page, {
    'GET /formulare/kuendigung': { datenschutz: text('privacy'), hinweis: text('cancellation_notice') },
    'POST /kuendigungen': (route: Route, body: { vorgang: string }) => {
      keys.push(body.vorgang)
      if (keys.length === 1) return route.fulfill({ status: 422, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { email: 'ungueltig' } } })
      if (keys.length === 2) return route.abort()
      return route.fulfill({ status: 202, json: { status: 'eingegangen' } })
    },
  })
  await page.goto('/kuendigung')
  await page.getByLabel('Vorname').fill('Max')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Anschrift').fill('Hauptstr. 1')
  await page.getByLabel('E-Mail').fill('max@example.org')
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByLabel('E-Mail')).toBeFocused()
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByText('nicht doppelt angelegt')).toBeVisible()
  await page.getByRole('button', { name: 'Kündigung senden' }).click()
  await expect(page.getByRole('heading', { name: 'Kündigung eingegangen' })).toBeVisible()
  expect(keys[1]).toBe(keys[2])
})

test('application: "Ohne weitere Personen weiter", the IBAN is grouped, checked on leaving and sent without spaces', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /formulare/beitritt': forms,
    'POST /antraege': (route: Route, body: Record<string, unknown>) => {
      sent = body
      return route.fulfill({ status: 202, json: { status: 'eingegangen' } })
    },
  })
  await page.goto('/beitritt')
  for (const [l, v] of [['Vorname', 'Max'], ['Nachname', 'Muster'], ['Straße und Hausnummer', 'Hauptstr. 1'], ['PLZ', '97276'], ['Ort', 'Margetshöchheim'], ['E-Mail', 'max@example.org']])
    await page.getByLabel(l).fill(v)
  await expect(page.getByLabel('PLZ')).toHaveAttribute('inputmode', 'numeric')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Max Muster, Hauptstr. 1, 97276 Margetshöchheim, max@example.org')).toBeVisible()
  await page.getByRole('button', { name: 'Ohne weitere Personen weiter' }).click()
  await expect(page.getByText('Keine weiteren Personen')).toBeVisible()
  await expect(page.getByLabel('Kontoinhaber')).toHaveValue('Max Muster')
  await page.getByLabel('IBAN').fill('de8937040044')
  await expect(page.getByLabel('IBAN')).toHaveValue('DE89 3704 0044')
  await page.getByLabel('IBAN').press('Tab')
  await expect(page.getByText('Eine deutsche IBAN hat 22 Stellen. Es fehlen 10.')).toBeVisible()
  await page.getByLabel('IBAN').fill('de89370400440532013000')
  await expect(page.getByLabel('IBAN')).toHaveValue('DE89 3704 0044 0532 0130 00')
  await expect(page.getByText('Es fehlen')).toHaveCount(0)
  await page.getByLabel('Ich erteile das SEPA-Lastschriftmandat.').check()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Max Muster, DE** **** **** **** 3000, Mandat erteilt')).toBeVisible()
  expect(await page.content()).not.toContain('0532 0130')
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Antrag verbindlich senden' }).click()
  await expect(page.getByRole('heading', { name: 'Antrag eingegangen' })).toBeVisible()
  expect(sent).toMatchObject({ iban: 'DE89370400440532013000', kontoinhaber: 'Max Muster', angehoerige: [], vorname: 'Max', plz: '97276', eintritt_wunsch: '' })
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
