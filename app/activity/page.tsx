// My Activity — advisor timer, today's summary, analytics and history.
// The timer counts from the SERVER start_time (via /api/activity/current),
// so refresh / logout / disconnect never resets it. Advisors see only
// their own records; Team Leader / reviewers see a link to the Live Team
// Dashboard; viewers see a role notice. No fake controls anywhere.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker, DateTimePicker, Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import KpiCard, { IconCalendar, IconCheck, IconClock, IconUsers } from '@/components/KpiCard';
import ActivityIcon from '@/components/ActivityIcon';
import ActivityTimerCard from '@/components/ActivityTimerCard';
import ReconciliationForm from '@/components/ReconciliationForm';
import { BarChart, DonutChart, HorizontalBarChart, LineChart, shortDate } from '@/components/charts';
import {
  ACTIVITY_CHART_COLORS,
  addDaysIso,
  dhakaMinutesOfDay,
  dhakaTodayIso,
  formatClock,
  formatDhakaDate,
  formatDhakaDateTime,
  formatDhakaTime,
  formatDuration,
  isWithinShift,
  type ActivityCategoryDto,
  type ActivitySessionDto,
  type HistoryPageDto,
  type MyAnalyticsDto,
  type ReconciliationPageDto,
  type ReconciliationRequestDto,
  type RosterDay,
  type TodaySummaryDto,
} from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

type RangeId = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom';

interface CurrentData {
  session: ActivitySessionDto | null;
  serverNow: string;
}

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

/** "2026-12-04T10:30" for a datetime-local input (local components). */
function toLocalInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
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

function statusPill(status: string) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
        Active
      </span>
    );
  }
  if (status === 'force_stopped') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Stopped by TL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
      Completed
    </span>
  );
}

function reconStatusPill(status: string) {
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Pending
      </span>
    );
  }
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
        Approved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
      Rejected
    </span>
  );
}

export default function ActivityPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const isTeamViewer = role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // Ticking clock (1s) — drives the header clock, the timer card and the
  // live duration of the active row in today's table.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const [categories, setCategories] = useState<ActivityCategoryDto[]>([]);
  const [catsError, setCatsError] = useState('');
  const [current, setCurrent] = useState<ActivitySessionDto | null>(null);
  const [currentLoading, setCurrentLoading] = useState(true);
  const [today, setToday] = useState<TodaySummaryDto | null>(null);
  const [todayLoading, setTodayLoading] = useState(true);
  const [pageError, setPageError] = useState('');

  const [selectedActivityId, setSelectedActivityId] = useState('');
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  // Roster (Phase 2): today's assigned shift + yesterday's (for overnight
  // cover). Loaded for advisors only; a failed load never blocks the timer.
  const [rosterToday, setRosterToday] = useState<RosterDay | null>(null);
  const [rosterYesterday, setRosterYesterday] = useState<RosterDay | null>(null);
  const [rosterError, setRosterError] = useState('');

  const [manualOpen, setManualOpen] = useState(false);
  const [manualActivityId, setManualActivityId] = useState('');
  const [manualStart, setManualStart] = useState('');
  const [manualEnd, setManualEnd] = useState('');
  const [manualError, setManualError] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  // Time Correction requests (Phase 4)
  const [reconOpen, setReconOpen] = useState(false);
  const [myRecon, setMyRecon] = useState<ReconciliationRequestDto[]>([]);
  const [reconPagination, setReconPagination] = useState({ page: 1, pageSize: 10, total: 0, totalPages: 0 });
  const [reconLoading, setReconLoading] = useState(false);
  const [reconError, setReconError] = useState('');
  const [reconStatusFilter, setReconStatusFilter] = useState('');
  const [reconPage, setReconPage] = useState(1);

  // Analytics
  const [range, setRange] = useState<RangeId>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [analytics, setAnalytics] = useState<MyAnalyticsDto | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const analyticsRequestId = useRef(0);

  // History
  const historyRef = useRef<HTMLDivElement>(null);
  const [histSessions, setHistSessions] = useState<ActivitySessionDto[]>([]);
  const [histPagination, setHistPagination] = useState({ page: 1, pageSize: 10, total: 0, totalPages: 0 });
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState('');
  const [histSearchInput, setHistSearchInput] = useState('');
  const [histSearch, setHistSearch] = useState('');
  const [histActivityId, setHistActivityId] = useState('');
  const [histFrom, setHistFrom] = useState(() => addDaysIso(dhakaTodayIso(), -29));
  const [histTo, setHistTo] = useState(() => dhakaTodayIso());
  const [histPage, setHistPage] = useState(1);

  // Debounce the history search box (500ms) so typing does not refetch
  // on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setHistSearch(histSearchInput);
      setHistPage(1);
    }, 500);
    return () => clearTimeout(t);
  }, [histSearchInput]);

  const loadCurrent = useCallback(async () => {
    try {
      const json = await api<{ data: CurrentData }>('/api/activity/current');
      setCurrent(json.data.session);
      setPageError('');
    } catch (e) {
      setPageError(e instanceof Error ? e.message : 'Could not load current activity.');
    } finally {
      setCurrentLoading(false);
    }
  }, []);

  const loadToday = useCallback(async () => {
    try {
      const json = await api<{ data: TodaySummaryDto }>('/api/activity/today');
      setToday(json.data);
    } catch (e) {
      setPageError(e instanceof Error ? e.message : 'Could not load today’s summary.');
    } finally {
      setTodayLoading(false);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    try {
      const json = await api<{ data: ActivityCategoryDto[] }>('/api/activity/categories');
      setCategories(json.data);
      setCatsError('');
    } catch (e) {
      setCatsError(e instanceof Error ? e.message : 'Could not load activities.');
    }
  }, []);

  const loadRoster = useCallback(async () => {
    const todayIso = dhakaTodayIso();
    const yesterdayIso = addDaysIso(todayIso, -1);
    try {
      const [t, y] = await Promise.all([
        api<{ data: RosterDay }>(`/api/roster?date=${todayIso}`),
        api<{ data: RosterDay }>(`/api/roster?date=${yesterdayIso}`),
      ]);
      setRosterToday(t.data);
      setRosterYesterday(y.data);
      setRosterError('');
    } catch (e) {
      // A failed roster load never blocks the timer — the card shows a
      // neutral note instead.
      setRosterError(e instanceof Error ? e.message : 'Could not load the roster.');
    }
  }, []);

  // Initial loads (advisors only — other roles see a notice, not data).
  useEffect(() => {
    if (sessionStatus === 'authenticated' && isAdvisor) {
      loadCategories();
      loadCurrent();
      loadToday();
      loadRoster();
    }
  }, [sessionStatus, isAdvisor, loadCategories, loadCurrent, loadToday, loadRoster]);

  // The timer must survive tab switches and reconnects: refetch the
  // server session when the tab regains focus or becomes visible again.
  useEffect(() => {
    if (!isAdvisor) return;
    const onFocus = () => {
      loadCurrent();
      loadRoster();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadCurrent();
        loadRoster();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isAdvisor, loadCurrent, loadRoster]);

  // Outside the roster shift? Checked against today's slots AND
  // yesterday's overnight slot. Warning only — starting is never blocked.
  // (No active session: when one is running there is nothing to start.)
  const outsideShift = useMemo(() => {
    if (!rosterToday || rosterToday.status !== 'on-shift' || current) return false;
    return !isWithinShift(rosterToday, rosterYesterday, dhakaMinutesOfDay(new Date(nowMs)));
  }, [rosterToday, rosterYesterday, nowMs, current]);

  // ---- Analytics range (Dhaka dates) ----
  const rangeWindow = useMemo(() => {
    const todayIso = dhakaTodayIso();
    if (range === 'today') return { from: todayIso, to: todayIso };
    if (range === 'yesterday') return { from: addDaysIso(todayIso, -1), to: addDaysIso(todayIso, -1) };
    if (range === '30d') return { from: addDaysIso(todayIso, -29), to: todayIso };
    if (range === 'month') return { from: todayIso.slice(0, 8) + '01', to: todayIso };
    if (range === 'custom' && customFrom && customTo && customFrom <= customTo) {
      return { from: customFrom, to: customTo };
    }
    return { from: addDaysIso(todayIso, -6), to: todayIso };
  }, [range, customFrom, customTo]);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++analyticsRequestId.current;
    setAnalyticsLoading(true);
    try {
      const qs = new URLSearchParams({ from: rangeWindow.from, to: rangeWindow.to });
      const json = await api<{ data: MyAnalyticsDto }>(`/api/activity/analytics?${qs.toString()}`);
      if (requestId !== analyticsRequestId.current) return;
      setAnalytics(json.data);
      setAnalyticsError('');
    } catch (e) {
      if (requestId !== analyticsRequestId.current) return;
      setAnalyticsError(e instanceof Error ? e.message : 'Could not load analytics.');
    } finally {
      if (requestId === analyticsRequestId.current) setAnalyticsLoading(false);
    }
  }, [rangeWindow]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && isAdvisor) loadAnalytics();
  }, [sessionStatus, isAdvisor, loadAnalytics]);

  // ---- History ----
  const loadHistory = useCallback(async () => {
    setHistLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(histPage),
        pageSize: '10',
        from: histFrom,
        to: histTo,
      });
      if (histActivityId) qs.set('activityId', histActivityId);
      if (histSearch) qs.set('search', histSearch);
      const json = await api<{ data: ActivitySessionDto[]; pagination: HistoryPageDto['pagination'] }>(
        `/api/activity/history?${qs.toString()}`,
      );
      setHistSessions(json.data);
      setHistPagination(json.pagination);
      setHistError('');
    } catch (e) {
      setHistError(e instanceof Error ? e.message : 'Could not load history.');
    } finally {
      setHistLoading(false);
    }
  }, [histPage, histActivityId, histFrom, histTo, histSearch]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && isAdvisor) loadHistory();
  }, [sessionStatus, isAdvisor, loadHistory]);

  // ---- My Correction Requests ----
  const loadMyRecon = useCallback(async () => {
    setReconLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(reconPage), pageSize: '10' });
      if (reconStatusFilter) qs.set('status', reconStatusFilter);
      const json = await api<{
        data: ReconciliationRequestDto[];
        pagination: ReconciliationPageDto['pagination'];
      }>(`/api/activity/reconciliation?${qs.toString()}`);
      setMyRecon(json.data);
      setReconPagination(json.pagination);
      setReconError('');
    } catch (e) {
      setReconError(e instanceof Error ? e.message : 'Could not load correction requests.');
    } finally {
      setReconLoading(false);
    }
  }, [reconPage, reconStatusFilter]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && isAdvisor) loadMyRecon();
  }, [sessionStatus, isAdvisor, loadMyRecon]);

  // ---- Actions ----
  async function handleStart() {
    if (!selectedActivityId) return;
    setStarting(true);
    setActionError('');
    setActionNotice('');
    try {
      const json = await api<{ data: ActivitySessionDto }>('/api/activity/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId: selectedActivityId }),
      });
      setCurrent(json.data);
      setSelectedActivityId('');
      setActionNotice(`Started ${json.data.activityName} at ${formatDhakaTime(json.data.startTime)}.`);
      await loadToday();
    } catch (e) {
      // The exact server message — never pretend the timer started.
      setActionError(e instanceof Error ? e.message : 'Could not start the activity.');
    } finally {
      setStarting(false);
    }
  }

  async function handleStop() {
    setStopping(true);
    setActionError('');
    setActionNotice('');
    try {
      const json = await api<{ data: ActivitySessionDto }>('/api/activity/stop', { method: 'POST' });
      setCurrent(null);
      setActionNotice(
        `Ended ${json.data.activityName} — duration ${formatDuration(json.data.durationSeconds)}.`,
      );
      await loadToday();
      await loadHistory();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not stop the activity.');
    } finally {
      setStopping(false);
    }
  }

  function openManualEntry() {
    const now = new Date();
    setManualStart(toLocalInputValue(new Date(now.getTime() - 60 * 60 * 1000)));
    setManualEnd(toLocalInputValue(now));
    setManualActivityId('');
    setManualError('');
    setManualOpen((o) => !o);
  }

  async function handleManualSubmit() {
    setManualError('');
    if (!manualActivityId) {
      setManualError('Please choose an activity.');
      return;
    }
    if (!manualStart || !manualEnd) {
      setManualError('Start and end date/time are both required.');
      return;
    }
    const start = new Date(manualStart);
    const end = new Date(manualEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setManualError('Invalid start or end time.');
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setManualError('End time must be after start time.');
      return;
    }
    if (end.getTime() > Date.now() + 5 * 60 * 1000) {
      setManualError('End time cannot be in the future.');
      return;
    }
    if (Math.floor((end.getTime() - start.getTime()) / 1000) > 12 * 3600) {
      setManualError('An activity cannot be longer than 12 hours.');
      return;
    }
    setManualSaving(true);
    try {
      const json = await api<{ data: ActivitySessionDto }>('/api/activity/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityId: manualActivityId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
        }),
      });
      setManualOpen(false);
      setActionNotice(
        `Added ${json.data.activityName} (${formatDhakaDateTime(json.data.startTime)} – ${formatDhakaTime(
          json.data.endTime,
        )}).`,
      );
      await loadToday();
      await loadHistory();
      await loadAnalytics();
    } catch (e) {
      setManualError(e instanceof Error ? e.message : 'Could not save the manual entry.');
    } finally {
      setManualSaving(false);
    }
  }

  const employeeName = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';
  const employeeId = session?.user?.employeeId || '';

  const todayLongest = useMemo(() => {
    if (!today) return 0;
    return Math.max(0, ...today.sessions.map((s) => s.durationSeconds ?? 0));
  }, [today]);

  const mostPerformedSeconds = useMemo(() => {
    if (!today?.mostPerformed) return 0;
    return today.sessions
      .filter((s) => s.activityName === today.mostPerformed!.name)
      .reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0);
  }, [today]);

  const minutes = (seconds: number) => Math.round(seconds / 60);
  const fmtMin = (m: number) => formatDuration(m * 60);
  const donutSegments = (analytics?.byActivity ?? [])
    .filter((a) => a.seconds > 0)
    .map((a, i) => ({
      label: a.name,
      value: minutes(a.seconds),
      color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
    }));
  const dailyPoints = (analytics?.byDay ?? []).map((d) => ({
    label: shortDate(d.date),
    value: minutes(d.seconds),
  }));
  const horizontalPoints = (analytics?.byActivity ?? []).map((a, i) => ({
    label: a.name,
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

  // ---- Header (all roles) ----
  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{isAdvisor ? 'My Activity' : 'Activity Tracker'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {isAdvisor ? 'Your activity timer and reports' : 'Advisor activity tracking'} · Live data from Supabase
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {employeeName}
          {employeeId && (
            <>
              {' · '}
              <span className="font-medium text-slate-700">{employeeId}</span>
            </>
          )}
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

  if (isTeamViewer) {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Team Activity is live</h2>
          <p className="mt-1 text-sm text-slate-500">
            The Live Team Activity Dashboard is now available — see who is active right now, today&apos;s team totals and
            team analytics. Activity Reports are ready too — filter by advisor, activity and date, and export
            CSV.
          </p>
          <Link
            href="/activity/live"
            className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Open Live Team Activity Dashboard
          </Link>{' '}
          {role === 'team-leader' && (
            <Link
              href="/activity/reconciliation"
              className="mt-4 inline-block rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Time Reconciliation
            </Link>
          )}{' '}
          <Link
            href="/activity/reports"
            className="mt-4 inline-block rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Activity Reports
          </Link>
        </div>
      </div>
    );
  }

  // ---- Advisor view ----
  return (
    <div>
      {header}

      {pageError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {pageError}
        </div>
      )}
      {catsError && (
        <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {catsError} The activity list could not be loaded — starting a new activity is unavailable until it loads.
        </div>
      )}

      {/* ---- Current Activity Panel ---- */}
      <div className="mt-6">
        {currentLoading ? (
          <div className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="h-4 w-32 rounded bg-slate-100" />
            <div className="mt-3 h-8 w-56 rounded bg-slate-100" />
            <div className="mt-3 h-12 w-72 rounded bg-slate-100" />
          </div>
        ) : (
          <ActivityTimerCard
            session={current}
            categories={categories}
            selectedActivityId={selectedActivityId}
            onSelectActivity={(id) => {
              setSelectedActivityId(id);
              setActionError('');
            }}
            onStart={handleStart}
            onStop={handleStop}
            starting={starting}
            stopping={stopping}
            actionError={actionError}
            nowMs={nowMs}
            rosterToday={rosterToday}
            outsideShift={outsideShift}
            rosterError={rosterError}
            onManualEntry={openManualEntry}
            onViewHistory={() => historyRef.current?.scrollIntoView({ behavior: 'smooth' })}
            onRequestCorrection={() => {
              setReconOpen(true);
              setActionError('');
            }}
          />
        )}
        {actionNotice && (
          <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {actionNotice}
          </p>
        )}
      </div>

      {/* ---- Manual Time Entry ---- */}
      {manualOpen && (
        <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Manual time entry">
          <h2 className="text-base font-semibold text-slate-900">Manual Time Entry</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            For an activity you forgot to time. The server checks the range and makes sure it does not overlap
            another activity.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Activity</span>
              <Select
                value={manualActivityId}
                onChange={(e) => setManualActivityId(e.target.value)}
                aria-label="Manual entry activity"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              >
                <option value="">Select an activity…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Start date &amp; time</span>
              <DateTimePicker
                value={manualStart}
                onChange={(e) => setManualStart(e.target.value)}
                ariaLabel="Manual entry start"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">End date &amp; time</span>
              <DateTimePicker
                value={manualEnd}
                onChange={(e) => setManualEnd(e.target.value)}
                ariaLabel="Manual entry end"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              />
            </label>
          </div>
          {manualError && (
            <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {manualError}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={handleManualSubmit}
              disabled={manualSaving}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {manualSaving ? 'Saving…' : 'Save Manual Entry'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setManualOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </UiSdkButton>
          </div>
        </section>
      )}

      {/* ---- Request Time Correction ---- */}
      {reconOpen && (
        <ReconciliationForm
          categories={categories}
          onClose={() => setReconOpen(false)}
          onSubmitted={() => {
            loadMyRecon();
            loadToday();
            loadHistory();
          }}
        />
      )}

      {/* ---- Today's Summary ---- */}
      <section className="mt-8" aria-label="Today's activity summary">
        <h2 className="text-lg font-semibold text-slate-900">Today&apos;s Activity Summary</h2>
        <p className="mt-0.5 text-sm text-slate-500">{today ? formatDhakaDate(today.date) : 'Today'}</p>
        {todayLoading && !today ? (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
                <div className="h-10 w-10 rounded-xl bg-slate-100" />
                <div className="mt-3 h-4 w-24 rounded bg-slate-100" />
                <div className="mt-2 h-7 w-20 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : today ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <KpiCard
                label="Total Tracked Activity Time"
                value={formatDuration(today.totalSeconds)}
                icon={<IconClock />}
                iconClass="bg-brand-50 text-brand-600"
                rows={[
                  { label: 'Budget', value: formatDuration(today.budgetSeconds) },
                  {
                    label: today.remainingSeconds >= 0 ? 'Remaining' : 'Over budget',
                    value: formatDuration(Math.abs(today.remainingSeconds)),
                  },
                ]}
                progress={{
                  pct: Math.round((today.totalSeconds / today.budgetSeconds) * 1000) / 10,
                  label: `${Math.round((today.totalSeconds / today.budgetSeconds) * 1000) / 10}% of 1h budget`,
                }}
                info="Tracked extra-task time today, against a 1-hour daily budget. An advisor can take less or more — over 1 hour the percentage goes above 100%."
              />
              <KpiCard
                label="Completed Activities"
                value={String(today.completedCount)}
                icon={<IconCheck />}
                iconClass="bg-emerald-50 text-emerald-600"
                rows={[
                  { label: 'Sessions today', value: String(today.sessions.length) },
                  { label: 'Currently active', value: today.activeSession ? today.activeSession.activityName : 'None' },
                ]}
                info="Activities you finished today. Sessions still running are not counted here."
              />
              <KpiCard
                label="Average Activity Duration"
                value={formatDuration(today.avgSeconds)}
                icon={<IconCalendar />}
                iconClass="bg-amber-50 text-amber-600"
                rows={[
                  { label: 'Completed', value: String(today.completedCount) },
                  { label: 'Longest today', value: formatDuration(todayLongest) },
                ]}
                info="Average length of the activities you completed today."
              />
              <KpiCard
                label="Most Performed Activity"
                value={today.mostPerformed ? today.mostPerformed.name : '—'}
                icon={<ActivityIcon icon={today.mostPerformed?.icon ?? 'briefcase'} size={20} />}
                iconClass="bg-violet-50 text-violet-600"
                rows={[
                  { label: 'Times today', value: today.mostPerformed ? String(today.mostPerformed.count) : '—' },
                  { label: 'Total time', value: formatDuration(mostPerformedSeconds) },
                ]}
                info="The activity you performed most often today."
              />
              <KpiCard
                label="Currently Active Status"
                value={today.activeSession ? 'Active' : 'No activity'}
                icon={<IconUsers />}
                iconClass="bg-blue-50 text-blue-600"
                rows={[
                  { label: 'Activity', value: today.activeSession ? today.activeSession.activityName : '—' },
                  { label: 'Started', value: today.activeSession ? formatDhakaTime(today.activeSession.startTime) : '—' },
                ]}
                info="Whether you have an activity running right now."
              />
            </div>

            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Activity Name</th>
                    <th className="px-4 py-3 font-medium">Start Time</th>
                    <th className="px-4 py-3 font-medium">End Time</th>
                    <th className="px-4 py-3 text-right font-medium">Duration</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {today.sessions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        No activities tracked yet today. Start your first activity above — or add one with Manual
                        Time Entry.
                      </td>
                    </tr>
                  ) : (
                    today.sessions.map((s) => {
                      const liveSeconds =
                        s.status === 'active'
                          ? Math.max(0, Math.floor((nowMs - new Date(s.startTime).getTime()) / 1000))
                          : null;
                      return (
                        <tr key={s.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-900">
                            <span className="inline-flex items-center gap-2">
                              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                                <ActivityIcon icon={s.icon} size={16} />
                              </span>
                              {s.activityName}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{formatDhakaTime(s.startTime)}</td>
                          <td className="px-4 py-3 text-slate-700">{s.endTime ? formatDhakaTime(s.endTime) : '—'}</td>
                          <td className="px-4 py-3 text-right font-mono text-slate-800">
                            {liveSeconds !== null ? formatClock(liveSeconds) : formatDuration(s.durationSeconds)}
                          </td>
                          <td className="px-4 py-3">{statusPill(s.status)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>

      {/* ---- My Activity Analytics ---- */}
      <section className="mt-8" aria-label="My activity analytics">
        <h2 className="text-lg font-semibold text-slate-900">My Activity Analytics</h2>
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
                max={dhakaTodayIso()}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="Custom range start date"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
              />
              <span className="text-sm text-slate-400">to</span>
              <DatePicker
                value={customTo}
                max={dhakaTodayIso()}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="Custom range end date"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
              />
              {customFrom && customTo && customFrom > customTo && (
                <span className="text-xs font-medium text-red-600">From date is after To date.</span>
              )}
            </span>
          )}
          <span className="ml-auto text-xs text-slate-400">
            {analyticsLoading
              ? 'Updating analytics…'
              : analytics
                ? `${formatDhakaDate(analytics.from)} – ${formatDhakaDate(analytics.to)}`
                : ''}
          </span>
        </div>

        {analyticsError ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Analytics unavailable right now ({analyticsError}).
          </p>
        ) : analyticsLoading && !analytics ? (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
                <div className="h-4 w-40 rounded bg-slate-100" />
                <div className="mt-3 h-44 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : analytics && analytics.totalCount === 0 ? (
          <p className="mt-4 rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
            No completed activities in this range. Try a wider date range.
          </p>
        ) : analytics ? (
          <>
            <div className={analyticsLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Activity Time Distribution</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Share of tracked time · Total {formatDuration(analytics.totalSeconds)}
                  </p>
                  <div className="mt-3">
                    <DonutChart segments={donutSegments} centerLabel="minutes" formatValue={fmtMin} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Daily Activity Duration</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Tracked minutes per day</p>
                  <div className="mt-3">
                    <BarChart points={dailyPoints} formatValue={fmtMin} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Activity-wise Time Comparison</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Total tracked minutes per activity</p>
                  <div className="mt-3">
                    <HorizontalBarChart points={horizontalPoints} formatValue={fmtMin} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Daily Activity Trend</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Tracked minutes per day over the range</p>
                  <div className="mt-3">
                    <LineChart points={dailyPoints} formatValue={fmtMin} />
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Activity</th>
                    <th className="px-4 py-3 text-right font-medium">Sessions</th>
                    <th className="px-4 py-3 text-right font-medium">Total Time</th>
                    <th className="px-4 py-3 text-right font-medium">Average</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.byActivity.map((a) => (
                    <tr key={a.name} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <span className="inline-flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <ActivityIcon icon={a.icon} size={16} />
                          </span>
                          {a.name}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700">{a.count}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        {formatDuration(a.seconds)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700">
                        {formatDuration(a.count > 0 ? Math.round(a.seconds / a.count) : 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>

      {/* ---- Activity History ---- */}
      <section ref={historyRef} className="mt-8" aria-label="Activity history">
        <h2 className="text-lg font-semibold text-slate-900">Activity History</h2>
        <p className="mt-0.5 text-sm text-slate-500">All your past activities — newest first.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Input
            type="search"
            value={histSearchInput}
            onChange={(e) => setHistSearchInput(e.target.value)}
            placeholder="Search by activity name…"
            aria-label="Search activity history"
            className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 sm:flex-none"
          />
          <Select
            value={histActivityId}
            onChange={(e) => {
              setHistActivityId(e.target.value);
              setHistPage(1);
            }}
            aria-label="Filter by activity"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">All activities</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <DatePicker
            value={histFrom}
            max={dhakaTodayIso()}
            onChange={(e) => {
              setHistFrom(e.target.value);
              setHistPage(1);
            }}
            aria-label="History from date"
            className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700"
          />
          <span className="text-sm text-slate-400">to</span>
          <DatePicker
            value={histTo}
            max={dhakaTodayIso()}
            onChange={(e) => {
              setHistTo(e.target.value);
              setHistPage(1);
            }}
            aria-label="History to date"
            className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700"
          />
          {histFrom > histTo && (
            <span className="text-xs font-medium text-red-600">From date is after To date.</span>
          )}
        </div>

        {histError ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            History unavailable right now ({histError}).
          </p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Activity Name</th>
                    <th className="px-4 py-3 font-medium">Start Time</th>
                    <th className="px-4 py-3 font-medium">End Time</th>
                    <th className="px-4 py-3 text-right font-medium">Duration</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {histLoading && histSessions.length === 0 ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td colSpan={5} className="px-4 py-3">
                          <div className="h-4 animate-pulse rounded bg-slate-100" />
                        </td>
                      </tr>
                    ))
                  ) : histSessions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        No activities match these filters. Try widening the date range or clearing the search.
                      </td>
                    </tr>
                  ) : (
                    histSessions.map((s) => (
                      <tr key={s.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                              <ActivityIcon icon={s.icon} size={16} />
                            </span>
                            {s.activityName}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{formatDhakaDateTime(s.startTime)}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {s.endTime ? formatDhakaDateTime(s.endTime) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-800">
                          {s.status === 'active'
                            ? formatClock(Math.max(0, Math.floor((nowMs - new Date(s.startTime).getTime()) / 1000)))
                            : formatDuration(s.durationSeconds)}
                        </td>
                        <td className="px-4 py-3">{statusPill(s.status)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
              <span>
                {histPagination.total === 0
                  ? 'No activities'
                  : `Showing ${(histPagination.page - 1) * histPagination.pageSize + 1}–${Math.min(
                      histPagination.page * histPagination.pageSize,
                      histPagination.total,
                    )} of ${histPagination.total} activities`}
              </span>
              <span className="flex items-center gap-2">
                <UiSdkButton variant="unstyled" size="unstyled"
                  onClick={() => setHistPage((p) => Math.max(1, p - 1))}
                  disabled={histPage <= 1 || histLoading}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Previous
                </UiSdkButton>
                <span>
                  Page {histPagination.page} of {Math.max(histPagination.totalPages, 1)}
                </span>
                <UiSdkButton variant="unstyled" size="unstyled"
                  onClick={() => setHistPage((p) => Math.min(histPagination.totalPages, p + 1))}
                  disabled={histPage >= histPagination.totalPages || histLoading}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Next
                </UiSdkButton>
              </span>
            </div>
          </>
        )}
        <p className="mt-6 text-xs text-slate-400">
          Tracked time is extra-task time against a 1-hour daily budget — an advisor may take less or more, and
          over 1 hour the percentage goes above 100%. The full shift is not tracked here. If an entry has the
          wrong times, or you missed an activity, request a time correction above — the Team Leader reviews it, and
          nothing changes until it is approved.
        </p>
      </section>

      {/* ---- My Correction Requests ---- */}
      <section className="mt-8" aria-label="My correction requests">
        <h2 className="text-lg font-semibold text-slate-900">My Correction Requests</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Time corrections you asked the Team Leader to review — newest first.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Select
            value={reconStatusFilter}
            onChange={(e) => {
              setReconStatusFilter(e.target.value);
              setReconPage(1);
            }}
            aria-label="Filter correction requests by status"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </Select>
          <span className="text-sm text-slate-500">
            {reconPagination.total === 0 ? 'No requests' : `${reconPagination.total} request(s)`}
          </span>
        </div>

        {reconError ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Correction requests unavailable right now ({reconError}).
          </p>
        ) : (
          <>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Activity</th>
                    <th className="px-4 py-3 font-medium">Original</th>
                    <th className="px-4 py-3 font-medium">Requested</th>
                    <th className="px-4 py-3 font-medium">Reason</th>
                    <th className="px-4 py-3 font-medium">Submitted</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Team Leader&apos;s Response</th>
                  </tr>
                </thead>
                <tbody>
                  {reconLoading && myRecon.length === 0 ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td colSpan={7} className="px-4 py-3">
                          <div className="h-4 animate-pulse rounded bg-slate-100" />
                        </td>
                      </tr>
                    ))
                  ) : myRecon.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                        No correction requests yet. Use &ldquo;Request Time Correction&rdquo; above if an entry
                        has the wrong times or you missed an activity.
                      </td>
                    </tr>
                  ) : (
                    myRecon.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                              <ActivityIcon icon={r.icon} size={16} />
                            </span>
                            {r.activityName}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {r.originalSession ? (
                            <>
                              {formatDhakaDateTime(r.originalSession.startTime)}
                              <br />
                              <span className="text-slate-400">to</span>{' '}
                              {r.originalSession.endTime ? formatDhakaDateTime(r.originalSession.endTime) : '—'}
                            </>
                          ) : (
                            <span className="text-slate-500">Missed activity</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {formatDhakaDateTime(r.requestedStart)}
                          <br />
                          <span className="text-slate-400">to</span> {formatDhakaDateTime(r.requestedEnd)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {r.reason}
                          {r.remarks && <div className="mt-0.5 text-xs text-slate-400">{r.remarks}</div>}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{formatDhakaDateTime(r.createdAt)}</td>
                        <td className="px-4 py-3">{reconStatusPill(r.status)}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {r.status === 'pending'
                            ? 'Awaiting review'
                            : r.reviewRemarks || (r.status === 'approved' ? 'Approved' : '—')}
                          {r.reviewedAt && (
                            <div className="mt-0.5 text-xs text-slate-400">{formatDhakaDateTime(r.reviewedAt)}</div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
              <span>
                {reconPagination.total === 0
                  ? 'No requests'
                  : `Showing ${(reconPagination.page - 1) * reconPagination.pageSize + 1}–${Math.min(
                      reconPagination.page * reconPagination.pageSize,
                      reconPagination.total,
                    )} of ${reconPagination.total} requests`}
              </span>
              <span className="flex items-center gap-2">
                <UiSdkButton variant="unstyled" size="unstyled"
                  onClick={() => setReconPage((p) => Math.max(1, p - 1))}
                  disabled={reconPage <= 1 || reconLoading}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Previous
                </UiSdkButton>
                <span>
                  Page {reconPagination.page} of {Math.max(reconPagination.totalPages, 1)}
                </span>
                <UiSdkButton variant="unstyled" size="unstyled"
                  onClick={() => setReconPage((p) => Math.min(reconPagination.totalPages, p + 1))}
                  disabled={reconPage >= reconPagination.totalPages || reconLoading}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Next
                </UiSdkButton>
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
