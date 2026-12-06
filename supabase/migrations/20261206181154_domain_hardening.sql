create function public.update_subscription(p_coach uuid,p_id uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sub public.subscriptions;
begin
  perform private.require_coach(p_coach);
  select * into sub from public.subscriptions where id=p_id and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if sub.archived_at is not null then raise exception 'SUBSCRIPTION_ARCHIVED'; end if;
  if p_data ? 'plan_id' and not exists(select 1 from public.membership_plans where id=(p_data->>'plan_id')::uuid and coach_id=p_coach and archived_at is null) then raise exception 'NOT_FOUND'; end if;
  update public.subscriptions set amount_minor=coalesce((p_data->>'amount_minor')::bigint,amount_minor),plan_id=coalesce((p_data->>'plan_id')::uuid,plan_id),archived_at=case when (p_data->>'archive')::boolean then now() else null end where id=p_id returning * into sub;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'subscription.updated',p_id);
  perform private.notify_change(p_coach,sub.student_id);
  return to_jsonb(sub)||jsonb_build_object('amount_minor',sub.amount_minor::text);
end $$;
grant execute on function public.update_subscription(uuid,uuid,jsonb) to authenticated;
create view public.subscription_summaries with(security_invoker=true) as
select id,coach_id,student_id,plan_id,amount_minor::text as amount_minor,starts_on,archived_at from public.subscriptions;
grant select on public.subscription_summaries to authenticated,service_role;

create view public.debtors with(security_invoker=true) as
select s.id,s.coach_id,s.full_name,
  coalesce(sum(b.balance_minor::bigint) filter(where b.due_date<(now() at time zone co.timezone)::date),0)::text as overdue_minor,
  min(b.due_date) filter(where b.balance_minor::bigint>0) as next_due
from public.students s join public.coaches co on co.id=s.coach_id
left join public.charge_balances b on b.student_id=s.id
where s.archived_at is null
group by s.id,s.coach_id,s.full_name,co.timezone
having coalesce(sum(b.balance_minor::bigint) filter(where b.due_date<(now() at time zone co.timezone)::date),0)>0;
grant select on public.debtors to authenticated,service_role;

create function private.local_instant(p_local timestamp,p_zone text) returns timestamptz language plpgsql stable set search_path='' as $$
declare candidate timestamp:=p_local; instant timestamptz;
begin
  for i in 0..1440 loop
    instant:=candidate at time zone p_zone;
    if instant at time zone p_zone=candidate then return instant; end if;
    candidate:=candidate+interval '1 minute';
  end loop;
  raise exception 'INVALID_LOCAL_TIME';
end $$;

create function private.audit_roster_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(new.coach_id,private.api_actor(),tg_table_name||'.'||lower(tg_op),new.id);
  perform private.notify_change(new.coach_id,case when tg_table_name='students' then new.id else null end);
  return new;
end $$;
create trigger student_audit after update on public.students for each row execute function private.audit_roster_change();
create trigger group_audit after insert or update on public.groups for each row execute function private.audit_roster_change();
create trigger plan_audit after insert or update on public.membership_plans for each row execute function private.audit_roster_change();

-- Private tables remain inaccessible even if future grants are accidentally broadened.
do $$ declare item record; begin
  for item in select tablename from pg_tables where schemaname='private' loop
    execute format('alter table private.%I enable row level security',item.tablename);
  end loop;
end $$;
