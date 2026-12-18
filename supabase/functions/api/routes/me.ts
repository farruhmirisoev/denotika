import { mintToken, dbError } from '../../_shared/database.ts'
import { pageParams } from '../../_shared/http.ts'
import { authed, json, type Ctx } from '../../_shared/context.ts'
import { attendanceSummary } from './schedule.ts'

// Parent/student routes are read-only; RLS scopes every query to the caller's
// verified child relationships, so no coach context is trusted from the client.
export async function myStudents(ctx: Ctx): Promise<Response> {
  const { limit, cursor } = pageParams(ctx.url)
  const { db } = await authed(ctx)
  let q = db.from('student_summaries').select('*')
  if (cursor) q = q.gt('id', cursor)
  const { data, error } = await q.order('id', { ascending: true }).limit(limit)
  if (error) dbError(error)
  const rows = (data ?? []) as { id: string }[]
  return json({ data: rows, next_cursor: rows.length === limit ? rows[rows.length - 1].id : null }, ctx)
}
export const parentMe = myStudents
export const studentMe = myStudents

export async function myStudent(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('student_summaries').select('*').eq('id', id).maybeSingle()
  if (error) dbError(error)
  return json({ data }, ctx)
}
export async function myCharges(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('charge_balances').select('*').eq('student_id', id).is('cancelled_at', null).order('due_date', { ascending: true }).limit(200)
  if (error) dbError(error)
  return json({ data: data ?? [] }, ctx)
}
export async function myPayments(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('payment_summaries').select('*').eq('student_id', id).order('received_at', { ascending: false }).limit(200)
  if (error) dbError(error)
  return json({ data: data ?? [] }, ctx)
}
export const myAttendance = (ctx: Ctx, id: string) => attendanceSummary(ctx, id, null)
export async function realtimeToken(ctx: Ctx): Promise<Response> {
  const { session } = await authed(ctx)
  const token = await mintToken(session, 'realtime')
  return json({ token, topic: `user:${session.user_id}:session:${session.session_id}`, expires_in: 300 }, ctx)
}
