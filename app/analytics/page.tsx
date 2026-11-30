'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import type { AdvisorStatRow, AdvisorStatsResponse } from '@/lib/types';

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

  const load = useCallback(async (bypassCache: boolean) => {
    if (bypassCache) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/advisor-stats');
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

  useEffect(() => {
    if (sessionStatus === 'authenticated') load(false);
  }, [load, sessionStatus]);

  // Auto-refresh every 5 minutes, like the leads page.
  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    const t = setInterval(() => load(true), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [load, sessionStatus]);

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

  if (sessionStatus !== 'authenticated') {
    return (
      <p className="mt-16 text-center text-sm text-slate-500">
        {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
      </p>
    );
  }

  const totals = stats?.totals;
  const isTeamLeader = role === 'team-leader';
  const kpis = [
    { label: 'Total Leads', value: totals ? totals.total : '—' },
    { label: 'Purchased', value: totals ? totals.purchased : '—' },
    { label: 'Conversion Rate', value: totals ? `${totals.conversionRate}%` : '—' },
    { label: 'Contact Rate', value: totals ? `${totals.contactRate}%` : '—' },
    { label: 'Overdue', value: totals ? totals.overdue : '—' },
    { label: 'Due Today', value: totals ? totals.dueToday : '—' },
  ];
  if (isTeamLeader) {
    kpis.push({ label: 'Unassigned Leads', value: stats ? stats.unassigned : '—' });
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isTeamLeader ? 'Team Analytics' : 'My Performance'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isTeamLeader
              ? 'Advisor-wise lead performance · Live data from Google Sheets'
              : 'Your lead performance · Live data from Google Sheets'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-700">{session.user?.email}</span>{' '}
            {isTeamLeader && (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                Team Leader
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
          <button
            onClick={() => load(true)}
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

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{kpi.label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading analytics…</p>
      ) : rows.length === 0 ? (
        <p className="mt-8 text-center text-sm text-slate-500">No leads yet for this view.</p>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate-500">
            {isTeamLeader
              ? `${rows.length} advisors · Click a column to sort`
              : 'Your performance across all your leads'}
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
                        <button
                          onClick={() => toggleSort(col.key as SortKey)}
                          className="font-medium uppercase tracking-wide hover:text-slate-800"
                        >
                          {col.label}
                          {sortKey === col.key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row: AdvisorStatRow) => (
                  <tr key={row.advisorName} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {row.advisorName}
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
            {isTeamLeader &&
              ' Advisor names are grouped exactly as written in the sheet, so spelling variants appear as separate rows. Rows marked Unassigned have no matching advisor in the Employee Database.'}
          </p>
        </>
      )}
    </div>
  );
}
