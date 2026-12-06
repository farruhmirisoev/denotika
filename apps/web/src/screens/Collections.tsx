import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Collection, Group } from '@denotika/contracts'
import { collectionInput, parseSom } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, Empty, ErrorState, Field, Input, Loading, Money, Row, Screen, Select } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'

// One-off tournament/exam collections. Creating a collection deterministically
// locks a charge per audience member; reminders can be pushed to all members.
function CreateCollection({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => api<Page<Group>>('GET', '/groups') })
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'tournament' | 'exam' | 'other'>('tournament')
  const [amount, setAmount] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [audience, setAudience] = useState('all')
  const [groupId, setGroupId] = useState('')
  const [error, setError] = useState('')

  const create = useMutation({
    mutationFn: () => {
      const scope = audience === 'group'
        ? { type: 'group' as const, group_id: groupId }
        : { type: 'all' as const }
      const parsed = collectionInput.safeParse({
        title: title.trim(), kind, amount_minor: parseSom(amount.trim() || '0'), due_date: dueDate, audience: scope,
      })
      if (!parsed.success) throw new Error('Sarlavha, summa va muddatni to‘g‘ri kiriting')
      return api('POST', '/collections', parsed.data, idemKey())
    },
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['collections', coachId] }); onDone() },
    onError: e => { setError((e as Error).message); haptic('error') },
  })

  return (
    <Card>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); setError(''); create.mutate() }}>
        <Field label="Sarlavha"><Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Respublika turniri" /></Field>
        <Field label="Turi">
          <Select value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
            <option value="tournament">Turnir</option>
            <option value="exam">Imtihon</option>
            <option value="other">Boshqa</option>
          </Select>
        </Field>
        <Field label="Summa (so‘m)"><Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="200000" /></Field>
        <Field label="Muddat"><Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} /></Field>
        <Field label="Kimlar uchun">
          <Select value={audience} onChange={e => setAudience(e.target.value)}>
            <option value="all">Barcha o‘quvchilar</option>
            <option value="group">Guruh bo‘yicha</option>
          </Select>
        </Field>
        {audience === 'group' && (
          <Field label="Guruh">
            <Select value={groupId} onChange={e => setGroupId(e.target.value)}>
              <option value="">Tanlang…</option>
              {groups.data?.data.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            </Select>
          </Field>
        )}
        {error && <ErrorState message={error} />}
        <div className="flex gap-2">
          <Button type="submit" full loading={create.isPending} disabled={audience === 'group' && !groupId}>Yaratish</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Bekor</Button>
        </div>
      </form>
    </Card>
  )
}

export function Collections() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const list = useQuery({ queryKey: ['collections', coachId], queryFn: () => api<Page<Collection>>('GET', '/collections') })

  const remind = useMutation({
    mutationFn: (id: string) => api('POST', `/collections/${id}/reminders`, {}, idemKey()),
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['reminders', coachId] }) },
    onError: () => haptic('error'),
  })

  return (
    <Screen title="Yig‘imlar" subtitle="Turnir va imtihon to‘lovlari">
      <Button full onClick={() => setAdding(true)}>+ Yangi yig‘im</Button>
      {adding && <CreateCollection onDone={() => setAdding(false)} />}
      {list.isPending ? <Loading /> : null}
      {list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : null}
      {list.data?.data.length === 0 && !adding ? (
        <Empty title="Yig‘im yo‘q" hint="Turnir yoki imtihon uchun bir martalik to‘lov yarating." action={<Button onClick={() => setAdding(true)}>Yaratish</Button>} />
      ) : (
        <div className="space-y-2">
          {list.data?.data.map(collection => {
            const done = BigInt(collection.collected_minor) >= BigInt(collection.total_minor) && BigInt(collection.total_minor) > 0n
            return (
              <Card key={collection.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{collection.title}</p>
                    <p className="text-xs text-hint">{collection.kind} · muddat {collection.due_date}</p>
                  </div>
                  {done ? <Chip tone="success">Yig‘ildi</Chip> : <Chip tone="warning">{collection.paid_count}/{collection.student_count}</Chip>}
                </div>
                <div className="mt-2">
                  <Row label="Har biridan" value={<Money value={collection.amount_minor} />} />
                  <Row label="Yig‘ildi / jami" value={<span><Money value={collection.collected_minor} /> / <Money value={collection.total_minor} /></span>} />
                </div>
                {!done && (
                  <Button variant="ghost" full onClick={() => remind.mutate(collection.id)} loading={remind.isPending && remind.variables === collection.id}>
                    Eslatma yuborish
                  </Button>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </Screen>
  )
}
