-- Free Demo Outreach Engine: core schema (Phase 1)
-- Run in the Supabase SQL editor, or with `supabase db push`.

create extension if not exists pgcrypto;

-- ---------- Access control: only listed admin users can read/write anything ----------
create table admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_users where user_id = auth.uid());
$$;

-- ---------- Markets ----------
create table markets (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('RO','LB')),
  name text not null,
  timezone text not null,
  default_languages text[] not null,
  send_hours_start int not null default 9 check (send_hours_start between 0 and 23),
  send_hours_end int not null default 17 check (send_hours_end between 1 and 24),
  daily_send_limit int not null default 15,
  mailbox_ref text,                       -- name of env-var group, e.g. RO -> MAIL_RO_*
  auto_approve boolean not null default false,
  paused boolean not null default false,  -- safety brake
  paused_reason text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- Campaigns ----------
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references markets(id),
  name text not null,
  city text not null,
  category text not null,
  language text,                          -- null = decide per business
  status text not null default 'active' check (status in ('active','paused','done')),
  auto_run boolean not null default false,
  run_schedule text,                      -- cron expression
  max_new_per_run int not null default 50,
  ab_enabled boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- Leads ----------
create table leads (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references markets(id),
  campaign_id uuid references campaigns(id) on delete set null,
  place_id text,                          -- Google place id (allowed to be stored long-term)
  business_name text not null,
  category text,
  address text,
  city text,
  phone text,
  website_url text,
  rating numeric(2,1),
  review_count int,
  email text,
  email_source_url text,
  email_found_at timestamptz,
  website_score int check (website_score between 0 and 100),
  website_issues jsonb not null default '[]',
  business_profile jsonb,
  language text,                          -- 'ro' | 'ar-lb' | 'en' | 'fr'
  priority_score int not null default 0,
  status text not null default 'found' check (status in (
    'found','enriched','no_email','draft_ready','approved','sent','replied','interested',
    'question','not_interested','opted_out','bounced','followup_sent','closed_no_reply',
    'demo_in_progress','won','lost')),
  notes text,
  demo_url text,
  ab_variant text check (ab_variant in ('A','B')),
  public_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  first_sent_at timestamptz,
  followup_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index leads_place_id_key on leads(place_id) where place_id is not null;
create index leads_market_status_idx on leads(market_id, status);
create index leads_email_idx on leads(lower(email));

-- ---------- Emails (drafts, sent, inbound) ----------
create table emails (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  kind text not null check (kind in ('initial','followup','manual','inbound')),
  approval_state text not null default 'draft' check (approval_state in ('draft','approved','skipped','sent')),
  subject text,
  body text,
  facts_used jsonb not null default '[]',   -- facts shown next to the draft for verification
  variant text check (variant in ('A','B')),
  message_id text,
  in_reply_to text,
  sent_at timestamptz,
  received_at timestamptz,
  classification text check (classification in ('interested','question','not_interested','unsubscribe','auto_reply','bounce')),
  classification_confidence numeric(3,2),
  created_at timestamptz not null default now()
);
create index emails_lead_idx on emails(lead_id);
create index emails_message_id_idx on emails(message_id);
-- Hard guarantee: at most one initial and one follow-up per lead, even if a job runs twice.
create unique index emails_one_initial on emails(lead_id) where kind = 'initial';
create unique index emails_one_followup on emails(lead_id) where kind = 'followup';

-- ---------- Suppression ----------
create table suppression_list (
  id uuid primary key default gen_random_uuid(),
  email text,
  domain text,
  reason text not null,
  created_at timestamptz not null default now(),
  check (email is not null or domain is not null)
);
create index suppression_email_idx on suppression_list(lower(email));
create index suppression_domain_idx on suppression_list(lower(domain));

-- ---------- Settings (single row) ----------
create table settings (
  id int primary key default 1 check (id = 1),
  sender_name text,
  studio_name text,
  signature text,
  style_guide text,
  example_emails jsonb not null default '[]',
  prompt_templates jsonb not null default '{}',   -- per language
  followup_after_days int not null default 28,
  closed_after_followup_days int not null default 14,
  retention_months int not null default 6,
  booking_url text,
  summary_email text,
  test_email text,
  claude_model text,
  dry_run boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1);

-- ---------- Demo requests, jobs, activity ----------
create table demo_requests (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  answers jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  market_id uuid references markets(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','error')),
  counts jsonb not null default '{}',
  error text
);

create table activity_log (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete set null,
  action text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- updated_at trigger
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger leads_touch before update on leads for each row execute function touch_updated_at();
create trigger settings_touch before update on settings for each row execute function touch_updated_at();

-- ---------- Row Level Security on every table ----------
do $$
declare t text;
begin
  foreach t in array array['admin_users','markets','campaigns','leads','emails','suppression_list',
                           'settings','demo_requests','job_runs','activity_log']
  loop
    execute format('alter table %I enable row level security', t);
    if t <> 'admin_users' then
      execute format('create policy "%1$s admin all" on %1$I for all using (is_admin()) with check (is_admin())', t);
    end if;
  end loop;
end $$;
create policy "admin_users self read" on admin_users for select using (user_id = auth.uid());
-- Background jobs and public pages (website check, demo form) use the service-role key on the server,
-- which bypasses RLS. No table is readable by anonymous visitors.

-- ---------- Explicit privileges ----------
-- Needed when "Grant API access to new tables automatically" is OFF in Supabase.
-- anon (not logged in) gets nothing. RLS above still restricts logged-in users to admins.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant execute on function is_admin() to authenticated, service_role;
