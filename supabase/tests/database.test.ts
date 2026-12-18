import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
let db: PGlite
const ids = { user: '10000000-0000-4000-8000-000000000001', other: '10000000-0000-4000-8000-000000000002', parent: '10000000-0000-4000-8000-000000000003', coach: '20000000-0000-4000-8000-000000000001', otherCoach: '20000000-0000-4000-8000-000000000002', student: '30000000-0000-4000-8000-000000000001', otherStudent: '30000000-0000-4000-8000-000000000002', charge: '40000000-0000-4000-8000-000000000001', session: '50000000-0000-4000-8000-000000000001', parentSession: '50000000-0000-4000-8000-000000000003' }
async function asActor(user = ids.user, session = ids.session, capability = 'api') {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user, session_id: session, capability })])
  await db.exec('set role authenticated')
}
async function scalar(sql: string, params: unknown[] = []) { return (await db.query<Record<string, unknown>>(sql, params)).rows[0] }
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb, '{}'::jsonb) $$;
    grant usage on schema auth to authenticated; grant execute on all functions in schema auth to authenticated;`)
  for (const file of (await readdir('supabase/migrations')).sort().filter(file => !file.includes('realtime_cron'))) {
    const sql = await readFile(`supabase/migrations/${file}`, 'utf8')
    if (sql.trim()) await db.exec(sql)
  }
})
afterAll(async () => { await db?.close() })
describe('PostgreSQL ledger and tenant isolation', () => {
  it('creates a real schema with RLS and private sessions', async () => {
    expect((await scalar("select to_regclass('public.students')::text as name"))?.name).toBe('students')
    expect((await scalar("select relrowsecurity from pg_class where oid='public.students'::regclass"))?.relrowsecurity).toBe(true)
  })
  it('sets up two isolated coaches and an explicitly linked parent', async () => {
    await db.exec(`insert into public.app_users(id,telegram_id,first_name,verified_at) values ('${ids.user}',111,'Coach',now()),('${ids.other}',222,'Other',now()),('${ids.parent}',333,'Parent',now());
      insert into public.coaches(id,owner_id,full_name,city,sport,monthly_price_minor) values ('${ids.coach}','${ids.user}','Coach','Tashkent','Boxing',50000),('${ids.otherCoach}','${ids.other}','Other','Tashkent','Boxing',50000);
      insert into public.coach_memberships(coach_id,user_id) values ('${ids.coach}','${ids.user}'),('${ids.otherCoach}','${ids.other}');
      insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values ('${ids.session}','${ids.user}','a','a',now()+interval '1 hour',true),('${ids.parentSession}','${ids.parent}','p','p',now()+interval '1 hour',true);
      insert into public.students(id,coach_id,full_name,parent_phone) values ('${ids.student}','${ids.coach}','Ali','+998901111111'),('${ids.otherStudent}','${ids.otherCoach}','Vali','+998902222222');
      insert into public.student_access(coach_id,student_id,user_id,role) values ('${ids.coach}','${ids.student}','${ids.parent}','parent');
      insert into public.charges(id,coach_id,student_id,kind,title,amount_minor,due_date) values ('${ids.charge}','${ids.coach}','${ids.student}','subscription','December',50000,current_date-1);`)
    await asActor()
    expect((await db.query('select id from public.students')).rows).toEqual([{ id: ids.student }])
  })
  it('records partial payments once and rejects key reuse with changed payload', async () => {
    const args = [ids.coach, 'payment-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '20000' }] }]
    const first = await scalar('select public.record_payment($1,$2,$3::jsonb) as result', args)
    expect(await scalar('select public.record_payment($1,$2,$3::jsonb) as result', args)).toEqual(first)
    expect((await scalar('select balance_minor from public.charge_balances where id=$1', [ids.charge]))?.balance_minor).toBe('30000')
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'payment-key-0001', { ...args[2] as object, method: 'card_transfer' }])).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  })
  it('rejects overpayment, cross-tenant mutations and direct ledger inserts', async () => {
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'overpay-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '30001' }] }])).rejects.toThrow('OVERPAYMENT')
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.otherCoach, 'foreign-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '1' }] }])).rejects.toThrow('FORBIDDEN')
    await expect(db.exec("insert into public.payments(coach_id,student_id,amount_minor,method,actor_id) values ('"+ids.coach+"','"+ids.student+"',1,'cash','"+ids.user+"')")).rejects.toThrow()
  })
  it('reverses payments without deleting the ledger', async () => {
    const payment = (await scalar('select id from public.payments limit 1'))!.id
    await scalar('select public.reverse_payment($1,$2,$3,$4) as result', [ids.coach, payment, 'reverse-key-0001', 'Wrong student'])
    expect((await scalar('select balance_minor from public.charge_balances where id=$1', [ids.charge]))?.balance_minor).toBe('50000')
    expect((await scalar('select count(*)::int as count from public.payments'))?.count).toBe(1)
  })
  it('snapshots event audiences and enqueues notifications only once', async () => {
    const data = { title: 'Toshkent kubogi', kind: 'tournament', amount_minor: '10000', due_date: '2026-12-20', audience: { type: 'all' } }
    const first = (await scalar('select public.create_collection($1,$2,$3::jsonb) as result', [ids.coach, 'collection-key-0001', data]))!.result as { id: string; student_count: number }
    expect(first.student_count).toBe(1)
    expect((await scalar('select public.create_collection($1,$2,$3::jsonb) as result', [ids.coach, 'collection-key-0001', data]))!.result).toEqual(first)
    expect((await scalar('select count(*)::int as count from public.collection_members where collection_id=$1', [first.id]))!.count).toBe(1)
    expect((await scalar('select count(*)::int as count from public.reminder_logs'))!.count).toBe(1)
    await expect(db.query('select public.create_collection($1,$2,$3::jsonb)', [ids.coach, 'bad-collection-key', { ...data, audience: { type: 'selected', student_ids: [ids.otherStudent] } }])).rejects.toThrow('FORBIDDEN')
  })
  it('rejects foreign group members before replacing the audience', async () => {
    const group = (await scalar('insert into public.groups(coach_id,name) values($1,$2) returning id', [ids.coach, 'Morning']))!.id
    await expect(db.query('select public.replace_group_members($1,$2,$3)', [ids.coach, group, [ids.otherStudent]])).rejects.toThrow('FORBIDDEN')
    await db.query('select public.replace_group_members($1,$2,$3)', [ids.coach, group, [ids.student, ids.student]])
    expect((await scalar('select count(*)::int as n from public.group_members'))!.n).toBe(1)
  })
  it('scopes group member reads to the owning coach', async () => {
    const group = (await scalar('select id from public.groups where name=$1', ['Morning']))!.id
    await asActor()
    expect((await db.query('select student_id from public.group_members where coach_id=$1 and group_id=$2', [ids.coach, group])).rows).toEqual([{ student_id: ids.student }])
    await asActor(ids.parent, ids.parentSession)
    expect((await db.query('select student_id from public.group_members where coach_id=$1 and group_id=$2', [ids.coach, group])).rows).toEqual([])
    await asActor()
  })
  it('allows parents only their children and denies mutations', async () => {
    await asActor(ids.parent, ids.parentSession)
    expect((await db.query('select id from public.students')).rows).toEqual([{ id: ids.student }])
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'parent-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '1' }] }])).rejects.toThrow('FORBIDDEN')
  })
  it('consumes OTP once and persists failed attempt counters', async () => {
    await db.exec('reset role')
    const boot = (await scalar('select public.bootstrap_session($1,$2,$3,$4,$5) as result', [444, 'New coach', 'new-hash', 'init-hash', Math.floor(Date.now()/1000)]))!.result as { session_id: string }
    await scalar('select public.apply_telegram_update($1,$2,$3,$4,$5,$6,$7) as result', [100, 444, 'New coach', 444, '+998904444444', true, null])
    const challenge = '60000000-0000-4000-8000-000000000001'
    await scalar('select public.issue_otp($1,$2,$3,$4,$5) as result', [boot.session_id, challenge, '+998904444444', 'correct-hash', 'test-ip'])
    expect((await scalar('select public.verify_otp($1,$2,$3) as result', [boot.session_id, challenge, 'wrong-hash']))!.result).toMatchObject({ ok: false })
    expect((await scalar('select attempts from private.otp_challenges where id=$1', [challenge]))!.attempts).toBe(1)
    expect((await scalar('select public.verify_otp($1,$2,$3) as result', [boot.session_id, challenge, 'correct-hash']))!.result).toMatchObject({ ok: true })
    expect((await scalar('select public.verify_otp($1,$2,$3) as result', [boot.session_id, challenge, 'correct-hash']))!.result).toMatchObject({ ok: false })
    expect((await scalar("select has_function_privilege('anon','public.bootstrap_session(bigint,text,text,text,bigint,text)','execute') as allowed"))!.allowed).toBe(false)
    await asActor()
  })
  it('redeems invitations once using trusted contact and revokes changed phones', async () => {
    await asActor()
    await db.query('select public.create_invitation($1,$2,$3,$4,$5)', [ids.coach, ids.student, 'parent', '+998901111111', 'invitation-hash'])
    await db.exec('reset role')
    await db.query('select public.apply_telegram_update($1,$2,$3,$4,$5,$6,$7)', [101, 555, 'Invited parent', 555, '+998901111111', true, 'invitation-hash'])
    const parent = (await scalar('select id from public.app_users where telegram_id=555'))!.id
    expect((await scalar('select private.redeem_invite($1,$2) as result', [parent, 'invitation-hash']))!.result).toMatchObject({ ok: false, code: 'INVALID_INVITE' })
    await asActor()
    await db.query('update public.students set parent_phone=$1 where id=$2', ['+998909999999', ids.student])
    await db.exec('reset role')
    expect((await scalar('select count(*)::int as n from public.student_access where student_id=$1 and revoked_at is null', [ids.student]))!.n).toBe(0)
    await db.query('update public.students set parent_phone=$1 where id=$2', ['+998901111111', ids.student])
    await db.query('update public.student_access set revoked_at=null where user_id=$1', [ids.parent])
    await asActor()
  })
  it('preserves monthly anchors and changes only unissued subscription prices', async () => {
    const plan = (await scalar('insert into public.membership_plans(coach_id,name,amount_minor) values($1,$2,10000) returning id', [ids.coach, 'Monthly']))!.id
    const sub = (await scalar('select public.start_subscription($1,$2::jsonb) as result', [ids.coach, { student_id: ids.student, plan_id: plan, amount_minor: '10000', starts_on: '2026-01-31' }]))!.result as { id: string }
    await db.query('select public.update_subscription($1,$2,$3::jsonb)', [ids.coach, sub.id, { amount_minor: '20000' }])
    await db.exec('reset role')
    await db.query('select private.generate_subscription_charges()')
    await db.query('select private.generate_subscription_charges()')
    const charges = (await db.query<{ due: string; amount: string }>("select due_date::text as due,amount_minor::text as amount from public.charges where subscription_id=$1 order by period", [sub.id])).rows
    expect(charges.slice(0,3)).toEqual([{ due: '2026-01-31', amount: '10000' }, { due: '2026-02-28', amount: '20000' }, { due: '2026-03-31', amount: '20000' }])
    await asActor()
    await db.query('select public.update_subscription($1,$2,$3::jsonb)', [ids.coach, sub.id, { archive: true }])
  })
  it('resolves DST gaps to next valid minute and folds consistently', async () => {
    await db.exec('reset role')
    const gap = await scalar("select private.local_instant('2026-03-08 02:30','America/New_York') as t")
    expect(new Date(gap!.t as string).toISOString()).toBe('2026-03-08T07:00:00.000Z')
    const fold = await scalar("select private.local_instant('2026-11-01 01:30','America/New_York') as t")
    expect(new Date(fold!.t as string).toISOString()).toBe('2026-11-01T06:30:00.000Z')
    await asActor()
  })
  it('returns authoritative balances with each committed payment', async () => {
    const result = (await scalar('select public.record_payment($1,$2,$3::jsonb) as result', [ids.coach, 'balance-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '10000' }] }]))!.result
    expect(result).toMatchObject({ balances: [{ id: ids.charge, balance_minor: '40000' }] })
  })
  it('lets a coach delete only their own reminder rules', async () => {
    await db.exec('reset role')
    const foreign = (await scalar("insert into public.reminder_rules(coach_id,days_offset,local_time,template) values($1,-2,'10:00','x') returning id", [ids.otherCoach]))!.id
    await asActor()
    const own = (await scalar("insert into public.reminder_rules(coach_id,days_offset,local_time,template) values($1,-1,'09:00','y') returning id", [ids.coach]))!.id
    expect((await db.query('delete from public.reminder_rules where id=$1 returning id', [foreign])).rows).toHaveLength(0)
    expect((await db.query('delete from public.reminder_rules where id=$1 returning id', [own])).rows).toHaveLength(1)
    await db.exec('reset role')
    expect((await scalar('select count(*)::int as n from public.reminder_rules where id=$1', [foreign]))!.n).toBe(1)
    await asActor()
  })
  it('totals payments by period, method, group and name for the coach only', async () => {
    await asActor()
    const group = (await scalar('select id from public.groups where name=$1', ['Morning']))!.id
    const totals = async (...args: unknown[]) => (await scalar('select public.payment_totals($1,$2,$3,$4,$5,$6) as t', [ids.coach, ...args]))!.t
    expect(await totals(null, null, null, null, null)).toEqual({ total_minor: '10000', count: 1, cash_minor: '10000', card_minor: '0', reversed_count: 1 })
    expect(await totals(null, null, 'card_transfer', null, null)).toMatchObject({ total_minor: '0', count: 0 })
    expect(await totals(null, null, null, group, null)).toMatchObject({ total_minor: '10000' })
    expect(await totals(null, null, null, '70000000-0000-4000-8000-000000000009', null)).toMatchObject({ total_minor: '0' })
    expect(await totals(null, null, null, null, 'al')).toMatchObject({ count: 1 })
    expect(await totals('2000-01-01', '2000-02-01', null, null, null)).toMatchObject({ count: 0, reversed_count: 0 })
    const rows = (await db.query<{ titles: string; reversal_reason: string | null; group_ids: string[] }>('select titles,reversal_reason,group_ids from public.payment_summaries order by received_at')).rows
    expect(rows[0]).toMatchObject({ titles: 'December', reversal_reason: 'Wrong student', group_ids: [group] })
    await asActor(ids.parent, ids.parentSession)
    expect(await totals(null, null, null, null, null)).toMatchObject({ total_minor: '0', count: 0 })
    await asActor()
  })
  it('stores the student’s own Telegram and exposes profile fields in summaries', async () => {
    await asActor()
    await db.query('update public.students set telegram=$1,avatar_path=$2 where id=$3', ['ali_boxing', `${ids.coach}/${ids.student}/1.webp`, ids.student])
    await expect(db.query('update public.students set telegram=$1 where id=$2', ['@x', ids.student])).rejects.toThrow()
    const row = await scalar('select telegram,avatar_path,student_status,connection_status,last_paid_at from public.student_summaries where id=$1', [ids.student])
    expect(row).toMatchObject({ telegram: 'ali_boxing', avatar_path: `${ids.coach}/${ids.student}/1.webp`, student_status: 'unlinked', connection_status: 'linked' })
    expect(row!.last_paid_at).not.toBeNull()
  })
  it('keeps a weekly schedule and derives lessons from it', async () => {
    await db.exec('reset role')
    const { today, dow } = (await scalar("select (now() at time zone 'Asia/Tashkent')::date::text as today, extract(isodow from (now() at time zone 'Asia/Tashkent')::date)::int as dow"))! as { today: string; dow: number }
    await asActor()
    const group = (await scalar('select id from public.groups where name=$1', ['Morning']))!.id
    const slots = [{ weekday: dow, starts_at: '18:00', ends_at: '19:30' }]
    const saved = (await scalar('select public.set_group_schedule($1,$2,$3::jsonb) as r', [ids.coach, group, JSON.stringify(slots)]))!.r as { id: string }[]
    expect(saved).toHaveLength(1)
    // Saving the same slots again keeps the same slot.
    expect((await scalar('select public.set_group_schedule($1,$2,$3::jsonb) as r', [ids.coach, group, JSON.stringify(slots)]))!.r).toEqual(saved)
    await expect(db.query('select public.set_group_schedule($1,$2,$3::jsonb)', [ids.otherCoach, group, JSON.stringify(slots)])).rejects.toThrow('FORBIDDEN')
    await expect(db.query('select public.set_group_schedule($1,$2,$3::jsonb)', [ids.coach, group, JSON.stringify([{ weekday: dow, starts_at: '19:00', ends_at: '18:00' }])])).rejects.toThrow()
    const week = (await scalar("select public.lesson_calendar($1,$2::date,$2::date+6) as r", [ids.coach, today]))!.r as { id: string | null; date: string; student_count: number; starts_at: string }[]
    expect(week).toHaveLength(1)
    expect(week[0]).toMatchObject({ id: null, date: today, starts_at: '18:00', student_count: 1 })
    await expect(db.query("select public.lesson_calendar($1,$2::date,$2::date+90)", [ids.coach, today])).rejects.toThrow('INVALID_RANGE')
  })
  it('marks attendance per student and messages parents only when switched on', async () => {
    await db.exec('reset role')
    const { today } = (await scalar("select (now() at time zone 'Asia/Tashkent')::date::text as today"))! as { today: string }
    const parents = (await scalar("select count(*)::int as n from public.student_access where student_id=$1 and role='parent' and revoked_at is null", [ids.student]))!.n as number
    expect(parents).toBeGreaterThan(0)
    await asActor()
    const slot = (await scalar('select id from public.group_schedules where coach_id=$1 and valid_to is null', [ids.coach]))!.id
    const lesson = (await scalar('select public.open_lesson($1,$2,$3) as id', [ids.coach, slot, today]))!.id
    expect((await scalar('select public.open_lesson($1,$2,$3) as id', [ids.coach, slot, today]))!.id).toBe(lesson)
    const mark = (status: string) => scalar('select public.mark_attendance($1,$2,$3::jsonb) as r', [ids.coach, lesson, JSON.stringify([{ student_id: ids.student, status }])]).then(row => row!.r)
    expect(await mark('absent')).toEqual({ saved: 1, notified: 0 })
    await db.query('select public.set_absence_notify($1,true)', [ids.coach])
    expect(await mark('present')).toEqual({ saved: 1, notified: 0 })
    expect(await mark('absent')).toEqual({ saved: 1, notified: parents })
    expect(await mark('absent')).toEqual({ saved: 1, notified: 0 })
    expect((await scalar("select count(*)::int as n from public.attendance where lesson_id=$1", [lesson]))!.n).toBe(1)
    const day = (await scalar('select public.lesson_calendar($1,$2::date,$2::date) as r', [ids.coach, today]))!.r as Record<string, unknown>[]
    expect(day).toHaveLength(1)
    expect(day[0]).toMatchObject({ id: lesson, marked_count: 1, absent_count: 1, present_count: 0 })
    const detail = (await scalar('select public.lesson_detail($1,$2) as r', [ids.coach, lesson]))!.r as { roster: { student_id: string; status: string }[] }
    expect(detail.roster).toEqual([expect.objectContaining({ student_id: ids.student, status: 'absent' })])
    expect((await db.query('select status from public.attendance_history where student_id=$1', [ids.student])).rows).toEqual([{ status: 'absent' }])
    // A linked parent sees the child's marks with lesson and group names, and
    // nothing of the coach's calendar beyond lessons where the child was marked.
    await asActor(ids.parent, ids.parentSession)
    expect((await db.query('select status,group_name from public.attendance_history where student_id=$1', [ids.student])).rows).toEqual([{ status: 'absent', group_name: 'Morning' }])
    expect((await db.query('select id from public.lessons')).rows).toEqual([{ id: lesson }])
    expect((await db.query('select name from public.groups')).rows).toEqual([{ name: 'Morning' }])
    expect((await db.query('select * from public.group_schedules')).rows).toHaveLength(0)
    await expect(db.query('select public.lesson_calendar($1,$2::date,$2::date)', [ids.coach, today])).rejects.toThrow('FORBIDDEN')
    await asActor()
    await expect(db.query('select public.mark_attendance($1,$2,$3::jsonb)', [ids.coach, lesson, JSON.stringify([{ student_id: ids.otherStudent, status: 'present' }])])).rejects.toThrow('FORBIDDEN')
    await expect(db.query('select public.lesson_detail($1,$2)', [ids.otherCoach, lesson])).rejects.toThrow('FORBIDDEN')
    await db.query('select public.set_absence_notify($1,false)', [ids.coach])
  })
  it('moves, cancels and adds lessons without double-counting the slot', async () => {
    await db.exec('reset role')
    const { today } = (await scalar("select (now() at time zone 'Asia/Tashkent')::date::text as today"))! as { today: string }
    await asActor()
    const slot = (await scalar('select id from public.group_schedules where coach_id=$1 and valid_to is null', [ids.coach]))!.id
    const lesson = (await scalar('select public.open_lesson($1,$2,$3) as id', [ids.coach, slot, today]))!.id
    await db.query("select public.update_lesson($1,$2,$3::jsonb)", [ids.coach, lesson, JSON.stringify({ lesson_date: today, starts_at: '17:00', ends_at: '18:00' })])
    const day = (await scalar('select public.lesson_calendar($1,$2::date,$2::date) as r', [ids.coach, today]))!.r as Record<string, unknown>[]
    expect(day).toEqual([expect.objectContaining({ id: lesson, starts_at: '17:00', moved: true })])
    await db.query("select public.update_lesson($1,$2,$3::jsonb)", [ids.coach, lesson, JSON.stringify({ cancelled: true, cancel_reason: 'Zal band' })])
    await expect(db.query('select public.mark_attendance($1,$2,$3::jsonb)', [ids.coach, lesson, JSON.stringify([{ student_id: ids.student, status: 'present' }])])).rejects.toThrow('LESSON_CANCELLED')
    // Cancelled lessons drop out of the student's attendance history.
    expect((await db.query('select * from public.attendance_history where student_id=$1', [ids.student])).rows).toHaveLength(0)
    await db.query("select public.update_lesson($1,$2,$3::jsonb)", [ids.coach, lesson, JSON.stringify({ cancelled: false })])
    expect((await scalar('select cancel_reason from public.lessons where id=$1', [lesson]))!.cancel_reason).toBeNull()
    const group = (await scalar('select id from public.groups where name=$1', ['Morning']))!.id
    const extra = { group_id: group, lesson_date: today, starts_at: '08:00', ends_at: '09:00' }
    const created = (await scalar('select public.create_lesson($1,$2,$3::jsonb) as r', [ids.coach, 'lesson-key-0001', JSON.stringify(extra)]))!.r
    expect((await scalar('select public.create_lesson($1,$2,$3::jsonb) as r', [ids.coach, 'lesson-key-0001', JSON.stringify(extra)]))!.r).toEqual(created)
    const after = (await scalar('select public.lesson_calendar($1,$2::date,$2::date) as r', [ids.coach, today]))!.r as { starts_at: string; extra: boolean }[]
    expect(after.map(item => [item.starts_at, item.extra])).toEqual([['08:00', true], ['17:00', false]])
    const future = (await scalar("select public.create_lesson($1,$2,$3::jsonb) as r", [ids.coach, 'lesson-key-0002', JSON.stringify({ ...extra, lesson_date: '2099-01-01' })]))!.r as { id: string }
    await expect(db.query('select public.mark_attendance($1,$2,$3::jsonb)', [ids.coach, future.id, JSON.stringify([{ student_id: ids.student, status: 'present' }])])).rejects.toThrow('LESSON_IN_FUTURE')
    // Removing the weekly slot keeps the lesson that already happened.
    await db.query('select public.set_group_schedule($1,$2,$3::jsonb)', [ids.coach, group, '[]'])
    expect((await scalar('select count(*)::int as n from public.group_schedules where coach_id=$1 and valid_to is null', [ids.coach]))!.n).toBe(0)
    expect((await scalar('select count(*)::int as n from public.lessons where id=$1', [lesson]))!.n).toBe(1)
  })
  it('rejects Realtime-only tokens and revoked sessions for business data', async () => {
    await asActor(ids.user, ids.session, 'realtime')
    expect((await db.query('select * from public.students')).rows).toHaveLength(0)
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'realtime-key-0001', { method: 'cash', allocations: [{ charge_id: ids.charge, amount_minor: '1' }] }])).rejects.toThrow('FORBIDDEN')
    await db.exec('reset role')
    await db.query('update private.telegram_sessions set revoked_at=now() where id=$1', [ids.session])
    await asActor()
    expect((await db.query('select * from public.students')).rows).toHaveLength(0)
  })
})
describe('simple sign-up and chat-only parent linking', () => {
  const coachUser = '10000000-0000-4000-8000-000000000071', coachSession = '50000000-0000-4000-8000-000000000071'
  it('creates a coach from a name only and edits fields one at a time', async () => {
    await db.exec('reset role')
    await db.query("insert into public.app_users(id,telegram_id,first_name,verified_at) values($1,7100,'Aziz',now())", [coachUser])
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values($1,$2,'s71','s71',now()+interval '1 hour',true)", [coachSession, coachUser])
    await asActor(coachUser, coachSession)
    const created = (await scalar('select public.save_profile($1::jsonb) as r', [{ full_name: 'Aziz Karimov' }]))!.r as Record<string, unknown>
    expect(created).toMatchObject({ full_name: 'Aziz Karimov', city: '', sport: '', timezone: 'Asia/Tashkent', monthly_price_minor: '0' })
    expect((await scalar('select count(*)::int as n from public.membership_plans where coach_id=$1', [created.id]))!.n).toBe(0)
    const edited = (await scalar('select public.save_profile($1::jsonb) as r', [{ city: 'Samarqand', sport: 'Kurash' }]))!.r
    expect(edited).toMatchObject({ full_name: 'Aziz Karimov', city: 'Samarqand', sport: 'Kurash' })
    await expect(db.query('select public.save_profile($1::jsonb)', [{ full_name: 'A' }])).rejects.toThrow()
    await db.exec('reset role')
  })
  it('links a parent who opens the invite after sharing their phone, and reports failures', async () => {
    await db.exec('reset role')
    await db.query("update public.students set parent_phone='+998907200000' where id=$1", [ids.student])
    await db.query("insert into private.invitations(coach_id,student_id,role,expected_phone,token_hash,expires_at,created_by) values($1,$2,'parent','+998907200000','invite-72',now()+interval '7 days',$3)", [ids.coach, ids.student, ids.user])
    const update = (id: number, phone: string | null, invite: string | null) => scalar('select public.apply_telegram_update($1,$2,$3,$4,$5,$6,$7) as r', [id, 7200, 'Malika', 7200, phone, true, invite]).then(row => row!.r as Record<string, unknown>)
    expect(await update(720, '+998907200000', null)).toEqual({ ok: true, verified: true })
    const linked = await update(721, null, 'invite-72')
    expect(linked).toMatchObject({ verified: true, invite: { ok: true, student_name: 'Ali', coach_name: expect.any(String) } })
    expect(await update(721, null, 'invite-72')).toEqual({ duplicate: true })
    // The same link again: already used, reported once, then forgotten.
    expect(await update(722, null, 'invite-72')).toMatchObject({ invite: { ok: false, code: 'INVALID_INVITE' } })
    expect(await update(723, null, null)).toEqual({ ok: true, verified: true })
    // A newcomer opening a link before sharing a phone is asked for it first.
    expect(await scalar('select public.apply_telegram_update($1,$2,$3,$4,$5,$6,$7) as r', [724, 7300, 'New', 7300, null, true, 'invite-72']).then(row => row!.r)).toEqual({ ok: true, verified: false })
    await db.query("update public.students set parent_phone='+998901111111' where id=$1", [ids.student])
  })
})
describe('archiving collections', () => {
  it('hides an archived collection from the dashboard count and its automatic reminders, and restores it', async () => {
    await db.exec('reset role')
    // Fresh coach session (earlier tests may have revoked the shared one).
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values('50000000-0000-4000-8000-000000000081',$1,'s81','s81',now()+interval '1 hour',true)", [ids.user])
    const actor = () => asActor(ids.user, '50000000-0000-4000-8000-000000000081')
    const col = (await scalar("insert into public.extra_collections(coach_id,title,kind,amount_minor,due_date,audience) values($1,'Turnir','tournament',5000,current_date-1,'{}'::jsonb) returning id", [ids.coach]))!.id as string
    const charge = (await scalar("insert into public.charges(coach_id,student_id,collection_id,kind,title,amount_minor,due_date) values($1,$2,$3,'collection','Turnir',5000,current_date-1) returning id", [ids.coach, ids.student, col]))!.id as string
    await db.query("insert into public.collection_members(coach_id,collection_id,student_id,charge_id) values($1,$2,$3,$4)", [ids.coach, col, ids.student, charge])
    const rule = (await scalar("insert into public.reminder_rules(coach_id,days_offset,local_time,template) values($1,0,'00:00','t') returning id", [ids.coach]))!.id
    const active = async () => { await actor(); const r = (await scalar('select public.dashboard_summary($1,current_date) as r', [ids.coach]))!.r as { active_collections: number }; await db.exec('reset role'); return r.active_collections }
    const queuedFor = async () => (await scalar("select count(*)::int as n from public.reminder_logs where charge_id=$1", [charge]))!.n as number
    const before = await active()

    await actor()
    expect((await scalar('select public.set_collection_archived($1,$2,true) as r', [ids.coach, col]))!.r).toMatchObject({ archived_at: expect.any(String) })
    await expect(db.query('select public.set_collection_archived($1,$2,true)', [ids.otherCoach, col])).rejects.toThrow('FORBIDDEN')
    await db.exec('reset role')
    expect(await active()).toBe(before - 1)
    await db.query('select private.scan_reminders()')
    expect(await queuedFor()).toBe(0)
    // The unpaid amount stays on the student's account.
    expect((await scalar('select balance_minor from public.charge_balances where id=$1', [charge]))!.balance_minor).toBe('5000')

    await actor()
    expect((await scalar('select public.set_collection_archived($1,$2,false) as r', [ids.coach, col]))!.r).toMatchObject({ archived_at: null })
    await db.exec('reset role')
    expect(await active()).toBe(before)
    await db.query('select private.scan_reminders()')
    expect(await queuedFor()).toBeGreaterThan(0)
    await db.query('delete from public.reminder_rules where id=$1', [rule])
  })
})
describe('student balance (prepaid credit)', () => {
  it('keeps overpayment as credit, pays months from it, refunds, writes off and survives reversal', async () => {
    await db.exec('reset role')
    const S = '30000000-0000-4000-8000-000000000082'
    const session = '50000000-0000-4000-8000-000000000082'
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values($1,$2,'s82','s82',now()+interval '1 hour',true)", [session, ids.user])
    await db.query("insert into public.students(id,coach_id,full_name,parent_phone) values($1,$2,'Credit','+998903333333')", [S, ids.coach])
    const plan = (await scalar("insert into public.membership_plans(coach_id,name,amount_minor) values($1,'Oylik',100000) returning id", [ids.coach]))!.id
    const actor = () => asActor(ids.user, session)
    const summary = async () => { await db.exec('reset role'); return (await scalar('select balance_minor,credit_minor,monthly_minor from public.student_summaries where id=$1', [S]))! }
    const bal = async (id: string) => { await db.exec('reset role'); return (await scalar('select balance_minor from public.charge_balances where id=$1', [id]))!.balance_minor }
    const pay = async (key: string, data: object) => { await actor(); return (await scalar('select public.record_payment($1,$2,$3::jsonb) as r', [ids.coach, key, data]))!.r as { id: string; amount_minor: string; credit_minor: string } }

    await actor()
    await scalar("select public.start_subscription($1,$2::jsonb)", [ids.coach, { student_id: S, plan_id: plan, amount_minor: '100000', starts_on: new Date().toISOString().slice(0, 10) }])
    expect(await summary()).toMatchObject({ balance_minor: '100000', credit_minor: '0', monthly_minor: '100000' })

    // Nothing to pay and no credit is not a payment; credit needs this coach's student.
    await actor()
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'credit-key-0000', { method: 'cash', allocations: [] }])).rejects.toThrow('INVALID_PAYMENT')
    await expect(db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'credit-key-0009', { method: 'cash', allocations: [], student_id: ids.otherStudent, credit_minor: '1' }])).rejects.toThrow('NOT_FOUND')

    // 3.5 months up front: the open month is paid at once, the rest stays.
    const big = await pay('credit-key-0001', { method: 'cash', allocations: [], student_id: S, credit_minor: '350000' })
    expect(big.amount_minor).toBe('350000')
    expect(await summary()).toMatchObject({ balance_minor: '0', credit_minor: '250000' })

    // Next month's charge appears 7 days ahead and is paid from credit straight away.
    await db.exec('reset role')
    await db.query("update public.subscriptions set starts_on=(current_date-interval '1 month'+interval '3 days')::date where student_id=$1", [S])
    await db.query('select private.generate_subscription_charges()')
    const month2 = (await scalar('select id from public.charges where student_id=$1 and period=1', [S]))!.id as string
    expect(await bal(month2)).toBe('0')
    expect(await summary()).toMatchObject({ balance_minor: '0', credit_minor: '150000' })

    // One-off collections are not paid automatically, only on request.
    const col = (await scalar("insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date) values($1,$2,'collection','Turnir',50000,current_date) returning id", [ids.coach, S]))!.id as string
    await db.query('select private.apply_credit($1,$2)', [ids.coach, S])
    expect(await bal(col)).toBe('50000')
    await actor()
    expect((await scalar('select public.pay_charge_from_credit($1,$2) as r', [ids.coach, col]))!.r).toMatchObject({ balance_minor: '0', paid_minor: '50000' })
    expect(await summary()).toMatchObject({ balance_minor: '0', credit_minor: '100000' })

    // Refund: never more than the credit; a refund charge is paid from credit at once.
    await actor()
    await expect(db.query('select public.refund_credit($1,$2,$3,$4::jsonb)', [ids.coach, S, 'refund-key-0001', { amount_minor: '100001', method: 'cash' }])).rejects.toThrow('INSUFFICIENT_CREDIT')
    const refund = (await scalar('select public.refund_credit($1,$2,$3,$4::jsonb) as r', [ids.coach, S, 'refund-key-0002', { amount_minor: '60000', method: 'cash' }]))!.r as { id: string; balance_minor: string; kind: string }
    expect(refund).toMatchObject({ kind: 'refund', balance_minor: '0' })
    expect(await summary()).toMatchObject({ balance_minor: '0', credit_minor: '40000' })

    // Write-off forgives what is left, once.
    await db.exec('reset role')
    const fee = (await scalar("insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date) values($1,$2,'collection','Forma',30000,current_date-2) returning id", [ids.coach, S]))!.id as string
    await actor()
    await expect(db.query('select public.write_off_charge($1,$2,$3)', [ids.otherCoach, fee, 'x'])).rejects.toThrow('FORBIDDEN')
    expect((await scalar('select public.write_off_charge($1,$2,$3) as r', [ids.coach, fee, 'Kechirildi']))!.r).toMatchObject({ balance_minor: '0', written_off_minor: '30000' })
    await expect(db.query('select public.write_off_charge($1,$2,$3)', [ids.coach, fee, 'x'])).rejects.toThrow('NOTHING_TO_WRITE_OFF')
    expect(await summary()).toMatchObject({ balance_minor: '0' })

    // Reversing the prepayment reopens everything it paid, including the refund.
    await actor()
    await scalar('select public.reverse_payment($1,$2,$3,$4)', [ids.coach, big.id, 'reverse-credit-01', 'Xato'])
    expect(await summary()).toMatchObject({ balance_minor: String(100000 + 100000 + 50000 + 60000), credit_minor: '0' })
    expect(await bal(refund.id)).toBe('60000')

    // New credit covers months and the refund first; the collection waits.
    const again = await pay('credit-key-0002', { method: 'card_transfer', allocations: [], student_id: S, credit_minor: '400000' })
    expect(await bal(col)).toBe('50000')
    expect(await summary()).toMatchObject({ balance_minor: '50000', credit_minor: '140000' })
    await db.exec('reset role')
    expect((await scalar('select credit_minor,titles from public.payment_summaries where id=$1', [again.id]))).toMatchObject({ credit_minor: '140000', titles: 'Oylik, Oylik' })

    // Explicit allocations plus extra: the extra lands on the balance.
    await pay('credit-key-0003', { method: 'cash', allocations: [{ charge_id: col, amount_minor: '50000' }], student_id: S, credit_minor: '10000' })
    expect(await summary()).toMatchObject({ balance_minor: '0', credit_minor: '150000' })
  })
})
describe('group places', () => {
  it('stores an optional 1–500 capacity without enforcing it', async () => {
    await db.exec('reset role')
    const g = (await scalar("insert into public.groups(coach_id,name,capacity) values($1,'Kichik',1) returning id", [ids.coach]))!.id
    await expect(db.query('update public.groups set capacity=0 where id=$1', [g])).rejects.toThrow()
    await expect(db.query('update public.groups set capacity=501 where id=$1', [g])).rejects.toThrow()
    await db.query('update public.groups set capacity=null where id=$1', [g])
    await db.query('update public.groups set capacity=1 where id=$1', [g])
    // Soft limit: a second member is still accepted.
    const s2 = (await scalar("insert into public.students(coach_id,full_name,parent_phone) values($1,'Ortiqcha','+998904444444') returning id", [ids.coach]))!.id
    await db.query('insert into public.group_members(coach_id,group_id,student_id) values($1,$2,$3),($1,$2,$4)', [ids.coach, g, ids.student, s2])
    expect((await scalar('select count(*)::int as n from public.group_members where group_id=$1', [g]))!.n).toBe(2)
  })
})
describe('student birth date', () => {
  it('is saved on create, shown in the summary and range-checked', async () => {
    await db.exec('reset role')
    const session = '50000000-0000-4000-8000-000000000083'
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values($1,$2,'s83','s83',now()+interval '1 hour',true)", [session, ids.user])
    await asActor(ids.user, session)
    const s = (await scalar('select public.create_student($1,$2,$3::jsonb) as r', [ids.coach, 'birth-key-0001', { full_name: 'Tug‘ilgan', parent_phone: '+998905555555', birth_date: '2014-03-05' }]))!.r as { id: string; birth_date: string }
    expect(s.birth_date).toBe('2014-03-05')
    expect((await scalar('select birth_date::text as d from public.student_summaries where id=$1', [s.id]))!.d).toBe('2014-03-05')
    await db.exec('reset role')
    await expect(db.query("update public.students set birth_date='1900-01-01' where id=$1", [s.id])).rejects.toThrow()
    await db.query('update public.students set birth_date=null where id=$1', [s.id])
  })
})
describe('student status: pause, stop, restart and time trained', () => {
  it('counts days, skips paused months, returns prepaid months to the balance', async () => {
    await db.exec('reset role')
    const session = '50000000-0000-4000-8000-000000000084'
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values($1,$2,'s84','s84',now()+interval '1 hour',true)", [session, ids.user])
    const actor = () => asActor(ids.user, session)
    const plan = (await scalar("insert into public.membership_plans(coach_id,name,amount_minor) values($1,'Status',100000) returning id", [ids.coach]))!.id
    const sum = async (id: string) => { await db.exec('reset role'); return (await scalar('select status,active_days,paused_days,credit_minor,stopped_reason,stopped_on::text as stopped_on,sex,joined_on::text as joined_on from public.student_summaries where id=$1', [id]))! }
    const day = async (offset: number) => (await scalar('select (current_date+$1::int)::text as d', [offset]))!.d as string

    // S: trained 200 days, paused for the last 20; months due during the pause are not billed.
    const S = (await scalar("insert into public.students(coach_id,full_name,parent_phone,sex,joined_on) values($1,'Pauza','+998906666666','female',current_date-200) returning id", [ids.coach]))!.id as string
    await actor()
    await scalar('select public.start_subscription($1,$2::jsonb)', [ids.coach, { student_id: S, plan_id: plan, amount_minor: '100000', starts_on: (await scalar("select (current_date+3-interval '4 months')::date::text as d"))!.d }])
    await expect(db.query('select public.resume_student($1,$2,current_date)', [ids.coach, S])).rejects.toThrow('INVALID_STATE')
    await expect(db.query('select public.pause_student($1,$2,current_date-201)', [ids.coach, S])).rejects.toThrow('INVALID_DATE')
    await scalar("select public.pause_student($1,$2,current_date-20,'Kasal')", [ids.coach, S])
    expect(await sum(S)).toMatchObject({ status: 'paused', active_days: 180, paused_days: 20, sex: 'female' })
    await db.query('select private.generate_subscription_charges()')
    const periods = (await db.query<{ period: number }>("select period from public.charges where student_id=$1 order by period", [S])).rows.map(r => r.period)
    expect(periods).toEqual([0, 1, 2, 3])
    expect((await scalar('select next_period from public.subscriptions where student_id=$1', [S]))!.next_period).toBe(5)

    // R: a prepaid month that falls in the pause goes back to the balance.
    await db.exec('reset role')
    const R = (await scalar("insert into public.students(coach_id,full_name,parent_phone,joined_on) values($1,'Qaytgan','+998907777777',current_date-30) returning id", [ids.coach]))!.id as string
    await actor()
    await scalar('select public.start_subscription($1,$2::jsonb)', [ids.coach, { student_id: R, plan_id: plan, amount_minor: '100000', starts_on: await day(3) }])
    await scalar('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'status-pay-0001', { method: 'cash', allocations: [], student_id: R, credit_minor: '100000' }])
    expect(await sum(R)).toMatchObject({ credit_minor: '0' })
    await actor()
    await scalar('select public.pause_student($1,$2,current_date)', [ids.coach, R])
    expect(await sum(R)).toMatchObject({ status: 'paused', credit_minor: '100000' })
    expect((await scalar("select balance_minor from public.charge_balances where student_id=$1 and kind='subscription'", [R]))!.balance_minor).toBe('0')

    // Resume, stop with a reason, restart: history and plan follow.
    await actor()
    await scalar('select public.resume_student($1,$2,current_date)', [ids.coach, R])
    await scalar("select public.stop_student($1,$2,current_date,'Ko‘chib ketdi')", [ids.coach, R])
    expect(await sum(R)).toMatchObject({ status: 'stopped', stopped_reason: 'Ko‘chib ketdi', stopped_on: await day(0) })
    expect((await scalar('select archived_at is not null as a from public.subscriptions where student_id=$1', [R]))!.a).toBe(true)
    await actor()
    await expect(db.query('select public.pause_student($1,$2,current_date)', [ids.coach, R])).rejects.toThrow('INVALID_STATE')
    await scalar('select public.restart_student($1,$2,current_date+1)', [ids.coach, R])
    expect(await sum(R)).toMatchObject({ status: 'active', stopped_reason: null })
    expect((await scalar('select archived_at is null as a,next_period from public.subscriptions where student_id=$1', [R]))!).toMatchObject({ a: true, next_period: 1 })
    expect((await db.query('select status from public.student_status_events where student_id=$1 order by on_date,created_at', [R])).rows.map(r => (r as { status: string }).status)).toEqual(['paused', 'active', 'stopped', 'active'])

    // Another coach can neither act nor read the history.
    await expect(db.query('select public.stop_student($1,$2,current_date)', [ids.otherCoach, R])).rejects.toThrow('FORBIDDEN')
    await asActor(ids.other)
    expect((await db.query('select id from public.student_status_events where student_id=$1', [R])).rows).toHaveLength(0)
  })
})
describe('dashboard paid count', () => {
  it('counts only this month’s monthly fees, not collections', async () => {
    await db.exec('reset role')
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values('50000000-0000-4000-8000-000000000091',$1,'s91','s91',now()+interval '1 hour',true)", [ids.user])
    const actor = () => asActor(ids.user, '50000000-0000-4000-8000-000000000091')
    const S = (await scalar("insert into public.students(coach_id,full_name,parent_phone) values($1,'Oylik test','+998900000099') returning id", [ids.coach]))!.id as string
    const summary = async () => { await actor(); const r = (await scalar('select public.dashboard_summary($1,current_date) as r', [ids.coach]))!.r as { billed_count: number; paid_count: number }; await db.exec('reset role'); return r }
    const before = await summary()
    const fee = (await scalar("insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date) values($1,$2,'subscription','Oylik',5000,date_trunc('month',current_date)::date) returning id", [ids.coach, S]))!.id as string
    // An unpaid tournament fee does not make the student "unpaid" for the month.
    await db.query("insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date) values($1,$2,'collection','Turnir',3000,current_date)", [ids.coach, S])
    expect(await summary()).toMatchObject({ billed_count: before.billed_count + 1, paid_count: before.paid_count })
    await actor()
    await db.query('select public.record_payment($1,$2,$3::jsonb)', [ids.coach, 'monthly-paid-1', JSON.stringify({ method: 'cash', allocations: [{ charge_id: fee, amount_minor: '5000' }] })])
    await db.exec('reset role')
    expect(await summary()).toMatchObject({ billed_count: before.billed_count + 1, paid_count: before.paid_count + 1 })
  })
  it('keeps the picked language over Telegram’s and returns it with each session', async () => {
    await db.exec('reset role')
    const boot = async (code: string | null, n: number) => (await scalar('select public.bootstrap_session($1,$2,$3,$4,$5,$6) as result', [555, 'Lang', `lang-${n}`, `lang-init-${n}`, Math.floor(Date.now() / 1000), code]))!.result as { user_id: string; language: string | null }
    const reads = async (code: string | null) => (await scalar('select public.touch_language($1,$2) as language', [555, code]))!.language
    const first = await boot('ru', 1)
    expect(first.language).toBeNull()
    expect(await reads(null)).toBe('ru')
    await db.query('select public.set_language($1,$2)', [first.user_id, 'en'])
    expect(await reads('ru')).toBe('en')
    expect((await boot(null, 2)).language).toBe('en')
    await expect(db.query('select public.set_language($1,$2)', [first.user_id, 'de'])).rejects.toThrow('INVALID_INPUT')
    expect((await scalar('select public.touch_language($1,$2) as language', [999999, null]))!.language).toBe('uz')
    for (const fn of ['set_language(uuid,text)', 'touch_language(bigint,text)']) {
      expect((await scalar(`select has_function_privilege('authenticated','public.${fn}','execute') as allowed`))!.allowed).toBe(false)
    }
  })
})

describe('closing and deleting an account', () => {
  const tenantTables = async () => (await db.query<{ t: string }>(
    "select c.table_schema||'.'||c.table_name as t from information_schema.columns c join information_schema.tables x using(table_schema,table_name) where x.table_type='BASE TABLE' and c.column_name='coach_id' and c.table_schema in ('public','private')")).rows.map(r => r.t)
  const rowsOf = async (coach: string) => {
    const left: Record<string, number> = {}
    for (const t of await tenantTables()) {
      const n = (await scalar(`select count(*)::int as n from ${t} where coach_id=$1`, [coach]))!.n as number
      if (n) left[t] = n
    }
    return left
  }
  const SESSION = '50000000-0000-4000-8000-0000000000a1'

  it('closing hides everything, keeps the data, and stops billing and reminders', async () => {
    await db.exec('reset role')
    await db.query("insert into private.telegram_connections(user_id,chat_id,phone,can_message,contact_verified_at) values($1,111,'+998901234500',true,now()) on conflict(user_id) do update set phone=excluded.phone,can_message=true", [ids.user])
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values($1,$2,'sa1','sa1',now()+interval '1 hour',true)", [SESSION, ids.user])
    await db.query('update public.student_access set revoked_at=null where coach_id=$1 and user_id=$2', [ids.coach, ids.parent])
    // Due yesterday and every day before it: would be billed and reminded.
    const S = (await scalar("insert into public.students(coach_id,full_name,parent_phone) values($1,'Yopiq hisob','+998900000098') returning id", [ids.coach]))!.id
    const P = (await scalar("insert into public.membership_plans(coach_id,name,amount_minor) values($1,'Yopiq reja',1000) returning id", [ids.coach]))!.id
    await db.query('insert into public.subscriptions(coach_id,student_id,plan_id,amount_minor,starts_on) values($1,$2,$3,1000,current_date-40)', [ids.coach, S, P])
    await db.query("insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date) values($1,$2,'subscription','Qarz',1000,current_date-3)", [ids.coach, S])
    await db.query("insert into public.reminder_rules(coach_id,days_offset,local_time,template,enabled) values($1,1,'00:00','x',true) on conflict do nothing", [ids.coach])
    const before = await rowsOf(ids.coach)

    await asActor(ids.other, ids.session)
    await expect(db.query('select public.close_account($1)', [ids.coach])).rejects.toThrow('FORBIDDEN')
    await asActor(ids.user, SESSION)
    await db.query('select public.close_account($1)', [ids.coach])
    expect((await db.query('select id from public.students')).rows).toHaveLength(0)
    await db.exec('reset role')

    const after = await rowsOf(ids.coach)
    expect(after).toEqual({ ...before, 'public.audit_logs': before['public.audit_logs'] + 1, 'public.coach_memberships': undefined })
    expect((await scalar('select count(*)::int as n from public.student_access where coach_id=$1 and revoked_at is null', [ids.coach]))!.n).toBe(0)
    expect((await scalar('select revoked_at is not null as r from private.telegram_sessions where id=$1', [SESSION]))!.r).toBe(true)
    await db.query('select private.scan_reminders()')
    const later = await rowsOf(ids.coach)
    expect(later['public.charges']).toBe(after['public.charges'])
    expect(later['public.reminder_logs']).toBe(after['public.reminder_logs'])
  })

  it('the same person signs up again with an empty account', async () => {
    const boot = async (n: number) => (await scalar('select public.bootstrap_session(111,$1,$2,$3,$4) as r', ['Coach', `re-${n}`, `re-${n}`, Math.floor(Date.now() / 1000)]))!.r as { session_id: string; status: string; contexts: { id: string }[] }
    expect(await boot(1)).toMatchObject({ status: 'contact_required', contexts: [] })
    await db.query("select public.apply_telegram_update(990001,111,'Coach',111,'+998901234500',true,null)")
    const again = await boot(2)
    expect(again).toMatchObject({ status: 'active', contexts: [] })
    await asActor(ids.user, again.session_id)
    const fresh = (await scalar("select public.save_profile('{\"full_name\":\"Coach Yangi\"}') as r"))!.r as { id: string }
    expect(fresh.id).not.toBe(ids.coach)
    expect((await db.query('select id from public.students')).rows).toHaveLength(0)
    await db.exec('reset role')
    expect((await boot(3)).contexts.map(c => c.id)).toEqual([fresh.id])
    expect((await scalar('select full_name from public.coaches where id=$1', [ids.coach]))!.full_name).not.toBe('Coach Yangi')
  })

  it('a coach who is also a parent elsewhere stays signed in as a parent', async () => {
    await db.query("insert into public.app_users(id,telegram_id,first_name,verified_at) values('10000000-0000-4000-8000-0000000000b1',771,'Both',now())")
    await db.query("insert into public.coaches(id,owner_id,full_name) values('20000000-0000-4000-8000-0000000000b1','10000000-0000-4000-8000-0000000000b1','Both')")
    await db.query("insert into public.coach_memberships(coach_id,user_id) values('20000000-0000-4000-8000-0000000000b1','10000000-0000-4000-8000-0000000000b1')")
    await db.query("insert into public.student_access(coach_id,student_id,user_id,role) values($1,$2,'10000000-0000-4000-8000-0000000000b1','parent')", [ids.otherCoach, ids.otherStudent])
    await db.query("insert into private.telegram_sessions(id,user_id,token_hash,init_hash,expires_at,active) values('50000000-0000-4000-8000-0000000000b1','10000000-0000-4000-8000-0000000000b1','sb1','sb1',now()+interval '1 hour',true)")
    await asActor('10000000-0000-4000-8000-0000000000b1', '50000000-0000-4000-8000-0000000000b1')
    await db.query("select public.close_account('20000000-0000-4000-8000-0000000000b1')")
    expect((await db.query('select id from public.students')).rows).toEqual([{ id: ids.otherStudent }])
    await db.exec('reset role')
  })

  it('the admin delete erases one person completely and nobody else', async () => {
    for (const fn of ['admin_find_account(bigint,text)', 'admin_delete_account(uuid,bigint)']) {
      for (const role of ['anon', 'authenticated']) {
        expect((await scalar(`select has_function_privilege('${role}','public.${fn}','execute') as allowed`))!.allowed).toBe(false)
      }
    }
    const found = (await scalar('select public.admin_find_account(111) as r'))!.r as { coaches: { id: string }[] }[]
    expect(found[0].coaches).toHaveLength(2)
    const mine = found[0].coaches.map(c => c.id)
    const other = await rowsOf(ids.otherCoach)
    await expect(db.query('select public.admin_delete_account($1,222)', [ids.user])).rejects.toThrow('NOT_FOUND')
    const result = (await scalar('select public.admin_delete_account($1,111) as r', [ids.user]))!.r as { coach_ids: string[] }
    expect(result.coach_ids.sort()).toEqual(mine.sort())
    for (const coach of mine) expect(await rowsOf(coach)).toEqual({})
    expect((await scalar('select count(*)::int as n from public.coaches where owner_id=$1', [ids.user]))!.n).toBe(0)
    expect((await scalar('select count(*)::int as n from public.app_users where id=$1', [ids.user]))!.n).toBe(0)
    expect((await scalar('select count(*)::int as n from public.app_users where id=$1', [ids.parent]))!.n).toBe(1)
    expect(await rowsOf(ids.otherCoach)).toEqual(other)
  })
})
