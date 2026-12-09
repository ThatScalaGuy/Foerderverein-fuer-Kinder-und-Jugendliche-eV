import '../../ui/src/styles.css'
import { html, nothing } from 'lit'
import { api } from '../../ui/src/api'
import { Page, startIntern, stamp } from '../../ui/src/page'
import { weekdayDay, today } from '../../ui/src/format'
import { defineOps, opsRoutes, FvTexts } from '../../ui/src/ops'
import { mealLabel } from './plan'
import { TEAM, LEAD, type Year } from './common'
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
    this.d = await api.get<Today>('/intern/heute')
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
              <a href=${`/intern/mittag/${y.kennung}/tag/${d.datum}`}>Tagesliste</a></div>
            <div class="card"><h2>Neue Anmeldungen</h2><p class="figure">${d.neue_anmeldungen}</p>
              <a href=${`/intern/mittag/${y.kennung}/anmeldungen?status=eingegangen`}>Prüfen</a></div>`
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
defineOps()
FvTexts.labels = { privacy: 'Datenschutzhinweise', lunch_notice: 'Hinweis Mittagsformular', holiday_notice: 'Hinweis Ferienformular' }

void startIntern(
  'Betreuung intern',
  [
    { href: '/intern/', label: 'Heute' },
    { href: '/intern/mittag', label: 'Mittag' },
    { href: '/intern/ferien', label: 'Ferien' },
    { href: '/intern/post', label: 'Rundmail', roles: LEAD },
    { href: '/intern/texte', label: 'Texte', roles: LEAD },
    { href: '/intern/betrieb', label: 'Betrieb', roles: LEAD },
  ],
  [
    { path: '/intern', render: () => html`<bt-heute></bt-heute>` },
    { path: '/intern/mittag', render: () => html`<bt-schuljahre></bt-schuljahre>` },
    { path: '/intern/mittag/:slug', render: (p) => html`<bt-schuljahr .slug=${p.slug}></bt-schuljahr>` },
    { path: '/intern/mittag/:slug/anmeldungen', render: (p) => html`<bt-anmeldungen .slug=${p.slug}></bt-anmeldungen>` },
    { path: '/intern/mittag/:slug/anmeldungen/neu', render: (p) => html`<bt-mittag-erfassen .slug=${p.slug}></bt-mittag-erfassen>` },
    { path: '/intern/mittag/:slug/anmeldungen/:rid', render: (p) => html`<bt-anmeldung .slug=${p.slug} .rid=${p.rid}></bt-anmeldung>` },
    { path: '/intern/mittag/:slug/tag/:datum', render: (p) => html`<bt-tagesliste .slug=${p.slug} .date=${p.datum}></bt-tagesliste>` },
    { path: '/intern/mittag/:slug/essen/:datum', render: (p) => html`<bt-essensliste .slug=${p.slug} .date=${p.datum || today()}></bt-essensliste>` },
    { path: '/intern/ferien', render: () => html`<bt-zeitraeume></bt-zeitraeume>` },
    { path: '/intern/ferien/:slug', render: (p) => html`<bt-zeitraum .slug=${p.slug}></bt-zeitraum>` },
    { path: '/intern/ferien/:slug/belegung', render: (p) => html`<bt-belegung .slug=${p.slug}></bt-belegung>` },
    { path: '/intern/ferien/:slug/buchungen', render: (p) => html`<bt-buchungen .slug=${p.slug}></bt-buchungen>` },
    { path: '/intern/ferien/:slug/buchungen/neu', render: (p) => html`<bt-buchung-erfassen .slug=${p.slug}></bt-buchung-erfassen>` },
    { path: '/intern/ferien/:slug/buchungen/:bid', render: (p) => html`<bt-buchung .slug=${p.slug} .bid=${p.bid}></bt-buchung>` },
    { path: '/intern/ferien/:slug/tag/:datum', render: (p) => html`<bt-ferien-tag .slug=${p.slug} .date=${p.datum}></bt-ferien-tag>` },
    ...opsRoutes(true, true),
  ],
  TEAM,
)
