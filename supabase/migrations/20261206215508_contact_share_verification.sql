-- Contact-share is the sole coach verification: sharing the own contact with the
-- bot (private-chat identity check) activates the account. The redundant 6-digit
-- OTP step is removed; issue_otp/verify_otp are left in place but unused.

create or replace function private.session_json(p_session uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('user_id',u.id,'session_id',s.id,'first_name',u.first_name,'phone',c.phone,'expires_at',s.expires_at,
    'status',case when c.phone is not null and coalesce(c.can_message,false) then 'active' else 'contact_required' end,
    'contexts',coalesce((select jsonb_agg(to_jsonb(co)||jsonb_build_object('monthly_price_minor',co.monthly_price_minor::text)) from public.coaches co join public.coach_memberships m on m.coach_id=co.id where m.user_id=u.id),'[]'::jsonb))
  from private.telegram_sessions s join public.app_users u on u.id=s.user_id left join private.telegram_connections c on c.user_id=u.id where s.id=p_session
$$;

create or replace function public.apply_telegram_update(p_update bigint,p_telegram bigint,p_name text,p_chat bigint,p_phone text,p_can_message boolean,p_invite_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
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
  -- A verified own contact activates the account immediately (no OTP second factor).
  if p_phone is not null then
    update public.app_users set phone=p_phone,verified_at=now() where id=uid;
    update private.telegram_sessions set active=true where user_id=uid and revoked_at is null;
  end if;
  if p_invite_hash is not null then insert into private.pending_invites(user_id,token_hash) values(uid,p_invite_hash) on conflict(user_id) do update set token_hash=excluded.token_hash,created_at=now(); end if;
  select token_hash into pending from private.pending_invites where user_id=uid and created_at>now()-interval '7 days';
  if pending is not null and p_phone is not null then result:=private.redeem_invite(uid,pending); end if;
  return result;
end $$;
