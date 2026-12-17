-- Running resolved-chats counter during a shift (before the daily report is submitted),
-- so the manager and supervisors can see it live on the dashboard.
create table if not exists live_counts (
  assistant_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  work_date date not null,
  shift shift_kind not null check (shift <> 'off'),
  chats_resolved int not null default 0 check (chats_resolved >= 0),
  updated_at timestamptz not null default now(),
  primary key (assistant_id, work_date, shift)
);
alter table live_counts enable row level security;
create policy "read own or staff" on live_counts for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "insert own" on live_counts for insert to authenticated with check (assistant_id = auth.uid());
create policy "update own" on live_counts for update to authenticated using (assistant_id = auth.uid()) with check (assistant_id = auth.uid());
create policy "delete own or manager" on live_counts for delete to authenticated using (assistant_id = auth.uid() or is_manager());
