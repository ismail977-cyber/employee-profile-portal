'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker } from '@/components/ui';
import { formatDate, type AdvisorLeadPerformanceResponse } from '@/lib/types';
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

// Individual Advisor Lead Performance — opened by clicking an advisor
// name in Lead Analytics (/analytics), mirroring Sales / Chat advisor
// views. Authorization is enforced server-side in
// /api/advisor-lead-performance (advisor = own name only; TL /
// reviewers / Viewer read aggregates — no student contact data).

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

function addDaysIso(iso: string, days: number): string {
  const parts = iso.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function fmtConv(v: number | null): string {
  return v === null ? '—' : `${v}%`;
}

function AdvisorLeadInner() {
  const params = useSearchParams();
  const advisor = params.get('name') || '';
  const { status: sessionStatus } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [data, setData] = useState<AdvisorLeadPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [range, setRange] = useState<DashRange>('7d');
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

  const load = useCallback(async () => {
    if (!advisor) {
      setError('No advisor selected. Go back to Lead Analytics and click an advisor name.');
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        advisor,
        dateFrom: rangeWindow.from,
        dateTo: rangeWindow.to,
      });
      const res = await clientFetch(`/api/advisor-lead-performance?${qs.toString()}`);
      const json = (await res.json()) as AdvisorLeadPerformanceResponse;
      if (id !== requestId.current) return;
      if (!res.ok || !json.ok) throw new Error(json.error || `Sync failed (HTTP ${res.status}).`);
      setData(json);
      setError('');
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e instanceof Error ? e.message : 'Could not load advisor lead performance.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [advisor, rangeWindow]);

  useEffect(() => {
    if (sessionStatus === 'authenticated') load();
  }, [load, sessionStatus]);

  if (sessionStatus !== 'authenticated') {
    return (
      <p className="mt-16 text-center text-sm text-slate-500">
        {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
      </p>
    );
  }

  const stats = data?.stats;
  const chartSeries = data ? (range === 'today' ? data.series7 : data.series) : [];
  const sparkCaption = data
    ? range === 'today'
      ? 'Last 7 days'
      : `${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}`
    : 'Last 7 days';
  const donutSegments = data
    ? STATUS_ORDER.filter((s) => (data.byStatus[s] ?? 0) > 0).map((s) => ({
        label: s,
        value: data.byStatus[s],
        color: STATUS_COLORS[s],
      }))
    : [];
  const callingRows = data
    ? Object.entries(data.byCallingStatus)
        .sort((a, b) => b[1] - a[1])
        .map(([label, value]) => ({ label, value: String(value) }))
    : [];

  return (
    <div>
      <Link href="/analytics" className="mb-3 inline-block text-sm font-medium text-brand-700 hover:underline">
        ← Back to Lead Analytics
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {data?.advisorName || advisor || 'Advisor'}
            {data?.isUnassigned && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-800">
                Unassigned
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Individual Lead Performance · Live data from Supabase
          </p>
        </div>
        {data?.lastSyncedAt && (
          <span className="text-xs text-slate-500">
            Last synced: {new Date(data.lastSyncedAt).toLocaleString('en-GB')}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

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
        <span className="ml-auto flex items-center gap-3 text-xs text-slate-400">
          {loading && data && (
            <span className="inline-flex items-center gap-1.5 font-medium text-brand-700">
              <span
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600"
                aria-hidden
              />
              Updating…
            </span>
          )}
          {data && (
            <span>
              {range === 'today'
                ? formatDate(data.dateFrom)
                : `${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}`}
            </span>
          )}
        </span>
      </div>

      {loading && !data ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading advisor lead performance…</p>
      ) : data && stats ? (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Leads"
              value={String(stats.total)}
              icon={<IconUsers />}
              iconClass="bg-brand-50 text-brand-600"
              rows={[
                { label: 'New in range', value: String(data.range.newLeads) },
                { label: 'Contacted', value: String(stats.contacted) },
                { label: 'Contact rate', value: `${stats.contactRate}%` },
              ]}
              trend={{
                pct: data.rangeChange.newLeads,
                label: rangeLabel,
                good: data.rangeChange.newLeads === null ? null : data.rangeChange.newLeads > 0,
              }}
              sparkline={chartSeries.map((d) => d.newLeads)}
              sparklineCaption={sparkCaption}
              info="All leads assigned to this advisor (all time). New in range counts leads submitted in the selected date range; the trend compares that with the previous equal-length range."
            />
            <KpiCard
              label="Purchased"
              value={String(stats.purchased)}
              icon={<IconCheck />}
              iconClass="bg-emerald-50 text-emerald-600"
              rows={[
                { label: 'Purchased in range', value: String(data.range.purchased) },
                { label: 'Conversion (all time)', value: `${stats.conversionRate}%` },
              ]}
              trend={{
                pct: data.rangeChange.purchased,
                label: rangeLabel,
                good: data.rangeChange.purchased === null ? null : data.rangeChange.purchased > 0,
              }}
              sparkline={chartSeries.map((d) => d.purchased)}
              sparklineCaption={sparkCaption}
              info="Leads now Purchased (all time). Purchased in range counts leads submitted in the selected range and now Purchased — cohort-based, as no purchase date is recorded."
            />
            <KpiCard
              label="Conversion Rate"
              value={`${stats.conversionRate}%`}
              icon={<IconPercent />}
              iconClass="bg-violet-50 text-violet-600"
              rows={[
                { label: 'In selected range', value: fmtConv(data.range.conversion) },
                { label: 'Contact rate', value: `${stats.contactRate}%` },
              ]}
              trend={{
                pct: data.rangeChange.conversionPts,
                unit: 'pts',
                label: rangeLabel,
                good: data.rangeChange.conversionPts === null ? null : data.rangeChange.conversionPts > 0,
              }}
              sparkline={chartSeries.map((d) => d.conversion)}
              sparklineCaption={sparkCaption}
              info="Purchased ÷ Total Leads × 100 (all time). The range figure uses leads submitted in the selected range; the trend is a percentage-POINT difference vs the previous equal-length period."
            />
            <KpiCard
              label="Pending"
              value={String(stats.pending)}
              icon={<IconClock />}
              iconClass="bg-amber-50 text-amber-600"
              rows={[
                { label: 'Interested', value: String(stats.interested) },
                { label: 'Highly Interested', value: String(stats.highlyInterested) },
                { label: 'Payment Pending', value: String(stats.paymentPending) },
              ]}
              info="Leads whose current status is Pending — not yet purchased or completed. Interested / Highly Interested / Payment Pending are shown below for follow-up priority."
            />
            <KpiCard
              label="Overdue"
              value={String(stats.overdue)}
              icon={<IconAlert />}
              iconClass="bg-red-50 text-red-600"
              rows={[
                { label: 'Share of total', value: `${data.overdueDetail.pct}%` },
                { label: "From this week's intake", value: String(data.overdueDetail.fromThisWeek) },
                { label: 'Due today', value: String(stats.dueToday) },
              ]}
              info="Leads past their 5-day follow-up deadline and not Purchased or Not Interested. Current-state figure — no historical overdue trend is reconstructed."
            />
            <KpiCard
              label="Due Today"
              value={String(data.dueTodayDetail.dueToday)}
              icon={<IconCalendar />}
              iconClass="bg-blue-50 text-blue-600"
              rows={[
                { label: 'Followed up', value: String(data.dueTodayDetail.actioned) },
                { label: 'Remaining', value: String(data.dueTodayDetail.remaining) },
              ]}
              progress={{
                pct: data.dueTodayDetail.completionPct,
                label: `${data.dueTodayDetail.completionPct}% followed up`,
              }}
              info="Leads whose 5-day follow-up deadline is today and that are not Purchased or Not Interested. Followed up means the calling status shows a call was made."
            />
            <KpiCard
              label="Not Called"
              value={String(stats.notCalled)}
              icon={<IconPhone />}
              iconClass="bg-slate-100 text-slate-600"
              rows={[
                { label: 'Not Interested', value: String(stats.notInterested) },
                { label: 'Busy', value: String(stats.busy) },
                { label: 'Not Set', value: String(stats.notSet) },
              ]}
              info="Leads never called (calling status Not Called or Not Set), all time. Contact rate = leads with any call attempt ÷ Total Leads."
            />
          </div>

          <section className="mt-8">
            <h2 className="text-lg font-semibold text-slate-900">Lead Performance Charts</h2>
            <p className="mt-1 text-sm text-slate-500">
              {range === 'today'
                ? 'Daily trend for the last 7 days — today is the final point.'
                : `Daily trend for ${formatDate(data.dateFrom)} – ${formatDate(data.dateTo)}.`}{' '}
              All figures are real data for this advisor only.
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
                <p className="mt-0.5 text-xs text-slate-500">
                  Purchases per day (cohort: leads submitted that day, now Purchased)
                </p>
                <div className="mt-3">
                  <BarChart points={chartSeries.map((d) => ({ label: shortDate(d.date), value: d.purchased }))} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900">Lead Status Distribution</h3>
                <p className="mt-0.5 text-xs text-slate-500">Current status of this advisor&apos;s leads</p>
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

          <section className="mt-8">
            <h2 className="text-lg font-semibold text-slate-900">Calling Status Breakdown</h2>
            <p className="mt-1 text-sm text-slate-500">Current calling status of this advisor&apos;s leads.</p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3 font-medium">Calling Status</th>
                    <th className="px-4 py-3 text-right font-medium">Leads</th>
                  </tr>
                </thead>
                <tbody>
                  {callingRows.map((row) => (
                    <tr key={row.label} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.label}</td>
                      <td className="px-4 py-3 text-right text-slate-700">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-xs text-slate-500">
              Conversion = Purchased ÷ Total Leads. Contact Rate = leads with any call attempt ÷ Total Leads. A
              No Answer or Not Reachable call counts as contacted, but it never clears the 5-day follow-up
              deadline. Figures match this advisor&apos;s row in the Lead Analytics table.
            </p>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default function AdvisorLeadPerformancePage() {
  return (
    <Suspense fallback={<p className="mt-16 text-center text-sm text-slate-500">Loading…</p>}>
      <AdvisorLeadInner />
    </Suspense>
  );
}
