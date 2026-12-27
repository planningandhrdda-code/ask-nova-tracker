-- Chat totals from before the tracker was in use (taken from Ednuva's KPI export). They are one number per assistant for a
-- whole period: no day and no shift. Nobody recorded the chat types: they count as reviewed, academic_pct of the total
-- academic and the rest other. assistant_id is whoever answered them (it can be a supervisor), empty when unknown.
create table if not exists public.past_totals (
  id uuid primary key default gen_random_uuid(),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  agent_name text not null,
  assistant_id uuid references public.profiles(id),
  chats int not null check (chats >= 0),
  student_rating numeric(4,2),
  academic_pct int not null default 60 check (academic_pct between 0 and 100),
  unique (period_from, period_to, agent_name)
);
alter table public.past_totals enable row level security;
create policy "staff read past totals" on public.past_totals for select to authenticated using ((select is_staff()));
