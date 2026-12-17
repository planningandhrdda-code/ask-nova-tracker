-- Office (on-ground) assistants choose where they work each morning: at the office or from home.
alter table schedule_entries add column if not exists work_place text check (work_place in ('office', 'home'));

-- Shift places (capacity) are for online assistants only; the office team is counted separately.
create or replace function shift_counts(p_from date, p_to date)
returns table (work_date date, slot text, taken int)
language sql stable security definer set search_path = public as $$
  select se.work_date, shift_slot(se.shift, se.end_time), count(*)::int
  from schedule_entries se join profiles p on p.id = se.user_id
  where p.role = 'assistant' and coalesce(p.category, 'online') <> 'on_ground'
    and se.shift <> 'off' and se.work_date between p_from and p_to
    and se.user_id <> auth.uid()
  group by 1, 2
$$;

create or replace function enforce_shift_capacity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_slot text := shift_slot(new.shift, new.end_time);
  v_cap int;
  v_taken int;
begin
  if v_slot is null or is_manager() then return new; end if;
  if exists (select 1 from profiles where id = new.user_id and category = 'on_ground') then return new; end if;
  if tg_op = 'UPDATE' and old.work_date = new.work_date and shift_slot(old.shift, old.end_time) = v_slot then return new; end if;
  select case v_slot when 'morning' then morning_capacity when 'night1' then night1_capacity else night3_capacity end
    into v_cap from app_settings where id = 1;
  if coalesce(v_cap, 0) = 0 then return new; end if;
  perform pg_advisory_xact_lock(hashtext('slot:' || new.work_date || ':' || v_slot));
  select count(*) into v_taken from schedule_entries se join profiles p on p.id = se.user_id
   where p.role = 'assistant' and coalesce(p.category, 'online') <> 'on_ground'
     and se.work_date = new.work_date and se.user_id <> new.user_id
     and shift_slot(se.shift, se.end_time) = v_slot;
  if v_taken >= v_cap then
    raise exception 'The % shift on % is full (% of % places taken). Please choose another day.',
      case v_slot when 'morning' then 'morning' when 'night1' then 'night (until 1 AM)' else 'night (until 3 AM)' end,
      to_char(new.work_date, 'Dy DD Mon'), v_taken, v_cap;
  end if;
  return new;
end $$;

-- Existing office-team morning rows: at the office.
update schedule_entries se set work_place = 'office'
  from profiles p where p.id = se.user_id and p.category = 'on_ground' and se.shift = 'morning' and se.work_place is null;
