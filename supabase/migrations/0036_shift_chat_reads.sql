-- Applied 2026-12-20 via MCP: read receipts for shift chat (seen-by list).
create table if not exists public.shift_chat_reads (
  work_date date not null, shift shift_kind not null,
  supervisor_id uuid not null references public.profiles(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (work_date, shift, supervisor_id, user_id)
);
alter table public.shift_chat_reads enable row level security;
create policy "read chat reads" on public.shift_chat_reads for select to authenticated using (in_sup_chat(work_date, shift, supervisor_id));
create policy "add my chat read" on public.shift_chat_reads for insert to authenticated with check (user_id = auth.uid() and in_sup_chat(work_date, shift, supervisor_id));
create policy "update my chat read" on public.shift_chat_reads for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
alter publication supabase_realtime add table public.shift_chat_reads;
