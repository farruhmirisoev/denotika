import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChevronRight, Plus } from 'lucide-react'
import type { Collection, Group } from '@denotika/contracts'
import { collectionInput, parseSom } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, DatePicker, Empty, ErrorState, Eyebrow, Field, FilterChips, IconButton, Input, ListSkeleton, Progress, Screen, Segmented, Select, Sheet } from '../ui.tsx'
import { COLLECTION_KINDS, formatDateDisplay } from '../lib/format.ts'
import { formatSomCompact } from '../lib/money.ts'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { t } from '../lib/i18n.ts'

// One-off tournament/exam collections. Creating a collection deterministically
// locks a charge per audience member; reminders can be pushed to all members.
function CreateCollection({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'tournament' | 'exam' | 'other'>('tournament')
  const [amount, setAmount] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [audience, setAudience] = useState<'all' | 'group'>('all')
  const [groupId, setGroupId] = useState('')
  const [error, setError] = useState<unknown>(null)

  const create = useMutation({
    mutationFn: () => {
      const scope = audience === 'group'
        ? { type: 'group' as const, group_id: groupId }
        : { type: 'all' as const }
      const amountMinor = (() => { try { return parseSom(amount.trim()) } catch { throw new Error(t('Summani to‘g‘ri kiriting (masalan, 200000)')) } })()
      const parsed = collectionInput.safeParse({
        title: title.trim(), kind, amount_minor: amountMinor, due_date: dueDate, audience: scope,
      })
      if (!parsed.success) throw new Error(t('Nomi, summa va muddatni to‘ldiring'))
      return api('POST', '/collections', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success')
      void queryClient.invalidateQueries({ queryKey: ['collections', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
      onDone()
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); setError(null); create.mutate() }}>
      <Field label={t('Nomi')}><Input value={title} onChange={e => setTitle(e.target.value)} placeholder={t('Respublika turniri')} /></Field>
      <Field label={t('Turi')}>
        <Segmented label={t('Turi')} value={kind} onChange={setKind}
          options={[{ value: 'tournament', label: t('Turnir') }, { value: 'exam', label: t('Imtihon') }, { value: 'other', label: t('Boshqa') }]} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Har biridan (so‘m)')}><Input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} placeholder="200000" /></Field>
        <Field label={t('Muddat')}><DatePicker value={dueDate} onChange={setDueDate} title={t('Muddat')} /></Field>
      </div>
      <Field label={t('Kimlar uchun')}>
        <Segmented label={t('Kimlar uchun')} value={audience} onChange={setAudience}
          options={[{ value: 'all', label: t('Hammaga') }, { value: 'group', label: t('Guruhga') }]} />
      </Field>
      {audience === 'group' && (
        <Field label={t('Guruh')}>
          <Select value={groupId} onChange={setGroupId} title={t('Guruh')} placeholder={t('Tanlang…')}
            options={(groups.data?.data ?? []).map(group => ({ value: group.id, label: `${group.name} · ${group.student_count ?? 0}` }))} />
        </Field>
      )}
      <p className="text-xs text-hint">{t('Har bir o‘quvchiga alohida hisob ochiladi. Ulangan ota-onalarga bot orqali xabar boradi.')}</p>
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" full loading={create.isPending} disabled={!title.trim() || !amount.trim() || !dueDate || (audience === 'group' && !groupId)}>{t('Yaratish')}</Button>
    </form>
  )
}

export function Collections() {
  useBack('/app/more')
  const { coachId } = useAuth()
  const [adding, setAdding] = useState(false)
  const [tab, setTab] = useState<'open' | 'done' | 'archived'>('open')
  const list = useQuery({ queryKey: ['collections', coachId], queryFn: () => fetchAll<Collection>('/collections') })
  const items = list.data?.data ?? []
  const isDone = (c: Collection) => c.student_count > 0 && c.paid_count >= c.student_count
  const groups = {
    open: items.filter(c => !c.archived_at && !isDone(c)),
    done: items.filter(c => !c.archived_at && isDone(c)),
    archived: items.filter(c => !!c.archived_at),
  }
  const open = groups.open
  const shown = groups[tab]
  const EMPTY = {
    open: { title: t('Faol yig‘im yo‘q'), hint: t('Hamma yig‘imlar to‘liq yig‘ilgan yoki arxivda.') },
    done: { title: t('Yakunlangan yig‘im yo‘q'), hint: t('To‘liq yig‘ilgan yig‘imlar shu yerda turadi.') },
    archived: { title: t('Arxiv bo‘sh'), hint: t('Keraksiz yig‘imni uning sahifasidan arxivlashingiz mumkin.') },
  }[tab]

  return (
    <Screen
      title={t('Yig‘imlar')}
      subtitle={list.data ? t('{all} ta · {active} faol', { all: items.length - groups.archived.length, active: open.length }) : t('Turnir va imtihon to‘lovlari')}
      action={<IconButton label={t('Yig‘im qo‘shish')} onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}
    >
      <Sheet open={adding} onClose={() => setAdding(false)} title={t('Yangi yig‘im')}>
        <CreateCollection onDone={() => setAdding(false)} />
      </Sheet>
      {list.isPending ? <ListSkeleton rows={3} avatar={false} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.data && items.length === 0 ? (
        <Empty title={t('Yig‘imlar yo‘q')} hint={t('Turnir, imtihon yoki forma uchun bir martalik to‘lov yarating.')} action={<Button onClick={() => setAdding(true)}>{t('Yaratish')}</Button>} />
      ) : list.data && (
        <div className="space-y-3">
        <FilterChips label={t('Yig‘imlar holati')} value={tab} onChange={setTab} options={[
          { id: 'open', label: t('Faol|many'), count: groups.open.length },
          { id: 'done', label: t('Yakunlangan'), count: groups.done.length },
          { id: 'archived', label: t('Arxiv'), count: groups.archived.length },
        ]} />
        {shown.length === 0 ? <Empty title={EMPTY.title} hint={EMPTY.hint} /> : (
        <div className="space-y-2">
          {shown.map(collection => {
            const total = BigInt(collection.total_minor)
            const collected = BigInt(collection.collected_minor)
            const done = isDone(collection)
            return (
              <Link key={collection.id} to={`/app/collections/${collection.id}`} className="press block">
                <Card className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{collection.title}</p>
                      <p className="text-xs text-hint">{COLLECTION_KINDS[collection.kind] ?? t('Boshqa')} · {formatDateDisplay(collection.due_date)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {collection.archived_at ? <Chip>{t('Arxivda')}</Chip> : done ? <Chip tone="success">{t('Yig‘ildi')}</Chip> : <Chip tone="warning">{collection.paid_count}/{collection.student_count}</Chip>}
                      <ChevronRight size={16} className="text-hint" aria-hidden="true" />
                    </div>
                  </div>
                  <Progress value={total > 0n ? Number((collected * 1000n) / total) / 1000 : 0} />
                  <div className="flex items-baseline justify-between gap-2 text-xs text-hint">
                    <span><Eyebrow className="mr-1.5">{t('Yig‘ildi')}</Eyebrow><b className="text-text">{formatSomCompact(collection.collected_minor)}</b> / {formatSomCompact(collection.total_minor)} {t('so‘m')}</span>
                    <span>{t('{amount} dan', { amount: formatSomCompact(collection.amount_minor) })}</span>
                  </div>
                </Card>
              </Link>
            )
          })}
        </div>
        )}
        </div>
      )}
    </Screen>
  )
}
