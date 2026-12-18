import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CalendarCheck, ChevronRight } from 'lucide-react'
import type { CalendarLesson } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ErrorState, Eyebrow } from '../ui.tsx'
import { todayISO } from '../lib/format.ts'
import { useOpenLesson } from '../lib/useOpenLesson.ts'
import { t } from '../lib/i18n.ts'

/** Bosh: today's next lesson with a one-tap way into its attendance. Hidden on days without lessons. */
export function TodayCard() {
  const { coachId } = useAuth()
  const today = todayISO()
  const { open, busy, error } = useOpenLesson()
  const day = useQuery({ queryKey: ['schedule', coachId, 'day', today], queryFn: () => api<{ data: CalendarLesson[] }>('GET', `/schedule?from=${today}&to=${today}`) })

  const lessons = (day.data?.data ?? []).filter(lesson => !lesson.cancelled)
  if (day.isPending || day.isError || lessons.length === 0) return null
  const next = lessons.find(lesson => lesson.marked_count === 0)
  const more = lessons.length - 1

  if (!next) {
    return (
      <Link to="/app/schedule" className="press block">
        <Card className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-text"><CalendarCheck size={18} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t('Bugungi davomat belgilandi')}</p>
            <p className="text-xs text-hint">{t('{n} ta dars · jadvalni ochish', { n: lessons.length })}</p>
          </div>
          <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
        </Card>
      </Link>
    )
  }
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{t('Bugun · keyingi dars')}</Eyebrow>
        {more > 0 && <Link to="/app/schedule" className="text-xs font-semibold text-accent">{t('yana {n} ta dars', { n: more })}</Link>}
      </div>
      <div className="flex items-baseline gap-3">
        <p className="num text-[1.6rem] leading-none">{next.starts_at}</p>
        <div className="min-w-0">
          <p className="truncate font-semibold">{next.group_name}</p>
          <p className="text-xs text-hint">{next.starts_at}–{next.ends_at} · {t('{n} o‘quvchi', { n: next.student_count })}</p>
        </div>
      </div>
      {error ? <ErrorState error={error} /> : null}
      <Button full loading={busy(next)} onClick={() => void open(next)}><CalendarCheck size={18} className="shrink-0" aria-hidden="true" />{t('Davomatni belgilash')}</Button>
    </Card>
  )
}
