-- Applied 2026-12-19 via execute_sql (user request): daily cleanup of audit_log entries older than 3 months.
-- 01:30 UTC = 03:30 Cairo.
select cron.schedule('audit-log-cleanup', '30 1 * * *', $$delete from public.audit_log where at < now() - interval '3 months'$$);
