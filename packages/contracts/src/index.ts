import { z } from 'zod'
import { LANGUAGES, type Language } from './language.ts'
export const uuid = z.uuid()
export const phone = z.string().regex(/^\+[1-9]\d{7,14}$/)
export const money = z.string().regex(/^[1-9]\d{0,18}$/).refine(value => BigInt(value) <= 9223372036854775807n, 'Amount too large')
export const calendarDate = z.iso.date()
export const name = z.string().trim().min(2).max(120)
export const timezone = z.string().max(80).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false } })
export const planInput = z.strictObject({ name, amount_minor: money })
/** A new price applies to students added later; current ones keep theirs. */
export const planPatchInput = z.strictObject({ name, amount_minor: money, archived: z.boolean() }).partial()
/** capacity: optional number of places (null clears it); a soft limit, never enforced. */
export const groupInput = z.strictObject({ name, description: z.string().max(500).default(''), capacity: z.number().int().min(1).max(500).nullable().optional() })
export const groupMembersInput = z.strictObject({ student_ids: z.array(uuid).max(500) })
export const subscriptionInput = z.strictObject({ student_id: uuid, plan_id: uuid, amount_minor: money, starts_on: calendarDate })
/** reprice_unpaid: also change months already issued that nothing was paid on. */
export const subscriptionPatchInput = z.strictObject({ plan_id: uuid, amount_minor: money, reprice_unpaid: z.boolean() }).partial()
export const inviteInput = z.strictObject({ student_id: uuid, role: z.enum(['parent', 'student']), expected_phone: phone })
export const otpRequestInput = z.strictObject({ phone })
export const otpVerifyInput = z.strictObject({ challenge_id: uuid, code: z.string().regex(/^\d{6}$/) })
export const reversalInput = z.strictObject({ reason: z.string().trim().min(3).max(500) })
export const templateText = z.string().trim().min(1).max(3000).refine(value => [...value.matchAll(/\{([^{}]+)\}/g)].every(match => ['student_name', 'amount_due', 'due_date', 'coach_name', 'event_name'].includes(match[1])), 'Unknown placeholder')
export const templateInput = z.strictObject({ name, body: templateText })
export const manualReminderInput = z.strictObject({ student_id: uuid, charge_id: uuid.optional(), message: templateText.optional() })
/** A student's birth date: a real day, not in the future, from 1940. */
export const birthDate = calendarDate.refine(value => value >= '1940-01-01' && value <= new Date().toISOString().slice(0, 10), 'Birth date out of range')
export const sex = z.enum(['male', 'female'])
/** A day from 1970 up to today (start date in the gym). */
export const pastDate = calendarDate.refine(value => value >= '1970-01-01' && value <= new Date().toISOString().slice(0, 10), 'Date out of range')
/** Status changes; dates may be up to 60 days ahead (the server checks against the coach's today). */
export const statusChangeInput = z.strictObject({ on: calendarDate, reason: z.string().trim().max(200).default('') })
export const STOP_REASONS = ['Ko‘chib ketdi', 'Narxi qimmat', 'Kasallik yoki jarohat', 'Boshqa sportga o‘tdi', 'Qiziqishi qolmadi'] as const
export const studentInput = z.strictObject({
  full_name: name, phone: phone.nullable().optional(), parent_phone: phone.nullable().optional(),
  parent_name: z.string().trim().max(120).default(''), relationship: z.enum(['mother', 'father', 'guardian']).default('guardian'),
  notes: z.string().max(1000).default(''), group_id: uuid.nullable().optional(), birth_date: birthDate.nullable().optional(),
  sex: sex.nullable().optional(), joined_on: pastDate.optional(),
  plan_id: uuid.optional(), amount_minor: money.optional(), starts_on: calendarDate.optional(),
}).refine(value => !value.plan_id || (!!value.amount_minor && !!value.starts_on), 'Subscription amount and start are required')
/** Accepts "@name", "t.me/name" or "name"; stores the bare username. */
export const telegramUsername = z.string().trim()
  .transform(value => value.replace(/^(https?:\/\/)?(t\.me\/|telegram\.me\/)/i, '').replace(/^@/, ''))
  .pipe(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{4,31}$/))
export const studentPatchInput = z.strictObject({
  full_name: name, phone: phone.nullable(), telegram: telegramUsername.nullable(), parent_phone: phone.nullable(),
  parent_name: z.string().trim().max(120), relationship: z.enum(['mother', 'father', 'guardian']),
  notes: z.string().max(1000), birth_date: birthDate.nullable(), sex: sex.nullable(), joined_on: pastDate,
}).partial()
export const collectionInput = z.strictObject({
  title: name, kind: z.enum(['tournament', 'exam', 'other']), amount_minor: money, due_date: calendarDate,
  audience: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('all') }),
    z.strictObject({ type: z.literal('group'), group_id: uuid }),
    z.strictObject({ type: z.literal('selected'), student_ids: z.array(uuid).min(1).max(500) }),
  ]),
})
/** Allocations pay chosen charges; credit_minor (with student_id) is extra kept on the student's balance. */
export const paymentInput = z.strictObject({
  method: z.enum(['cash', 'card_transfer']),
  allocations: z.array(z.strictObject({ charge_id: uuid, amount_minor: money })).max(100),
  student_id: uuid.optional(),
  credit_minor: money.optional(),
}).refine(value => new Set(value.allocations.map(item => item.charge_id)).size === value.allocations.length, 'Duplicate charge')
  .refine(value => value.allocations.length > 0 || value.credit_minor, 'Empty payment')
  .refine(value => !value.credit_minor || value.student_id, 'credit_minor needs student_id')
export const refundInput = z.strictObject({ amount_minor: money, method: z.enum(['cash', 'card_transfer']) })
export const writeOffInput = z.strictObject({ reason: z.string().trim().max(200).default('') })
/** write_off: owed again; credit: back to the balance (collections only); refund: the refund did not happen. */
export const chargeUndoInput = z.strictObject({ action: z.enum(['write_off', 'credit', 'refund']) })
export type ChargeUndo = z.infer<typeof chargeUndoInput>['action']
/** Sign-up needs a name only; every field is optional on later edits. */
const profileText = z.string().trim().max(80)
export const collectionArchiveInput = z.strictObject({ archived: z.boolean() })
export const profileInput = z.strictObject({ full_name: name.optional(), city: profileText.optional(), sport: profileText.optional(), monthly_price_minor: money.optional(), timezone: timezone.optional() })
export const reminderRuleInput = z.strictObject({ days_offset: z.number().int().min(-30).max(30), local_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), template: templateText, enabled: z.boolean().default(true) })
/** "HH:MM", 24-hour. */
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const timeRange = <T extends { starts_at?: string; ends_at?: string }>(value: T) => !value.starts_at || !value.ends_at || value.ends_at > value.starts_at
export const scheduleSlot = z.strictObject({ weekday: z.number().int().min(1).max(7), starts_at: clock, ends_at: clock }).refine(timeRange, 'End must be after start')
export const scheduleInput = z.strictObject({ slots: z.array(scheduleSlot).max(28) })
export const lessonInput = z.strictObject({ group_id: uuid, lesson_date: calendarDate, starts_at: clock, ends_at: clock }).refine(timeRange, 'End must be after start')
export const lessonPatchInput = z.strictObject({
  lesson_date: calendarDate, starts_at: clock, ends_at: clock, cancelled: z.boolean(), cancel_reason: z.string().trim().max(200),
}).partial().refine(timeRange, 'End must be after start')
export const openLessonInput = z.strictObject({ schedule_id: uuid, date: calendarDate })
export const attendanceStatus = z.enum(['present', 'late', 'absent'])
export const attendanceInput = z.strictObject({ marks: z.array(z.strictObject({ student_id: uuid, status: attendanceStatus })).min(1).max(300) })
export const languageInput = z.strictObject({ language: z.enum(LANGUAGES) })
export const absenceNotifyInput = z.strictObject({ enabled: z.boolean() })
export * from './money.ts'
export type StudentPatch = z.infer<typeof studentPatchInput>
export type StudentInput = z.infer<typeof studentInput>
export type ProfileInput = z.infer<typeof profileInput>
export type PaymentInput = z.infer<typeof paymentInput>
export type CollectionInput = z.infer<typeof collectionInput>
export type Coach = { id: string; full_name: string; city: string; sport: string; timezone: string; monthly_price_minor: string; absence_notify?: boolean }
export type Student = { id: string; coach_id: string; full_name: string; phone: string | null; parent_phone: string | null; parent_name: string; relationship: string; notes: string; archived_at: string | null; balance_minor: string; overdue_minor: string; next_due: string | null; group_name?: string; plan_name?: string; connection_status?: string; student_status?: string; telegram?: string | null; avatar_path?: string | null; avatar_url?: string | null; last_paid_at?: string | null; created_at?: string; birth_date?: string | null;
  sex?: 'male' | 'female' | null; joined_on?: string; paused_on?: string | null; stopped_reason?: string | null; stopped_on?: string | null;
  status?: 'active' | 'paused' | 'stopped'; active_days?: number; paused_days?: number; credit_minor?: string; monthly_minor?: string | null }
export type Charge = { id: string; student_id: string; title: string; amount_minor: string; balance_minor: string; due_date: string; kind: 'subscription' | 'collection' | 'refund'; full_name?: string; written_off_minor?: string; cancelled_at?: string | null; from_credit_minor?: string }
export type Payment = { id: string; student_id: string; full_name: string; amount_minor: string; method: 'cash' | 'card_transfer'; received_at: string; reversed_at: string | null; reversal_reason?: string | null; titles?: string | null; group_ids?: string[]; credit_minor?: string }
export type PaymentTotals = { total_minor: string; count: number; cash_minor: string; card_minor: string; reversed_count: number }
export type Collection = { id: string; title: string; kind: string; due_date: string; amount_minor: string; total_minor: string; collected_minor: string; student_count: number; paid_count: number; archived_at?: string | null }
export type Reminder = { id: string; student_id: string; student_name: string; purpose?: string; status: string; created_at: string; sent_at: string | null; reason: string | null; recipient_label: string }
export type Summary = { collected_minor: string; expected_minor: string; debt_minor: string; total_arrears_minor: string; debtor_count: number; student_count: number; billed_count?: number; paid_count: number; active_collections: number }
export type StatusEvent = { id: string; status: 'active' | 'paused' | 'stopped'; on_date: string; reason: string; created_at: string }
export type Plan = { id: string; name: string; amount_minor: string; archived_at?: string | null }
export type Subscription = { id: string; student_id: string; plan_id: string; amount_minor: string; starts_on: string; archived_at: string | null }
export type Group = { id: string; name: string; description: string; capacity?: number | null; student_count?: number; schedule?: ScheduleSlot[] }
export type ScheduleSlot = { weekday: number; starts_at: string; ends_at: string }
export type AttendanceStatus = z.infer<typeof attendanceStatus>
export type LessonInput = z.infer<typeof lessonInput>
export type LessonPatch = z.infer<typeof lessonPatchInput>
/** One lesson in the calendar. id is null until the occurrence is opened. */
export type CalendarLesson = {
  id: string | null; schedule_id: string | null; group_id: string; group_name: string; date: string; original_date: string | null
  starts_at: string; ends_at: string; cancelled: boolean; cancel_reason: string | null; extra: boolean; moved: boolean
  student_count: number; marked_count: number; present_count: number; absent_count: number
}
export type RosterEntry = { student_id: string; full_name: string; avatar_url?: string | null; status: AttendanceStatus | null; marked_at: string | null; archived: boolean }
export type LessonDetail = Omit<CalendarLesson, 'student_count' | 'marked_count' | 'present_count' | 'absent_count' | 'moved'> & { id: string; is_future: boolean; roster: RosterEntry[] }
export type AttendanceItem = { lesson_id: string; lesson_date: string; starts_at: string; ends_at: string; group_id: string; group_name: string; status: AttendanceStatus }
export type AttendanceSummary = { present: number; late: number; absent: number; marked: number; rate: number | null; items: AttendanceItem[] }
export type Rule = { id: string; days_offset: number; local_time: string; template: string; enabled: boolean }
export type Session = { token: string; status: 'active' | 'contact_required' | 'otp_required'; user_id: string; session_id: string; first_name: string; contexts: Coach[]; phone: string | null;
  /** The language the user picked; null until they pick one (older servers: missing). */
  language?: Language | null }
export type ApiResponse<T> = { data: T; next_cursor?: string | null; request_id?: string }
export type ApiFailure = { error: { code: string; message: string }; request_id: string }


export * from './reminder.ts'
export * from './language.ts'
