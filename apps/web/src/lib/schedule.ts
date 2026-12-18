// Calendar helpers for the Jadval tab. Dates are plain "YYYY-MM-DD" strings;
// arithmetic runs in UTC so a device's timezone never shifts a day.
import type { QueryClient } from '@tanstack/react-query'
import type { AttendanceStatus, CalendarLesson } from '@denotika/contracts'
import { api } from './api.ts'
import { language, t, tStored } from './i18n.ts'
import { dateNames } from '../i18n/dates.ts'

/** ISO weekday 1 (Monday) … 7 (Sunday) -> "Du". */
export const weekdayShort = (weekday: number) => dateNames().daysShort[weekday - 1]

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toISO = (date: Date) => date.toISOString().slice(0, 10)

export function addDays(iso: string, days: number): string {
  const date = utc(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return toISO(date)
}
export function isoWeekday(iso: string): number {
  return utc(iso).getUTCDay() || 7
}
/** Monday of the week containing `iso`. */
export function weekStart(iso: string): string {
  return addDays(iso, 1 - isoWeekday(iso))
}
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}
export function dayNumber(iso: string): number {
  return utc(iso).getUTCDate()
}
/** "14-dekabr", "14 декабря" */
export function dayMonth(iso: string): string {
  const date = utc(iso)
  return `${date.getUTCDate()}${language() === 'uz' ? '-' : ' '}${dateNames().gen[date.getUTCMonth()]}`
}
/** "Dushanba, 14-dekabr" */
export function longDay(iso: string): string {
  return `${dateNames().days[isoWeekday(iso) - 1]}, ${dayMonth(iso)}`
}
/** "14–20 dekabr" or "29 dekabr – 4 yanvar" */
export function weekLabel(start: string): string {
  const end = addDays(start, 6)
  const a = utc(start), b = utc(end)
  const months = dateNames().gen
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${months[b.getUTCMonth()]}`
  return `${a.getUTCDate()} ${months[a.getUTCMonth()]} – ${b.getUTCDate()} ${months[b.getUTCMonth()]}`
}
/** Compact weekly pattern: "Du, Ch, Ju · 18:00–19:30" (one line per distinct time). */
export function scheduleSummary(slots: { weekday: number; starts_at: string; ends_at: string }[]): string[] {
  const byTime = new Map<string, number[]>()
  for (const slot of slots) {
    const key = `${slot.starts_at}–${slot.ends_at}`
    byTime.set(key, [...(byTime.get(key) ?? []), slot.weekday])
  }
  return [...byTime.entries()].map(([time, days]) => `${days.sort((a, b) => a - b).map(weekdayShort).join(', ')} · ${time}`)
}

export const ATTENDANCE: Record<AttendanceStatus, { label: string }> = {
  present: { get label() { return t('Keldi') } },
  late: { get label() { return t('Kechikdi') } },
  absent: { get label() { return t('Kelmadi') } },
}

/** One line describing where a lesson stands. */
export function lessonState(lesson: CalendarLesson): { text: string; tone: 'neutral' | 'success' | 'danger' | 'warning' } {
  if (lesson.cancelled) return { text: lesson.cancel_reason ? `${t('Bekor qilindi')} · ${tStored(lesson.cancel_reason)}` : t('Bekor qilindi'), tone: 'danger' }
  if (lesson.marked_count > 0) {
    return {
      text: [t('{n} keldi', { n: lesson.present_count }), lesson.absent_count > 0 ? t('{n} kelmadi', { n: lesson.absent_count }) : ''].filter(Boolean).join(' · '),
      tone: lesson.absent_count > 0 ? 'warning' : 'success',
    }
  }
  return { text: t('{n} o‘quvchi', { n: lesson.student_count }), tone: 'neutral' }
}

/** Lessons get a row on first open; returns the id either way. */
export async function lessonId(lesson: CalendarLesson): Promise<string> {
  if (lesson.id) return lesson.id
  const result = await api<{ data: { id: string } }>('POST', '/lessons/open', { schedule_id: lesson.schedule_id, date: lesson.date })
  return result.data.id
}

export function invalidateSchedule(queryClient: QueryClient, coachId: string): void {
  for (const key of ['schedule', 'lesson', 'attendance', 'groups']) void queryClient.invalidateQueries({ queryKey: [key, coachId] })
}

export const MARK_TONE = { present: 'success', late: 'warning', absent: 'danger' } as const
export const rateTone = (rate: number | null) => rate === null ? '' : rate >= 80 ? 'text-accent' : rate >= 50 ? 'text-warning' : 'text-danger'
