import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fieldMessage, fieldLabel, pageMessage, technical, GENERIC } from '../ui/src/errors'

const here = dirname(fileURLToPath(import.meta.url))

// The tables of section 2.9 in docs/ux-konzept.md are the contract for error texts.
const concept = readFileSync(join(here, '../../docs/ux-konzept.md'), 'utf8')
const section = (from: string, to: string) => concept.slice(concept.indexOf(from), concept.indexOf(to, concept.indexOf(from)))
const rows = (md: string) =>
  md
    .split('\n')
    .filter((l) => l.startsWith('| `'))
    .map((l) => l.split('|').map((c) => c.trim()))
    .map(([, keys, text]) => ({ keys: [...keys.matchAll(/`([^`]+)`/g)].map((m) => m[1]), note: keys, text: /„(.*)“/.exec(text)?.[1] ?? '' }))

/** sample turns a pattern key into a concrete field key and code. */
function sample(key: string): [string, string] {
  const parts = key.split('.')
  const code = parts.pop()!
  const path = parts.map((p, i) => (p !== '*' ? p : parts[0] === 'wochenplan' ? 'mo' : i === 0 ? 'kontakte.0' : parts[0] === 'kind' ? 'vorname' : '0')).join('.')
  return [path, code]
}
// Placeholders the generic table cannot fill are left out: "(… {Beginn} bis {Ende})" and the sentence "Erlaubt sind: {Liste}.".
const expected = (t: string) =>
  t
    .replace('{Wochentag}', 'Montag')
    .replace(/\s*\([^)]*\{[^}]+\}[^)]*\)/g, '')
    .replace(/\s*[^.]*\{[^}]+\}[^.]*\./g, '')

test('every field code of 2.9 has its text', () => {
  const list = rows(section('**Zuordnung der Feld-Codes', 'Technische Felder'))
  expect(list.length).toBeGreaterThan(40)
  for (const r of list) {
    // "tage.ungueltig" in the period settings is a page override (BtPeriod.fieldOverrides).
    if (r.note.includes('Einstellungen')) continue
    for (const k of r.keys) {
      const [path, code] = sample(k)
      expect(fieldMessage(path, code), k).toBe(expected(r.text))
    }
  }
})

test('every technical key of 2.9 is a page message', () => {
  const list = rows(section('Technische Felder werden nie am Feld', 'Derselbe Schlüssel'))
  expect(list.length).toBeGreaterThan(3)
  for (const r of list) for (const k of r.keys) expect(technical[k], k).toBe(r.text)
})

test('every server code of 2.9 has a page message', () => {
  const codes = [...new Set(rows(section('**Zuordnung der Server-Codes', '**Zuordnung der Feld-Codes')).map((r) => r.keys[0].split(' ')[0]))]
  expect(codes).toContain('stoerung')
  for (const code of codes) {
    const m = pageMessage({ status: 400, code, message: 'Meldung vom Server.', fields: {} })
    expect(m, code).not.toBe('')
    expect(m, code).not.toContain(code)
  }
  expect(pageMessage({ status: 0, code: 'stoerung', message: '', fields: {} }, { word: 'Die Buchung' })).toContain('Die Buchung wird nicht doppelt angelegt.')
})

test('every field key and code the Go code sends has a text and a label', () => {
  const files: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (p.endsWith('.go') && !p.endsWith('_test.go')) files.push(p)
    }
  }
  walk(join(here, '../../internal'))
  const pairs = new Set<string>()
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/\b(?:f|fields|fe)\.(?:If\([^\n]*?|Set\()"([a-z_.0-9]+)", "([a-z_]+)"\)/g)) pairs.add(`${m[1]} ${m[2]}`)
    for (const m of src.matchAll(/\b(?:f|fields|fe)\.Required\("([a-z_.0-9]+)"/g)) pairs.add(`${m[1]} pflicht`)
  }
  expect(pairs.size).toBeGreaterThan(30)
  for (const p of pairs) {
    const [path, code] = p.split(' ')
    if (technical[`${path}.${code}`]) continue
    expect(fieldMessage(path, code), p).not.toBe('')
    expect(fieldLabel(path), p).not.toContain('_')
    expect(fieldLabel(path), p).not.toBe('Eingabe')
  }
  expect(fieldMessage('x', 'unbekannter_code')).toBe(GENERIC)
  expect(fieldLabel('kontakte.0.email')).toBe('E-Mail (erster Kontakt)')
  expect(fieldLabel('kind.klasse')).toBe('Klasse')
  expect(fieldLabel('wochenplan.mo.essen')).toBe('Essen am Montag')
})
