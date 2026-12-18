// One place that turns API/validation error codes into plain words for coaches
// and parents. Unknown codes fall back to a friendly generic line; raw codes
// are never shown.

import { t, type Key } from './i18n.ts'

const MESSAGES: Record<string, Key> = {
  NETWORK: 'Internet aloqasi yo‘q. Tarmoqni tekshirib, qayta urinib ko‘ring.',
  TIMEOUT: 'Server javob bermadi. Birozdan so‘ng qayta urinib ko‘ring.',
  RATE_LIMITED: 'Juda ko‘p urinish. Bir daqiqadan so‘ng qayta urinib ko‘ring.',
  RESEND_TOO_SOON: 'Biroz kuting va qayta urinib ko‘ring.',
  DATABASE_UNAVAILABLE: 'Server vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.',
  INTERNAL_ERROR: 'Serverda xatolik yuz berdi. Qayta urinib ko‘ring.',
  SERVER_CONFIGURATION: 'Serverda xatolik yuz berdi. Qayta urinib ko‘ring.',
  TELEGRAM_UNAVAILABLE: 'Telegram bilan aloqa yo‘q. Birozdan so‘ng qayta urinib ko‘ring.',
  SESSION_EXPIRED: 'Ilova uzoq vaqt ochiq qoldi. Uni yopib, qayta oching.',
  SESSION_INACTIVE: 'Ilovani yopib, qayta oching.',
  SESSION_REQUIRED: 'Ilovani yopib, qayta oching.',
  TELEGRAM_AUTH_EXPIRED: 'Ilovani yopib, Telegram orqali qayta oching.',
  CONTACT_REQUIRED: 'Avval telefon raqamingizni tasdiqlang.',
  FORBIDDEN: 'Bu amal uchun ruxsat yo‘q.',
  NOT_FOUND: 'Ma’lumot topilmadi — ehtimol, o‘chirilgan.',
  CONFLICT: 'Bunday yozuv allaqachon mavjud.',
  IDEMPOTENCY_CONFLICT: 'Bu amal allaqachon bajarilgan.',
  INVALID_INPUT: 'Ma’lumotlarni to‘g‘ri kiriting.',
  INVALID_AMOUNT: 'Summani to‘g‘ri kiriting (masalan, 450000).',
  INVALID_ALLOCATION: 'Summani to‘g‘ri kiriting (masalan, 450000).',
  EMPTY_ALLOCATIONS: 'Kamida bitta to‘lovga summa kiriting.',
  OVERPAYMENT: 'Summa qarzdan oshib ketdi.',
  INSUFFICIENT_CREDIT: 'Balansda bunchalik pul yo‘q.',
  NO_CREDIT: 'Balansda pul yo‘q.',
  INVALID_STATE: 'Holat allaqachon o‘zgargan. Sahifani yangilang.',
  INVALID_DATE: 'Sana noto‘g‘ri: kelgan sanadan oldin yoki juda uzoqda.',
  NOTHING_TO_WRITE_OFF: 'Bu hisob allaqachon yopilgan.',
  INVALID_IMAGE: 'Bu fayl rasm emas. JPG yoki PNG rasm tanlang.',
  IMAGE_TOO_LARGE: 'Rasm juda katta. Boshqa rasm tanlang.',
  STORAGE_UNAVAILABLE: 'Rasmni saqlab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.',
  DUPLICATE_CHARGE: 'Bir hisob ikki marta tanlangan.',
  MIXED_STUDENTS: 'Bitta to‘lov faqat bitta o‘quvchi uchun bo‘lishi kerak.',
  ALREADY_REVERSED: 'Bu to‘lov allaqachon bekor qilingan.',
  NOTHING_DUE: 'Bu o‘quvchida to‘lanmagan qarz yo‘q.',
  SUBSCRIPTION_ARCHIVED: 'Bu obuna to‘xtatilgan.',
  EMPTY_AUDIENCE: 'Tanlangan guruhda o‘quvchi yo‘q.',
  AUDIENCE_TOO_LARGE: 'Juda ko‘p o‘quvchi tanlangan.',
  INVALID_AUDIENCE: 'Kimlar uchunligini tanlang.',
  PHONE_MISMATCH: 'Telefon raqami mos kelmadi.',
  INVALID_INVITE: 'Havola eskirgan yoki noto‘g‘ri. Murabbiydan yangisini so‘rang.',
  INVALID_LOCAL_TIME: 'Vaqtni to‘g‘ri tanlang.',
  INVALID_TIMEZONE: 'Vaqt mintaqasi noto‘g‘ri.',
  COLLECTION_ARCHIVED: 'Bu yig‘im arxivda. Eslatma yuborish uchun avval arxivdan chiqaring.',
  COLLECTION_PAID: 'Bu yig‘imga pul tushgan. Avval to‘lovni bekor qiling.',
  STUDENT_HAS_HISTORY: 'To‘lovi yoki davomati bor o‘quvchi o‘chirilmaydi. Uning o‘rniga mashg‘ulotni to‘xtating.',
  INVALID_TIME: 'Tugash vaqti boshlanishidan keyin bo‘lsin.',
  INVALID_RANGE: 'Sana oralig‘i noto‘g‘ri.',
  LESSON_CANCELLED: 'Dars bekor qilingan. Davomat belgilash uchun avval uni tiklang.',
  LESSON_IN_FUTURE: 'Davomatni dars kuni belgilash mumkin.',
}

const GENERIC_ERROR: Key = 'Nimadir xato ketdi. Qayta urinib ko‘ring.'

export function errorCode(error: unknown): string {
  if (!error) return ''
  if (typeof error === 'string') return error
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string') return code
  return (error as Error).message ?? ''
}

/** Plain-language message for any thrown value. Client-side form messages
 * (already translated sentences) pass through unchanged. */
export function errorMessage(error: unknown): string {
  const code = errorCode(error)
  if (MESSAGES[code]) return t(MESSAGES[code])
  if (/^[A-Z][A-Z0-9_]+$/.test(code) || !code) return t(GENERIC_ERROR)
  return code
}
