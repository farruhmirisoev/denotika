import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { groupInput, type Group } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Empty, SeatBar, ErrorState, Field, IconButton, Input, ListSkeleton, Screen, SectionTitle, Sheet } from '../ui.tsx'
import { ArchivedItems } from '../features/ArchivedItems.tsx'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { scheduleSummary } from '../lib/schedule.ts'
import { groupSeats, parseCapacity } from '../lib/format.ts'
import { t } from '../lib/i18n.ts'

export function Groups() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/more')

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [capacity, setCapacity] = useState('')
  const [error, setError] = useState<unknown>(null)

  const list = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })

  const create = useMutation({
    mutationFn: () => {
      const places = parseCapacity(capacity)
      if (places === undefined) throw new Error(t('O‘rinlar soni 1 dan 500 gacha bo‘lsin.'))
      const parsed = groupInput.safeParse({ name: name.trim(), description: description.trim(), capacity: places })
      if (!parsed.success) throw new Error(t('Guruh nomini to‘g‘ri kiriting'))
      return api('POST', '/groups', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success'); setName(''); setDescription(''); setCapacity(''); setAdding(false); setError(null)
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
    <Screen title={t('Guruhlar')} subtitle={t('Mashg‘ulot guruhlari')} action={<IconButton label={t('Guruh qo‘shish')} onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}>
      <Sheet open={adding} onClose={() => setAdding(false)} title={t('Yangi guruh')}>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); create.mutate() }}>
            <Field label={t('Guruh nomi')}>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder={t('Ertalabki guruh')} />
            </Field>
            <Field label={t('Izoh (ixtiyoriy)')}>
              <Input value={description} onChange={e => setDescription(e.target.value)} placeholder={t('Masalan: boshlang‘ichlar')} />
            </Field>
            <Field label={t('O‘rinlar soni (ixtiyoriy)')} hint={t('Guruh to‘lganda ogohlantiramiz. Bo‘sh qoldirsangiz — cheklovsiz.')}>
              <Input inputMode="numeric" value={capacity} onChange={e => setCapacity(e.target.value)} placeholder={t('Masalan: 12')} />
            </Field>
            {error ? <ErrorState error={error} /> : null}
            <Button type="submit" full loading={create.isPending} disabled={name.trim().length < 2}>{t('Saqlash')}</Button>
          </form>
      </Sheet>
      {list.isPending ? <ListSkeleton rows={3} avatar={false} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {!list.data ? null : list.data.data.length === 0 ? (
        <Empty title={t('Guruhlar yo‘q')} hint={t('O‘quvchilarni guruhlab, yig‘imlarni guruh bo‘yicha yuboring.')} action={<Button onClick={() => setAdding(true)}>{t('Guruh yaratish')}</Button>} />
      ) : (
        <section>
          <SectionTitle>{t('Guruhlar ro‘yxati')}</SectionTitle>
          <div className="space-y-2">
            {list.data?.data.map(group => {
              const seats = groupSeats(group.student_count ?? 0, group.capacity)
              return (
              <Link key={group.id} to={`/app/groups/${group.id}`} className="press block">
                <Card className="space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{group.name}</p>
                    {group.schedule?.length
                      ? <p className="truncate text-xs text-accent">{scheduleSummary(group.schedule).join(' · ')}</p>
                      : <p className="truncate text-xs text-hint">{group.description || t('Jadval belgilanmagan')}</p>}
                  </div>
                  {seats?.full
                    ? <span className="chip shrink-0 bg-warning/14 text-warning">{t('To‘lgan')}</span>
                    : <span className="chip shrink-0 bg-surface text-hint">{t('{n} o‘quvchi', { n: group.student_count ?? 0 })}</span>}
                </div>
                {seats && <SeatBar count={group.student_count ?? 0} capacity={group.capacity!} label={seats.label} full={seats.full} />}
                </Card>
              </Link>
              )
            })}
          </div>
        </section>
      )}
      <ArchivedItems kind="groups" />
    </Screen>
  )
}