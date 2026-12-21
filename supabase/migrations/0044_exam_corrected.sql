-- Applied via MCP 2026-12-21: chat_reviews.exam_corrected (Corrected / Not corrected for exam corrections)
alter table public.chat_reviews add column if not exists exam_corrected boolean;
