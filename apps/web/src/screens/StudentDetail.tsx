import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import type { AttendanceSummary, Charge, Payment, Reminder, Student } from '@denotika/contracts'
import { parseSom, phone as phoneSchema, studentPatchInput, validateAllocations } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { Camera, Check, ChevronLeft, ChevronRight, Link2, MessageCircle, Pencil, Phone, PiggyBank, Send, Undo2, Wallet } from 'lucide-react'
import { api, apiPage, apiUpload, fetchAll, idemKey } from '../lib/api.ts'
import { errorMessage } from '../lib/errors.ts'
import { prepareAvatar } from '../lib/image.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { REASON, STATUS, TONE_CLASS } from '../lib/reminderStatus.ts'
import { useAuth } from '../session.tsx'
import { ReverseSheet } from '../features/ReverseSheet.tsx'
import { BirthDateField } from '../features/BirthDateField.tsx'
import { Avatar, Button, Card, Chip, ConfirmSheet, DetailSkeleton, Empty, ErrorState, Eyebrow, Field, FilterChips, HeroAmount, Input, ListSkeleton, LoadMore, PaymentStatus, Screen, Segmented, Sheet, Textarea } from '../ui.tsx'
import { ageFrom, currentMonth, formatDateDisplay, formatInstant, formatPhone, monthRange, normalizePhone, RELATIONSHIPS, shiftMonth, somInputValue, todayISO } from '../lib/format.ts'
import { ATTENDANCE, longDay, MARK_TONE, rateTone } from '../lib/schedule.ts'
import { haptic, openTelegramLink } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'

type Tab = 'payments' | 'charges' | 'attendance' | 'reminders'

/** Round icon action (call / message) next to a contact row. */
function ContactAction({ label, href, onClick, children }: { label: string; href?: string; onClick?: () => void; children: ReactNode }) {
  const cls = 'press flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-border-strong bg-surface text-accent'
  return href
    ? <a href={href} aria-label={label} className={cls} onClick={() => haptic('light')}>{children}</a>
    : <button type="button" aria-label={label} className={cls} onClick={() => { haptic('light'); onClick?.() }}>{children}</button>
}

function EditStudent({ student, onDone, onArchive }: { student: Student; onDone: () => void; onArchive: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState(student.full_name)
  const [phone, setPhone] = useState(formatPhone(student.phone))
  const [telegram, setTelegram] = useState(student.telegram ? `@${student.telegram}` : '')
  const [parentName, setParentName] = useState(student.parent_name)
  const [parentPhone, setParentPhone] = useState(formatPhone(student.parent_phone))
  const [relationship, setRelationship] = useState(student.relationship as 'mother' | 'father' | 'guardian')
  const [notes, setNotes] = useState(student.notes)
  const [birthDate, setBirthDate] = useState(student.birth_date ?? '')
  const [error, setError] = useState<unknown>(null)

  const studentPhone = normalizePhone(phone)
  const parentPhoneValue = normalizePhone(parentPhone)
  const phoneOk = !studentPhone || phoneSchema.safeParse(studentPhone).success
  const parentOk = phoneSchema.safeParse(parentPhoneValue).success

  const save = useMutation({
    mutationFn: () => {
      const parsed = studentPatchInput.safeParse({
        full_name: fullName.trim(), phone: studentPhone || null, telegram: telegram.trim() || null,
        parent_name: parentName.trim(), parent_phone: parentPhoneValue, relationship, notes, birth_date: birthDate || null,
      })
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? '')
        throw new Error(field === 'telegram' ? 'Telegram foydalanuvchi nomi noto‘g‘ri (masalan, @ali_boxing).' : field === 'full_name' ? 'Ismni kiriting (kamida 2 harf).' : field === 'birth_date' ? 'Tug‘ilgan sana kelajakda bo‘lishi mumkin emas.' : 'Telefon raqamini tekshiring.')
      }
      return api('PATCH', `/students/${student.id}`, parsed.data)
    },
    onSuccess: () => {
      haptic('success')
      void queryClient.invalidateQueries({ queryKey: ['student', coachId, student.id] })
      void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
      onDone()
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); save.mutate() }}>
      <Field label="Ism familiya"><Input value={fullName} onChange={e => setFullName(e.target.value)} /></Field>
      <BirthDateField label="Tug‘ilgan sana" value={birthDate} onChange={setBirthDate} />
      <Eyebrow className="block pt-1">O‘quvchi</Eyebrow>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Telefon"><Input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="90 123 45 67" aria-invalid={!phoneOk} /></Field>
        <Field label="Telegram"><Input value={telegram} onChange={e => setTelegram(e.target.value)} placeholder="@username" autoCapitalize="off" autoCorrect="off" /></Field>
      </div>
      <Eyebrow className="block pt-1">Ota-ona</Eyebrow>
      <Segmented label="Kim" value={relationship} onChange={setRelationship} options={[{ value: 'mother', label: 'Ona' }, { value: 'father', label: 'Ota' }, { value: 'guardian', label: 'Vasiy' }]} />
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Ismi"><Input value={parentName} onChange={e => setParentName(e.target.value)} placeholder="Nodira" /></Field>
        <Field label="Telefon"><Input inputMode="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="90 123 45 67" aria-invalid={!parentOk} /></Field>
      </div>
      {parentPhoneValue !== student.parent_phone && student.connection_status === 'linked' && parentOk && (
        <p className="rounded-xl bg-warning/14 px-3 py-2 text-xs text-warning">Raqam o‘zgarsa, ota-ona botdan uziladi va qayta ulanishi kerak bo‘ladi.</p>
      )}
      <Field label="Izoh" hint={`${notes.length}/1000`}>
        <Textarea rows={3} maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Masalan: chap qo‘li jarohatlangan, seshanba kunlari kechikadi" />
      </Field>
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" full loading={save.isPending} disabled={!parentOk || !phoneOk || fullName.trim().length < 2}>Saqlash</Button>
      {!student.archived_at && (
        <button type="button" onClick={onArchive} className="press w-full py-2 text-center text-sm font-semibold text-danger">O‘quvchini arxivlash</button>
      )}
    </form>
  )
}

// Quick-pay allocates a som amount to one or more open charges. Allocation is
// validated client-side (no overpayment) then re-validated authoritatively by
// the server, which returns the new balances.
export function StudentDetail() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useBack('/app/students')

  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [method, setMethod] = useState<'cash' | 'card_transfer'>('cash')
  const [error, setError] = useState('')
  const [invite, setInvite] = useState<{ link: string; role: 'parent' | 'student' } | null>(null)
  const [copied, setCopied] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('payments')
  const [receipt, setReceipt] = useState<{ amount: string; credit: string; method: 'cash' | 'card_transfer' } | null>(null)
  const [prepay, setPrepay] = useState('')
  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAmount, setRefundAmount] = useState('')
  const [refundMethod, setRefundMethod] = useState<'cash' | 'card_transfer'>('cash')
  const [chargeAction, setChargeAction] = useState<Charge | null>(null)
  const [writeOff, setWriteOff] = useState<Charge | null>(null)
  const [reversing, setReversing] = useState<Payment | null>(null)
  const [month, setMonth] = useState(currentMonth)
  const fileRef = useRef<HTMLInputElement>(null)

  const student = useQuery({ queryKey: ['student', coachId, id], queryFn: () => api<{ data: Student }>('GET', `/students/${id}`) })
  const charges = useQuery({ queryKey: ['charges', coachId, id], queryFn: () => fetchAll<Charge>(`/charges?student_id=${id}`) })
  const payments = useInfiniteQuery({
    queryKey: ['payments', coachId, 'student', id],
    queryFn: ({ pageParam }) => apiPage<Payment>(`/payments?student_id=${id}`, pageParam, 10),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next_cursor ?? null,
  })
  const reminders = useInfiniteQuery({
    queryKey: ['reminders', coachId, 'student', id],
    queryFn: ({ pageParam }) => apiPage<Reminder>(`/reminder-history?student_id=${id}`, pageParam, 10),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next_cursor ?? null,
    enabled: tab === 'reminders',
  })

  // This month's attendance sits next to the balance; the Davomat tab can page back.
  const thisMonth = useQuery({ queryKey: ['attendance', coachId, id, currentMonth()], queryFn: () => api<{ data: AttendanceSummary }>('GET', `/students/${id}/attendance?month=${currentMonth()}`) })
  const attendance = useQuery({
    queryKey: ['attendance', coachId, id, month],
    queryFn: () => api<{ data: AttendanceSummary }>('GET', `/students/${id}/attendance?month=${month}`),
    enabled: tab === 'attendance',
  })

  const allCharges = useMemo(() => [...(charges.data?.data ?? [])].sort((a, b) => b.due_date.localeCompare(a.due_date)), [charges.data])
  const openCharges = useMemo(() => allCharges.filter(c => BigInt(c.balance_minor) > 0n).sort((a, b) => a.due_date.localeCompare(b.due_date)), [allCharges])
  const balances = useMemo(() => Object.fromEntries(openCharges.map(c => [c.id, c.balance_minor])), [openCharges])
  const studentPayments = useMemo(() => payments.data?.pages.flatMap(page => page.data) ?? [], [payments.data])
  const reminderRows = useMemo(() => reminders.data?.pages.flatMap(page => page.data) ?? [], [reminders.data])

  const pay = useMutation({
    mutationFn: () => {
      const allocations = openCharges
        .filter(c => (amounts[c.id] ?? '').trim() !== '')
        .map(c => ({ chargeId: c.id, amount_minor: parseSom(amounts[c.id].trim()) }))
      const credit = prepay.trim() ? parseSom(prepay.trim()) : ''
      if (!allocations.length && !credit) throw new Error('Summani kiriting.')
      if (allocations.length) validateAllocations(allocations.map(a => ({ chargeId: a.chargeId, amount: a.amount_minor })), balances)
      const total = (allocations.reduce((sum, a) => sum + BigInt(a.amount_minor), 0n) + BigInt(credit || '0')).toString()
      return api('POST', '/payments', {
        method,
        allocations: allocations.map(a => ({ charge_id: a.chargeId, amount_minor: a.amount_minor })),
        ...(credit ? { student_id: id, credit_minor: credit } : {}),
      }, idemKey())
        .then(() => ({ total, credit }))
    },
    onSuccess: ({ total, credit }) => {
      haptic('success'); setAmounts({}); setPrepay(''); setError('')
      setReceipt({ amount: total, credit, method })
      invalidateMoney(queryClient, coachId)
    },
    onError: e => { setError(errorMessage(e)); haptic('error') },
  })

  const refund = useMutation({
    mutationFn: () => api('POST', `/students/${id}/refunds`, { amount_minor: parseSom(refundAmount.trim()), method: refundMethod }, idemKey()),
    onSuccess: () => { haptic('success'); setRefundOpen(false); invalidateMoney(queryClient, coachId) },
    onError: () => haptic('error'),
  })
  const payFromCredit = useMutation({
    mutationFn: (chargeId: string) => api('POST', `/charges/${chargeId}/pay-from-credit`, {}),
    onSuccess: () => { haptic('success'); setChargeAction(null); invalidateMoney(queryClient, coachId) },
    onError: () => haptic('error'),
  })
  const writeOffCharge = useMutation({
    mutationFn: (chargeId: string) => api('POST', `/charges/${chargeId}/write-off`, { reason: 'Kechirildi' }),
    onSuccess: () => { haptic('success'); setWriteOff(null); invalidateMoney(queryClient, coachId) },
    onError: () => haptic('error'),
  })

  const createInvite = useMutation({
    mutationFn: (role: 'parent' | 'student') => {
      const s = student.data?.data
      return api<{ link: string }>('POST', '/invites', { student_id: id, role, expected_phone: role === 'parent' ? s?.parent_phone : s?.phone }, idemKey())
        .then(result => ({ link: result.link, role }))
    },
    onSuccess: result => { haptic('success'); setCopied(false); setInvite(result) },
    onError: e => { setError(errorMessage(e)); haptic('error') },
  })

  const photo = useMutation({
    mutationFn: async (file: File | null) => {
      if (!file) return api('DELETE', `/students/${id}/avatar`)
      return apiUpload(`/students/${id}/avatar`, await prepareAvatar(file))
    },
    onSuccess: () => {
      haptic('success'); setPhotoOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['student', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
    },
    onError: () => haptic('error'),
  })

  const archive = useMutation({
    mutationFn: () => api('POST', `/students/${id}/archive`, {}),
    onSuccess: () => {
      haptic('success')
      invalidateMoney(queryClient, coachId)
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
      navigate('/app/students', { replace: true })
    },
    onError: () => haptic('error'),
  })

  const copyLink = () => {
    if (!invite) return
    void navigator.clipboard.writeText(invite.link)
      .then(() => { setCopied(true); haptic('success') })
      .catch(() => haptic('error'))
  }

  if (student.isPending || charges.isPending) return <DetailSkeleton />
  if (student.isError) return <Screen title="O‘quvchi"><ErrorState error={student.error} onRetry={() => void student.refetch()} /></Screen>
  const data = student.data.data

  const balance = BigInt(data.balance_minor ?? '0')
  const overdue = BigInt(data.overdue_minor ?? '0')
  const today = todayISO()
  const closePay = () => { setPayOpen(false); setReceipt(null); setError(''); setPrepay('') }
  const credit = BigInt(data.credit_minor ?? '0')
  const monthly = data.monthly_minor ? BigInt(data.monthly_minor) : 0n
  // Whole months the credit covers; shown only when there is a monthly plan.
  const creditMonths = monthly > 0n ? credit / monthly : 0n
  const parentLinked = data.connection_status === 'linked'
  const studentLinked = data.student_status === 'linked'
  const telegramUrl = data.telegram ? `https://t.me/${data.telegram}` : ''
  const age = data.birth_date ? ageFrom(data.birth_date) : null
  const birthdayToday = !!data.birth_date && data.birth_date.slice(5) === today.slice(5)

  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5 pb-32">
        <header className="pop-in flex items-center gap-3.5">
          <button type="button" aria-label="Rasmni o‘zgartirish" onClick={() => { haptic('light'); photo.reset(); setPhotoOpen(true) }} className="press relative flex-none">
            <Avatar name={data.full_name} size={72} src={data.avatar_url} />
            <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-bg bg-accent text-accent-text">
              <Camera size={14} strokeWidth={2.5} aria-hidden="true" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="display line-clamp-2 text-[1.5rem] leading-[1.05]">{data.full_name}</h1>
            <p className="mt-1 truncate text-sm text-hint">{[age !== null ? `${age} yosh` : '', data.group_name, data.plan_name].filter(Boolean).join(' · ') || 'Rejasiz'}</p>
            {birthdayToday && <p className="mt-0.5 text-xs font-semibold text-accent">Bugun tug‘ilgan kuni!</p>}
          </div>
          <button type="button" aria-label="Tahrirlash" onClick={() => { haptic('light'); setEditOpen(true) }} className="press flex h-11 w-11 flex-none items-center justify-center rounded-2xl border border-border-strong bg-card">
            <Pencil size={18} aria-hidden="true" />
          </button>
        </header>
        {data.archived_at && <p className="rounded-xl bg-warning/14 px-3 py-2 text-sm text-warning">Arxivlangan · {formatInstant(data.archived_at)}</p>}

        <div className="stagger space-y-4">
          <Card className="space-y-3.5 p-5">
            <div className="flex items-center justify-between gap-2">
              <Eyebrow>Joriy qarz</Eyebrow>
              {balance <= 0n ? <Chip tone="success">Yopilgan</Chip> : overdue > 0n ? <Chip tone="danger">Muddati o‘tgan</Chip> : <Chip>Kutilmoqda</Chip>}
            </div>
            <HeroAmount minor={data.balance_minor ?? '0'} tone={balance > 0n ? 'danger' : 'accent'} />
            <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
              <div className="rounded-xl bg-surface px-3 py-2.5">Muddati o‘tgan<p className="mt-0.5 text-sm font-semibold text-text">{formatSom(data.overdue_minor ?? '0')}</p></div>
              <div className="rounded-xl bg-surface px-3 py-2.5">Oxirgi to‘lov<p className="mt-0.5 text-sm font-semibold text-text">{data.last_paid_at ? formatInstant(data.last_paid_at) : '—'}</p></div>
            </div>
            {thisMonth.data && thisMonth.data.data.marked > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2.5 text-xs text-hint">
                <span>Bu oy davomat</span>
                <span className="text-sm font-semibold text-text">{thisMonth.data.data.present + thisMonth.data.data.late} / {thisMonth.data.data.marked} dars · {thisMonth.data.data.rate}%</span>
              </div>
            )}
            {credit > 0n && (
              <div className="rounded-xl border border-accent/25 bg-accent/8 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs text-hint"><PiggyBank size={15} className="text-accent" aria-hidden="true" />Balans (oldindan)</span>
                  <button type="button" className="press text-xs font-semibold text-accent underline underline-offset-2" onClick={() => { haptic('light'); refund.reset(); setRefundAmount(somInputValue(data.credit_minor ?? '0')); setRefundMethod('cash'); setRefundOpen(true) }}>Qaytarish</button>
                </div>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <span className="num text-lg text-accent">+{formatSom(data.credit_minor ?? '0')} <span className="text-xs font-semibold text-hint">so‘m</span></span>
                  {creditMonths > 0n && <span className="text-xs text-hint">{String(creditMonths)} oyga yetadi</span>}
                </p>
              </div>
            )}
            <Button full onClick={() => { setReceipt(null); setError(''); setPayOpen(true) }}>
              <Wallet size={18} aria-hidden="true" />{openCharges.length === 0 ? 'Oldindan to‘lov olish' : 'To‘lov olish'}
            </Button>
          </Card>

          <div className="card divide-y divide-border">
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <Eyebrow>O‘quvchi</Eyebrow>
                <p className="mt-0.5 truncate text-sm font-semibold">{data.phone ? formatPhone(data.phone) : <span className="font-normal text-hint">Telefon yo‘q</span>}</p>
                <p className="truncate text-xs text-hint">{data.telegram ? `@${data.telegram}` : 'Telegram kiritilmagan'}{studentLinked && ' · botga ulangan'}</p>
              </div>
              {data.phone && <ContactAction label="O‘quvchiga qo‘ng‘iroq" href={`tel:${data.phone}`}><Phone size={17} aria-hidden="true" /></ContactAction>}
              {telegramUrl && <ContactAction label="O‘quvchiga Telegramda yozish" onClick={() => openTelegramLink(telegramUrl)}><Send size={17} aria-hidden="true" /></ContactAction>}
              {!data.phone && !data.telegram && <Button variant="ghost" onClick={() => setEditOpen(true)}>Qo‘shish</Button>}
            </div>
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <Eyebrow>{RELATIONSHIPS[data.relationship] ?? 'Ota-ona'}{data.parent_name ? ` · ${data.parent_name}` : ''}</Eyebrow>
                <p className="mt-0.5 truncate text-sm font-semibold">{formatPhone(data.parent_phone)}</p>
                <p className={`flex items-center gap-1 text-xs ${parentLinked ? 'text-accent' : 'text-hint'}`}>
                  {parentLinked ? <><Check size={13} aria-hidden="true" />Botga ulangan — eslatmalar boradi</> : 'Ulanmagan — eslatmalar bormaydi'}
                </p>
              </div>
              <ContactAction label="Ota-onaga qo‘ng‘iroq" href={`tel:${data.parent_phone}`}><Phone size={17} aria-hidden="true" /></ContactAction>
              {!parentLinked && <ContactAction label="Ota-onani botga ulash" onClick={() => createInvite.mutate('parent')}><Link2 size={17} aria-hidden="true" /></ContactAction>}
            </div>
            {data.phone && !studentLinked && (
              <button type="button" onClick={() => { haptic('light'); createInvite.mutate('student') }} className="press flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-accent">
                <MessageCircle size={16} aria-hidden="true" />O‘quvchining o‘zini ham botga ulash
              </button>
            )}
          </div>
          {error && !payOpen && <ErrorState message={error} />}

          <button type="button" onClick={() => { haptic('light'); setEditOpen(true) }} className="press block w-full text-left">
            <Card className="space-y-1.5">
              <div className="flex items-center justify-between"><Eyebrow>Izoh</Eyebrow><Pencil size={14} className="text-hint" aria-hidden="true" /></div>
              {data.notes
                ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{data.notes}</p>
                : <p className="text-sm text-hint">Izoh yo‘q. Jarohat, kelish kunlari yoki boshqa eslatmalarni yozib qo‘ying.</p>}
            </Card>
          </button>

          <section className="space-y-3">
            <FilterChips label="Tarix" value={tab} onChange={setTab} options={[{ id: 'payments', label: 'To‘lovlar' }, { id: 'charges', label: 'Hisoblar' }, { id: 'attendance', label: 'Davomat' }, { id: 'reminders', label: 'Eslatmalar' }]} />

            {tab === 'payments' && (payments.isPending ? <ListSkeleton rows={2} avatar={false} /> : payments.isError ? <ErrorState error={payments.error} onRetry={() => void payments.refetch()} /> : studentPayments.length === 0 ? <Empty title="To‘lovlar yo‘q" hint="Qabul qilingan to‘lovlar shu yerda ko‘rinadi." /> : (
              <div className="space-y-2">
                {studentPayments.map(payment => (
                  <Card key={payment.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <span className={`num text-[0.95rem] ${payment.reversed_at ? 'text-hint line-through' : 'text-accent'}`}>+{formatSom(payment.amount_minor)}</span>
                      <p className="truncate text-xs text-hint">{payment.method === 'cash' ? 'Naqd' : 'Karta'} · {formatInstant(payment.received_at, true)}{payment.titles ? ` · ${payment.titles}` : ''}</p>
                      {!payment.reversed_at && BigInt(payment.credit_minor ?? '0') > 0n && <p className="truncate text-xs text-accent">{formatSom(payment.credit_minor ?? '0')} so‘m balansda</p>}
                      {payment.reversal_reason && <p className="truncate text-xs text-danger">Sabab: {payment.reversal_reason}</p>}
                    </div>
                    {payment.reversed_at ? <PaymentStatus reversed />
                      : (
                        // Same undo glyph as the cancelled state, neutral until used.
                        <button type="button" aria-label="Bekor qilish" title="Bekor qilish" onClick={() => { haptic('light'); setReversing(payment) }}
                          className="press flex h-9 w-9 flex-none items-center justify-center rounded-full border border-border-strong bg-surface text-hint">
                          <Undo2 size={17} strokeWidth={2.4} aria-hidden="true" />
                        </button>
                      )}
                  </Card>
                ))}
                <LoadMore hasMore={payments.hasNextPage} loading={payments.isFetchingNextPage} onClick={() => void payments.fetchNextPage()} />
              </div>
            ))}

            {tab === 'charges' && (charges.isError ? <ErrorState error={charges.error} onRetry={() => void charges.refetch()} /> : allCharges.length === 0 ? <Empty title="Hisoblar yo‘q" hint="O‘quvchiga reja biriktirilsa, oylik hisoblar shu yerda paydo bo‘ladi." /> : (
              <div className="space-y-2">
                {allCharges.map(charge => {
                  const left = BigInt(charge.balance_minor)
                  const paid = left <= 0n
                  const late = !paid && charge.due_date < today
                  const forgiven = BigInt(charge.written_off_minor ?? '0') > 0n
                  const isRefund = charge.kind === 'refund'
                  const body = (
                    <Card className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{charge.title}</p>
                        <p className="text-xs text-hint">{isRefund ? formatDateDisplay(charge.due_date) : `Muddat: ${formatDateDisplay(charge.due_date)}`} · {formatSom(charge.amount_minor)} so‘m</p>
                      </div>
                      {isRefund && paid ? <Chip>Qaytarildi</Chip>
                        : paid ? (forgiven ? <Chip>Kechirildi</Chip> : <Chip tone="success">To‘langan</Chip>)
                        : <span className={`num shrink-0 text-sm ${late ? 'text-danger' : 'text-text'}`}>−{formatSom(charge.balance_minor)}</span>}
                    </Card>
                  )
                  return paid || isRefund ? <div key={charge.id}>{body}</div> : (
                    <button key={charge.id} type="button" aria-label={`${charge.title}: amallar`} className="press block w-full text-left" onClick={() => { haptic('light'); payFromCredit.reset(); setChargeAction(charge) }}>{body}</button>
                  )
                })}
              </div>
            ))}

            {tab === 'attendance' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" aria-label="Oldingi oy" className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong" onClick={() => setMonth(prev => shiftMonth(prev, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
                  <p className="text-sm font-semibold">{monthRange(month).label}</p>
                  <button type="button" aria-label="Keyingi oy" disabled={month >= currentMonth()} className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong disabled:opacity-40" onClick={() => setMonth(prev => shiftMonth(prev, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
                </div>
                {attendance.isPending ? <ListSkeleton rows={2} avatar={false} /> : attendance.isError ? <ErrorState error={attendance.error} onRetry={() => void attendance.refetch()} /> : attendance.data.data.marked === 0 ? (
                  <Empty title="Davomat yo‘q" hint="Guruh darslarida belgilangan davomat shu yerda ko‘rinadi." />
                ) : (
                  <>
                    <div className="grid grid-cols-4 gap-2 text-center">
                      {([['Keldi', attendance.data.data.present, ''], ['Kechikdi', attendance.data.data.late, 'text-warning'], ['Kelmadi', attendance.data.data.absent, 'text-danger'], ['Davomat', `${attendance.data.data.rate}%`, rateTone(attendance.data.data.rate)]] as const).map(([label, value, tone]) => (
                        <div key={label} className="rounded-xl bg-surface px-1 py-2.5">
                          <p className={`num text-lg leading-none ${value === 0 ? '' : tone}`}>{value}</p>
                          <p className="mt-1 text-[0.7rem] text-hint">{label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-2">
                      {attendance.data.data.items.map(item => (
                        <Card key={item.lesson_id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{longDay(item.lesson_date)}</p>
                            <p className="truncate text-xs text-hint">{item.group_name} · {item.starts_at}</p>
                          </div>
                          <Chip tone={MARK_TONE[item.status]}>{ATTENDANCE[item.status].label}</Chip>
                        </Card>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === 'reminders' && (reminders.isPending ? <ListSkeleton rows={2} avatar={false} /> : reminders.isError ? <ErrorState error={reminders.error} onRetry={() => void reminders.refetch()} /> : reminderRows.length === 0 ? <Empty title="Eslatma yuborilmagan" hint={parentLinked ? 'Avtomatik eslatmalar muddat yaqinlashganda yuboriladi.' : 'Ota-ona ulanmaguncha eslatmalar bormaydi.'} /> : (
              <div className="space-y-2">
                {reminderRows.map(item => {
                  const status = STATUS[item.status] ?? { label: item.status, tone: 'wait' as const }
                  return (
                    <Card key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{item.recipient_label}{item.purpose === 'absence' ? ' · davomat' : ''}</p>
                        <p className="truncate text-xs text-hint">{formatInstant(item.sent_at ?? item.created_at, true)}{item.reason && REASON[item.reason] ? ` · ${REASON[item.reason]}` : ''}</p>
                      </div>
                      <span className={`chip shrink-0 ${TONE_CLASS[status.tone]}`}>{status.label}</span>
                    </Card>
                  )
                })}
                <LoadMore hasMore={reminders.hasNextPage} loading={reminders.isFetchingNextPage} onClick={() => void reminders.fetchNextPage()} />
              </div>
            ))}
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
            <p className="text-sm text-hint">{receipt.method === 'cash' ? 'Naqd' : 'Karta o‘tkazmasi'} · {data.full_name}</p>
            {receipt.credit && <p className="text-sm text-accent">Shundan {formatSom(receipt.credit)} so‘m balansga</p>}
            <Button full variant="ghost" onClick={closePay}>Yopish</Button>
          </div>
        ) : (
          <div className="space-y-4">
            {openCharges.length > 0 && <Eyebrow className="block">Qarzlar</Eyebrow>}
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
            <Field label="Oldindan (balansga)" hint={monthly > 0n ? 'Keyingi oylar shu puldan avtomatik to‘lanadi.' : 'Pul balansda turadi; qarzlarni undan yopishingiz mumkin.'}>
              <Input inputMode="decimal" placeholder="0" value={prepay} onChange={e => setPrepay(e.target.value)} />
            </Field>
            {monthly > 0n && (
              <div className="-mt-2 flex flex-wrap gap-2">
                {[1n, 3n, 6n].map(n => (
                  <button key={String(n)} type="button" onClick={() => { haptic('selection'); setPrepay(somInputValue(String(monthly * n))) }} className="press rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold">
                    {n} oy · {formatSom(String(monthly * n))}
                  </button>
                ))}
              </div>
            )}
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

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title="Ma’lumotlarni tahrirlash">
        {editOpen && <EditStudent student={data} onDone={() => setEditOpen(false)} onArchive={() => { setEditOpen(false); archive.reset(); setArchiveOpen(true) }} />}
      </Sheet>

      <Sheet open={photoOpen} onClose={() => setPhotoOpen(false)} title="Rasm">
        <div className="space-y-4">
          <div className="flex justify-center"><Avatar name={data.full_name} size={112} src={data.avatar_url} /></div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) photo.mutate(file)
            }}
          />
          {photo.isError ? <ErrorState error={photo.error} /> : null}
          <Button full loading={photo.isPending && photo.variables !== null} disabled={photo.isPending} onClick={() => fileRef.current?.click()}>
            <Camera size={18} aria-hidden="true" />{data.avatar_url ? 'Boshqa rasm tanlash' : 'Rasm tanlash'}
          </Button>
          {data.avatar_path && (
            <Button full variant="ghost" loading={photo.isPending && photo.variables === null} disabled={photo.isPending} onClick={() => photo.mutate(null)}>Rasmni olib tashlash</Button>
          )}
          <p className="text-center text-xs text-hint">Rasm faqat sizga ko‘rinadi.</p>
        </div>
      </Sheet>

      <ConfirmSheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="O‘quvchini arxivlash"
        body={`${data.full_name} ro‘yxatdan yashiriladi, obunasi to‘xtatiladi va yangi hisoblar yozilmaydi. To‘lovlar tarixi saqlanadi.`}
        confirmLabel="Arxivlash"
        loading={archive.isPending}
        error={archive.error}
        onConfirm={() => archive.mutate()}
      />

      <ReverseSheet payment={reversing} onClose={() => setReversing(null)} />

      <ConfirmSheet
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title="Pulni qaytarish"
        body={`Balansda ${formatSom(data.credit_minor ?? '0')} so‘m bor. Qaytarilgan pul balansdan ayriladi va hisoblar tarixida qoladi.`}
        confirmLabel="Qaytarish"
        loading={refund.isPending}
        disabled={!refundAmount.trim()}
        error={refund.error}
        onConfirm={() => refund.mutate()}
      >
        <Field label="Summa"><Input inputMode="decimal" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} /></Field>
        <Segmented label="Qanday" value={refundMethod} onChange={setRefundMethod} options={[{ value: 'cash', label: 'Naqd' }, { value: 'card_transfer', label: 'Karta' }]} />
      </ConfirmSheet>

      <Sheet open={!!chargeAction} onClose={() => setChargeAction(null)} title={chargeAction?.title ?? ''}>
        {chargeAction && (
          <div className="space-y-3">
            <p className="text-sm text-hint">Qoldiq: <span className="num text-text">{formatSom(chargeAction.balance_minor)}</span> so‘m · muddat {formatDateDisplay(chargeAction.due_date)}</p>
            {credit > 0n && <p className="text-sm text-hint">Balansdan <span className="num text-accent">{formatSom(String(credit < BigInt(chargeAction.balance_minor) ? credit : BigInt(chargeAction.balance_minor)))}</span> so‘m yechiladi.</p>}
            {credit > 0n && (
              <Button full loading={payFromCredit.isPending} onClick={() => payFromCredit.mutate(chargeAction.id)}>
                <PiggyBank size={18} aria-hidden="true" />Balansdan to‘lash
              </Button>
            )}
            {payFromCredit.isError && <ErrorState error={payFromCredit.error} />}
            <Button full variant="ghost" onClick={() => { writeOffCharge.reset(); setWriteOff(chargeAction); setChargeAction(null) }}>Qarzni kechirish</Button>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={!!writeOff}
        onClose={() => setWriteOff(null)}
        title="Qarzni kechirasizmi?"
        body={writeOff ? `${writeOff.title}: ${formatSom(writeOff.balance_minor)} so‘m qarzdan olib tashlanadi va eslatmalar to‘xtaydi. Buni qaytarib bo‘lmaydi.` : undefined}
        confirmLabel="Kechirish"
        loading={writeOffCharge.isPending}
        error={writeOffCharge.error}
        onConfirm={() => writeOff && writeOffCharge.mutate(writeOff.id)}
      />

      <Sheet open={!!invite} onClose={() => setInvite(null)} title="Ulash havolasi">
        <p className="text-sm text-hint">
          {invite?.role === 'student'
            ? 'Havolani o‘quvchining o‘ziga yuboring. Botda o‘z raqamini tasdiqlagach, hisobini ko‘ra oladi.'
            : 'Havolani ota-onaga yuboring. Botda o‘z raqamini tasdiqlagach, farzand hisobini ko‘radi va eslatmalar oladi.'}
        </p>
        <Card className="mt-3 break-all bg-bg p-3 text-xs text-hint">{invite?.link}</Card>
        <div className="mt-3 flex gap-2">
          <Button full variant="ghost" onClick={copyLink}>{copied ? 'Nusxalandi' : 'Nusxalash'}</Button>
          <Button full onClick={() => invite && openTelegramLink(invite.link)}>Ochish</Button>
        </div>
      </Sheet>
    </div>
  )
}
