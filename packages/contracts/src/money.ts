const MAX_MINOR = 9223372036854775807n
export function parseSom(value: string): string {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value)) throw new Error('INVALID_AMOUNT')
  const [whole, fraction = ''] = value.split('.')
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  if (amount <= 0n || amount > MAX_MINOR) throw new Error('INVALID_AMOUNT')
  return String(amount)
}
export function formatSom(value: string): string {
  const amount = BigInt(value)
  const abs = amount < 0n ? -amount : amount
  // Fixed Uzbek grouping (non-breaking space). Intl's uz-UZ data is missing in
  // some Telegram WebViews and falls back to "1,250,000".
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  const fraction = abs % 100n
  return `${amount < 0n ? '−' : ''}${whole}${fraction ? `,${String(fraction).padStart(2, '0')}` : ''}`
}
export function balance(amount: string, payments: { amount: string; reversed: boolean }[]): string {
  return String(payments.reduce((remaining, payment) => payment.reversed ? remaining : remaining - BigInt(payment.amount), BigInt(amount)))
}
export function monthlyDueDate(anchor: string, offset: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) || !Number.isInteger(offset) || offset < 0) throw new Error('INVALID_DATE')
  const [year, month, day] = anchor.split('-').map(Number)
  const end = new Date(Date.UTC(year, month + offset, 0))
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(day, end.getUTCDate()))).toISOString().slice(0, 10)
}
export function localDate(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-')
}
export function validateAllocations(allocations: {chargeId: string; amount: string}[], balances: Record<string, string>): string {
  const seen = new Set<string>()
  let total = 0n
  if (!allocations.length) throw new Error('EMPTY_ALLOCATIONS')
  for (const allocation of allocations) {
    if (seen.has(allocation.chargeId) || !/^[1-9]\d*$/.test(allocation.amount)) throw new Error('INVALID_ALLOCATION')
    const available = balances[allocation.chargeId]
    if (available === undefined || BigInt(allocation.amount) > BigInt(available)) throw new Error('OVERPAYMENT')
    seen.add(allocation.chargeId)
    total += BigInt(allocation.amount)
  }
  if (total > MAX_MINOR) throw new Error('INVALID_AMOUNT')
  return String(total)
}
