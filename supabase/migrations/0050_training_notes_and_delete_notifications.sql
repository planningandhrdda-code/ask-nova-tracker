-- 1) Trainees upload their notes for a training session. The file is kept in the private bucket training-notes
--    and copied to the team's Google Drive folder by the edge function training-notes (through a Google Apps Script).
create table if not exists public.training_notes (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.training_items(id) on delete cascade,
  trainee_id uuid not null references public.profiles(id) on delete cascade,
  file_name text not null check (length(file_name) between 1 and 200),
  mime text,
  size_bytes bigint not null default 0,
  storage_path text not null unique,
  drive_file_id text,
  drive_url text,
  drive_error text,
  created_at timestamptz not null default now()
);
create index if not exists training_notes_item on public.training_notes (item_id, trainee_id);
alter table public.training_notes enable row level security;
create policy "read notes" on public.training_notes for select to authenticated using (is_staff() or trainee_id = auth.uid());
create policy "trainee adds own notes" on public.training_notes for insert to authenticated with check (
  trainee_id = auth.uid() and split_part(storage_path, '/', 1) = auth.uid()::text
  and drive_file_id is null and drive_url is null and drive_error is null
  and exists (select 1 from public.training_items i where i.id = item_id and i.kind = 'session' and in_training_plan(i.plan_id)));

insert into storage.buckets (id, name, public, file_size_limit) values ('training-notes', 'training-notes', false, 26214400) on conflict (id) do nothing;
create policy "read training-notes" on storage.objects for select to authenticated
  using (bucket_id = 'training-notes' and ((storage.foldername(name))[1] = auth.uid()::text or is_staff()));
create policy "upload training-notes" on storage.objects for insert to authenticated
  with check (bucket_id = 'training-notes' and (storage.foldername(name))[1] = auth.uid()::text);

-- Google Drive connection (manager only). The folder id and key live here, never in the public code.
create table if not exists public.drive_config (
  id int primary key default 1 check (id = 1),
  folder_id text,
  script_url text check (script_url is null or script_url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'),
  script_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);
alter table public.drive_config enable row level security;
create policy "manager reads drive config" on public.drive_config for select to authenticated using (is_manager());
create policy "manager updates drive config" on public.drive_config for update to authenticated using (is_manager()) with check (is_manager());
insert into public.drive_config (id) values (1) on conflict (id) do nothing;

-- 2) People can clear their own notifications. The row is kept and only hidden: its dedupe_key is what stops the
--    alert jobs from creating (and pushing to the phone) the same reminder again.
alter table public.notifications add column if not exists deleted_at timestamptz;
create index if not exists notifications_user_visible on public.notifications (user_id, created_at desc) where deleted_at is null;
