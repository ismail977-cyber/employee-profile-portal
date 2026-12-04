// Activity Reports — filterable activity history with summary KPIs,
// breakdowns, CSV export and print. Advisors see only their own records;
// Team Leader / QA see all advisors. Viewers see a role notice.
// No shift filter exists (no roster/shift data in the portal).
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconUsers } from '@/components/KpiCard';
import ActivityIcon from '@/components/ActivityIcon';
import { HorizontalBarChart } from '@/components/charts';
import {
  ACTIVITY_CHART_COLORS,
  addDaysIso,
  dhakaTodayIso,
  formatDhakaDate,
  formatDhakaDateTime,
  formatDhakaTime,
  formatDuration,
  type ActivityCategoryDto,
  type ActivityReportDto,
  type ActivityReportRowDto,
} from '@/lib/activity-format';
import type { Employee, EmployeesResponse } from '@/lib/types';

type RangeId = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom';

// Activity data fetches time out after 15s: a hung request shows a clear
// on-screen message instead of spinning forever.
const FETCH_TIMEOUT_MS = 15000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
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

function reconPill(status: string) {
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
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
      None
    </span>
  );
}

export default function ActivityReportsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const canViewTeam = role === 'team-leader' || role === 'qa';
  const canView = isAdvisor || canViewTeam;
  const employeeName = session?.user?.name || session?.user?.email || '';

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // Ticking clock for the header.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // ---- Filters ----
  const [range, setRange] = useState<RangeId>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [activityId, setActivityId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reconFilter, setReconFilter] = useState('');
  const [advisorFilter, setAdvisorFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [page, setPage] = useState(1);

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

  const rangeLabel = useMemo(() => {
    if (range === 'custom') return `${rangeWindow.from} to ${rangeWindow.to}`;
    const t = dhakaTodayIso();
    if (range === 'today') return `Today, ${formatDhakaDate(t)}`;
    if (range === 'yesterday') return `Yesterday, ${formatDhakaDate(addDaysIso(t, -1))}`;
    if (range === '7d') return 'Last 7 days';
    if (range === '30d') return 'Last 30 days';
    if (range === 'month') return `This month (from ${formatDhakaDate(t.slice(0, 8) + '01')})`;
    return '';
  }, [range, rangeWindow]);

  // ---- Lookups for the filter dropdowns ----
  const [categories, setCategories] = useState<ActivityCategoryDto[]>([]);
  const [roster, setRoster] = useState<Employee[]>([]);

  const loadLookups = useCallback(async () => {
    try {
      const json = await api<{ data: ActivityCategoryDto[] }>('/api/activity/categories');
      setCategories(json.data);
    } catch {
      setCategories([]);
    }
    if (canViewTeam) {
      try {
        const json = await api<EmployeesResponse>('/api/employees?page=1&pageSize=200');
        setRoster(json.data || []);
      } catch {
        setRoster([]);
      }
    }
  }, [canViewTeam]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadLookups();
  }, [sessionStatus, canView, loadLookups]);

  const teams = useMemo(
    () => [...new Set(roster.map((e) => e.teamName).filter(Boolean))].sort(),
    [roster],
  );

  // ---- Report data ----
  const [report, setReport] = useState<ActivityReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const loadReport = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        from: rangeWindow.from,
        to: rangeWindow.to,
        page: String(page),
        pageSize: '25',
      });
      if (activityId) qs.set('activityId', activityId);
      if (statusFilter) qs.set('status', statusFilter);
      if (reconFilter) qs.set('reconciliationStatus', reconFilter);
      if (canViewTeam) {
        if (advisorFilter) qs.set('advisorId', advisorFilter);
        if (teamFilter) qs.set('team', teamFilter);
      }
      const json = await api<{ data: ActivityReportDto }>(`/api/activity/reports?${qs.toString()}`);
      if (requestId.current !== id) return;
      setReport(json.data);
      setError('');
    } catch (e) {
      if (requestId.current !== id) return;
      setError(e instanceof Error ? e.message : 'Could not load the report.');
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, [rangeWindow, activityId, statusFilter, reconFilter, advisorFilter, teamFilter, page, canViewTeam]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadReport();
  }, [sessionStatus, canView, loadReport]);

  // Any filter change restarts from page 1.
  const onFilterChange = useCallback(() => setPage(1), []);

  // ---- CSV export + print ----
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const exportCsv = useCallback(async () => {
    setExporting(true);
    setExportError('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const qs = new URLSearchParams({ from: rangeWindow.from, to: rangeWindow.to });
      if (activityId) qs.set('activityId', activityId);
      if (statusFilter) qs.set('status', statusFilter);
      if (reconFilter) qs.set('reconciliationStatus', reconFilter);
      if (canViewTeam) {
        if (advisorFilter) qs.set('advisorId', advisorFilter);
        if (teamFilter) qs.set('team', teamFilter);
      }
      const res = await fetch(`/api/activity/reports/export?${qs.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error((json && json.error) || `Export failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match
        ? match[1]
        : `activity-report-${rangeWindow.from}-to-${rangeWindow.to}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setExportError('Export took too long — please try Export CSV again.');
      } else {
        setExportError(e instanceof Error ? e.message : 'Export failed.');
      }
    } finally {
      clearTimeout(timeout);
      setExporting(false);
    }
  }, [rangeWindow, activityId, statusFilter, reconFilter, advisorFilter, teamFilter, canViewTeam]);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {isAdvisor ? 'My Activity Reports' : 'All Advisor Activity Reports'}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {isAdvisor ? 'Your tracked activities' : 'Every advisor’s tracked activities'} · Live data from
          Supabase
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {employeeName}
          {role === 'team-leader' && (
            <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
              Team Leader
            </span>
          )}
          {role === 'qa' && (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              QA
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

  if (sessionStatus === 'loading') {
    return (
      <div className="mt-8 space-y-3">
        <p className="sr-only">Checking sign-in…</p>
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
            The Activity Tracker is for advisors, the Team Leader and QA. Viewer accounts can only see Lead
            Analytics Performance.
          </p>
        </div>
      </div>
    );
  }

  const summary = report?.summary ?? null;
  const rows: ActivityReportRowDto[] = report?.rows ?? [];
  const pagination = report?.pagination;
  const total = pagination?.total ?? 0;
  const fromRow = total === 0 ? 0 : (pagination!.page - 1) * pagination!.pageSize + 1;
  const toRow = total === 0 ? 0 : Math.min(total, pagination!.page * pagination!.pageSize);

  return (
    <div>
      {header}

      {/* Filters */}
      <div className="no-print mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date range">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              onClick={() => {
                setRange(r.id);
                if (r.id === 'custom') {
                  const t = dhakaTodayIso();
                  setCustomFrom(addDaysIso(t, -6));
                  setCustomTo(t);
                }
                onFilterChange();
              }}
              className={
                range === r.id
                  ? 'rounded-full bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white'
                  : 'rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50'
              }
            >
              {r.label}
            </button>
          ))}
        </div>

        {range === 'custom' && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              From
              <input
                type="date"
                value={customFrom}
                onChange={(e) => {
                  setCustomFrom(e.target.value);
                  onFilterChange();
                }}
                aria-label="Custom range start date"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              To
              <input
                type="date"
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                  onFilterChange();
                }}
                aria-label="Custom range end date"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </label>
            {customFrom && customTo && customFrom > customTo && (
              <span className="text-sm font-medium text-red-700">From date must be on or before To date.</span>
            )}
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {canViewTeam && (
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Advisor</span>
              <select
                value={advisorFilter}
                onChange={(e) => {
                  setAdvisorFilter(e.target.value);
                  onFilterChange();
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
              >
                <option value="">All advisors</option>
                {roster.map((e) => (
                  <option key={e.employeeId} value={e.employeeId}>
                    {e.employeeName} ({e.employeeId})
                  </option>
                ))}
              </select>
            </label>
          )}
          {canViewTeam && (
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Team</span>
              <select
                value={teamFilter}
                onChange={(e) => {
                  setTeamFilter(e.target.value);
                  onFilterChange();
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
              >
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Activity</span>
            <select
              value={activityId}
              onChange={(e) => {
                setActivityId(e.target.value);
                onFilterChange();
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">All activities</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Status</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                onFilterChange();
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="force_stopped">Stopped by TL</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Reconciliation</span>
            <select
              value={reconFilter}
              onChange={(e) => {
                setReconFilter(e.target.value);
                onFilterChange();
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">All</option>
              <option value="none">None</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            onClick={exportCsv}
            disabled={exporting || loading}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
          <button
            onClick={() => window.print()}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Print
          </button>
          <span className="text-sm text-slate-500">{rangeLabel}</span>
        </div>
        {exportError && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-700">
            Export failed: {exportError}
          </p>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Summary KPI cards */}
      {loading && !report ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {['Total tracked time', 'Activities completed', 'Avg duration', 'Longest activity', 'Shortest activity'].map(
            (label) => (
              <div key={label} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="h-3 w-24 rounded bg-slate-200" />
                <div className="mt-3 h-6 w-16 rounded bg-slate-200" />
              </div>
            ),
          )}
        </div>
      ) : (
        summary && (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard
              label="Total tracked time"
              value={formatDuration(summary.totalSeconds)}
              icon={<IconClock />}
              iconClass="bg-brand-50 text-brand-700"
              rows={[
                { label: 'Activities', value: String(summary.totalCount) },
                { label: 'Range', value: rangeLabel },
              ]}
              info="Total tracked time in the selected range and filters, across all matching activities."
            />
            <KpiCard
              label="Activities completed"
              value={String(summary.completedCount)}
              icon={<IconCheck />}
              iconClass="bg-brand-50 text-brand-700"
              rows={[
                { label: 'Total activities', value: String(summary.totalCount) },
                { label: 'Still active', value: String(summary.totalCount - summary.completedCount) },
              ]}
              info="Ended activities (completed or stopped by the Team Leader) in the selected range and filters."
            />
            <KpiCard
              label="Avg duration"
              value={formatDuration(summary.avgSeconds)}
              icon={<IconCalendar />}
              iconClass="bg-brand-50 text-brand-700"
              rows={[{ label: 'Over completed', value: `${summary.completedCount} activities` }]}
              info="Average duration of ended activities in the selected range and filters."
            />
            <KpiCard
              label="Longest activity"
              value={formatDuration(summary.longestSeconds)}
              icon={<IconAlert />}
              iconClass="bg-brand-50 text-brand-700"
              rows={[{ label: 'Over completed', value: `${summary.completedCount} activities` }]}
              info="Longest single ended activity in the selected range and filters."
            />
            <KpiCard
              label="Shortest activity"
              value={formatDuration(summary.shortestSeconds)}
              icon={<IconUsers />}
              iconClass="bg-brand-50 text-brand-700"
              rows={[{ label: 'Over completed', value: `${summary.completedCount} activities` }]}
              info="Shortest single ended activity in the selected range and filters. Zero when nothing is completed yet."
            />
          </div>
        )
      )}

      {/* Breakdowns */}
      {summary && summary.byActivity.length > 0 && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Time by activity</h2>
            <p className="text-xs text-slate-500">Full filtered set, not just this page.</p>
            <div className="mt-3">
              <HorizontalBarChart
                points={summary.byActivity.map((a, i) => ({
                  label: a.name,
                  value: a.seconds,
                  color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
                }))}
                formatValue={(v) => formatDuration(v)}
              />
            </div>
          </div>
          {canViewTeam && summary.byAdvisor.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">Time by advisor</h2>
              <p className="text-xs text-slate-500">Full filtered set, not just this page.</p>
              <div className="mt-3">
                <HorizontalBarChart
                  points={summary.byAdvisor.slice(0, 10).map((a, i) => ({
                    label: a.name,
                    value: a.seconds,
                    color: ACTIVITY_CHART_COLORS[i % ACTIVITY_CHART_COLORS.length],
                  }))}
                  formatValue={(v) => formatDuration(v)}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Data table */}
      <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-center text-sm text-slate-500">Loading report…</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No activities match these filters.</p>
        ) : (
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Advisor Name</th>
                <th className="px-4 py-3">Employee ID</th>
                <th className="px-4 py-3">Activity Name</th>
                <th className="px-4 py-3">Start</th>
                <th className="px-4 py-3">End</th>
                <th className="px-4 py-3">Total Duration</th>
                <th className="px-4 py-3">Activity Status</th>
                <th className="px-4 py-3">Reconciliation Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{formatDhakaDate(r.date)}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{r.advisorName}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{r.employeeId}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="inline-flex items-center gap-2 text-slate-700">
                      <ActivityIcon icon={r.icon} size={16} />
                      {r.activityName}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {formatDhakaDateTime(r.startTime)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {r.endTime ? formatDhakaDateTime(r.endTime) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                    {r.status === 'active' ? `${formatDuration(r.durationSeconds)} (running)` : formatDuration(r.durationSeconds)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{statusPill(r.status)}</td>
                  <td className="whitespace-nowrap px-4 py-3">{reconPill(r.reconciliationStatus)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {pagination && total > 0 && (
        <div className="no-print mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">
            Showing {fromRow}–{toRow} of {total} activities · Page {pagination.page} of {pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={pagination.page <= 1 || loading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={pagination.page >= pagination.totalPages || loading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
