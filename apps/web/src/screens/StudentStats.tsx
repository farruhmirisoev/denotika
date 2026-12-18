import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { Student } from '@denotika/contracts'
import { fetchAll } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Card, Empty, ErrorState, Eyebrow, ListSkeleton, Screen } from '../ui.tsx'
import { useBack } from '../lib/back.ts'
import { todayISO } from '../lib/format.ts'
import { AGE_BUCKETS, formatDuration, SEX_BUCKETS, TENURE_BUCKETS } from '../lib/students.ts'
import { t, tStored } from '../lib/i18n.ts'
import { dateNames } from '../i18n/dates.ts'

/** One tappable row: label, count and a bar scaled to the largest row. */
function BarRow({ label, count, max, to }: { label: string; count: number; max: number; to: string }) {
  return (
    <Link to={to} className="press flex items-center gap-3 py-1.5" aria-label={`${label}: ${count}`}>
      <span className="w-24 shrink-0 truncate text-sm">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${max ? (count / max) * 100 : 0}%` }} />
      </span>
      <span className="num w-8 shrink-0 text-right text-sm">{count}</span>
      <ChevronRight size={14} className="shrink-0 text-hint" aria-hidden="true" />
    </Link>
  )
}

/** Small, tappable roster numbers: status, sex, age, time trained, joins vs
 * stops over 12 months and why students stop. Every row opens the filtered list. */
export function StudentStats() {
  const { coachId } = useAuth()
  useBack('/app/students')
  const list = useQuery({ queryKey: ['students', coachId], queryFn: () => fetchAll<Student>('/students') })

  if (list.isPending) return <Screen title={t('Statistika')}><ListSkeleton rows={5} avatar={false} /></Screen>
  if (list.isError) return <Screen title={t('Statistika')}><ErrorState error={list.error} onRetry={() => void list.refetch()} /></Screen>

  const everyone = list.data.data
  const stopped = everyone.filter(s => (s.status ?? (s.archived_at ? 'stopped' : 'active')) === 'stopped')
  const current = everyone.filter(s => !stopped.includes(s))
  const active = current.filter(s => s.status !== 'paused')
  const paused = current.filter(s => s.status === 'paused')
  const year = todayISO().slice(0, 4)
  const stoppedThisYear = stopped.filter(s => s.stopped_on?.startsWith(year))

  // Last 12 months, oldest first.
  const now = new Date()
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    return { key, label: dateNames().long[d.getMonth()][0], joined: everyone.filter(s => s.joined_on?.startsWith(key)).length, left: stopped.filter(s => s.stopped_on?.startsWith(key)).length }
  })
  const monthMax = Math.max(1, ...months.map(m => Math.max(m.joined, m.left)))
  const joined12 = months.reduce((n, m) => n + m.joined, 0)
  const left12 = months.reduce((n, m) => n + m.left, 0)

  const reasons = Object.entries(stopped.reduce<Record<string, number>>((acc, s) => {
    const key = s.stopped_reason ? tStored(s.stopped_reason) : t('Ko‘rsatilmagan')
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {})).sort((a, b) => b[1] - a[1])

  const avgDays = current.length ? Math.round(current.reduce((n, s) => n + (s.active_days ?? 0), 0) / current.length) : 0
  const section = (title: string, buckets: typeof SEX_BUCKETS, param: string, hint?: string) => {
    const counts = buckets.map(b => ({ b, n: current.filter(b.test).length })).filter(({ b, n }) => n > 0 || b.id !== 'none')
    const max = Math.max(...counts.map(c => c.n), 1)
    return (
      <Card className="space-y-1">
        <div className="flex items-baseline justify-between gap-2"><Eyebrow>{title}</Eyebrow>{hint && <span className="text-xs text-hint">{hint}</span>}</div>
        {counts.map(({ b, n }) => <BarRow key={b.id} label={b.label} count={n} max={max} to={`/app/students?${param}=${b.id}`} />)}
      </Card>
    )
  }

  return (
    <Screen title={t('Statistika')} subtitle={t('{n} ta o‘quvchi', { n: current.length })}>
      {everyone.length === 0 ? <Empty title={t('O‘quvchilar yo‘q')} hint={t('O‘quvchi qo‘shilgach, statistika shu yerda paydo bo‘ladi.')} /> : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {([[t('Faol|many'), active.length, '/app/students', 'text-accent'], [t('Pauzada'), paused.length, '/app/students?filter=paused', 'text-warning'], [t('Bu yil to‘xtatgan'), stoppedThisYear.length, '/app/students?filter=stopped', 'text-danger']] as const).map(([label, n, to, tone]) => (
              <Link key={label} to={to} className="press block">
                <Card className="h-full space-y-1 p-3 text-center">
                  <p className={`num text-xl leading-none ${tone}`}>{n}</p>
                  <p className="text-[0.7rem] leading-tight text-hint">{label}</p>
                </Card>
              </Link>
            ))}
          </div>

          {section(t('Jinsi'), SEX_BUCKETS, 'jins')}
          {section(t('Yosh'), AGE_BUCKETS, 'yosh')}
          {section(t('Qatnagan'), TENURE_BUCKETS, 'staj', t('o‘rtacha {time}', { time: formatDuration(avgDays) }))}

          <Card className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <Eyebrow>{t('12 oy')}</Eyebrow>
              <span className="flex items-center gap-3 text-xs text-hint">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-accent" aria-hidden="true" />{t('Kelgan {count}', { count: joined12 })}</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-flare" aria-hidden="true" />{t('To‘xtatgan {count}', { count: left12 })}</span>
              </span>
            </div>
            <div className="flex h-24 items-end gap-1" role="img" aria-label={t('Oxirgi 12 oyda {joined} kelgan, {left} to‘xtatgan', { joined: joined12, left: left12 })}>
              {months.map(m => (
                <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <div className="flex h-full w-full items-end justify-center gap-[2px]">
                    <span className="w-1/2 max-w-2 rounded-t-sm bg-accent" style={{ height: `${(m.joined / monthMax) * 100}%` }} />
                    <span className="w-1/2 max-w-2 rounded-t-sm bg-flare" style={{ height: `${(m.left / monthMax) * 100}%` }} />
                  </div>
                  <span className="text-[0.62rem] text-hint">{m.label}</span>
                </div>
              ))}
            </div>
          </Card>

          {reasons.length > 0 && (
            <Card className="space-y-1">
              <Eyebrow>{t('To‘xtatish sabablari')}</Eyebrow>
              {reasons.map(([reason, n]) => <BarRow key={reason} label={reason} count={n} max={reasons[0][1]} to="/app/students?filter=stopped" />)}
            </Card>
          )}
        </>
      )}
    </Screen>
  )
}
