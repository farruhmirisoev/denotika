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
    await rpc(adminDb(), 'apply_telegram_update', {
      p_update: update.update_id,
      p_telegram: message.from.id,
      p_name: message.from.first_name ?? 'Foydalanuvchi',
      p_chat: message.chat.id,
      p_phone: phone,
      p_can_message: message.chat.type === 'private',
      p_invite_hash: inviteHash,
    })
    // A plain /start is the app's entry point: offer a web_app button so the
    // Mini App opens with a tappable link, plus a request_contact keyboard so the
    // user can share their own phone (required to leave the contact_required state).
    const appUrl = Deno.env.get('TELEGRAM_APP_URL') ?? ''
    if (message.text?.startsWith('/start') && !inviteHash && message.chat.type === 'private') {
      const bot = env('TELEGRAM_BOT_TOKEN')
      if (appUrl) {
        await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: message.chat.id,
            text: 'Denotika — to‘lov va eslatmalar boshqaruvi. Ilovani ochish uchun tugmani bosing.',
            reply_markup: { inline_keyboard: [[{ text: 'Murabbiy', web_app: { url: appUrl } }]] },
          }),
        })
      }
      await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: message.chat.id,
          text: 'Hisobingizni tasdiqlash uchun telefon raqamingizni ulashing.',
          reply_markup: { keyboard: [[{ text: 'Telefon raqamni ulashish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
        }),
      })
    }
    // /help explains what the app does and how to open it.
    if (message.text?.startsWith('/help')) {
      await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: message.chat.id,
          text: 'Denotika — murabbiylar uchun to‘lov va eslatmalar boshqaruvi.\n\n/start — ilovani ochish\n/help — yordam\n\nIlova ichida: o‘quvchilar, to‘lovlar, qarzdorlar, yig‘imlar va eslatmalar.',
        }),
      })
    }
    return new Response(JSON.stringify({ ok: true }), { headers })
  } catch (error) {
    return errorResponse(error, headers, requestId)
  }
}

if (import.meta.main) Deno.serve(handleWebhook)
