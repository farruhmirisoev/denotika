import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { BarChart3, Plus, SlidersHorizontal, X } from 'lucide-react'
import { phone as phoneSchema, studentInput, parseSom, type Group, type Plan } from '@denotika/contracts'
import { formatSom } from '@denotika/contracts/money'
import { api, fetchAll, idemKey } from '../lib/api.ts'
import { useAuth } from '../session.tsx'
import { Avatar, Button, Card, DatePicker, Empty, ErrorState, Field, FilterChips, IconButton, Input, ListSkeleton, Screen, SearchField, Select, Sheet } from '../ui.tsx'
import { groupSeats, normalizePhone, somInputValue } from '../lib/format.ts'
import { BirthDateField } from '../features/BirthDateField.tsx'
import { SexChoice } from '../features/SexChoice.tsx'
import { haptic } from '../lib/telegram.ts'
import { getsMessages, AGE_BUCKETS, pickBucket, SEX_BUCKETS, TENURE_BUCKETS } from '../lib/students.ts'
import type { Student } from '@denotika/contracts'
import { t } from '../lib/i18n.ts'

function AddStudent({ onDone }: { onDone: () => void }) {
  const { coachId } = useAuth()
  const queryClient = useQueryClient()
  const [fullName, setFullName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [sex, setSex] = useState<'male' | 'female' | null>(null)
  const [joinedOn, setJoinedOn] = useState('')
  const [studentPhone, setStudentPhone] = useState('')
  const [parentPhone, setParentPhone] = useState('')
  const [parentName, setParentName] = useState('')
  const [relationship, setRelationship] = useState<'mother' | 'father' | 'guardian'>('guardian')
  const [groupId, setGroupId] = useState('')
  const [planId, setPlanId] = useState('')
  const [amount, setAmount] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [error, setError] = useState<unknown>(null)

  const plans = useQuery({ queryKey: ['plans', coachId], queryFn: () => fetchAll<Plan>('/plans') })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })
  const picked = groups.data?.data.find(g => g.id === groupId)
  const pickedFull = picked?.capacity && (picked.student_count ?? 0) >= picked.capacity ? `${picked.student_count}/${picked.capacity}` : ''

  const pickPlan = (id: string) => {
    setPlanId(id)
    const plan = plans.data?.data.find(p => p.id === id)
    if (plan) {
      setAmount(somInputValue(plan.amount_minor))
      if (!startsOn) setStartsOn(new Date().toISOString().slice(0, 10))
    }
  }
  const planMinor = (() => { try { return parseSom(amount.trim()) } catch { return '' } })()

  const create = useMutation({
    mutationFn: () => {
      const parsed = studentInput.safeParse({
        full_name: fullName.trim(), parent_phone: normalizePhone(parentPhone) || null,
        phone: normalizePhone(studentPhone) || null,
        parent_name: parentName.trim(), relationship,
        group_id: groupId || null,
        ...(birthDate ? { birth_date: birthDate } : {}),
        ...(sex ? { sex } : {}),
        ...(joinedOn ? { joined_on: joinedOn } : {}),
        ...(planId ? { plan_id: planId, amount_minor: planMinor, starts_on: startsOn } : {}),
      })
      if (!parsed.success) throw new Error(t('Ism, telefon raqamlari va reja ma’lumotlarini to‘g‘ri kiriting'))
      return api('POST', '/students', parsed.data, idemKey())
    },
    onSuccess: () => {
      haptic('success')
      void queryClient.invalidateQueries({ queryKey: ['students'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', coachId] })
      void queryClient.invalidateQueries({ queryKey: ['groups', coachId] })
      onDone()
    },
    onError: e => { setError(e); haptic('error') },
  })

  return (
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(null); create.mutate() }}>
        <Field label={t('O‘quvchi ismi')}>
          <Input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Jasur Nazarov" />
        </Field>
        <BirthDateField label={t('Tug‘ilgan sana (ixtiyoriy)')} value={birthDate} onChange={setBirthDate} />
        <SexChoice value={sex} onChange={setSex} />
        <BirthDateField label={t('Kelgan sana (bo‘sh qolsa — bugun)')} value={joinedOn} onChange={setJoinedOn} minYear={1970} />
        <Field label={t('Ota-ona telefoni (ixtiyoriy)')}>
          <Input inputMode="tel" value={parentPhone} onChange={e => setParentPhone(e.target.value)} placeholder="90 123 45 67" />
        </Field>
        <Field label={t('O‘quvchi telefoni (ixtiyoriy)')}>
          <Input inputMode="tel" value={studentPhone} onChange={e => setStudentPhone(e.target.value)} placeholder="90 123 45 67" />
        </Field>
        <Field label={t('Ota-ona ismi (ixtiyoriy)')}>
          <Input value={parentName} onChange={e => setParentName(e.target.value)} placeholder="Nodira" />
        </Field>
        <Field label={t('Qarindoshlik')}>
          <Select value={relationship} onChange={v => setRelationship(v as typeof relationship)} title={t('Qarindoshlik')}
            options={[{ value: 'guardian', label: t('Vasiy') }, { value: 'mother', label: t('Ona') }, { value: 'father', label: t('Ota') }]} />
        </Field>
        <Field label={t('Guruh (ixtiyoriy)')}>
          <Select value={groupId} onChange={setGroupId} title={t('Guruh')} placeholder={t('Guruhsiz')}
            options={[{ value: '', label: t('Guruhsiz') }, ...(groups.data?.data ?? []).map(g => {
              const seats = groupSeats(g.student_count ?? 0, g.capacity)
              return { value: g.id, label: seats ? `${g.name} · ${seats.full ? t('to‘lgan') : t('{n} bo‘sh', { n: seats.free })}` : g.name }
            })]} />
        </Field>
        {pickedFull && <p className="-mt-1 rounded-xl bg-warning/14 px-3 py-2 text-xs text-warning">{t('Guruh to‘lgan ({places}). Baribir qo‘shiladi.', { places: pickedFull })}</p>}
        <Field label={t('Reja (ixtiyoriy)')}>
          <Select value={planId} onChange={pickPlan} title={t('Reja')} placeholder={t('Rejasiz')}
            options={[{ value: '', label: t('Rejasiz') }, ...(plans.data?.data ?? []).map(p => ({ value: p.id, label: p.name }))]} />
        </Field>
        {planId && (
          <>
            <Field label={t('Oylik narx (so‘m)')} hint={t('Reja narxi avtomatik to‘ldirildi — o‘zgartirish mumkin.')}>
              <Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
            </Field>
            <Field label={t('Boshlanish sanasi')}>
              <DatePicker value={startsOn} onChange={setStartsOn} title={t('Boshlanish sanasi')} />
            </Field>
          </>
        )}
        {error ? <ErrorState error={error} /> : null}
        <Button type="submit" full loading={create.isPending} disabled={fullName.trim().length < 2 || (!!parentPhone.trim() && !phoneSchema.safeParse(normalizePhone(parentPhone)).success) || (!!studentPhone.trim() && !phoneSchema.safeParse(normalizePhone(studentPhone)).success) || (!!planId && (!planMinor || !startsOn))}>{t('Qo‘shish')}</Button>
      </form>
  )
}

type Filter = 'all' | 'debt' | 'paid' | 'unlinked' | 'paused' | 'stopped'

export function Students() {
  const { coachId } = useAuth()
  const [adding, setAdding] = useState(false)
  // Filter and search live in the URL so they survive opening a student and
  // coming back (and so other screens can deep-link, e.g. ?filter=unlinked).
  const [params, setParams] = useSearchParams()
  // 'archived' is the old name of 'stopped'; old links keep working.
  const rawFilter = params.get('filter') === 'archived' ? 'stopped' : params.get('filter') ?? ''
  const filter = (['all', 'debt', 'paid', 'unlinked', 'paused', 'stopped'].includes(rawFilter) ? rawFilter : 'all') as Filter
  const query = params.get('q') ?? ''
  const update = (key: string, value: string) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (value && !(key === 'filter' && value === 'all')) next.set(key, value); else next.delete(key)
    return next
  }, { replace: true })
  const setFilter = (value: Filter) => update('filter', value)
  const setQuery = (value: string) => update('q', value)
  const list = useQuery({
    queryKey: ['students', coachId],
    queryFn: () => fetchAll<Student>('/students'),
  })
  const groups = useQuery({ queryKey: ['groups', coachId], queryFn: () => fetchAll<Group>('/groups') })

  // Stopped students stay out of every list except their own filter.
  const everyone = list.data?.data ?? []
  const isStopped = (s: Student) => s.status ? s.status === 'stopped' : !!s.archived_at
  const all = everyone.filter(s => !isStopped(s))
  const archived = everyone.filter(isStopped)
  const paused = all.filter(s => s.status === 'paused')
  // Extra filters from Statistika or the filter sheet: ?jins=&yosh=&staj=
  const extra = { jins: pickBucket(SEX_BUCKETS, params.get('jins')), yosh: pickBucket(AGE_BUCKETS, params.get('yosh')), staj: pickBucket(TENURE_BUCKETS, params.get('staj')) }
  const extraActive = Object.entries(extra).filter(([, b]) => b) as [keyof typeof extra, NonNullable<typeof extra.jins>][]
  const passesExtra = (s: Student) => extraActive.every(([, b]) => b.test(s))
  const [filtersOpen, setFiltersOpen] = useState(false)
  const owes = (student: Student) => BigInt(student.balance_minor) > 0n
  const unlinked = (student: Student) => !getsMessages(student)
  const counts = { all: all.length, debt: all.filter(owes).length, paid: all.filter(s => !owes(s)).length, unlinked: all.filter(unlinked).length, paused: paused.length, stopped: archived.length }
  const needle = query.trim().toLowerCase()
  const matches = (s: Student) => filter === 'all' || (filter === 'debt' ? owes(s) : filter === 'paid' ? !owes(s) : filter === 'paused' ? s.status === 'paused' : unlinked(s))
  const digits = needle.replace(/\D/g, '')
  const visible = (filter === 'stopped' ? archived : all.filter(matches)).filter(passesExtra)
    .filter(s => !needle || s.full_name.toLowerCase().includes(needle) || (!!s.telegram && s.telegram.toLowerCase().includes(needle.replace(/^@/, ''))) || (digits.length >= 3 && ((s.parent_phone ?? '').includes(digits) || (s.phone ?? '').includes(digits))))
  const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: t('Hammasi') },
    { id: 'debt', label: t('Qarzdor') },
    { id: 'paid', label: t('To‘lagan') },
    ...(counts.unlinked > 0 || filter === 'unlinked' ? [{ id: 'unlinked' as const, label: t('Ulanmagan') }] : []),
    ...(counts.paused > 0 || filter === 'paused' ? [{ id: 'paused' as const, label: t('Pauzada') }] : []),
    ...(counts.stopped > 0 || filter === 'stopped' ? [{ id: 'stopped' as const, label: t('To‘xtatilgan') }] : []),
  ]

  return (
    <Screen
      title={t('O‘quvchilar')}
      subtitle={`${t('{n} ta|students', { n: all.length })} · ${t('{n} guruh', { n: groups.data?.data.length ?? 0 })}`}
      action={<IconButton label={t('O‘quvchi qo‘shish')} onClick={() => setAdding(true)}><Plus size={22} strokeWidth={2.8} /></IconButton>}
    >
      <Sheet open={adding} onClose={() => setAdding(false)} title={t('Yangi o‘quvchi')}>
        <AddStudent onDone={() => setAdding(false)} />
      </Sheet>
      {everyone.length > 0 && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1"><SearchField value={query} onChange={setQuery} placeholder={t('Ism, telefon yoki @telegram')} /></div>
            <button type="button" aria-label={`${t('Filtr')}${extraActive.length ? ` (${extraActive.length})` : ''}`} onClick={() => { haptic('light'); setFiltersOpen(true) }}
              className={`press relative flex h-12 w-12 flex-none items-center justify-center rounded-[14px] border ${extraActive.length ? 'border-accent text-accent' : 'border-border-strong text-hint'} bg-card`}>
              <SlidersHorizontal size={18} aria-hidden="true" />
              {extraActive.length > 0 && <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[0.68rem] font-bold text-accent-text">{extraActive.length}</span>}
            </button>
            <Link to="/app/student-stats" aria-label={t('Statistika')} onClick={() => haptic('light')} className="press flex h-12 w-12 flex-none items-center justify-center rounded-[14px] border border-border-strong bg-card text-hint">
              <BarChart3 size={18} aria-hidden="true" />
            </Link>
          </div>
          <FilterChips label={t('Holat bo‘yicha saralash')} value={filter} onChange={setFilter} options={filters.map(f => ({ ...f, count: counts[f.id] }))} />
          {extraActive.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {extraActive.map(([key, bucket]) => (
                <button key={key} type="button" onClick={() => update(key, '')} aria-label={t('{name} filtrini olib tashlash', { name: bucket.label })}
                  className="press inline-flex items-center gap-1 rounded-full bg-accent/14 px-3 py-1.5 text-xs font-semibold text-accent">
                  {key === 'yosh' ? t('{range} yosh', { range: bucket.label }) : key === 'staj' ? `${t('Qatnagan')}: ${bucket.label}` : bucket.label}<X size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title={t('Filtr')}>
        <div className="space-y-4">
          {([['jins', t('Jinsi'), SEX_BUCKETS], ['yosh', t('Yosh'), AGE_BUCKETS], ['staj', t('Qatnagan'), TENURE_BUCKETS]] as const).map(([key, label, buckets]) => (
            <div key={key} className="space-y-2">
              <span className="label">{label}</span>
              <div className="flex flex-wrap gap-2">
                {buckets.map(bucket => {
                  const on = params.get(key) === bucket.id
                  return (
                    <button key={bucket.id} type="button" aria-pressed={on} onClick={() => { haptic('selection'); update(key, on ? '' : bucket.id) }}
                      className={`press rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? 'border-accent bg-accent text-accent-text' : 'border-border-strong bg-surface text-[#b4bcc6]'}`}>
                      {bucket.label} <span className="opacity-60">{(filter === 'stopped' ? archived : all).filter(bucket.test).length}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => { for (const key of ['jins', 'yosh', 'staj']) update(key, '') }}>{t('Tozalash')}</Button>
            <Button onClick={() => setFiltersOpen(false)}>{t('Ko‘rsatish')} · {visible.length}</Button>
          </div>
        </div>
      </Sheet>
      {list.isPending ? <ListSkeleton rows={6} /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.data && everyone.length === 0 ? (
        <Empty title={t('Hozircha o‘quvchi yo‘q')} hint={t('Birinchi o‘quvchini qo‘shing va to‘lovlarni kuzating.')} action={<Button onClick={() => setAdding(true)}>{t('Qo‘shish')}</Button>} />
      ) : list.data && visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-hint">{all.length === 0 && filter !== 'stopped' ? t('Faol o‘quvchi yo‘q') : t('Hech kim topilmadi')}</p>
      ) : (
        <div className="space-y-2">
          {visible.map(student => {
            const debt = owes(student)
            return (
              <Link key={student.id} to={`/app/students/${student.id}`} className="press block">
                <Card className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={student.full_name} src={student.avatar_url} status={isStopped(student) || student.status === 'paused' ? 'idle' : debt ? 'debt' : 'paid'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{student.full_name}</p>
                    <p className="truncate text-xs text-hint">{student.plan_name ?? t('Rejasiz')}{student.group_name ? ` · ${student.group_name}` : ''}</p>
                  </div>
                  {student.status === 'paused' && !debt ? <span className="shrink-0 text-xs font-semibold text-warning">{t('Pauzada')}</span>
                    : debt
                    ? <span className="num shrink-0 text-[0.95rem] text-danger">−{formatSom(student.balance_minor)}</span>
                    : <span className="shrink-0 text-xs font-semibold text-success">{t('To‘langan')}</span>}
                </Card>
              </Link>
            )
          })}
        </div>
      )}
    </Screen>
  )
}
