import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { AttendanceSummary } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { currentMonth, monthRange, shiftMonth } from '../lib/format.ts'
import { ATTENDANCE, longDay, MARK_TONE, rateTone } from '../lib/schedule.ts'
import { Card, Chip, Empty, ErrorState, ListSkeleton, SectionTitle } from '../ui.tsx'
import { t } from '../lib/i18n.ts'

const PREVIEW = 5

// Read-only attendance for a linked parent or student. The endpoint sends no
// coach context; RLS limits rows to the caller's own children.
export function ParentAttendance({ studentId }: { studentId: string }) {
  const [month, setMonth] = useState(currentMonth)
  const [expanded, setExpanded] = useState(false)
  const query = useQuery({
    queryKey: ['parent-attendance', studentId, month],
    queryFn: () => api<{ data: AttendanceSummary }>('GET', `/me/students/${studentId}/attendance?month=${month}`),
  })
  const step = (delta: number) => { setExpanded(false); setMonth(prev => shiftMonth(prev, delta)) }
  const summary = query.data?.data
  const items = summary ? (expanded ? summary.items : summary.items.slice(0, PREVIEW)) : []

  return (
    <section aria-label={t('Davomat')}>
      <SectionTitle>{t('Davomat')}</SectionTitle>
      <Card className="space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label={t('Oldingi oy')} className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong" onClick={() => step(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
          <p className="text-sm font-semibold">{monthRange(month).label}</p>
          <button type="button" aria-label={t('Keyingi oy')} disabled={month >= currentMonth()} className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong disabled:opacity-40" onClick={() => step(1)}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
        {query.isPending ? <ListSkeleton rows={2} avatar={false} /> : query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : !summary || summary.marked === 0 ? (
          <Empty title={t('Davomat hali yo‘q')} hint={t('Murabbiy darsda davomatni belgilagach, shu yerda ko‘rinadi.')} />
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <p className={`num text-[2rem] leading-none ${rateTone(summary.rate)}`}>{summary.rate}%</p>
              <p className="text-right text-xs text-hint">{t('{came} / {all} darsga keldi', { came: summary.present + summary.late, all: summary.marked })}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {([[t('Keldi'), summary.present, ''], [t('Kechikdi'), summary.late, 'text-warning'], [t('Kelmadi'), summary.absent, 'text-danger']] as const).map(([label, value, tone]) => (
                <div key={label} className="rounded-xl bg-surface px-1 py-2">
                  <p className={`num text-base leading-none ${value === 0 ? '' : tone}`}>{value}</p>
                  <p className="mt-1 text-[0.7rem] text-hint">{label}</p>
                </div>
              ))}
            </div>
            <ul className="divide-y divide-border">
              {items.map(item => (
                <li key={item.lesson_id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{longDay(item.lesson_date)}</p>
                    <p className="truncate text-xs text-hint">{item.group_name} · {item.starts_at}</p>
                  </div>
                  <Chip tone={MARK_TONE[item.status]}>{ATTENDANCE[item.status].label}</Chip>
                </li>
              ))}
            </ul>
            {summary.items.length > PREVIEW && (
              <button type="button" className="press min-h-10 w-full rounded-xl text-sm font-semibold text-accent" onClick={() => setExpanded(value => !value)}>
                {expanded ? t('Kamroq ko‘rsatish') : t('Hammasini ko‘rish ({count})', { count: summary.items.length })}
              </button>
            )}
          </>
        )}
      </Card>
    </section>
  )
}
