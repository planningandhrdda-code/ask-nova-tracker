-- The "not supervised" alert now uses the 50% coverage rule.
create or replace function run_alerts() returns void language plpgsql security definer set search_path = public as $$
declare
  st app_settings;
  r record;
  today date := (now() at time zone 'Africa/Cairo')::date;
  v_need int;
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
  -- Coverage: in the last 2 hours of the shift, warn the supervisor about assistants with fewer than half of their
  -- resolved chats reviewed (count from the daily report, or the live counter before it is submitted).
  for r in
    select s.supervisor_id, s.id as ss_id, a.user_id,
      (select count(*) from chat_reviews c join supervision_records sr on sr.id = c.record_id join supervisor_shifts s2 on s2.id = sr.supervisor_shift_id
        where sr.assistant_id = a.user_id and s2.work_date = s.work_date and s2.shift = s.shift)::int as reviewed,
      coalesce((select d.chats_resolved from assistant_daily_reports d where d.assistant_id = a.user_id and d.work_date = s.work_date and d.shift = s.shift),
               (select l.chats_resolved from live_counts l where l.assistant_id = a.user_id and l.work_date = s.work_date and l.shift = s.shift)) as resolved
    from supervisor_shifts s
    join attendance a on a.work_date = s.work_date and a.shift = s.shift
    join profiles p on p.id = a.user_id and p.role = 'assistant'
    where s.final_submitted_at is null and s.work_date between today - 1 and today
      and now() between shift_end_ts(s.work_date, s.shift) - interval '2 hours' and shift_end_ts(s.work_date, s.shift)
      and not exists (select 1 from shift_assignments sa where sa.work_date = s.work_date and sa.shift = s.shift
                      and sa.assistant_id = a.user_id and sa.supervisor_id <> s.supervisor_id)
  loop
    continue when r.resolved = 0;
    v_need := case when r.resolved is null then 1 else ceil(r.resolved * 0.5)::int end;
    if r.reviewed < v_need then
      perform notify(r.supervisor_id, 'coverage',
        name_of(r.user_id) || ': ' || r.reviewed || ' of ' || v_need || ' reviews done' ||
          case when r.resolved is null then '' else ' (half of ' || r.resolved || ' resolved chats)' end,
        null, '/', 'unsup:' || r.ss_id || ':' || r.user_id);
    end if;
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
