// Weekly plan and day choice elements, used by the public forms and by staff.
// The pure functions below have no DOM, so tests can check them one by one.

import { html, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import { LightElement, fieldText } from '../../ui/src/elements'
import { addDays, day, weekdays, weekdayDay } from '../../ui/src/format'
import { ApiError } from '../../ui/src/api'
import '../../ui/src/chips'

export type Plan = Record<string, { ende: string; essen: string; hausaufgaben?: boolean }>

/** Tariff covers up to tage care days a week, of which up to lange_tage end after Pricing.kurz_bis. */
export interface Tariff {
  name: string
  tage: number
  lange_tage: number
  preis_cent: number
}
/** Pricing is the tariff setup of a school year. Prices are information only, billing is outside the system. */
export interface Pricing {
  tarife: Tariff[]
  kurz_bis: string
  aufpreis_nichtmitglied_cent: number
  essen_je_tag_cent: number
}
/** Quote is the monthly amount of a plan, as the server stores it. */
export interface Quote {
  name: string
  tarif_cent: number
  essen_cent: number
  gesamt_cent: number
}
export const noPricing: Pricing = { tarife: [], kurz_bis: '', aufpreis_nichtmitglied_cent: 0, essen_je_tag_cent: 0 }

const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
export const euro = (cents: number) => euroFormat.format(cents / 100)

/** quote mirrors the server: the cheapest tariff that covers the care days and the long days, on equal price the first.
 * undefined: the year has no tariffs. null: no tariff covers the plan. */
export function quote(plan: Plan, p: Pricing, member: boolean): Quote | null | undefined {
  if (p.tarife.length === 0) return undefined
  const days = weekdays.map(([wd]) => plan[wd]).filter((d) => d?.ende)
  const long = days.filter((d) => d.ende > p.kurz_bis).length
  const meals = days.filter((d) => d.essen && d.essen !== 'kein').length
  let best: Tariff | undefined
  for (const t of p.tarife) if (t.tage >= days.length && t.lange_tage >= long && (!best || t.preis_cent < best.preis_cent)) best = t
  if (!best) return null
  const tarif = best.preis_cent + (member ? 0 : p.aufpreis_nichtmitglied_cent)
  const essen = meals * p.essen_je_tag_cent
  return { name: best.name, tarif_cent: tarif, essen_cent: essen, gesamt_cent: tarif + essen }
}

/** quoteText: "Tarif Vario 95,00 € · Essen 75,00 € · zusammen 170,00 € im Monat". */
export function quoteText(q: Quote): string {
  return q.essen_cent ? `Tarif ${q.name} ${euro(q.tarif_cent)} · Essen ${euro(q.essen_cent)} · zusammen ${euro(q.gesamt_cent)} im Monat` : `Tarif ${q.name} ${euro(q.tarif_cent)} im Monat`
}

/** homeworkFits mirrors the server: homework care needs a homework weekday and a day that ends after kurz_bis. */
export function homeworkFits(wd: string, end: string, homeworkDays: string[], p: Pricing): boolean {
  return !!end && homeworkDays.includes(wd) && (!p.kurz_bis || end > p.kurz_bis)
}

/** dropHomework removes homework from days where it no longer fits, e.g. after a shorter end time. */
export function dropHomework(plan: Plan, homeworkDays: string[], p: Pricing): void {
  for (const wd of Object.keys(plan)) if (plan[wd].hausaufgaben && !homeworkFits(wd, plan[wd].ende, homeworkDays, p)) delete plan[wd].hausaufgaben
}

/** homeworkSummary: "Hausaufgaben Mo, Di" or "". */
export function homeworkSummary(plan: Plan): string {
  const days = weekdays.map(([wd]) => wd).filter((wd) => plan[wd]?.hausaufgaben)
  return days.length ? `Hausaufgaben ${days.map(short).join(', ')}` : ''
}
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
    homeworkDays: { attribute: false }, pricing: { attribute: false },
    perDayEnd: { state: true }, perDayMeal: { state: true },
  }
  declare plan: Plan
  declare endTimes: Record<string, string[]>
  declare mealDays: string[]
  declare errors: Record<string, string>
  declare show: 'zeiten' | 'essen' | 'alles'
  declare homeworkDays: string[]
  declare pricing: Pricing
  declare perDayEnd: boolean
  declare perDayMeal: boolean
  constructor() {
    super()
    this.errors = {}
    this.endTimes = {}
    this.mealDays = []
    this.homeworkDays = []
    this.pricing = noPricing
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
    dropHomework(this.plan, this.homeworkDays, this.pricing)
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
    // A day without the chosen time opens the list per day by itself. A pick in the list keeps it open.
    const openPerDay =
      this.perDayEnd || (missing.length > 0 && missing.length < days.length) || days.some((wd) => this.plan[wd].ende && this.errors[`wochenplan.${wd}.ende`])
    const lastPick = days.map((wd) => this.plan[wd].ende).find(Boolean) ?? ''
    return html`<div class="quick"><span>Schnellwahl</span>
        <button type="button" @click=${() => this.days(offered)}>Alle Tage</button>
        ${allMoFr ? html`<button type="button" @click=${() => this.days(['mo', 'tu', 'we', 'th'])}>Mo bis Do</button>` : nothing}
      </div>
      <fv-chips label="An welchen Tagen?" required multiple .value=${live(days)} .error=${this.errors['wochenplan'] === 'kein_tarif' ? 'Für diese Auswahl gibt es keinen Tarif. Bitte weniger Tage oder kürzere Zeiten wählen.' : this.err('wochenplan') ? 'Bitte mindestens einen Betreuungstag wählen.' : ''}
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
                    @change=${(e: Event) => { d.ende = (e.currentTarget as HTMLElement & { value: string }).value; this.perDayEnd = true; this.changed() }}></fv-chips>`
              })}</div>`
            : nothing}
          ${this.homework(days)}`
        : nothing}`
  }
  /** homework offers homework care on the chosen days where it fits. It is optional and does not change the tariff. */
  private homework(days: string[]) {
    if (this.homeworkDays.length === 0) return nothing
    const fits = days.filter((wd) => homeworkFits(wd, this.plan[wd].ende, this.homeworkDays, this.pricing))
    const offered = this.homeworkDays.map(short).join(', ')
    const after = this.pricing.kurz_bis ? ` mit Betreuung nach ${this.pricing.kurz_bis} Uhr` : ''
    if (fits.length === 0) return html`<p class="hint">Hausaufgabenbetreuung gibt es ${offered}${after}.</p>`
    return html`<fv-chips label="Hausaufgabenbetreuung" multiple .value=${live(fits.filter((wd) => this.plan[wd].hausaufgaben))}
      .options=${fits.map((wd) => ({ value: wd, label: short(wd), name: long(wd) }))} hint="freiwillig, an welchen Tagen?"
      .error=${fits.map((wd) => this.err(`wochenplan.${wd}.hausaufgaben`)).find(Boolean) ?? ''}
      @change=${(e: Event) => {
        const on = (e.currentTarget as HTMLElement & { value: string[] }).value
        for (const wd of fits) this.plan[wd].hausaufgaben = on.includes(wd) || undefined
        this.changed()
      }}></fv-chips>`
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
                    @change=${(e: Event) => { this.plan[wd].essen = (e.currentTarget as HTMLElement & { value: string }).value; this.perDayMeal = true; this.changed() }}></fv-chips>`)}</div>`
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
  return html`<ul>${rows.map(([wd, name]) => html`<li>${name}: bis ${plan[wd].ende} Uhr${mealDays.includes(wd) ? `, ${mealLabel(plan[wd].essen)}` : ''}${plan[wd].hausaufgaben ? ', Hausaufgaben' : ''}</li>`)}</ul>`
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

/** Week is one row of the holiday grid. cols holds a day or null per column, Monday first. */
export interface Week {
  monday: string
  cols: (Day | null)[]
}

const dayShort = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const weekdayOf = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
/** shortDay: "Di 03.08." */
export const shortDay = (d: string) => `${dayShort[weekdayOf(d)]} ${day(d).slice(0, 6)}`

/** weeksOf groups days into calendar weeks with 5 columns, or 7 when a day falls on a weekend. */
export function weeksOf(days: Day[]): { weeks: Week[]; cols: number } {
  const cols = days.some((d) => [0, 6].includes(weekdayOf(d.datum))) ? 7 : 5
  const weeks: Week[] = []
  for (const d of [...days].sort((a, b) => a.datum.localeCompare(b.datum))) {
    const idx = (weekdayOf(d.datum) + 6) % 7
    const monday = addDays(d.datum, -idx)
    let w = weeks.find((x) => x.monday === monday)
    if (!w) weeks.push((w = { monday, cols: Array(cols).fill(null) }))
    w.cols[idx] = d
  }
  return { weeks, cols }
}

/** Choice maps a day id to the pickup time. "" means no time chosen yet. */
export type Choice = Map<string, string>

/** commonPick is the pickup time all chosen days with a time share, or "". */
export function commonPick(choice: Choice): string {
  const t = new Set([...choice.values()].filter(Boolean))
  return t.size === 1 ? [...t][0] : ''
}

/** choiceErrors checks the days like the server: at least one, at most 60, each with a pickup time. */
export function choiceErrors(choice: Choice): Record<string, string> {
  if (choice.size === 0) return { tage: 'pflicht' }
  if (choice.size > 60) return { tage: 'zu_viele' }
  if ([...choice.values()].some((t) => !t)) return { tage: 'ungueltig' }
  return {}
}

/** checkChoice throws the errors of choiceErrors as an API error, for staff forms. */
export function checkChoice(choice: Choice): void {
  const f = choiceErrors(choice)
  if (Object.keys(f).length) throw new ApiError(422, 'validierung', '', f)
}

/** choiceSummary: "Mo 02.08., Di 03.08. um 16:00 · Mi 04.08. um 12:00". */
export function choiceSummary(choice: Choice, days: Day[]): string {
  const parts: [string[], string][] = []
  for (const d of days) {
    if (!choice.has(d.id)) continue
    const t = choice.get(d.id)!
    const p = parts.find(([, x]) => x === t)
    if (p) p[0].push(shortDay(d.datum))
    else parts.push([[shortDay(d.datum)], t])
  }
  return parts.map(([n, t]) => `${n.join(', ')} um ${t}`).join(' · ')
}

function places(d: Day, waitlist: boolean): { text: string; long: string; cls: string } {
  if (d.frei <= 0) return waitlist ? { text: 'voll · Warteliste', long: 'voll, Warteliste möglich', cls: 'full' } : { text: 'voll', long: 'voll', cls: 'full' }
  if (d.frei === 1) return { text: '1 frei · letzter Platz', long: '1 Platz frei, letzter Platz', cls: 'last' }
  return { text: `${d.frei} frei`, long: `${d.frei} Plätze frei`, cls: '' }
}

/** bt-tageswahl: week grid of the holiday days with free places. Full days are locked unless the waitlist is on.
 * Edits choice (day id to pickup time) in place. A new day gets no pickup time unless one is chosen for all. */
export class BtDayChoice extends LightElement {
  static properties = {
    days: { attribute: false }, choice: { attribute: false }, waitlist: { type: Boolean }, errors: { attribute: false },
    staff: { type: Boolean }, changed: { attribute: false }, perDay: { state: true },
  }
  declare days: Day[]
  declare choice: Choice
  declare waitlist: boolean
  declare errors: Record<string, string>
  /** staff shows booked and waiting numbers in each cell. */
  declare staff: boolean
  /** changed holds day ids whose numbers changed with the last refresh; they light up once. */
  declare changed: Set<string>
  declare perDay: boolean
  constructor() {
    super()
    this.days = []
    this.waitlist = false
    this.errors = {}
    this.staff = false
    this.changed = new Set()
    this.perDay = false
  }
  private emit() {
    this.requestUpdate()
    this.dispatchEvent(new Event('choice-change', { bubbles: true }))
  }
  private add(d: Day) {
    const t = commonPick(this.choice)
    this.choice.set(d.id, t && d.zeiten.includes(t) ? t : '')
  }
  private toggleWeek(w: Week) {
    const free = w.cols.filter((d): d is Day => !!d && d.frei > 0)
    if (free.every((d) => this.choice.has(d.id))) for (const d of free) this.choice.delete(d.id)
    else for (const d of free) if (!this.choice.has(d.id)) this.add(d)
    this.emit()
  }
  private cell(d: Day | null) {
    if (!d) return html`<span class="day-cell empty" aria-hidden="true"></span>`
    const on = this.choice.has(d.id)
    const p = places(d, this.waitlist)
    const locked = d.frei <= 0 && !this.waitlist && !on
    const extra = this.staff ? `, ${d.gebucht ?? 0} gebucht${d.warteliste ? `, ${d.warteliste} Warteliste` : ''}` : ''
    return html`<label class="day-cell ${p.cls} ${this.changed.has(d.id) ? 'changed' : ''}">
      <input type="checkbox" .checked=${live(on)} ?disabled=${locked} aria-label=${`${dayShort[weekdayOf(d.datum)]}, ${day(d.datum)}, ${p.long}${extra}`}
        @change=${(e: Event) => {
          if ((e.target as HTMLInputElement).checked) this.add(d)
          else this.choice.delete(d.id)
          this.emit()
        }} />
      <strong aria-hidden="true">${dayShort[weekdayOf(d.datum)]}</strong><span aria-hidden="true">${day(d.datum).slice(0, 6)}</span>
      <span aria-hidden="true">${p.text}</span>
      ${this.staff ? html`<span aria-hidden="true">${d.gebucht ?? 0} geb.${d.warteliste ? ` · ${d.warteliste} WL` : ''}</span>` : nothing}
    </label>`
  }
  private pickup() {
    const days = this.days.filter((d) => this.choice.has(d.id))
    if (days.length === 0) return nothing
    const union = [...new Set(days.flatMap((d) => d.zeiten))].sort()
    const common = commonPick(this.choice)
    const missing = days.filter((d) => !this.choice.get(d.id))
    const differ = !common && missing.length < days.length
    const open = this.perDay || differ || (missing.length > 0 && missing.length < days.length)
    const err = this.errors['tage'] === 'ungueltig' || this.errors['tage'] === 'zeit_ungueltig' ? fieldText(this.errors['tage'], 'tage') : ''
    return html`<fv-chips label="Abholung um" required .value=${live(common)} .options=${union.map((t) => ({ value: t, label: t }))}
        .hint=${differ ? 'je Tag verschieden' : 'für alle gewählten Tage'} .error=${open ? '' : err}
        @change=${(e: Event) => {
          const t = (e.currentTarget as HTMLElement & { value: string }).value
          for (const d of days) this.choice.set(d.id, d.zeiten.includes(t) ? t : '')
          this.emit()
        }}></fv-chips>
      <button type="button" class="link" aria-expanded=${open ? 'true' : 'false'} @click=${() => (this.perDay = !open)}>Je Tag eine andere Abholzeit</button>
      ${open
        ? html`<div class="per-day">${days.map((d) => {
            const t = this.choice.get(d.id) ?? ''
            const last = [...this.choice.values()].find(Boolean)
            return html`${!t && last && !d.zeiten.includes(last) ? html`<p class="day-missing">Am ${weekdayDay(d.datum)} gibt es ${last} nicht. Bitte wählen:</p>` : nothing}
              <fv-chips label=${weekdayDay(d.datum)} required .value=${live(t)} .options=${d.zeiten.map((x) => ({ value: x, label: x }))}
              .error=${!t && err ? 'Bitte eine Abholzeit wählen.' : ''}
              @change=${(e: Event) => { this.choice.set(d.id, (e.currentTarget as HTMLElement & { value: string }).value); this.perDay = true; this.emit() }}></fv-chips>`
          })}</div>`
        : nothing}`
  }
  render() {
    const { weeks, cols } = weeksOf(this.days)
    const dayErr = this.errors['tage'] && !['ungueltig', 'zeit_ungueltig'].includes(this.errors['tage']) ? fieldText(this.errors['tage'], 'tage') : ''
    return html`${this.days.length === 0 ? html`<p>Für diesen Zeitraum sind keine Tage angelegt.</p>` : nothing}
      ${weeks.map((w) => {
        const range = `${day(w.monday).slice(0, 6)} bis ${day(addDays(w.monday, cols - 1)).slice(0, 6)}`
        const id = `week-${w.monday}`
        return html`<fieldset class="week" aria-labelledby=${id}>
          <div class="week-head"><span id=${id}>Woche ${range}</span>
            <button type="button" aria-label=${`Ganze Woche ${range}`} ?disabled=${!w.cols.some((d) => d && d.frei > 0)} @click=${() => this.toggleWeek(w)}>Ganze Woche</button></div>
          <div class="week-grid" style=${`--cols: ${cols}`}>${w.cols.map((d) => this.cell(d))}</div>
        </fieldset>`
      })}
      ${dayErr ? html`<p class="error-text" role="alert">${dayErr}</p>` : nothing}
      ${this.pickup()}`
  }
}

for (const [n, c] of [['bt-wochenplan', BtWeekPlan], ['bt-tageswahl', BtDayChoice]] as const) if (!customElements.get(n)) customElements.define(n, c)
