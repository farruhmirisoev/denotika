// Weekly schedules, lessons and attendance. Writes go through SECURITY DEFINER
// functions that check coach access; reads of plain tables go through RLS.
import { absenceNotifyInput, attendanceInput, lessonInput, lessonPatchInput, openLessonInput, scheduleInput } from '@denotika/contracts'
import { dbError, rpc } from '../../_shared/database.ts'
import { ApiError, idempotencyKey, readJson } from '../../_shared/http.ts'
import { authed, coachId, json, type Ctx } from '../../_shared/context.ts'
import { withAvatars } from './coach.ts'

type Row = Record<string, unknown>
const DATE = /^\d{4}-\d{2}-\d{2}$/

function dateParam(ctx: Ctx, name: string): string {
  const value = ctx.url.searchParams.get(name) ?? ''
  if (!DATE.test(value) || Number.isNaN(Date.parse(value))) throw new ApiError('INVALID_INPUT')
  return value
}

export async function calendar(ctx: Ctx): Promise<Response> {
  const { db } = await authed(ctx)
  const data = await rpc(db, 'lesson_calendar', { p_coach: coachId(ctx), p_from: dateParam(ctx, 'from'), p_to: dateParam(ctx, 'to') })
  return json({ data }, ctx)
}

export async function openLesson(ctx: Ctx): Promise<Response> {
  const data = openLessonInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const id = await rpc<string>(db, 'open_lesson', { p_coach: coachId(ctx), p_schedule: data.schedule_id, p_date: data.date })
  return json({ data: { id } }, ctx)
}

export async function createLesson(ctx: Ctx): Promise<Response> {
  const data = lessonInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'create_lesson', { p_coach: coachId(ctx), p_key: idempotencyKey(ctx.request), p_data: data })
  return json({ data: result }, ctx, 201)
}

export async function getLesson(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const lesson = await rpc<Row & { roster: Row[] }>(db, 'lesson_detail', { p_coach: coachId(ctx), p_lesson: id })
  const roster = (await withAvatars(lesson.roster ?? [])).map(({ avatar_path: _path, ...rest }) => rest)
  return json({ data: { ...lesson, roster } }, ctx)
}

export async function patchLesson(ctx: Ctx, id: string): Promise<Response> {
  const body = await readJson(ctx.request) as Row
  const data = lessonPatchInput.parse(body)
  if (!Object.keys(data).length) throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  await rpc(db, 'update_lesson', { p_coach: coachId(ctx), p_lesson: id, p_data: data })
  return json({ ok: true }, ctx)
}

export async function markAttendance(ctx: Ctx, id: string): Promise<Response> {
  const data = attendanceInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'mark_attendance', { p_coach: coachId(ctx), p_lesson: id, p_marks: data.marks })
  return json({ data: result }, ctx)
}

const hhmm = (value: unknown) => String(value).slice(0, 5)
export async function groupSchedule(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('group_schedules').select('id,weekday,starts_at,ends_at')
    .eq('coach_id', coachId(ctx)).eq('group_id', id).is('valid_to', null).order('weekday').order('starts_at')
  if (error) dbError(error)
  return json({ data: ((data ?? []) as Row[]).map(row => ({ ...row, starts_at: hhmm(row.starts_at), ends_at: hhmm(row.ends_at) })) }, ctx)
}

export async function putGroupSchedule(ctx: Ctx, id: string): Promise<Response> {
  const data = scheduleInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc(db, 'set_group_schedule', { p_coach: coachId(ctx), p_group: id, p_slots: data.slots })
  return json({ data: result }, ctx)
}

/** One month of a student's marked lessons, newest first, with counts. */
// One month of a student's marks. Coaches pass their coach id; parents and
// students pass none and RLS limits rows to their linked children.
export async function attendanceSummary(ctx: Ctx, id: string, coach: string | null): Promise<Response> {
  const raw = ctx.url.searchParams.get('month') ?? new Date().toISOString().slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) throw new ApiError('INVALID_MONTH')
  const [year, month] = raw.split('-').map(Number)
  const from = `${raw}-01`
  const to = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  const { db } = await authed(ctx)
  let q = db.from('attendance_history').select('lesson_id,lesson_date,starts_at,ends_at,group_id,group_name,status')
    .eq('student_id', id).gte('lesson_date', from).lt('lesson_date', to)
  if (coach) q = q.eq('coach_id', coach)
  const { data, error } = await q.order('lesson_date', { ascending: false }).order('starts_at', { ascending: false }).limit(200)
  if (error) dbError(error)
  const items = (data ?? []) as { status: string }[]
  const count = (status: string) => items.filter(item => item.status === status).length
  const present = count('present'), late = count('late'), absent = count('absent')
  const marked = items.length
  return json({ data: { present, late, absent, marked, rate: marked ? Math.round(((present + late) / marked) * 100) : null, items } }, ctx)
}
export const studentAttendance = (ctx: Ctx, id: string) => attendanceSummary(ctx, id, coachId(ctx))

export async function setAbsenceNotify(ctx: Ctx): Promise<Response> {
  const data = absenceNotifyInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  await rpc(db, 'set_absence_notify', { p_coach: coachId(ctx), p_enabled: data.enabled })
  return json({ ok: true }, ctx)
}
