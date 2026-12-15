-- Ask Nova Team Tracker: initial schema
-- Conventions:
--   * All timestamps are timestamptz; the app displays Africa/Cairo.
--   * work_date = the Cairo date the shift STARTS on (night shift 8 PM-3 AM belongs to its start date).
--   * Submitted records are append-only for non-managers; changes go through report_corrections.

create extension if not exists pgcrypto;

-- ---------- Enums ----------
create type user_role as enum ('manager', 'supervisor', 'assistant');
create type work_category as enum ('online', 'on_ground');
create type shift_kind as enum ('morning', 'night', 'off');
create type incident_type as enum ('student', 'technical', 'misconduct');
create type incident_status as enum ('open', 'under_review', 'pending_action', 'resolved', 'rejected');
create type severity_level as enum ('low', 'medium', 'high', 'critical');
create type request_status as enum ('pending', 'approved', 'rejected');

-- ---------- People ----------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  full_name text not null,
  role user_role not null default 'assistant',
  category work_category,                         -- assistants only
  discussion_supervisor_id uuid references profiles(id), -- weekly lesson discussion group
  is_newcomer boolean not null default false,
  daily_resolved_target int,
  active boolean not null default true,
  joined_on date not null default (now() at time zone 'Africa/Cairo')::date,
  created_at timestamptz not null default now()
);

-- Role helpers (security definer so RLS policies can call them without recursion)
create or replace function my_role() returns user_role
language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;

create or replace function is_manager() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'manager' from profiles where id = auth.uid()), false) $$;

create or replace function is_staff() returns boolean   -- manager or supervisor
language sql stable security definer set search_path = public as
$$ select coalesce((select role in ('manager','supervisor') from profiles where id = auth.uid()), false) $$;

-- ---------- Settings (single row) ----------
create table app_settings (
  id int primary key default 1 check (id = 1),
  update_interval_minutes int not null default 60,
  update_grace_minutes int not null default 15,
  spot_check_response_minutes int not null default 10,
  schedule_deadline_dow int not null default 4,      -- 0=Sun ... 4=Thu
  schedule_deadline_time time not null default '23:00',
  min_per_shift int not null default 3,
  morning_online_start time not null default '09:00',
  morning_onground_start time not null default '10:00',
  morning_end time not null default '18:00',
  night_start time not null default '20:00',
  night_end time not null default '03:00'
);
insert into app_settings default values;

-- ---------- Weekly schedule (assistants choose, manager reviews) ----------
create table schedule_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  work_date date not null,
  shift shift_kind not null,
  start_time time,
  end_time time,
  approved boolean not null default false,
  approved_by uuid references profiles(id),
  created_by uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, work_date, shift)
);

create table schedule_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  work_date date not null,
  from_shift shift_kind not null,
  to_shift shift_kind not null,
  reason text,
  status request_status not null default 'pending',
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- Attendance (assistants + supervisors) ----------
create table attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references profiles(id),
  work_date date not null,
  shift shift_kind not null check (shift <> 'off'),
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  unique (user_id, work_date, shift)
);

-- ---------- Assistant daily report ----------
create table assistant_daily_reports (
  id uuid primary key default gen_random_uuid(),
  assistant_id uuid not null default auth.uid() references profiles(id),
  work_date date not null,
  shift shift_kind not null check (shift <> 'off'),
  chats_handled int not null check (chats_handled >= 0),
  chats_resolved int not null check (chats_resolved >= 0),
  notes text,
  submitted_at timestamptz not null default now(),
  unique (assistant_id, work_date, shift),
  check (chats_resolved <= chats_handled)
);

create table report_corrections (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references assistant_daily_reports(id),
  requested_by uuid not null default auth.uid() references profiles(id),
  new_chats_handled int,
  new_chats_resolved int,
  reason text not null,
  status request_status not null default 'pending',
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- Supervisor shift ----------
create table supervisor_shifts (
  id uuid primary key default gen_random_uuid(),
  supervisor_id uuid not null default auth.uid() references profiles(id),
  work_date date not null,
  shift shift_kind not null check (shift <> 'off'),
  check_in_at timestamptz not null default now(),
  final_submitted_at timestamptz,
  issues_detected text,
  actions_taken text,
  observations text,
  unique (supervisor_id, work_date, shift)
);

create table supervisor_updates (
  id uuid primary key default gen_random_uuid(),
  supervisor_shift_id uuid not null references supervisor_shifts(id),
  created_at timestamptz not null default now(),
  online_assistant_ids uuid[] not null default '{}',
  absent_assistant_ids uuid[] not null default '{}',
  open_chats int,
  problems text,
  needs_intervention boolean not null default false,
  spot_check_id uuid
);

-- One record per assistant supervised in a shift
create table supervision_records (
  id uuid primary key default gen_random_uuid(),
  supervisor_shift_id uuid not null references supervisor_shifts(id),
  assistant_id uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  notes text,
  issues text,
  acknowledged_at timestamptz            -- assistant confirms feedback received
);

-- Each reviewed chat, with the real Chat ID for verification
create table chat_reviews (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references supervision_records(id) on delete cascade,
  chat_ref text not null,
  resolved boolean,
  accuracy smallint check (accuracy between 1 and 5),
  clarity smallint check (clarity between 1 and 5),
  tone smallint check (tone between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  manager_accuracy smallint check (manager_accuracy between 1 and 5),  -- calibration re-review
  manager_reviewed_at timestamptz
);

-- Random checks sent by the manager
create table spot_checks (
  id uuid primary key default gen_random_uuid(),
  supervisor_id uuid not null references profiles(id),
  sent_by uuid not null default auth.uid() references profiles(id),
  question text not null default 'Send the Chat ID you are reviewing right now and the number of open chats.',
  sent_at timestamptz not null default now(),
  due_at timestamptz not null,
  response text,
  responded_at timestamptz
);

-- ---------- Weekly lesson & discussion ----------
create table lessons (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  link text,
  released_on date not null,
  created_at timestamptz not null default now()
);

create table lesson_views (
  lesson_id uuid references lessons(id) on delete cascade,
  user_id uuid default auth.uid() references profiles(id),
  watched_at timestamptz not null default now(),
  primary key (lesson_id, user_id)
);

create table discussion_sessions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references lessons(id),
  supervisor_id uuid not null default auth.uid() references profiles(id),
  held_at timestamptz not null,
  notes text,
  created_at timestamptz not null default now()
);

create table discussion_attendance (
  session_id uuid references discussion_sessions(id) on delete cascade,
  assistant_id uuid references profiles(id),
  attended boolean not null,
  participation smallint check (participation between 1 and 5),
  note text,
  primary key (session_id, assistant_id)
);

-- ---------- Monthly evaluation (mirrors the team report) ----------
create table monthly_evaluations (
  id uuid primary key default gen_random_uuid(),
  assistant_id uuid not null references profiles(id),
  month date not null check (extract(day from month) = 1),
  supervisor_id uuid not null default auth.uid() references profiles(id),
  student_rating numeric(3,2) check (student_rating between 1 and 5),
  student_support text,
  discussion_participation text,
  supervisor_responsiveness text,
  overall_performance text,
  weaknesses text,
  extra_work text,
  updated_at timestamptz not null default now(),
  unique (assistant_id, month)
);

-- ---------- Incidents ----------
create table incidents (
  id uuid primary key default gen_random_uuid(),
  type incident_type not null,
  title text not null,
  category text,
  description text not null,
  occurred_at timestamptz not null default now(),
  chat_ref text,
  severity severity_level not null default 'medium',
  blocked_work boolean not null default false,
  subject_assistant_id uuid references profiles(id),   -- misconduct reports
  recommended_action text,
  reported_by uuid not null default auth.uid() references profiles(id),
  assigned_to uuid references profiles(id),
  status incident_status not null default 'open',
  resolution_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table incident_attachments (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references incidents(id) on delete cascade,
  storage_path text not null,
  mime_type text,
  uploaded_by uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- Notifications & audit ----------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid default auth.uid(),
  action text not null,
  table_name text not null,
  row_id text,
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);

create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(action, table_name, row_id, old_data, new_data)
  values (tg_op, tg_table_name,
          (case when tg_op = 'DELETE' then to_jsonb(old)->>'id' else to_jsonb(new)->>'id' end),
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','schedule_entries','assistant_daily_reports','report_corrections',
                           'supervisor_shifts','supervision_records','chat_reviews','monthly_evaluations','incidents']
  loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_trigger()', t || '_audit', t);
  end loop;
end $$;

-- Applying an approved correction updates the report (only path for changing a submitted report)
create or replace function apply_report_correction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status = 'pending' then
    update assistant_daily_reports
       set chats_handled = coalesce(new.new_chats_handled, chats_handled),
           chats_resolved = coalesce(new.new_chats_resolved, chats_resolved)
     where id = new.report_id;
  end if;
  if new.status <> old.status then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
  end if;
  return new;
end $$;
create trigger report_corrections_apply before update on report_corrections
for each row execute function apply_report_correction();

-- ---------- Row Level Security ----------
alter table profiles enable row level security;
alter table app_settings enable row level security;
alter table schedule_entries enable row level security;
alter table schedule_change_requests enable row level security;
alter table attendance enable row level security;
alter table assistant_daily_reports enable row level security;
alter table report_corrections enable row level security;
alter table supervisor_shifts enable row level security;
alter table supervisor_updates enable row level security;
alter table supervision_records enable row level security;
alter table chat_reviews enable row level security;
alter table spot_checks enable row level security;
alter table lessons enable row level security;
alter table lesson_views enable row level security;
alter table discussion_sessions enable row level security;
alter table discussion_attendance enable row level security;
alter table monthly_evaluations enable row level security;
alter table incidents enable row level security;
alter table incident_attachments enable row level security;
alter table notifications enable row level security;
alter table audit_log enable row level security;

-- profiles: everyone signed in can see the team list; only manager edits
create policy "read team" on profiles for select to authenticated using (true);
create policy "manager writes profiles" on profiles for all to authenticated using (is_manager()) with check (is_manager());

create policy "read settings" on app_settings for select to authenticated using (true);
create policy "manager settings" on app_settings for update to authenticated using (is_manager());

-- schedule: own rows or staff; assistants edit own unapproved rows; manager everything
create policy "read schedule" on schedule_entries for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "own schedule insert" on schedule_entries for insert to authenticated with check (user_id = auth.uid() or is_manager());
create policy "own schedule edit" on schedule_entries for update to authenticated
  using ((user_id = auth.uid() and not approved) or is_manager()) with check ((user_id = auth.uid() and not approved) or is_manager());
create policy "own schedule delete" on schedule_entries for delete to authenticated using ((user_id = auth.uid() and not approved) or is_manager());

create policy "read change req" on schedule_change_requests for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "create change req" on schedule_change_requests for insert to authenticated with check (user_id = auth.uid());
create policy "manager reviews change req" on schedule_change_requests for update to authenticated using (is_manager());

-- attendance
create policy "read attendance" on attendance for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "check in" on attendance for insert to authenticated with check (user_id = auth.uid());
create policy "check out" on attendance for update to authenticated using (user_id = auth.uid() and check_out_at is null) with check (user_id = auth.uid());

-- daily reports: insert own, no edits (corrections only)
create policy "read reports" on assistant_daily_reports for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "submit report" on assistant_daily_reports for insert to authenticated with check (assistant_id = auth.uid());

create policy "read corrections" on report_corrections for select to authenticated using (requested_by = auth.uid() or is_staff());
create policy "request correction" on report_corrections for insert to authenticated with check (requested_by = auth.uid());
create policy "manager reviews correction" on report_corrections for update to authenticated using (is_manager());

-- supervisor shift data
create policy "read sup shifts" on supervisor_shifts for select to authenticated using (is_staff());
create policy "sup check in" on supervisor_shifts for insert to authenticated with check (supervisor_id = auth.uid() and my_role() = 'supervisor');
create policy "sup final report" on supervisor_shifts for update to authenticated
  using (supervisor_id = auth.uid() and final_submitted_at is null) with check (supervisor_id = auth.uid());

create policy "read updates" on supervisor_updates for select to authenticated using (is_staff());
create policy "post update" on supervisor_updates for insert to authenticated
  with check (exists (select 1 from supervisor_shifts s where s.id = supervisor_shift_id and s.supervisor_id = auth.uid() and s.final_submitted_at is null));

create policy "read records" on supervision_records for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "add record" on supervision_records for insert to authenticated
  with check (exists (select 1 from supervisor_shifts s where s.id = supervisor_shift_id and s.supervisor_id = auth.uid() and s.final_submitted_at is null));
create policy "assistant acknowledges" on supervision_records for update to authenticated
  using (assistant_id = auth.uid() and acknowledged_at is null) with check (assistant_id = auth.uid());

create policy "read chat reviews" on chat_reviews for select to authenticated
  using (is_staff() or exists (select 1 from supervision_records r where r.id = record_id and r.assistant_id = auth.uid()));
create policy "add chat review" on chat_reviews for insert to authenticated
  with check (exists (select 1 from supervision_records r join supervisor_shifts s on s.id = r.supervisor_shift_id
                      where r.id = record_id and s.supervisor_id = auth.uid() and s.final_submitted_at is null));
create policy "manager calibrates" on chat_reviews for update to authenticated using (is_manager());

create policy "read spot checks" on spot_checks for select to authenticated using (supervisor_id = auth.uid() or is_manager());
create policy "send spot check" on spot_checks for insert to authenticated with check (is_manager());
create policy "answer spot check" on spot_checks for update to authenticated
  using (supervisor_id = auth.uid() and responded_at is null) with check (supervisor_id = auth.uid());

-- lessons & discussions
create policy "read lessons" on lessons for select to authenticated using (true);
create policy "manage lessons" on lessons for all to authenticated using (is_manager()) with check (is_manager());
create policy "read views" on lesson_views for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "mark watched" on lesson_views for insert to authenticated with check (user_id = auth.uid());

create policy "read sessions" on discussion_sessions for select to authenticated using (true);
create policy "log session" on discussion_sessions for insert to authenticated with check (supervisor_id = auth.uid() and is_staff());
create policy "edit own session" on discussion_sessions for update to authenticated using (supervisor_id = auth.uid() or is_manager());

create policy "read disc attendance" on discussion_attendance for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "write disc attendance" on discussion_attendance for all to authenticated
  using (exists (select 1 from discussion_sessions d where d.id = session_id and (d.supervisor_id = auth.uid() or is_manager())))
  with check (exists (select 1 from discussion_sessions d where d.id = session_id and (d.supervisor_id = auth.uid() or is_manager())));

-- monthly evaluation: staff write, assistant reads own
create policy "read evals" on monthly_evaluations for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "write evals" on monthly_evaluations for insert to authenticated with check (is_staff());
create policy "edit evals" on monthly_evaluations for update to authenticated using (is_staff());

-- incidents
create policy "read incidents" on incidents for select to authenticated using (reported_by = auth.uid() or is_staff());
create policy "report incident" on incidents for insert to authenticated
  with check (reported_by = auth.uid() and (type <> 'misconduct' or is_staff()));
create policy "manage incidents" on incidents for update to authenticated using (is_manager() or assigned_to = auth.uid());

create policy "read attachments" on incident_attachments for select to authenticated
  using (is_staff() or exists (select 1 from incidents i where i.id = incident_id and i.reported_by = auth.uid()));
create policy "add attachment" on incident_attachments for insert to authenticated
  with check (uploaded_by = auth.uid() and exists (select 1 from incidents i where i.id = incident_id and (i.reported_by = auth.uid() or is_staff())));

-- notifications: own only
create policy "read own notifications" on notifications for select to authenticated using (user_id = auth.uid());
create policy "mark read" on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- audit: manager only
create policy "manager reads audit" on audit_log for select to authenticated using (is_manager());

-- ---------- Storage bucket for incident evidence (private, 50 MB/file) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 52428800,
        array['image/png','image/jpeg','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

create policy "upload evidence" on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read evidence" on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and ((storage.foldername(name))[1] = auth.uid()::text or is_staff()));

-- ---------- Indexes ----------
create index on schedule_entries (work_date);
create index on attendance (work_date);
create index on assistant_daily_reports (work_date);
create index on supervisor_shifts (work_date);
create index on supervision_records (assistant_id);
create index on incidents (status, type);
create index on notifications (user_id, read_at);
