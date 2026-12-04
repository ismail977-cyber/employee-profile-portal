-- ============================================================================
-- Activity Tracker — Phase 1 migration (001)
-- Project: cx-digital-team-portal (Supabase)
-- Date: 2026-12-04
-- Safe to re-run: IF NOT EXISTS / ON CONFLICT guards throughout.
-- Rollback: see the commented ROLLBACK section at the end of this file.
--
-- Design notes:
-- * All timestamps are timestamptz (true UTC instants). Unlike the leads
--   tables (which store Dhaka wall-clock as +00), activity timing MUST be
--   true instants: elapsed time = end_time - start_time has to be exact
--   across browser refreshes, devices and logins. Display converts to
--   Asia/Dhaka in the app; never store a wall-clock string here.
-- * Access pattern mirrors the leads tables: RLS is ENABLED on every table
--   with NO policies (the anon key is blocked; the Next.js server uses the
--   service_role key and enforces NextAuth role checks on every API route).
--   There is no Supabase Auth in this project, so `authenticated`-role
--   policies would never match anyone.
-- * service_role still needs explicit table GRANTs (RLS bypass is not a
--   grant — a missing grant returns 403 "permission denied for table").
-- * updated_at is set by the app on writes (same pattern as the leads
--   tables); there is no auto-update trigger.
-- ============================================================================

-- 1. Activity categories (TL-managed from Activity Settings; no code change
--    needed to add, rename, deactivate or reorder one).
create table if not exists public.activity_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null default 'briefcase',
  description text not null default '',
  display_order integer not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Activity sessions (one row per start -> stop; append-only in spirit:
--    rows are never deleted by the app, only ended or corrected through
--    the reconciliation workflow).
create table if not exists public.activity_sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null,              -- TE id, e.g. 'TE316' (Employee Database)
  employee_email text not null,           -- verified session email
  advisor_name text not null,             -- denormalised for reports (as in leads)
  activity_id uuid not null references public.activity_categories(id),
  start_time timestamptz not null,
  end_time timestamptz,
  duration_seconds integer,
  status text not null default 'active' check (status in ('active', 'completed', 'force_stopped')),
  created_by text not null,               -- email that started it
  stopped_by text,                        -- email that stopped it (advisor or TL)
  stop_reason text,                       -- required when a TL force-stops
  source text not null default 'portal' check (source in ('portal', 'reconciliation')),
  reconciliation_status text not null default 'none' check (reconciliation_status in ('none', 'pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_sessions_time_order check (end_time is null or end_time > start_time),
  constraint activity_sessions_active_state check (
    (end_time is null and status = 'active' and duration_seconds is null)
    or (end_time is not null and status in ('completed', 'force_stopped') and duration_seconds is not null)
  ),
  constraint activity_sessions_duration_nonneg check (duration_seconds is null or duration_seconds >= 0)
);
-- One active session per advisor, enforced by the DATABASE (not the app):
-- an active session is one with end_time IS NULL.
create unique index if not exists activity_sessions_one_active_per_employee
  on public.activity_sessions (employee_id) where end_time is null;
create index if not exists activity_sessions_employee_start_idx on public.activity_sessions (employee_id, start_time desc);
create index if not exists activity_sessions_activity_idx on public.activity_sessions (activity_id, start_time desc);
create index if not exists activity_sessions_start_idx on public.activity_sessions (start_time desc);

-- 3. Reconciliation requests (a missed activity has no session yet, so
--    session_id is nullable; the requested times carry the correction).
create table if not exists public.reconciliation_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.activity_sessions(id),
  employee_id text not null,
  employee_email text not null,
  advisor_name text not null,
  activity_id uuid not null references public.activity_categories(id),
  requested_start timestamptz not null,
  requested_end timestamptz not null,
  reason text not null,
  remarks text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  review_remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reconciliation_requests_time_order check (requested_end > requested_start)
);
create index if not exists reconciliation_requests_employee_status_idx on public.reconciliation_requests (employee_id, status, created_at desc);
create index if not exists reconciliation_requests_status_idx on public.reconciliation_requests (status, created_at desc);

-- 4. Audit log (append-only; the app never updates or deletes these rows).
create table if not exists public.activity_audit_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.activity_sessions(id),
  request_id uuid references public.reconciliation_requests(id),
  actor_email text not null,
  actor_role text not null,
  action text not null,  -- session_started | session_stopped | session_force_stopped | reconciliation_requested | reconciliation_approved | reconciliation_rejected | category_created | category_updated | category_deactivated
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_audit_logs_session_idx on public.activity_audit_logs (session_id, created_at desc);
create index if not exists activity_audit_logs_actor_idx on public.activity_audit_logs (actor_email, created_at desc);

-- RLS: enabled on all four tables, no policies (server-only access via
-- service_role after NextAuth verification — same pattern as public.leads).
alter table public.activity_categories enable row level security;
alter table public.activity_sessions enable row level security;
alter table public.reconciliation_requests enable row level security;
alter table public.activity_audit_logs enable row level security;

-- Grants: service_role needs explicit table privileges.
grant select, insert, update, delete on public.activity_categories to service_role;
grant select, insert, update, delete on public.activity_sessions to service_role;
grant select, insert, update, delete on public.reconciliation_requests to service_role;
grant select, insert, update, delete on public.activity_audit_logs to service_role;

-- Seed: the 11 launch activities (display order = the order in the spec).
-- Descriptions are left empty on purpose — the Team Leader fills them in
-- from Activity Settings; nothing is invented here.
insert into public.activity_categories (name, icon, display_order) values
  ('Call Back Request', 'phone', 1),
  ('Facebook Paid Group Joining', 'users', 2),
  ('Follow-Up Call', 'phone-call', 3),
  ('Guided Purchase', 'shopping-cart', 4),
  ('Product Briefing', 'presentation', 5),
  ('QA Session', 'clipboard-check', 6),
  ('Quiz Test', 'academic-cap', 7),
  ('Support Email Reply', 'mail', 8),
  ('TL Session', 'video', 9),
  ('TL Task', 'briefcase', 10),
  ('Product Training', 'book', 11)
on conflict (name) do nothing;

-- ============================================================================
-- ROLLBACK (run only to fully remove Phase 1 — drops all Activity Tracker data):
-- drop table if exists public.activity_audit_logs;
-- drop table if exists public.reconciliation_requests;
-- drop table if exists public.activity_sessions;
-- drop table if exists public.activity_categories;
-- ============================================================================
