// Labels for reminder delivery states (shared by Eslatmalar and the student profile).

import { t, type Key } from './i18n.ts'

type Tone = 'ok' | 'wait' | 'warn' | 'bad'
const STATUS: Record<string, { label: Key; tone: Tone }> = {
  sent: { label: 'Yuborildi', tone: 'ok' },
  queued: { label: 'Navbatda', tone: 'wait' },
  sending: { label: 'Yuborilmoqda', tone: 'wait' },
  retrying: { label: 'Qayta urinilmoqda', tone: 'warn' },
  failed: { label: 'Yuborilmadi', tone: 'bad' },
  blocked: { label: 'Botni bloklagan', tone: 'bad' },
  unlinked: { label: 'Ota-ona ulanmagan', tone: 'warn' },
  skipped: { label: 'Yuborilmadi', tone: 'wait' },
  unknown: { label: 'Aniq emas', tone: 'warn' },
}
export function reminderStatus(status: string): { label: string; tone: Tone } {
  const known = STATUS[status]
  return known ? { label: t(known.label), tone: known.tone } : { label: status, tone: 'wait' }
}
export const TONE_CLASS = { ok: 'bg-accent text-accent-text', wait: 'border border-border-strong bg-surface text-[#b4bcc6]', warn: 'bg-warning/14 text-warning', bad: 'bg-flare/15 text-danger' }
const HINT: Record<string, Key> = {
  blocked: 'Ota-ona botni to‘xtatgan. Undan botni qayta ishga tushirishni so‘rang.',
  unlinked: 'Ota-ona botga ulanmagan. O‘quvchi sahifasidagi “Ulash” havolasini yuboring.',
  failed: 'Telegram xabarni qabul qilmadi.',
  unknown: 'Xabar yetib borganini tasdiqlab bo‘lmadi. Qayta yuborsangiz, ikki marta borishi mumkin.',
}
const REASON: Record<string, Key> = {
  RECIPIENT_LINKED: 'Ota-ona keyinroq ulandi',
  SCHEDULE_TOO_OLD: 'Yuborish vaqti o‘tib ketgan edi',
  MANUAL_RETRY: 'Qayta yuborildi',
  MANUALLY_DISMISSED: 'Yopilgan',
}
export const reminderHint = (status: string) => HINT[status] ? t(HINT[status]) : undefined
export const reminderReason = (reason: string | null) => reason && REASON[reason] ? t(REASON[reason]) : undefined
