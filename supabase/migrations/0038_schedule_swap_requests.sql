-- Applied via MCP 2026-12-20: swap requests (schedule_change_requests.swap_date / swap_from_shift),
-- notify text "asked to swap two days", rpc apply_schedule_swap(p_id) (manager only): the two days' entries change places.
alter table public.schedule_change_requests add column if not exists swap_date date, add column if not exists swap_from_shift shift_kind;
