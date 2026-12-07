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
  budgetSeconds: number; // 1h = 3600 — daily extra-task budget per advisor
  remainingSeconds: number; // budget - total; negative when over budget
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
// Live Team Dashboard DTOs (Phase 3)
// ---------------------------------------------------------------------------

export interface TeamAdvisorDto {
  employeeId: string;
  name: string;
  designation: string;
  team: string;
  photoUrl: string;
  email: string;
  /** I-help ID (Employee Database column L) — the roster key. '' when none. */
  iHelpId: string;
  /** The advisor's currently running session, if any (may have started
   *  before the viewed day — it is still running now). */
  activeSession: ActivitySessionDto | null;
  /** Seconds tracked on the viewed day: completed durations of sessions
   *  that STARTED that day, plus live elapsed of the active session
   *  (today: only the part inside today; past day: from its start). */
  todayTotalSeconds: number;
  /** Completed sessions that started on the viewed day. */
  todayCompletedCount: number;
  /** Sessions that STARTED on the viewed day, newest first. */
  todaySessions: ActivitySessionDto[];
}

export interface TeamTotalsDto {
  /** Advisors with at least one session on the day (incl. one still
   *  running from earlier). There is no roster/shift data, so this is
   *  NOT an "on shift" count — see the info tooltip on the card. */
  seenToday: number;
  currentlyActive: number;
  /** Roster size minus seenToday. */
  noActivity: number;
  totalTrackedSeconds: number;
  totalCompleted: number;
  /** Average completed-session duration, seconds. 0 when none. */
  avgSeconds: number;
  pendingReconciliation: number;
  mostTimeConsuming: { name: string; seconds: number } | null;
}

export interface TeamLiveDto {
  date: string; // yyyy-MM-dd (Asia/Dhaka)
  advisors: TeamAdvisorDto[]; // every Active advisor in the roster
  totals: TeamTotalsDto;
}

export interface TeamAnalyticsDto {
  from: string;
  to: string;
  byActivity: { name: string; icon: string; seconds: number; count: number }[]; // desc by seconds
  byDay: { date: string; seconds: number; count: number }[]; // every day in range, 0-filled
  byAdvisor: { employeeId: string; name: string; seconds: number; count: number }[]; // desc, top 10
  /** One row per (advisor, activity) pair with time in range, desc. */
  byAdvisorActivity: { employeeId: string; name: string; activityName: string; seconds: number; count: number }[];
  totalSeconds: number;
  totalCount: number;
}

export interface AdvisorDetailDto {
  employeeId: string;
  name: string;
  designation: string;
  team: string;
  photoUrl: string;
  from: string;
  to: string;
  sessions: ActivitySessionDto[]; // in range, newest first
  totalSeconds: number; // completed durations + live elapsed of active sessions
  completedCount: number;
  avgSeconds: number; // over completed sessions only; 0 when none
  mostPerformed: { name: string; icon: string; count: number } | null;
  byActivity: { name: string; icon: string; seconds: number; count: number }[]; // desc by seconds
}

// ---------------------------------------------------------------------------
// Time Reconciliation DTOs (Phase 4)
// ---------------------------------------------------------------------------

export type ReconciliationStatus = 'pending' | 'approved' | 'rejected';

export interface ReconciliationOriginalSession {
  id: string;
  activityId: string;
  activityName: string;
  icon: string;
  startTime: string; // ISO instant
  endTime: string | null; // ISO instant (null only while active — never for a request)
  durationSeconds: number | null;
  status: ActivitySessionStatus;
}

export interface ReconciliationRequestDto {
  id: string;
  /** Null = missed activity (no session yet). */
  sessionId: string | null;
  employeeId: string;
  /** The requesting advisor's stored submit-time session email
   *  (reconciliation_requests.employee_email). Used to notify the
   *  advisor when the Team Leader approves or rejects the request. */
  employeeEmail: string;
  advisorName: string;
  activityId: string;
  activityName: string;
  icon: string;
  requestedStart: string; // ISO instant
  requestedEnd: string; // ISO instant
  reason: string;
  remarks: string;
  status: ReconciliationStatus;
  reviewedBy: string | null;
  reviewedAt: string | null; // ISO instant
  reviewRemarks: string | null;
  createdAt: string; // ISO instant
  /** The session being corrected, with its ORIGINAL times (null for a missed activity). */
  originalSession: ReconciliationOriginalSession | null;
}

export interface ReconciliationPageDto {
  requests: ReconciliationRequestDto[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  /** Unfiltered pending count (team view only). */
  pendingCount?: number;
}

/** The 11 icon keys the Activity Settings picker offers (must match
 *  components/ActivityIcon.tsx). */
export const ACTIVITY_ICON_KEYS: string[] = [
  'phone',
  'users',
  'phone-call',
  'shopping-cart',
  'presentation',
  'clipboard-check',
  'academic-cap',
  'mail',
  'video',
  'briefcase',
  'book',
];

// ---------------------------------------------------------------------------
// Activity Reports DTOs (Phase 5)
// ---------------------------------------------------------------------------

export type ActivityReportStatus = 'active' | 'completed' | 'force_stopped';
export type ActivityReportReconciliation = 'none' | 'pending' | 'approved' | 'rejected';

export interface ActivityReportRowDto {
  id: string;
  /** yyyy-MM-dd (Asia/Dhaka) of the session start. */
  date: string;
  advisorName: string;
  employeeId: string;
  activityName: string;
  icon: string;
  startTime: string; // ISO instant
  endTime: string | null; // ISO instant, null while active
  /** Completed: stored duration. Active: live elapsed from start. */
  durationSeconds: number;
  status: ActivityReportStatus;
  reconciliationStatus: ActivityReportReconciliation;
  source: string;
}

export interface ActivityReportSummaryDto {
  /** Sum of all durations in the filtered set (completed + live active). */
  totalSeconds: number;
  totalCount: number;
  completedCount: number;
  /** Over completed sessions only; 0 when none. */
  avgSeconds: number;
  longestSeconds: number; // 0 when no completed sessions
  shortestSeconds: number; // 0 when no completed sessions
  byActivity: { name: string; icon: string; seconds: number; count: number }[]; // desc by seconds
  byAdvisor: { employeeId: string; name: string; seconds: number; count: number }[]; // desc by seconds
}

export interface ActivityReportDto {
  from: string; // yyyy-MM-dd (Asia/Dhaka)
  to: string; // yyyy-MM-dd (Asia/Dhaka)
  rows: ActivityReportRowDto[]; // one page, newest first
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  /** Covers the FULL filtered set, not just this page. */
  summary: ActivityReportSummaryDto;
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

/** "2026-12-04" in Asia/Dhaka for an ISO instant. */
export function dhakaDateOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** "2026-12-04 14:35" in Asia/Dhaka for an ISO instant ('' when null). */
export function formatDhakaDateTimeShort(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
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

export const EXTRA_TASK_BUDGET_SECONDS = 1 * 3600; // 1h — daily extra-task budget per advisor
export const MAX_MANUAL_SECONDS = 12 * 3600; // 12h — longest manual entry

// ---------------------------------------------------------------------------
// Roster (Activity Tracker Phase 2) — PURE types + time math.
// No server imports: client components may import these. The server fetch
// functions live in lib/roster.ts. All dates are yyyy-MM-dd calendar days
// (Asia/Dhaka); times are 'HH:MM' wall-clock, '24:00' = end of day.
// A slot whose end is <= its start is overnight and ends the next day.
// The split shift '08:00-12:00' is two slots: 08:00-14:00, 21:00-24:00.
// ---------------------------------------------------------------------------

export type RosterStatus = 'on-shift' | 'off' | 'regine' | 'no-roster';

export interface RosterSlot {
  start: string; // 'HH:MM'
  end: string; // 'HH:MM', '24:00' = end of day
}

export interface RosterShift {
  label: string; // '14:00-23:00' (the roster cell, normalized)
  name: string | null; // 'Night Shift' | 'Super Evening Shift' | 'Split Shift' | null
  slots: RosterSlot[];
}

export interface RosterDay {
  iHelpId: string;
  date: string;
  weekday: string;
  raw: string; // the roster cell as written ('14:00-23:00', 'OFF', 'Regine', '')
  status: RosterStatus;
  shift: RosterShift | null;
  /** The sheet's manual fill for this cell ('#ff6d01', '#ffffff' when
   *  unfilled). The sheet fill is the source of truth for cell colors;
   *  the portal never maps shift values to colors itself. */
  bg?: string;
}

export interface RosterDayAdvisor extends RosterDay {
  name: string;
  designation: string;
}

export interface RosterDayResponse {
  date: string;
  weekday: string;
  title: string | null; // e.g. "CEx Roster Dec'26"
  advisors: RosterDayAdvisor[];
}

export interface RosterMonthCell {
  raw: string;
  status: RosterStatus;
  label: string; // shift range, 'OFF', 'Regine' or '—'
  name: string | null;
  slots: RosterSlot[];
  /** The sheet's manual fill for this cell ('#ff6d01', '#ffffff' when
   *  unfilled). Read per cell via getBackgrounds() in Apps Script — the
   *  sheet fill is the source of truth; the portal never maps shift
   *  values to colors itself, so a mis-filled cell in the sheet shows
   *  exactly as filled in the portal too. */
  bg?: string;
}

export interface RosterMonthAdvisor {
  iHelpId: string;
  name: string;
  designation: string;
  /** Sheet column C ('Yes' / 'N/A') — device availability. */
  device: string;
  /** Sheet column E ('M' / 'F'). */
  gender: string;
  cells: RosterMonthCell[]; // one per date in `dates`, same order
}

export interface RosterMonthResponse {
  year: number;
  month: number;
  title: string | null;
  /** ISO instant the grid was freshly read from the sheet (null when the
   *  Apps Script deployment predates fetchedAt, or on a cache hit that
   *  was stored before the field existed). Drives the Team Roster page's
   *  "Last synced" display. */
  fetchedAt: string | null;
  dates: { date: string; weekday: string }[];
  advisors: RosterMonthAdvisor[];
}

/** 'HH:MM' -> minutes since midnight, '24:00' -> 1440. null when invalid. */
export function parseShiftMinutes(time: string): number | null {
  const m = String(time || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = +m[1];
  const min = +m[2];
  if (min < 0 || min > 59 || h < 0 || h > 24 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

/** A slot as an absolute interval [start, end] in minutes since midnight
 *  of the day the slot STARTS. Overnight slots (end <= start) end the
 *  next day, so end can exceed 1440. */
export function slotInterval(slot: RosterSlot): { start: number; end: number } | null {
  const start = parseShiftMinutes(slot.start);
  const end = parseShiftMinutes(slot.end);
  if (start === null || end === null) return null;
  return { start, end: end <= start ? end + 1440 : end };
}

/** All slot intervals for a day, in minutes since midnight of that day. */
export function dayIntervals(day: RosterDay): { start: number; end: number }[] {
  if (!day.shift) return [];
  return day.shift.slots
    .map(slotInterval)
    .filter((iv): iv is { start: number; end: number } => iv !== null);
}

/** Intervals covering a day: today's slots as-is, plus yesterday's slots
 *  shifted back a day (an overnight slot that started yesterday still
 *  covers the early hours of today). */
export function coveringIntervals(today: RosterDay, yesterday: RosterDay | null): { start: number; end: number }[] {
  const intervals = dayIntervals(today);
  if (yesterday) {
    for (const iv of dayIntervals(yesterday)) {
      intervals.push({ start: iv.start - 1440, end: iv.end - 1440 });
    }
  }
  return intervals;
}

/** Is `nowMinutes` (minutes since midnight of `today`'s date) inside any
 *  shift slot — today's slots, or yesterday's overnight slot? */
export function isWithinShift(today: RosterDay, yesterday: RosterDay | null, nowMinutes: number): boolean {
  return coveringIntervals(today, yesterday).some((iv) => nowMinutes >= iv.start && nowMinutes < iv.end);
}

/** Does the requested range [startMin, endMin] on `today`'s date overlap
 *  at least one shift slot (overnight-aware)? endMin <= startMin means
 *  the request crosses midnight. */
export function overlapsShift(today: RosterDay, yesterday: RosterDay | null, startMin: number, endMin: number): boolean {
  const end = endMin <= startMin ? endMin + 1440 : endMin;
  return coveringIntervals(today, yesterday).some((iv) => startMin < iv.end && end > iv.start);
}

/** Minutes since midnight (Asia/Dhaka) for a Date. */
export function dhakaMinutesOfDay(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = +(parts.find((p) => p.type === 'hour')?.value || '0');
  const minute = +(parts.find((p) => p.type === 'minute')?.value || '0');
  return hour * 60 + minute;
}

/** Yesterday's yyyy-MM-dd for a yyyy-MM-dd date. */
export function prevDayStr(date: string): string {
  return addDaysIso(date, -1);
}

/** Total shift hours for a day (sum of its slots; overnight slots count
 *  their full length). 0 when there is no shift. */
export function shiftHours(day: RosterDay): number {
  return dayIntervals(day).reduce((sum, iv) => sum + (iv.end - iv.start), 0) / 60;
}
