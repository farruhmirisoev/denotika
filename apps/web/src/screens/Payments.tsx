import { useEffect, useMemo, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, CreditCard, Banknote } from 'lucide-react'
import type { Group, Payment, PaymentTotals } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, apiPage, fetchAll, withParams } from '../lib/api.ts'
import { formatSomCompact } from '../lib/money.ts'
import { currentMonth, dayHeading, dayKey, formatInstant, monthRange, shiftMonth, timeOf } from '../lib/format.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { ReverseSheet } from '../features/ReverseSheet.tsx'
import { Avatar, Button, Card, Chip, Empty, ErrorState, Eyebrow, FilterChips, HeroAmount, ListSkeleton, LoadMore, Row, Screen, SearchField, Select, Sheet, Skeleton } from '../ui.tsx'
import { t, tStored, type Key } from '../lib/i18n.ts'

type MethodFilter = 'all' | 'cash' | 'card_transfer' | 'reversed'
const METHOD_LABEL: Record<Payment['method'], Key> = { cash: 'Naqd', card_transfer: 'Karta' }

function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

/** To‘lovlar: every payment the coach has taken, by month, with totals and
 * filters (method, group, name). Filters live in the URL so a student opened
 * from here comes back to the same view. */
export function Payments() {
  const { coachId } = useAuth()
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? currentMonth()
  const allTime = month === 'all'
  const filter = (['cash', 'card_transfer', 'reversed'].includes(params.get('f') ?? '') ? params.get('f') : 'all') as MethodFilter
  const group = params.get('group') ?? ''
  const [search, setSearch] = useState(params.get('q') ?? '')
  const q = useDebounced(search.trim())
  const [selected, setSelected] = useState<Payment | null>(null)
  const [reversing, setReversing] = useState<Payment | null>(null)

  const update = (patch: Record<string, string | null>) => setParams(prev => {
    const next = new URLSearchParams(prev)
    for (const [key, value] of Object.entries(patch)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true })
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) update({ q: q || null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const range = allTime ? null : monthRange(month)
  const filters = {
    from: range?.from, to: range?.to, group_id: group || undefined, q: q || undefined,
    method: filter === 'cash' || filter === 'card_transfer' ? filter : undefined,
  }
  const listParams = { ...filters, status: filter === 'reversed' ? 'reversed' : undefined }
  const key = JSON.stringify(listParams)

  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const totals = useQuery({
    queryKey: ['payment-totals', coachId, JSON.stringify(filters)],
    queryFn: () => api<{ data: PaymentTotals }>('GET', withParams('/payments/totals', filters)),
    placeholderData: previous => previous,
  })
  const list = useInfiniteQuery({
    queryKey: ['payments', coachId, 'all', key],
    queryFn: ({ pageParam }) => apiPage<Payment>(withParams('/payments', listParams), pageParam, 30),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next_cursor ?? null,
  })

  const rows = useMemo(() => list.data?.pages.flatMap(page => page.data) ?? [], [list.data])
  const days = useMemo(() => {
    const out: { key: string; label: string; total: bigint; items: Payment[] }[] = []
    for (const payment of rows) {
      const k = dayKey(payment.received_at)
      let day = out[out.length - 1]
      if (!day || day.key !== k) { day = { key: k, label: dayHeading(payment.received_at), total: 0n, items: [] }; out.push(day) }
      day.items.push(payment)
      if (!payment.reversed_at) day.total += BigInt(payment.amount_minor)
    }
    return out
  }, [rows])

  const sums = totals.data?.data
  const cash = BigInt(sums?.cash_minor ?? '0')
  const card = BigInt(sums?.card_minor ?? '0')
  const sum = cash + card
  const cashShare = sum > 0n ? Number((cash * 1000n) / sum) / 1000 : 0
  const atCurrent = month >= currentMonth()
  const groupOptions = groups.data?.data ?? []
  const filtered = !!(q || group || filter !== 'all')

  return (
    <Screen title={t('To‘lovlar')}>
      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={t('Oldingi oy')}
            onClick={() => { haptic('selection'); update({ month: shiftMonth(allTime ? currentMonth() : month, allTime ? 0 : -1) }) }}
            className="press flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong bg-surface"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <div className="min-w-0 text-center">
            <p className="display text-lg leading-none">{range ? range.label : t('Barcha vaqt')}</p>
            <button
              type="button"
              onClick={() => { haptic('selection'); update({ month: allTime ? null : 'all' }) }}
              className="mt-1.5 text-xs font-semibold text-hint underline-offset-2 hover:underline"
            >
              {allTime ? t('Shu oyga qaytish') : t('Barcha vaqt')}
            </button>
          </div>
          <button
            type="button"
            aria-label={t('Keyingi oy')}
            disabled={allTime || atCurrent}
            onClick={() => { haptic('selection'); update({ month: shiftMonth(month, 1) }) }}
            className="press flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong bg-surface disabled:opacity-30"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>

        <div>
          <Eyebrow>{filtered ? t('Tanlangan to‘lovlar') : t('Jami tushum')}</Eyebrow>
          <div className="mt-1.5">
            {totals.isPending ? <Skeleton className="h-10 w-48" /> : totals.isError ? <p className="text-sm text-hint">{t('Jami summani yuklab bo‘lmadi')}</p> : <HeroAmount minor={sums?.total_minor ?? '0'} tone="accent" />}
          </div>
          <p className="mt-1.5 text-sm text-hint">
            {sums ? t('{n} ta to‘lov', { n: sums.count }) : ' '}
            {sums && sums.reversed_count > 0 && filter !== 'reversed' && (
              <button type="button" onClick={() => { haptic('selection'); update({ f: 'reversed' }) }} className="ml-2 font-semibold text-danger">
                · {t('{n} ta bekor qilingan', { n: sums.reversed_count })}
              </button>
            )}
          </p>
        </div>

        {sum > 0n && (
          <div className="space-y-2">
            <div className="flex h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
              <div className="bar-fill h-full bg-accent" style={{ width: `${cashShare * 100}%` }} />
              <div className="h-full flex-1 bg-[#5a626e]" />
            </div>
            <div className="flex justify-between gap-2 text-xs text-hint">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent" />{t('Naqd')} <b className="num font-semibold text-text">{formatSomCompact(sums!.cash_minor)}</b></span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#5a626e]" />{t('Karta')} <b className="num font-semibold text-text">{formatSomCompact(sums!.card_minor)}</b></span>
            </div>
          </div>
        )}
      </Card>

      <div className="space-y-3">
        <SearchField value={search} onChange={setSearch} placeholder={t('O‘quvchi ismi')} />
        <FilterChips
          label={t('To‘lov turi')}
          value={filter}
          onChange={value => update({ f: value === 'all' ? null : value })}
          options={[{ id: 'all', label: t('Hammasi') }, { id: 'cash', label: t('Naqd') }, { id: 'card_transfer', label: t('Karta') }, { id: 'reversed', label: t('Bekor qilingan|many') }]}
        />
        {groupOptions.length > 0 && (
          <Select
            value={group}
            onChange={value => update({ group: value || null })}
            title={t('Guruh')}
            placeholder={t('Barcha guruhlar')}
            options={[{ value: '', label: t('Barcha guruhlar') }, ...groupOptions.map(g => ({ value: g.id, label: g.name }))]}
          />
        )}
      </div>

      {list.isPending ? <ListSkeleton rows={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : rows.length === 0 ? (
        <Empty
          title={filtered ? t('Hech narsa topilmadi') : allTime ? t('Hali to‘lov yo‘q') : t('Bu oyda to‘lov yo‘q')}
          hint={filtered ? t('Filtrlarni o‘zgartirib ko‘ring.') : t('To‘lovni o‘quvchi sahifasida «To‘lov olish» orqali qabul qiling.')}
          action={filtered ? <Button variant="ghost" onClick={() => { setSearch(''); update({ f: null, group: null, q: null }) }}>{t('Filtrlarni tozalash')}</Button> : undefined}
        />
      ) : (
        <div className="space-y-4">
          {days.map(day => (
            <section key={day.key} className="space-y-2">
              <div className="flex items-baseline justify-between px-1">
                <Eyebrow>{day.label}</Eyebrow>
                {day.total > 0n && <span className="num text-xs text-hint">+{formatSom(day.total.toString())}</span>}
              </div>
              {day.items.map(payment => (
                <button key={payment.id} type="button" onClick={() => { haptic('light'); setSelected(payment) }} className="press block w-full text-left">
                  <Card className="flex items-center gap-3 px-3 py-2.5">
                    <Avatar name={payment.full_name} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{payment.full_name}</p>
                      <p className="truncate text-xs text-hint">{payment.titles || (BigInt(payment.credit_minor ?? '0') > 0n ? t('Oldindan · balansga') : t(METHOD_LABEL[payment.method]))}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`num text-[0.95rem] ${payment.reversed_at ? 'text-hint line-through' : 'text-accent'}`}>+{formatSom(payment.amount_minor)}</p>
                      <p className="flex items-center justify-end gap-1 text-[0.7rem] text-hint">
                        {payment.method === 'cash' ? <Banknote size={12} aria-hidden="true" /> : <CreditCard size={12} aria-hidden="true" />}
                        {payment.reversed_at ? t('Bekor qilingan') : timeOf(payment.received_at)}
                      </p>
                    </div>
                  </Card>
                </button>
              ))}
            </section>
          ))}
          <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
        </div>
      )}

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={t('To‘lov')}>
        {selected && (
          <div className="space-y-4">
            <div>
              <p className={`num text-[2rem] leading-none ${selected.reversed_at ? 'text-hint line-through' : 'text-accent'}`}>+{formatSom(selected.amount_minor)} <span className="text-base text-hint no-underline">{t('so‘m')}</span></p>
              <div className="mt-2">{selected.reversed_at ? <Chip tone="danger">{t('Bekor qilingan')}</Chip> : <Chip tone="success">{t('Qabul qilingan')}</Chip>}</div>
            </div>
            <div className="divide-y divide-border rounded-2xl border border-border-strong bg-bg px-3.5 py-1">
              <Row label={t('O‘quvchi')} value={selected.full_name} />
              <Row label={t('Sana')} value={formatInstant(selected.received_at, true)} />
              <Row label={t('Usul')} value={selected.method === 'cash' ? t('Naqd') : t('Karta o‘tkazmasi')} />
              {selected.titles && <Row label={t('Nima uchun')} value={<span className="block max-w-[12rem] text-right">{selected.titles}</span>} />}
              {selected.reversed_at && <Row label={t('Bekor qilingan')} value={formatInstant(selected.reversed_at, true)} tone="danger" />}
              {selected.reversal_reason && <Row label={t('Sabab')} value={<span className="block max-w-[12rem] text-right">{tStored(selected.reversal_reason)}</span>} />}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link to={`/app/students/${selected.student_id}`} className="btn btn-ghost w-full" onClick={() => setSelected(null)}>{t('Profil')}</Link>
              {!selected.reversed_at
                ? <Button variant="danger" full onClick={() => { setReversing(selected); setSelected(null) }}>{t('Bekor qilish')}</Button>
                : <Button variant="ghost" full onClick={() => setSelected(null)}>{t('Yopish')}</Button>}
            </div>
          </div>
        )}
      </Sheet>
      <ReverseSheet payment={reversing} onClose={() => setReversing(null)} />
    </Screen>
  )
}
