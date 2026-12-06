import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { phone as phoneSchema, studentInput, parseSom, type Group, type Plan } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, DatePicker, Empty, ErrorState, Field, Input, Loading, Money, Screen, Select } from '../ui.tsx'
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
  const [error, setError] = useState('')

  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => api<Page<Plan>>('GET', '/plans') })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => api<Page<Group>>('GET', '/groups') })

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
      onDone()
    },
    onError: e => { setError((e as Error).message); haptic('error') },
  })

  return (
    <Card>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(''); create.mutate() }}>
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
        {error && <ErrorState message={error} />}
        <div className="flex gap-2">
          <Button type="submit" full loading={create.isPending} disabled={!phoneSchema.safeParse(parentPhone.trim()).success || (!!planId && (!planMinor || !startsOn))}>Qo‘shish</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Bekor</Button>
        </div>
      </form>
    </Card>
  )
}

export function Students() {
  const { coachId } = useAuth()
  const [adding, setAdding] = useState(false)
  const list = useQuery({
    queryKey: ['students', coachId],
    queryFn: () => api<Page<Student>>('GET', '/students'),
  })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => api<Page<Group>>('GET', '/groups') })
  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => api<Page<Plan>>('GET', '/plans') })

  return (
    <Screen title="O‘quvchilar" subtitle={`${list.data?.data.length ?? 0} ta`}>
      <div className="grid grid-cols-2 gap-2">
        <Link to="/app/groups">
          <Card className="flex items-center justify-between gap-2 p-3 transition-colors hover:bg-surface">
            <span className="text-sm font-semibold">Guruhlar</span>
            <span className="flex items-center gap-1 text-xs text-hint">{groups.data?.data.length ?? 0}<ChevronRight size={14} /></span>
          </Card>
        </Link>
        <Link to="/app/plans">
          <Card className="flex items-center justify-between gap-2 p-3 transition-colors hover:bg-surface">
            <span className="text-sm font-semibold">Rejalar</span>
            <span className="flex items-center gap-1 text-xs text-hint">{plans.data?.data.length ?? 0}<ChevronRight size={14} /></span>
          </Card>
        </Link>
      </div>
      <Button full onClick={() => setAdding(true)}>+ Yangi o‘quvchi</Button>
      {adding && <AddStudent onDone={() => setAdding(false)} />}
      {list.isPending ? <Loading /> : null}
      {list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : null}
      {list.data?.data.length === 0 && !adding ? (
        <Empty title="Hozircha o‘quvchi yo‘q" hint="Birinchi o‘quvchini qo‘shing va to‘lovlarni kuzating." action={<Button onClick={() => setAdding(true)}>Qo‘shish</Button>} />
      ) : (
        <div className="space-y-2">
          {list.data?.data.map(student => (
            <Link key={student.id} to={`/app/students/${student.id}`}>
              <Card className="flex items-center justify-between gap-3 transition-colors hover:bg-surface">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{student.full_name}</p>
                  <p className="truncate text-xs text-hint">{student.plan_name ?? 'Rejasiz'}{student.group_name ? ` · ${student.group_name}` : ''}</p>
                </div>
                <Money
                  value={student.balance_minor}
                  className={`shrink-0 font-bold ${BigInt(student.balance_minor) > 0n ? 'text-danger' : 'text-success'}`}
                />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </Screen>
  )
}
