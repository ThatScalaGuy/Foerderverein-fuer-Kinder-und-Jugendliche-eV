import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api } from '../../ui/src/api'
import { Page, startIntern, stamp } from '../../ui/src/page'
import { weekdayDay, today } from '../../ui/src/format'
import { defineOps, opsRoutes, FvTexts } from '../../ui/src/ops'
import { mealLabel } from './plan'
import { TEAM, LEAD, OPS, type Year } from './common'
import './entry'
import './intern-lunch'
import './intern-holiday'

interface Today {
  datum: string
  schuljahr?: Year
  tagesliste?: { vorname: string; nachname: string; klasse: string; ende: string; essen: string }[]
  essen?: { vegetarisch: number; nicht_vegetarisch: number; gesamt: number }
  neue_anmeldungen?: number
  naechste_ferientage: { id: string; datum: string; zeitraum: string; kapazitaet: number; gebucht: number }[]
}

class BtToday extends Page {
  d: Today | null = null
  async load() {
    this.d = await api.get<Today>('/internal/today')
  }
  view() {
    const d = this.d!
    const y = d.schuljahr
    return html`<h1>Heute, ${weekdayDay(d.datum)}</h1>
      ${stamp()}
      <div class="cards">
        ${y
          ? html`<div class="card"><h2>Mittag</h2><p class="figure">${d.tagesliste!.length}</p><p>Kinder heute</p>
              <p>Essen: ${d.essen!.vegetarisch} vegetarisch, ${d.essen!.nicht_vegetarisch} nicht vegetarisch</p>
              <a href=${`/internal/lunch/${y.kennung}/day/${d.datum}`}>Tagesliste</a></div>
            <div class="card"><h2>Neue Anmeldungen</h2><p class="figure">${d.neue_anmeldungen}</p>
              <a href=${`/internal/lunch/${y.kennung}/registrations?status=eingegangen`}>Prüfen</a></div>`
          : html`<div class="card"><h2>Mittag</h2><p>Kein laufendes Schuljahr.</p></div>`}
      </div>
      ${y && d.tagesliste!.length
        ? html`<h2>Tagesliste Mittag</h2><ul>${d.tagesliste!.map((p) => html`<li>${p.ende} Uhr: ${p.nachname}, ${p.vorname} (${p.klasse}), ${mealLabel(p.essen)}</li>`)}</ul>`
        : nothing}
      <h2>Nächste Ferientage</h2>
      ${d.naechste_ferientage.length === 0 ? html`<p>Keine Ferientage in den nächsten 14 Tagen.</p>` : nothing}
      <ul>${d.naechste_ferientage.map((t) => html`<li>${weekdayDay(t.datum)}, ${t.zeitraum}: ${t.gebucht} von ${t.kapazitaet} belegt</li>`)}</ul>`
  }
}
customElements.define('bt-heute', BtToday)
defineOps(OPS)
FvTexts.labels = { privacy: 'Datenschutzhinweise', lunch_notice: 'Hinweis Mittagsformular', holiday_notice: 'Hinweis Ferienformular' }

void startIntern(
  'Betreuung intern',
  [
    {
      label: 'Arbeit',
      roles: TEAM,
      items: [
        { href: '/internal/', label: 'Heute' },
        { href: '/internal/lunch', label: 'Mittag' },
        { href: '/internal/holiday', label: 'Ferien' },
      ],
    },
    {
      label: 'Kommunikation',
      roles: LEAD,
      items: [
        { href: '/internal/mailings', label: 'Rundmail' },
        { href: '/internal/texts', label: 'Texte' },
      ],
    },
    { label: 'Betrieb', roles: OPS, variant: 'ops', items: [{ href: '/internal/ops', label: 'Status' }] },
  ],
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
    ...opsRoutes(true, true),
  ],
  [...TEAM, ...OPS],
)
