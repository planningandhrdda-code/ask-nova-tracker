-- Selective reset with an optional date range (Cairo dates; null = no limit on that side).
drop function if exists reset_selected(text, text[]);
create or replace function reset_selected(confirm text, parts text[], p_from date default null, p_to date default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  f date := coalesce(p_from, '1900-01-01');
  t date := coalesce(p_to, '2999-12-31');
begin
  if not is_manager() then raise exception 'Only the Academic Manager can reset the app'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  if coalesce(array_length(parts, 1), 0) = 0 then raise exception 'Choose at least one thing to delete'; end if;
  if f > t then raise exception 'The From date is after the To date'; end if;

  if 'schedules' = any(parts) then
    delete from schedule_change_requests where work_date between f and t;
    delete from schedule_entries where work_date between f and t;
  end if;
  if 'attendance' = any(parts) then
    delete from report_corrections where report_id in (select id from assistant_daily_reports where work_date between f and t);
    delete from assistant_daily_reports where work_date between f and t;
    delete from attendance where work_date between f and t;
  end if;
  if 'supervision' = any(parts) then
    delete from shift_assignments where work_date between f and t;
    delete from supervision_records where supervisor_shift_id in (select id from supervisor_shifts where work_date between f and t);
    delete from supervisor_updates where supervisor_shift_id in (select id from supervisor_shifts where work_date between f and t);
    delete from supervisor_shifts where work_date between f and t;
    delete from spot_checks where (sent_at at time zone 'Africa/Cairo')::date between f and t;
  end if;
  if 'lessons' = any(parts) then
    delete from discussion_sessions where (held_at at time zone 'Africa/Cairo')::date between f and t;
    update discussion_sessions set lesson_id = null where lesson_id in (select id from lessons where released_on between f and t);
    delete from lessons where released_on between f and t;
  end if;
  if 'evaluations' = any(parts) then
    delete from monthly_evaluations where month between date_trunc('month', f)::date and t;
  end if;
  if 'incidents' = any(parts) then
    delete from incidents where (created_at at time zone 'Africa/Cairo')::date between f and t;
  end if;
  if 'help' = any(parts) then delete from help_requests where (created_at at time zone 'Africa/Cairo')::date between f and t; end if;
  if 'ednuva' = any(parts) then delete from ednuva_imports where period_from >= f and period_to <= t; end if;
  if 'notifications' = any(parts) then delete from notifications where (created_at at time zone 'Africa/Cairo')::date between f and t; end if;
  if 'audit' = any(parts) then delete from audit_log where (at at time zone 'Africa/Cairo')::date between f and t; end if;
end $$;
revoke execute on function reset_selected(text, text[], date, date) from public, anon;
grant execute on function reset_selected(text, text[], date, date) to authenticated;
