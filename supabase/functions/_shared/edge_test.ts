import { strict as assert } from 'node:assert'
import { readJson, corsHeaders, offsetParams, pageParams } from './http.ts'
import { handleApi } from '../api/index.ts'
import { botReply, handleWebhook } from '../telegram-webhook/index.ts'
import { handleWorker } from '../reminder-worker/index.ts'
Deno.env.set('TELEGRAM_BOT_TOKEN', 'synthetic-test-token')
Deno.env.set('TELEGRAM_WEBHOOK_SECRET', 'synthetic-webhook-secret')
Deno.env.set('REMINDER_WORKER_SECRET', 'synthetic-worker-secret')
Deno.env.set('APP_ORIGINS', 'https://app.example')
Deno.test('API rejects missing or forged Telegram authentication before database access', async () => {
  for (const raw of ['', 'hash=' + 'a'.repeat(64) + '&auth_date=1']) {
    const response = await handleApi(new Request('https://example/functions/v1/api/auth/session', { method: 'POST', headers: { 'x-telegram-init-data': raw } }))
    assert.equal(response.status, 401)
  }
})
Deno.test('webhook and worker reject missing and incorrect secrets', async () => {
  assert.equal((await handleWebhook(new Request('https://example/webhook', { method: 'POST' }))).status, 401)
  assert.equal((await handleWorker(new Request('https://example/worker', { method: 'POST', headers: { 'x-worker-secret': 'wrong' } }))).status, 401)
})
Deno.test('rejects contact identity substitution before accessing database', async () => {
  const response = await handleWebhook(new Request('https://example/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': 'synthetic-webhook-secret' }, body: JSON.stringify({ update_id: 1, message: { from: { id: 123, first_name: 'User' }, chat: { id: 123, type: 'private' }, contact: { user_id: 999, phone_number: '998901234567' } } }) }))
  assert.equal(response.status, 400)
})
Deno.test('bounded JSON, exact CORS and pagination validation', async () => {
  assert.deepEqual(await readJson(new Request('https://example', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"ok":true}' })), { ok: true })
  await assert.rejects(readJson(new Request('https://example', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'a'.repeat(32769) })), /BODY_TOO_LARGE/)
  assert.throws(() => corsHeaders(new Request('https://example', { headers: { origin: 'https://evil.example' } })), /ORIGIN_DENIED/)
  assert.throws(() => pageParams(new URL('https://example?limit=1000')), /INVALID_LIMIT/)
  assert.deepEqual(offsetParams(new URL('https://example?limit=20&cursor=40')), { limit: 20, offset: 40 })
  assert.throws(() => offsetParams(new URL('https://example?cursor=-1')), /INVALID_CURSOR/)
})

async function signInitData(fields: Record<string, string>, token: string): Promise<string> {
  const enc = new TextEncoder()
  const check = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join('\n')
  const hmac = async (key: BufferSource, data: string) => {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)))
  }
  const secret = await hmac(enc.encode('WebAppData'), token)
  const hash = Array.from(await hmac(secret, check), b => b.toString(16).padStart(2, '0')).join('')
  return new URLSearchParams({ ...fields, hash }).toString()
}
Deno.test('accepts a correctly signed initData and rejects expired/future auth_date', async () => {
  const token = 'synthetic-test-token'
  const user = JSON.stringify({ id: 777, first_name: 'Coach' })
  const now = Math.floor(Date.now() / 1000)
  const valid = await signInitData({ user, auth_date: String(now) }, token)
  // Passes Telegram auth, then fails only because no database is configured here (503, not 401).
  assert.equal((await handleApi(new Request('https://example/functions/v1/api/auth/session', { method: 'POST', headers: { 'x-telegram-init-data': valid } }))).status, 503)
  const expired = await signInitData({ user, auth_date: String(now - 7200) }, token)
  assert.equal((await handleApi(new Request('https://example/functions/v1/api/auth/session', { method: 'POST', headers: { 'x-telegram-init-data': expired } }))).status, 401)
  const future = await signInitData({ user, auth_date: String(now + 600) }, token)
  assert.equal((await handleApi(new Request('https://example/functions/v1/api/auth/session', { method: 'POST', headers: { 'x-telegram-init-data': future } }))).status, 401)
})
Deno.test('avatar uploads are identified by magic bytes and stored under versioned paths', async () => {
  const { sniffImage, avatarPath, readImage, AVATAR_MAX_BYTES } = await import('./avatar.ts')
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0])
  assert.equal(sniffImage(webp), 'image/webp')
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png')
  assert.equal(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>')), null)
  assert.equal(avatarPath('c', 's', 'image/webp', 42), 'c/s/42.webp')
  assert.equal((await readImage(new Request('https://x', { method: 'PUT', body: webp }))).mime, 'image/webp')
  await assert.rejects(readImage(new Request('https://x', { method: 'PUT', body: '<svg/>' })), /INVALID_IMAGE/)
  await assert.rejects(readImage(new Request('https://x', { method: 'PUT', body: new Uint8Array(AVATAR_MAX_BYTES + 1) })), /IMAGE_TOO_LARGE/)
})

Deno.test('bot replies: one /start message, parent linking in the chat', () => {
  const app = 'https://app.example/denotika/'
  const start = botReply({ text: '/start', contact: false, invite: false }, { ok: true, verified: false }, app)!
  assert.match(start.text, /Denotika/)
  assert.deepEqual(start.reply_markup, { inline_keyboard: [[{ text: 'Ilovani ochish', web_app: { url: app } }]] })
  const ask = botReply({ text: '/start abc', contact: false, invite: true }, { ok: true, verified: false }, app)!
  assert.equal((ask.reply_markup as { keyboard: { request_contact: boolean }[][] }).keyboard[0][0].request_contact, true)
  const linked = botReply({ contact: true, invite: false }, { ok: true, verified: true, invite: { ok: true, student_name: 'Ali', coach_name: 'Aziz Karimov' } }, app)!
  assert.match(linked.text, /Alining ota-onasi sifatida ulandingiz \(murabbiy: Aziz Karimov\)/)
  assert.deepEqual(linked.reply_markup, { remove_keyboard: true })
  const student = botReply({ contact: true, invite: false }, { ok: true, verified: true, invite: { ok: true, role: 'student', student_name: 'Ali', coach_name: 'Aziz' } }, app)!
  assert.match(student.text, /Siz botga ulandingiz \(murabbiy: Aziz\)/)
  assert.match(botReply({ text: '/start abc', contact: false, invite: true }, { ok: true, verified: true, invite: { ok: false, code: 'PHONE_MISMATCH' } }, app)!.text, /mos kelmadi/)
  assert.match(botReply({ contact: true, invite: false }, { ok: true, verified: true }, app)!.text, /tasdiqlandi/)
  assert.equal(botReply({ text: '/start', contact: false, invite: false }, { duplicate: true }, app), null)
  assert.equal(botReply({ text: 'salom', contact: false, invite: false }, { ok: true, verified: true }, app), null)
})

Deno.test('bot replies in the language it is given', () => {
  const app = 'https://app.example/denotika/'
  assert.match(botReply({ text: '/start', contact: false, invite: false }, { ok: true }, app, 'ru')!.text, /откройте приложение/)
  assert.match(botReply({ contact: true, invite: false }, { ok: true, verified: true, invite: { ok: true, student_name: 'Ali', coach_name: 'Aziz' } }, app, 'ru')!.text, /Ученик: Ali\. Тренер: Aziz\./)
  assert.match(botReply({ contact: true, invite: false }, { ok: true, verified: true, invite: { ok: true, student_name: 'Ali', coach_name: 'Aziz' } }, app, 'en')!.text, /parent of Ali \(coach: Aziz\)/)
})
