-- Applied 2026-12-20 via MCP (user request): shift chat is cleared after each shift; announcements stay.
-- Edge function shift-chat-cleanup (verify_jwt off; checks x-cleanup-key against private.app_secrets via
-- rpc shift_chat_cleanup_key_ok, service_role only). pg_cron job "shift-chat-cleanup" at minute 5 of every hour
-- posts to it with the key read from private.app_secrets (value generated in the DB, not stored in the repo).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_secrets (name text primary key, value text not null);
insert into private.app_secrets (name, value) values ('shift_chat_cleanup', encode(gen_random_bytes(24), 'hex')) on conflict (name) do nothing;
create or replace function public.shift_chat_cleanup_key_ok(k text) returns boolean
language sql stable security definer set search_path = private, public as $$
  select exists (select 1 from private.app_secrets where name = 'shift_chat_cleanup' and value = k)
$$;
revoke execute on function public.shift_chat_cleanup_key_ok(text) from public, anon, authenticated;
grant execute on function public.shift_chat_cleanup_key_ok(text) to service_role;
select cron.schedule('shift-chat-cleanup', '5 * * * *', $$
  select net.http_post(url := 'https://yyylwofzfzwetvxszmxq.supabase.co/functions/v1/shift-chat-cleanup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-key', (select value from private.app_secrets where name = 'shift_chat_cleanup')),
    body := '{}'::jsonb)
$$);
