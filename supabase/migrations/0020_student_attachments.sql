-- "Student's attachments": folders of files that go out to students. Everyone signed in can see and
-- download; only the manager creates folders, uploads, renames and deletes.
create table if not exists public.attachment_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.student_files (
  id uuid primary key default gen_random_uuid(),
  folder_id uuid not null references public.attachment_folders(id) on delete cascade,
  name text not null,
  path text not null unique,
  size bigint,
  mime text,
  uploaded_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists student_files_folder on public.student_files(folder_id);
alter table public.attachment_folders enable row level security;
alter table public.student_files enable row level security;
create policy "read folders" on public.attachment_folders for select to authenticated using (true);
create policy "manager folders" on public.attachment_folders for all to authenticated using (is_manager()) with check (is_manager());
create policy "read student files" on public.student_files for select to authenticated using (true);
create policy "manager student files" on public.student_files for all to authenticated using (is_manager()) with check (is_manager());

insert into storage.buckets (id, name, public, file_size_limit)
values ('student-files', 'student-files', false, 52428800)
on conflict (id) do nothing;
create policy "read student-files" on storage.objects for select to authenticated using (bucket_id = 'student-files');
create policy "manager uploads student-files" on storage.objects for insert to authenticated with check (bucket_id = 'student-files' and is_manager());
create policy "manager updates student-files" on storage.objects for update to authenticated using (bucket_id = 'student-files' and is_manager());
create policy "manager deletes student-files" on storage.objects for delete to authenticated using (bucket_id = 'student-files' and is_manager());

insert into public.attachment_folders (name, created_by)
select 'Work sheets', null where not exists (select 1 from public.attachment_folders where name = 'Work sheets');
