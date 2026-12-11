import {
  collectionInput, groupInput, groupMembersInput, inviteInput, manualReminderInput, paymentInput,
  planInput, profileInput, reminderRuleInput, reversalInput, studentInput, subscriptionInput, templateInput,
} from '@denotika/contracts'
import { dbError, rpc, type Db } from '../../_shared/database.ts'
import { ApiError, env, idempotencyKey, pageParams, readJson } from '../../_shared/http.ts'
import { hashSecret, randomToken } from '../../_shared/security.ts'
import { authed, coachId, json, type Ctx } from '../../_shared/context.ts'

type Row = Record<string, unknown>
// deno-lint-ignore no-explicit-any
type Query = any

async function page(ctx: Ctx, view: string, coach: string, apply?: (q: Query) => Query): Promise<Response> {
  const { limit, cursor } = pageParams(ctx.url)
  const { db } = await authed(ctx)
  let q: Query = db.from(view).select('*').eq('coach_id', coach)
  if (apply) q = apply(q)
  if (cursor) q = q.gt('id', cursor)
  const { data, error } = await q.order('id', { ascending: true }).limit(limit)
  if (error) dbError(error)
  const rows = (data ?? []) as Row[]
  const next = rows.length === limit ? String(rows[rows.length - 1].id) : null
  return json({ data: rows, next_cursor: next }, ctx)
}

async function one(ctx: Ctx, view: string, coach: string, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from(view).select('*').eq('coach_id', coach).eq('id', id).maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return json({ data }, ctx)
}

export async function getProfile(ctx: Ctx): Promise<Response> {
  const coach = coachId(ctx)
  return one(ctx, 'coach_profiles', coach, coach)
}
export async function patchProfile(ctx: Ctx): Promise<Response> {
  const data = profileInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'save_profile', { p_data: data })
  return json({ data: result }, ctx)
}
export async function getContexts(ctx: Ctx): Promise<Response> {
  const { session } = await authed(ctx)
  return json({ data: session.contexts }, ctx)
}
function monthOf(ctx: Ctx, required: boolean): string {
  const raw = ctx.url.searchParams.get('month')
  if (!raw) {
    if (required) throw new ApiError('MONTH_REQUIRED')
    return new Date().toISOString().slice(0, 10)
  }
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(raw)) throw new ApiError('INVALID_MONTH')
  return raw.length === 7 ? `${raw}-01` : raw
}
export async function getDashboard(ctx: Ctx): Promise<Response> {
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  return json({ data: await rpc(db, 'dashboard_summary', { p_coach: coach, p_month: monthOf(ctx, false) }) }, ctx)
}
export const getPaymentsSummary = getDashboard
export async function getDebtors(ctx: Ctx): Promise<Response> {
  return page(ctx, 'debtors', coachId(ctx))
}
export async function listStudents(ctx: Ctx): Promise<Response> {
  return page(ctx, 'student_summaries', coachId(ctx))
}
export async function getStudent(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'student_summaries', coachId(ctx), id)
}
export async function createStudent(ctx: Ctx): Promise<Response> {
  const data = studentInput.parse(await readJson(ctx.request))
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'create_student', { p_coach: coach, p_key: idempotencyKey(ctx.request), p_data: data })
  return json({ data: result }, ctx, 201)
}
export async function patchStudent(ctx: Ctx, id: string): Promise<Response> {
  const patch = await readJson(ctx.request) as Row
  const allowed: Row = {}
  for (const key of ['full_name', 'phone', 'parent_phone', 'parent_name', 'relationship', 'notes']) if (key in patch) allowed[key] = patch[key]
  const { db } = await authed(ctx)
  const { data, error } = await db.from('students').update(allowed).eq('coach_id', coachId(ctx)).eq('id', id).select().maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return json({ data }, ctx)
}
export async function archiveStudent(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'archive_student', { p_coach: coachId(ctx), p_student: id })
  return json({ ok: true }, ctx)
}
export async function listPlans(ctx: Ctx): Promise<Response> {
  return page(ctx, 'plan_summaries', coachId(ctx))
}
export async function createPlan(ctx: Ctx): Promise<Response> {
  const data = planInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('membership_plans').insert({ coach_id: coachId(ctx), name: data.name, amount_minor: data.amount_minor })
  if (error) dbError(error)
  return json({ ok: true }, ctx, 201)
}
export async function listGroups(ctx: Ctx): Promise<Response> {
  const { limit, cursor } = pageParams(ctx.url)
  const { db } = await authed(ctx)
  let q: Query = db.from('groups').select('*, group_members(count)').eq('coach_id', coachId(ctx)).is('archived_at', null)
  if (cursor) q = q.gt('id', cursor)
  const { data, error } = await q.order('id', { ascending: true }).limit(limit)
  if (error) dbError(error)
  const rows = ((data ?? []) as (Row & { group_members?: { count: number }[] })[]).map(({ group_members, ...rest }): Row => ({ ...rest, student_count: group_members?.[0]?.count ?? 0 }))
  const next = rows.length === limit ? String(rows[rows.length - 1].id) : null
  return json({ data: rows, next_cursor: next }, ctx)
}
export async function createGroup(ctx: Ctx): Promise<Response> {
  const data = groupInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('groups').insert({ coach_id: coachId(ctx), name: data.name, description: data.description })
  if (error) dbError(error)
  return json({ ok: true }, ctx, 201)
}
export async function getGroup(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'groups', coachId(ctx), id)
}
export async function groupMembers(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('group_members').select('student_id').eq('coach_id', coachId(ctx)).eq('group_id', id)
  if (error) dbError(error)
  return json({ data: ((data ?? []) as { student_id: string }[]).map(row => row.student_id) }, ctx)
}
export async function patchGroup(ctx: Ctx, id: string): Promise<Response> {
  const data = groupInput.partial().parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('groups').update(data).eq('coach_id', coachId(ctx)).eq('id', id)
  if (error) dbError(error)
  return json({ ok: true }, ctx)
}
export async function replaceGroupMembers(ctx: Ctx, id: string): Promise<Response> {
  const data = groupMembersInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  await rpc(db, 'replace_group_members', { p_coach: coachId(ctx), p_group: id, p_students: data.student_ids })
  return json({ ok: true }, ctx)
}
export async function archiveGroup(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { error } = await db.from('groups').update({ archived_at: new Date().toISOString() }).eq('coach_id', coachId(ctx)).eq('id', id)
  if (error) dbError(error)
  return json({ ok: true }, ctx)
}
export async function listSubscriptions(ctx: Ctx): Promise<Response> {
  return page(ctx, 'subscription_summaries', coachId(ctx))
}
export async function startSubscription(ctx: Ctx): Promise<Response> {
  const data = subscriptionInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'start_subscription', { p_coach: coachId(ctx), p_data: data })
  return json({ data: result }, ctx, 201)
}
export async function updateSubscription(ctx: Ctx, id: string): Promise<Response> {
  const patch = await readJson(ctx.request) as Row
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'update_subscription', { p_coach: coachId(ctx), p_id: id, p_data: patch })
  return json({ data: result }, ctx)
}
export async function archiveSubscription(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'update_subscription', { p_coach: coachId(ctx), p_id: id, p_data: { archive: true } })
  return json({ ok: true }, ctx)
}
export async function listCharges(ctx: Ctx): Promise<Response> {
  const student = ctx.url.searchParams.get('student_id')
  return page(ctx, 'charge_balances', coachId(ctx), q => student ? q.eq('student_id', student) : q)
}
export async function getCharge(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'charge_balances', coachId(ctx), id)
}
export async function listPayments(ctx: Ctx): Promise<Response> {
  return page(ctx, 'payment_summaries', coachId(ctx))
}
export async function getPayment(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'payment_summaries', coachId(ctx), id)
}
export async function recordPayment(ctx: Ctx): Promise<Response> {
  const data = paymentInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'record_payment', {
    p_coach: coachId(ctx), p_key: idempotencyKey(ctx.request),
    p_data: { method: data.method, allocations: data.allocations },
  })
  return json({ data: result }, ctx, 201)
}
export async function reversePayment(ctx: Ctx, id: string): Promise<Response> {
  const data = reversalInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'reverse_payment', { p_coach: coachId(ctx), p_payment: id, p_key: idempotencyKey(ctx.request), p_reason: data.reason })
  return json({ data: result }, ctx, 201)
}
export async function listCollections(ctx: Ctx): Promise<Response> {
  return page(ctx, 'collection_summaries', coachId(ctx))
}
export async function getCollection(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'collection_summaries', coachId(ctx), id)
}
export async function createCollection(ctx: Ctx): Promise<Response> {
  const data = collectionInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'create_collection', { p_coach: coachId(ctx), p_key: idempotencyKey(ctx.request), p_data: data })
  return json({ data: result }, ctx, 201)
}
export async function collectionPayments(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('collection_payments').select('*').eq('collection_id', id).limit(500)
  if (error) dbError(error)
  void coachId(ctx)
  return json({ data: data ?? [] }, ctx)
}
export async function collectionReminders(ctx: Ctx, id: string): Promise<Response> {
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const { data, error } = await db.from('collection_members').select('student_id,charge_id').eq('collection_id', id)
  if (error) dbError(error)
  let queued = 0
  for (const member of (data ?? []) as { student_id: string; charge_id: string }[]) {
    const result = await rpc<{ queued: number }>(db, 'manual_reminder', {
      p_coach: coach, p_key: idempotencyKey(ctx.request) + ':' + member.charge_id,
      p_data: { student_id: member.student_id, charge_id: member.charge_id },
    }).catch(() => ({ queued: 0 }))
    queued += result.queued
  }
  return json({ queued }, ctx, 202)
}
export async function listRules(ctx: Ctx): Promise<Response> {
  return page(ctx, 'reminder_rules', coachId(ctx))
}
export async function createRule(ctx: Ctx): Promise<Response> {
  const data = reminderRuleInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('reminder_rules').insert({ coach_id: coachId(ctx), ...data })
  if (error) dbError(error)
  return json({ ok: true }, ctx, 201)
}
export async function patchRule(ctx: Ctx, id: string): Promise<Response> {
  const data = reminderRuleInput.partial().parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('reminder_rules').update(data).eq('coach_id', coachId(ctx)).eq('id', id)
  if (error) dbError(error)
  return json({ ok: true }, ctx)
}
export async function listTemplates(ctx: Ctx): Promise<Response> {
  return page(ctx, 'reminder_templates', coachId(ctx))
}
export async function createTemplate(ctx: Ctx): Promise<Response> {
  const data = templateInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('reminder_templates').insert({ coach_id: coachId(ctx), name: data.name, body: data.body })
  if (error) dbError(error)
  return json({ ok: true }, ctx, 201)
}
export async function manualReminder(ctx: Ctx): Promise<Response> {
  const data = manualReminderInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'manual_reminder', { p_coach: coachId(ctx), p_key: idempotencyKey(ctx.request), p_data: data })
  return json({ data: result }, ctx, 202)
}
export async function reminderHistory(ctx: Ctx): Promise<Response> {
  return page(ctx, 'reminder_history', coachId(ctx))
}
export async function resolveReminder(ctx: Ctx, id: string): Promise<Response> {
  const body = await readJson(ctx.request) as { action?: string }
  const action = body.action
  if (action !== 'retry' && action !== 'dismiss') throw new ApiError('INVALID_ACTION')
  const { db } = await authed(ctx)
  await rpc(db, 'resolve_reminder', { p_coach: coachId(ctx), p_id: id, p_key: idempotencyKey(ctx.request), p_action: action })
  return json({ ok: true }, ctx)
}
export async function createInvite(ctx: Ctx): Promise<Response> {
  const data = inviteInput.parse(await readJson(ctx.request))
  const token = randomToken()
  const hash = await hashSecret(token, env('APP_PEPPER'), 'invite')
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'create_invitation', { p_coach: coachId(ctx), p_student: data.student_id, p_role: data.role, p_phone: data.expected_phone, p_hash: hash })
  return json({ ...result, token, link: `https://t.me/${env('TELEGRAM_BOT_USERNAME')}?start=${token}` }, ctx, 201)
}
export async function revokeInvite(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'revoke_invitation', { p_coach: coachId(ctx), p_invite: id })
  return json({ ok: true }, ctx)
}
export async function revokeAccess(ctx: Ctx): Promise<Response> {
  const body = await readJson(ctx.request) as { student_id?: string; user_id?: string }
  if (!body.student_id || !body.user_id) throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  await rpc(db, 'revoke_access', { p_coach: coachId(ctx), p_student: body.student_id, p_user: body.user_id })
  return json({ ok: true }, ctx)
}
