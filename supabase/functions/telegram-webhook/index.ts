import { adminDb, rpc } from '../_shared/database.ts'
import { ApiError, env, errorResponse, readJson } from '../_shared/http.ts'
import { equalSecret, hashSecret, verifyOwnContact } from '../_shared/security.ts'
import { supportedLanguage, type Language } from '../../../packages/contracts/src/language.ts'

type Update = {
  update_id?: number
  message?: {
    message_id?: number
    from?: { id?: number; first_name?: string; language_code?: string }
    chat?: { id?: number; type?: string }
    contact?: { user_id?: number; phone_number?: string }
    text?: string
  }
}

type InviteResult = { ok: boolean; code?: string; role?: 'parent' | 'student'; student_name?: string; coach_name?: string }
export type UpdateResult = { duplicate?: boolean; ok?: boolean; verified?: boolean; invite?: InviteResult }
type Reply = { text: string; reply_markup?: Record<string, unknown> }

const REMOVE_KEYBOARD = { remove_keyboard: true }

type Texts = {
  share: string; open: string; about: string; start: string; help: string; invited: string; verified: string
  linked(student: string | undefined, coach: string | undefined): string
  linkedStudent(coach: string | undefined): string
  mismatch: string; stale: string; invalid: string
}
const TEXTS: Record<Language, Texts> = {
  uz: {
    share: 'Telefon raqamni ulashish',
    open: 'Ilovani ochish',
    about: 'Denotika — murabbiylar uchun to‘lov, davomat va eslatmalar.',
    start: 'Boshlash uchun ilovani oching.',
    help: '/start — ilovani ochish\n/help — yordam\n\nOta-onalar va o‘quvchilar: murabbiy yuborgan havolani oching va telefon raqamingizni ulashing — xabarlar shu chatga keladi.',
    invited: 'Assalomu alaykum! Murabbiy sizni to‘lovlar va davomat haqida xabar olishga taklif qildi.\n\nTasdiqlash uchun pastdagi tugma orqali telefon raqamingizni ulashing.',
    verified: 'Raqamingiz tasdiqlandi. Ilovaga qaytishingiz mumkin.',
    linked: (student, coach) => `Siz ${student ?? 'farzandingiz'}ning ota-onasi sifatida ulandingiz${coach ? ` (murabbiy: ${coach})` : ''}.\n\nTo‘lov eslatmalari va davomat xabarlari shu chatga keladi. Boshqa hech narsa qilish shart emas.`,
    linkedStudent: coach => `Siz botga ulandingiz${coach ? ` (murabbiy: ${coach})` : ''}.\n\nOta-onangiz ulanmagan bo‘lsa, eslatmalar shu chatga keladi. Boshqa hech narsa qilish shart emas.`,
    mismatch: 'Bu raqam murabbiy kiritgan raqamga mos kelmadi. Murabbiyingizdan raqamingizni tekshirib, yangi havola yuborishini so‘rang.',
    stale: 'Murabbiy ma’lumotlarni o‘zgartirgan. Undan yangi havola so‘rang.',
    invalid: 'Bu havola eskirgan yoki allaqachon ishlatilgan. Murabbiydan yangi havola so‘rang.',
  },
  ru: {
    share: 'Поделиться номером',
    open: 'Открыть приложение',
    about: 'Denotika — оплаты, посещаемость и напоминания для тренеров.',
    start: 'Чтобы начать, откройте приложение.',
    help: '/start — открыть приложение\n/help — помощь\n\nРодителям и ученикам: откройте ссылку от тренера и поделитесь номером телефона — сообщения будут приходить в этот чат.',
    invited: 'Здравствуйте! Тренер приглашает вас получать сообщения об оплатах и посещаемости.\n\nДля подтверждения поделитесь номером телефона с помощью кнопки ниже.',
    verified: 'Номер подтверждён. Можно вернуться в приложение.',
    linked: (student, coach) => `Вы подключены как родитель${student ? `. Ученик: ${student}` : ''}${coach ? `. Тренер: ${coach}` : ''}.\n\nНапоминания об оплате и сообщения о посещаемости будут приходить в этот чат. Больше ничего делать не нужно.`,
    linkedStudent: coach => `Вы подключены к боту${coach ? `. Тренер: ${coach}` : ''}.\n\nЕсли родитель не подключён, напоминания будут приходить в этот чат. Больше ничего делать не нужно.`,
    mismatch: 'Этот номер не совпадает с тем, который указал тренер. Попросите тренера проверить номер и прислать новую ссылку.',
    stale: 'Тренер изменил данные. Попросите у него новую ссылку.',
    invalid: 'Ссылка устарела или уже использована. Попросите у тренера новую.',
  },
  en: {
    share: 'Share phone number',
    open: 'Open the app',
    about: 'Denotika: payments, attendance and reminders for coaches.',
    start: 'Open the app to start.',
    help: '/start — open the app\n/help — help\n\nParents and students: open the link from your coach and share your phone number. Messages arrive in this chat.',
    invited: 'Hello! Your coach invites you to get messages about payments and attendance.\n\nTo confirm, share your phone number with the button below.',
    verified: 'Your number is confirmed. You can go back to the app.',
    linked: (student, coach) => `You are connected as a parent${student ? ` of ${student}` : ''}${coach ? ` (coach: ${coach})` : ''}.\n\nPayment reminders and attendance messages arrive in this chat. There is nothing else to do.`,
    linkedStudent: coach => `You are connected to the bot${coach ? ` (coach: ${coach})` : ''}.\n\nIf no parent is connected, reminders arrive in this chat. There is nothing else to do.`,
    mismatch: 'This number does not match the one your coach entered. Ask the coach to check it and send a new link.',
    stale: 'The coach changed the details. Ask them for a new link.',
    invalid: 'This link is old or already used. Ask the coach for a new one.',
  },
}

// What the bot says back. Parents never need the Mini App: an invite link and
// a phone share in this chat are enough to receive payment and attendance
// messages. Coaches get one message with a button that opens the app.
export function botReply(message: { text?: string; contact: boolean; invite: boolean }, result: UpdateResult, appUrl: string, language: Language = 'uz'): Reply | null {
  if (result.duplicate) return null
  const say = TEXTS[language]
  if (result.invite) {
    const invite = result.invite
    if (invite.ok) return { text: `✅ ${invite.role === 'student' ? say.linkedStudent(invite.coach_name) : say.linked(invite.student_name, invite.coach_name)}`, reply_markup: REMOVE_KEYBOARD }
    return { text: invite.code === 'PHONE_MISMATCH' ? say.mismatch : invite.code === 'INVITE_STALE' ? say.stale : say.invalid, reply_markup: REMOVE_KEYBOARD }
  }
  if (message.invite && !result.verified) {
    return { text: say.invited, reply_markup: { keyboard: [[{ text: `📱 ${say.share}`, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } }
  }
  if (message.contact) return { text: `✅ ${say.verified}`, reply_markup: REMOVE_KEYBOARD }
  if (message.text?.startsWith('/start')) {
    return appUrl ? { text: `${say.about} ${say.start}`, reply_markup: { inline_keyboard: [[{ text: say.open, web_app: { url: appUrl } }]] } } : { text: say.about }
  }
  if (message.text?.startsWith('/help')) return { text: `${say.about}\n\n${say.help}` }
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
    // The update is already applied: a failed language lookup must not cost the reply.
    const language = supportedLanguage(result.duplicate ? null : await rpc<string>(adminDb(), 'touch_language', {
      p_telegram: message.from.id, p_language: supportedLanguage(message.from.language_code),
    }).catch(() => message.from?.language_code)) ?? 'uz'
    const reply = message.chat.type === 'private' ? botReply({ text: message.text, contact: !!message.contact, invite: !!inviteHash }, result, Deno.env.get('TELEGRAM_APP_URL') ?? '', language) : null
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
