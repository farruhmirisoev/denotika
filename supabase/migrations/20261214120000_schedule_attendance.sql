-- Batch 3: weekly group schedules, lessons and attendance, an optional
-- "did not come" message to parents, and covering indexes for foreign keys.
--
-- Model:
--   group_schedules  weekly slots of a group. Slots are never edited in place:
--                    a change retires the old slot (valid_to) and adds a new one,
--                    so past lessons keep the slot they came from.
--   lessons          concrete occurrences. A slot's occurrence only becomes a
--                    row when the coach opens, moves, cancels or marks it; until
--                    then the calendar derives it from the slot. One-off extra
--                    lessons are rows with no slot.
--   attendance       one mark per student per lesson. Attendance never changes
--                    any amounts: billing stays as it is.

alter table public.coaches add column absence_notify boolean not null default false;

create table public.group_schedules (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, group_id uuid not null,
  weekday smallint not null check(weekday between 1 and 7), starts_at time not null, ends_at time not null,
  valid_from date not null, valid_to date, created_at timestamptz not null default now(),
  unique(coach_id,id), check(ends_at>starts_at), check(valid_to is null or valid_to>=valid_from),
  foreign key(coach_id,group_id) references public.groups(coach_id,id)
);
create index group_schedules_group on public.group_schedules(coach_id,group_id);

create table public.lessons (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, group_id uuid not null,
  schedule_id uuid, original_date date, lesson_date date not null, starts_at time not null, ends_at time not null,
  cancelled_at timestamptz, cancel_reason text check(length(cancel_reason)<=200),
  created_at timestamptz not null default now(),
  unique(coach_id,id), unique(schedule_id,original_date), check(ends_at>starts_at),
  check((schedule_id is null)=(original_date is null)),
  foreign key(coach_id,group_id) references public.groups(coach_id,id),
  foreign key(coach_id,schedule_id) references public.group_schedules(coach_id,id)
);
create index lessons_date on public.lessons(coach_id,lesson_date);
create index lessons_group on public.lessons(coach_id,group_id);
create index lessons_schedule on public.lessons(coach_id,schedule_id);

create table public.attendance (
  coach_id uuid not null, lesson_id uuid not null, student_id uuid not null,
  status text not null check(status in ('present','late','absent')),
  marked_by uuid not null references public.app_users, marked_at timestamptz not null default now(),
  primary key(lesson_id,student_id),
  foreign key(coach_id,lesson_id) references public.lessons(coach_id,id),
  foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create index attendance_lesson on public.attendance(coach_id,lesson_id);
create index attendance_student on public.attendance(coach_id,student_id);
create index attendance_marked_by on public.attendance(marked_by);

-- Reads go through RLS; every write goes through the functions below.
alter table public.group_schedules enable row level security;
create policy coach_read on public.group_schedules for select to authenticated using(private.can_coach(coach_id));
alter table public.lessons enable row level security;
create policy coach_read on public.lessons for select to authenticated using(private.can_coach(coach_id));
alter table public.attendance enable row level security;
create policy authorized_read on public.attendance for select to authenticated using(private.can_student(coach_id,student_id));
grant select on public.group_schedules,public.lessons,public.attendance to authenticated;
grant all on public.group_schedules,public.lessons,public.attendance to service_role;

create view public.attendance_history with(security_invoker=true) as
select a.coach_id,a.student_id,a.lesson_id,a.status,a.marked_at,l.lesson_date,to_char(l.starts_at,'HH24:MI') as starts_at,
  to_char(l.ends_at,'HH24:MI') as ends_at,l.group_id,g.name as group_name
from public.attendance a join public.lessons l on l.id=a.lesson_id join public.groups g on g.id=l.group_id
where l.cancelled_at is null;
grant select on public.attendance_history to authenticated,service_role;

create or replace view public.coach_profiles with(security_invoker=true) as
select id,owner_id,full_name,city,sport,timezone,monthly_price_minor::text as monthly_price_minor,absence_notify from public.coaches;

create function private.coach_today(p_coach uuid) returns date language sql stable security definer set search_path='' as $$
  select (now() at time zone timezone)::date from public.coaches where id=p_coach
$$;

-- Replaces a group's weekly slots. Unchanged slots are kept as they are; removed
-- ones stop from today (or vanish if they never produced a lesson).
create function public.set_group_schedule(p_coach uuid,p_group uuid,p_slots jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare today date; slot record; keep uuid[]:='{}'; sid uuid; result jsonb;
begin
  perform private.require_coach(p_coach);
  perform 1 from public.groups where id=p_group and coach_id=p_coach and archived_at is null for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if jsonb_typeof(p_slots)<>'array' or jsonb_array_length(p_slots)>28 then raise exception 'INVALID_INPUT'; end if;
  today:=private.coach_today(p_coach);
  for slot in select distinct (e->>'weekday')::smallint as weekday,(e->>'starts_at')::time as starts_at,(e->>'ends_at')::time as ends_at from jsonb_array_elements(p_slots) e loop
    if slot.weekday is null or slot.weekday not between 1 and 7 or slot.ends_at<=slot.starts_at then raise exception 'INVALID_TIME'; end if;
    select id into sid from public.group_schedules where coach_id=p_coach and group_id=p_group and valid_to is null
      and weekday=slot.weekday and starts_at=slot.starts_at and ends_at=slot.ends_at limit 1;
    if sid is null then
      insert into public.group_schedules(coach_id,group_id,weekday,starts_at,ends_at,valid_from) values(p_coach,p_group,slot.weekday,slot.starts_at,slot.ends_at,today) returning id into sid;
    end if;
    keep:=keep||sid;
  end loop;
  delete from public.group_schedules s where s.coach_id=p_coach and s.group_id=p_group and s.valid_to is null and not (s.id=any(keep))
    and s.valid_from>=today and not exists(select 1 from public.lessons l where l.schedule_id=s.id);
  update public.group_schedules set valid_to=greatest(today,valid_from) where coach_id=p_coach and group_id=p_group and valid_to is null and not (id=any(keep));
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'schedule.saved',p_group);
  perform private.notify_change(p_coach);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'weekday',weekday,'starts_at',to_char(starts_at,'HH24:MI'),'ends_at',to_char(ends_at,'HH24:MI')) order by weekday,starts_at),'[]') into result
    from public.group_schedules where coach_id=p_coach and group_id=p_group and valid_to is null;
  return result;
end $$;

-- Lessons between two dates: rows that exist plus occurrences derived from
-- slots that have no row yet. A moved lesson hides its original slot date.
create function public.lesson_calendar(p_coach uuid,p_from date,p_to date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform private.require_coach(p_coach);
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>62 then raise exception 'INVALID_RANGE'; end if;
  with days as (select p_from+n as d from generate_series(0,p_to-p_from) n),
  derived as (
    select null::uuid as id,s.id as schedule_id,s.group_id,d.d as lesson_date,d.d as original_date,s.starts_at,s.ends_at,null::timestamptz as cancelled_at,null::text as cancel_reason
    from public.group_schedules s join public.groups g on g.id=s.group_id and g.archived_at is null
    join days d on extract(isodow from d.d)=s.weekday and d.d>=s.valid_from and (s.valid_to is null or d.d<s.valid_to)
    where s.coach_id=p_coach and not exists(select 1 from public.lessons l where l.schedule_id=s.id and l.original_date=d.d)
  ),
  items as (
    select * from derived
    union all
    select l.id,l.schedule_id,l.group_id,l.lesson_date,l.original_date,l.starts_at,l.ends_at,l.cancelled_at,l.cancel_reason
    from public.lessons l where l.coach_id=p_coach and l.lesson_date between p_from and p_to
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'schedule_id',i.schedule_id,'group_id',i.group_id,'group_name',g.name,
      'date',i.lesson_date,'original_date',i.original_date,
      'starts_at',to_char(i.starts_at,'HH24:MI'),'ends_at',to_char(i.ends_at,'HH24:MI'),
      'cancelled',i.cancelled_at is not null,'cancel_reason',i.cancel_reason,
      'extra',i.schedule_id is null,
      'moved',s.id is not null and (i.lesson_date<>i.original_date or i.starts_at<>s.starts_at or i.ends_at<>s.ends_at),
      'student_count',(select count(*) from public.group_members m join public.students st on st.id=m.student_id where m.group_id=i.group_id and st.archived_at is null),
      'marked_count',(select count(*) from public.attendance a where a.lesson_id=i.id),
      'present_count',(select count(*) from public.attendance a where a.lesson_id=i.id and a.status in ('present','late')),
      'absent_count',(select count(*) from public.attendance a where a.lesson_id=i.id and a.status='absent')
    ) order by i.lesson_date,i.starts_at,g.name),'[]'::jsonb) into result
  from items i join public.groups g on g.id=i.group_id left join public.group_schedules s on s.id=i.schedule_id;
  return result;
end $$;

create function private.ensure_lesson(p_coach uuid,p_schedule uuid,p_date date) returns uuid language plpgsql security definer set search_path='' as $$
declare slot public.group_schedules; lesson_id uuid;
begin
  select id into lesson_id from public.lessons where coach_id=p_coach and schedule_id=p_schedule and original_date=p_date;
  if lesson_id is not null then return lesson_id; end if;
  select * into slot from public.group_schedules where id=p_schedule and coach_id=p_coach;
  if not found or extract(isodow from p_date)<>slot.weekday or p_date<slot.valid_from or (slot.valid_to is not null and p_date>=slot.valid_to) then raise exception 'NOT_FOUND'; end if;
  insert into public.lessons(coach_id,group_id,schedule_id,original_date,lesson_date,starts_at,ends_at)
    values(p_coach,slot.group_id,slot.id,p_date,p_date,slot.starts_at,slot.ends_at)
    on conflict(schedule_id,original_date) do nothing returning id into lesson_id;
  if lesson_id is null then select id into lesson_id from public.lessons where schedule_id=p_schedule and original_date=p_date; end if;
  return lesson_id;
end $$;

-- Opening a derived occurrence turns it into a row (idempotent).
create function public.open_lesson(p_coach uuid,p_schedule uuid,p_date date) returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  return private.ensure_lesson(p_coach,p_schedule,p_date);
end $$;

create function public.create_lesson(p_coach uuid,p_key text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare old jsonb; lesson_id uuid;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'lesson',p_key,p_data); if old is not null then return old; end if;
  if not exists(select 1 from public.groups where id=(p_data->>'group_id')::uuid and coach_id=p_coach and archived_at is null) then raise exception 'NOT_FOUND'; end if;
  if (p_data->>'ends_at')::time<=(p_data->>'starts_at')::time then raise exception 'INVALID_TIME'; end if;
  insert into public.lessons(coach_id,group_id,lesson_date,starts_at,ends_at)
    values(p_coach,(p_data->>'group_id')::uuid,(p_data->>'lesson_date')::date,(p_data->>'starts_at')::time,(p_data->>'ends_at')::time) returning id into lesson_id;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id) values(p_coach,private.api_actor(),'lesson.created',lesson_id);
  perform private.notify_change(p_coach);
  return private.finish_request(p_coach,'lesson',p_key,jsonb_build_object('id',lesson_id));
end $$;

-- Move (date/time) and cancel/restore one lesson.
create function public.update_lesson(p_coach uuid,p_lesson uuid,p_data jsonb) returns void language plpgsql security definer set search_path='' as $$
declare les public.lessons;
begin
  perform private.require_coach(p_coach);
  select * into les from public.lessons where id=p_lesson and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if coalesce((p_data->>'ends_at')::time,les.ends_at)<=coalesce((p_data->>'starts_at')::time,les.starts_at) then raise exception 'INVALID_TIME'; end if;
  update public.lessons set
    lesson_date=coalesce((p_data->>'lesson_date')::date,lesson_date),
    starts_at=coalesce((p_data->>'starts_at')::time,starts_at),
    ends_at=coalesce((p_data->>'ends_at')::time,ends_at),
    cancelled_at=case when p_data ? 'cancelled' then case when (p_data->>'cancelled')::boolean then coalesce(cancelled_at,now()) end else cancelled_at end,
    cancel_reason=case when p_data ? 'cancelled' then case when (p_data->>'cancelled')::boolean then nullif(btrim(p_data->>'cancel_reason'),'') end else cancel_reason end
  where id=p_lesson;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'lesson.updated',p_lesson,p_data);
  perform private.notify_change(p_coach);
end $$;

-- The lesson with its roster: current group members plus anyone already marked.
create function public.lesson_detail(p_coach uuid,p_lesson uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare les public.lessons; result jsonb;
begin
  perform private.require_coach(p_coach);
  select * into les from public.lessons where id=p_lesson and coach_id=p_coach;
  if not found then raise exception 'NOT_FOUND'; end if;
  select jsonb_build_object('id',les.id,'group_id',les.group_id,'group_name',g.name,'schedule_id',les.schedule_id,
    'date',les.lesson_date,'original_date',les.original_date,'starts_at',to_char(les.starts_at,'HH24:MI'),'ends_at',to_char(les.ends_at,'HH24:MI'),
    'cancelled',les.cancelled_at is not null,'cancel_reason',les.cancel_reason,'extra',les.schedule_id is null,
    'is_future',les.lesson_date>private.coach_today(p_coach),
    'roster',coalesce((select jsonb_agg(jsonb_build_object('student_id',s.id,'full_name',s.full_name,'avatar_path',s.avatar_path,
        'status',a.status,'marked_at',a.marked_at,'archived',s.archived_at is not null) order by s.full_name)
      from public.students s left join public.attendance a on a.lesson_id=les.id and a.student_id=s.id
      where s.coach_id=p_coach and (a.student_id is not null
        or (s.archived_at is null and exists(select 1 from public.group_members m where m.group_id=les.group_id and m.student_id=s.id)))),'[]'::jsonb))
  into result from public.groups g where g.id=les.group_id;
  return result;
end $$;

create function private.enqueue_absence(p_lesson uuid,p_student uuid,p_dedup text) returns integer language plpgsql security definer set search_path='' as $$
declare les public.lessons; recipient record; added integer:=0; changed integer;
  template text:='Assalomu alaykum! {student_name} {lesson_date} kuni soat {lesson_time} dagi «{group_name}» mashg‘ulotiga kelmadi. Hurmat bilan, {coach_name}.';
begin
  select * into les from public.lessons where id=p_lesson;
  if not found then return 0; end if;
  -- Only linked parents get this optional message; nobody linked means no message (and no history noise).
  for recipient in select a.user_id,c.can_message from public.student_access a left join private.telegram_connections c on c.user_id=a.user_id
      where a.student_id=p_student and a.coach_id=les.coach_id and a.role='parent' and a.revoked_at is null loop
    insert into public.reminder_logs(coach_id,student_id,lesson_id,recipient_id,purpose,template,dedup_key,status)
    values(les.coach_id,p_student,les.id,recipient.user_id,'absence',template,p_dedup||':'||recipient.user_id,
      case when coalesce(recipient.can_message,false) then 'queued' else 'unlinked' end)
    on conflict(dedup_key) do nothing;
    get diagnostics changed = row_count; added:=added+changed;
  end loop;
  return added;
end $$;

-- Saves marks for a lesson in one go. A student newly marked absent today or
-- yesterday triggers the parent message when the coach has switched it on.
create function public.mark_attendance(p_coach uuid,p_lesson uuid,p_marks jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare les public.lessons; co public.coaches; mark record; prev text; today date; saved integer:=0; notified integer:=0; actor uuid;
begin
  actor:=private.require_coach(p_coach);
  select * into les from public.lessons where id=p_lesson and coach_id=p_coach for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if les.cancelled_at is not null then raise exception 'LESSON_CANCELLED'; end if;
  select * into co from public.coaches where id=p_coach;
  today:=(now() at time zone co.timezone)::date;
  if les.lesson_date>today then raise exception 'LESSON_IN_FUTURE'; end if;
  if jsonb_typeof(p_marks)<>'array' or jsonb_array_length(p_marks)=0 or jsonb_array_length(p_marks)>300 then raise exception 'INVALID_INPUT'; end if;
  for mark in select (e->>'student_id')::uuid as student_id,e->>'status' as status from jsonb_array_elements(p_marks) e loop
    if mark.status is null or mark.status not in ('present','late','absent') then raise exception 'INVALID_INPUT'; end if;
    if not exists(select 1 from public.students where id=mark.student_id and coach_id=p_coach) then raise exception 'FORBIDDEN'; end if;
    select status into prev from public.attendance where lesson_id=p_lesson and student_id=mark.student_id;
    insert into public.attendance(coach_id,lesson_id,student_id,status,marked_by) values(p_coach,p_lesson,mark.student_id,mark.status,actor)
      on conflict(lesson_id,student_id) do update set status=excluded.status,marked_by=excluded.marked_by,marked_at=now()
      where public.attendance.status<>excluded.status;
    saved:=saved+1;
    if mark.status='absent' and prev is distinct from 'absent' and co.absence_notify and les.lesson_date>=today-1 then
      notified:=notified+private.enqueue_absence(p_lesson,mark.student_id,'absence:'||p_lesson||':'||mark.student_id);
    end if;
  end loop;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,actor,'attendance.marked',p_lesson,jsonb_build_object('count',saved));
  perform private.notify_change(p_coach);
  return jsonb_build_object('saved',saved,'notified',notified);
end $$;

create function public.set_absence_notify(p_coach uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_coach(p_coach);
  update public.coaches set absence_notify=coalesce(p_enabled,false) where id=p_coach;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'settings.absence_notify',p_coach,jsonb_build_object('enabled',p_enabled));
end $$;

grant execute on function public.set_group_schedule(uuid,uuid,jsonb),public.lesson_calendar(uuid,date,date),public.open_lesson(uuid,uuid,date),
  public.create_lesson(uuid,text,jsonb),public.update_lesson(uuid,uuid,jsonb),public.lesson_detail(uuid,uuid),
  public.mark_attendance(uuid,uuid,jsonb),public.set_absence_notify(uuid,boolean) to authenticated;

-- The reminder pipeline (queue, retries, history) also carries absence messages:
-- those rows point at a lesson instead of a charge.
alter table public.reminder_logs alter column charge_id drop not null, add column lesson_id uuid;
alter table public.reminder_logs add constraint reminder_logs_lesson_fkey foreign key(coach_id,lesson_id) references public.lessons(coach_id,id),
  add constraint reminder_logs_subject check(charge_id is not null or lesson_id is not null);
create index reminder_logs_lesson on public.reminder_logs(coach_id,lesson_id);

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
  return jsonb_build_object('ready',true,'chat_id',conn.chat_id::text,'template',item.template,'attempt',item.attempts+1,'variables',variables);
end $$;

create or replace function public.resolve_reminder(p_coach uuid,p_id uuid,p_key text,p_action text) returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.reminder_logs; old jsonb;
begin
  perform private.require_coach(p_coach);
  old:=private.start_request(p_coach,'resolve',p_key,jsonb_build_object('id',p_id,'action',p_action)); if old is not null then return old; end if;
  select * into item from public.reminder_logs where id=p_id and coach_id=p_coach for update;
  if not found or item.status not in ('unknown','failed','blocked','unlinked') then raise exception 'INVALID_STATE'; end if;
  if p_action='retry' then
    if item.charge_id is null then perform private.enqueue_absence(item.lesson_id,item.student_id,'retry:'||item.id||':'||p_key);
    else perform private.enqueue_charge(item.charge_id,'manual_retry',item.template,'retry:'||item.id||':'||p_key); end if;
  elsif p_action<>'dismiss' then raise exception 'INVALID_ACTION'; end if;
  update public.reminder_logs set status='skipped',reason=case when p_action='retry' then 'MANUAL_RETRY' else 'MANUALLY_DISMISSED' end where id=p_id;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,private.api_actor(),'reminder.resolved',p_id,jsonb_build_object('action',p_action));
  return private.finish_request(p_coach,'resolve',p_key,jsonb_build_object('ok',true));
end $$;

-- Absence messages are not re-sent when a parent links later: they are about one day.
create or replace function private.requeue_linked() returns trigger language plpgsql security definer set search_path='' as $$
declare item record;
begin
  if new.revoked_at is null and new.role='parent' then
    for item in select * from public.reminder_logs where student_id=new.student_id and coach_id=new.coach_id and status='unlinked' and charge_id is not null and created_at>now()-interval '24 hours' and (recipient_id is null or recipient_id=new.user_id) loop
      perform private.enqueue_charge(item.charge_id,item.purpose,item.template,'linked:'||item.id,item.scheduled_at);
      update public.reminder_logs set status='skipped',reason='RECIPIENT_LINKED' where id=item.id;
    end loop;
  end if;
  return new;
end $$;

-- Covering indexes for foreign keys flagged by the database advisor.
create index invitations_student on private.invitations(coach_id,student_id);
create index invitations_created_by on private.invitations(created_by);
create index otp_session on private.otp_challenges(session_id);
create index audit_actor on public.audit_logs(actor_id);
create index charges_collection on public.charges(coach_id,collection_id);
create index charges_subscription on public.charges(coach_id,subscription_id);
create index collection_members_charge on public.collection_members(coach_id,charge_id);
create index collection_members_collection on public.collection_members(coach_id,collection_id);
create index collection_members_student on public.collection_members(coach_id,student_id);
create index group_members_group on public.group_members(coach_id,group_id);
create index guardians_user on public.guardians(user_id);
create index allocations_coach_charge on public.payment_allocations(coach_id,charge_id);
create index allocations_coach_payment on public.payment_allocations(coach_id,payment_id);
create index reversals_actor on public.payment_reversals(actor_id);
create index reversals_payment on public.payment_reversals(coach_id,payment_id);
create index payments_actor on public.payments(actor_id);
create index reminder_logs_charge on public.reminder_logs(coach_id,charge_id);
create index reminder_logs_student on public.reminder_logs(coach_id,student_id);
create index reminder_logs_recipient on public.reminder_logs(recipient_id);
create index reminder_templates_coach on public.reminder_templates(coach_id);
create index subscriptions_plan on public.subscriptions(coach_id,plan_id);
create index subscriptions_student on public.subscriptions(coach_id,student_id);
