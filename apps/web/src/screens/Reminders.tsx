import { useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, Bot, CalendarClock, Check, ChevronRight, Clock, Minus, Plus, X } from 'lucide-react'
import type { Reminder, Rule, Student } from '@denotika/contracts'
import { reminderRuleInput } from '@denotika/contracts'
import { previewReminder, REMINDER_VARIABLES } from '@denotika/contracts/reminder'
import { api, apiPage, fetchAll, idemKey } from '../lib/api.ts'
import { errorCode } from '../lib/errors.ts'
import { useAuth } from '../session.tsx'
import { Button, Card, ConfirmSheet, Empty, ErrorState, Field, IconButton, ListSkeleton, LoadMore, Progress, Screen, SectionTitle, Segmented, Sheet, Switch, Textarea, TimePicker } from '../ui.tsx'
import { formatInstant } from '../lib/format.ts'
import { haptic } from '../lib/telegram.ts'

const DEFAULT_TEMPLATE = 'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati — {due_date}. Hurmat bilan, {coach_name}.'

const STATUS: Record<string, { label: string; tone: 'ok' | 'wait' | 'warn' | 'bad' }> = {
  sent: { label: 'Yuborildi', tone: 'ok' },
  queued: { label: 'Navbatda', tone: 'wait' },
  sending: { label: 'Yuborilmoqda', tone: 'wait' },
  retrying: { label: 'Qayta urinilmoqda', tone: 'warn' },
  failed: { label: 'Yuborilmadi', tone: 'bad' },
  blocked: { label: 'Botni bloklagan', tone: 'bad' },
  unlinked: { label: 'Ota-ona ulanmagan', tone: 'warn' },
  skipped: { label: 'Yuborilmadi', tone: 'wait' },
  unknown: { label: 'Aniq emas', tone: 'warn' },
}
const TONE_CLASS = { ok: 'bg-accent text-accent-text', wait: 'border border-border-strong bg-surface text-[#b4bcc6]', warn: 'bg-warning/14 text-warning', bad: 'bg-flare/15 text-danger' }
const STATUS_HINT: Record<string, string> = {
  blocked: 'Ota-ona botni to‘xtatgan. Undan botni qayta ishga tushirishni so‘rang.',
  unlinked: 'Ota-ona botga ulanmagan. O‘quvchi sahifasidagi “Ulash” havolasini yuboring.',
  failed: 'Telegram xabarni qabul qilmadi.',
  unknown: 'Xabar yetib borganini tasdiqlab bo‘lmadi. Qayta yuborsangiz, ikki marta borishi mumkin.',
}
const REASON: Record<string, string> = {
  RECIPIENT_LINKED: 'Ota-ona keyinroq ulandi',
  SCHEDULE_TOO_OLD: 'Yuborish vaqti o‘tib ketgan edi',
  MANUAL_RETRY: 'Qayta yuborildi',
  MANUALLY_DISMISSED: 'Yopilgan',
}

/** "3 kun oldin" / "Muddat kuni" / "2 kun keyin" */
function whenLabel(offset: number): string {
  if (offset === 0) return 'Muddat kuni'
  return offset < 0 ? `Muddatdan ${-offset} kun oldin` : `Muddatdan ${offset} kun keyin`
}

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
  const coachName = coaches.find(c => c.id === coachId)?.full_name ?? 'Murabbiy'
  const initial = rule?.days_offset ?? -3
  const [when, setWhen] = useState<'before' | 'on' | 'after'>(initial < 0 ? 'before' : initial === 0 ? 'on' : 'after')
  const [days, setDays] = useState(Math.abs(initial) || 3)
  const [localTime, setLocalTime] = useState(rule?.local_time?.slice(0, 5) ?? '09:00')
  const [template, setTemplate] = useState(rule?.template ?? DEFAULT_TEMPLATE)
  const [error, setError] = useState<unknown>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const offset = when === 'on' ? 0 : when === 'before' ? -days : days

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['rules', coachId] })
  const save = useMutation({
    mutationFn: () => {
      const parsed = reminderRuleInput.safeParse({ days_offset: offset, local_time: localTime, template: template.trim(), enabled: rule?.enabled ?? true })
      if (!parsed.success) throw new Error('Xabar matnini tekshiring: faqat quyidagi tugmalar orqali qo‘shilgan {…} so‘zlar ishlaydi.')
      return rule
        ? api('PATCH', `/reminder-rules/${rule.id}`, { days_offset: offset, local_time: localTime, template: parsed.data.template }, idemKey())
        : api('POST', '/reminder-rules', parsed.data, idemKey())
    },
    onSuccess: () => { haptic('success'); invalidate(); onDone() },
    onError: e => { setError(errorCode(e) === 'CONFLICT' ? new Error('Shu kun va vaqt uchun eslatma allaqachon bor.') : e); haptic('error') },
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
    if (!el) { setTemplate(t => t + token); return }
    const start = el.selectionStart ?? template.length
    const end = el.selectionEnd ?? template.length
    setTemplate(template.slice(0, start) + token + template.slice(end))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length) })
  }
  const sample = Object.fromEntries(REMINDER_VARIABLES.map(v => [v.key, v.key === 'coach_name' ? coachName : v.sample]))

  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); setError(null); save.mutate() }}>
      <Field label="Qachon yuborilsin">
        <Segmented label="Qachon yuborilsin" value={when} onChange={setWhen}
          options={[{ value: 'before', label: 'Oldin' }, { value: 'on', label: 'Muddat kuni' }, { value: 'after', label: 'Keyin' }]} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {when !== 'on' ? (
          <Field label={when === 'before' ? 'Necha kun oldin' : 'Necha kun keyin'}>
            <div className="flex min-h-[50px] items-center justify-between rounded-[14px] border border-border-strong bg-bg px-1.5">
              <button type="button" aria-label="Kamaytirish" className="press flex h-10 w-10 items-center justify-center rounded-xl bg-surface disabled:opacity-40" disabled={days <= 1} onClick={() => { haptic('selection'); setDays(d => Math.max(1, d - 1)) }}><Minus size={16} /></button>
              <span className="num text-lg">{days}<span className="ml-1 text-xs font-semibold not-italic text-hint">kun</span></span>
              <button type="button" aria-label="Ko‘paytirish" className="press flex h-10 w-10 items-center justify-center rounded-xl bg-surface disabled:opacity-40" disabled={days >= 30} onClick={() => { haptic('selection'); setDays(d => Math.min(30, d + 1)) }}><Plus size={16} /></button>
            </div>
          </Field>
        ) : <div />}
        <Field label="Soat"><TimePicker value={localTime} onChange={setLocalTime} title="Soat" /></Field>
      </div>
      <p className="-mt-1 text-xs text-hint">{whenLabel(offset)}, soat {localTime} da — faqat qarzi bor o‘quvchilar uchun.</p>

      <Field label="Xabar matni">
        <Textarea ref={textRef} rows={4} value={template} onChange={e => setTemplate(e.target.value)} />
      </Field>
      <div className="-mt-2 space-y-1.5">
        <p className="text-xs text-hint">Bosing — matnga avtomatik to‘ldiriladigan joy qo‘shiladi:</p>
        <div className="flex flex-wrap gap-1.5">
          {REMINDER_VARIABLES.map(v => (
            <button key={v.key} type="button" onClick={() => insert(v.key)} className="press rounded-full border border-border-strong bg-surface px-2.5 py-1 text-xs font-semibold text-[#b4bcc6]">+ {v.label}</button>
          ))}
        </div>
      </div>
      <div className="space-y-2 rounded-2xl border border-border bg-bg p-3">
        <p className="text-[0.7rem] font-semibold tracking-[0.1em] text-hint uppercase">Ota-ona ko‘radi</p>
        <Bubble text={previewReminder(template, sample)} />
      </div>

      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" full loading={save.isPending}>{rule ? 'Saqlash' : 'Qo‘shish'}</Button>
      {rule && <Button variant="danger" full onClick={() => setConfirmDelete(true)}>O‘chirish</Button>}
      <ConfirmSheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Eslatmani o‘chirish"
        body={`“${whenLabel(rule?.days_offset ?? 0)}” eslatmasi endi yuborilmaydi.`}
        confirmLabel="O‘chirish"
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
      />
    </form>
  )
}

export function Reminders() {
  const { coachId, coaches } = useAuth()
  const queryClient = useQueryClient()
  const coachName = coaches.find(c => c.id === coachId)?.full_name ?? 'Murabbiy'
  const [editing, setEditing] = useState<Rule | 'new' | null>(null)
  const [onlyProblems, setOnlyProblems] = useState(false)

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
  const linked = roster.filter(s => s.connection_status === 'linked').length
  const unlinked = roster.length - linked
  const sortedRules = [...(rules.data?.data ?? [])].sort((a, b) => a.days_offset - b.days_offset || a.local_time.localeCompare(b.local_time))
  const activeRules = sortedRules.filter(r => r.enabled).length
  const items = history.data?.pages.flatMap(p => p.data) ?? []
  const problem = (r: Reminder) => ['failed', 'blocked', 'unknown', 'unlinked'].includes(r.status)
  const shown = onlyProblems ? items.filter(problem) : items
  const sample = Object.fromEntries(REMINDER_VARIABLES.map(v => [v.key, v.key === 'coach_name' ? coachName : v.sample]))

  return (
    <Screen
      title="Eslatmalar"
      subtitle="Bot qarzdorlarning ota-onasiga o‘zi yozadi"
      action={<IconButton label="Eslatma qo‘shish" onClick={() => setEditing('new')}><Plus size={22} strokeWidth={2.8} /></IconButton>}
    >
      <Card className="space-y-3.5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent/12 text-accent" aria-hidden="true"><CalendarClock size={20} /></span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold">{activeRules > 0 ? `${activeRules} ta avtomatik eslatma yoqilgan` : 'Avtomatik eslatmalar o‘chiq'}</p>
            <p className="mt-0.5 text-xs text-hint">To‘lov muddati yaqinlashganda yoki o‘tib ketganda bot ota-onaga Telegram’da xabar yuboradi. To‘langan bo‘lsa — yubormaydi.</p>
          </div>
        </div>
        {students.data && roster.length > 0 && (
          <div className="space-y-2 rounded-2xl bg-surface p-3">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-hint">Botga ulangan ota-onalar</span>
              <span className="font-semibold"><b className="num text-sm">{linked}</b> / {roster.length}</span>
            </div>
            <Progress value={linked / roster.length} />
            {unlinked > 0 && (
              <Link to="/app/students?filter=unlinked" className="press flex items-center gap-2 pt-1 text-xs text-warning">
                <AlertTriangle size={14} className="flex-none" aria-hidden="true" />
                <span className="flex-1">{unlinked} ta ota-onaga eslatma bormaydi — ulash kerak</span>
                <span className="font-semibold underline">Ko‘rish</span>
              </Link>
            )}
          </div>
        )}
      </Card>

      <section>
        <SectionTitle>Qachon yuboriladi</SectionTitle>
        {rules.isPending ? <ListSkeleton rows={3} avatar={false} /> : rules.isError ? <ErrorState error={rules.error} onRetry={() => void rules.refetch()} /> : sortedRules.length === 0 ? (
          <Empty title="Eslatma yo‘q" hint="Masalan, muddatdan 3 kun oldin soat 09:00 da eslatma qo‘shing." action={<Button onClick={() => setEditing('new')}>Qo‘shish</Button>} />
        ) : (
          <div className="space-y-2">
            {sortedRules.map(rule => (
              <Card key={rule.id} className={`space-y-3 transition-opacity ${rule.enabled ? '' : 'opacity-60'}`}>
                <div className="flex items-center gap-3">
                  <button type="button" className="press min-w-0 flex-1 text-left" onClick={() => setEditing(rule)} aria-label={`${whenLabel(rule.days_offset)} eslatmasini tahrirlash`}>
                    <p className="font-semibold">{whenLabel(rule.days_offset)}</p>
                    <p className="flex items-center gap-1 text-xs text-hint"><Clock size={12} aria-hidden="true" />soat {rule.local_time.slice(0, 5)} · tahrirlash</p>
                  </button>
                  <Switch checked={rule.enabled} label={rule.enabled ? 'O‘chirish' : 'Yoqish'} disabled={toggle.isPending && toggle.variables?.id === rule.id} onChange={enabled => toggle.mutate({ id: rule.id, enabled })} />
                </div>
                <button type="button" className="block w-full text-left" onClick={() => setEditing(rule)} tabIndex={-1} aria-hidden="true">
                  <Bubble text={previewReminder(rule.template, sample)} />
                </button>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle action={items.some(problem) ? (
          <button type="button" onClick={() => { haptic('selection'); setOnlyProblems(v => !v) }} aria-pressed={onlyProblems}
            className={`press rounded-full border px-3 py-1.5 text-xs font-semibold ${onlyProblems ? 'border-text bg-text text-bg' : 'border-border-strong bg-card text-[#b4bcc6]'}`}>
            Faqat muammolilar
          </button>
        ) : undefined}>Yuborilganlar</SectionTitle>
        {history.isPending ? <ListSkeleton rows={3} /> : history.isError ? <ErrorState error={history.error} onRetry={() => void history.refetch()} /> : shown.length === 0 ? (
          <Empty title={onlyProblems ? 'Muammo yo‘q' : 'Hali hech narsa yuborilmagan'} hint={onlyProblems ? undefined : 'Bot yuborgan har bir eslatma shu yerda ko‘rinadi.'} />
        ) : (
          <div className="space-y-2">
            {shown.map(item => {
              const status = STATUS[item.status] ?? { label: item.status, tone: 'wait' as const }
              const hint = STATUS_HINT[item.status]
              const reason = item.reason ? REASON[item.reason] : undefined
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
                  <p className="text-xs text-hint">{item.recipient_label} · {formatInstant(item.sent_at ?? item.created_at, true)}{reason ? ` · ${reason}` : ''}</p>
                  {hint && <p className="text-xs text-[#b4bcc6]">{hint}</p>}
                  {(canDismiss || item.status === 'unlinked') && (
                    <div className="flex gap-2 pt-0.5">
                      {canRetry && <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'retry' })} disabled={resolve.isPending}>Qayta yuborish</Button>}
                      {canDismiss && <Button variant="ghost" onClick={() => resolve.mutate({ id: item.id, action: 'dismiss' })} disabled={resolve.isPending}>Yopish</Button>}
                    </div>
                  )}
                </Card>
              )
            })}
            <LoadMore hasMore={history.hasNextPage} loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()} />
          </div>
        )}
      </section>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Yangi eslatma' : 'Eslatmani tahrirlash'}>
        {editing !== null && <RuleForm key={editing === 'new' ? 'new' : editing.id} rule={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Sheet>
    </Screen>
  )
}

