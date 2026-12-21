-- Supervisors: DM when the periodic (hourly) update is overdue by the grace minutes (same rule as the app alert).
alter table public.slack_config add column if not exists dm_update boolean not null default true;
