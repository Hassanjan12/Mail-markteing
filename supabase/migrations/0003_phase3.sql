-- Phase 3: website check + email finding. Run in the Supabase SQL editor.
alter table leads
  add column if not exists enrich_attempts int not null default 0,
  add column if not exists enriched_at timestamptz;
create index if not exists leads_found_queue_idx on leads(priority_score desc) where status = 'found';
