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
