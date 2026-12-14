import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { groupInput, type Group } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, ErrorState, Field, IconButton, Input, ListSkeleton, Screen, SectionTitle, Sheet } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { scheduleSummary } from '../lib/schedule.ts'

export function Groups() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/more')

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<unknown>(null)

  const list = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })

  const create = useMutation({
    mutationFn: () => {
      const parsed = groupInput.safeParse({ name: name.trim(), description: description.trim() })
      if (!parsed.success) throw new Error('Guruh nomini to‘g‘ri kiriting')
      return api('POST', '/groups', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setName(''); setDescription(''); setAdding(false); setError(null)
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <Screen title="Guruhlar" subtitle="Mashg‘ulot guruhlari" action={<IconButton label="Guruh qo‘shish" onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Yangi guruh">
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); create.mutate() }}>
            <Field label="Guruh nomi">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ertalabki guruh" />
            </Field>
            <Field label="Izoh (ixtiyoriy)">
              <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Masalan: boshlang‘ichlar" />
            </Field>
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" full loading={create.isPending} disabled={name.trim().length < 2}>Saqlash</Button>
          </form>
      </Sheet>
      {list.isPending ? <ListSkeleton rows={3} avatar={false} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {!list.data ? null : list.data.data.length === 0 ? (
        <Empty title="Guruhlar yo‘q" hint="O‘quvchilarni guruhlab, yig‘imlarni guruh bo‘yicha yuboring." action={<Button onClick={() => setAdding(true)}>Guruh yaratish</Button>} />
      ) : (
        <section>
          <SectionTitle>Guruhlar ro‘yxati</SectionTitle>
          <div className="space-y-2">
            {list.data?.data.map(group => (
              <Link key={group.id} to={`/app/groups/${group.id}`} className="press block">
                <Card className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{group.name}</p>
                    {group.schedule?.length
                      ? <p className="truncate text-xs text-accent">{scheduleSummary(group.schedule).join(' · ')}</p>
                      : <p className="truncate text-xs text-hint">{group.description || 'Jadval belgilanmagan'}</p>}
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