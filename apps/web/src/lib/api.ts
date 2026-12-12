import type { ApiFailure, Coach, Session } from '@denotika/contracts'
import { initData } from './telegram.ts'

// Opaque app-session token. Held in browser memory ONLY (never localStorage),
// per the security model: sessions cannot outlive the accepted initData and are
// cleared on reload. The server stores only its hash.
let sessionToken = ''
let coachContext = ''

export function setSession(token: string): void { sessionToken = token }
export function getSession(): string { return sessionToken }
export function clearSession(): void { sessionToken = ''; coachContext = '' }
export function setCoach(id: string): void { coachContext = id }
export function getCoach(): string { return coachContext }

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api/v1'

export class ApiClientError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

// Deterministic idempotency key for a client operation so retries are safe.
export function idemKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export async function api<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  const headers: Record<string, string> = { 'x-telegram-init-data': initData }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (sessionToken) headers['x-app-session'] = sessionToken
  if (coachContext) headers['x-coach-id'] = coachContext
  if (key) headers['idempotency-key'] = key
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiClientError('NETWORK', 'NETWORK', 0)
  }
  const text = await response.text()
  const parsed: unknown = (() => { try { return text ? JSON.parse(text) : null } catch { return null } })()
  if (!response.ok) {
    const failure = parsed && typeof parsed === 'object' && 'error' in parsed
      ? (parsed as ApiFailure).error
      : { code: response.status === 429 ? 'RATE_LIMITED' : response.status >= 500 ? 'DATABASE_UNAVAILABLE' : 'NETWORK', message: response.statusText }
    throw new ApiClientError(failure.code, failure.message, response.status)
  }
  if (text && parsed === null) throw new ApiClientError('DATABASE_UNAVAILABLE', 'BAD_RESPONSE', response.status)
  return parsed as T
}

/** Raw binary upload (student photo). Same auth headers as api(). */
export async function apiUpload<T>(path: string, blob: Blob): Promise<T> {
  const headers: Record<string, string> = { 'x-telegram-init-data': initData, 'Content-Type': blob.type || 'application/octet-stream' }
  if (sessionToken) headers['x-app-session'] = sessionToken
  if (coachContext) headers['x-coach-id'] = coachContext
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, { method: 'PUT', headers, body: blob })
  } catch {
    throw new ApiClientError('NETWORK', 'NETWORK', 0)
  }
  const parsed: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const failure = parsed && typeof parsed === 'object' && 'error' in parsed ? (parsed as ApiFailure).error : { code: response.status === 413 ? 'IMAGE_TOO_LARGE' : 'DATABASE_UNAVAILABLE', message: response.statusText }
    throw new ApiClientError(failure.code, failure.message, response.status)
  }
  return parsed as T
}

// Convenience: list endpoints return { data, next_cursor }.
export type Page<T> = { data: T[]; next_cursor?: string | null }

export function withParams(path: string, params: Record<string, string | null | undefined>): string {
  const query = Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&')
  return query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path
}

/** One page of a list endpoint (for infinite "show more" lists). */
export function apiPage<T>(path: string, cursor?: string | null, limit = 30): Promise<Page<T>> {
  return api<Page<T>>('GET', withParams(path, { limit: String(limit), cursor }))
}

/** Every row of a list endpoint, following next_cursor (rosters, groups, plans
 * — lists the app searches and filters client-side, so they must be complete). */
export async function fetchAll<T>(path: string, maxPages = 50): Promise<Page<T>> {
  const rows: T[] = []
  let cursor: string | null | undefined = null
  for (let i = 0; i < maxPages; i++) {
    const page: Page<T> = await apiPage<T>(path, cursor, 100)
    rows.push(...page.data)
    cursor = page.next_cursor
    if (!cursor) break
  }
  return { data: rows, next_cursor: null }
}

export async function bootstrapSession(startParam?: string): Promise<Session> {
  const result = await api<Session>('POST', '/auth/session', startParam ? { start_param: startParam } : {})
  setSession(result.token)
  if (result.contexts.length === 1) setCoach(result.contexts[0].id)
  return result
}

export type { Coach, Session }
