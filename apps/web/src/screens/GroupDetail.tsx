import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Check } from 'lucide-react'
import { groupInput, type Group, type Student } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, ConfirmSheet, SeatBar, DetailSkeleton, Empty, ErrorState, Field, Input, Screen, SectionTitle, Sheet } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { GroupSchedule } from '../features/ScheduleEditor.tsx'
import { groupSeats, parseCapacity } from '../lib/format.ts'
import { t } from '../lib/i18n.ts'

export function GroupDetail() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useBack('/app/groups')

  const [draft, setDraft] = useState<{ name: string; description: string; capacity: string } | null>(null)
  const [overfull, setOverfull] = useState(false)
  const [picking, setPicking] = useState(false)
  const [members, setMembers] = useState<string[]>([])
  const [error, setError] = useState<unknown>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)

  const group = useQuery({ queryKey: ['group', coachId, id], queryFn: () => api<{ data: Group }>('GET', `/groups/${id}`) })
  const memberIds = useQuery({ queryKey: ['group-members', coachId, id], queryFn: () => api<{ data: string[] }>('GET', `/groups/${id}/members`) })
  const students = useQuery({ queryKey: ['students', coachId], queryFn: () => fetchAll<Student>('/students') })

  // Unedited fields fall back to server data; edits live in a local draft.
  const name = draft?.name ?? group.data?.data.name ?? ''
  const description = draft?.description ?? group.data?.data.description ?? ''
  const capacityText = draft?.capacity ?? (group.data?.data.capacity ? String(group.data.data.capacity) : '')
  const edit = (patch: Partial<{ name: string; description: string; capacity: string }>) => setDraft({ name, description, capacity: capacityText, ...patch })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['group', coachId, id] })
    void queryClient.invalidateQueries({ queryKey: ['group-members', coachId, id] })
    void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
    void queryClient.invalidateQueries({ queryKey: ['students', coachId] })
  }

  const save = useMutation({
    mutationFn: () => {
      const places = parseCapacity(capacityText)
      if (places === undefined) throw new Error(t('O‘rinlar soni 1 dan 500 gacha bo‘lsin.'))
      const parsed = groupInput.safeParse({ name: name.trim(), description: description.trim(), capacity: places })
      if (!parsed.success) throw new Error(t('Guruh nomini to‘g‘ri kiriting'))
      return api('PATCH', `/groups/${id}`, parsed.data)
    },
    onSuccess: () => { haptic('success'); setError(null); setDraft(null); invalidate() },
    onError: e => { setError(e); haptic('error') },
  })

  const saveMembers = useMutation({
    mutationFn: () => api('PUT', `/groups/${id}/members`, { student_ids: members }, idemKey()),
    onSuccess: () => { haptic('success'); setPicking(false); setOverfull(false); invalidate() },
    onError: e => { setError(e); haptic('error') },
  })

  const archive = useMutation({
    mutationFn: () => api('POST', `/groups/${id}/archive`, {}, idemKey()),
    onSuccess: () => { haptic('success'); invalidate(); navigate('/app/groups') },
    onError: e => { setError(e); haptic('error') },
  })

  if (group.isPending || memberIds.isPending) return <DetailSkeleton />
  if (group.isError) return <Screen title={t('Guruh')}><ErrorState error={group.error} onRetry={() => void group.refetch()} /></Screen>

  const currentMembers = memberIds.data?.data ?? []
  const all = students.data?.data ?? []
  const toggle = (studentId: string) => {
    haptic('selection')
    setMembers(prev => prev.includes(studentId) ? prev.filter(x => x !== studentId) : [...prev, studentId])
  }
  const openPicker = () => { setMembers(currentMembers); setPicking(true) }
  const capacity = group.data?.data.capacity ?? null
  const seats = groupSeats(currentMembers.length, capacity)
  const pickedSeats = groupSeats(members.length, capacity)
  // Warn only when this save grows a group past its places; shrinking an overfull group is fine.
  const submitMembers = () => pickedSeats && pickedSeats.free < 0 && members.length > currentMembers.length ? setOverfull(true) : saveMembers.mutate()

  return (
    <Screen title={group.data?.data.name ?? t('Guruh')} subtitle={t('{n} o‘quvchi', { n: currentMembers.length })}>
      <Card>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); save.mutate() }}>
          <Field label={t('Guruh nomi')}>
            <Input value={name} onChange={e => edit({ name: e.target.value })} />
          </Field>
          <Field label={t('Izoh')}>
            <Input value={description} onChange={e => edit({ description: e.target.value })} placeholder={t('Masalan: boshlang‘ichlar')} />
          </Field>
          <Field label={t('O‘rinlar soni')} hint={t('Bo‘sh qoldirsangiz — cheklovsiz.')}>
            <Input inputMode="numeric" value={capacityText} onChange={e => edit({ capacity: e.target.value })} placeholder={t('Cheklovsiz')} />
          </Field>
          <Button type="submit" full loading={save.isPending} disabled={name.trim().length < 2}>{t('Saqlash')}</Button>
        </form>
      </Card>

      <GroupSchedule groupId={id} />

      <section>
        <SectionTitle action={<Button variant="ghost" onClick={openPicker}>{t('Tahrirlash')}</Button>}>
          {t('A’zolar')}
        </SectionTitle>
        {seats && <div className="mb-3"><SeatBar count={currentMembers.length} capacity={capacity!} label={seats.label} full={seats.full} /></div>}
        {currentMembers.length === 0 ? (
          <Empty title={t('A’zolar yo‘q')} hint={t('O‘quvchilarni guruhga qo‘shing.')} action={<Button onClick={openPicker}>{t('Qo‘shish')}</Button>} />
        ) : (
          <div className="space-y-2">
            {all.filter(s => currentMembers.includes(s.id)).map(student => (
              <Card key={student.id} className="flex items-center gap-3 px-3 py-2.5">
                <Avatar name={student.full_name} size={38} status={BigInt(student.balance_minor) > 0n ? 'debt' : 'paid'} />
                <p className="min-w-0 flex-1 truncate font-semibold">{student.full_name}</p>
                <span className="chip shrink-0 bg-surface text-hint">{student.plan_name ?? t('Rejasiz')}</span>
              </Card>
            ))}
          </div>
        )}
      </section>

      {error && !confirmArchive ? <ErrorState error={error} /> : null}
      <Button variant="danger" full onClick={() => { setError(null); setConfirmArchive(true) }}>{t('Guruhni arxivlash')}</Button>

      <ConfirmSheet
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title={t('Guruhni arxivlash')}
        body={t('“{name}” ro‘yxatdan olib tashlanadi. O‘quvchilar va ularning to‘lovlari saqlanib qoladi. Guruhni arxivdan qaytarish mumkin.', { name: group.data?.data.name ?? '' })}
        confirmLabel={t('Arxivlash')}
        loading={archive.isPending}
        error={error}
        onConfirm={() => archive.mutate()}
      />

      <Sheet open={picking} onClose={() => setPicking(false)} title={t('A’zolarni tanlang')}>
        <div className="space-y-1">
          {all.length === 0 ? <Empty title={t('O‘quvchilar yo‘q')} /> : all.map(student => (
            <button key={student.id} type="button" className="option-row" data-selected={members.includes(student.id)} onClick={() => toggle(student.id)}>
              <span className="truncate">{student.full_name}</span>
              {members.includes(student.id) && <Check size={18} className="shrink-0 text-accent" />}
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-2">
          {pickedSeats && <p className={`text-center text-xs ${pickedSeats.free < 0 ? 'text-warning' : 'text-hint'}`}>{pickedSeats.label}</p>}
          <Button full loading={saveMembers.isPending} onClick={submitMembers}>{t('Saqlash')} ({members.length})</Button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={overfull}
        onClose={() => setOverfull(false)}
        title={t('Guruh to‘lgan')}
        body={t('Guruhda {places} ta o‘rin bor, siz {picked} ta o‘quvchi tanladingiz. Baribir saqlaysizmi?', { places: capacity ?? 0, picked: members.length })}
        confirmLabel={t('Baribir saqlash')}
        loading={saveMembers.isPending}
        error={saveMembers.error}
        onConfirm={() => saveMembers.mutate()}
      />
    </Screen>
  )
}