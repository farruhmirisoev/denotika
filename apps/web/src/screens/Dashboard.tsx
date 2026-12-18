import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Bell, ChevronRight, Users } from 'lucide-react'
import type { Group, Summary } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, fetchAll, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Card, Chip, DashboardSkeleton, Empty, ErrorState, Eyebrow, HeroAmount, ListSkeleton, LogoTile, Progress, Screen, SectionTitle } from '../ui.tsx'
import { formatSomCompact } from '../lib/money.ts'
import { coachDetails, formatDateDisplay } from '../lib/format.ts'
import { TodayCard } from '../features/TodayCard.tsx'
import { FirstSteps } from '../features/FirstSteps.tsx'
import { t, tx } from '../lib/i18n.ts'
import { dateNames } from '../i18n/dates.ts'

type Debtor = { id: string; full_name: string; overdue_minor: string; next_due: string | null }

export function Dashboard() {
  const { coachId, coaches } = useAuth()
  const coach = coaches.find(item => item.id === coachId)

  const summary = useQuery({
    queryKey: ['dashboard', coachId],
    queryFn: () => api<{ data: Summary }>('GET', '/dashboard'),
  })
  const debtors = useQuery({
    queryKey: ['debtors', coachId],
    queryFn: () => api<Page<Debtor>>('GET', '/dashboard/debtors'),
  })

  // Shared cache with the Guruhlar screen; only groups with a place limit and room left.
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const open = (groups.data?.data ?? []).filter(g => g.capacity && (g.student_count ?? 0) < g.capacity)

  if (summary.isPending) return <DashboardSkeleton />
  if (summary.isError) return <Screen title={t('Bosh sahifa')}><ErrorState error={summary.error} onRetry={() => void summary.refetch()} /></Screen>

  const data = summary.data?.data
  const students = data?.student_count ?? 0
  // Students with a monthly fee due this month (older servers: all students).
  const billed = data?.billed_count ?? students
  const paid = data?.paid_count ?? 0
  const debtorsCount = data?.debtor_count ?? 0
  const month = dateNames().long[new Date().getMonth()]

  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5 pb-32">
        <header className="pop-in flex items-center gap-3">
          <LogoTile size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold">{coach?.full_name ?? t('Bosh sahifa')}</p>
            {coach && coachDetails(coach) && <p className="truncate text-xs text-hint">{coachDetails(coach)}</p>}
          </div>
          <Link
            to="/app/reminders?tab=history"
            aria-label={t('Eslatmalar tarixi')}
            className="press relative inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-border-strong bg-card"
          >
            <Bell size={20} aria-hidden="true" />
            {debtorsCount > 0 && <span className="absolute top-2.5 right-2.5 h-2 w-2 rounded-full bg-flare" style={{ animation: 'pulse-dot 2s ease infinite' }} />}
          </Link>
        </header>

        <div className="stagger space-y-4">
          <Card className="relative overflow-hidden p-5">
            <svg viewBox="0 0 64 64" className="pointer-events-none absolute -top-10 -right-12 h-48 w-48" aria-hidden="true">
              <g transform="translate(7 0) skewX(-9)" fill="none" stroke="#1a1e23" strokeWidth="2"><path d="M24 12H32A20 20 0 0 1 32 52H14V22" /></g>
            </svg>
            <div className="relative space-y-3">
              <Eyebrow>{month} · {t('yig‘ildi')}</Eyebrow>
              <HeroAmount minor={data?.collected_minor ?? '0'} tone="accent" />
              <Progress value={billed ? paid / billed : 0} />
              <div className="flex justify-between gap-2 text-xs text-hint">
                <span>{tx('{paid} / {all} to‘lagan', { paid: <b className="text-text">{paid}</b>, all: billed })}</span>
                <span>{tx('Bu oy qoldi: {amount} so‘m', { amount: <b className="text-text">{formatSomCompact((BigInt(data?.expected_minor ?? '0') + BigInt(data?.debt_minor ?? '0')).toString())}</b> })}</span>
              </div>
            </div>
          </Card>

          <FirstSteps studentCount={students} />

          <TodayCard />

          <div className="grid grid-cols-2 gap-3">
            <Card className="@container min-w-0 space-y-2 p-3.5">
              <Eyebrow>{t('Qarzdorlik')}</Eyebrow>
              {/* Font follows the tile width so "999 999" or "12,5 mln" never clips at 320 px. */}
              <p className="flex flex-wrap items-baseline gap-x-1 leading-none">
                <span className="num whitespace-nowrap text-[min(1.3rem,15cqi)] text-danger">{formatSomCompact(data?.total_arrears_minor ?? '0')}</span>
                <span className="text-xs font-semibold text-hint">{t('so‘m')}</span>
              </p>
              <p className="text-xs text-hint">{t('{n} o‘quvchi', { n: debtorsCount })}</p>
            </Card>
            <Link to="/app/students" className="press block">
              <Card className="h-full min-w-0 space-y-2 p-3.5">
                <Eyebrow>{t('O‘quvchilar')}</Eyebrow>
                <p className="num text-[1.3rem] leading-none">{students}</p>
                <div className="flex h-1.5 gap-[3px]" aria-hidden="true">
                  {students === 0
                    ? <div className="flex-1 rounded-full bg-surface" />
                    : <>
                        <div className="rounded-full bg-accent" style={{ flex: Math.max(students - debtorsCount, 0) }} />
                        <div className="rounded-full bg-flare" style={{ flex: debtorsCount }} />
                      </>}
                </div>
              </Card>
            </Link>
          </div>

          {open.length > 0 && (
            <Link to="/app/groups" className="press block" aria-label={t('Bo‘sh o‘rinlar')}>
              <Card className="flex items-center gap-3 px-3.5 py-3">
                <Users size={18} className="shrink-0 text-accent" aria-hidden="true" />
                <p className="min-w-0 flex-1 truncate text-sm">
                  <span className="text-hint">{t('Bo‘sh o‘rinlar')}: </span>
                  {open.map(g => `${g.name} · ${g.capacity! - (g.student_count ?? 0)}`).join(', ')}
                </p>
                <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
              </Card>
            </Link>
          )}

          {students > 0 && <section>
            <SectionTitle action={data && data.active_collections > 0
              ? <Link to="/app/collections"><Chip tone="warning">{t('{n} faol yig‘im', { n: data.active_collections })}</Chip></Link>
              : undefined}
            >{t('Qarzdorlar')}</SectionTitle>
            {debtors.isPending ? <ListSkeleton rows={3} /> : null}
            {debtors.isError ? <ErrorState error={debtors.error} onRetry={() => void debtors.refetch()} /> : null}
            {debtors.data?.data.length === 0 ? (
              <Empty title={t('Qarzdorlar yo‘q')} hint={t('Barcha to‘lovlar o‘z vaqtida qabul qilingan.')} />
            ) : (
              <div className="space-y-2">
                {debtors.data?.data.map(debtor => (
                  <Link key={debtor.id} to={`/app/students/${debtor.id}`} className="press block">
                    <Card className="flex items-center gap-3 px-3 py-2.5">
                      <Avatar name={debtor.full_name} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{debtor.full_name}</p>
                        <p className="text-xs text-hint">{t('Muddat')}: {debtor.next_due ? formatDateDisplay(debtor.next_due) : '—'}</p>
                      </div>
                      <span className="num shrink-0 text-[0.95rem] text-danger">{formatSom(debtor.overdue_minor)}</span>
                      <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
                    </Card>
                  </Link>
                ))}
              </div>
            )}
          </section>}
        </div>
      </div>
    </div>
  )
}
