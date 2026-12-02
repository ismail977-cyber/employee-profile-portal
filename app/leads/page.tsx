'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { formatDate, type DashboardResponse, type Lead, type LeadsResponse, type LeadStats } from '@/lib/types';
import LeadDetailDrawer from '@/components/LeadDetailDrawer';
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

type SortKey = 'newest' | 'oldest';
type KpiKey = 'total' | 'purchased' | 'pending' | 'overdue' | 'dueToday' | 'notCalled' | 'conversion';

const STATUS_OPTIONS = [
  'Pending',
  'Interested',
  'Highly Interested',
  'Payment Pending',
  'Purchased',
  'Not Interested',
  'Busy',
  'Not Set',
];

const CHANNEL_OPTIONS = ['Messenger', 'WhatsApp', 'Live chat'];

// Special Advisor-filter value: Team Leader only, shows leads whose
// advisor name matches nobody in the Employee Database sheet (or is blank).
const UNASSIGNED_VALUE = '__unassigned__';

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

const STATUS_BADGE: Record<string, string> = {
  Purchased: 'bg-emerald-100 text-emerald-800',
  Pending: 'bg-amber-100 text-amber-800',
  Interested: 'bg-blue-100 text-blue-800',
  'Highly Interested': 'bg-violet-100 text-violet-800',
  'Payment Pending': 'bg-cyan-100 text-cyan-800',
  'Not Interested': 'bg-red-100 text-red-800',
  Busy: 'bg-slate-200 text-slate-700',
  'Not Set': 'bg-slate-100 text-slate-500',
};

function statusBadge(status: string) {
  const cls = STATUS_BADGE[status] || 'bg-slate-100 text-slate-600';
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      {status}
    </span>
  );
}

function deadlineCell(lead: Lead) {
  if (!lead.deadline) return <span className="text-slate-400">—</span>;
  const label = formatDate(lead.deadline);
  if (lead.isOverdue) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-red-700">
        <span className="inline-block h-2 w-2 rounded-full bg-red-500" />
        {label} · {lead.daysOverdue}d overdue
      </span>
    );
  }
  if (lead.isDueToday) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-amber-700">
        <span className="inline-block h-2 w-2 rounded-full bg-amber-500" />
        {label} · Due today
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-slate-700">
      <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
      {label}
    </span>
  );
}

export default function LeadsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const advisorName = session?.user?.advisorName || '';

  // Sign-in is enforced by middleware too; this keeps the page from
  // flashing data (or an error) if the session ends mid-visit.
  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [stats, setStats] = useState<LeadStats | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState('');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [advisor, setAdvisor] = useState('');
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [callingStatus, setCallingStatus] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [dueOnly, setDueOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [activeKpi, setActiveKpi] = useState<KpiKey>('total');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  // Sales Analytics Dashboard (premium KPI cards + charts).
  const [dash, setDash] = useState<DashboardResponse | null>(null);
  const [dashError, setDashError] = useState('');
  const [dashLoading, setDashLoading] = useState(false);
  const dashRequestId = useRef(0);
  const [range, setRange] = useState<DashRange>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  // Hover tooltip: which lead the mouse is over, and the tooltip element
  // itself. The tooltip is a fixed-position div rendered at the end of the
  // page (never clipped by the table's scroll container); its position is
  // written straight to the element on mouse move so hovering does not
  // re-render the whole lead list.
  const [hoveredLead, setHoveredLead] = useState<Lead | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const moveTooltip = (e: React.MouseEvent) => {
    const el = tooltipRef.current;
    if (!el) return;
    const width = el.offsetWidth || 320;
    const height = el.offsetHeight || 140;
    const left = Math.min(e.clientX + 14, window.innerWidth - width - 8);
    const top = Math.min(e.clientY + 16, window.innerHeight - height - 8);
    el.style.left = `${Math.max(left, 8)}px`;
    el.style.top = `${Math.max(top, 8)}px`;
  };

  // Guards against out-of-order responses: when filters change quickly,
  // an older (slower) fetch must never overwrite the newest results.
  const leadsRequestId = useRef(0);

  // Debounce the search box so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  const loadStats = useCallback(async () => {
    try {
      const res = await fetch('/api/leadstats');
      const json = (await res.json()) as LeadStats;
      if (!res.ok || !json.ok) throw new Error(json.error || `Stats sync failed (HTTP ${res.status}).`);
      setStats(json);
      if (json.lastSyncedAt) setLastSyncedAt(json.lastSyncedAt);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load lead statistics.');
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

  // Sales Analytics Dashboard data (premium KPI cards + charts). All
  // figures are real sheet data; nothing is fabricated. The request-id
  // guard means a slower older fetch never overwrites newer results,
  // and dashLoading drives the "Updating analytics…" indicator so the
  // previous range's numbers are never mistaken for fresh ones.
  const loadDashboard = useCallback(async () => {
    const requestId = ++dashRequestId.current;
    setDashLoading(true);
    try {
      const qs = new URLSearchParams({ dateFrom: rangeWindow.from, dateTo: rangeWindow.to });
      const res = await fetch(`/api/dashboard?${qs.toString()}`);
      const json = (await res.json()) as DashboardResponse;
      if (requestId !== dashRequestId.current) return; // a newer request is already in flight
      if (!res.ok || !json.ok) throw new Error(json.error || `Dashboard sync failed (HTTP ${res.status}).`);
      setDash(json);
      setDashError('');
      if (json.lastSyncedAt) setLastSyncedAt(json.lastSyncedAt);
    } catch (e) {
      if (requestId !== dashRequestId.current) return;
      setDashError(e instanceof Error ? e.message : 'Could not load analytics.');
    } finally {
      if (requestId === dashRequestId.current) setDashLoading(false);
    }
  }, [rangeWindow]);

  const loadLeads = useCallback(
    async (bypassCache: boolean) => {
      const requestId = ++leadsRequestId.current;
      if (bypassCache) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          sort,
        });
        if (debouncedSearch) qs.set('search', debouncedSearch);
        if (advisor === UNASSIGNED_VALUE) qs.set('unassigned', '1');
        else if (advisor) qs.set('advisor', advisor);
        if (status) qs.set('status', status);
        if (channel) qs.set('channel', channel);
        if (callingStatus) qs.set('callingStatus', callingStatus);
        if (overdueOnly) qs.set('overdue', '1');
        if (dueOnly) qs.set('due', '1');
        if (dateFrom) qs.set('dateFrom', dateFrom);
        if (dateTo) qs.set('dateTo', dateTo);
        const res = await fetch(`/api/leads?${qs.toString()}`);
        const json = (await res.json()) as LeadsResponse;
        if (requestId !== leadsRequestId.current) return; // a newer request is already in flight
        if (!res.ok || !json.ok) throw new Error(json.error || `Sync failed (HTTP ${res.status}).`);
        setLeads(json.data || []);
        setTotal(json.pagination?.total ?? json.data?.length ?? 0);
        setTotalPages(json.pagination?.totalPages ?? 1);
        if (json.lastSyncedAt) setLastSyncedAt(json.lastSyncedAt);
      } catch (e) {
        if (requestId !== leadsRequestId.current) return;
        setError(e instanceof Error ? e.message : 'Could not load leads.');
      } finally {
        if (requestId === leadsRequestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [page, pageSize, sort, debouncedSearch, advisor, status, channel, callingStatus, overdueOnly, dueOnly, dateFrom, dateTo],
  );

  const loadAll = useCallback(
    (bypassCache: boolean) => {
      loadStats();
      loadDashboard();
      loadLeads(bypassCache);
    },
    [loadStats, loadDashboard, loadLeads],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated') loadAll(false);
  }, [loadAll, sessionStatus]);

  // Auto-refresh every 5 minutes.
  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const t = setInterval(() => loadAll(true), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [loadAll, sessionStatus]);

  // Reload dashboard figures when the date-range filter changes.
  useEffect(() => {
    if (sessionStatus === 'authenticated') loadDashboard();
  }, [loadDashboard, sessionStatus]);

  // Reset to page 1 whenever a filter changes.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, advisor, status, channel, callingStatus, overdueOnly, dueOnly, sort, pageSize, dateFrom, dateTo]);

  function applyKpi(key: KpiKey) {
    setActiveKpi(key);
    setStatus('');
    setCallingStatus('');
    setOverdueOnly(false);
    setDueOnly(false);
    setDateFrom('');
    setDateTo('');
    if (key === 'purchased') setStatus('Purchased');
    else if (key === 'pending') setStatus('Pending');
    else if (key === 'overdue') setOverdueOnly(true);
    else if (key === 'dueToday') setDueOnly(true);
    else if (key === 'notCalled') setCallingStatus('Not Called');
    else if (key === 'conversion') setStatus('Purchased');
  }

  // While statistics are still loading, show "—" instead of 0 so the
  // cards never display a misleading zero.
  const kpis = useMemo(
    () => [
      { key: 'total' as KpiKey, label: 'Total Leads', value: stats ? stats.total : '—' },
      { key: 'purchased' as KpiKey, label: 'Purchased', value: stats ? stats.purchased : '—' },
      { key: 'pending' as KpiKey, label: 'Pending', value: stats ? stats.pending : '—' },
      { key: 'overdue' as KpiKey, label: 'Overdue', value: stats ? stats.overdue : '—' },
      { key: 'dueToday' as KpiKey, label: 'Due Today', value: stats ? stats.dueToday : '—' },
      { key: 'notCalled' as KpiKey, label: 'Not Called', value: stats ? stats.notCalled : '—' },
      {
        key: 'conversion' as KpiKey,
        label: 'Conversion Rate',
        value: stats ? `${stats.conversionRate}%` : '—',
      },
    ],
    [stats],
  );

  // Dashboard-derived values for the premium KPI cards. All real data:
  // week-over-week changes use the submission date + current status.
  const pendingWeekChange = dash ? pctChange(dash.thisWeek.pendingNew, dash.prevWeek.pendingNew) : null;
  const notCalledWeekChange = dash ? pctChange(dash.thisWeek.notCalledNew, dash.prevWeek.notCalledNew) : null;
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

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Potential Lead Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            {stats ? `${stats.total.toLocaleString('en-GB')} leads` : 'Customer Experience Digital Team'} · Live
            data from Google Sheets
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {role === 'team-leader' ? (
              <span>
                Signed in as <span className="font-medium text-slate-700">{session.user?.email}</span>{' '}
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                  Team Leader
                </span>{' '}
                — viewing all leads
              </span>
            ) : (
              <span>
                Signed in as <span className="font-medium text-slate-700">{session.user?.email}</span> — showing
                only your leads{advisorName ? ` (${advisorName})` : ''}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {lastSyncedAt && (
            <span className="text-xs text-slate-500">
              Last synced: {new Date(lastSyncedAt).toLocaleString('en-GB')}
            </span>
          )}
          <button
            onClick={() => loadAll(true)}
            disabled={refreshing}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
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
              ] as { id: DashRange; label: string }[]
            ).map((r) => (
              <button
                key={r.id}
                onClick={() => setRange(r.id)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  range === r.id
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-600 hover:border-brand-500'
                }`}
              >
                {r.label}
              </button>
            ))}
            {range === 'custom' && (
              <span className="flex items-center gap-2">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
                  aria-label="Custom range start"
                />
                <span className="text-sm text-slate-400">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
                  aria-label="Custom range end"
                />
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
                  ? 'Charts show the last 7 days'
                  : `${formatDate(dash.dateFrom)} – ${formatDate(dash.dateTo)}`}
              </span>
            </span>
          </div>

          <div className={dashLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Leads"
              value={dash.totals.total.toLocaleString('en-GB')}
              icon={<IconUsers />}
              iconClass="bg-indigo-100 text-indigo-700"
              rows={[
                { label: 'New today', value: `+${dash.today.newLeads}` },
                { label: 'New this week', value: `+${dash.thisWeek.newLeads}` },
                { label: 'New this month', value: `+${dash.thisMonth.newLeads}` },
              ]}
              trend={{
                pct: dash.rangeChange.newLeads,
                label: rangeLabel,
                good: dash.rangeChange.newLeads === null ? null : dash.rangeChange.newLeads >= 0,
              }}
              sparkline={dash.series7.map((d) => d.newLeads)}
              info="All leads ever submitted. New-lead counts use the submission date. The trend compares new leads in the selected period with the previous equal-length period."
              onClick={() => applyKpi('total')}
              active={activeKpi === 'total'}
            />
            <KpiCard
              label="Purchased"
              value={dash.totals.purchased.toLocaleString('en-GB')}
              icon={<IconCheck />}
              iconClass="bg-emerald-100 text-emerald-700"
              rows={[
                { label: 'Purchased today', value: `+${dash.today.purchased}` },
                { label: 'Purchased this week', value: `+${dash.thisWeek.purchased}` },
                { label: 'Purchased this month', value: `+${dash.thisMonth.purchased}` },
              ]}
              trend={{
                pct: dash.rangeChange.purchased,
                label: rangeLabel,
                good: dash.rangeChange.purchased === null ? null : dash.rangeChange.purchased >= 0,
              }}
              sparkline={dash.series7.map((d) => d.purchased)}
              info="Leads whose current status is Purchased. Period figures count leads submitted in that period and now Purchased (cohort basis) — the sheet records no purchase date."
              onClick={() => applyKpi('purchased')}
              active={activeKpi === 'purchased'}
            />
            <KpiCard
              label="Pending"
              value={dash.totals.pending.toLocaleString('en-GB')}
              icon={<IconClock />}
              iconClass="bg-amber-100 text-amber-700"
              rows={[
                { label: 'Share of total', value: `${dash.totals.pendingPct}%` },
                { label: 'New this week', value: `+${dash.thisWeek.pendingNew}` },
                { label: 'New this month', value: `+${dash.thisMonth.pendingNew}` },
              ]}
              trend={{
                pct: pendingWeekChange,
                label: 'vs Previous Week',
                good: pendingWeekChange === null ? null : pendingWeekChange <= 0,
              }}
              alert={pendingAlert ?? undefined}
              info="Leads whose current status is Pending. Pending excludes Purchased and Not Interested. Some pending leads are also overdue — see the Overdue card."
              onClick={() => applyKpi('pending')}
              active={activeKpi === 'pending'}
            />
            <KpiCard
              label="Overdue"
              value={dash.totals.overdue.toLocaleString('en-GB')}
              icon={<IconAlert />}
              iconClass="bg-red-100 text-red-700"
              rows={[
                { label: 'Share of total', value: `${dash.totals.overduePct}%` },
                { label: "From this week's intake", value: `${dash.overdueDetail.fromThisWeek}` },
                { label: 'Due today', value: `${dash.totals.dueToday}` },
              ]}
              trend={{ pct: null, label: '', good: null, unavailable: true, unavailableText: 'Historical data unavailable' }}
              alert={overdueAlert ?? undefined}
              info="Leads past their 5-day follow-up deadline and not Purchased or Not Interested. A historical overdue trend is unavailable — the sheet keeps no daily snapshots, so no trend is shown."
              onClick={() => applyKpi('overdue')}
              active={activeKpi === 'overdue'}
            />
            <KpiCard
              label="Due Today"
              value={dash.totals.dueToday.toLocaleString('en-GB')}
              icon={<IconCalendar />}
              iconClass="bg-cyan-100 text-cyan-700"
              rows={[
                { label: 'Followed up', value: `${dash.dueTodayDetail.actioned}` },
                { label: 'Remaining', value: `${dash.dueTodayDetail.remaining}` },
              ]}
              progress={{ pct: dash.dueTodayDetail.completionPct, label: 'Follow-ups completed today' }}
              info="Leads whose 5-day deadline is today. Followed up = the current calling status shows a call was made; the sheet records no call date."
              onClick={() => applyKpi('dueToday')}
              active={activeKpi === 'dueToday'}
            />
            <KpiCard
              label="Not Called"
              value={dash.totals.notCalled.toLocaleString('en-GB')}
              icon={<IconPhone />}
              iconClass="bg-violet-100 text-violet-700"
              rows={[
                { label: 'New today', value: `+${dash.today.notCalledNew}` },
                { label: 'New this week', value: `+${dash.thisWeek.notCalledNew}` },
                { label: 'Share of total', value: `${dash.totals.notCalledPct}%` },
              ]}
              trend={{
                pct: notCalledWeekChange,
                label: 'vs Previous Week',
                good: notCalledWeekChange === null ? null : notCalledWeekChange <= 0,
              }}
              alert={notCalledAlert ?? undefined}
              info="Leads whose calling status is Not Called — no first call yet. New figures use the submission date. A falling number is good."
              onClick={() => applyKpi('notCalled')}
              active={activeKpi === 'notCalled'}
            />
            <KpiCard
              label="Conversion Rate"
              value={`${dash.totals.conversionRate}%`}
              icon={<IconPercent />}
              iconClass="bg-blue-100 text-blue-700"
              rows={[
                { label: 'Today', value: fmtConv(dash.today.conversion) },
                { label: 'This week', value: fmtConv(dash.thisWeek.conversion) },
                { label: 'This month', value: fmtConv(dash.thisMonth.conversion) },
              ]}
              trend={{
                pct: dash.rangeChange.conversionPts,
                unit: 'pts',
                label: rangeLabel,
                good: dash.rangeChange.conversionPts === null ? null : dash.rangeChange.conversionPts >= 0,
              }}
              sparkline={dash.series7.map((d) => d.conversion)}
              info="Purchased ÷ Total leads × 100. Period figures use the leads submitted in that period (cohort basis)."
              onClick={() => applyKpi('conversion')}
              active={activeKpi === 'conversion'}
            />
          </div>

          <section className="mt-8">
            <h2 className="text-lg font-bold text-slate-900">Sales Analytics</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {range === 'today'
                ? 'Last 7 days — today is the final point on each chart.'
                : `Daily figures for ${formatDate(dash.dateFrom)} – ${formatDate(dash.dateTo)}. Purchases and conversion are cohort-based: leads submitted that day and now Purchased.`}
            </p>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h3 className="text-sm font-bold text-slate-900">Lead Acquisition Trend</h3>
                <p className="mt-0.5 text-xs text-slate-500">New leads received per day</p>
                <div className="mt-3">
                  <LineChart points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.newLeads }))} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h3 className="text-sm font-bold text-slate-900">Purchase Performance</h3>
                <p className="mt-0.5 text-xs text-slate-500">Leads submitted per day and now Purchased</p>
                <div className="mt-3">
                  <BarChart points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.purchased }))} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h3 className="text-sm font-bold text-slate-900">Lead Status Distribution</h3>
                <p className="mt-0.5 text-xs text-slate-500">All leads by current status</p>
                <div className="mt-4">
                  <DonutChart segments={donutSegments} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h3 className="text-sm font-bold text-slate-900">Conversion Performance</h3>
                <p className="mt-0.5 text-xs text-slate-500">Daily conversion rate (Purchased ÷ new leads)</p>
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
      ) : (
        <>
          {dashError && (
            <p className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
              Premium analytics unavailable right now ({dashError}) — showing basic counts.
            </p>
          )}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            {kpis.map((kpi) => (
              <button
                key={kpi.key}
                onClick={() => applyKpi(kpi.key)}
                className={`rounded-xl border bg-white p-4 text-left shadow-sm transition hover:border-brand-500 ${
                  activeKpi === kpi.key ? 'border-brand-600 ring-1 ring-brand-600' : 'border-slate-200'
                }`}
              >
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{kpi.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{kpi.value}</p>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <label className="block lg:col-span-2">
          <span className="text-xs font-medium text-slate-500">Search by name / phone / course</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Anika, 017…, HSC 27"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
        </label>
        {role !== 'advisor' && (
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Advisor</span>
            <select
              value={advisor}
              onChange={(e) => setAdvisor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">All advisors</option>
              <option value={UNASSIGNED_VALUE}>
                Unassigned leads{stats?.unassigned ? ` (${stats.unassigned})` : ''}
              </option>
              {(stats?.advisors || []).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Channel</span>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All channels</option>
            {CHANNEL_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">From date</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            title="Filter by submission date, from this day"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">To date</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            title="Filter by submission date, up to this day"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Sort</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => {
              setOverdueOnly(e.target.checked);
              if (e.target.checked) setActiveKpi('overdue');
            }}
            className="h-4 w-4 accent-brand-600"
          />
          Overdue only
        </label>
      </div>
      {dateFrom && dateTo && dateFrom > dateTo && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          From date is after To date — no leads can match. Please swap the dates.
        </p>
      )}

      {loading ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading leads…</p>
      ) : leads.length === 0 ? (
        <p className="mt-8 text-center text-sm text-slate-500">No leads match these filters.</p>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate-500">
            Showing {leads.length} of {total.toLocaleString('en-GB')} leads · Page {page} of {totalPages}
            {loading && <span className="ml-2 text-slate-400">Updating…</span>}
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 font-medium">Lead ID</th>
                  <th className="px-4 py-3 font-medium">Submission Date</th>
                  <th className="px-4 py-3 font-medium">Advisor</th>
                  <th className="px-4 py-3 font-medium">Course</th>
                  <th className="px-4 py-3 font-medium">Phone</th>
                  <th className="px-4 py-3 font-medium">Channel</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Calling Status</th>
                  <th className="px-4 py-3 font-medium">Follow-up Deadline</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => (
                  <tr
                    key={lead.leadId}
                    onClick={() => setSelectedLead(lead)}
                    onMouseEnter={() => setHoveredLead(lead)}
                    onMouseMove={moveTooltip}
                    onMouseLeave={() => setHoveredLead(null)}
                    className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{lead.leadId}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {lead.submittedDate ? formatDate(lead.submittedDate) : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{lead.advisorName || '—'}</td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-slate-700" title={lead.courseName}>
                      {lead.courseName || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{lead.phoneNumber || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{lead.channel || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{statusBadge(lead.status)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">{lead.callingStatus}</td>
                    <td className="whitespace-nowrap px-4 py-3">{deadlineCell(lead)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Rows per page
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={page <= 1}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-sm text-slate-600">
                Page {page} of {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                disabled={page >= totalPages}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
      {/* Hover tooltip: shows the row's Remarks and Follow-up Note next to
          the mouse. Rendered here (outside the table's scroll container)
          so it is never clipped, and pointer-events-none so it never
          blocks the row click that opens the detail drawer. */}
      {hoveredLead && (
        <div
          ref={tooltipRef}
          role="tooltip"
          className="pointer-events-none fixed left-0 top-0 z-50 w-80 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg"
        >
          <p className="font-semibold text-slate-900">
            {hoveredLead.leadId}
            {hoveredLead.userName ? ` · ${hoveredLead.userName}` : ''}
          </p>
          <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-400">Remarks</p>
          <p className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {hoveredLead.remarks || 'No remarks yet'}
          </p>
          <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-400">Follow-up Note</p>
          <p className="mt-0.5 whitespace-pre-wrap text-slate-700">
            {hoveredLead.followUpNote || 'No follow-up note yet'}
          </p>
          <p className="mt-2 text-xs text-slate-400">Click the row to view and update this lead</p>
        </div>
      )}
      {selectedLead && (
        <LeadDetailDrawer
          leadId={selectedLead.leadId}
          initialLead={selectedLead}
          onClose={() => setSelectedLead(null)}
          onSaved={(updated) => {
            setLeads((prev) => prev.map((l) => (l.leadId === updated.leadId ? updated : l)));
            loadStats();
          }}
        />
      )}
    </div>
  );
}
