create table public.reminder_rules (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  days_offset integer not null check(days_offset between -30 and 30), local_time time not null default '09:00',
  template text not null check(length(template) between 1 and 3000), enabled boolean not null default true,
  unique(coach_id,days_offset,local_time)
);
create table public.reminder_templates (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  name text not null, body text not null check(length(body) between 1 and 3000)
);
create table public.reminder_logs (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null, charge_id uuid not null,
  recipient_id uuid references public.app_users, dedup_key text not null unique, purpose text not null,
  template text not null, scheduled_at timestamptz not null default now(), next_attempt_at timestamptz not null default now(),
  status text not null check(status in ('queued','sending','sent','retrying','failed','blocked','unlinked','skipped','unknown')),
  attempts integer not null default 0 check(attempts between 0 and 5), queue_id bigint, lease_id uuid, lease_until timestamptz,
  telegram_message_id bigint, sent_at timestamptz, reason text, created_at timestamptz not null default now(),
  foreign key(coach_id,student_id) references public.students(coach_id,id), foreign key(coach_id,charge_id) references public.charges(coach_id,id)
);
create index reminder_history_coach on public.reminder_logs(coach_id,created_at desc);
create index reminder_pending on public.reminder_logs(next_attempt_at) where status in ('queued','retrying');
create index reminder_student on public.reminder_logs(student_id,recipient_id);
alter table public.reminder_logs enable row level security;
create policy reminder_history_read on public.reminder_logs for select to authenticated using(private.can_coach(coach_id));
do $$ declare t text; begin
  foreach t in array array['reminder_rules','reminder_templates'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy coach_read on public.%I for select to authenticated using(private.can_coach(coach_id))',t);
    execute format('create policy coach_insert on public.%I for insert to authenticated with check(private.can_coach(coach_id))',t);
    execute format('create policy coach_update on public.%I for update to authenticated using(private.can_coach(coach_id)) with check(private.can_coach(coach_id))',t);
  end loop;
end $$;
grant select on public.reminder_logs,public.reminder_rules,public.reminder_templates to authenticated;
grant insert,update on public.reminder_rules,public.reminder_templates to authenticated;
grant all on public.reminder_logs,public.reminder_rules,public.reminder_templates to service_role;
create view public.reminder_history with(security_invoker=true) as
select l.id,l.coach_id,l.student_id,l.charge_id,l.status,l.purpose,l.created_at,l.sent_at,l.reason,l.attempts,s.full_name as student_name,
  coalesce(nullif(s.parent_name,''),'Ota-ona') as recipient_label
from public.reminder_logs l join public.students s on s.id=l.student_id;
grant select on public.reminder_history to authenticated,service_role;

create function private.coach_defaults() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.reminder_rules(coach_id,days_offset,template)
    select new.id,offset_days,'Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. Hurmat bilan, {coach_name}.' from unnest(array[-3,0,3]) offset_days;
  return new;
end $$;
create trigger coach_defaults after insert on public.coaches for each row execute function private.coach_defaults();
create function private.enqueue_charge(p_charge uuid,p_purpose text,p_template text,p_dedup text,p_scheduled timestamptz default now()) returns integer language plpgsql security definer set search_path='' as $$
declare charge public.charges; recipient record; added integer:=0; changed integer; any_recipient boolean:=false; initial text;
begin
  select * into charge from public.charges where id=p_charge;
  if not found or not exists(select 1 from public.charge_balances where id=p_charge and balance_minor::bigint>0) then return 0; end if;
  for recipient in select a.user_id,c.can_message from public.student_access a left join private.telegram_connections c on c.user_id=a.user_id where a.student_id=charge.student_id and a.coach_id=charge.coach_id and a.role='parent' and a.revoked_at is null loop
    any_recipient:=true;
    initial:=case when p_scheduled<now()-interval '24 hours' then 'skipped' when coalesce(recipient.can_message,false) then 'queued' else 'unlinked' end;
    insert into public.reminder_logs(coach_id,student_id,charge_id,recipient_id,purpose,template,dedup_key,status,scheduled_at,reason)
    values(charge.coach_id,charge.student_id,charge.id,recipient.user_id,p_purpose,p_template,p_dedup||':'||recipient.user_id,initial,p_scheduled,case when initial='skipped' then 'SCHEDULE_TOO_OLD' end) on conflict(dedup_key) do nothing;
    get diagnostics changed = row_count; added:=added+changed;
  end loop;
  if not any_recipient then
    insert into public.reminder_logs(coach_id,student_id,charge_id,purpose,template,dedup_key,status,scheduled_at)
    values(charge.coach_id,charge.student_id,charge.id,p_purpose,p_template,p_dedup||':unlinked','unlinked',p_scheduled) on conflict(dedup_key) do nothing;
    get diagnostics changed = row_count; added:=added+changed;
  end if;
  return added;
end $$;
create function public.create_collection(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; collection public.extra_collections; selected uuid[]; sid uuid; charge uuid; result jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'collection',p_key,p_data); if old is not null then return old; end if;
  if p_data#>>'{audience,type}'='all' then
    select array_agg(id) into selected from public.students where coach_id=p_coach and archived_at is null;
  elsif p_data#>>'{audience,type}'='group' then
    if not exists(select 1 from public.groups where id=(p_data#>>'{audience,group_id}')::uuid and coach_id=p_coach and archived_at is null) then raise exception 'FORBIDDEN'; end if;
    select array_agg(s.id) into selected from public.students s join public.group_members m on m.student_id=s.id where m.group_id=(p_data#>>'{audience,group_id}')::uuid and s.coach_id=p_coach and s.archived_at is null;
  elsif p_data#>>'{audience,type}'='selected' then
    select array_agg(distinct value::uuid) into selected from jsonb_array_elements_text(p_data#>'{audience,student_ids}');
    if exists(select 1 from unnest(selected) as audience(student_id) where not exists(select 1 from public.students s where s.id=audience.student_id and s.coach_id=p_coach and s.archived_at is null)) then raise exception 'FORBIDDEN'; end if;
  else raise exception 'INVALID_AUDIENCE'; end if;
  if coalesce(array_length(selected,1),0)=0 then raise exception 'EMPTY_AUDIENCE'; end if;
  if array_length(selected,1)>500 then raise exception 'AUDIENCE_TOO_LARGE'; end if;
  insert into public.extra_collections(coach_id,title,kind,amount_minor,due_date,audience) values(p_coach,p_data->>'title',p_data->>'kind',(p_data->>'amount_minor')::bigint,(p_data->>'due_date')::date,p_data->'audience') returning * into collection;
  foreach sid in array selected loop
    insert into public.charges(coach_id,student_id,collection_id,kind,title,amount_minor,due_date) values(p_coach,sid,collection.id,'collection',collection.title,collection.amount_minor,collection.due_date) returning id into charge;
    insert into public.collection_members(coach_id,collection_id,student_id,charge_id) values(p_coach,collection.id,sid,charge);
    perform private.enqueue_charge(charge,'collection_created','{event_name}: {student_name} uchun {amount_due} so‘m. To‘lov muddati: {due_date}. {coach_name}.','collection:'||charge);
    perform private.notify_change(p_coach,sid);
  end loop;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'collection.created',collection.id);
  select to_jsonb(c) into result from public.collection_summaries c where id=collection.id;
  return private.finish_request(p_coach,'collection',p_key,result);
end $$;
create function public.manual_reminder(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; charge record; n integer:=0; template text;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'reminder',p_key,p_data); if old is not null then return old; end if;
  if not private.take_limit('manual:'||p_coach,100,3600) then raise exception 'RATE_LIMITED'; end if;
  if not exists(select 1 from public.students where coach_id=p_coach and id=(p_data->>'student_id')::uuid) then raise exception 'NOT_FOUND'; end if;
  template:=coalesce(p_data->>'message','Assalomu alaykum! {student_name} uchun {amount_due} so‘m to‘lov muddati: {due_date}. {coach_name}.');
  for charge in select id from public.charge_balances where coach_id=p_coach and student_id=(p_data->>'student_id')::uuid and balance_minor::bigint>0 and (p_data->>'charge_id' is null or id=(p_data->>'charge_id')::uuid) loop
    n:=n+private.enqueue_charge(charge.id,'manual',template,'manual:'||p_coach||':'||p_key||':'||charge.id);
  end loop;
  if n=0 then raise exception 'NOTHING_DUE'; end if;
  return private.finish_request(p_coach,'reminder',p_key,jsonb_build_object('queued',n));
end $$;
create function private.scan_reminders() returns integer language plpgsql security definer set search_path='' as $$
declare item record; n integer:=0;
begin
  perform private.generate_subscription_charges();
  for item in select c.id,r.id rule_id,r.template,private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone) as scheduled
    from public.charge_balances c join public.coaches co on co.id=c.coach_id join public.reminder_rules r on r.coach_id=c.coach_id and r.enabled
    where c.balance_minor::bigint>0 and (c.kind='subscription' or r.days_offset=0)
      and private.local_instant((c.due_date+r.days_offset)+r.local_time,co.timezone)<=now()
      and not exists(select 1 from public.reminder_logs l where l.charge_id=c.id and l.dedup_key like 'rule:'||r.id||':'||c.id||':%')
      and not (c.kind='collection' and exists(select 1 from public.reminder_logs l where l.charge_id=c.id and l.purpose='collection_created' and (l.created_at at time zone co.timezone)::date=(now() at time zone co.timezone)::date))
    order by scheduled desc limit 1000 loop
      n:=n+private.enqueue_charge(item.id,'scheduled',item.template,'rule:'||item.rule_id||':'||item.id,item.scheduled);
  end loop;
  return n;
end $$;
create function private.requeue_linked() returns trigger language plpgsql security definer set search_path='' as $$
declare item record;
begin
  if new.revoked_at is null and new.role='parent' then
    for item in select * from public.reminder_logs where student_id=new.student_id and coach_id=new.coach_id and status='unlinked' and created_at>now()-interval '24 hours' and (recipient_id is null or recipient_id=new.user_id) loop
      perform private.enqueue_charge(item.charge_id,item.purpose,item.template,'linked:'||item.id,item.scheduled_at);
      update public.reminder_logs set status='skipped',reason='RECIPIENT_LINKED' where id=item.id;
    end loop;
  end if;
  return new;
end $$;
create trigger access_notifications after insert or update on public.student_access for each row execute function private.requeue_linked();
create function private.student_contact_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.parent_phone is distinct from old.parent_phone then
    update public.student_access set revoked_at=now() where student_id=new.id and role='parent';
    update private.invitations set revoked_at=now() where student_id=new.id and role='parent';
  end if;
  if new.phone is distinct from old.phone then
    update public.student_access set revoked_at=now() where student_id=new.id and role='student';
    update private.invitations set revoked_at=now() where student_id=new.id and role='student';
  end if;
  return new;
end $$;
create trigger student_contact_changed before update of parent_phone,phone on public.students for each row execute function private.student_contact_changed();
create function public.prepare_reminder(p_id uuid,p_lease uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs; conn private.telegram_connections; info record;
begin
  select * into item from public.reminder_logs where id=p_id and lease_id=p_lease and lease_until>now() for update;
  if not found or item.status not in ('queued','retrying') then return jsonb_build_object('ready',false,'status','skipped'); end if;
  if not exists(select 1 from public.student_access where student_id=item.student_id and coach_id=item.coach_id and user_id=item.recipient_id and role='parent' and revoked_at is null) then return jsonb_build_object('ready',false,'status','unlinked'); end if;
  select * into conn from private.telegram_connections where user_id=item.recipient_id;
  if not coalesce(conn.can_message,false) then return jsonb_build_object('ready',false,'status','blocked'); end if;
  select b.balance_minor,b.due_date,b.title,b.full_name,c.full_name coach_name into info from public.charge_balances b join public.coaches c on c.id=b.coach_id where b.id=item.charge_id;
  if info.balance_minor::bigint<=0 then return jsonb_build_object('ready',false,'status','skipped'); end if;
  if item.attempts>=5 then return jsonb_build_object('ready',false,'status','failed'); end if;
  if not private.take_limit('send:global',20,1) or not private.take_limit('send:chat:'||conn.chat_id,1,1) then return jsonb_build_object('ready',false,'status','retrying','delay',1); end if;
  update public.reminder_logs set status='sending',attempts=attempts+1 where id=p_id;
  return jsonb_build_object('ready',true,'chat_id',conn.chat_id::text,'template',item.template,'attempt',item.attempts+1,
    'variables',jsonb_build_object('student_name',info.full_name,'amount_due',info.balance_minor,'due_date',info.due_date,'coach_name',info.coach_name,'event_name',info.title));
end $$;
create function public.resolve_reminder(p_coach uuid,p_id uuid,p_key text,p_action text) returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs; old jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'resolve',p_key,jsonb_build_object('id',p_id,'action',p_action)); if old is not null then return old; end if;
  select * into item from public.reminder_logs where id=p_id and coach_id=p_coach for update;
  if not found or item.status not in ('unknown','failed','blocked','unlinked') then raise exception 'INVALID_STATE'; end if;
  if p_action='retry' then
    perform private.enqueue_charge(item.charge_id,'manual_retry',item.template,'retry:'||item.id||':'||p_key);
  elsif p_action<>'dismiss' then raise exception 'INVALID_ACTION'; end if;
  update public.reminder_logs set status='skipped',reason=case when p_action='retry' then 'MANUAL_RETRY' else 'MANUALLY_DISMISSED' end where id=p_id;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'reminder.resolved',p_id,jsonb_build_object('action',p_action));
  return private.finish_request(p_coach,'resolve',p_key,jsonb_build_object('ok',true));
end $$;
grant execute on function public.create_collection(uuid,text,jsonb),public.manual_reminder(uuid,text,jsonb),public.resolve_reminder(uuid,uuid,text,text) to authenticated;
grant execute on function public.prepare_reminder(uuid,uuid) to service_role;
