create extension if not exists pgmq;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
select pgmq.create('denotika_reminders');
revoke all on schema pgmq from public,anon,authenticated;
revoke all on all tables in schema pgmq from public,anon,authenticated;
revoke all on all functions in schema pgmq from public,anon,authenticated;

create function private.queue_reminder() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('queued','retrying') and new.queue_id is null then
    select pgmq.send('denotika_reminders',jsonb_build_object('id',new.id),greatest(0,ceil(extract(epoch from new.next_attempt_at-now())))::integer) into new.queue_id;
  end if;
  return new;
end $$;
create trigger queue_reminder before insert or update on public.reminder_logs for each row execute function private.queue_reminder();

create function public.claim_reminders() returns jsonb language plpgsql security definer set search_path='' as $$
declare message record; item public.reminder_logs; lease uuid; result jsonb:='[]';
begin
  for message in select * from pgmq.read('denotika_reminders',60,20) loop
    select * into item from public.reminder_logs where id=(message.message->>'id')::uuid for update;
    if not found or item.queue_id is distinct from message.msg_id or item.status not in ('queued','retrying','sending') then
      perform pgmq.delete('denotika_reminders',message.msg_id); continue;
    end if;
    if item.lease_until>now() then continue; end if;
    if item.status='sending' then
      update public.reminder_logs set status='unknown',reason='SEND_LEASE_EXPIRED',lease_id=null,lease_until=null where id=item.id;
      perform pgmq.delete('denotika_reminders',message.msg_id); continue;
    end if;
    lease:=gen_random_uuid();
    update public.reminder_logs set lease_id=lease,lease_until=now()+interval '60 seconds' where id=item.id;
    result:=result||jsonb_build_array(jsonb_build_object('id',item.id,'lease_id',lease));
  end loop;
  return result;
end $$;
create function public.finish_reminder(p_id uuid,p_lease uuid,p_status text,p_message bigint default null,p_delay integer default 1) returns void language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs;
begin
  select * into item from public.reminder_logs where id=p_id and lease_id=p_lease for update;
  if not found or item.status not in ('queued','retrying','sending') then return; end if;
  if p_status not in ('sent','retrying','failed','blocked','unlinked','skipped','unknown') then raise exception 'INVALID_STATUS'; end if;
  if p_status='sent' and (p_message is null or item.status<>'sending') then raise exception 'INVALID_STATUS'; end if;
  if p_status='retrying' and item.attempts>=5 then p_status:='failed'; end if;
  perform pgmq.delete('denotika_reminders',item.queue_id);
  update public.reminder_logs set status=p_status,queue_id=null,lease_id=null,lease_until=null,
    telegram_message_id=p_message,sent_at=case when p_status='sent' then now() end,
    next_attempt_at=now()+make_interval(secs=>greatest(1,least(coalesce(p_delay,1),86400))) where id=p_id;
  if p_status='blocked' then update private.telegram_connections set can_message=false where user_id=item.recipient_id; end if;
  perform private.notify_change(item.coach_id,item.student_id);
end $$;
grant execute on function public.claim_reminders(),public.finish_reminder(uuid,uuid,text,bigint,integer) to service_role;

create function private.realtime_allowed(p_topic text) returns boolean language sql stable security definer set search_path='' as $$
  select auth.jwt()->>'capability'='realtime' and exists(
    select 1 from private.telegram_sessions s where s.id=nullif(auth.jwt()->>'session_id','')::uuid
      and s.user_id=auth.uid() and s.active and s.revoked_at is null and s.expires_at>now()
      and p_topic='user:'||s.user_id||':session:'||s.id
  )
$$;
grant execute on function private.realtime_allowed(text) to authenticated;
create policy denotika_receive on realtime.messages for select to authenticated
  using(extension='broadcast' and private.realtime_allowed((select realtime.topic())));
create policy denotika_receive_guard on realtime.messages as restrictive for select to authenticated
  using(extension='broadcast' and private.realtime_allowed((select realtime.topic())));
create policy denotika_no_publish on realtime.messages as restrictive for insert to anon,authenticated with check(false);
create or replace function private.notify_change(p_coach uuid,p_student uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare session record;
begin
  for session in select s.id,s.user_id from private.telegram_sessions s where s.active and s.revoked_at is null and s.expires_at>now()
    and (exists(select 1 from public.coach_memberships m where m.coach_id=p_coach and m.user_id=s.user_id)
      or exists(select 1 from public.student_access a where a.coach_id=p_coach and (p_student is null or a.student_id=p_student) and a.user_id=s.user_id and a.revoked_at is null)) loop
    perform realtime.send('{"invalidate":true}'::jsonb,'invalidate','user:'||session.user_id||':session:'||session.id,true);
  end loop;
end $$;

create function private.invoke_reminder_worker() returns bigint language plpgsql security definer set search_path='' as $$
declare base_url text; worker_secret text; request_id bigint;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where name='denotika_project_url';
  select decrypted_secret into worker_secret from vault.decrypted_secrets where name='denotika_worker_secret';
  if base_url is null or worker_secret is null then return null; end if;
  select net.http_post(url:=base_url||'/functions/v1/reminder-worker',headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',worker_secret),body:='{}'::jsonb,timeout_milliseconds:=20000) into request_id;
  return request_id;
end $$;
select cron.schedule('denotika-scan','* * * * *','select private.scan_reminders()');
select cron.schedule('denotika-worker','10 seconds','select private.invoke_reminder_worker()');
-- pg_net temporarily holds decrypted request headers; untrusted roles cannot inspect them.
revoke all on all tables in schema net from public,anon,authenticated;
