-- Coaches can delete their own reminder rules (previously insert/update only).
create policy coach_delete on public.reminder_rules for delete to authenticated using(private.can_coach(coach_id));
grant delete on public.reminder_rules to authenticated;
