import { ApiError, corsHeaders, env, errorResponse } from '../_shared/http.ts'
import { validateInitData } from '../_shared/security.ts'
import type { Ctx } from '../_shared/context.ts'
import * as auth from './routes/auth.ts'
import * as coach from './routes/coach.ts'
import * as me from './routes/me.ts'
import * as schedule from './routes/schedule.ts'

type Params = Record<string, string>
type Handler = (ctx: Ctx, params: Params) => Promise<Response>
const routes: { method: string; pattern: string[]; handler: Handler }[] = [
  { method: 'POST', pattern: ['auth', 'session'], handler: ctx => auth.createSession(ctx) },
  { method: 'DELETE', pattern: ['auth', 'session'], handler: ctx => auth.deleteSession(ctx) },
  { method: 'GET', pattern: ['auth', 'link-status'], handler: ctx => auth.linkStatus(ctx) },
  { method: 'POST', pattern: ['auth', 'otp', 'request'], handler: ctx => auth.otpRequest(ctx) },
  { method: 'POST', pattern: ['auth', 'otp', 'resend'], handler: ctx => auth.otpResend(ctx) },
  { method: 'POST', pattern: ['auth', 'otp', 'verify'], handler: ctx => auth.otpVerify(ctx) },
  { method: 'POST', pattern: ['profile', 'telegram', 'revoke'], handler: ctx => auth.revokeTelegram(ctx) },
  { method: 'POST', pattern: ['invites', 'redeem'], handler: ctx => auth.redeemInvite(ctx) },
  { method: 'PUT', pattern: ['me', 'language'], handler: ctx => auth.putLanguage(ctx) },
  { method: 'GET', pattern: ['profile'], handler: ctx => coach.getProfile(ctx) },
  { method: 'PATCH', pattern: ['profile'], handler: ctx => coach.patchProfile(ctx) },
  { method: 'DELETE', pattern: ['profile'], handler: ctx => coach.closeAccount(ctx) },
  { method: 'PUT', pattern: ['profile', 'absence-notify'], handler: ctx => schedule.setAbsenceNotify(ctx) },
  { method: 'GET', pattern: ['contexts'], handler: ctx => coach.getContexts(ctx) },
  { method: 'GET', pattern: ['dashboard'], handler: ctx => coach.getDashboard(ctx) },
  { method: 'GET', pattern: ['dashboard', 'debtors'], handler: ctx => coach.getDebtors(ctx) },
  { method: 'GET', pattern: ['payments', 'summary'], handler: ctx => coach.getPaymentsSummary(ctx) },
  { method: 'GET', pattern: ['students'], handler: ctx => coach.listStudents(ctx) },
  { method: 'POST', pattern: ['students'], handler: ctx => coach.createStudent(ctx) },
  { method: 'GET', pattern: ['students', ':id'], handler: (ctx, p) => coach.getStudent(ctx, p.id) },
  { method: 'PATCH', pattern: ['students', ':id'], handler: (ctx, p) => coach.patchStudent(ctx, p.id) },
  { method: 'DELETE', pattern: ['students', ':id'], handler: (ctx, p) => coach.deleteStudent(ctx, p.id) },
  { method: 'POST', pattern: ['students', ':id', 'refunds'], handler: (ctx, p) => coach.refundCredit(ctx, p.id) },
  { method: 'GET', pattern: ['students', ':id', 'history'], handler: (ctx, p) => coach.studentHistory(ctx, p.id) },
  { method: 'POST', pattern: ['students', ':id', 'pause'], handler: (ctx, p) => coach.changeStudentStatus(ctx, p.id, 'pause') },
  { method: 'POST', pattern: ['students', ':id', 'resume'], handler: (ctx, p) => coach.changeStudentStatus(ctx, p.id, 'resume') },
  { method: 'POST', pattern: ['students', ':id', 'stop'], handler: (ctx, p) => coach.changeStudentStatus(ctx, p.id, 'stop') },
  { method: 'POST', pattern: ['students', ':id', 'restart'], handler: (ctx, p) => coach.changeStudentStatus(ctx, p.id, 'restart') },
  { method: 'POST', pattern: ['students', ':id', 'undo-status'], handler: (ctx, p) => coach.undoStudentStatus(ctx, p.id) },
  { method: 'PUT', pattern: ['students', ':id', 'avatar'], handler: (ctx, p) => coach.putAvatar(ctx, p.id) },
  { method: 'DELETE', pattern: ['students', ':id', 'avatar'], handler: (ctx, p) => coach.deleteAvatar(ctx, p.id) },
  { method: 'DELETE', pattern: ['students', ':id', 'links', ':role'], handler: (ctx, p) => coach.unlinkContact(ctx, p.id, p.role) },
  { method: 'POST', pattern: ['students', ':id', 'archive'], handler: (ctx, p) => coach.archiveStudent(ctx, p.id) },
  { method: 'GET', pattern: ['students', ':id', 'attendance'], handler: (ctx, p) => schedule.studentAttendance(ctx, p.id) },
  { method: 'GET', pattern: ['plans'], handler: ctx => coach.listPlans(ctx) },
  { method: 'POST', pattern: ['plans'], handler: ctx => coach.createPlan(ctx) },
  { method: 'PATCH', pattern: ['plans', ':id'], handler: (ctx, p) => coach.patchPlan(ctx, p.id) },
  { method: 'GET', pattern: ['groups'], handler: ctx => coach.listGroups(ctx) },
  { method: 'POST', pattern: ['groups'], handler: ctx => coach.createGroup(ctx) },
  { method: 'GET', pattern: ['groups', ':id'], handler: (ctx, p) => coach.getGroup(ctx, p.id) },
  { method: 'GET', pattern: ['groups', ':id', 'members'], handler: (ctx, p) => coach.groupMembers(ctx, p.id) },
  { method: 'PATCH', pattern: ['groups', ':id'], handler: (ctx, p) => coach.patchGroup(ctx, p.id) },
  { method: 'PUT', pattern: ['groups', ':id', 'members'], handler: (ctx, p) => coach.replaceGroupMembers(ctx, p.id) },
  { method: 'POST', pattern: ['groups', ':id', 'archive'], handler: (ctx, p) => coach.archiveGroup(ctx, p.id) },
  { method: 'POST', pattern: ['groups', ':id', 'restore'], handler: (ctx, p) => coach.restoreGroup(ctx, p.id) },
  { method: 'GET', pattern: ['groups', ':id', 'schedule'], handler: (ctx, p) => schedule.groupSchedule(ctx, p.id) },
  { method: 'PUT', pattern: ['groups', ':id', 'schedule'], handler: (ctx, p) => schedule.putGroupSchedule(ctx, p.id) },
  { method: 'GET', pattern: ['schedule'], handler: ctx => schedule.calendar(ctx) },
  { method: 'POST', pattern: ['lessons'], handler: ctx => schedule.createLesson(ctx) },
  { method: 'POST', pattern: ['lessons', 'open'], handler: ctx => schedule.openLesson(ctx) },
  { method: 'GET', pattern: ['lessons', ':id'], handler: (ctx, p) => schedule.getLesson(ctx, p.id) },
  { method: 'PATCH', pattern: ['lessons', ':id'], handler: (ctx, p) => schedule.patchLesson(ctx, p.id) },
  { method: 'PUT', pattern: ['lessons', ':id', 'attendance'], handler: (ctx, p) => schedule.markAttendance(ctx, p.id) },
  { method: 'GET', pattern: ['subscriptions'], handler: ctx => coach.listSubscriptions(ctx) },
  { method: 'POST', pattern: ['subscriptions'], handler: ctx => coach.startSubscription(ctx) },
  { method: 'PATCH', pattern: ['subscriptions', ':id'], handler: (ctx, p) => coach.updateSubscription(ctx, p.id) },
  { method: 'POST', pattern: ['subscriptions', ':id', 'archive'], handler: (ctx, p) => coach.archiveSubscription(ctx, p.id) },
  { method: 'GET', pattern: ['charges'], handler: ctx => coach.listCharges(ctx) },
  { method: 'GET', pattern: ['charges', ':id'], handler: (ctx, p) => coach.getCharge(ctx, p.id) },
  { method: 'POST', pattern: ['charges', ':id', 'write-off'], handler: (ctx, p) => coach.writeOffCharge(ctx, p.id) },
  { method: 'POST', pattern: ['charges', ':id', 'pay-from-credit'], handler: (ctx, p) => coach.payChargeFromCredit(ctx, p.id) },
  { method: 'POST', pattern: ['charges', ':id', 'undo'], handler: (ctx, p) => coach.undoCharge(ctx, p.id) },
  { method: 'GET', pattern: ['payments'], handler: ctx => coach.listPayments(ctx) },
  { method: 'POST', pattern: ['payments'], handler: ctx => coach.recordPayment(ctx) },
  { method: 'GET', pattern: ['payments', 'totals'], handler: ctx => coach.getPaymentTotals(ctx) },
  { method: 'GET', pattern: ['payments', ':id'], handler: (ctx, p) => coach.getPayment(ctx, p.id) },
  { method: 'POST', pattern: ['payments', ':id', 'reversal'], handler: (ctx, p) => coach.reversePayment(ctx, p.id) },
  { method: 'GET', pattern: ['collections'], handler: ctx => coach.listCollections(ctx) },
  { method: 'POST', pattern: ['collections'], handler: ctx => coach.createCollection(ctx) },
  { method: 'GET', pattern: ['collections', ':id'], handler: (ctx, p) => coach.getCollection(ctx, p.id) },
  { method: 'PATCH', pattern: ['collections', ':id'], handler: (ctx, p) => coach.archiveCollection(ctx, p.id) },
  { method: 'DELETE', pattern: ['collections', ':id'], handler: (ctx, p) => coach.cancelCollection(ctx, p.id) },
  { method: 'GET', pattern: ['collections', ':id', 'payments'], handler: (ctx, p) => coach.collectionPayments(ctx, p.id) },
  { method: 'POST', pattern: ['collections', ':id', 'reminders'], handler: (ctx, p) => coach.collectionReminders(ctx, p.id) },
  { method: 'GET', pattern: ['reminder-rules'], handler: ctx => coach.listRules(ctx) },
  { method: 'POST', pattern: ['reminder-rules'], handler: ctx => coach.createRule(ctx) },
  { method: 'PATCH', pattern: ['reminder-rules', ':id'], handler: (ctx, p) => coach.patchRule(ctx, p.id) },
  { method: 'DELETE', pattern: ['reminder-rules', ':id'], handler: (ctx, p) => coach.deleteRule(ctx, p.id) },
  { method: 'GET', pattern: ['reminder-templates'], handler: ctx => coach.listTemplates(ctx) },
  { method: 'POST', pattern: ['reminder-templates'], handler: ctx => coach.createTemplate(ctx) },
  { method: 'POST', pattern: ['reminders', 'manual'], handler: ctx => coach.manualReminder(ctx) },
  { method: 'GET', pattern: ['reminder-history'], handler: ctx => coach.reminderHistory(ctx) },
  { method: 'POST', pattern: ['reminder-history', ':id', 'resolve'], handler: (ctx, p) => coach.resolveReminder(ctx, p.id) },
  { method: 'POST', pattern: ['invites'], handler: ctx => coach.createInvite(ctx) },
  { method: 'POST', pattern: ['invites', ':id', 'revoke'], handler: (ctx, p) => coach.revokeInvite(ctx, p.id) },
  { method: 'POST', pattern: ['access', ':id', 'revoke'], handler: ctx => coach.revokeAccess(ctx) },
  { method: 'GET', pattern: ['parent', 'me'], handler: ctx => me.parentMe(ctx) },
  { method: 'GET', pattern: ['student', 'me'], handler: ctx => me.studentMe(ctx) },
  { method: 'GET', pattern: ['me', 'students', ':id'], handler: (ctx, p) => me.myStudent(ctx, p.id) },
  { method: 'GET', pattern: ['me', 'students', ':id', 'charges'], handler: (ctx, p) => me.myCharges(ctx, p.id) },
  { method: 'GET', pattern: ['me', 'students', ':id', 'payments'], handler: (ctx, p) => me.myPayments(ctx, p.id) },
  { method: 'GET', pattern: ['me', 'students', ':id', 'attendance'], handler: (ctx, p) => me.myAttendance(ctx, p.id) },
  { method: 'POST', pattern: ['realtime', 'token'], handler: ctx => me.realtimeToken(ctx) },
]

function routePath(pathname: string): string[] {
  // Supabase invokes the function with pathname /<function-name>/<route> (e.g.
  // /api/auth/session). Drop everything up to and including the 'api' function
  // segment; fall back to stripping a legacy 'v1' prefix for local serving.
  const parts = pathname.split('/').filter(Boolean)
  const apiIdx = parts.indexOf('api')
  return apiIdx >= 0 ? parts.slice(apiIdx + 1) : parts.filter(p => p !== 'v1')
}
function match(pattern: string[], segments: string[]): Params | null {
  if (pattern.length !== segments.length) return null
  const params: Params = {}
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i].startsWith(':')) params[pattern[i].slice(1)] = decodeURIComponent(segments[i])
    else if (pattern[i] !== segments[i]) return null
  }
  return params
}

export async function handleApi(request: Request): Promise<Response> {
  const requestId = crypto.randomUUID()
  let headers: Headers
  try {
    headers = corsHeaders(request)
  } catch (error) {
    return errorResponse(error, new Headers({ 'Content-Type': 'application/json' }), requestId)
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  const url = new URL(request.url)
  try {
    const raw = request.headers.get('x-telegram-init-data') ?? ''
    const { user, authDate } = await validateInitData(raw, env('TELEGRAM_BOT_TOKEN'))
    const ctx: Ctx = { request, url, headers, requestId, raw, user, authDate }
    const segments = routePath(url.pathname)
    for (const route of routes) {
      if (route.method !== request.method) continue
      const params = match(route.pattern, segments)
      if (params) return await route.handler(ctx, params)
    }
    throw new ApiError('NOT_FOUND', 404)
  } catch (error) {
    return errorResponse(error, headers, requestId)
  }
}

if (import.meta.main) Deno.serve(handleApi)
