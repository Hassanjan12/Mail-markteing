-- Phase 2: lead finding support. Run in the Supabase SQL editor.
alter table leads
  add column if not exists website_host text,   -- normalised host, used to avoid duplicates
  add column if not exists phone_digits text;   -- digits only, used to avoid duplicates
create index if not exists leads_website_host_idx on leads(website_host) where website_host is not null;
create index if not exists leads_phone_digits_idx on leads(phone_digits) where phone_digits is not null;

alter table campaigns
  add column if not exists last_run_at timestamptz,
  add column if not exists last_run_counts jsonb;
