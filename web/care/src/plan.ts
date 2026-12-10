// Weekly plan and day choice elements, used by the public forms and by staff.
// The pure functions below have no DOM, so tests can check them one by one.

import { html, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import { LightElement, fieldText } from '../../ui/src/elements'
import { weekdays, weekdayDay } from '../../ui/src/format'
import { ApiError } from '../../ui/src/api'
import '../../ui/src/chips'

export type Plan = Record<string, { ende: string; essen: string }>
export const meals: [string, string][] = [
  ['kein', 'kein Essen'],
  ['vegetarisch', 'vegetarisch'],
  ['nicht_vegetarisch', 'nicht vegetarisch'],
]
export const mealLabel = (m: string) => meals.find(([k]) => k === m)?.[1] ?? m
/** mealChoices is the order of the chips: the common meals first, "kein Essen" last. */
const mealChoices = [meals[1], meals[2], meals[0]]

/** Offer is what a school year offers: end times per weekday and the days with a meal. */
export interface Offer {
  times: Record<string, string[]>
  mealDays: string[]
}

const short = (wd: string) => weekdays.find(([k]) => k === wd)?.[1].slice(0, 2) ?? wd
const long = (wd: string) => weekdays.find(([k]) => k === wd)?.[1] ?? wd
const chosen = (plan: Plan) => weekdays.map(([wd]) => wd).filter((wd) => plan[wd])

/** offeredDays are the weekdays with at least one end time. */
export function offeredDays(o: Offer): string[] {
  return weekdays.map(([wd]) => wd).filter((wd) => (o.times[wd] ?? []).length > 0)
}

/** commonEnd is the end time all chosen days with a time share, or "". Days still without a time do not count. */
export function commonEnd(plan: Plan): string {
  const ends = new Set(chosen(plan).map((wd) => plan[wd].ende).filter(Boolean))
  return ends.size === 1 ? [...ends][0] : ''
}

/** commonMeal is the meal all chosen meal days with a meal share, or "". */
export function commonMeal(plan: Plan, o: Offer): string {
  const ms = new Set(chosen(plan).filter((wd) => o.mealDays.includes(wd)).map((wd) => plan[wd].essen).filter(Boolean))
  return ms.size === 1 ? [...ms][0] : ''
}

/** setDays makes the chosen days exactly days. A new day takes the common end time and meal if there are any. */
export function setDays(plan: Plan, days: string[], o: Offer): void {
  const end = commonEnd(plan)
  const meal = commonMeal(plan, o)
  for (const wd of chosen(plan)) if (!days.includes(wd)) delete plan[wd]
  for (const wd of days) {
    if (plan[wd]) continue
    plan[wd] = {
      ende: end && (o.times[wd] ?? []).includes(end) ? end : '',
      essen: o.mealDays.includes(wd) ? meal : 'kein',
    }
  }
}

/** applyEnd sets end on every chosen day that offers it. The other days get no time: nothing is chosen silently. */
export function applyEnd(plan: Plan, end: string, o: Offer): void {
  for (const wd of chosen(plan)) plan[wd].ende = (o.times[wd] ?? []).includes(end) ? end : ''
}

/** applyMeal sets the meal on every chosen meal day. */
export function applyMeal(plan: Plan, meal: string, o: Offer): void {
  for (const wd of chosen(plan)) if (o.mealDays.includes(wd)) plan[wd].essen = meal
}

/** planErrors checks one part of the plan like the server: "zeiten", "essen" or both. */
export function planErrors(plan: Plan, o: Offer, part: 'zeiten' | 'essen' | 'alles' = 'alles'): Record<string, string> {
  const f: Record<string, string> = {}
  const days = chosen(plan)
  if (part !== 'essen') {
    if (days.length === 0) f['wochenplan'] = 'pflicht'
    for (const wd of days) {
      if (!plan[wd].ende) f[`wochenplan.${wd}.ende`] = 'pflicht'
      else if (!(o.times[wd] ?? []).includes(plan[wd].ende)) f[`wochenplan.${wd}.ende`] = 'ungueltig'
    }
  }
  if (part !== 'zeiten') for (const wd of days) if (o.mealDays.includes(wd) && !plan[wd].essen) f[`wochenplan.${wd}.essen`] = 'pflicht'
  return f
}

/** checkPlan throws the field errors of planErrors as an API error. The server drops a day without a time
 * silently, so staff forms check before sending. */
export function checkPlan(plan: Plan, times: Record<string, string[]>, mealDays: string[]): void {
  const f = planErrors(plan, { times, mealDays })
  if (Object.keys(f).length) throw new ApiError(422, 'validierung', '', f)
}

/** currentPlan is the plan in force on day: the latest one that starts on or before it, else the first. */
export function currentPlan(plans: { gueltig_ab: string; wochenplan: Plan }[], day: string): Plan {
  const sorted = [...plans].sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab))
  return (sorted.filter((p) => p.gueltig_ab <= day).pop() ?? sorted[0])?.wochenplan ?? {}
}

/** group joins days with the same value: "Mo, Di bis 16:00 · Fr bis 13:00". */
function group(days: string[], value: (wd: string) => string, text: (names: string, v: string) => string): string {
  const parts: [string[], string][] = []
  for (const wd of days) {
    const v = value(wd)
    const p = parts.find(([, x]) => x === v)
    if (p) p[0].push(short(wd))
    else parts.push([[short(wd)], v])
  }
  return parts.map(([names, v]) => text(names.join(', '), v)).join(' · ')
}

/** timesSummary: "Mo, Di, Mi, Do bis 14:00". */
export function timesSummary(plan: Plan): string {
  return group(chosen(plan), (wd) => plan[wd].ende, (n, v) => `${n} bis ${v}`)
}

/** mealsSummary: "Mo, Di: vegetarisch · Mi: kein Essen · Fr: kein Mittagessen angeboten". */
export function mealsSummary(plan: Plan, o: Offer): string {
  const days = chosen(plan)
  const withMeal = group(days.filter((wd) => o.mealDays.includes(wd)), (wd) => mealLabel(plan[wd].essen), (n, v) => `${n}: ${v}`)
  const without = days.filter((wd) => !o.mealDays.includes(wd)).map(short)
  return [withMeal, without.length ? `${without.join(', ')}: kein Mittagessen angeboten` : ''].filter(Boolean).join(' · ')
}

/** bt-wochenplan edits the plan in place with chips. part "zeiten" shows days and end times, "essen" the meals,
 * "alles" both (staff forms). The property is "show" because "part" is taken by HTMLElement. Nothing is chosen without a click. */
export class BtWeekPlan extends LightElement {
  static properties = {
    plan: { attribute: false }, endTimes: { attribute: false }, mealDays: { attribute: false }, errors: { attribute: false }, show: {},
    perDayEnd: { state: true }, perDayMeal: { state: true },
  }
  declare plan: Plan
  declare endTimes: Record<string, string[]>
  declare mealDays: string[]
  declare errors: Record<string, string>
  declare show: 'zeiten' | 'essen' | 'alles'
  declare perDayEnd: boolean
  declare perDayMeal: boolean
  constructor() {
    super()
    this.errors = {}
    this.endTimes = {}
    this.mealDays = []
    this.show = 'alles'
    this.perDayEnd = false
    this.perDayMeal = false
  }
  private get offer(): Offer {
    return { times: this.endTimes, mealDays: this.mealDays }
  }
  private err(k: string) {
    return fieldText(this.errors[k], k)
  }
  private changed() {
    this.requestUpdate()
    this.dispatchEvent(new Event('plan-change', { bubbles: true }))
  }
  private days(days: string[]) {
    setDays(this.plan, days, this.offer)
    this.changed()
  }
  private times() {
    const o = this.offer
    const offered = offeredDays(o)
    const days = chosen(this.plan)
    const allMoFr = weekdays.every(([wd]) => offered.includes(wd))
    const union = [...new Set(days.flatMap((wd) => o.times[wd] ?? []))].sort()
    const common = commonEnd(this.plan)
    const missing = days.filter((wd) => !this.plan[wd].ende)
    // A day without the chosen time opens the list per day by itself.
    const openPerDay =
      this.perDayEnd || (missing.length > 0 && missing.length < days.length) || days.some((wd) => this.plan[wd].ende && this.errors[`wochenplan.${wd}.ende`])
    const lastPick = days.map((wd) => this.plan[wd].ende).find(Boolean) ?? ''
    return html`<div class="quick"><span>Schnellwahl</span>
        <button type="button" @click=${() => this.days(offered)}>Alle Tage</button>
        ${allMoFr ? html`<button type="button" @click=${() => this.days(['mo', 'tu', 'we', 'th'])}>Mo bis Do</button>` : nothing}
      </div>
      <fv-chips label="An welchen Tagen?" required multiple .value=${live(days)} .error=${this.err('wochenplan') ? 'Bitte mindestens einen Betreuungstag wählen.' : ''}
        .options=${offered.map((wd) => ({ value: wd, label: short(wd), name: long(wd) }))}
        @change=${(e: Event) => this.days((e.currentTarget as HTMLElement & { value: string[] }).value)}></fv-chips>
      ${days.length
        ? html`<fv-chips label="Betreuung bis" required .value=${live(common)} .options=${union.map((t) => ({ value: t, label: t }))}
            .hint=${common || missing.length === days.length ? 'für alle gewählten Tage' : 'je Tag verschieden'}
            .error=${missing.length === days.length && missing.some((wd) => this.errors[`wochenplan.${wd}.ende`]) ? 'Bitte eine Zeit wählen.' : ''}
            @change=${(e: Event) => { applyEnd(this.plan, (e.currentTarget as HTMLElement & { value: string }).value, o); this.changed() }}></fv-chips>
          <button type="button" class="link" aria-expanded=${openPerDay ? 'true' : 'false'} @click=${() => (this.perDayEnd = !openPerDay)}>Je Tag eine andere Zeit wählen</button>
          ${openPerDay
            ? html`<div class="per-day">${days.map((wd) => {
                const d = this.plan[wd]
                const gone = !d.ende && lastPick && !(o.times[wd] ?? []).includes(lastPick)
                return html`${gone ? html`<p class="day-missing">Am ${long(wd)} gibt es ${lastPick} nicht. Bitte wählen:</p>` : nothing}
                  <fv-chips label=${long(wd)} required .value=${live(d.ende)} .options=${(o.times[wd] ?? []).map((t) => ({ value: t, label: t }))}
                    .error=${this.err(`wochenplan.${wd}.ende`)}
                    @change=${(e: Event) => { d.ende = (e.currentTarget as HTMLElement & { value: string }).value; this.changed() }}></fv-chips>`
              })}</div>`
            : nothing}`
        : nothing}`
  }
  private meals() {
    const o = this.offer
    const days = chosen(this.plan)
    const mealDays = days.filter((wd) => o.mealDays.includes(wd))
    const noMeal = days.filter((wd) => !o.mealDays.includes(wd))
    const common = commonMeal(this.plan, o)
    const opts = mealChoices.map(([v, l]) => ({ value: v, label: l }))
    const missing = mealDays.filter((wd) => !this.plan[wd].essen)
    const differ = !common && missing.length < mealDays.length
    // An error on a day that has a meal (from the server) can only show in the list per day.
    const openPerDay = this.perDayMeal || differ || mealDays.some((wd) => this.plan[wd].essen && this.errors[`wochenplan.${wd}.essen`])
    return html`${noMeal.map((wd) => html`<p class="hint">Am ${long(wd)} gibt es kein Mittagessen.</p>`)}
      ${mealDays.length === 0 && days.length
        ? html`<p>An den gewählten Tagen gibt es kein Mittagessen.</p>`
        : mealDays.length
          ? html`<fv-chips label=${this.show === 'alles' ? 'Essen an allen Tagen mit Essen' : 'Essen an allen Betreuungstagen'} required .value=${live(common)} .options=${opts}
                .hint=${differ ? 'je Tag verschieden' : ''} .error=${!openPerDay && missing.length === 1 ? this.err(`wochenplan.${missing[0]}.essen`) : !openPerDay && missing.some((wd) => this.errors[`wochenplan.${wd}.essen`]) ? 'Bitte ein Essen oder ‚kein Essen‘ wählen.' : ''}
                @change=${(e: Event) => { applyMeal(this.plan, (e.currentTarget as HTMLElement & { value: string }).value, o); this.changed() }}></fv-chips>
              <button type="button" class="link" aria-expanded=${openPerDay ? 'true' : 'false'} @click=${() => (this.perDayMeal = !openPerDay)}>Je Tag anders wählen</button>
              ${openPerDay
                ? html`<div class="per-day">${mealDays.map((wd) => html`<fv-chips label=${`Essen am ${long(wd)}`} required .value=${live(this.plan[wd].essen)} .options=${opts}
                    .error=${this.err(`wochenplan.${wd}.essen`)}
                    @change=${(e: Event) => { this.plan[wd].essen = (e.currentTarget as HTMLElement & { value: string }).value; this.changed() }}></fv-chips>`)}</div>`
                : nothing}`
          : nothing}`
  }
  render() {
    if (this.show === 'zeiten') return this.times()
    if (this.show === 'essen') return this.meals()
    return html`<h3>Betreuungstage und Zeiten</h3>${this.times()}<h3>Mittagessen</h3>${this.meals()}`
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
