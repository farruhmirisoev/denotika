import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Plus, Trash2 } from 'lucide-react'
import { scheduleInput, type ScheduleSlot } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ErrorState, Field, SectionTitle, Sheet, Skeleton, TimePicker } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { invalidateSchedule, scheduleSummary, weekdayShort } from '../lib/schedule.ts'
import { t } from '../lib/i18n.ts'

type Draft = { key: number; days: number[]; start: string; end: string }
const DAYS = [1, 2, 3, 4, 5, 6, 7]

/** Existing slots grouped by time so "Du, Ch, Ju 18:00–19:30" edits as one row. */
function toDrafts(slots: ScheduleSlot[]): Draft[] {
  const map = new Map<string, Draft>()
  slots.forEach((slot, index) => {
    const key = `${slot.starts_at}-${slot.ends_at}`
    const row = map.get(key) ?? { key: index, days: [], start: slot.starts_at, end: slot.ends_at }
    row.days.push(slot.weekday)
    map.set(key, row)
  })
  return [...map.values()]
}

function Editor({ initial, groupId, onDone }: { initial: ScheduleSlot[]; groupId: string; onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [rows, setRows] = useState<Draft[]>(() => initial.length ? toDrafts(initial) : [{ key: 0, days: [], start: '18:00', end: '19:30' }])
  const update = (key: number, change: Partial<Draft>) => setRows(prev => prev.map(row => row.key === key ? { ...row, ...change } : row))
  const toggleDay = (row: Draft, day: number) => { haptic('selection'); update(row.key, { days: row.days.includes(day) ? row.days.filter(d => d !== day) : [...row.days, day] }) }

  const save = useMutation({
    mutationFn: () => {
      const slots = rows.flatMap(row => row.days.map(weekday => ({ weekday, starts_at: row.start, ends_at: row.end })))
      if (rows.some(row => row.end <= row.start)) throw new Error(t('Tugash vaqti boshlanishidan keyin bo‘lsin.'))
      const parsed = scheduleInput.safeParse({ slots })
      if (!parsed.success) throw new Error(t('Kunlar va vaqtni tekshiring.'))
      return api('PUT', `/groups/${groupId}/schedule`, parsed.data)
    },
    onSuccess: () => {
      haptic('success')
      void queryClient.invalidateQueries({ queryKey: ['group-schedule', coachId, groupId] })
      invalidateSchedule(queryClient, coachId)
      onDone()
    },
    onError: () => haptic('error'),
  })

  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <Card key={row.key} className="space-y-3 p-3">
          <div className="flex items-center justify-between">
            <p className="section-title">{t('Vaqt')} {rows.length > 1 ? index + 1 : ''}</p>
            {rows.length > 1 && (
              <button type="button" aria-label={t('Vaqtni o‘chirish')} className="press inline-flex h-9 w-9 items-center justify-center rounded-xl text-hint" onClick={() => setRows(prev => prev.filter(item => item.key !== row.key))}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-7 gap-1" role="group" aria-label={t('Hafta kunlari')}>
            {DAYS.map(day => {
              const on = row.days.includes(day)
              return (
                <button key={day} type="button" aria-pressed={on} onClick={() => toggleDay(row, day)}
                  className={`press min-h-10 rounded-xl text-[0.78rem] font-bold transition-colors ${on ? 'bg-accent text-accent-text' : 'border border-border-strong text-hint'}`}>
                  {weekdayShort(day)}
                </button>
              )
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('Boshlanishi')}><TimePicker value={row.start} onChange={value => update(row.key, { start: value })} title={t('Boshlanish vaqti')} /></Field>
            <Field label={t('Tugashi')}><TimePicker value={row.end} onChange={value => update(row.key, { end: value })} title={t('Tugash vaqti')} /></Field>
          </div>
        </Card>
      ))}
      <Button variant="ghost" full onClick={() => setRows(prev => [...prev, { key: Date.now(), days: [], start: '18:00', end: '19:30' }])}>
        <Plus size={16} aria-hidden="true" /> {t('Boshqa vaqt qo‘shish')}
      </Button>
      <p className="text-xs text-hint">{t('O‘zgarish bugundan kuchga kiradi. O‘tgan darslar va ularning davomati saqlanib qoladi.')}</p>
      {save.isError ? <ErrorState error={save.error} /> : null}
      <Button full loading={save.isPending} onClick={() => save.mutate()}>{t('Jadvalni saqlash')}</Button>
    </div>
  )
}

/** "Dars jadvali" section of a group: weekly slots and their editor. */
export function GroupSchedule({ groupId }: { groupId: string }) {
  const { coachId } = useAuth()
  const [editing, setEditing] = useState(false)
  const schedule = useQuery({ queryKey: ['group-schedule', coachId, groupId], queryFn: () => api<{ data: ScheduleSlot[] }>('GET', `/groups/${groupId}/schedule`) })
  const slots = schedule.data?.data ?? []
  const lines = scheduleSummary(slots)

  return (
    <section>
      <SectionTitle action={slots.length > 0 ? <Button variant="ghost" onClick={() => setEditing(true)}>{t('Tahrirlash')}</Button> : undefined}>{t('Dars jadvali')}</SectionTitle>
      {schedule.isPending ? <Skeleton className="h-16 w-full" /> : schedule.isError ? (
        <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
      ) : slots.length === 0 ? (
        <button type="button" className="press block w-full text-left" onClick={() => setEditing(true)}>
          <Card className="flex items-center gap-3 border-dashed">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-text"><CalendarDays size={18} aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="font-semibold">{t('Jadval qo‘shish')}</p>
              <p className="text-xs text-hint">{t('Haftaning qaysi kunlari va soat nechada dars bo‘lishini belgilang.')}</p>
            </div>
          </Card>
        </button>
      ) : (
        <Card className="space-y-1.5">
          {lines.map(line => (
            <p key={line} className="flex items-center gap-2 font-semibold"><CalendarDays size={16} className="shrink-0 text-accent" aria-hidden="true" />{line}</p>
          ))}
        </Card>
      )}
      <Sheet open={editing} onClose={() => setEditing(false)} title={t('Dars jadvali')}>
        {editing && <Editor initial={slots} groupId={groupId} onDone={() => setEditing(false)} />}
      </Sheet>
    </section>
  )
}
