// Dates: calendar days are "YYYY-MM-DD", instants are UTC. Display is Europe/Berlin.

const tz = 'Europe/Berlin'

export function day(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d
  const [y, m, dd] = d.split('-')
  return `${dd}.${m}.${y}`
}

const weekdayFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' })
export function weekdayDay(d: string): string {
  return `${weekdayFmt.format(new Date(d + 'T00:00:00Z'))} ${day(d)}`
}

const instantFmt = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz })
export function instant(s: string | undefined): string {
  if (!s) return ''
  const t = new Date(s)
  return isNaN(t.getTime()) ? s : instantFmt.format(t)
}

/** today is the current calendar day in Berlin. */
export function today(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(new Date())
}

export function addDays(d: string, n: number): string {
  const t = new Date(d + 'T00:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** localInput converts an instant to the value of <input type="datetime-local"> in Berlin time. */
export function localInput(s: string | undefined): string {
  if (!s) return ''
  const t = new Date(s)
  if (isNaN(t.getTime())) return ''
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(t)
  return p.replace(' ', 'T')
}

/** fromLocalInput reads a datetime-local value as Berlin time and returns an ISO instant. */
export function fromLocalInput(v: string): string | undefined {
  if (!v) return undefined
  const guess = new Date(v + ':00Z')
  // Offset of Berlin at that moment, from the formatted UTC guess.
  const berlin = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' }).format(guess).replace(' ', 'T') + 'Z')
  return new Date(guess.getTime() - (berlin.getTime() - guess.getTime())).toISOString()
}

export const weekdays: [string, string][] = [
  ['mo', 'Montag'],
  ['tu', 'Dienstag'],
  ['we', 'Mittwoch'],
  ['th', 'Donnerstag'],
  ['fr', 'Freitag'],
]

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
