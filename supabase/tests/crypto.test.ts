import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { validateInitData, hashSecret, generateOtp, verifyOwnContact, renderTemplate, classifyTelegramResult } from '../functions/_shared/security.ts'
const token = '123456:test-only-token'
const now = 1800000000
function signed(fields: Record<string, string> = {}) {
  const values = { auth_date: String(now), user: JSON.stringify({ id: 1234, first_name: 'Ali' }), ...fields }
  const key = createHmac('sha256', 'WebAppData').update(token).digest()
  const check = Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n')
  return new URLSearchParams({ ...values, hash: createHmac('sha256', key).update(check).digest('hex') }).toString()
}
describe('Telegram trust boundary', () => {
  it('validates genuine HMAC and extracts signed identity', async () => {
    expect((await validateInitData(signed(), token, now)).user.id).toBe(1234)
  })
  it('rejects tampering, expiration, future dates and duplicate fields', async () => {
    for (const raw of [signed().replace('1234', '1235'), signed({ auth_date: String(now - 3601) }), signed({ auth_date: String(now + 31) }), `${signed()}&auth_date=${now}`]) {
      await expect(validateInitData(raw, token, now)).rejects.toThrow()
    }
  })
  it('binds OTP hashes to challenge and pepper', async () => {
    expect(await hashSecret('123456', 'pepper', 'a')).not.toBe(await hashSecret('123456', 'pepper', 'b'))
    expect(generateOtp()).toMatch(/^\d{6}$/)
  })
  it('rejects shared contacts not belonging to the sender', () => {
    expect(verifyOwnContact({ from: { id: 1 }, chat: { id: 1, type: 'private' }, contact: { user_id: 2, phone_number: '998901234567' } })).toBeNull()
    expect(verifyOwnContact({ from: { id: 1 }, chat: { id: 1, type: 'private' }, contact: { user_id: 1, phone_number: '998901234567' } })).toEqual({ telegramId: 1, phone: '+998901234567' })
  })
})
describe('reminder safety', () => {
  it('allows known placeholders without executing markup', () => {
    expect(renderTemplate('{student_name}: {amount_due}', { student_name: '<Ali>', amount_due: '250 000' })).toBe('<Ali>: 250 000')
    expect(() => renderTemplate('{password}', {})).toThrow()
  })
  it('does not claim delivery or automatically retry ambiguous sends', () => {
    expect(classifyTelegramResult({ ok: true, result: { message_id: 1 } })).toEqual({ status: 'sent', messageId: 1 })
    expect(classifyTelegramResult(null)).toEqual({ status: 'unknown' })
    expect(classifyTelegramResult({ ok: false, error_code: 403 })).toEqual({ status: 'blocked' })
    expect(classifyTelegramResult({ ok: false, error_code: 429, parameters: { retry_after: 12 } })).toEqual({ status: 'retrying', delay: 12 })
  })
})
