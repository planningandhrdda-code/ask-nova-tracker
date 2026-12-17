-- Manager deletes a supervisor shift (for example one opened by mistake) with everything recorded in it.
create or replace function delete_supervisor_shift(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s supervisor_shifts;
begin
  if not is_manager() then raise exception 'Only the Academic Manager can delete a supervisor shift'; end if;
  select * into s from supervisor_shifts where id = p_id;
  if not found then raise exception 'Shift not found'; end if;
  delete from supervision_records where supervisor_shift_id = p_id;   -- chat_reviews go with them (on delete cascade)
  delete from supervisor_updates where supervisor_shift_id = p_id;
  delete from shift_assignments where supervisor_id = s.supervisor_id and work_date = s.work_date and shift = s.shift;
  delete from supervisor_shifts where id = p_id;
end $$;
revoke all on function delete_supervisor_shift(uuid) from public, anon;
grant execute on function delete_supervisor_shift(uuid) to authenticated;
