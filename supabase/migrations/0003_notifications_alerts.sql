-- In-app notifications: event triggers + scheduled alert checks (pg_cron, every 10 min)
alter table notifications add column if not exists dedupe_key text unique;

create or replace function notify(p_user uuid, p_kind text, p_title text, p_body text default null, p_link text default null, p_key text default null)
returns void language sql security definer set search_path = public as $$
  insert into notifications(user_id, kind, title, body, link, dedupe_key)
  values (p_user, p_kind, p_title, p_body, p_link, p_key)
  on conflict (dedupe_key) do nothing;
$$;

create or replace function notify_managers(p_kind text, p_title text, p_body text default null, p_link text default null, p_key text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m uuid;
begin
  for m in select id from profiles where role = 'manager' and active loop
    perform notify(m, p_kind, p_title, p_body, p_link, case when p_key is null then null else p_key || ':' || m end);
  end loop;
end $$;

create or replace function name_of(p uuid) returns text language sql stable security definer set search_path = public as
$$ select full_name from profiles where id = p $$;

-- ---------- Event triggers ----------
create or replace function trg_incident_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_managers('incident',
      case when new.type = 'technical' and new.severity = 'critical' then 'Critical technical issue: ' || new.title
           when new.type = 'misconduct' then 'Assistant issue reported: ' || coalesce(name_of(new.subject_assistant_id), '')
           else 'New ' || new.type || ' report: ' || new.title end,
      'By ' || name_of(new.reported_by) || ' · severity ' || new.severity, '/incidents');
  elsif new.status is distinct from old.status then
    perform notify(new.reported_by, 'incident', 'Your report "' || new.title || '" is now ' || replace(new.status::text, '_', ' '), new.resolution_notes, '/incidents');
    if new.assigned_to is not null and new.assigned_to is distinct from old.assigned_to then
      perform notify(new.assigned_to, 'incident', 'You were assigned: ' || new.title, null, '/incidents');
    end if;
  end if;
  return new;
end $$;
create trigger incidents_notify after insert or update on incidents for each row execute function trg_incident_notify();

create or replace function trg_record_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.assistant_id, 'feedback', 'New feedback from ' ||
    coalesce((select name_of(supervisor_id) from supervisor_shifts where id = new.supervisor_shift_id), 'your supervisor'), new.notes, '/');
  return new;
end $$;
create trigger supervision_records_notify after insert on supervision_records for each row execute function trg_record_notify();

create or replace function trg_spot_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify(new.supervisor_id, 'spot_check', 'Spot check: answer within ' || greatest(1, round(extract(epoch from new.due_at - new.sent_at) / 60)) || ' minutes', new.question, '/');
  return new;
end $$;
create trigger spot_checks_notify after insert on spot_checks for each row execute function trg_spot_notify();

create or replace function trg_supshift_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.final_submitted_at is not null and old.final_submitted_at is null then
    perform notify_managers('shift_report', name_of(new.supervisor_id) || ' completed the ' || new.shift || ' shift report', new.issues_detected, '/supervisors');
  end if;
  return new;
end $$;
create trigger supervisor_shifts_notify after update on supervisor_shifts for each row execute function trg_supshift_notify();

create or replace function trg_update_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.needs_intervention then
    perform notify_managers('intervention', (select name_of(supervisor_id) from supervisor_shifts where id = new.supervisor_shift_id) || ' needs management intervention', new.problems, '/supervisors');
  end if;
  return new;
end $$;
create trigger supervisor_updates_notify after insert on supervisor_updates for each row execute function trg_update_notify();

create or replace function trg_request_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'schedule_change_requests' then
    perform notify_managers('request', name_of(new.user_id) || ' asked to change a shift', new.reason, '/requests');
  else
    perform notify_managers('request', name_of(new.requested_by) || ' asked to correct a report', new.reason, '/requests');
  end if;
  return new;
end $$;
create trigger schedule_change_requests_notify after insert on schedule_change_requests for each row execute function trg_request_notify();
create trigger report_corrections_notify after insert on report_corrections for each row execute function trg_request_notify();

-- ---------- Scheduled checks ----------
create or replace function shift_start_ts(d date, s shift_kind, cat work_category default 'online') returns timestamptz language sql immutable as $$
  select case when s = 'night' then (d + time '20:00') at time zone 'Africa/Cairo'
              when cat = 'on_ground' then (d + time '10:00') at time zone 'Africa/Cairo'
              else (d + time '09:00') at time zone 'Africa/Cairo' end
$$;
create or replace function shift_end_ts(d date, s shift_kind) returns timestamptz language sql immutable as $$
  select case when s = 'night' then (d + 1 + time '03:00') at time zone 'Africa/Cairo' else (d + time '18:00') at time zone 'Africa/Cairo' end
$$;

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

revoke execute on function notify(uuid, text, text, text, text, text), notify_managers(text, text, text, text, text), name_of(uuid), run_alerts(),
  trg_incident_notify(), trg_record_notify(), trg_spot_notify(), trg_supshift_notify(), trg_update_notify(), trg_request_notify() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('ask-nova-alerts', '*/10 * * * *', 'select public.run_alerts()');
