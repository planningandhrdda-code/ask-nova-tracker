-- "Confidential material" section of Attachments: Google Drive (or other https) links shown as folders.
-- The manager adds them and chooses who sees each one: only the manager, supervisors too, or supervisors + assistants.
create table if not exists public.material_links (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  url text not null check (url ~* '^https://[^[:space:]]+$'),
  color text not null default 'purple',
  visible_to text not null default 'manager' check (visible_to in ('manager', 'staff', 'team')),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.material_links enable row level security;
create policy "read material links" on public.material_links for select to authenticated
  using (is_manager() or (visible_to in ('staff', 'team') and is_staff()) or (visible_to = 'team' and my_role() = 'assistant'));
create policy "manager material links" on public.material_links for all to authenticated using (is_manager()) with check (is_manager());
revoke all on public.material_links from anon;
