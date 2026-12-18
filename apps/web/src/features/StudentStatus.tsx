import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { STOP_REASONS, type StatusEvent, type Student } from '@denotika/contracts'
import { api } from '../lib/api.ts'
import { formatDateDisplay, todayISO } from '../lib/format.ts'
import { invalidateMoney } from '../lib/queries.ts'
import { formatDuration, STATUS } from '../lib/students.ts'
import { haptic } from '../lib/telegram.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, ConfirmSheet, DatePicker, ErrorState, Eyebrow, Field, Input, Sheet } from '../ui.tsx'
import { t, tStored, type Key } from '../lib/i18n.ts'

type Action = 'pause' | 'resume' | 'stop' | 'restart'

const SHEET: Record<Action, { title: Key; confirm: Key; body: Key; date: Key }> = {
  pause: { title: 'Pauza', confirm: 'Pauzaga qo‘yish', date: 'Qachondan', body: 'Pauza vaqtida oylik to‘lov yozilmaydi. Shu davrga oldindan to‘langan pul balansga qaytadi.' },
  resume: { title: 'Davom ettirish', confirm: 'Davom ettirish', date: 'Qachondan', body: 'Oylik to‘lov keyingi muddatdan yana yoziladi.' },
  stop: { title: 'Mashg‘ulotni to‘xtatish', confirm: 'To‘xtatish', date: 'Oxirgi kun', body: 'Reja to‘xtaydi, o‘quvchi «To‘xtatilgan» ro‘yxatiga o‘tadi. To‘lovlar tarixi saqlanadi, istalgan vaqt qayta boshlash mumkin.' },
  restart: { title: 'Qayta boshlash', confirm: 'Qayta boshlash', date: 'Qachondan', body: 'Oxirgi reja shu kundan keyingi muddatdan davom etadi. Oradagi oylar uchun to‘lov yozilmaydi.' },
}
const PAUSE_REASONS = ['Kasallik', 'Ta’til', 'Safar']
const EVENT_LABEL: Record<StatusEvent['status'], Key> = { active: 'Davom etdi', paused: 'Pauza', stopped: 'To‘xtatildi' }

/** Status, time trained and the history of pauses and stops, with the actions
 * that change them. Days are counted by the server from the history. */
export function StudentStatus({ student }: { student: Student }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [action, setAction] = useState<Action | null>(null)
  const [on, setOn] = useState(todayISO())
  const [reason, setReason] = useState('')
  const [undoing, setUndoing] = useState(false)

  const history = useQuery({
    queryKey: ['student-history', coachId, student.id],
    queryFn: () => api<{ data: StatusEvent[] }>('GET', `/students/${student.id}/history`),
  })
  const refresh = () => {
    haptic('success'); setAction(null); setUndoing(false)
    invalidateMoney(queryClient, coachId)
    for (const key of [['student', coachId, student.id], ['students', coachId], ['student-history', coachId, student.id], ['groups', coachId]]) void queryClient.invalidateQueries({ queryKey: key })
  }
  const change = useMutation({
    mutationFn: (next: Action) => api('POST', `/students/${student.id}/${next}`, { on, reason: reason.trim() }),
    onSuccess: refresh,
    onError: () => haptic('error'),
  })
  const undo = useMutation({
    mutationFn: () => api('POST', `/students/${student.id}/undo-status`, {}),
    onSuccess: refresh,
    onError: () => haptic('error'),
  })
  const open = (next: Action) => { haptic('light'); change.reset(); setOn(todayISO()); setReason(''); setAction(next) }

  const status = student.status ?? (student.archived_at ? 'stopped' : 'active')
  const events = history.data?.data ?? []
  // Same rule as the server: only the latest pause or stop, for 30 days.
  const last = events[events.length - 1]
  const canUndo = !!last && status !== 'active' && last.status === status && history.dataUpdatedAt - Date.parse(last.created_at) < 30 * 86_400_000
  const min = action === 'resume' ? student.paused_on ?? undefined : action === 'restart' ? student.stopped_on ?? undefined : student.joined_on
  const reasons = action === 'stop' ? [...STOP_REASONS] : action === 'pause' ? PAUSE_REASONS : []

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{t('Qatnashish')}</Eyebrow>
        <Chip tone={status === 'active' ? 'success' : status === 'paused' ? 'warning' : undefined}>
          {STATUS[status]}{status === 'paused' && student.paused_on ? ` · ${t('{date} dan', { date: formatDateDisplay(student.paused_on) })}` : ''}
        </Chip>
      </div>
      <div className="grid grid-cols-2 gap-2.5 text-xs text-hint">
        <div className="rounded-xl bg-surface px-3 py-2.5">{t('Qatnagan')}<p className="mt-0.5 text-sm font-semibold text-text">{formatDuration(student.active_days ?? 0)}</p></div>
        <div className="rounded-xl bg-surface px-3 py-2.5">{t('Kelgan')}<p className="mt-0.5 text-sm font-semibold text-text">{student.joined_on ? formatDateDisplay(student.joined_on) : '—'}</p></div>
      </div>
      {(student.paused_days ?? 0) > 0 && <p className="text-xs text-hint">{t('Pauzada jami: {time}', { time: formatDuration(student.paused_days ?? 0) })}</p>}

      {events.length > 0 && (
        <ol className="space-y-1.5 border-l border-border-strong pl-3 text-xs" aria-label={t('Qatnashish tarixi')}>
          <li className="text-hint"><span className="text-text">{student.joined_on ? formatDateDisplay(student.joined_on) : ''}</span> · {t('Boshladi')}</li>
          {events.map((event, index) => (
            <li key={event.id} className="text-hint">
              <span className="text-text">{formatDateDisplay(event.on_date)}</span> · {event.status === 'active' && events[index - 1]?.status === 'stopped' ? t('Qayta boshladi') : t(EVENT_LABEL[event.status])}
              {event.reason ? ` · ${tStored(event.reason)}` : ''}
            </li>
          ))}
        </ol>
      )}

      {status === 'active' && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => open('pause')}>{t('Pauza')}</Button>
          <Button variant="ghost" onClick={() => open('stop')}>{t('To‘xtatish')}</Button>
        </div>
      )}
      {status === 'paused' && (
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => open('resume')}>{t('Davom ettirish')}</Button>
          <Button variant="ghost" onClick={() => open('stop')}>{t('To‘xtatish')}</Button>
        </div>
      )}
      {status === 'stopped' && <Button full onClick={() => open('restart')}>{t('Qayta boshlash')}</Button>}
      {canUndo && (
        <button type="button" onClick={() => { haptic('light'); undo.reset(); setUndoing(true) }} className="press flex min-h-11 w-full items-center justify-center gap-2 text-sm font-semibold text-hint">
          <Undo2 size={16} aria-hidden="true" />{status === 'stopped' ? t('To‘xtatishni bekor qilish') : t('Pauzani bekor qilish')}
        </button>
      )}
      <ConfirmSheet
        open={undoing}
        onClose={() => setUndoing(false)}
        title={status === 'stopped' ? t('To‘xtatishni bekor qilish') : t('Pauzani bekor qilish')}
        body={t('Xato bosilgan bo‘lsa. Hammasi avvalgidek bo‘ladi: olib tashlangan oylar qaytadi, reja davom etadi.')}
        confirmLabel={t('Bekor qilish')}
        loading={undo.isPending}
        error={undo.error}
        onConfirm={() => undo.mutate()}
      />

      <Sheet open={!!action} onClose={() => setAction(null)} title={action ? t(SHEET[action].title) : ''}>
        {action && (
          <div className="space-y-3">
            <p className="text-sm text-hint">{t(SHEET[action].body)}</p>
            <Field label={t(SHEET[action].date)}><DatePicker value={on} onChange={setOn} min={min} title={t(SHEET[action].date)} /></Field>
            {reasons.length > 0 && (
              <div className="space-y-2">
                <span className="label">{t('Sabab (ixtiyoriy)')}</span>
                <div className="flex flex-wrap gap-2">
                  {reasons.map(text => (
                    <button key={text} type="button" aria-pressed={reason === text} onClick={() => { haptic('selection'); setReason(reason === text ? '' : text) }}
                      className={`press rounded-full border px-3 py-1.5 text-xs font-semibold ${reason === text ? 'border-accent bg-accent text-accent-text' : 'border-border-strong bg-surface text-[#b4bcc6]'}`}>
                      {tStored(text)}
                    </button>
                  ))}
                </div>
                <Input value={tStored(reason)} onChange={e => setReason(e.target.value)} maxLength={200} placeholder={t('Yoki o‘zingiz yozing')} aria-label={t('Sabab')} />
              </div>
            )}
            {change.isError && <ErrorState error={change.error} />}
            <Button full variant={action === 'stop' ? 'danger' : 'primary'} loading={change.isPending} disabled={!on} onClick={() => change.mutate(action)}>{t(SHEET[action].confirm)}</Button>
          </div>
        )}
      </Sheet>
    </Card>
  )
}
