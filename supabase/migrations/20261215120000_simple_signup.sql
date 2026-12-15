-- Simple sign-up and chat-only parent linking.
--
-- 1. A coach starts with a name only. City and sport are optional profile
--    details; the monthly price is no longer asked (plans hold prices), so it
--    defaults to 0 and no starter plan is created unless a price is given.
-- 2. save_profile updates only the fields it is sent, so the profile editor
--    can change the name without touching anything else.
-- 3. A parent who already shared their phone and then opens an invite link is
--    linked straight away. The webhook result says what happened so the bot
--    can confirm it in the chat; a failed invite is dropped so the same error
--    is not repeated on every later message.

alter table public.coaches alter column city set default '', alter column sport set default '',
  alter column monthly_price_minor set default 0;
alter table public.coaches drop constraint coaches_monthly_price_minor_check,
  add constraint coaches_monthly_price_minor_check check (monthly_price_minor >= 0);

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
  where owner_id=actor returning * into co;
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

create or replace function public.apply_telegram_update(p_update bigint,p_telegram bigint,p_name text,p_chat bigint,p_phone text,p_can_message boolean,p_invite_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid; old_phone text; pending text; conn private.telegram_connections; verified boolean; redeem jsonb; student_name text; coach_name text;
  result jsonb;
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
  select * into conn from private.telegram_connections where user_id=uid;
  verified:=conn.phone is not null and conn.contact_verified_at is not null;
  result:=jsonb_build_object('ok',true,'verified',verified);
  select token_hash into pending from private.pending_invites where user_id=uid and created_at>now()-interval '7 days';
  if pending is not null and verified then
    redeem:=private.redeem_invite(uid,pending);
    if coalesce((redeem->>'ok')::boolean,false) then
      select s.full_name,c.full_name into student_name,coach_name from public.students s join public.coaches c on c.id=s.coach_id where s.id=(redeem->>'student_id')::uuid;
      redeem:=redeem||jsonb_build_object('student_name',student_name,'coach_name',coach_name);
    else
      delete from private.pending_invites where user_id=uid;
    end if;
    result:=result||jsonb_build_object('invite',redeem);
  end if;
  return result;
end $$;
