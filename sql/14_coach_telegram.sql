-- 14: creates coach_telegram, which coach a Telegram account belongs to (the coach taps their own name). Safe to run twice.
-- RLS is on with no policies, so only the Edge Functions (service role) can read or write it.
-- Run this BEFORE deploying the coach-bot Edge Function. Only adds a table: nothing existing changes.

create table if not exists public.coach_telegram (
  telegram_id bigint primary key,
  coach_id    integer not null references public.coaches (id) on delete cascade,
  linked_at   timestamptz not null default now()
);
alter table public.coach_telegram enable row level security;
