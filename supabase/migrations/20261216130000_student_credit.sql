-- Student balance: prepaid credit, automatic monthly payment from it, refunds
-- and write-offs.
--
-- Credit is not a separate number that can drift: it is the part of a
-- student's non-reversed payments not yet allocated to any charge. A payment
-- may now exceed the open charges; the rest stays on the payment as credit.
-- private.apply_credit() moves that credit onto unpaid monthly charges (and
-- refund charges) oldest first. It runs after every payment, reversal, new
-- subscription and each generated monthly charge, so a prepaid month is paid
-- the moment its charge appears (7 days before the due date).
--
-- A refund of credit is a charge of kind 'refund' paid from credit at once, so
-- the ledger stays one model: if the payment behind it is later reversed, the
-- refunded money shows up as debt again, which is the truth.
--
-- A write-off forgives a charge's remaining balance (charges still cannot be
-- deleted). charge_balances subtracts it.

alter table public.charges drop constraint charges_kind_check;
alter table public.charges add constraint charges_kind_check check(kind in ('subscription','collection','refund'));
alter table public.charges
  add column written_off_minor bigint not null default 0 check(written_off_minor>=0 and written_off_minor<=amount_minor),
  add column written_off_at timestamptz;

-- Appended column only; balance now also subtracts the written-off part.
create or replace view public.charge_balances with(security_invoker=true) as
select c.id,c.coach_id,c.student_id,c.subscription_id,c.collection_id,c.kind,c.title,c.due_date,c.amount_minor::text as amount_minor,
  (c.amount_minor-c.written_off_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id)),0))::text as balance_minor,
  s.full_name,
  c.written_off_minor::text as written_off_minor
from public.charges c join public.students s on s.id=c.student_id;

-- Unallocated part of each live payment.
create view private.payment_credit as
select p.id,p.coach_id,p.student_id,p.received_at,
  p.amount_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.payment_id=p.id),0) as credit_minor
from public.payments p where not exists(select 1 from public.payment_reversals r where r.payment_id=p.id);

create or replace view public.student_summaries with(security_invoker=true) as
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

create or replace view public.payment_summaries with(security_invoker=true) as
select p.id,p.coach_id,p.student_id,p.amount_minor::text as amount_minor,p.method,p.received_at,s.full_name,r.created_at as reversed_at,
  r.reason as reversal_reason,
  (select string_agg(c.title,', ' order by c.due_date) from public.payment_allocations a join public.charges c on c.id=a.charge_id where a.payment_id=p.id and c.kind<>'refund') as titles,
  coalesce((select array_agg(m.group_id order by m.group_id) from public.group_members m join public.groups g on g.id=m.group_id where m.student_id=p.student_id and g.archived_at is null),'{}'::uuid[]) as group_ids,
  (p.amount_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.payment_id=p.id),0))::text as credit_minor
from public.payments p join public.students s on s.id=p.student_id left join public.payment_reversals r on r.payment_id=p.id;

-- Written-off money is neither collected nor owed.
create or replace view public.collection_summaries with(security_invoker=true) as
select c.id,c.coach_id,c.title,c.kind,c.amount_minor::text as amount_minor,c.due_date,c.created_at,
  count(b.id)::int as student_count,count(b.id) filter(where b.balance_minor::bigint=0)::int as paid_count,
  coalesce(sum(b.amount_minor::bigint),0)::text as total_minor,
  coalesce(sum(b.amount_minor::bigint-b.balance_minor::bigint-b.written_off_minor::bigint),0)::text as collected_minor,
  c.archived_at,
  coalesce(sum(b.written_off_minor::bigint),0)::text as written_off_minor
from public.extra_collections c left join public.charge_balances b on b.collection_id=c.id group by c.id;

-- Moves up to p_max of the student's credit onto one charge, oldest payment
-- first. Returns the amount moved. Callers hold the student row lock.
create function private.allocate_credit(p_charge uuid,p_max bigint default null) returns bigint language plpgsql security definer set search_path='' as $$
declare c public.charges; want bigint; moved bigint:=0; pay record; part bigint;
begin
  select * into c from public.charges where id=p_charge for update;
  select balance_minor::bigint into want from public.charge_balances where id=p_charge;
  if p_max is not null then want:=least(want,p_max); end if;
  for pay in select id,credit_minor from private.payment_credit where coach_id=c.coach_id and student_id=c.student_id and credit_minor>0 order by received_at,id loop
    exit when want<=0;
    part:=least(want,pay.credit_minor);
    insert into public.payment_allocations(coach_id,payment_id,charge_id,amount_minor) values(c.coach_id,pay.id,c.id,part)
      on conflict(payment_id,charge_id) do update set amount_minor=public.payment_allocations.amount_minor+excluded.amount_minor;
    want:=want-part; moved:=moved+part;
  end loop;
  return moved;
end $$;

-- Pays unpaid monthly and refund charges from credit, oldest due first.
-- One-off collections are left alone: the coach pays those from credit by hand.
create function private.apply_credit(p_coach uuid,p_student uuid) returns bigint language plpgsql security definer set search_path='' as $$
declare ch record; moved bigint:=0;
begin
  perform 1 from public.students where id=p_student and coach_id=p_coach for update;
  if not exists(select 1 from private.payment_credit where coach_id=p_coach and student_id=p_student and credit_minor>0) then return 0; end if;
  for ch in select id from public.charge_balances where coach_id=p_coach and student_id=p_student and kind in ('subscription','refund') and balance_minor::bigint>0 order by due_date,id loop
    moved:=moved+private.allocate_credit(ch.id);
    exit when not exists(select 1 from private.payment_credit where coach_id=p_coach and student_id=p_student and credit_minor>0);
  end loop;
  return moved;
end $$;

-- allocations may now be empty and credit_minor (money kept on the balance)
-- may be added; anything left after the explicit allocations pays monthly debt
-- first, then stays as credit.
create or replace function public.record_payment(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; item jsonb; c public.charges; sid uuid; total bigint:=0; available bigint; amount bigint; extra bigint:=0; payment uuid; result jsonb; n integer;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'payment',p_key,p_data); if old is not null then return old; end if;
  n:=case when jsonb_typeof(p_data->'allocations')='array' then jsonb_array_length(p_data->'allocations') else -1 end;
  if p_data->>'method' not in ('cash','card_transfer') or n not between 0 and 100 then raise exception 'INVALID_PAYMENT'; end if;
  if p_data ? 'credit_minor' then
    if (p_data->>'credit_minor') !~ '^[1-9][0-9]{0,14}$' then raise exception 'INVALID_AMOUNT'; end if;
    extra:=(p_data->>'credit_minor')::bigint;
    select id into sid from public.students where id=(p_data->>'student_id')::uuid and coach_id=p_coach;
    if sid is null then raise exception 'NOT_FOUND'; end if;
  end if;
  if n=0 and extra=0 then raise exception 'INVALID_PAYMENT'; end if;
  if (select count(distinct x->>'charge_id') from jsonb_array_elements(p_data->'allocations') x)<>n then raise exception 'DUPLICATE_CHARGE'; end if;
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
  insert into public.payments(coach_id,student_id,amount_minor,method,actor_id) values(p_coach,sid,total+extra,p_data->>'method',private.api_actor()) returning id into payment;
  insert into public.payment_allocations(coach_id,payment_id,charge_id,amount_minor)
    select p_coach,payment,(x->>'charge_id')::uuid,(x->>'amount_minor')::bigint from jsonb_array_elements(p_data->'allocations') x;
  perform private.apply_credit(p_coach,sid);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'payment.recorded',payment);
  perform private.notify_change(p_coach,sid);
  select to_jsonb(p)||jsonb_build_object('balances',(select jsonb_agg(jsonb_build_object('id',b.id,'balance_minor',b.balance_minor) order by b.id) from public.charge_balances b join public.payment_allocations a on a.charge_id=b.id where a.payment_id=payment)) into result from public.payment_summaries p where id=payment;
  return private.finish_request(p_coach,'payment',p_key,result);
end $$;

-- After a reversal, other credit may cover the months it had paid.
create or replace function public.reverse_payment(p_coach uuid,p_payment uuid,p_key text,p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; pay public.payments; result jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'reversal',p_key,jsonb_build_object('payment',p_payment,'reason',p_reason)); if old is not null then return old; end if;
  select * into pay from public.payments where id=p_payment and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from public.payment_reversals where payment_id=p_payment) then raise exception 'ALREADY_REVERSED'; end if;
  perform c.id from public.charges c join public.payment_allocations a on a.charge_id=c.id where a.payment_id=p_payment order by c.id for update of c;
  insert into public.payment_reversals(coach_id,payment_id,actor_id,reason) values(p_coach,p_payment,private.api_actor(),p_reason);
  perform private.apply_credit(p_coach,pay.student_id);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'payment.reversed',p_payment,jsonb_build_object('reason',p_reason));
  perform private.notify_change(p_coach,pay.student_id);
  select to_jsonb(p)||jsonb_build_object('balances',(select jsonb_agg(jsonb_build_object('id',b.id,'balance_minor',b.balance_minor) order by b.id) from public.charge_balances b join public.payment_allocations a on a.charge_id=b.id where a.payment_id=p_payment)) into result from public.payment_summaries p where id=p_payment;
  return private.finish_request(p_coach,'reversal',p_key,result);
end $$;

create or replace function public.start_subscription(p_coach uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sub public.subscriptions; plan public.membership_plans;
begin
  perform private.require_coach(p_coach);
  perform 1 from public.students where id=(p_data->>'student_id')::uuid and coach_id=p_coach and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into plan from public.membership_plans where id=(p_data->>'plan_id')::uuid and coach_id=p_coach and archived_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.subscriptions(coach_id,student_id,plan_id,amount_minor,starts_on) values(p_coach,(p_data->>'student_id')::uuid,plan.id,(p_data->>'amount_minor')::bigint,(p_data->>'starts_on')::date) returning * into sub;
  insert into public.charges(coach_id,student_id,subscription_id,period,kind,title,amount_minor,due_date) values(p_coach,sub.student_id,sub.id,0,'subscription',plan.name,sub.amount_minor,sub.starts_on);
  perform private.apply_credit(p_coach,sub.student_id);
  perform private.notify_change(p_coach,sub.student_id);
  return to_jsonb(sub)||jsonb_build_object('amount_minor',sub.amount_minor::text);
end $$;

create or replace function private.generate_subscription_charges() returns integer language plpgsql security definer set search_path='' as $$
declare sub record; due date; n integer:=0; today date; added boolean;
begin
  for sub in select s.*,c.timezone,p.name from public.subscriptions s join public.coaches c on c.id=s.coach_id join public.students st on st.id=s.student_id join public.membership_plans p on p.id=s.plan_id where s.archived_at is null and st.archived_at is null for update of s skip locked loop
    today:=(now() at time zone sub.timezone)::date; added:=false;
    loop
      due:=(sub.starts_on+make_interval(months=>sub.next_period))::date;
      exit when due>today+7;
      insert into public.charges(coach_id,student_id,subscription_id,period,kind,title,amount_minor,due_date) values(sub.coach_id,sub.student_id,sub.id,sub.next_period,'subscription',sub.name,sub.amount_minor,due) on conflict(subscription_id,period) do nothing;
      sub.next_period:=sub.next_period+1; n:=n+1; added:=true;
      exit when n>=1000;
    end loop;
    update public.subscriptions set next_period=sub.next_period where id=sub.id;
    if added and private.apply_credit(sub.coach_id,sub.student_id)>0 then perform private.notify_change(sub.coach_id,sub.student_id); end if;
    exit when n>=1000;
  end loop;
  return n;
end $$;

-- Pays one charge (e.g. a collection) from the student's credit.
create function public.pay_charge_from_credit(p_coach uuid,p_charge uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.charges; moved bigint;
begin
  perform private.require_coach(p_coach);
  select * into c from public.charges where id=p_charge and coach_id=p_coach;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform 1 from public.students where id=c.student_id for update;
  moved:=private.allocate_credit(c.id);
  if moved=0 then raise exception 'NO_CREDIT'; end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'charge.paid_from_credit',c.id,jsonb_build_object('amount_minor',moved));
  perform private.notify_change(p_coach,c.student_id);
  return (select to_jsonb(b) from public.charge_balances b where b.id=c.id)||jsonb_build_object('paid_minor',moved::text);
end $$;

-- Gives credit back to the parent (e.g. the student left).
create function public.refund_credit(p_coach uuid,p_student uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; amount bigint; credit bigint; charge uuid; result jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'refund',p_key,p_data||jsonb_build_object('student',p_student)); if old is not null then return old; end if;
  if p_data->>'method' not in ('cash','card_transfer') or (p_data->>'amount_minor') !~ '^[1-9][0-9]{0,14}$' then raise exception 'INVALID_AMOUNT'; end if;
  amount:=(p_data->>'amount_minor')::bigint;
  perform 1 from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select coalesce(sum(credit_minor),0) into credit from private.payment_credit where coach_id=p_coach and student_id=p_student;
  if amount>credit then raise exception 'INSUFFICIENT_CREDIT'; end if;
  insert into public.charges(coach_id,student_id,kind,title,amount_minor,due_date)
    values(p_coach,p_student,'refund',case when p_data->>'method'='cash' then 'Pul qaytarildi · naqd' else 'Pul qaytarildi · karta' end,amount,(now() at time zone (select timezone from public.coaches where id=p_coach))::date)
    returning id into charge;
  perform private.allocate_credit(charge);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'credit.refunded',charge,jsonb_build_object('amount_minor',amount,'method',p_data->>'method'));
  perform private.notify_change(p_coach,p_student);
  select to_jsonb(b) into result from public.charge_balances b where b.id=charge;
  return private.finish_request(p_coach,'refund',p_key,result);
end $$;

-- Forgives what is left of a charge. Not undoable from the app.
create function public.write_off_charge(p_coach uuid,p_charge uuid,p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.charges; left_minor bigint;
begin
  perform private.require_coach(p_coach);
  select * into c from public.charges where id=p_charge and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if c.kind='refund' then raise exception 'INVALID_INPUT'; end if;
  select balance_minor::bigint into left_minor from public.charge_balances where id=c.id;
  if left_minor<=0 then raise exception 'NOTHING_TO_WRITE_OFF'; end if;
  update public.charges set written_off_minor=written_off_minor+left_minor,written_off_at=now() where id=c.id;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'charge.written_off',c.id,jsonb_build_object('amount_minor',left_minor,'reason',p_reason));
  perform private.notify_change(p_coach,c.student_id);
  return (select to_jsonb(b) from public.charge_balances b where b.id=c.id);
end $$;

grant execute on function public.pay_charge_from_credit(uuid,uuid),public.refund_credit(uuid,uuid,text,jsonb),public.write_off_charge(uuid,uuid,text) to authenticated;
revoke all on function private.allocate_credit(uuid,bigint),private.apply_credit(uuid,uuid) from public;

-- A collection is active while someone still owes on it.
create or replace function public.dashboard_summary(p_coach uuid,p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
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
    'active_collections',(select count(*) from public.collection_summaries where coach_id=p_coach and archived_at is null and total_minor::bigint>collected_minor::bigint+written_off_minor::bigint)) into result
  from public.charge_balances where coach_id=p_coach;
  return result;
end $$;

-- Refund charges are internal bookkeeping: the bot never chases them.
create or replace function private.scan_reminders() returns integer language plpgsql security definer set search_path='' as $$
declare item record; n integer:=0;
begin
  perform private.generate_subscription_charges();
  for item in select c.id,r.id rule_id,r.template,private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone) as scheduled
    from public.charge_balances c join public.coaches co on co.id=c.coach_id join public.reminder_rules r on r.coach_id=c.coach_id and r.enabled
    where c.balance_minor::bigint>0 and c.kind<>'refund' and (c.kind='subscription' or r.days_offset=0)
      and private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone)<=now()
      and not exists(select 1 from public.reminder_logs l where l.charge_id=c.id and l.dedup_key like 'rule:'||r.id||':'||c.id||':%')
      and not (c.kind='collection' and exists(select 1 from public.reminder_logs l where l.charge_id=c.id and l.purpose='collection_created' and (l.created_at at time zone co.timezone)::date=(now() at time zone co.timezone)::date))
      -- Archived collections are closed: the bot no longer chases them.
      and not (c.kind='collection' and exists(select 1 from public.extra_collections x where x.id=c.collection_id and x.archived_at is not null))
    order by scheduled desc limit 1000 loop
      n:=n+private.enqueue_charge(item.id,'scheduled',item.template,'rule:'||item.rule_id||':'||item.id,item.scheduled);
  end loop;
  return n;
end $$;
