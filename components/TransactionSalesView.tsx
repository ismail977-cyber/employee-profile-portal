'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Package, ShieldAlert, ShieldCheck, Target, Trophy, Users, Wallet } from 'lucide-react';
import { formatDate, type SalesDashboardResponse, type SalesSyncResponse } from '@/lib/types';
import KpiCard from '@/components/KpiCard';
import { BarChart, DonutChart, LineChart, shortDate } from '@/components/charts';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

// Transaction Sales — the new Sales Performance dashboard, fed by the
// Raw Sales sheet mirror (Supabase public.sales_transactions). Target =
// ROUND(AVG(Top 3 units) * 0.7), Safe = units >= target, Red = units <
// target, units only. Total Advisors = the full roster (31); advisors
// with no sales show 0 units, Red Zone. All figures are real data;
// nothing is hardcoded. Target / Top 3 / Safe-Red counts are team
// benchmarks (full-team data for every role); revenue, units and the
// advisor table show the full team for every signed-in role
// (TL decision 2026-12-10 — advisors see the same report as the TL;
// see lib/sales-dashboard.ts).

type TxRange = 'today' | '7d' | '30d' | 'month' | 'custom';

function isoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function fmtBDT(n: number): string {
  return `৳ ${Math.round(n).toLocaleString('en-US')}`;
}

function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

type TableSortKey = 'rank' | 'name' | 'units' | 'revenue';

export default function TransactionSalesView() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [data, setData] = useState<SalesDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [sortKey, setSortKey] = useState<TableSortKey>('rank');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [range, setRange] = useState<TxRange>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const requestId = useRef(0);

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

  const load = useCallback(
    async (bypassCache: boolean) => {
      const requestIdNow = ++requestId.current;
      if (bypassCache) clearClientFetchCache();
      if (bypassCache) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({ dateFrom: rangeWindow.from, dateTo: rangeWindow.to });
        const res = await clientFetch(`/api/sales-dashboard?${qs.toString()}`);
        const json = (await res.json()) as SalesDashboardResponse;
        if (requestIdNow !== requestId.current) return;
        if (!res.ok || !json.ok) throw new Error(json.error || `Sales sync failed (HTTP ${res.status}).`);
        setData(json);
      } catch (e) {
        if (requestIdNow !== requestId.current) return;
        setError(e instanceof Error ? e.message : 'Could not load sales data.');
      } finally {
        if (requestIdNow === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [rangeWindow],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated') load(false);
  }, [load, sessionStatus]);

  // Auto-refresh every 5 minutes, like the analytics page.
  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const t = setInterval(() => load(true), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [load, sessionStatus]);

  const rows = useMemo(() => {
    const list = (data?.advisors || []).slice();
    list.sort((a, b) => {
      if (sortKey === 'name') {
        return sortDir === 'desc' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      }
      const av = a[sortKey] as number;
      const bv = b[sortKey] as number;
      return sortDir === 'desc' ? bv - av : av - bv;
    });
    return list;
  }, [data, sortKey, sortDir]);

  function toggleSort(key: TableSortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  }

  async function syncNow() {
    setSyncing(true);
    setSyncMsg('');
    try {
      const res = await clientFetch('/api/sales-sync', { method: 'POST' });
      const json = (await res.json()) as SalesSyncResponse & { ok: boolean };
      if (!res.ok || !json.ok) throw new Error(json.error || `Sync failed (HTTP ${res.status}).`);
      setSyncMsg(`Synced ${json.synced ?? 0} rows${json.skipped ? ` · ${json.skipped} skipped` : ''}.`);
      load(true);
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  }

  if (sessionStatus !== 'authenticated') {
    return (
      <p className="mt-16 text-center text-sm text-slate-500">
        {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
      </p>
    );
  }

  const isTeamLeader = role === 'team-leader';
  const todayIso = isoLocal(new Date());
  const todayPoint = data?.series.find((d) => d.date === todayIso);
  const weekUnits = (data?.series || []).slice(-7).reduce((s, d) => s + d.units, 0);
  const weekRevenue = (data?.series || []).slice(-7).reduce((s, d) => s + d.revenue, 0);
  const withSales = (data?.advisors || []).filter((a) => a.units > 0).length;
  const zeroSales = (data?.advisors || []).filter((a) => a.units === 0).length;
  const maxUnits = Math.max(0, ...(data?.advisors || []).map((a) => a.units));
  const safePct =
    data && data.totalAdvisors > 0 ? Math.round((data.safeAdvisors / data.totalAdvisors) * 1000) / 10 : 0;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Digital Team Sales Performance Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Actual sales transactions · Raw Sales sheet mirrored to Supabase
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
        <div className="flex flex-wrap items-center gap-3">
          {data?.lastSyncedAt && (
            <span className="text-xs text-slate-500">
              Last synced: {new Date(data.lastSyncedAt).toLocaleString('en-GB')}
            </span>
          )}
          {isTeamLeader && (
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={syncNow}
              disabled={syncing}
              className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50"
            >
              {syncing ? 'Syncing…' : 'Sync Now'}
            </UiSdkButton>
          )}
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => load(true)}
            disabled={refreshing}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </UiSdkButton>
        </div>
      </div>

      {syncMsg && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          {syncMsg}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading sales data…</p>
      ) : data ? (
        <>
          {/* ---- Date range ---- */}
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
              </span>
            )}
            <span className="ml-auto text-xs text-slate-400">
              {formatDate(data.dateFrom)} – {formatDate(data.dateTo)}
            </span>
          </div>

          {data.totalUnits === 0 ? (
            <p className="mt-8 rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500 shadow-sm">
              No sales transactions in this date range. Try a wider range — or, if the sheet has sales,
              ask the Team Leader to run Sync Now.
            </p>
          ) : (
            <>
              {/* ---- KPI cards ---- */}
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <KpiCard
                  label="Total Sales Revenue"
                  value={fmtBDT(data.totalRevenue)}
                  icon={<Wallet className="h-5 w-5" />}
                  iconClass="bg-emerald-50 text-emerald-600"
                  rows={[
                    { label: 'Avg sale value', value: fmtBDT(data.avgSaleValue) },
                    { label: 'Revenue this week', value: fmtBDT(weekRevenue) },
                    { label: 'Days in range', value: String(data.rangeDays) },
                  ]}
                  sparkline={data.series.map((d) => d.revenue)}
                  sparklineCaption={`${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}`}
                  info="Sum of Price across all sales transactions in the selected range. Real money from the Raw Sales sheet — not lead counts."
                />
                <KpiCard
                  label="Total Units Sold"
                  value={String(data.totalUnits)}
                  icon={<Package className="h-5 w-5" />}
                  iconClass="bg-brand-50 text-brand-600"
                  rows={[
                    { label: 'Units today', value: String(todayPoint?.units ?? 0) },
                    { label: 'Units this week', value: String(weekUnits) },
                    { label: 'Avg units / day', value: String(Math.round((data.totalUnits / data.rangeDays) * 10) / 10) },
                  ]}
                  sparkline={data.series.map((d) => d.units)}
                  sparklineCaption={`${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}`}
                  info="One unit = one sales transaction (Transaction ID is unique). Every sale counts — Acquisition and renewals (Others) alike."
                />
                <KpiCard
                  label="Individual Unit Target"
                  value={String(data.target)}
                  icon={<Target className="h-5 w-5" />}
                  iconClass="bg-violet-50 text-violet-600"
                  rows={[
                    { label: 'Top 3 avg units', value: String(data.top3Average) },
                    { label: 'Formula', value: 'ROUND(avg × 0.7)' },
                    { label: 'Top seller units', value: String(maxUnits) },
                  ]}
                  info="70% of the average units of the Top 3 advisors, rounded (the sheet's formula). Recomputes automatically when the data or date range changes — never stored."
                />
                <KpiCard
                  label="Total Advisors"
                  value={String(data.totalAdvisors)}
                  icon={<Users className="h-5 w-5" />}
                  iconClass="bg-sky-50 text-sky-600"
                  rows={[
                    { label: 'With sales', value: String(withSales) },
                    { label: 'Zero sales', value: String(zeroSales) },
                    { label: 'Roster', value: 'Full team' },
                  ]}
                  info="The full team roster (31 advisors). Advisors with no sales in the range still appear in the table at 0 units, Red Zone."
                />
                <KpiCard
                  label="Safe Zone Advisors"
                  value={String(data.safeAdvisors)}
                  icon={<ShieldCheck className="h-5 w-5" />}
                  iconClass="bg-emerald-50 text-emerald-600"
                  rows={[
                    { label: 'Share of team', value: `${safePct}%` },
                    { label: 'Target', value: `${data.target} units` },
                    { label: 'Rule', value: 'Units >= target' },
                  ]}
                  info="Advisors whose units sold are at or above the Individual Unit Target. Green in the sheet; green here."
                />
                <KpiCard
                  label="Red Zone Advisors"
                  value={String(data.redAdvisors)}
                  icon={<ShieldAlert className="h-5 w-5" />}
                  iconClass="bg-red-50 text-red-600"
                  rows={[
                    { label: 'Share of team', value: `${100 - safePct}%` },
                    { label: 'Zero-sale advisors', value: String(zeroSales) },
                    { label: 'Rule', value: 'Units < target' },
                  ]}
                  info="Advisors below the Individual Unit Target. Includes advisors with zero sales in the range. Red in the sheet; red here."
                />
              </div>

              {/* ---- Top 3 + trend charts ---- */}
              <section className="mt-8">
                <h2 className="text-lg font-semibold text-slate-900">Top 3 Unit Sellers</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Ranked by units sold — these three set the Individual Unit Target.
                </p>
                <div className="mt-4 grid gap-4 lg:grid-cols-3">
                  <div className="grid gap-4 sm:grid-cols-3 lg:col-span-2">
                    {data.top3.map((t, i) => (
                      <div
                        key={t.name}
                        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white ${
                              i === 0 ? 'bg-amber-500' : i === 1 ? 'bg-slate-400' : 'bg-amber-700'
                            }`}
                          >
                            {i + 1}
                          </span>
                          <Trophy className="h-4 w-4 text-amber-500" aria-hidden />
                        </span>
                        <p className="mt-3 font-semibold text-slate-900">{t.name}</p>
                        <p className="mt-1 text-2xl font-bold text-slate-900">
                          {t.units} <span className="text-sm font-medium text-slate-500">units</span>
                        </p>
                        <p className="mt-0.5 text-sm text-slate-500">{fmtBDT(t.revenue)} revenue</p>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <h3 className="text-sm font-semibold text-slate-900">Top 3 Unit Share</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Units sold by the Top 3 advisors</p>
                    <div className="mt-3">
                      <DonutChart
                        segments={data.top3.map((t, i) => ({
                          label: t.name,
                          value: t.units,
                          color: ['#f59e0b', '#64748b', '#b45309'][i] ?? '#94a3b8',
                        }))}
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section className="mt-8">
                <h2 className="text-lg font-semibold text-slate-900">Sales Trend</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Daily revenue and units for {formatDate(data.dateFrom)} – {formatDate(data.dateTo)}.
                </p>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <h3 className="text-sm font-semibold text-slate-900">Daily Revenue</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Revenue (৳) per day</p>
                    <div className="mt-3">
                      <LineChart
                        points={data.series.map((d) => ({ label: shortDate(d.date), value: d.revenue }))}
                      />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                    <h3 className="text-sm font-semibold text-slate-900">Daily Units</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Units sold per day</p>
                    <div className="mt-3">
                      <BarChart points={data.series.map((d) => ({ label: shortDate(d.date), value: d.units }))} />
                    </div>
                  </div>
                </div>
              </section>

              {/* ---- Advisor-wise table ---- */}
              <section className="mt-8">
                <h2 className="text-lg font-semibold text-slate-900">Advisor-wise Sales Performance</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {`${data.advisors.length} advisors · Sorted by revenue (like the sheet) · Click a column to sort · Zone is units vs target ${data.target}`}
                </p>
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        {(
                          [
                            { key: 'rank', label: 'Rank', numeric: false },
                            { key: 'name', label: 'Advisor', numeric: false },
                            { key: 'units', label: 'Units', numeric: true },
                            { key: 'revenue', label: 'Revenue', numeric: true },
                            { key: 'target', label: 'Target', numeric: true },
                            { key: 'zone', label: 'Zone', numeric: false },
                          ] as const
                        ).map((col) => (
                          <th key={col.key} className={`px-4 py-3 font-medium ${col.numeric ? 'text-right' : ''}`}>
                            {col.key === 'target' || col.key === 'zone' ? (
                              col.label
                            ) : (
                              <UiSdkButton variant="unstyled" size="unstyled"
                                onClick={() => toggleSort(col.key as 'rank' | 'name' | 'units' | 'revenue')}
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
                      {rows.map((row) => (
                        <tr key={row.iHelpId || row.email || row.name} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-900">{row.rank}</td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {row.email && role && role !== 'advisor' && role !== 'viewer' ? (
                              <Link
                                href={`/sales/advisor?email=${encodeURIComponent(row.email)}&name=${encodeURIComponent(row.name)}`}
                                className="text-brand-700 underline-offset-2 hover:text-brand-600 hover:underline"
                                title="View individual sales report"
                              >
                                {row.name}
                              </Link>
                            ) : (
                              row.name
                            )}
                            {row.notInRoster && (
                              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                Not in roster
                              </span>
                            )}
                            {row.units === 0 && (
                              <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                                No sales
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-900">{row.units}</td>
                          <td className="px-4 py-3 text-right text-slate-700">{fmtBDT(row.revenue)}</td>
                          <td className="px-4 py-3 text-right text-slate-700">{row.target}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                                row.zone === 'safe'
                                  ? 'bg-[#d9ead3] text-[#264d10]'
                                  : 'bg-[#f4cccc] text-[#660000]'
                              }`}
                            >
                              {row.zone === 'safe' ? 'Safe Zone' : 'Red Zone'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-4 text-xs text-slate-500">
                  Zone is decided by Units vs the Individual Unit Target ({data.target}) only — never by revenue.
                  Target = ROUND(average units of Top 3 advisors × 0.7). Advisors are matched by email, so
                  name spelling differences in the sheet do not split anyone into two rows.
                </p>
              </section>

              {/* ---- Category / Vertical breakdowns ---- */}
              <section className="mt-8">
                <h2 className="text-lg font-semibold text-slate-900">Breakdowns</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Units and revenue by category and by date, in the selected range.
                </p>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                    <table className="w-full min-w-[320px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                          <th className="px-4 py-3 font-medium">Daily Revenue</th>
                          <th className="px-4 py-3 text-right font-medium">Units</th>
                          <th className="px-4 py-3 text-right font-medium">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.series.map((r) => (
                          <tr key={r.date} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {new Date(`${r.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700">{r.units}</td>
                            <td className="px-4 py-3 text-right font-medium text-slate-900">{fmtBDT(r.revenue)}</td>
                          </tr>
                        ))}
                        {data.series.length === 0 && (
                          <tr>
                            <td colSpan={3} className="px-4 py-3 text-center text-slate-500">
                              No data in this range.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  {(
                    [
                      { title: 'By Category', rows: data.byCategory },
                    ] as const
                  ).map((section) => (
                    <div key={section.title} className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                      <table className="w-full min-w-[320px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                            <th className="px-4 py-3 font-medium">{section.title}</th>
                            <th className="px-4 py-3 text-right font-medium">Units</th>
                            <th className="px-4 py-3 text-right font-medium">Revenue</th>
                            <th className="px-4 py-3 text-right font-medium">Share</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.rows.map((r) => (
                            <tr key={r.label} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                              <td className="px-4 py-3 font-medium text-slate-900">{r.label}</td>
                              <td className="px-4 py-3 text-right text-slate-700">{r.units}</td>
                              <td className="px-4 py-3 text-right text-slate-700">{fmtBDT(r.revenue)}</td>
                              <td className="px-4 py-3 text-right text-slate-700">{r.sharePct}%</td>
                            </tr>
                          ))}
                          {section.rows.length === 0 && (
                            <tr>
                              <td colSpan={4} className="px-4 py-3 text-center text-slate-500">
                                No data in this range.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-xs text-slate-500">
                  Category shows the literal value from the sheet — 48 rows carry the literal text “null”.
                  Whether to relabel it is still an open decision.
                </p>
              </section>
            </>
          )}
        </>
      ) : (
        !error && <p className="mt-8 text-center text-sm text-slate-500">No sales data yet.</p>
      )}
    </div>
  );
}
