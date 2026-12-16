-- Phases 4–8: AI drafts, sending, reply tracking, follow-ups, autopilot.
-- Safe to run once in the Supabase SQL Editor (uses "if not exists" where possible).

-- Markets: autopilot switch + where the reply checker stopped reading the inbox.
alter table markets add column if not exists autopilot boolean not null default false;
alter table markets add column if not exists imap_last_uid bigint not null default 0;
alter table markets add column if not exists imap_uidvalidity bigint;

-- Leads: how many times drafting was tried (stops endless retries on errors).
alter table leads add column if not exists draft_attempts int not null default 0;

-- Emails: delivery details.
alter table emails add column if not exists to_email text;
alter table emails add column if not exists from_email text;
alter table emails add column if not exists references_header text;
alter table emails add column if not exists error text;
alter table emails add column if not exists send_attempts int not null default 0;
alter table emails add column if not exists dry_run_sent_at timestamptz;
alter table emails add column if not exists summary text;            -- one-line summary of an inbound reply
alter table emails add column if not exists classified_by text;      -- 'rule' | 'ai' | 'you'

-- Allow "complaint" (spam complaint) as a reply classification: it triggers the safety brake.
alter table emails drop constraint if exists emails_classification_check;
alter table emails add constraint emails_classification_check check (classification in
  ('interested','question','not_interested','unsubscribe','auto_reply','bounce','complaint'));

-- The same inbound message is stored only once (re-running the reply checker is harmless).
create unique index if not exists emails_inbound_msgid on emails(message_id) where kind = 'inbound' and message_id is not null;
create index if not exists emails_state_idx on emails(approval_state, kind);
create index if not exists emails_sent_at_idx on emails(sent_at);

-- Settings: when the last daily summary went out.
alter table settings add column if not exists last_summary_at timestamptz;

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
