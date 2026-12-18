import { useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Bot, CalendarClock, Check, ChevronRight, Clock, Minus, Plus, X } from 'lucide-react'
import type { Reminder, Rule, Student } from '@denotika/contracts'
import { reminderRuleInput } from '@denotika/contracts'
import { defaultReminder, localizeTemplate, previewReminder, REMINDER_VARIABLES, reminderDate } from '@denotika/contracts/reminder'
import { api, apiPage, fetchAll, idemKey } from '../lib/api.ts'
import { errorCode } from '../lib/errors.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ConfirmSheet, Empty, ErrorState, Field, FilterChips, IconButton, ListSkeleton, LoadMore, Progress, Screen, SectionTitle, Segmented, Sheet, Switch, Textarea, TimePicker } from '../ui.tsx'
import { formatInstant } from '../lib/format.ts'
import { getsMessages } from '../lib/students.ts'
import { haptic } from '../lib/telegram.ts'
import { useBack } from '../lib/back.ts'
import { reminderHint, reminderReason, reminderStatus, TONE_CLASS } from '../lib/reminderStatus.ts'
import { language, t, tStored } from '../lib/i18n.ts'

/** "3 kun oldin" / "Muddat kuni" / "2 kun keyin" */
function whenLabel(offset: number): string {
  if (offset === 0) return t('Muddat kuni')
  return offset < 0 ? t('Muddatdan {n} kun oldin', { n: -offset }) : t('Muddatdan {n} kun keyin', { n: offset })
}

/** Our own standard text shows in the coach's language; their own text as written. */
const shownTemplate = (template: string) => localizeTemplate(template, language()) ?? template

const sampleValues = (coachName: string): Record<string, string> => ({
  student_name: 'Jasur Nazarov', amount_due: '450 000', due_date: reminderDate('2026-01-05', language()), coach_name: coachName, event_name: t('Yanvar oyi'),
})

function Bubble({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-accent text-accent-text" aria-hidden="true"><Bot size={15} /></span>
      <p className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-surface px-3 py-2 text-[0.82rem] leading-snug whitespace-pre-wrap text-text">{text}</p>
    </div>
  )
}

function RuleForm({ rule, onDone }: { rule: Rule | null; onDone: () => void }) {
  const { coachId, coaches } = useAuth()
  const queryClient = useQueryClient()
  const coachName = coaches.find(c => c.id === coachId)?.full_name ?? t('Murabbiy')
  const initial = rule?.days_offset ?? -3
  const [when, setWhen] = useState<'before' | 'on' | 'after'>(initial < 0 ? 'before' : initial === 0 ? 'on' : 'after')
  const [days, setDays] = useState(Math.abs(initial) || 3)
  const [localTime, setLocalTime] = useState(rule?.local_time?.slice(0, 5) ?? '09:00')
  const [template, setTemplate] = useState(() => rule ? shownTemplate(rule.template) : defaultReminder(language()))
  const [error, setError] = useState<unknown>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const offset = when === 'on' ? 0 : when === 'before' ? -days : days

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['rules', coachId] })
  const save = useMutation({
    mutationFn: () => {
      const parsed = reminderRuleInput.safeParse({ days_offset: offset, local_time: localTime, template: template.trim(), enabled: rule?.enabled ?? true })
      if (!parsed.success) throw new Error(t('Xabar matnini tekshiring: faqat quyidagi tugmalar orqali qo‘shilgan {…} so‘zlar ishlaydi.'))
      return rule
        ? api('PATCH', `/reminder-rules/${rule.id}`, { days_offset: offset, local_time: localTime, template: parsed.data.template }, idemKey())
        : api('POST', '/reminder-rules', parsed.data, idemKey())
    },
    onSuccess: () => { haptic('success'); invalidate(); onDone() },
    onError: e => { setError(errorCode(e) === 'CONFLICT' ? new Error(t('Shu kun va vaqt uchun eslatma allaqachon bor.')) : e); haptic('error') },
  })
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/reminder-rules/${rule!.id}`, undefined, idemKey()),
    onSuccess: () => { haptic('success'); invalidate(); onDone() },
    onError: e => { setError(e); haptic('error') },
  })

  const insert = (key: string) => {
    haptic('selection')
    const el = textRef.current
    const token = `{${key}}`
    if (!el) { setTemplate(text => text + token); return }
    const start = el.selectionStart ?? template.length
    const end = el.selectionEnd ?? template.length
    setTemplate(template.slice(0, start) + token + template.slice(end))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length) })
  }
  const sample = sampleValues(coachName)

  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); setError(null); save.mutate() }}>
      <Field label={t('Qachon yuborilsin')}>
        <Segmented label={t('Qachon yuborilsin')} value={when} onChange={setWhen}
          options={[{ value: 'before', label: t('Oldin') }, { value: 'on', label: t('Muddat kuni') }, { value: 'after', label: t('Keyin') }]} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {when !== 'on' ? (
          <Field label={when === 'before' ? t('Necha kun oldin') : t('Necha kun keyin')}>
            <div className="flex min-h-[50px] items-center justify-between rounded-[14px] border border-border-strong bg-bg px-1.5">
              <button type="button" aria-label={t('Kamaytirish')} className="press flex h-10 w-10 items-center justify-center rounded-xl bg-surface disabled:opacity-40" disabled={days <= 1} onClick={() => { haptic('selection'); setDays(d => Math.max(1, d - 1)) }}><Minus size={16} /></button>
              <span className="num text-lg">{days}<span className="ml-1 text-xs font-semibold not-italic text-hint">{t('{n} kun', { n: days }).replace(/^\d+ /, '')}</span></span>
              <button type="button" aria-label={t('Ko‘paytirish')} className="press flex h-10 w-10 items-center justify-center rounded-xl bg-surface disabled:opacity-40" disabled={days >= 30} onClick={() => { haptic('selection'); setDays(d => Math.min(30, d + 1)) }}><Plus size={16} /></button>
            </div>
          </Field>
        ) : <div />}
        <Field label={t('Soat|time')}><TimePicker value={localTime} onChange={setLocalTime} title={t('Soat|time')} /></Field>
      </div>
      <p className="-mt-1 text-xs text-hint">{t('{when}, soat {time} da — faqat qarzi bor o‘quvchilar uchun.', { when: whenLabel(offset), time: localTime })}</p>

      <Field label={t('Xabar matni')}>
        <Textarea ref={textRef} rows={4} value={template} onChange={e => setTemplate(e.target.value)} />
      </Field>
      <p className="-mt-2 text-xs text-hint">{localizeTemplate(template.trim(), language()) ? t('Standart matn har bir ota-onaga uning o‘z tilida boradi.') : t('O‘zingiz yozgan matn hammaga shu tilda boradi.')}</p>
      <div className="-mt-2 space-y-1.5">
        <p className="text-xs text-hint">{t('Bosing — matnga avtomatik to‘ldiriladigan joy qo‘shiladi:')}</p>
        <div className="flex flex-wrap gap-1.5">
          {REMINDER_VARIABLES.map(v => (
            <button key={v.key} type="button" onClick={() => insert(v.key)} className="press rounded-full border border-border-strong bg-surface px-2.5 py-1 text-xs font-semibold text-[#b4bcc6]">+ {t(v.label)}</button>
          ))}
        </div>
      </div>
      <div className="space-y-2 rounded-2xl border border-border bg-bg p-3">
        <p className="text-[0.7rem] font-semibold tracking-[0.1em] text-hint uppercase">{t('Ota-ona ko‘radi')}</p>
        <Bubble text={previewReminder(template, sample)} />
      </div>

      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" full loading={save.isPending}>{rule ? t('Saqlash') : t('Qo‘shish')}</Button>
      {rule && <Button variant="danger" full onClick={() => setConfirmDelete(true)}>{t('O‘chirish')}</Button>}
      <ConfirmSheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('Eslatmani o‘chirish')}
        body={t('“{when}” eslatmasi endi yuborilmaydi.', { when: whenLabel(rule?.days_offset ?? 0) })}
        confirmLabel={t('O‘chirish')}
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
      />
    </form>
  )
}

export function Reminders() {
  useBack('/app/more')
  const { coachId, coaches } = useAuth()
  const queryClient = useQueryClient()
  const coachName = coaches.find(c => c.id === coachId)?.full_name ?? t('Murabbiy')
  const [editing, setEditing] = useState<Rule | 'new' | null>(null)
  const [onlyProblems, setOnlyProblems] = useState(false)
  // Settings and history are separate tabs; ?tab=history opens the history directly.
  const [params, setParams] = useSearchParams()
  const tab: 'settings' | 'history' = params.get('tab') === 'history' ? 'history' : 'settings'
  const setTab = (next: 'settings' | 'history') => setParams(next === 'history' ? { tab: 'history' } : {}, { replace: true })

  const rules = useQuery({ queryKey: ['rules', coachId], queryFn: () => fetchAll<Rule>('/reminder-rules') })
  const students = useQuery({ queryKey: ['students', coachId], queryFn: () => fetchAll<Student>('/students') })
  const history = useInfiniteQuery({
    queryKey: ['reminders', coachId],
    queryFn: ({ pageParam }) => apiPage<Reminder>('/reminder-history', pageParam, 20),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next_cursor ?? null,
  })

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api('PATCH', `/reminder-rules/${id}`, { enabled }, idemKey()),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['rules', coachId] }),
    onError: () => haptic('error'),
  })
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'retry' | 'dismiss' }) => api('POST', `/reminder-history/${id}/resolve`, { action }, idemKey()),
    onSuccess: () => { haptic('success'); void queryClient.invalidateQueries({ queryKey: ['reminders', coachId] }) },
    onError: () => haptic('error'),
  })

  const roster = (students.data?.data ?? []).filter(s => !s.archived_at)
  const linked = roster.filter(getsMessages).length
  const unlinked = roster.length - linked
  const sortedRules = [...(rules.data?.data ?? [])].sort((a, b) => a.days_offset - b.days_offset || a.local_time.localeCompare(b.local_time))
  const activeRules = sortedRules.filter(r => r.enabled).length
  const items = history.data?.pages.flatMap(p => p.data) ?? []
  const problem = (r: Reminder) => ['failed', 'blocked', 'unknown', 'unlinked'].includes(r.status)
  const shown = onlyProblems ? items.filter(problem) : items
  const problems = items.filter(problem).length
  const sample = sampleValues(coachName)

  return (
    <Screen
      title={t('Eslatmalar')}
      subtitle={t('Bot qarzdorlarning ota-onasiga o‘zi yozadi')}
      action={tab === 'settings' ? <IconButton label={t('Eslatma qo‘shish')} onClick={() => setEditing('new')}><Plus size={22} strokeWidth={2.8} /></IconButton> : undefined}
    >
      <FilterChips label={t('Eslatmalar bo‘limi')} value={tab} onChange={setTab} options={[
        { id: 'settings', label: t('Sozlamalar') },
        { id: 'history', label: problems > 0 ? t('Tarix · {n} muammo', { n: problems }) : t('Tarix') },
      ]} />

      {tab === 'settings' && <>
      <Card className="space-y-3.5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent/12 text-accent" aria-hidden="true"><CalendarClock size={20} /></span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold">{activeRules > 0 ? t('{n} ta avtomatik eslatma yoqilgan', { n: activeRules }) : t('Avtomatik eslatmalar o‘chiq')}</p>
            <p className="mt-0.5 text-xs text-hint">{t('To‘lov muddati yaqinlashganda yoki o‘tib ketganda bot ota-onaga Telegram’da xabar yuboradi. To‘langan bo‘lsa — yubormaydi.')}</p>
          </div>
        </div>
        {students.data && roster.length > 0 && (
          <div className="space-y-2 rounded-2xl bg-surface p-3">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-hint">{t('Eslatma oladiganlar')}</span>
              <span className="font-semibold"><b className="num text-sm">{linked}</b> / {roster.length}</span>
            </div>
            <Progress value={linked / roster.length} />
            {unlinked > 0 && (
              <Link to="/app/students?filter=unlinked" className="press flex items-center gap-2 pt-1 text-xs text-warning">
                <AlertTriangle size={14} className="flex-none" aria-hidden="true" />
                <span className="flex-1">{t('{n} ta ota-onaga eslatma bormaydi — ulash kerak', { n: unlinked })}</span>
                <span className="font-semibold underline">{t('Ko‘rish')}</span>
              </Link>
            )}
          </div>
        )}
      </Card>

      <section>
        <SectionTitle>{t('Qachon yuboriladi')}</SectionTitle>
        {rules.isPending ? <ListSkeleton rows={3} avatar={false} /> : rules.isError ? <ErrorState error={rules.error} onRetry={() => void rules.refetch()} /> : sortedRules.length === 0 ? (
          <Empty title={t('Eslatma yo‘q')} hint={t('Masalan, muddatdan 3 kun oldin soat 09:00 da eslatma qo‘shing.')} action={<Button onClick={() => setEditing('new')}>{t('Qo‘shish')}</Button>} />
        ) : (
          <div className="space-y-2">
            {sortedRules.map(rule => (
              <Card key={rule.id} className={`space-y-3 transition-opacity ${rule.enabled ? '' : 'opacity-60'}`}>
                <div className="flex items-center gap-3">
                  <button type="button" className="press min-w-0 flex-1 text-left" onClick={() => setEditing(rule)} aria-label={t('{when} eslatmasini tahrirlash', { when: whenLabel(rule.days_offset) })}>
                    <p className="font-semibold">{whenLabel(rule.days_offset)}</p>
                    <p className="flex items-center gap-1 text-xs text-hint"><Clock size={12} aria-hidden="true" />{t('soat {time} · tahrirlash', { time: rule.local_time.slice(0, 5) })}</p>
                  </button>
                  <Switch checked={rule.enabled} label={rule.enabled ? t('O‘chirish|off') : t('Yoqish')} disabled={toggle.isPending && toggle.variables?.id === rule.id} onChange={enabled => toggle.mutate({ id: rule.id, enabled })} />
                </div>
                <button type="button" className="block w-full text-left" onClick={() => setEditing(rule)} tabIndex={-1} aria-hidden="true">
                  <Bubble text={previewReminder(shownTemplate(rule.template), sample)} />
                </button>
              </Card>
            ))}
          </div>
        )}
      </section>
      </>}

      {tab === 'history' && <section>
        <SectionTitle action={items.some(problem) ? (
          <button type="button" onClick={() => { haptic('selection'); setOnlyProblems(v => !v) }} aria-pressed={onlyProblems}
            className={`press shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${onlyProblems ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}>
            {t('Muammolilar')}
          </button>
        ) : undefined}>{t('Yuborilganlar')}</SectionTitle>
        {history.isPending ? <ListSkeleton rows={3} /> : history.isError ? <ErrorState error={history.error} onRetry={() => void history.refetch()} /> : shown.length === 0 ? (
          <Empty title={onlyProblems ? t('Muammo yo‘q') : t('Hali hech narsa yuborilmagan')} hint={onlyProblems ? undefined : t('Bot yuborgan har bir eslatma shu yerda ko‘rinadi.')} />
        ) : (
          <div className="space-y-2">
            {shown.map(item => {
              const status = reminderStatus(item.status)
              const hint = reminderHint(item.status)
              const reason = reminderReason(item.reason)
              const canRetry = item.status === 'failed' || item.status === 'unknown'
              const canDismiss = canRetry || item.status === 'blocked'
              return (
                <Card key={item.id} className="space-y-2 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/app/students/${item.student_id}`} className="press flex min-w-0 items-center gap-1 font-semibold"><span className="truncate">{item.student_name}</span><ChevronRight size={14} className="shrink-0 text-hint" aria-hidden="true" /></Link>
                    <span className={`chip shrink-0 ${TONE_CLASS[status.tone]}`}>
                      {status.tone === 'ok' ? <Check size={12} aria-hidden="true" /> : status.tone === 'bad' ? <X size={12} aria-hidden="true" /> : null}{status.label}
                    </span>
                  </div>
                  <p className="text-xs text-hint">{item.purpose === 'absence' ? `${t('Davomat')} · ` : ''}{tStored(item.recipient_label)} · {formatInstant(item.sent_at ?? item.created_at, true)}{reason ? ` · ${reason}` : ''}</p>
                  {hint && <p className="text-xs text-[#b4bcc6]">{hint}</p>}
                  {(canDismiss || item.status === 'unlinked') && (
                    <div className="flex gap-2 pt-0.5">
                      {canRetry && <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'retry' })} disabled={resolve.isPending}>{t('Qayta yuborish')}</Button>}
                      {canDismiss && <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'dismiss' })} disabled={resolve.isPending}>{t('Yopish')}</Button>}
                    </div>
                  )}
                </Card>
              )
            })}
            <LoadMore hasMore={history.hasNextPage} loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()} />
          </div>
        )}
      </section>}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? t('Yangi eslatma') : t('Eslatmani tahrirlash')}>
        {editing !== null && <RuleForm key={editing === 'new' ? 'new' : editing.id} rule={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Sheet>
    </Screen>
  )
}

