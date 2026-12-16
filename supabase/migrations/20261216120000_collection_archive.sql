-- Archiving a collection (Yig‘im). An archived collection leaves the active
-- list and the dashboard count, and the bot stops sending its automatic
-- reminders. Charges cannot be cancelled, so any unpaid amount stays on the
-- student's account (the coach is told before archiving). Restoring brings
-- everything back as it was.

alter table public.extra_collections add column archived_at timestamptz;

create or replace view public.collection_summaries with(security_invoker=true) as
select c.id,c.coach_id,c.title,c.kind,c.amount_minor::text as amount_minor,c.due_date,c.created_at,
  count(b.id)::int as student_count,count(b.id) filter(where b.balance_minor::bigint=0)::int as paid_count,
  coalesce(sum(b.amount_minor::bigint),0)::text as total_minor,
  coalesce(sum(b.amount_minor::bigint-b.balance_minor::bigint),0)::text as collected_minor,
  c.archived_at
from public.extra_collections c left join public.charge_balances b on b.collection_id=c.id group by c.id;

create function public.set_collection_archived(p_coach uuid,p_collection uuid,p_archived boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare col public.extra_collections;
begin
  perform private.require_coach(p_coach);
  update public.extra_collections set archived_at=case when p_archived then coalesce(archived_at,now()) end
    where id=p_collection and coach_id=p_coach returning * into col;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),case when p_archived then 'collection.archived' else 'collection.restored' end,p_collection);
  perform private.notify_change(p_coach);
  return jsonb_build_object('id',col.id,'archived_at',col.archived_at);
end $$;
grant execute on function public.set_collection_archived(uuid,uuid,boolean) to authenticated;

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
    'active_collections',(select count(*) from public.collection_summaries where coach_id=p_coach and archived_at is null and total_minor::bigint>collected_minor::bigint)) into result
  from public.charge_balances where coach_id=p_coach;
  return result;
end $$;

create or replace function private.scan_reminders() returns integer language plpgsql security definer set search_path='' as $$
declare item record; n integer:=0;
begin
  perform private.generate_subscription_charges();
  for item in select c.id,r.id rule_id,r.template,private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone) as scheduled
    from public.charge_balances c join public.coaches co on co.id=c.coach_id join public.reminder_rules r on r.coach_id=c.coach_id and r.enabled
    where c.balance_minor::bigint>0 and (c.kind='subscription' or r.days_offset=0)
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
