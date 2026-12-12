-- Batch 2: fuller student profile (own Telegram, avatar photo) and a payments
-- ledger that can be filtered by period, method, group and name.

alter table public.students
  add column telegram text check (telegram ~ '^[A-Za-z][A-Za-z0-9_]{4,31}$'),
  add column avatar_path text check (length(avatar_path) <= 200);

-- s.* is expanded when a view is created, so the summary is rebuilt to pick up
-- the new columns. student_status mirrors connection_status for the student's
-- own Telegram link.
drop view public.student_summaries;
create view public.student_summaries with(security_invoker=true) as
select s.*, coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id),0)::text as balance_minor,
  coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id and b.due_date<(now() at time zone co.timezone)::date),0)::text as overdue_minor,
  (select min(b.due_date) from public.charge_balances b where b.student_id=s.id and b.balance_minor::bigint>0) as next_due,
  (select string_agg(g.name,', ' order by g.name) from public.groups g join public.group_members m on m.group_id=g.id where m.student_id=s.id and g.archived_at is null) as group_name,
  (select p.name from public.membership_plans p join public.subscriptions su on su.plan_id=p.id where su.student_id=s.id and su.archived_at is null) as plan_name,
  case when exists(select 1 from public.student_access a where a.student_id=s.id and a.role='parent' and a.revoked_at is null) then 'linked' else 'unlinked' end as connection_status,
  case when exists(select 1 from public.student_access a where a.student_id=s.id and a.role='student' and a.revoked_at is null) then 'linked' else 'unlinked' end as student_status,
  (select max(p.received_at) from public.payments p where p.student_id=s.id and not exists(select 1 from public.payment_reversals r where r.payment_id=p.id)) as last_paid_at
from public.students s join public.coaches co on co.id=s.coach_id;
grant select on public.student_summaries to authenticated,service_role;

-- Appended columns only (create or replace keeps the existing ones in place).
create or replace view public.payment_summaries with(security_invoker=true) as
select p.id,p.coach_id,p.student_id,p.amount_minor::text as amount_minor,p.method,p.received_at,s.full_name,r.created_at as reversed_at,
  r.reason as reversal_reason,
  (select string_agg(c.title,', ' order by c.due_date) from public.payment_allocations a join public.charges c on c.id=a.charge_id where a.payment_id=p.id) as titles,
  coalesce((select array_agg(m.group_id order by m.group_id) from public.group_members m join public.groups g on g.id=m.group_id where m.student_id=p.student_id and g.archived_at is null),'{}'::uuid[]) as group_ids
from public.payments p join public.students s on s.id=p.student_id left join public.payment_reversals r on r.payment_id=p.id;

create index payments_student_received on public.payments(coach_id,student_id,received_at desc);

-- Period totals for the payments tab. SECURITY INVOKER: RLS on the underlying
-- tables still applies, and can_coach() keeps parents out of coach totals.
create function public.payment_totals(p_coach uuid,p_from timestamptz default null,p_to timestamptz default null,p_method text default null,p_group uuid default null,p_q text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'total_minor',coalesce(sum(p.amount_minor::bigint) filter(where p.reversed_at is null),0)::text,
    'count',(count(*) filter(where p.reversed_at is null))::int,
    'cash_minor',coalesce(sum(p.amount_minor::bigint) filter(where p.reversed_at is null and p.method='cash'),0)::text,
    'card_minor',coalesce(sum(p.amount_minor::bigint) filter(where p.reversed_at is null and p.method='card_transfer'),0)::text,
    'reversed_count',(count(*) filter(where p.reversed_at is not null))::int)
  from public.payment_summaries p
  where private.can_coach(p_coach) and p.coach_id=p_coach
    and (p_from is null or p.received_at>=p_from) and (p_to is null or p.received_at<p_to)
    and (p_method is null or p.method=p_method) and (p_group is null or p_group=any(p.group_ids))
    and (p_q is null or p.full_name ilike '%'||p_q||'%')
$$;
grant execute on function public.payment_totals(uuid,timestamptz,timestamptz,text,uuid,text) to authenticated;

-- Private bucket for student photos. No storage.objects policies: only the api
-- function (service role) reads and writes it, after checking coach access,
-- and hands out short-lived signed URLs.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values('student-avatars','student-avatars',false,262144,array['image/webp','image/jpeg','image/png'])
    on conflict(id) do nothing;
  end if;
end $$;
