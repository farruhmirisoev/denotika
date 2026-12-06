import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { phone as phoneSchema, studentInput } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, ErrorState, Field, Input, Loading, Money, Screen, Select } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import type { Student } from '@denotika/contracts'

function AddStudent({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [parentName, setParentName] = useState('')
  const [relationship, setRelationship] = useState<'mother' | 'father' | 'guardian'>('guardian')
  const [error, setError] = useState('')

  const create = useMutation({
    mutationFn: () => {
      const parsed = studentInput.safeParse({
        full_name: fullName.trim(), parent_phone: parentPhone.trim(),
        parent_name: parentName.trim(), relationship,
      })
      if (!parsed.success) throw new Error('Ism va ota-ona telefonini to‘g‘ri kiriting (+998…)')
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
          <Select value={relationship} onChange={e => setRelationship(e.target.value as typeof relationship)}>
            <option value="guardian">Vasiy</option>
            <option value="mother">Ona</option>
            <option value="father">Ota</option>
          </Select>
        </Field>
        {error && <ErrorState message={error} />}
        <div className="flex gap-2">
          <Button type="submit" full loading={create.isPending} disabled={!phoneSchema.safeParse(parentPhone.trim()).success}>Qo‘shish</Button>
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

  return (
    <Screen title="O‘quvchilar" subtitle={`${list.data?.data.length ?? 0} ta`}>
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
