create table public.subscriptions (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null, plan_id uuid not null,
  amount_minor bigint not null check(amount_minor>0), starts_on date not null, next_period integer not null default 1 check(next_period>=1),
  archived_at timestamptz, created_at timestamptz not null default now(), unique(coach_id,id),
  foreign key(coach_id,student_id) references public.students(coach_id,id),
  foreign key(coach_id,plan_id) references public.membership_plans(coach_id,id)
);
create unique index one_active_subscription on public.subscriptions(student_id) where archived_at is null;
create table public.extra_collections (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  title text not null, kind text not null check(kind in ('tournament','exam','other')),
  amount_minor bigint not null check(amount_minor>0), due_date date not null, audience jsonb not null,
  created_at timestamptz not null default now(), unique(coach_id,id)
);
create table public.charges (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null,
  subscription_id uuid, collection_id uuid, period integer, kind text not null check(kind in ('subscription','collection')),
  title text not null, amount_minor bigint not null check(amount_minor>0), due_date date not null,
  created_at timestamptz not null default now(), unique(coach_id,id), unique(subscription_id,period),
  foreign key(coach_id,student_id) references public.students(coach_id,id),
  foreign key(coach_id,subscription_id) references public.subscriptions(coach_id,id),
  foreign key(coach_id,collection_id) references public.extra_collections(coach_id,id)
);
create index charges_due on public.charges(coach_id,due_date,student_id);
create index charges_student on public.charges(coach_id,student_id);
create table public.collection_members (
  coach_id uuid not null, collection_id uuid not null, student_id uuid not null, charge_id uuid not null unique,
  primary key(collection_id,student_id), foreign key(coach_id,collection_id) references public.extra_collections(coach_id,id),
  foreign key(coach_id,student_id) references public.students(coach_id,id), foreign key(coach_id,charge_id) references public.charges(coach_id,id)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null,
  amount_minor bigint not null check(amount_minor>0), method text not null check(method in ('cash','card_transfer')),
  actor_id uuid not null references public.app_users, received_at timestamptz not null default now(), unique(coach_id,id),
  foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create index payments_month on public.payments(coach_id,received_at);
create table public.payment_allocations (
  coach_id uuid not null, payment_id uuid not null, charge_id uuid not null, amount_minor bigint not null check(amount_minor>0),
  primary key(payment_id,charge_id), foreign key(coach_id,payment_id) references public.payments(coach_id,id),
  foreign key(coach_id,charge_id) references public.charges(coach_id,id)
);
create index allocations_charge on public.payment_allocations(charge_id);
create table public.payment_reversals (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, payment_id uuid not null unique,
  actor_id uuid not null references public.app_users, reason text not null check(length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now(), foreign key(coach_id,payment_id) references public.payments(coach_id,id)
);

do $$ declare t text; begin
  foreach t in array array['subscriptions','charges','payments','collection_members'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy authorized_read on public.%I for select to authenticated using(private.can_student(coach_id,student_id))',t);
  end loop;
end $$;
alter table public.extra_collections enable row level security;
create policy collection_read on public.extra_collections for select to authenticated using(private.can_coach(coach_id) or exists(select 1 from public.collection_members m where m.collection_id=id and private.can_student(m.coach_id,m.student_id)));
alter table public.payment_allocations enable row level security;
create policy allocation_read on public.payment_allocations for select to authenticated using(exists(select 1 from public.charges c where c.id=charge_id and private.can_student(c.coach_id,c.student_id)));
alter table public.payment_reversals enable row level security;
create policy reversal_read on public.payment_reversals for select to authenticated using(exists(select 1 from public.payments p where p.id=payment_id and private.can_student(p.coach_id,p.student_id)));
grant select on public.subscriptions,public.charges,public.payments,public.payment_allocations,public.payment_reversals,public.extra_collections,public.collection_members to authenticated;
grant all on public.subscriptions,public.charges,public.payments,public.payment_allocations,public.payment_reversals,public.extra_collections,public.collection_members to service_role;

create view public.charge_balances with(security_invoker=true) as
select c.id,c.coach_id,c.student_id,c.subscription_id,c.collection_id,c.kind,c.title,c.due_date,c.amount_minor::text as amount_minor,
  (c.amount_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id)),0))::text as balance_minor,
  s.full_name
from public.charges c join public.students s on s.id=c.student_id;
create view public.student_summaries with(security_invoker=true) as
select s.*, coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id),0)::text as balance_minor,
  coalesce((select sum(b.balance_minor::bigint) from public.charge_balances b where b.student_id=s.id and b.due_date<(now() at time zone co.timezone)::date),0)::text as overdue_minor,
  (select min(b.due_date) from public.charge_balances b where b.student_id=s.id and b.balance_minor::bigint>0) as next_due,
  (select string_agg(g.name,', ' order by g.name) from public.groups g join public.group_members m on m.group_id=g.id where m.student_id=s.id and g.archived_at is null) as group_name,
  (select p.name from public.membership_plans p join public.subscriptions su on su.plan_id=p.id where su.student_id=s.id and su.archived_at is null) as plan_name,
  case when exists(select 1 from public.student_access a where a.student_id=s.id and a.role='parent' and a.revoked_at is null) then 'linked' else 'unlinked' end as connection_status
from public.students s join public.coaches co on co.id=s.coach_id;
create view public.payment_summaries with(security_invoker=true) as
select p.id,p.coach_id,p.student_id,p.amount_minor::text as amount_minor,p.method,p.received_at,s.full_name,r.created_at as reversed_at
from public.payments p join public.students s on s.id=p.student_id left join public.payment_reversals r on r.payment_id=p.id;
create view public.collection_summaries with(security_invoker=true) as
select c.id,c.coach_id,c.title,c.kind,c.amount_minor::text as amount_minor,c.due_date,c.created_at,
  count(b.id)::int as student_count,count(b.id) filter(where b.balance_minor::bigint=0)::int as paid_count,
  coalesce(sum(b.amount_minor::bigint),0)::text as total_minor,
  coalesce(sum(b.amount_minor::bigint-b.balance_minor::bigint),0)::text as collected_minor
from public.extra_collections c left join public.charge_balances b on b.collection_id=c.id group by c.id;
create view public.collection_payments with(security_invoker=true) as
select m.collection_id,m.student_id,a.payment_id,a.amount_minor::text as amount_minor,p.method,p.received_at,r.created_at as reversed_at
from public.collection_members m join public.payment_allocations a on a.charge_id=m.charge_id join public.payments p on p.id=a.payment_id left join public.payment_reversals r on r.payment_id=p.id;
create view public.coach_profiles with(security_invoker=true) as select id,owner_id,full_name,city,sport,timezone,monthly_price_minor::text as monthly_price_minor from public.coaches;
create view public.plan_summaries with(security_invoker=true) as select id,coach_id,name,amount_minor::text as amount_minor,archived_at from public.membership_plans;
grant select on public.charge_balances,public.student_summaries,public.payment_summaries,public.collection_summaries,public.collection_payments,public.coach_profiles,public.plan_summaries to authenticated,service_role;

create function public.record_payment(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; item jsonb; c public.charges; sid uuid; total bigint:=0; available bigint; amount bigint; payment uuid; result jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'payment',p_key,p_data); if old is not null then return old; end if;
  if p_data->>'method' not in ('cash','card_transfer') or jsonb_typeof(p_data->'allocations')<>'array' or jsonb_array_length(p_data->'allocations') not between 1 and 100 then raise exception 'INVALID_PAYMENT'; end if;
  if (select count(distinct x->>'charge_id') from jsonb_array_elements(p_data->'allocations') x)<>jsonb_array_length(p_data->'allocations') then raise exception 'DUPLICATE_CHARGE'; end if;
  for item in select value from jsonb_array_elements(p_data->'allocations') order by value->>'charge_id' loop
    if (item->>'amount_minor') !~ '^[1-9][0-9]*$' then raise exception 'INVALID_AMOUNT'; end if;
    amount:=(item->>'amount_minor')::bigint;
    select * into c from public.charges where id=(item->>'charge_id')::uuid and coach_id=p_coach for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    if sid is not null and sid<>c.student_id then raise exception 'MIXED_STUDENTS'; end if; sid:=c.student_id;
    select balance_minor::bigint into available from public.charge_balances where id=c.id;
    if amount>available then raise exception 'OVERPAYMENT'; end if;
    total:=total+amount;
  end loop;
  insert into public.payments(coach_id,student_id,amount_minor,method,actor_id) values(p_coach,sid,total,p_data->>'method',private.api_actor()) returning id into payment;
  insert into public.payment_allocations(coach_id,payment_id,charge_id,amount_minor)
    select p_coach,payment,(x->>'charge_id')::uuid,(x->>'amount_minor')::bigint from jsonb_array_elements(p_data->'allocations') x;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'payment.recorded',payment);
  perform private.notify_change(p_coach,sid);
  select to_jsonb(p)||jsonb_build_object('balances',(select jsonb_agg(jsonb_build_object('id',b.id,'balance_minor',b.balance_minor) order by b.id) from public.charge_balances b join public.payment_allocations a on a.charge_id=b.id where a.payment_id=payment)) into result from public.payment_summaries p where id=payment;
  return private.finish_request(p_coach,'payment',p_key,result);
end $$;
create function public.reverse_payment(p_coach uuid,p_payment uuid,p_key text,p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; pay public.payments; result jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'reversal',p_key,jsonb_build_object('payment',p_payment,'reason',p_reason)); if old is not null then return old; end if;
  select * into pay from public.payments where id=p_payment and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from public.payment_reversals where payment_id=p_payment) then raise exception 'ALREADY_REVERSED'; end if;
  perform c.id from public.charges c join public.payment_allocations a on a.charge_id=c.id where a.payment_id=p_payment order by c.id for update of c;
  insert into public.payment_reversals(coach_id,payment_id,actor_id,reason) values(p_coach,p_payment,private.api_actor(),p_reason);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'payment.reversed',p_payment,jsonb_build_object('reason',p_reason));
  perform private.notify_change(p_coach,pay.student_id);
  select to_jsonb(p)||jsonb_build_object('balances',(select jsonb_agg(jsonb_build_object('id',b.id,'balance_minor',b.balance_minor) order by b.id) from public.charge_balances b join public.payment_allocations a on a.charge_id=b.id where a.payment_id=p_payment)) into result from public.payment_summaries p where id=p_payment;
  return private.finish_request(p_coach,'reversal',p_key,result);
end $$;
create function public.start_subscription(p_coach uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sub public.subscriptions; plan public.membership_plans;
begin
  perform private.require_coach(p_coach);
  perform 1 from public.students where id=(p_data->>'student_id')::uuid and coach_id=p_coach and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into plan from public.membership_plans where id=(p_data->>'plan_id')::uuid and coach_id=p_coach and archived_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.subscriptions(coach_id,student_id,plan_id,amount_minor,starts_on) values(p_coach,(p_data->>'student_id')::uuid,plan.id,(p_data->>'amount_minor')::bigint,(p_data->>'starts_on')::date) returning * into sub;
  insert into public.charges(coach_id,student_id,subscription_id,period,kind,title,amount_minor,due_date) values(p_coach,sub.student_id,sub.id,0,'subscription',plan.name,sub.amount_minor,sub.starts_on);
  perform private.notify_change(p_coach,sub.student_id);
  return to_jsonb(sub)||jsonb_build_object('amount_minor',sub.amount_minor::text);
end $$;
create function public.create_student(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; student public.students;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'student',p_key,p_data); if old is not null then return old; end if;
  insert into public.students(coach_id,full_name,phone,parent_phone,parent_name,relationship,notes)
    values(p_coach,p_data->>'full_name',p_data->>'phone',p_data->>'parent_phone',coalesce(p_data->>'parent_name',''),coalesce(p_data->>'relationship','guardian'),coalesce(p_data->>'notes','')) returning * into student;
  if p_data->>'group_id' is not null then
    insert into public.group_members(coach_id,group_id,student_id) values(p_coach,(p_data->>'group_id')::uuid,student.id);
  end if;
  if p_data->>'plan_id' is not null then perform public.start_subscription(p_coach,jsonb_build_object('student_id',student.id,'plan_id',p_data->>'plan_id','amount_minor',p_data->>'amount_minor','starts_on',p_data->>'starts_on')); end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'student.created',student.id);
  return private.finish_request(p_coach,'student',p_key,to_jsonb(student));
end $$;
create function public.archive_student(p_coach uuid,p_student uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  update public.students set archived_at=coalesce(archived_at,now()) where id=p_student and coach_id=p_coach;
  if not found then raise exception 'NOT_FOUND'; end if;
  update public.subscriptions set archived_at=coalesce(archived_at,now()) where student_id=p_student and coach_id=p_coach;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'student.archived',p_student);
  perform private.notify_change(p_coach,p_student);
end $$;
create function public.replace_group_members(p_coach uuid,p_group uuid,p_students uuid[]) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  perform 1 from public.groups where id=p_group and coach_id=p_coach and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from unnest(p_students) as audience(student_id) where not exists(select 1 from public.students s where s.id=audience.student_id and s.coach_id=p_coach and s.archived_at is null)) then raise exception 'FORBIDDEN'; end if;
  delete from public.group_members where group_id=p_group and coach_id=p_coach;
  insert into public.group_members(coach_id,group_id,student_id) select p_coach,p_group,id from (select distinct unnest(p_students) id) x;
end $$;
create function public.dashboard_summary(p_coach uuid,p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tz text; today date; month_end date; collected numeric; reversed numeric; result jsonb;
begin
  perform private.require_coach(p_coach);
  select timezone into tz from public.coaches where id=p_coach; today:=(now() at time zone tz)::date;
  p_month:=date_trunc('month',p_month)::date; month_end:=(p_month+interval '1 month')::date;
  select coalesce(sum(amount_minor),0) into collected from public.payments where coach_id=p_coach and received_at>=p_month::timestamp at time zone tz and received_at<month_end::timestamp at time zone tz;
  select coalesce(sum(p.amount_minor),0) into reversed from public.payment_reversals r join public.payments p on p.id=r.payment_id where r.coach_id=p_coach and r.created_at>=p_month::timestamp at time zone tz and r.created_at<month_end::timestamp at time zone tz;
  select jsonb_build_object('collected_minor',(collected-reversed)::text,
    'expected_minor',coalesce(sum(balance_minor::bigint) filter(where due_date>=today and due_date>=p_month and due_date<month_end),0)::text,
    'debt_minor',coalesce(sum(balance_minor::bigint) filter(where due_date<today and due_date>=p_month and due_date<month_end),0)::text,
    'total_arrears_minor',coalesce(sum(balance_minor::bigint) filter(where due_date<today),0)::text,
    'debtor_count',count(distinct student_id) filter(where due_date<today and balance_minor::bigint>0),
    'student_count',(select count(*) from public.students where coach_id=p_coach and archived_at is null),
    'paid_count',(select count(*) from public.student_summaries where coach_id=p_coach and balance_minor::bigint=0 and archived_at is null),
    'active_collections',(select count(*) from public.collection_summaries where coach_id=p_coach and total_minor::bigint>collected_minor::bigint)) into result
  from public.charge_balances where coach_id=p_coach;
  return result;
end $$;
create function private.generate_subscription_charges() returns integer language plpgsql security definer set search_path='' as $$
declare sub record; due date; n integer:=0; today date;
begin
  for sub in select s.*,c.timezone,p.name from public.subscriptions s join public.coaches c on c.id=s.coach_id join public.students st on st.id=s.student_id join public.membership_plans p on p.id=s.plan_id where s.archived_at is null and st.archived_at is null for update of s skip locked loop
    today:=(now() at time zone sub.timezone)::date;
    loop
      due:=(sub.starts_on+make_interval(months=>sub.next_period))::date;
      exit when due>today+7;
      insert into public.charges(coach_id,student_id,subscription_id,period,kind,title,amount_minor,due_date) values(sub.coach_id,sub.student_id,sub.id,sub.next_period,'subscription',sub.name,sub.amount_minor,due) on conflict(subscription_id,period) do nothing;
      sub.next_period:=sub.next_period+1; n:=n+1;
      exit when n>=1000;
    end loop;
    update public.subscriptions set next_period=sub.next_period where id=sub.id;
    exit when n>=1000;
  end loop;
  return n;
end $$;
grant execute on function public.record_payment(uuid,text,jsonb),public.reverse_payment(uuid,uuid,text,text),public.start_subscription(uuid,jsonb),public.create_student(uuid,text,jsonb),public.archive_student(uuid,uuid),public.replace_group_members(uuid,uuid,uuid[]),public.dashboard_summary(uuid,date) to authenticated;
