// Types and helpers of the internal S3 pages.

import type { Pricing } from './plan'
import { html, nothing } from 'lit'
import { api, hasRole } from '../../ui/src/api'
import { instant, today } from '../../ui/src/format'
import { tabs, badge } from '../../ui/src/list'
import { confirmDialog } from '../../ui/src/feedback'

export const TEAM = ['betreuung-team', 'betreuung-leitung']
export const LEAD = ['betreuung-leitung']
/** OPS is the only group that sees the operations pages (D32). */
export const OPS = ['betreuung-betrieb']
export const isLead = () => hasRole(...LEAD)

export interface PeriodBase {
  id: string
  kennung: string
  bezeichnung: string
  status: string
  hinweis: string
  anmeldung_von?: string
  anmeldung_bis?: string
  erinnerung: Reminder
}
export interface Reminder {
  zielgruppe: string
  tage_vorher: number
}
export type Group = { id: string; name: string }

export const loadGroups = () => api.get<Group[]>('/internal/mailings/audiences')

/** Reminder before the registration deadline (C9). Changes r in place. */
export function reminderFields(r: Reminder, groups: Group[], fe: (k: string) => string) {
  return html`<fieldset><legend>Erinnerung vor Anmeldeschluss</legend>
    <fv-auswahl label="Empfänger" .value=${r.zielgruppe} .error=${fe('erinnerung.zielgruppe')}
      .options=${[{ value: '', label: 'keine Erinnerung' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
      @change=${(e: Event) => (r.zielgruppe = (e.target as HTMLSelectElement).value)}></fv-auswahl>
    <fv-feld label="Tage vorher" type="number" min="1" max="60" .value=${String(r.tage_vorher || 3)} .error=${fe('erinnerung.tage_vorher')}
      hint="Die Mail enthält nur den Link zum Formular." @input=${(e: Event) => (r.tage_vorher = Number((e.target as HTMLInputElement).value))}></fv-feld>
  </fieldset>`
}
export interface Year extends PeriodBase {
  beginn: string
  ende: string
  zeiten_je_tag: Record<string, string[]>
  essenstage: string[]
  schliesstage: string[]
  hausaufgaben_tage: string[]
  preise: Pricing
}
export interface DayInfo {
  id: string
  datum: string
  kapazitaet: number
  frei: number
  zeiten: string[]
  gebucht?: number
  warteliste?: number
}
export interface Holiday extends PeriodBase {
  zeiten: string[]
  warteliste: boolean
  bestaetigung_per_link: boolean
  haltezeit_stunden: number
  tage: DayInfo[]
}

export const statusLabel: Record<string, string> = { entwurf: 'Entwurf', offen: 'offen', geschlossen: 'geschlossen', archiviert: 'archiviert' }

/** statusButtons offers the allowed transitions of a period (lead only). */
export function statusButtons(status: string, set: (to: string) => void) {
  if (!isLead()) return nothing
  const next: Record<string, [string, string][]> = {
    entwurf: [['offen', 'Anmeldung öffnen']],
    offen: [['geschlossen', 'Anmeldung schließen']],
    geschlossen: [['offen', 'Wieder öffnen'], ['archiviert', 'Archivieren']],
  }
  const ask: Record<string, string> = {
    offen: 'Anmeldung öffnen? Eltern können sich dann im Anmeldefenster über das Formular anmelden.',
    geschlossen: 'Anmeldung schließen? Das Formular nimmt dann keine Anmeldungen mehr an.',
    archiviert: 'Archivieren? Danach ist alles nur noch lesbar. Die Löschfristen beginnen.',
  }
  return html`<p class="buttons no-print">${(next[status] ?? []).map(([to, label]) => html`<button type="button" class=${to === 'archiviert' ? 'danger' : ''}
    @click=${async () => (await confirmDialog({ title: `${label}?`, text: ask[to], confirm: label, danger: to === 'archiviert' })) && set(to)}>${label}</button>`)}</p>`
}

export function windowText(p: PeriodBase) {
  if (!p.anmeldung_von && !p.anmeldung_bis) return 'kein Anmeldefenster'
  return `${p.anmeldung_von ? instant(p.anmeldung_von) : '…'} bis ${p.anmeldung_bis ? instant(p.anmeldung_bis) : '…'}`
}

export const val = (e: Event) => (e.target as HTMLInputElement).value

/** childMatch is the name search of the server (filter "kind"), so screen and export agree. */
export const childMatch = (r: { vorname: string; nachname: string }, q: string) => `${r.vorname} ${r.nachname}`.toLowerCase().includes(q.trim().toLowerCase())

/** yearTabs are the sub-pages of a school year. */
export function yearTabs(slug: string, fresh?: number) {
  const base = `/internal/lunch/${slug}`
  return tabs('Schuljahr', [
    { href: `${base}/day/${today()}`, label: 'Tagesliste', prefix: `${base}/day/` },
    { href: `${base}/registrations`, label: 'Anmeldungen', prefix: `${base}/registrations`, count: fresh },
    { href: `${base}/meals/${today()}`, label: 'Essensmengen', prefix: `${base}/meals/` },
    { href: base, label: isLead() ? 'Einstellungen' : 'Schuljahr' },
  ])
}

/** periodTabs are the sub-pages of a holiday period. */
export function periodTabs(slug: string) {
  const base = `/internal/holiday/${slug}`
  return tabs('Ferienzeitraum', [
    { href: `${base}/occupancy`, label: 'Belegung', prefix: `${base}/occupancy` },
    { href: `${base}/bookings`, label: 'Buchungen', prefix: `${base}/bookings` },
    { href: base, label: isLead() ? 'Einstellungen' : 'Zeitraum' },
  ])
}

export const periodBadge = (status: string) => badge(status, statusLabel[status] ?? status)
