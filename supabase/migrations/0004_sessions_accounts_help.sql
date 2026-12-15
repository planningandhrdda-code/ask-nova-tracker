alter table discussion_sessions add column if not exists title text;

create table account_passwords (
  user_id uuid primary key references profiles(id) on delete cascade,
  password text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id)
);
alter table account_passwords enable row level security;
create policy "manager reads passwords" on account_passwords for select to authenticated using (is_manager());

create table help_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid() references profiles(id),
  category text not null,
  message text not null,
  urgency text not null default 'normal' check (urgency in ('normal','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','done')),
  manager_reply text,
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
alter table help_requests enable row level security;
create policy "read own or manager" on help_requests for select to authenticated using (requester_id = auth.uid() or is_manager());
create policy "ask for help" on help_requests for insert to authenticated with check (requester_id = auth.uid());
create policy "manager answers" on help_requests for update to authenticated using (is_manager()) with check (is_manager());

create or replace function trg_help_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform notify_managers('help', case when new.urgency = 'urgent' then 'URGENT help request from ' else 'Help request from ' end || name_of(new.requester_id) || ' · ' || new.category, new.message, '/help-requests');
  elsif new.manager_reply is distinct from old.manager_reply or new.status is distinct from old.status then
    perform notify(new.requester_id, 'help', 'The manager replied to your request (' || replace(new.status, '_', ' ') || ')', new.manager_reply, '/help');
  end if;
  return new;
end $$;
create trigger help_requests_notify after insert or update on help_requests for each row execute function trg_help_notify();
revoke execute on function trg_help_notify() from public, anon, authenticated;
