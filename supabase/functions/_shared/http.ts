import { ZodError } from 'zod'
export class ApiError extends Error {
  constructor(public code: string, public status = 400) { super(code) }
}
export function env(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new ApiError('SERVER_CONFIGURATION', 503)
  return value
}
export async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.includes('application/json')) throw new ApiError('JSON_REQUIRED', 415)
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError('INVALID_BODY')
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.length
    if (length > 32768) { await reader.cancel(); throw new ApiError('BODY_TOO_LARGE', 413) }
    chunks.push(value)
  }
  const body = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length }
  try { return JSON.parse(new TextDecoder().decode(body)) } catch { throw new ApiError('INVALID_JSON') }
}
export function corsHeaders(request: Request): Headers {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' })
  const origin = request.headers.get('origin')
  const allowed = (Deno.env.get('APP_ORIGINS') ?? '').split(',').map(value => value.trim()).filter(Boolean)
  if (origin && !allowed.includes(origin)) throw new ApiError('ORIGIN_DENIED', 403)
  if (origin) headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Headers', 'content-type, apikey, x-telegram-init-data, x-app-session, x-coach-id, idempotency-key')
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
  return headers
}
export function errorResponse(error: unknown, headers: Headers, requestId: string): Response {
  let code = 'INTERNAL_ERROR', status = 500
  if (error instanceof ZodError) { code = 'INVALID_INPUT'; status = 400 }
  else if (error instanceof ApiError) { code = error.code; status = error.status }
  else if (error instanceof Error && /^[A-Z_]+$/.test(error.message)) {
    code = error.message
    status = /AUTH|SESSION/.test(code) ? 401 : code === 'FORBIDDEN' ? 403 : /NOT_FOUND/.test(code) ? 404 : /CONFLICT|REVERSED|COLLECTION_PAID|HAS_HISTORY/.test(code) ? 409 : /RATE|RESEND/.test(code) ? 429 : 400
  }
  if (status >= 500) console.error(JSON.stringify({ event: 'request_failed', request_id: requestId, code }))
  return new Response(JSON.stringify({ error: { code, message: code }, request_id: requestId }), { status, headers })
}
export function idempotencyKey(request: Request): string {
  const key = request.headers.get('idempotency-key') ?? ''
  if (!/^[\w-]{8,128}$/.test(key)) throw new ApiError('IDEMPOTENCY_KEY_REQUIRED')
  return key
}
export function pageParams(url: URL): { limit: number; cursor: string | null } {
  const limit = Number(url.searchParams.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ApiError('INVALID_LIMIT')
  const cursor = url.searchParams.get('cursor')
  if (cursor && !/^[a-f0-9-]{36}$/.test(cursor)) throw new ApiError('INVALID_CURSOR')
  return { limit, cursor }
}
/** Offset paging for newest-first lists (payments, reminder history), where a
 * uuid keyset cursor would not follow time order. Cursor is a row offset. */
export function offsetParams(url: URL): { limit: number; offset: number } {
  const limit = Number(url.searchParams.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ApiError('INVALID_LIMIT')
  const cursor = url.searchParams.get('cursor') ?? '0'
  if (!/^\d{1,7}$/.test(cursor)) throw new ApiError('INVALID_CURSOR')
  return { limit, offset: Number(cursor) }
}
