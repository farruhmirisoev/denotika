import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { parseSom, subscriptionInput, subscriptionPatchInput, type Plan, type Student, type Subscription } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { somInputValue, todayISO } from '../lib/format.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ConfirmSheet, DatePicker, Empty, ErrorState, Eyebrow, Field, Input, ListSkeleton, Money, Select, Sheet } from '../ui.tsx'
import { t } from '../lib/i18n.ts'

/** The student's monthly plan and price: add, change or remove. */
export function StudentPlan({ student }: { student: Student }) {
  const [open, setOpen] = useState(false)
  const has = !!student.monthly_minor
  return (
    <>
      <Card className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow>{t('Oylik to‘lov')}</Eyebrow>
          {has
            ? <p className="mt-0.5 truncate text-sm font-semibold">{student.plan_name ? `${student.plan_name} · ` : ''}<Money value={student.monthly_minor!} /></p>
            : <p className="mt-0.5 text-sm text-hint">{t('Reja tanlanmagan — oylik yozilmaydi')}</p>}
        </div>
        {has
          ? <button type="button" aria-label={t('Reja va narxni o‘zgartirish')} onClick={() => { haptic('light'); setOpen(true) }} className="press flex h-11 w-11 flex-none items-center justify-center rounded-2xl border border-border-strong bg-surface"><Pencil size={17} aria-hidden="true" /></button>
          : <Button variant="ghost" onClick={() => setOpen(true)}>{t('Reja tanlash')}</Button>}
      </Card>
      <Sheet open={open} onClose={() => setOpen(false)} title={has ? t('Reja va narx') : t('Reja tanlash')}>
        {open && <PlanForm student={student} onDone={() => setOpen(false)} />}
      </Sheet>
    </>
  )
}

function PlanForm({ student, onDone }: { student: Student; onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const subscription = useQuery({
    queryKey: ['subscription', coachId, student.id],
    queryFn: () => api<{ data: Subscription[] }>('GET', `/subscriptions?student_id=${student.id}`),
    // Another phone may have changed it: always start from the server's copy.
    staleTime: 0, gcTime: 0,
  })
  const current = subscription.data?.data[0]
  const [draft, setDraft] = useState<{ plan?: string; price?: string }>({})
  const [startsOn, setStartsOn] = useState(todayISO())
  const [unpaidToo, setUnpaidToo] = useState(false)
  const [removing, setRemoving] = useState(false)

  const done = () => { haptic('success'); invalidateMoney(queryClient, coachId); onDone() }
  const options = plans.data?.data ?? []
  const plan = draft.plan ?? current?.plan_id ?? ''
  const price = draft.price ?? (current ? somInputValue(current.amount_minor) : '')
  const save = useMutation({
    mutationFn: () => {
      const amount = (() => { try { return parseSom(price.trim()) } catch { throw new Error(t('Summani to‘g‘ri kiriting (masalan, 450000).')) } })()
      if (current) {
        return api('PATCH', `/subscriptions/${current.id}`, subscriptionPatchInput.parse({ amount_minor: amount, ...(plan !== current.plan_id ? { plan_id: plan } : {}), ...(unpaidToo ? { reprice_unpaid: true } : {}) }))
      }
      return api('POST', '/subscriptions', subscriptionInput.parse({ student_id: student.id, plan_id: plan, amount_minor: amount, starts_on: startsOn }), idemKey())
    },
    onSuccess: done,
    onError: () => haptic('error'),
  })
  const remove = useMutation({
    mutationFn: () => api('POST', `/subscriptions/${current!.id}/archive`, {}, idemKey()),
    onSuccess: done,
    onError: () => haptic('error'),
  })

  if (plans.isPending || subscription.isPending) return <ListSkeleton rows={2} avatar={false} />
  if (plans.isError || subscription.isError) return <ErrorState error={plans.error ?? subscription.error} onRetry={() => { void plans.refetch(); void subscription.refetch() }} />
  if (!current && options.length === 0) {
    return <Empty title={t('Rejalar yo‘q')} hint={t('Avval oylik narxni kiriting, keyin o‘quvchiga biriktiring.')} action={<Link to="/app/plans" className="press font-semibold text-accent underline">{t('Reja yaratish')}</Link>} />
  }
  // A removed plan can still be the student's own: keep it in the list.
  const choices = options.map(item => ({ value: item.id, label: item.name }))
  if (current && !choices.some(item => item.value === current.plan_id)) choices.unshift({ value: current.plan_id, label: student.plan_name ?? '—' })

  return (
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); save.mutate() }}>
      <Field label={t('Reja')}>
        <Select value={plan} title={t('Reja')} placeholder={t('Tanlang…')} options={choices}
          onChange={value => { const picked = options.find(item => item.id === value); setDraft({ plan: value, price: picked ? somInputValue(picked.amount_minor) : price }) }} />
      </Field>
      <Field label={t('Narxi (so‘m)')} hint={current ? t('Yangi narx keyingi oydan boshlanadi.') : undefined}>
        <Input inputMode="decimal" value={price} onChange={e => setDraft(prev => ({ ...prev, price: e.target.value }))} placeholder="450000" />
      </Field>
      {current ? (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5 flex-none accent-accent" checked={unpaidToo} onChange={event => setUnpaidToo(event.target.checked)} />
          {t('To‘lanmagan oylar ham shu narxda bo‘lsin')}
        </label>
      ) : (
        <Field label={t('Qachondan')} hint={t('Birinchi oy shu kundan yoziladi.')}><DatePicker value={startsOn} onChange={setStartsOn} title={t('Qachondan')} /></Field>
      )}
      {save.isError ? <ErrorState error={save.error} /> : null}
      <Button type="submit" full loading={save.isPending} disabled={!plan || !price.trim() || !startsOn}>{t('Saqlash')}</Button>
      {current && <Button type="button" full variant="ghost" onClick={() => { remove.reset(); setRemoving(true) }}>{t('Rejani olib tashlash')}</Button>}
      <ConfirmSheet open={removing} onClose={() => setRemoving(false)} title={t('Rejani olib tashlaysizmi?')}
        body={t('Yangi oylar yozilmaydi. Yozilgan hisoblar va to‘lovlar qoladi.')} confirmLabel={t('Olib tashlash')}
        loading={remove.isPending} error={remove.error} onConfirm={() => remove.mutate()} />
    </form>
  )
}
