-- Optional birth date on the student profile. Kept within a sane range so a
-- typo (year 1904 or 2104) is caught by the database too.
alter table public.students add column birth_date date check(birth_date between '1940-01-01' and '2100-01-01');

-- s.* is expanded when a view is created, so the summary is rebuilt to pick up
-- the new column.
drop view public.student_summaries;
create view public.student_summaries with(security_invoker=true) as
select s.*, coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id),0)::text as balance_minor,
  coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id and b.due_date<(now() at time zone co.timezone)::date),0)::text as overdue_minor,
  (select min(b.due_date) from public.charge_balances b where b.student_id=s.id and b.balance_minor::bigint>0) as next_due,
  (select string_agg(g.name,', ' order by g.name) from public.groups g join public.group_members m on m.group_id=g.id where m.student_id=s.id and g.archived_at is null) as group_name,
  (select p.name from public.membership_plans p join public.subscriptions su on su.plan_id=p.id where su.student_id=s.id and su.archived_at is null) as plan_name,
  case when exists(select 1 from public.student_access a where a.student_id=s.id and a.role='parent' and a.revoked_at is null) then 'linked' else 'unlinked' end as connection_status,
  case when exists(select 1 from public.student_access a where a.student_id=s.id and a.role='student' and a.revoked_at is null) then 'linked' else 'unlinked' end as student_status,
  (select max(p.received_at) from public.payments p where p.student_id=s.id and not exists(select 1 from public.payment_reversals r where r.payment_id=p.id)) as last_paid_at,
  -- Same as private.payment_credit, inline so RLS on payments applies to the reader.
  coalesce((select sum(p.amount_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.payment_id=p.id),0)) from public.payments p
    where p.student_id=s.id and not exists(select 1 from public.payment_reversals r where r.payment_id=p.id)),0)::text as credit_minor,
  (select su.amount_minor::text from public.subscriptions su where su.student_id=s.id and su.archived_at is null) as monthly_minor
from public.students s join public.coaches co on co.id=s.coach_id;
grant select on public.student_summaries to authenticated,service_role;

create or replace function public.create_student(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; student public.students;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'student',p_key,p_data); if old is not null then return old; end if;
  insert into public.students(coach_id,full_name,phone,parent_phone,parent_name,relationship,notes,birth_date)
    values(p_coach,p_data->>'full_name',p_data->>'phone',p_data->>'parent_phone',coalesce(p_data->>'parent_name',''),coalesce(p_data->>'relationship','guardian'),coalesce(p_data->>'notes',''),(p_data->>'birth_date')::date) returning * into student;
  if p_data->>'group_id' is not null then
    insert into public.group_members(coach_id,group_id,student_id) values(p_coach,(p_data->>'group_id')::uuid,student.id);
  end if;
  if p_data->>'plan_id' is not null then perform public.start_subscription(p_coach,jsonb_build_object('student_id',student.id,'plan_id',p_data->>'plan_id','amount_minor',p_data->>'amount_minor','starts_on',p_data->>'starts_on')); end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'student.created',student.id);
  return private.finish_request(p_coach,'student',p_key,to_jsonb(student));
end $$;
