// Shared, non-component formatting helpers (kept out of component files so
// react-refresh stays happy).

const MONTHS_SHORT = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek']

export function parseISODate(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) }
}

export function formatDateDisplay(value: string): string {
  const parsed = parseISODate(value)
  return parsed ? `${parsed.d} ${MONTHS_SHORT[parsed.m]} ${parsed.y}` : value
}

// Minor units -> plain som string for editable inputs (parseSom accepts dots).
export function somInputValue(minor: string): string {
  const amount = BigInt(minor)
  const whole = amount / 100n
  const fraction = amount % 100n
  return fraction ? `${whole}.${String(fraction).padStart(2, '0')}` : String(whole)
}

/** Timestamp -> "12 Dek 2026" (or "12 Dek, 14:05" with time) in local time.
 * Intl's Uzbek month names are unreliable across Telegram WebViews. */
export function formatInstant(iso: string, withTime = false): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const day = `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`
  if (!withTime) return `${day} ${date.getFullYear()}`
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return date.getFullYear() === new Date().getFullYear() ? `${day}, ${time}` : `${day} ${date.getFullYear()}, ${time}`
}

export const COLLECTION_KINDS: Record<string, string> = { tournament: 'Turnir', exam: 'Imtihon', other: 'Boshqa' }

/** Today's calendar date (YYYY-MM-DD) in the device's local time. */
export function todayISO(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Lenient phone entry: "90 123-45-67", "998901234567" or "+998 90…" all
 * become "+998901234567". Anything else is returned trimmed for validation. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const digits = trimmed.replace(/[^\d]/g, '')
  if (trimmed.startsWith('+')) return `+${digits}`
  if (digits.length === 9) return `+998${digits}`
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`
  return trimmed
}

/** "+998901234567" -> "+998 90 123 45 67" for display. */
export function formatPhone(value: string | null | undefined): string {
  if (!value) return ''
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(value)
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : value
}

const MONTHS_LONG = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']

/** "2026-12" -> { label: "Dekabr 2026", from, to } as local-midnight instants. */
export function monthRange(month: string): { label: string; from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  return { label: `${MONTHS_LONG[m - 1]} ${y}`, from: new Date(y, m - 1, 1).toISOString(), to: new Date(y, m, 1).toISOString() }
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const date = new Date(y, m - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
export function currentMonth(): string { return todayISO().slice(0, 7) }

const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba']
/** Day heading for grouped lists: "Bugun", "Kecha" or "12 Dek, payshanba". */
export function dayHeading(iso: string): string {
  const date = new Date(iso)
  const today = new Date()
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((start(today) - start(date)) / 86_400_000)
  if (diff === 0) return 'Bugun'
  if (diff === 1) return 'Kecha'
  const base = `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`
  return `${date.getFullYear() === today.getFullYear() ? base : `${base} ${date.getFullYear()}`}, ${WEEKDAYS[date.getDay()]}`
}
export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}
export function timeOf(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export const RELATIONSHIPS: Record<string, string> = { mother: 'Ona', father: 'Ota', guardian: 'Vasiy' }

/** "Kurash · Samarqand", or '' when the coach has not filled these in. */
export function coachDetails(coach: { sport?: string; city?: string }): string {
  return [coach.sport, coach.city].map(value => value?.trim()).filter(Boolean).join(' · ')
}

/** "8 / 12 · 4 bo‘sh o‘rin" style group fill; null when the group has no limit. */
export function groupSeats(count: number, capacity?: number | null): { label: string; free: number; full: boolean } | null {
  if (!capacity) return null
  const free = capacity - count
  return { free, full: free <= 0, label: free > 0 ? `${count} / ${capacity} · ${free} bo‘sh o‘rin` : free === 0 ? `${count} / ${capacity} · to‘lgan` : `${count} / ${capacity} · ${-free} ortiqcha` }
}

/** Places field: empty means no limit. Returns undefined when the text is not a valid number. */
export function parseCapacity(text: string): number | null | undefined {
  const value = text.trim()
  if (!value) return null
  return /^\d{1,3}$/.test(value) && +value >= 1 && +value <= 500 ? +value : undefined
}

/** Whole years since an ISO birth date, as of today. */
export function ageFrom(birth: string, today = todayISO()): number | null {
  const b = parseISODate(birth); const t = parseISODate(today)
  if (!b || !t) return null
  return t.y - b.y - (t.m < b.m || (t.m === b.m && t.d < b.d) ? 1 : 0)
}
