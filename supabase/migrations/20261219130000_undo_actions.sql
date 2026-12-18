-- Undo for coach actions that had none, and messages for students without a
-- linked parent.
--
-- Money rows are still never edited away: an undone write-off becomes debt
-- again, a cancelled refund or collection keeps its charge, closed and marked
-- cancelled_at. Only a student with no payments and no attendance can be
-- deleted for good.

alter table public.charges add column cancelled_at timestamptz;
alter table public.extra_collections add column cancelled_at timestamptz;
-- The part of an allocation that came from the balance (not from the payment itself).
alter table public.payment_allocations add column from_credit_minor bigint not null default 0 check(from_credit_minor>=0 and from_credit_minor<=amount_minor);

-- Appended columns only.
create or replace view public.charge_balances with(security_invoker=true) as
select c.id,c.coach_id,c.student_id,c.subscription_id,c.collection_id,c.kind,c.title,c.due_date,c.amount_minor::text as amount_minor,
  (c.amount_minor-c.written_off_minor-coalesce((select sum(a.amount_minor) from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id)),0))::text as balance_minor,
  s.full_name,
  c.written_off_minor::text as written_off_minor,
  c.cancelled_at,
  coalesce((select sum(a.from_credit_minor) from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id)),0)::text as from_credit_minor
from public.charges c join public.students s on s.id=c.student_id;

-- A cancelled collection is gone from every list.
create or replace view public.collection_summaries with(security_invoker=true) as
select c.id,c.coach_id,c.title,c.kind,c.amount_minor::text as amount_minor,c.due_date,c.created_at,
  count(b.id)::int as student_count,count(b.id) filter(where b.balance_minor::bigint=0)::int as paid_count,
  coalesce(sum(b.amount_minor::bigint),0)::text as total_minor,
  coalesce(sum(b.amount_minor::bigint-b.balance_minor::bigint-b.written_off_minor::bigint),0)::text as collected_minor,
  c.archived_at,
  coalesce(sum(b.written_off_minor::bigint),0)::text as written_off_minor
from public.extra_collections c left join public.charge_balances b on b.collection_id=c.id where c.cancelled_at is null group by c.id;

create or replace function private.allocate_credit(p_charge uuid,p_max bigint default null) returns bigint language plpgsql security definer set search_path='' as $$
declare c public.charges; want bigint; moved bigint:=0; pay record; part bigint;
begin
  select * into c from public.charges where id=p_charge for update;
  select balance_minor::bigint into want from public.charge_balances where id=p_charge;
  if p_max is not null then want:=least(want,p_max); end if;
  for pay in select id,credit_minor from private.payment_credit where coach_id=c.coach_id and student_id=c.student_id and credit_minor>0 order by received_at,id loop
    exit when want<=0;
    part:=least(want,pay.credit_minor);
    insert into public.payment_allocations(coach_id,payment_id,charge_id,amount_minor,from_credit_minor) values(c.coach_id,pay.id,c.id,part,part)
      on conflict(payment_id,charge_id) do update set amount_minor=public.payment_allocations.amount_minor+excluded.amount_minor,
        from_credit_minor=public.payment_allocations.from_credit_minor+excluded.from_credit_minor;
    want:=want-part; moved:=moved+part;
  end loop;
  return moved;
end $$;

-- Takes back one money action on a charge:
--   write_off  the forgiven (or released) amount is owed again
--   credit     money moved here from the balance goes back to it (collections only:
--              monthly charges are paid from the balance automatically)
--   refund     the refund did not happen; the money is on the balance again
create function public.undo_charge(p_coach uuid,p_charge uuid,p_action text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; c public.charges; amount bigint:=0;
begin
  actor:=private.require_coach(p_coach);
  select * into c from public.charges where id=p_charge and coach_id=p_coach;
  if not found then raise exception 'NOT_FOUND'; end if;
  -- Same lock order as payments from credit: student first, then the charge.
  perform 1 from public.students where id=c.student_id for update;
  select * into c from public.charges where id=p_charge for update;
  if c.cancelled_at is not null then raise exception 'INVALID_STATE'; end if;
  if p_action='write_off' and c.kind<>'refund' then
    amount:=c.written_off_minor;
    if amount=0 then raise exception 'INVALID_STATE'; end if;
    update public.charges set written_off_minor=0,written_off_at=null where id=c.id;
  elsif p_action='credit' and c.kind='collection' then
    select coalesce(sum(a.from_credit_minor),0) into amount from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id);
    if amount=0 then raise exception 'INVALID_STATE'; end if;
    delete from public.payment_allocations a where a.charge_id=c.id and a.from_credit_minor=a.amount_minor and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id);
    update public.payment_allocations a set amount_minor=a.amount_minor-a.from_credit_minor,from_credit_minor=0
      where a.charge_id=c.id and a.from_credit_minor>0 and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id);
  elsif p_action='refund' and c.kind='refund' then
    amount:=c.amount_minor;
    delete from public.payment_allocations where charge_id=c.id;
    update public.charges set written_off_minor=amount_minor,written_off_at=now(),cancelled_at=now() where id=c.id;
  else raise exception 'INVALID_ACTION'; end if;
  perform private.apply_credit(p_coach,c.student_id);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,actor,'charge.undone',c.id,jsonb_build_object('action',p_action,'amount_minor',amount));
  perform private.notify_change(p_coach,c.student_id);
  return (select to_jsonb(b) from public.charge_balances b where b.id=c.id);
end $$;

-- Remembers what was already written off, so undo_status can put it back.
create or replace function private.release_months(p_coach uuid,p_student uuid,p_from date) returns integer language plpgsql security definer set search_path='' as $$
declare c record; n integer:=0;
begin
  for c in select ch.id,ch.written_off_minor from public.charges ch where ch.coach_id=p_coach and ch.student_id=p_student and ch.kind='subscription' and ch.due_date>=p_from and ch.written_off_minor<ch.amount_minor for update loop
    insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata)
      select p_coach,private.api_actor(),'charge.released',c.id,jsonb_build_object('written_off_minor',c.written_off_minor,'allocations',coalesce(jsonb_agg(jsonb_build_object('payment_id',a.payment_id,'amount_minor',a.amount_minor)),'[]'::jsonb))
      from public.payment_allocations a where a.charge_id=c.id;
    delete from public.payment_allocations where charge_id=c.id;
    update public.charges set written_off_minor=amount_minor,written_off_at=now() where id=c.id;
    n:=n+1;
  end loop;
  return n;
end $$;

-- Undoes a pause or stop made by mistake, as if it never happened: months it
-- released are owed again, months skipped since are issued on the next scan and
-- a stopped plan runs on. Months are found through the audit rows written in the
-- same transaction as the status change (same created_at). Only the latest
-- change, and only for 30 days; after that the coach resumes or restarts.
create function public.undo_status(p_coach uuid,p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; st public.students; ev public.student_status_events; prev public.student_status_events; sub public.subscriptions; n integer;
begin
  actor:=private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into ev from public.student_status_events where student_id=p_student order by created_at desc limit 1;
  if not found or ev.actor_id is null or ev.created_at<now()-interval '30 days' or ev.status is distinct from (case when st.archived_at is not null then 'stopped' when st.paused_on is not null then 'paused' end) then raise exception 'INVALID_STATE'; end if;
  select * into prev from public.student_status_events where student_id=p_student and id<>ev.id order by created_at desc limit 1;
  update public.students set archived_at=null,stopped_reason=null,paused_on=case when ev.status='stopped' and prev.status='paused' then prev.on_date end where id=p_student;
  if ev.status='stopped' then
    update public.subscriptions set archived_at=null where id=(select id from public.subscriptions where student_id=p_student and archived_at=ev.created_at order by created_at desc limit 1)
      and not exists(select 1 from public.subscriptions where student_id=p_student and archived_at is null);
  end if;
  update public.charges c set written_off_minor=least(c.amount_minor,coalesce((a.metadata->>'written_off_minor')::bigint,0)),
      written_off_at=case when coalesce((a.metadata->>'written_off_minor')::bigint,0)>0 then c.written_off_at end
    from public.audit_logs a where a.coach_id=p_coach and a.action='charge.released' and a.created_at=ev.created_at and a.subject_id=c.id
      and c.student_id=p_student and c.written_off_minor=c.amount_minor and c.cancelled_at is null;
  -- A pause skips months without issuing them: step back to the first one missed.
  select * into sub from public.subscriptions where student_id=p_student and archived_at is null;
  if found and ev.status='paused' then
    select min(k) into n from generate_series(1,sub.next_period-1) k
      where (sub.starts_on+make_interval(months=>k))::date>=ev.on_date and not exists(select 1 from public.charges c where c.subscription_id=sub.id and c.period=k);
    if n is not null then update public.subscriptions set next_period=n where id=sub.id; end if;
  end if;
  delete from public.student_status_events where id=ev.id;
  perform private.apply_credit(p_coach,p_student);
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,actor,'student.status_undone',p_student,jsonb_build_object('status',ev.status,'on',ev.on_date,'reason',ev.reason));
  perform private.notify_change(p_coach,p_student);
  return (select to_jsonb(s) from public.student_summaries s where s.id=p_student);
end $$;

-- A collection made by mistake: nobody owes it any more. Not once money is on it.
create function public.cancel_collection(p_coach uuid,p_collection uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=private.require_coach(p_coach);
  perform 1 from public.extra_collections where id=p_collection and coach_id=p_coach and cancelled_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform id from public.charges where collection_id=p_collection order by id for update;
  if exists(select 1 from public.payment_allocations a join public.charges c on c.id=a.charge_id where c.collection_id=p_collection and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id)) then raise exception 'COLLECTION_PAID'; end if;
  update public.charges set written_off_minor=amount_minor,written_off_at=now(),cancelled_at=now() where collection_id=p_collection;
  update public.extra_collections set cancelled_at=now(),archived_at=coalesce(archived_at,now()) where id=p_collection;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,actor,'collection.cancelled',p_collection);
  perform private.notify_change(p_coach);
end $$;
create or replace function public.set_collection_archived(p_coach uuid,p_collection uuid,p_archived boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare col public.extra_collections;
begin
  perform private.require_coach(p_coach);
  update public.extra_collections set archived_at=case when p_archived then coalesce(archived_at,now()) end
    where id=p_collection and coach_id=p_coach and cancelled_at is null returning * into col;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),case when p_archived then 'collection.archived' else 'collection.restored' end,p_collection);
  perform private.notify_change(p_coach);
  return jsonb_build_object('id',col.id,'archived_at',col.archived_at);
end $$;

create or replace function public.update_subscription(p_coach uuid,p_id uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare sub public.subscriptions;
begin
  perform private.require_coach(p_coach);
  select * into sub from public.subscriptions where id=p_id and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if sub.archived_at is not null then raise exception 'SUBSCRIPTION_ARCHIVED'; end if;
  if p_data ? 'plan_id' and not exists(select 1 from public.membership_plans where id=(p_data->>'plan_id')::uuid and coach_id=p_coach and archived_at is null) then raise exception 'NOT_FOUND'; end if;
  update public.subscriptions set amount_minor=coalesce((p_data->>'amount_minor')::bigint,amount_minor),plan_id=coalesce((p_data->>'plan_id')::uuid,plan_id),archived_at=case when (p_data->>'archive')::boolean then now() else null end where id=p_id returning * into sub;
  -- Fixing a wrong price: months already issued but with nothing paid on them follow too.
  if (p_data->>'reprice_unpaid')::boolean then
    update public.charges c set amount_minor=sub.amount_minor,title=(select name from public.membership_plans where id=sub.plan_id)
      where c.subscription_id=p_id and c.written_off_minor=0 and not exists(select 1 from public.payment_allocations a where a.charge_id=c.id and not exists(select 1 from public.payment_reversals r where r.payment_id=a.payment_id));
  end if;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'subscription.updated',p_id);
  perform private.notify_change(p_coach,sub.student_id);
  return to_jsonb(sub)||jsonb_build_object('amount_minor',sub.amount_minor::text);
end $$;

-- A student added by mistake. With any payment or attendance the record is
-- real: the coach stops the student instead. Returns the photo path to remove.
create function public.delete_student(p_coach uuid,p_student uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; st public.students;
begin
  actor:=private.require_coach(p_coach);
  select * into st from public.students where id=p_student and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if exists(select 1 from public.payments where student_id=p_student) or exists(select 1 from public.attendance where student_id=p_student) then raise exception 'STUDENT_HAS_HISTORY'; end if;
  delete from public.reminder_logs where student_id=p_student;
  delete from public.collection_members where student_id=p_student;
  delete from public.charges where student_id=p_student;
  delete from public.subscriptions where student_id=p_student;
  delete from public.group_members where student_id=p_student;
  delete from public.student_status_events where student_id=p_student;
  delete from public.student_access where student_id=p_student;
  delete from private.invitations where student_id=p_student;
  delete from public.students where id=p_student;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,actor,'student.deleted',p_student);
  perform private.notify_change(p_coach);
  return jsonb_build_object('avatar_path',st.avatar_path);
end $$;

-- Who gets the bot's messages: linked parents; with none, the linked student.
create function private.message_recipients(p_coach uuid,p_student uuid) returns setof uuid language sql stable security definer set search_path='' as $$
  select a.user_id from public.student_access a where a.coach_id=p_coach and a.student_id=p_student and a.revoked_at is null
    and (a.role='parent' or not exists(select 1 from public.student_access p where p.coach_id=p_coach and p.student_id=p_student and p.role='parent' and p.revoked_at is null))
$$;

create or replace function private.enqueue_charge(p_charge uuid,p_purpose text,p_template text,p_dedup text,p_scheduled timestamptz default now()) returns integer language plpgsql security definer set search_path='' as $$
declare charge public.charges; recipient record; added integer:=0; changed integer; any_recipient boolean:=false; initial text;
begin
  select * into charge from public.charges where id=p_charge;
  if not found or not exists(select 1 from public.charge_balances where id=p_charge and balance_minor::bigint>0) then return 0; end if;
  for recipient in select a.user_id,c.can_message from private.message_recipients(charge.coach_id,charge.student_id) a(user_id) left join private.telegram_connections c on c.user_id=a.user_id loop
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

create or replace function private.enqueue_absence(p_lesson uuid,p_student uuid,p_dedup text) returns integer language plpgsql security definer set search_path='' as $$
declare les public.lessons; recipient record; added integer:=0; changed integer;
  template text:='Assalomu alaykum! {student_name} {lesson_date} kuni soat {lesson_time} dagi «{group_name}» mashg‘ulotiga kelmadi. Hurmat bilan, {coach_name}.';
begin
  select * into les from public.lessons where id=p_lesson;
  if not found then return 0; end if;
  -- Nobody linked means no message (and no history noise).
  for recipient in select a.user_id,c.can_message from private.message_recipients(les.coach_id,p_student) a(user_id) left join private.telegram_connections c on c.user_id=a.user_id loop
    insert into public.reminder_logs(coach_id,student_id,lesson_id,recipient_id,purpose,template,dedup_key,status)
    values(les.coach_id,p_student,les.id,recipient.user_id,'absence',template,p_dedup||':'||recipient.user_id,
      case when coalesce(recipient.can_message,false) then 'queued' else 'unlinked' end)
    on conflict(dedup_key) do nothing;
    get diagnostics changed = row_count; added:=added+changed;
  end loop;
  return added;
end $$;

-- Payment reminders missed in the last day go out once someone is linked.
-- Absence messages do not: they are about one day.
create or replace function private.requeue_linked() returns trigger language plpgsql security definer set search_path='' as $$
declare item record;
begin
  if new.revoked_at is null and exists(select 1 from private.message_recipients(new.coach_id,new.student_id) r where r=new.user_id) then
    for item in select * from public.reminder_logs where student_id=new.student_id and coach_id=new.coach_id and status='unlinked' and charge_id is not null and created_at>now()-interval '24 hours' and (recipient_id is null or recipient_id=new.user_id) loop
      perform private.enqueue_charge(item.charge_id,item.purpose,item.template,'linked:'||item.id,item.scheduled_at);
      update public.reminder_logs set status='skipped',reason='RECIPIENT_LINKED' where id=item.id;
    end loop;
  end if;
  return new;
end $$;

-- Same as before, but the recipient may be the student.
create or replace function public.prepare_reminder(p_id uuid,p_lease uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs; conn private.telegram_connections; info record; variables jsonb;
begin
  select * into item from public.reminder_logs where id=p_id and lease_id=p_lease and lease_until>now() for update;
  if not found or item.status not in ('queued','retrying') then return jsonb_build_object('ready',false,'status','skipped'); end if;
  if not exists(select 1 from public.student_access where student_id=item.student_id and coach_id=item.coach_id and user_id=item.recipient_id and revoked_at is null) then return jsonb_build_object('ready',false,'status','unlinked'); end if;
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

-- Adds the role, so the bot can greet a student as a student.
create or replace function private.redeem_invite(p_user uuid,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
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
  return jsonb_build_object('ok',true,'student_id',inv.student_id,'role',inv.role);
end $$;

-- The history names the student when the message went to them.
create or replace view public.reminder_history with(security_invoker=true) as
select l.id,l.coach_id,l.student_id,l.charge_id,l.status,l.purpose,l.created_at,l.sent_at,l.reason,l.attempts,s.full_name as student_name,
  case when exists(select 1 from public.student_access a where a.student_id=l.student_id and a.user_id=l.recipient_id and a.role='student')
    and not exists(select 1 from public.student_access a where a.student_id=l.student_id and a.user_id=l.recipient_id and a.role='parent') then 'O‘quvchi'
    else coalesce(nullif(s.parent_name,''),'Ota-ona') end as recipient_label
from public.reminder_logs l join public.students s on s.id=l.student_id;

revoke all on function private.message_recipients(uuid,uuid) from public;
revoke all on function public.undo_charge(uuid,uuid,text),public.undo_status(uuid,uuid),public.cancel_collection(uuid,uuid),public.delete_student(uuid,uuid) from public,anon;
grant execute on function public.undo_charge(uuid,uuid,text),public.undo_status(uuid,uuid),public.cancel_collection(uuid,uuid),public.delete_student(uuid,uuid) to authenticated;
