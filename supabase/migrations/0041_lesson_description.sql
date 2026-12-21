-- Applied via MCP 2026-12-21: lessons.description (shown to assistants on Today + Lessons page)
alter table public.lessons add column if not exists description text;
