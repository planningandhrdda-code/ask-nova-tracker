-- Supervisors on the same shift split its assistants between them.
create table shift_assignments (
  id uuid not null default gen_random_uuid() unique,
  work_date date not null,
  shift shift_kind not null check (shift <> 'off'),
  assistant_id uuid not null references profiles(id),
  supervisor_id uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  primary key (work_date, shift, assistant_id)
);
alter table shift_assignments enable row level security;
create policy "staff read assignments" on shift_assignments for select to authenticated using (is_staff());
create policy "supervisor takes assistant" on shift_assignments for insert to authenticated
  with check ((supervisor_id = auth.uid() and my_role() = 'supervisor') or is_manager());
create policy "supervisor releases own" on shift_assignments for delete to authenticated
  using (supervisor_id = auth.uid() or is_manager());
create policy "manager reassigns" on shift_assignments for update to authenticated using (is_manager()) with check (is_manager());
create trigger shift_assignments_audit after insert or update or delete on shift_assignments for each row execute function audit_trigger();

create or replace function reset_activity_data(confirm text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'Only the Academic Manager can reset the app'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  delete from shift_assignments where true; delete from chat_reviews where true; delete from supervision_records where true; delete from supervisor_updates where true;
  delete from spot_checks where true; delete from supervisor_shifts where true;
  delete from report_corrections where true; delete from assistant_daily_reports where true; delete from attendance where true;
  delete from schedule_change_requests where true; delete from schedule_entries where true;
  delete from discussion_attendance where true; delete from discussion_sessions where true; delete from lesson_views where true; delete from lessons where true;
  delete from monthly_evaluations where true; delete from incident_attachments where true; delete from incidents where true;
  delete from help_requests where true; delete from notifications where true; delete from audit_log where true;
end $$;

create or replace function run_alerts() returns void language plpgsql security definer set search_path = public as $$
declare
  st app_settings;
  r record;
  today date := (now() at time zone 'Africa/Cairo')::date;
begin
  select * into st from app_settings where id = 1;

  -- 1. Scheduled people who have not checked in 30 min after start
  for r in
    select se.user_id, se.work_date, se.shift, p.role from schedule_entries se join profiles p on p.id = se.user_id
    where se.work_date between today - 1 and today and se.shift <> 'off' and p.active
      and now() between shift_start_ts(se.work_date, se.shift, p.category) + interval '30 min' and shift_end_ts(se.work_date, se.shift)
      and not exists (select 1 from attendance a where a.user_id = se.user_id and a.work_date = se.work_date and a.shift = se.shift)
      and not exists (select 1 from supervisor_shifts s where s.supervisor_id = se.user_id and s.work_date = se.work_date and s.shift = se.shift)
  loop
    perform notify(r.user_id, 'checkin', 'You have not checked in for your ' || r.shift || ' shift', null, '/', 'nocheckin:' || r.user_id || ':' || r.work_date || ':' || r.shift);
    perform notify_managers('checkin', initcap(r.role::text) || ' ' || name_of(r.user_id) || ' has not checked in (' || r.shift || ')', null, '/', 'nocheckin:' || r.user_id || ':' || r.work_date || ':' || r.shift);
  end loop;

  -- 2. Assistants without a daily report 1 hour after shift end
  for r in
    select distinct x.user_id, x.work_date, x.shift from (
      select user_id, work_date, shift from schedule_entries where shift <> 'off'
      union select user_id, work_date, shift from attendance) x
    join profiles p on p.id = x.user_id and p.role = 'assistant' and p.active
    where x.work_date between today - 2 and today
      and now() > shift_end_ts(x.work_date, x.shift) + interval '1 hour'
      and exists (select 1 from attendance a where a.user_id = x.user_id and a.work_date = x.work_date and a.shift = x.shift)
      and not exists (select 1 from assistant_daily_reports d where d.assistant_id = x.user_id and d.work_date = x.work_date and d.shift = x.shift)
  loop
    perform notify(r.user_id, 'report', 'Please submit your daily report for ' || to_char(r.work_date, 'Dy DD Mon') || ' (' || r.shift || ')', null, '/', 'noreport:' || r.user_id || ':' || r.work_date || ':' || r.shift);
    perform notify_managers('report', name_of(r.user_id) || ' has not submitted a daily report (' || to_char(r.work_date, 'Dy DD Mon') || ', ' || r.shift || ')', null, '/analytics', 'noreport:' || r.user_id || ':' || r.work_date || ':' || r.shift);
  end loop;

  -- 3. Supervisors who missed a periodic update (one alert per missed window)
  for r in
    select s.*, coalesce((select max(created_at) from supervisor_updates u where u.supervisor_shift_id = s.id), s.check_in_at) as last_upd
    from supervisor_shifts s
    where s.final_submitted_at is null and s.work_date between today - 1 and today
      and now() < shift_end_ts(s.work_date, s.shift) + interval '1 hour'
  loop
    if now() - r.last_upd > make_interval(mins => st.update_interval_minutes + st.update_grace_minutes) then
      perform notify(r.supervisor_id, 'update', 'Your periodic update is overdue', null, '/', 'missedupd:' || r.id || ':' || r.last_upd);
      perform notify_managers('update', name_of(r.supervisor_id) || ' missed a periodic update', 'Last update at ' || to_char(r.last_upd at time zone 'Africa/Cairo', 'HH24:MI'), '/supervisors', 'missedupd:' || r.id || ':' || r.last_upd);
    end if;
  end loop;

  -- 4. Unsupervised assistants, 2 hours before shift end
  for r in
    select s.supervisor_id, s.id as ss_id, a.user_id from supervisor_shifts s
    join attendance a on a.work_date = s.work_date and a.shift = s.shift
    join profiles p on p.id = a.user_id and p.role = 'assistant'
    where s.final_submitted_at is null and s.work_date between today - 1 and today
      and now() between shift_end_ts(s.work_date, s.shift) - interval '2 hours' and shift_end_ts(s.work_date, s.shift)
      and not exists (select 1 from supervision_records sr join supervisor_shifts s2 on s2.id = sr.supervisor_shift_id
                      where sr.assistant_id = a.user_id and s2.work_date = s.work_date and s2.shift = s.shift)
      -- if a supervisor took this assistant, only that supervisor is reminded
      and not exists (select 1 from shift_assignments sa where sa.work_date = s.work_date and sa.shift = s.shift
                      and sa.assistant_id = a.user_id and sa.supervisor_id <> s.supervisor_id)
  loop
    perform notify(r.supervisor_id, 'coverage', name_of(r.user_id) || ' has not been supervised yet this shift', null, '/', 'unsup:' || r.ss_id || ':' || r.user_id);
  end loop;

  -- 5. Supervisor shift ended without a final report
  for r in
    select * from supervisor_shifts s where s.final_submitted_at is null and s.work_date between today - 2 and today
      and now() > shift_end_ts(s.work_date, s.shift) + interval '30 min'
  loop
    perform notify(r.supervisor_id, 'shift_report', 'Submit your final shift report', null, '/', 'nofinal:' || r.id);
    perform notify_managers('shift_report', name_of(r.supervisor_id) || ' has not submitted the final shift report', null, '/supervisors', 'nofinal:' || r.id);
  end loop;

  -- 6. Spot checks not answered in time
  for r in select * from spot_checks where responded_at is null and due_at < now() and due_at > now() - interval '1 day' loop
    perform notify_managers('spot_check', name_of(r.supervisor_id) || ' did not answer the spot check in time', r.question, '/supervisors', 'spotlate:' || r.id);
  end loop;
end $$;
