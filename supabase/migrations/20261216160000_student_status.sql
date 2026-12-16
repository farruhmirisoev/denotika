-- Student profile: sex, real start date, and a status history (active /
-- paused / stopped) so the coach can see how long a student has trained.
--
-- Current status lives on the student row (paused_on, archived_at = stopped);
-- student_status_events keeps every change for the timeline and the time
-- trained. A pause stops monthly billing: months due during it are not
-- charged, and months already charged for that time are written off, with
-- any money on them returned to the student's balance.

alter table public.students
  add column sex text check(sex in ('male','female')),
  add column joined_on date,
  add column paused_on date,
  add column stopped_reason text check(length(stopped_reason)<=200);
update public.students set joined_on=created_at::date;
alter table public.students alter column joined_on set not null, alter column joined_on set default current_date,
  add constraint students_joined_range check(joined_on>='1970-01-01');

create table public.student_status_events (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null,
  status text not null check(status in ('active','paused','stopped')), on_date date not null,
  reason text not null default '' check(length(reason)<=200), actor_id uuid references public.app_users,
  created_at timestamptz not null default now(),
  foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create index student_status_events_student on public.student_status_events(coach_id,student_id,on_date);
alter table public.student_status_events enable row level security;
create policy status_event_read on public.student_status_events for select to authenticated using(private.can_coach(coach_id));
grant select on public.student_status_events to authenticated;
grant all on public.student_status_events to service_role;

-- Students archived before this change: record when they stopped.
insert into public.student_status_events(coach_id,student_id,status,on_date)
  select coach_id,id,'stopped',archived_at::date from public.students where archived_at is not null;

-- Days trained and days paused from the start date to p_today, walking the
-- status history. Time after a stop counts as neither.
create function private.student_days(p_student uuid,p_joined date,p_today date) returns table(active_days integer,paused_days integer)
language plpgsql stable security invoker set search_path='' as $$
declare ev record; state text:='active'; cursor_day date:=p_joined; a integer:=0; p integer:=0; upto date;
begin
  for ev in select status,on_date from public.student_status_events where student_id=p_student and on_date<=p_today order by on_date,created_at loop
    upto:=greatest(ev.on_date,cursor_day);
    if state='active' then a:=a+(upto-cursor_day); elsif state='paused' then p:=p+(upto-cursor_day); end if;
    state:=ev.status; cursor_day:=upto;
  end loop;
  if p_today>cursor_day then
    if state='active' then a:=a+(p_today-cursor_day); elsif state='paused' then p:=p+(p_today-cursor_day); end if;
  end if;
  return query select a,p;
end $$;

-- Security invoker: RLS on the history applies, so it reveals nothing the
-- reader could not already select.
grant execute on function private.student_days(uuid,date,date) to authenticated,service_role;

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
  (select su.amount_minor::text from public.subscriptions su where su.student_id=s.id and su.archived_at is null) as monthly_minor,
  case when s.archived_at is not null then 'stopped' when s.paused_on is not null then 'paused' else 'active' end as status,
  d.active_days, d.paused_days,
  (s.archived_at at time zone co.timezone)::date as stopped_on
from public.students s join public.coaches co on co.id=s.coach_id
  cross join lateral private.student_days(s.id,s.joined_on,(now() at time zone co.timezone)::date) d;
grant select on public.student_summaries to authenticated,service_role;

-- Monthly charges due on or after p_from that are not wanted any more (pause
-- or stop): money on them goes back to the balance, the rest is written off.
create function private.release_months(p_coach uuid,p_student uuid,p_from date) returns integer language plpgsql security definer set search_path='' as $$
declare c record; n integer:=0;
begin
  for c in select ch.id from public.charges ch where ch.coach_id=p_coach and ch.student_id=p_student and ch.kind='subscription' and ch.due_date>=p_from and ch.written_off_minor<ch.amount_minor for update loop
    insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata)
      select p_coach,private.api_actor(),'charge.released',c.id,jsonb_build_object('allocations',coalesce(jsonb_agg(jsonb_build_object('payment_id',a.payment_id,'amount_minor',a.amount_minor)),'[]'::jsonb))
      from public.payment_allocations a where a.charge_id=c.id;
    delete from public.payment_allocations where charge_id=c.id;
    update public.charges set written_off_minor=amount_minor,written_off_at=now() where id=c.id;
    n:=n+1;
  end loop;
  return n;
end $$;

create function private.local_today(p_coach uuid) returns date language sql stable security definer set search_path='' as $$
  select (now() at time zone timezone)::date from public.coaches where id=p_coach
$$;

create function public.pause_student(p_coach uuid,p_student uuid,p_from date,p_reason text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare st public.students;
begin
  perform private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if st.archived_at is not null or st.paused_on is not null then raise exception 'INVALID_STATE'; end if;
  if p_from<st.joined_on or p_from>private.local_today(p_coach)+60 then raise exception 'INVALID_DATE'; end if;
  update public.students set paused_on=p_from where id=p_student;
  insert into public.student_status_events(coach_id,student_id,status,on_date,reason,actor_id) values(p_coach,p_student,'paused',p_from,coalesce(p_reason,''),private.api_actor());
  perform private.release_months(p_coach,p_student,p_from);
  perform private.apply_credit(p_coach,p_student);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'student.paused',p_student,jsonb_build_object('from',p_from,'reason',p_reason));
  perform private.notify_change(p_coach,p_student);
  return (select to_jsonb(s) from public.student_summaries s where s.id=p_student);
end $$;

create function public.resume_student(p_coach uuid,p_student uuid,p_on date) returns jsonb language plpgsql security definer set search_path='' as $$
declare st public.students;
begin
  perform private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if st.paused_on is null or st.archived_at is not null then raise exception 'INVALID_STATE'; end if;
  if p_on<st.paused_on or p_on>private.local_today(p_coach)+60 then raise exception 'INVALID_DATE'; end if;
  update public.students set paused_on=null where id=p_student;
  insert into public.student_status_events(coach_id,student_id,status,on_date,actor_id) values(p_coach,p_student,'active',p_on,private.api_actor());
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'student.resumed',p_student,jsonb_build_object('on',p_on));
  perform private.notify_change(p_coach,p_student);
  return (select to_jsonb(s) from public.student_summaries s where s.id=p_student);
end $$;

-- Replaces archiving: records the date and reason, ends the subscription and
-- releases months after the stop date.
create function public.stop_student(p_coach uuid,p_student uuid,p_on date,p_reason text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare st public.students; tz text;
begin
  perform private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if st.archived_at is not null then raise exception 'INVALID_STATE'; end if;
  if p_on<st.joined_on or p_on>private.local_today(p_coach)+60 then raise exception 'INVALID_DATE'; end if;
  select timezone into tz from public.coaches where id=p_coach;
  update public.students set archived_at=(p_on::timestamp at time zone tz),paused_on=null,stopped_reason=nullif(btrim(coalesce(p_reason,'')),'') where id=p_student;
  update public.subscriptions set archived_at=coalesce(archived_at,now()) where student_id=p_student and coach_id=p_coach;
  insert into public.student_status_events(coach_id,student_id,status,on_date,reason,actor_id) values(p_coach,p_student,'stopped',p_on,coalesce(p_reason,''),private.api_actor());
  perform private.release_months(p_coach,p_student,p_on+1);
  perform private.apply_credit(p_coach,p_student);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'student.archived',p_student,jsonb_build_object('on',p_on,'reason',p_reason));
  perform private.notify_change(p_coach,p_student);
  return (select to_jsonb(s) from public.student_summaries s where s.id=p_student);
end $$;

-- Old entry point keeps working: stop today, no reason.
create or replace function public.archive_student(p_coach uuid,p_student uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  if exists(select 1 from public.students where id=p_student and coach_id=p_coach and archived_at is not null) then return; end if;
  perform public.stop_student(p_coach,p_student,greatest(private.local_today(p_coach),(select joined_on from public.students where id=p_student and coach_id=p_coach)),'');
end $$;

-- Back after a stop: the last plan restarts from the first due date on or
-- after p_on; missed months are never billed.
create function public.restart_student(p_coach uuid,p_student uuid,p_on date) returns jsonb language plpgsql security definer set search_path='' as $$
declare st public.students; sub public.subscriptions; n integer;
begin
  perform private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if st.archived_at is null then raise exception 'INVALID_STATE'; end if;
  if p_on<(st.archived_at at time zone (select timezone from public.coaches where id=p_coach))::date or p_on>private.local_today(p_coach)+60 then raise exception 'INVALID_DATE'; end if;
  update public.students set archived_at=null,stopped_reason=null,paused_on=null where id=p_student;
  insert into public.student_status_events(coach_id,student_id,status,on_date,actor_id) values(p_coach,p_student,'active',p_on,private.api_actor());
  select * into sub from public.subscriptions where student_id=p_student and coach_id=p_coach order by created_at desc limit 1;
  if found and not exists(select 1 from public.subscriptions where student_id=p_student and archived_at is null) then
    n:=0;
    while (sub.starts_on+make_interval(months=>n))::date<p_on loop n:=n+1; end loop;
    update public.subscriptions set archived_at=null,next_period=greatest(n,1) where id=sub.id;
  end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'student.restarted',p_student,jsonb_build_object('on',p_on));
  perform private.notify_change(p_coach,p_student);
  return (select to_jsonb(s) from public.student_summaries s where s.id=p_student);
end $$;

grant execute on function public.pause_student(uuid,uuid,date,text),public.resume_student(uuid,uuid,date),public.stop_student(uuid,uuid,date,text),public.restart_student(uuid,uuid,date) to authenticated;

create or replace function private.generate_subscription_charges() returns integer language plpgsql security definer set search_path='' as $$
declare sub record; due date; n integer:=0; today date; added boolean;
begin
  for sub in select s.*,c.timezone,p.name,st.paused_on from public.subscriptions s join public.coaches c on c.id=s.coach_id join public.students st on st.id=s.student_id join public.membership_plans p on p.id=s.plan_id where s.archived_at is null and st.archived_at is null for update of s skip locked loop
    today:=(now() at time zone sub.timezone)::date; added:=false;
    loop
      due:=(sub.starts_on+make_interval(months=>sub.next_period))::date;
      exit when due>today+7;
      -- Months that fall in a pause are skipped, not billed.
      if sub.paused_on is null or due<sub.paused_on then
        insert into public.charges(coach_id,student_id,subscription_id,period,kind,title,amount_minor,due_date) values(sub.coach_id,sub.student_id,sub.id,sub.next_period,'subscription',sub.name,sub.amount_minor,due) on conflict(subscription_id,period) do nothing;
      end if;
      sub.next_period:=sub.next_period+1; n:=n+1; added:=true;
      exit when n>=1000;
    end loop;
    update public.subscriptions set next_period=sub.next_period where id=sub.id;
    if added and private.apply_credit(sub.coach_id,sub.student_id)>0 then perform private.notify_change(sub.coach_id,sub.student_id); end if;
    exit when n>=1000;
  end loop;
  return n;
end $$;

-- Sex and start date on create (start defaults to the coach's today).
create or replace function public.create_student(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; student public.students;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'student',p_key,p_data); if old is not null then return old; end if;
  insert into public.students(coach_id,full_name,phone,parent_phone,parent_name,relationship,notes,birth_date,sex,joined_on)
    values(p_coach,p_data->>'full_name',p_data->>'phone',p_data->>'parent_phone',coalesce(p_data->>'parent_name',''),coalesce(p_data->>'relationship','guardian'),coalesce(p_data->>'notes',''),(p_data->>'birth_date')::date,p_data->>'sex',coalesce((p_data->>'joined_on')::date,private.local_today(p_coach))) returning * into student;
  if p_data->>'group_id' is not null then
    insert into public.group_members(coach_id,group_id,student_id) values(p_coach,(p_data->>'group_id')::uuid,student.id);
  end if;
  if p_data->>'plan_id' is not null then perform public.start_subscription(p_coach,jsonb_build_object('student_id',student.id,'plan_id',p_data->>'plan_id','amount_minor',p_data->>'amount_minor','starts_on',p_data->>'starts_on')); end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'student.created',student.id);
  return private.finish_request(p_coach,'student',p_key,to_jsonb(student));
end $$;
