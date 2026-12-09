// Calls the service's own routes under /api/v1. Writes carry the CSRF value of the session.

export interface Me {
  sub: string
  name: string
  email: string
  rollen: string[]
  csrf: string
}

/** ApiError mirrors the error format {fehler, meldung, felder, ...}. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
    public extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

let csrf = ''
let me: Me | null = null

/** loadMe returns the signed-in person or null. */
export async function loadMe(): Promise<Me | null> {
  const res = await fetch('/api/v1/intern/ich', { credentials: 'same-origin' })
  if (res.status === 401) return null
  if (!res.ok) throw await toError(res)
  me = (await res.json()) as Me
  csrf = me.csrf
  return me
}

export function currentMe(): Me | null {
  return me
}

/** SIGNED_IN matches every signed-in person, like access.SignedIn on the server. */
export const SIGNED_IN = '@signed-in'

export function hasRole(...roles: string[]): boolean {
  return !!me && roles.some((r) => r === SIGNED_IN || me!.rollen.includes(r))
}

async function toError(res: Response): Promise<ApiError> {
  let body: Record<string, unknown> = {}
  try {
    body = await res.json()
  } catch {
    // not JSON: proxy or network page
  }
  const { fehler, meldung, felder, ...extra } = body as {
    fehler?: string
    meldung?: string
    felder?: Record<string, string>
  }
  return new ApiError(
    res.status,
    fehler ?? 'stoerung',
    meldung ?? 'Der Dienst ist gerade nicht erreichbar. Bitte versuchen Sie es später erneut.',
    felder ?? {},
    extra,
  )
}

async function send<T>(method: string, path: string, body?: BodyInit, contentType?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (contentType) headers['Content-Type'] = contentType
  if (method !== 'GET' && csrf) headers['X-CSRF'] = csrf
  let res: Response
  try {
    res = await fetch('/api/v1' + path, { method, headers, body, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'stoerung', 'Keine Verbindung. Bitte prüfen Sie die Internetverbindung und versuchen Sie es erneut.')
  }
  if (res.status === 401 && path.startsWith('/intern')) {
    location.href = '/anmelden?ziel=' + encodeURIComponent(location.pathname + location.search)
  }
  if (!res.ok) throw await toError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string) => send<T>('GET', path),
  post: <T>(path: string, body?: unknown) => send<T>('POST', path, body === undefined ? undefined : JSON.stringify(body), 'application/json'),
  put: <T>(path: string, body: unknown) => send<T>('PUT', path, JSON.stringify(body), 'application/json'),
  patch: <T>(path: string, body: unknown) => send<T>('PATCH', path, JSON.stringify(body), 'application/json'),
  del: <T>(path: string) => send<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => send<T>('POST', path, form),
}

/** query builds "?a=1&b=2" from the non-empty values. */
export function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  const s = q.toString()
  return s ? '?' + s : ''
}

/** requestKey is created when a form opens and stays the same until the result. */
export function requestKey(): string {
  return crypto.randomUUID()
}

/** signOut posts a real form so the browser follows the redirect to Pocket ID. */
export function signOut(): void {
  const f = document.createElement('form')
  f.method = 'post'
  f.action = '/abmelden'
  document.body.append(f)
  f.submit()
}
