-- Places per shift: morning, night until 1 AM, night until 3 AM (0 = no limit).
alter table app_settings
  add column morning_capacity int not null default 0 check (morning_capacity >= 0),
  add column night1_capacity int not null default 0 check (night1_capacity >= 0),
  add column night3_capacity int not null default 0 check (night3_capacity >= 0);

-- Which place a schedule row takes: 'morning', 'night1' or 'night3'.
create or replace function shift_slot(p_shift shift_kind, p_end time) returns text
language sql immutable as $$
  select case when p_shift = 'morning' then 'morning'
              when p_shift = 'night' and p_end = '01:00' then 'night1'
              when p_shift = 'night' then 'night3' end
$$;

-- How many assistants took each place per day (assistants can't read others' rows).
create or replace function shift_counts(p_from date, p_to date)
returns table (work_date date, slot text, taken int)
language sql stable security definer set search_path = public as $$
  select se.work_date, shift_slot(se.shift, se.end_time), count(*)::int
  from schedule_entries se join profiles p on p.id = se.user_id
  where p.role = 'assistant' and se.shift <> 'off' and se.work_date between p_from and p_to
    and se.user_id <> auth.uid()
  group by 1, 2
$$;
grant execute on function shift_counts(date, date) to authenticated;

-- Stop an assistant from taking a full place (the manager can still add anyone).
create or replace function enforce_shift_capacity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_slot text := shift_slot(new.shift, new.end_time);
  v_cap int;
  v_taken int;
begin
  if v_slot is null or is_manager() then return new; end if;
  if tg_op = 'UPDATE' and old.work_date = new.work_date and shift_slot(old.shift, old.end_time) = v_slot then return new; end if;
  select case v_slot when 'morning' then morning_capacity when 'night1' then night1_capacity else night3_capacity end
    into v_cap from app_settings where id = 1;
  if coalesce(v_cap, 0) = 0 then return new; end if;
  perform pg_advisory_xact_lock(hashtext('slot:' || new.work_date || ':' || v_slot));
  select count(*) into v_taken from schedule_entries se join profiles p on p.id = se.user_id
   where p.role = 'assistant' and se.work_date = new.work_date and se.user_id <> new.user_id
     and shift_slot(se.shift, se.end_time) = v_slot;
  if v_taken >= v_cap then
    raise exception 'The % shift on % is full (% of % places taken). Please choose another day.',
      case v_slot when 'morning' then 'morning' when 'night1' then 'night (until 1 AM)' else 'night (until 3 AM)' end,
      to_char(new.work_date, 'Dy DD Mon'), v_taken, v_cap;
  end if;
  return new;
end $$;

create trigger schedule_capacity before insert or update on schedule_entries
for each row execute function enforce_shift_capacity();
