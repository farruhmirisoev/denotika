-- Linked parents and students can read their child's attendance. The
-- attendance_history view joins lessons and groups as the caller, so those
-- rows need a narrow read rule: a lesson only when the caller can see a mark
-- on it, a group only through such a lesson. Nothing else about the coach's
-- calendar or other groups becomes visible.
create policy marked_read on public.lessons for select to authenticated
  using(exists(select 1 from public.attendance a where a.lesson_id=lessons.id));
create policy marked_read on public.groups for select to authenticated
  using(exists(select 1 from public.lessons l join public.attendance a on a.lesson_id=l.id where l.group_id=groups.id));
