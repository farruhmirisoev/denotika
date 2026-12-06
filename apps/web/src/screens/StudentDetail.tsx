import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import type { Charge, Payment, Student } from '@denotika/contracts'
import { parseSom, formatSom, reversalInput, validateAllocations } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, Empty, ErrorState, Field, Input, Loading, Money, Row, Screen, Select } from '../ui.tsx'
import { haptic, useBackButton } from '../lib/telegram.ts'

// Quick-pay allocates a som amount to one or more open charges. Allocation is
// validated client-side (no overpayment) then re-validated authoritatively by
// the server, which returns the new balances.
export function StudentDetail() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useBackButton(() => navigate('/app/students'))

  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [method, setMethod] = useState<'cash' | 'card_transfer'>('cash')
  const [error, setError] = useState('')

  const student = useQuery({ queryKey: ['student', coachId, id], queryFn: () => api<{ data: Student }>('GET', `/students/${id}`) })
  const charges = useQuery({ queryKey: ['charges', coachId, id], queryFn: () => api<Page<Charge>>('GET', `/charges?student_id=${id}`) })
  const payments = useQuery({ queryKey: ['payments', coachId], queryFn: () => api<Page<Payment>>('GET', '/payments') })

  const openCharges = useMemo(() => (charges.data?.data ?? []).filter(c => BigInt(c.balance_minor) > 0n), [charges.data])
  const balances = useMemo(() => Object.fromEntries(openCharges.map(c => [c.id, c.balance_minor])), [openCharges])
  const studentPayments = useMemo(() => (payments.data?.data ?? []).filter(p => p.student_id === id).slice(0, 10), [payments.data, id])

  const pay = useMutation({
    mutationFn: () => {
      const allocations = openCharges
        .filter(c => (amounts[c.id] ?? '').trim() !== '')
        .map(c => ({ chargeId: c.id, amount_minor: parseSom(amounts[c.id].trim()) }))
      validateAllocations(allocations.map(a => ({ chargeId: a.chargeId, amount: a.amount_minor })), balances)
      return api('POST', '/payments', { method, allocations: allocations.map(a => ({ charge_id: a.chargeId, amount_minor: a.amount_minor })) }, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setAmounts({}); setError('')
      void queryClient.invalidateQueries({ queryKey: ['charges', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['student', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['payments', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
    },
    onError: e => { setError(message(e)); haptic('error') },
  })

  const reverse = useMutation({
    mutationFn: (paymentId: string) => {
      const parsed = reversalInput.safeParse({ reason: 'Murabbiy tomonidan bekor qilindi' })
      if (!parsed.success) throw new Error('Bekor qilish sababi yaroqsiz')
      return api('POST', `/payments/${paymentId}/reversal`, parsed.data, idemKey())
    },
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['charges', coachId, id] }); void queryClient.invalidateQueries({ queryKey: ['payments', coachId] }) },
    onError: e => { setError(message(e)); haptic('error') },
  })

  if (student.isPending || charges.isPending) return <Loading />
  if (student.isError) return <Screen title="Xatolik"><ErrorState message={(student.error as Error).message} /></Screen>
  const data = student.data?.data

  return (
    <Screen title={data?.full_name ?? 'O‘quvchi'} subtitle={data?.plan_name ?? undefined}>
      <Card>
        <Row label="Jami qarz" value={<Money value={data?.balance_minor ?? '0'} />} tone={BigInt(data?.balance_minor ?? '0') > 0n ? 'danger' : 'success'} />
        <Row label="Muddati o‘tgan" value={<Money value={data?.overdue_minor ?? '0'} />} tone="danger" />
        <Row label="Keyingi to‘lov" value={data?.next_due ?? '—'} />
        <p className="mt-1 text-xs text-hint">Ota-ona: {data?.parent_name || '—'} · {data?.parent_phone}</p>
      </Card>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-hint">To‘lov qabul qilish</h2>
        {openCharges.length === 0 ? (
          <Empty title="Ochiq qarzdorlik yo‘q" hint="Barcha hisoblar to‘liq yopilgan." />
        ) : (
          <Card>
            <div className="space-y-3">
              {openCharges.map(charge => (
                <Field key={charge.id} label={`${charge.title} · ${charge.due_date}`} hint={`Qoldiq: ${formatSom(charge.balance_minor)} so‘m`}>
                  <Input
                    inputMode="decimal"
                    placeholder="0"
                    value={amounts[charge.id] ?? ''}
                    onChange={e => setAmounts(prev => ({ ...prev, [charge.id]: e.target.value }))}
                  />
                </Field>
              ))}
              <Field label="Usul">
                <Select value={method} onChange={e => setMethod(e.target.value as typeof method)}>
                  <option value="cash">Naqd</option>
                  <option value="card_transfer">Karta o‘tkazmasi</option>
                </Select>
              </Field>
              {error && <ErrorState message={error} />}
              <Button full loading={pay.isPending} onClick={() => pay.mutate()}>To‘lovni qabul qilish</Button>
            </div>
          </Card>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-hint">So‘nggi to‘lovlar</h2>
        {studentPayments.length === 0 ? <Empty title="To‘lovlar yo‘q" /> : (
          <div className="space-y-2">
            {studentPayments.map(payment => (
              <Card key={payment.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Money value={payment.amount_minor} className="font-semibold" />
                  <p className="text-xs text-hint">{payment.method === 'cash' ? 'Naqd' : 'Karta'} · {new Date(payment.received_at).toLocaleDateString('uz')}</p>
                </div>
                {payment.reversed_at ? <Chip tone="danger">Bekor</Chip>
                  : <Button variant="ghost" onClick={() => reverse.mutate(payment.id)} disabled={reverse.isPending}>Bekor</Button>}
              </Card>
            ))}
          </div>
        )}
      </section>
    </Screen>
  )
}

function message(error: unknown): string {
  const map: Record<string, string> = {
    OVERPAYMENT: 'Summa qarzdorlikdan oshib ketdi',
    INVALID_AMOUNT: 'Noto‘g‘ri summa',
    EMPTY_ALLOCATIONS: 'Kamida bitta hisobga summa kiriting',
    IDEMPOTENCY_CONFLICT: 'Bu amal allaqachon bajarilgan',
  }
  const code = (error as { code?: string }).code ?? ''
  return map[code] ?? (error as Error).message
}
