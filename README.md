# Free Demo Outreach Engine

Private tool for finding local businesses in Romania and Lebanon and sending them a personal free-demo offer.
**Status: Phase 1 (setup, login, markets, dashboard layout).** Sending is not built yet, so nothing can be emailed.

## What you need to run it

1. **Node.js 20+** (check with `node -v`).
2. A free **Supabase** project (supabase.com → New project).

## Setup, step by step

1. Install packages: `npm install`
2. Copy the settings file: `cp .env.example .env.local`
3. In Supabase → Project settings → API, copy the project URL, `anon` key and `service_role` key into `.env.local`.
4. In Supabase → SQL editor, run these files in order (paste the contents, press Run):
   - `supabase/migrations/0001_schema.sql`
   - `supabase/seed.sql`
5. In Supabase → Authentication → Providers → Email, **turn OFF "Allow new users to sign up"**. Then Authentication → Users → *Add user* with your email and a password.
6. In the SQL editor, make yourself the admin (without this, you can log in but see no data):
   ```sql
   insert into admin_users (user_id) select id from auth.users where email = 'YOUR_EMAIL';
   ```
7. Start it: `npm run dev` and open http://localhost:3000

## Security model

- Every table has Row Level Security. Only users listed in `admin_users` can read or write.
- Background jobs and public per-lead pages use the service-role key on the server only. Never expose it.
- `emails` has unique indexes so a lead can never get more than one initial email and one reminder.

## Scheduled jobs (from Phase 2)

Jobs are Next.js API routes under `/api/jobs/*` (Node runtime, because Nodemailer and IMAP need Node). Supabase `pg_cron` calls them with the `CRON_SECRET`. Details are added with each phase.
