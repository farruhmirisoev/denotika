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
