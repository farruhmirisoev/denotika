import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { LessonRow } from '../features/LessonRow.tsx'
import { useOpenLesson } from '../lib/useOpenLesson.ts'
import { lessonInput, type CalendarLesson, type Coach, type Group } from '@denotika/contracts'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, DatePicker, Empty, ErrorState, Field, IconButton, ListSkeleton, Screen, SectionTitle, Select, Sheet, Switch, TimePicker } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { todayISO } from '../lib/format.ts'
import { addDays, dayMonth, dayNumber, invalidateSchedule, isoWeekday, longDay, weekdayShort, weekDays, weekLabel, weekStart } from '../lib/schedule.ts'
import { t } from '../lib/i18n.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

function ExtraLesson({ groups, day, onDone }: { groups: Group[]; day: string; onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '')
  const [date, setDate] = useState(day)
  const [start, setStart] = useState('18:00')
  const [end, setEnd] = useState('19:30')
  const [key] = useState(idemKey)
  const create = useMutation({
    mutationFn: () => {
      const parsed = lessonInput.safeParse({ group_id: groupId, lesson_date: date, starts_at: start, ends_at: end })
      if (!parsed.success) throw new Error(t('Guruh, sana va vaqtni tekshiring: tugash vaqti boshlanishidan keyin bo‘lsin.'))
      return api('POST', '/lessons', parsed.data, key)
    },
    onSuccess: () => { haptic('success'); invalidateSchedule(queryClient, coachId); onDone() },
    onError: () => haptic('error'),
  })
  if (groups.length === 0) return <Empty title={t('Guruhlar yo‘q')} hint={t('Avval guruh yarating.')} action={<Link to="/app/groups" className="btn btn-primary">{t('Guruhlar')}</Link>} />
  return (
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); create.mutate() }}>
      <Field label={t('Guruh')}><Select title={t('Guruh')} value={groupId} onChange={setGroupId} options={groups.map(group => ({ value: group.id, label: group.name }))} /></Field>
      <Field label={t('Sana')}><DatePicker value={date} onChange={setDate} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('Boshlanishi')}><TimePicker value={start} onChange={setStart} title={t('Boshlanish vaqti')} /></Field>
        <Field label={t('Tugashi')}><TimePicker value={end} onChange={setEnd} title={t('Tugash vaqti')} /></Field>
      </div>
      {create.isError ? <ErrorState error={create.error} /> : null}
      <Button type="submit" full loading={create.isPending}>{t('Darsni qo‘shish')}</Button>
    </form>
  )
}

/** Opt-in: parents of a student marked absent get a Telegram message. */
function AbsenceSetting() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const profile = useQuery({ queryKey: ['profile', coachId], queryFn: () => api<{ data: Coach }>('GET', '/profile') })
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api('PUT', '/profile/absence-notify', { enabled }),
    onMutate: enabled => queryClient.setQueryData<{ data: Coach }>(['profile', coachId], old => old ? { data: { ...old.data, absence_notify: enabled } } : old),
    onSuccess: () => haptic('success'),
    onError: () => { haptic('error'); void profile.refetch() },
  })
  const enabled = profile.data?.data.absence_notify ?? false
  return (
    <Card className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t('Kelmaganlar haqida xabar')}</p>
          <p className="mt-0.5 text-xs text-hint">{t('O‘quvchi “Kelmadi” deb belgilansa, botga ulangan ota-onasiga Telegram’da xabar boradi.')}</p>
        </div>
        <Switch label={t('Kelmaganlar haqida xabar')} checked={enabled} disabled={profile.isPending || toggle.isPending} onChange={next => toggle.mutate(next)} />
      </div>
      {toggle.isError ? <ErrorState error={toggle.error} /> : null}
    </Card>
  )
}

export function Schedule() {
  const { coachId } = useAuth()
  const [params, setParams] = useSearchParams()
  const today = todayISO()
  const raw = params.get('d') ?? ''
  const day = DATE.test(raw) ? raw : today
  const start = weekStart(day)
  const days = weekDays(start)
  const [adding, setAdding] = useState(false)
  const { open, busy, error: openError } = useOpenLesson()

  const week = useQuery({
    queryKey: ['schedule', coachId, start],
    queryFn: () => api<{ data: CalendarLesson[] }>('GET', `/schedule?from=${start}&to=${addDays(start, 6)}`),
    placeholderData: previous => previous,
  })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })

  const select = (next: string) => { haptic('selection'); setParams(next === today ? {} : { d: next }, { replace: true }) }
  const lessons = (week.data?.data ?? []).filter(lesson => lesson.date >= start && lesson.date <= addDays(start, 6))
  const byDay = (iso: string) => lessons.filter(lesson => lesson.date === iso)
  const dayLessons = byDay(day)
  const hasSchedule = (groups.data?.data ?? []).some(group => (group.schedule?.length ?? 0) > 0)
  const title = day === today ? t('Bugun') : day === addDays(today, 1) ? t('Ertaga') : day === addDays(today, -1) ? t('Kecha') : weekdayShort(isoWeekday(day))

  return (
    <Screen title={t('Jadval')} subtitle={weekLabel(start)} action={<IconButton label={t('Qo‘shimcha dars')} onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}>
      <Card className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong" aria-label={t('Oldingi hafta')} onClick={() => select(addDays(day, -7))}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button type="button" className="press text-sm font-semibold" onClick={() => select(today)} disabled={start === weekStart(today)}>
            {start === weekStart(today) ? t('Shu hafta') : t('Bugunga qaytish')}
          </button>
          <button type="button" className="press inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-strong" aria-label={t('Keyingi hafta')} onClick={() => select(addDays(day, 7))}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1" role="tablist" aria-label={t('Hafta kunlari')}>
          {days.map(iso => {
            const on = iso === day
            const items = byDay(iso).filter(lesson => !lesson.cancelled)
            const done = items.length > 0 && items.every(lesson => lesson.marked_count > 0)
            return (
              <button
                key={iso}
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={`${longDay(iso)}, ${t('{n} dars', { n: items.length })}`}
                onClick={() => select(iso)}
                className={`press flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl text-center transition-colors ${on ? 'bg-text text-bg' : iso === today ? 'border border-accent/60' : ''}`}
              >
                <span className={`text-[0.68rem] font-semibold uppercase ${on ? 'text-bg/70' : 'text-hint'}`}>{weekdayShort(isoWeekday(iso))}</span>
                <span className="num text-base leading-none">{dayNumber(iso)}</span>
                <span className="flex h-1.5 gap-0.5" aria-hidden="true">
                  {items.slice(0, 3).map(lesson => <span key={lesson.id ?? `${lesson.schedule_id}${lesson.date}`} className={`h-1.5 w-1.5 rounded-full ${done ? 'bg-accent' : on ? 'bg-bg/50' : 'bg-hint/70'}`} />)}
                </span>
              </button>
            )
          })}
        </div>
      </Card>

      <section>
        <SectionTitle action={day !== today && dayLessons.length > 0 ? <Chip>{t('{n} dars', { n: dayLessons.length })}</Chip> : undefined}>
          {title} · {dayMonth(day)}
        </SectionTitle>
        {week.isPending ? <ListSkeleton rows={2} avatar={false} /> : week.isError ? (
          <ErrorState error={week.error} onRetry={() => void week.refetch()} />
        ) : dayLessons.length === 0 ? (
          !hasSchedule && lessons.length === 0 ? (
            <Empty title={t('Jadval hali yo‘q')} hint={t('Guruhga haftalik dars kunlari va vaqtini qo‘shing — darslar shu yerda paydo bo‘ladi.')} action={<Link to="/app/groups" className="btn btn-primary">{t('Guruhlarga o‘tish')}</Link>} />
          ) : (
            <Empty title={t('Bu kuni dars yo‘q')} hint={t('Qo‘shimcha dars kerak bo‘lsa, yuqoridagi “+” tugmasini bosing.')} />
          )
        ) : (
          <div className="space-y-2">
            {dayLessons.map(lesson => <LessonRow key={lesson.id ?? `${lesson.schedule_id}:${lesson.date}`} lesson={lesson} busy={busy(lesson)} onOpen={() => void open(lesson)} />)}
          </div>
        )}
        {openError ? <div className="mt-2"><ErrorState error={openError} /></div> : null}
      </section>

      <AbsenceSetting />

      <Sheet open={adding} onClose={() => setAdding(false)} title={t('Qo‘shimcha dars')}>
        {adding && <ExtraLesson groups={groups.data?.data ?? []} day={day < today ? today : day} onDone={() => setAdding(false)} />}
      </Sheet>
    </Screen>
  )
}
