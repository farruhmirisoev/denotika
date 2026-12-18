-- The parent's phone is optional (an adult student may have none), and the
-- coach can unlink a parent or a student from the bot without changing numbers.
alter table public.students alter column parent_phone drop not null;

-- Switches off one role's access and its open invite links for one student.
-- Linking again later works as the first time: a new invite, same number or not.
create function public.unlink_contact(p_coach uuid,p_student uuid,p_role text) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=private.require_coach(p_coach);
  if p_role is null or p_role not in ('parent','student') then raise exception 'INVALID_INPUT'; end if;
  if not exists(select 1 from public.students where id=p_student and coach_id=p_coach) then raise exception 'NOT_FOUND'; end if;
  update public.student_access set revoked_at=now() where coach_id=p_coach and student_id=p_student and role=p_role and revoked_at is null;
  update private.invitations set revoked_at=now() where coach_id=p_coach and student_id=p_student and role=p_role and revoked_at is null and consumed_at is null;
  insert into public.audit_logs(coach_id,actor_id,action,subject_id,metadata) values(p_coach,actor,'access.unlinked',p_student,jsonb_build_object('role',p_role));
  perform private.notify_change(p_coach,p_student);
end $$;
revoke all on function public.unlink_contact(uuid,uuid,text) from public,anon;
grant execute on function public.unlink_contact(uuid,uuid,text) to authenticated;
