-- Keep live_counts in step with the submitted daily report.
-- Why: once an assistant presses "Submit report", every later + / - saves to
-- assistant_daily_reports only, so live_counts stays at the number it had at submit time
-- (e.g. Hagar, Tuqa, Jana Soliman on Dec 19 stuck at 1). The app screens already prefer the
-- report, but anything reading live_counts alone (exports, outside reports) sees the old number.

-- 1) Whenever a report is inserted or its count changes, copy the count into live_counts.
create or replace function public.sync_live_from_report()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' or new.chats_resolved is distinct from old.chats_resolved then
    insert into live_counts (assistant_id, work_date, shift, chats_resolved, updated_at)
    values (new.assistant_id, new.work_date, new.shift, coalesce(new.chats_resolved, 0), now())
    on conflict (assistant_id, work_date, shift)
    do update set chats_resolved = excluded.chats_resolved, updated_at = excluded.updated_at
    where live_counts.chats_resolved is distinct from excluded.chats_resolved;
  end if;
  return new;
end $function$;

drop trigger if exists trg_sync_live_from_report on public.assistant_daily_reports;
create trigger trg_sync_live_from_report
  after insert or update of chats_resolved on public.assistant_daily_reports
  for each row execute function public.sync_live_from_report();

-- 2) Don't log a live_counts change twice: once a report exists, the report's own trigger
--    already writes the number to resolved_count_log.
create or replace function public.log_resolved_count()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_table_name = 'live_counts' and exists (
       select 1 from assistant_daily_reports d
       where d.assistant_id = new.assistant_id and d.work_date = new.work_date and d.shift = new.shift) then
    return new;
  end if;
  if tg_op = 'INSERT' or new.chats_resolved is distinct from old.chats_resolved then
    insert into resolved_count_log (assistant_id, work_date, shift, chats_resolved) values (new.assistant_id, new.work_date, new.shift, coalesce(new.chats_resolved, 0));
  end if;
  return new;
end $function$;

-- 3) Correct the past: set every live count to its submitted report's number
--    (adds a row where the assistant submitted without ever pressing +).
--    resolved_count_log is not touched (step 2 skips it), so the time-split numbers stay as they are.
insert into live_counts (assistant_id, work_date, shift, chats_resolved, updated_at)
select d.assistant_id, d.work_date, d.shift, coalesce(d.chats_resolved, 0), coalesce(d.edited_at, d.submitted_at)
from assistant_daily_reports d
on conflict (assistant_id, work_date, shift)
do update set chats_resolved = excluded.chats_resolved, updated_at = excluded.updated_at
where live_counts.chats_resolved is distinct from excluded.chats_resolved;
