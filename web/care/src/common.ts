// Types and helpers of the internal S3 pages.

import { html, nothing } from 'lit'
import { hasRole } from '../../ui/src/api'
import { instant } from '../../ui/src/format'

export const TEAM = ['betreuung-team', 'betreuung-leitung']
export const LEAD = ['betreuung-leitung']
export const isLead = () => hasRole(...LEAD)

export interface PeriodBase {
  id: string
  kennung: string
  bezeichnung: string
  status: string
  hinweis: string
  anmeldung_von?: string
  anmeldung_bis?: string
}
export interface Year extends PeriodBase {
  beginn: string
  ende: string
  zeiten_je_tag: Record<string, string[]>
  essenstage: string[]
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
  return html`<p class="buttons no-print">${(next[status] ?? []).map(([to, label]) => html`<button type="button" @click=${() => set(to)}>${label}</button>`)}</p>`
}

export function windowText(p: PeriodBase) {
  if (!p.anmeldung_von && !p.anmeldung_bis) return 'kein Anmeldefenster'
  return `${p.anmeldung_von ? instant(p.anmeldung_von) : '…'} bis ${p.anmeldung_bis ? instant(p.anmeldung_bis) : '…'}`
}

export const val = (e: Event) => (e.target as HTMLInputElement).value
