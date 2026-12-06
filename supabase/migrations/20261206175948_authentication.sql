create function private.take_limit(p_key text,p_max integer,p_seconds integer) returns boolean language plpgsql security definer set search_path='' as $$
declare current_hits integer;
begin
  insert into private.rate_limits(key,window_start,hits) values(p_key,clock_timestamp(),1)
  on conflict(key) do update set hits=case when private.rate_limits.window_start<=clock_timestamp()-make_interval(secs=>p_seconds) then 1 else private.rate_limits.hits+1 end,
    window_start=case when private.rate_limits.window_start<=clock_timestamp()-make_interval(secs=>p_seconds) then clock_timestamp() else private.rate_limits.window_start end
  returning hits into current_hits;
  return current_hits<=p_max;
end $$;
create function private.session_json(p_session uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('user_id',u.id,'session_id',s.id,'first_name',u.first_name,'phone',c.phone,'expires_at',s.expires_at,
    'status',case when s.active then 'active' when c.phone is null or not coalesce(c.can_message,false) then 'contact_required' else 'otp_required' end,
    'contexts',coalesce((select jsonb_agg(to_jsonb(co)||jsonb_build_object('monthly_price_minor',co.monthly_price_minor::text)) from public.coaches co join public.coach_memberships m on m.coach_id=co.id where m.user_id=u.id),'[]'::jsonb))
  from private.telegram_sessions s join public.app_users u on u.id=s.user_id left join private.telegram_connections c on c.user_id=u.id where s.id=p_session
$$;
create function public.bootstrap_session(p_telegram bigint,p_name text,p_token_hash text,p_init_hash text,p_auth_date bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.app_users; session uuid;
begin
  if to_timestamp(p_auth_date)<now()-interval '1 hour' or to_timestamp(p_auth_date)>now()+interval '30 seconds' then raise exception 'TELEGRAM_AUTH_EXPIRED'; end if;
  if not private.take_limit('bootstrap:'||p_telegram,30,3600) then raise exception 'RATE_LIMITED'; end if;
  insert into public.app_users(telegram_id,first_name) values(p_telegram,left(p_name,120)) on conflict(telegram_id) do update set first_name=excluded.first_name returning * into u;
  insert into private.telegram_sessions(user_id,token_hash,init_hash,active,expires_at) values(u.id,p_token_hash,p_init_hash,u.verified_at is not null,to_timestamp(p_auth_date)+interval '1 hour') returning id into session;
  return private.session_json(session);
end $$;
create function public.session_context(p_token_hash text,p_init_hash text,p_telegram bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare sid uuid;
begin
  select s.id into sid from private.telegram_sessions s join public.app_users u on u.id=s.user_id where s.token_hash=p_token_hash and s.init_hash=p_init_hash and u.telegram_id=p_telegram and s.revoked_at is null and s.expires_at>now();
  if sid is null then raise exception 'SESSION_EXPIRED'; end if;
  return private.session_json(sid);
end $$;
create function public.logout_session(p_session uuid) returns void language sql security definer set search_path='' as $$
  update private.telegram_sessions set revoked_at=now() where id=p_session
$$;
create function public.issue_otp(p_session uuid,p_challenge uuid,p_phone text,p_hash text,p_ip_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.telegram_sessions; c private.telegram_connections;
begin
  select * into s from private.telegram_sessions where id=p_session and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'SESSION_EXPIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(s.user_id::text,0));
  select * into c from private.telegram_connections where user_id=s.user_id;
  if c.phone is null or c.phone<>p_phone or not c.can_message then raise exception 'CONTACT_REQUIRED'; end if;
  if exists(select 1 from private.otp_challenges where user_id=s.user_id and created_at>now()-interval '60 seconds') then raise exception 'RESEND_TOO_SOON'; end if;
  if not private.take_limit('otp:user:'||s.user_id,5,3600) or not private.take_limit('otp:ip:'||p_ip_hash,30,3600) then raise exception 'RATE_LIMITED'; end if;
  update private.otp_challenges set consumed_at=now() where user_id=s.user_id and consumed_at is null;
  insert into private.otp_challenges(id,session_id,user_id,phone,code_hash,expires_at) values(p_challenge,p_session,s.user_id,p_phone,p_hash,now()+interval '5 minutes');
  return jsonb_build_object('challenge_id',p_challenge,'chat_id',c.chat_id::text,'expires_in',300);
end $$;
create function public.verify_otp(p_session uuid,p_challenge uuid,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare challenge private.otp_challenges; s private.telegram_sessions;
begin
  select * into s from private.telegram_sessions where id=p_session and revoked_at is null and expires_at>now() for update;
  if not found then return jsonb_build_object('ok',false,'code','SESSION_EXPIRED'); end if;
  select * into challenge from private.otp_challenges where id=p_challenge and session_id=p_session for update;
  if not found or challenge.consumed_at is not null or challenge.expires_at<=now() or challenge.attempts>=5 then return jsonb_build_object('ok',false,'code','INVALID_OTP'); end if;
  update private.otp_challenges set attempts=attempts+1 where id=p_challenge;
  if challenge.code_hash<>p_hash or not exists(select 1 from private.telegram_connections where user_id=s.user_id and phone=challenge.phone and can_message) then
    return jsonb_build_object('ok',false,'code','INVALID_OTP');
  end if;
  update private.otp_challenges set consumed_at=now() where id=p_challenge;
  update public.app_users set phone=challenge.phone,verified_at=now() where id=s.user_id;
  update private.telegram_sessions set active=true where id=p_session;
  return jsonb_build_object('ok',true,'session',private.session_json(p_session));
end $$;
create function private.redeem_invite(p_user uuid,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare inv private.invitations; conn private.telegram_connections;
begin
  select * into inv from private.invitations where token_hash=p_hash for update;
  if not found or inv.consumed_at is not null or inv.revoked_at is not null or inv.expires_at<=now() then return jsonb_build_object('ok',false,'code','INVALID_INVITE'); end if;
  select * into conn from private.telegram_connections where user_id=p_user;
  if conn.phone is null or conn.phone<>inv.expected_phone or conn.contact_verified_at is null then return jsonb_build_object('ok',false,'code','PHONE_MISMATCH'); end if;
  if not exists(select 1 from public.students where id=inv.student_id and coach_id=inv.coach_id and archived_at is null and (case when inv.role='parent' then parent_phone else phone end)=inv.expected_phone) then return jsonb_build_object('ok',false,'code','INVITE_STALE'); end if;
  insert into public.student_access(coach_id,student_id,user_id,role) values(inv.coach_id,inv.student_id,p_user,inv.role) on conflict(coach_id,student_id,user_id,role) do update set revoked_at=null;
  if inv.role='parent' then insert into public.guardians(coach_id,user_id) values(inv.coach_id,p_user) on conflict do nothing; end if;
  update private.invitations set consumed_at=now() where id=inv.id;
  delete from private.pending_invites where user_id=p_user;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(inv.coach_id,p_user,'access.linked',inv.student_id);
  perform private.notify_change(inv.coach_id,inv.student_id);
  return jsonb_build_object('ok',true,'student_id',inv.student_id);
end $$;
create function public.apply_telegram_update(p_update bigint,p_telegram bigint,p_name text,p_chat bigint,p_phone text,p_can_message boolean,p_invite_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid; old_phone text; pending text; result jsonb:=jsonb_build_object('ok',true);
begin
  insert into private.webhook_updates(update_id) values(p_update) on conflict do nothing;
  if not found then return jsonb_build_object('duplicate',true); end if;
  if p_telegram<>p_chat then raise exception 'INVALID_CONTACT'; end if;
  insert into public.app_users(telegram_id,first_name) values(p_telegram,left(p_name,120)) on conflict(telegram_id) do update set first_name=excluded.first_name returning id into uid;
  select phone into old_phone from private.telegram_connections where user_id=uid;
  if p_phone is not null and old_phone is not null and p_phone<>old_phone then
    update public.app_users set verified_at=null,phone=null where id=uid;
    update private.telegram_sessions set revoked_at=now() where user_id=uid;
    update public.student_access set revoked_at=now() where user_id=uid;
    insert into public.audit_logs(actor_id,action) values(uid,'phone.changed');
  end if;
  insert into private.telegram_connections(user_id,chat_id,phone,can_message,contact_verified_at)
    values(uid,p_chat,p_phone,coalesce(p_can_message,false),case when p_phone is not null then now() end)
  on conflict(user_id) do update set phone=coalesce(excluded.phone,private.telegram_connections.phone),
    can_message=coalesce(p_can_message,private.telegram_connections.can_message),
    contact_verified_at=coalesce(excluded.contact_verified_at,private.telegram_connections.contact_verified_at),updated_at=now();
  if p_invite_hash is not null then insert into private.pending_invites(user_id,token_hash) values(uid,p_invite_hash) on conflict(user_id) do update set token_hash=excluded.token_hash,created_at=now(); end if;
  select token_hash into pending from private.pending_invites where user_id=uid and created_at>now()-interval '7 days';
  if pending is not null and p_phone is not null then result:=private.redeem_invite(uid,pending); end if;
  return result;
end $$;
create function public.save_profile(p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.api_actor(); co public.coaches;
begin
  if actor is null then raise exception 'FORBIDDEN'; end if;
  if not exists(select 1 from pg_timezone_names where name=p_data->>'timezone') then raise exception 'INVALID_TIMEZONE'; end if;
  insert into public.coaches(owner_id,full_name,city,sport,timezone,monthly_price_minor)
    values(actor,p_data->>'full_name',p_data->>'city',p_data->>'sport',p_data->>'timezone',(p_data->>'monthly_price_minor')::bigint)
  on conflict(owner_id) do update set full_name=excluded.full_name,city=excluded.city,sport=excluded.sport,timezone=excluded.timezone,monthly_price_minor=excluded.monthly_price_minor returning * into co;
  insert into public.coach_memberships(coach_id,user_id) values(co.id,actor) on conflict do nothing;
  if not exists(select 1 from public.membership_plans where coach_id=co.id) then insert into public.membership_plans(coach_id,name,amount_minor) values(co.id,'Oylik abonement',co.monthly_price_minor); end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(co.id,actor,'profile.saved',co.id);
  return to_jsonb(co)||jsonb_build_object('monthly_price_minor',co.monthly_price_minor::text);
end $$;
create function public.create_invitation(p_coach uuid,p_student uuid,p_role text,p_phone text,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare inv private.invitations;
begin
  perform private.require_coach(p_coach);
  if p_role not in ('parent','student') or not exists(select 1 from public.students where coach_id=p_coach and id=p_student and archived_at is null and (case when p_role='parent' then parent_phone else phone end)=p_phone) then raise exception 'PHONE_MISMATCH'; end if;
  if not private.take_limit('invite:'||p_coach,100,3600) then raise exception 'RATE_LIMITED'; end if;
  insert into private.invitations(coach_id,student_id,role,expected_phone,token_hash,expires_at,created_by) values(p_coach,p_student,p_role,p_phone,p_hash,now()+interval '7 days',private.api_actor()) returning * into inv;
  return jsonb_build_object('id',inv.id,'expires_at',inv.expires_at);
end $$;
create function public.redeem_invitation(p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if private.api_actor() is null then raise exception 'FORBIDDEN'; end if;
  return private.redeem_invite(private.api_actor(),p_hash);
end $$;
create function public.revoke_access(p_coach uuid,p_student uuid,p_user uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  update public.student_access set revoked_at=now() where coach_id=p_coach and student_id=p_student and user_id=p_user;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'access.revoked',p_student);
end $$;
create function public.revoke_invitation(p_coach uuid,p_invite uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  update private.invitations set revoked_at=now() where id=p_invite and coach_id=p_coach;
end $$;
create function public.unlink_telegram() returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.api_actor();
begin
  if actor is null then raise exception 'FORBIDDEN'; end if;
  update private.telegram_connections set can_message=false,contact_verified_at=null where user_id=actor;
  update public.app_users set verified_at=null where id=actor;
  update private.telegram_sessions set revoked_at=now() where user_id=actor;
  update public.student_access set revoked_at=now() where user_id=actor;
  insert into public.audit_logs(actor_id,action) values(actor,'telegram.unlinked');
end $$;

grant execute on function public.bootstrap_session(bigint,text,text,text,bigint),public.session_context(text,text,bigint),public.logout_session(uuid),public.issue_otp(uuid,uuid,text,text,text),public.verify_otp(uuid,uuid,text),public.apply_telegram_update(bigint,bigint,text,bigint,text,boolean,text) to service_role;
grant execute on function public.save_profile(jsonb),public.create_invitation(uuid,uuid,text,text,text),public.redeem_invitation(text),public.revoke_access(uuid,uuid,uuid),public.revoke_invitation(uuid,uuid),public.unlink_telegram() to authenticated;
