# Ask Nova Team Tracker

Tracking site for the Ask Nova academic support team (Daif Academy): schedules, check-ins, daily reports, supervision evidence, incidents, lesson discussions and monthly evaluations.

- Frontend: Vite + React + Tailwind, deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.
- Backend: Supabase project `ask-nova-tracker` (database, auth, storage, `admin-users` edge function, `ask-nova-alerts` cron job).
- `supabase/migrations` holds the database schema; `supabase/functions` the edge function.
- The Supabase URL and publishable key in `.env` are public by design. All data is protected by row-level security.
