import { languageInput, otpRequestInput, otpVerifyInput, supportedLanguage } from '@denotika/contracts'
import { adminDb, rpc } from '../../_shared/database.ts'
import { ApiError, env, readJson } from '../../_shared/http.ts'
import { generateOtp, hashSecret, randomToken, sha256 } from '../../_shared/security.ts'
import { clientIp, json, resolveSession, type Ctx } from '../../_shared/context.ts'

async function sendCode(chatId: string, code: string): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: `Tasdiqlash kodingiz: ${code}. Uni hech kim bilan bo‘lishmang.` }),
  })
  if (!response.ok) throw new ApiError('TELEGRAM_UNAVAILABLE', 502)
}

// Bootstrap: validate initData (done by router), issue an opaque app-session token.
export async function createSession(ctx: Ctx): Promise<Response> {
  const token = randomToken()
  const tokenHash = await hashSecret(token, env('APP_PEPPER'), 'session')
  const initHash = await sha256(ctx.raw)
  const session = await rpc(adminDb(), 'bootstrap_session', {
    p_telegram: ctx.user.id, p_name: ctx.user.first_name,
    p_token_hash: tokenHash, p_init_hash: initHash, p_auth_date: ctx.authDate,
    p_language: supportedLanguage(ctx.user.language_code),
  })
  return json({ ...(session as object), token }, ctx, 201)
}

export async function deleteSession(ctx: Ctx): Promise<Response> {
  const session = await resolveSession(ctx)
  await rpc(adminDb(), 'logout_session', { p_session: session.session_id })
  return json({ ok: true }, ctx)
}

export async function linkStatus(ctx: Ctx): Promise<Response> {
  const session = await resolveSession(ctx)
  return json({ status: session.status, phone: session.phone, contexts: session.contexts }, ctx)
}

// Works before the phone is confirmed: the language is the first thing asked.
export async function putLanguage(ctx: Ctx): Promise<Response> {
  const { language } = languageInput.parse(await readJson(ctx.request))
  const session = await resolveSession(ctx)
  await rpc(adminDb(), 'set_language', { p_user: session.user_id, p_language: language })
  return json({ ok: true }, ctx)
}

async function requestOtp(ctx: Ctx, phoneRaw: string): Promise<Response> {
  const parsed = otpRequestInput.parse({ phone: phoneRaw })
  const session = await resolveSession(ctx)
  if (session.status === 'contact_required') throw new ApiError('CONTACT_REQUIRED', 409)
  const code = generateOtp()
  const challenge = crypto.randomUUID()
  const hash = await hashSecret(code, env('APP_PEPPER'), 'otp')
  const ipHash = await sha256(clientIp(ctx.request))
  const result = await rpc<{ chat_id: string; expires_in: number }>(adminDb(), 'issue_otp', {
    p_session: session.session_id, p_challenge: challenge, p_phone: parsed.phone, p_hash: hash, p_ip_hash: ipHash,
  })
  await sendCode(result.chat_id, code)
  return json({ challenge_id: challenge, expires_in: result.expires_in }, ctx)
}

export async function otpRequest(ctx: Ctx): Promise<Response> {
  const body = await readJson(ctx.request) as { phone?: string }
  return requestOtp(ctx, body.phone ?? '')
}

export async function otpResend(ctx: Ctx): Promise<Response> {
  const session = await resolveSession(ctx)
  if (!session.phone) throw new ApiError('CONTACT_REQUIRED', 409)
  return requestOtp(ctx, session.phone)
}

export async function otpVerify(ctx: Ctx): Promise<Response> {
  const body = otpVerifyInput.parse(await readJson(ctx.request))
  const session = await resolveSession(ctx)
  const hash = await hashSecret(body.code, env('APP_PEPPER'), 'otp')
  const result = await rpc<{ ok: boolean; code?: string; session?: object }>(adminDb(), 'verify_otp', {
    p_session: session.session_id, p_challenge: body.challenge_id, p_hash: hash,
  })
  if (!result.ok) throw new ApiError(result.code ?? 'INVALID_OTP', result.code === 'SESSION_EXPIRED' ? 401 : 400)
  const token = ctx.request.headers.get('x-app-session') ?? ''
  return json({ ...(result.session as object), token }, ctx)
}

export async function revokeTelegram(ctx: Ctx): Promise<Response> {
  const session = await resolveSession(ctx)
  await rpc(adminDb(), 'unlink_telegram')
  return json({ ok: true, revoked: session.user_id }, ctx)
}

export async function redeemInvite(ctx: Ctx): Promise<Response> {
  const body = await readJson(ctx.request) as { token?: string }
  const raw = body.token ?? ''
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(raw)) throw new ApiError('INVALID_INVITE')
  const hash = await hashSecret(raw, env('APP_PEPPER'), 'invite')
  await resolveSession(ctx)
  const result = await rpc(adminDb(), 'redeem_invitation', { p_hash: hash })
  return json(result, ctx)
}
