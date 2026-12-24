-- 13: creates roster_sends, what the coaches were last sent for each week ("Send to coaches"). Safe to run twice.
-- `roster` is a copy of the week as it was in the picture, so the site can tell whether it changed since.
-- RLS is on with no policies, so only the Edge Functions (service role) can read or write it.
-- Run this BEFORE deploying the roster Edge Function that reads it. Only adds a table: nothing existing changes.

create table if not exists public.roster_sends (
  week_id date primary key,                 -- the week's Monday, as in roster_weeks
  sent_at timestamptz not null default now(),
  roster  jsonb not null                    -- { days, availability }
);
alter table public.roster_sends enable row level security;
