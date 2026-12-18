import type { Student } from '@denotika/contracts'
import { ageFrom } from './format.ts'
import { t } from './i18n.ts'

/** The bot writes to linked parents; with none, to the linked student. */
export const getsMessages = (s: Student) => s.connection_status === 'linked' || s.student_status === 'linked'

export const SEX: Record<'male' | 'female', string> = {
  get male() { return t('O‘g‘il') },
  get female() { return t('Qiz') },
}
export const STATUS: Record<'active' | 'paused' | 'stopped', string> = {
  get active() { return t('Faol') },
  get paused() { return t('Pauzada') },
  get stopped() { return t('To‘xtatilgan') },
}

/** "12 kun", "5 oy", "2 yil 3 oy" — plain and short. */
export function formatDuration(days: number): string {
  if (days < 31) return t('{n} kun', { n: Math.max(days, 0) })
  const months = Math.round(days / 30.44)
  if (months < 12) return t('{n} oy', { n: months })
  const years = Math.floor(months / 12)
  const rest = months % 12
  const text = t('{n} yil', { n: years })
  return rest ? `${text} ${t('{n} oy', { n: rest })}` : text
}

type Bucket = { id: string; label: string; test: (s: Student) => boolean }
const age = (s: Student) => s.birth_date ? ageFrom(s.birth_date) : null
export const AGE_BUCKETS: Bucket[] = [
  { id: 'lt9', get label() { return t('8 gacha') }, test: s => { const a = age(s); return a !== null && a <= 8 } },
  { id: '9-11', label: '9–11', test: s => { const a = age(s); return a !== null && a >= 9 && a <= 11 } },
  { id: '12-14', label: '12–14', test: s => { const a = age(s); return a !== null && a >= 12 && a <= 14 } },
  { id: '15-17', label: '15–17', test: s => { const a = age(s); return a !== null && a >= 15 && a <= 17 } },
  { id: '18+', label: '18+', test: s => { const a = age(s); return a !== null && a >= 18 } },
  { id: 'none', get label() { return t('Noma’lum') }, test: s => age(s) === null },
]
export const TENURE_BUCKETS: Bucket[] = [
  { id: 'lt3m', get label() { return t('3 oygacha') }, test: s => (s.active_days ?? 0) < 91 },
  { id: '3-12m', get label() { return t('3–12 oy') }, test: s => (s.active_days ?? 0) >= 91 && (s.active_days ?? 0) < 365 },
  { id: '1-2y', get label() { return t('1–2 yil') }, test: s => (s.active_days ?? 0) >= 365 && (s.active_days ?? 0) < 730 },
  { id: '2y+', get label() { return t('2 yildan ko‘p') }, test: s => (s.active_days ?? 0) >= 730 },
]
export const SEX_BUCKETS: Bucket[] = [
  { id: 'male', get label() { return t('O‘g‘il') }, test: s => s.sex === 'male' },
  { id: 'female', get label() { return t('Qiz') }, test: s => s.sex === 'female' },
  { id: 'none', get label() { return t('Noma’lum') }, test: s => !s.sex },
]
export const pickBucket = (buckets: Bucket[], id: string | null) => buckets.find(b => b.id === id) ?? null
