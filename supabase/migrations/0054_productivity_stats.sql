-- Numbers for the Productivity page, added up on the server so the page loads fast on a long period.
-- Staff only: both check is_staff() once (checking every review row one by one took 8 seconds) and give nothing to anyone else.

-- Chats marked resolved per work day and hour (Cairo). Increases of 8 or more in one go are a number typed at once,
-- so they say nothing about the hour and are left out here.
create or replace function public.productivity_hours(p_from date, p_to date)
returns table (work_date date, hour int, chats int)
language sql stable security definer set search_path = public as $$
  with steps as (
    select l.work_date, l.at,
      l.chats_resolved - coalesce(lag(l.chats_resolved) over (partition by l.assistant_id, l.work_date, l.shift order by l.at, l.id), 0) as d
    from resolved_count_log l where (select is_staff()) and l.work_date between p_from and p_to)
  select s.work_date, extract(hour from s.at at time zone 'Africa/Cairo')::int, sum(s.d)::int
  from steps s where s.d < 8 group by 1, 2
$$;

-- Reviewed chats per assistant and shift: how many of each type, and the quality scores.
create or replace function public.productivity_reviews(p_from date, p_to date)
returns table (assistant_id uuid, work_date date, shift text, academic int, exam int, other int, untyped int, score_sum int, score_n int)
language sql stable security definer set search_path = public as $$
  select r.assistant_id, s.work_date, s.shift::text,
    count(*) filter (where t.k = 'academic')::int, count(*) filter (where t.k = 'exam')::int,
    count(*) filter (where t.k = 'other')::int, count(*) filter (where t.k is null)::int,
    coalesce(sum(coalesce(c.accuracy, 0) + coalesce(c.clarity, 0) + coalesce(c.tone, 0)), 0)::int,
    count(nullif(c.accuracy, 0))::int + count(nullif(c.clarity, 0))::int + count(nullif(c.tone, 0))::int
  from chat_reviews c
  join supervision_records r on r.id = c.record_id
  join supervisor_shifts s on s.id = r.supervisor_shift_id
  cross join lateral (select coalesce(c.chat_type, case when c.is_academic then 'academic' when not c.is_academic then 'other' end) as k) t
  where (select is_staff()) and s.work_date between p_from and p_to
  group by 1, 2, 3
$$;

revoke execute on function public.productivity_hours(date, date), public.productivity_reviews(date, date) from public, anon;
grant execute on function public.productivity_hours(date, date), public.productivity_reviews(date, date) to authenticated;
