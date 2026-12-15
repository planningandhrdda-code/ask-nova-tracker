-- 1) Manager-only full reset of activity data (accounts, passwords and settings are kept)
create or replace function reset_activity_data(confirm text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'Only the Academic Manager can reset the app'; end if;
  if confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  delete from chat_reviews where true; delete from supervision_records where true; delete from supervisor_updates where true;
  delete from spot_checks where true; delete from supervisor_shifts where true;
  delete from report_corrections where true; delete from assistant_daily_reports where true; delete from attendance where true;
  delete from schedule_change_requests where true; delete from schedule_entries where true;
  delete from discussion_attendance where true; delete from discussion_sessions where true; delete from lesson_views where true; delete from lessons where true;
  delete from monthly_evaluations where true; delete from incident_attachments where true; delete from incidents where true;
  delete from help_requests where true; delete from notifications where true; delete from audit_log where true;
end $$;
revoke execute on function reset_activity_data(text) from public, anon;
grant execute on function reset_activity_data(text) to authenticated;

create policy "manager deletes evidence" on storage.objects for delete to authenticated using (bucket_id = 'evidence' and is_manager());

-- 2) Assistants can edit / delete what they wrote (every change stays in the audit log)
alter table assistant_daily_reports add column if not exists edited_at timestamptz;
create or replace function trg_mark_edited() returns trigger language plpgsql as $$
begin new.edited_at := now(); return new; end $$;
create trigger assistant_daily_reports_edited before update on assistant_daily_reports for each row execute function trg_mark_edited();

create policy "edit own report" on assistant_daily_reports for update to authenticated using (assistant_id = auth.uid()) with check (assistant_id = auth.uid());
create policy "delete own report" on assistant_daily_reports for delete to authenticated using (assistant_id = auth.uid() or is_manager());
drop policy "check out" on attendance;
create policy "edit own attendance" on attendance for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own attendance" on attendance for delete to authenticated using (user_id = auth.uid() or is_manager());
create trigger attendance_audit after insert or update or delete on attendance for each row execute function audit_trigger();

-- incidents: reporter can edit/delete while still open, but cannot touch review fields
create policy "edit own open incident" on incidents for update to authenticated using (reported_by = auth.uid() and status = 'open') with check (reported_by = auth.uid());
create policy "delete own open incident" on incidents for delete to authenticated using ((reported_by = auth.uid() and status = 'open') or is_manager());
create policy "delete own attachment" on incident_attachments for delete to authenticated using (uploaded_by = auth.uid() or is_manager());
create or replace function trg_protect_incident() returns trigger language plpgsql as $$
begin
  if not is_staff() then
    new.status := old.status; new.assigned_to := old.assigned_to; new.resolution_notes := old.resolution_notes; new.resolved_at := old.resolved_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger incidents_protect before update on incidents for each row execute function trg_protect_incident();

-- help requests: requester can edit/delete while open, cannot set reply/status
create policy "edit own open request" on help_requests for update to authenticated using (requester_id = auth.uid() and status = 'open') with check (requester_id = auth.uid());
create policy "delete own open request" on help_requests for delete to authenticated using ((requester_id = auth.uid() and status = 'open') or is_manager());
create or replace function trg_protect_help() returns trigger language plpgsql as $$
begin
  if not is_manager() then new.status := old.status; new.manager_reply := old.manager_reply; new.replied_at := old.replied_at; end if;
  return new;
end $$;
create trigger help_requests_protect before update on help_requests for each row execute function trg_protect_help();

-- schedule: own entries can be deleted for today or later (approved ones too)
drop policy "own schedule delete" on schedule_entries;
create policy "own schedule delete" on schedule_entries for delete to authenticated
  using ((user_id = auth.uid() and work_date >= (now() at time zone 'Africa/Cairo')::date) or is_manager());
