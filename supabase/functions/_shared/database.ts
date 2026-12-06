import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { importJWK, SignJWT } from 'jose'
import type { Session } from '@denotika/contracts'
import { ApiError, env } from './http.ts'
export type Db = SupabaseClient
export type ServerSession = Omit<Session, 'token'> & { expires_at: string }
export function adminDb(): Db {
  return createClient(env('SUPABASE_URL'), Deno.env.get('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
}
let signingKey: ReturnType<typeof importJWK> | undefined
export async function mintToken(session: ServerSession, capability: 'api' | 'realtime'): Promise<string> {
  const jwk = JSON.parse(env('APP_SIGNING_JWK'))
  if (!jwk.kid || jwk.alg && jwk.alg !== 'ES256') throw new ApiError('SERVER_CONFIGURATION', 503)
  signingKey ??= importJWK(jwk, 'ES256')
  const expires = Math.min(Math.floor(Date.now() / 1000) + (capability === 'realtime' ? 300 : 60), Math.floor(new Date(session.expires_at).getTime() / 1000))
  return new SignJWT({ role: 'authenticated', capability, session_id: session.session_id })
    .setProtectedHeader({ alg: 'ES256', kid: jwk.kid, typ: 'JWT' }).setSubject(session.user_id)
    .setIssuer(`${env('SUPABASE_URL')}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime(expires)
    .sign(await signingKey)
}
export async function actorDb(session: ServerSession): Promise<Db> {
  const token = await mintToken(session, 'api')
  return createClient(env('SUPABASE_URL'), Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? env('SUPABASE_ANON_KEY'), {
    accessToken: () => Promise.resolve(token), auth: { persistSession: false, autoRefreshToken: false },
  })
}
export function dbError(error: { message: string; code?: string }): never {
  if (/^[A-Z_]+$/.test(error.message)) throw new Error(error.message)
  if (error.code === '23505') throw new ApiError('CONFLICT', 409)
  if (error.code === '42501') throw new ApiError('FORBIDDEN', 403)
  if (error.code === 'PGRST116') throw new ApiError('NOT_FOUND', 404)
  if (error.code?.startsWith('22') || error.code?.startsWith('23')) throw new ApiError('INVALID_INPUT')
  throw new ApiError('DATABASE_UNAVAILABLE', 503)
}
export async function rpc<T = unknown>(db: Db, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) dbError(error)
  return data as T
}
