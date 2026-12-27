-- When the manager uploads files to Attachments → Students attachments, every active assistant gets one notification
-- per upload (not one per file) saying what was added and in which folder. Tapping it opens that folder.
create or replace function notify_new_files(p_files uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare fid uuid; names text[]; n int; place text; t text; b text; sent int; k text;
begin
  if not is_manager() then raise exception 'Only the Academic Manager can send this'; end if;
  -- One upload goes to one folder.
  select f.folder_id into fid from student_files f where f.id = p_files[1];
  if fid is null then return 0; end if;
  select array_agg(f.name order by f.created_at, f.name), count(*), min(f.id::text) into names, n, k
    from student_files f where f.id = any(p_files) and f.folder_id = fid;
  -- Folder path, e.g. "Worksheets › Chapter 3".
  with recursive up as (
    select a.id, a.name, a.parent_id, 1 as lvl from attachment_folders a where a.id = fid
    union all
    select a.id, a.name, a.parent_id, up.lvl + 1 from attachment_folders a join up on a.id = up.parent_id where up.lvl < 20
  ) select string_agg(trim(up.name), ' › ' order by up.lvl desc) into place from up;
  t := case when n = 1 then '📎 New file in ' || place else '📎 ' || n || ' new files in ' || place end;
  b := array_to_string(names[1:6], E'\n') || case when n > 6 then E'\n+ ' || (n - 6) || ' more' else '' end;
  insert into notifications (user_id, kind, title, body, link, dedupe_key)
  select p.id, 'attachment', t, b, '/attachments?folder=' || fid, 'files:' || k || ':' || p.id
    from profiles p where p.active and p.role = 'assistant'
  on conflict (dedupe_key) do nothing;
  get diagnostics sent = row_count;
  return sent;
end $$;
revoke all on function notify_new_files(uuid[]) from public, anon;
grant execute on function notify_new_files(uuid[]) to authenticated;
