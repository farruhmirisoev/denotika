const encoder = new TextEncoder()
export const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
export async function sha256(value: string): Promise<string> { return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value))) }
async function hmac(key: Uint8Array<ArrayBuffer>, value: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', imported, encoder.encode(value))
}
export function equalSecret(a: string, b: string): boolean {
  let mismatch = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) mismatch |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return mismatch === 0
}
export function randomToken(): string { return hex(crypto.getRandomValues(new Uint8Array(32)).buffer) }
export async function validateInitData(raw: string, token: string, now = Math.floor(Date.now() / 1000)): Promise<{ user: { id: number; first_name: string; last_name?: string; language_code?: string }; authDate: number }> {
  if (!raw || raw.length > 16384 || !token) throw new Error('INVALID_TELEGRAM_AUTH')
  const params = new URLSearchParams(raw)
  const keys = [...params.keys()]
  if (new Set(keys).size !== keys.length) throw new Error('INVALID_TELEGRAM_AUTH')
  const hash = params.get('hash') ?? ''
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('INVALID_TELEGRAM_AUTH')
  params.delete('hash')
  const check = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${key}=${value}`).join('\n')
  const secret = new Uint8Array(await hmac(encoder.encode('WebAppData'), token))
  if (!equalSecret(hash, hex(await hmac(secret, check)))) throw new Error('INVALID_TELEGRAM_AUTH')
  const date = params.get('auth_date') ?? ''
  const authDate = Number(date)
  if (!/^\d+$/.test(date) || now - authDate > 3600 || authDate - now > 30) throw new Error('TELEGRAM_AUTH_EXPIRED')
  const user = JSON.parse(params.get('user') ?? 'null')
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.first_name !== 'string') throw new Error('INVALID_TELEGRAM_AUTH')
  return { user, authDate }
}
export async function hashSecret(value: string, pepper: string, context: string): Promise<string> {
  if (!pepper) throw new Error('SERVER_CONFIGURATION')
  return hex(await hmac(encoder.encode(pepper), `${context}:${value}`))
}
export function generateOtp(): string {
  const array = new Uint32Array(1)
  do { crypto.getRandomValues(array) } while (array[0] >= 4294000000)
  return String(array[0] % 1000000).padStart(6, '0')
}
export function verifyOwnContact(message: unknown): { telegramId: number; phone: string } | null {
  const data = message as { from?: { id?: number }; chat?: { id?: number; type?: string }; contact?: { user_id?: number; phone_number?: string } } | null
  if (!data?.from?.id || data.chat?.type !== 'private' || data.chat.id !== data.from.id || data.contact?.user_id !== data.from.id) return null
  const phone = `+${(data.contact.phone_number ?? '').replace(/^\+/, '')}`
  return /^\+[1-9]\d{7,14}$/.test(phone) ? { telegramId: data.from.id, phone } : null
}
export function renderTemplate(template: string, variables: Record<string, string>): string {
  const allowed = new Set(['student_name', 'amount_due', 'due_date', 'coach_name', 'event_name', 'group_name', 'lesson_date', 'lesson_time'])
  const text = template.replace(/\{([^{}]+)\}/g, (_, key: string) => {
    if (!allowed.has(key) || variables[key] === undefined) throw new Error('INVALID_TEMPLATE')
    return variables[key]
  })
  if (!text.trim() || text.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('INVALID_TEMPLATE')
  return text
}
export function classifyTelegramResult(response: unknown): { status: 'sent' | 'unknown' | 'blocked' | 'retrying' | 'failed'; messageId?: number; delay?: number } {
  const data = response as { ok?: boolean; result?: { message_id?: number }; error_code?: number; parameters?: { retry_after?: number } } | null
  if (!data) return { status: 'unknown' }
  if (data.ok && Number.isSafeInteger(data.result?.message_id)) return { status: 'sent', messageId: data.result!.message_id }
  if (data.error_code === 403) return { status: 'blocked' }
  if (data.error_code === 429) return { status: 'retrying', delay: Math.max(1, data.parameters?.retry_after ?? 60) }
  if (data.error_code && data.error_code >= 500) return { status: 'retrying', delay: 30 }
  return { status: data.ok === false ? 'failed' : 'unknown' }
}
