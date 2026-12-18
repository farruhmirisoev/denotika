import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Check, Clock3, MoreHorizontal, X } from 'lucide-react'
import { lessonPatchInput, type AttendanceStatus, type LessonDetail, type LessonPatch } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, Chip, ConfirmSheet, DatePicker, DetailSkeleton, Empty, ErrorState, Eyebrow, Field, IconButton, Input, Screen, SectionTitle, Sheet, TimePicker } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { ATTENDANCE, dayMonth, invalidateSchedule, isoWeekday, weekdayShort } from '../lib/schedule.ts'
import { t, tStored } from '../lib/i18n.ts'

const OPTIONS: { value: AttendanceStatus; icon: typeof Check; on: string }[] = [
  { value: 'present', icon: Check, on: 'bg-accent text-accent-text' },
  { value: 'late', icon: Clock3, on: 'bg-warning text-bg' },
  { value: 'absent', icon: X, on: 'bg-flare text-text' },
]
const REASONS = ['Bayram', 'Zal band', 'Murabbiy kasal', 'Musobaqa']

function MarkButtons({ value, onChange, disabled, name }: { value: AttendanceStatus; onChange: (next: AttendanceStatus) => void; disabled?: boolean; name: string }) {
  return (
    <div role="radiogroup" aria-label={t('{name} davomati', { name })} className="grid grid-cols-3 gap-1.5">
      {OPTIONS.map(option => {
        const on = option.value === value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => { haptic('selection'); onChange(option.value) }}
            className={`press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-[0.8rem] font-semibold transition-colors disabled:opacity-50 ${on ? option.on : 'border border-border-strong text-hint'}`}
          >
            <Icon size={15} strokeWidth={2.6} aria-hidden="true" />
            {ATTENDANCE[option.value].label}
          </button>
        )
      })}
    </div>
  )
}

function MoveLesson({ lesson, onDone }: { lesson: LessonDetail; onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [date, setDate] = useState(lesson.date)
  const [start, setStart] = useState(lesson.starts_at)
  const [end, setEnd] = useState(lesson.ends_at)
  const move = useMutation({
    mutationFn: () => {
      const parsed = lessonPatchInput.safeParse({ lesson_date: date, starts_at: start, ends_at: end })
      if (!parsed.success) throw new Error(t('Tugash vaqti boshlanishidan keyin bo‘lsin.'))
      return api('PATCH', `/lessons/${lesson.id}`, parsed.data)
    },
    onSuccess: () => { haptic('success'); invalidateSchedule(queryClient, coachId); onDone() },
    onError: () => haptic('error'),
  })
  return (
    <div className="space-y-3">
      <p className="text-sm text-hint">{t('Faqat shu dars ko‘chadi — haftalik jadval o‘zgarmaydi.')}</p>
      <Field label={t('Sana')}><DatePicker value={date} onChange={setDate} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('Boshlanishi')}><TimePicker value={start} onChange={setStart} title={t('Boshlanish vaqti')} /></Field>
        <Field label={t('Tugashi')}><TimePicker value={end} onChange={setEnd} title={t('Tugash vaqti')} /></Field>
      </div>
      {move.isError ? <ErrorState error={move.error} /> : null}
      <Button full loading={move.isPending} onClick={() => move.mutate()}>{t('Ko‘chirish')}</Button>
    </div>
  )
}

export function Lesson() {
  const { id = '' } = useParams()
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  useBack('/app/schedule')

  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({})
  const [menu, setMenu] = useState(false)
  const [moving, setMoving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const lesson = useQuery({ queryKey: ['lesson', coachId, id], queryFn: () => api<{ data: LessonDetail }>('GET', `/lessons/${id}`) })
  const refresh = () => invalidateSchedule(queryClient, coachId)

  const save = useMutation({
    mutationFn: (payload: { student_id: string; status: AttendanceStatus }[]) => api<{ data: { saved: number; notified: number } }>('PUT', `/lessons/${id}/attendance`, { marks: payload }),
    onSuccess: result => {
      haptic('success'); setMarks({}); refresh()
      const sent = result.data.notified
      setNotice(sent > 0 ? t('Davomat saqlandi. {n} ta ota-onaga xabar yuboriladi.', { n: sent }) : t('Davomat saqlandi.'))
    },
    onError: () => haptic('error'),
  })
  const patch = useMutation({
    mutationFn: (data: LessonPatch) => api('PATCH', `/lessons/${id}`, data),
    onSuccess: () => { haptic('success'); setCancelling(false); setReason(''); refresh() },
    onError: () => haptic('error'),
  })

  if (lesson.isPending) return <DetailSkeleton />
  if (lesson.isError) return <Screen title={t('Dars')}><ErrorState error={lesson.error} onRetry={() => void lesson.refetch()} /></Screen>

  const data = lesson.data.data
  const roster = data.roster
  // Unmarked students start as present: marking a full class is a few taps.
  const statusOf = (studentId: string, saved: AttendanceStatus | null): AttendanceStatus => marks[studentId] ?? saved ?? 'present'
  const current = roster.map(entry => ({ student_id: entry.student_id, status: statusOf(entry.student_id, entry.status) }))
  const count = (status: AttendanceStatus) => current.filter(mark => mark.status === status).length
  const neverMarked = roster.every(entry => !entry.status)
  const dirty = neverMarked ? roster.length > 0 : roster.some(entry => statusOf(entry.student_id, entry.status) !== entry.status)
  const locked = data.cancelled || data.is_future
  const setMark = (studentId: string, status: AttendanceStatus) => { setNotice(null); setMarks(prev => ({ ...prev, [studentId]: status })) }

  return (
    <Screen
      title={data.group_name}
      subtitle={`${weekdayShort(isoWeekday(data.date))}, ${dayMonth(data.date)} · ${data.starts_at}–${data.ends_at}`}
      action={<IconButton tone="ghost" label={t('Dars amallari')} onClick={() => setMenu(true)}><MoreHorizontal size={20} /></IconButton>}
    >
      {data.cancelled ? (
        <Card className="space-y-3 border-flare/40 bg-flare/8">
          <div>
            <p className="font-semibold text-danger">{t('Dars bekor qilingan')}</p>
            {data.cancel_reason && <p className="mt-0.5 text-sm text-hint">{t('Sabab')}: {tStored(data.cancel_reason)}</p>}
          </div>
          <Button variant="ghost" full loading={patch.isPending} onClick={() => patch.mutate({ cancelled: false })}>{t('Darsni tiklash')}</Button>
        </Card>
      ) : data.is_future ? (
        <Card><p className="text-sm text-hint">{t('Davomatni dars kuni belgilash mumkin. Hozircha ro‘yxatni ko‘rib chiqing.')}</p></Card>
      ) : null}

      <div className="grid grid-cols-3 gap-2">
        {OPTIONS.map(option => (
          <Card key={option.value} className="space-y-1 p-3">
            <Eyebrow>{ATTENDANCE[option.value].label}</Eyebrow>
            <p className={`num text-[1.4rem] leading-none ${option.value === 'absent' && count('absent') > 0 ? 'text-danger' : option.value === 'late' && count('late') > 0 ? 'text-warning' : ''}`}>{locked && neverMarked ? '—' : count(option.value)}</p>
          </Card>
        ))}
      </div>

      <section>
        <SectionTitle action={!locked && roster.length > 0 ? (
          <button type="button" className="press text-sm font-semibold text-accent" onClick={() => { haptic('selection'); setNotice(null); setMarks(Object.fromEntries(roster.map(entry => [entry.student_id, 'present' as const]))) }}>
            {t('Hammasi keldi')}
          </button>
        ) : undefined}>
          {t('O‘quvchilar')} · {roster.length}
        </SectionTitle>
        {neverMarked && !locked && roster.length > 0 && (
          <p className="mb-2.5 px-0.5 text-xs text-hint">{t('Hali belgilanmagan: hammaga “Keldi” qo‘yilgan. Kelmaganlarni belgilab, saqlang.')}</p>
        )}
        {roster.length === 0 ? (
          <Empty title={t('Guruhda o‘quvchi yo‘q')} hint={t('Guruhga o‘quvchi qo‘shing — davomat ro‘yxati shu yerda paydo bo‘ladi.')} action={<Link to={`/app/groups/${data.group_id}`} className="btn btn-primary">{t('Guruhni ochish')}</Link>} />
        ) : (
          <div className="space-y-2">
            {roster.map(entry => (
              <Card key={entry.student_id} className="space-y-2.5 p-3">
                <div className="flex items-center gap-3">
                  <Link to={`/app/students/${entry.student_id}`} className="press shrink-0"><Avatar name={entry.full_name} src={entry.avatar_url} size={36} /></Link>
                  <p className="min-w-0 flex-1 truncate font-semibold">{entry.full_name}</p>
                  {entry.archived && <Chip>{t('Arxivda')}</Chip>}
                  {!entry.status && !locked && !neverMarked && <span className="shrink-0 text-xs text-warning">{t('Yangi')}</span>}
                </div>
                <MarkButtons name={entry.full_name} value={statusOf(entry.student_id, entry.status)} disabled={locked} onChange={status => setMark(entry.student_id, status)} />
              </Card>
            ))}
          </div>
        )}
      </section>

      {save.isError ? <ErrorState error={save.error} /> : null}
      {notice && !dirty ? <p className="text-center text-sm font-semibold text-success" role="status">{notice}</p> : null}
      {!locked && roster.length > 0 ? (
        <div className="sticky bottom-[calc(max(env(safe-area-inset-bottom),16px)+76px)] z-[5]">
          <Button full loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(current)}>
            {dirty ? (neverMarked ? t('Davomatni saqlash') : t('O‘zgarishlarni saqlash')) : t('Saqlangan')}
          </Button>
        </div>
      ) : null}

      <Sheet open={menu} onClose={() => setMenu(false)} title={t('Dars')}>
        <div className="space-y-2">
          <button type="button" className="option-row" onClick={() => { setMenu(false); setMoving(true) }}>{t('Boshqa vaqtga ko‘chirish')}</button>
          {data.cancelled
            ? <button type="button" className="option-row" onClick={() => { setMenu(false); patch.mutate({ cancelled: false }) }}>{t('Darsni tiklash')}</button>
            : <button type="button" className="option-row text-danger" onClick={() => { setMenu(false); setCancelling(true) }}>{t('Darsni bekor qilish')}</button>}
          <Link to={`/app/groups/${data.group_id}`} className="option-row">{t('Guruh va jadvalni ochish')}</Link>
        </div>
      </Sheet>
      <Sheet open={moving} onClose={() => setMoving(false)} title={t('Darsni ko‘chirish')}>
        {moving && <MoveLesson lesson={data} onDone={() => setMoving(false)} />}
      </Sheet>
      <ConfirmSheet
        open={cancelling}
        onClose={() => setCancelling(false)}
        title={t('Darsni bekor qilish')}
        body={t('Faqat shu dars bekor bo‘ladi. Haftalik jadval va to‘lovlar o‘zgarmaydi.')}
        confirmLabel={t('Bekor qilish')}
        loading={patch.isPending}
        error={patch.error}
        onConfirm={() => patch.mutate({ cancelled: true, cancel_reason: reason.trim() })}
      >
        <div className="flex flex-wrap gap-2">
          {REASONS.map(item => (
            <button key={item} type="button" onClick={() => { haptic('selection'); setReason(item) }}
              className={`press min-h-9 rounded-full border px-3 text-sm font-semibold ${reason === item ? 'border-text bg-text text-bg' : 'border-border-strong text-hint'}`}>{tStored(item)}</button>
          ))}
        </div>
        <Field label={t('Sabab (ixtiyoriy)')}><Input value={tStored(reason)} maxLength={200} onChange={e => setReason(e.target.value)} placeholder={t('Masalan: zal ta’mirda')} /></Field>
      </ConfirmSheet>
    </Screen>
  )
}
