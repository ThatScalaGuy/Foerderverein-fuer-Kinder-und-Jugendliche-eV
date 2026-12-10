// Operations pages every service shares: status, outbox, retention, sessions and the change log.

import { html, nothing, type TemplateResult } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { api } from './api'
import { Page, stamp, type NavGroup } from './page'
import { instant } from './format'
import { confirmDialog, toast } from './feedback'
import type { Column, FvDialog } from './elements'
import { actionLabel, objectLabel, objectKinds, fieldLabels, retentionLabel, mailError } from './labels'

interface Retention {
  datenart: string
  beschreibung: string
  tage: number | null
  freigegeben: boolean
  faellig: number
  letzter_lauf?: string
  letzte_anzahl: number
}
interface Session {
  person: string
  name: string
  anzahl: number
  zuletzt_genutzt: string
}
export interface Ops {
  postausgang: { status: string; anzahl: number }[]
  aeltester_offener_auftrag_minuten?: number
  letzte_sicherung?: string
  fristen: Retention[]
  sitzungen: Session[]
  dienst?: Record<string, unknown>
}
interface Failed {
  id: string
  empfaenger: string
  vorlage: string
  status: string
  versuche: number
  fehlercode: string
  erstellt: string
}
interface Entry {
  zeit: string
  person: string
  aktion: string
  objekt_art: string
  objekt_id: string
  felder: string[]
}

/** Thresholds of the status lights. Proposals from the UX concept 3.8. */
export const LIMITS = { outboxWarnMinutes: 15, outboxAlarmMinutes: 60, backupWarnHours: 26, backupAlarmHours: 50 }

export const outboxStatus: Record<string, string> = { open: 'offen', sent: 'zugestellt', failed: 'Fehler, neuer Versuch folgt', abandoned: 'aufgegeben' }

type Level = 'ok' | 'warn' | 'alarm'
const levelText: Record<Level, string> = { ok: 'In Ordnung', warn: 'Bitte prüfen', alarm: 'Störung' }

const count = (d: Ops, status: string) => d.postausgang.find((p) => p.status === status)?.anzahl ?? 0
const failedCount = (d: Ops) => count(d, 'failed') + count(d, 'abandoned')

export function outboxLevel(d: Ops): Level {
  const age = d.aeltester_offener_auftrag_minuten ?? 0
  if (count(d, 'abandoned') > 0 || age > LIMITS.outboxAlarmMinutes) return 'alarm'
  if (count(d, 'failed') > 0 || age >= LIMITS.outboxWarnMinutes) return 'warn'
  return 'ok'
}

export function backupLevel(d: Ops, now = Date.now()): Level {
  if (!d.letzte_sicherung) return 'alarm'
  const hours = (now - new Date(d.letzte_sicherung).getTime()) / 3_600_000
  if (hours < LIMITS.backupWarnHours) return 'ok'
  return hours <= LIMITS.backupAlarmHours ? 'warn' : 'alarm'
}

export function retentionLevel(d: Ops): Level {
  if (d.fristen.some((r) => r.tage == null)) return 'alarm'
  // 3.8 names yellow for due records; a period that is set but not released is not green either.
  if (d.fristen.some((r) => !r.freigegeben)) return 'warn'
  return 'ok'
}

/** metricLabels turn the keys of "dienst" into words. Unknown keys stay raw. */
const metricLabels: Record<string, string> = {
  dokumente: 'Dokumente',
  speicher_bytes: 'Speicher belegt',
  offene_umfragen: 'Offene Umfragen',
  antworten: 'Antworten',
  mitglieder: 'Mitglieder',
  offene_antraege: 'Offene Anträge',
  offene_kuendigung: 'Offene Kündigungen',
  abgewiesene_buchungen: 'Abgewiesene Buchungen',
}
const rejectReasons: Record<string, string> = {
  ausgebucht: 'Ausgebucht',
  validierung: 'Eingaben fehlerhaft',
  konflikt: 'Schon mit anderen Angaben gesendet',
  zu_viele_anfragen: 'Zu viele Anfragen',
  geschlossen: 'Buchung geschlossen',
}

const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })

export function storage(n: number): string {
  const mb = n / 1024 / 1024
  return mb >= 1024 ? `${number.format(mb / 1024)} GB` : `${number.format(mb)} MB`
}

function metric(k: string, v: unknown): TemplateResult | string {
  if (k === 'speicher_bytes' && typeof v === 'number') return storage(v)
  if (k === 'abgewiesene_buchungen' && v && typeof v === 'object') {
    const e = Object.entries(v as Record<string, number>)
    return e.length ? html`<ul class="plain">${e.map(([r, n]) => html`<li>${rejectReasons[r] ?? r}: ${n}</li>`)}</ul>` : 'keine'
  }
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

const tabs = [
  { href: '/internal/ops', label: 'Status', exact: true },
  { href: '/internal/ops/outbox', label: 'Postausgang' },
  { href: '/internal/ops/retention', label: 'Fristen' },
  { href: '/internal/ops/sessions', label: 'Sitzungen' },
  { href: '/internal/ops/log', label: 'Protokoll' },
]

/** opsNav is the dark "Betrieb" block of the sidebar. failed is the number of mails that could not be sent. */
export function opsNav(roles: string[], failed = 0): NavGroup {
  return { label: 'Betrieb', roles, variant: 'ops', items: tabs.map((t) => (t.label === 'Postausgang' ? { ...t, count: failed } : t)) }
}

/** failedMails counts the mails that wait for a new try or were given up, for the sidebar. */
export async function failedMails(): Promise<number> {
  return failedCount(await api.get<Ops>('/internal/ops'))
}

/** OpsPage draws the band and the tabs above every operations page. */
abstract class OpsPage extends Page {
  data: Ops | null = null

  async load() {
    this.data = await api.get<Ops>('/internal/ops')
  }
  hasData() {
    return !!this.data
  }
  abstract heading(): string
  abstract body(d: Ops): TemplateResult

  view() {
    const d = this.data!
    const here = location.pathname.replace(/\/$/, '')
    const errors = failedCount(d)
    return html`<p class="ops-band"><strong>Betrieb.</strong> Technischer Bereich. Aktionen hier wirken auf den ganzen Dienst.</p>
      <nav class="ops-tabs no-print" aria-label="Betrieb">
        ${tabs.map((t) => html`<a href=${t.href} aria-current=${here === t.href ? 'page' : nothing}>${t.label}${t.label === 'Postausgang' && errors ? html` <span class="count">${errors}<span class="visually-hidden"> Fehler</span></span>` : nothing}</a>`)}
      </nav>
      <h1>${this.heading()}</h1>
      ${stamp()}
      ${this.body(d)}`
  }
}

function tile(title: string, level: Level | null, lines: (string | TemplateResult)[], href = ''): TemplateResult {
  return html`<section class="card tile ${level ?? ''}">
    <h2>${title}</h2>
    ${level ? html`<p class="light"><span aria-hidden="true">${level === 'ok' ? '●' : level === 'warn' ? '▲' : '■'}</span> ${levelText[level]}</p>` : nothing}
    ${lines.map((l) => html`<p>${l}</p>`)}
    ${href ? html`<p><a href=${href}>Ansehen<span class="visually-hidden">: ${title}</span></a></p>` : nothing}
  </section>`
}

export class FvOpsStatus extends OpsPage {
  heading() {
    return 'Status'
  }
  body(d: Ops) {
    const errors = failedCount(d)
    const age = d.aeltester_offener_auftrag_minuten
    const unreleased = d.fristen.filter((r) => !r.freigegeben)
    const unset = d.fristen.filter((r) => r.tage == null).length
    const due = unreleased.reduce((n, r) => n + r.faellig, 0)
    const metrics = Object.entries(d.dienst ?? {})
    return html`<div class="cards">
        ${tile('Postausgang', outboxLevel(d), [
          errors ? `${errors} Fehler` : 'Keine Fehler',
          `${count(d, 'open')} offen`,
          `Ältester offener Auftrag: ${age == null ? 'keiner' : `${age} Minuten`}`,
        ], '/internal/ops/outbox')}
        ${tile('Sicherung', backupLevel(d), [d.letzte_sicherung ? `Letzte Sicherung: ${instant(d.letzte_sicherung)}` : 'Keine Sicherung gefunden'])}
        ${tile('Löschläufe', retentionLevel(d), [
          unset ? `${unset} ${unset === 1 ? 'Frist' : 'Fristen'} nicht gesetzt` : unreleased.length ? `${unreleased.length} ${unreleased.length === 1 ? 'Frist' : 'Fristen'} nicht freigegeben` : 'Alle Fristen freigegeben',
          ...(due ? [`${due} Datensätze fällig`] : []),
        ], '/internal/ops/retention')}
        ${tile('Sitzungen', null, [`${d.sitzungen.length} ${d.sitzungen.length === 1 ? 'Person' : 'Personen'} angemeldet`], '/internal/ops/sessions')}
      </div>
      ${metrics.length
        ? html`<h2>Dienst</h2><dl class="stats">${metrics.map(([k, v]) => html`<dt>${metricLabels[k] ?? k.replaceAll('_', ' ')}</dt><dd>${metric(k, v)}</dd>`)}</dl>`
        : nothing}`
  }
}

export class FvOpsOutbox extends OpsPage {
  failed: Failed[] = []
  async load() {
    ;[this.data, this.failed] = await Promise.all([api.get<Ops>('/internal/ops'), api.get<Failed[]>('/internal/outbox/failed')])
  }
  heading() {
    return 'Postausgang'
  }
  private async retry(list: Failed[]) {
    const one = list.length === 1
    const ok = await confirmDialog({
      title: one ? 'Mail erneut senden?' : 'Mails erneut senden?',
      text: one ? `Mail an ${list[0].empfaenger} erneut senden?` : `${list.length} Mails erneut senden?`,
      confirm: one ? 'Erneut senden' : `${list.length} Mails erneut senden`,
    })
    if (!ok) return
    let done = 0
    const sent = await this.act(async () => {
      for (const f of list) {
        await api.post(`/internal/outbox/${f.id}/retry`)
        done++
      }
    }, one ? 'Neuer Versuch geplant.' : `${list.length} neue Versuche geplant.`)
    if (!sent && done > 0) {
      toast(`${done} von ${list.length} neuen Versuchen geplant.`)
      await this.reload()
    }
  }
  body(d: Ops) {
    return html`<dl class="stats">
        ${d.postausgang.map((p) => html`<dt>${outboxStatus[p.status] ?? p.status}</dt><dd>${p.anzahl}</dd>`)}
        <dt>Ältester offener Auftrag</dt><dd>${d.aeltester_offener_auftrag_minuten == null ? 'keiner' : `${d.aeltester_offener_auftrag_minuten} Minuten`}</dd>
      </dl>
      <h2>Zustellfehler</h2>
      ${this.failed.length > 1
        ? html`<p class="buttons no-print"><button type="button" ?disabled=${this.busy} @click=${() => this.retry(this.failed)}>Alle ${this.failed.length} erneut senden</button></p>`
        : nothing}
      <fv-tabelle
        .columns=${[
          { key: 'empfaenger', label: 'Empfänger' },
          { key: 'vorlage', label: 'Vorlage' },
          { key: 'status', label: 'Status', value: (f: Failed) => outboxStatus[f.status] ?? f.status },
          { key: 'versuche', label: 'Versuche' },
          { key: 'fehlercode', label: 'Fehler', value: (f: Failed) => mailError(f.fehlercode), render: (f: Failed) => html`${mailError(f.fehlercode)}<br /><small class="raw">${f.fehlercode}</small>` },
          { key: 'erstellt', label: 'Erstellt', value: (f: Failed) => instant(f.erstellt) },
          { key: 'x', label: '', sort: false, render: (f: Failed) => html`<button type="button" ?disabled=${this.busy} @click=${() => this.retry([f])}>Erneut senden</button>` },
        ] as Column<Failed>[]}
        .rowKey=${(f: Failed) => f.id}
        .rows=${this.failed}
        empty="Keine Zustellfehler."
      ></fv-tabelle>`
  }
}

export class FvOpsRetention extends OpsPage {
  edit: Retention | null = null
  form = { tage: '', beschlossen_am: '', beschreibung: '' }
  fieldOverrides = { 'tage.ungueltig': 'Bitte 0 bis 3650 Tage angeben.' }
  heading() {
    return 'Fristen und Löschläufe'
  }
  private openEdit(r: Retention) {
    this.edit = r
    this.actionError = null
    this.clearPlaced()
    this.form = { tage: r.tage == null ? '' : String(r.tage), beschlossen_am: '', beschreibung: r.beschreibung }
    this.requestUpdate()
    void this.updateComplete.then(() => this.querySelector<FvDialog>('#frist')?.show())
  }
  private async save() {
    const r = this.edit!
    const ok = await this.act(
      () => api.put(`/internal/ops/retention/${r.datenart}`, { tage: Number(this.form.tage), beschlossen_am: this.form.beschlossen_am, beschreibung: this.form.beschreibung }),
      'Frist gespeichert.',
    )
    if (ok) this.querySelector<FvDialog>('#frist')?.close()
  }
  private async release(r: Retention) {
    const ok = await confirmDialog({
      title: 'Löschlauf freigeben?',
      text: `Löschlauf für ‚${retentionLabel(r.datenart)}‘ freigeben? Ab der nächsten Nacht werden fällige Datensätze endgültig gelöscht. Heute fällig: ${r.faellig}.`,
      confirm: 'Löschlauf freigeben',
      danger: true,
    })
    if (ok) await this.act(() => api.post(`/internal/ops/retention/${r.datenart}/release`), 'Löschlauf freigegeben.')
  }
  body(d: Ops) {
    const cols: Column<Retention>[] = [
      { key: 'datenart', label: 'Datenart', value: (r) => retentionLabel(r.datenart), render: (r) => html`<strong>${retentionLabel(r.datenart)}</strong><br /><small>${r.beschreibung}</small>` },
      { key: 'tage', label: 'Frist (Tage)', value: (r) => r.tage ?? 'nicht gesetzt' },
      { key: 'freigegeben', label: 'Löschlauf', value: (r) => (r.freigegeben ? 'freigegeben' : 'nicht freigegeben') },
      { key: 'faellig', label: 'Fällig' },
      { key: 'letzter_lauf', label: 'Letzter Lauf', value: (r) => (r.letzter_lauf ? `${instant(r.letzter_lauf)} (${r.letzte_anzahl})` : '') },
      {
        key: 'aktion', label: '', sort: false,
        render: (r) => html`<button type="button" @click=${() => this.openEdit(r)}>Frist ändern</button>
          ${!r.freigegeben && r.tage != null ? html`<button type="button" class="danger" @click=${() => this.release(r)}>Löschlauf freigeben</button>` : nothing}`,
      },
    ]
    return html`<p>Ein Löschlauf läuft erst, wenn der Vorstand die Frist beschlossen und freigegeben hat.</p>
      <fv-tabelle label="Löschfristen" .rowKey=${(r: Retention) => r.datenart} .columns=${cols} .rows=${d.fristen}></fv-tabelle>
      <fv-dialog id="frist" heading=${`Frist für ${retentionLabel(this.edit?.datenart ?? '')}`}>
        ${keyed(this.edit, html`<form @submit=${(e: Event) => { e.preventDefault(); void this.save() }}>
          <p class="hint">Beschluss des Vorstands nötig.</p>
          <fv-feld label="Frist in Tagen" type="number" min="0" max="3650" required .value=${this.form.tage} .error=${this.fe('tage')} @input=${(e: Event) => (this.form.tage = (e.target as HTMLInputElement).value)}></fv-feld>
          <fv-feld label="Beschlossen am" type="date" required .value=${this.form.beschlossen_am} .error=${this.fe('beschlossen_am')} @input=${(e: Event) => (this.form.beschlossen_am = (e.target as HTMLInputElement).value)}></fv-feld>
          <fv-feld label="Beschreibung" .value=${this.form.beschreibung} @input=${(e: Event) => (this.form.beschreibung = (e.target as HTMLInputElement).value)}></fv-feld>
          <p class="buttons"><button type="submit" class="primary" ?disabled=${this.busy}>Speichern</button>
            <button type="button" @click=${() => this.querySelector<FvDialog>('#frist')?.close()}>Abbrechen</button></p>
        </form>`)}
      </fv-dialog>`
  }
}

export class FvOpsSessions extends OpsPage {
  heading() {
    return 'Sitzungen'
  }
  private async end(s: Session) {
    const ok = await confirmDialog({
      title: 'Sitzungen beenden?',
      text: `Alle Sitzungen von ${s.name} beenden? Die Person wird sofort abgemeldet und verliert nicht gespeicherte Eingaben.`,
      confirm: 'Sitzungen beenden',
      danger: true,
    })
    if (ok) await this.act(() => api.post('/internal/ops/end-sessions', { person: s.person }), 'Sitzungen beendet.')
  }
  body(d: Ops) {
    return html`<fv-tabelle
      .columns=${[
        { key: 'name', label: 'Person' },
        { key: 'anzahl', label: 'Sitzungen' },
        { key: 'zuletzt_genutzt', label: 'Zuletzt', value: (s: Session) => instant(s.zuletzt_genutzt) },
        { key: 'x', label: '', sort: false, render: (s: Session) => html`<button type="button" class="danger" @click=${() => this.end(s)}>Sitzungen beenden</button>` },
      ] as Column<Session>[]}
      .rows=${d.sitzungen}
      empty="Niemand ist angemeldet."
    ></fv-tabelle>`
  }
}

export class FvOpsLog extends OpsPage {
  log: Entry[] = []
  page = 0
  filter = { objekt_art: '', objekt_id: '' }
  async load() {
    const q = new URLSearchParams({ seite: String(this.page) })
    if (this.filter.objekt_art) q.set('objekt_art', this.filter.objekt_art)
    if (this.filter.objekt_id) q.set('objekt_id', this.filter.objekt_id)
    ;[this.data, this.log] = await Promise.all([api.get<Ops>('/internal/ops'), api.get<Entry[]>(`/internal/ops/log?${q}`)])
  }
  heading() {
    return 'Änderungsprotokoll'
  }
  private go(page: number) {
    this.page = page
    void this.reload()
  }
  body() {
    const set = (k: keyof FvOpsLog['filter']) => (e: Event) => (this.filter[k] = (e.target as HTMLInputElement).value.trim())
    return html`<form class="row no-print" @submit=${(e: Event) => { e.preventDefault(); this.go(0) }}>
        <fv-auswahl label="Objektart" .value=${this.filter.objekt_art} @change=${set('objekt_art')}
          .options=${[{ value: '', label: 'alle' }, ...Object.entries(objectKinds).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'de'))]}></fv-auswahl>
        <fv-feld label="Objekt-ID" .value=${this.filter.objekt_id} @input=${set('objekt_id')}></fv-feld>
        <p class="buttons"><button>Filtern</button></p>
      </form>
      <fv-tabelle
        filter
        .columns=${[
          { key: 'zeit', label: 'Zeit', value: (e: Entry) => instant(e.zeit) },
          { key: 'person', label: 'Person' },
          { key: 'aktion', label: 'Vorgang', value: (e: Entry) => actionLabel(e.aktion) },
          { key: 'objekt_art', label: 'Objekt', value: (e: Entry) => `${objectLabel(e.objekt_art)} ${e.objekt_id}` },
          { key: 'felder', label: 'Felder', value: (e: Entry) => fieldLabels(e.felder) },
        ] as Column<Entry>[]}
        .rows=${this.log}
        empty="Keine Einträge."
      ></fv-tabelle>
      <p class="buttons no-print">
        <button type="button" ?disabled=${this.page === 0 || this.loading} @click=${() => this.go(this.page - 1)}>Neuere</button>
        <span>Seite ${this.page + 1}</span>
        <button type="button" ?disabled=${this.log.length < 100 || this.loading} @click=${() => this.go(this.page + 1)}>Ältere</button>
      </p>`
  }
}

export const opsPages = [
  ['fv-betrieb', FvOpsStatus],
  ['fv-betrieb-post', FvOpsOutbox],
  ['fv-betrieb-fristen', FvOpsRetention],
  ['fv-betrieb-sitzungen', FvOpsSessions],
  ['fv-betrieb-protokoll', FvOpsLog],
] as const

export const opsPageRoutes = [
  { path: '/internal/ops', render: () => html`<fv-betrieb></fv-betrieb>` },
  { path: '/internal/ops/outbox', render: () => html`<fv-betrieb-post></fv-betrieb-post>` },
  { path: '/internal/ops/retention', render: () => html`<fv-betrieb-fristen></fv-betrieb-fristen>` },
  { path: '/internal/ops/sessions', render: () => html`<fv-betrieb-sitzungen></fv-betrieb-sitzungen>` },
  { path: '/internal/ops/log', render: () => html`<fv-betrieb-protokoll></fv-betrieb-protokoll>` },
]
