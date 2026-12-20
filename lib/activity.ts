// Server-only data layer for the Activity Tracker (Phase 2).
// All functions take the caller's VERIFIED identity (from
// lib/activity-auth.ts — never from the request body) and use the
// service_role Supabase client. This file must never be imported by a
// client component.
//
// Timestamps: activity_sessions stores TRUE UTC instants (timestamptz).
// Durations are always computed server-side from start/end instants —
// never trust a client-supplied duration.

import { getSupabase } from '@/lib/supabase';
import { callAppsScript } from '@/lib/appscript';
import { getRosterDay, overlapsShift, prevDayStr, type RosterDay } from '@/lib/roster';
import type { Employee } from '@/lib/types';
import type { PortalUser } from '@/lib/leads-supabase';
import { ActivityAuthError, canManageActivity, requireAdvisorIdentity } from '@/lib/activity-auth';
import {
  ACTIVITY_ICON_KEYS,
  EXTRA_TASK_BUDGET_SECONDS,
  MAX_MANUAL_SECONDS,
  addDaysIso,
  dhakaDateOf,
  dhakaDayBounds,
  dhakaTodayIso,
  formatDhakaDateTimeShort,
  formatDuration,
  isValidDhakaDate,
  type ActivityCategoryDto,
  type ActivityReportDto,
  type ActivityReportReconciliation,
  type ActivityReportRowDto,
  type ActivityReportStatus,
  type ActivityReportSummaryDto,
  type ActivitySessionDto,
  type ActivitySessionStatus,
  type AdvisorDetailDto,
  type HistoryPageDto,
  type MyAnalyticsDto,
  type ReconciliationPageDto,
  type ReconciliationRequestDto,
  type ReconciliationStatus,
  type TeamAdvisorDto,
  type TeamAnalyticsDto,
  type TeamLiveDto,
  type TeamTotalsDto,
  type TodaySummaryDto,
} from '@/lib/activity-format';

/** Business error with an HTTP status (400/409). Routes map it directly. */
export class ActivityError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function db(): NonNullable<ReturnType<typeof getSupabase>> {
  const supabase = getSupabase();
  if (!supabase) throw new ActivityError(503, 'Supabase is not configured.');
  return supabase;
}

interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  description: string;
  display_order: number;
  is_active: boolean;
}

interface SessionRow {
  id: string;
  employee_id: string;
  employee_email: string;
  advisor_name: string;
  activity_id: string;
  start_time: string;
  end_time: string | null;
  duration_seconds: number | null;
  status: string;
  created_by: string;
  stopped_by: string | null;
  stop_reason: string | null;
  source: string;
  reconciliation_status: string;
  created_at: string;
  updated_at: string;
  activity_categories: { name: string; icon: string } | null;
}

const SESSION_SELECT = '*, activity_categories(name, icon)';

function toCategory(row: CategoryRow): ActivityCategoryDto {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    description: row.description,
    displayOrder: row.display_order,
    isActive: row.is_active,
  };
}

function toSession(row: SessionRow): ActivitySessionDto {
  return {
    id: row.id,
    activityId: row.activity_id,
    activityName: row.activity_categories?.name ?? 'Unknown activity',
    icon: row.activity_categories?.icon ?? 'briefcase',
    startTime: row.start_time,
    endTime: row.end_time,
    durationSeconds: row.duration_seconds,
    status: row.status as ActivitySessionStatus,
    stoppedBy: row.stopped_by,
    stopReason: row.stop_reason,
    source: row.source,
    createdAt: row.created_at,
  };
}

async function getCategoryOrThrow(activityId: string, requireActive = true): Promise<CategoryRow> {
  const { data, error } = await db()
    .from('activity_categories')
    .select('id, name, icon, description, display_order, is_active')
    .eq('id', activityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(400, 'Activity not found.');
  const row = data as unknown as CategoryRow;
  // requireActive=false is only for correcting an existing session: the
  // entry already exists under that category, so a later deactivation
  // must not block its correction. New entries always require active.
  if (requireActive && !row.is_active) throw new ActivityError(400, 'This activity is no longer available.');
  return row;
}

/** Best-effort audit insert — an audit failure must never fail the action.
 *  `requestId` is set for reconciliation reviews/requests so the audit row
 *  links to the request as well as (optionally) the session. */
async function auditLog(
  action: string,
  user: PortalUser,
  sessionId: string | null,
  details: Record<string, unknown>,
  requestId?: string | null,
): Promise<void> {
  try {
    await db().from('activity_audit_logs').insert({
      session_id: sessionId,
      request_id: requestId ?? null,
      actor_email: user.email,
      actor_role: user.role,
      action,
      details,
    });
  } catch (err) {
    // Best-effort only: a failed audit write must never fail the action,
    // but it must not disappear silently either — it lands in the logs.
    console.error('activity audit log failed', err);
  }
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listCategories(): Promise<ActivityCategoryDto[]> {
  const { data, error } = await db()
    .from('activity_categories')
    .select('id, name, icon, description, display_order, is_active')
    .eq('is_active', true)
    .order('display_order', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as CategoryRow[]).map(toCategory);
}

// ---------------------------------------------------------------------------
// Current / active session
// ---------------------------------------------------------------------------

export async function getActiveSession(employeeId: string): Promise<ActivitySessionDto | null> {
  const { data, error } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .eq('employee_id', employeeId)
    .is('end_time', null)
    .order('start_time', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return toSession(data as unknown as SessionRow);
}

// ---------------------------------------------------------------------------
// Start / stop
// ---------------------------------------------------------------------------

export async function startSession(
  user: PortalUser,
  employeeId: string,
  advisorName: string,
  activityId: string,
): Promise<ActivitySessionDto> {
  if (!activityId || typeof activityId !== 'string') {
    throw new ActivityError(400, 'Please choose an activity first.');
  }
  const category = await getCategoryOrThrow(activityId);
  const nowIso = new Date().toISOString();
  const { data, error } = await db()
    .from('activity_sessions')
    .insert({
      employee_id: employeeId,
      employee_email: user.email,
      advisor_name: advisorName,
      activity_id: category.id,
      start_time: nowIso,
      status: 'active',
      created_by: user.email,
      source: 'portal',
    })
    .select(SESSION_SELECT)
    .single();
  if (error) {
    // 23505 = the partial unique index rejected a second active session.
    if ((error as { code?: string }).code === '23505') {
      throw new ActivityError(409, 'You already have an active activity. End it before starting another.');
    }
    throw new Error(error.message);
  }
  const session = toSession(data as unknown as SessionRow);
  await auditLog('session_started', user, session.id, {
    activity_id: category.id,
    activity_name: category.name,
  });
  return session;
}

export async function stopSession(
  user: PortalUser,
  employeeId: string,
): Promise<ActivitySessionDto> {
  const active = await getActiveSession(employeeId);
  if (!active) throw new ActivityError(400, 'No active activity to stop.');
  const now = new Date();
  const nowIso = now.toISOString();
  const duration = Math.max(
    0,
    Math.floor((now.getTime() - new Date(active.startTime).getTime()) / 1000),
  );
  // The .is('end_time', null) guard makes a double-stop (two requests at
  // once) safe: only the first update matches a row.
  const { data, error } = await db()
    .from('activity_sessions')
    .update({
      end_time: nowIso,
      duration_seconds: duration,
      status: 'completed',
      stopped_by: user.email,
      updated_at: nowIso,
    })
    .eq('id', active.id)
    .eq('employee_id', employeeId)
    .is('end_time', null)
    .select(SESSION_SELECT)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(400, 'No active activity to stop.');
  const session = toSession(data as unknown as SessionRow);
  await auditLog('session_stopped', user, session.id, {
    activity_id: session.activityId,
    activity_name: session.activityName,
    duration_seconds: duration,
  });
  return session;
}

// ---------------------------------------------------------------------------
// Manual entry (a forgotten timer, entered after the fact)
// ---------------------------------------------------------------------------

export async function createManualSession(
  user: PortalUser,
  employeeId: string,
  advisorName: string,
  input: { activityId: string; startTime: string; endTime: string },
): Promise<ActivitySessionDto> {
  if (!input.activityId || typeof input.activityId !== 'string') {
    throw new ActivityError(400, 'Please choose an activity first.');
  }
  const category = await getCategoryOrThrow(input.activityId);
  const start = new Date(input.startTime);
  const end = new Date(input.endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ActivityError(400, 'Invalid start or end time.');
  }
  if (end.getTime() <= start.getTime()) {
    throw new ActivityError(400, 'End time must be after start time.');
  }
  // 5 minutes of clock skew is tolerated; anything further ahead is a mistake.
  if (end.getTime() > Date.now() + 5 * 60 * 1000) {
    throw new ActivityError(400, 'End time cannot be in the future.');
  }
  const duration = Math.floor((end.getTime() - start.getTime()) / 1000);
  if (duration > MAX_MANUAL_SECONDS) {
    throw new ActivityError(400, 'An activity cannot be longer than 12 hours.');
  }
  // Overlap: any session of this advisor with start < end AND
  // (end_time > start OR still active). Active sessions have end_time NULL.
  const { data: overlapping, error: overlapError } = await db()
    .from('activity_sessions')
    .select('id')
    .eq('employee_id', employeeId)
    .lt('start_time', end.toISOString())
    .or(`end_time.gt.${start.toISOString()},end_time.is.null`)
    .limit(1);
  if (overlapError) throw new Error(overlapError.message);
  if (overlapping && overlapping.length > 0) {
    throw new ActivityError(409, 'This time overlaps an existing activity.');
  }
  const { data, error } = await db()
    .from('activity_sessions')
    .insert({
      employee_id: employeeId,
      employee_email: user.email,
      advisor_name: advisorName,
      activity_id: category.id,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      duration_seconds: duration,
      status: 'completed',
      created_by: user.email,
      stopped_by: user.email,
      source: 'portal',
    })
    .select(SESSION_SELECT)
    .single();
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ActivityError(409, 'This time overlaps an existing activity.');
    }
    throw new Error(error.message);
  }
  const session = toSession(data as unknown as SessionRow);
  await auditLog('session_started', user, session.id, {
    activity_id: category.id,
    activity_name: category.name,
    manual: true,
    duration_seconds: duration,
  });
  return session;
}

// ---------------------------------------------------------------------------
// History (server-side pagination)
// ---------------------------------------------------------------------------

export async function listMySessions(
  employeeId: string,
  opts: {
    from?: string;
    to?: string;
    activityId?: string;
    search?: string;
    page: number;
    pageSize: number;
  },
): Promise<HistoryPageDto> {
  const page = Math.max(1, Math.floor(opts.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(opts.pageSize) || 10));
  let query = db()
    .from('activity_sessions')
    .select(SESSION_SELECT, { count: 'exact' })
    .eq('employee_id', employeeId);
  if (opts.from) query = query.gte('start_time', dhakaDayBounds(opts.from).from);
  if (opts.to) query = query.lt('start_time', dhakaDayBounds(opts.to).to);
  if (opts.activityId) query = query.eq('activity_id', opts.activityId);
  if (opts.search) {
    // Search matches the activity NAME, so resolve matching categories
    // first — pagination itself stays in the database.
    const { data: cats, error: catError } = await db()
      .from('activity_categories')
      .select('id')
      .ilike('name', `%${opts.search.replace(/[%_\\]/g, '')}%`);
    if (catError) throw new Error(catError.message);
    const ids = ((cats ?? []) as { id: string }[]).map((c) => c.id);
    if (ids.length === 0) {
      return { sessions: [], pagination: { page, pageSize, total: 0, totalPages: 0 } };
    }
    query = query.in('activity_id', ids);
  }
  const { data, error, count } = await query
    .order('start_time', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  return {
    sessions: ((data ?? []) as unknown as SessionRow[]).map(toSession),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

// ---------------------------------------------------------------------------
// Today's summary
// ---------------------------------------------------------------------------

export async function getTodaySummary(
  employeeId: string,
  dhakaDate: string,
): Promise<TodaySummaryDto> {
  const bounds = dhakaDayBounds(dhakaDate);
  const { data, error } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .eq('employee_id', employeeId)
    .gte('start_time', bounds.from)
    .lt('start_time', bounds.to)
    .order('start_time', { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  const sessions = ((data ?? []) as unknown as SessionRow[]).map(toSession);
  const activeSession = await getActiveSession(employeeId);

  const nowMs = Date.now();
  let totalSeconds = 0;
  let completedCount = 0;
  let completedSeconds = 0;
  const counts = new Map<string, { name: string; icon: string; count: number }>();
  for (const s of sessions) {
    const key = s.activityId;
    const entry = counts.get(key) ?? { name: s.activityName, icon: s.icon, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
    if (s.endTime && s.durationSeconds !== null) {
      completedCount += 1;
      completedSeconds += s.durationSeconds;
      totalSeconds += s.durationSeconds;
    } else if (s.status === 'active') {
      // Live elapsed for a session that started today and is still running.
      totalSeconds += Math.max(0, Math.floor((nowMs - new Date(s.startTime).getTime()) / 1000));
    }
  }
  const mostPerformed =
    [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;
  return {
    date: dhakaDate,
    sessions,
    totalSeconds,
    completedCount,
    avgSeconds: completedCount > 0 ? Math.round(completedSeconds / completedCount) : 0,
    mostPerformed,
    activeSession,
    budgetSeconds: EXTRA_TASK_BUDGET_SECONDS,
    remainingSeconds: EXTRA_TASK_BUDGET_SECONDS - totalSeconds,
  };
}

// ---------------------------------------------------------------------------
// Analytics (completed sessions only — an active session's time is not
// final yet, so it is excluded here; the timer card shows it live)
// ---------------------------------------------------------------------------

export async function getMyAnalytics(
  employeeId: string,
  from: string,
  to: string,
): Promise<MyAnalyticsDto> {
  const boundsFrom = dhakaDayBounds(from).from;
  const boundsTo = dhakaDayBounds(to).to;
  const { data, error } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .eq('employee_id', employeeId)
    .gte('start_time', boundsFrom)
    .lt('start_time', boundsTo)
    .not('end_time', 'is', null)
    .order('start_time', { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  const sessions = ((data ?? []) as unknown as SessionRow[]).map(toSession);

  const byActivityMap = new Map<string, { name: string; icon: string; seconds: number; count: number }>();
  const byDayMap = new Map<string, { date: string; seconds: number; count: number }>();
  // 0-fill every day in the range first.
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    byDayMap.set(d, { date: d, seconds: 0, count: 0 });
  }
  let totalSeconds = 0;
  for (const s of sessions) {
    const seconds = s.durationSeconds ?? 0;
    totalSeconds += seconds;
    const a = byActivityMap.get(s.activityId) ?? {
      name: s.activityName,
      icon: s.icon,
      seconds: 0,
      count: 0,
    };
    a.seconds += seconds;
    a.count += 1;
    byActivityMap.set(s.activityId, a);
    // Attribute a session to the Dhaka day it STARTED on.
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(s.startTime));
    const dayEntry = byDayMap.get(day);
    if (dayEntry) {
      dayEntry.seconds += seconds;
      dayEntry.count += 1;
    }
  }
  return {
    from,
    to,
    byActivity: [...byActivityMap.values()].sort((a, b) => b.seconds - a.seconds),
    byDay: [...byDayMap.values()],
    totalSeconds,
    totalCount: sessions.length,
  };
}

/** Today's Dhaka date (yyyy-MM-dd), server-side. */
export function todayDhakaIso(): string {
  return dhakaTodayIso();
}

// ---------------------------------------------------------------------------
// Live Team Dashboard (Phase 3)
// ---------------------------------------------------------------------------

export interface TeamRosterAdvisor {
  employeeId: string;
  name: string;
  designation: string;
  team: string;
  photoUrl: string;
  email: string;
  /** I-help ID (Employee Database column L) — the roster key. '' when none. */
  iHelpId: string;
}

/** Active advisors from the Employee Database (Apps Script `employees`
 *  action, cached 60s server-side there). Employment Status is matched
 *  case-insensitively — the sheet value is "Active". */
export async function getTeamRoster(): Promise<TeamRosterAdvisor[]> {
  let json: unknown;
  try {
    const res = await callAppsScript({ action: 'employees', pageSize: '200' });
    json = res.json;
  } catch (e) {
    throw new ActivityError(503, `Employee roster could not be loaded: ${String((e as Error)?.message || e)}`);
  }
  const data = json as { ok?: boolean; data?: Employee[]; error?: string };
  if (!data || !data.ok || !Array.isArray(data.data)) {
    throw new ActivityError(503, `Employee roster could not be loaded: ${data?.error || 'unexpected response'}`);
  }
  return data.data
    .filter((e) => String(e.employmentStatus || '').trim().toLowerCase() === 'active')
    .map((e) => ({
      employeeId: e.employeeId || '',
      name: e.employeeName || '',
      designation: e.designation || '',
      team: e.teamName || '',
      photoUrl: e.photoUrl || '',
      email: e.email || '',
      iHelpId: e.iHelpId || '',
    }))
    .filter((e) => e.employeeId && e.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Live elapsed seconds for an ACTIVE session on the viewed Dhaka day.
 *  Today: only the part inside today (a session started yesterday counts
 *  from today's start). Past day: from its start, per the spec — the
 *  caller must flag it "still running" so the number reads provisional. */
function liveElapsedForDay(s: ActivitySessionDto, dayFromMs: number, isToday: boolean): number {
  const nowMs = Date.now();
  const startMs = new Date(s.startTime).getTime();
  const base = isToday ? Math.max(startMs, dayFromMs) : startMs;
  return Math.max(0, Math.floor((nowMs - base) / 1000));
}

/** Seconds a session contributes to the viewed day: completed duration
 *  for ended sessions, live elapsed for active ones. */
function secondsOnDay(s: ActivitySessionDto, dayFromMs: number, isToday: boolean): number {
  if (s.endTime && s.durationSeconds !== null) return s.durationSeconds;
  if (s.status === 'active') return liveElapsedForDay(s, dayFromMs, isToday);
  return 0;
}

export async function getTeamLive(dhakaDate: string): Promise<TeamLiveDto> {
  const bounds = dhakaDayBounds(dhakaDate);
  const dayFromMs = new Date(bounds.from).getTime();
  const isToday = dhakaDate === dhakaTodayIso();
  const roster = await getTeamRoster();

  // Sessions that STARTED on the viewed day, plus every session that is
  // still running now (one of those may have started before the day).
  const [dayRes, activeRes, pendingRes] = await Promise.all([
    db()
      .from('activity_sessions')
      .select(SESSION_SELECT)
      .gte('start_time', bounds.from)
      .lt('start_time', bounds.to)
      .order('start_time', { ascending: false })
      .limit(5000),
    db().from('activity_sessions').select(SESSION_SELECT).is('end_time', null).order('start_time', { ascending: false }),
    db().from('reconciliation_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  if (dayRes.error) throw new Error(dayRes.error.message);
  if (activeRes.error) throw new Error(activeRes.error.message);
  if (pendingRes.error) throw new Error(pendingRes.error.message);

  const daySessions = ((dayRes.data ?? []) as unknown as SessionRow[]).map(toSession);
  // Active sessions keyed by employee_id (the DTO drops employee_id, so
  // build this from the raw rows). At most one per advisor, by the
  // partial unique index.
  const activeEmpMap = new Map<string, ActivitySessionDto>();
  for (const row of (activeRes.data ?? []) as unknown as SessionRow[]) {
    activeEmpMap.set(row.employee_id, toSession(row));
  }

  const sessionsByEmployee = new Map<string, ActivitySessionDto[]>();
  for (const s of daySessions) {
    // Recover the employee id from the raw row by matching session id.
    const row = (dayRes.data as unknown as SessionRow[]).find((r) => r.id === s.id);
    const empId = row?.employee_id ?? '';
    const list = sessionsByEmployee.get(empId) ?? [];
    list.push(s);
    sessionsByEmployee.set(empId, list);
  }

  const advisors: TeamAdvisorDto[] = roster.map((r) => {
    const todaySessions = sessionsByEmployee.get(r.employeeId) ?? [];
    const activeSession = activeEmpMap.get(r.employeeId) ?? null;
    let todayTotalSeconds = 0;
    let todayCompletedCount = 0;
    for (const s of todaySessions) {
      todayTotalSeconds += secondsOnDay(s, dayFromMs, isToday);
      if (s.endTime) todayCompletedCount += 1;
    }
    // An active session that started BEFORE the viewed day is not in
    // todaySessions, but its live elapsed today still counts (today only).
    if (activeSession && !todaySessions.some((s) => s.id === activeSession.id) && isToday) {
      todayTotalSeconds += liveElapsedForDay(activeSession, dayFromMs, true);
    }
    return {
      employeeId: r.employeeId,
      name: r.name,
      designation: r.designation,
      team: r.team,
      photoUrl: r.photoUrl,
      email: r.email,
      iHelpId: r.iHelpId || '',
      activeSession,
      todayTotalSeconds,
      todayCompletedCount,
      todaySessions,
    };
  });

  let totalTrackedSeconds = 0;
  let totalCompleted = 0;
  let completedSeconds = 0;
  let currentlyActive = 0;
  let seenToday = 0;
  const activitySeconds = new Map<string, { name: string; seconds: number }>();
  for (const a of advisors) {
    totalTrackedSeconds += a.todayTotalSeconds;
    totalCompleted += a.todayCompletedCount;
    if (a.activeSession) currentlyActive += 1;
    if (a.todaySessions.length > 0 || a.activeSession) seenToday += 1;
    for (const s of a.todaySessions) {
      const secs = secondsOnDay(s, dayFromMs, isToday);
      if (s.endTime) completedSeconds += s.durationSeconds ?? 0;
      const entry = activitySeconds.get(s.activityId) ?? { name: s.activityName, seconds: 0 };
      entry.seconds += secs;
      activitySeconds.set(s.activityId, entry);
    }
    if (a.activeSession && !a.todaySessions.some((s) => s.id === a.activeSession!.id) && isToday) {
      const entry = activitySeconds.get(a.activeSession.activityId) ?? {
        name: a.activeSession.activityName,
        seconds: 0,
      };
      entry.seconds += liveElapsedForDay(a.activeSession, dayFromMs, true);
      activitySeconds.set(a.activeSession.activityId, entry);
    }
  }
  const mostTimeConsuming =
    [...activitySeconds.values()].sort((a, b) => b.seconds - a.seconds)[0] ?? null;

  const totals: TeamTotalsDto = {
    seenToday,
    currentlyActive,
    noActivity: Math.max(0, advisors.length - seenToday),
    totalTrackedSeconds,
    totalCompleted,
    avgSeconds: totalCompleted > 0 ? Math.round(completedSeconds / totalCompleted) : 0,
    pendingReconciliation: pendingRes.count ?? 0,
    mostTimeConsuming,
  };
  return { date: dhakaDate, advisors, totals };
}

export async function getAdvisorDetail(
  employeeId: string,
  from: string,
  to: string,
): Promise<AdvisorDetailDto> {
  const roster = await getTeamRoster();
  const advisor = roster.find((r) => r.employeeId === employeeId);
  if (!advisor) throw new ActivityError(404, 'Advisor not found.');
  const boundsFrom = dhakaDayBounds(from).from;
  const boundsTo = dhakaDayBounds(to).to;
  const { data, error } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .eq('employee_id', employeeId)
    .gte('start_time', boundsFrom)
    .lt('start_time', boundsTo)
    .order('start_time', { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  const sessions = ((data ?? []) as unknown as SessionRow[]).map(toSession);

  const nowMs = Date.now();
  let totalSeconds = 0;
  let completedCount = 0;
  let completedSeconds = 0;
  const counts = new Map<string, { name: string; icon: string; count: number }>();
  const byActivityMap = new Map<string, { name: string; icon: string; seconds: number; count: number }>();
  for (const s of sessions) {
    const key = s.activityId;
    const entry = counts.get(key) ?? { name: s.activityName, icon: s.icon, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
    let secs = 0;
    if (s.endTime && s.durationSeconds !== null) {
      secs = s.durationSeconds;
      completedCount += 1;
      completedSeconds += secs;
    } else if (s.status === 'active') {
      secs = Math.max(0, Math.floor((nowMs - new Date(s.startTime).getTime()) / 1000));
    }
    totalSeconds += secs;
    const a = byActivityMap.get(key) ?? { name: s.activityName, icon: s.icon, seconds: 0, count: 0 };
    a.seconds += secs;
    a.count += 1;
    byActivityMap.set(key, a);
  }
  const mostPerformed =
    [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0] ?? null;
  return {
    employeeId: advisor.employeeId,
    name: advisor.name,
    designation: advisor.designation,
    team: advisor.team,
    photoUrl: advisor.photoUrl,
    from,
    to,
    sessions,
    totalSeconds,
    completedCount,
    avgSeconds: completedCount > 0 ? Math.round(completedSeconds / completedCount) : 0,
    mostPerformed,
    byActivity: [...byActivityMap.values()].sort((a, b) => b.seconds - a.seconds),
  };
}

export async function getTeamAnalytics(from: string, to: string): Promise<TeamAnalyticsDto> {
  const boundsFrom = dhakaDayBounds(from).from;
  const boundsTo = dhakaDayBounds(to).to;
  const { data, error } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .gte('start_time', boundsFrom)
    .lt('start_time', boundsTo)
    .not('end_time', 'is', null)
    .order('start_time', { ascending: false })
    .limit(5000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SessionRow[];
  const sessions = rows.map(toSession);
  const empBySession = new Map<string, string>();
  const nameBySession = new Map<string, string>();
  for (const r of rows) {
    empBySession.set(r.id, r.employee_id);
    nameBySession.set(r.id, r.advisor_name || '');
  }

  const roster = await getTeamRoster();
  const nameById = new Map(roster.map((r) => [r.employeeId, r.name]));

  const byActivityMap = new Map<string, { name: string; icon: string; seconds: number; count: number }>();
  const byDayMap = new Map<string, { date: string; seconds: number; count: number }>();
  const byAdvisorMap = new Map<string, { employeeId: string; name: string; seconds: number; count: number }>();
  const byAdvisorActivityMap = new Map<
    string,
    { employeeId: string; name: string; activityName: string; seconds: number; count: number }
  >();
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    byDayMap.set(d, { date: d, seconds: 0, count: 0 });
  }
  let totalSeconds = 0;
  for (const s of sessions) {
    const seconds = s.durationSeconds ?? 0;
    totalSeconds += seconds;
    const a = byActivityMap.get(s.activityId) ?? { name: s.activityName, icon: s.icon, seconds: 0, count: 0 };
    a.seconds += seconds;
    a.count += 1;
    byActivityMap.set(s.activityId, a);
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(s.startTime));
    const dayEntry = byDayMap.get(day);
    if (dayEntry) {
      dayEntry.seconds += seconds;
      dayEntry.count += 1;
    }
    const empId = empBySession.get(s.id) ?? '';
    const adv = byAdvisorMap.get(empId) ?? {
      employeeId: empId,
      name: nameById.get(empId) ?? nameBySession.get(s.id) ?? '',
      seconds: 0,
      count: 0,
    };
    adv.seconds += seconds;
    adv.count += 1;
    byAdvisorMap.set(empId, adv);
    const pairKey = `${empId}|${s.activityId}`;
    const pair = byAdvisorActivityMap.get(pairKey) ?? {
      employeeId: empId,
      name: nameById.get(empId) ?? nameBySession.get(s.id) ?? '',
      activityName: s.activityName,
      seconds: 0,
      count: 0,
    };
    pair.seconds += seconds;
    pair.count += 1;
    byAdvisorActivityMap.set(pairKey, pair);
  }
  return {
    from,
    to,
    byActivity: [...byActivityMap.values()].sort((a, b) => b.seconds - a.seconds),
    byDay: [...byDayMap.values()],
    byAdvisor: [...byAdvisorMap.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 10),
    byAdvisorActivity: [...byAdvisorActivityMap.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 50),
    totalSeconds,
    totalCount: sessions.length,
  };
}

/** Team Leader stops an advisor's running activity. The original
 *  start_time is never touched; the stop reason is required and stored. */
export async function forceStopSession(
  user: PortalUser,
  employeeId: string,
  reason: string,
): Promise<ActivitySessionDto> {
  if (!canManageActivity(user)) {
    throw new ActivityAuthError(403, 'Only the Team Leader can stop an activity.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ActivityError(400, 'A reason is required to stop an activity.');
  if (cleanReason.length > 500) throw new ActivityError(400, 'The reason must be 500 characters or fewer.');
  if (!employeeId || typeof employeeId !== 'string') {
    throw new ActivityError(400, 'Choose an advisor first.');
  }
  const active = await getActiveSession(employeeId);
  if (!active) throw new ActivityError(400, 'This advisor has no active activity.');
  const now = new Date();
  const nowIso = now.toISOString();
  const duration = Math.max(
    0,
    Math.floor((now.getTime() - new Date(active.startTime).getTime()) / 1000),
  );
  const { data, error } = await db()
    .from('activity_sessions')
    .update({
      end_time: nowIso,
      duration_seconds: duration,
      status: 'force_stopped',
      stopped_by: user.email,
      stop_reason: cleanReason,
      updated_at: nowIso,
    })
    .eq('id', active.id)
    .eq('employee_id', employeeId)
    .is('end_time', null)
    .select(SESSION_SELECT)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(400, 'This advisor has no active activity.');
  const session = toSession(data as unknown as SessionRow);
  await auditLog('session_force_stopped', user, session.id, {
    employee_id: employeeId,
    activity_id: session.activityId,
    activity_name: session.activityName,
    original_start_time: session.startTime,
    duration_seconds: duration,
    reason: cleanReason,
  });
  return session;
}

export interface DeletedSessionSummary {
  id: string;
  employeeId: string;
  advisorName: string;
  activityName: string;
  startTime: string;
  endTime: string | null;
  durationSeconds: number | null;
  status: string;
  autoRejectedRequests: number;
}

/** Delete one activity session — Team Leader only. Used when an advisor
 *  starts the wrong activity by mistake. Works on active, completed and
 *  force-stopped sessions alike; the tracked time disappears from every
 *  report, summary and export immediately. Any PENDING correction request
 *  for the session is auto-rejected (the session it corrects no longer
 *  exists) and the deletion is written to the audit log. */
export async function deleteActivitySession(
  user: PortalUser,
  sessionId: string,
  reason: string,
): Promise<DeletedSessionSummary> {
  if (!canManageActivity(user)) {
    throw new ActivityAuthError(403, 'Only the Team Leader can delete an activity.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ActivityError(400, 'A reason is required to delete an activity.');
  if (cleanReason.length > 500) throw new ActivityError(400, 'The reason must be 500 characters or fewer.');
  if (!sessionId || typeof sessionId !== 'string') {
    throw new ActivityError(400, 'Choose an activity first.');
  }
  // Load first so the audit log keeps who and what was deleted.
  const { data: found, error: findError } = await db()
    .from('activity_sessions')
    .select(SESSION_SELECT)
    .eq('id', sessionId)
    .maybeSingle();
  if (findError) throw new Error(findError.message);
  if (!found) throw new ActivityError(404, 'This activity was not found — it may already be deleted.');
  const session = toSession(found as unknown as SessionRow);
  // Foreign keys are RESTRICT (see 001-activity-tracker-phase1.sql): both
  // activity_audit_logs.session_id and reconciliation_requests.session_id
  // reference activity_sessions(id), so the session cannot be deleted
  // while any row still points at it. Unlink first — the rows themselves
  // stay (the audit history and the correction requests are kept, with
  // their details intact), only the link to the deleted session is cut.
  const { error: unlinkAuditError } = await db()
    .from('activity_audit_logs')
    .update({ session_id: null })
    .eq('session_id', sessionId);
  if (unlinkAuditError) throw new Error(unlinkAuditError.message);
  // A pending correction for a deleted session has nothing left to correct.
  const nowIso = new Date().toISOString();
  const { data: rejected, error: rejError } = await db()
    .from('reconciliation_requests')
    .update({
      session_id: null,
      status: 'rejected',
      reviewed_by: user.email,
      reviewed_at: nowIso,
      review_remarks: 'Session deleted by the Team Leader.',
      updated_at: nowIso,
    })
    .eq('session_id', sessionId)
    .eq('status', 'pending')
    .select('id');
  if (rejError) throw new Error(rejError.message);
  const autoRejected = (rejected ?? []).length;
  const { error: unlinkReconError } = await db()
    .from('reconciliation_requests')
    .update({ session_id: null })
    .eq('session_id', sessionId);
  if (unlinkReconError) throw new Error(unlinkReconError.message);
  const { data: deleted, error: delError } = await db()
    .from('activity_sessions')
    .delete()
    .eq('id', sessionId)
    .select('id')
    .maybeSingle();
  if (delError) throw new Error(delError.message);
  if (!deleted) throw new ActivityError(404, 'This activity was not found — it may already be deleted.');
  // toSession drops the advisor fields, so the audit log reads them from
  // the raw row — who and what was deleted must survive the deletion.
  // The audit row itself cannot point at the deleted session (same foreign
  // key), so session_id is null and the deleted id lives in details.
  const rawRow = found as unknown as SessionRow;
  await auditLog('session_deleted', user, null, {
    deleted_session_id: sessionId,
    employee_id: rawRow.employee_id,
    advisor_name: rawRow.advisor_name,
    activity_id: session.activityId,
    activity_name: session.activityName,
    start_time: session.startTime,
    end_time: session.endTime,
    duration_seconds: session.durationSeconds,
    status: session.status,
    source: session.source,
    reason: cleanReason,
    auto_rejected_requests: autoRejected,
  });
  return {
    id: session.id,
    employeeId: rawRow.employee_id,
    advisorName: rawRow.advisor_name,
    activityName: session.activityName,
    startTime: session.startTime,
    endTime: session.endTime,
    durationSeconds: session.durationSeconds,
    status: session.status,
    autoRejectedRequests: autoRejected,
  };
}

// ---------------------------------------------------------------------------
// Time Reconciliation (Phase 4)
// ---------------------------------------------------------------------------

interface ReconciliationRequestRow {
  id: string;
  session_id: string | null;
  employee_id: string;
  employee_email: string;
  advisor_name: string;
  activity_id: string;
  requested_start: string;
  requested_end: string;
  reason: string;
  remarks: string;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_remarks: string | null;
  created_at: string;
  updated_at: string;
  activity_categories: { name: string; icon: string } | null;
  activity_sessions: {
    id: string;
    activity_id: string;
    start_time: string;
    end_time: string | null;
    duration_seconds: number | null;
    status: string;
    activity_categories: { name: string; icon: string } | null;
  } | null;
}

const RECONCILIATION_SELECT =
  '*, activity_categories(name, icon), activity_sessions(id, activity_id, start_time, end_time, duration_seconds, status, activity_categories(name, icon))';

function toRequest(row: ReconciliationRequestRow): ReconciliationRequestDto {
  const s = row.activity_sessions;
  return {
    id: row.id,
    sessionId: row.session_id,
    employeeId: row.employee_id,
    employeeEmail: row.employee_email,
    advisorName: row.advisor_name,
    activityId: row.activity_id,
    activityName: row.activity_categories?.name ?? 'Unknown activity',
    icon: row.activity_categories?.icon ?? 'briefcase',
    requestedStart: row.requested_start,
    requestedEnd: row.requested_end,
    reason: row.reason,
    remarks: row.remarks,
    status: row.status as ReconciliationStatus,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewRemarks: row.review_remarks,
    createdAt: row.created_at,
    originalSession: s
      ? {
          id: s.id,
          activityId: s.activity_id,
          activityName: s.activity_categories?.name ?? 'Unknown activity',
          icon: s.activity_categories?.icon ?? 'briefcase',
          startTime: s.start_time,
          endTime: s.end_time,
          durationSeconds: s.duration_seconds,
          status: s.status as ActivitySessionStatus,
        }
      : null,
  };
}

/** Shared validation for a requested/corrected time range. Returns the
 *  parsed [start, end] pair plus the server-computed duration, or throws
 *  ActivityError(400). Same rules as manual entry. */
function validateRequestedRange(
  startInput: string,
  endInput: string,
): { start: Date; end: Date; duration: number } {
  const start = new Date(startInput);
  const end = new Date(endInput);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ActivityError(400, 'Invalid start or end time.');
  }
  if (end.getTime() <= start.getTime()) {
    throw new ActivityError(400, 'End time must be after start time.');
  }
  // 5 minutes of clock skew is tolerated; anything further ahead is a mistake.
  if (end.getTime() > Date.now() + 5 * 60 * 1000) {
    throw new ActivityError(400, 'End time cannot be in the future.');
  }
  const duration = Math.floor((end.getTime() - start.getTime()) / 1000);
  if (duration > MAX_MANUAL_SECONDS) {
    throw new ActivityError(400, 'An activity cannot be longer than 12 hours.');
  }
  return { start, end, duration };
}

/** True when any session of this advisor overlaps [start, end).
 *  `excludeSessionId` skips the session being corrected. Same pattern as
 *  the manual-entry overlap check. */
async function hasOverlap(
  employeeId: string,
  startIso: string,
  endIso: string,
  excludeSessionId?: string | null,
): Promise<boolean> {
  let query = db()
    .from('activity_sessions')
    .select('id')
    .eq('employee_id', employeeId)
    .lt('start_time', endIso)
    .or(`end_time.gt.${startIso},end_time.is.null`);
  if (excludeSessionId) query = query.neq('id', excludeSessionId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function submitReconciliation(
  user: PortalUser,
  employeeId: string,
  advisorName: string,
  input: {
    sessionId?: string | null;
    activityId: string;
    requestedStart: string;
    requestedEnd: string;
    reason: string;
    remarks?: string;
  },
): Promise<ReconciliationRequestDto> {
  const { start, end } = validateRequestedRange(input.requestedStart, input.requestedEnd);
  const reason = String(input.reason || '').trim();
  if (!reason) throw new ActivityError(400, 'A reason is required for a time correction.');
  if (reason.length > 500) throw new ActivityError(400, 'The reason must be 500 characters or fewer.');
  const remarks = String(input.remarks || '').trim();
  if (remarks.length > 1000) throw new ActivityError(400, 'Remarks must be 1000 characters or fewer.');

  let session: ActivitySessionDto | null = null;
  if (input.sessionId) {
    // The session must exist, belong to this advisor, and be finished.
    const { data, error } = await db()
      .from('activity_sessions')
      .select(SESSION_SELECT)
      .eq('id', input.sessionId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new ActivityError(404, 'The activity entry was not found.');
    const row = data as unknown as SessionRow;
    if (row.employee_id !== employeeId) {
      throw new ActivityError(403, 'You can only request corrections for your own activities.');
    }
    if (row.end_time === null) {
      throw new ActivityError(400, 'End the activity first, then request a correction.');
    }
    session = toSession(row);
    // A correction corrects times, not the activity.
    if (input.activityId !== session.activityId) {
      throw new ActivityError(400, 'A correction corrects times, not the activity.');
    }
    // One pending request per session at a time.
    const { data: pending, error: pendingError } = await db()
      .from('reconciliation_requests')
      .select('id')
      .eq('session_id', input.sessionId)
      .eq('status', 'pending')
      .limit(1);
    if (pendingError) throw new Error(pendingError.message);
    if (pending && pending.length > 0) {
      throw new ActivityError(409, 'A correction request for this entry is already pending.');
    }
  }

  // For an existing entry the category need not still be active (it may
  // have been deactivated after the session was recorded); a missed
  // activity must use an active category.
  const category = session
    ? await getCategoryOrThrow(input.activityId, false)
    : await getCategoryOrThrow(input.activityId);

  // Overlap check at request time (Ismail 2026-12-20): the advisor sees
  // this error when submitting, not the Team Leader at approval.
  const overlap = await hasOverlap(
    employeeId,
    start.toISOString(),
    end.toISOString(),
    session ? session.id : null,
  );
  if (overlap) {
    throw new ActivityError(409, 'The requested time overlaps another activity.');
  }

  const { data, error } = await db()
    .from('reconciliation_requests')
    .insert({
      session_id: session ? session.id : null,
      employee_id: employeeId,
      employee_email: user.email,
      advisor_name: advisorName,
      activity_id: category.id,
      requested_start: start.toISOString(),
      requested_end: end.toISOString(),
      reason,
      remarks,
    })
    .select(RECONCILIATION_SELECT)
    .single();
  if (error) throw new Error(error.message);
  const request = toRequest(data as unknown as ReconciliationRequestRow);
  if (session) {
    // Mark the session so team views show it is under review. Best-effort:
    // the request itself is the source of truth.
    try {
      await db()
        .from('activity_sessions')
        .update({ reconciliation_status: 'pending', updated_at: new Date().toISOString() })
        .eq('id', session.id)
        .eq('employee_id', employeeId);
    } catch {
      // Ignore — the request was created.
    }
  }
  await auditLog(
    'reconciliation_requested',
    user,
    session ? session.id : null,
    {
      activity_id: category.id,
      activity_name: category.name,
      requested_start: start.toISOString(),
      requested_end: end.toISOString(),
      reason,
    },
    request.id,
  );
  return request;
}

export async function listMyReconciliationRequests(
  employeeId: string,
  opts: { page: number; pageSize: number; status?: string },
): Promise<ReconciliationPageDto> {
  const page = Math.max(1, Math.floor(opts.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(opts.pageSize) || 10));
  let query = db()
    .from('reconciliation_requests')
    .select(RECONCILIATION_SELECT, { count: 'exact' })
    .eq('employee_id', employeeId);
  if (opts.status && ['pending', 'approved', 'rejected'].includes(opts.status)) {
    query = query.eq('status', opts.status);
  }
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  return {
    requests: ((data ?? []) as unknown as ReconciliationRequestRow[]).map(toRequest),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

export async function listTeamReconciliationRequests(opts: {
  page: number;
  pageSize: number;
  status?: string;
  advisorSearch?: string;
}): Promise<ReconciliationPageDto> {
  const page = Math.max(1, Math.floor(opts.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(opts.pageSize) || 10));
  let query = db().from('reconciliation_requests').select(RECONCILIATION_SELECT, { count: 'exact' });
  if (opts.status && ['pending', 'approved', 'rejected'].includes(opts.status)) {
    query = query.eq('status', opts.status);
  }
  if (opts.advisorSearch) {
    query = query.ilike('advisor_name', `%${opts.advisorSearch.replace(/[%_\\]/g, '')}%`);
  }
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error(error.message);
  const total = count ?? 0;
  // Pending count for the header (all advisors, unfiltered).
  const { count: pendingCount } = await db()
    .from('reconciliation_requests')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  return {
    requests: ((data ?? []) as unknown as ReconciliationRequestRow[]).map(toRequest),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    pendingCount: pendingCount ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Roster check for reconciliation approval (Activity Tracker Phase 2)
// ---------------------------------------------------------------------------

/** Roster check before approving a correction request. Returns a note for
 *  the audit log, or null when the roster fully covers the request.
 *  Throws ActivityError(400) when the roster says the time cannot be
 *  approved. OFF days and missing rosters allow the approval; so does a
 *  missing I-help ID or an unreachable roster — both are noted in the
 *  audit details instead of blocking the Team Leader, because the check
 *  is advisory when the roster itself cannot be read. */
async function checkRosterForApproval(
  employeeId: string,
  requestedStart: Date,
  requestedEnd: Date,
): Promise<string | null> {
  const sessionDate = dhakaDateOf(requestedStart.toISOString());
  if (!sessionDate) return 'Roster check skipped: the requested start time has no Dhaka date.';
  let iHelpId = '';
  try {
    const roster = await getTeamRoster();
    iHelpId = roster.find((a) => a.employeeId === employeeId)?.iHelpId || '';
  } catch (e) {
    return `Roster check unavailable: the employee roster could not be loaded (${String((e as Error)?.message || e)}).`;
  }
  if (!iHelpId) {
    return 'Roster check skipped: the advisor has no I-help ID in the Employee Database.';
  }
  let today: RosterDay;
  let yesterday: RosterDay | null = null;
  try {
    today = await getRosterDay(iHelpId, sessionDate);
    yesterday = await getRosterDay(iHelpId, prevDayStr(sessionDate));
  } catch (e) {
    return `Roster check unavailable: ${String((e as Error)?.message || e)}`;
  }
  if (today.status === 'regine') {
    throw new ActivityError(400, 'Advisor was not on the team roster on this date.');
  }
  if (today.status === 'off' || today.status === 'no-roster') return null;
  const dayStartMs = new Date(dhakaDayBounds(sessionDate).from).getTime();
  const startMin = Math.floor((requestedStart.getTime() - dayStartMs) / 60000);
  const endMin = Math.floor((requestedEnd.getTime() - dayStartMs) / 60000);
  if (!overlapsShift(today, yesterday, startMin, endMin)) {
    throw new ActivityError(400, 'Requested time is outside the roster shift.');
  }
  return null;
}

export async function reviewReconciliation(
  user: PortalUser,
  input: { requestId: string; decision: 'approved' | 'rejected'; reviewRemarks?: string },
): Promise<ReconciliationRequestDto> {
  if (!canManageActivity(user)) {
    throw new ActivityAuthError(403, 'Only the Team Leader can review correction requests.');
  }
  if (input.decision !== 'approved' && input.decision !== 'rejected') {
    throw new ActivityError(400, 'Decision must be approved or rejected.');
  }
  const reviewRemarks = String(input.reviewRemarks || '').trim();
  if (input.decision === 'rejected') {
    if (!reviewRemarks) throw new ActivityError(400, 'A reason is required to reject a correction request.');
    if (reviewRemarks.length > 500) {
      throw new ActivityError(400, 'The review remarks must be 500 characters or fewer.');
    }
  } else if (reviewRemarks.length > 500) {
    throw new ActivityError(400, 'The review remarks must be 500 characters or fewer.');
  }

  // Load the request with its original session (if any).
  const { data, error } = await db()
    .from('reconciliation_requests')
    .select(RECONCILIATION_SELECT)
    .eq('id', input.requestId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(404, 'The correction request was not found.');
  const rawRow = data as unknown as ReconciliationRequestRow;
  const request = toRequest(rawRow);
  if (request.status !== 'pending') {
    throw new ActivityError(400, 'This request has already been reviewed.');
  }

  const nowIso = new Date().toISOString();
  let appliedSessionId: string | null = request.sessionId;
  let rosterNote: string | null = null;

  if (input.decision === 'approved') {
    // Re-validate the range at review time (time may have passed since
    // submission) and check overlaps against the advisor's OTHER sessions.
    const { start, end, duration } = validateRequestedRange(request.requestedStart, request.requestedEnd);
    const overlap = await hasOverlap(
      request.employeeId,
      start.toISOString(),
      end.toISOString(),
      request.sessionId,
    );
    if (overlap) {
      throw new ActivityError(409, 'The requested time overlaps another activity.');
    }
    // Roster check (Phase 2): the requested time must fall inside the
    // advisor's roster shift for the session date (overnight-aware).
    // Regine days and out-of-shift times are rejected here; OFF days,
    // missing rosters and missing I-help IDs allow with an audit note.
    rosterNote = await checkRosterForApproval(request.employeeId, start, end);
    if (request.sessionId) {
      // Correct the existing session in place. The original times stay
      // recorded in this request and in the audit log below.
      const { error: updError } = await db()
        .from('activity_sessions')
        .update({
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          duration_seconds: duration,
          reconciliation_status: 'approved',
          updated_at: nowIso,
        })
        .eq('id', request.sessionId);
      if (updError) throw new Error(updError.message);
    } else {
      // Missed activity: create the completed session the advisor never timed.
      const { data: created, error: insError } = await db()
        .from('activity_sessions')
        .insert({
          employee_id: request.employeeId,
          employee_email: rawRow.employee_email,
          advisor_name: request.advisorName,
          activity_id: request.activityId,
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          duration_seconds: duration,
          status: 'completed',
          created_by: rawRow.employee_email,
          stopped_by: rawRow.employee_email,
          source: 'reconciliation',
          reconciliation_status: 'approved',
        })
        .select('id')
        .single();
      if (insError) throw new Error(insError.message);
      appliedSessionId = (created as { id: string }).id;
    }
  } else if (request.sessionId) {
    // Rejected: the session keeps its original times; only its flag changes.
    const { error: updError } = await db()
      .from('activity_sessions')
      .update({ reconciliation_status: 'rejected', updated_at: nowIso })
      .eq('id', request.sessionId);
    if (updError) throw new Error(updError.message);
  }

  // The status=pending guard makes a double-review safe: only the first
  // review matches a row.
  const { data: updated, error: reqError } = await db()
    .from('reconciliation_requests')
    .update({
      status: input.decision,
      reviewed_by: user.email,
      reviewed_at: nowIso,
      review_remarks: reviewRemarks,
      updated_at: nowIso,
    })
    .eq('id', request.id)
    .eq('status', 'pending')
    .select(RECONCILIATION_SELECT)
    .maybeSingle();
  if (reqError) throw new Error(reqError.message);
  if (!updated) {
    throw new ActivityError(400, 'This request has already been reviewed.');
  }
  const updatedRequest = toRequest(updated as unknown as ReconciliationRequestRow);
  await auditLog(
    input.decision === 'approved' ? 'reconciliation_approved' : 'reconciliation_rejected',
    user,
    appliedSessionId,
    {
      employee_id: request.employeeId,
      advisor_name: request.advisorName,
      activity_id: request.activityId,
      activity_name: request.activityName,
      original_start: request.originalSession?.startTime ?? null,
      original_end: request.originalSession?.endTime ?? null,
      new_start: request.requestedStart,
      new_end: request.requestedEnd,
      reason: request.reason,
      review_remarks: reviewRemarks,
      roster_note: rosterNote,
    },
    request.id,
  );
  return updatedRequest;
}

// ---------------------------------------------------------------------------
// Activity Settings — categories (Phase 4)
// ---------------------------------------------------------------------------

export async function listAllCategories(): Promise<ActivityCategoryDto[]> {
  const { data, error } = await db()
    .from('activity_categories')
    .select('id, name, icon, description, display_order, is_active')
    .order('display_order', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as CategoryRow[]).map(toCategory);
}

const KNOWN_ICONS = new Set(ACTIVITY_ICON_KEYS);

function validateCategoryIcon(icon: unknown): string {
  if (icon === undefined || icon === null || icon === '') return 'briefcase';
  if (typeof icon !== 'string' || !KNOWN_ICONS.has(icon)) {
    throw new ActivityError(400, 'Unknown activity icon.');
  }
  return icon;
}

function validateCategoryName(name: unknown): string {
  const clean = String(name ?? '').trim();
  if (!clean) throw new ActivityError(400, 'A category name is required.');
  if (clean.length > 100) throw new ActivityError(400, 'The category name must be 100 characters or fewer.');
  return clean;
}

/** Case-insensitive name uniqueness (ilike without % is an exact match). */
async function assertCategoryNameUnique(name: string, excludeId?: string): Promise<void> {
  let query = db()
    .from('activity_categories')
    .select('id')
    .ilike('name', name.replace(/[%_\\]/g, ''));
  if (excludeId) query = query.neq('id', excludeId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  if (data && data.length > 0) {
    throw new ActivityError(409, 'An activity with this name already exists.');
  }
}

export async function createCategory(
  user: PortalUser,
  input: { name: string; icon?: string; description?: string },
): Promise<ActivityCategoryDto> {
  if (!canManageActivity(user)) {
    throw new ActivityAuthError(403, 'Only the Team Leader can manage activity categories.');
  }
  const name = validateCategoryName(input.name);
  const icon = validateCategoryIcon(input.icon);
  const description = String(input.description || '').trim();
  if (description.length > 500) {
    throw new ActivityError(400, 'The description must be 500 characters or fewer.');
  }
  await assertCategoryNameUnique(name);
  const { data: maxRow, error: maxError } = await db()
    .from('activity_categories')
    .select('display_order')
    .order('display_order', { ascending: false })
    .limit(1);
  if (maxError) throw new Error(maxError.message);
  const nextOrder = ((maxRow?.[0] as { display_order?: number } | undefined)?.display_order ?? 0) + 1;
  const { data, error } = await db()
    .from('activity_categories')
    .insert({ name, icon, description, display_order: nextOrder, is_active: true })
    .select('id, name, icon, description, display_order, is_active')
    .single();
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ActivityError(409, 'An activity with this name already exists.');
    }
    throw new Error(error.message);
  }
  const category = toCategory(data as unknown as CategoryRow);
  await auditLog('category_created', user, null, { category_id: category.id, name, icon });
  return category;
}

export async function updateCategory(
  user: PortalUser,
  input: {
    id: string;
    name?: string;
    icon?: string;
    description?: string;
    isActive?: boolean;
    displayOrder?: number;
  },
): Promise<ActivityCategoryDto> {
  if (!canManageActivity(user)) {
    throw new ActivityAuthError(403, 'Only the Team Leader can manage activity categories.');
  }
  const { data: existing, error: loadError } = await db()
    .from('activity_categories')
    .select('id, name, icon, description, display_order, is_active')
    .eq('id', input.id)
    .maybeSingle();
  if (loadError) throw new Error(loadError.message);
  if (!existing) throw new ActivityError(404, 'The activity was not found.');
  const current = existing as unknown as CategoryRow;

  const patch: Record<string, unknown> = {};
  let deactivating = false;
  if (input.name !== undefined) {
    const name = validateCategoryName(input.name);
    if (name.toLowerCase() !== current.name.toLowerCase()) {
      await assertCategoryNameUnique(name, current.id);
    }
    patch.name = name;
  }
  if (input.icon !== undefined) patch.icon = validateCategoryIcon(input.icon);
  if (input.description !== undefined) {
    const description = String(input.description || '').trim();
    if (description.length > 500) {
      throw new ActivityError(400, 'The description must be 500 characters or fewer.');
    }
    patch.description = description;
  }
  if (input.isActive !== undefined) {
    if (typeof input.isActive !== 'boolean') throw new ActivityError(400, 'isActive must be true or false.');
    patch.is_active = input.isActive;
    deactivating = current.is_active && !input.isActive;
  }

  // Reorder: swap display_order with the category currently holding the
  // target order, via a temporary -1 so the unique constraint never sees
  // two rows with the same order.
  if (input.displayOrder !== undefined && input.displayOrder !== current.display_order) {
    const target = Math.floor(input.displayOrder);
    if (!Number.isFinite(target) || target < 1) {
      throw new ActivityError(400, 'Display order must be a positive number.');
    }
    const { data: holder, error: holderError } = await db()
      .from('activity_categories')
      .select('id, display_order')
      .eq('display_order', target)
      .neq('id', current.id)
      .maybeSingle();
    if (holderError) throw new Error(holderError.message);
    if (holder) {
      const holderRow = holder as unknown as CategoryRow;
      const steps = [
        db().from('activity_categories').update({ display_order: -1 }).eq('id', current.id),
        db().from('activity_categories').update({ display_order: current.display_order }).eq('id', holderRow.id),
        db().from('activity_categories').update({ display_order: target }).eq('id', current.id),
      ];
      for (const step of steps) {
        const { error: stepError } = await step;
        if (stepError) throw new Error(stepError.message);
      }
    } else {
      patch.display_order = target;
    }
  }

  patch.updated_at = new Date().toISOString();
  const { data, error } = await db()
    .from('activity_categories')
    .update(patch)
    .eq('id', current.id)
    .select('id, name, icon, description, display_order, is_active')
    .single();
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ActivityError(409, 'An activity with this name already exists.');
    }
    throw new Error(error.message);
  }
  const category = toCategory(data as unknown as CategoryRow);
  await auditLog(deactivating ? 'category_deactivated' : 'category_updated', user, null, {
    category_id: category.id,
    name: category.name,
    changes: patch,
  });
  return category;
}

// ---------------------------------------------------------------------------
// Activity Reports (Phase 5)
// ---------------------------------------------------------------------------

export const MAX_REPORT_RANGE_DAYS = 92;
const REPORT_SUMMARY_PAGE_SIZE = 1000;
const REPORT_SUMMARY_ROW_CAP = 50000;

export interface ActivityReportOpts {
  from: string;
  to: string;
  advisorId?: string;
  activityId?: string;
  status?: ActivityReportStatus;
  reconciliationStatus?: ActivityReportReconciliation;
  team?: string;
  page: number;
  pageSize: number;
}

const REPORT_STATUSES: ActivityReportStatus[] = ['active', 'completed', 'force_stopped'];
const REPORT_RECONCILIATION_STATUSES: ActivityReportReconciliation[] = [
  'none',
  'pending',
  'approved',
  'rejected',
];

function validateReportRange(from: string, to: string): void {
  if (!isValidDhakaDate(from) || !isValidDhakaDate(to)) {
    throw new ActivityError(400, 'Invalid date format. Use yyyy-MM-dd.');
  }
  if (from > to) throw new ActivityError(400, 'From date is after To date.');
  const dayCount =
    Math.round((new Date(to + 'T00:00:00Z').getTime() - new Date(from + 'T00:00:00Z').getTime()) / 86400000) + 1;
  if (dayCount > MAX_REPORT_RANGE_DAYS) {
    throw new ActivityError(400, `Date range cannot exceed ${MAX_REPORT_RANGE_DAYS} days.`);
  }
}

function emptyReportSummary(): ActivityReportSummaryDto {
  return {
    totalSeconds: 0,
    totalCount: 0,
    completedCount: 0,
    avgSeconds: 0,
    longestSeconds: 0,
    shortestSeconds: 0,
    byActivity: [],
    byAdvisor: [],
  };
}

function toReportRow(row: SessionRow): ActivityReportRowDto {
  const s = toSession(row);
  const isActive = s.status === 'active';
  return {
    id: s.id,
    date: dhakaDateOf(s.startTime),
    advisorName: row.advisor_name || '',
    employeeId: row.employee_id || '',
    activityName: s.activityName,
    icon: s.icon,
    startTime: s.startTime,
    endTime: s.endTime,
    durationSeconds: isActive
      ? Math.max(0, Math.floor((Date.now() - new Date(s.startTime).getTime()) / 1000))
      : (s.durationSeconds ?? 0),
    status: s.status,
    reconciliationStatus: (row.reconciliation_status || 'none') as ActivityReportReconciliation,
    source: s.source,
  };
}

interface ResolvedReportScope {
  employeeId?: string;
  teamEmployeeIds?: string[];
}

/** Role scoping for reports. Advisors are FORCED to their own id (any
 *  advisorId/team they send is ignored). TL/QA may filter by advisor
 *  (must exist in the roster) and/or team. */
async function resolveReportScope(
  user: PortalUser,
  opts: Omit<ActivityReportOpts, 'page' | 'pageSize'>,
): Promise<ResolvedReportScope> {
  if (user.role === 'advisor') {
    const { employeeId } = requireAdvisorIdentity(user);
    return { employeeId };
  }
  let employeeId: string | undefined;
  if (opts.advisorId) {
    const roster = await getTeamRoster();
    if (!roster.some((r) => r.employeeId === opts.advisorId)) {
      throw new ActivityError(404, 'Advisor not found.');
    }
    employeeId = opts.advisorId;
  }
  let teamEmployeeIds: string[] | undefined;
  if (opts.team) {
    const roster = await getTeamRoster();
    teamEmployeeIds = roster.filter((r) => r.team === opts.team).map((r) => r.employeeId);
  }
  return { employeeId, teamEmployeeIds };
}

async function assertActivityExists(activityId: string): Promise<void> {
  const { data, error } = await db()
    .from('activity_categories')
    .select('id')
    .eq('id', activityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(400, 'Activity not found.');
}

function buildReportQuery(
  from: string,
  to: string,
  scope: ResolvedReportScope,
  opts: Omit<ActivityReportOpts, 'page' | 'pageSize'>,
) {
  const boundsFrom = dhakaDayBounds(from).from;
  const boundsTo = dhakaDayBounds(to).to;
  let query = db()
    .from('activity_sessions')
    .select(SESSION_SELECT, { count: 'exact' })
    .gte('start_time', boundsFrom)
    .lt('start_time', boundsTo);
  if (scope.employeeId) query = query.eq('employee_id', scope.employeeId);
  // Never pass an empty array to .in() — the caller short-circuits the
  // empty-team case before querying.
  if (scope.teamEmployeeIds) query = query.in('employee_id', scope.teamEmployeeIds);
  if (opts.activityId) query = query.eq('activity_id', opts.activityId);
  if (opts.status) query = query.eq('status', opts.status);
  if (opts.reconciliationStatus) query = query.eq('reconciliation_status', opts.reconciliationStatus);
  return query;
}

/** Fetch the FULL filtered set in 1,000-row chunks (for the summary and
 *  the CSV). Capped at 50,000 rows as a safety valve — realistic volumes
 *  (31 advisors, 92 days) are far below it. */
async function fetchAllReportSessions(
  from: string,
  to: string,
  scope: ResolvedReportScope,
  opts: Omit<ActivityReportOpts, 'page' | 'pageSize'>,
): Promise<SessionRow[]> {
  const all: SessionRow[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await buildReportQuery(from, to, scope, opts)
      .order('start_time', { ascending: false })
      .range(offset, offset + REPORT_SUMMARY_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as unknown as SessionRow[];
    all.push(...chunk);
    if (chunk.length < REPORT_SUMMARY_PAGE_SIZE) break;
    offset += REPORT_SUMMARY_PAGE_SIZE;
    if (offset >= REPORT_SUMMARY_ROW_CAP) break;
  }
  return all;
}

/** Aggregate the full filtered set. "Completed" here means ended
 *  (end_time set) — completed and force-stopped sessions alike, matching
 *  the convention in the other summary functions. */
function summarizeReportRows(rows: ActivityReportRowDto[]): ActivityReportSummaryDto {
  let totalSeconds = 0;
  let completedCount = 0;
  let completedSeconds = 0;
  let longestSeconds = 0;
  let shortestSeconds = 0;
  const byActivityMap = new Map<string, { name: string; icon: string; seconds: number; count: number }>();
  const byAdvisorMap = new Map<string, { employeeId: string; name: string; seconds: number; count: number }>();
  for (const r of rows) {
    totalSeconds += r.durationSeconds;
    if (r.endTime) {
      completedCount += 1;
      completedSeconds += r.durationSeconds;
      if (longestSeconds === 0 || r.durationSeconds > longestSeconds) longestSeconds = r.durationSeconds;
      if (shortestSeconds === 0 || r.durationSeconds < shortestSeconds) shortestSeconds = r.durationSeconds;
    }
    const a = byActivityMap.get(r.activityName) ?? { name: r.activityName, icon: r.icon, seconds: 0, count: 0 };
    a.seconds += r.durationSeconds;
    a.count += 1;
    byActivityMap.set(r.activityName, a);
    const adv = byAdvisorMap.get(r.employeeId) ?? {
      employeeId: r.employeeId,
      name: r.advisorName,
      seconds: 0,
      count: 0,
    };
    adv.seconds += r.durationSeconds;
    adv.count += 1;
    byAdvisorMap.set(r.employeeId, adv);
  }
  return {
    totalSeconds,
    totalCount: rows.length,
    completedCount,
    avgSeconds: completedCount > 0 ? Math.round(completedSeconds / completedCount) : 0,
    longestSeconds,
    shortestSeconds,
    byActivity: [...byActivityMap.values()].sort((a, b) => b.seconds - a.seconds),
    byAdvisor: [...byAdvisorMap.values()].sort((a, b) => b.seconds - a.seconds),
  };
}

function validateReportFilters(opts: Omit<ActivityReportOpts, 'page' | 'pageSize'>): void {
  if (opts.status && !REPORT_STATUSES.includes(opts.status)) {
    throw new ActivityError(400, 'Invalid status filter.');
  }
  if (opts.reconciliationStatus && !REPORT_RECONCILIATION_STATUSES.includes(opts.reconciliationStatus)) {
    throw new ActivityError(400, 'Invalid reconciliation status filter.');
  }
}

/** Paginated report rows + a summary covering the FULL filtered set
 *  (not just the page). */
export async function getActivityReport(user: PortalUser, opts: ActivityReportOpts): Promise<ActivityReportDto> {
  validateReportRange(opts.from, opts.to);
  validateReportFilters(opts);
  if (opts.activityId) await assertActivityExists(opts.activityId);
  const scope = await resolveReportScope(user, opts);
  const page = Math.max(1, Math.floor(opts.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(opts.pageSize) || 25));
  if (scope.teamEmployeeIds && scope.teamEmployeeIds.length === 0) {
    return {
      from: opts.from,
      to: opts.to,
      rows: [],
      pagination: { page, pageSize, total: 0, totalPages: 0 },
      summary: emptyReportSummary(),
    };
  }
  const { data, error, count } = await buildReportQuery(opts.from, opts.to, scope, opts)
    .order('start_time', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as unknown as SessionRow[]).map(toReportRow);
  const allRows = await fetchAllReportSessions(opts.from, opts.to, scope, opts);
  const summary = summarizeReportRows(allRows.map(toReportRow));
  const total = count ?? 0;
  return {
    from: opts.from,
    to: opts.to,
    rows,
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    summary,
  };
}

const REPORT_STATUS_LABELS: Record<ActivityReportStatus, string> = {
  active: 'Active',
  completed: 'Completed',
  force_stopped: 'Stopped by TL',
};

const REPORT_RECONCILIATION_LABELS: Record<ActivityReportReconciliation, string> = {
  none: 'None',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return '"' + value.replace(/"/g, '""') + '"';
  return value;
}

/** The full filtered set as RFC 4180 CSV (max 50,000 rows, same cap as
 *  the summary fetch). Same filters and role scoping as getActivityReport. */
export async function exportActivityReportCsv(
  user: PortalUser,
  opts: Omit<ActivityReportOpts, 'page' | 'pageSize'>,
): Promise<string> {
  validateReportRange(opts.from, opts.to);
  validateReportFilters(opts);
  if (opts.activityId) await assertActivityExists(opts.activityId);
  const scope = await resolveReportScope(user, opts);
  let rows: ActivityReportRowDto[] = [];
  if (!(scope.teamEmployeeIds && scope.teamEmployeeIds.length === 0)) {
    const allRows = await fetchAllReportSessions(opts.from, opts.to, scope, opts);
    rows = allRows.map(toReportRow);
  }
  const lines: string[] = [
    'Date,Advisor Name,Employee ID,Activity Name,Start,End,Total Duration,Activity Status,Reconciliation Status',
  ];
  for (const r of rows) {
    lines.push(
      [
        r.date,
        r.advisorName,
        r.employeeId,
        r.activityName,
        formatDhakaDateTimeShort(r.startTime),
        formatDhakaDateTimeShort(r.endTime),
        formatDuration(r.durationSeconds),
        REPORT_STATUS_LABELS[r.status],
        REPORT_RECONCILIATION_LABELS[r.reconciliationStatus],
      ]
        .map(csvEscape)
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

/** Map a thrown error to the JSON response activity routes return. */
export function activityErrorResponse(err: unknown): Response {
  if (err instanceof ActivityAuthError || err instanceof ActivityError) {
    return Response.json({ ok: false, error: err.message }, { status: err.status });
  }
  return Response.json(
    { ok: false, error: String((err as Error)?.message || err) },
    { status: 500 },
  );
}
