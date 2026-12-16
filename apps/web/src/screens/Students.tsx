import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { phone as phoneSchema, studentInput, parseSom, type Group, type Plan } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, DatePicker, Empty, ErrorState, Field, FilterChips, IconButton, Input, ListSkeleton, Screen, SearchField, Select, Sheet } from '../ui.tsx'
import { groupSeats, normalizePhone, somInputValue } from '../lib/format.ts'
import { BirthDateField } from '../features/BirthDateField.tsx'
import { haptic } from '../lib/telegram.ts'
import type { Student } from '@denotika/contracts'

function AddStudent({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [studentPhone, setStudentPhone] = useState('')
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
  const picked = groups.data?.data.find(g => g.id === groupId)
  const pickedFull = picked?.capacity && (picked.student_count ?? 0) >= picked.capacity ? `${picked.student_count}/${picked.capacity}` : ''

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
        full_name: fullName.trim(), parent_phone: normalizePhone(parentPhone),
        phone: normalizePhone(studentPhone) || null,
        parent_name: parentName.trim(), relationship,
        group_id: groupId || null,
        ...(birthDate ? { birth_date: birthDate } : {}),
        ...(planId ? { plan_id: planId, amount_minor: planMinor, starts_on: startsOn } : {}),
      })
      if (!parsed.success) throw new Error('Ism, telefon raqamlari va reja ma’lumotlarini to‘g‘ri kiriting')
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
        <BirthDateField label="Tug‘ilgan sana (ixtiyoriy)" value={birthDate} onChange={setBirthDate} />
        <Field label="Ota-ona telefoni">
          <Input inputMode="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="90 123 45 67" />
        </Field>
        <Field label="O‘quvchi telefoni (ixtiyoriy)">
          <Input inputMode="tel" value={studentPhone} onChange={e => setStudentPhone(e.target.value)} placeholder="90 123 45 67" />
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
            options={[{ value: '', label: 'Guruhsiz' }, ...(groups.data?.data ?? []).map(g => {
              const seats = groupSeats(g.student_count ?? 0, g.capacity)
              return { value: g.id, label: seats ? `${g.name} · ${seats.full ? 'to‘lgan' : `${seats.free} bo‘sh`}` : g.name }
            })]} />
        </Field>
        {pickedFull && <p className="-mt-1 rounded-xl bg-warning/14 px-3 py-2 text-xs text-warning">Guruh to‘lgan ({pickedFull}). Baribir qo‘shiladi.</p>}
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
        <Button type="submit" full loading={create.isPending} disabled={!phoneSchema.safeParse(normalizePhone(parentPhone)).success || (!!studentPhone.trim() && !phoneSchema.safeParse(normalizePhone(studentPhone)).success) || (!!planId && (!planMinor || !startsOn))}>Qo‘shish</Button>
      </form>
  )
}

type Filter = 'all' | 'debt' | 'paid' | 'unlinked' | 'archived'

export function Students() {
  const { coachId } = useAuth()
  const [adding, setAdding] = useState(false)
  // Filter and search live in the URL so they survive opening a student and
  // coming back (and so other screens can deep-link, e.g. ?filter=unlinked).
  const [params, setParams] = useSearchParams()
  const filter = (['all', 'debt', 'paid', 'unlinked', 'archived'].includes(params.get('filter') ?? '') ? params.get('filter') : 'all') as Filter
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

  // Archived students stay out of every list except their own filter.
  const everyone = list.data?.data ?? []
  const all = everyone.filter(s => !s.archived_at)
  const archived = everyone.filter(s => !!s.archived_at)
  const owes = (student: Student) => BigInt(student.balance_minor) > 0n
  const unlinked = (student: Student) => student.connection_status !== 'linked'
  const counts = { all: all.length, debt: all.filter(owes).length, paid: all.filter(s => !owes(s)).length, unlinked: all.filter(unlinked).length, archived: archived.length }
  const needle = query.trim().toLowerCase()
  const matches = (s: Student) => filter === 'all' || (filter === 'debt' ? owes(s) : filter === 'paid' ? !owes(s) : unlinked(s))
  const digits = needle.replace(/\D/g, '')
  const visible = (filter === 'archived' ? archived : all.filter(matches))
    .filter(s => !needle || s.full_name.toLowerCase().includes(needle) || (!!s.telegram && s.telegram.toLowerCase().includes(needle.replace(/^@/, ''))) || (digits.length >= 3 && (s.parent_phone.includes(digits) || (s.phone ?? '').includes(digits))))
  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Hammasi' },
    { id: 'debt', label: 'Qarzdor' },
    { id: 'paid', label: 'To‘lagan' },
    ...(counts.unlinked > 0 || filter === 'unlinked' ? [{ id: 'unlinked' as const, label: 'Ulanmagan' }] : []),
    ...(counts.archived > 0 || filter === 'archived' ? [{ id: 'archived' as const, label: 'Arxiv' }] : []),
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
      {everyone.length > 0 && (
        <div className="space-y-3">
          <SearchField value={query} onChange={setQuery} placeholder="Ism, telefon yoki @telegram" />
          <FilterChips label="Holat bo‘yicha saralash" value={filter} onChange={setFilter} options={filters.map(f => ({ ...f, count: counts[f.id] }))} />
        </div>
      )}
      {list.isPending ? <ListSkeleton rows={6} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.data && everyone.length === 0 ? (
        <Empty title="Hozircha o‘quvchi yo‘q" hint="Birinchi o‘quvchini qo‘shing va to‘lovlarni kuzating." action={<Button onClick={() => setAdding(true)}>Qo‘shish</Button>} />
      ) : list.data && visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-hint">{all.length === 0 && filter !== 'archived' ? 'Faol o‘quvchi yo‘q' : 'Hech kim topilmadi'}</p>
      ) : (
        <div className="space-y-2">
          {visible.map(student => {
            const debt = owes(student)
            return (
              <Link key={student.id} to={`/app/students/${student.id}`} className="press block">
                <Card className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={student.full_name} src={student.avatar_url} status={student.archived_at ? 'idle' : debt ? 'debt' : 'paid'} />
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
