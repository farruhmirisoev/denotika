import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import type { Summary } from '@denotika/contracts'
import { api, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Card, Chip, Empty, ErrorState, Loading, Money, Row, Screen, SectionTitle } from '../ui.tsx'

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

  if (summary.isPending) return <Loading />
  if (summary.isError) return <Screen title="Bosh sahifa"><ErrorState message={(summary.error as Error).message} onRetry={() => void summary.refetch()} /></Screen>

  const data = summary.data?.data
  return (
    <Screen title={coach ? coach.full_name : 'Bosh sahifa'} subtitle={coach ? `${coach.sport} · ${coach.city}` : undefined}>
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-hint">Oy bo‘yicha yig‘ildi</p>
          <p className="mt-1.5 text-xl font-bold text-success"><Money value={data?.collected_minor ?? '0'} /></p>
        </Card>
        <Card>
          <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-hint">Kutilmoqda</p>
          <p className="mt-1.5 text-xl font-bold"><Money value={data?.expected_minor ?? '0'} /></p>
        </Card>
        <Card>
          <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-hint">Jami qarzdorlik</p>
          <p className="mt-1.5 text-xl font-bold text-danger"><Money value={data?.total_arrears_minor ?? '0'} /></p>
        </Card>
        <Card>
          <div className="space-y-0.5">
            <Row label="O‘quvchilar" value={data?.student_count ?? 0} />
            <Row label="To‘lagan" value={data?.paid_count ?? 0} tone="success" />
            <Row label="Qarzdor" value={data?.debtor_count ?? 0} tone="danger" />
          </div>
        </Card>
      </div>

      <section>
        <SectionTitle action={data && data.active_collections > 0 ? <Chip tone="warning">{data.active_collections} yig‘im</Chip> : undefined}>Qarzdorlar</SectionTitle>
        {debtors.isPending ? <Loading /> : null}
        {debtors.data?.data.length === 0 ? (
          <Empty title="Qarzdorlar yo‘q" hint="Barcha to‘lovlar o‘z vaqtida qabul qilingan." />
        ) : (
          <div className="space-y-2">
            {debtors.data?.data.map(debtor => (
              <Link key={debtor.id} to={`/app/students/${debtor.id}`}>
                <Card className="flex items-center justify-between gap-3 transition-colors hover:bg-surface">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{debtor.full_name}</p>
                    <p className="text-xs text-hint">Muddat: {debtor.next_due ?? '—'}</p>
                  </div>
                  <Money value={debtor.overdue_minor} className="shrink-0 font-bold text-danger" />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </Screen>
  )
}
