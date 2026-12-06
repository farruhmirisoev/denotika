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
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  const parsed = text ? (JSON.parse(text) as unknown) : null
  if (!response.ok) {
    const failure = parsed && typeof parsed === 'object' && 'error' in parsed
      ? (parsed as ApiFailure).error
      : { code: 'NETWORK', message: response.statusText }
    throw new ApiClientError(failure.code, failure.message, response.status)
  }
  return parsed as T
}

// Convenience: list endpoints return { data, next_cursor }.
export type Page<T> = { data: T[]; next_cursor?: string | null }

export async function bootstrapSession(startParam?: string): Promise<Session> {
  const result = await api<Session>('POST', '/auth/session', startParam ? { start_param: startParam } : {})
  setSession(result.token)
  if (result.contexts.length === 1) setCoach(result.contexts[0].id)
  return result
}

export type { Coach, Session }
