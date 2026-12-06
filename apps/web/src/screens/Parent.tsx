import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Charge, Payment, Student } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useRealtimeSync } from '../lib/realtime.ts'
import { Card, Chip, Empty, ErrorState, Loading, Money, Row, Screen } from '../ui.tsx'

// Read-only view for a linked parent or student. RLS scopes every query to the
// caller's verified child relationships, so no coach context is sent.
export function ParentView() {
  useRealtimeSync(true)
  const children = useQuery({ queryKey: ['parent-children'], queryFn: () => api<{ data: Student[] }>('GET', '/parent/me') })
  const [selected, setSelected] = useState<string>('')
  const active = selected || (children.data?.data[0]?.id ?? '')

  const charges = useQuery({
    queryKey: ['parent-charges', active],
    enabled: !!active,
    queryFn: () => api<{ data: Charge[] }>('GET', `/me/students/${active}/charges`),
  })
  const payments = useQuery({
    queryKey: ['parent-payments', active],
    enabled: !!active,
    queryFn: () => api<{ data: Payment[] }>('GET', `/me/students/${active}/payments`),
  })

  if (children.isPending) return <Loading />
  if (children.isError) return <Screen title="Xatolik"><ErrorState message={(children.error as Error).message} onRetry={() => void children.refetch()} /></Screen>
  const kids = children.data?.data ?? []
  if (kids.length === 0) return <Screen title="Farzandim"><Empty title="Bog‘langan o‘quvchi yo‘q" hint="Murabbiy taklifini kuting yoki qabul qiling." /></Screen>

  const child = kids.find(k => k.id === active) ?? kids[0]
  const openCharges = (charges.data?.data ?? []).filter(c => BigInt(c.balance_minor) > 0n)

  return (
    <Screen title="Farzandim" subtitle="Faqat ko‘rish rejimi">
      {kids.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {kids.map(kid => (
            <button key={kid.id} onClick={() => setSelected(kid.id)} className={`chip shrink-0 ${kid.id === child.id ? 'bg-accent text-accent-text' : 'bg-surface text-hint'}`}>
              {kid.full_name}
            </button>
          ))}
        </div>
      )}

      <Card>
        <p className="font-semibold">{child.full_name}</p>
        <Row label="Jami qarz" value={<Money value={child.balance_minor} />} tone={BigInt(child.balance_minor) > 0n ? 'danger' : 'success'} />
        <Row label="Muddati o‘tgan" value={<Money value={child.overdue_minor} />} tone="danger" />
        <Row label="Keyingi to‘lov" value={child.next_due ?? '—'} />
      </Card>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-hint">To‘lanmagan hisoblar</h2>
        {charges.isPending ? <Loading /> : null}
        {openCharges.length === 0 ? <Empty title="Qarz yo‘q" hint="Barcha to‘lovlar amalga oshirilgan." /> : (
          <div className="space-y-2">
            {openCharges.map(charge => (
              <Card key={charge.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{charge.title}</p>
                  <p className="text-xs text-hint">Muddat: {charge.due_date}</p>
                </div>
                <Money value={charge.balance_minor} className="shrink-0 font-bold text-danger" />
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-hint">To‘lov tarixi</h2>
        {payments.isPending ? <Loading /> : null}
        {(payments.data?.data ?? []).length === 0 ? <Empty title="To‘lovlar yo‘q" /> : (
          <div className="space-y-2">
            {payments.data?.data.map(payment => (
              <Card key={payment.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Money value={payment.amount_minor} className="font-semibold" />
                  <p className="text-xs text-hint">{new Date(payment.received_at).toLocaleDateString('uz')}</p>
                </div>
                {payment.reversed_at ? <Chip tone="danger">Bekor</Chip> : <Chip tone="success">Qabul</Chip>}
              </Card>
            ))}
          </div>
        )}
      </section>
    </Screen>
  )
}
