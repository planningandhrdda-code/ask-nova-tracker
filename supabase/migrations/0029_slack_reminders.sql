-- Slack shift reminders (Ask Nova Bot).
--  * profiles.slack_user_id: each person's Slack account (set by the manager in Settings > Slack).
--  * slack_config: single row of options (manager reads/writes). The bot token is NOT here.
--  * slack_secret: bot token + cron key, no policies at all (only the edge function's service role reads it).
--  * slack_sent: what was already sent, so each reminder goes once.
--  * pg_cron job slack-reminders every 5 min calls the edge function slack-reminders.
create extension if not exists pg_net;

alter table profiles add column if not exists slack_user_id text;

create table if not exists slack_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  channel_id text not null default 'C0BNRDS1NE9',
  daily_post_time time not null default '08:30',
  night_post_time time,                       -- optional 2nd channel post for the night shift (null = off)
  before_minutes int not null default 30 check (before_minutes between 0 and 180),
  late_minutes int not null default 10 check (late_minutes between 1 and 180),
  idle_minutes int not null default 60 check (idle_minutes between 15 and 600),
  dm_before boolean not null default true,
  dm_late boolean not null default true,
  dm_idle boolean not null default true,
  supervisors_too boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into slack_config default values on conflict do nothing;
alter table slack_config enable row level security;
create policy "manager reads slack config" on slack_config for select to authenticated using (is_manager());
create policy "manager writes slack config" on slack_config for update to authenticated using (is_manager()) with check (is_manager());

create table if not exists slack_secret (
  id int primary key default 1 check (id = 1),
  bot_token text,
  cron_key text not null default encode(gen_random_bytes(24), 'hex')
);
insert into slack_secret default values on conflict do nothing;
alter table slack_secret enable row level security;   -- no policies: clients can't read it

create table if not exists slack_sent (
  key text primary key,
  user_id uuid references profiles(id) on delete cascade,
  kind text not null,
  sent_at timestamptz not null default now(),
  ok boolean not null default true,
  error text
);
alter table slack_sent enable row level security;
create policy "manager reads slack log" on slack_sent for select to authenticated using (is_manager());
create index if not exists slack_sent_at on slack_sent (sent_at desc);

-- Manager saves the bot token (write-only from the app).
create or replace function set_slack_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_manager() then raise exception 'Only the manager can do this'; end if;
  update slack_secret set bot_token = nullif(trim(p_token), '') where id = 1;
end $$;
create or replace function slack_token_saved() returns boolean
language sql stable security definer set search_path = public as
$$ select is_manager() and (select bot_token is not null from slack_secret where id = 1) $$;
revoke execute on function set_slack_token(text) from public, anon;
revoke execute on function slack_token_saved() from public, anon;
grant execute on function set_slack_token(text) to authenticated;
grant execute on function slack_token_saved() to authenticated;

-- Every 5 minutes: ask the edge function to send what is due.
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
end $$;
revoke execute on function slack_tick() from public, anon, authenticated;

select cron.schedule('slack-reminders', '*/5 * * * *', 'select public.slack_tick()');
select cron.schedule('slack-sent-cleanup', '40 1 * * *', $$delete from public.slack_sent where sent_at < now() - interval '2 months'$$);
