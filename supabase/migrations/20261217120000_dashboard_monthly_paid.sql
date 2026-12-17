-- Dashboard "N / M to‘lagan": only this month's monthly fees count. A student is
-- paid when every monthly-fee charge due this month is settled; M is the students
-- who have a monthly fee due this month. Collections and older debt are shown
-- elsewhere (Qarzdorlik, Yig‘imlar).
create or replace function public.dashboard_summary(p_coach uuid,p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tz text; today date; month_end date; collected numeric; reversed numeric; result jsonb;
begin
  perform private.require_coach(p_coach);
  select timezone into tz from public.coaches where id=p_coach; today:=(now() at time zone tz)::date;
  p_month:=date_trunc('month',p_month)::date; month_end:=(p_month+interval '1 month')::date;
  select coalesce(sum(amount_minor),0) into collected from public.payments where coach_id=p_coach and received_at>=p_month::timestamp at time zone tz and received_at<month_end::timestamp at time zone tz;
  select coalesce(sum(p.amount_minor),0) into reversed from public.payment_reversals r join public.payments p on p.id=r.payment_id where r.coach_id=p_coach and r.created_at>=p_month::timestamp at time zone tz and r.created_at<month_end::timestamp at time zone tz;
  select jsonb_build_object('collected_minor',(collected-reversed)::text,
    'expected_minor',coalesce(sum(balance_minor::bigint) filter(where due_date>=today and due_date>=p_month and due_date<month_end),0)::text,
    'debt_minor',coalesce(sum(balance_minor::bigint) filter(where due_date<today and due_date>=p_month and due_date<month_end),0)::text,
    'total_arrears_minor',coalesce(sum(balance_minor::bigint) filter(where due_date<today),0)::text,
    'debtor_count',count(distinct student_id) filter(where due_date<today and balance_minor::bigint>0),
    'student_count',(select count(*) from public.students where coach_id=p_coach and archived_at is null),
    'billed_count',(select count(distinct b.student_id) from public.charge_balances b join public.students s on s.id=b.student_id
      where b.coach_id=p_coach and b.kind='subscription' and b.due_date>=p_month and b.due_date<month_end and s.archived_at is null),
    'paid_count',(select count(*) from (select b.student_id from public.charge_balances b join public.students s on s.id=b.student_id
      where b.coach_id=p_coach and b.kind='subscription' and b.due_date>=p_month and b.due_date<month_end and s.archived_at is null
      group by b.student_id having max(b.balance_minor::bigint)<=0) x),
    'active_collections',(select count(*) from public.collection_summaries where coach_id=p_coach and archived_at is null and total_minor::bigint>collected_minor::bigint+written_off_minor::bigint)) into result
  from public.charge_balances where coach_id=p_coach;
  return result;
end $$;

