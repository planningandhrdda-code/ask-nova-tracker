-- "Shift rules" picture posted in the channel at the start of each shift. Applied via MCP.
-- Pictures are served from the site: public/slack/shift-rules-<lang>.png
alter table public.slack_config
  add column if not exists rules_enabled boolean not null default false -- turned on (mix) 2026-12-20 after the user picked the version,
  add column if not exists rules_lang text not null default 'mix' check (rules_lang in ('en', 'mix')),
  add column if not exists rules_morning_time time not null default '09:00',
  add column if not exists rules_night_time time not null default '20:00';

-- the 5-minute tick also calls the slack-rules function
create or replace function slack_tick() returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not (select enabled from slack_config where id = 1) then return; end if;
  select cron_key into k from slack_secret where id = 1;
  perform net.http_post(
    url := 'https://yyylwofzfzwetvxszmxq.supabase.co/functions/v1/slack-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('action', 'tick'),
    timeout_milliseconds := 60000);
  if (select rules_enabled from slack_config where id = 1) then
    perform net.http_post(
      url := 'https://yyylwofzfzwetvxszmxq.supabase.co/functions/v1/slack-rules',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
      body := jsonb_build_object('action', 'tick'),
      timeout_milliseconds := 60000);
  end if;
end $$;
revoke execute on function slack_tick() from public, anon, authenticated;
