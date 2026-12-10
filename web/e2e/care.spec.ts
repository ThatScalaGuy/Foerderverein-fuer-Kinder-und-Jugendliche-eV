import { test, expect, type Route } from '@playwright/test'
import { mockApi, noSideScroll, text, me, phoneNav } from './mock'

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
  await page.getByRole('radio', { name: '16:00' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await fillChild(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await noSideScroll(page)
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()

  await expect(page.getByText('Nicht gebucht.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /03\.08\.2027/ })).toBeDisabled()
  // Child, contact and consent stay: 2 clicks to book again (K2a).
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
    'POST /ferien/sommer/buchungen': (route: import('@playwright/test').Route, body: { vorgang: string; tage: unknown }) => {
      keys.push(body.vorgang)
      expect(body.tage).toEqual([{ tag: 'd1', ende: '12:00' }])
      if (keys.length === 1) return route.abort('failed')
      return route.fulfill({ status: 201, json: { buchungsnummer: 'F-ABCD-1234', tage: ['2027-08-02'] } })
    },
  })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('radio', { name: '12:00' }).click()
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

const week = [
  { id: 'w1', datum: '2027-08-02', kapazitaet: 10, frei: 3, zeiten: ['12:00', '14:00', '16:00'] },
  { id: 'w2', datum: '2027-08-03', kapazitaet: 10, frei: 1, zeiten: ['12:00', '14:00', '16:00'] },
  { id: 'w3', datum: '2027-08-04', kapazitaet: 10, frei: 0, zeiten: ['12:00', '14:00', '16:00'] },
  { id: 'w4', datum: '2027-08-05', kapazitaet: 10, frei: 5, zeiten: ['12:00', '14:00', '16:00'] },
  { id: 'w5', datum: '2027-08-06', kapazitaet: 10, frei: 5, zeiten: ['12:00', '14:00', '16:00'] },
  { id: 'w6', datum: '2027-08-09', kapazitaet: 10, frei: 8, zeiten: ['12:00'] },
]

test('holiday: "Ganze Woche" takes only free days, the bar counts them, 7 clicks to book (K2)', async ({ page }) => {
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /ferien/sommer': { ...period, zeiten: ['12:00', '14:00', '16:00'], bestaetigung_per_link: true },
    'GET /ferien/sommer/tage': week,
    'POST /ferien/sommer/buchungen': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return route.fulfill({ status: 201, json: { buchungsnummer: 'F-1', tage: [], vorlaeufig: true, bestaetigen_bis: '2027-07-03T10:00:00Z' } })
    },
  })
  await page.goto('/ferien/sommer')
  await expect(page.getByText('Noch kein Tag gewählt')).toBeVisible()
  let clicks = 0
  const click = async (l: import('@playwright/test').Locator) => {
    clicks++
    await l.click()
  }
  await click(page.getByRole('button', { name: 'Ganze Woche 02.08. bis 06.08.' }))
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(4)
  await expect(page.getByRole('checkbox', { name: /04\.08\.2027/ })).not.toBeChecked()
  await expect(page.getByText('4 Tage gewählt · Abholung fehlt')).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await click(page.getByRole('radio', { name: '16:00' }))
  await expect(page.getByText('4 Tage gewählt · Abholung 16:00')).toBeVisible()
  await noSideScroll(page)
  await click(page.getByRole('button', { name: 'Weiter' }))
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await click(page.getByRole('button', { name: 'Weiter' }))
  await page.getByLabel('Name').fill('Eva Muster')
  await page.getByLabel('Telefon').fill('0931 1234')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await click(page.getByRole('button', { name: 'Weiter' }))
  await expect(page.getByText('Die Plätze sind erst mit Ihrem Klick auf den Link darin gebucht.')).toBeVisible()
  await click(page.getByLabel('Ich habe die Datenschutzhinweise gelesen.'))
  await click(page.getByRole('button', { name: 'Verbindlich buchen' }))
  await expect(page.getByRole('heading', { name: 'Bitte bestätigen' })).toBeVisible()
  expect(clicks).toBe(7)
  expect(sent[0].tage).toEqual(['w1', 'w2', 'w4', 'w5'].map((tag) => ({ tag, ende: '16:00' })))
  expect(sent[0]).toMatchObject({ kind: { vorname: 'Mia' }, kontakte: [{ name: 'Eva Muster', telefon: '0931 1234', email: 'eva@example.org' }], datenschutz_fassung: 1 })
})

test('holiday: a chosen day that gets full is taken out after 60 seconds', async ({ page }) => {
  await page.clock.install()
  let calls = 0
  await mockApi(page, {
    'GET /ferien/sommer': period,
    'GET /ferien/sommer/tage': (route: Route) => route.fulfill({ json: calls++ === 0 ? days : [days[0], { ...days[1], frei: 0 }] }),
  })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('checkbox', { name: /03\.08\.2027/ }).check()
  await page.getByRole('radio', { name: '12:00' }).click()
  await expect(page.getByText('2 Tage gewählt · Abholung 12:00')).toBeVisible()
  await page.clock.runFor(61_000)
  await expect(page.getByText('Di 03.08. ist inzwischen voll und wurde aus Ihrer Auswahl genommen.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /03\.08\.2027/ })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: /03\.08\.2027/ })).toBeDisabled()
  await expect(page.getByText('1 Tag gewählt · Abholung 12:00')).toBeVisible()
  expect(calls).toBe(2)
})

test('holiday: a day that got full before the last section sends the parent back to the days', async ({ page }) => {
  let calls = 0
  await mockApi(page, {
    'GET /ferien/sommer': period,
    'GET /ferien/sommer/tage': (route: Route) => route.fulfill({ json: calls++ === 0 ? days : [days[0], { ...days[1], frei: 0 }] }),
  })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('checkbox', { name: /03\.08\.2027/ }).check()
  await page.getByRole('radio', { name: '12:00' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await fillChild(page)
  await expect(page.getByText('Di 03.08. ist inzwischen voll und wurde aus Ihrer Auswahl genommen.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /03\.08\.2027/ })).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Verbindlich buchen' })).toHaveCount(0)
  await expect(page.getByText('1 Tag gewählt · Abholung 12:00')).toBeVisible()
})

test('holiday: "Weiteres Kind buchen" keeps days and contact and sends a new request key', async ({ page }) => {
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /ferien/sommer': period,
    'GET /ferien/sommer/tage': days,
    'POST /ferien/sommer/buchungen': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return route.fulfill({ status: 201, json: { buchungsnummer: `F-${sent.length}`, tage: ['2027-08-02'] } })
    },
  })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('radio', { name: '16:00' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await fillChild(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()
  await expect(page.getByText('F-1')).toBeVisible()
  await page.getByRole('button', { name: 'Weiteres Kind buchen' }).click()
  await page.getByLabel('Vorname').fill('Ben')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich buchen' }).click()
  await expect(page.getByText('F-2')).toBeVisible()
  expect(sent[1].vorgang).not.toEqual(sent[0].vorgang)
  expect(sent[1]).toMatchObject({ kind: { vorname: 'Ben', klasse: '2b' }, kontakte: sent[0].kontakte, tage: [{ tag: 'd1', ende: '16:00' }] })
})

test('/ferien goes to the form when exactly one period is open', async ({ page }) => {
  await mockApi(page, { 'GET /ferien': { offen: [period], demnaechst: [] }, 'GET /ferien/sommer': period, 'GET /ferien/sommer/tage': days })
  await page.goto('/ferien')
  await expect(page).toHaveURL(/\/ferien\/sommer$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sommerferien 2027' })).toBeVisible()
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

const year = {
  id: 'y1', kennung: '2027', bezeichnung: 'Schuljahr 2027/28', status: 'offen', hinweis: '', offen: true, beginn: '2027-09-14', ende: '2028-07-30',
  zeiten: { mo: ['13:00', '14:00', '16:00'], tu: ['13:00', '14:00', '16:00'], we: ['13:00', '14:00', '16:00'], th: ['13:00', '14:00', '16:00'], fr: ['13:00', '14:00'] },
  essenstage: ['mo', 'tu', 'we', 'th'], datenschutz: text('privacy', 'Hinweise'),
  hausaufgaben_tage: [] as string[], preise: { tarife: [] as object[], kurz_bis: '', aufpreis_nichtmitglied_cent: 0, essen_je_tag_cent: 0 },
}
const veg = { ende: '14:00', essen: 'vegetarisch' }

/** lunchMock answers the year and stores each sent registration. */
async function lunchMock(page: import('@playwright/test').Page, y: object = year, answer?: (route: Route, body: Record<string, unknown>) => unknown) {
  const sent: Record<string, unknown>[] = []
  await mockApi(page, {
    'GET /mittag/2027': y,
    'POST /mittag/2027/anmeldungen': (route: Route, body: Record<string, unknown>) => {
      sent.push(body)
      return answer?.(route, body) ?? route.fulfill({ status: 201, json: { id: 'r1' } })
    },
  })
  await page.goto('/mittag/2027')
  await expect(page.getByRole('heading', { level: 1, name: 'Schuljahr 2027/28' })).toBeVisible()
  return sent
}

const weiter = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Weiter', exact: true })

/** childAndContact fills the sections "Kind" and "Kontakt": 6 fields, 2 clicks. */
async function childAndContact(page: import('@playwright/test').Page) {
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await weiter(page).click()
  await page.getByLabel('Name').fill('Eva Muster')
  await page.getByLabel('Telefon').fill('0931 1234')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await weiter(page).click()
}

test('lunch: "Mo bis Do", "14:00" and "vegetarisch" send the plan in 9 clicks (K1)', async ({ page }) => {
  const sent = await lunchMock(page)
  // Nothing is chosen before a click.
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  let clicks = 0
  const click = async (l: import('@playwright/test').Locator) => {
    clicks++
    await l.click()
  }
  await click(page.getByRole('button', { name: 'Mo bis Do' }))
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await click(page.getByRole('radio', { name: '14:00' }))
  await click(weiter(page))
  await expect(page.getByText('Mo, Di, Mi, Do bis 14:00, ab 14.09.2027')).toBeVisible()
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await click(page.getByRole('radio', { name: 'vegetarisch', exact: true }))
  await click(weiter(page))
  await expect(page.getByText('Mo, Di, Mi, Do: vegetarisch')).toBeVisible()
  await page.getByLabel('Vorname').fill('Mia')
  await page.getByLabel('Nachname').fill('Muster')
  await page.getByLabel('Klasse').fill('2b')
  await click(weiter(page))
  await page.getByLabel('Name').fill('Eva Muster')
  await page.getByLabel('Telefon').fill('0931 1234')
  await page.getByLabel('E-Mail').fill('eva@example.org')
  await click(weiter(page))
  await click(page.getByLabel('Ich habe die Datenschutzhinweise gelesen.'))
  await noSideScroll(page)
  await click(page.getByRole('button', { name: 'Verbindlich anmelden' }))
  await expect(page.getByRole('heading', { name: 'Anmeldung eingegangen' })).toBeVisible()
  expect(clicks).toBe(9)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({
    beginn: '2027-09-14', datenschutz_fassung: 1, kind: { vorname: 'Mia', nachname: 'Muster', klasse: '2b' },
    kontakte: [{ name: 'Eva Muster', telefon: '0931 1234', email: 'eva@example.org' }], bemerkung: '',
  })
  expect(sent[0].wochenplan).toEqual({ mo: veg, tu: veg, we: veg, th: veg })
  expect(sent[0].vorgang).toBeTruthy()
})

test('lunch: a time Friday does not offer asks for a choice for Friday; Friday sends "kein"', async ({ page }) => {
  const sent = await lunchMock(page)
  await page.getByRole('button', { name: 'Alle Tage' }).click()
  await page.getByRole('radio', { name: '16:00' }).click()
  await expect(page.getByText('Am Freitag gibt es 16:00 nicht.')).toBeVisible()
  await weiter(page).click()
  // Still section 1: the meals are not open, Friday shows what is missing.
  await expect(page.getByRole('radio', { name: 'vegetarisch', exact: true })).toHaveCount(0)
  await expect(page.getByText('Bitte für Freitag eine Zeit wählen.')).toBeVisible()
  await page.getByRole('group', { name: 'Freitag' }).getByRole('radio', { name: '13:00' }).click()
  await weiter(page).click()
  await expect(page.getByText('Mo, Di, Mi, Do bis 16:00 · Fr bis 13:00, ab 14.09.2027')).toBeVisible()
  await expect(page.getByText('Am Freitag gibt es kein Mittagessen.')).toBeVisible()
  await page.getByRole('radio', { name: 'nicht vegetarisch' }).click()
  await weiter(page).click()
  await childAndContact(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Anmeldung eingegangen' })).toBeVisible()
  const nv = { ende: '16:00', essen: 'nicht_vegetarisch' }
  expect(sent[0].wochenplan).toEqual({ mo: nv, tu: nv, we: nv, th: nv, fr: { ende: '13:00', essen: 'kein' } })
})

test('lunch: picking Friday in the list per day keeps the list open', async ({ page }) => {
  await lunchMock(page)
  await page.getByRole('button', { name: 'Alle Tage' }).click()
  await page.getByRole('radio', { name: '16:00' }).click()
  const fr = page.getByRole('group', { name: 'Freitag' }).getByRole('radio', { name: '13:00' })
  await fr.click()
  await expect(fr).toBeChecked()
  await expect(fr).toBeFocused()
})

test('holiday: "Auswahl leeren" clears the grid', async ({ page }) => {
  await mockApi(page, { 'GET /ferien/sommer': period, 'GET /ferien/sommer/tage': days })
  await page.goto('/ferien/sommer')
  await page.getByRole('checkbox', { name: /02\.08\.2027/ }).check()
  await page.getByRole('button', { name: 'Auswahl leeren' }).click()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(page.getByText('Noch kein Tag gewählt')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /02\.08\.2027/ })).toBeFocused()
})

test('lunch: "Je Tag anders wählen" sends a meal per day', async ({ page }) => {
  const sent = await lunchMock(page)
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await weiter(page).click()
  await page.getByRole('button', { name: 'Je Tag anders wählen' }).click()
  for (const [day, meal] of [['Montag', 'vegetarisch'], ['Dienstag', 'nicht vegetarisch'], ['Mittwoch', 'kein Essen'], ['Donnerstag', 'vegetarisch']])
    await page.getByRole('group', { name: `Essen am ${day}` }).getByRole('radio', { name: meal, exact: true }).click()
  await expect(page.getByText('je Tag verschieden')).toBeVisible()
  await weiter(page).click()
  await expect(page.getByText('Mo, Do: vegetarisch · Di: nicht vegetarisch · Mi: kein Essen')).toBeVisible()
  await childAndContact(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Anmeldung eingegangen' })).toBeVisible()
  expect(sent[0].wochenplan).toEqual({ mo: veg, tu: { ende: '14:00', essen: 'nicht_vegetarisch' }, we: { ende: '14:00', essen: 'kein' }, th: veg })
})

test('lunch: adding Friday later marks the meals "Bitte prüfen"', async ({ page }) => {
  await lunchMock(page, { ...year, essenstage: ['mo', 'tu', 'we', 'th', 'fr'] })
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await weiter(page).click()
  await page.getByRole('button', { name: 'Je Tag anders wählen' }).click()
  for (const day of ['Montag', 'Dienstag', 'Mittwoch']) await page.getByRole('group', { name: `Essen am ${day}` }).getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await page.getByRole('group', { name: 'Essen am Donnerstag' }).getByRole('radio', { name: 'kein Essen' }).click()
  await weiter(page).click()
  await expect(page.getByLabel('Vorname')).toBeVisible()

  await page.getByRole('button', { name: 'Betreuungstage und Zeiten ändern' }).click()
  // The open section closes; its input stays.
  await expect(page.getByLabel('Vorname')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Freitag' }).check()
  await weiter(page).click()
  await expect(page.getByText('Bitte für Freitag ein Essen oder ‚kein Essen‘ wählen.').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: /Mittagessen/ })).toBeFocused()
  await page.getByRole('group', { name: 'Essen am Freitag' }).getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await weiter(page).click()
  await expect(page.getByLabel('Vorname')).toBeVisible()
})

test('lunch: the server error "wochenplan.mo.essen: pflicht" opens the meals', async ({ page }) => {
  await lunchMock(page, year, (route) => route.fulfill({ status: 422, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { 'wochenplan.mo.essen': 'pflicht' } } }))
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await weiter(page).click()
  await page.getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await weiter(page).click()
  await childAndContact(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  const group = page.getByRole('group', { name: 'Essen am Montag' })
  await expect(group).toBeVisible()
  await expect(group.getByText('Bitte für Montag ein Essen oder ‚kein Essen‘ wählen.')).toBeVisible()
  await expect(page.getByText('Bitte prüfen.')).toHaveCount(0)
})

/** tabTo presses Tab until target has the focus. */
async function tabTo(page: import('@playwright/test').Page, target: import('@playwright/test').Locator) {
  for (let i = 0; i < 40; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return
    await page.keyboard.press('Tab')
  }
  throw new Error('target not reached with Tab')
}

test('lunch: the whole registration works with the keyboard only', async ({ page }) => {
  const sent = await lunchMock(page)
  await tabTo(page, page.getByRole('button', { name: 'Mo bis Do' }))
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByRole('radio', { name: '13:00' }))
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: '14:00' })).toBeChecked()
  await tabTo(page, weiter(page))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: /Mittagessen/ })).toBeFocused()
  await tabTo(page, page.getByRole('radio', { name: 'vegetarisch', exact: true }))
  await page.keyboard.press('Space')
  await tabTo(page, weiter(page))
  await page.keyboard.press('Enter')
  for (const [label, value] of [['Vorname', 'Mia'], ['Nachname', 'Muster'], ['Klasse', '2b']]) {
    await tabTo(page, page.getByLabel(label))
    await page.keyboard.type(value)
  }
  await page.keyboard.press('Enter')
  for (const [label, value] of [['Name', 'Eva Muster'], ['Telefon', '0931 1234'], ['E-Mail', 'eva@example.org']]) {
    await tabTo(page, page.getByLabel(label).first())
    await page.keyboard.type(value)
  }
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByLabel('Ich habe die Datenschutzhinweise gelesen.'))
  await page.keyboard.press('Space')
  await tabTo(page, page.getByRole('button', { name: 'Verbindlich anmelden' }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Anmeldung eingegangen' })).toBeVisible()
  expect(sent[0].wochenplan).toEqual({ mo: veg, tu: veg, we: veg, th: veg })
})

test('lunch: "Weiteres Kind anmelden" keeps plan and contact and sends a new request key', async ({ page }) => {
  const sent = await lunchMock(page)
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await weiter(page).click()
  await page.getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await weiter(page).click()
  await childAndContact(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  await page.getByRole('button', { name: 'Weiteres Kind anmelden' }).click()
  await expect(page.getByLabel('Vorname')).toHaveValue('')
  await expect(page.getByLabel('Klasse')).toHaveValue('2b')
  await page.getByLabel('Vorname').fill('Ben')
  await page.getByLabel('Nachname').fill('Muster')
  await weiter(page).click()
  await expect(page.getByLabel('Ich habe die Datenschutzhinweise gelesen.')).not.toBeChecked()
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').check()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Anmeldung eingegangen' })).toBeVisible()
  expect(sent).toHaveLength(2)
  expect(sent[1].vorgang).not.toEqual(sent[0].vorgang)
  expect(sent[1]).toMatchObject({ kind: { vorname: 'Ben', nachname: 'Muster', klasse: '2b' }, kontakte: sent[0].kontakte, wochenplan: sent[0].wochenplan })
})

test('/mittag goes to the form when exactly one school year is open, else it lists them', async ({ page }) => {
  const other = { ...year, kennung: '2028', bezeichnung: 'Schuljahr 2028/29' }
  let open = [year]
  await mockApi(page, { 'GET /mittag': (route: Route) => route.fulfill({ json: { offen: open, demnaechst: [] } }), 'GET /mittag/2027': year })
  await page.goto('/mittag')
  await expect(page).toHaveURL(/\/mittag\/2027$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Schuljahr 2027/28' })).toBeVisible()
  open = [year, other]
  await page.goto('/mittag')
  await expect(page.getByRole('heading', { level: 1, name: 'Mittagsbetreuung' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Zur Anmeldung' })).toHaveCount(2)
})

test('internal area on a phone: the menu opens as a drawer', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me(['betreuung-leitung']), 'GET /internal/today': { datum: '2027-03-01', naechste_ferientage: [] } })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await phoneNav(page, 'Zeiträume')
})

const club = {
  ...year,
  zeiten: { mo: ['14:00', '16:00'], tu: ['14:00', '16:00'], we: ['14:00', '16:00'], th: ['14:00', '16:00'], fr: ['14:00'] },
  hausaufgaben_tage: ['mo', 'tu', 'we', 'th'],
  preise: {
    kurz_bis: '14:00', aufpreis_nichtmitglied_cent: 200, essen_je_tag_cent: 2500,
    tarife: [
      { name: 'Mini', tage: 3, lange_tage: 0, preis_cent: 5000 }, { name: 'Normal', tage: 5, lange_tage: 0, preis_cent: 6000 },
      { name: 'Flex', tage: 2, lange_tage: 2, preis_cent: 8000 }, { name: 'Vario', tage: 5, lange_tage: 2, preis_cent: 9500 },
      { name: 'Hausi', tage: 5, lange_tage: 4, preis_cent: 11500 },
    ],
  },
}

test('lunch: the tariff follows the plan, homework is optional, non-members see the surcharge', async ({ page }) => {
  const sent = await lunchMock(page, club)
  const bar = page.locator('.bar-status')
  await expect(bar).toHaveText('Noch kein Tag gewählt')
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await expect(bar).toHaveText('Tarif Normal 60,00 € im Monat (Mitgliedspreis)')
  await expect(page.getByText('Hausaufgabenbetreuung gibt es Mo, Di, Mi, Do mit Betreuung nach 14:00 Uhr.')).toBeVisible()
  await page.getByRole('radio', { name: '16:00' }).click()
  await expect(bar).toHaveText('Tarif Hausi 115,00 € im Monat (Mitgliedspreis)')
  const homework = page.getByRole('group', { name: 'Hausaufgabenbetreuung' })
  await homework.getByRole('checkbox', { name: 'Montag' }).click()
  await homework.getByRole('checkbox', { name: 'Dienstag' }).click()
  // Without the member answer the section does not close.
  await weiter(page).click()
  await expect(page.getByText('Bitte Ja oder Nein wählen.')).toBeVisible()
  await page.getByRole('radio', { name: 'Nein', exact: true }).click()
  await expect(bar).toHaveText('Tarif Hausi 117,00 € im Monat')
  await weiter(page).click()
  await expect(page.getByText('Mo, Di, Mi, Do bis 16:00, ab 14.09.2027 · Hausaufgaben Mo, Di · Tarif Hausi')).toBeVisible()
  await page.getByRole('radio', { name: 'vegetarisch', exact: true }).click()
  await expect(bar).toHaveText('Tarif Hausi 117,00 € · Essen 100,00 € · zusammen 217,00 € im Monat')
  await weiter(page).click()
  await childAndContact(page)
  await page.getByLabel('Ich habe die Datenschutzhinweise gelesen.').click()
  await page.getByRole('button', { name: 'Verbindlich anmelden' }).click()
  await expect(page.getByText('Tarif Hausi 117,00 € · Essen 100,00 € · zusammen 217,00 € im Monat. Die Beträge sind eine Information')).toBeVisible()
  const long = { ende: '16:00', essen: 'vegetarisch' }
  expect(sent[0].mitglied).toBe(false)
  expect(sent[0].wochenplan).toEqual({ mo: { ...long, hausaufgaben: true }, tu: { ...long, hausaufgaben: true }, we: long, th: long })
})

test('lunch: a shorter time drops the homework days', async ({ page }) => {
  await lunchMock(page, club)
  await page.getByRole('button', { name: 'Mo bis Do' }).click()
  await page.getByRole('radio', { name: '16:00' }).click()
  await page.getByRole('group', { name: 'Hausaufgabenbetreuung' }).getByRole('checkbox', { name: 'Montag' }).click()
  await page.getByRole('radio', { name: '14:00' }).click()
  await expect(page.getByRole('group', { name: 'Hausaufgabenbetreuung' })).toHaveCount(0)
  await page.getByRole('radio', { name: '16:00' }).click()
  await expect(page.getByRole('group', { name: 'Hausaufgabenbetreuung' }).getByRole('checkbox', { checked: true })).toHaveCount(0)
})
