-- Lets any signed-in user (assistants included) see which supervisors work which shift,
-- so "My week" can show each assistant their supervisor(s). Supervisors' schedule only.
create or replace function public.supervisor_schedule(p_from date, p_to date)
returns table (work_date date, shift text, user_id uuid, end_time time, approved boolean)
language sql stable security definer set search_path = public as $$
  select e.work_date, e.shift::text, e.user_id, e.end_time, e.approved
  from schedule_entries e join profiles p on p.id = e.user_id
  where auth.uid() is not null and p.role = 'supervisor' and p.active
    and e.shift in ('morning', 'night') and e.work_date between p_from and p_to
$$;
revoke all on function public.supervisor_schedule(date, date) from public, anon;
grant execute on function public.supervisor_schedule(date, date) to authenticated;
