-- The language each person reads: uz, ru or en.
-- language: what they picked themselves (null until they do).
-- telegram_language: their Telegram app's language when it is one of ours.

alter table public.app_users
  add column language text check (language in ('uz','ru','en')),
  add column telegram_language text check (telegram_language in ('uz','ru','en'));

create function private.user_language(p_user uuid) returns text language sql stable security definer set search_path='' as $$
  select coalesce((select coalesce(language,telegram_language) from public.app_users where id=p_user),'uz')
$$;

create or replace function private.session_json(p_session uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('user_id',u.id,'session_id',s.id,'first_name',u.first_name,'phone',c.phone,'expires_at',s.expires_at,'language',u.language,
    'status',case when c.phone is not null and coalesce(c.can_message,false) then 'active' else 'contact_required' end,
    'contexts',coalesce((select jsonb_agg(to_jsonb(co)||jsonb_build_object('monthly_price_minor',co.monthly_price_minor::text)) from public.coaches co join public.coach_memberships m on m.coach_id=co.id where m.user_id=u.id),'[]'::jsonb))
  from private.telegram_sessions s join public.app_users u on u.id=s.user_id left join private.telegram_connections c on c.user_id=u.id where s.id=p_session
$$;

-- The new argument has a default, so an api deployed before this keeps working.
drop function public.bootstrap_session(bigint,text,text,text,bigint);
create function public.bootstrap_session(p_telegram bigint,p_name text,p_token_hash text,p_init_hash text,p_auth_date bigint,p_language text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.app_users; session uuid;
begin
  if to_timestamp(p_auth_date)<now()-interval '1 hour' or to_timestamp(p_auth_date)>now()+interval '30 seconds' then raise exception 'TELEGRAM_AUTH_EXPIRED'; end if;
  if not private.take_limit('bootstrap:'||p_telegram,30,3600) then raise exception 'RATE_LIMITED'; end if;
  insert into public.app_users(telegram_id,first_name,telegram_language) values(p_telegram,left(p_name,120),p_language)
    on conflict(telegram_id) do update set first_name=excluded.first_name,telegram_language=coalesce(excluded.telegram_language,public.app_users.telegram_language) returning * into u;
  insert into private.telegram_sessions(user_id,token_hash,init_hash,active,expires_at) values(u.id,p_token_hash,p_init_hash,u.verified_at is not null,to_timestamp(p_auth_date)+interval '1 hour') returning id into session;
  return private.session_json(session);
end $$;

create function public.set_language(p_user uuid,p_language text) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_language is null or p_language not in ('uz','ru','en') then raise exception 'INVALID_INPUT'; end if;
  update public.app_users set language=p_language where id=p_user;
end $$;

-- For the bot: remember the sender's Telegram language, return the one to reply in.
create function public.touch_language(p_telegram bigint,p_language text) returns text language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
  update public.app_users set telegram_language=coalesce(p_language,telegram_language) where telegram_id=p_telegram returning id into uid;
  return private.user_language(uid);
end $$;

-- Same as before, plus the languages of the recipient and of the coach.
create or replace function public.prepare_reminder(p_id uuid,p_lease uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs; conn private.telegram_connections; info record; variables jsonb;
begin
  select * into item from public.reminder_logs where id=p_id and lease_id=p_lease and lease_until>now() for update;
  if not found or item.status not in ('queued','retrying') then return jsonb_build_object('ready',false,'status','skipped'); end if;
  if not exists(select 1 from public.student_access where student_id=item.student_id and coach_id=item.coach_id and user_id=item.recipient_id and role='parent' and revoked_at is null) then return jsonb_build_object('ready',false,'status','unlinked'); end if;
  select * into conn from private.telegram_connections where user_id=item.recipient_id;
  if not coalesce(conn.can_message,false) then return jsonb_build_object('ready',false,'status','blocked'); end if;
  if item.charge_id is null then
    -- Absence message: skip if the mark was corrected or the lesson cancelled meanwhile.
    select l.lesson_date,l.starts_at,g.name as group_name,s.full_name,c.full_name as coach_name into info
      from public.lessons l join public.groups g on g.id=l.group_id join public.coaches c on c.id=l.coach_id join public.students s on s.id=item.student_id
      where l.id=item.lesson_id and l.cancelled_at is null;
    if not found or not exists(select 1 from public.attendance where lesson_id=item.lesson_id and student_id=item.student_id and status='absent') then
      return jsonb_build_object('ready',false,'status','skipped');
    end if;
    variables:=jsonb_build_object('student_name',info.full_name,'coach_name',info.coach_name,'group_name',info.group_name,
      'lesson_date',info.lesson_date,'lesson_time',to_char(info.starts_at,'HH24:MI'));
  else
    select b.balance_minor,b.due_date,b.title,b.full_name,c.full_name coach_name into info from public.charge_balances b join public.coaches c on c.id=b.coach_id where b.id=item.charge_id;
    if info.balance_minor::bigint<=0 then return jsonb_build_object('ready',false,'status','skipped'); end if;
    variables:=jsonb_build_object('student_name',info.full_name,'amount_due',info.balance_minor,'due_date',info.due_date,'coach_name',info.coach_name,'event_name',info.title);
  end if;
  if item.attempts>=5 then return jsonb_build_object('ready',false,'status','failed'); end if;
  if not private.take_limit('send:global',20,1) or not private.take_limit('send:chat:'||conn.chat_id,1,1) then return jsonb_build_object('ready',false,'status','retrying','delay',1); end if;
  update public.reminder_logs set status='sending',attempts=attempts+1 where id=p_id;
  return jsonb_build_object('ready',true,'chat_id',conn.chat_id::text,'template',item.template,'attempt',item.attempts+1,'variables',variables,
    'language',private.user_language(item.recipient_id),'coach_language',(select private.user_language(owner_id) from public.coaches where id=item.coach_id));
end $$;

revoke all on function private.user_language(uuid) from public;
revoke all on function public.bootstrap_session(bigint,text,text,text,bigint,text),public.set_language(uuid,text),public.touch_language(bigint,text) from public,anon,authenticated;
grant execute on function public.bootstrap_session(bigint,text,text,text,bigint,text),public.set_language(uuid,text),public.touch_language(bigint,text) to service_role;
