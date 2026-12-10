import { test, expect, type Route } from '@playwright/test'
import { mockApi, me, loadErrorRetry, text, dialog } from './mock'

const board = me(['mitglied-vorstand'], 'Anna')
const ops = me(['mitglied-betrieb'], 'Otto')
const overview = { offene_antraege: 1, offene_kuendigungen: 0, mitglieder: 3, zustellfehler: 2, anstehende_austritte: [] }
const opsData = { postausgang: [{ status: 'failed', anzahl: 2 }], fristen: [], sitzungen: [] }

test('sidebar: groups, title per page, focus on the heading and the skip link', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/applications': [] })
  await page.goto('/internal/')
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('list', { name: 'Arbeit' })).toBeVisible()
  await expect(nav.getByRole('list', { name: 'Kommunikation' })).toBeVisible()
  await expect(nav.getByText('Betrieb')).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Übersicht' })).toHaveAttribute('aria-current', 'page')
  await expect(page).toHaveTitle('Übersicht · Mitglieder intern')
  // The overview links to the ops pages only for the ops group.
  await expect(page.getByRole('link', { name: 'Betrieb' })).toHaveCount(0)

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Zum Inhalt' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeFocused()

  await nav.getByRole('link', { name: 'Anträge' }).click()
  await expect(page).toHaveURL(/\/internal\/applications$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Anträge' })).toBeFocused()
  await expect(page).toHaveTitle('Anträge · Mitglieder intern')
  await expect(nav.getByRole('link', { name: 'Anträge' })).toHaveAttribute('aria-current', 'page')
})

test('sidebar: the ops group sees only "Betrieb" and starts there', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': ops, 'GET /internal/ops': opsData, 'GET /internal/outbox/failed': [], 'GET /internal/ops/log': [] })
  await page.goto('/internal/')
  await expect(page).toHaveURL(/\/internal\/ops$/)
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('list', { name: 'Betrieb' })).toBeVisible()
  await expect(nav.getByRole('list', { name: 'Arbeit' })).toHaveCount(0)
  await expect(nav.getByRole('list', { name: 'Kommunikation' })).toHaveCount(0)
})

test('old mailing paths lead to /internal/mailings', async ({ page }) => {
  const mailing = { id: 'm1', betreff: 'Sommerfest', text: 'Hallo', zielgruppe: 'mitglieder', zielgruppe_name: 'Mitglieder', status: 'done',
    empfaenger_anzahl: 3, erstellt_von: 'Anna', erstellt: '2027-03-01T08:00:00Z', zustellung: [], fehler: [{ id: 'o1', empfaenger: 'x@example.org', status: 'failed', fehlercode: 'dial tcp 10.0.0.5:587: i/o timeout' }] }
  await mockApi(page, { 'GET /internal/me': board, 'GET /internal/mailings': [mailing], 'GET /internal/mailings/m1': mailing })
  await page.goto('/internal/outbox')
  await expect(page).toHaveURL(/\/internal\/mailings$/)
  await expect(page.getByRole('link', { name: 'Sommerfest' })).toBeVisible()
  await page.goto('/internal/outbox/m1')
  await expect(page).toHaveURL(/\/internal\/mailings\/m1$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Sommerfest' })).toBeVisible()
  // Retrying a delivery is an ops action.
  await expect(page.getByText('x@example.org: Mailserver antwortet nicht')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Erneut' })).toHaveCount(0)
})

test('a load error can be retried with one click', async ({ page }) => {
  await loadErrorRetry(page, { 'GET /internal/me': board, 'GET /internal/overview': overview }, 'GET /internal/overview', '/internal/', 'Übersicht')
})

test('success shows a note at the bottom that goes after 6 seconds', async ({ page }) => {
  await page.clock.install()
  let sent: unknown = null
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/texts': { privacy: [text('privacy', 'Alt')] },
    'POST /internal/texts': (route: Route, body: unknown) => {
      sent = body
      return route.fulfill({ status: 201, json: text('privacy', 'Neu') })
    },
  })
  await page.goto('/internal/texts')
  await page.getByLabel('Inhalt').fill('Neu')
  await page.getByRole('button', { name: 'Als neue Fassung veröffentlichen' }).click()
  const note = page.locator('fv-hinweise').getByText('Neue Fassung veröffentlicht.')
  await expect(note).toBeVisible()
  await expect(page.locator('fv-hinweise')).toHaveAttribute('role', 'status')
  expect(sent).toMatchObject({ schluessel: 'privacy', inhalt: 'Neu' })
  await page.clock.fastForward(5000)
  await expect(note).toBeVisible()
  await page.clock.fastForward(1500)
  await expect(note).toHaveCount(0)
})

test('an expired session on a write asks before leaving the page', async ({ page }) => {
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/texts': { privacy: [text('privacy', 'Alt')] },
    'POST /internal/texts': (route: Route) => route.fulfill({ status: 401, json: { fehler: 'nicht_angemeldet', meldung: 'Bitte melden Sie sich an.' } }),
  })
  await page.goto('/internal/texts')
  await page.getByLabel('Inhalt').fill('Mein langer Text')
  await page.getByRole('button', { name: 'Als neue Fassung veröffentlichen' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzung abgelaufen' })).toBeVisible()
  const ask = dialog(page, 'Sitzung abgelaufen')
  await expect(ask).toContainText('Nach der Anmeldung müssen Sie die Eingaben auf dieser Seite wiederholen.')
  await expect(ask.getByRole('button', { name: 'Neu anmelden' })).toBeVisible()
  await ask.getByRole('button', { name: 'Auf der Seite bleiben' }).click()
  await expect(ask).toHaveCount(0)
  await expect(page).toHaveURL(/\/internal\/texts$/)
  await expect(page.getByLabel('Inhalt')).toHaveValue('Mein langer Text')
})

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

test('ops: the status page shows lights and readable numbers, every sub-page is one click away', async ({ page }) => {
  const data = {
    postausgang: [{ status: 'sent', anzahl: 40 }, { status: 'failed', anzahl: 2 }, { status: 'open', anzahl: 1 }],
    aeltester_offener_auftrag_minuten: 3,
    letzte_sicherung: hoursAgo(2),
    fristen: [
      { datenart: 'former_members', beschreibung: 'Name und Zeitraum nach dem Austritt', tage: 365, freigegeben: false, faellig: 14, letzte_anzahl: 0 },
      { datenart: 'applications', beschreibung: 'Anträge', tage: 90, freigegeben: true, faellig: 0, letzte_anzahl: 3 },
    ],
    sitzungen: [{ person: 'p1', name: 'Anna', anzahl: 1, zuletzt_genutzt: hoursAgo(1) }],
    dienst: { mitglieder: 3, offene_antraege: 1, neue_kennzahl: 7 },
  }
  const failed = [{ id: 'o1', empfaenger: 'a@example.org', vorlage: 'welcome', status: 'failed', versuche: 2, fehlercode: 'dial tcp 10.0.0.5:587: i/o timeout', erstellt: hoursAgo(3) }]
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': data, 'GET /internal/outbox/failed': failed,
    'GET /internal/ops/log': [{ zeit: hoursAgo(1), person: 'Anna', aktion: 'stammdaten_geaendert', objekt_art: 'members', objekt_id: 'm1', felder: ['city'] }],
  })
  await page.goto('/internal/ops')
  await expect(page.getByText('Betrieb. Technischer Bereich. Aktionen hier wirken auf den ganzen Dienst.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Status' })).toBeVisible()
  // The status page has only the tiles and the service numbers, no tables or actions.
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await expect(page.locator('fv-tabelle')).toHaveCount(0)
  const tile = (name: string) => page.locator('.tile').filter({ has: page.getByRole('heading', { name }) })
  await expect(tile('Postausgang')).toContainText('Bitte prüfen')
  await expect(tile('Postausgang')).toContainText('2 Fehler')
  await expect(tile('Sicherung')).toContainText('In Ordnung')
  await expect(tile('Löschläufe')).toContainText('Bitte prüfen')
  await expect(tile('Löschläufe')).toContainText('1 Frist nicht freigegeben')
  await expect(tile('Löschläufe')).toContainText('14 Datensätze fällig')
  await expect(tile('Sitzungen')).toContainText('1 Person angemeldet')
  await expect(page.getByText('Offene Anträge')).toBeVisible()
  await expect(page.getByText('neue kennzahl')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Betrieb' }).getByRole('link', { name: 'Postausgang 2 Fehler' })).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('link', { name: 'Status' })).toHaveAttribute('aria-current', 'page')
  for (const [label, path, heading] of [
    ['Postausgang', '/internal/ops/outbox', 'Postausgang'],
    ['Fristen', '/internal/ops/retention', 'Fristen und Löschläufe'],
    ['Sitzungen', '/internal/ops/sessions', 'Sitzungen'],
    ['Protokoll', '/internal/ops/log', 'Änderungsprotokoll'],
    ['Status', '/internal/ops', 'Status'],
  ]) {
    await nav.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused()
    await expect(nav.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('navigation', { name: 'Betrieb' }).getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('Betrieb. Technischer Bereich.')).toBeVisible()
  }
})

test('ops: lights turn red for abandoned mail, an old backup and a missing period', async ({ page }) => {
  const data = {
    postausgang: [{ status: 'abandoned', anzahl: 1 }], aeltester_offener_auftrag_minuten: 5, letzte_sicherung: hoursAgo(60),
    fristen: [{ datenart: 'former_members', beschreibung: 'Name und Zeitraum nach dem Austritt', tage: null, freigegeben: false, faellig: 0, letzte_anzahl: 0 }], sitzungen: [],
  }
  await mockApi(page, { 'GET /internal/me': ops, 'GET /internal/ops': data })
  await page.goto('/internal/ops')
  await expect(page.locator('.tile.alarm')).toHaveCount(3)
  await expect(page.locator('.tile').filter({ hasText: 'Löschläufe' })).toContainText('1 Frist nicht gesetzt')
})

test('ops: every write asks first and sends only after the confirmation', async ({ page }) => {
  const posts: string[] = []
  const data = {
    postausgang: [{ status: 'failed', anzahl: 2 }], fristen: [{ datenart: 'former_members', beschreibung: 'Name und Zeitraum nach dem Austritt', tage: 365, freigegeben: false, faellig: 4, letzte_anzahl: 0 }],
    sitzungen: [{ person: 'p2', name: 'Bea', anzahl: 2, zuletzt_genutzt: '2027-03-01T08:00:00Z' }],
  }
  const failed = ['o1', 'o2'].map((id) => ({ id, empfaenger: `${id}@example.org`, vorlage: 'welcome', status: 'failed', versuche: 1, fehlercode: 'dial tcp 10.0.0.5:587: i/o timeout', erstellt: '2027-03-01T08:00:00Z' }))
  const post = (name: string, status = 204) => (route: Route, body: unknown) => {
    posts.push(body ? `${name} ${JSON.stringify(body)}` : name)
    return status === 204 ? route.fulfill({ status }) : route.fulfill({ status, json: { fehler: 'verboten', meldung: 'Dafür fehlt Ihnen die Berechtigung.' } })
  }
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': data, 'GET /internal/outbox/failed': failed,
    'POST /internal/ops/end-sessions': post('end', 403),
    'POST /internal/ops/retention/former_members/release': post('release'),
    'PUT /internal/ops/retention/former_members': post('put'),
    'POST /internal/outbox/o1/retry': post('retry o1'),
    'POST /internal/outbox/o2/retry': post('retry o2'),
  })

  await page.goto('/internal/ops/sessions')
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzungen beenden?' })).toBeVisible()
  const ask = dialog(page, 'Sitzungen beenden?')
  await expect(ask).toContainText('Alle Sitzungen von Bea beenden? Die Person wird sofort abgemeldet und verliert nicht gespeicherte Eingaben.')
  await ask.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect(page.getByRole('dialog', { name: 'Sitzungen beenden?' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page, 'Sitzungen beenden?')).toHaveCount(0)
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await dialog(page, 'Sitzungen beenden?').getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect.poll(() => posts).toEqual(['end {"person":"p2"}'])
  // The error stands at the button and has the focus.
  const err = page.locator('.action-error fv-meldung')
  await expect(err).toContainText('Dafür fehlt Ihnen die Berechtigung. Zuständig ist die Leitung oder der Vorstand.')
  await expect(err).toBeFocused()

  posts.length = 0
  await page.getByRole('navigation', { name: 'Betrieb' }).getByRole('link', { name: 'Fristen' }).click()
  await page.getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await expect(dialog(page, 'Löschlauf freigeben?')).toContainText('Löschlauf für ‚Ehemalige Mitglieder‘ freigeben? Ab der nächsten Nacht werden fällige Datensätze endgültig gelöscht. Heute fällig: 4.')
  await dialog(page, 'Löschlauf freigeben?').getByRole('button', { name: 'Abbrechen' }).click()
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await dialog(page, 'Löschlauf freigeben?').getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await expect.poll(() => posts).toEqual(['release'])
  await expect(page.locator('fv-hinweise').getByText('Löschlauf freigegeben.')).toBeVisible()

  posts.length = 0
  await page.getByRole('button', { name: 'Frist ändern' }).click()
  const frist = dialog(page, 'Frist für Ehemalige Mitglieder')
  await expect(frist).toContainText('Beschluss des Vorstands nötig.')
  await frist.getByLabel('Frist in Tagen').fill('400')
  await frist.getByLabel('Beschlossen am').fill('2027-02-01')
  await frist.getByRole('button', { name: 'Speichern' }).click()
  await expect.poll(() => posts).toEqual(['put {"tage":400,"beschlossen_am":"2027-02-01","beschreibung":"Name und Zeitraum nach dem Austritt"}'])

  posts.length = 0
  await page.getByRole('navigation', { name: 'Betrieb' }).getByRole('link', { name: /^Postausgang/ }).click()
  // The mailer text becomes a readable reason, the raw text stays below it.
  await expect(page.getByRole('row', { name: /o1@example.org/ })).toContainText('Mailserver antwortet nicht')
  await expect(page.getByRole('row', { name: /o1@example.org/ })).toContainText('i/o timeout')
  await page.getByRole('button', { name: 'Alle 2 erneut senden' }).click()
  await expect(dialog(page, 'Mails erneut senden?')).toContainText('2 Mails erneut senden?')
  await dialog(page, 'Mails erneut senden?').getByRole('button', { name: 'Abbrechen' }).click()
  expect(posts).toEqual([])
  await page.getByRole('button', { name: 'Alle 2 erneut senden' }).click()
  await dialog(page, 'Mails erneut senden?').getByRole('button', { name: '2 Mails erneut senden' }).click()
  await expect.poll(() => posts).toEqual(['retry o1', 'retry o2'])
  await expect(page.locator('fv-hinweise').getByText('2 neue Versuche geplant.')).toBeVisible()

  posts.length = 0
  await page.getByRole('row', { name: /o2@example.org/ }).getByRole('button', { name: 'Erneut senden' }).click()
  await expect(dialog(page, 'Mail erneut senden?')).toContainText('Mail an o2@example.org erneut senden?')
  await dialog(page, 'Mail erneut senden?').getByRole('button', { name: 'Erneut senden' }).click()
  await expect.poll(() => posts).toEqual(['retry o2'])
})

test('ops: the change log filters on the server and pages', async ({ page }) => {
  const asked: string[] = []
  const entry = (i: number) => ({ zeit: '2027-03-01T08:00:00Z', person: 'Anna', aktion: 'stammdaten_geaendert', objekt_art: 'members', objekt_id: `m${i}`, felder: ['city'] })
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': { postausgang: [], fristen: [], sitzungen: [] },
    'GET /internal/ops/log': (route: Route) => {
      const q = new URL(route.request().url()).searchParams
      asked.push(q.toString())
      return route.fulfill({ json: q.get('seite') === '0' && !q.get('objekt_id') ? Array.from({ length: 100 }, (_, i) => entry(i)) : [entry(7)] })
    },
  })
  await page.goto('/internal/ops/log')
  await expect(page.getByText('Mitglied m99')).toBeVisible()
  await expect(page.getByRole('row', { name: /Mitglied m99/ })).toContainText('Stammdaten geändert')
  await expect(page.getByRole('row', { name: /Mitglied m99/ })).toContainText('Ort')
  await page.getByRole('button', { name: 'Ältere' }).click()
  await expect(page.getByText('Seite 2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ältere' })).toBeDisabled()
  await page.getByLabel('Objektart').selectOption('members')
  await page.getByLabel('Objekt-ID').fill('m7')
  await page.getByRole('button', { name: 'Filtern' }).click()
  await expect(page.getByText('Seite 1')).toBeVisible()
  await expect.poll(() => asked).toEqual(['seite=0', 'seite=1', 'seite=0&objekt_art=members&objekt_id=m7'])
})

test('the member record still shows its history to the board without the ops group', async ({ page }) => {
  let asked = ''
  const member = { id: 'm1', vorname: 'Max', nachname: 'Muster', mitgliedsnummer: 12, status: 'aktiv', strasse: 'Weg 1', plz: '97276', ort: 'Margetshöchheim', email: 'max@example.org', eintritt_am: '2020-01-01' }
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/members/m1': { mitglied: member, notiz: '', angehoerige: [], kuendigungen: null },
    'GET /internal/ops/log': (route: Route) => {
      asked = new URL(route.request().url()).search
      return route.fulfill({ json: [{ zeit: '2027-03-01T08:00:00Z', person: 'Anna', aktion: 'stammdaten_geaendert', objekt_art: 'members', objekt_id: 'm1', felder: ['city'] }] })
    },
  })
  await page.goto('/internal/members/m1')
  await expect(page.getByRole('heading', { level: 2, name: 'Verlauf' })).toBeVisible()
  await expect(page.getByText('Stammdaten geändert (Ort), Anna')).toBeVisible()
  expect(asked).toBe('?objekt_art=members&objekt_id=m1')
  await expect(page.getByRole('navigation', { name: 'Hauptmenü' }).getByText('Betrieb')).toHaveCount(0)
})

test('ops: retention dialog starts clean, partial bulk retry reports and reloads', async ({ page }) => {
  let loads = 0
  const fristen = ['former_members', 'applications'].map((d) => ({ datenart: d, beschreibung: d === 'former_members' ? 'Name und Zeitraum nach dem Austritt' : 'Anträge', tage: 365, freigegeben: true, faellig: 0, letzte_anzahl: 0 }))
  const failed = ['o1', 'o2', 'o3'].map((id) => ({ id, empfaenger: `${id}@example.org`, vorlage: 'welcome', status: 'failed', versuche: 1, fehlercode: 'dial tcp 10.0.0.5:587: i/o timeout', erstellt: '2027-03-01T08:00:00Z' }))
  const fail = (route: Route) => route.fulfill({ status: 503, json: { fehler: 'stoerung', meldung: 'Störung.' } })
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': { postausgang: [], fristen, sitzungen: [] },
    'GET /internal/outbox/failed': (route: Route) => {
      loads++
      return route.fulfill({ json: failed })
    },
    'PUT /internal/ops/retention/former_members': (route: Route) => route.fulfill({ status: 400, json: { fehler: 'validierung', meldung: 'Bitte prüfen.', felder: { tage: 'ungueltig' } } }),
    'POST /internal/outbox/o1/retry': (route: Route) => route.fulfill({ status: 204 }),
    'POST /internal/outbox/o2/retry': fail,
  })
  await page.goto('/internal/ops/retention')
  await page.getByRole('row', { name: /Ehemalige/ }).getByRole('button', { name: 'Frist ändern' }).click()
  let frist = dialog(page, 'Frist für Ehemalige Mitglieder')
  await frist.getByLabel('Frist in Tagen').fill('3000')
  await frist.getByLabel('Beschlossen am').fill('2027-02-01')
  await frist.getByRole('button', { name: 'Speichern' }).click()
  await expect(frist.locator('.action-error')).toContainText('Tage: Bitte 0 bis 3650 Tage angeben.')
  await frist.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByRole('row', { name: /Anträge/ }).getByRole('button', { name: 'Frist ändern' }).click()
  frist = dialog(page, 'Frist für Mitgliedsanträge')
  await expect(frist.getByLabel('Beschlossen am')).toHaveValue('')
  await expect(frist.getByLabel('Frist in Tagen')).toHaveValue('365')
  await expect(page.locator('.action-error')).toHaveCount(0)
  await frist.getByRole('button', { name: 'Abbrechen' }).click()

  await page.getByRole('navigation', { name: 'Betrieb' }).getByRole('link', { name: /^Postausgang/ }).click()
  await expect.poll(() => loads).toBe(1)
  await page.getByRole('button', { name: 'Alle 3 erneut senden' }).click()
  await dialog(page, 'Mails erneut senden?').getByRole('button', { name: '3 Mails erneut senden' }).click()
  await expect(page.locator('fv-hinweise').getByText('1 von 3 neuen Versuchen geplant.')).toBeVisible()
  await expect.poll(() => loads).toBe(2)
  await expect(page.locator('.top-error, .action-error')).toContainText('Der Dienst antwortet gerade nicht.')
})

test('header search: "/" focuses it, typing shows hits, Enter opens the record (K3: no click)', async ({ page }) => {
  const asked: string[] = []
  const row = { id: 'm1', mitgliedsnummer: 112, vorname: 'Max', nachname: 'Muster', strasse: 'Weg 1', plz: '97276', ort: 'Margetshöchheim', email: 'max@example.org', eintritt_am: '2020-01-01', status: 'aktiv' }
  await mockApi(page, {
    'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/applications': [], 'GET /internal/cancellations': [],
    'GET /internal/members': (route: Route) => {
      asked.push(new URL(route.request().url()).search)
      return route.fulfill({ json: { eintraege: [row], gesamt: 1 } })
    },
    'GET /internal/members/m1': { mitglied: row, notiz: '', angehoerige: [], kuendigungen: null },
  })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible()
  await page.keyboard.press('/')
  const box = page.getByRole('combobox', { name: 'Mitglieder suchen' })
  await expect(box).toBeFocused()
  await page.keyboard.type('mus')
  const hits = page.getByRole('listbox', { name: 'Treffer: Mitglieder suchen' })
  await expect(hits.getByRole('option', { name: /Muster, Max/ })).toContainText('Nr. 112 · Margetshöchheim')
  await expect(hits.getByRole('option', { name: /In Ehemaligen suchen/ })).toBeVisible()
  expect(asked).toEqual(['?suche=mus&seite=1&groesse=8'])
  await page.keyboard.press('ArrowDown')
  await expect(box).toHaveAttribute('aria-activedescendant', /-0$/)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/internal\/members\/m1$/)
})

test('header search: Enter without a choice opens the full list with the text, a click on a hit opens it (K3: 2 clicks)', async ({ page }) => {
  const row = { id: 'm1', mitgliedsnummer: 112, vorname: 'Max', nachname: 'Muster', strasse: 'Weg 1', plz: '97276', ort: 'Margetshöchheim', email: 'max@example.org', eintritt_am: '2020-01-01', status: 'aktiv' }
  await mockApi(page, {
    'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/applications': [], 'GET /internal/cancellations': [],
    'GET /internal/members': { eintraege: [row], gesamt: 1 },
    'GET /internal/members/m1': { mitglied: row, notiz: '', angehoerige: [], kuendigungen: null },
  })
  await page.goto('/internal/')
  const box = page.getByRole('combobox', { name: 'Mitglieder suchen' })
  await box.click()
  await box.pressSequentially('mus')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/internal\/members\?suche=mus$/)
  await expect(page.getByRole('searchbox', { name: /^Suche/ })).toHaveValue('mus')
  await box.click()
  await box.fill('')
  await box.pressSequentially('max')
  await page.getByRole('option', { name: /Muster, Max/ }).click()
  await expect(page).toHaveURL(/\/internal\/members\/m1$/)
})

test('overview: open applications and cancellations as lists, counters in the sidebar, a failed list keeps the rest', async ({ page }) => {
  const app = { id: 'a1', vorname: 'Eva', nachname: 'Beispiel', plz: '97070', ort: 'Würzburg', status: 'in_pruefung', eingang: '2027-03-01T08:00:00Z' }
  await mockApi(page, {
    'GET /internal/me': me(['mitglied-vorstand', 'mitglied-betrieb'], 'Anna'),
    'GET /internal/overview': { ...overview, offene_antraege: 3, offene_kuendigungen: 1, zustellfehler: 2, mitglieder: 214 },
    'GET /internal/applications': [app, { ...app, id: 'a2', nachname: 'Fertig', status: 'aufgenommen' }],
    'GET /internal/cancellations': (route: Route) => route.fulfill({ status: 503, json: { fehler: 'stoerung', meldung: 'Störung.' } }),
    'GET /internal/ops': { postausgang: [{ status: 'failed', anzahl: 1 }, { status: 'abandoned', anzahl: 1 }], fristen: [], sitzungen: [] },
  })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { name: 'Offene Anträge (1)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beispiel, Eva' })).toHaveAttribute('href', '/internal/applications/a1')
  await expect(page.getByRole('link', { name: 'Fertig, Eva' })).toHaveCount(0)
  await expect(page.getByText('Der Dienst antwortet gerade nicht.')).toBeVisible()
  await expect(page.getByText('2 Mails konnten nicht zugestellt werden.')).toBeVisible()
  await expect(page.getByText('Mitglieder gesamt: 214')).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Hauptmenü' })
  await expect(nav.getByRole('link', { name: 'Anträge 3 offen' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Kündigungen 1 offen' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Postausgang 2 offen' })).toBeVisible()
  // Quick actions: paper application in 1 click.
  await page.getByRole('link', { name: 'Papierantrag erfassen' }).click()
  await expect(page).toHaveURL(/\/internal\/members\/new$/)
})

test('members list: search and status go to the server and stay in the address', async ({ page }) => {
  const asked: string[] = []
  const row = { id: 'm1', mitgliedsnummer: 12, vorname: 'Max', nachname: 'Muster', strasse: 'Weg 1', plz: '97276', ort: 'Margetshöchheim', email: 'max@example.org', eintritt_am: '2020-01-01', status: 'aktiv', austritt_am: '' }
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/members': (route: Route) => {
      asked.push(new URL(route.request().url()).search)
      return route.fulfill({ json: { eintraege: [row], gesamt: 1 } })
    },
    'GET /internal/members/m1': { mitglied: row, notiz: '', angehoerige: [], kuendigungen: null },
  })
  await page.goto('/internal/members')
  await expect(page.getByRole('link', { name: 'Muster, Max' })).toBeVisible()
  await page.getByRole('radio', { name: 'Aktiv' }).check()
  await page.getByRole('searchbox', { name: /^Suche/ }).fill('mus')
  await expect.poll(() => asked.at(-1)).toBe('?suche=mus&status=aktiv&sortierung=nachname')
  await expect(page).toHaveURL(/status=aktiv/)
  await expect(page).toHaveURL(/suche=mus/)
  await expect(page.getByRole('link', { name: 'Export (.xlsx)' })).toHaveAttribute('href', '/api/v1/internal/export/members.xlsx?suche=mus&status=aktiv&sortierung=nachname')
  await page.getByRole('link', { name: 'Muster, Max' }).click()
  await expect(page).toHaveURL(/\/internal\/members\/m1$/)
  await page.goBack()
  await expect(page.getByRole('searchbox', { name: /^Suche/ })).toHaveValue('mus')
  await expect(page.getByRole('radio', { name: 'Aktiv' })).toBeChecked()
})

test('applications list: open ones first, the status chips and the search filter at once', async ({ page }) => {
  const app = (id: string, nachname: string, status: string) => ({ id, vorname: 'Ida', nachname, plz: '97276', ort: 'Margetshöchheim', status, eingang: '2027-03-01T08:00:00Z' })
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/applications': [app('a1', 'Offen', 'eingegangen'), app('a2', 'Pruef', 'in_pruefung'), app('a3', 'Fertig', 'aufgenommen')],
  })
  await page.goto('/internal/applications')
  await expect(page.getByRole('radio', { name: /Offen/ })).toBeChecked()
  await expect(page.getByRole('link', { name: 'Offen, Ida' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pruef, Ida' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Fertig, Ida' })).toHaveCount(0)
  await page.getByRole('radio', { name: /Alle/ }).check()
  await page.getByLabel('Name oder Ort').fill('fert')
  await expect(page.getByRole('link', { name: 'Fertig, Ida' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Offen, Ida' })).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Eintrag' })).toHaveText('1 Eintrag')
})

test('a failed row action keeps its error box in its row after sorting', async ({ page }) => {
  const fristen = ['applications', 'former_members'].map((d) => ({ datenart: d, beschreibung: '', tage: 365, freigegeben: false, faellig: 1, letzte_anzahl: 0 }))
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': { postausgang: [], fristen, sitzungen: [] },
    'POST /internal/ops/retention/former_members/release': (route: Route) => route.fulfill({ status: 409, json: { fehler: 'konflikt', meldung: 'Schon freigegeben.' } }),
  })
  await page.goto('/internal/ops/retention')
  const row = (name: string) => page.getByRole('row').filter({ hasText: name })
  await row('Ehemalige Mitglieder').getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await dialog(page, 'Löschlauf freigeben?').getByRole('button', { name: 'Löschlauf freigeben' }).click()
  await expect(row('Ehemalige Mitglieder').locator('.action-error')).toBeVisible()
  const first = () => page.locator('table tbody tr').first()
  await expect(first()).toContainText('Mitgliedsanträge')
  await page.getByRole('button', { name: /^Datenart/ }).click()
  await expect(first()).toContainText('Ehemalige Mitglieder')
  await expect(row('Ehemalige Mitglieder').locator('.action-error')).toBeVisible()
  await expect(row('Mitgliedsanträge').locator('.action-error')).toHaveCount(0)
})

test('a dangerous question starts on Abbrechen, so Enter alone does nothing', async ({ page }) => {
  let posts = 0
  await mockApi(page, {
    'GET /internal/me': ops, 'GET /internal/ops': { postausgang: [], fristen: [], sitzungen: [{ person: 'p2', name: 'Bea', anzahl: 1, zuletzt_genutzt: '2027-03-01T08:00:00Z' }] },
    'POST /internal/ops/end-sessions': (route: Route) => (posts++, route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/ops/sessions')
  await page.getByRole('button', { name: 'Sitzungen beenden' }).click()
  await expect(dialog(page, 'Sitzungen beenden?').getByRole('button', { name: 'Abbrechen' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog(page, 'Sitzungen beenden?')).toHaveCount(0)
  expect(posts).toBe(0)
})

const application = {
  id: 'a1', vorname: 'Max', nachname: 'Muster', strasse: 'Hauptstr. 1', plz: '97276', ort: 'Margetshöchheim', email: 'max@example.org', telefon: '',
  status: 'eingegangen', eingang: '2027-03-01T08:00:00Z', angehoerige: [], eintritt_wunsch: '', notiz: '', entschieden_von: '', mitglied: '',
  bankdaten_vorhanden: true, kontoinhaber: 'Max Muster', iban_ende: '3000', mandat_fassung: 3,
}

test('K4: admit an application from the overview in 2 clicks, then go on to the next open one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  let admitted: unknown = null
  await mockApi(page, {
    'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/cancellations': [],
    'GET /internal/applications': [application, { ...application, id: 'a2', nachname: 'Zweite', eingang: '2027-03-02T08:00:00Z' }],
    'GET /internal/applications/a1': application,
    'POST /internal/applications/a1/admit': (route: Route, body: unknown) => ((admitted = body), route.fulfill({ json: { mitgliedsnummer: 213 } })),
  })
  await page.goto('/internal/')
  await page.getByRole('link', { name: 'Muster, Max' }).click()
  const admit = page.getByRole('button', { name: 'Antrag aufnehmen' })
  // The main action is visible without scrolling at 1280x800.
  await expect(admit).toBeInViewport()
  await admit.click()
  await expect(page.getByText('Aufgenommen mit Mitgliedsnummer 213.')).toBeVisible()
  expect(admitted).toMatchObject({ eintritt_am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  await expect(page.getByRole('link', { name: 'Nächster offener Antrag' })).toHaveAttribute('href', '/internal/applications/a2')
})

test('rejecting an application opens a dialog with the note and the hint on bank data', async ({ page }) => {
  let sent: unknown = null
  await mockApi(page, {
    'GET /internal/me': board, 'GET /internal/applications/a1': application, 'GET /internal/applications': [application],
    'POST /internal/applications/a1/reject': (route: Route, body: unknown) => ((sent = body), route.fulfill({ status: 204 })),
  })
  await page.goto('/internal/applications/a1')
  await page.getByRole('button', { name: 'Ablehnen …' }).click()
  const d = dialog(page, 'Antrag ablehnen')
  await expect(d).toContainText('Die Bankdaten werden gelöscht.')
  await d.getByLabel('Notiz').fill('Doppelt')
  await d.getByRole('button', { name: 'Antrag ablehnen' }).click()
  await expect(page.getByText('Antrag abgelehnt.')).toBeVisible()
  expect(sent).toEqual({ notiz: 'Doppelt' })
  await expect(page.getByText('Keine offenen Anträge mehr.')).toBeVisible()
})

const cancellation = {
  id: 'c1', status: 'eingegangen', eingang: '2027-03-01T08:00:00Z', vorname: 'Anna', nachname: 'Alt', anschrift: 'Weg 2, 97276 Margetshöchheim', email: 'anna@example.org',
  mitgliedsnummer_angabe: '112', ende_wunsch: '', mitglied: '', wirksam_zum: '', notiz: '', entschieden_von: '', quelle: 'formular', ende_vorschlag: '2027-12-31',
}

test('K8: confirm a cancellation with the suggested member in 2 clicks; assign runs before confirm', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const calls: string[] = []
  const post = (name: string) => (route: Route, body: unknown) => (calls.push(`${name} ${JSON.stringify(body)}`), route.fulfill({ status: 204 }))
  await mockApi(page, {
    'GET /internal/me': board, 'GET /internal/overview': overview, 'GET /internal/applications': [],
    'GET /internal/cancellations': [cancellation],
    'GET /internal/cancellations/c1': { ...cancellation, vorschlaege: [{ art: 'mitglied', id: 'm7', name: 'Alt, Anna', mitgliedsnummer: 112, grund: 'nummer' }] },
    'POST /internal/cancellations/c1/assign': post('assign'),
    'POST /internal/cancellations/c1/confirm': post('confirm'),
  })
  await page.goto('/internal/')
  await page.getByRole('link', { name: 'Alt, Anna' }).click()
  await expect(page.getByRole('radio', { name: /Alt, Anna \(Nr\. 112\)/ })).toBeChecked()
  const go = page.getByRole('button', { name: 'Zuordnen und bestätigen' })
  await expect(go).toBeInViewport()
  await go.click()
  await expect(page.getByText('Kündigung bestätigt. Die Bestätigung geht per E-Mail raus.')).toBeVisible()
  expect(calls).toEqual(['assign {"mitglied":"m7"}', 'confirm {"wirksam_zum":"2027-12-31"}'])
})

test('K9: without a suggestion the member is found by name; a failed confirm keeps the assignment and shows why at the button', async ({ page }) => {
  let assigned = false
  const row = { id: 'm9', mitgliedsnummer: 98, vorname: 'Anna', nachname: 'Altmann', strasse: 'Weg 2', plz: '97276', ort: 'Erlabrunn', email: '', eintritt_am: '2020-01-01', status: 'aktiv' }
  await mockApi(page, {
    'GET /internal/me': board,
    'GET /internal/cancellations/c1': (route: Route) => route.fulfill({ json: assigned ? { ...cancellation, status: 'zugeordnet', mitglied: 'm9', vorschlaege: [] } : { ...cancellation, vorschlaege: [] } }),
    'GET /internal/members': { eintraege: [row], gesamt: 1 },
    'POST /internal/cancellations/c1/assign': (route: Route) => ((assigned = true), route.fulfill({ status: 204 })),
    'POST /internal/cancellations/c1/confirm': (route: Route) => route.fulfill({ status: 409, json: { fehler: 'konflikt', meldung: 'Das Mitglied ist schon ausgetreten.' } }),
  })
  await page.goto('/internal/cancellations/c1')
  await expect(page.getByRole('button', { name: 'Zuordnen und bestätigen' })).toBeDisabled()
  const box = page.getByRole('combobox', { name: 'Mitglied suchen' })
  await box.click()
  await box.pressSequentially('altm')
  await page.getByRole('option', { name: /Altmann, Anna/ }).click()
  await expect(box).toHaveValue('Altmann, Anna')
  // Editing the text after a pick drops the pick, so no other member can be cancelled by mistake.
  await box.press('Backspace')
  await expect(box).toHaveValue('Altmann, Ann')
  await expect(page.getByRole('button', { name: 'Zuordnen und bestätigen' })).toBeDisabled()
  await box.press('a')
  await page.getByRole('option', { name: /Altmann, Anna/ }).click()
  await page.getByRole('button', { name: 'Zuordnen und bestätigen' }).click()
  // The page shows the new state; the error stands above the button.
  await expect(page.getByRole('button', { name: 'Kündigung bestätigen' })).toBeVisible()
  await expect(page.locator('.action-panel .action-error')).toBeVisible()
  await expect(page.getByText('Zugeordnet:')).toBeVisible()
})
