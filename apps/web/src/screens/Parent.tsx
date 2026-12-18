import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { Charge, Payment, Student } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useRealtimeSync } from '../lib/realtime.ts'
import { formatSom } from '@denotika/contracts/money'
import { Avatar, Button, Card, DetailSkeleton, Empty, ErrorState, Eyebrow, HeroAmount, ListSkeleton, Money, PaymentStatus, Screen, SectionTitle } from '../ui.tsx'
import { formatDateDisplay, formatInstant } from '../lib/format.ts'
import { haptic } from '../lib/telegram.ts'
import { ParentAttendance } from '../features/ParentAttendance.tsx'
import { language, t, tStored, tx } from '../lib/i18n.ts'
import { useAuth } from '../session.tsx'
import { LanguageField } from '../features/LanguageField.tsx'

// A linked parent does not need the app: payment and attendance messages
// arrive in the bot chat. Opening the app shows who they are linked to and,
// one tap away, the read-only balance and attendance view.
export function ParentHome() {
  const [details, setDetails] = useState(false)
  const { chooseLanguage } = useAuth()
  const changeLanguage = useMutation({ mutationFn: chooseLanguage })
  const children = useQuery({ queryKey: ['parent-children'], queryFn: () => api<{ data: Student[] }>('GET', '/parent/me') })
  if (details) return <ParentView />
  if (children.isPending) return <DetailSkeleton />
  if (children.isError) return <Screen title={t('Ulandingiz')}><ErrorState error={children.error} onRetry={() => void children.refetch()} /></Screen>
  const kids = children.data?.data ?? []
  return (
    <Screen title={t('Ulandingiz')} subtitle={t('Xabarlar Telegram\'dagi bot chatiga keladi')}>
      <Card className="space-y-4 p-5">
        <div className="space-y-2.5">
          {kids.map(kid => (
            <div key={kid.id} className="flex items-center gap-3">
              <Avatar name={kid.full_name} size={40} />
              <div className="min-w-0">
                <p className="truncate font-semibold">{kid.full_name}</p>
                <p className="truncate text-xs text-hint">{kid.group_name || t('Ota-ona sifatida ulangan')}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-sm text-hint">{t('To‘lov eslatmalari va davomat xabarlari shu bot orqali keladi. Ilovani ochish shart emas.')}</p>
        <Button variant="ghost" full onClick={() => { haptic('selection'); setDetails(true) }}>{t('Hisob va davomatni ko‘rish')}</Button>
      </Card>
      <LanguageField value={language()} onChange={next => changeLanguage.mutate(next)} />
      {changeLanguage.isError && <ErrorState error={changeLanguage.error} />}
    </Screen>
  )
}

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

  if (children.isPending) return <DetailSkeleton />
  if (children.isError) return <Screen title={t('Farzandim')}><ErrorState error={children.error} onRetry={() => void children.refetch()} /></Screen>
  const kids = children.data?.data ?? []
  if (kids.length === 0) return <Screen title={t('Farzandim')}><Empty title={t('Bog‘langan o‘quvchi yo‘q')} hint={t('Murabbiy taklifini kuting yoki qabul qiling.')} /></Screen>

  const child = kids.find(k => k.id === active) ?? kids[0]
  const openCharges = (charges.data?.data ?? []).filter(c => BigInt(c.balance_minor) > 0n)

  return (
    <Screen title={t('Farzandim')} subtitle={t('Faqat ko‘rish rejimi')}>
      {kids.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {kids.map(kid => (
            <button key={kid.id} type="button" aria-pressed={kid.id === child.id} onClick={() => { haptic('selection'); setSelected(kid.id) }} className={`press min-h-10 shrink-0 rounded-full border px-3.5 text-[0.82rem] font-semibold ${kid.id === child.id ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}>
              {kid.full_name}
            </button>
          ))}
        </div>
      )}

      <Card className="space-y-3.5 p-5">
        <div className="flex items-center gap-3">
          <Avatar name={child.full_name} size={44} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{child.full_name}</p>
            <p className="truncate text-xs text-hint">{[child.group_name, child.plan_name].filter(Boolean).join(' · ') || '—'}</p>
          </div>
        </div>
        <Eyebrow>{t('Jami qarz')}</Eyebrow>
        <HeroAmount minor={child.balance_minor} tone={BigInt(child.balance_minor) > 0n ? 'danger' : 'accent'} />
        <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
          <div className="rounded-xl bg-surface px-3 py-2.5">{t('Muddati o‘tgan')}<p className="mt-0.5 text-sm font-semibold text-text">{formatSom(child.overdue_minor)}</p></div>
          <div className="rounded-xl bg-surface px-3 py-2.5">{t('Keyingi to‘lov')}<p className="mt-0.5 text-sm font-semibold text-text">{child.next_due ? formatDateDisplay(child.next_due) : '—'}</p></div>
        </div>
        {BigInt(child.credit_minor ?? '0') > 0n && (
          <p className="rounded-xl bg-accent/8 px-3 py-2.5 text-xs text-hint">{tx('Oldindan to‘langan: {amount} so‘m · keyingi oylar shundan to‘lanadi', { amount: <span className="num text-sm text-accent">{formatSom(child.credit_minor ?? '0')}</span> })}</p>
        )}
      </Card>

      <ParentAttendance key={child.id} studentId={child.id} />

      <section>
        <SectionTitle>{t('To‘lanmagan hisoblar')}</SectionTitle>
        {charges.isPending ? <ListSkeleton rows={2} avatar={false} /> : charges.isError ? <ErrorState error={charges.error} onRetry={() => void charges.refetch()} /> : openCharges.length === 0 ? <Empty title={t('Qarz yo‘q')} hint={t('Barcha to‘lovlar amalga oshirilgan.')} /> : (
          <div className="space-y-2">
            {openCharges.map(charge => (
              <Card key={charge.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{tStored(charge.title)}</p>
                  <p className="text-xs text-hint">{t('Muddat')}: {formatDateDisplay(charge.due_date)}</p>
                </div>
                <span className="num shrink-0 text-[0.95rem] text-danger">{formatSom(charge.balance_minor)}</span>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>{t('To‘lov tarixi')}</SectionTitle>
        {payments.isPending ? <ListSkeleton rows={2} avatar={false} /> : payments.isError ? <ErrorState error={payments.error} onRetry={() => void payments.refetch()} /> : (payments.data?.data ?? []).length === 0 ? <Empty title={t('To‘lovlar yo‘q')} /> : (
          <div className="space-y-2">
            {payments.data?.data.map(payment => (
              <Card key={payment.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Money value={payment.amount_minor} className="font-semibold" />
                  <p className="text-xs text-hint">{formatInstant(payment.received_at)}</p>
                </div>
                <PaymentStatus reversed={!!payment.reversed_at} />
              </Card>
            ))}
          </div>
        )}
      </section>
    </Screen>
  )
}
