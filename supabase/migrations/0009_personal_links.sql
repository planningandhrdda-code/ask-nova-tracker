-- Personal sign-in links: one secret token per user. Only the edge functions (service role) read or write it.
create table if not exists personal_links (
  user_id uuid primary key references profiles(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table personal_links enable row level security;
-- no policies: not readable by anon/authenticated clients
