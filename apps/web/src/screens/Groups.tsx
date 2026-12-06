import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { groupInput, type Group } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, ErrorState, Field, Input, Loading, Screen, SectionTitle } from '../ui.tsx'
import { haptic, useBackButton } from '../lib/telegram.ts'

export function Groups() {
  const { coachId } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useBackButton(() => navigate('/app/students'))

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const list = useQuery({ queryKey: ['groups', coachId], queryFn: () => api<Page<Group>>('GET', '/groups') })

  const create = useMutation({
    mutationFn: () => {
      const parsed = groupInput.safeParse({ name: name.trim(), description: description.trim() })
      if (!parsed.success) throw new Error('Guruh nomini to‘g‘ri kiriting')
      return api('POST', '/groups', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setName(''); setDescription(''); setAdding(false); setError('')
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
    },
    onError: e => { setError((e as Error).message); haptic('error') },
  })

  return (
    <Screen title="Guruhlar" subtitle="Mashg‘ulot guruhlari">
      <Button full onClick={() => setAdding(true)}>+ Yangi guruh</Button>
      {adding && (
        <Card>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(''); create.mutate() }}>
            <Field label="Guruh nomi">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ertalabki guruh" />
            </Field>
            <Field label="Izoh (ixtiyoriy)">
              <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Dushanba / Chorshanba 07:00" />
            </Field>
            {error && <ErrorState message={error} />}
            <div className="flex gap-2">
              <Button type="submit" full loading={create.isPending} disabled={name.trim().length < 2}>Saqlash</Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>Bekor</Button>
            </div>
          </form>
        </Card>
      )}
      {list.isPending ? <Loading /> : null}
      {list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : null}
      {list.data?.data.length === 0 && !adding ? (
        <Empty title="Guruhlar yo‘q" hint="O‘quvchilarni guruhlab, yig‘imlarni guruh bo‘yicha yuboring." />
      ) : (
        <section>
          <SectionTitle>Guruhlar ro‘yxati</SectionTitle>
          <div className="space-y-2">
            {list.data?.data.map(group => (
              <Link key={group.id} to={`/app/groups/${group.id}`}>
                <Card className="flex items-center justify-between gap-3 transition-colors hover:bg-surface">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{group.name}</p>
                    {group.description && <p className="truncate text-xs text-hint">{group.description}</p>}
                  </div>
                  <span className="chip shrink-0 bg-surface text-hint">{group.student_count ?? 0} o‘quvchi</span>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}
    </Screen>
  )
}