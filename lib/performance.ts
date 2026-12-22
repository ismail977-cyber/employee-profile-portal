// Performance Overview — SERVER ONLY.
// Reads public.performance_daily (the "Digital Productivity Report"
// Raw Data tab mirror) via the service_role client in lib/supabase.ts.
// Never imported by client components; frontend calls only
// /api/performance-overview.
//
// The sheet is the source of truth and the portal shows Raw Data
// exactly as it is, advisor-wise (Ismail's decision 2026-12-10):
// every Raw Data column is mirrored, nothing is invented. Late login,
// early logout, roster compliance and performance status do NOT exist
// in the source and are NOT computed here. The month summary below
// only sums / averages stored Raw Data columns (Working Hours N,
// Target Hour O, Lag Hour P, Login/Logout ratios H/I, Achievement Q)
// and counts the derived attendance (present / absent / off).
// A date with no row in the selected month is simply not listed —
// it is never shown as Absent.

import { getSupabase } from '@/lib/supabase';
import { callAppsScript } from '@/lib/appscript';
import type { PortalUser } from '@/lib/leads-supabase';
import type {
  PerformanceAdvisorOption,
  PerformanceAdvisorSummary,
  PerformanceDayRow,
  PerformanceOverviewData,
  PerformanceRosterTeamSummary,
  PerformanceSummary,
  PerformanceTeamDailyLag,
} from '@/lib/types';

const PERF_COLUMNS =
  'unique_id,work_date,i_help_id,advisor_name,roster_raw,roster_norm,shift_start_min,shift_end_min,first_login_raw,first_login_min,logout_raw,logout_min,login_ratio,logout_ratio,pre_break_seconds,meeting_break_seconds,short_break_seconds,online_active_seconds,working_seconds,target_seconds,lag_seconds,achievement,list_flag,lag_count,attendance,source_row,synced_at';

interface PerfDbRow {
  unique_id: string;
  work_date: string;
  i_help_id: string;
  advisor_name: string | null;
  roster_raw: string | null;
  roster_norm: string | null;
  shift_start_min: number | null;
  shift_end_min: number | null;
  first_login_raw: string | null;
  first_login_min: number | null;
  logout_raw: string | null;
  logout_min: number | null;
  login_ratio: number | string | null;
  logout_ratio: number | string | null;
  pre_break_seconds: number | null;
  meeting_break_seconds: number | null;
  short_break_seconds: number | null;
  online_active_seconds: number | null;
  working_seconds: number | null;
  target_seconds: number | null;
  lag_seconds: number | null;
  achievement: number | string | null;
  list_flag: number | null;
  lag_count: number | null;
  attendance: string | null;
  source_row: number | null;
  synced_at: string | null;
}

function str_(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

function numOrNull_(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function numOrZero_(v: unknown): number {
  const n = numOrNull_(v);
  return n === null ? 0 : n;
}

/** Current YYYY-MM in Asia/Dhaka. */
export function currentMonthDhaka(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

/** 'December 2026' for '2026-12'. */
export function periodLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${months[(m || 1) - 1]} ${y}`;
}

/** First/last day of a YYYY-MM month, or null when the month is invalid. */
function monthRange_(month: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return null;
  const year = +m[1];
  const mon = +m[2];
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, '0')}`,
  };
}

/** Fetch ALL rows of a query, paging in 1,000-row pages (same pattern as
 *  lib/leads-supabase.ts / lib/sales-dashboard.ts). */
async function fetchAll_<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  let from = 0;
  for (;;) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error('Supabase read failed: ' + error.message);
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
    from += PAGE;
  }
  return out;
}

function mapRow_(r: PerfDbRow): PerformanceDayRow {
  return {
    uniqueId: str_(r.unique_id),
    workDate: str_(r.work_date),
    iHelpId: str_(r.i_help_id),
    advisorName: str_(r.advisor_name),
    rosterRaw: str_(r.roster_raw),
    rosterNorm: r.roster_norm == null ? null : str_(r.roster_norm),
    shiftStartMin: numOrNull_(r.shift_start_min),
    shiftEndMin: numOrNull_(r.shift_end_min),
    firstLoginRaw: str_(r.first_login_raw),
    firstLoginMin: numOrNull_(r.first_login_min),
    logoutRaw: str_(r.logout_raw),
    logoutMin: numOrNull_(r.logout_min),
    loginRatio: numOrNull_(r.login_ratio),
    logoutRatio: numOrNull_(r.logout_ratio),
    preBreakSeconds: numOrZero_(r.pre_break_seconds),
    meetingBreakSeconds: numOrZero_(r.meeting_break_seconds),
    shortBreakSeconds: numOrZero_(r.short_break_seconds),
    onlineActiveSeconds: numOrZero_(r.online_active_seconds),
    workingSeconds: numOrZero_(r.working_seconds),
    targetSeconds: numOrZero_(r.target_seconds),
    lagSeconds: numOrZero_(r.lag_seconds),
    achievement: numOrNull_(r.achievement),
    listFlag: numOrNull_(r.list_flag),
    lagCount: numOrNull_(r.lag_count),
    attendance: str_(r.attendance) || 'present',
    sourceRow: numOrNull_(r.source_row),
  };
}

async function fetchPerformanceRows_(
  from: string,
  to: string,
  iHelpId?: string | null,
): Promise<PerformanceDayRow[]> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const rows = await fetchAll_<PerfDbRow>(async (f, t) => {
    let q = sb
      .from('performance_daily')
      .select(PERF_COLUMNS)
      .gte('work_date', from)
      .lte('work_date', to)
      .order('work_date', { ascending: true })
      .order('i_help_id', { ascending: true })
      .range(f, t);
    // An empty-string id is a real filter (an advisor with no I-help
    // ID matches nothing) — only undefined means "no filter" (team scope).
    if (iHelpId !== undefined && iHelpId !== null) q = q.eq('i_help_id', iHelpId);
    const { data, error } = await q;
    return { data: data as PerfDbRow[] | null, error: error as { message: string } | null };
  });
  return rows.map(mapRow_);
}

async function fetchPerformanceSyncState_(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb
    .from('performance_sync_state')
    .select('last_synced_at')
    .eq('id', 1)
    .limit(1);
  if (error) return null;
  const row = (data || [])[0] as { last_synced_at?: string | null } | undefined;
  return row?.last_synced_at || null;
}

interface EmployeeInfo {
  employeeId: string;
  name: string;
  team: string;
}

/** Employee Database rows keyed by I-help ID (canonical names, Employee
 *  IDs and teams for the header / selector). Best-effort: an Apps Script
 *  failure returns an empty map and the caller falls back to the sheet's
 *  own advisor_name — the page never fails for this. */
async function fetchEmployeeMap_(): Promise<Map<string, EmployeeInfo>> {
  const map = new Map<string, EmployeeInfo>();
  try {
    const { json } = await callAppsScript({ action: 'employees', pageSize: '200' });
    const data = json as {
      ok?: boolean;
      data?: { employeeId?: string; employeeName?: string; teamName?: string; iHelpId?: string }[];
    };
    if (!data || !data.ok || !Array.isArray(data.data)) return map;
    data.data.forEach((e) => {
      const id = String(e.iHelpId || '').trim();
      if (!id) return;
      map.set(id, {
        employeeId: String(e.employeeId || ''),
        name: String(e.employeeName || ''),
        team: String(e.teamName || ''),
      });
    });
  } catch {
    // Fall through with an empty map — sheet names are the fallback.
  }
  return map;
}

/** Average of the non-null values, or null when there are none. */
function avgOrNull_(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (present.length === 0) return null;
  return present.reduce((a, b) => a + b, 0) / present.length;
}

/** Month summary from Raw Data columns only (see the header note). */
export function summarizePerformanceRows(rows: PerformanceDayRow[]): PerformanceSummary {
  let scheduledDays = 0;
  let presentDays = 0;
  let absentDays = 0;
  let offDays = 0;
  let totalWorkingSeconds = 0;
  let totalTargetSeconds = 0;
  let totalLagSeconds = 0;
  let totalLagCount = 0;
  rows.forEach((r) => {
    if (r.attendance === 'present') {
      scheduledDays += 1;
      presentDays += 1;
    } else if (r.attendance === 'absent') {
      scheduledDays += 1;
      absentDays += 1;
    } else if (r.attendance === 'off') {
      offDays += 1;
    }
    totalWorkingSeconds += r.workingSeconds || 0;
    totalTargetSeconds += r.targetSeconds || 0;
    totalLagSeconds += r.lagSeconds || 0;
    totalLagCount += r.lagCount || 0;
  });
  return {
    scheduledDays,
    presentDays,
    absentDays,
    offDays,
    totalWorkingSeconds,
    totalTargetSeconds,
    totalLagSeconds,
    totalLagCount,
    avgDailyWorkingSeconds: presentDays > 0 ? totalWorkingSeconds / presentDays : null,
    avgLoginRatio: avgOrNull_(rows.map((r) => r.loginRatio)),
    avgLogoutRatio: avgOrNull_(rows.map((r) => r.logoutRatio)),
    avgAchievement: avgOrNull_(rows.map((r) => r.achievement)),
    rowCount: rows.length,
  };
}

/** Team roster-wise summary: one row per roster_norm in the month,
 *  across all advisors. Uses the per-date roster from Raw Data
 *  (roster_norm), never the current roster. 'OFF' is a group of its
 *  own; rows with no roster at all group under 'No roster'. Sorted by
 *  working hours desc (the roster carrying the most hours first). */
export function summarizeRosterTeamRows(rows: PerformanceDayRow[]): PerformanceRosterTeamSummary[] {
  const groups = new Map<
    string,
    {
      advisors: Set<string>;
      present: number;
      absent: number;
      off: number;
      working: number;
      target: number;
      lag: number;
      login: (number | null)[];
    }
  >();
  rows.forEach((r) => {
    const key = r.rosterNorm || r.rosterRaw || 'No roster';
    let g = groups.get(key);
    if (!g) {
      g = { advisors: new Set(), present: 0, absent: 0, off: 0, working: 0, target: 0, lag: 0, login: [] };
      groups.set(key, g);
    }
    g.advisors.add(r.iHelpId);
    if (r.attendance === 'present') g.present += 1;
    else if (r.attendance === 'absent') g.absent += 1;
    else if (r.attendance === 'off') g.off += 1;
    g.working += r.workingSeconds || 0;
    g.target += r.targetSeconds || 0;
    g.lag += r.lagSeconds || 0;
    g.login.push(r.loginRatio);
  });
  return Array.from(groups.entries())
    .map(([roster, g]) => ({
      roster,
      advisorCount: g.advisors.size,
      scheduledDays: g.present + g.absent,
      presentDays: g.present,
      absentDays: g.absent,
      offDays: g.off,
      totalWorkingSeconds: g.working,
      totalTargetSeconds: g.target,
      totalLagSeconds: g.lag,
      avgLoginRatio: avgOrNull_(g.login),
    }))
    .sort((a, b) => b.totalWorkingSeconds - a.totalWorkingSeconds || a.roster.localeCompare(b.roster));
}

/**
 * The Performance Overview data for one month.
 *
 * `advisorId` — null means the team scope (Team Leader / reviewers
 * only; the route enforces that). A non-empty id means that advisor's
 * own rows. An advisor with no I-help ID passes '' and gets no rows.
 * The role is re-derived by the route on every call; this function
 * only reads Supabase + the Employee Database.
 */
export async function getPerformanceOverview(
  _user: PortalUser,
  monthIn: string,
  advisorId: string | null,
): Promise<PerformanceOverviewData> {
  const month = monthRange_(monthIn) ? monthIn : currentMonthDhaka();
  const range = monthRange_(month) as { from: string; to: string };
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');

  const [rowsRes, syncRes, employeesRes] = await Promise.allSettled([
    // Team scope needs every advisor's rows for the month (grouped
    // server-side below); advisor scope filters by I-help ID. Null
    // means team scope (no filter); '' is an advisor with no I-help
    // ID and matches nothing.
    fetchPerformanceRows_(range.from, range.to, advisorId ?? undefined),
    fetchPerformanceSyncState_(),
    fetchEmployeeMap_(),
  ]);
  if (rowsRes.status === 'rejected') throw rowsRes.reason;
  const lastSyncedAt = syncRes.status === 'fulfilled' ? syncRes.value : null;
  const employeeMap = employeesRes.status === 'fulfilled' ? employeesRes.value : new Map<string, EmployeeInfo>();

  const infoFor = (iHelpId: string, sheetName: string): { name: string; employeeId: string; team: string } => {
    const emp = employeeMap.get(iHelpId);
    return {
      name: emp?.name || sheetName || iHelpId,
      employeeId: emp?.employeeId || '',
      team: emp?.team || '',
    };
  };

  // advisorId !== null means one advisor's scope — including '' (an
  // advisor with no I-help ID), which must NOT fall through to the
  // team scope below. Null is the only team scope.
  if (advisorId !== null) {
    // ---- One advisor (their own view, or a TL/reviewer selection). ----
    const rows = rowsRes.value;
    const first = rows[0];
    const info = infoFor(advisorId, first?.advisorName || '');
    return {
      month,
      period: periodLabel(month),
      scope: 'advisor',
      advisor: advisorId
        ? { iHelpId: advisorId, name: info.name, employeeId: info.employeeId, team: info.team }
        : null,
      summary: summarizePerformanceRows(rows),
      advisors: [],
      teamRows: [],
      rosterTeamRows: [],
      teamDailyLag: [],
      rows,
      lastSyncedAt,
      noRow: rows.length === 0,
    };
  }

  // ---- Team scope (Team Leader / reviewers, no advisor selected). ----
  const allRows = rowsRes.value;
  const byAdvisor = new Map<string, PerformanceDayRow[]>();
  allRows.forEach((r) => {
    const list = byAdvisor.get(r.iHelpId) || [];
    list.push(r);
    byAdvisor.set(r.iHelpId, list);
  });
  const teamRows: PerformanceAdvisorSummary[] = [];
  const advisors: PerformanceAdvisorOption[] = [];
  byAdvisor.forEach((list, iHelpId) => {
    const info = infoFor(iHelpId, list[0]?.advisorName || '');
    teamRows.push({
      ...summarizePerformanceRows(list),
      iHelpId,
      name: info.name,
      employeeId: info.employeeId,
      team: info.team,
    });
    advisors.push({ iHelpId, name: info.name });
  });
  // Per-date team lag totals for the Team Lag Trend chart — sums of
  // the stored Lag Hour column only, plus the present count so the
  // page can colour each day by average lag per present advisor.
  const byDate = new Map<string, PerformanceTeamDailyLag>();
  allRows.forEach((r) => {
    const d = byDate.get(r.workDate) || { workDate: r.workDate, lagSeconds: 0, presentDays: 0 };
    d.lagSeconds += r.lagSeconds || 0;
    if (r.attendance === 'present') d.presentDays += 1;
    byDate.set(r.workDate, d);
  });
  const teamDailyLag = Array.from(byDate.values()).sort((a, b) => a.workDate.localeCompare(b.workDate));
  teamRows.sort((a, b) => a.name.localeCompare(b.name));
  advisors.sort((a, b) => a.name.localeCompare(b.name));
  return {
    month,
    period: periodLabel(month),
    scope: 'team',
    advisor: null,
    summary: summarizePerformanceRows(allRows),
    advisors,
    teamRows,
    rosterTeamRows: summarizeRosterTeamRows(allRows),
    teamDailyLag,
    rows: [],
    lastSyncedAt,
  };
}
