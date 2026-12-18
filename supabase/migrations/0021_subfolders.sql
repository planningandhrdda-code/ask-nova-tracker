-- Folders inside folders for Student's attachments.
alter table public.attachment_folders add column if not exists parent_id uuid references public.attachment_folders(id) on delete cascade;
create index if not exists attachment_folders_parent on public.attachment_folders(parent_id);
