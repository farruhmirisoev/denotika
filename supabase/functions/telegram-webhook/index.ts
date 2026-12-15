import { adminDb, rpc } from '../_shared/database.ts'
import { ApiError, env, errorResponse, readJson } from '../_shared/http.ts'
import { equalSecret, hashSecret, verifyOwnContact } from '../_shared/security.ts'

type Update = {
  update_id?: number
  message?: {
    message_id?: number
    from?: { id?: number; first_name?: string }
    chat?: { id?: number; type?: string }
    contact?: { user_id?: number; phone_number?: string }
    text?: string
  }
}

type InviteResult = { ok: boolean; code?: string; student_name?: string; coach_name?: string }
export type UpdateResult = { duplicate?: boolean; ok?: boolean; verified?: boolean; invite?: InviteResult }
type Reply = { text: string; reply_markup?: Record<string, unknown> }

const REMOVE_KEYBOARD = { remove_keyboard: true }
const SHARE_PHONE = { keyboard: [[{ text: '📱 Telefon raqamni ulashish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
const INVITE_ERRORS: Record<string, string> = {
  PHONE_MISMATCH: 'Bu raqam murabbiy kiritgan raqamga mos kelmadi. Murabbiyingizdan raqamingizni tekshirib, yangi havola yuborishini so‘rang.',
  INVITE_STALE: 'Murabbiy ma’lumotlarni o‘zgartirgan. Undan yangi havola so‘rang.',
  INVALID_INVITE: 'Bu havola eskirgan yoki allaqachon ishlatilgan. Murabbiydan yangi havola so‘rang.',
}

// What the bot says back. Parents never need the Mini App: an invite link and
// a phone share in this chat are enough to receive payment and attendance
// messages. Coaches get one message with a button that opens the app.
export function botReply(message: { text?: string; contact: boolean; invite: boolean }, result: UpdateResult, appUrl: string): Reply | null {
  if (result.duplicate) return null
  if (result.invite) {
    const invite = result.invite
    if (invite.ok) {
      const coach = invite.coach_name ? ` (murabbiy: ${invite.coach_name})` : ''
      return { text: `✅ Siz ${invite.student_name ?? 'farzandingiz'}ning ota-onasi sifatida ulandingiz${coach}.\n\nTo‘lov eslatmalari va davomat xabarlari shu chatga keladi. Boshqa hech narsa qilish shart emas.`, reply_markup: REMOVE_KEYBOARD }
    }
    return { text: INVITE_ERRORS[invite.code ?? ''] ?? INVITE_ERRORS.INVALID_INVITE, reply_markup: REMOVE_KEYBOARD }
  }
  if (message.invite && !result.verified) {
    return { text: 'Assalomu alaykum! Murabbiy sizni farzandingiz to‘lovlari va davomati haqida xabar olishga taklif qildi.\n\nTasdiqlash uchun pastdagi tugma orqali telefon raqamingizni ulashing.', reply_markup: SHARE_PHONE }
  }
  if (message.contact) return { text: '✅ Raqamingiz tasdiqlandi. Ilovaga qaytishingiz mumkin.', reply_markup: REMOVE_KEYBOARD }
  if (message.text?.startsWith('/start')) {
    const text = 'Denotika — murabbiylar uchun to‘lov, davomat va eslatmalar.'
    return appUrl ? { text: `${text} Boshlash uchun ilovani oching.`, reply_markup: { inline_keyboard: [[{ text: 'Ilovani ochish', web_app: { url: appUrl } }]] } } : { text }
  }
  if (message.text?.startsWith('/help')) {
    return { text: 'Denotika — murabbiylar uchun to‘lov, davomat va eslatmalar.\n\n/start — ilovani ochish\n/help — yordam\n\nOta-onalar: murabbiy yuborgan havolani oching va telefon raqamingizni ulashing — xabarlar shu chatga keladi.' }
  }
  return null
}

export async function handleWebhook(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID()
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  try {
    if (request.method !== 'POST') throw new ApiError('METHOD_NOT_ALLOWED', 405)
    const presented = request.headers.get('x-telegram-bot-api-secret-token') ?? ''
    if (!presented || !equalSecret(presented, env('TELEGRAM_WEBHOOK_SECRET'))) throw new ApiError('INVALID_WEBHOOK_SECRET', 401)
    const update = await readJson(request) as Update
    if (!Number.isSafeInteger(update.update_id)) throw new ApiError('INVALID_UPDATE')
    const message = update.message
    // Acknowledge channel posts and edits without a private-chat identity.
    if (!message?.from?.id || !message.chat?.id) return new Response(JSON.stringify({ ok: true, ignored: true }), { headers })
    let phone: string | null = null
    if (message.contact) {
      const verified = verifyOwnContact(message)
      if (!verified || verified.telegramId !== message.from.id) throw new ApiError('INVALID_CONTACT', 400)
      phone = verified.phone
    }
    let inviteHash: string | null = null
    const start = message.text?.match(/^\/start\s+([A-Za-z0-9_-]{16,128})$/)
    if (start) inviteHash = await hashSecret(start[1], env('APP_PEPPER'), 'invite')
    const result = await rpc<UpdateResult>(adminDb(), 'apply_telegram_update', {
      p_update: update.update_id,
      p_telegram: message.from.id,
      p_name: message.from.first_name ?? 'Foydalanuvchi',
      p_chat: message.chat.id,
      p_phone: phone,
      p_can_message: message.chat.type === 'private',
      p_invite_hash: inviteHash,
    })
    const reply = message.chat.type === 'private' ? botReply({ text: message.text, contact: !!message.contact, invite: !!inviteHash }, result, Deno.env.get('TELEGRAM_APP_URL') ?? '') : null
    if (reply) {
      await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: message.chat.id, ...reply }),
      })
    }
    return new Response(JSON.stringify({ ok: true }), { headers })
  } catch (error) {
    return errorResponse(error, headers, requestId)
  }
}

if (import.meta.main) Deno.serve(handleWebhook)
