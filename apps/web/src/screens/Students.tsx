import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { phone as phoneSchema, studentInput, parseSom, type Group, type Plan } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, DatePicker, Empty, ErrorState, Field, IconButton, Input, ListSkeleton, Screen, Select, Sheet } from '../ui.tsx'
import { somInputValue } from '../lib/format.ts'
import { haptic } from '../lib/telegram.ts'
import type { Student } from '@denotika/contracts'

function AddStudent({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [parentName, setParentName] = useState('')
  const [relationship, setRelationship] = useState<'mother' | 'father' | 'guardian'>('guardian')
  const [groupId, setGroupId] = useState('')
  const [planId, setPlanId] = useState('')
  const [amount, setAmount] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [error, setError] = useState<unknown>(null)

  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })

  const pickPlan = (id: string) => {
    setPlanId(id)
    const plan = plans.data?.data.find(p => p.id === id)
    if (plan) {
      setAmount(somInputValue(plan.amount_minor))
      if (!startsOn) setStartsOn(new Date().toISOString().slice(0, 10))
    }
  }
  const planMinor = (() => { try { return parseSom(amount.trim()) } catch { return '' } })()

  const create = useMutation({
    mutationFn: () => {
      const parsed = studentInput.safeParse({
        full_name: fullName.trim(), parent_phone: parentPhone.trim(),
        parent_name: parentName.trim(), relationship,
        group_id: groupId || null,
        ...(planId ? { plan_id: planId, amount_minor: planMinor, starts_on: startsOn } : {}),
      })
      if (!parsed.success) throw new Error('Ism, ota-ona telefoni va reja ma’lumotlarini to‘g‘ri kiriting')
      return api('POST', '/students', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success')
      void queryClient.invalidateQueries({ queryKey: ['students'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
      onDone()
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); create.mutate() }}>
        <Field label="O‘quvchi ismi">
          <Input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Jasur Nazarov" />
        </Field>
        <Field label="Ota-ona telefoni">
          <Input inputMode="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="+998901234567" />
        </Field>
        <Field label="Ota-ona ismi (ixtiyoriy)">
          <Input value={parentName} onChange={e => setParentName(e.target.value)} placeholder="Nodira" />
        </Field>
        <Field label="Qarindoshlik">
          <Select value={relationship} onChange={v => setRelationship(v as typeof relationship)} title="Qarindoshlik"
            options={[{ value: 'guardian', label: 'Vasiy' }, { value: 'mother', label: 'Ona' }, { value: 'father', label: 'Ota' }]} />
        </Field>
        <Field label="Guruh (ixtiyoriy)">
          <Select value={groupId} onChange={setGroupId} title="Guruh" placeholder="Guruhsiz"
            options={[{ value: '', label: 'Guruhsiz' }, ...(groups.data?.data ?? []).map(g => ({ value: g.id, label: g.name }))]} />
        </Field>
        <Field label="Reja (ixtiyoriy)">
          <Select value={planId} onChange={pickPlan} title="Reja" placeholder="Rejasiz"
            options={[{ value: '', label: 'Rejasiz' }, ...(plans.data?.data ?? []).map(p => ({ value: p.id, label: p.name }))]} />
        </Field>
        {planId && (
          <>
            <Field label="Oylik narx (so‘m)" hint="Reja narxi avtomatik to‘ldirildi — o‘zgartirish mumkin.">
              <Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
            </Field>
            <Field label="Boshlanish sanasi">
              <DatePicker value={startsOn} onChange={setStartsOn} title="Boshlanish sanasi" />
            </Field>
          </>
        )}
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" full loading={create.isPending} disabled={!phoneSchema.safeParse(parentPhone.trim()).success || (!!planId && (!planMinor || !startsOn))}>Qo‘shish</Button>
      </form>
  )
}

type Filter = 'all' | 'debt' | 'paid' | 'unlinked'

export function Students() {
  const { coachId } = useAuth()
  const [adding, setAdding] = useState(false)
  // Filter and search live in the URL so they survive opening a student and
  // coming back (and so other screens can deep-link, e.g. ?filter=unlinked).
  const [params, setParams] = useSearchParams()
  const filter = (['all', 'debt', 'paid', 'unlinked'].includes(params.get('filter') ?? '') ? params.get('filter') : 'all') as Filter
  const query = params.get('q') ?? ''
  const update = (key: string, value: string) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (value && !(key === 'filter' && value === 'all')) next.set(key, value); else next.delete(key)
    return next
  }, { replace: true })
  const setFilter = (value: Filter) => update('filter', value)
  const setQuery = (value: string) => update('q', value)
  const list = useQuery({
    queryKey: ['students', coachId],
    queryFn: () => fetchAll<Student>('/students'),
  })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })

  const all = list.data?.data ?? []
  const owes = (student: Student) => BigInt(student.balance_minor) > 0n
  const unlinked = (student: Student) => student.connection_status !== 'linked'
  const counts = { all: all.length, debt: all.filter(owes).length, paid: all.filter(s => !owes(s)).length, unlinked: all.filter(unlinked).length }
  const needle = query.trim().toLowerCase()
  const matches = (s: Student) => filter === 'all' || (filter === 'debt' ? owes(s) : filter === 'paid' ? !owes(s) : unlinked(s))
  const visible = all
    .filter(matches)
    .filter(s => !needle || s.full_name.toLowerCase().includes(needle) || s.parent_phone.includes(needle))
  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Hammasi' },
    { id: 'debt', label: 'Qarzdor' },
    { id: 'paid', label: 'To‘lagan' },
    ...(counts.unlinked > 0 || filter === 'unlinked' ? [{ id: 'unlinked' as const, label: 'Ulanmagan' }] : []),
  ]

  return (
    <Screen
      title="O‘quvchilar"
      subtitle={`${all.length} ta · ${groups.data?.data.length ?? 0} guruh`}
      action={<IconButton label="O‘quvchi qo‘shish" onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}
    >
      <Sheet open={adding} onClose={() => setAdding(false)} title="Yangi o‘quvchi">
        <AddStudent onDone={() => setAdding(false)} />
      </Sheet>
      <div className="grid grid-cols-2 gap-2">
        <Link to="/app/groups" className="press block">
          <Card className="flex items-center justify-between gap-2 p-3">
            <span className="text-sm font-semibold">Guruhlar</span>
            <span className="flex items-center gap-1 text-xs text-hint">{groups.data?.data.length ?? 0}<ChevronRight size={14} /></span>
          </Card>
        </Link>
        <Link to="/app/plans" className="press block">
          <Card className="flex items-center justify-between gap-2 p-3">
            <span className="text-sm font-semibold">Rejalar</span>
            <span className="flex items-center gap-1 text-xs text-hint">{plans.data?.data.length ?? 0}<ChevronRight size={14} /></span>
          </Card>
        </Link>
      </div>
      {all.length > 0 && (
        <div className="space-y-3">
          <label className="flex min-h-12 items-center gap-2.5 rounded-[14px] border border-border-strong bg-card px-3.5 text-hint focus-within:border-accent">
            <Search size={18} aria-hidden="true" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Ism yoki telefon"
              aria-label="Qidirish"
              className="min-w-0 flex-1 bg-transparent text-[0.95rem] text-text outline-none placeholder:text-[#5d6570]"
            />
          </label>
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Holat bo‘yicha saralash">
            {filters.map(f => {
              const on = f.id === filter
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => { haptic('selection'); setFilter(f.id) }}
                  className={`press min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[0.82rem] font-semibold transition-colors ${on ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}
                >
                  {f.label}<span className="ml-1.5 opacity-60">{counts[f.id]}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
      {list.isPending ? <ListSkeleton rows={6} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.data && all.length === 0 ? (
        <Empty title="Hozircha o‘quvchi yo‘q" hint="Birinchi o‘quvchini qo‘shing va to‘lovlarni kuzating." action={<Button onClick={() => setAdding(true)}>Qo‘shish</Button>} />
      ) : list.data && visible.length === 0 && all.length > 0 ? (
        <p className="py-6 text-center text-sm text-hint">Hech kim topilmadi</p>
      ) : (
        <div className="space-y-2">
          {visible.map(student => {
            const debt = owes(student)
            return (
              <Link key={student.id} to={`/app/students/${student.id}`} className="press block">
                <Card className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={student.full_name} status={debt ? 'debt' : 'paid'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{student.full_name}</p>
                    <p className="truncate text-xs text-hint">{student.plan_name ?? 'Rejasiz'}{student.group_name ? ` · ${student.group_name}` : ''}</p>
                  </div>
                  {debt
                    ? <span className="num shrink-0 text-[0.95rem] text-danger">−{formatSom(student.balance_minor)}</span>
                    : <span className="shrink-0 text-xs font-semibold text-success">To‘langan</span>}
                </Card>
              </Link>
            )
          })}
        </div>
      )}
    </Screen>
  )
}
