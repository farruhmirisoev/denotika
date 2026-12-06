create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public;

create table public.app_users (
  id uuid primary key default gen_random_uuid(), telegram_id bigint not null unique check (telegram_id > 0),
  first_name text not null, phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'), verified_at timestamptz,
  created_at timestamptz not null default now()
);
create table private.telegram_sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.app_users,
  token_hash text not null unique, init_hash text not null, active boolean not null default false,
  expires_at timestamptz not null, revoked_at timestamptz, created_at timestamptz not null default now()
);
create index sessions_user on private.telegram_sessions(user_id, expires_at) where revoked_at is null;
create table private.telegram_connections (
  user_id uuid primary key references public.app_users, chat_id bigint not null unique,
  phone text, can_message boolean not null default false, contact_verified_at timestamptz,
  updated_at timestamptz not null default now()
);
create table private.otp_challenges (
  id uuid primary key, session_id uuid not null references private.telegram_sessions,
  user_id uuid not null references public.app_users, phone text not null, code_hash text not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null, consumed_at timestamptz, created_at timestamptz not null default now()
);
create index otp_user_created on private.otp_challenges(user_id, created_at desc);
create table private.rate_limits (key text primary key, window_start timestamptz not null, hits integer not null);
create table private.webhook_updates (update_id bigint primary key, processed_at timestamptz not null default now());
create table public.coaches (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null unique references public.app_users,
  full_name text not null check (length(btrim(full_name)) between 2 and 120), city text not null, sport text not null,
  timezone text not null default 'Asia/Tashkent', monthly_price_minor bigint not null check (monthly_price_minor > 0),
  created_at timestamptz not null default now()
);
create table public.coach_memberships (
  coach_id uuid not null references public.coaches, user_id uuid not null references public.app_users,
  role text not null default 'coach' check (role = 'coach'), primary key (coach_id,user_id)
);
create index memberships_user on public.coach_memberships(user_id,coach_id);
create table public.students (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  parent_phone text not null check (parent_phone ~ '^\+[1-9][0-9]{7,14}$'), parent_name text not null default '',
  relationship text not null default 'guardian' check (relationship in ('mother','father','guardian')),
  notes text not null default '' check (length(notes)<=1000), archived_at timestamptz,
  created_at timestamptz not null default now(), unique (coach_id,id)
);
create index students_coach_name on public.students(coach_id,full_name,id);
create table public.guardians (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  user_id uuid not null references public.app_users, full_name text not null default '',
  unique(coach_id,user_id), unique(coach_id,id)
);
create table public.student_access (
  coach_id uuid not null, student_id uuid not null, user_id uuid not null references public.app_users,
  role text not null check (role in ('parent','student')), revoked_at timestamptz,
  primary key(coach_id,student_id,user_id,role), foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create index student_access_user on public.student_access(user_id,student_id) where revoked_at is null;
create table private.invitations (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null, student_id uuid not null,
  role text not null check(role in ('parent','student')), expected_phone text not null,
  token_hash text not null unique, expires_at timestamptz not null, consumed_at timestamptz, revoked_at timestamptz,
  created_by uuid not null references public.app_users, created_at timestamptz not null default now(),
  foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create table private.pending_invites (user_id uuid primary key references public.app_users, token_hash text not null, created_at timestamptz not null default now());
create table public.groups (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  name text not null check(length(btrim(name)) between 2 and 120), description text not null default '',
  archived_at timestamptz, created_at timestamptz not null default now(), unique(coach_id,id)
);
create table public.group_members (
  coach_id uuid not null, group_id uuid not null, student_id uuid not null,
  primary key(group_id,student_id), foreign key(coach_id,group_id) references public.groups(coach_id,id),
  foreign key(coach_id,student_id) references public.students(coach_id,id)
);
create index group_members_student on public.group_members(coach_id,student_id);
create table public.membership_plans (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches,
  name text not null check(length(btrim(name)) between 2 and 120), amount_minor bigint not null check(amount_minor>0),
  archived_at timestamptz, created_at timestamptz not null default now(), unique(coach_id,id)
);
create table public.audit_logs (
  id bigint generated always as identity primary key, coach_id uuid references public.coaches,
  actor_id uuid references public.app_users, action text not null, subject_id uuid,
  metadata jsonb not null default '{}', created_at timestamptz not null default now()
);
create index audit_coach_created on public.audit_logs(coach_id,created_at desc);
create table private.idempotency_requests (
  coach_id uuid not null references public.coaches, operation text not null, key text not null check(length(key) between 8 and 128),
  request jsonb not null, result jsonb, created_at timestamptz not null default now(), primary key(coach_id,operation,key)
);

create function private.api_actor() returns uuid language sql stable security definer set search_path = '' as $$
  select s.user_id from private.telegram_sessions s
  where s.id = nullif(auth.jwt()->>'session_id','')::uuid and s.user_id = auth.uid()
    and auth.jwt()->>'capability' = 'api' and s.active and s.revoked_at is null and s.expires_at>now()
$$;
create function private.can_coach(p_coach uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.coach_memberships m where m.coach_id=p_coach and m.user_id=private.api_actor())
$$;
create function private.can_student(p_coach uuid,p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_coach(p_coach) or exists(select 1 from public.student_access a where a.coach_id=p_coach and a.student_id=p_student and a.user_id=private.api_actor() and a.revoked_at is null)
$$;
create function private.require_coach(p_coach uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_coach(p_coach) then raise exception 'FORBIDDEN'; end if;
  return private.api_actor();
end $$;
create function private.notify_change(p_coach uuid,p_student uuid default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_notify('denotika_change',json_build_object('coach',p_coach,'student',p_student)::text);
end $$;
create function private.start_request(p_coach uuid,p_operation text,p_key text,p_request jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare old private.idempotency_requests;
begin
  perform private.require_coach(p_coach);
  insert into private.idempotency_requests(coach_id,operation,key,request) values(p_coach,p_operation,p_key,p_request) on conflict do nothing;
  select * into old from private.idempotency_requests where coach_id=p_coach and operation=p_operation and key=p_key for update;
  if old.request <> p_request then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return old.result;
end $$;
create function private.finish_request(p_coach uuid,p_operation text,p_key text,p_result jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update private.idempotency_requests set result=p_result where coach_id=p_coach and operation=p_operation and key=p_key;
  return p_result;
end $$;

alter table public.app_users enable row level security;
create policy own_user on public.app_users for select to authenticated using(id=private.api_actor());
alter table public.coaches enable row level security;
create policy own_coach on public.coaches for select to authenticated using(private.can_coach(id) or exists(select 1 from public.student_access a where a.coach_id=id and a.user_id=private.api_actor() and a.revoked_at is null));
alter table public.coach_memberships enable row level security;
create policy own_membership on public.coach_memberships for select to authenticated using(user_id=private.api_actor());
alter table public.students enable row level security;
create policy students_read on public.students for select to authenticated using(private.can_student(coach_id,id));
create policy students_insert on public.students for insert to authenticated with check(private.can_coach(coach_id));
create policy students_update on public.students for update to authenticated using(private.can_coach(coach_id)) with check(private.can_coach(coach_id));
alter table public.student_access enable row level security;
create policy access_read on public.student_access for select to authenticated using(user_id=private.api_actor() or private.can_coach(coach_id));
alter table public.guardians enable row level security;
create policy guardians_read on public.guardians for select to authenticated using(user_id=private.api_actor() or private.can_coach(coach_id));
alter table public.audit_logs enable row level security;
create policy audit_read on public.audit_logs for select to authenticated using(private.can_coach(coach_id));

do $$ declare t text; begin
  foreach t in array array['groups','membership_plans','group_members'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy coach_read on public.%I for select to authenticated using(private.can_coach(coach_id))',t);
    execute format('create policy coach_insert on public.%I for insert to authenticated with check(private.can_coach(coach_id))',t);
    execute format('create policy coach_update on public.%I for update to authenticated using(private.can_coach(coach_id)) with check(private.can_coach(coach_id))',t);
  end loop;
end $$;

grant select on public.app_users,public.coaches,public.coach_memberships,public.students,public.student_access,public.guardians,public.groups,public.group_members,public.membership_plans,public.audit_logs to authenticated;
grant insert,update on public.students,public.groups,public.membership_plans to authenticated;
grant execute on function private.api_actor(),private.can_coach(uuid),private.can_student(uuid,uuid) to authenticated;
grant all on all tables in schema private to service_role;
grant all on public.app_users,public.coaches,public.coach_memberships,public.students,public.student_access,public.guardians,public.groups,public.group_members,public.membership_plans,public.audit_logs to service_role;
grant usage,select on all sequences in schema public to service_role;
