import {
  collectionInput, groupInput, groupMembersInput, inviteInput, manualReminderInput, paymentInput,
  chargeUndoInput, collectionArchiveInput, planInput, planPatchInput, refundInput, writeOffInput, profileInput, reminderRuleInput, reversalInput, statusChangeInput, studentInput, studentPatchInput, subscriptionInput, subscriptionPatchInput, templateInput,
} from '@denotika/contracts'
import { adminDb, dbError, rpc, type Db } from '../../_shared/database.ts'
import { AVATAR_BUCKET, AVATAR_URL_TTL, avatarPath, readImage } from '../../_shared/avatar.ts'
import { ApiError, env, idempotencyKey, offsetParams, pageParams, readJson } from '../../_shared/http.ts'
import { hashSecret, randomToken } from '../../_shared/security.ts'
import { authed, coachId, json, type Ctx } from '../../_shared/context.ts'

type Row = Record<string, unknown>
// deno-lint-ignore no-explicit-any
type Query = any

type Rows = (rows: Row[]) => Promise<Row[]>
async function page(ctx: Ctx, view: string, coach: string, apply?: (q: Query) => Query, map?: Rows): Promise<Response> {
  const { limit, cursor } = pageParams(ctx.url)
  const { db } = await authed(ctx)
  let q: Query = db.from(view).select('*').eq('coach_id', coach)
  if (apply) q = apply(q)
  if (cursor) q = q.gt('id', cursor)
  const { data, error } = await q.order('id', { ascending: true }).limit(limit)
  if (error) dbError(error)
  const rows = (data ?? []) as Row[]
  const next = rows.length === limit ? String(rows[rows.length - 1].id) : null
  return json({ data: map ? await map(rows) : rows, next_cursor: next }, ctx)
}

// Newest-first page ordered by a timestamp column, offset-paged.
async function recent(ctx: Ctx, view: string, coach: string, column: string, apply?: (q: Query) => Query): Promise<Response> {
  const { limit, offset } = offsetParams(ctx.url)
  const { db } = await authed(ctx)
  let q: Query = db.from(view).select('*').eq('coach_id', coach)
  if (apply) q = apply(q)
  const { data, error } = await q.order(column, { ascending: false }).order('id', { ascending: false }).range(offset, offset + limit - 1)
  if (error) dbError(error)
  const rows = (data ?? []) as Row[]
  return json({ data: rows, next_cursor: rows.length === limit ? String(offset + limit) : null }, ctx)
}

const UUID = /^[a-f0-9-]{36}$/
function uuidParam(ctx: Ctx, name: string): string | null {
  const value = ctx.url.searchParams.get(name)
  if (value && !UUID.test(value)) throw new ApiError('INVALID_INPUT')
  return value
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
  // coach_profiles is keyed by the coach's own id (it has no coach_id column);
  // the view runs as the caller, so RLS on coaches still applies.
  const { db } = await authed(ctx)
  const { data, error } = await db.from('coach_profiles').select('*').eq('id', coach).maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return json({ data }, ctx)
}
export async function patchProfile(ctx: Ctx): Promise<Response> {
  const data = profileInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'save_profile', { p_data: data })
  return json({ data: result }, ctx)
}
/** The coach deletes their account: it is archived, not erased (see close_account). */
export async function closeAccount(ctx: Ctx): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'close_account', { p_coach: coachId(ctx) })
  return json({ ok: true }, ctx)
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
// Photos live in a private bucket; each read hands out short-lived signed URLs.
// A storage hiccup only drops the photo, never the list.
export async function withAvatars(rows: Row[]): Promise<Row[]> {
  const paths = rows.map(row => row.avatar_path).filter((path): path is string => typeof path === 'string' && path.length > 0)
  if (!paths.length) return rows.map(row => ({ ...row, avatar_url: null }))
  const urls = new Map<string, string>()
  try {
    const { data } = await adminDb().storage.from(AVATAR_BUCKET).createSignedUrls(paths, AVATAR_URL_TTL)
    for (const item of data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl)
  } catch { /* photo is optional */ }
  return rows.map(row => ({ ...row, avatar_url: urls.get(String(row.avatar_path)) ?? null }))
}
export async function listStudents(ctx: Ctx): Promise<Response> {
  return page(ctx, 'student_summaries', coachId(ctx), undefined, withAvatars)
}
export async function getStudent(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('student_summaries').select('*').eq('coach_id', coachId(ctx)).eq('id', id).maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return json({ data: (await withAvatars([data as Row]))[0] }, ctx)
}
export async function createStudent(ctx: Ctx): Promise<Response> {
  const data = studentInput.parse(await readJson(ctx.request))
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'create_student', { p_coach: coach, p_key: idempotencyKey(ctx.request), p_data: data })
  return json({ data: result }, ctx, 201)
}
export async function patchStudent(ctx: Ctx, id: string): Promise<Response> {
  const patch = studentPatchInput.parse(await readJson(ctx.request))
  if (!Object.keys(patch).length) throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  const { data, error } = await db.from('students').update(patch).eq('coach_id', coachId(ctx)).eq('id', id).select().maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return json({ data }, ctx)
}
/** pause / resume / stop / restart: one shape, one RPC each. */
const STATUS_RPC = { pause: 'pause_student', resume: 'resume_student', stop: 'stop_student', restart: 'restart_student' } as const
export async function changeStudentStatus(ctx: Ctx, id: string, action: keyof typeof STATUS_RPC): Promise<Response> {
  const data = statusChangeInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const args: Record<string, unknown> = { p_coach: coachId(ctx), p_student: id }
  if (action === 'pause') { args.p_from = data.on; args.p_reason = data.reason }
  else if (action === 'stop') { args.p_on = data.on; args.p_reason = data.reason }
  else args.p_on = data.on
  return json({ data: await rpc<Row>(db, STATUS_RPC[action], args) }, ctx)
}
export async function studentHistory(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data, error } = await db.from('student_status_events').select('id,status,on_date,reason,created_at').eq('coach_id', coachId(ctx)).eq('student_id', id).order('on_date', { ascending: true }).order('created_at', { ascending: true }).limit(200)
  if (error) dbError(error)
  return json({ data: data ?? [] }, ctx)
}
async function ownedStudent(db: Db, coach: string, id: string): Promise<{ avatar_path: string | null }> {
  const { data, error } = await db.from('students').select('avatar_path').eq('coach_id', coach).eq('id', id).maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
  return data as { avatar_path: string | null }
}
export async function putAvatar(ctx: Ctx, id: string): Promise<Response> {
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const student = await ownedStudent(db, coach, id)
  const { bytes, mime } = await readImage(ctx.request)
  const path = avatarPath(coach, id, mime)
  const storage = adminDb().storage.from(AVATAR_BUCKET)
  const { error: uploadError } = await storage.upload(path, bytes, { contentType: mime, upsert: false, cacheControl: '31536000' })
  if (uploadError) throw new ApiError('STORAGE_UNAVAILABLE', 503)
  const { error } = await db.from('students').update({ avatar_path: path }).eq('coach_id', coach).eq('id', id)
  if (error) { await storage.remove([path]); dbError(error) }
  if (student.avatar_path) await storage.remove([student.avatar_path]).catch(() => undefined)
  const { data: signed } = await storage.createSignedUrl(path, AVATAR_URL_TTL)
  return json({ data: { avatar_path: path, avatar_url: signed?.signedUrl ?? null } }, ctx)
}
export async function deleteAvatar(ctx: Ctx, id: string): Promise<Response> {
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const student = await ownedStudent(db, coach, id)
  if (student.avatar_path) {
    const { error } = await db.from('students').update({ avatar_path: null }).eq('coach_id', coach).eq('id', id)
    if (error) dbError(error)
    await adminDb().storage.from(AVATAR_BUCKET).remove([student.avatar_path]).catch(() => undefined)
  }
  return json({ ok: true }, ctx)
}
export async function archiveStudent(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'archive_student', { p_coach: coachId(ctx), p_student: id })
  return json({ ok: true }, ctx)
}
/** For a student added by mistake; refused once there is a payment or attendance. */
export async function deleteStudent(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { avatar_path } = await rpc<{ avatar_path: string | null }>(db, 'delete_student', { p_coach: coachId(ctx), p_student: id })
  if (avatar_path) await adminDb().storage.from(AVATAR_BUCKET).remove([avatar_path]).catch(() => undefined)
  return json({ ok: true }, ctx)
}
export async function undoStudentStatus(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'undo_status', { p_coach: coachId(ctx), p_student: id }) }, ctx)
}
/** Lists show what is in use; ?archived=true lists what can be restored. */
const onlyArchived = (ctx: Ctx, q: Query): Query => ctx.url.searchParams.get('archived') === 'true' ? q.not('archived_at', 'is', null) : q.is('archived_at', null)
export async function listPlans(ctx: Ctx): Promise<Response> {
  return page(ctx, 'plan_summaries', coachId(ctx), q => onlyArchived(ctx, q))
}
export async function patchPlan(ctx: Ctx, id: string): Promise<Response> {
  const { archived, ...data } = planPatchInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  await patchOwned(db, 'membership_plans', coachId(ctx), id, { ...data, ...(archived === undefined ? {} : { archived_at: archived ? new Date().toISOString() : null }) })
  return json({ ok: true }, ctx)
}
async function patchOwned(db: Db, table: string, coach: string, id: string, values: Row): Promise<void> {
  if (!Object.keys(values).length) throw new ApiError('INVALID_INPUT')
  const { data, error } = await db.from(table).update(values).eq('coach_id', coach).eq('id', id).select('id').maybeSingle()
  if (error) dbError(error)
  if (!data) throw new ApiError('NOT_FOUND', 404)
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
  let q: Query = db.from('groups').select('*, group_members(count), group_schedules(weekday,starts_at,ends_at,valid_to)').eq('coach_id', coachId(ctx))
  q = onlyArchived(ctx, q)
  if (cursor) q = q.gt('id', cursor)
  const { data, error } = await q.order('id', { ascending: true }).limit(limit)
  if (error) dbError(error)
  type Slot = { weekday: number; starts_at: string; ends_at: string; valid_to: string | null }
  const rows = ((data ?? []) as (Row & { group_members?: { count: number }[]; group_schedules?: Slot[] })[]).map(({ group_members, group_schedules, ...rest }): Row => ({
    ...rest, student_count: group_members?.[0]?.count ?? 0,
    // Current weekly slots only, as "HH:MM".
    schedule: (group_schedules ?? []).filter(slot => !slot.valid_to)
      .map(slot => ({ weekday: slot.weekday, starts_at: slot.starts_at.slice(0, 5), ends_at: slot.ends_at.slice(0, 5) }))
      .sort((a, b) => a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at)),
  }))
  const next = rows.length === limit ? String(rows[rows.length - 1].id) : null
  return json({ data: rows, next_cursor: next }, ctx)
}
export async function createGroup(ctx: Ctx): Promise<Response> {
  const data = groupInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const { error } = await db.from('groups').insert({ coach_id: coachId(ctx), name: data.name, description: data.description, capacity: data.capacity ?? null })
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
export async function restoreGroup(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await patchOwned(db, 'groups', coachId(ctx), id, { archived_at: null })
  return json({ ok: true }, ctx)
}
export async function listSubscriptions(ctx: Ctx): Promise<Response> {
  const student = uuidParam(ctx, 'student_id')
  return page(ctx, 'subscription_summaries', coachId(ctx), student ? q => q.eq('student_id', student).is('archived_at', null) : undefined)
}
export async function startSubscription(ctx: Ctx): Promise<Response> {
  const data = subscriptionInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'start_subscription', { p_coach: coachId(ctx), p_data: data })
  return json({ data: result }, ctx, 201)
}
export async function updateSubscription(ctx: Ctx, id: string): Promise<Response> {
  const patch = subscriptionPatchInput.parse(await readJson(ctx.request))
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
  const student = uuidParam(ctx, 'student_id')
  const collection = uuidParam(ctx, 'collection_id')
  return page(ctx, 'charge_balances', coachId(ctx), q => {
    if (student) q = q.eq('student_id', student)
    if (collection) q = q.eq('collection_id', collection)
    return q
  })
}
export async function getCharge(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'charge_balances', coachId(ctx), id)
}
type PaymentFilters = { from: string | null; to: string | null; method: string | null; group: string | null; student: string | null; q: string | null; status: string | null }
function instantParam(ctx: Ctx, name: string): string | null {
  const value = ctx.url.searchParams.get(name)
  if (!value) return null
  if (value.length > 40 || Number.isNaN(Date.parse(value))) throw new ApiError('INVALID_INPUT')
  return new Date(value).toISOString()
}
function paymentFilters(ctx: Ctx): PaymentFilters {
  const params = ctx.url.searchParams
  const method = params.get('method')
  if (method && method !== 'cash' && method !== 'card_transfer') throw new ApiError('INVALID_INPUT')
  const status = params.get('status')
  if (status && status !== 'active' && status !== 'reversed') throw new ApiError('INVALID_INPUT')
  // Name search: plain text only; LIKE wildcards are escaped so input matches literally.
  const raw = (params.get('q') ?? '').trim().slice(0, 60)
  const q = raw ? raw.replace(/[\\%_]/g, char => '\\' + char) : null
  return { from: instantParam(ctx, 'from'), to: instantParam(ctx, 'to'), method, group: uuidParam(ctx, 'group_id'), student: uuidParam(ctx, 'student_id'), q, status }
}
export async function listPayments(ctx: Ctx): Promise<Response> {
  const f = paymentFilters(ctx)
  return recent(ctx, 'payment_summaries', coachId(ctx), 'received_at', q => {
    if (f.student) q = q.eq('student_id', f.student)
    if (f.from) q = q.gte('received_at', f.from)
    if (f.to) q = q.lt('received_at', f.to)
    if (f.method) q = q.eq('method', f.method)
    if (f.group) q = q.contains('group_ids', [f.group])
    if (f.q) q = q.ilike('full_name', `%${f.q}%`)
    if (f.status === 'active') q = q.is('reversed_at', null)
    if (f.status === 'reversed') q = q.not('reversed_at', 'is', null)
    return q
  })
}
export async function getPaymentTotals(ctx: Ctx): Promise<Response> {
  const f = paymentFilters(ctx)
  const { db } = await authed(ctx)
  const data = await rpc(db, 'payment_totals', { p_coach: coachId(ctx), p_from: f.from, p_to: f.to, p_method: f.method, p_group: f.group, p_q: f.q })
  return json({ data }, ctx)
}
export async function getPayment(ctx: Ctx, id: string): Promise<Response> {
  return one(ctx, 'payment_summaries', coachId(ctx), id)
}
export async function recordPayment(ctx: Ctx): Promise<Response> {
  const data = paymentInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'record_payment', {
    p_coach: coachId(ctx), p_key: idempotencyKey(ctx.request),
    p_data: { method: data.method, allocations: data.allocations, ...(data.credit_minor ? { student_id: data.student_id, credit_minor: data.credit_minor } : {}) },
  })
  return json({ data: result }, ctx, 201)
}
export async function refundCredit(ctx: Ctx, id: string): Promise<Response> {
  const data = refundInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'refund_credit', { p_coach: coachId(ctx), p_student: id, p_key: idempotencyKey(ctx.request), p_data: data }) }, ctx, 201)
}
export async function writeOffCharge(ctx: Ctx, id: string): Promise<Response> {
  const data = writeOffInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'write_off_charge', { p_coach: coachId(ctx), p_charge: id, p_reason: data.reason }) }, ctx)
}
export async function payChargeFromCredit(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'pay_charge_from_credit', { p_coach: coachId(ctx), p_charge: id }) }, ctx)
}
export async function undoCharge(ctx: Ctx, id: string): Promise<Response> {
  const data = chargeUndoInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'undo_charge', { p_coach: coachId(ctx), p_charge: id, p_action: data.action }) }, ctx)
}
export async function reversePayment(ctx: Ctx, id: string): Promise<Response> {
  const data = reversalInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  const result = await rpc<Row>(db, 'reverse_payment', { p_coach: coachId(ctx), p_payment: id, p_key: idempotencyKey(ctx.request), p_reason: data.reason })
  return json({ data: result }, ctx, 201)
}
export async function listCollections(ctx: Ctx): Promise<Response> {
  return recent(ctx, 'collection_summaries', coachId(ctx), 'created_at')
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
  // collection_payments has no coach_id; scope through the coach's own collection.
  const { data: owned, error: ownErr } = await db.from('extra_collections').select('id').eq('coach_id', coachId(ctx)).eq('id', id).maybeSingle()
  if (ownErr) dbError(ownErr)
  if (!owned) throw new ApiError('NOT_FOUND', 404)
  const { data, error } = await db.from('collection_payments').select('*').eq('collection_id', id).order('received_at', { ascending: false }).limit(500)
  if (error) dbError(error)
  return json({ data: data ?? [] }, ctx)
}
export async function archiveCollection(ctx: Ctx, id: string): Promise<Response> {
  const data = collectionArchiveInput.parse(await readJson(ctx.request))
  const { db } = await authed(ctx)
  return json({ data: await rpc<Row>(db, 'set_collection_archived', { p_coach: coachId(ctx), p_collection: id, p_archived: data.archived }) }, ctx)
}
/** Made by mistake: allowed only while nobody has paid. */
export async function cancelCollection(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  await rpc(db, 'cancel_collection', { p_coach: coachId(ctx), p_collection: id })
  return json({ ok: true }, ctx)
}
export async function collectionReminders(ctx: Ctx, id: string): Promise<Response> {
  const coach = coachId(ctx)
  const { db } = await authed(ctx)
  const { data: col, error: colError } = await db.from('extra_collections').select('archived_at').eq('coach_id', coach).eq('id', id).maybeSingle()
  if (colError) dbError(colError)
  if (!col) throw new ApiError('NOT_FOUND', 404)
  if ((col as { archived_at: string | null }).archived_at) throw new ApiError('COLLECTION_ARCHIVED', 409)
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
  const body = await readJson(ctx.request) as Row
  // Partial update: only fields actually sent (the schema's enabled default
  // must not flip a rule back on when just the text is edited).
  const data = reminderRuleInput.partial().parse(body)
  const patch = Object.fromEntries(Object.entries(data).filter(([key]) => key in body))
  if (!Object.keys(patch).length) throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  const { data: rows, error } = await db.from('reminder_rules').update(patch).eq('coach_id', coachId(ctx)).eq('id', id).select('id')
  if (error) dbError(error)
  if (!rows?.length) throw new ApiError('NOT_FOUND', 404)
  return json({ ok: true }, ctx)
}
export async function deleteRule(ctx: Ctx, id: string): Promise<Response> {
  const { db } = await authed(ctx)
  const { data: rows, error } = await db.from('reminder_rules').delete().eq('coach_id', coachId(ctx)).eq('id', id).select('id')
  if (error) dbError(error)
  if (!rows?.length) throw new ApiError('NOT_FOUND', 404)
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
  const student = uuidParam(ctx, 'student_id')
  return recent(ctx, 'reminder_history', coachId(ctx), 'created_at', q => student ? q.eq('student_id', student) : q)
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
/** Unlinks the student's parent(s) or the student from the bot; open invite links stop working too. */
export async function unlinkContact(ctx: Ctx, id: string, role: string): Promise<Response> {
  if (role !== 'parent' && role !== 'student') throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  await rpc(db, 'unlink_contact', { p_coach: coachId(ctx), p_student: id, p_role: role })
  return json({ ok: true }, ctx)
}
export async function revokeAccess(ctx: Ctx): Promise<Response> {
  const body = await readJson(ctx.request) as { student_id?: string; user_id?: string }
  if (!body.student_id || !body.user_id) throw new ApiError('INVALID_INPUT')
  const { db } = await authed(ctx)
  await rpc(db, 'revoke_access', { p_coach: coachId(ctx), p_student: body.student_id, p_user: body.user_id })
  return json({ ok: true }, ctx)
}
