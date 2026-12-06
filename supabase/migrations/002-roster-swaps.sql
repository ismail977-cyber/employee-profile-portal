-- ============================================================================
-- Roster Swap — migration (002)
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
-- * All timestamps are timestamptz (true UTC instants), same as the
--   Activity Tracker tables in 001. Display converts to Asia/Dhaka in
--   the app; never store a wall-clock string here.
-- * Access pattern mirrors the leads and activity tables: RLS is ENABLED
--   on every table with NO policies (the anon key is blocked; the Next.js
--   server uses the service_role key and enforces NextAuth role checks on
--   every API route). There is no Supabase Auth in this project, so
--   `authenticated`-role policies would never match anyone.
-- * service_role still needs explicit table GRANTs (RLS bypass is not a
--   grant — a missing grant returns 403 "permission denied for table").
-- * updated_at is set by the app on writes (same pattern as the leads
--   tables); there is no auto-update trigger.
-- * The roster SHEET stays the source of truth for shifts. These tables
--   hold only the swap workflow state (request, decisions, sync outcome)
--   and its audit trail — never the roster grid itself. The sheet write
--   itself is done by the Apps Script `applySwap` action, which
--   revalidates the two cells against the request before writing.
-- * Roster cell statuses are: on-shift / off / regine / no-roster.
--   The sheet value is 'Regine' (never 'Regime').
-- * Seed nothing: no dummy data.
-- ============================================================================

-- 1. Roster swap requests (one row per swap request, from draft through
--    TL approval to sheet sync). Status flow:
--    draft -> pending_partner -> pending_tl -> approved -> processing
--    -> completed | sync_failed ; partner_rejected / rejected / cancelled
--    are terminal rejections. A sync_failed request may be retried by the
--    app (sync_attempts counts each Apps Script applySwap attempt).
create table if not exists public.roster_swap_requests (
  id uuid primary key default gen_random_uuid(),
  request_code text unique not null,       -- e.g. 'SWAP-2026-12-0001' (app-generated)
  requester_i_help_id text not null,       -- I-help ID, matches the roster sheet column A
  requester_name text not null,
  requester_designation text not null default '',
  partner_i_help_id text not null,
  partner_name text not null,
  partner_designation text not null default '',
  effective_date date not null,            -- the roster day being swapped (yyyy-MM-dd)
  requester_current_raw text not null,     -- requester's cell value at request time (e.g. '14:00-23:00', 'OFF', 'Regine')
  requester_current_label text not null,   -- display label for the current cell
  requester_current_status text not null,  -- on-shift | off | regine | no-roster
  partner_current_raw text not null,
  partner_current_label text not null,
  partner_current_status text not null,    -- on-shift | off | regine | no-roster
  requester_proposed_raw text not null,    -- value to write into the requester's cell
  partner_proposed_raw text not null,      -- value to write into the partner's cell
  reason text not null,
  remarks text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_partner', 'partner_rejected', 'pending_tl', 'approved', 'rejected', 'processing', 'completed', 'sync_failed', 'cancelled')),
  partner_decision text check (partner_decision in ('accepted', 'rejected') or partner_decision is null),
  partner_decision_at timestamptz,
  partner_remarks text not null default '',
  tl_decision text check (tl_decision in ('approved', 'rejected') or tl_decision is null),
  tl_decided_by text,                      -- TL email that approved/rejected
  tl_decided_at timestamptz,
  tl_remarks text not null default '',
  sync_status text not null default 'pending' check (sync_status in ('pending', 'completed', 'failed')),
  sync_attempts integer not null default 0,
  sync_error text,                         -- last applySwap error (e.g. 'roster_changed', 'verify_failed')
  sync_completed_at timestamptz,
  created_by_email text not null,          -- verified session email of the requester
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists roster_swap_requests_status_idx on public.roster_swap_requests (status);
create index if not exists roster_swap_requests_effective_date_idx on public.roster_swap_requests (effective_date);
create index if not exists roster_swap_requests_requester_idx on public.roster_swap_requests (requester_i_help_id);
create index if not exists roster_swap_requests_partner_idx on public.roster_swap_requests (partner_i_help_id);
create index if not exists roster_swap_requests_request_code_idx on public.roster_swap_requests (request_code);

-- 2. Roster swap audit log (append-only; the app never updates or deletes
--    these rows). event examples: request_created, partner_accepted,
--    partner_rejected, tl_approved, tl_rejected, sync_started,
--    sync_completed, sync_failed, cancelled.
create table if not exists public.roster_swap_audit_logs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.roster_swap_requests(id) on delete cascade,
  actor_email text not null,
  actor_role text not null,                -- advisor | team-leader | system
  event text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists roster_swap_audit_logs_request_idx on public.roster_swap_audit_logs (request_id, created_at desc);

-- RLS: enabled on both tables, no policies (server-only access via
-- service_role after NextAuth verification — same pattern as public.leads
-- and the Activity Tracker tables in 001).
alter table public.roster_swap_requests enable row level security;
alter table public.roster_swap_audit_logs enable row level security;

-- Grants: service_role needs explicit table privileges.
grant select, insert, update, delete on public.roster_swap_requests to service_role;
grant select, insert, update, delete on public.roster_swap_audit_logs to service_role;

-- ============================================================================
-- ROLLBACK (run only to fully remove the Roster Swap tables — drops all
-- swap request and audit data):
-- drop table if exists public.roster_swap_audit_logs;
-- drop table if exists public.roster_swap_requests;
-- ============================================================================
