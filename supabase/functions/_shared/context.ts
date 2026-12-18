import type { Session } from '@denotika/contracts'
import { adminDb, actorDb, rpc, type Db, type ServerSession } from './database.ts'
import { ApiError, env } from './http.ts'
import { hashSecret, sha256 } from './security.ts'

export type TelegramUser = { id: number; first_name: string; language_code?: string }
export type Ctx = {
  request: Request
  url: URL
  headers: Headers
  requestId: string
  raw: string
  user: TelegramUser
  authDate: number
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  return forwarded.split(',')[0]?.trim() || 'unknown'
}

export function json(data: unknown, ctx: Ctx, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: ctx.headers })
}

export function coachId(ctx: Ctx): string {
  const id = ctx.request.headers.get('x-coach-id') ?? ctx.url.searchParams.get('coach_id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError('COACH_CONTEXT_REQUIRED')
  return id
}

// Resolves the app session from the opaque token bound to this initData fingerprint.
// Does not require the session to be phone-verified; callers enforce `active` where needed.
export async function resolveSession(ctx: Ctx): Promise<ServerSession> {
  const token = ctx.request.headers.get('x-app-session') ?? ''
  if (!token) throw new ApiError('SESSION_REQUIRED', 401)
  const tokenHash = await hashSecret(token, env('APP_PEPPER'), 'session')
  const initHash = await sha256(ctx.raw)
  return rpc<ServerSession>(adminDb(), 'session_context', { p_token_hash: tokenHash, p_init_hash: initHash, p_telegram: ctx.user.id })
}

export async function authed(ctx: Ctx): Promise<{ session: ServerSession; db: Db }> {
  const session = await resolveSession(ctx)
  if (session.status !== 'active') throw new ApiError('SESSION_INACTIVE', 403)
  return { session, db: await actorDb(session) }
}

export type { Session, ServerSession, Db }
