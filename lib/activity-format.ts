// Client-safe helpers + shared DTO shapes for the Activity Tracker.
// This file has NO server imports — it is safe to import from client
// components, server code and API routes alike. Never import
// lib/activity.ts or lib/supabase.ts from a client component; import
// from here instead.

// ---------------------------------------------------------------------------
// DTOs (the JSON shapes the /api/activity/* routes return)
// ---------------------------------------------------------------------------

export interface ActivityCategoryDto {
  id: string;
  name: string;
  icon: string;
  description: string;
  displayOrder: number;
  isActive: boolean;
}

export type ActivitySessionStatus = 'active' | 'completed' | 'force_stopped';

export interface ActivitySessionDto {
  id: string;
  activityId: string;
  activityName: string;
  icon: string;
  startTime: string; // ISO instant (true UTC, see migration notes)
  endTime: string | null; // ISO instant, null while active
  durationSeconds: number | null; // null while active
  status: ActivitySessionStatus;
  stoppedBy: string | null;
  stopReason: string | null;
  source: string;
  createdAt: string;
}

export interface TodaySummaryDto {
  date: string; // yyyy-MM-dd (Asia/Dhaka)
  sessions: ActivitySessionDto[]; // sessions that STARTED today, newest first
  totalSeconds: number; // completed durations + live elapsed (today-started only)
  completedCount: number;
  avgSeconds: number; // over completed sessions only; 0 when none
  mostPerformed: { name: string; icon: string; count: number } | null;
  activeSession: ActivitySessionDto | null; // may have started before today
  expectedSeconds: number; // 8h = 28800
  untrackedSeconds: number; // max(0, expected - total); never auto-filled
}

export interface MyAnalyticsDto {
  from: string; // yyyy-MM-dd (Asia/Dhaka)
  to: string; // yyyy-MM-dd (Asia/Dhaka)
  byActivity: { name: string; icon: string; seconds: number; count: number }[]; // desc by seconds
  byDay: { date: string; seconds: number; count: number }[]; // every day in range, 0-filled
  totalSeconds: number;
  totalCount: number;
}

export interface HistoryPageDto {
  sessions: ActivitySessionDto[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

// ---------------------------------------------------------------------------
// Duration formatting
// ---------------------------------------------------------------------------

/** Short human duration: "2h 15m", "45m", "30s", "0m". */
export function formatDuration(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(totalSeconds ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m`;
  if (sec > 0) return `${sec}s`;
  return '0m';
}

/** Clock duration: "01:23:45". Hours are not capped at 24. */
export function formatClock(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(totalSeconds ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Asia/Dhaka date helpers (all pure; no server imports)
// ---------------------------------------------------------------------------

const DHAKA_TZ = 'Asia/Dhaka';

/** Today's date in Asia/Dhaka as yyyy-MM-dd. */
export function dhakaTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Add N days to a yyyy-MM-dd string (UTC math, no DST surprises). */
export function addDaysIso(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
}

/** Strict yyyy-MM-dd check (format + a real calendar date). */
export function isValidDhakaDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * UTC bounds [from, to) of a yyyy-MM-dd Asia/Dhaka day, as ISO strings.
 * Asia/Dhaka is UTC+6 year-round (no DST), so a Dhaka day is exactly
 * [UTC midnight − 6h, +24h).
 */
export function dhakaDayBounds(dateIso: string): { from: string; to: string } {
  const [y, m, d] = dateIso.split('-').map(Number);
  const fromMs = Date.UTC(y, m - 1, d) - 6 * 3600 * 1000;
  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(fromMs + 24 * 3600 * 1000).toISOString(),
  };
}

/** "2:35 PM" in Asia/Dhaka for an ISO instant. */
export function formatDhakaTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/** "4 Dec 2026" in Asia/Dhaka for an ISO instant or yyyy-MM-dd date. */
export function formatDhakaDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** "4 Dec 2026, 2:35 PM" in Asia/Dhaka. */
export function formatDhakaDateTime(iso: string | null): string {
  if (!iso) return '—';
  return `${formatDhakaDate(iso)}, ${formatDhakaTime(iso)}`;
}

// ---------------------------------------------------------------------------
// Chart palette (fixed semantic colours, readable on every theme)
// ---------------------------------------------------------------------------

export const ACTIVITY_CHART_COLORS: string[] = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#06b6d4',
  '#ef4444',
  '#6366f1',
  '#14b8a6',
  '#f97316',
  '#84cc16',
  '#ec4899',
];

export const EXPECTED_WORK_SECONDS = 8 * 3600; // 8h — expected working time
export const MAX_MANUAL_SECONDS = 12 * 3600; // 12h — longest manual entry
