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
import type { Employee } from '@/lib/types';
import type { PortalUser } from '@/lib/leads-supabase';
import { ActivityAuthError, canManageActivity } from '@/lib/activity-auth';
import {
  EXPECTED_WORK_SECONDS,
  MAX_MANUAL_SECONDS,
  addDaysIso,
  dhakaDayBounds,
  dhakaTodayIso,
  type ActivityCategoryDto,
  type ActivitySessionDto,
  type ActivitySessionStatus,
  type AdvisorDetailDto,
  type HistoryPageDto,
  type MyAnalyticsDto,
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

async function getCategoryOrThrow(activityId: string): Promise<CategoryRow> {
  const { data, error } = await db()
    .from('activity_categories')
    .select('id, name, icon, description, display_order, is_active')
    .eq('id', activityId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ActivityError(400, 'Activity not found.');
  const row = data as unknown as CategoryRow;
  if (!row.is_active) throw new ActivityError(400, 'This activity is no longer available.');
  return row;
}

/** Best-effort audit insert — an audit failure must never fail the action. */
async function auditLog(
  action: string,
  user: PortalUser,
  sessionId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  try {
    await db().from('activity_audit_logs').insert({
      session_id: sessionId,
      actor_email: user.email,
      actor_role: user.role,
      action,
      details,
    });
  } catch {
    // Swallowed on purpose: the audit trail is secondary to the action.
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
    expectedSeconds: EXPECTED_WORK_SECONDS,
    untrackedSeconds: Math.max(0, EXPECTED_WORK_SECONDS - totalSeconds),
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
