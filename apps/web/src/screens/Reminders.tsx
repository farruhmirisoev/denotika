import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Reminder, Rule } from '@denotika/contracts'
import { reminderRuleInput } from '@denotika/contracts'
import { api, idemKey, type Page } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, Chip, Empty, ErrorState, Field, Input, Loading, Screen, Textarea } from '../ui.tsx'
import { haptic } from '../lib/telegram.ts'

const statusTone: Record<string, 'neutral' | 'danger' | 'success' | 'warning'> = {
  sent: 'success', queued: 'neutral', sending: 'neutral', retrying: 'warning',
  failed: 'danger', blocked: 'danger', unlinked: 'warning', skipped: 'neutral', unknown: 'warning',
}

function AddRule({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [daysOffset, setDaysOffset] = useState('-3')
  const [localTime, setLocalTime] = useState('09:00')
  const [template, setTemplate] = useState('Assalomu alaykum! {student_name}, {due_date} sanasida {amount_due} to‘lovi kutilmoqda. — {coach_name}')
  const [error, setError] = useState('')

  const create = useMutation({
    mutationFn: () => {
      const parsed = reminderRuleInput.safeParse({ days_offset: Number(daysOffset), local_time: localTime, template, enabled: true })
      if (!parsed.success) throw new Error('Kun siljishi (-30..30), vaqt (HH:MM) va matnni to‘g‘ri kiriting')
      return api('POST', '/reminder-rules', parsed.data, idemKey())
    },
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['rules', coachId] }); onDone() },
    onError: e => { setError((e as Error).message); haptic('error') },
  })

  return (
    <Card>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); setError(''); create.mutate() }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kun siljishi" hint="0 = muddat kuni">
            <Input inputMode="numeric" value={daysOffset} onChange={e => setDaysOffset(e.target.value)} />
          </Field>
          <Field label="Vaqt (mahalliy)">
            <Input type="time" value={localTime} onChange={e => setLocalTime(e.target.value)} />
          </Field>
        </div>
        <Field label="Matn" hint="{student_name} {amount_due} {due_date} {coach_name} {event_name}">
          <Textarea rows={3} value={template} onChange={e => setTemplate(e.target.value)} />
        </Field>
        {error && <ErrorState message={error} />}
        <div className="flex gap-2">
          <Button type="submit" full loading={create.isPending}>Qoida qo‘shish</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Bekor</Button>
        </div>
      </form>
    </Card>
  )
}

export function Reminders() {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const rules = useQuery({ queryKey: ['rules', coachId], queryFn: () => api<Page<Rule>>('GET', '/reminder-rules') })
  const history = useQuery({ queryKey: ['reminders', coachId], queryFn: () => api<Page<Reminder>>('GET', '/reminder-history') })

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api('PATCH', `/reminder-rules/${id}`, { enabled }, idemKey()),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['rules', coachId] }),
  })
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'retry' | 'dismiss' }) => api('POST', `/reminder-history/${id}/resolve`, { action }, idemKey()),
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['reminders', coachId] }) },
    onError: () => haptic('error'),
  })

  return (
    <Screen title="Eslatmalar" subtitle="Avtomatik qoidalar va yuborilish tarixi">
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wide text-hint">Qoidalar</h2>
          <Button variant="ghost" onClick={() => setAdding(v => !v)}>{adding ? 'Yopish' : '+ Qo‘shish'}</Button>
        </div>
        {adding && <AddRule onDone={() => setAdding(false)} />}
        {rules.isPending ? <Loading /> : null}
        {rules.data?.data.length === 0 && !adding ? <Empty title="Qoida yo‘q" hint="Muddatdan oldin avtomatik eslatma qo‘shing." /> : (
          <div className="space-y-2">
            {rules.data?.data.map(rule => (
              <Card key={rule.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {rule.days_offset === 0 ? 'Muddat kuni' : rule.days_offset < 0 ? `${-rule.days_offset} kun oldin` : `${rule.days_offset} kun keyin`} · {rule.local_time}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs text-hint">{rule.template}</p>
                </div>
                <Chip tone={rule.enabled ? 'success' : 'neutral'}>
                  <button className="font-semibold" onClick={() => toggle.mutate({ id: rule.id, enabled: !rule.enabled })}>
                    {rule.enabled ? 'Yoqiq' : 'O‘chiq'}
                  </button>
                </Chip>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-hint">Tarix</h2>
        {history.isPending ? <Loading /> : null}
        {history.isError ? <ErrorState message={(history.error as Error).message} onRetry={() => void history.refetch()} /> : null}
        {history.data?.data.length === 0 ? <Empty title="Tarix bo‘sh" hint="Yuborilgan eslatmalar shu yerda ko‘rinadi." /> : (
          <div className="space-y-2">
            {history.data?.data.map(item => (
              <Card key={item.id}>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold">{item.student_name}</p>
                  <Chip tone={statusTone[item.status] ?? 'neutral'}>{item.status}</Chip>
                </div>
                <p className="mt-0.5 text-xs text-hint">{item.recipient_label} · {new Date(item.created_at).toLocaleString('uz')}</p>
                {item.reason && <p className="mt-1 text-xs text-danger">{item.reason}</p>}
                {(item.status === 'failed' || item.status === 'blocked' || item.status === 'unknown') && (
                  <div className="mt-2 flex gap-2">
                    {item.status !== 'blocked' && <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'retry' })} disabled={resolve.isPending}>Qayta</Button>}
                    <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'dismiss' })} disabled={resolve.isPending}>Yopish</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>
    </Screen>
  )
}
