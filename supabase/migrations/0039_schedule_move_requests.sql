-- Applied via MCP 2026-12-20: "Swap with" = move. schedule_change_requests.to_end_time; apply_schedule_swap(p_id) now
-- removes from_shift on work_date and puts to_shift (to_end_time for nights) on swap_date (same day allowed); other days untouched.
alter table public.schedule_change_requests add column if not exists to_end_time time;
