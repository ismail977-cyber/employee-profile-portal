-- ============================================================================
-- Portal Notifications — migration (003)
-- Project: cx-digital-team-portal (Supabase)
-- Date: 2026-12-06
-- Safe to re-run: IF NOT EXISTS guards throughout.
-- Rollback: see the commented ROLLBACK section at the end of this file.
--
-- HOW TO APPLY (manual — there is no CLI/config in this repo):
--   Supabase Dashboard -> SQL Editor -> paste this file -> Run.
--   This migration is NOT applied. Applying it needs the user's approval.
--
-- Design notes:
-- * In-portal notifications only (bell icon in the header). There is NO
--   email/SMS sending in this portal and none is added here.
-- * All timestamps are timestamptz (true UTC instants), same as the
--   Activity Tracker tables in 001 and the swap tables in 002. Display
--   converts to Asia/Dhaka in the app; never store a wall-clock string.
-- * Access pattern mirrors the leads, activity and swap tables: RLS is
--   ENABLED with NO policies (the anon key is blocked; the Next.js
--   server uses the service_role key and enforces NextAuth role checks
--   on every API route). There is no Supabase Auth in this project, so
--   `authenticated`-role policies would never match anyone.
-- * service_role still needs explicit table GRANTs (RLS bypass is not a
--   grant — a missing grant returns 403 "permission denied for table").
-- * requester_email / partner_email are added to roster_swap_requests so
--   the notification sender knows who to notify without re-reading the
--   Employee Database on every swap event. They are populated at request
--   creation (server-side, from the session + the Employee Database
--   lookup) and are NULL for rows created before this migration — no
--   backfill is needed: production has zero swap requests today.
-- * Seed nothing: no dummy data.
-- ============================================================================

-- 1. In-portal notifications (one row per recipient per event).
create table if not exists public.portal_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,            -- verified session email of the recipient
  type text not null,                       -- e.g. 'swap_submitted', 'swap_completed'
  title text not null,
  message text not null,
  link text not null default '',            -- in-portal path, e.g. '/roster/swap/requests'
  related_request_id uuid references public.roster_swap_requests(id) on delete set null,
  request_code text not null default '',    -- e.g. 'SWAP-20261206-0001'
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists portal_notifications_recipient_unread_idx
  on public.portal_notifications (recipient_email, is_read, created_at desc);
create index if not exists portal_notifications_recipient_created_idx
  on public.portal_notifications (recipient_email, created_at desc);

-- 2. Email columns on swap requests (populated at creation; NULL for
--    older rows, which do not exist in production today).
alter table public.roster_swap_requests
  add column if not exists requester_email text;
alter table public.roster_swap_requests
  add column if not exists partner_email text;

-- RLS: enabled, no policies (server-only access via service_role after
-- NextAuth verification — same pattern as public.leads, the Activity
-- Tracker tables in 001 and the swap tables in 002).
alter table public.portal_notifications enable row level security;

-- Grants: service_role needs explicit table privileges.
grant select, insert, update, delete on public.portal_notifications to service_role;

-- ============================================================================
-- ROLLBACK (run only to fully remove portal notifications — drops all
-- notification rows and the two email columns):
-- drop table if exists public.portal_notifications;
-- alter table public.roster_swap_requests drop column if exists requester_email;
-- alter table public.roster_swap_requests drop column if exists partner_email;
-- ============================================================================
