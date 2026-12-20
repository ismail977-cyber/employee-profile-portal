'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { formatDate, type AdvisorStatRow, type AdvisorStatsResponse, type DashboardResponse } from '@/lib/types';
import KpiCard, {
  IconAlert,
  IconCalendar,
  IconCheck,
  IconClock,
  IconPercent,
  IconPhone,
  IconUsers,
} from '@/components/KpiCard';
import { BarChart, DonutChart, LineChart, shortDate } from '@/components/charts';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

type SortKey =
  | 'total'
  | 'purchased'
  | 'conversionRate'
  | 'contactRate'
  | 'pending'
  | 'overdue'
  | 'dueToday'
  | 'notCalled';

const COLUMNS: { key: SortKey | 'advisorName'; label: string; numeric?: boolean }[] = [
  { key: 'advisorName', label: 'Advisor' },
  { key: 'total', label: 'Total Leads', numeric: true },
  { key: 'purchased', label: 'Purchased', numeric: true },
  { key: 'conversionRate', label: 'Conversion', numeric: true },
  { key: 'contactRate', label: 'Contact Rate', numeric: true },
  { key: 'pending', label: 'Pending', numeric: true },
  { key: 'overdue', label: 'Overdue', numeric: true },
  { key: 'dueToday', label: 'Due Today', numeric: true },
  { key: 'notCalled', label: 'Not Called', numeric: true },
];

const STATUS_COLORS: Record<string, string> = {
  Purchased: '#10b981',
  Pending: '#f59e0b',
  Interested: '#3b82f6',
  'Highly Interested': '#8b5cf6',
  'Payment Pending': '#06b6d4',
  'Not Interested': '#ef4444',
  Busy: '#94a3b8',
  'Not Set': '#cbd5e1',
};

const STATUS_ORDER = [
  'Purchased',
  'Pending',
  'Interested',
  'Highly Interested',
  'Payment Pending',
  'Not Interested',
  'Busy',
  'Not Set',
];

type DashRange = 'today' | '7d' | '30d' | 'month' | 'custom';

function isoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Add N days to a yyyy-MM-dd string (UTC math, no DST surprises).
function addDaysIso(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

function fmtConv(v: number | null): string {
  return v === null ? '—' : `${v}%`;
}

export default function AnalyticsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [stats, setStats] = useState<AdvisorStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('total');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Sales Analytics Dashboard (premium KPI cards + charts) — moved here
  // from /leads. All figures are real sheet data; nothing is fabricated.
  const [dash, setDash] = useState<DashboardResponse | null>(null);
  const [dashError, setDashError] = useState('');
  const [dashLoading, setDashLoading] = useState(false);
  const dashRequestId = useRef(0);
  const [range, setRange] = useState<DashRange>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const load = useCallback(async (bypassCache: boolean) => {
    if (bypassCache) clearClientFetchCache();
    if (bypassCache) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await clientFetch('/api/advisor-stats');
      const json = (await res.json()) as AdvisorStatsResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || `Sync failed (HTTP ${res.status}).`);
      setStats(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load analytics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Date-range window for the dashboard charts and comparisons.
  const rangeWindow = useMemo(() => {
    const todayIso = isoLocal(new Date());
    if (range === 'today') return { from: todayIso, to: todayIso };
    if (range === '30d') return { from: addDaysIso(todayIso, -29), to: todayIso };
    if (range === 'month') return { from: todayIso.slice(0, 8) + '01', to: todayIso };
    if (
      range === 'custom' &&
      /^\d{4}-\d{2}-\d{2}$/.test(customFrom) &&
      /^\d{4}-\d{2}-\d{2}$/.test(customTo) &&
      customFrom <= customTo
    ) {
      return { from: customFrom, to: customTo };
    }
    return { from: addDaysIso(todayIso, -6), to: todayIso };
  }, [range, customFrom, customTo]);

  const rangeLabel =
    range === 'today'
      ? 'vs Yesterday'
      : range === '7d'
        ? 'vs Previous 7 Days'
        : range === '30d'
          ? 'vs Previous 30 Days'
          : range === 'month'
            ? 'vs Previous Month'
            : 'vs Previous Period';

  // Sales Analytics Dashboard data. All figures are real sheet data;
  // nothing is fabricated. Period metrics are cohort-based: a period's
  // purchases = leads submitted in that period and now Purchased.
  // The request-id guard means a slower older fetch never overwrites
  // newer results, and dashLoading drives the "Updating analytics…"
  // indicator so the previous range's numbers are never mistaken for
  // fresh ones.
  const loadDashboard = useCallback(async () => {
    const requestId = ++dashRequestId.current;
    setDashLoading(true);
    try {
      const qs = new URLSearchParams({ dateFrom: rangeWindow.from, dateTo: rangeWindow.to });
      const res = await clientFetch(`/api/dashboard?${qs.toString()}`);
      const json = (await res.json()) as DashboardResponse;
      if (requestId !== dashRequestId.current) return; // a newer request is already in flight
      if (!res.ok || !json.ok) throw new Error(json.error || `Dashboard sync failed (HTTP ${res.status}).`);
      setDash(json);
      setDashError('');
    } catch (e) {
      if (requestId !== dashRequestId.current) return;
      setDashError(e instanceof Error ? e.message : 'Could not load analytics.');
    } finally {
      if (requestId === dashRequestId.current) setDashLoading(false);
    }
  }, [rangeWindow]);

  useEffect(() => {
    if (sessionStatus === 'authenticated') {
      load(false);
      loadDashboard();
    }
  }, [load, loadDashboard, sessionStatus]);

  // Auto-refresh every 5 minutes, like the leads page.
  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const t = setInterval(() => {
      load(true);
      loadDashboard();
    }, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [load, loadDashboard, sessionStatus]);

  // Reload dashboard figures when the date-range filter changes.
  useEffect(() => {
    if (sessionStatus === 'authenticated') loadDashboard();
  }, [loadDashboard, sessionStatus]);

  const rows = useMemo(() => {
    const list = (stats?.rows || []).slice();
    list.sort((a, b) => {
      const av = a[sortKey] as number;
      const bv = b[sortKey] as number;
      return sortDir === 'desc' ? bv - av : av - bv;
    });
    return list;
  }, [stats, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }

  // Dashboard-derived values for the premium KPI cards. All real data.
  // Range-vs-previous-range changes, so the Pending / Not Called trend
  // chips follow the selected date range instead of always saying
  // "vs Previous Week".
  const pendingRangeChange = dash ? pctChange(dash.range.pendingNew, dash.prevRange.pendingNew) : null;
  const notCalledRangeChange = dash ? pctChange(dash.range.notCalledNew, dash.prevRange.notCalledNew) : null;
  const pendingAlert =
    dash && dash.prevWeek.pendingNew > 0 && dash.thisWeek.pendingNew > dash.prevWeek.pendingNew * 1.25
      ? {
          text: `New pending leads are up sharply vs last week (${dash.thisWeek.pendingNew} vs ${dash.prevWeek.pendingNew}).`,
          tone: 'amber' as const,
        }
      : null;
  const notCalledAlert =
    dash && dash.prevWeek.notCalledNew > 0 && dash.thisWeek.notCalledNew > dash.prevWeek.notCalledNew * 1.25
      ? {
          text: `Uncalled leads are accumulating — ${dash.thisWeek.notCalledNew} new uncalled this week vs ${dash.prevWeek.notCalledNew} last week.`,
          tone: 'amber' as const,
        }
      : null;
  const overdueAlert =
    dash && dash.totals.overduePct >= 20
      ? {
          text: `Critical: ${dash.totals.overduePct}% of all leads are overdue and need immediate follow-up.`,
          tone: 'red' as const,
        }
      : null;
  // For the "Today" range a single-day chart is meaningless, so the
  // analytics charts show the last 7 days instead.
  const chartSeries = dash ? (range === 'today' ? dash.series7 : dash.series) : [];
  // The KPI sparklines follow the same rule, and their caption names the
  // range they actually cover.
  const sparkSeries = chartSeries;
  const sparkCaption = dash
    ? range === 'today'
      ? 'Last 7 days'
      : `${formatDate(dash.dateFrom)} – ${formatDate(dash.dateTo)}`
    : 'Last 7 days';
  const donutSegments = dash
    ? STATUS_ORDER.filter((s) => (dash.byStatus[s] ?? 0) > 0).map((s) => ({
        label: s,
        value: dash.byStatus[s],
        color: STATUS_COLORS[s],
      }))
    : [];

  if (sessionStatus !== 'authenticated') {
    return (
      <p className="mt-16 text-center text-sm text-slate-500">
        {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
      </p>
    );
  }

  const totals = stats?.totals;
  const isTeamLeader = role === 'team-leader';
  // Viewers (any @10minuteschool.com account) and reviewer accounts see the
  // same full-team analytics as the Team Leader, read-only — never the
  // advisor view.
  const canSeeTeam = role === 'team-leader' || role === 'viewer' || isReviewerRole(role);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {canSeeTeam ? 'Team Analytics' : 'My Performance'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {canSeeTeam
              ? 'Advisor-wise lead performance · Live data from Supabase'
              : 'Your lead performance · Live data from Supabase'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-700">{session.user?.email}</span>{' '}
            {isTeamLeader && (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                Team Leader
              </span>
            )}
            {role === 'viewer' && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                Viewer
              </span>
            )}
            {isReviewerRole(role) && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                {roleLabel(role)}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {stats?.lastSyncedAt && (
            <span className="text-xs text-slate-500">
              Last synced: {new Date(stats.lastSyncedAt).toLocaleString('en-GB')}
            </span>
          )}
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => {
              load(true);
              loadDashboard();
            }}
            disabled={refreshing}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </UiSdkButton>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Sync error: {error} Please try Refresh again.
        </div>
      )}

      {/* ---- Sales Analytics Dashboard (premium KPI cards + charts) ---- */}
      {dash ? (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Date range</span>
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'month', label: 'This Month' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <UiSdkButton variant="unstyled" size="unstyled"
                key={opt.id}
                onClick={() => {
                  // Picking Custom with empty dates used to silently fall back
                  // to Last 7 Days. Pre-fill the last 7 days so the range is
                  // always a real, visible range the user can then adjust.
                  if (opt.id === 'custom' && (!customFrom || !customTo)) {
                    const t = isoLocal(new Date());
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
                  max={isoLocal(new Date())}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="Custom range start date"
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
                />
                <span className="text-sm text-slate-400">to</span>
                <DatePicker
                  value={customTo}
                  max={isoLocal(new Date())}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="Custom range end date"
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
                />
                {customFrom && customTo && customFrom > customTo && (
                  <span className="text-xs font-medium text-red-600">
                    From date is after To date — no data can match. Please swap the dates.
                  </span>
                )}
                {(!customFrom || !customTo) && (
                  <span className="text-xs font-medium text-amber-600">
                    Pick a start and end date — showing Last 7 Days until then.
                  </span>
                )}
              </span>
            )}
            <span className="ml-auto flex items-center gap-3 text-xs text-slate-400">
              {dashLoading && (
                <span className="inline-flex items-center gap-1.5 font-medium text-brand-700">
                  <span
                    className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600"
                    aria-hidden
                  />
                  Updating analytics…
                </span>
              )}
              <span>
                {range === 'today'
                  ? formatDate(dash.dateFrom)
                  : `${formatDate(dash.dateFrom)} – ${formatDate(dash.dateTo)}`}
              </span>
            </span>
          </div>

          <div className={dashLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="Total Leads"
                value={String(dash.range.newLeads)}
                icon={<IconUsers />}
                iconClass="bg-brand-50 text-brand-600"
                rows={[
                  { label: 'All-time total', value: String(dash.totals.total) },
                  { label: 'New today', value: `+${dash.today.newLeads}` },
                  { label: 'This week', value: `+${dash.thisWeek.newLeads}` },
                ]}
                trend={{
                  pct: dash.rangeChange.newLeads,
                  label: rangeLabel,
                  good: dash.rangeChange.newLeads === null ? null : dash.rangeChange.newLeads > 0,
                }}
                sparkline={sparkSeries.map((d) => d.newLeads)}
                sparklineCaption={sparkCaption}
                info="New leads submitted in the selected date range. The all-time total is shown below; new today / this week count leads by their submission date. The trend compares new leads in the selected range with the previous equal-length range."
              />
              <KpiCard
                label="Purchased"
                value={String(dash.range.purchased)}
                icon={<IconCheck />}
                iconClass="bg-emerald-50 text-emerald-600"
                rows={[
                  { label: 'All-time purchased', value: String(dash.totals.purchased) },
                  { label: 'Purchased today', value: `+${dash.today.purchased}` },
                  { label: 'This week', value: `+${dash.thisWeek.purchased}` },
                ]}
                trend={{
                  pct: dash.rangeChange.purchased,
                  label: rangeLabel,
                  good: dash.rangeChange.purchased === null ? null : dash.rangeChange.purchased > 0,
                }}
                sparkline={sparkSeries.map((d) => d.purchased)}
                sparklineCaption={sparkCaption}
                info="Leads submitted in the selected range and now Purchased. The all-time purchased count is shown below; today / this week count leads submitted in that period and now Purchased — the sheet records no purchase date, so this is cohort-based, not a purchase-date count."
              />
              <KpiCard
                label="Pending"
                value={String(dash.range.pendingNew)}
                icon={<IconClock />}
                iconClass="bg-amber-50 text-amber-600"
                rows={[
                  { label: 'All-time pending', value: String(dash.totals.pending) },
                  { label: 'New today', value: `+${dash.today.pendingNew}` },
                  { label: 'New this week', value: `+${dash.thisWeek.pendingNew}` },
                ]}
                trend={{
                  pct: pendingRangeChange,
                  label: rangeLabel,
                  good: pendingRangeChange === null ? null : pendingRangeChange < 0,
                }}
                alert={pendingAlert}
                info="Leads submitted in the selected range whose current status is Pending — not yet purchased or completed. The trend compares newly submitted pending leads in the range with the previous equal-length range; a decrease is good."
              />
              <KpiCard
                label="Overdue"
                value={String(dash.totals.overdue)}
                icon={<IconAlert />}
                iconClass="bg-red-50 text-red-600"
                rows={[
                  { label: 'Share of total', value: `${dash.totals.overduePct}%` },
                  { label: "From this week's intake", value: String(dash.overdueDetail.fromThisWeek) },
                  { label: 'Due today', value: String(dash.dueTodayDetail.dueToday) },
                ]}
                trend={{
                  pct: null,
                  label: 'Overdue trend',
                  good: null,
                  unavailable: true,
                  unavailableText: 'Historical data unavailable',
                }}
                alert={overdueAlert}
                info="Leads past their 5-day follow-up deadline and not Purchased or Not Interested. The sheet keeps no daily snapshots, so no historical overdue trend can be reconstructed — it is shown as unavailable instead of guessed."
              />
              <KpiCard
                label="Due Today"
                value={String(dash.dueTodayDetail.dueToday)}
                icon={<IconCalendar />}
                iconClass="bg-blue-50 text-blue-600"
                rows={[
                  { label: 'Followed up', value: String(dash.dueTodayDetail.actioned) },
                  { label: 'Remaining', value: String(dash.dueTodayDetail.remaining) },
                ]}
                progress={{
                  pct: dash.dueTodayDetail.completionPct,
                  label: `${dash.dueTodayDetail.completionPct}% followed up`,
                }}
                info="Leads whose 5-day follow-up deadline is today and that are not Purchased or Not Interested. Followed up means the calling status shows a call was made; the sheet records no call date, so this uses the current calling status."
              />
              <KpiCard
                label="Not Called"
                value={String(dash.range.notCalledNew)}
                icon={<IconPhone />}
                iconClass="bg-slate-100 text-slate-600"
                rows={[
                  { label: 'All-time not called', value: String(dash.totals.notCalled) },
                  { label: 'New today', value: `+${dash.today.notCalledNew}` },
                  { label: 'New this week', value: `+${dash.thisWeek.notCalledNew}` },
                ]}
                trend={{
                  pct: notCalledRangeChange,
                  label: rangeLabel,
                  good: notCalledRangeChange === null ? null : notCalledRangeChange < 0,
                }}
                alert={notCalledAlert}
                info="Leads submitted in the selected range that have never been called (calling status Not Called or Not Set). The trend compares newly submitted uncalled leads in the range with the previous equal-length range; a decrease is good."
              />
              <KpiCard
                label="Conversion Rate"
                value={fmtConv(dash.range.conversion)}
                icon={<IconPercent />}
                iconClass="bg-violet-50 text-violet-600"
                rows={[
                  { label: 'All time', value: `${dash.totals.conversionRate}%` },
                  { label: 'Today', value: fmtConv(dash.today.conversion) },
                  { label: 'This week', value: fmtConv(dash.thisWeek.conversion) },
                ]}
                trend={{
                  pct: dash.rangeChange.conversionPts,
                  unit: 'pts',
                  label: rangeLabel,
                  good: dash.rangeChange.conversionPts === null ? null : dash.rangeChange.conversionPts > 0,
                }}
                sparkline={sparkSeries.map((d) => d.conversion)}
                sparklineCaption={sparkCaption}
                info="Purchased ÷ new leads in the selected range × 100. Today / this week use leads submitted in that period and now Purchased. The trend is a percentage-POINT difference vs the previous equal-length period."
              />
            </div>

            <section className="mt-8">
              <h2 className="text-lg font-semibold text-slate-900">Sales Analytics</h2>
              <p className="mt-1 text-sm text-slate-500">
                {range === 'today'
                  ? 'Daily trend for the last 7 days — today is the final point.'
                  : `Daily trend for ${formatDate(dash.dateFrom)} – ${formatDate(dash.dateTo)}.`}{' '}
                All figures are real sheet data.
              </p>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Lead Acquisition Trend</h3>
                  <p className="mt-0.5 text-xs text-slate-500">New leads submitted per day</p>
                  <div className="mt-3">
                    <LineChart points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.newLeads }))} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Purchase Performance</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Purchases per day (cohort: leads submitted that day, now Purchased)</p>
                  <div className="mt-3">
                    <BarChart points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.purchased }))} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Lead Status Distribution</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Current status of all leads</p>
                  <div className="mt-3">
                    <DonutChart segments={donutSegments} />
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Conversion Performance</h3>
                  <p className="mt-0.5 text-xs text-slate-500">Daily conversion rate (cohort-based)</p>
                  <div className="mt-3">
                    <LineChart
                      points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.conversion }))}
                      suffix="%"
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : dashError ? (
        <p className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Premium analytics unavailable right now ({dashError}). The advisor table below still works.
        </p>
      ) : null}

      {loading ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading analytics…</p>
      ) : rows.length === 0 ? (
        <p className="mt-8 text-center text-sm text-slate-500">No leads yet for this view.</p>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate-500">
            {canSeeTeam
              ? `${rows.length} advisors · Click an advisor name for individual lead performance · Click a column to sort`
              : 'Your performance across all your leads'}
            {totals ? ` · Contact rate ${totals.contactRate}%` : ''}
            {canSeeTeam && stats ? ` · Unassigned leads ${stats.unassigned}` : ''}
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  {COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 font-medium ${col.numeric ? 'text-right' : ''}`}
                    >
                      {col.key === 'advisorName' ? (
                        col.label
                      ) : (
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => toggleSort(col.key as SortKey)}
                          className="font-medium uppercase tracking-wide hover:text-slate-800"
                        >
                          {col.label}
                          {sortKey === col.key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}
                        </UiSdkButton>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row: AdvisorStatRow) => (
                  <tr key={row.advisorName} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <Link
                        href={`/analytics/advisor?name=${encodeURIComponent(row.advisorName)}`}
                        className="text-brand-700 hover:underline"
                        title={`View ${row.advisorName}'s individual lead performance`}
                      >
                        {row.advisorName}
                      </Link>
                      {row.isUnassigned && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                          Unassigned
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.total}</td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.purchased}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">{row.conversionRate}%</td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.contactRate}%</td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.pending}</td>
                    <td className={`px-4 py-3 text-right ${row.overdue > 0 ? 'font-medium text-red-700' : 'text-slate-700'}`}>
                      {row.overdue}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.dueToday}</td>
                    <td className="px-4 py-3 text-right text-slate-700">{row.notCalled}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Conversion = Purchased ÷ Total Leads. Contact Rate = leads with any call attempt ÷ Total Leads. A
            No Answer or Not Reachable call counts as contacted, but it never clears the 5-day follow-up deadline.
            {canSeeTeam &&
              ' Advisor names are grouped exactly as written in the sheet, so spelling variants appear as separate rows. Rows marked Unassigned have no matching advisor in the Employee Database.'}
          </p>
        </>
      )}
    </div>
  );
}
