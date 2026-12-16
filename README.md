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

## Phase 2: finding businesses

1. Run `supabase/migrations/0002_phase2.sql` in the Supabase SQL editor.
2. Add `GOOGLE_PLACES_API_KEY` (and `CRON_SECRET`, any long random text) to your environment (Vercel: Settings → Environment Variables), then redeploy.
3. Open **Campaigns**, create one (market, city, category) and press **Run now**. New businesses appear in **Leads**, sorted by priority.

Duplicates are skipped by Google place id, website and phone number, across all campaigns and both markets.
Each run fetches at most 5 result pages (about 100 businesses) and saves at most 100 new leads.

### Scheduled daily run

Enable the `pg_cron` and `pg_net` extensions in Supabase (Database → Extensions), then run this once in the SQL editor. Replace the two placeholders. **Not tested yet on a real project.**

```sql
select cron.schedule('discover-daily', '0 6 * * *', $$
  select net.http_post(
    url := 'https://YOUR-SITE.vercel.app/api/jobs/discover',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET')
  );
$$);
```

Only campaigns marked "scheduled" run. Check Google Cloud pricing and set a budget alert before scheduling.
