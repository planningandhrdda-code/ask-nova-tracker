-- Manager chooses which kinds of activity data to delete (accounts, passwords and settings are always kept).
create or replace function reset_selected(confirm text, parts text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'Only the Academic Manager can reset the app'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  if coalesce(array_length(parts, 1), 0) = 0 then raise exception 'Choose at least one thing to delete'; end if;
  if 'schedules' = any(parts) then
    delete from schedule_change_requests where true; delete from schedule_entries where true;
  end if;
  if 'attendance' = any(parts) then
    delete from report_corrections where true; delete from assistant_daily_reports where true; delete from attendance where true;
  end if;
  if 'supervision' = any(parts) then
    delete from shift_assignments where true; delete from chat_reviews where true; delete from supervision_records where true;
    delete from supervisor_updates where true; delete from spot_checks where true; delete from supervisor_shifts where true;
  end if;
  if 'lessons' = any(parts) then
    delete from discussion_attendance where true; delete from discussion_sessions where true; delete from lesson_views where true; delete from lessons where true;
  end if;
  if 'evaluations' = any(parts) then delete from monthly_evaluations where true; end if;
  if 'incidents' = any(parts) then delete from incident_attachments where true; delete from incidents where true; end if;
  if 'help' = any(parts) then delete from help_requests where true; end if;
  if 'ednuva' = any(parts) then delete from ednuva_agent_stats where true; delete from ednuva_imports where true; end if;
  if 'notifications' = any(parts) then delete from notifications where true; end if;
  if 'audit' = any(parts) then delete from audit_log where true; end if;
end $$;
revoke execute on function reset_selected(text, text[]) from public, anon;
grant execute on function reset_selected(text, text[]) to authenticated;
