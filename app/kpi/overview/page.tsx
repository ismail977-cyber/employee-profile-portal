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
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconPercent, IconUsers } from '@/components/KpiCard';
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
    const res = await fetch(url, { ...init, signal: controller.signal });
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

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const load = useCallback(
    async (refresh: boolean) => {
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

  const syncNow = useCallback(async () => {
    setSyncing(true);
    setSyncMsg('');
    setError('');
    try {
      const json = (await api<{ ok: boolean; synced?: number; skipped?: number; failed?: number; error?: string }>(
        '/api/performance-sync',
        { method: 'POST' },
      )) as { ok: boolean; synced?: number; skipped?: number; failed?: number; error?: string };
      setSyncMsg(
        `Synced: ${json.synced ?? 0} rows${json.skipped ? `, ${json.skipped} skipped` : ''}${json.failed ? `, ${json.failed} failed` : ''}.`,
      );
      await load(true);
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
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading || refreshing}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          {isTeamLeader && (
            <button
              type="button"
              onClick={syncNow}
              disabled={loading || refreshing || syncing}
              className="rounded-lg border border-brand-600 bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-600 disabled:opacity-50"
            >
              {syncing ? 'Syncing…' : 'Sync Now'}
            </button>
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
          <button
            type="button"
            onClick={() => load(false)}
            className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
          >
            Retry
          </button>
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
            <input
              id="perf-month"
              type="month"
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
                <select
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
                </select>
              </>
            )}
            {isAdvisorScope && rosterOptions.length > 1 && (
              <>
                <label htmlFor="perf-roster" className="text-sm font-medium text-slate-700">
                  Roster
                </label>
                <select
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
                </select>
              </>
            )}
            {isAdvisorScope && isTeamViewer && advisorSel && (
              <button
                type="button"
                onClick={() => {
                  setAdvisorSel('');
                  setRosterFilter('All');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
              >
                ← Back to team summary
              </button>
            )}
          </div>

          {/* ---- Summary cards (Raw Data-derived only) ---- */}
          {summary && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="Scheduled Days"
                value={String(summary.scheduledDays)}
                icon={<IconCalendar />}
                iconClass="bg-slate-100 text-slate-700"
                rows={[
                  { label: 'Present', value: String(summary.presentDays) },
                  { label: 'Absent', value: String(summary.absentDays) },
                ]}
                info="Days with a working roster in the selected month (Raw Data roster is not OFF)."
              />
              <KpiCard
                label="Present Days"
                value={String(summary.presentDays)}
                icon={<IconCheck />}
                iconClass="bg-emerald-100 text-emerald-700"
                rows={[
                  { label: 'OFF days', value: String(summary.offDays) },
                  { label: 'Rows in month', value: String(summary.rowCount) },
                ]}
                info="Days with login/logout times in Raw Data (not Absent, not OFF)."
              />
              <KpiCard
                label="Absent Days"
                value={String(summary.absentDays)}
                icon={<IconAlert />}
                iconClass="bg-rose-100 text-rose-700"
                rows={[
                  { label: 'Scheduled', value: String(summary.scheduledDays) },
                  { label: 'Present', value: String(summary.presentDays) },
                ]}
                info="Days where Raw Data First Login / Logout is 'Absent'."
              />
              <KpiCard
                label="OFF Days"
                value={String(summary.offDays)}
                icon={<IconUsers />}
                iconClass="bg-slate-100 text-slate-700"
                rows={[
                  { label: 'Scheduled', value: String(summary.scheduledDays) },
                  { label: 'Rows in month', value: String(summary.rowCount) },
                ]}
                info="Days where the Raw Data roster is OFF."
              />
              <KpiCard
                label="Total Working Hours"
                value={formatDuration(summary.totalWorkingSeconds)}
                icon={<IconClock />}
                iconClass="bg-indigo-100 text-indigo-700"
                rows={[
                  { label: 'Avg daily', value: formatDuration(summary.avgDailyWorkingSeconds) },
                  { label: 'Scheduled hours', value: formatDuration(summary.totalTargetSeconds) },
                ]}
                info="Sum of Raw Data Working Hours (column N) for the month, shown exactly as in the sheet."
              />
              <KpiCard
                label="Avg Daily Working Hours"
                value={formatDuration(summary.avgDailyWorkingSeconds)}
                icon={<IconClock />}
                iconClass="bg-indigo-100 text-indigo-700"
                rows={[
                  { label: 'Total working', value: formatDuration(summary.totalWorkingSeconds) },
                  { label: 'Present days', value: String(summary.presentDays) },
                ]}
                info="Total Working Hours divided by present days."
              />
              <KpiCard
                label="Total Scheduled Hours"
                value={formatDuration(summary.totalTargetSeconds)}
                icon={<IconCalendar />}
                iconClass="bg-slate-100 text-slate-700"
                rows={[
                  { label: 'Total working', value: formatDuration(summary.totalWorkingSeconds) },
                  { label: 'Total lag', value: formatDuration(summary.totalLagSeconds) },
                ]}
                info="Sum of Raw Data Target Hour (column O) for the month."
              />
              <KpiCard
                label="Total Lag Hours"
                value={formatDuration(summary.totalLagSeconds)}
                icon={<IconAlert />}
                iconClass="bg-amber-100 text-amber-700"
                rows={[
                  { label: 'Achievement avg', value: formatRatio(summary.avgAchievement) },
                  { label: 'Scheduled hours', value: formatDuration(summary.totalTargetSeconds) },
                ]}
                info="Sum of Raw Data Lag Hour (column P) for the month."
              />
              <KpiCard
                label="Login % (avg)"
                value={formatRatio(summary.avgLoginRatio)}
                icon={<IconPercent />}
                iconClass="bg-emerald-100 text-emerald-700"
                rows={[
                  { label: 'Logout %', value: formatRatio(summary.avgLogoutRatio) },
                  { label: 'Achievement %', value: formatRatio(summary.avgAchievement) },
                ]}
                info="Average of Raw Data Login ratio (column H) over the days that have one."
              />
              <KpiCard
                label="Logout % (avg)"
                value={formatRatio(summary.avgLogoutRatio)}
                icon={<IconPercent />}
                iconClass="bg-emerald-100 text-emerald-700"
                rows={[
                  { label: 'Login %', value: formatRatio(summary.avgLoginRatio) },
                  { label: 'Achievement %', value: formatRatio(summary.avgAchievement) },
                ]}
                info="Average of Raw Data Logout ratio (column I) over the days that have one."
              />
              <KpiCard
                label="Achievement % (avg)"
                value={formatRatio(summary.avgAchievement)}
                icon={<IconPercent />}
                iconClass="bg-violet-100 text-violet-700"
                rows={[
                  { label: 'Login %', value: formatRatio(summary.avgLoginRatio) },
                  { label: 'Logout %', value: formatRatio(summary.avgLogoutRatio) },
                ]}
                info="Average of Raw Data Achievement (column Q, Working / Target) over the days that have one."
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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                        <th scope="col" className="px-4 py-3 font-semibold">Advisor</th>
                        <th scope="col" className="px-4 py-3 font-semibold">ID</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Scheduled</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Present</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Absent</th>
                        <th scope="col" className="px-4 py-3 font-semibold">OFF</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Working Hours</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Target Hours</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Lag Hours</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Login %</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Logout %</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Achievement %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.teamRows.map((a) => (
                        <tr
                          key={a.iHelpId}
                          onClick={() => {
                            setAdvisorSel(a.iHelpId);
                            setRosterFilter('All');
                          }}
                          className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50"
                        >
                          <td className="px-4 py-3 font-semibold text-slate-900">{a.name}</td>
                          <td className="px-4 py-3 font-medium text-slate-600">{a.iHelpId}</td>
                          <td className="px-4 py-3 text-slate-700">{a.scheduledDays}</td>
                          <td className="px-4 py-3 text-slate-700">{a.presentDays}</td>
                          <td className="px-4 py-3 text-slate-700">{a.absentDays}</td>
                          <td className="px-4 py-3 text-slate-700">{a.offDays}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{formatDuration(a.totalWorkingSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(a.totalTargetSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(a.totalLagSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(a.avgLoginRatio)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(a.avgLogoutRatio)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(a.avgAchievement)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Click an advisor to open their daily report. Figures are Raw Data values for {data.period} — the
                portal does not recalculate them.
              </p>
            </section>
          )}

          {/* ---- Daily table (one advisor) — all Raw Data columns ---- */}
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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1700px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                        <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                        <th scope="col" className="px-4 py-3 font-semibold">ID</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Name</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Roster</th>
                        <th scope="col" className="px-4 py-3 font-semibold">First Login</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Logout</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Login Ratio</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Logout Ratio</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Pre-Break/Meeting</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Meeting Break</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Short Break</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Online Active Time</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Working Hours</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Target Hour</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Lag Hour</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Achievement</th>
                        <th scope="col" className="px-4 py-3 font-semibold">List</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Lag Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((r) => (
                        <tr
                          key={r.uniqueId}
                          onClick={() => setSelectedDay(r)}
                          className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-slate-50"
                        >
                          <td className="px-4 py-3 font-semibold text-slate-900">{formatDateShort(r.workDate)}</td>
                          <td className="px-4 py-3 font-medium text-slate-600">{r.iHelpId}</td>
                          <td className="px-4 py-3 text-slate-700">{r.advisorName}</td>
                          <td className="px-4 py-3 text-slate-700">{r.rosterRaw || '—'}</td>
                          <td className="px-4 py-3 text-slate-700">{formatClock(r.firstLoginMin, r.firstLoginRaw)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatClock(r.logoutMin, r.logoutRaw)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(r.loginRatio)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(r.logoutRatio)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.preBreakSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.meetingBreakSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.shortBreakSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.onlineActiveSeconds)}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{formatDuration(r.workingSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.targetSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatDuration(r.lagSeconds)}</td>
                          <td className="px-4 py-3 text-slate-700">{formatRatio(r.achievement)}</td>
                          <td className="px-4 py-3 text-slate-700">{r.listFlag === null ? '—' : String(r.listFlag)}</td>
                          <td className="px-4 py-3 text-slate-700">{r.lagCount === null ? '—' : String(r.lagCount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Click a date to see the full day. Values are shown exactly as in Raw Data — the portal does not
                recalculate them. Dates with no row in {data.period} are not listed.
              </p>
            </section>
          )}
        </>
      )}

      {/* ---- Day-detail drawer ---- */}
      {selectedDay && (
        <div className="fixed inset-0 z-50" role="dialog" aria-label="Day details">
          <button aria-label="Close day details" onClick={() => setSelectedDay(null)} className="absolute inset-0 bg-slate-900/40" />
          <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {formatDateShort(selectedDay.workDate)}
                  {weekdayOf(selectedDay.workDate) ? ` · ${weekdayOf(selectedDay.workDate)}` : ''}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {selectedDay.advisorName} · ID {selectedDay.iHelpId} · {selectedDay.uniqueId}
                </p>
              </div>
              <button
                onClick={() => setSelectedDay(null)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ✕
              </button>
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
                  <dd className="mt-0.5 text-slate-800">{formatRatio(selectedDay.loginRatio)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Logout ratio</dt>
                  <dd className="mt-0.5 text-slate-800">{formatRatio(selectedDay.logoutRatio)}</dd>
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
                  <dd className="mt-0.5 text-slate-800">{formatDuration(selectedDay.lagSeconds)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Achievement</dt>
                  <dd className="mt-0.5 text-slate-800">{formatRatio(selectedDay.achievement)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">List</dt>
                  <dd className="mt-0.5 text-slate-800">{selectedDay.listFlag === null ? '—' : String(selectedDay.listFlag)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Lag Count</dt>
                  <dd className="mt-0.5 text-slate-800">{selectedDay.lagCount === null ? '—' : String(selectedDay.lagCount)}</dd>
                </div>
              </dl>
              <p className="mt-4 text-xs text-slate-400">
                Raw Data row {selectedDay.sourceRow ?? '—'} · values exactly as in the sheet.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
