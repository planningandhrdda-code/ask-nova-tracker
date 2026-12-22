-- Training section (applied via Supabase MCP 2026-12-22 as trainee_role, training_plans, training_notify).
-- New role 'trainee' (sees only Training + My Account), profiles.training_lead (Reem Sherif),
-- tables training_plans / training_plan_trainees / training_items (session|workshop) / training_progress,
-- helpers can_edit_training() + in_training_plan(), RLS (staff read all, lead/manager write, trainees own progress),
-- trigger training_items_notify -> notify() trainees + the person running the discussion/workshop.
alter type public.user_role add value if not exists 'trainee';
alter table public.profiles add column if not exists training_lead boolean not null default false;
-- (see the Supabase migration history for the full table / policy / trigger SQL)
