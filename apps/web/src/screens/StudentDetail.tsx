import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import type { AttendanceSummary, Charge, ChargeUndo, Payment, Reminder, Student } from '@denotika/contracts'
import { parseSom, phone as phoneSchema, studentPatchInput, validateAllocations } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { Camera, Check, ChevronLeft, ChevronRight, Link2, MessageCircle, Pencil, Phone, PiggyBank, Send, Trash2, Undo2, Unlink2, Wallet } from 'lucide-react'
import { api, apiPage, apiUpload, fetchAll, idemKey } from '../lib/api.ts'
import { errorMessage } from '../lib/errors.ts'
import { prepareAvatar } from '../lib/image.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { reminderReason, reminderStatus, TONE_CLASS } from '../lib/reminderStatus.ts'
import { useAuth } from '../session.tsx'
import { ReverseSheet } from '../features/ReverseSheet.tsx'
import { BirthDateField } from '../features/BirthDateField.tsx'
import { SexChoice } from '../features/SexChoice.tsx'
import { StudentStatus } from '../features/StudentStatus.tsx'
import { StudentPlan } from '../features/StudentPlan.tsx'
import { SEX } from '../lib/students.ts'
import { Avatar, Button, Card, Chip, ConfirmSheet, DetailSkeleton, Empty, ErrorState, Eyebrow, Field, FilterChips, HeroAmount, Input, ListSkeleton, LoadMore, PaymentStatus, Screen, Segmented, Sheet, Textarea } from '../ui.tsx'
import { ageFrom, currentMonth, formatDateDisplay, formatInstant, formatPhone, monthRange, normalizePhone, RELATIONSHIPS, shiftMonth, somInputValue, todayISO } from '../lib/format.ts'
import { ATTENDANCE, longDay, MARK_TONE, rateTone } from '../lib/schedule.ts'
import { haptic, openTelegramLink, writeToPhone } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { t, tStored, tx } from '../lib/i18n.ts'

/** What can be taken back on a charge. Monthly fees paid from the balance are
 * automatic, so only collections can send that money back. */
function chargeUndo(charge: Charge): ChargeUndo | null {
  if (charge.cancelled_at) return null
  if (charge.kind === 'refund') return 'refund'
  if (BigInt(charge.written_off_minor ?? '0') > 0n) return 'write_off'
  return charge.kind === 'collection' && BigInt(charge.from_credit_minor ?? '0') > 0n ? 'credit' : null
}

type Tab = 'payments' | 'charges' | 'attendance' | 'reminders'

/** Round icon action (call / message) next to a contact row. */
function ContactAction({ label, href, onClick, children }: { label: string; href?: string; onClick?: () => void; children: ReactNode }) {
  const cls = 'press flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-border-strong bg-surface text-accent'
  return href
    ? <a href={href} aria-label={label} className={cls} onClick={() => haptic('light')}>{children}</a>
    : <button type="button" aria-label={label} className={cls} onClick={() => { haptic('light'); onClick?.() }}>{children}</button>
}

function EditStudent({ student, onDone }: { student: Student; onDone: () => void }) {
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
  const [sex, setSex] = useState<'male' | 'female' | null>(student.sex ?? null)
  const [joinedOn, setJoinedOn] = useState(student.joined_on ?? '')
  const [error, setError] = useState<unknown>(null)

  const studentPhone = normalizePhone(phone)
  const parentPhoneValue = normalizePhone(parentPhone)
  const phoneOk = !studentPhone || phoneSchema.safeParse(studentPhone).success
  const parentOk = !parentPhoneValue || phoneSchema.safeParse(parentPhoneValue).success

  const save = useMutation({
    mutationFn: () => {
      const parsed = studentPatchInput.safeParse({
        full_name: fullName.trim(), phone: studentPhone || null, telegram: telegram.trim() || null,
        parent_name: parentName.trim(), parent_phone: parentPhoneValue || null, relationship, notes, birth_date: birthDate || null, sex, ...(joinedOn ? { joined_on: joinedOn } : {}),
      })
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? '')
        throw new Error(field === 'telegram' ? t('Telegram foydalanuvchi nomi noto‘g‘ri (masalan, @ali_boxing).') : field === 'full_name' ? t('Ismni kiriting (kamida 2 harf).') : field === 'birth_date' || field === 'joined_on' ? t('Sana kelajakda bo‘lishi mumkin emas.') : t('Telefon raqamini tekshiring.'))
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
      <Field label={t('Ism familiya')}><Input value={fullName} onChange={e => setFullName(e.target.value)} /></Field>
      <BirthDateField label={t('Tug‘ilgan sana')} value={birthDate} onChange={setBirthDate} />
      <SexChoice value={sex} onChange={setSex} />
      <BirthDateField label={t('Kelgan sana')} value={joinedOn} onChange={setJoinedOn} minYear={1970} />
      <Eyebrow className="block pt-1">{t('O‘quvchi')}</Eyebrow>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t('Telefon')}><Input inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="90 123 45 67" aria-invalid={!phoneOk} /></Field>
        <Field label="Telegram"><Input value={telegram} onChange={e => setTelegram(e.target.value)} placeholder="@username" autoCapitalize="off" autoCorrect="off" /></Field>
      </div>
      {studentPhone !== (student.phone ?? '') && student.student_status === 'linked' && phoneOk && (
        <p className="rounded-xl bg-warning/14 px-3 py-2 text-xs text-warning">{t('Raqam o‘zgarsa, o‘quvchi botdan uziladi. Keyin qayta ulashingiz mumkin.')}</p>
      )}
      <Eyebrow className="block pt-1">{t('Ota-ona')}</Eyebrow>
      <Segmented label={t('Kim')} value={relationship} onChange={setRelationship} options={[{ value: 'mother', label: t('Ona') }, { value: 'father', label: t('Ota') }, { value: 'guardian', label: t('Vasiy') }]} />
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t('Ismi')}><Input value={parentName} onChange={e => setParentName(e.target.value)} placeholder="Nodira" /></Field>
        <Field label={t('Telefon')}><Input inputMode="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="90 123 45 67" aria-invalid={!parentOk} /></Field>
      </div>
      {parentPhoneValue !== (student.parent_phone ?? '') && student.connection_status === 'linked' && parentOk && (
        <p className="rounded-xl bg-warning/14 px-3 py-2 text-xs text-warning">{t('Raqam o‘zgarsa, ota-ona botdan uziladi. Keyin qayta ulashingiz mumkin.')}</p>
      )}
      <Field label={t('Izoh')} hint={`${notes.length}/1000`}>
        <Textarea rows={3} maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Masalan: chap qo‘li jarohatlangan, seshanba kunlari kechikadi')} />
      </Field>
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" full loading={save.isPending} disabled={!parentOk || !phoneOk || fullName.trim().length < 2}>{t('Saqlash')}</Button>
    </form>
  )
}

// Quick-pay allocates a som amount to one or more open charges. Allocation is
// validated client-side (no overpayment) then re-validated authoritatively by
// the server, which returns the new balances.
export function StudentDetail() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/students')

  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [method, setMethod] = useState<'cash' | 'card_transfer'>('cash')
  const [error, setError] = useState('')
  const [invite, setInvite] = useState<{ link: string; role: 'parent' | 'student'; phone: string } | null>(null)
  const [unlinking, setUnlinking] = useState<'parent' | 'student' | null>(null)
  const [copied, setCopied] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('payments')
  const [receipt, setReceipt] = useState<{ amount: string; credit: string; method: 'cash' | 'card_transfer' } | null>(null)
  const [prepay, setPrepay] = useState('')
  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAmount, setRefundAmount] = useState('')
  const [refundMethod, setRefundMethod] = useState<'cash' | 'card_transfer'>('cash')
  const [chargeAction, setChargeAction] = useState<Charge | null>(null)
  const [writeOff, setWriteOff] = useState<Charge | null>(null)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()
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
      if (!allocations.length && !credit) throw new Error(t('Summani kiriting.'))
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

  const undoCharge = useMutation({
    mutationFn: ({ id: chargeId, action }: { id: string; action: ChargeUndo }) => api('POST', `/charges/${chargeId}/undo`, { action }),
    onSuccess: () => { haptic('success'); setChargeAction(null); invalidateMoney(queryClient, coachId) },
    onError: () => haptic('error'),
  })

  const remove = useMutation({
    mutationFn: () => api('DELETE', `/students/${id}`),
    onSuccess: () => {
      haptic('success')
      void navigate('/app/students', { replace: true })
      for (const key of ['students', 'dashboard', 'debtors', 'groups', 'group-members', 'collections', 'collection', 'charges']) void queryClient.invalidateQueries({ queryKey: [key, coachId] })
    },
    onError: () => haptic('error'),
  })

  const createInvite = useMutation({
    mutationFn: (role: 'parent' | 'student') => {
      const s = student.data?.data
      const phone = (role === 'parent' ? s?.parent_phone : s?.phone) ?? ''
      return api<{ link: string }>('POST', '/invites', { student_id: id, role, expected_phone: phone }, idemKey())
        .then(result => ({ link: result.link, role, phone }))
    },
    onSuccess: result => { haptic('success'); setCopied(false); setInvite(result) },
    onError: e => { setError(errorMessage(e)); haptic('error') },
  })

  const unlink = useMutation({
    mutationFn: (role: 'parent' | 'student') => api('DELETE', `/students/${id}/links/${role}`),
    onSuccess: () => {
      haptic('success'); setUnlinking(null)
      void queryClient.invalidateQueries({ queryKey: ['student', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
    },
    onError: () => haptic('error'),
  })
  const askUnlink = (role: 'parent' | 'student') => { unlink.reset(); setUnlinking(role) }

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


  const sendLink = () => {
    if (!invite) return
    haptic('light')
    writeToPhone(invite.phone, `${t('Assalomu alaykum! To‘lov va davomat xabarlarini olish uchun havolani oching va raqamingizni tasdiqlang:')}\n${invite.link}`)
  }

  const copyLink = () => {
    if (!invite) return
    void navigator.clipboard.writeText(invite.link)
      .then(() => { setCopied(true); haptic('success') })
      .catch(() => haptic('error'))
  }

  if (student.isPending || charges.isPending) return <DetailSkeleton />
  if (student.isError) return <Screen title={t('O‘quvchi')}><ErrorState error={student.error} onRetry={() => void student.refetch()} /></Screen>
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
  const undoAction = chargeAction && chargeUndo(chargeAction)
  // The server also refuses when there is attendance; payments are already here.
  const deletable = payments.isSuccess && studentPayments.length === 0
  const telegramUrl = data.telegram ? `https://t.me/${data.telegram}` : ''
  const age = data.birth_date ? ageFrom(data.birth_date) : null
  const birthdayToday = !!data.birth_date && data.birth_date.slice(5) === today.slice(5)

  return (
    <div className="safe-top min-h-full">
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5 pb-32">
        <header className="pop-in flex items-center gap-3.5">
          <button type="button" aria-label={t('Rasmni o‘zgartirish')} onClick={() => { haptic('light'); photo.reset(); setPhotoOpen(true) }} className="press relative flex-none">
            <Avatar name={data.full_name} size={72} src={data.avatar_url} />
            <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-bg bg-accent text-accent-text">
              <Camera size={14} strokeWidth={2.5} aria-hidden="true" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="display line-clamp-2 text-[1.5rem] leading-[1.05]">{data.full_name}</h1>
            <p className="mt-1 truncate text-sm text-hint">{[[age !== null ? t('{n} yosh', { n: age }) : '', data.sex ? SEX[data.sex].toLowerCase() : ''].filter(Boolean).join(', '), data.group_name, data.plan_name].filter(Boolean).join(' · ') || t('Rejasiz')}</p>
            {birthdayToday && <p className="mt-0.5 text-xs font-semibold text-accent">{t('Bugun tug‘ilgan kuni!')}</p>}
          </div>
          <button type="button" aria-label={t('Tahrirlash')} onClick={() => { haptic('light'); setEditOpen(true) }} className="press flex h-11 w-11 flex-none items-center justify-center rounded-2xl border border-border-strong bg-card">
            <Pencil size={18} aria-hidden="true" />
          </button>
        </header>
        {data.status === 'stopped' && <p className="rounded-xl bg-surface px-3 py-2 text-sm text-hint">{t('To‘xtatilgan')}{data.stopped_on ? ` · ${formatDateDisplay(data.stopped_on)}` : ''}{data.stopped_reason ? ` · ${tStored(data.stopped_reason)}` : ''}</p>}

        <div className="stagger space-y-4">
          <Card className="space-y-3.5 p-5">
            <div className="flex items-center justify-between gap-2">
              <Eyebrow>{t('Joriy qarz')}</Eyebrow>
              {balance <= 0n ? <Chip tone="success">{t('Yopilgan|debt')}</Chip> : overdue > 0n ? <Chip tone="danger">{t('Muddati o‘tgan')}</Chip> : <Chip>{t('Kutilmoqda')}</Chip>}
            </div>
            <HeroAmount minor={data.balance_minor ?? '0'} tone={balance > 0n ? 'danger' : 'accent'} />
            <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
              <div className="rounded-xl bg-surface px-3 py-2.5">{t('Muddati o‘tgan')}<p className="mt-0.5 text-sm font-semibold text-text">{formatSom(data.overdue_minor ?? '0')}</p></div>
              <div className="rounded-xl bg-surface px-3 py-2.5">{t('Oxirgi to‘lov')}<p className="mt-0.5 text-sm font-semibold text-text">{data.last_paid_at ? formatInstant(data.last_paid_at) : '—'}</p></div>
            </div>
            {thisMonth.data && thisMonth.data.data.marked > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2.5 text-xs text-hint">
                <span>{t('Bu oy davomat')}</span>
                <span className="text-sm font-semibold text-text">{t('{came} / {all} dars', { came: thisMonth.data.data.present + thisMonth.data.data.late, all: thisMonth.data.data.marked })} · {thisMonth.data.data.rate}%</span>
              </div>
            )}
            {credit > 0n && (
              <div className="rounded-xl border border-accent/25 bg-accent/8 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs text-hint"><PiggyBank size={15} className="text-accent" aria-hidden="true" />{t('Balans (oldindan)')}</span>
                  <button type="button" className="press text-xs font-semibold text-accent underline underline-offset-2" onClick={() => { haptic('light'); refund.reset(); setRefundAmount(somInputValue(data.credit_minor ?? '0')); setRefundMethod('cash'); setRefundOpen(true) }}>{t('Qaytarish')}</button>
                </div>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <span className="num text-lg text-accent">+{formatSom(data.credit_minor ?? '0')} <span className="text-xs font-semibold text-hint">{t('so‘m')}</span></span>
                  {creditMonths > 0n && <span className="text-xs text-hint">{t('{n} oyga yetadi', { n: creditMonths })}</span>}
                </p>
              </div>
            )}
            <Button full onClick={() => { setReceipt(null); setError(''); setPayOpen(true) }}>
              <Wallet size={18} aria-hidden="true" />{openCharges.length === 0 ? t('Oldindan to‘lov olish') : t('To‘lov olish')}
            </Button>
          </Card>

          <div className="card divide-y divide-border">
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <Eyebrow>{t('O‘quvchi')}</Eyebrow>
                <p className="mt-0.5 truncate text-sm font-semibold">{data.phone ? formatPhone(data.phone) : <span className="font-normal text-hint">{t('Telefon yo‘q')}</span>}</p>
                <p className="truncate text-xs text-hint">{data.telegram ? `@${data.telegram}` : t('Telegram kiritilmagan')}{studentLinked && ` · ${t('botga ulangan')}`}</p>
              </div>
              {data.phone && <ContactAction label={t('O‘quvchiga qo‘ng‘iroq')} href={`tel:${data.phone}`}><Phone size={17} aria-hidden="true" /></ContactAction>}
              {telegramUrl && <ContactAction label={t('O‘quvchiga Telegramda yozish')} onClick={() => openTelegramLink(telegramUrl)}><Send size={17} aria-hidden="true" /></ContactAction>}
              {!data.phone && !data.telegram && <Button variant="ghost" onClick={() => setEditOpen(true)}>{t('Qo‘shish')}</Button>}
            </div>
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <Eyebrow>{RELATIONSHIPS[data.relationship] ?? t('Ota-ona')}{data.parent_name ? ` · ${data.parent_name}` : ''}</Eyebrow>
                <p className="mt-0.5 truncate text-sm font-semibold">{data.parent_phone ? formatPhone(data.parent_phone) : <span className="font-normal text-hint">{t('Telefon yo‘q')}</span>}</p>
                <p className={`flex items-center gap-1 text-xs ${parentLinked ? 'text-accent' : 'text-hint'}`}>
                  {parentLinked ? <><Check size={13} aria-hidden="true" />{t('Botga ulangan — eslatmalar boradi')}</> : studentLinked ? t('Ulanmagan — eslatmalar o‘quvchiga boradi') : t('Ulanmagan — eslatmalar bormaydi')}
                </p>
              </div>
              {data.parent_phone && <ContactAction label={t('Ota-onaga qo‘ng‘iroq')} href={`tel:${data.parent_phone}`}><Phone size={17} aria-hidden="true" /></ContactAction>}
              {parentLinked && <ContactAction label={t('Ota-onani botdan uzish')} onClick={() => askUnlink('parent')}><Unlink2 size={17} className="text-hint" aria-hidden="true" /></ContactAction>}
              {!data.parent_phone && <Button variant="ghost" onClick={() => setEditOpen(true)}>{t('Qo‘shish')}</Button>}
              {data.parent_phone && !parentLinked && <ContactAction label={t('Ota-onani botga ulash')} onClick={() => createInvite.mutate('parent')}><Link2 size={17} aria-hidden="true" /></ContactAction>}
            </div>
            {data.phone && !studentLinked && (
              <button type="button" onClick={() => { haptic('light'); createInvite.mutate('student') }} className="press flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-accent">
                <MessageCircle size={16} aria-hidden="true" />{t('O‘quvchining o‘zini ham botga ulash')}
              </button>
            )}
            {studentLinked && (
              <button type="button" onClick={() => { haptic('light'); askUnlink('student') }} className="press flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-hint">
                <Unlink2 size={16} aria-hidden="true" />{t('O‘quvchini botdan uzish')}
              </button>
            )}
          </div>
          {error && !payOpen && <ErrorState message={error} />}

          {data.status !== 'stopped' && <StudentPlan student={data} />}
          <StudentStatus student={data} />

          <button type="button" onClick={() => { haptic('light'); setEditOpen(true) }} className="press block w-full text-left">
            <Card className="space-y-1.5">
              <div className="flex items-center justify-between"><Eyebrow>{t('Izoh')}</Eyebrow><Pencil size={14} className="text-hint" aria-hidden="true" /></div>
              {data.notes
                ? <p className="text-sm leading-relaxed whitespace-pre-wrap">{data.notes}</p>
                : <p className="text-sm text-hint">{t('Izoh yo‘q. Jarohat, kelish kunlari yoki boshqa eslatmalarni yozib qo‘ying.')}</p>}
            </Card>
          </button>

          <section className="space-y-3">
            <FilterChips label={t('Tarix')} value={tab} onChange={setTab} options={[{ id: 'payments', label: t('To‘lovlar') }, { id: 'charges', label: t('Hisoblar') }, { id: 'attendance', label: t('Davomat') }, { id: 'reminders', label: t('Eslatmalar') }]} />

            {tab === 'payments' && (payments.isPending ? <ListSkeleton rows={2} avatar={false} /> : payments.isError ? <ErrorState error={payments.error} onRetry={() => void payments.refetch()} /> : studentPayments.length === 0 ? <Empty title={t('To‘lovlar yo‘q')} hint={t('Qabul qilingan to‘lovlar shu yerda ko‘rinadi.')} /> : (
              <div className="space-y-2">
                {studentPayments.map(payment => (
                  <Card key={payment.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <span className={`num text-[0.95rem] ${payment.reversed_at ? 'text-hint line-through' : 'text-accent'}`}>+{formatSom(payment.amount_minor)}</span>
                      <p className="truncate text-xs text-hint">{payment.method === 'cash' ? t('Naqd') : t('Karta')} · {formatInstant(payment.received_at, true)}{payment.titles ? ` · ${payment.titles}` : ''}</p>
                      {!payment.reversed_at && BigInt(payment.credit_minor ?? '0') > 0n && <p className="truncate text-xs text-accent">{t('{amount} so‘m balansda', { amount: formatSom(payment.credit_minor ?? '0') })}</p>}
                      {payment.reversal_reason && <p className="truncate text-xs text-danger">{t('Sabab')}: {tStored(payment.reversal_reason)}</p>}
                    </div>
                    {payment.reversed_at ? <PaymentStatus reversed />
                      : (
                        // Same undo glyph as the cancelled state, neutral until used.
                        <button type="button" aria-label={t('Bekor qilish')} title={t('Bekor qilish')} onClick={() => { haptic('light'); setReversing(payment) }}
                          className="press flex h-9 w-9 flex-none items-center justify-center rounded-full border border-border-strong bg-surface text-hint">
                          <Undo2 size={17} strokeWidth={2.4} aria-hidden="true" />
                        </button>
                      )}
                  </Card>
                ))}
                <LoadMore hasMore={payments.hasNextPage} loading={payments.isFetchingNextPage} onClick={() => void payments.fetchNextPage()} />
              </div>
            ))}

            {tab === 'charges' && (charges.isError ? <ErrorState error={charges.error} onRetry={() => void charges.refetch()} /> : allCharges.length === 0 ? <Empty title={t('Hisoblar yo‘q')} hint={t('O‘quvchiga reja biriktirilsa, oylik hisoblar shu yerda paydo bo‘ladi.')} /> : (
              <div className="space-y-2">
                {allCharges.map(charge => {
                  const left = BigInt(charge.balance_minor)
                  const paid = left <= 0n
                  const late = !paid && charge.due_date < today
                  const forgiven = BigInt(charge.written_off_minor ?? '0') > 0n
                  const isRefund = charge.kind === 'refund'
                  const cancelled = !!charge.cancelled_at
                  const body = (
                    <Card className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{tStored(charge.title)}</p>
                        <p className="text-xs text-hint">{isRefund ? formatDateDisplay(charge.due_date) : `${t('Muddat')}: ${formatDateDisplay(charge.due_date)}`} · {formatSom(charge.amount_minor)} {t('so‘m')}</p>
                      </div>
                      {cancelled ? <Chip>{t('Bekor qilingan')}</Chip>
                        : isRefund && paid ? <Chip>{t('Qaytarildi')}</Chip>
                        : paid ? (forgiven ? <Chip>{t('Kechirildi')}</Chip> : <Chip tone="success">{t('To‘langan')}</Chip>)
                        : <span className={`num shrink-0 text-sm ${late ? 'text-danger' : 'text-text'}`}>−{formatSom(charge.balance_minor)}</span>}
                    </Card>
                  )
                  return cancelled || (paid && !chargeUndo(charge)) ? <div key={charge.id}>{body}</div> : (
                    <button key={charge.id} type="button" aria-label={t('{title}: amallar', { title: tStored(charge.title) })} className="press block w-full text-left" onClick={() => { haptic('light'); payFromCredit.reset(); undoCharge.reset(); setChargeAction(charge) }}>{body}</button>
                  )
                })}
              </div>
            ))}

            {tab === 'attendance' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" aria-label={t('Oldingi oy')} className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong" onClick={() => setMonth(prev => shiftMonth(prev, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
                  <p className="text-sm font-semibold">{monthRange(month).label}</p>
                  <button type="button" aria-label={t('Keyingi oy')} disabled={month >= currentMonth()} className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong disabled:opacity-40" onClick={() => setMonth(prev => shiftMonth(prev, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
                </div>
                {attendance.isPending ? <ListSkeleton rows={2} avatar={false} /> : attendance.isError ? <ErrorState error={attendance.error} onRetry={() => void attendance.refetch()} /> : attendance.data.data.marked === 0 ? (
                  <Empty title={t('Davomat yo‘q')} hint={t('Guruh darslarida belgilangan davomat shu yerda ko‘rinadi.')} />
                ) : (
                  <>
                    <div className="grid grid-cols-4 gap-2 text-center">
                      {([[t('Keldi'), attendance.data.data.present, ''], [t('Kechikdi'), attendance.data.data.late, 'text-warning'], [t('Kelmadi'), attendance.data.data.absent, 'text-danger'], [t('Davomat'), `${attendance.data.data.rate}%`, rateTone(attendance.data.data.rate)]] as const).map(([label, value, tone]) => (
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

            {tab === 'reminders' && (reminders.isPending ? <ListSkeleton rows={2} avatar={false} /> : reminders.isError ? <ErrorState error={reminders.error} onRetry={() => void reminders.refetch()} /> : reminderRows.length === 0 ? <Empty title={t('Eslatma yuborilmagan')} hint={parentLinked || studentLinked ? t('Avtomatik eslatmalar muddat yaqinlashganda yuboriladi.') : t('Ota-ona yoki o‘quvchi ulanmaguncha eslatmalar bormaydi.')} /> : (
              <div className="space-y-2">
                {reminderRows.map(item => {
                  const status = reminderStatus(item.status)
                  const reason = reminderReason(item.reason)
                  return (
                    <Card key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{tStored(item.recipient_label)}{item.purpose === 'absence' ? ` · ${t('davomat')}` : ''}</p>
                        <p className="truncate text-xs text-hint">{formatInstant(item.sent_at ?? item.created_at, true)}{reason ? ` · ${reason}` : ''}</p>
                      </div>
                      <span className={`chip shrink-0 ${TONE_CLASS[status.tone]}`}>{status.label}</span>
                    </Card>
                  )
                })}
                <LoadMore hasMore={reminders.hasNextPage} loading={reminders.isFetchingNextPage} onClick={() => void reminders.fetchNextPage()} />
              </div>
            ))}
          </section>

          {deletable && (
            <button type="button" onClick={() => { haptic('light'); remove.reset(); setDeleting(true) }} className="press flex min-h-11 w-full items-center justify-center gap-2 text-sm font-semibold text-danger">
              <Trash2 size={16} aria-hidden="true" />{t('O‘quvchini o‘chirish')}
            </button>
          )}
        </div>
      </div>

      <ConfirmSheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t('O‘quvchini o‘chirasizmi?')}
        body={t('Xato qo‘shilgan o‘quvchi uchun. {name} va uning hisoblari butunlay o‘chadi, buni qaytarib bo‘lmaydi.', { name: data.full_name })}
        confirmLabel={t('O‘chirish')}
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
      />

      <Sheet open={payOpen} onClose={closePay} title={receipt ? t('Qabul qilindi') : t('To‘lov qabul qilish')}>
        {receipt ? (
          <div className="flex flex-col items-center gap-3 pt-2 pb-1 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-accent" style={{ animation: 'pop-scale 0.5s var(--ease-smooth) both' }}>
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="var(--color-bg)" strokeWidth="3" strokeLinecap="square" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeDasharray="30" style={{ animation: 'tick-draw 0.4s 0.25s ease both' }} />
              </svg>
            </span>
            <p className="num text-3xl">{formatSom(receipt.amount)} <span className="text-base text-hint">{t('so‘m')}</span></p>
            <p className="text-sm text-hint">{receipt.method === 'cash' ? t('Naqd') : t('Karta o‘tkazmasi')} · {data.full_name}</p>
            {receipt.credit && <p className="text-sm text-accent">{t('Shundan {amount} so‘m balansga', { amount: formatSom(receipt.credit) })}</p>}
            <Button full variant="ghost" onClick={closePay}>{t('Yopish')}</Button>
          </div>
        ) : (
          <div className="space-y-4">
            {openCharges.length > 0 && <Eyebrow className="block">{t('Qarzlar')}</Eyebrow>}
            {openCharges.map(charge => (
              <Field key={charge.id} label={`${charge.title} · ${formatDateDisplay(charge.due_date)}`} hint={t('Qoldiq: {amount} so‘m', { amount: formatSom(charge.balance_minor) })}>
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
                    {t('To‘liq')}
                  </button>
                </div>
              </Field>
            ))}
            <Field label={t('Oldindan (balansga)')} hint={monthly > 0n ? t('Keyingi oylar shu puldan avtomatik to‘lanadi.') : t('Pul balansda turadi; qarzlarni undan yopishingiz mumkin.')}>
              <Input inputMode="decimal" placeholder="0" value={prepay} onChange={e => setPrepay(e.target.value)} />
            </Field>
            {monthly > 0n && (
              <div className="-mt-2 flex flex-wrap gap-2">
                {[1n, 3n, 6n].map(n => (
                  <button key={String(n)} type="button" onClick={() => { haptic('selection'); setPrepay(somInputValue(String(monthly * n))) }} className="press rounded-full border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold">
                    {t('{n} oy', { n })} · {formatSom(String(monthly * n))}
                  </button>
                ))}
              </div>
            )}
            <Segmented
              label={t('To‘lov usuli')}
              value={method}
              onChange={setMethod}
              options={[{ value: 'cash', label: t('Naqd') }, { value: 'card_transfer', label: t('Karta o‘tkazmasi') }]}
            />
            {error && <ErrorState message={error} />}
            <Button full loading={pay.isPending} onClick={() => pay.mutate()}>{t('Tasdiqlash|button')}</Button>
          </div>
        )}
      </Sheet>

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title={t('Ma’lumotlarni tahrirlash')}>
        {editOpen && <EditStudent student={data} onDone={() => setEditOpen(false)} />}
      </Sheet>

      <Sheet open={photoOpen} onClose={() => setPhotoOpen(false)} title={t('Rasm')}>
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
            <Camera size={18} aria-hidden="true" />{data.avatar_url ? t('Boshqa rasm tanlash') : t('Rasm tanlash')}
          </Button>
          {data.avatar_path && (
            <Button full variant="ghost" loading={photo.isPending && photo.variables === null} disabled={photo.isPending} onClick={() => photo.mutate(null)}>{t('Rasmni olib tashlash')}</Button>
          )}
          <p className="text-center text-xs text-hint">{t('Rasm faqat sizga ko‘rinadi.')}</p>
        </div>
      </Sheet>

      <ConfirmSheet
        open={unlinking !== null}
        onClose={() => setUnlinking(null)}
        title={unlinking === 'student' ? t('O‘quvchini botdan uzish') : t('Ota-onani botdan uzish')}
        body={unlinking === 'student' ? t('O‘quvchi ilovada ma’lumotlarini ko‘rmaydi. Raqam saqlanadi, istalgan payt qayta ulashingiz mumkin.') : t('Ota-onaga eslatma va davomat xabarlari bormaydi. Raqam saqlanadi, istalgan payt qayta ulashingiz mumkin.')}
        confirmLabel={t('Uzish')}
        loading={unlink.isPending}
        error={unlink.error}
        onConfirm={() => { if (unlinking) unlink.mutate(unlinking) }}
      />

      <ReverseSheet payment={reversing} onClose={() => setReversing(null)} />

      <ConfirmSheet
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title={t('Pulni qaytarish')}
        body={t('Balansda {amount} so‘m bor. Qaytarilgan pul balansdan ayriladi va hisoblar tarixida qoladi.', { amount: formatSom(data.credit_minor ?? '0') })}
        confirmLabel={t('Qaytarish')}
        loading={refund.isPending}
        disabled={!refundAmount.trim()}
        error={refund.error}
        onConfirm={() => refund.mutate()}
      >
        <Field label={t('Summa')}><Input inputMode="decimal" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} /></Field>
        <Segmented label={t('Qanday')} value={refundMethod} onChange={setRefundMethod} options={[{ value: 'cash', label: t('Naqd') }, { value: 'card_transfer', label: t('Karta') }]} />
      </ConfirmSheet>

      <Sheet open={!!chargeAction} onClose={() => setChargeAction(null)} title={chargeAction ? tStored(chargeAction.title) : ''}>
        {chargeAction && (
          <div className="space-y-3">
            {BigInt(chargeAction.balance_minor) > 0n && <>
            <p className="text-sm text-hint">{tx('Qoldiq: {amount} so‘m · muddat {date}', { amount: <span className="num text-text">{formatSom(chargeAction.balance_minor)}</span>, date: formatDateDisplay(chargeAction.due_date) })}</p>
            {credit > 0n && <p className="text-sm text-hint">{tx('Balansdan {amount} so‘m yechiladi.', { amount: <span className="num text-accent">{formatSom(String(credit < BigInt(chargeAction.balance_minor) ? credit : BigInt(chargeAction.balance_minor)))}</span> })}</p>}
            {credit > 0n && (
              <Button full loading={payFromCredit.isPending} onClick={() => payFromCredit.mutate(chargeAction.id)}>
                <PiggyBank size={18} aria-hidden="true" />{t('Balansdan to‘lash')}
              </Button>
            )}
            {payFromCredit.isError && <ErrorState error={payFromCredit.error} />}
            <Button full variant="ghost" onClick={() => { writeOffCharge.reset(); setWriteOff(chargeAction); setChargeAction(null) }}>{t('Qarzni kechirish')}</Button>
            </>}
            {undoAction && (
              <>
                <p className="text-sm text-hint">{{
                  write_off: t('{amount} so‘m kechirilgan. Bekor qilinsa, yana qarz bo‘ladi.', { amount: formatSom(chargeAction.written_off_minor ?? '0') }),
                  credit: t('{amount} so‘m balansdan to‘langan. Bekor qilinsa, pul balansga qaytadi.', { amount: formatSom(chargeAction.from_credit_minor ?? '0') }),
                  refund: t('{amount} so‘m qaytarilgan. Bekor qilinsa, pul yana balansda bo‘ladi.', { amount: formatSom(chargeAction.amount_minor) }),
                }[undoAction]}</p>
                <Button full variant="ghost" loading={undoCharge.isPending} onClick={() => undoCharge.mutate({ id: chargeAction.id, action: undoAction })}>
                  <Undo2 size={17} aria-hidden="true" />{{ write_off: t('Kechirishni bekor qilish'), credit: t('Pulni balansga qaytarish'), refund: t('Qaytarishni bekor qilish') }[undoAction]}
                </Button>
                {undoCharge.isError && <ErrorState error={undoCharge.error} />}
              </>
            )}
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={!!writeOff}
        onClose={() => setWriteOff(null)}
        title={t('Qarzni kechirasizmi?')}
        body={writeOff ? t('{title}: {amount} so‘m qarzdan olib tashlanadi va eslatmalar to‘xtaydi. Keyin qaytarish mumkin.', { title: writeOff.title, amount: formatSom(writeOff.balance_minor) }) : undefined}
        confirmLabel={t('Kechirish')}
        loading={writeOffCharge.isPending}
        error={writeOffCharge.error}
        onConfirm={() => writeOff && writeOffCharge.mutate(writeOff.id)}
      />

      <Sheet open={!!invite} onClose={() => setInvite(null)} title={t('Ulash havolasi')}>
        <p className="text-sm text-hint">
          {invite?.role === 'student'
            ? t('Havolani o‘quvchining o‘ziga yuboring. Botda o‘z raqamini tasdiqlagach, hisobini ko‘ra oladi. Ota-ona ulanmagan bo‘lsa, eslatmalar ham unga boradi.')
            : t('Havolani ota-onaga yuboring. Botda o‘z raqamini tasdiqlagach, farzand hisobini ko‘radi va eslatmalar oladi.')}
        </p>
        <Card className="mt-3 break-all bg-bg p-3 text-xs text-hint">{invite?.link}</Card>
        <div className="mt-3 flex gap-2">
          <Button full variant="ghost" onClick={copyLink}>{copied ? t('Nusxalandi') : t('Nusxalash')}</Button>
          <Button full onClick={sendLink}><Send size={17} className="shrink-0" aria-hidden="true" />{t('Yuborish')}</Button>
        </div>
        <p className="mt-3 text-xs text-hint">{t('Telegramda {phone} bilan chat ochiladi. Ochilmasa, havolani nusxalab, SMS orqali yuboring.', { phone: formatPhone(invite?.phone ?? '') })}</p>
      </Sheet>
    </div>
  )
}
