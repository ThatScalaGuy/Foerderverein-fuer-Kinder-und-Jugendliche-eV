// Weekly plan and day choice elements, used by the public forms and by staff.

import { html, nothing } from 'lit'
import { LightElement, fieldText } from '../../ui/src/elements'
import { weekdays, weekdayDay } from '../../ui/src/format'

export type Plan = Record<string, { ende: string; essen: string }>
export const meals: [string, string][] = [
  ['kein', 'kein Essen'],
  ['vegetarisch', 'vegetarisch'],
  ['nicht_vegetarisch', 'nicht vegetarisch'],
]
export const mealLabel = (m: string) => meals.find(([k]) => k === m)?.[1] ?? m

/** bt-wochenplan: per weekday care with end time and, on meal days, the meal. Edits the plan in place. */
export class BtWeekPlan extends LightElement {
  static properties = { plan: { attribute: false }, endTimes: { attribute: false }, mealDays: { attribute: false }, errors: { attribute: false } }
  declare plan: Plan
  declare endTimes: Record<string, string[]>
  declare mealDays: string[]
  declare errors: Record<string, string>
  constructor() {
    super()
    this.errors = {}
    this.endTimes = {}
    this.mealDays = []
  }
  private set(wd: string, ende: string, essen: string) {
    if (!ende) delete this.plan[wd]
    else this.plan[wd] = { ende, essen: this.mealDays.includes(wd) ? essen || '' : 'kein' }
    this.requestUpdate()
  }
  render() {
    return html`${this.errors['wochenplan'] ? html`<fv-meldung kind="fehler">Bitte wählen Sie mindestens einen Tag.</fv-meldung>` : nothing}
      ${weekdays.map(([wd, name]) => {
        const times = this.endTimes[wd] ?? []
        if (times.length === 0) return nothing
        const d = this.plan[wd]
        const mealDay = this.mealDays.includes(wd)
        return html`<fieldset>
          <legend>${name}</legend>
          <fv-auswahl label="Betreuung bis" .value=${d?.ende ?? ''} .error=${fieldText(this.errors[`wochenplan.${wd}.ende`], `wochenplan.${wd}.ende`)}
            .options=${[{ value: '', label: 'keine Betreuung' }, ...times.map((t) => ({ value: t, label: `${t} Uhr` }))]}
            @change=${(e: Event) => this.set(wd, (e.target as HTMLSelectElement).value, d?.essen ?? '')}></fv-auswahl>
          ${d && mealDay
            ? html`<fv-auswahl label="Essen" required .value=${d.essen} .error=${fieldText(this.errors[`wochenplan.${wd}.essen`], `wochenplan.${wd}.essen`)}
                .options=${[{ value: '', label: 'Bitte wählen' }, ...meals.map(([v, l]) => ({ value: v, label: l }))]}
                @change=${(e: Event) => this.set(wd, d.ende, (e.target as HTMLSelectElement).value)}></fv-auswahl>`
            : d
              ? html`<p class="hint">An diesem Tag gibt es kein Mittagessen.</p>`
              : nothing}
        </fieldset>`
      })}`
  }
}

/** planSummary lists the chosen weekdays. */
export function planSummary(plan: Plan, mealDays: string[]) {
  const rows = weekdays.filter(([wd]) => plan[wd])
  return html`<ul>${rows.map(([wd, name]) => html`<li>${name}: bis ${plan[wd].ende} Uhr${mealDays.includes(wd) ? `, ${mealLabel(plan[wd].essen)}` : ''}</li>`)}</ul>`
}

export interface Day {
  id: string
  datum: string
  kapazitaet: number
  frei: number
  zeiten: string[]
  gebucht?: number
  warteliste?: number
}

/** bt-tageswahl: shows free places, locks full days unless the waitlist is on. Edits choice (day id → end) in place. */
export class BtDayChoice extends LightElement {
  static properties = { days: { attribute: false }, choice: { attribute: false }, waitlist: { type: Boolean }, errors: { attribute: false } }
  declare days: Day[]
  declare choice: Map<string, string>
  declare waitlist: boolean
  declare errors: Record<string, string>
  constructor() {
    super()
    this.days = []
    this.waitlist = false
    this.errors = {}
  }
  render() {
    return html`<fieldset>
      <legend>Tage</legend>
      ${this.days.length === 0 ? html`<p>Für diesen Zeitraum sind keine Tage angelegt.</p>` : nothing}
      ${this.days.map((d) => {
        const full = d.frei <= 0
        const on = this.choice.has(d.id)
        const locked = full && !this.waitlist && !on
        return html`<div class="tag ${full ? 'full' : ''}">
          <label class="check"><input type="checkbox" .checked=${on} ?disabled=${locked}
            @change=${(e: Event) => {
              if ((e.target as HTMLInputElement).checked) this.choice.set(d.id, d.zeiten[0] ?? '')
              else this.choice.delete(d.id)
              this.requestUpdate()
              this.dispatchEvent(new Event('change', { bubbles: true }))
            }} />
            <span><strong>${weekdayDay(d.datum)}</strong> · ${full ? (this.waitlist ? 'ausgebucht, Warteliste möglich' : 'ausgebucht') : `${d.frei} ${d.frei === 1 ? 'Platz' : 'Plätze'} frei`}</span></label>
          ${on
            ? html`<fv-auswahl label="Abholung um" .value=${this.choice.get(d.id) ?? ''} .options=${d.zeiten.map((t) => ({ value: t, label: `${t} Uhr` }))}
                @change=${(e: Event) => this.choice.set(d.id, (e.target as HTMLSelectElement).value)}></fv-auswahl>`
            : nothing}
        </div>`
      })}
      ${this.errors['tage'] ? html`<p class="error-text">${fieldText(this.errors['tage'], 'tage')}</p>` : nothing}
    </fieldset>`
  }
}

for (const [n, c] of [['bt-wochenplan', BtWeekPlan], ['bt-tageswahl', BtDayChoice]] as const) if (!customElements.get(n)) customElements.define(n, c)
