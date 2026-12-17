-- Local development data only (`supabase start` / `supabase db reset`).
-- Never run against the hosted project.
--
-- Three Telegram users the local dev sign-in can pick (see apps/web/src/dev):
--   9000001  Test murabbiy  — coach with groups, students, payments, lessons
--   9000002  Test ota-ona   — parent linked to two of the coach's students
--   9000003  Yangi foydalanuvchi — verified, no coach yet (try sign-up)
-- Dates are relative to today, so the data never goes stale.

do $seed$
declare
  coach_user uuid := '00000000-0000-4000-8000-000000000001';
  parent_user uuid := '00000000-0000-4000-8000-000000000002';
  new_user uuid := '00000000-0000-4000-8000-000000000003';
  coach uuid := '00000000-0000-4000-8000-0000000000c1';
  seed_session uuid := '00000000-0000-4000-8000-0000000000f1';
  g_young uuid; g_old uuid; p_month uuid; p_discount uuid;
  today date := (now() at time zone 'Asia/Tashkent')::date;
  s record; sid uuid; i integer := 0; key text; lesson uuid; sched record; d date;
  marks jsonb; paid integer; m integer; ch record;
begin
  insert into public.app_users(id,telegram_id,first_name,phone,verified_at) values
    (coach_user,9000001,'Test murabbiy','+998900000001',now()),
    (parent_user,9000002,'Test ota-ona','+998900000002',now()),
    (new_user,9000003,'Yangi foydalanuvchi','+998900000003',now());
  insert into private.telegram_connections(user_id,chat_id,phone,can_message,contact_verified_at) values
    (coach_user,9000001,'+998900000001',true,now()),
    (parent_user,9000002,'+998900000002',true,now()),
    (new_user,9000003,'+998900000003',true,now());
  insert into public.coaches(id,owner_id,full_name,city,sport,monthly_price_minor) values(coach,coach_user,'Test murabbiy','Toshkent','Boks',45000000);
  insert into public.coach_memberships(coach_id,user_id) values(coach,coach_user);

  -- Act as the coach so every row below goes through the real functions.
  insert into private.telegram_sessions(id,user_id,token_hash,init_hash,active,expires_at) values(seed_session,coach_user,'seed','seed',true,now()+interval '1 hour');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',coach_user,'session_id',seed_session,'capability','api','role','authenticated')::text,true);

  insert into public.groups(coach_id,name,description,capacity) values(coach,'U-12','Boshlovchilar',12) returning id into g_young;
  insert into public.groups(coach_id,name,description,capacity) values(coach,'U-16','Musobaqa guruhi',10) returning id into g_old;
  insert into public.membership_plans(coach_id,name,amount_minor) values(coach,'Oylik',45000000) returning id into p_month;
  insert into public.membership_plans(coach_id,name,amount_minor) values(coach,'Oylik (chegirma)',35000000) returning id into p_discount;

  -- name, sex, birth, months ago joined, group, plan, months left unpaid, extra
  for s in select * from (values
    ('Jasur Nazarov','male',today-interval '11 years 3 months',26,'young','month',0,''),
    ('Dilnoza Rahimova','female',today-interval '10 years 1 month',14,'young','month',1,''),
    ('Madina Aliyeva','female',today-interval '9 years 8 months',3,'young','discount',1,''),
    ('Bekzod Sobirov','male',today-interval '15 years 2 months',40,'old','month',0,'credit'),
    ('Sardor Karimov','male',today-interval '14 years 6 months',18,'old','month',2,''),
    ('Malika Yusupova','female',today-interval '13 years 11 months',7,'old','month',0,''),
    ('Otabek Ergashev','male',today-interval '12 years 4 months',9,'young','month',1,'pause'),
    ('Nilufar Tosheva','female',today-interval '16 years 7 months',30,'old','month',0,'stop'),
    ('Aziz Mirzayev','male',today-interval '8 years 2 months',1,'young','discount',2,''),
    ('Shahzoda Qodirova','female',today-interval '11 years 9 months',5,'young','month',0,''),
    ('Timur Xolmatov','male',today-interval '17 years',22,'old','month',0,''),
    ('Laylo Abdullayeva','female',null,12,'young','month',1,'stop2')
  ) as t(name,sex,birth,months,grp,plan,unpaid,extra) loop
    i := i+1; key := 'seed-student-'||i;
    sid := (public.create_student(coach,key,jsonb_build_object(
      'full_name',s.name,'parent_phone','+99890'||lpad((1000000+i*1111)::text,7,'0'),'parent_name','Ota-ona '||i,
      'birth_date',s.birth::date,'sex',s.sex,'joined_on',(today-make_interval(months=>s.months))::date,
      'group_id',case s.grp when 'young' then g_young else g_old end,
      'plan_id',case s.plan when 'month' then p_month else p_discount end,
      'amount_minor',case s.plan when 'month' then '45000000' else '35000000' end,
      'starts_on',(today-make_interval(months=>least(s.months,6)))::date))->>'id')::uuid;
    perform private.generate_subscription_charges();
    -- Each billed month is paid by its own payment, oldest first, except the last
    -- `unpaid` ones; cash and card mixed.
    select count(*)-s.unpaid into paid from public.charges where student_id=sid;
    m := 0;
    for ch in select c.id, c.amount_minor from public.charges c where c.student_id=sid order by c.due_date limit greatest(paid,0) loop
      m := m+1;
      perform public.record_payment(coach,key||'-pay-'||m,jsonb_build_object('method',case when m%3=0 then 'card_transfer' else 'cash' end,
        'allocations',jsonb_build_array(jsonb_build_object('charge_id',ch.id,'amount_minor',ch.amount_minor::text))));
    end loop;
    if s.extra='credit' then
      perform public.record_payment(coach,key||'-prepay',jsonb_build_object('method','card_transfer','allocations','[]'::jsonb,'student_id',sid,'credit_minor','90000000'));
    elsif s.extra='pause' then
      perform public.pause_student(coach,sid,today-20,'Kasallik');
    elsif s.extra='stop' then
      perform public.stop_student(coach,sid,today-45,'Ko‘chib ketdi');
    elsif s.extra='stop2' then
      perform public.stop_student(coach,sid,today-100,'Narxi qimmat');
    end if;
    if i in (1,2) then
      insert into public.student_access(coach_id,student_id,user_id,role) values(coach,sid,parent_user,'parent');
    end if;
  end loop;

  -- Bekzod had a pause two years ago.
  insert into public.student_status_events(coach_id,student_id,status,on_date,reason,actor_id)
    select coach,id,'paused',today-700,'Ta’til',coach_user from public.students where full_name='Bekzod Sobirov'
    union all select coach,id,'active',today-640,'',coach_user from public.students where full_name='Bekzod Sobirov';

  perform public.create_collection(coach,'seed-collection-1',jsonb_build_object('title','Toshkent kubogi','kind','tournament','amount_minor','15000000','due_date',today+10,'audience',jsonb_build_object('type','all')));

  -- Timetable, backdated four weeks so past lessons can carry attendance.
  perform public.set_group_schedule(coach,g_young,'[{"weekday":1,"starts_at":"16:00","ends_at":"17:30"},{"weekday":3,"starts_at":"16:00","ends_at":"17:30"},{"weekday":5,"starts_at":"16:00","ends_at":"17:30"}]'::jsonb);
  perform public.set_group_schedule(coach,g_old,'[{"weekday":2,"starts_at":"18:00","ends_at":"19:30"},{"weekday":4,"starts_at":"18:00","ends_at":"19:30"},{"weekday":6,"starts_at":"11:00","ends_at":"12:30"}]'::jsonb);
  update public.group_schedules set valid_from=today-28 where coach_id=coach;
  for sched in select * from public.group_schedules where coach_id=coach loop
    for d in select g::date from generate_series(today-27,today,interval '1 day') g where extract(isodow from g)=sched.weekday loop
      lesson := public.open_lesson(coach,sched.id,d);
      select jsonb_agg(jsonb_build_object('student_id',m.student_id,'status',
          case when (abs(hashtext(m.student_id::text||d::text))%10)=0 then 'absent' when (abs(hashtext(m.student_id::text||d::text))%10)=1 then 'late' else 'present' end))
        into marks from public.group_members m join public.students st on st.id=m.student_id
        where m.group_id=sched.group_id and st.archived_at is null and st.paused_on is null;
      if marks is not null then perform public.mark_attendance(coach,lesson,marks); end if;
    end loop;
  end loop;

  update private.telegram_sessions set revoked_at=now() where id=seed_session;
  perform set_config('request.jwt.claims','',true);
end
$seed$;
