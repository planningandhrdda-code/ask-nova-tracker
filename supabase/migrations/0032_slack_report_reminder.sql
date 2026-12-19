-- Missing report reminder: DM after the shift ends (assistant daily report / supervisor final report), repeated until submitted.
alter table public.slack_config
  add column if not exists dm_report boolean not null default true,
  add column if not exists report_after_minutes int not null default 15,
  add column if not exists report_every_minutes int not null default 60,
  add column if not exists report_max_hours int not null default 24;
