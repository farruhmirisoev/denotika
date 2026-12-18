-- Closing and deleting accounts.
--
-- 1. close_account: a coach deletes their account in the app. Nothing is
--    erased: the coach row is archived, and the rows that give access to it
--    (membership, parents' access, open invitations) are switched off, so every
--    existing permission check already hides it. Billing and reminders stop.
--    The same person can sign up again later and starts with an empty account.
-- 2. admin_find_account / admin_delete_account: the real, permanent delete.
--    Service role only (scripts/delete-account.mjs), never reachable from the app.

alter table public.coaches add column archived_at timestamptz;
alter table public.coaches drop constraint coaches_owner_id_key;
create unique index coaches_open_owner on public.coaches(owner_id) where archived_at is null;
create index coaches_owner on public.coaches(owner_id);

create or replace function public.save_profile(p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.api_actor(); co public.coaches;
begin
  if actor is null then raise exception 'FORBIDDEN'; end if;
  if p_data ? 'timezone' and not exists(select 1 from pg_timezone_names where name=p_data->>'timezone') then raise exception 'INVALID_TIMEZONE'; end if;
  -- Update only the fields sent; NOT NULL is checked before ON CONFLICT, so
  -- an edit without a name cannot go through the insert path.
  update public.coaches set
    full_name=case when p_data ? 'full_name' then btrim(p_data->>'full_name') else full_name end,
    city=case when p_data ? 'city' then coalesce(btrim(p_data->>'city'),'') else city end,
    sport=case when p_data ? 'sport' then coalesce(btrim(p_data->>'sport'),'') else sport end,
    timezone=coalesce(p_data->>'timezone',timezone),
    monthly_price_minor=coalesce((p_data->>'monthly_price_minor')::bigint,monthly_price_minor)
  where owner_id=actor and archived_at is null returning * into co;
  if not found then
    insert into public.coaches(owner_id,full_name,city,sport,timezone,monthly_price_minor)
      values(actor,btrim(p_data->>'full_name'),coalesce(btrim(p_data->>'city'),''),coalesce(btrim(p_data->>'sport'),''),
        coalesce(p_data->>'timezone','Asia/Tashkent'),coalesce((p_data->>'monthly_price_minor')::bigint,0))
    returning * into co;
  end if;
  insert into public.coach_memberships(coach_id,user_id) values(co.id,actor) on conflict do nothing;
  if co.monthly_price_minor>0 and not exists(select 1 from public.membership_plans where coach_id=co.id) then
    insert into public.membership_plans(coach_id,name,amount_minor) values(co.id,'Oylik abonement',co.monthly_price_minor);
  end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(co.id,actor,'profile.saved',co.id);
  return to_jsonb(co)||jsonb_build_object('monthly_price_minor',co.monthly_price_minor::text);
end $$;

-- Closed accounts are not billed.
create or replace function private.generate_subscription_charges() returns integer language plpgsql security definer set search_path='' as $$
declare sub record; due date; n integer:=0; today date; added boolean;
begin
  for sub in select s.*,c.timezone,p.name,st.paused_on from public.subscriptions s join public.coaches c on c.id=s.coach_id join public.students st on st.id=s.student_id join public.membership_plans p on p.id=s.plan_id where s.archived_at is null and st.archived_at is null and c.archived_at is null for update of s skip locked loop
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

-- Closed accounts send no reminders.
create or replace function private.scan_reminders() returns integer language plpgsql security definer set search_path='' as $$
declare item record; n integer:=0;
begin
  perform private.generate_subscription_charges();
  for item in select c.id,r.id rule_id,r.template,private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone) as scheduled
    from public.charge_balances c join public.coaches co on co.id=c.coach_id join public.reminder_rules r on r.coach_id=c.coach_id and r.enabled
    where co.archived_at is null and c.balance_minor::bigint>0 and c.kind<>'refund' and (c.kind='subscription' or r.days_offset=0)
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

create function public.close_account(p_coach uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=private.require_coach(p_coach);
  update public.coaches set archived_at=now() where id=p_coach and owner_id=actor and archived_at is null;
  if not found then raise exception 'FORBIDDEN'; end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,actor,'account.closed',p_coach);
  -- Stamped with the same time as archived_at, so these can be told apart from
  -- access the coach had revoked earlier.
  update public.student_access set revoked_at=now() where coach_id=p_coach and revoked_at is null;
  update private.invitations set revoked_at=now() where coach_id=p_coach and revoked_at is null and consumed_at is null;
  delete from public.coach_memberships where coach_id=p_coach;
  -- Back to the first page, unless they still follow a child with another coach.
  if not exists(select 1 from public.student_access where user_id=actor and revoked_at is null) then
    update private.telegram_connections set phone=null,contact_verified_at=null,updated_at=now() where user_id=actor;
    update public.app_users set verified_at=null where id=actor;
    delete from private.pending_invites where user_id=actor;
    update private.telegram_sessions set revoked_at=now() where user_id=actor and revoked_at is null;
  end if;
end $$;

create function public.admin_find_account(p_telegram bigint default null,p_phone text default null) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id',u.id,'telegram_id',u.telegram_id::text,'first_name',u.first_name,'phone',u.phone,'created_at',u.created_at,
    'children',(select count(distinct a.student_id) from public.student_access a where a.user_id=u.id and a.revoked_at is null),
    'coaches',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'full_name',c.full_name,'archived_at',c.archived_at,
      'students',(select count(*) from public.students s where s.coach_id=c.id),
      'groups',(select count(*) from public.groups g where g.coach_id=c.id),
      'lessons',(select count(*) from public.lessons l where l.coach_id=c.id),
      'payments',(select count(*) from public.payments p where p.coach_id=c.id)) order by c.created_at) from public.coaches c where c.owner_id=u.id),'[]'::jsonb))),'[]'::jsonb)
  from public.app_users u where u.telegram_id=p_telegram or u.phone=p_phone
$$;

-- All or nothing. A table added later and not listed here makes the delete fail
-- on its foreign key instead of leaving rows behind. Photos are files, so the
-- script removes them using the returned coach ids.
create function public.admin_delete_account(p_user uuid,p_telegram bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare cs uuid[]; chat bigint;
begin
  perform 1 from public.app_users where id=p_user and telegram_id=p_telegram for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform 1 from public.coaches where owner_id=p_user for update;
  select coalesce(array_agg(id),'{}') into cs from public.coaches where owner_id=p_user;
  select chat_id into chat from private.telegram_connections where user_id=p_user;

  delete from public.reminder_logs where coach_id=any(cs);
  delete from public.collection_members where coach_id=any(cs);
  delete from public.payment_allocations where coach_id=any(cs);
  delete from public.payment_reversals where coach_id=any(cs);
  delete from public.payments where coach_id=any(cs);
  delete from public.charges where coach_id=any(cs);
  delete from public.subscriptions where coach_id=any(cs);
  delete from public.extra_collections where coach_id=any(cs);
  delete from public.attendance where coach_id=any(cs);
  delete from public.lessons where coach_id=any(cs);
  delete from public.group_schedules where coach_id=any(cs);
  delete from public.group_members where coach_id=any(cs);
  delete from public.student_status_events where coach_id=any(cs);
  delete from public.student_access where coach_id=any(cs);
  delete from private.invitations where coach_id=any(cs) or created_by=p_user;
  delete from public.guardians where coach_id=any(cs);
  delete from public.students where coach_id=any(cs);
  delete from public.groups where coach_id=any(cs);
  delete from public.membership_plans where coach_id=any(cs);
  delete from public.reminder_rules where coach_id=any(cs);
  delete from public.reminder_templates where coach_id=any(cs);
  delete from public.audit_logs where coach_id=any(cs);
  delete from private.idempotency_requests where coach_id=any(cs);
  delete from public.coach_memberships where coach_id=any(cs) or user_id=p_user;
  delete from public.coaches where id=any(cs);

  -- Traces at other coaches: their own records stay, the link to this person goes.
  update public.reminder_logs set recipient_id=null where recipient_id=p_user;
  update public.audit_logs set actor_id=null where actor_id=p_user;
  delete from public.student_access where user_id=p_user;
  delete from public.guardians where user_id=p_user;

  delete from private.pending_invites where user_id=p_user;
  delete from private.otp_challenges where user_id=p_user;
  delete from private.telegram_sessions where user_id=p_user;
  delete from private.telegram_connections where user_id=p_user;
  delete from private.rate_limits where key in ('bootstrap:'||p_telegram,'send:chat:'||chat)
    or key in (select prefix||c from unnest(cs) c,unnest(array['invite:','manual:']) prefix);
  delete from public.app_users where id=p_user;
  insert into public.audit_logs(action,metadata) values('account.deleted',jsonb_build_object('coaches',cardinality(cs)));
  return jsonb_build_object('coach_ids',to_jsonb(cs));
end $$;

revoke all on function public.close_account(uuid),public.admin_find_account(bigint,text),public.admin_delete_account(uuid,bigint) from public,anon,authenticated;
grant execute on function public.close_account(uuid) to authenticated;
grant execute on function public.admin_find_account(bigint,text),public.admin_delete_account(uuid,bigint) to service_role;
