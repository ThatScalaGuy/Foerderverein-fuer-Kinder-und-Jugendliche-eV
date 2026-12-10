import { test, expect } from '@playwright/test'
import { mockApi, me, phoneNav } from './mock'

test('internal area on a phone: the menu opens as a drawer', async ({ page }) => {
  await mockApi(page, { 'GET /internal/me': me(['gruppe-vorstand']), 'GET /internal/areas': { bereiche: [], freigegebene_ordner: [], freigegebene_dokumente: [], zuletzt: [], verwaltung: false } })
  await page.goto('/internal/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await phoneNav(page, 'Papierkorb')
})
