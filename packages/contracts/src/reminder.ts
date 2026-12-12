// Reminder message variables, shared by the worker (real sends) and the web
// app (live preview), so what the coach previews is what the parent gets.

export const REMINDER_VARIABLES = [
  { key: 'student_name', label: 'O‘quvchi ismi', sample: 'Jasur Nazarov' },
  { key: 'amount_due', label: 'Qarz summasi', sample: '450 000' },
  { key: 'due_date', label: 'To‘lov muddati', sample: '5-yanvar' },
  { key: 'coach_name', label: 'Murabbiy', sample: 'Murabbiy' },
  { key: 'event_name', label: 'To‘lov nomi', sample: 'Yanvar oyi' },
] as const

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr']

/** Minor units -> "1 250 000" (or "100,05" with tiyin), no currency word. */
export function reminderAmount(minor: string): string {
  const amount = BigInt(minor)
  const abs = amount < 0n ? -amount : amount
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const fraction = abs % 100n
  return `${amount < 0n ? '−' : ''}${whole}${fraction ? ',' + String(fraction).padStart(2, '0') : ''}`
}

/** "2026-01-05" -> "5-yanvar" (Uzbek date style). Other input passes through. */
export function reminderDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${Number(match[3])}-${MONTHS[Number(match[2]) - 1]}` : iso
}

/** Client-side preview render: unknown placeholders are left visible. */
export function previewReminder(template: string, variables: Partial<Record<string, string>>): string {
  return template.replace(/\{([^{}]+)\}/g, (whole, key: string) => variables[key] ?? whole)
}
