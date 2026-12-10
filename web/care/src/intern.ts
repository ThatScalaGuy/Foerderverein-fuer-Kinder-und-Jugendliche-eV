import '../../ui/src/styles.css'
import '../../ui/src/intern.css'
import { html, nothing } from 'lit'
import { api, query, hasRole, type ApiError } from '../../ui/src/api'
import { Page, startIntern, stamp, shared, asError, errorContent, type NavGroup } from '../../ui/src/page'
import { weekdayDay, today } from '../../ui/src/format'
import { navigate } from '../../ui/src/router'
import { defineOps, opsRoutes, opsNav, failedMails, FvTexts } from '../../ui/src/ops'
import type { Hit } from '../../ui/src/search'
import '../../ui/src/search'
import { mealLabel } from './plan'
import { TEAM, LEAD, OPS, type Year, type Holiday } from './common'
import './entry'
import './intern-lunch'
import './intern-holiday'
import './intern-tariffs'

interface Today {
  datum: string
  schuljahr?: Year
  tagesliste?: { vorname: string; nachname: string; klasse: string; ende: string; essen: string }[]
  essen?: { vegetarisch: number; nicht_vegetarisch: number; gesamt: number }
  neue_anmeldungen?: number
  naechste_ferientage: { id: string; datum: string; zeitraum: string; kapazitaet: number; gebucht: number }[]
}
interface Child {
  id: string
  vorname: string
  nachname: string
  klasse: string
  buchungsnummer?: string
}

// The start page and the sidebar ask for the same lists at the same moment; they share one request.
const loadYears = shared(() => api.get<Year[]>('/internal/lunch/school-years'))
const loadPeriods = shared(() => api.get<Holiday[]>('/internal/holiday/periods'))

/** frame is what the sidebar knows: the lists, the counters and the year the counter belongs to. */
const frame = { years: [] as Year[], periods: [] as Holiday[], loaded: false, fresh: 0, freshFor: '', failed: 0 }
type Ref = { kennung: string; bezeichnung: string }

/** chosen is the school year or period of the sidebar: the one in the address, else the last chosen in this tab, else the default. */
function chosen<T extends Ref>(kind: 'lunch' | 'holiday', list: T[], fallback: () => T | undefined): T | Ref | undefined {
  const key = `bt-${kind}`
  const m = location.pathname.match(kind === 'lunch' ? /^\/internal\/lunch\/([^/]+)/ : /^\/internal\/holiday\/([^/]+)/)
  const slug = m ? decodeURIComponent(m[1]) : sessionStorage.getItem(key)
  if (m) sessionStorage.setItem(key, slug!)
  const found = slug ? list.find((x) => x.kennung === slug) : undefined
  if (found) return found
  // Before the lists arrive, the slug alone keeps the sidebar steady.
  if (slug && (m || !frame.loaded)) return { kennung: slug, bezeichnung: slug }
  return fallback()
}

/** currentYear: the running school year, else the open one that starts next. */
const currentYear = () =>
  chosen('lunch', frame.years, () => {
    const t = today()
    const live = frame.years.filter((y) => y.status !== 'archiviert')
    return (
      live.find((y) => y.status !== 'entwurf' && y.beginn <= t && t <= y.ende) ??
      live.filter((y) => y.status === 'offen' && y.beginn > t).sort((a, b) => a.beginn.localeCompare(b.beginn))[0]
    )
  })

const firstDay = (p: Holiday, from: string) => p.tage.map((d) => d.datum).filter((d) => d >= from).sort()[0]

/** currentPeriod: the period that is not archived and has the next day from today on. */
const currentPeriod = () =>
  chosen('holiday', frame.periods, () => {
    const t = today()
    return frame.periods
      .filter((p) => p.status !== 'archiviert' && firstDay(p, t))
      .sort((a, b) => firstDay(a, t).localeCompare(firstDay(b, t)))[0]
  })

const under = (prefix: string) => (p: string) => p.startsWith(prefix)

function nav(): NavGroup[] {
  const y = currentYear()
  const p = currentPeriod()
  // A newly chosen year needs its own counter.
  if (frame.loaded && y && y.kennung !== frame.freshFor) {
    frame.freshFor = y.kennung
    frame.fresh = 0
    queueMicrotask(() => document.dispatchEvent(new Event('fv-changed')))
  }
  const lunch = y ? `/internal/lunch/${y.kennung}` : ''
  const holiday = p ? `/internal/holiday/${p.kennung}` : ''
  return [
    { label: 'Arbeit', roles: TEAM, items: [{ href: '/internal/', label: 'Heute' }] },
    {
      label: 'Mittag',
      roles: TEAM,
      note: y ? html`${y.bezeichnung} · <a href="/internal/lunch">wechseln<span class="visually-hidden"> (Schuljahr)</span></a>` : undefined,
      items: y
        ? [
            { href: `${lunch}/day/${today()}`, label: 'Tagesliste', match: under(`${lunch}/day/`) },
            { href: `${lunch}/registrations`, label: 'Anmeldungen', match: under(`${lunch}/registrations`), count: frame.freshFor === y.kennung ? frame.fresh : 0 },
            { href: `${lunch}/meals/${today()}`, label: 'Essensmengen', match: under(`${lunch}/meals/`) },
            { href: lunch, label: 'Einstellungen', roles: LEAD, exact: true },
          ]
        : [{ href: '/internal/lunch', label: 'Schuljahre', exact: true }],
    },
    {
      label: 'Ferien',
      roles: TEAM,
      note: p ? html`${p.bezeichnung} · <a href="/internal/holiday">wechseln<span class="visually-hidden"> (Ferienzeitraum)</span></a>` : undefined,
      items: p
        ? [
            { href: `${holiday}/occupancy`, label: 'Belegung', match: (x: string) => x.startsWith(`${holiday}/occupancy`) || x.startsWith(`${holiday}/day/`) },
            { href: `${holiday}/bookings`, label: 'Buchungen', match: under(`${holiday}/bookings`) },
            { href: holiday, label: 'Einstellungen', roles: LEAD, exact: true },
          ]
        : [{ href: '/internal/holiday', label: 'Zeiträume', exact: true }],
    },
    {
      label: 'Kommunikation',
      roles: LEAD,
      items: [
        { href: '/internal/mailings', label: 'Rundmail' },
        { href: '/internal/texts', label: 'Texte' },
      ],
    },
    tariffNav(opsNav(OPS, frame.failed)),
  ]
}

/** tariffNav adds the care tariffs to the Betrieb group of the sidebar. */
function tariffNav(g: NavGroup): NavGroup {
  return { ...g, items: [...g.items, { href: '/internal/ops/tariffs', label: 'Tarife' }] }
}

async function refresh() {
  if (hasRole(...TEAM)) {
    const [ys, ps] = await Promise.allSettled([loadYears(), loadPeriods()])
    if (ys.status === 'fulfilled') frame.years = ys.value
    if (ps.status === 'fulfilled') frame.periods = ps.value
    frame.loaded = true
    const y = currentYear()
    frame.freshFor = y?.kennung ?? ''
    frame.fresh = y ? await api.get<unknown[]>(`/internal/lunch/school-years/${y.kennung}/registrations${query({ status: 'eingegangen' })}`).then((r) => r.length, () => 0) : 0
  }
  if (hasRole(...OPS)) frame.failed = await failedMails().catch(() => 0)
}

/** childHits searches the children of the chosen school year and holiday period. */
async function childHits(q: string): Promise<Hit[]> {
  const y = currentYear()
  const p = currentPeriod()
  const [lunch, holiday] = await Promise.allSettled([
    y ? api.get<Child[]>(`/internal/lunch/school-years/${y.kennung}/registrations${query({ kind: q })}`) : Promise.resolve([]),
    p ? api.get<Child[]>(`/internal/holiday/periods/${p.kennung}/bookings${query({ kind: q })}`) : Promise.resolve([]),
  ])
  if (lunch.status === 'rejected' && holiday.status === 'rejected') throw lunch.reason
  const list = (r: PromiseSettledResult<Child[]>) => (r.status === 'fulfilled' ? r.value : [])
  return [
    ...list(lunch).map((c) => ({ label: `${c.nachname}, ${c.vorname}`, detail: `Mittag · ${c.klasse}`, href: `/internal/lunch/${y!.kennung}/registrations/${c.id}` })),
    ...list(holiday).map((c) => ({ label: `${c.nachname}, ${c.vorname}`, detail: `Ferien · Nr. ${c.buchungsnummer} · ${c.klasse}`, href: `/internal/holiday/${p!.kennung}/bookings/${c.id}` })),
  ].slice(0, 8)
}

function childQuery(q: string) {
  const y = currentYear()
  const p = currentPeriod()
  if (y) navigate(`/internal/lunch/${y.kennung}/registrations${query({ suche: q, status: 'alle' })}`)
  else if (p) navigate(`/internal/holiday/${p.kennung}/bookings${query({ suche: q })}`)
}

type Fresh = { jahr: Year; anzahl: number | null }

class BtToday extends Page {
  d: Today | null = null
  fresh: Fresh[] | ApiError | null = null
  /** daySlug maps a holiday day id to its period, for the link to the day list. */
  daySlug = new Map<string, string>()
  async load() {
    const more = Promise.all([
      loadYears()
        .then((ys) => Promise.all(ys.filter((y) => y.status !== 'archiviert').map(async (jahr) => ({
          jahr,
          anzahl: await api.get<unknown[]>(`/internal/lunch/school-years/${jahr.kennung}/registrations${query({ status: 'eingegangen' })}`).then((r) => r.length, () => null),
        }))))
        .catch(asError),
      loadPeriods().then((ps) => new Map(ps.flatMap((p) => p.tage.map((t) => [t.id, p.kennung] as const))), () => new Map<string, string>()),
    ])
    this.d = await api.get<Today>('/internal/today')
    ;[this.fresh, this.daySlug] = await more
  }
  private dayLink(t: Today['naechste_ferientage'][number]) {
    const slug = this.daySlug.get(t.id)
    return slug ? html`<a href=${`/internal/holiday/${slug}/day/${t.datum}`}>Tagesliste<span class="visually-hidden"> ${weekdayDay(t.datum)}</span></a>` : nothing
  }
  view() {
    const d = this.d!
    const y = d.schuljahr
    const list = d.tagesliste ?? []
    const next = d.naechste_ferientage[0]
    const year = y ?? currentYear()
    const period = currentPeriod()
    const groups = [...new Set(list.map((c) => c.ende))].sort()
    return html`<h1>Heute, ${weekdayDay(d.datum)}</h1>
      ${stamp()}
      <p class="quick no-print">
        ${year ? html`<a class="button" href=${`/internal/lunch/${year.kennung}/registrations/new`}>Anmeldung erfassen</a>` : nothing}
        ${period ? html`<a class="button" href=${`/internal/holiday/${period.kennung}/bookings/new`}>Ferienbuchung erfassen</a>` : nothing}
        ${list.length ? html`<button type="button" @click=${() => window.print()}>Tagesliste drucken</button>` : nothing}
      </p>
      <div class="tiles no-print">
        <section class="card">
          <h2>Mittag heute</h2>
          ${y
            ? html`<p><strong class="figure">${list.length}</strong> ${list.length === 1 ? 'Kind' : 'Kinder'}</p>
                <p>Essen: ${d.essen!.vegetarisch} vegetarisch, ${d.essen!.nicht_vegetarisch} nicht vegetarisch</p>
                <p><a href=${`/internal/lunch/${y.kennung}/meals/${d.datum}`}>Essensmengen</a></p>`
            : html`<p>Heute keine Mittagsbetreuung.</p>`}
        </section>
        <section class="card">
          <h2>Neue Anmeldungen</h2>
          ${this.fresh instanceof Error
            ? html`<fv-meldung kind="fehler">${errorContent(this.fresh)}</fv-meldung>`
            : !this.fresh?.length
              ? html`<p>Kein Schuljahr offen.</p>`
              : this.fresh.map((f) => f.anzahl === null ? html`<p>${f.jahr.bezeichnung}: gerade nicht abrufbar</p>` : html`<p><strong>${f.anzahl}</strong> in ${f.jahr.bezeichnung}
                  ${f.anzahl ? html`<a href=${`/internal/lunch/${f.jahr.kennung}/registrations${query({ status: 'eingegangen' })}`}>Prüfen<span class="visually-hidden">: ${f.jahr.bezeichnung}</span></a>` : nothing}</p>`)}
        </section>
        <section class="card">
          <h2>Nächster Ferientag</h2>
          ${next
            ? html`<p><strong>${weekdayDay(next.datum)}</strong>, ${next.zeitraum}</p><p>${next.gebucht} von ${next.kapazitaet} belegt</p><p>${this.dayLink(next)}</p>`
            : html`<p>Keine Ferientage in den nächsten 14 Tagen.</p>`}
        </section>
      </div>
      ${y
        ? html`<h2>Tagesliste Mittag</h2>
            ${list.length === 0
              ? html`<p class="empty-note">Heute ist kein Kind angemeldet.</p>`
              : groups.map((g) => html`<section class="day-group"><h3>bis ${g} Uhr (${list.filter((c) => c.ende === g).length})</h3>
                  <ul>${list.filter((c) => c.ende === g).map((c) => html`<li>${c.nachname}, ${c.vorname} (${c.klasse}), ${mealLabel(c.essen)}</li>`)}</ul></section>`)}`
        : nothing}
      <h2 class="no-print">Nächste Ferientage</h2>
      ${d.naechste_ferientage.length === 0
        ? html`<p class="empty-note no-print">Keine Ferientage in den nächsten 14 Tagen.</p>`
        : html`<ul class="no-print">${d.naechste_ferientage.map((t) => html`<li>${weekdayDay(t.datum)}, ${t.zeitraum}: ${t.gebucht} von ${t.kapazitaet} belegt${t.gebucht >= t.kapazitaet ? html` <strong class="full">voll</strong>` : nothing} ${this.dayLink(t)}</li>`)}</ul>`}`
  }
}
customElements.define('bt-heute', BtToday)
defineOps(OPS)
FvTexts.labels = { privacy: 'Datenschutzhinweise', lunch_notice: 'Hinweis Mittagsformular', holiday_notice: 'Hinweis Ferienformular' }

void startIntern(
  'Betreuung intern',
  nav,
  [
    { path: '/internal', render: () => html`<bt-heute></bt-heute>` },
    { path: '/internal/lunch', render: () => html`<bt-schuljahre></bt-schuljahre>` },
    { path: '/internal/lunch/:slug', render: (p) => html`<bt-schuljahr .slug=${p.slug}></bt-schuljahr>` },
    { path: '/internal/lunch/:slug/registrations', render: (p) => html`<bt-anmeldungen .slug=${p.slug}></bt-anmeldungen>` },
    { path: '/internal/lunch/:slug/registrations/new', render: (p) => html`<bt-mittag-erfassen .slug=${p.slug}></bt-mittag-erfassen>` },
    { path: '/internal/lunch/:slug/registrations/:rid', render: (p) => html`<bt-anmeldung .slug=${p.slug} .rid=${p.rid}></bt-anmeldung>` },
    { path: '/internal/lunch/:slug/day/:datum', render: (p) => html`<bt-tagesliste .slug=${p.slug} .date=${p.datum}></bt-tagesliste>` },
    { path: '/internal/lunch/:slug/meals/:datum', render: (p) => html`<bt-essensliste .slug=${p.slug} .date=${p.datum || today()}></bt-essensliste>` },
    { path: '/internal/holiday', render: () => html`<bt-zeitraeume></bt-zeitraeume>` },
    { path: '/internal/holiday/:slug', render: (p) => html`<bt-zeitraum .slug=${p.slug}></bt-zeitraum>` },
    { path: '/internal/holiday/:slug/occupancy', render: (p) => html`<bt-belegung .slug=${p.slug}></bt-belegung>` },
    { path: '/internal/holiday/:slug/bookings', render: (p) => html`<bt-buchungen .slug=${p.slug}></bt-buchungen>` },
    { path: '/internal/holiday/:slug/bookings/new', render: (p) => html`<bt-buchung-erfassen .slug=${p.slug}></bt-buchung-erfassen>` },
    { path: '/internal/holiday/:slug/bookings/:bid', render: (p) => html`<bt-buchung .slug=${p.slug} .bid=${p.bid}></bt-buchung>` },
    { path: '/internal/holiday/:slug/day/:datum', render: (p) => html`<bt-ferien-tag .slug=${p.slug} .date=${p.datum}></bt-ferien-tag>` },
    { path: '/internal/ops/tariffs', render: () => html`<bt-tarife></bt-tarife>` },
    ...opsRoutes(true, true),
  ],
  [...TEAM, ...OPS],
  {
    refresh,
    search: () =>
      hasRole(...TEAM)
        ? html`<fv-suchfeld label="Kinder suchen" hideLabel clear placeholder="Suche: Kind in Mittag und Ferien ( / )" .load=${childHits}
            @hit=${(e: CustomEvent<Hit>) => navigate(e.detail.href!)} @query=${(e: CustomEvent<string>) => childQuery(e.detail)}></fv-suchfeld>`
        : html``,
  },
)
