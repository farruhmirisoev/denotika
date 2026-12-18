import { test as base, expect, type Page, type Route } from '@playwright/test'

// In-memory stand-in for the Denotika API (functions/v1/api) and the Telegram
// WebApp SDK. State is per test; every request is recorded so specs can assert
// on exact payloads (minor units as decimal strings, idempotency keys, …).

export type Scenario = 'coach' | 'parent' | 'contact_required' | 'onboarding'

type Json = Record<string, unknown>
type Recorded = { method: string; path: string; query: URLSearchParams; body: Json | null; headers: Record<string, string> }
type Reply = { status: number; json: unknown }

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const som = (n: number) => String(n * 100)

const COACH_ID = uuid(1)
export const GROUP_U12 = uuid(11)
const GROUP_U14 = uuid(12)
const PLAN_ID = uuid(21)
const COLLECTION_ID = uuid(401)

type MStudent = { id: string; full_name: string; group: string; group_id: string | null; parent_phone: string | null; student_linked?: boolean; parent_name: string; linked: boolean; phone?: string | null; telegram?: string | null; notes?: string; relationship?: string; avatar?: string | null; archived_at?: string | null; birth_date?: string | null
  sex?: 'male' | 'female' | null; joined_on?: string; paused_on?: string | null; stopped_reason?: string | null; plan?: { name: string; plan_id: string; price: string } | null
  history?: { id: string; status: 'active' | 'paused' | 'stopped'; on_date: string; reason: string; created_at: string }[] }
type MCharge = { id: string; student_id: string; title: string; amount_minor: string; balance_minor: string; due_date: string; kind: 'subscription' | 'collection' | 'refund'; collection_id?: string; written_off_minor?: string; from_credit_minor?: string; cancelled_at?: string | null }
type MRule = { id: string; days_offset: number; local_time: string; template: string; enabled: boolean }
type MSlot = { id: string; group_id: string; weekday: number; starts_at: string; ends_at: string }
type MLesson = { id: string; schedule_id: string | null; original_date: string | null; group_id: string; date: string; starts_at: string; ends_at: string; cancelled: boolean; cancel_reason: string | null }
type Mark = 'present' | 'late' | 'absent'

/** "Today" as the test browser sees it (playwright.config pins Asia/Tashkent). */
export function localISO(offsetDays = 0): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date())
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}
const isoDow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const plusDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

type MPayment = { id: string; student_id: string; amount_minor: string; method: 'cash' | 'card_transfer'; received_at: string; reversed_at: string | null; reversal_reason?: string | null; allocations: { charge_id: string; amount_minor: string }[]; credit_minor?: string }

export class MockApi {
  readonly requests: Recorded[] = []
  readonly unmocked: string[] = []
  /** Force a reply for `METHOD /path` (e.g. to simulate a server outage). */
  readonly overrides = new Map<string, Reply>()
  linkStatus: 'pending' | 'active' = 'pending'
  onboarded = false
  /** The coach deleted their account: the next session starts from the first page. */
  closed = false
  private seq = 1000
  plans = [{ id: PLAN_ID, name: 'Oylik', amount_minor: som(450_000), archived_at: null as string | null }]
  archivedGroups = new Set<string>()
  collectionCancelled = false
  /** A coach who has set nothing up yet: no groups, plans or students. */
  blank = false

  students: MStudent[] = [
    { id: uuid(101), full_name: 'Jasur Nazarov', group: 'U-12', group_id: GROUP_U12, parent_phone: '+998901234567', parent_name: 'Nodira', linked: false, sex: 'male', joined_on: '2025-09-01' },
    { id: uuid(102), full_name: 'Dilnoza Rahimova', group: 'U-12', group_id: GROUP_U12, parent_phone: '+998901112233', parent_name: 'Akmal', linked: true, sex: 'female', joined_on: '2023-02-10', birth_date: '2013-07-12' },
    { id: uuid(103), full_name: 'Madina Aliyeva', group: 'U-14', group_id: GROUP_U14, parent_phone: '+998907654321', parent_name: 'Zarina', linked: false, sex: 'female', joined_on: '2026-10-01', birth_date: '2016-05-04' },
    { id: uuid(104), full_name: 'Bekzod Sobirov', group: 'U-14', group_id: GROUP_U14, parent_phone: '+998935550011', parent_name: '', linked: false, sex: 'male', joined_on: '2021-06-15', birth_date: '2010-01-20',
      history: [{ id: uuid(901), status: 'paused', on_date: '2024-11-01', reason: 'Kasallik', created_at: '2024-11-01T09:00:00Z' }, { id: uuid(902), status: 'active', on_date: '2025-03-01', reason: '', created_at: '2025-03-01T09:00:00Z' }] },
  ]
  charges: MCharge[] = [
    { id: uuid(201), student_id: uuid(101), title: 'Dekabr · oylik', amount_minor: som(450_000), balance_minor: som(450_000), due_date: '2026-12-08', kind: 'subscription' },
    { id: uuid(202), student_id: uuid(103), title: 'Dekabr · oylik', amount_minor: som(500_000), balance_minor: som(500_000), due_date: '2026-12-05', kind: 'subscription' },
    { id: uuid(203), student_id: uuid(103), title: 'Respublika turniri', amount_minor: som(200_000), balance_minor: som(200_000), due_date: '2026-12-01', kind: 'collection', collection_id: COLLECTION_ID },
    { id: uuid(204), student_id: uuid(102), title: 'Dekabr · oylik', amount_minor: som(450_000), balance_minor: '0', due_date: '2026-12-08', kind: 'subscription' },
    { id: uuid(205), student_id: uuid(102), title: 'Respublika turniri', amount_minor: som(200_000), balance_minor: '0', due_date: '2026-12-01', kind: 'collection', collection_id: COLLECTION_ID },
  ]
  rules: MRule[] = [
    { id: uuid(501), days_offset: -2, local_time: '09:00', template: 'Hurmatli ota-ona, {student_name} uchun {amount_due} so‘m to‘lov {due_date} kuni.', enabled: true },
  ]
  payments: MPayment[] = [
    { id: uuid(301), student_id: uuid(102), amount_minor: som(450_000), method: 'card_transfer', received_at: '2026-12-02T09:00:00Z', reversed_at: null, allocations: [{ charge_id: uuid(204), amount_minor: som(450_000) }] },
  ]

  // U-12 trains today and in two days at 18:00; U-14 has no schedule yet.
  slots: MSlot[] = [
    { id: uuid(701), group_id: GROUP_U12, weekday: isoDow(localISO()), starts_at: '18:00', ends_at: '19:30' },
    { id: uuid(702), group_id: GROUP_U12, weekday: isoDow(localISO(2)), starts_at: '18:00', ends_at: '19:30' },
  ]
  lessons: MLesson[] = []
  marks = new Map<string, Map<string, Mark>>()
  absenceNotify = false

  constructor(readonly scenario: Scenario) {}

  /** GET /schedule, same rules as public.lesson_calendar. */
  calendar(from: string, to: string) {
    const items: (MLesson & { id: string | null })[] = []
    for (let day = from; day <= to; day = plusDays(day, 1)) {
      for (const slot of this.slots.filter(s => s.weekday === isoDow(day))) {
        if (this.lessons.some(l => l.schedule_id === slot.id && l.original_date === day)) continue
        items.push({ id: null, schedule_id: slot.id, original_date: day, group_id: slot.group_id, date: day, starts_at: slot.starts_at, ends_at: slot.ends_at, cancelled: false, cancel_reason: null })
      }
    }
    items.push(...this.lessons.filter(l => l.date >= from && l.date <= to))
    return items.sort((a, b) => a.date.localeCompare(b.date) || a.starts_at.localeCompare(b.starts_at)).map(item => {
      const marks = item.id ? [...(this.marks.get(item.id)?.values() ?? [])] : []
      const slot = this.slots.find(s => s.id === item.schedule_id)
      return {
        ...item, group_name: item.group_id === GROUP_U12 ? 'U-12' : 'U-14', extra: !item.schedule_id,
        moved: !!slot && (item.date !== item.original_date || item.starts_at !== slot.starts_at),
        student_count: this.students.filter(s => s.group_id === item.group_id && !s.archived_at).length,
        marked_count: marks.length, present_count: marks.filter(m => m !== 'absent').length, absent_count: marks.filter(m => m === 'absent').length,
      }
    })
  }

  ensureLesson(scheduleId: string, date: string): MLesson | null {
    const existing = this.lessons.find(l => l.schedule_id === scheduleId && l.original_date === date)
    if (existing) return existing
    const slot = this.slots.find(s => s.id === scheduleId)
    if (!slot || slot.weekday !== isoDow(date)) return null
    const lesson = { id: uuid(++this.seq), schedule_id: slot.id, original_date: date, group_id: slot.group_id, date, starts_at: slot.starts_at, ends_at: slot.ends_at, cancelled: false, cancel_reason: null }
    this.lessons.push(lesson)
    return lesson
  }

  lessonDetail(lesson: MLesson) {
    const marks = this.marks.get(lesson.id) ?? new Map<string, Mark>()
    const roster = this.students.filter(s => marks.has(s.id) || (s.group_id === lesson.group_id && !s.archived_at))
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
      .map(s => ({ student_id: s.id, full_name: s.full_name, avatar_url: null, status: marks.get(s.id) ?? null, marked_at: null, archived: !!s.archived_at }))
    return { ...lesson, group_name: lesson.group_id === GROUP_U12 ? 'U-12' : 'U-14', extra: !lesson.schedule_id, is_future: lesson.date > localISO(), roster }
  }

  attendanceFor(studentId: string, month: string) {
    const items = this.lessons.filter(l => !l.cancelled && l.date.startsWith(month) && this.marks.get(l.id)?.has(studentId))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(l => ({ lesson_id: l.id, lesson_date: l.date, starts_at: l.starts_at, ends_at: l.ends_at, group_id: l.group_id, group_name: l.group_id === GROUP_U12 ? 'U-12' : 'U-14', status: this.marks.get(l.id)!.get(studentId)! }))
    const count = (status: Mark) => items.filter(i => i.status === status).length
    const marked = items.length
    return { present: count('present'), late: count('late'), absent: count('absent'), marked, rate: marked ? Math.round(((count('present') + count('late')) / marked) * 100) : null, items }
  }

  groupSlots(groupId: string) {
    return this.slots.filter(s => s.group_id === groupId).sort((a, b) => a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at))
  }

  profile = { full_name: 'Sardor Karimov', city: 'Toshkent', sport: 'Kurash' }
  coach() {
    return { id: COACH_ID, ...this.profile, timezone: 'Asia/Tashkent', monthly_price_minor: som(450_000) }
  }

  credit: Record<string, bigint> = {}
  /** Mirrors private.apply_credit: credit pays monthly charges, oldest first. */
  applyCredit(studentId: string) {
    for (const c of this.charges.filter(c => c.student_id === studentId && c.kind === 'subscription' && c.balance_minor !== '0').sort((a, b) => a.due_date.localeCompare(b.due_date))) {
      const part = [this.credit[studentId] ?? 0n, BigInt(c.balance_minor)].reduce((a, b) => a < b ? a : b)
      c.balance_minor = (BigInt(c.balance_minor) - part).toString()
      this.credit[studentId] = (this.credit[studentId] ?? 0n) - part
    }
  }

  balance(studentId: string): bigint {
    return this.charges.filter(c => c.student_id === studentId).reduce((sum, c) => sum + BigInt(c.balance_minor), 0n)
  }

  /** Mirrors private.student_days: walk the history from the start date. */
  days(s: MStudent) {
    const day = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86_400_000
    const today = day(localISO())
    let state = 'active'; let cursor = day(s.joined_on ?? '2026-12-01'); let a = 0; let p = 0
    for (const ev of s.history ?? []) {
      const upto = Math.max(day(ev.on_date), cursor)
      if (state === 'active') a += upto - cursor; else if (state === 'paused') p += upto - cursor
      state = ev.status; cursor = upto
    }
    if (today > cursor) { if (state === 'active') a += today - cursor; else if (state === 'paused') p += today - cursor }
    return { active_days: a, paused_days: p }
  }

  planOf(s: MStudent) { return s.plan === undefined ? { name: 'Oylik', plan_id: PLAN_ID, price: som(450_000) } : s.plan }
  studentDto(s: MStudent) {
    const balance = this.balance(s.id)
    return {
      id: s.id, coach_id: COACH_ID, full_name: s.full_name, phone: s.phone ?? null, telegram: s.telegram ?? null, parent_phone: s.parent_phone,
      parent_name: s.parent_name, relationship: s.relationship ?? 'guardian', notes: s.notes ?? '', archived_at: s.archived_at ?? null,
      balance_minor: balance.toString(), overdue_minor: balance.toString(),
      next_due: '2027-01-08', group_name: s.group, plan_name: this.planOf(s)?.name ?? null, connection_status: s.linked ? 'linked' : 'pending',
      student_status: s.student_linked ? 'linked' : 'unlinked', avatar_path: s.avatar ?? null, avatar_url: s.avatar ? `data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7` : null,
      last_paid_at: this.payments.find(p => p.student_id === s.id && !p.reversed_at)?.received_at ?? null,
      credit_minor: (this.credit[s.id] ?? 0n).toString(), monthly_minor: this.planOf(s)?.price ?? null, birth_date: s.birth_date ?? null,
      sex: s.sex ?? null, joined_on: s.joined_on ?? '2026-12-01', paused_on: s.paused_on ?? null, stopped_reason: s.stopped_reason ?? null,
      stopped_on: s.archived_at ? s.archived_at.slice(0, 10) : null,
      status: s.archived_at ? 'stopped' : s.paused_on ? 'paused' : 'active', ...this.days(s),
    }
  }

  paymentDto(p: MPayment) {
    const student = this.students.find(s => s.id === p.student_id)
    const titles = p.allocations.map(a => this.charges.find(c => c.id === a.charge_id)?.title).filter(Boolean).join(', ')
    return { id: p.id, student_id: p.student_id, full_name: student?.full_name ?? '', amount_minor: p.amount_minor, method: p.method, received_at: p.received_at, reversed_at: p.reversed_at, reversal_reason: p.reversal_reason ?? null, titles, group_ids: student?.group_id ? [student.group_id] : [], credit_minor: p.credit_minor ?? '0' }
  }

  /** Same filters as GET /payments and /payments/totals on the real API. */
  filteredPayments(query: URLSearchParams) {
    const from = query.get('from'), to = query.get('to'), method = query.get('method'), group = query.get('group_id'), q = query.get('q')?.toLowerCase(), studentId = query.get('student_id'), status = query.get('status')
    return this.payments.map(p => this.paymentDto(p)).filter(p =>
      (!studentId || p.student_id === studentId) && (!from || p.received_at >= from) && (!to || p.received_at < to) &&
      (!method || p.method === method) && (!group || p.group_ids.includes(group)) && (!q || p.full_name.toLowerCase().includes(q)) &&
      (!status || (status === 'reversed' ? !!p.reversed_at : !p.reversed_at)))
  }

  last(method: string, path: string | RegExp): Recorded | undefined {
    return [...this.requests].reverse().find(r => r.method === method && (typeof path === 'string' ? r.path === path : path.test(r.path)))
  }

  /** The language the user picked (app_users.language). */
  language: string | null = null
  private session() {
    const base = { token: 'test-session-token', user_id: uuid(900), session_id: uuid(901), first_name: 'Sardor', phone: '+998900000000', language: this.language }
    if ((this.scenario === 'contact_required' || this.closed) && this.linkStatus !== 'active') return { ...base, status: 'contact_required', contexts: [], phone: null }
    if (this.scenario === 'parent') return { ...base, status: 'active', contexts: [], first_name: 'Nodira' }
    if (this.scenario === 'onboarding' && !this.onboarded) return { ...base, status: 'active', contexts: [] }
    return { ...base, status: 'active', contexts: [this.coach()] }
  }

  collectionArchivedAt: string | null = null
  capacity: Record<string, number | null> = { [GROUP_U12]: 3 }
  collectionDto() {
    const members = this.charges.filter(c => c.collection_id === COLLECTION_ID)
    const total = members.reduce((sum, c) => sum + BigInt(c.amount_minor), 0n)
    const balance = members.reduce((sum, c) => sum + BigInt(c.balance_minor), 0n)
    return { id: COLLECTION_ID, title: 'Respublika turniri', kind: 'tournament', due_date: '2026-12-20', amount_minor: som(200_000), total_minor: total.toString(), collected_minor: (total - balance).toString(), student_count: members.length, paid_count: members.filter(c => c.balance_minor === '0').length, archived_at: this.collectionArchivedAt }
  }

  chargeDto(c: MCharge) {
    return { ...c, full_name: this.students.find(s => s.id === c.student_id)?.full_name ?? '' }
  }

  /** Mirror the API's paging: limit + opaque cursor (here: a row offset). */
  handle(method: string, path: string, body: Json | null, query = new URLSearchParams()): Reply {
    const reply = this.overrides.get(`${method} ${path}`) ?? this.route(method, path, body, query)
    const json = reply.json as { data?: unknown }
    if (method !== 'GET' || reply.status !== 200 || !Array.isArray(json?.data) || !query.has('limit')) return reply
    const limit = Number(query.get('limit'))
    const offset = Number(query.get('cursor') ?? 0)
    const rows = json.data.slice(offset, offset + limit)
    return { status: 200, json: { data: rows, next_cursor: offset + limit < json.data.length ? String(offset + limit) : null } }
  }

  private route(method: string, path: string, body: Json | null, query: URLSearchParams): Reply {
    const ok = (json: unknown, status = 200): Reply => ({ status, json })
    const fail = (status: number, code: string, message: string): Reply => ({ status, json: { error: { code, message }, request_id: 'test' } })
    const key = `${method} ${path}`

    switch (key) {
      case 'POST /auth/session': return ok(this.session())
      case 'PUT /me/language': this.language = String(body?.language); return ok({ ok: true })
      case 'DELETE /auth/session': return ok({})
      case 'GET /auth/link-status': return ok({ status: this.linkStatus, phone: this.linkStatus === 'active' ? '+998900000000' : null })
      case 'PATCH /profile': {
        if (this.scenario === 'onboarding' && !this.onboarded) this.profile = { full_name: '', city: '', sport: '' }
        this.onboarded = true
        this.profile = { ...this.profile, ...(body as Partial<MockApi['profile']>) }
        return ok({ data: this.coach() })
      }
      case 'DELETE /profile': this.closed = true; return ok({ ok: true })
      case 'GET /profile': return ok({ data: { ...this.coach(), absence_notify: this.absenceNotify } })
      case 'PUT /profile/absence-notify': this.absenceNotify = body?.enabled === true; return ok({ ok: true })
      case 'GET /schedule': {
        const from = query.get('from') ?? '', to = query.get('to') ?? ''
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return fail(400, 'INVALID_INPUT', 'range')
        return ok({ data: this.calendar(from, to) })
      }
      case 'POST /lessons/open': {
        const lesson = this.ensureLesson(String(body?.schedule_id), String(body?.date))
        return lesson ? ok({ data: { id: lesson.id } }) : fail(404, 'NOT_FOUND', 'slot')
      }
      case 'POST /lessons': {
        const lesson = { id: uuid(++this.seq), schedule_id: null, original_date: null, group_id: String(body?.group_id), date: String(body?.lesson_date), starts_at: String(body?.starts_at), ends_at: String(body?.ends_at), cancelled: false, cancel_reason: null }
        this.lessons.push(lesson)
        return ok({ data: { id: lesson.id } }, 201)
      }
      case 'POST /realtime/token': return fail(503, 'UNAVAILABLE', 'realtime disabled in e2e')
      case 'GET /parent/me': {
        if (this.scenario !== 'parent') return ok({ data: [] })
        return ok({ data: [this.studentDto(this.students[0])] })
      }
      case 'GET /dashboard': {
        const balances = this.students.map(s => this.balance(s.id))
        const collected = this.payments.filter(p => !p.reversed_at).reduce((sum, p) => sum + BigInt(p.amount_minor), 0n)
        const arrears = balances.reduce((sum, b) => sum + b, 0n)
        return ok({ data: {
          collected_minor: collected.toString(), expected_minor: som(1_200_000), debt_minor: arrears.toString(), total_arrears_minor: arrears.toString(),
          debtor_count: balances.filter(b => b > 0n).length, student_count: this.students.length, billed_count: this.students.length,
          paid_count: balances.filter(b => b === 0n).length, active_collections: 1,
        } })
      }
      case 'GET /dashboard/debtors':
        return ok({ data: this.students.filter(s => this.balance(s.id) > 0n).map(s => ({ id: s.id, full_name: s.full_name, overdue_minor: this.balance(s.id).toString(), next_due: '2026-12-08' })) })
      case 'GET /students': return ok({ data: this.students.map(s => this.studentDto(s)) })
      case 'POST /students': {
        const id = uuid(++this.seq)
        const groupName = body?.group_id === GROUP_U12 ? 'U-12' : body?.group_id === GROUP_U14 ? 'U-14' : ''
        this.students.push({ id, full_name: String(body?.full_name), group: groupName, group_id: (body?.group_id as string | null) ?? null, parent_phone: (body?.parent_phone as string | null) ?? null, parent_name: String(body?.parent_name ?? ''), linked: false })
        return ok({ data: { id } }, 201)
      }
      case 'GET /groups': return ok({ data: this.blank ? [] : [
        { id: GROUP_U12, name: 'U-12', description: '', capacity: this.capacity[GROUP_U12] ?? null, student_count: this.students.filter(s => s.group_id === GROUP_U12).length, schedule: this.groupSlots(GROUP_U12) },
        { id: GROUP_U14, name: 'U-14', description: '', capacity: this.capacity[GROUP_U14] ?? null, student_count: this.students.filter(s => s.group_id === GROUP_U14).length, schedule: this.groupSlots(GROUP_U14) },
      ].filter(g => this.archivedGroups.has(g.id) === (query.get('archived') === 'true')) })
      case 'GET /plans': return ok({ data: this.blank ? [] : this.plans.filter(p => !!p.archived_at === (query.get('archived') === 'true')) })
      case 'POST /plans': this.plans.push({ id: uuid(++this.seq), name: String(body?.name), amount_minor: String(body?.amount_minor), archived_at: null }); return ok({ ok: true }, 201)
      case 'GET /subscriptions': {
        const student = this.students.find(s => s.id === query.get('student_id'))
        const plan = student && this.planOf(student)
        return ok({ data: plan ? [{ id: student.id, student_id: student.id, plan_id: plan.plan_id, amount_minor: plan.price, starts_on: '2026-12-01', archived_at: null }] : [] })
      }
      case 'POST /subscriptions': {
        const student = this.students.find(s => s.id === body?.student_id)!
        student.plan = { name: this.plans.find(p => p.id === body?.plan_id)!.name, plan_id: String(body?.plan_id), price: String(body?.amount_minor) }
        return ok({ data: {} }, 201)
      }
      case 'GET /payments': return ok({ data: this.filteredPayments(query) })
      case 'GET /payments/totals': {
        const rows = this.filteredPayments(query)
        const active = rows.filter(p => !p.reversed_at)
        const sum = (list: typeof rows) => list.reduce((acc, p) => acc + BigInt(p.amount_minor), 0n).toString()
        return ok({ data: { total_minor: sum(active), count: active.length, cash_minor: sum(active.filter(p => p.method === 'cash')), card_minor: sum(active.filter(p => p.method === 'card_transfer')), reversed_count: rows.length - active.length } })
      }
      case 'POST /payments': {
        const allocations = (body?.allocations ?? []) as { charge_id: string; amount_minor: string }[]
        const extra = body?.credit_minor ? BigInt(String(body.credit_minor)) : 0n
        if (allocations.length === 0 && !extra) return fail(422, 'INVALID_PAYMENT', 'empty payment')
        for (const a of allocations) {
          const charge = this.charges.find(c => c.id === a.charge_id)
          if (!charge) return fail(404, 'NOT_FOUND', 'charge')
          if (BigInt(a.amount_minor) > BigInt(charge.balance_minor)) return fail(409, 'OVERPAYMENT', 'overpayment')
        }
        for (const a of allocations) {
          const charge = this.charges.find(c => c.id === a.charge_id)!
          charge.balance_minor = (BigInt(charge.balance_minor) - BigInt(a.amount_minor)).toString()
        }
        const studentId = allocations.length ? this.charges.find(c => c.id === allocations[0].charge_id)!.student_id : String(body?.student_id)
        const total = allocations.reduce((sum, a) => sum + BigInt(a.amount_minor), 0n) + extra
        if (extra) { this.credit[studentId] = (this.credit[studentId] ?? 0n) + extra; this.applyCredit(studentId) }
        const payment: MPayment = { id: uuid(++this.seq), student_id: studentId, amount_minor: total.toString(), method: body?.method as MPayment['method'], received_at: '2026-12-11T10:00:00Z', reversed_at: null, allocations, credit_minor: (this.credit[studentId] ?? 0n).toString() }
        this.payments.unshift(payment)
        return ok({ data: this.paymentDto(payment) }, 201)
      }
      case 'POST /invites': return ok({ link: 'https://t.me/denotika_test_bot?start=inv_e2e' }, 201)
      case 'GET /collections': return ok({ data: this.collectionCancelled ? [] : [this.collectionDto()] })
      case 'POST /collections': return ok({ data: { id: uuid(++this.seq), student_count: this.students.length } }, 201)
      case 'GET /reminder-rules': return ok({ data: this.rules })
      case 'POST /reminder-rules': {
        if (this.rules.some(r => r.days_offset === body?.days_offset && r.local_time === body?.local_time)) return fail(409, 'CONFLICT', 'CONFLICT')
        this.rules.push({ id: uuid(++this.seq), days_offset: Number(body?.days_offset), local_time: String(body?.local_time), template: String(body?.template), enabled: body?.enabled !== false })
        return ok({ ok: true }, 201)
      }
      case 'GET /reminder-history': return ok({ data: [
        { id: uuid(601), student_id: uuid(101), student_name: 'Jasur Nazarov', status: 'sent', recipient_label: 'Nodira', created_at: '2026-12-10T04:00:00Z', sent_at: '2026-12-10T04:00:05Z', reason: null },
        { id: uuid(602), student_id: uuid(103), student_name: 'Madina Aliyeva', status: 'unlinked', recipient_label: 'Zarina', created_at: '2026-12-10T04:00:00Z', sent_at: null, reason: null },
      ].filter(r => !query.get('student_id') || r.student_id === query.get('student_id')) })
    }

    let m: RegExpMatchArray | null
    if ((m = path.match(/^\/lessons\/([^/]+)(\/attendance)?$/))) {
      const lesson = this.lessons.find(l => l.id === m![1])
      if (!lesson) return fail(404, 'NOT_FOUND', 'lesson')
      if (method === 'GET' && !m[2]) return ok({ data: this.lessonDetail(lesson) })
      if (method === 'PATCH' && !m[2]) {
        if (body?.lesson_date) lesson.date = String(body.lesson_date)
        if (body?.starts_at) lesson.starts_at = String(body.starts_at)
        if (body?.ends_at) lesson.ends_at = String(body.ends_at)
        if (typeof body?.cancelled === 'boolean') { lesson.cancelled = body.cancelled; lesson.cancel_reason = body.cancelled ? (String(body.cancel_reason ?? '') || null) : null }
        return ok({ ok: true })
      }
      if (method === 'PUT' && m[2]) {
        if (lesson.cancelled) return fail(400, 'LESSON_CANCELLED', 'LESSON_CANCELLED')
        if (lesson.date > localISO()) return fail(400, 'LESSON_IN_FUTURE', 'LESSON_IN_FUTURE')
        const marks = this.marks.get(lesson.id) ?? new Map<string, Mark>()
        let notified = 0
        for (const item of (body?.marks ?? []) as { student_id: string; status: Mark }[]) {
          const student = this.students.find(s => s.id === item.student_id)
          if (!student) return fail(403, 'FORBIDDEN', 'FORBIDDEN')
          if (item.status === 'absent' && marks.get(item.student_id) !== 'absent' && this.absenceNotify && student.linked) notified++
          marks.set(item.student_id, item.status)
        }
        this.marks.set(lesson.id, marks)
        return ok({ data: { saved: marks.size, notified } })
      }
    }
    if ((m = path.match(/^\/groups\/([^/]+)\/schedule$/))) {
      const groupId = m[1]
      if (method === 'GET') return ok({ data: this.groupSlots(groupId) })
      if (method === 'PUT') {
        const wanted = (body?.slots ?? []) as Omit<MSlot, 'id' | 'group_id'>[]
        const kept = this.slots.filter(s => s.group_id !== groupId || wanted.some(w => w.weekday === s.weekday && w.starts_at === s.starts_at && w.ends_at === s.ends_at))
        for (const w of wanted) {
          if (!kept.some(s => s.group_id === groupId && s.weekday === w.weekday && s.starts_at === w.starts_at && s.ends_at === w.ends_at)) kept.push({ id: uuid(++this.seq), group_id: groupId, ...w })
        }
        this.slots = kept
        return ok({ data: this.groupSlots(groupId) })
      }
    }
    if (method === 'GET' && (m = path.match(/^\/students\/([^/]+)\/attendance$/))) {
      return ok({ data: this.attendanceFor(m[1], query.get('month') ?? localISO().slice(0, 7)) })
    }
    if (method === 'GET' && (m = path.match(/^\/students\/([^/]+)$/))) {
      const student = this.students.find(s => s.id === m![1])
      return student ? ok({ data: this.studentDto(student) }) : fail(404, 'NOT_FOUND', 'student')
    }
    if (method === 'PATCH' && (m = path.match(/^\/students\/([^/]+)$/))) {
      const student = this.students.find(s => s.id === m![1])
      if (!student) return fail(404, 'NOT_FOUND', 'student')
      Object.assign(student, body)
      return ok({ data: this.studentDto(student) })
    }
    if (method === 'DELETE' && (m = path.match(/^\/students\/([^/]+)$/))) {
      if (this.payments.some(p => p.student_id === m![1])) return fail(409, 'STUDENT_HAS_HISTORY', 'STUDENT_HAS_HISTORY')
      this.students = this.students.filter(s => s.id !== m![1])
      return ok({ ok: true })
    }
    if (method === 'POST' && (m = path.match(/^\/students\/([^/]+)\/undo-status$/))) {
      const student = this.students.find(s => s.id === m![1])!
      student.history = (student.history ?? []).slice(0, -1)
      student.archived_at = null; student.stopped_reason = null; student.paused_on = null
      return ok({ data: this.studentDto(student) })
    }
    if (method === 'PATCH' && (m = path.match(/^\/plans\/([^/]+)$/))) {
      const plan = this.plans.find(p => p.id === m![1])!
      const { archived, ...rest } = body as { archived?: boolean }
      Object.assign(plan, rest, archived === undefined ? {} : { archived_at: archived ? '2026-12-16T10:00:00Z' : null })
      return ok({ ok: true })
    }
    if (method === 'PATCH' && (m = path.match(/^\/subscriptions\/([^/]+)$/))) {
      const student = this.students.find(s => s.id === m![1])!
      student.plan = { ...this.planOf(student)!, price: String(body?.amount_minor) }
      return ok({ data: {} })
    }
    if (method === 'POST' && (m = path.match(/^\/subscriptions\/([^/]+)\/archive$/))) { this.students.find(s => s.id === m![1])!.plan = null; return ok({ ok: true }) }
    if (method === 'POST' && (m = path.match(/^\/groups\/([^/]+)\/(archive|restore)$/))) {
      if (m[2] === 'archive') this.archivedGroups.add(m[1]); else this.archivedGroups.delete(m[1])
      return ok({ ok: true })
    }
    if (method === 'DELETE' && (m = path.match(/^\/students\/([^/]+)\/links\/(parent|student)$/))) {
      const student = this.students.find(s => s.id === m![1])
      if (!student) return fail(404, 'NOT_FOUND', 'student')
      if (m[2] === 'parent') student.linked = false; else student.student_linked = false
      return ok({ ok: true })
    }
    if ((m = path.match(/^\/students\/([^/]+)\/avatar$/))) {
      const student = this.students.find(s => s.id === m![1])
      if (!student) return fail(404, 'NOT_FOUND', 'student')
      if (method === 'PUT') { student.avatar = `${COACH_ID}/${student.id}/${++this.seq}.webp`; return ok({ data: { avatar_path: student.avatar, avatar_url: this.studentDto(student).avatar_url } }) }
      if (method === 'DELETE') { student.avatar = null; return ok({ ok: true }) }
    }
    if (method === 'GET' && (m = path.match(/^\/students\/([^/]+)\/history$/))) return ok({ data: this.students.find(s => s.id === m![1])?.history ?? [] })
    if (method === 'POST' && (m = path.match(/^\/students\/([^/]+)\/(pause|resume|stop|restart)$/))) {
      const student = this.students.find(s => s.id === m![1])
      if (!student) return fail(404, 'NOT_FOUND', 'student')
      const on = String(body?.on); const reason = String(body?.reason ?? '')
      const status = ({ pause: 'paused', resume: 'active', stop: 'stopped', restart: 'active' } as const)[m[2] as 'pause']
      if (m[2] === 'pause') student.paused_on = on
      if (m[2] === 'resume') student.paused_on = null
      if (m[2] === 'stop') { student.archived_at = `${on}T00:00:00Z`; student.paused_on = null; student.stopped_reason = reason || null }
      if (m[2] === 'restart') { student.archived_at = null; student.stopped_reason = null }
      student.history = [...(student.history ?? []), { id: uuid(++this.seq), status, on_date: on, reason, created_at: new Date().toISOString() }]
      return ok({ data: this.studentDto(student) })
    }
    if (method === 'POST' && (m = path.match(/^\/students\/([^/]+)\/archive$/))) {
      const student = this.students.find(s => s.id === m![1])
      if (!student) return fail(404, 'NOT_FOUND', 'student')
      student.archived_at = '2026-12-12T10:00:00Z'
      return ok({ ok: true })
    }
    if (method === 'GET' && path === '/charges') {
      const studentId = query.get('student_id')
      const collectionId = query.get('collection_id')
      return ok({ data: this.charges.filter(c => (!studentId || c.student_id === studentId) && (!collectionId || c.collection_id === collectionId)).map(c => this.chargeDto(c)) })
    }
    if (method === 'DELETE' && path === `/collections/${COLLECTION_ID}`) {
      if (this.collectionDto().collected_minor !== '0') return fail(409, 'COLLECTION_PAID', 'COLLECTION_PAID')
      this.collectionCancelled = true
      return ok({ ok: true })
    }
    if (method === 'GET' && path === `/collections/${COLLECTION_ID}`) return ok({ data: this.collectionDto() })
    if (method === 'PATCH' && path === `/collections/${COLLECTION_ID}`) {
      this.collectionArchivedAt = body?.archived ? '2026-12-16T10:00:00Z' : null
      return ok({ data: { id: COLLECTION_ID, archived_at: this.collectionArchivedAt } })
    }
    if (method === 'GET' && path === `/collections/${COLLECTION_ID}/payments`) return ok({ data: [] })
    if (method === 'POST' && path === `/collections/${COLLECTION_ID}/reminders`) {
      const unpaidLinked = this.charges.filter(c => c.collection_id === COLLECTION_ID && c.balance_minor !== '0' && this.students.find(s => s.id === c.student_id)?.linked)
      return ok({ queued: unpaidLinked.length }, 202)
    }
    if ((m = path.match(/^\/reminder-rules\/([^/]+)$/))) {
      const rule = this.rules.find(r => r.id === m![1])
      if (!rule) return fail(404, 'NOT_FOUND', 'NOT_FOUND')
      if (method === 'PATCH') { Object.assign(rule, body); return ok({ ok: true }) }
      if (method === 'DELETE') { this.rules = this.rules.filter(r => r !== rule); return ok({ ok: true }) }
    }
    if (method === 'POST' && (m = path.match(/^\/students\/([^/]+)\/refunds$/))) {
      const amount = BigInt(String(body?.amount_minor))
      if (amount > (this.credit[m[1]] ?? 0n)) return fail(409, 'INSUFFICIENT_CREDIT', 'credit')
      this.credit[m[1]] = (this.credit[m[1]] ?? 0n) - amount
      const refund: MCharge = { id: uuid(++this.seq), student_id: m[1], title: 'Pul qaytarildi · naqd', amount_minor: amount.toString(), balance_minor: '0', due_date: '2026-12-16', kind: 'refund' }
      this.charges.push(refund)
      return ok({ data: refund }, 201)
    }
    if (method === 'POST' && (m = path.match(/^\/charges\/([^/]+)\/undo$/))) {
      const charge = this.charges.find(c => c.id === m![1])!
      const giveBack = (amount: string) => { this.credit[charge.student_id] = (this.credit[charge.student_id] ?? 0n) + BigInt(amount) }
      if (body?.action === 'write_off') { charge.balance_minor = charge.written_off_minor ?? '0'; charge.written_off_minor = '0' }
      if (body?.action === 'credit') { giveBack(charge.from_credit_minor!); charge.balance_minor = (BigInt(charge.balance_minor) + BigInt(charge.from_credit_minor!)).toString(); charge.from_credit_minor = '0' }
      if (body?.action === 'refund') { giveBack(charge.amount_minor); charge.cancelled_at = '2026-12-16T10:00:00Z' }
      return ok({ data: this.chargeDto(charge) })
    }
    if (method === 'POST' && (m = path.match(/^\/charges\/([^/]+)\/(write-off|pay-from-credit)$/))) {
      const charge = this.charges.find(c => c.id === m![1])
      if (!charge) return fail(404, 'NOT_FOUND', 'charge')
      if (m[2] === 'write-off') { charge.written_off_minor = charge.balance_minor; charge.balance_minor = '0' }
      else {
        const have = this.credit[charge.student_id] ?? 0n
        const part = have < BigInt(charge.balance_minor) ? have : BigInt(charge.balance_minor)
        if (!part) return fail(409, 'NO_CREDIT', 'no credit')
        charge.balance_minor = (BigInt(charge.balance_minor) - part).toString(); charge.from_credit_minor = part.toString(); this.credit[charge.student_id] = have - part
      }
      return ok({ data: this.chargeDto(charge) })
    }
    if (method === 'POST' && (m = path.match(/^\/payments\/([^/]+)\/reversal$/))) {
      const payment = this.payments.find(p => p.id === m![1])
      if (!payment || payment.reversed_at) return fail(409, 'ALREADY_REVERSED', 'already reversed')
      payment.reversed_at = '2026-12-11T11:00:00Z'
      payment.reversal_reason = String(body?.reason ?? '')
      for (const a of payment.allocations) {
        const charge = this.charges.find(c => c.id === a.charge_id)!
        charge.balance_minor = (BigInt(charge.balance_minor) + BigInt(a.amount_minor)).toString()
      }
      return ok({ data: this.paymentDto(payment) })
    }
    if (method === 'GET' && (m = path.match(/^\/groups\/([^/]+)$/))) return ok({ data: { id: m[1], name: m[1] === GROUP_U12 ? 'U-12' : 'U-14', description: '', capacity: this.capacity[m[1]] ?? null } })
    if (method === 'PATCH' && (m = path.match(/^\/groups\/([^/]+)$/))) { if (body && 'capacity' in body) this.capacity[m[1]] = body.capacity as number | null; return ok({ ok: true }) }
    if (method === 'PUT' && (m = path.match(/^\/groups\/([^/]+)\/members$/))) {
      const ids = (body?.student_ids ?? []) as string[]
      for (const s of this.students) {
        if (ids.includes(s.id)) { s.group_id = m[1]; s.group = m[1] === GROUP_U12 ? 'U-12' : 'U-14' }
        else if (s.group_id === m[1]) { s.group_id = null; s.group = '' }
      }
      return ok({ ok: true })
    }
    if (method === 'GET' && (m = path.match(/^\/groups\/([^/]+)\/members$/))) return ok({ data: this.students.filter(s => s.group_id === m![1]).map(s => s.id) })
    if (method === 'GET' && (m = path.match(/^\/me\/students\/([^/]+)\/charges$/))) return ok({ data: this.charges.filter(c => c.student_id === m![1]) })
    if (method === 'GET' && (m = path.match(/^\/me\/students\/([^/]+)\/attendance$/))) return ok({ data: this.attendanceFor(m[1], query.get('month') ?? localISO().slice(0, 7)) })
    if (method === 'GET' && (m = path.match(/^\/me\/students\/([^/]+)\/payments$/))) return ok({ data: this.payments.filter(p => p.student_id === m![1]).map(p => this.paymentDto(p)) })

    this.unmocked.push(key)
    return fail(404, 'NOT_MOCKED', `e2e mock has no route for ${key}`)
  }

  async install(page: Page, { telegram = true, telegramLanguage = 'uz' }: { telegram?: boolean; telegramLanguage?: string } = {}) {
    // Keep runs hermetic: no Telegram SDK or font downloads.
    await page.route('https://telegram.org/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }))
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.fulfill({ status: 200, contentType: 'text/css', body: '' }))
    if (telegram) {
      await page.addInitScript((languageCode: string) => {
        const calls: [string, ...unknown[]][] = []
        const rec = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]) }
        ;(window as unknown as { __tg: unknown }).__tg = { calls }
        ;(window as unknown as { Telegram: unknown }).Telegram = { WebApp: {
          initData: 'query_id=e2e&user=%7B%22id%22%3A1%7D&auth_date=1&hash=e2e',
          initDataUnsafe: { user: { id: 1, first_name: 'Sardor', language_code: languageCode } },
          colorScheme: 'dark', themeParams: {},
          ready: rec('ready'), expand: rec('expand'), close: rec('close'),
          isVersionAtLeast: () => true,
          setHeaderColor: rec('setHeaderColor'), setBackgroundColor: rec('setBackgroundColor'), setBottomBarColor: rec('setBottomBarColor'),
          BackButton: { isVisible: false, show: rec('BackButton.show'), hide: rec('BackButton.hide'), onClick: rec('BackButton.onClick'), offClick: rec('BackButton.offClick') },
          HapticFeedback: { impactOccurred: rec('haptic.impact'), notificationOccurred: rec('haptic.notification'), selectionChanged: rec('haptic.selection') },
          onEvent: rec('onEvent'), offEvent: rec('offEvent'),
          openTelegramLink: rec('openTelegramLink'),
          // Telegram's phone popup: answers with window.__contactAnswer (default: shared).
          requestContact: (callback: (shared: boolean) => void) => { calls.push(['requestContact']); callback((window as unknown as { __contactAnswer?: boolean }).__contactAnswer ?? true) },
        } }
      }, telegramLanguage)
    }
    await page.route('**/api/v1/**', async (route: Route) => {
      const request = route.request()
      const url = new URL(request.url())
      const path = url.pathname.replace(/^.*\/api\/v1/, '')
      const isJson = (request.headers()['content-type'] ?? '').includes('application/json')
      const raw = isJson ? request.postData() : null
      const body = raw ? (JSON.parse(raw) as Json) : null
      this.requests.push({ method: request.method(), path, query: url.searchParams, body, headers: request.headers() })
      const reply = this.handle(request.method(), path, body, url.searchParams)
      await route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.json) })
    })
  }
}

/** Telegram SDK calls recorded by the in-page mock, e.g. ['openTelegramLink', url]. */
export async function telegramCalls(page: Page): Promise<[string, ...unknown[]][]> {
  return page.evaluate(() => (window as unknown as { __tg: { calls: [string, ...unknown[]][] } }).__tg.calls)
}

type Fixtures = { api: MockApi; scenario: Scenario; telegram: boolean; telegramLanguage: string }

export const test = base.extend<Fixtures>({
  scenario: ['coach', { option: true }],
  telegram: [true, { option: true }],
  telegramLanguage: ['uz', { option: true }],
  api: [async ({ page, scenario, telegram, telegramLanguage }, use) => {
    const api = new MockApi(scenario)
    await api.install(page, { telegram, telegramLanguage })
    await use(api)
    // Every endpoint the UI touched must be a real, mocked API route.
    expect(api.unmocked, 'UI called endpoints the e2e mock does not know').toEqual([])
  }, { auto: true }],
})

export { expect }
