-- Daily report: assistants count only RESOLVED chats now. chats_handled is kept equal to chats_resolved
-- so older reports/exports keep working.
alter table assistant_daily_reports drop constraint if exists assistant_daily_reports_check;
alter table assistant_daily_reports alter column chats_handled set default 0;
create or replace function trg_handled_follows_resolved() returns trigger language plpgsql as $$
begin new.chats_handled := new.chats_resolved; return new; end $$;
create trigger assistant_daily_reports_handled before insert or update on assistant_daily_reports
  for each row execute function trg_handled_follows_resolved();
update assistant_daily_reports set chats_handled = chats_resolved where chats_handled <> chats_resolved;

-- Supervisor chat review: chat_ref now holds the Student ID; new "Academic question?" yes/no
alter table chat_reviews add column if not exists is_academic boolean;
alter table spot_checks alter column question set default 'Send the Student ID of the chat you are reviewing right now and the number of open chats.';
