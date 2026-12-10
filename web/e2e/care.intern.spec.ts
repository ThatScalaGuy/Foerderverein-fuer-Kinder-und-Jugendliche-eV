import { test, expect, type Route } from '@playwright/test'
import { mockApi, me, loadErrorRetry, noSideScroll, dialog, noPricing } from './mock'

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
    zeiten_je_tag: { mo: times, tu: times, we: times, th: times, fr: ['13:00'] }, essenstage: ['mo', 'tu', 'we', 'th'], schliesstage: [], hausaufgaben_tage: [], preise: noPricing,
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
  await page.getByRole('button', { name: 'Plan ändern …' }).click()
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
      zeiten_je_tag: { mo: times, tu: times, we: times, th: times, fr: ['13:00'] }, essenstage: ['mo'], schliesstage: [], hausaufgaben_tage: [], preise: noPricing, erinnerung: { zielgruppe: '', tage_vorher: 0 },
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
  ['team', ['betreuung-team'], ['Heute', 'Tagesliste', 'Essensmengen', 'Belegung', 'Buchungen'], ['Einstellungen', 'Rundmail', 'Texte', 'Status', 'Tarife']],
  ['lead', ['betreuung-leitung'], ['Heute', 'Tagesliste', 'Rundmail', 'Texte'], ['Status', 'Tarife']],
  ['ops', ['betreuung-team', 'betreuung-betrieb'], ['Heute', 'Status', 'Tarife'], ['Einstellungen', 'Rundmail', 'Texte']],
] as const) {
  test(`sidebar shows only what the ${who} may use`, async ({ page }) => {
    await mockApi(page, {
      'GET /internal/me': me([...rollen]), 'GET /internal/today': today,
      'GET /internal/lunch/school-years': [year], 'GET /internal/holiday/periods': [holiday],
      'GET /internal/lunch/school-years/2027-28/registrations': regs,
    })
    await page.goto('/internal/')
    const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(nav.getByText('Schuljahr 2027/28 · wechseln')).toBeVisible()
    await expect(nav.getByText('Sommerferien 2027 · wechseln')).toBeVisible()
    for (const l of seen) await expect(nav.getByRole('link', { name: l, exact: true })).toBeVisible()
    for (const l of hidden) await expect(nav.getByRole('link', { name: l, exact: true })).toHaveCount(0)
    await expect(nav.getByRole('link', { name: 'Einstellungen', exact: true })).toHaveCount(who === 'lead' ? 2 : 0)
    await expect(nav.getByRole('list', { name: 'Betrieb' })).toHaveCount(hidden.includes('Status') ? 0 : 1)
  })
}

test('sidebar: the year in the address wins and stays chosen in this tab; the counter follows it', async ({ page }) => {
  const old = { ...year, id: 'y0', kennung: '2026-27', bezeichnung: 'Schuljahr 2026/27', beginn: '2026-09-14', ende: '2027-07-30' }
  await mockApi(page, {
    'GET /internal/me': lead, 'GET /internal/today': today,
    'GET /internal/lunch/school-years': [old, year], 'GET /internal/holiday/periods': [],
    'GET /internal/lunch/school-years/2026-27': old,
    'GET /internal/lunch/school-years/2026-27/registrations': [regs[0]],
    'GET /internal/lunch/school-years/2027-28/registrations': regs,
  })
  await page.goto('/internal/')
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  // 2026/27 runs today, so it is the default.
  await expect(nav.getByText('Schuljahr 2026/27 · wechseln')).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Anmeldungen 1 offen' })).toBeVisible()
  await page.goto('/internal/lunch/2027-28/registrations?status=eingegangen')
  await expect(nav.getByText('Schuljahr 2027/28 · wechseln')).toBeVisible()
  await expect(nav.getByRole('link', { name: /^Anmeldungen/ })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Anmeldungen 3 offen' })).toBeVisible()
  await page.goto('/internal/')
  await expect(nav.getByText('Schuljahr 2027/28 · wechseln')).toBeVisible()
  await expect(nav.getByRole('link', { name: /^Anmeldungen/ })).toHaveAttribute('href', '/internal/lunch/2027-28/registrations')
  // Without a period the group links to the list of all periods.
  await expect(nav.getByRole('link', { name: 'Zeiträume', exact: true })).toBeVisible()
})

test('a load error can be retried with one click', async ({ page }) => {
  await loadErrorRetry(page, { 'GET /internal/me': lead, 'GET /internal/today': today }, 'GET /internal/today', '/internal/', 'Heute')
})

const year = {
  id: 'y1', kennung: '2027-28', bezeichnung: 'Schuljahr 2027/28', status: 'offen', hinweis: '', beginn: '2027-09-14', ende: '2028-07-30',
  zeiten_je_tag: { mo: ['13:00', '14:00'], tu: ['14:00'] }, essenstage: ['mo', 'tu'], schliesstage: [], hausaufgaben_tage: [], preise: noPricing, erinnerung: { zielgruppe: '', tage_vorher: 0 },
}
const reg = (id: string, vorname: string, nachname: string, status: string) => ({
  id, vorname, nachname, klasse: '2b', kontakt: 'Eltern', email: 'e@example.org', telefon: '0931 1', status, beginn: '2027-09-14', eingang: '2027-06-01T08:00:00Z',
  aktueller_plan: { gueltig_ab: '2027-09-14', wochenplan: { mo: { ende: '14:00', essen: 'vegetarisch' } } },
})
const regs = [reg('r1', 'Mia', 'Muster', 'eingegangen'), reg('r2', 'Ben', 'Klein', 'eingegangen'), reg('r3', 'Eva', 'Alt', 'uebernommen')]
const regDetail = {
  id: 'r1', status: 'eingegangen', beginn: '2027-09-14', beendet_zum: '', quelle: 'formular', eingang: '2027-06-01T08:00:00Z', schuljahr: year,
  kind: { vorname: 'Mia', nachname: 'Muster', klasse: '2b' }, kontakte: [{ name: 'Eltern', telefon: '0931 1', email: 'e@example.org' }], bemerkung: '', plaene: [],
}

test('registrations: search filters while typing, filters stay in the address and survive the way back', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2027-28': year,
    'GET /internal/lunch/school-years/2027-28/registrations': regs,
    'GET /internal/lunch/registrations/r1': regDetail,
  })
  await page.goto('/internal/lunch/2027-28/registrations')
  // "Eingegangen" is preset because there are new ones.
  await expect(page.getByRole('radio', { name: /Eingegangen/ })).toBeChecked()
  await expect(page.getByRole('link', { name: 'Muster, Mia' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alt, Eva' })).toHaveCount(0)
  await page.getByRole('radio', { name: /Alle/ }).check()
  await expect(page.getByRole('link', { name: 'Alt, Eva' })).toBeVisible()
  await page.getByLabel('Kind suchen').fill('mu')
  await expect(page.getByRole('link', { name: 'Klein, Ben' })).toHaveCount(0)
  await expect(page).toHaveURL(/status=alle/)
  await expect(page).toHaveURL(/suche=mu/)
  await page.getByRole('button', { name: /Eingang/ }).click()
  await expect(page).toHaveURL(/sortierung=eingang/)
  await expect(page.getByRole('link', { name: 'Export (.xlsx)' })).toHaveAttribute('href', /kind=mu/)
  // The whole row is a link.
  await page.getByRole('row').filter({ hasText: 'Muster, Mia' }).getByRole('cell', { name: '2b' }).click({ force: true })
  await expect(page).toHaveURL(/\/registrations\/r1$/)
  await page.goBack()
  await expect(page.getByLabel('Kind suchen')).toHaveValue('mu')
  await expect(page.getByRole('radio', { name: /Alle/ })).toBeChecked()
  await expect(page.getByRole('link', { name: 'Muster, Mia' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Klein, Ben' })).toHaveCount(0)
})

test('registrations on a phone: rows are cards without side scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2027-28': year,
    'GET /internal/lunch/school-years/2027-28/registrations': regs,
  })
  await page.goto('/internal/lunch/2027-28/registrations')
  await expect(page.getByRole('link', { name: 'Muster, Mia' })).toBeVisible()
  await expect(page.locator('table.list tbody tr').first()).toHaveCSS('display', 'block')
  await noSideScroll(page)
})

const booking = (id: string, nachname: string, extra: Record<string, unknown> = {}) => ({
  id, buchungsnummer: `B-${id}`, vorname: 'Ben', nachname, klasse: '2a', kontakt: 'Eltern', email: 'e@example.org', telefon: '1', quelle: 'formular',
  plaetze: [{ id: `p${id}`, tag: 'd1', datum: '2027-08-02', ende: '12:00', status: 'belegt' }], moegliche_doppelbuchung: false, eingang: '2027-06-01T08:00:00Z', ...extra,
})

test('holiday bookings: chips, search by number, selection bar names how many mails go out', async ({ page }) => {
  let cancelled: unknown = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/holiday/periods/sommer/bookings': [booking('1', 'Alt'), booking('2', 'Doppel', { moegliche_doppelbuchung: true }), booking('3', 'Neu', { unbestaetigt: true })],
    'POST /internal/holiday/bulk-cancel': (route: Route, body: unknown) => ((cancelled = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/holiday/sommer/bookings')
  await page.getByRole('radio', { name: /Mögliche Doppelbuchung/ }).check()
  await expect(page.getByRole('link', { name: 'Doppel, Ben' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alt, Ben' })).toHaveCount(0)
  await page.getByRole('radio', { name: /Alle/ }).check()
  await page.getByLabel('Kind oder Nummer').fill('b-3')
  await expect(page.getByRole('link', { name: 'Neu, Ben' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alt, Ben' })).toHaveCount(0)
  await page.getByLabel('Kind oder Nummer').fill('')
  await page.getByLabel('Alt, Ben auswählen').check()
  await page.getByLabel('Doppel, Ben auswählen').check()
  const bar = page.getByRole('region', { name: 'Auswahl' })
  await expect(bar).toContainText('2 ausgewählt')
  await bar.getByRole('button', { name: /Stornieren/ }).click()
  const ask = dialog(page, 'Buchungen stornieren?')
  await expect(ask).toContainText('2 Buchungen vollständig stornieren? Alle Tage werden frei, jede Familie erhält eine Mail.')
  await ask.getByRole('button', { name: 'Buchungen stornieren' }).click()
  await expect.poll(() => cancelled).toEqual({ buchungen: ['1', '2'] })
  await expect(bar).toHaveCount(0)
})

test('a new holiday period is created in a dialog and opens its page', async ({ page }) => {
  let created: unknown = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods': [holiday],
    'GET /internal/holiday/periods/ostern-2028': { ...holiday, id: 'p2', kennung: 'ostern-2028', bezeichnung: 'Osterferien 2028', status: 'entwurf', tage: [] },
    'GET /internal/mailings/audiences': [],
    'POST /internal/holiday/periods': (route: Route, body: unknown) => ((created = body), route.fulfill({ status: 201, json: { ...holiday, kennung: 'ostern-2028' } })),
  })
  await page.goto('/internal/holiday')
  await page.getByRole('button', { name: 'Neuer Zeitraum' }).click()
  const d = dialog(page, 'Neuer Zeitraum')
  await d.getByLabel('Kennung').fill('ostern-2028')
  await d.getByLabel('Bezeichnung').fill('Osterferien 2028')
  await d.getByRole('button', { name: 'Zeitraum anlegen' }).click()
  await expect(page).toHaveURL(/\/internal\/holiday\/ostern-2028$/)
  expect(created).toEqual({ kennung: 'ostern-2028', bezeichnung: 'Osterferien 2028' })
})

test('Heute: new registrations of a year that has not begun, next holiday day list in 1 click (K7)', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/today': { datum: '2027-03-01', naechste_ferientage: [{ id: 'd1', datum: '2027-08-02', zeitraum: 'Sommerferien 2027', kapazitaet: 10, gebucht: 10 }] },
    'GET /internal/lunch/school-years': [year, { ...year, id: 'y9', kennung: '2025-26', bezeichnung: 'Schuljahr 2025/26', status: 'archiviert' }],
    'GET /internal/lunch/school-years/2027-28/registrations': regs.slice(0, 2),
    'GET /internal/holiday/periods': [holiday],
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/holiday/day-list': { datum: '2027-08-02', zeitraum: 'Sommerferien 2027', kapazitaet: 10, gebucht: 10, frei: 0, erstellt: '2027-07-01T08:00:00Z', teilnehmer: [] },
  })
  await page.goto('/internal/')
  const fresh = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Neue Anmeldungen' }) })
  await expect(fresh).toContainText('2 in Schuljahr 2027/28')
  await expect(fresh).not.toContainText('2025/26')
  await expect(fresh.getByRole('link', { name: /Prüfen/ })).toHaveAttribute('href', '/internal/lunch/2027-28/registrations?status=eingegangen')
  await expect(page.getByRole('link', { name: 'Anmeldung erfassen' })).toHaveAttribute('href', '/internal/lunch/2027-28/registrations/new')
  await expect(page.getByRole('link', { name: 'Ferienbuchung erfassen' })).toHaveAttribute('href', '/internal/holiday/sommer/bookings/new')
  await expect(page.getByText('voll', { exact: true })).toBeVisible()
  const next = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Nächster Ferientag' }) })
  await next.getByRole('link', { name: /Tagesliste/ }).click()
  await expect(page).toHaveURL(/\/internal\/holiday\/sommer\/day\/2027-08-02$/)
})

test('header search finds children in lunch and holiday care and opens the hit', async ({ page }) => {
  const asked: string[] = []
  const log = (json: unknown) => (route: Route) => (asked.push(new URL(route.request().url()).pathname + new URL(route.request().url()).search), route.fulfill({ json }))
  await mockApi(page, {
    'GET /internal/me': lead, 'GET /internal/today': today,
    'GET /internal/lunch/school-years': [year], 'GET /internal/holiday/periods': [holiday],
    'GET /internal/lunch/school-years/2027-28/registrations': log([regs[0]]),
    'GET /internal/holiday/periods/sommer/bookings': log([booking('7', 'Muster')]),
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/holiday/bookings/7': { id: '7' },
  })
  await page.goto('/internal/')
  await expect(page.getByRole('navigation', { name: 'Hauptmenü' }).getByText('Sommerferien 2027 · wechseln')).toBeVisible()
  asked.length = 0
  const box = page.getByRole('combobox', { name: 'Kinder suchen' })
  await box.click()
  await box.pressSequentially('mu')
  const hits = page.getByRole('listbox', { name: 'Treffer: Kinder suchen' })
  await expect(hits.getByRole('option', { name: /Muster, Mia/ })).toContainText('Mittag · 2b')
  await expect(hits.getByRole('option', { name: /Muster, Ben/ })).toContainText('Ferien · Nr. B-7')
  expect(asked.sort()).toEqual(['/api/v1/internal/holiday/periods/sommer/bookings?kind=mu', '/api/v1/internal/lunch/school-years/2027-28/registrations?kind=mu'])
  await hits.getByRole('option', { name: /Muster, Ben/ }).click()
  await expect(page).toHaveURL(/\/internal\/holiday\/sommer\/bookings\/7$/)
})

test('bulk accept: one call per registration, a refusal does not stop the rest, the result names who failed', async ({ page }) => {
  const three = [...regs.slice(0, 2), reg('r4', 'Tom', 'Tau', 'eingegangen')]
  const accepted: string[] = []
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2027-28': year,
    'GET /internal/lunch/school-years/2027-28/registrations': three,
    'POST /internal/lunch/registrations/r1/accept': (route: Route) => (accepted.push('r1'), route.fulfill({ status: 204 })),
    'POST /internal/lunch/registrations/r2/accept': (route: Route) => route.fulfill({ status: 409, json: { fehler: 'konflikt', meldung: 'Die Anmeldung ist schon entschieden.' } }),
    'POST /internal/lunch/registrations/r4/accept': (route: Route) => (accepted.push('r4'), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/lunch/2027-28/registrations')
  for (const n of ['Muster, Mia', 'Klein, Ben', 'Tau, Tom']) await page.getByLabel(`${n} auswählen`).check()
  const bar = page.getByRole('region', { name: 'Auswahl' })
  await expect(bar).toContainText('3 ausgewählt')
  await bar.getByRole('button', { name: 'Übernehmen' }).click()
  const ask = dialog(page, 'Anmeldungen übernehmen?')
  await expect(ask).toContainText('3 Anmeldungen übernehmen? Jede Familie erhält eine Mail, also 3 Mails.')
  await ask.getByRole('button', { name: '3 übernehmen' }).click()
  const result = page.locator('.bulk-result')
  await expect(result).toContainText('2 übernommen. 1 nicht:')
  await expect(result).toContainText('Klein, Ben: Die Anmeldung ist schon entschieden.')
  expect(accepted).toEqual(['r1', 'r4'])
  // The failed row stays chosen.
  await expect(page.getByLabel('Klein, Ben auswählen')).toBeChecked()
  await expect(bar).toContainText('1 ausgewählt')
})

test('K5: 12 new registrations are accepted from the start page in 4 clicks', async ({ page }) => {
  const twelve = Array.from({ length: 12 }, (_, i) => reg(`n${i}`, `Kind${i}`, `Neu${String(i).padStart(2, '0')}`, 'eingegangen'))
  let calls = 0
  await mockApi(page, {
    'GET /internal/me': lead, 'GET /internal/today': today,
    'GET /internal/lunch/school-years': [year], 'GET /internal/holiday/periods': [],
    'GET /internal/lunch/school-years/2027-28': year,
    'GET /internal/lunch/school-years/2027-28/registrations': [...twelve, regs[2]],
    ...Object.fromEntries(twelve.map((r) => [`POST /internal/lunch/registrations/${r.id}/accept`, (route: Route) => (calls++, route.fulfill({ status: 204 }))])),
  })
  await page.goto('/internal/')
  await page.getByRole('navigation', { name: 'Hauptmenü' }).getByRole('link', { name: /^Anmeldungen/ }).click() // 1
  await page.getByLabel('Alle auswählen').check() // 2
  await page.getByRole('region', { name: 'Auswahl' }).getByRole('button', { name: 'Übernehmen' }).click() // 3
  const ask = dialog(page, 'Anmeldungen übernehmen?')
  await expect(ask).toContainText('12 Anmeldungen übernehmen? Jede Familie erhält eine Mail, also 12 Mails.')
  await ask.getByRole('button', { name: '12 übernehmen' }).click() // 4
  await expect(page.locator('.bulk-result')).toContainText('12 übernommen.')
  expect(calls).toBe(12)
})

test('registration detail: accept is the main action in view; ending care is a dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  let ended: unknown = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/registrations/r1': regDetail,
    'GET /internal/lunch/registrations/r3': { ...regDetail, id: 'r3', status: 'uebernommen' },
    'POST /internal/lunch/registrations/r3/end': (route: Route, body: unknown) => ((ended = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/lunch/2027-28/registrations/r1')
  await expect(page.getByRole('button', { name: 'Übernehmen' })).toBeInViewport()
  await page.goto('/internal/lunch/2027-28/registrations/r3')
  await page.getByRole('button', { name: 'Betreuung beenden …' }).click()
  const d = dialog(page, 'Betreuung beenden')
  await d.getByLabel('Letzter Betreuungstag').fill('2028-01-31')
  await d.getByRole('button', { name: 'Abbrechen' }).click()
  // Opened again, the dialog shows what will be sent, not the text typed before.
  await page.getByRole('button', { name: 'Betreuung beenden …' }).click()
  await expect(d.getByLabel('Letzter Betreuungstag')).not.toHaveValue('2028-01-31')
  await d.getByLabel('Letzter Betreuungstag').fill('2027-12-22')
  await d.getByRole('button', { name: 'Betreuung beenden' }).click()
  await expect(page.getByText('Ende gespeichert.')).toBeVisible()
  expect(ended).toEqual({ letzter_tag: '2027-12-22' })
})

test('school year editors: end times and closing days are added and removed one by one', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2027-28': { ...year, schliesstage: ['2027-10-04'] },
    'GET /internal/mailings/audiences': [],
    'PATCH /internal/lunch/school-years/y1': (route: Route, body: Record<string, unknown>) => ((sent = body), route.fulfill({ json: year })),
  })
  await page.goto('/internal/lunch/2027-28')
  await page.getByRole('button', { name: '13:00 am Montag entfernen' }).click()
  await page.getByLabel('Endzeit Dienstag').fill('16:00')
  await page.getByRole('button', { name: 'Endzeit am Dienstag hinzufügen' }).click()
  await expect(page.getByRole('list', { name: 'Endzeiten Dienstag' })).toContainText('16:00')
  await page.getByLabel('Schließtag', { exact: true }).fill('2027-11-02')
  await page.getByRole('button', { name: 'Schließtag hinzufügen' }).click()
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByText('Gespeichert.')).toBeVisible()
  expect(sent).toMatchObject({ zeiten_je_tag: { mo: ['14:00'], tu: ['14:00', '16:00'] }, schliesstage: ['2027-10-04', '2027-11-02'] })
})

test('status change asks first', async ({ page }) => {
  let status: unknown = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/lunch/school-years/2027-28': { ...year, status: 'geschlossen' },
    'GET /internal/mailings/audiences': [],
    'POST /internal/lunch/school-years/y1/status': (route: Route, body: unknown) => ((status = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/lunch/2027-28')
  await page.getByRole('button', { name: 'Archivieren' }).click()
  const ask = dialog(page, 'Archivieren?')
  await expect(ask).toContainText('nur noch lesbar')
  await ask.getByRole('button', { name: 'Archivieren' }).click()
  await expect.poll(() => status).toEqual({ status: 'archiviert' })
})

test('holiday days are created from a date range, weekdays only', async ({ page }) => {
  let days: unknown = null
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/periods/sommer': holiday,
    'GET /internal/mailings/audiences': [],
    'PUT /internal/holiday/periods/p1/days': (route: Route, body: unknown) => ((days = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/holiday/sommer')
  await page.getByLabel('Von', { exact: true }).fill('2027-08-02')
  await page.getByLabel('Bis', { exact: true }).fill('2027-08-09')
  await page.getByLabel('Plätze je Tag').fill('12')
  await page.getByRole('button', { name: 'Tage hinzufügen' }).click()
  await page.getByRole('button', { name: 'Tage speichern' }).click()
  await expect(page.getByText('Tage gespeichert.')).toBeVisible()
  expect((days as { datum: string; kapazitaet: number }[]).map((d) => `${d.datum}/${d.kapazitaet}`)).toEqual([
    '2027-08-02/10', '2027-08-03/12', '2027-08-04/12', '2027-08-05/12', '2027-08-06/12', '2027-08-09/12',
  ])
})

test('booking detail: move a day in a dialog that knows the day', async ({ page }) => {
  let moved: unknown = null
  const p2 = { ...holiday, zeiten: ['12:00', '14:00'], tage: [...holiday.tage, { id: 'd2', datum: '2027-08-03', kapazitaet: 10, frei: 4, zeiten: ['12:00'], gebucht: 6 }] }
  await mockApi(page, {
    'GET /internal/me': lead,
    'GET /internal/holiday/bookings/7': {
      id: '7', buchungsnummer: 'B-7', quelle: 'formular', eingang: '2027-06-01T08:00:00Z', zeitraum: p2,
      kind: { vorname: 'Ben', nachname: 'Muster', klasse: '2a' }, kontakte: [{ name: 'Eltern', telefon: '1', email: 'e@example.org' }], bemerkung: '',
      plaetze: [{ id: 'x1', tag: 'd1', datum: '2027-08-02', ende: '12:00', status: 'belegt' }],
    },
    'POST /internal/holiday/bookings/7/move': (route: Route, body: unknown) => ((moved = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/holiday/sommer/bookings/7')
  await page.getByRole('button', { name: /^Umbuchen/ }).click()
  const d = dialog(page, 'Umbuchen')
  await d.getByLabel('Nach Tag').selectOption('d2')
  await d.getByRole('button', { name: 'Umbuchen' }).click()
  await expect(page.getByText('Umgebucht. Die Familie erhält eine Mail.')).toBeVisible()
  expect(moved).toEqual({ von: 'd1', nach: 'd2', ende: '12:00' })
})

test('Betrieb sets the tariffs of a school year; amounts are typed in euro', async ({ page }) => {
  let sent: Record<string, unknown> | null = null
  await mockApi(page, {
    'GET /internal/me': me(['betreuung-betrieb']),
    'GET /internal/lunch/school-years': [year],
    'PUT /internal/lunch/school-years/y1/pricing': (route: Route, body: Record<string, unknown>) => {
      sent = body
      return route.fulfill({ json: { ...year, preise: body } })
    },
  })
  await page.goto('/internal/ops/tariffs')
  await expect(page.getByRole('heading', { level: 1, name: 'Tarife Mittagsbetreuung' })).toBeVisible()
  await expect(page.getByLabel('Lange Tage enden nach')).toHaveValue('14:00')
  await page.getByLabel('Aufpreis Nichtmitglieder (Euro im Monat)').fill('2')
  await page.getByLabel('Essen je Essenstag (Euro im Monat)').fill('25,00')
  await page.getByRole('button', { name: 'Tarif hinzufügen' }).click()
  await page.getByLabel('Name').fill('Vario')
  await page.getByLabel('davon lange Tage').fill('2')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Betrag wie 95,00')).toBeVisible()
  expect(sent).toBeNull()
  await page.getByLabel(/^Euro im Monat/).fill('95,50')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Tarife gespeichert.')).toBeVisible()
  expect(sent).toEqual({ kurz_bis: '14:00', aufpreis_nichtmitglied_cent: 200, essen_je_tag_cent: 2500, tarife: [{ name: 'Vario', tage: 5, lange_tage: 2, preis_cent: 9550 }] })
  await expect(page.getByText('Gespeichert: Vario 95,50 €')).toBeVisible()
})
