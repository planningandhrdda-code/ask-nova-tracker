-- Shift chat: one chat room per work day + shift with the supervisors and assistants of that shift.
-- Messages are text / photo / voice; supervisors (and the manager) can post announcements, which stay
-- visible in that supervisor's later shift chats. Everything else starts fresh every shift.
create table if not exists public.shift_chat_messages (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  shift shift_kind not null,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text', 'photo', 'voice')),
  body text,
  media_path text,
  is_announcement boolean not null default false,
  reply_to uuid references public.shift_chat_messages(id) on delete set null,
  seen_by uuid references public.profiles(id) on delete set null,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shift_chat_room on public.shift_chat_messages (work_date, shift, created_at);
create index if not exists shift_chat_ann on public.shift_chat_messages (sender_id) where is_announcement;
alter table public.shift_chat_messages enable row level security;

-- Is the caller part of this shift (scheduled, checked in, or supervising it)? The manager always is.
create or replace function public.in_shift_chat(d date, sh shift_kind) returns boolean
language sql stable security definer set search_path = public as $$
  select is_manager()
    or exists (select 1 from schedule_entries where user_id = auth.uid() and work_date = d and shift = sh)
    or exists (select 1 from attendance where user_id = auth.uid() and work_date = d and shift = sh)
    or exists (select 1 from supervisor_shifts where supervisor_id = auth.uid() and work_date = d and shift = sh)
$$;
revoke execute on function public.in_shift_chat(date, shift_kind) from anon;

create policy "read shift chat" on public.shift_chat_messages for select to authenticated
  using (is_announcement or in_shift_chat(work_date, shift));
create policy "post in shift chat" on public.shift_chat_messages for insert to authenticated
  with check (sender_id = auth.uid() and in_shift_chat(work_date, shift)
    and (not is_announcement or my_role() in ('supervisor', 'manager')) and seen_by is null);
create policy "delete own chat message" on public.shift_chat_messages for delete to authenticated
  using (sender_id = auth.uid() or is_manager());

-- Supervisors / manager mark an assistant's message as seen.
create or replace function public.shift_chat_seen(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m shift_chat_messages;
begin
  select * into m from shift_chat_messages where id = p_id;
  if m.id is null then raise exception 'Message not found'; end if;
  if not (is_manager() or (my_role() = 'supervisor' and in_shift_chat(m.work_date, m.shift))) then
    raise exception 'Only the shift supervisor can mark messages as seen';
  end if;
  update shift_chat_messages set seen_by = auth.uid(), seen_at = now() where id = p_id and seen_by is null;
end $$;
revoke execute on function public.shift_chat_seen(uuid) from anon;

-- Live updates in the browser.
alter publication supabase_realtime add table public.shift_chat_messages;

-- Photos and voice notes.
insert into storage.buckets (id, name, public, file_size_limit)
values ('shift-chat', 'shift-chat', false, 15728640)
on conflict (id) do nothing;
create policy "read shift-chat" on storage.objects for select to authenticated using (bucket_id = 'shift-chat');
create policy "upload shift-chat" on storage.objects for insert to authenticated with check (bucket_id = 'shift-chat');
create policy "delete shift-chat" on storage.objects for delete to authenticated using (bucket_id = 'shift-chat' and (owner = auth.uid() or is_manager()));
