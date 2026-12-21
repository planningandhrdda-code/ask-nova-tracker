-- Applied via MCP 2026-12-21: chat_reviews.chat_type ('academic'|'exam'|'other'), backfilled from is_academic; trigger chat_reviews_sync_type keeps is_academic in step.
alter table public.chat_reviews add column if not exists chat_type text check (chat_type in ('academic', 'exam', 'other'));
