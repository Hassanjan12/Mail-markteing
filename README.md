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

## Phase 3: website check + email finding

1. Run `supabase/migrations/0003_phase3.sql` in the Supabase SQL editor.
2. Open **Leads** and press **Check websites & find emails**. Each press checks the next 8 leads (highest priority first), in about a minute at most.

What it does for each lead:
- **No website** → marked "no website" (top prospect, reach them by phone/Instagram). Status `no_email`.
- **Only a Facebook/Instagram page** → marked "social page only". Social networks are never scraped.
- **Own website** → reads robots.txt first and skips the site if it disallows us. Visits the homepage and up to 3 contact/about pages (300 ms apart, 8 s timeout, clear User-Agent).
- **Score (0–100, higher = better site)**: no HTTPS, not mobile-friendly, slow (measured from the server, an indication only), old copyright year, missing title/description, very old HTML. Each problem is saved in plain language for the email.
- **Email**: only an address the business published itself: role inboxes (office@, contact@, info@, rezervari@ …) or brand-named ones. Addresses that look like a named person's (andrei.popescu@, dr.melnic@) are never kept. Emails are never guessed. The page where it was found and the date are saved.
- Sites that don't load are retried up to 3 times, then marked "unreachable".

Scheduled: call `/api/jobs/enrich` the same way as the discover job (e.g. every 15 minutes).

## Phases 4–8: AI emails, sending, replies, reminder, dashboard, one click

Run `supabase/migrations/0004_phase4_8.sql` in the Supabase SQL editor.

### What you need to add (Vercel → Settings → Environment Variables, then Redeploy)

| Variable | What |
|---|---|
| `ANTHROPIC_API_KEY` | Key from console.anthropic.com (writes and sorts the emails). Pay-as-you-go: set a monthly limit there. |
| `CLAUDE_MODEL` | Optional. Default `claude-opus-5-5`. Settings page overrides it. |
| `MAIL_RO_SMTP_HOST`, `MAIL_RO_SMTP_PORT` (587), `MAIL_RO_USER`, `MAIL_RO_PASS`, `MAIL_RO_FROM` (optional) | Mailbox used for Romania (sending). |
| `MAIL_RO_IMAP_HOST`, `MAIL_RO_IMAP_PORT` (993) | Same mailbox, for reading replies. |
| `MAIL_LB_*` | Same for Lebanon (can be the same mailbox). |
| `CRON_SECRET` | Long random text, protects the scheduled jobs. |

Use a separate sending domain with SPF, DKIM and DMARC set up, and warm it up slowly (a few emails a day for 2–3 weeks).

### Daily use

1. **Settings**: your real name, signature with contact details (legally required), test email, summary email. Dry run stays ON.
2. **Overview → Run everything now**: reads replies (STOP first) → checks websites → writes 1–2 emails → sends approved ones (inside hours and limits). Press again to continue.
3. **Review Queue**: check facts, edit, Approve / Skip / Rewrite. With dry run ON, approved emails go only to your test address.
4. **Inbox**: replies sorted automatically (interested / question / not interested / STOP / auto-reply / complaint). Change a label if wrong.
5. **Follow-ups**: after 28 days with no answer, press once to send the ONE reminder (same thread). Never a third email.
6. When you are happy with ~20 emails and a lawyer has checked the setup: untick Dry run. Optionally turn on Auto-approve and Autopilot per market.

### Safety rules built in

- Max 2 outgoing emails per business (checked right before every send).
- Opt-out list checked right before every send; STOP replies (ro/ar/fr/en words) are caught by fixed rules, not AI, and added instantly; both markets.
- Signature and STOP line are added by the code, not the AI, so they are always present.
- Sending only Mon–Fri inside each market's hours, max per day (rolling 24 h), 2 per market per run.
- Safety brake: market pauses when bounces exceed 5% (or 2 bounces before 10 emails), or on any spam complaint.
- Dry run ON by default.
- Leads that never responded are deleted after the retention period (default 6 months); the opt-out list is kept.

### Autopilot schedule (pg_cron) — not tested on a real project yet

```sql
select cron.schedule('outreach-tick', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://YOUR-SITE.vercel.app/api/jobs/tick',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 60000
  );
$$);
```

It only works on markets where **Autopilot** is ticked in Settings. It also runs at most one scheduled campaign search per run (each campaign at most every 20 h), housekeeping and the daily summary.

Not built yet: public website-check page, demo request form.
