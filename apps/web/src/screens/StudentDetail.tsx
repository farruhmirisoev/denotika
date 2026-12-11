import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import type { Charge, Payment, Student } from '@denotika/contracts'
import { parseSom, formatSom, reversalInput, validateAllocations } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Check, Link2, Wallet } from 'lucide-react'
import { Avatar, Button, Card, Chip, Empty, ErrorState, Eyebrow, Field, Input, Loading, Screen, Segmented, SectionTitle, Sheet } from '../ui.tsx'
import { formatDateDisplay, somInputValue } from '../lib/format.ts'
import { haptic, openTelegramLink, useBackButton } from '../lib/telegram.ts'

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
  const [inviteLink, setInviteLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [receipt, setReceipt] = useState<{ amount: string; method: 'cash' | 'card_transfer' } | null>(null)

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
      const total = allocations.reduce((sum, a) => sum + BigInt(a.amount_minor), 0n).toString()
      return api('POST', '/payments', { method, allocations: allocations.map(a => ({ charge_id: a.chargeId, amount_minor: a.amount_minor })) }, idemKey())
        .then(() => total)
    },
    onSuccess: total => {
      haptic('success'); setAmounts({}); setError('')
      setReceipt({ amount: total, method })
      void queryClient.invalidateQueries({ queryKey: ['charges', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['student', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['payments', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['debtors', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
    },
    onError: e => { setError(message(e)); haptic('error') },
  })

  const reverse = useMutation({
    mutationFn: (paymentId: string) => {
      const parsed = reversalInput.safeParse({ reason: 'Murabbiy tomonidan bekor qilindi' })
      if (!parsed.success) throw new Error('Bekor qilish sababi yaroqsiz')
      return api('POST', `/payments/${paymentId}/reversal`, parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success')
      // A reversal reopens debt: refresh the balance card and dashboard too.
      for (const queryKey of [['charges', coachId, id], ['student', coachId, id], ['payments', coachId], ['dashboard', coachId], ['debtors', coachId], ['students', coachId]]) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
    onError: e => { setError(message(e)); haptic('error') },
  })

  const invite = useMutation({
    mutationFn: () => api<{ link: string }>('POST', '/invites', {
      student_id: id, role: 'parent', expected_phone: student.data?.data?.parent_phone,
    }, idemKey()),
    onSuccess: result => { haptic('success'); setCopied(false); setInviteLink(result.link) },
    onError: e => { setError(message(e)); haptic('error') },
  })

  const copyLink = () => {
    void navigator.clipboard.writeText(inviteLink)
      .then(() => { setCopied(true); haptic('success') })
      .catch(() => haptic('error'))
  }

  if (student.isPending || charges.isPending) return <Loading />
  if (student.isError) return <Screen title="Xatolik"><ErrorState message={(student.error as Error).message} /></Screen>
  const data = student.data?.data

  const balance = BigInt(data?.balance_minor ?? '0')
  const overdue = BigInt(data?.overdue_minor ?? '0')
  const closePay = () => { setPayOpen(false); setReceipt(null); setError('') }

  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5 pb-32">
        <header className="pop-in flex items-center gap-3.5">
          <Avatar name={data?.full_name ?? '?'} size={60} />
          <div className="min-w-0">
            <h1 className="display truncate text-[1.6rem] leading-[1.05]">{data?.full_name ?? 'O‘quvchi'}</h1>
            <p className="mt-1 truncate text-sm text-hint">{[data?.group_name, data?.plan_name].filter(Boolean).join(' · ') || 'Rejasiz'}</p>
          </div>
        </header>

        <div className="stagger space-y-4">
          <Card className="space-y-3.5 p-5">
            <div className="flex items-center justify-between gap-2">
              <Eyebrow>Joriy qarz</Eyebrow>
              {balance <= 0n ? <Chip tone="success">Yopilgan</Chip> : overdue > 0n ? <Chip tone="danger">Muddati o‘tgan</Chip> : <Chip>Kutilmoqda</Chip>}
            </div>
            <p className="flex items-baseline gap-2">
              <span className={`num text-[2.6rem] leading-none ${balance > 0n ? 'text-danger' : 'text-accent'}`}>{formatSom(data?.balance_minor ?? '0')}</span>
              <span className="text-sm font-semibold text-hint">so‘m</span>
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
              <div className="rounded-xl bg-surface px-3 py-2.5">Muddati o‘tgan<p className="mt-0.5 text-sm font-semibold text-text">{formatSom(data?.overdue_minor ?? '0')}</p></div>
              <div className="rounded-xl bg-surface px-3 py-2.5">Keyingi to‘lov<p className="mt-0.5 text-sm font-semibold text-text">{data?.next_due ? formatDateDisplay(data.next_due) : '—'}</p></div>
            </div>
            <p className="truncate text-xs text-hint">Ota-ona: {data?.parent_name || '—'} · {data?.parent_phone}</p>
          </Card>

          <div className="grid grid-cols-[1.45fr_1fr] gap-2.5">
            <Button full disabled={openCharges.length === 0} onClick={() => { setReceipt(null); setError(''); setPayOpen(true) }}>
              <Wallet size={18} aria-hidden="true" />To‘lov olish
            </Button>
            {data?.connection_status === 'linked'
              ? <div className="flex min-h-12 items-center justify-center gap-2 rounded-[14px] border border-border-strong bg-card text-sm font-semibold text-accent"><Check size={18} aria-hidden="true" />Ulangan</div>
              : <Button full variant="ghost" loading={invite.isPending} onClick={() => invite.mutate()}><Link2 size={18} aria-hidden="true" />Ulash</Button>}
          </div>
          {data?.connection_status !== 'linked' && (
            <p className="-mt-1 px-1 text-xs text-hint">Ota-ona hali ulanmagan — eslatmalar bormaydi.</p>
          )}
          {error && !payOpen && <ErrorState message={error} />}

          <section>
            <SectionTitle>To‘lovlar tarixi</SectionTitle>
            {studentPayments.length === 0 ? <Empty title="To‘lovlar yo‘q" /> : (
              <div className="space-y-2">
                {studentPayments.map(payment => (
                  <Card key={payment.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <span className={`num text-[0.95rem] ${payment.reversed_at ? 'text-hint line-through' : 'text-accent'}`}>+{formatSom(payment.amount_minor)}</span>
                      <p className="text-xs text-hint">{payment.method === 'cash' ? 'Naqd' : 'Karta'} · {new Date(payment.received_at).toLocaleDateString('uz')}</p>
                    </div>
                    {payment.reversed_at ? <Chip tone="danger">Bekor qilingan</Chip>
                      : <Button variant="ghost" onClick={() => reverse.mutate(payment.id)} disabled={reverse.isPending}>Bekor</Button>}
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <Sheet open={payOpen} onClose={closePay} title={receipt ? 'Qabul qilindi' : 'To‘lov qabul qilish'}>
        {receipt ? (
          <div className="flex flex-col items-center gap-3 pt-2 pb-1 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-accent" style={{ animation: 'pop-scale 0.5s var(--ease-smooth) both' }}>
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="var(--color-bg)" strokeWidth="3" strokeLinecap="square" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="30" style={{ animation: 'tick-draw 0.4s 0.25s ease both' }} />
              </svg>
            </span>
            <p className="num text-3xl">{formatSom(receipt.amount)} <span className="text-base text-hint">so‘m</span></p>
            <p className="text-sm text-hint">{receipt.method === 'cash' ? 'Naqd' : 'Karta o‘tkazmasi'} · {data?.full_name}</p>
            <Button full variant="ghost" onClick={closePay}>Yopish</Button>
          </div>
        ) : (
          <div className="space-y-4">
            {openCharges.map(charge => (
              <Field key={charge.id} label={`${charge.title} · ${formatDateDisplay(charge.due_date)}`} hint={`Qoldiq: ${formatSom(charge.balance_minor)} so‘m`}>
                <div className="flex gap-2">
                  <Input
                    inputMode="decimal"
                    placeholder="0"
                    value={amounts[charge.id] ?? ''}
                    onChange={e => setAmounts(prev => ({ ...prev, [charge.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    onClick={() => { haptic('selection'); setAmounts(prev => ({ ...prev, [charge.id]: somInputValue(charge.balance_minor) })) }}
                    className="press min-h-[50px] shrink-0 rounded-[14px] border border-border-strong bg-surface px-3.5 text-sm font-semibold"
                  >
                    To‘liq
                  </button>
                </div>
              </Field>
            ))}
            <Segmented
              label="To‘lov usuli"
              value={method}
              onChange={setMethod}
              options={[{ value: 'cash', label: 'Naqd' }, { value: 'card_transfer', label: 'Karta o‘tkazmasi' }]}
            />
            {error && <ErrorState message={error} />}
            <Button full loading={pay.isPending} onClick={() => pay.mutate()}>Tasdiqlash</Button>
          </div>
        )}
      </Sheet>

      <Sheet open={!!inviteLink} onClose={() => setInviteLink('')} title="Ulash havolasi">
        <p className="text-sm text-hint">Havolani ota-onaga yuboring. Botda o‘z raqamini tasdiqlagach, farzand hisobini ko‘radi va eslatmalar oladi.</p>
        <Card className="mt-3 break-all bg-bg p-3 text-xs text-hint">{inviteLink}</Card>
        <div className="mt-3 flex gap-2">
          <Button full variant="ghost" onClick={copyLink}>{copied ? 'Nusxalandi' : 'Nusxalash'}</Button>
          <Button full onClick={() => openTelegramLink(inviteLink)}>Ochish</Button>
        </div>
      </Sheet>
    </div>
  )
}

function message(error: unknown): string {
  const map: Record<string, string> = {
    OVERPAYMENT: 'Summa qarzdorlikdan oshib ketdi',
    INVALID_AMOUNT: 'Noto‘g‘ri summa',
    EMPTY_ALLOCATIONS: 'Kamida bitta hisobga summa kiriting',
    IDEMPOTENCY_CONFLICT: 'Bu amal allaqachon bajarilgan',
    INVALID_ALLOCATION: 'Summani to‘g‘ri kiriting (masalan 450000)',
  }
  // Server errors carry .code; client-side validateAllocations throws Error(code).
  const code = (error as { code?: string }).code ?? (error as Error).message
  return map[code] ?? (error as Error).message
}
