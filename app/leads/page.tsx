'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Checkbox as UiSdkCheckbox } from '@/components/ui/checkbox';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { DateRangePicker, Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { formatDate, type Lead, type LeadsResponse, type LeadStats } from '@/lib/types';
import LeadDetailDrawer from '@/components/LeadDetailDrawer';
import SubmitLeadForm from '@/components/SubmitLeadForm';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

type SortKey = 'newest' | 'oldest';
type KpiKey = 'total' | 'purchased' | 'pending' | 'overdue' | 'dueToday' | 'notCalled' | 'conversion' | 'highlyInterested' | 'firstCallDone' | 'secondCallDone' | 'notReachable';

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
// Leads added from the Call Back Request page carry their own source.
const CHANNEL_FILTER_OPTIONS = [...CHANNEL_OPTIONS, 'Call Back Request'];

// Special Advisor-filter value: Team Leader only, shows leads whose
// advisor name matches nobody in the Employee Database sheet (or is blank).
const UNASSIGNED_VALUE = '__unassigned__';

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
  // A closed lead (Purchased / Not Interested, or Purchased calling status)
  // has no next follow-up — show nothing instead of its stale expiry date.
  const isClosed =
    lead.status === 'Purchased' ||
    lead.status === 'Not Interested' ||
    lead.callingStatus === 'Purchased';
  if (isClosed) return <span className="text-slate-400">—</span>;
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
  // Viewers (@10minuteschool.com, analytics only) are sent to /analytics.
  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
    else if (role === 'viewer') router.replace('/analytics');
  }, [sessionStatus, role, router]);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [stats, setStats] = useState<LeadStats | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showSubmitForm, setShowSubmitForm] = useState(false);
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
  const [datePreset, setDatePreset] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [activeKpi, setActiveKpi] = useState<KpiKey>('total');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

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
  const statsRequestId = useRef(0);

  // Debounce the search box so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  // The table filters, shared by the leads list and the stats cards so
  // the cards always show the numbers for the currently filtered set.
  const buildFilterQs = useCallback(() => {
    const qs = new URLSearchParams();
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
    return qs;
  }, [debouncedSearch, advisor, status, channel, callingStatus, overdueOnly, dueOnly, dateFrom, dateTo]);

  const loadStats = useCallback(async (bypassCache: boolean) => {
    const requestId = ++statsRequestId.current;
    try {
      const qs = buildFilterQs();
      if (bypassCache) qs.set('refresh', '1');
      const res = await clientFetch(`/api/leadstats?${qs.toString()}`, {
        cache: bypassCache ? 'reload' : 'default',
      });
      const json = (await res.json()) as LeadStats;
      if (requestId !== statsRequestId.current) return;
      if (!res.ok || !json.ok) throw new Error(json.error || `Stats sync failed (HTTP ${res.status}).`);
      setStats(json);
      if (json.lastSyncedAt) setLastSyncedAt(json.lastSyncedAt);
    } catch (e) {
      if (requestId !== statsRequestId.current) return;
      setError(e instanceof Error ? e.message : 'Could not load lead statistics.');
    }
  }, [buildFilterQs]);

  const loadLeads = useCallback(
    async (bypassCache: boolean) => {
      const requestId = ++leadsRequestId.current;
      if (bypassCache) clearClientFetchCache();
      if (bypassCache) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const qs = buildFilterQs();
        qs.set('page', String(page));
        qs.set('pageSize', String(pageSize));
        qs.set('sort', sort);
        const res = await clientFetch(`/api/leads?${qs.toString()}`, {
          cache: bypassCache ? 'reload' : 'default',
        });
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
    [page, pageSize, sort, buildFilterQs],
  );

  const loadAll = useCallback(
    (bypassCache: boolean) => {
      loadStats(bypassCache);
      loadLeads(bypassCache);
    },
    [loadLeads, loadStats],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated') loadAll(false);
  }, [loadAll, sessionStatus]);

  // Auto-refresh every 10 minutes. (Was 5 min; stretched to 10 min in
  // Dec 2026 to cut Vercel Fluid Active CPU usage — each refresh calls
  // /api/leads + /api/leadstats. Manual Refresh still reloads instantly.)
  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const t = setInterval(() => loadAll(true), 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [loadAll, sessionStatus]);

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
    else if (key === 'highlyInterested') setStatus('Highly Interested');
    else if (key === 'firstCallDone') setCallingStatus('1st Call Done');
    else if (key === 'secondCallDone') setCallingStatus('2nd Call Done');
    else if (key === 'notReachable') setCallingStatus('Not Reachable');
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
      { key: 'highlyInterested' as KpiKey, label: 'Highly Interested', value: stats ? stats.highlyInterested : '—' },
      { key: 'firstCallDone' as KpiKey, label: '1st Call Done', value: stats ? (stats.firstCallDone ?? 0) : '—' },
      { key: 'secondCallDone' as KpiKey, label: '2nd Call Done', value: stats ? (stats.secondCallDone ?? 0) : '—' },
      { key: 'notReachable' as KpiKey, label: 'Not Reachable', value: stats ? (stats.notReachable ?? 0) : '—' },
      {
        key: 'conversion' as KpiKey,
        label: 'Conversion Rate',
        value: stats ? `${stats.conversionRate}%` : '—',
      },
    ],
    [stats],
  );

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
          <h1 className="text-lg font-bold text-slate-900">Potential Lead Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            {stats ? `${stats.total.toLocaleString('en-GB')} leads` : 'Customer Experience Digital Team'} · Live
            data from Supabase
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
            ) : isReviewerRole(role) ? (
              <span>
                Signed in as <span className="font-medium text-slate-700">{session.user?.email}</span>{' '}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {roleLabel(role)}
                </span>{' '}
                — viewing all leads (read-only)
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
          {!isReviewerRole(role) && (
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setShowSubmitForm(true)}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              Submit New Lead
            </UiSdkButton>
          )}
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </UiSdkButton>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-sm text-red-800">
          Sync error: {error} Please try Refresh again.
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-sm text-emerald-800"
        >
          <span>{notice}</span>
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setNotice('')} aria-label="Dismiss" className="font-semibold">
            ✕
          </UiSdkButton>
        </div>
      )}

      <div className="mt-3 grid grid-cols-4 gap-2 lg:grid-cols-7">
        {kpis.map((kpi) => (
          <UiSdkButton variant="unstyled" size="unstyled"
            key={kpi.key}
            onClick={() => applyKpi(kpi.key)}
            className={`rounded-xl border bg-white p-2 text-left shadow-sm transition hover:border-brand-500 ${
              activeKpi === kpi.key ? 'border-brand-600 ring-1 ring-brand-600' : 'border-slate-200'
            }`}
          >
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{kpi.label}</p>
            <p className="text-lg font-bold text-slate-900">{kpi.value}</p>
          </UiSdkButton>
        ))}
      </div>


      {stats && (
        <div className="mt-3 grid gap-2 lg:grid-cols-4">
          {[
            {
              title: 'Lead Status',
              items: Object.entries(stats.byStatus || {}).sort((a, b) => b[1] - a[1]).slice(0, 7),
              color: 'bg-sky-500',
            },
            {
              title: 'Calling Funnel',
              items: [
                ['Not Called', stats.notCalled],
                ['1st Call Done', stats.firstCallDone || 0],
                ['2nd Call Done', stats.secondCallDone || 0],
                ['Not Reachable', stats.notReachable || 0],
                ['Purchased', stats.purchased],
              ] as [string, number][],
              color: 'bg-violet-500',
            },
            {
              title: 'Channel-wise Leads',
              items: Object.entries(stats.byChannel || {}).sort((a, b) => b[1] - a[1]).slice(0, 7),
              color: 'bg-emerald-500',
            },
            {
              title: 'Follow-up Health',
              items: [
                ['Overdue', stats.overdue],
                ['Due Today', stats.dueToday],
                ['Pending', stats.pending],
                ['Unassigned', stats.unassigned],
                ['Highly Interested', stats.highlyInterested],
              ] as [string, number][],
              color: 'bg-amber-500',
            },
          ].map((chart) => {
            const max = Math.max(1, ...chart.items.map(([, v]) => Number(v) || 0));
            return (
              <div key={chart.title} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{chart.title}</p>
                <div className="space-y-1.5">
                  {chart.items.map(([label, value]) => (
                    <div key={label} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 truncate text-slate-600" title={label}>{label}</span>
                      <div className="h-3 flex-1 rounded bg-slate-100">
                        <div className={`h-3 rounded ${chart.color}`} style={{ width: `${((Number(value) || 0) / max) * 100}%` }} />
                      </div>
                      <span className="w-12 shrink-0 text-right font-semibold text-slate-800">{Number(value).toLocaleString('en-GB')}</span>
                    </div>
                  ))}
                </div>
                {chart.title === 'Follow-up Health' && (
                  <p className="mt-2 text-xs text-slate-500">
                    Conversion: <span className="font-semibold text-slate-800">{stats.conversionRate}%</span>
                    {' '}({stats.purchased.toLocaleString('en-GB')}/{stats.total.toLocaleString('en-GB')})
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {[
          ['Today', 0, 0],
          ['Yesterday', 1, 1],
          ['Last 7 Days', 6, 0],
          ['Last 30 Days', 29, 0],
        ].map(([label, fromAgo, toAgo]) => (
          <UiSdkButton variant="unstyled" size="unstyled"
            key={String(label)}
            onClick={() => {
              const fmt = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
              const now = new Date();
              const from = new Date(now); from.setDate(now.getDate() - Number(fromAgo));
              const to = new Date(now); to.setDate(now.getDate() - Number(toAgo));
              setDateFrom(fmt(from)); setDateTo(fmt(to)); setDatePreset(String(label));
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
          >
            {label}
          </UiSdkButton>
        ))}
        {['This Month', 'Previous Month'].map((label) => (
          <UiSdkButton variant="unstyled" size="unstyled"
            key={label}
            onClick={() => {
              const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
              const offset = label === 'This Month' ? 0 : 1;
              const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
              const last = offset === 0 ? now : new Date(now.getFullYear(), now.getMonth(), 0);
              const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              setDateFrom(fmt(first)); setDateTo(fmt(last)); setDatePreset(label);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
          >
            {label}
          </UiSdkButton>
        ))}
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => setDatePreset('Custom')}
          className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === 'Custom' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
        >
          Custom
        </UiSdkButton>
        {dateFrom || dateTo ? (
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => { setDateFrom(''); setDateTo(''); setDatePreset(''); }}
            className="rounded-full bg-red-50 px-4 py-1.5 text-sm font-medium text-red-600 hover:bg-red-100"
          >
            Clear
          </UiSdkButton>
        ) : null}
      </div>

      <div className="mt-3 grid gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <label className="block lg:col-span-2">
          <span className="text-xs font-medium text-slate-500">Search by name / phone / course</span>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Anika, 017…, HSC 27"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
        </label>
        {role !== 'advisor' && (
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Advisor</span>
            <Select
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
            </Select>
          </label>
        )}
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Status</span>
          <Select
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
          </Select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Channel</span>
          <Select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All channels</option>
            {CHANNEL_FILTER_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </label>
        <div className="lg:col-span-2">
          <span className="text-xs font-medium text-slate-500">Submission date range</span>
          <DateRangePicker
            from={dateFrom}
            to={dateTo}
            fromLabel="Submission start date"
            toLabel="Submission end date"
            className="mt-1"
            onChange={(range) => { setDateFrom(range.from); setDateTo(range.to); setDatePreset(range.from || range.to ? 'Custom' : ''); }}
          />
        </div>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Sort</span>
          <Select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </Select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
          <UiSdkCheckbox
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
          <p className="mt-3 text-xs text-slate-500">
            Showing {leads.length} of {total.toLocaleString('en-GB')} leads · Page {page} of {totalPages}
            {loading && <span className="ml-2 text-slate-400">Updating…</span>}
          </p>
          <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full table-fixed text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th className="w-[8%] px-2 py-1.5 font-medium">Lead ID</th>
                  <th className="w-[14%] px-2 py-1.5 font-medium">Student Name</th>
                  <th className="w-[9%] px-2 py-1.5 font-medium">Submission Date</th>
                  <th className="w-[13%] px-2 py-1.5 font-medium">Advisor</th>
                  <th className="w-[16%] px-2 py-1.5 font-medium">Course</th>
                  <th className="w-[10%] px-2 py-1.5 font-medium">Phone</th>
                  <th className="w-[8%] px-2 py-1.5 font-medium">Channel</th>
                  <th className="w-[9%] px-2 py-1.5 font-medium">Status</th>
                  <th className="w-[8%] px-2 py-1.5 font-medium">Calling Status</th>
                  <th className="w-[9%] px-2 py-1.5 font-medium">Follow-up Deadline</th>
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
                    <td className="break-words px-2 py-1.5 font-medium text-slate-900">{lead.leadId}</td>
                    <td className="break-words px-2 py-1.5 font-medium text-slate-800" title={lead.userName}>{lead.userName || '—'}</td>
                    <td className="break-words px-2 py-1.5 text-slate-700">
                      {lead.submittedDate ? formatDate(lead.submittedDate) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-slate-700">{lead.advisorName || '—'}</td>
                    <td className="break-words px-2 py-1.5 text-slate-700" title={lead.courseName}>
                      {lead.courseName || '—'}
                    </td>
                    <td className="break-words px-2 py-1.5 text-slate-700">{lead.phoneNumber || '—'}</td>
                    <td className="break-words px-2 py-1.5 text-slate-700">{lead.channel || '—'}</td>
                    <td className="break-words px-2 py-1.5">{statusBadge(lead.status)}</td>
                    <td className="break-words px-2 py-1.5 text-slate-700">{lead.callingStatus}</td>
                    <td className="break-words px-2 py-1.5">{deadlineCell(lead)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Rows per page
              <Select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </label>
            <div className="flex items-center gap-2">
              <UiSdkButton variant="unstyled" size="unstyled"
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={page <= 1}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Previous
              </UiSdkButton>
              <span className="text-sm text-slate-600">
                Page {page} of {totalPages}
              </span>
              <UiSdkButton variant="unstyled" size="unstyled"
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                disabled={page >= totalPages}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Next
              </UiSdkButton>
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
          <p className="mt-2 text-xs text-slate-400">{isReviewerRole(role) ? 'Click the row to view this lead' : 'Click the row to view and update this lead'}</p>
        </div>
      )}
      {selectedLead && (
        <LeadDetailDrawer
          leadId={selectedLead.leadId}
          initialLead={selectedLead}
          readOnly={isReviewerRole(role)}
          onClose={() => setSelectedLead(null)}
          onSaved={(updated) => {
            setLeads((prev) => prev.map((l) => (l.leadId === updated.leadId ? updated : l)));
            loadAll(true);
          }}
          onHealed={(oldId, updated) => {
            // The save healed a drifted lead: the row the drawer opened
            // no longer held it, so the server saved it at its correct
            // row. Swap the old row for the corrected one at once, then
            // refetch the list + stats like the trash path does, so no
            // stale row stays until the 5-minute auto-refresh.
            setLeads((prev) => prev.map((l) => (l.leadId === oldId ? updated : l)));
            setSelectedLead(updated);
            setNotice(`Lead ${oldId} had moved in the sheet — found at its correct row, now ${updated.leadId}.`);
            loadAll(true);
          }}
          onDeleted={(id, mirrorError) => {
            setLeads((prev) => prev.filter((l) => l.leadId !== id));
            setSelectedLead(null);
            if (mirrorError) {
              setNotice(mirrorError);
            } else {
              setNotice(`Lead ${id} removed — moved to the Not Interested Leads trash bin.`);
            }
            // The lead is gone from the main list now (it lives in the
            // trash bin) — refetch the list AND the stats at once so the
            // counts update too, instead of waiting for the 5-minute
            // auto-refresh (or a manual Refresh).
            loadAll(true);
          }}
        />
      )}
      {showSubmitForm && (
        <SubmitLeadForm
          channels={Array.from(new Set([...CHANNEL_OPTIONS, ...Object.keys(stats?.byChannel || {})]))}
          onClose={() => setShowSubmitForm(false)}
          onSubmitted={() => loadAll(true)}
        />
      )}
    </div>
  );
}
