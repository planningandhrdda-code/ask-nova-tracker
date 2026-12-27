-- One row per supervisor shift with its supervision records in short form and the number of chats in each, for the month
-- view of the Supervision page and the supervisor comparison on the Productivity page. Reading the same thousands of rows
-- one by one through row level security takes seconds and grows every day. Staff only.
create or replace function public.supervision_brief(p_from date, p_to date)
returns table (supervisor_shift_id uuid, records jsonb)
language sql stable security definer set search_path = public as $$
  select r.supervisor_shift_id, jsonb_agg(jsonb_build_object(
    'assistant_id', r.assistant_id, 'created_at', r.created_at, 'acknowledged_at', r.acknowledged_at,
    'noted', coalesce(r.notes, '') <> '' or coalesce(r.issues, '') <> '', 'chats', c.n, 'resolved', c.res))
  from supervisor_shifts s
  join supervision_records r on r.supervisor_shift_id = s.id
  cross join lateral (select count(*) as n, count(*) filter (where x.resolved) as res from chat_reviews x where x.record_id = r.id) c
  where (select is_staff()) and s.work_date between p_from and p_to
  group by 1
$$;

revoke execute on function public.supervision_brief(date, date) from public, anon;
grant execute on function public.supervision_brief(date, date) to authenticated;

-- Finding a shift's records and a record's chats had no index, so every lookup read the whole table.
create index if not exists chat_reviews_record_id_idx on public.chat_reviews (record_id);
create index if not exists supervision_records_shift_idx on public.supervision_records (supervisor_shift_id);
create index if not exists supervisor_updates_shift_idx on public.supervisor_updates (supervisor_shift_id);
