// Performance Overview — Raw Data as it is, advisor-wise.
// Reads public.performance_daily (the "Digital Productivity Report"
// Raw Data tab mirror) through /api/performance-overview.
//
// Team Leader / reviewers see the team summary by default and can
// pick one advisor (selector) or click a team row to open that
// advisor's daily report. Advisors see ONLY their own report
// (matched server-side by I-help ID); viewers see a role notice.
// The daily table shows ALL Raw Data columns exactly as in the sheet
// (Date, ID, Name, Roster, First Login, Logout, Login ratio, Logout
// ratio, breaks, Online Active Time, Working Hours, Target Hour, Lag
// Hour, Achievement, List, Lag Count). Times display in 12-hour AM/PM
// like the sheet; durations as h:mm:ss. A date with no row is not
// listed — it is never shown as Absent. Late login, early logout,
// roster compliance and performance status are NOT in Raw Data and
// are not shown here (Ismail's decision 2026-12-10).
//
// Redesign 2026-12-22 (Ismail approved the demo): conditional colours
// on values (thresholds below), team charts (Lag Hours by Advisor,
// Attendance donut, Team Lag Trend), advisor name as a blue link to
// the individual report (6 colour-coded KPI cards, Daily Lag +
// Working-vs-Target charts, compact colour-coded daily table with no
// horizontal scroll; breaks/online-active/list/lag-count stay in the
// click-a-date day detail). Colours use stored values + simple
// sums/averages only — no invented metrics, no new polling.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle, MonthPicker, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconPercent, IconUsers } from '@/components/KpiCard';
import { BarChart, DonutChart, HorizontalBarChart, MultiLineChart, shortDate } from '@/components/charts';
import type { ChartPoint } from '@/components/charts';
import { formatDhakaDateTime } from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';
import type {
  PerformanceDayRow,
  PerformanceOverviewData,
  PerformanceOverviewResponse,
  PerformanceSummary,
} from '@/lib/types';

// Overview fetches time out after 15s: a hung request shows a clear
// on-screen message instead of spinning forever.
const FETCH_TIMEOUT_MS = 15000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await clientFetch(url, { ...init, signal: controller.signal });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !json || json.ok === false) {
      throw new Error((json && json.error) || `Request failed (HTTP ${res.status}).`);
    }
    return json as unknown as T;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error('Request took too long — please try again.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

/** Current YYYY-MM in Asia/Dhaka. */
function currentMonth(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

/** Seconds -> "h:mm:ss" as the sheet shows durations (8:00:00). */
function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** Minutes since midnight -> 12-hour clock like the sheet ("11:00 PM").
 *  'Absent' when the sheet cell says Absent, "—" when blank (OFF day). */
function formatClock(min: number | null, raw: string): string {
  if (/^absent$/i.test((raw || '').trim())) return 'Absent';
  if (min === null || min === undefined) return '—';
  const h24 = Math.floor(min / 60) % 24;
  const m = min % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** Ratio 0–1 -> "100%"; null -> "—". */
function formatRatio(v: number | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${Math.round(v * 100)}%`;
}

/** '2026-12-01' -> '01-Dec-2026' (as the sheet shows dates). */
function formatDateShort(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = Number(parts[1]);
  return `${parts[2]}-${months[m - 1] || ''}-${parts[0]}`;
}

/** Weekday for a yyyy-MM-dd date (UTC math — the date has no time). */
function weekdayOf(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay()] || '';
}

function attendanceClass(att: string): string {
  if (att === 'present') return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  if (att === 'absent') return 'bg-rose-50 text-rose-700 border border-rose-200';
  if (att === 'off') return 'bg-slate-100 text-slate-600 border border-slate-200';
  return 'bg-slate-100 text-slate-500 border border-slate-200';
}

function attendanceLabel(att: string): string {
  if (att === 'present') return 'Present';
  if (att === 'absent') return 'Absent';
  if (att === 'off') return 'OFF';
  return att || '—';
}

// ---- Conditional colours (thresholds approved by Ismail 2026-12-22;
// tune here in one place). Green = good, amber = warning, red = needs
// attention, neutral = no rule / OFF (OFF is grey, never red). ----
const LAG_GREEN_MAX_MIN = 30; // lag per present day
const LAG_AMBER_MAX_MIN = 60;
const ACHIEVEMENT_GREEN_MIN = 0.95;
const ACHIEVEMENT_AMBER_MIN = 0.85;
const LOGIN_GREEN_MIN = 0.95; // login % and logout %
const LOGIN_AMBER_MIN = 0.9;
const WORKING_GREEN_MIN = 1.0; // working vs target
const WORKING_AMBER_MIN = 0.9;

type Tone = 'good' | 'warn' | 'bad' | 'neutral';

const TONE_BADGE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  warn: 'bg-amber-50 text-amber-700 border border-amber-200',
  bad: 'bg-rose-50 text-rose-700 border border-rose-200',
  neutral: 'bg-slate-100 text-slate-600 border border-slate-200',
};
const TONE_TEXT: Record<Tone, string> = {
  good: 'text-emerald-700',
  warn: 'text-amber-700',
  bad: 'text-rose-700',
  neutral: 'text-slate-700',
};
const TONE_ICON: Record<Tone, string> = {
  good: 'bg-emerald-100 text-emerald-700',
  warn: 'bg-amber-100 text-amber-700',
  bad: 'bg-rose-100 text-rose-700',
  neutral: 'bg-slate-100 text-slate-700',
};
const TONE_BAR: Record<Tone, string> = {
  good: '#10b981',
  warn: '#f59e0b',
  bad: '#f43f5e',
  neutral: '#94a3b8',
};

/** Lag per present day in seconds (total lag ÷ present days) — the
 *  fair comparison when advisors have different present days. */
function lagPerDaySeconds(totalLagSeconds: number, presentDays: number): number | null {
  return presentDays > 0 ? totalLagSeconds / presentDays : null;
}

function lagTone(lagSecondsPerDay: number | null): Tone {
  if (lagSecondsPerDay === null) return 'neutral';
  const min = lagSecondsPerDay / 60;
  if (min <= LAG_GREEN_MAX_MIN) return 'good';
  if (min <= LAG_AMBER_MAX_MIN) return 'warn';
  return 'bad';
}

function achievementTone(ratio: number | null): Tone {
  if (ratio === null) return 'neutral';
  if (ratio >= ACHIEVEMENT_GREEN_MIN) return 'good';
  if (ratio >= ACHIEVEMENT_AMBER_MIN) return 'warn';
  return 'bad';
}

function loginTone(ratio: number | null): Tone {
  if (ratio === null) return 'neutral';
  if (ratio >= LOGIN_GREEN_MIN) return 'good';
  if (ratio >= LOGIN_AMBER_MIN) return 'warn';
  return 'bad';
}

function absentTone(absentDays: number): Tone {
  if (absentDays <= 0) return 'good';
  if (absentDays === 1) return 'warn';
  return 'bad';
}

function lagCountTone(lagCount: number): Tone {
  if (lagCount <= 2) return 'good';
  if (lagCount <= 5) return 'warn';
  return 'bad';
}

function workingTone(workingSeconds: number, targetSeconds: number): Tone {
  if (targetSeconds <= 0) return 'neutral';
  const ratio = workingSeconds / targetSeconds;
  if (ratio >= WORKING_GREEN_MIN) return 'good';
  if (ratio >= WORKING_AMBER_MIN) return 'warn';
  return 'bad';
}

// ---- Compact KPI card helpers (2026-12-22, Ismail approved demo) ----
/** Seconds -> "10:26" (h:mm, no seconds) for compact card values. */
function shortDuration(seconds: number | null): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

/** Plain-word status chip for a tone; badLabel differs per KPI
 *  (HIGH lag, LOW %). Neutral cards get no fake status. */
function toneChip(tone: Tone, badLabel = 'HIGH'): string | undefined {
  if (tone === 'good') return 'GOOD';
  if (tone === 'warn') return 'WATCH';
  if (tone === 'bad') return badLabel;
  return undefined;
}

/** Ratio 0–1 -> bar fill pct; null -> null (empty bar). */
function ratioBarPct(ratio: number | null): number | null {
  return ratio === null || !Number.isFinite(ratio) ? null : ratio * 100;
}

/** Avg lag/day bar: 0–60+ min scale, black tick at the 30 min limit. */
function lagBar(lagSecondsPerDay: number | null): { pct: number | null; tickPct: number } {
  return { pct: lagSecondsPerDay === null ? null : (lagSecondsPerDay / 3600) * 100, tickPct: 50 };
}

/** Present/absent/OFF segmented attendance bar. */
function attendanceSegments(present: number, absent: number, off: number) {
  const total = present + absent + off;
  if (total <= 0) return [{ pct: 100, className: 'bg-slate-200' }];
  return [
    { pct: (present / total) * 100, className: 'bg-emerald-600' },
    { pct: (absent / total) * 100, className: 'bg-rose-600' },
    { pct: (off / total) * 100, className: 'bg-slate-300' },
  ];
}

function ToneBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${TONE_BADGE[tone]}`}>
      {children}
    </span>
  );
}

/** Calendar cell styling by attendance. Missing is deliberately
 *  distinct (dashed, unfilled) — never confused with Absent. */
function calendarCellClass(att: string): string {
  if (att === 'present') return 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100';
  if (att === 'absent') return 'border-rose-200 bg-rose-50 hover:bg-rose-100';
  if (att === 'off') return 'border-slate-200 bg-slate-100 hover:bg-slate-200';
  return 'border-dashed border-slate-300 bg-white hover:bg-slate-50';
}

function calendarStatusText(att: string): string {
  if (att === 'present') return 'Present';
  if (att === 'absent') return 'Absent';
  if (att === 'off') return 'OFF';
  return 'Missing';
}

/** Sortable columns of the team summary table: advisor name and every
 *  numeric column. The ID column is neither, so it is not sortable. */
type TeamSortKey =
  | 'name'
  | 'scheduledDays'
  | 'presentDays'
  | 'absentDays'
  | 'offDays'
  | 'totalWorkingSeconds'
  | 'totalTargetSeconds'
  | 'totalLagSeconds'
  | 'lagPerDay'
  | 'avgLoginRatio'
  | 'avgLogoutRatio'
  | 'avgAchievement';

export default function PerformanceOverviewPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const isTeamViewer = role === 'team-leader' || isReviewerRole(role);

  const [month, setMonth] = useState(currentMonth);
  /** '' = team summary (TL/reviewers); an I-help ID selects one advisor. */
  const [advisorSel, setAdvisorSel] = useState('');
  const [rosterFilter, setRosterFilter] = useState('All');
  const [data, setData] = useState<PerformanceOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [selectedDay, setSelectedDay] = useState<PerformanceDayRow | null>(null);
  /** Note shown when a calendar day with no row is clicked. */
  const [missingNote, setMissingNote] = useState('');
  /** Team summary sort — default name A→Z, the order the API returns. */
  const [teamSortKey, setTeamSortKey] = useState<TeamSortKey>('name');
  const [teamSortDir, setTeamSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const load = useCallback(
    async (refresh: boolean) => {
      if (refresh) clearClientFetchCache();
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      setSyncMsg('');
      try {
        const params = new URLSearchParams({ month });
        if (advisorSel) params.set('advisor', advisorSel);
        const res = await api<PerformanceOverviewResponse>(`/api/performance-overview?${params.toString()}`);
        setData(res.data ?? null);
      } catch (e) {
        setError(String((e as Error)?.message || e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [month, advisorSel],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated') load(false);
  }, [sessionStatus, load]);

  // A calendar "no data" note belongs to the old month/advisor.
  useEffect(() => {
    setMissingNote('');
  }, [month, advisorSel, rosterFilter]);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setSyncMsg('');
    setError('');
    try {
      const json = (await api<{
        ok: boolean;
        synced?: number;
        skipped?: number;
        failed?: number;
        finishedAt?: string;
        error?: string;
      }>('/api/performance-sync', { method: 'POST' })) as {
        ok: boolean;
        synced?: number;
        skipped?: number;
        failed?: number;
        finishedAt?: string;
        error?: string;
      };
      await load(true);
      // Set the message AFTER load: load() clears syncMsg at the start,
      // which is why the Phase 3 button silently returned to "Sync Now"
      // with no confirmation even though the sync had succeeded.
      setSyncMsg(
        `Synced: ${json.synced ?? 0} rows${json.skipped ? `, ${json.skipped} skipped` : ''}${json.failed ? `, ${json.failed} failed` : ''}${json.finishedAt ? ` · Last synced ${formatDhakaDateTime(json.finishedAt)}` : ''}.`,
      );
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setSyncing(false);
    }
  }, [load]);

  const rosterOptions = useMemo(() => {
    const set = new Set<string>();
    (data?.rows ?? []).forEach((r) => {
      if (r.rosterNorm) set.add(r.rosterNorm);
    });
    return ['All', ...Array.from(set).sort()];
  }, [data]);

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    if (rosterFilter === 'All') return rows;
    return rows.filter((r) => r.rosterNorm === rosterFilter);
  }, [data, rosterFilter]);

  /** Team summary rows, sortable by advisor name and every numeric
   *  column. Default is name A→Z (the order the API returns). Null
   *  ratios sort last in both directions. */
  const sortedTeamRows = useMemo(() => {
    const rows = [...(data?.teamRows ?? [])];
    const dir = teamSortDir === 'desc' ? -1 : 1;
    rows.sort((a, b) => {
      if (teamSortKey === 'name') return dir * a.name.localeCompare(b.name);
      const av =
        teamSortKey === 'lagPerDay' ? lagPerDaySeconds(a.totalLagSeconds, a.presentDays) : a[teamSortKey];
      const bv =
        teamSortKey === 'lagPerDay' ? lagPerDaySeconds(b.totalLagSeconds, b.presentDays) : b[teamSortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return dir * (av - bv);
    });
    return rows;
  }, [data, teamSortKey, teamSortDir]);

  function toggleTeamSort(key: TeamSortKey) {
    if (key === teamSortKey) {
      setTeamSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setTeamSortKey(key);
      setTeamSortDir(key === 'name' ? 'asc' : 'desc');
    }
  }

  // ---- Charts + calendar data (Raw Data values only, from the rows
  // the page already fetched — no new API fields). Every chart follows
  // the month / advisor / roster filters via filteredRows. ----

  /** Days with rows, sorted by date — the base for every chart. */
  const chartRows = useMemo(
    () => [...filteredRows].sort((a, b) => a.workDate.localeCompare(b.workDate)),
    [filteredRows],
  );

  /** Seconds -> hours (charts plot hours; formatValue renders h:mm:ss). */
  const hours_ = (seconds: number) => seconds / 3600;
  const fmtHours_ = (h: number) => formatDuration(Math.round(h * 3600));
  /** Minutes since midnight -> 12-hour clock (axis ticks for login/logout). */
  const fmtClockMin_ = (m: number) => formatClock(Math.round(m), '');

  /** A. Working Hours (N) vs Target Hour (O), per day with a row. */
  const chartA = useMemo(
    (): { working: ChartPoint[]; target: ChartPoint[] } => ({
      working: chartRows.map((r) => ({ label: shortDate(r.workDate), value: hours_(r.workingSeconds) })),
      target: chartRows.map((r) => ({ label: shortDate(r.workDate), value: hours_(r.targetSeconds) })),
    }),
    [chartRows],
  );

  /** B. First login vs roster start — only days with both. */
  const chartB = useMemo((): { login: ChartPoint[]; start: ChartPoint[] } => {
    const days = chartRows.filter((r) => r.firstLoginMin !== null && r.shiftStartMin !== null);
    return {
      login: days.map((r) => ({ label: shortDate(r.workDate), value: r.firstLoginMin as number })),
      start: days.map((r) => ({ label: shortDate(r.workDate), value: r.shiftStartMin as number })),
    };
  }, [chartRows]);

  /** C. Logout vs roster end — only days with both. Logout is plotted
   *  as the clock time as stored; for night shifts (logout < login)
   *  the tooltip notes it is the next morning. */
  const chartC = useMemo((): { logout: ChartPoint[]; end: ChartPoint[] } => {
    const days = chartRows.filter((r) => r.logoutMin !== null && r.shiftEndMin !== null);
    return {
      logout: days.map((r) => ({
        label: shortDate(r.workDate),
        value: r.logoutMin as number,
        note:
          r.firstLoginMin !== null && (r.logoutMin as number) < r.firstLoginMin ? 'next morning' : undefined,
      })),
      end: days.map((r) => ({ label: shortDate(r.workDate), value: r.shiftEndMin as number })),
    };
  }, [chartRows]);

  /** D. Working hours + present/absent counts grouped by roster_norm. */
  const chartD = useMemo(() => {
    const groups = new Map<string, { days: number; present: number; absent: number; workingSeconds: number }>();
    chartRows.forEach((r) => {
      const key = r.rosterNorm || r.rosterRaw || 'No roster';
      const g = groups.get(key) || { days: 0, present: 0, absent: 0, workingSeconds: 0 };
      g.days += 1;
      if (r.attendance === 'present') g.present += 1;
      if (r.attendance === 'absent') g.absent += 1;
      g.workingSeconds += r.workingSeconds || 0;
      groups.set(key, g);
    });
    return Array.from(groups.entries())
      .map(([roster, g]) => ({ roster, ...g }))
      .sort((a, b) => b.workingSeconds - a.workingSeconds);
  }, [chartRows]);

  /** E. Attendance distribution for the selection. */
  const chartE = useMemo(
    () => ({
      present: chartRows.filter((r) => r.attendance === 'present').length,
      absent: chartRows.filter((r) => r.attendance === 'absent').length,
      off: chartRows.filter((r) => r.attendance === 'off').length,
    }),
    [chartRows],
  );

  /** F. Month totals: Target Hours (O summed) vs Working Hours (N summed). */
  const chartF = useMemo(
    () => ({
      targetHours: hours_(chartRows.reduce((s, r) => s + (r.targetSeconds || 0), 0)),
      workingHours: hours_(chartRows.reduce((s, r) => s + (r.workingSeconds || 0), 0)),
    }),
    [chartRows],
  );

  /** G. Team: Lag Hours by Advisor — top 10 by total lag, bar colour
   *  by lag per present day. Answers "kar koto time lag ache". */
  const teamLagChart = useMemo(
    () =>
      [...(data?.teamRows ?? [])]
        .sort((a, b) => b.totalLagSeconds - a.totalLagSeconds)
        .slice(0, 10)
        .map((a) => ({
          label: a.name,
          value: hours_(a.totalLagSeconds),
          color: TONE_BAR[lagTone(lagPerDaySeconds(a.totalLagSeconds, a.presentDays))],
        })),
    [data],
  );

  /** H. Team Lag Trend — total lag hours per date, bar colour by the
   *  day's average lag per present advisor (same 30/60-min rule). */
  const teamLagTrend = useMemo(
    (): ChartPoint[] =>
      (data?.teamDailyLag ?? []).map((d) => ({
        label: shortDate(d.workDate),
        value: hours_(d.lagSeconds),
        color: TONE_BAR[lagTone(lagPerDaySeconds(d.lagSeconds, d.presentDays))],
        note: d.presentDays > 0 ? `${d.presentDays} present` : undefined,
      })),
    [data],
  );

  /** I. Individual Daily Lag bars, colour-coded per day. Absent/OFF
   *  days stay grey (OFF is never red). */
  const dailyLagChart = useMemo(
    (): ChartPoint[] =>
      chartRows.map((r) => ({
        label: shortDate(r.workDate),
        value: hours_(r.lagSeconds),
        color:
          r.attendance === 'present' ? TONE_BAR[lagTone(r.lagSeconds)] : TONE_BAR.neutral,
        note: attendanceLabel(r.attendance),
      })),
    [chartRows],
  );

  /** Most common roster in the advisor's rows (individual header). */
  const advisorRoster = useMemo(() => {
    const counts = new Map<string, number>();
    (data?.rows ?? []).forEach((r) => {
      const key = r.rosterNorm || r.rosterRaw;
      if (key && r.attendance !== 'off') counts.set(key, (counts.get(key) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }, [data]);

  /** Monthly calendar grid for the selected month (advisor context).
   *  Uses ALL rows for the month, NOT the roster filter: a day's
   *  attendance is a fact — filtering by roster must never turn a real
   *  row into "Missing". */
  const calendar = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const valid = Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12;
    const daysInMonth = valid ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 0;
    const firstWeekday = valid ? new Date(Date.UTC(y, m - 1, 1)).getUTCDay() : 0;
    const byDate = new Map<string, PerformanceDayRow>();
    (data?.rows ?? []).forEach((r) => byDate.set(r.workDate, r));
    return { daysInMonth, firstWeekday, byDate };
  }, [month, data]);

  const summary: PerformanceSummary | null = data?.summary ?? null;
  const isAdvisorScope = data?.scope === 'advisor';
  const advisor = data?.advisor ?? null;

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Performance Overview</h1>
        <p className="mt-1 text-sm text-slate-500">
          {data?.period ? `${data.period} · ` : ''}Raw Data as it is — Digital Productivity Report
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {advisor
            ? `${advisor.name}${advisor.employeeId ? ` · ${advisor.employeeId}` : ''}${advisor.team ? ` · ${advisor.team}` : ''}`
            : session?.user?.name || session?.user?.email}
          {role === 'team-leader' && (
            <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
              Team Leader
            </span>
          )}
          {isReviewerRole(role) && (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {roleLabel(role)}
            </span>
          )}
          {role === 'advisor' && (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              Advisor
            </span>
          )}
        </p>
      </div>
      <div className="text-right">
        <p className="text-sm font-semibold text-slate-800">{data?.period ?? '—'}</p>
        <p className="text-xs text-slate-400">
          Last synced: {data?.lastSyncedAt ? formatDhakaDateTime(data.lastSyncedAt) : '—'}
        </p>
        <div className="mt-2 flex gap-2">
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={() => load(true)}
            disabled={loading || refreshing}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </UiSdkButton>
          {isTeamLeader && (
            <UiSdkButton variant="unstyled" size="unstyled"
              type="button"
              onClick={syncNow}
              disabled={loading || refreshing || syncing}
              className="rounded-lg border border-brand-600 bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-600 disabled:opacity-50"
            >
              {syncing ? 'Syncing…' : 'Sync Now'}
            </UiSdkButton>
          )}
        </div>
      </div>
    </div>
  );

  if (sessionStatus !== 'authenticated') {
    return (
      <div className="mt-16 space-y-3">
        <p className="sr-only">
          {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
        </p>
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  if (role === 'viewer') {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Not available for your role</h2>
          <p className="mt-1 text-sm text-slate-500">
            Performance Overview is for advisors, the Team Leader, and reviewers. Viewer accounts can only see Lead
            Analytics Performance.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {header}

      {error && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-semibold">Performance Overview could not be loaded.</p>
          <p className="mt-1">{error}</p>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={() => load(false)}
            className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
          >
            Retry
          </UiSdkButton>
        </div>
      )}

      {syncMsg && (
        <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          {syncMsg}
        </div>
      )}

      {loading && !data && !error && (
        <div className="mt-6 space-y-3" aria-label="Loading Performance Overview">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      )}

      {data && (
        <>
          {/* ---- Filters ---- */}
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <label htmlFor="perf-month" className="text-sm font-medium text-slate-700">
              Month
            </label>
            <MonthPicker
              id="perf-month"
              value={month}
              onChange={(e) => {
                if (e.target.value) setMonth(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
            />
            {isTeamViewer && (
              <>
                <label htmlFor="perf-advisor" className="text-sm font-medium text-slate-700">
                  Advisor
                </label>
                <Select
                  id="perf-advisor"
                  value={advisorSel}
                  onChange={(e) => {
                    setAdvisorSel(e.target.value);
                    setRosterFilter('All');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
                >
                  <option value="">All advisors — team summary</option>
                  {data.advisors.map((a) => (
                    <option key={a.iHelpId} value={a.iHelpId}>
                      {a.name} ({a.iHelpId})
                    </option>
                  ))}
                </Select>
              </>
            )}
            {isAdvisorScope && rosterOptions.length > 1 && (
              <>
                <label htmlFor="perf-roster" className="text-sm font-medium text-slate-700">
                  Roster
                </label>
                <Select
                  id="perf-roster"
                  value={rosterFilter}
                  onChange={(e) => setRosterFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
                >
                  {rosterOptions.map((r) => (
                    <option key={r} value={r}>
                      {r === 'All' ? 'All rosters' : r}
                    </option>
                  ))}
                </Select>
              </>
            )}
            {isAdvisorScope && isTeamViewer && advisorSel && (
              <UiSdkButton variant="unstyled" size="unstyled"
                type="button"
                onClick={() => {
                  setAdvisorSel('');
                  setRosterFilter('All');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
              >
                ← Back to team summary
              </UiSdkButton>
            )}
          </div>

          {/* ---- Individual report header (name click / advisor scope) ---- */}
          {isAdvisorScope && advisor && summary && (
            <section aria-label="Individual report" className="mt-6">
              {isTeamViewer && advisorSel && (
                <UiSdkButton variant="unstyled" size="unstyled"
                  type="button"
                  onClick={() => {
                    setAdvisorSel('');
                    setRosterFilter('All');
                  }}
                  className="text-sm font-semibold text-brand-700 hover:underline"
                >
                  ← Back to team summary
                </UiSdkButton>
              )}
              <h2 className="mt-1 text-xl font-bold text-slate-900">{advisor.name} — Individual Report</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                I-help ID {advisor.iHelpId}
                {advisor.employeeId ? ` · ${advisor.employeeId}` : ''}
                {advisor.team ? ` · ${advisor.team}` : ''} · {data.period}
                {advisorRoster ? ` · Roster ${advisorRoster}` : ''}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <KpiCard
                  compact
                  label="Present"
                  value={String(summary.presentDays)}
                  unit={`/ ${summary.scheduledDays} days`}
                  icon={<IconCheck />}
                  iconClass={TONE_ICON[absentTone(summary.absentDays)]}
                  tone={absentTone(summary.absentDays)}
                  chip={summary.absentDays > 0 ? `${summary.absentDays} ABSENT` : 'GOOD'}
                  subtext={`OFF ${summary.offDays} days`}
                  segments={attendanceSegments(summary.presentDays, summary.absentDays, summary.offDays)}
                  info="Present days out of scheduled days (Raw Data roster is not OFF). Colour follows absent days: 0 green, 1 amber, 2 or more red. Bar: present (green) / absent (red) / OFF (grey)."
                />
                <KpiCard
                  compact
                  label="Total Lag"
                  value={shortDuration(summary.totalLagSeconds)}
                  unit="hrs"
                  icon={<IconClock />}
                  iconClass={TONE_ICON[lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))]}
                  tone={lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))}
                  chip={toneChip(lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays)))}
                  subtext={`Avg ${shortDuration(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))} / present day`}
                  bar={lagBar(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))}
                  info="Sum of Raw Data Lag Hour (column P). Colour follows average lag per present day: up to 30 min green, 31–60 amber, over 60 red. Black tick = 30 min/day limit."
                />
                <KpiCard
                  compact
                  label="Lag Count"
                  value={String(summary.totalLagCount)}
                  unit="times"
                  icon={<IconAlert />}
                  iconClass={TONE_ICON[lagCountTone(summary.totalLagCount)]}
                  tone={lagCountTone(summary.totalLagCount)}
                  chip={toneChip(lagCountTone(summary.totalLagCount))}
                  subtext="Target ≤ 2 / month"
                  bar={{ pct: (summary.totalLagCount / 8) * 100, tickPct: 25 }}
                  info="Sum of Raw Data Lag Count for the month. Colour: 0–2 green, 3–5 amber, 6 or more red. Black tick = 2."
                />
                <KpiCard
                  compact
                  label="Achievement"
                  value={formatRatio(summary.avgAchievement)}
                  icon={<IconPercent />}
                  iconClass={TONE_ICON[achievementTone(summary.avgAchievement)]}
                  tone={achievementTone(summary.avgAchievement)}
                  chip={toneChip(achievementTone(summary.avgAchievement), 'LOW')}
                  subtext={`Working ${shortDuration(summary.totalWorkingSeconds)}h / Target ${shortDuration(summary.totalTargetSeconds)}h`}
                  bar={{ pct: ratioBarPct(summary.avgAchievement), tickPct: 95 }}
                  info="Average of Raw Data Achievement (column Q). Colour: 95% or more green, 85–94% amber, below 85% red. Black tick = 95% target."
                />
                <KpiCard
                  compact
                  label="Login %"
                  value={formatRatio(summary.avgLoginRatio)}
                  icon={<IconPercent />}
                  iconClass={TONE_ICON[loginTone(summary.avgLoginRatio)]}
                  tone={loginTone(summary.avgLoginRatio)}
                  chip={toneChip(loginTone(summary.avgLoginRatio), 'LOW')}
                  subtext="Target 95%"
                  bar={{ pct: ratioBarPct(summary.avgLoginRatio), tickPct: 95 }}
                  info="Average of Raw Data Login ratio (column H). Colour: 95% or more green, 90–94% amber, below 90% red. Black tick = 95% target."
                />
                <KpiCard
                  compact
                  label="Logout %"
                  value={formatRatio(summary.avgLogoutRatio)}
                  icon={<IconPercent />}
                  iconClass={TONE_ICON[loginTone(summary.avgLogoutRatio)]}
                  tone={loginTone(summary.avgLogoutRatio)}
                  chip={toneChip(loginTone(summary.avgLogoutRatio), 'LOW')}
                  subtext="Target 95%"
                  bar={{ pct: ratioBarPct(summary.avgLogoutRatio), tickPct: 95 }}
                  info="Average of Raw Data Logout ratio (column I). Colour: 95% or more green, 90–94% amber, below 90% red. Black tick = 95% target."
                />
              </div>
            </section>
          )}

          {/* ---- Summary cards (team scope, Raw Data-derived only) ---- */}
          {summary && !isAdvisorScope && (
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                compact
                label="Scheduled Days"
                value={String(summary.scheduledDays)}
                icon={<IconCalendar />}
                iconClass="bg-slate-100 text-slate-700"
                tone="neutral"
                subtext={`Present ${summary.presentDays} · Absent ${summary.absentDays}`}
                bar={{ pct: summary.scheduledDays > 0 ? (summary.presentDays / summary.scheduledDays) * 100 : null, tickPct: 100 }}
                info="Days with a working roster in the selected month (Raw Data roster is not OFF). Bar = present share of scheduled days."
              />
              <KpiCard
                compact
                label="Present Days"
                value={String(summary.presentDays)}
                icon={<IconCheck />}
                iconClass="bg-emerald-100 text-emerald-700"
                tone="good"
                chip={summary.rowCount > 0 ? `${Math.round((summary.presentDays / summary.rowCount) * 100)}%` : undefined}
                subtext={`Absent ${summary.absentDays} · OFF ${summary.offDays}`}
                segments={attendanceSegments(summary.presentDays, summary.absentDays, summary.offDays)}
                info="Days with login/logout times in Raw Data (not Absent, not OFF). Bar: present (green) / absent (red) / OFF (grey)."
              />
              <KpiCard
                compact
                label="Absent Days"
                value={String(summary.absentDays)}
                icon={<IconAlert />}
                iconClass={TONE_ICON[absentTone(summary.absentDays)]}
                tone={absentTone(summary.absentDays)}
                chip={toneChip(absentTone(summary.absentDays))}
                subtext={`Scheduled ${summary.scheduledDays} · Present ${summary.presentDays}`}
                bar={{ pct: summary.scheduledDays > 0 ? (summary.absentDays / summary.scheduledDays) * 100 : null }}
                info="Days where Raw Data First Login / Logout is 'Absent'. Bar = absent share of scheduled days."
              />
              <KpiCard
                compact
                label="OFF Days"
                value={String(summary.offDays)}
                icon={<IconUsers />}
                iconClass="bg-slate-100 text-slate-700"
                tone="neutral"
                subtext={`Scheduled ${summary.scheduledDays} · Rows ${summary.rowCount}`}
                bar={{ pct: summary.rowCount > 0 ? (summary.offDays / summary.rowCount) * 100 : null }}
                info="Days where the Raw Data roster is OFF. Bar = OFF share of all rows in the month."
              />
              <KpiCard
                compact
                label="Working Hours"
                value={shortDuration(summary.totalWorkingSeconds)}
                unit="hrs"
                icon={<IconClock />}
                iconClass="bg-indigo-100 text-indigo-700"
                tone={workingTone(summary.totalWorkingSeconds, summary.totalTargetSeconds)}
                chip={`AVG ${shortDuration(summary.avgDailyWorkingSeconds)}`}
                subtext={`Scheduled ${shortDuration(summary.totalTargetSeconds)} hrs`}
                bar={{ pct: summary.totalTargetSeconds > 0 ? (summary.totalWorkingSeconds / summary.totalTargetSeconds) * 100 : null, tickPct: 100 }}
                info="Sum of Raw Data Working Hours (column N) for the month, shown exactly as in the sheet. Bar = working vs scheduled hours, black tick = 100%."
              />
              <KpiCard
                compact
                label="Avg Daily Working"
                value={shortDuration(summary.avgDailyWorkingSeconds)}
                unit="hrs"
                icon={<IconClock />}
                iconClass="bg-indigo-100 text-indigo-700"
                tone="neutral"
                chip={`${summary.presentDays} DAYS`}
                subtext={`Total working ${shortDuration(summary.totalWorkingSeconds)} hrs`}
                bar={{
                  pct:
                    summary.avgDailyWorkingSeconds !== null && summary.presentDays > 0 && summary.totalTargetSeconds > 0
                      ? (summary.avgDailyWorkingSeconds / (summary.totalTargetSeconds / summary.presentDays)) * 100
                      : null,
                  tickPct: 100,
                }}
                info="Total Working Hours divided by present days. Bar = avg daily working vs avg daily target, black tick = 100%."
              />
              <KpiCard
                compact
                label="Scheduled Hours"
                value={shortDuration(summary.totalTargetSeconds)}
                unit="hrs"
                icon={<IconCalendar />}
                iconClass="bg-slate-100 text-slate-700"
                tone="neutral"
                subtext={`Working ${shortDuration(summary.totalWorkingSeconds)}h · Lag ${shortDuration(summary.totalLagSeconds)}h`}
                segments={
                  summary.totalTargetSeconds > 0
                    ? [
                        { pct: (summary.totalWorkingSeconds / summary.totalTargetSeconds) * 100, className: 'bg-emerald-600' },
                        { pct: (summary.totalLagSeconds / summary.totalTargetSeconds) * 100, className: 'bg-amber-500' },
                        {
                          pct: Math.max(0, 100 - ((summary.totalWorkingSeconds + summary.totalLagSeconds) / summary.totalTargetSeconds) * 100),
                          className: 'bg-slate-200',
                        },
                      ]
                    : [{ pct: 100, className: 'bg-slate-200' }]
                }
                info="Sum of Raw Data Target Hour (column O) for the month. Bar: working (green) / lag (amber) / rest (grey) share of scheduled hours."
              />
              <KpiCard
                compact
                label="Total Lag Hours"
                value={shortDuration(summary.totalLagSeconds)}
                unit="hrs"
                icon={<IconAlert />}
                iconClass={TONE_ICON[lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))]}
                tone={lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))}
                chip={toneChip(lagTone(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays)))}
                subtext={`Avg ${shortDuration(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))} / present day`}
                bar={lagBar(lagPerDaySeconds(summary.totalLagSeconds, summary.presentDays))}
                info="Sum of Raw Data Lag Hour (column P) for the month. Colour follows average lag per present day: up to 30 min green, 31–60 amber, over 60 red. Black tick = 30 min/day limit."
              />
              <KpiCard
                compact
                label="Login %"
                value={formatRatio(summary.avgLoginRatio)}
                icon={<IconPercent />}
                iconClass={TONE_ICON[loginTone(summary.avgLoginRatio)]}
                tone={loginTone(summary.avgLoginRatio)}
                chip={toneChip(loginTone(summary.avgLoginRatio), 'LOW')}
                subtext="Target 95%"
                bar={{ pct: ratioBarPct(summary.avgLoginRatio), tickPct: 95 }}
                info="Average of Raw Data Login ratio (column H) over the days that have one. Colour: 95% or more green, 90–94% amber, below 90% red. Black tick = 95% target."
              />
              <KpiCard
                compact
                label="Logout %"
                value={formatRatio(summary.avgLogoutRatio)}
                icon={<IconPercent />}
                iconClass={TONE_ICON[loginTone(summary.avgLogoutRatio)]}
                tone={loginTone(summary.avgLogoutRatio)}
                chip={toneChip(loginTone(summary.avgLogoutRatio), 'LOW')}
                subtext="Target 95%"
                bar={{ pct: ratioBarPct(summary.avgLogoutRatio), tickPct: 95 }}
                info="Average of Raw Data Logout ratio (column I) over the days that have one. Colour: 95% or more green, 90–94% amber, below 90% red. Black tick = 95% target."
              />
              <KpiCard
                compact
                label="Achievement %"
                value={formatRatio(summary.avgAchievement)}
                icon={<IconPercent />}
                iconClass={TONE_ICON[achievementTone(summary.avgAchievement)]}
                tone={achievementTone(summary.avgAchievement)}
                chip={toneChip(achievementTone(summary.avgAchievement), 'LOW')}
                subtext={`Login ${formatRatio(summary.avgLoginRatio)} · Logout ${formatRatio(summary.avgLogoutRatio)}`}
                bar={{ pct: ratioBarPct(summary.avgAchievement), tickPct: 95 }}
                info="Average of Raw Data Achievement (column Q, Working / Target) over the days that have one. Black tick = 95% target."
              />
            </div>
          )}

          {/* ---- Advisor with no rows this month ---- */}
          {isAdvisorScope && data.noRow && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">No rows for {data.period}</h2>
              <p className="mt-1 text-sm text-slate-500">
                Raw Data has no rows for this advisor in {data.period}. The sheet only has data for 1–7 Dec 2026
                so far — please check with the Team Leader, or pick another month.
              </p>
            </div>
          )}

          {/* ---- Team charts (TL / reviewers, no advisor selected) ---- */}
          {!isAdvisorScope && data.teamRows.length > 0 && summary && (
            <section aria-label="Team charts" className="mt-6">
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h3 className="text-sm font-semibold text-slate-900">Lag Hours by Advisor — {data.period}</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Top 10 by total lag. Bar colour = average lag per present day (green ≤30 min, amber 31–60,
                    red &gt;60).
                  </p>
                  <div className="mt-3">
                    <HorizontalBarChart points={teamLagChart} formatValue={fmtHours_} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h3 className="text-sm font-semibold text-slate-900">Attendance — Team · {data.period}</h3>
                  <p className="mt-0.5 text-xs text-slate-400">Present / Absent / OFF advisor-days in the month.</p>
                  <div className="mt-3">
                    <DonutChart
                      centerLabel="days"
                      segments={[
                        { label: 'Present', value: summary.presentDays, color: '#10b981' },
                        { label: 'Absent', value: summary.absentDays, color: '#f43f5e' },
                        { label: 'OFF', value: summary.offDays, color: '#94a3b8' },
                      ]}
                    />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
                  <h3 className="text-sm font-semibold text-slate-900">Team Lag Trend — Daily · {data.period}</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Total team lag hours per date. Bar colour = that day&apos;s average lag per present advisor
                    (green ≤30 min, amber 31–60, red &gt;60).
                  </p>
                  <div className="mt-3">
                    <BarChart points={teamLagTrend} suffix="h" formatValue={fmtHours_} />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ---- Team summary table (TL / reviewers, no advisor selected) ---- */}
          {!isAdvisorScope && (
            <section aria-label="Team summary" className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <h2 className="text-base font-semibold text-slate-900">Team summary — {data.period}</h2>
                <span className="text-sm text-slate-400">
                  {data.teamRows.length} advisor{data.teamRows.length === 1 ? '' : 's'} with rows
                </span>
              </div>
              {data.teamRows.length === 0 ? (
                <p className="px-4 py-6 text-sm text-slate-500">
                  No Raw Data rows in {data.period} yet. The sheet only has data for 1–7 Dec 2026 so far.
                </p>
              ) : (
                <div>
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-400">
                        {(
                          [
                            { key: 'name', label: 'Advisor' },
                            { key: 'scheduledDays', label: 'Scheduled' },
                            { key: 'presentDays', label: 'Present' },
                            { key: 'absentDays', label: 'Absent' },
                            { key: 'totalWorkingSeconds', label: 'Working Hours' },
                            { key: 'totalTargetSeconds', label: 'Target Hours' },
                            { key: 'totalLagSeconds', label: 'Lag Hours' },
                            { key: 'lagPerDay', label: 'Lag / Day' },
                            { key: 'avgLoginRatio', label: 'Login %' },
                            { key: 'avgLogoutRatio', label: 'Logout %' },
                            { key: 'avgAchievement', label: 'Achievement' },
                          ] as const
                        ).map((col) => (
                          <th key={col.label} scope="col" className="px-3 py-3 font-semibold">
                            <UiSdkButton variant="unstyled" size="unstyled"
                              type="button"
                              onClick={() => toggleTeamSort(col.key)}
                              className="font-semibold uppercase tracking-wide hover:text-slate-700"
                            >
                              {col.label}
                              {teamSortKey === col.key ? (teamSortDir === 'desc' ? ' ↓' : ' ↑') : ''}
                            </UiSdkButton>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedTeamRows.map((a) => (
                        <tr
                          key={a.iHelpId}
                          onClick={() => {
                            setAdvisorSel(a.iHelpId);
                            setRosterFilter('All');
                          }}
                          className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50"
                        >
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-brand-700 hover:underline">
                              {a.name} <span aria-hidden>↗</span>
                            </span>
                            <span className="block text-[11px] font-medium text-slate-400">ID {a.iHelpId}</span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{a.scheduledDays}</td>
                          <td className="px-3 py-2.5 text-slate-700">{a.presentDays}</td>
                          <td className="px-3 py-2.5">
                            <ToneBadge tone={absentTone(a.absentDays)}>{a.absentDays}</ToneBadge>
                          </td>
                          <td className={`px-3 py-2.5 font-semibold ${TONE_TEXT[workingTone(a.totalWorkingSeconds, a.totalTargetSeconds)]}`}>
                            {formatDuration(a.totalWorkingSeconds)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{formatDuration(a.totalTargetSeconds)}</td>
                          <td className={`px-3 py-2.5 font-semibold ${TONE_TEXT[lagTone(lagPerDaySeconds(a.totalLagSeconds, a.presentDays))]}`}>
                            {formatDuration(a.totalLagSeconds)}
                          </td>
                          <td className="px-3 py-2.5">
                            <ToneBadge tone={lagTone(lagPerDaySeconds(a.totalLagSeconds, a.presentDays))}>
                              {formatDuration(lagPerDaySeconds(a.totalLagSeconds, a.presentDays))}
                            </ToneBadge>
                          </td>
                          <td className="px-3 py-2.5">
                            <ToneBadge tone={loginTone(a.avgLoginRatio)}>{formatRatio(a.avgLoginRatio)}</ToneBadge>
                          </td>
                          <td className="px-3 py-2.5">
                            <ToneBadge tone={loginTone(a.avgLogoutRatio)}>{formatRatio(a.avgLogoutRatio)}</ToneBadge>
                          </td>
                          <td className="px-3 py-2.5">
                            <ToneBadge tone={achievementTone(a.avgAchievement)}>
                              {formatRatio(a.avgAchievement)}
                            </ToneBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Click an advisor name to open their individual report. Click a column to sort. Lag / Day = total
                lag ÷ present days. Colours: lag/day green ≤30 min, amber 31–60, red &gt;60 · achievement green
                ≥95%, amber 85–94%, red &lt;85% · login/logout green ≥95%, amber 90–94%, red &lt;90% · absent
                green 0, amber 1, red 2+. Figures are Raw Data values for {data.period}.
              </p>
            </section>
          )}

          {/* ---- Roster-wise — team (TL / reviewers, no advisor selected) ---- */}
          {!isAdvisorScope && (data.rosterTeamRows?.length ?? 0) > 0 && (
            <section aria-label="Roster-wise team summary" className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <h2 className="text-base font-semibold text-slate-900">Roster-wise — team · {data.period}</h2>
                <span className="text-sm text-slate-400">
                  {data.rosterTeamRows.length} roster{data.rosterTeamRows.length === 1 ? '' : 's'}
                </span>
              </div>
              <div>
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                      <th scope="col" className="px-3 py-3 font-semibold">Roster</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Advisors</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Scheduled</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Present</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Absent</th>
                      <th scope="col" className="px-3 py-3 font-semibold">OFF</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Working Hours</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Target Hours</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Lag Hours</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Login %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rosterTeamRows.map((g) => (
                      <tr key={g.roster} className="border-b border-slate-50 last:border-0">
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{g.roster}</td>
                        <td className="px-3 py-2.5 text-slate-700">{g.advisorCount}</td>
                        <td className="px-3 py-2.5 text-slate-700">{g.scheduledDays}</td>
                        <td className="px-3 py-2.5 text-slate-700">{g.presentDays}</td>
                        <td className="px-3 py-2.5">
                          <ToneBadge tone={absentTone(g.absentDays)}>{g.absentDays}</ToneBadge>
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">{g.offDays}</td>
                        <td className={`px-3 py-2.5 font-semibold ${TONE_TEXT[workingTone(g.totalWorkingSeconds, g.totalTargetSeconds)]}`}>
                          {formatDuration(g.totalWorkingSeconds)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{formatDuration(g.totalTargetSeconds)}</td>
                        <td className="px-3 py-2.5">
                          <ToneBadge tone={lagTone(lagPerDaySeconds(g.totalLagSeconds, g.presentDays))}>
                            {formatDuration(g.totalLagSeconds)}
                          </ToneBadge>
                        </td>
                        <td className="px-3 py-2.5">
                          <ToneBadge tone={loginTone(g.avgLoginRatio)}>{formatRatio(g.avgLoginRatio)}</ToneBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Grouped by the roster on each date in Raw Data (roster_norm) — never the current roster. Sorted by
                working hours, most first.
              </p>
            </section>
          )}

          {/* ---- Daily table (one advisor) — compact, colour-coded ---- */}
          {isAdvisorScope && !data.noRow && (
            <section aria-label="Daily report" className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Daily report — {advisor?.name ?? ''} · {data.period}
                </h2>
                <span className="text-sm text-slate-400">
                  {filteredRows.length} of {data.rows.length} day{data.rows.length === 1 ? '' : 's'}
                </span>
              </div>
              {filteredRows.length === 0 ? (
                <p className="px-4 py-6 text-sm text-slate-500">
                  No days match the selected roster. Try choosing a different roster.
                </p>
              ) : (
                <div>
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-400">
                        <th scope="col" className="px-3 py-3 font-semibold">Date</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Roster</th>
                        <th scope="col" className="px-3 py-3 font-semibold">First Login</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Logout</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Login %</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Logout %</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Working</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Target</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Lag</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Achievement</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((r) => (
                        <tr
                          key={r.uniqueId}
                          onClick={() => setSelectedDay(r)}
                          className={`cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50 ${
                            r.attendance === 'off' ? 'text-slate-400' : ''
                          }`}
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{formatDateShort(r.workDate)}</td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${attendanceClass(r.attendance)}`}
                            >
                              {attendanceLabel(r.attendance)}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{r.rosterRaw || '—'}</td>
                          <td className="px-3 py-2.5 text-slate-700">{formatClock(r.firstLoginMin, r.firstLoginRaw)}</td>
                          <td className="px-3 py-2.5 text-slate-700">{formatClock(r.logoutMin, r.logoutRaw)}</td>
                          <td className="px-3 py-2.5">
                            {r.attendance === 'present' ? (
                              <ToneBadge tone={loginTone(r.loginRatio)}>{formatRatio(r.loginRatio)}</ToneBadge>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {r.attendance === 'present' ? (
                              <ToneBadge tone={loginTone(r.logoutRatio)}>{formatRatio(r.logoutRatio)}</ToneBadge>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2.5 font-semibold ${
                              r.attendance === 'present'
                                ? TONE_TEXT[workingTone(r.workingSeconds, r.targetSeconds)]
                                : 'text-slate-400'
                            }`}
                          >
                            {formatDuration(r.workingSeconds)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{formatDuration(r.targetSeconds)}</td>
                          <td className="px-3 py-2.5">
                            {r.attendance === 'present' ? (
                              <ToneBadge tone={lagTone(r.lagSeconds)}>{formatDuration(r.lagSeconds)}</ToneBadge>
                            ) : (
                              <span className="text-slate-400">{formatDuration(r.lagSeconds)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {r.attendance === 'present' ? (
                              <ToneBadge tone={achievementTone(r.achievement)}>{formatRatio(r.achievement)}</ToneBadge>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Click a date to see the full day (breaks, online active time, list and lag count are in the day
                detail). Daily lag colour: green ≤0:30, amber 0:31–1:00, red &gt;1:00. OFF days are grey, never
                red. Values are shown exactly as in Raw Data. Dates with no row in {data.period} are not listed.
              </p>
            </section>
          )}

          {/* ---- Analytics: charts + calendar (one advisor's context) ---- */}
          {!isAdvisorScope ? null : filteredRows.length === 0 ? (
            <section aria-label="Analytics" className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">Charts &amp; calendar</h2>
              <p className="mt-1 text-sm text-slate-500">
                No data for this selection — no chart to draw. Try another month or roster.
              </p>
            </section>
          ) : (
            <>
              {/* ---- Charts A–F (Raw Data values only) ---- */}
              <section aria-label="Charts" className="mt-6">
                <h2 className="text-base font-semibold text-slate-900">Analytics — {data.period}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Charts follow the selected month, advisor and roster filter. They show Raw Data values only.
                </p>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Daily Lag — {data.period}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Raw Data Lag Hour per day. Bar colour: green ≤0:30, amber 0:31–1:00, red &gt;1:00. Absent/OFF
                      days are grey.
                    </p>
                    <div className="mt-3">
                      <BarChart points={dailyLagChart} suffix="h" formatValue={fmtHours_} />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Working Hours vs Target — Daily</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Raw Data Working Hours (N) vs Target Hour (O) for each day with a row.
                    </p>
                    <div className="mt-3">
                      <MultiLineChart
                        series={[
                          { label: 'Working Hours', color: 'var(--accent)', points: chartA.working },
                          { label: 'Target Hour', color: '#f59e0b', points: chartA.target },
                        ]}
                        suffix="h"
                        formatValue={fmtHours_}
                      />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Login trend — actual vs roster start</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      First login time vs the day&apos;s roster start. Only days with a roster and a login.
                    </p>
                    <div className="mt-3">
                      {chartB.login.length === 0 ? (
                        <p className="py-8 text-center text-sm text-slate-500">
                          No login times with a roster for this selection.
                        </p>
                      ) : (
                        <MultiLineChart
                          series={[
                            { label: 'First Login', color: 'var(--accent)', points: chartB.login },
                            { label: 'Roster Start', color: '#f59e0b', points: chartB.start },
                          ]}
                          formatValue={(v) => formatClock(Math.round(v), '')}
                          formatAxis={fmtClockMin_}
                        />
                      )}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Logout trend — actual vs roster end</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Logout time vs the day&apos;s roster end. Only days with a roster and a logout. Night-shift
                      logouts are plotted as the clock time — the tooltip says when it is the next morning.
                    </p>
                    <div className="mt-3">
                      {chartC.logout.length === 0 ? (
                        <p className="py-8 text-center text-sm text-slate-500">
                          No logout times with a roster for this selection.
                        </p>
                      ) : (
                        <MultiLineChart
                          series={[
                            { label: 'Logout', color: 'var(--accent)', points: chartC.logout },
                            { label: 'Roster End', color: '#f59e0b', points: chartC.end },
                          ]}
                          formatValue={(v) => formatClock(Math.round(v), '')}
                          formatAxis={fmtClockMin_}
                        />
                      )}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Roster-wise performance</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Working hours and present/absent days grouped by roster.
                    </p>
                    <div className="mt-3">
                      <HorizontalBarChart
                        points={chartD.map((g) => ({ label: g.roster, value: hours_(g.workingSeconds) }))}
                        formatValue={fmtHours_}
                      />
                      <table className="mt-3 w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                            <th scope="col" className="py-2 pr-2 font-semibold">Roster</th>
                            <th scope="col" className="py-2 pr-2 font-semibold">Days</th>
                            <th scope="col" className="py-2 pr-2 font-semibold">Present</th>
                            <th scope="col" className="py-2 pr-2 font-semibold">Absent</th>
                            <th scope="col" className="py-2 font-semibold">Working Hours</th>
                          </tr>
                        </thead>
                        <tbody>
                          {chartD.map((g) => (
                            <tr key={g.roster} className="border-b border-slate-50 last:border-0">
                              <td className="py-2 pr-2 font-medium text-slate-800">{g.roster}</td>
                              <td className="py-2 pr-2 text-slate-700">{g.days}</td>
                              <td className="py-2 pr-2 text-slate-700">{g.present}</td>
                              <td className="py-2 pr-2">
                                <ToneBadge tone={absentTone(g.absent)}>{g.absent}</ToneBadge>
                              </td>
                              <td className="py-2 font-medium text-slate-800">{formatDuration(g.workingSeconds)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Attendance distribution</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Present / Absent / OFF days in the selection.
                    </p>
                    <div className="mt-3">
                      <DonutChart
                        centerLabel="days"
                        segments={[
                          { label: 'Present', value: chartE.present, color: '#10b981' },
                          { label: 'Absent', value: chartE.absent, color: '#f43f5e' },
                          { label: 'OFF', value: chartE.off, color: '#94a3b8' },
                        ]}
                      />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">Scheduled vs actual — month total</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Target Hours (O summed) vs Working Hours (N summed) for the selection.
                    </p>
                    <div className="mt-3">
                      <BarChart
                        points={[
                          { label: 'Scheduled (Target)', value: chartF.targetHours },
                          { label: 'Working (Actual)', value: chartF.workingHours },
                        ]}
                        suffix="h"
                        formatValue={fmtHours_}
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* ---- Monthly calendar ---- */}
              <section aria-label="Monthly calendar" className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-4 py-3">
                  <h2 className="text-base font-semibold text-slate-900">Monthly calendar — {data.period}</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Click a day to see its details. The calendar shows every row for the month, regardless of the
                    roster filter — a day with no row is Missing, never Absent.
                  </p>
                </div>
                <div className="px-4 py-4">
                  <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-slate-400">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 grid grid-cols-7 gap-1.5">
                    {Array.from({ length: calendar.firstWeekday }).map((_, i) => (
                      <div key={`blank-${i}`} />
                    ))}
                    {Array.from({ length: calendar.daysInMonth }).map((_, i) => {
                      const day = i + 1;
                      const iso = `${month}-${String(day).padStart(2, '0')}`;
                      const row = calendar.byDate.get(iso);
                      const att = row?.attendance ?? 'missing';
                      return (
                        <UiSdkButton variant="unstyled" size="unstyled"
                          key={iso}
                          type="button"
                          onClick={() => {
                            if (row) {
                              setSelectedDay(row);
                              setMissingNote('');
                            } else {
                              setSelectedDay(null);
                              setMissingNote(
                                `No Raw Data row for ${formatDateShort(iso)} — the sheet has no record for this date.`,
                              );
                            }
                          }}
                          className={`flex min-h-[56px] flex-col items-start rounded-lg border px-2 py-1.5 text-left focus:outline-none focus:ring-2 focus:ring-brand-600 ${calendarCellClass(att)}`}
                        >
                          <span className="text-sm font-semibold text-slate-900">{day}</span>
                          <span className="text-[11px] leading-tight text-slate-600">{calendarStatusText(att)}</span>
                          {row && att === 'present' && (
                            <span className="text-[11px] leading-tight text-slate-500">
                              {formatDuration(row.workingSeconds)}
                            </span>
                          )}
                        </UiSdkButton>
                      );
                    })}
                  </div>
                  {missingNote && (
                    <div className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                      <span>{missingNote}</span>
                      <UiSdkButton variant="unstyled" size="unstyled"
                        type="button"
                        onClick={() => setMissingNote('')}
                        aria-label="Dismiss"
                        className="font-semibold text-slate-500 hover:text-slate-800"
                      >
                        ✕
                      </UiSdkButton>
                    </div>
                  )}
                  <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Present
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Absent
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> OFF
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-400 bg-white" />{' '}
                      Missing — no row
                    </span>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* ---- Day-detail drawer ---- */}
      {selectedDay && (
        <Drawer side="right" open onOpenChange={(open) => { if (!open) setSelectedDay(null); }}>
          <DrawerBackdrop />
          <DrawerContent className="flex h-full w-full max-w-md flex-col rounded-none border-l p-0">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <DrawerTitle className="text-lg font-bold text-slate-900">
                  {formatDateShort(selectedDay.workDate)}
                  {weekdayOf(selectedDay.workDate) ? ` · ${weekdayOf(selectedDay.workDate)}` : ''}
                </DrawerTitle>
                <DrawerDescription className="mt-0.5 text-xs text-slate-500">
                  {selectedDay.advisorName} · ID {selectedDay.iHelpId} · {selectedDay.uniqueId}
                </DrawerDescription>
              </div>
              <DrawerClose
                aria-label="Close day details"
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ✕
              </DrawerClose>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${attendanceClass(selectedDay.attendance)}`}
              >
                {attendanceLabel(selectedDay.attendance)}
              </span>
              {selectedDay.firstLoginMin !== null &&
                selectedDay.logoutMin !== null &&
                selectedDay.logoutMin < selectedDay.firstLoginMin && (
                  <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    Night shift — the logout time is the next morning.
                  </p>
                )}
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Roster</dt>
                  <dd className="mt-0.5 text-slate-800">{selectedDay.rosterRaw || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Shift</dt>
                  <dd className="mt-0.5 text-slate-800">
                    {selectedDay.shiftStartMin !== null && selectedDay.shiftEndMin !== null
                      ? `${formatClock(selectedDay.shiftStartMin, '')} – ${formatClock(selectedDay.shiftEndMin, '')}`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">First Login</dt>
                  <dd className="mt-0.5 text-slate-800">{formatClock(selectedDay.firstLoginMin, selectedDay.firstLoginRaw)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Logout</dt>
                  <dd className="mt-0.5 text-slate-800">{formatClock(selectedDay.logoutMin, selectedDay.logoutRaw)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Login ratio</dt>
                  <dd className="mt-0.5">
                    <ToneBadge tone={loginTone(selectedDay.loginRatio)}>
                      {formatRatio(selectedDay.loginRatio)}
                    </ToneBadge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Logout ratio</dt>
                  <dd className="mt-0.5">
                    <ToneBadge tone={loginTone(selectedDay.logoutRatio)}>
                      {formatRatio(selectedDay.logoutRatio)}
                    </ToneBadge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Pre-Break/Meeting</dt>
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.preBreakSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Meeting Break</dt>
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.meetingBreakSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Short Break</dt>
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.shortBreakSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Online Active Time</dt>
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.onlineActiveSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Working Hours</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{formatDuration(selectedDay.workingSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Target Hour</dt>
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.targetSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Lag Hour</dt>
                  <dd className="mt-0.5">
                    <ToneBadge
                      tone={selectedDay.attendance === 'present' ? lagTone(selectedDay.lagSeconds) : 'neutral'}
                    >
                      {formatDuration(selectedDay.lagSeconds)}
                    </ToneBadge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Achievement</dt>
                  <dd className="mt-0.5">
                    <ToneBadge tone={achievementTone(selectedDay.achievement)}>
                      {formatRatio(selectedDay.achievement)}
                    </ToneBadge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">List</dt>
                  <dd className="mt-0.5 text-slate-800">{selectedDay.listFlag === null ? '—' : String(selectedDay.listFlag)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Lag Count</dt>
                  <dd className="mt-0.5">
                    {selectedDay.lagCount === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <ToneBadge tone={lagCountTone(selectedDay.lagCount)}>{selectedDay.lagCount}</ToneBadge>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-4 text-xs text-slate-400">
                Raw Data row {selectedDay.sourceRow ?? '—'} · values exactly as in the sheet.
              </p>
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}
