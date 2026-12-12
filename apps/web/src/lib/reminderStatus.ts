// Uzbek labels for reminder delivery states (shared by Eslatmalar and the student profile).
export const STATUS: Record<string, { label: string; tone: 'ok' | 'wait' | 'warn' | 'bad' }> = {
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
export const TONE_CLASS = { ok: 'bg-accent text-accent-text', wait: 'border border-border-strong bg-surface text-[#b4bcc6]', warn: 'bg-warning/14 text-warning', bad: 'bg-flare/15 text-danger' }
export const STATUS_HINT: Record<string, string> = {
  blocked: 'Ota-ona botni to‘xtatgan. Undan botni qayta ishga tushirishni so‘rang.',
  unlinked: 'Ota-ona botga ulanmagan. O‘quvchi sahifasidagi “Ulash” havolasini yuboring.',
  failed: 'Telegram xabarni qabul qilmadi.',
  unknown: 'Xabar yetib borganini tasdiqlab bo‘lmadi. Qayta yuborsangiz, ikki marta borishi mumkin.',
}
export const REASON: Record<string, string> = {
  RECIPIENT_LINKED: 'Ota-ona keyinroq ulandi',
  SCHEDULE_TOO_OLD: 'Yuborish vaqti o‘tib ketgan edi',
  MANUAL_RETRY: 'Qayta yuborildi',
  MANUALLY_DISMISSED: 'Yopilgan',
}
