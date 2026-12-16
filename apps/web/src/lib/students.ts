import type { Student } from '@denotika/contracts'
import { ageFrom } from './format.ts'

export const SEX: Record<'male' | 'female', string> = { male: 'O‘g‘il', female: 'Qiz' }
export const STATUS: Record<'active' | 'paused' | 'stopped', string> = { active: 'Faol', paused: 'Pauzada', stopped: 'To‘xtatilgan' }

/** "12 kun", "5 oy", "2 yil 3 oy" — plain and short. */
export function formatDuration(days: number): string {
  if (days < 31) return `${Math.max(days, 0)} kun`
  const months = Math.round(days / 30.44)
  if (months < 12) return `${months} oy`
  const years = Math.floor(months / 12)
  const rest = months % 12
  return rest ? `${years} yil ${rest} oy` : `${years} yil`
}

type Bucket = { id: string; label: string; test: (s: Student) => boolean }
const age = (s: Student) => s.birth_date ? ageFrom(s.birth_date) : null
export const AGE_BUCKETS: Bucket[] = [
  { id: 'lt9', label: '8 gacha', test: s => { const a = age(s); return a !== null && a <= 8 } },
  { id: '9-11', label: '9–11', test: s => { const a = age(s); return a !== null && a >= 9 && a <= 11 } },
  { id: '12-14', label: '12–14', test: s => { const a = age(s); return a !== null && a >= 12 && a <= 14 } },
  { id: '15-17', label: '15–17', test: s => { const a = age(s); return a !== null && a >= 15 && a <= 17 } },
  { id: '18+', label: '18+', test: s => { const a = age(s); return a !== null && a >= 18 } },
  { id: 'none', label: 'Noma’lum', test: s => age(s) === null },
]
export const TENURE_BUCKETS: Bucket[] = [
  { id: 'lt3m', label: '3 oygacha', test: s => (s.active_days ?? 0) < 91 },
  { id: '3-12m', label: '3–12 oy', test: s => (s.active_days ?? 0) >= 91 && (s.active_days ?? 0) < 365 },
  { id: '1-2y', label: '1–2 yil', test: s => (s.active_days ?? 0) >= 365 && (s.active_days ?? 0) < 730 },
  { id: '2y+', label: '2 yildan ko‘p', test: s => (s.active_days ?? 0) >= 730 },
]
export const SEX_BUCKETS: Bucket[] = [
  { id: 'male', label: 'O‘g‘il', test: s => s.sex === 'male' },
  { id: 'female', label: 'Qiz', test: s => s.sex === 'female' },
  { id: 'none', label: 'Noma’lum', test: s => !s.sex },
]
export const pickBucket = (buckets: Bucket[], id: string | null) => buckets.find(b => b.id === id) ?? null
