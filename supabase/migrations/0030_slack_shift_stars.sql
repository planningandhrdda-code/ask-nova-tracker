-- End-of-shift "Shift stars" post (top 2 assistants by resolved chats). Applied via MCP.
alter table slack_config add column if not exists stars_enabled boolean not null default true;
alter table slack_config add column if not exists stars_morning_time time not null default '18:30';
alter table slack_config add column if not exists stars_night_time time not null default '03:30';
