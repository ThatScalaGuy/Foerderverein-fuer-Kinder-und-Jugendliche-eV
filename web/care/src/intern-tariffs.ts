// Betrieb page: tariffs and prices of the lunch care per school year (D33). Only the operations group sees it.

import { html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { repeat } from 'lit/directives/repeat.js'
import { api, ApiError } from '../../ui/src/api'
import { Page } from '../../ui/src/page'
import { crumbs } from '../../ui/src/list'
import { val, type Year } from './common'
import { euro, type Pricing } from './plan'

/** cents reads "95" or "95,50" as cents. NaN for anything else; save() reports it before sending. */
export function cents(s: string): number {
  const m = s.trim().replace(/\s*€$/, '').match(/^(\d{1,6})(?:[,.](\d{1,2}))?$/)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0')) : NaN
}
const plain = (c: number) => (c / 100).toFixed(2).replace('.', ',')

interface Row {
  name: string
  tage: string
  lange_tage: string
  preis: string
}

export class BtTariffs extends Page {
  years: Year[] = []
  slug = ''
  rows: Row[] = []
  shortUntil = ''
  surcharge = ''
  meal = ''
  /** form renews the inputs when another year is chosen. */
  form = 0
  async load() {
    this.years = (await api.get<Year[]>('/internal/lunch/school-years')).filter((y) => y.status !== 'archiviert')
    const y = this.years.find((x) => x.kennung === this.slug) ?? this.years[0]
    if (y) this.pick(y)
  }
  hasData() {
    return true
  }
  private pick(y: Year) {
    const p = y.preise
    this.actionError = null
    this.slug = y.kennung
    this.rows = p.tarife.map((t) => ({ name: t.name, tage: String(t.tage), lange_tage: String(t.lange_tage), preis: plain(t.preis_cent) }))
    this.shortUntil = p.kurz_bis || '14:00'
    this.surcharge = plain(p.aufpreis_nichtmitglied_cent)
    this.meal = plain(p.essen_je_tag_cent)
    this.form++
    this.requestUpdate()
  }
  private get year() {
    return this.years.find((y) => y.kennung === this.slug)
  }
  private body(): Pricing {
    return {
      kurz_bis: this.shortUntil,
      aufpreis_nichtmitglied_cent: cents(this.surcharge),
      essen_je_tag_cent: cents(this.meal),
      tarife: this.rows.map((r) => ({ name: r.name, tage: Number(r.tage), lange_tage: Number(r.lange_tage), preis_cent: cents(r.preis) })),
    }
  }
  private async save() {
    const y = this.year!
    const ok = await this.act(async () => {
      // JSON turns NaN into null, which the server would store as 0 €.
      const body = this.body()
      const f: Record<string, string> = {}
      if (Number.isNaN(body.aufpreis_nichtmitglied_cent)) f['aufpreis_nichtmitglied_cent'] = 'ungueltig'
      if (Number.isNaN(body.essen_je_tag_cent)) f['essen_je_tag_cent'] = 'ungueltig'
      body.tarife.forEach((t, i) => { if (Number.isNaN(t.preis_cent)) f[`tarife.${i}.preis_cent`] = 'ungueltig' })
      if (Object.keys(f).length) throw new ApiError(422, 'validierung', '', f)
      const saved = await api.put<Year>(`/internal/lunch/school-years/${y.id}/pricing`, body)
      this.years = this.years.map((x) => (x.id === saved.id ? saved : x))
    }, 'Tarife gespeichert. Neue Anmeldungen und Planänderungen nutzen sie ab sofort.', false)
    if (ok) this.pick(this.year!)
  }
  private row(r: Row, i: number) {
    const k = `tarife.${i}`
    const set = (f: keyof Row) => (e: Event) => (r[f] = val(e))
    return html`<fieldset class="tariff-row"><legend>${r.name || `Tarif ${i + 1}`}</legend><div class="row">
      <fv-feld label="Name" required .value=${r.name} .error=${this.fe(`${k}.name`) ? 'Name fehlt oder ist doppelt.' : ''} @input=${set('name')}></fv-feld>
      <fv-feld label="Tage je Woche" type="number" min="1" max="5" required .value=${r.tage} .error=${this.fe(`${k}.tage`) ? '1 bis 5' : ''} @input=${set('tage')}></fv-feld>
      <fv-feld label="davon lange Tage" type="number" min="0" max="5" required .value=${r.lange_tage} .error=${this.fe(`${k}.lange_tage`) ? 'Höchstens so viele wie Tage.' : ''} @input=${set('lange_tage')}></fv-feld>
      <fv-feld label="Euro im Monat" required inputmode="decimal" .value=${r.preis} .error=${this.fe(`${k}.preis_cent`) ? 'Betrag wie 95,00' : ''} @input=${set('preis')}></fv-feld>
      </div>
      <button type="button" class="link" @click=${() => { this.rows = this.rows.filter((x) => x !== r); this.requestUpdate() }}>${r.name || `Tarif ${i + 1}`} entfernen</button>
    </fieldset>`
  }
  view() {
    const y = this.year
    return html`${crumbs([{ label: 'Betrieb', href: '/internal/ops' }, { label: 'Tarife' }])}
      <h1>Tarife Mittagsbetreuung</h1>
      <p class="hint">Das Formular wählt für jede Familie den günstigsten Tarif, der ihre Tage abdeckt, und zeigt ihn mit dem Monatsbetrag.
        Eltern wählen den Tarif nicht selbst. Die Beträge sind eine Information, abgerechnet wird außerhalb des Systems.
        Gespeicherte Anmeldungen behalten ihren Tarif und Preis.</p>
      ${this.years.length === 0
        ? html`<p>Es gibt kein offenes Schuljahr.</p>`
        : html`<label class="field"><span>Schuljahr</span>
            <select @change=${(e: Event) => this.pick(this.years.find((x) => x.kennung === val(e))!)}>
              ${this.years.map((x) => html`<option value=${x.kennung} ?selected=${x.kennung === this.slug}>${x.bezeichnung}</option>`)}
            </select></label>
          ${y
            ? keyed(this.form, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.save() }} novalidate>
                <div class="row">
                  <fv-feld label="Lange Tage enden nach" type="time" required .value=${this.shortUntil} .error=${this.fe('kurz_bis') ? 'Bitte eine Uhrzeit angeben.' : ''}
                    hint="Zum Beispiel 14:00. Ein Tag bis 16:00 zählt dann als langer Tag." @input=${(e: Event) => (this.shortUntil = val(e))}></fv-feld>
                  <fv-feld label="Aufpreis Nichtmitglieder (Euro im Monat)" .value=${this.surcharge} .error=${this.fe('aufpreis_nichtmitglied_cent') ? 'Betrag wie 2,00' : ''}
                    @input=${(e: Event) => (this.surcharge = val(e))}></fv-feld>
                  <fv-feld label="Essen je Essenstag (Euro im Monat)" .value=${this.meal} .error=${this.fe('essen_je_tag_cent') ? 'Betrag wie 25,00' : ''}
                    hint="Ein Essenstag in der Woche kostet diesen Betrag im Monat." @input=${(e: Event) => (this.meal = val(e))}></fv-feld>
                </div>
                ${this.rows.length === 0 ? html`<p>Keine Tarife. Das Formular zeigt dann keinen Tarif.</p>` : repeat(this.rows, (r) => r, (r, i) => this.row(r, i))}
                ${this.fe('tarife') ? html`<p class="error-text">Höchstens 20 Tarife.</p>` : nothing}
                <p class="buttons">
                  <button type="button" @click=${() => { this.rows = [...this.rows, { name: '', tage: '5', lange_tage: '0', preis: '' }]; this.requestUpdate() }}>Tarif hinzufügen</button>
                  <button class="primary" ?disabled=${this.busy}>Speichern</button></p>
                ${y.preise.tarife.length
                  ? html`<p class="hint">Gespeichert: ${y.preise.tarife.map((t) => `${t.name} ${euro(t.preis_cent)}`).join(' · ')}</p>`
                  : nothing}
              </form>`)
            : nothing}`}`
  }
}

if (!customElements.get('bt-tarife')) customElements.define('bt-tarife', BtTariffs)
