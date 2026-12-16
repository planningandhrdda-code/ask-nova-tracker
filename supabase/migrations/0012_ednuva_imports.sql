-- Ednuva Support Chat KPIs imports: the manager uploads the "Export Excel" file from
-- teacher.ednuva.com/support-chat-kpis for a date range; the site compares it with what
-- assistants reported and uses the students' rating automatically.

alter table profiles add column if not exists ednuva_name text;  -- agent name as written on Ednuva

create table ednuva_imports (
  id uuid primary key default gen_random_uuid(),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  file_name text,
  chats_received int,
  chats_responded int,
  imported_by uuid not null default auth.uid() references profiles(id),
  created_at timestamptz not null default now()
);

create table ednuva_agent_stats (
  import_id uuid not null references ednuva_imports(id) on delete cascade,
  agent_name text not null,
  assistant_id uuid references profiles(id) on delete set null,
  resolved int not null default 0,
  responded int not null default 0,
  avg_rating numeric(4,2),
  avg_first_response text,
  primary key (import_id, agent_name)
);
create index on ednuva_agent_stats (assistant_id);

alter table ednuva_imports enable row level security;
alter table ednuva_agent_stats enable row level security;
create policy "staff read ednuva imports" on ednuva_imports for select to authenticated using (is_staff());
create policy "manager writes ednuva imports" on ednuva_imports for all to authenticated using (is_manager()) with check (is_manager());
create policy "read ednuva stats" on ednuva_agent_stats for select to authenticated using (assistant_id = auth.uid() or is_staff());
create policy "manager writes ednuva stats" on ednuva_agent_stats for all to authenticated using (is_manager()) with check (is_manager());
