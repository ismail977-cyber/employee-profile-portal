// Live Team Activity Dashboard — who is working on what, right now.
// Team Leader, reviewers and advisors can all view it; only the Team Leader
// can stop an advisor's running activity (via the detail drawer).
// Viewers see a role notice. Data refreshes every 30s while viewing
// today; past days are snapshots (no auto-refresh).
//
// Roster (Phase 2): each advisor card shows the assigned shift for the
// selected date (On Shift / OFF / Regine / No roster) from the monthly
// CEx Roster sheet. Every signed-in team member sees the same shift pill
// on every card — advisors asked why the roster showed on the TL side
// only (Ismail, 2026-12-05), so the advisor-only-own-card limit is gone.
// Tracked time is extra-task time against a 1h daily budget per advisor;
// the full shift is never tracked.
// Honest limits:
// - There is NO "On Break" status. Card statuses are Active / Tracked
//   today / No Activity.

'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker, Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconPercent, IconPhone, IconUsers } from '@/components/KpiCard';
import Avatar from '@/components/Avatar';
import ActivityIcon from '@/components/ActivityIcon';
import AdvisorActivityDrawer from '@/components/AdvisorActivityDrawer';
import { BarChart, DonutChart, HorizontalBarChart, LineChart, shortDate } from '@/components/charts';
import {
  ACTIVITY_CHART_COLORS,
  addDaysIso,
  dhakaTodayIso,
  formatClock,
  formatDhakaDate,
  formatDhakaTime,
  formatDuration,
  type ActivityCategoryDto,
  type ActivitySessionDto,
  type RosterDay,
  type RosterDayResponse,
  type TeamAdvisorDto,
  type TeamAnalyticsDto,
  type TeamLiveDto,
} from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

type RangeId = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom';
type SortId = 'duration' | 'name';
type StatusFilter = 'all' | 'active' | 'tracked' | 'none';

// Activity data fetches time out after 15s: a hung request shows a clear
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
      throw new Error('Request took too long — please try Refresh.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

function dhakaClock(nowMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(nowMs));
}

function liveElapsedSeconds(s: ActivitySessionDto, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - new Date(s.startTime).getTime()) / 1000));
}

/** Card status: Active (running now) / Tracked today / No Activity. */
function cardStatus(a: TeamAdvisorDto): 'active' | 'tracked' | 'none' {
  if (a.activeSession) return 'active';
  if (a.todaySessions.length > 0) return 'tracked';
  return 'none';
}

/** Roster pill for an advisor card (Phase 2). `day` is null when the
 *  advisor has no row in the loaded roster grid; `showMissing` is true
 *  whenever a grid is loaded, where a missing row honestly means
 *  "No roster". Every signed-in team member sees the same pills. */
function rosterPill(day: RosterDay | null | undefined, showMissing: boolean) {
  if (!day) {
    if (!showMissing) return null;
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
        No roster
      </span>
    );
  }
  if (day.status === 'on-shift' && day.shift) {
    return (
      <span className="inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">
        On Shift · {day.shift.name ? `${day.shift.name} · ` : ''}
        {day.shift.label}
      </span>
    );
  }
  if (day.status === 'off') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        OFF
      </span>
    );
  }
  if (day.status === 'regine') {
    return (
      <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
        Regine
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
      No roster
    </span>
  );
}

const POLL_MS = 30000;

export default function LiveTeamDashboardPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const canView = role === 'team-leader' || isReviewerRole(role) || role === 'advisor';
  // Advisors may open the detail drawer only for their own card — a
  // colleague's full session history is not theirs to read (the API
  // enforces the same rule server-side; this keeps the UI honest).
  const myEmployeeId = session?.user?.employeeId;
  const canOpenDetail = (a: TeamAdvisorDto) =>
    isTeamLeader || isReviewerRole(role) || a.employeeId === myEmployeeId;

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // Ticking clock (1s) — header clock + live elapsed on active cards.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const [date, setDate] = useState(() => dhakaTodayIso());
  const todayIso = dhakaTodayIso();
  const isToday = date === todayIso;

  const [live, setLive] = useState<TeamLiveDto | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveRefreshing, setLiveRefreshing] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Roster for the selected date (Phase 2). Everyone loads the whole day
  // grid, so every signed-in team member sees the same shift pill on
  // every card (advisors included — Ismail, 2026-12-05).
  const [roster, setRoster] = useState<RosterDayResponse | null>(null);
  const [rosterError, setRosterError] = useState('');

  const [categories, setCategories] = useState<ActivityCategoryDto[]>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortId>('duration');

  // Detail drawer
  const [selected, setSelected] = useState<TeamAdvisorDto | null>(null);

  // Team analytics
  const [range, setRange] = useState<RangeId>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [analytics, setAnalytics] = useState<TeamAnalyticsDto | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const analyticsRequestId = useRef(0);

  const loadLive = useCallback(
    async (quiet: boolean) => {
      if (quiet) setLiveRefreshing(true);
      try {
        const qs = new URLSearchParams({ date });
        const json = await api<{ data: TeamLiveDto }>(`/api/activity/team/live?${qs.toString()}`);
        setLive(json.data);
        setLastUpdated(new Date());
        setLiveError('');
      } catch (e) {
        if (!quiet) setLiveError(e instanceof Error ? e.message : 'Could not load the live board.');
      } finally {
        setLiveLoading(false);
        setLiveRefreshing(false);
      }
    },
    [date],
  );

  const loadCategories = useCallback(async () => {
    try {
      const json = await api<{ data: ActivityCategoryDto[] }>('/api/activity/categories');
      setCategories(json.data);
    } catch {
      // Activity filter degrades to "all" — the board still works.
      setCategories([]);
    }
  }, []);

  const loadRoster = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ date });
      const json = await api<{ data: RosterDayResponse }>(`/api/roster/day?${qs.toString()}`);
      setRoster(json.data);
      setRosterError('');
    } catch (e) {
      // A roster failure never breaks the board — cards just show no shift.
      setRosterError(e instanceof Error ? e.message : 'Could not load the roster.');
    }
  }, [date]);

  // Roster day per advisor, matched by I-help ID — the same grid for
  // every viewer, so every card shows the same shift pill.
  const rosterByEmployeeId = useMemo(() => {
    const map = new Map<string, RosterDay>();
    if (roster) {
      const byIHelp = new Map(roster.advisors.map((r) => [String(r.iHelpId), r]));
      for (const a of live?.advisors ?? []) {
        const row = a.iHelpId ? byIHelp.get(String(a.iHelpId)) : undefined;
        if (row) map.set(a.employeeId, row);
      }
    }
    return map;
  }, [roster, live]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) {
      loadLive(false);
      loadCategories();
      loadRoster();
    }
  }, [sessionStatus, canView, loadLive, loadCategories, loadRoster]);

  // Auto-refresh every 30s ONLY while viewing today — and never while the
  // tab is hidden (a hidden tab has nothing to show; the focus /
  // visibility-regain refetch below catches up on return).
  useEffect(() => {
    if (!isToday || !canView) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      loadLive(true);
      loadRoster();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [isToday, canView, loadLive, loadRoster]);

  // Refetch on focus / visibility regain (today only).
  useEffect(() => {
    if (!canView) return;
    const onFocus = () => {
      if (dhakaTodayIso() === date) {
        loadLive(true);
        loadRoster();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && dhakaTodayIso() === date) {
        loadLive(true);
        loadRoster();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canView, date, loadLive, loadRoster]);

  // ---- Team analytics range (Dhaka dates) ----
  const rangeWindow = useMemo(() => {
    const t = dhakaTodayIso();
    if (range === 'today') return { from: t, to: t };
    if (range === 'yesterday') return { from: addDaysIso(t, -1), to: addDaysIso(t, -1) };
    if (range === '30d') return { from: addDaysIso(t, -29), to: t };
    if (range === 'month') return { from: t.slice(0, 8) + '01', to: t };
    if (range === 'custom' && customFrom && customTo && customFrom <= customTo) {
      return { from: customFrom, to: customTo };
    }
    return { from: addDaysIso(t, -6), to: t };
  }, [range, customFrom, customTo]);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++analyticsRequestId.current;
    setAnalyticsLoading(true);
    try {
      const qs = new URLSearchParams({ from: rangeWindow.from, to: rangeWindow.to });
      const json = await api<{ data: TeamAnalyticsDto }>(`/api/activity/team/analytics?${qs.toString()}`);
      if (requestId !== analyticsRequestId.current) return;
      setAnalytics(json.data);
      setAnalyticsError('');
    } catch (e) {
      if (requestId !== analyticsRequestId.current) return;
      setAnalyticsError(e instanceof Error ? e.message : 'Could not load team analytics.');
    } finally {
      if (requestId === analyticsRequestId.current) setAnalyticsLoading(false);
    }
  }, [rangeWindow]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadAnalytics();
  }, [sessionStatus, canView, loadAnalytics]);

  // ---- Filtered + sorted advisor cards ----
  const filteredAdvisors = useMemo(() => {
    const list = live?.advisors ?? [];
    const q = search.trim().toLowerCase();
    const kept = list.filter((a) => {
      if (q && !a.name.toLowerCase().includes(q) && !a.employeeId.toLowerCase().includes(q)) return false;
      const st = cardStatus(a);
      if (statusFilter === 'active' && st !== 'active') return false;
      if (statusFilter === 'tracked' && st !== 'tracked') return false;
      if (statusFilter === 'none' && st !== 'none') return false;
      if (activityFilter) {
        const has =
          a.activeSession?.activityId === activityFilter ||
          a.todaySessions.some((s) => s.activityId === activityFilter);
        if (!has) return false;
      }
      return true;
    });
    return [...kept].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      // Duration: active first, then tracked time desc, then name.
      const sa = cardStatus(a);
      const sb = cardStatus(b);
      if (sa === 'active' && sb !== 'active') return -1;
      if (sb === 'active' && sa !== 'active') return 1;
      if (b.todayTotalSeconds !== a.todayTotalSeconds) return b.todayTotalSeconds - a.todayTotalSeconds;
      return a.name.localeCompare(b.name);
    });
  }, [live, search, activityFilter, statusFilter, sort]);

  const totals = live?.totals;
  const rosterSize = live?.advisors.length ?? 0;

  // Charts use MINUTES so axes and the donut centre read cleanly;
  // formatValue converts back to "2h 15m" on hover.
  const minutes = (seconds: number) => Math.round(seconds / 60);
  const fmtMin = (m: number) => formatDuration(m * 60);
  const donutSegments = (analytics?.byActivity ?? [])
    .filter((a) => a.seconds > 0)
    .map((a, i) => ({
      label: a.name,
      value: minutes(a.seconds),
      color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
    }));
  const activityBars = (analytics?.byActivity ?? []).map((a, i) => ({
    label: a.name,
    value: minutes(a.seconds),
    color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
  }));
  const dailyPoints = (analytics?.byDay ?? []).map((d) => ({
    label: shortDate(d.date),
    value: minutes(d.seconds),
  }));
  const dailySessionsPoints = (analytics?.byDay ?? []).map((d) => ({
    label: shortDate(d.date),
    value: d.count,
  }));
  const advisorBars = (analytics?.byAdvisor ?? []).map((a, i) => ({
    label: `${a.name} (${a.employeeId})`,
    value: minutes(a.seconds),
    color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
  }));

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

  const employeeName = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Live Team Activity Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">Who is working on what, right now · Live data from Supabase</p>
        <p className="mt-1 text-sm text-slate-500">
          {employeeName}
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
        </p>
      </div>
      <div className="text-right">
        <p className="text-sm font-semibold text-slate-800">{formatDhakaDate(new Date(nowMs).toISOString())}</p>
        <p className="font-mono text-lg font-bold text-slate-900" aria-label="Bangladesh time">
          {dhakaClock(nowMs)}
        </p>
        <p className="text-xs text-slate-400">Bangladesh Time (Asia/Dhaka)</p>
      </div>
    </div>
  );

  if (role === 'viewer') {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Not available for your role</h2>
          <p className="mt-1 text-sm text-slate-500">
            The Activity Tracker is for advisors, the Team Leader, and reviewers. Viewer accounts can only see Lead
            Analytics Performance.
          </p>
        </div>
      </div>
    );
  }

  const progressPct =
    rosterSize > 0 && totals
      ? Math.round((totals.totalTrackedSeconds / (rosterSize * 3600)) * 100)
      : null;

  return (
    <div>
      {header}

      {/* Date + refresh row */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Date
          <DatePicker
            value={date}
            max={todayIso}
            onChange={(e) => {
              const v = e.target.value;
              if (v && v <= todayIso) setDate(v);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          />
        </label>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => {
            loadLive(false);
            loadRoster();
          }}
          disabled={liveLoading}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Refresh
        </UiSdkButton>
        <span className="text-xs text-slate-400">
          {lastUpdated ? `Last updated ${lastUpdated.toLocaleTimeString('en-GB')}` : 'Loading…'}
          {liveRefreshing ? ' · Updating…' : ''}
          {isToday ? ' · Auto-refreshes every 30 seconds' : ''}
        </span>
        {!isToday && (
          <span className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
            Viewing {formatDhakaDate(date)} — past day snapshot, not live. Auto-refresh is off.
          </span>
        )}
        {rosterError && !roster && (
          <span className="text-xs text-slate-400">Roster unavailable — shift info hidden.</span>
        )}
      </div>

      {liveError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {liveError}
        </div>
      )}

      {/* ---- 8 KPI cards ---- */}
      {liveLoading && !live ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : totals ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Advisors seen today"
            value={String(totals.seenToday)}
            icon={<IconUsers />}
            iconClass="bg-indigo-100 text-indigo-700"
            rows={[
              { label: 'Currently active', value: String(totals.currentlyActive) },
              { label: 'No activity', value: String(totals.noActivity) },
            ]}
            info="Advisors with at least one activity session on this day, including one still running from earlier. This is NOT an on-shift count — the roster shift for each advisor is on their card."
          />
          <KpiCard
            label="Currently active"
            value={String(totals.currentlyActive)}
            icon={<IconClock />}
            iconClass="bg-emerald-100 text-emerald-700"
            rows={[
              { label: 'Advisors seen today', value: String(totals.seenToday) },
              { label: 'Of roster', value: String(rosterSize) },
            ]}
            info="Advisors with a session running right now."
          />
          <KpiCard
            label="No activity today"
            value={String(totals.noActivity)}
            icon={<IconAlert />}
            iconClass="bg-slate-100 text-slate-600"
            rows={[
              { label: 'Advisors seen today', value: String(totals.seenToday) },
              { label: 'Total advisors', value: String(rosterSize) },
            ]}
            info="Active advisors with no activity session on this day. This does not mean they are off shift — each card shows the assigned roster shift for the day."
          />
          <KpiCard
            label="Total tracked time"
            value={formatDuration(totals.totalTrackedSeconds)}
            icon={<IconCalendar />}
            iconClass="bg-blue-100 text-blue-700"
            rows={[
              { label: 'Completed sessions', value: String(totals.totalCompleted) },
              { label: 'Avg duration', value: formatDuration(totals.avgSeconds) },
            ]}
            progress={{ pct: progressPct, label: `of ${rosterSize} × 1h budget` }}
            info="Total extra-task time tracked by the whole team on this day. The progress bar compares it with the team's 1-hour daily budget per advisor — the full shift is not tracked here."
          />
          <KpiCard
            label="Total completed"
            value={String(totals.totalCompleted)}
            icon={<IconCheck />}
            iconClass="bg-emerald-100 text-emerald-700"
            rows={[
              { label: 'Avg duration', value: formatDuration(totals.avgSeconds) },
              { label: 'Total tracked', value: formatDuration(totals.totalTrackedSeconds) },
            ]}
            info="Activity sessions completed on this day."
          />
          <KpiCard
            label="Avg duration"
            value={formatDuration(totals.avgSeconds)}
            icon={<IconPercent />}
            iconClass="bg-violet-100 text-violet-700"
            rows={[
              { label: 'Completed sessions', value: String(totals.totalCompleted) },
              { label: 'Total tracked', value: formatDuration(totals.totalTrackedSeconds) },
            ]}
            info="Average duration of completed sessions on this day."
          />
          <KpiCard
            label="Pending reconciliation"
            value={String(totals.pendingReconciliation)}
            icon={<IconPhone />}
            iconClass="bg-amber-100 text-amber-800"
            rows={[{ label: 'Awaiting review', value: String(totals.pendingReconciliation) }]}
            info="Time-correction requests awaiting Team Leader review. Open Time Reconciliation to approve or reject them."
          />
          <KpiCard
            label="Most time-consuming activity"
            value={totals.mostTimeConsuming?.name ?? '—'}
            icon={<IconClock />}
            iconClass="bg-rose-100 text-rose-700"
            rows={[
              { label: 'Time today', value: formatDuration(totals.mostTimeConsuming?.seconds ?? 0) },
              { label: 'Completed sessions', value: String(totals.totalCompleted) },
            ]}
            info="The activity the team spent the most tracked time on today."
          />
        </div>
      ) : null}

      {/* ---- Filters ---- */}
      <div className="mt-8 flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name or TE id…"
          aria-label="Search advisors"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 sm:w-56"
        />
        <Select
          value={activityFilter}
          onChange={(e) => setActivityFilter(e.target.value)}
          aria-label="Filter by activity"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 sm:w-64"
        >
          <option value="">All activities</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          aria-label="Filter by status"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 sm:w-52"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="tracked">Tracked today</option>
          <option value="none">No Activity</option>
        </Select>
        <Select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortId)}
          aria-label="Sort advisors"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 sm:w-96"
        >
          <option value="duration">Sort: Active first, then duration</option>
          <option value="name">Sort: Name A–Z</option>
        </Select>
        <span className="text-sm text-slate-500">
          {filteredAdvisors.length} of {rosterSize} advisors
        </span>
      </div>

      {/* ---- Advisor cards ---- */}
      {liveLoading && !live ? (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : filteredAdvisors.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No advisors match these filters</p>
          <p className="mt-1 text-sm text-slate-500">
            {live && live.advisors.length > 0
              ? 'Try clearing the search or filters.'
              : 'No advisors have tracked activity yet today.'}
          </p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAdvisors.map((a) => {
            const st = cardStatus(a);
            const active = a.activeSession;
            return (
              <UiSdkButton variant="unstyled" size="unstyled"
                key={a.employeeId}
                onClick={canOpenDetail(a) ? () => setSelected(a) : undefined}
                aria-disabled={!canOpenDetail(a)}
                className={`rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition ${
                  canOpenDetail(a) ? 'hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md' : ''
                }`}
              >
                <span className="flex items-start gap-3">
                  <Avatar name={a.name} photoUrl={a.photoUrl} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900">{a.name}</span>
                    <span className="block text-xs text-slate-500">
                      {a.employeeId} · {a.designation}
                      {a.team ? ` · ${a.team}` : ''}
                    </span>
                    <span className="mt-2 block">
                      {st === 'active' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                          Active
                        </span>
                      ) : st === 'tracked' ? (
                        <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                          Tracked today
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                          No Activity
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 block">
                      {rosterPill(rosterByEmployeeId.get(a.employeeId), roster !== null)}
                    </span>
                  </span>
                </span>
                {active && (
                  <span className="mt-3 block rounded-xl bg-emerald-50/70 px-3 py-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-emerald-700">
                        <ActivityIcon icon={active.icon} size={16} />
                      </span>
                      {active.activityName}
                    </span>
                    <span className="mt-1 block font-mono text-lg font-bold text-slate-900">
                      {formatClock(liveElapsedSeconds(active, nowMs))}
                    </span>
                    <span className="block text-xs text-slate-500">Started {formatDhakaTime(active.startTime)}</span>
                  </span>
                )}
                <span className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-[13px]">
                  <span className="text-slate-500">
                    Tracked today: <span className="font-semibold text-slate-800">{formatDuration(a.todayTotalSeconds)}</span>
                  </span>
                  <span className="text-slate-500">
                    <span className="font-semibold text-slate-800">{a.todayCompletedCount}</span> completed
                  </span>
                </span>
              </UiSdkButton>
            );
          })}
        </div>
      )}

      {/* ---- Team Analytics ---- */}
      <section className="mt-10" aria-label="Team analytics">
        <h2 className="text-lg font-semibold text-slate-900">Team Analytics</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Completed activities only — a running activity&apos;s time is not final yet, so it is excluded here.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Date range</span>
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((opt) => (
            <UiSdkButton variant="unstyled" size="unstyled"
              key={opt.id}
              onClick={() => {
                if (opt.id === 'custom' && (!customFrom || !customTo)) {
                  const t = dhakaTodayIso();
                  setCustomFrom(addDaysIso(t, -6));
                  setCustomTo(t);
                }
                setRange(opt.id);
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                range === opt.id
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </UiSdkButton>
          ))}
          {range === 'custom' && (
            <span className="flex items-center gap-2">
              <DatePicker
                value={customFrom}
                max={todayIso}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="Custom range start date"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
              />
              <span className="text-slate-400">to</span>
              <DatePicker
                value={customTo}
                max={todayIso}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="Custom range end date"
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
              />
            </span>
          )}
          {range === 'custom' && customFrom && customTo && customFrom > customTo && (
            <span className="text-sm font-medium text-red-600">From date must be before To date.</span>
          )}
        </div>

        {analyticsLoading && !analytics ? (
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
        ) : analyticsError ? (
          <div role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {analyticsError}
          </div>
        ) : analytics && analytics.totalCount === 0 ? (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-semibold text-slate-900">No completed activities in this range yet</p>
            <p className="mt-1 text-sm text-slate-500">
              {formatDhakaDate(rangeWindow.from)} – {formatDhakaDate(rangeWindow.to)} · Total tracked{' '}
              {formatDuration(analytics.totalSeconds)}
            </p>
          </div>
        ) : analytics ? (
          <>
            <p className="mt-4 text-sm text-slate-500">
              {formatDhakaDate(rangeWindow.from)} – {formatDhakaDate(rangeWindow.to)} · {analytics.totalCount}{' '}
              completed sessions · Total tracked {formatDuration(analytics.totalSeconds)}
              {analyticsLoading ? ' · Updating…' : ''}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Time by activity</h3>
                <div className="mt-3">
                  <DonutChart segments={donutSegments} centerLabel="minutes" formatValue={fmtMin} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Time by activity — bars</h3>
                <div className="mt-3">
                  <HorizontalBarChart points={activityBars} formatValue={fmtMin} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Tracked time by day</h3>
                <div className="mt-3">
                  <BarChart points={dailyPoints} suffix=" min" formatValue={fmtMin} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Daily tracked-time trend</h3>
                <div className="mt-3">
                  <LineChart points={dailyPoints} suffix=" min" formatValue={fmtMin} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Time by advisor — top 10</h3>
                <div className="mt-3">
                  <HorizontalBarChart points={advisorBars} formatValue={fmtMin} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-900">Sessions completed by day</h3>
                <div className="mt-3">
                  <BarChart points={dailySessionsPoints} />
                </div>
              </div>
            </div>

            {/* Advisor × activity totals */}
            <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                    <th className="px-4 py-3 font-medium">Advisor</th>
                    <th className="px-4 py-3 font-medium">Activity</th>
                    <th className="px-4 py-3 text-right font-medium">Sessions</th>
                    <th className="px-4 py-3 text-right font-medium">Tracked time</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.byAdvisorActivity.map((row) => (
                    <tr key={`${row.employeeId}|${row.activityName}`} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {row.name}{' '}
                        <span className="text-xs font-normal text-slate-400">{row.employeeId}</span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{row.activityName}</td>
                      <td className="px-4 py-2.5 text-right text-slate-800">{row.count}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-800">
                        {formatDuration(row.seconds)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>

      {selected && (
        <AdvisorActivityDrawer
          advisor={selected}
          date={date}
          isTeamLeader={isTeamLeader}
          onClose={() => setSelected(null)}
          onStopped={() => loadLive(true)}
        />
      )}
    </div>
  );
}
