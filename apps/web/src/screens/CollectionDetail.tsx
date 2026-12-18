import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Archive, ArchiveRestore, BellRing, ChevronRight } from 'lucide-react'
import type { Charge, Collection, Student } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, Chip, ConfirmSheet, DetailSkeleton, Empty, ErrorState, Eyebrow, HeroAmount, IconButton, Progress, Screen, SectionTitle } from '../ui.tsx'
import { COLLECTION_KINDS, formatDateDisplay, formatInstant, todayISO } from '../lib/format.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { getsMessages } from '../lib/students.ts'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { t } from '../lib/i18n.ts'

type CollectionPayment = { student_id: string; payment_id: string; amount_minor: string; method: 'cash' | 'card_transfer'; received_at: string; reversed_at: string | null }
type Filter = 'all' | 'unpaid' | 'paid'
type Member = { charge: Charge; status: 'paid' | 'partial' | 'unpaid'; paidAt: string | null; linked: boolean }

export function CollectionDetail() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/collections')
  const [filter, setFilter] = useState<Filter>('all')
  const [sent, setSent] = useState<{ queued: number; skipped: number } | null>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const navigate = useNavigate()

  const collection = useQuery({ queryKey: ['collection', coachId, id], queryFn: () => api<{ data: Collection }>('GET', `/collections/${id}`) })
  const charges = useQuery({ queryKey: ['charges', coachId, 'collection', id], queryFn: () => fetchAll<Charge>(`/charges?collection_id=${id}`) })
  const payments = useQuery({ queryKey: ['payments', coachId, 'collection', id], queryFn: () => api<{ data: CollectionPayment[] }>('GET', `/collections/${id}/payments`) })
  const students = useQuery({ queryKey: ['students', coachId], queryFn: () => fetchAll<Student>('/students') })

  const members = useMemo<Member[]>(() => {
    const linked = new Map((students.data?.data ?? []).map(s => [s.id, getsMessages(s)]))
    const lastPaid = new Map<string, string>()
    for (const p of payments.data?.data ?? []) {
      if (p.reversed_at) continue
      const prev = lastPaid.get(p.student_id)
      if (!prev || p.received_at > prev) lastPaid.set(p.student_id, p.received_at)
    }
    const order = { unpaid: 0, partial: 1, paid: 2 }
    return (charges.data?.data ?? []).map(charge => {
      const balance = BigInt(charge.balance_minor)
      const status: Member['status'] = balance <= 0n ? 'paid' : balance < BigInt(charge.amount_minor) ? 'partial' : 'unpaid'
      return { charge, status, paidAt: lastPaid.get(charge.student_id) ?? null, linked: linked.get(charge.student_id) ?? false }
    }).sort((a, b) => order[a.status] - order[b.status] || (a.charge.full_name ?? '').localeCompare(b.charge.full_name ?? ''))
  }, [charges.data, payments.data, students.data])

  const remind = useMutation({
    mutationFn: () => api<{ queued: number }>('POST', `/collections/${id}/reminders`, {}, idemKey()),
    onSuccess: result => {
      haptic('success')
      const unpaid = members.filter(m => m.status !== 'paid').length
      setSent({ queued: result.queued, skipped: Math.max(unpaid - result.queued, 0) })
      void queryClient.invalidateQueries({ queryKey: ['reminders', coachId] })
    },
    onError: () => haptic('error'),
  })

  const archive = useMutation({
    mutationFn: (archived: boolean) => api('PATCH', `/collections/${id}`, { archived }),
    onSuccess: () => {
      haptic('success'); setConfirmArchive(false)
      void queryClient.invalidateQueries({ queryKey: ['collection', coachId, id] })
      void queryClient.invalidateQueries({ queryKey: ['collections', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
    },
    onError: () => haptic('error'),
  })

  const cancel = useMutation({
    mutationFn: () => api('DELETE', `/collections/${id}`),
    onSuccess: () => { haptic('success'); void navigate('/app/collections', { replace: true }); invalidateMoney(queryClient, coachId) },
    onError: () => haptic('error'),
  })

  if (collection.isPending || charges.isPending) return <DetailSkeleton />
  if (collection.isError) return <Screen title={t('Yig‘im')}><ErrorState error={collection.error} onRetry={() => void collection.refetch()} /></Screen>
  const data = collection.data.data
  const total = BigInt(data.total_minor)
  const collected = BigInt(data.collected_minor)
  const remaining = total - collected
  const overdue = data.due_date < todayISO()
  const unpaid = members.filter(m => m.status !== 'paid')
  const unpaidCount = unpaid.length
  const unlinkedUnpaid = unpaid.filter(m => !m.linked).length
  const visible = members.filter(m => filter === 'all' || (filter === 'paid' ? m.status === 'paid' : m.status !== 'paid'))
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: t('Hammasi'), count: members.length },
    { id: 'unpaid', label: t('To‘lamagan'), count: unpaid.length },
    { id: 'paid', label: t('To‘lagan'), count: members.length - unpaid.length },
  ]

  return (
    <Screen
      title={data.title}
      subtitle={`${COLLECTION_KINDS[data.kind] ?? t('Boshqa')} · ${t('har biridan {amount} so‘m', { amount: formatSom(data.amount_minor) })}`}
      action={data.archived_at ? undefined : <IconButton label={t('Arxivlash')} tone="ghost" onClick={() => setConfirmArchive(true)}><Archive size={20} /></IconButton>}
    >
      {data.archived_at && (
        <Card className="space-y-3 px-3.5 py-3.5">
          <div className="flex items-start gap-3">
            <Archive size={18} className="mt-0.5 shrink-0 text-hint" aria-hidden="true" />
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{t('Arxivda')} · {formatInstant(data.archived_at)}</p>
              <p className="text-xs text-hint">{t('Avtomatik eslatmalar yuborilmaydi.')}</p>
            </div>
          </div>
          <Button full variant="ghost" loading={archive.isPending} onClick={() => archive.mutate(false)}><ArchiveRestore size={16} aria-hidden="true" />{t('Arxivdan qaytarish')}</Button>
        </Card>
      )}
      <ConfirmSheet
        open={confirmArchive}
        title={t('Yig‘imni arxivlaysizmi?')}
        body={unpaidCount > 0
          ? t('{n} ta o‘quvchi hali to‘lamagan. Ularning qarzi hisobida qoladi, lekin bot bu yig‘im bo‘yicha eslatma yubormaydi. Istalgan vaqt arxivdan qaytarish mumkin.', { n: unpaidCount })
          : t('Yig‘im ro‘yxatdan arxivga o‘tadi. Istalgan vaqt qaytarish mumkin.')}
        confirmLabel={t('Arxivlash')}
        loading={archive.isPending}
        error={archive.error}
        onConfirm={() => archive.mutate(true)}
        onClose={() => setConfirmArchive(false)}
      />
      <Card className="space-y-3.5 p-5">
        <div className="flex items-center justify-between gap-2">
          <Eyebrow>{t('Yig‘ildi')}</Eyebrow>
          {unpaid.length === 0 && members.length > 0
            ? <Chip tone="success">{t('To‘liq yig‘ildi')}</Chip>
            : overdue ? <Chip tone="danger">{t('Muddat o‘tdi')}</Chip> : <Chip>{t('{date} gacha', { date: formatDateDisplay(data.due_date) })}</Chip>}
        </div>
        <HeroAmount minor={data.collected_minor} tone="accent" />
        <Progress value={total > 0n ? Number((collected * 1000n) / total) / 1000 : 0} />
        <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
          <div className="rounded-xl bg-surface px-3 py-2.5">{t('To‘lagan')}<p className="mt-0.5 text-sm font-semibold text-text">{data.paid_count} / {data.student_count}</p></div>
          <div className="rounded-xl bg-surface px-3 py-2.5">{t('Qoldi')}<p className={`mt-0.5 text-sm font-semibold ${remaining > 0n ? 'text-danger' : 'text-text'}`}>{formatSom(String(remaining))} {t('so‘m')}</p></div>
        </div>
      </Card>

      {unpaid.length > 0 && !data.archived_at && (
        <div className="space-y-2">
          <Button full variant="ghost" loading={remind.isPending} onClick={() => { setSent(null); remind.mutate() }}>
            <BellRing size={18} aria-hidden="true" />{t('To‘lamaganlarga eslatma ({count})', { count: unpaid.length })}
          </Button>
          {sent && (
            <p className="px-1 text-xs text-hint" role="status">
              {sent.queued > 0 ? t('{n} ta eslatma yuborishga qo‘yildi.', { n: sent.queued }) : t('Hech kimga yuborilmadi.')}
              {sent.skipped > 0 ? ` ${t('{n} tasining ota-onasi botga ulanmagan yoki bugun eslatma olgan.', { n: sent.skipped })}` : ''}
            </p>
          )}
          {remind.isError ? <ErrorState error={remind.error} /> : null}
          {!sent && unlinkedUnpaid > 0 && (
            <p className="px-1 text-xs text-hint">{t('{n} ta o‘quvchining ota-onasi ulanmagan — ularga eslatma bormaydi.', { n: unlinkedUnpaid })}</p>
          )}
        </div>
      )}

      <section>
        <SectionTitle>{t('Ishtirokchilar')}</SectionTitle>
        <div className="mb-3 flex gap-2 overflow-x-auto" role="tablist" aria-label={t('Holat bo‘yicha')}>
          {filters.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={f.id === filter}
              onClick={() => { haptic('selection'); setFilter(f.id) }}
              className={`press min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[0.82rem] font-semibold transition-colors ${f.id === filter ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}
            >
              {f.label}<span className="ml-1.5 opacity-60">{f.count}</span>
            </button>
          ))}
        </div>
        {charges.isError ? <ErrorState error={charges.error} onRetry={() => void charges.refetch()} /> : visible.length === 0 ? (
          <Empty title={filter === 'paid' ? t('Hali hech kim to‘lamagan') : t('Hamma to‘lagan')} />
        ) : (
          <div className="space-y-2">
            {visible.map(({ charge, status, paidAt, linked }) => (
              <Link key={charge.id} to={`/app/students/${charge.student_id}`} className="press block">
                <Card className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={charge.full_name ?? '?'} size={40} status={status === 'paid' ? 'paid' : 'debt'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{charge.full_name}</p>
                    <p className="truncate text-xs text-hint">
                      {status === 'paid'
                        ? `${t('To‘ladi')}${paidAt ? ` · ${formatInstant(paidAt)}` : ''}`
                        : status === 'partial'
                          ? t('Qisman · {amount} so‘m qoldi', { amount: formatSom(charge.balance_minor) })
                          : linked ? t('Kutilmoqda') : t('Kutilmoqda · ota-ona ulanmagan')}
                    </p>
                  </div>
                  {status === 'paid'
                    ? <span className="shrink-0 text-xs font-semibold text-success">{t('To‘langan')}</span>
                    : <span className="num shrink-0 text-[0.95rem] text-danger">−{formatSom(charge.balance_minor)}</span>}
                  <ChevronRight size={16} className="shrink-0 text-hint" aria-hidden="true" />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      {collected === 0n && (
        <Button full variant="ghost" onClick={() => { cancel.reset(); setConfirmCancel(true) }}>{t('Yig‘imni bekor qilish')}</Button>
      )}
      <ConfirmSheet
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title={t('Yig‘imni bekor qilasizmi?')}
        body={t('Hali hech kim to‘lamagan. Yig‘im va undagi hamma qarzlar o‘chadi. Buni qaytarib bo‘lmaydi.')}
        confirmLabel={t('Bekor qilish')}
        loading={cancel.isPending}
        error={cancel.error}
        onConfirm={() => cancel.mutate()}
      />
    </Screen>
  )
}
