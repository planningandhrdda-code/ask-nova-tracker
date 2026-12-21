-- Weekly lesson: "watch by" deadline (default: the Sunday after release, set in the app) + Slack channel post when a lesson is added.
alter table public.lessons add column if not exists watch_deadline date;
alter table public.slack_config add column if not exists lesson_announce boolean not null default true;
-- This week's lesson came out late (Sun 20 Dec): deadline Wednesday 23 Dec (manager's decision).
update public.lessons set watch_deadline = '2026-12-23' where id = '766717bd-e4ac-41bb-bb95-74f2ad048b1d' and watch_deadline is null;
