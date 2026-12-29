// Team Roster — the complete Digital Team monthly roster, live from
// the Google Sheet (CEx Roster). Team Leader, reviewers and advisors can all
// view it; viewers see a role notice (analytics only).
//
// The sheet is the source of truth: GET /api/roster/month reads it live
// (60s server cache). The page re-polls every 60s while visible, and the
// Team Leader can force a fresh read with "Sync Now" (&refresh=1).
// No data is ever invented here — a month with no roster file shows an
// honest "No roster found" empty state, and unparseable date columns
// (date '') are skipped entirely.
// Spelling note: the sheet value is "Regine" — never "Regime".
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Checkbox as UiSdkCheckbox } from '@/components/ui/checkbox';


import { clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconUsers } from '@/components/KpiCard';
import { legendEntries, sheetCellStyle } from '@/lib/roster-colors';
import {
  dhakaTodayIso,
  formatDhakaDateTime,
  type RosterMonthAdvisor,
  type RosterMonthCell,
  type RosterMonthResponse,
} from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

// Roster fetches time out after 15s: a hung request shows a clear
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
      throw new Error('Request took too long — please try again.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Day number + short weekday for a roster date header, e.g. "5 Sat". */
function dateHeader(date: string, weekday: string): { day: string; shortWeekday: string } {
  const day = String(parseInt(date.slice(8, 10), 10) || date.slice(8, 10));
  const shortWeekday = weekday ? weekday.slice(0, 3) : '';
  return { day, shortWeekday };
}

/** Cell colours — the same pills as the Live board. */
function cellClass(status: RosterMonthCell['status']): string {
  if (status === 'on-shift') return 'bg-sky-50 text-sky-700';
  if (status === 'off') return 'bg-amber-100 text-amber-800';
  if (status === 'regine') return 'bg-red-50 text-red-700';
  return 'bg-slate-100 text-slate-600';
}

/** One roster cell's content: shift label (+ shift name on a second
 *  line when present), OFF, Regine, or '—' for no roster. When the
 *  sheet filled this cell with a color, the pill is painted with that
 *  exact fill (and a readable text color); otherwise the existing
 *  status pill is kept. */
function RosterCell({ cell }: { cell: RosterMonthCell }) {
  const sheetStyle = sheetCellStyle(cell);
  if (cell.status === 'on-shift') {
    return (
      <span
        style={sheetStyle ?? undefined}
        className={`block w-full rounded-md px-0.5 py-1 text-center text-[10px] leading-tight font-semibold ${sheetStyle ? '' : cellClass(cell.status)}`}
      >
        {cell.label.split('-').length === 2 ? (
          <>
            <span className="block whitespace-nowrap">{cell.label.split('-')[0]}-</span>
            <span className="block whitespace-nowrap">{cell.label.split('-')[1]}</span>
          </>
        ) : (
          <span className="block truncate" title={cell.label}>{cell.label}</span>
        )}
        {cell.name && <span className="block truncate text-[9px] font-medium leading-tight opacity-80" title={cell.name}>{cell.name}</span>}
      </span>
    );
  }
  if (cell.status === 'off') {
    return (
      <span
        style={sheetStyle ?? undefined}
        className={`block w-full rounded-md px-0.5 py-1 text-center text-[10px] leading-tight font-semibold ${sheetStyle ? '' : cellClass(cell.status)}`}
      >
        OFF
      </span>
    );
  }
  if (cell.status === 'regine') {
    return (
      <span
        style={sheetStyle ?? undefined}
        className={`block w-full rounded-md px-0.5 py-1 text-center text-[10px] leading-tight font-semibold ${sheetStyle ? '' : cellClass(cell.status)}`}
      >
        Regine
      </span>
    );
  }
  return <span className="text-slate-400">—</span>;
}

export default function TeamRosterPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const canView = role === 'team-leader' || isReviewerRole(role) || role === 'advisor';

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // ---- Selected month (Asia/Dhaka), defaulting to the current month ----
  const todayIso = dhakaTodayIso();
  const currentYear = +todayIso.slice(0, 4);
  const currentMonth = +todayIso.slice(5, 7);
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth); // 1–12
  const isCurrentMonth = year === currentYear && month === currentMonth;
  const monthYearLabel = `${MONTH_NAMES[month - 1]} ${year}`;

  // 15-days-per-page view: page 1 = days 1-15, page 2 = day 16 to month
  // end, so the table fits one page with no left-right scroll. The
  // current month opens on the page containing today; any other month
  // opens on page 1.
  const todayDay = +todayIso.slice(8, 10);
  const [dayPage, setDayPage] = useState<1 | 2>(todayDay > 15 ? 2 : 1);
  useEffect(() => {
    setDayPage(isCurrentMonth && todayDay > 15 ? 2 : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month]);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const shortMonth = MONTH_NAMES[month - 1].slice(0, 3);

  const goToMonth = useCallback((y: number, m: number) => {
    // Normalise overflow (e.g. month 0 -> December of the previous year).
    const d = new Date(Date.UTC(y, m - 1, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth() + 1);
  }, []);

  // ---- Roster data ----
  const [roster, setRoster] = useState<RosterMonthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  // Out-of-order guard (same pattern as the reports page): a slower
  // earlier response must never overwrite a newer one.
  const loadRoster = useCallback(
    async (opts: { refresh?: boolean; quiet?: boolean } = {}) => {
      const id = ++requestId.current;
      if (!opts.quiet) setLoading(true);
      if (opts.refresh) setSyncing(true);
      try {
        const qs = new URLSearchParams({ year: String(year), month: String(month) });
        if (opts.refresh) qs.set('refresh', '1');
        const json = await api<{ data: RosterMonthResponse }>(`/api/roster/month?${qs.toString()}`);
        if (requestId.current !== id) return;
        setRoster(json.data);
        setError('');
      } catch (e) {
        if (requestId.current !== id) return;
        // Keep the last good grid visible on failure.
        setError(e instanceof Error ? e.message : 'Could not load the roster.');
      } finally {
        if (requestId.current === id) {
          setLoading(false);
          setSyncing(false);
        }
      }
    },
    [year, month],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadRoster();
  }, [sessionStatus, canView, loadRoster]);

  // No auto-poll: the roster changes at most once a day, and polling every
  // minute burned Vercel Fluid Active CPU for no benefit (removed Dec 2026
  // usage fix). The manual Refresh button and the focus / visibility-regain
  // refetch below keep the data fresh.

  // Refetch on focus / visibility regain.
  useEffect(() => {
    if (!canView) return;
    const onFocus = () => loadRoster({ quiet: true });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadRoster({ quiet: true });
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canView, loadRoster]);

  // ---- Valid date columns ----
  // `dates` may include entries with date '' (unparseable header) —
  // skip those columns entirely. Cells align with `dates` by index, so
  // keep the original index for every valid column.
  const validDateIndexes = useMemo(() => {
    if (!roster) return [];
    return roster.dates.map((d, i) => ({ ...d, index: i })).filter((d) => d.date !== '');
  }, [roster]);

  const visibleDateIndexes = useMemo(
    () =>
      validDateIndexes.filter(({ date }) => {
        const day = +date.slice(8, 10);
        return dayPage === 1 ? day <= 15 : day > 15;
      }),
    [validDateIndexes, dayPage],
  );

  const hasRoster = roster !== null && roster.title !== null && roster.advisors.length > 0;

  // ---- Shift-color legend (from the LOADED grid, not hardcoded):
  //  one chip per distinct shift label present in the month, with its
  //  sheet fill. Built from the full grid so filtering never changes it.
  const legend = useMemo(
    () => legendEntries(roster?.advisors ?? [], validDateIndexes.map((d) => d.index)),
    [roster, validDateIndexes],
  );

  // ---- Summary cards (from the full loaded grid, not the filters) ----
  const summary = useMemo(() => {
    let scheduledAdvisors = 0;
    let offCells = 0;
    let regineCells = 0;
    let dutyCells = 0;
    for (const adv of roster?.advisors ?? []) {
      let hasShift = false;
      for (const { index } of validDateIndexes) {
        const cell = adv.cells[index];
        if (!cell) continue;
        if (cell.status === 'on-shift') {
          dutyCells += 1;
          hasShift = true;
        } else if (cell.status === 'off') {
          offCells += 1;
        } else if (cell.status === 'regine') {
          regineCells += 1;
        }
      }
      if (hasShift) scheduledAdvisors += 1;
    }
    return {
      totalMembers: roster?.advisors.length ?? 0,
      scheduledAdvisors,
      offCells,
      regineCells,
      dutyCells,
    };
  }, [roster, validDateIndexes]);

  // ---- Filter options (only values actually present in the grid) ----
  const designations = useMemo(
    () => [...new Set((roster?.advisors ?? []).map((a) => a.designation).filter(Boolean))].sort(),
    [roster],
  );
  const devices = useMemo(
    () => [...new Set((roster?.advisors ?? []).map((a) => a.device).filter((d) => d && d.trim() !== ''))].sort(),
    [roster],
  );
  // Shift options: every on-shift label, plus every shift name.
  const shiftOptions = useMemo(() => {
    const set = new Set<string>();
    for (const adv of roster?.advisors ?? []) {
      for (const { index } of validDateIndexes) {
        const cell = adv.cells[index];
        if (cell?.status === 'on-shift') {
          if (cell.label) set.add(cell.label);
          if (cell.name) set.add(cell.name);
        }
      }
    }
    return [...set].sort();
  }, [roster, validDateIndexes]);

  // ---- Filters (client-side, applied to the loaded grid) ----
  const [search, setSearch] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [offOnly, setOffOnly] = useState(false);
  const [deviceFilter, setDeviceFilter] = useState('');

  const clearFilters = useCallback(() => {
    setSearch('');
    setDesignationFilter('');
    setShiftFilter('');
    setOffOnly(false);
    setDeviceFilter('');
  }, []);

  const filteredAdvisors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (roster?.advisors ?? []).filter((adv: RosterMonthAdvisor) => {
      if (q && !adv.name.toLowerCase().includes(q) && !String(adv.iHelpId).toLowerCase().includes(q)) return false;
      if (designationFilter && adv.designation !== designationFilter) return false;
      if (deviceFilter && adv.device !== deviceFilter) return false;
      if (offOnly) {
        const hasOff = validDateIndexes.some(({ index }) => adv.cells[index]?.status === 'off');
        if (!hasOff) return false;
      }
      if (shiftFilter) {
        const hasShift = validDateIndexes.some(({ index }) => {
          const cell = adv.cells[index];
          return cell?.status === 'on-shift' && (cell.label === shiftFilter || cell.name === shiftFilter);
        });
        if (!hasShift) return false;
      }
      return true;
    });
  }, [roster, search, designationFilter, deviceFilter, offOnly, shiftFilter, validDateIndexes]);

  const employeeName = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team Roster</h1>
        <p className="mt-1 text-sm text-slate-500">
          Complete Digital Team monthly roster · Live from Google Sheets
        </p>
        {roster?.title && <p className="mt-1 text-sm font-medium text-slate-700">{roster.title}</p>}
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
        <p className="text-sm font-semibold text-slate-800">{monthYearLabel}</p>
        <p className="text-xs text-slate-400">
          Last synced: {roster?.fetchedAt ? formatDhakaDateTime(roster.fetchedAt) : '—'}
        </p>
        <p className="text-xs text-slate-400">Refreshes when you return to the tab</p>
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
            The Team Roster is for advisors, the Team Leader, and reviewers. Viewer accounts can only see Lead
            Analytics Performance.
          </p>
        </div>
      </div>
    );
  }

  const yearOptions: number[] = [];
  for (let y = currentYear - 2; y <= currentYear + 2; y += 1) yearOptions.push(y);

  return (
    <div>
      {header}

      {/* ---- Month / year navigation + sync ---- */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => goToMonth(year, month - 1)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          aria-label="Previous month"
        >
          ‹ Previous
        </UiSdkButton>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Month
          <Select
            value={month}
            onChange={(e) => setMonth(+e.target.value)}
            aria-label="Month"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Year
          <Select
            value={year}
            onChange={(e) => setYear(+e.target.value)}
            aria-label="Year"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        </label>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => goToMonth(year, month + 1)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          aria-label="Next month"
        >
          Next ›
        </UiSdkButton>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => {
            setYear(currentYear);
            setMonth(currentMonth);
          }}
          disabled={isCurrentMonth}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Current Month
        </UiSdkButton>
        {isTeamLeader && (
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => loadRoster({ refresh: true })}
            disabled={syncing || loading}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {syncing ? 'Syncing…' : 'Sync Now'}
          </UiSdkButton>
        )}
        <span className="text-xs text-slate-400">
          Last synced: {roster?.fetchedAt ? formatDhakaDateTime(roster.fetchedAt) : '—'}
        </span>
      </div>

      {/* ---- Error banner (keeps the last good grid visible) ---- */}
      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span className="flex-1">{error}</span>
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => loadRoster()}
            className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            Retry
          </UiSdkButton>
        </div>
      )}

      {/* ---- Loading / empty states ---- */}
      {loading && !roster ? (
        <div className="mt-6 space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-32 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : !hasRoster ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No roster found for {monthYearLabel}</p>
          <p className="mt-1 text-sm text-slate-500">
            There is no roster file for this month yet. Pick another month, or check back once the roster
            sheet is published.
          </p>
        </div>
      ) : (
        <>
          {/* ---- 5 summary cards ---- */}
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard
              label="Total Digital Team Members"
              value={String(summary.totalMembers)}
              icon={<IconUsers />}
              iconClass="bg-indigo-100 text-indigo-700"
              rows={[{ label: 'Advisors listed in the roster', value: '' }]}
              info="Advisors listed in the roster for this month."
            />
            <KpiCard
              label="Total Scheduled Advisors"
              value={String(summary.scheduledAdvisors)}
              icon={<IconCheck />}
              iconClass="bg-emerald-100 text-emerald-700"
              rows={[{ label: 'Advisors with at least one shift this month', value: '' }]}
              info="Advisors with at least one shift this month."
            />
            <KpiCard
              label="Total OFF Allocation"
              value={String(summary.offCells)}
              icon={<IconAlert />}
              iconClass="bg-amber-100 text-amber-800"
              rows={[{ label: 'OFF days in the month', value: '' }]}
              info="OFF days in the month, across all advisors."
            />
            <KpiCard
              label="Regine"
              value={String(summary.regineCells)}
              icon={<IconClock />}
              iconClass="bg-red-100 text-red-700"
              rows={[{ label: 'Regine days in the month', value: '' }]}
              info="Regine days in the month, across all advisors."
            />
            <KpiCard
              label="Total Duty Advisors"
              value={String(summary.dutyCells)}
              icon={<IconCalendar />}
              iconClass="bg-sky-100 text-sky-700"
              rows={[{ label: 'Scheduled shift days in the month', value: '' }]}
              info="Scheduled shift days in the month, across all advisors."
            />
          </div>

          {/* ---- Search & filters ---- */}
          <div className="mt-8 flex flex-wrap items-center gap-2">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or I-help ID…"
              aria-label="Search advisors by name or I-help ID"
              className="w-64 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
            />
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              Designation
              <Select
                value={designationFilter}
                onChange={(e) => setDesignationFilter(e.target.value)}
                aria-label="Filter by designation"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              >
                <option value="">All</option>
                {designations.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              Shift
              <Select
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value)}
                aria-label="Filter by shift"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              >
                <option value="">All</option>
                {shiftOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <UiSdkCheckbox
                checked={offOnly}
                onChange={(e) => setOffOnly(e.target.checked)}
                aria-label="Show only advisors with at least one OFF day"
                className="h-4 w-4 rounded border-slate-300 accent-brand-600"
              />
              Has OFF day
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              Device
              <Select
                value={deviceFilter}
                onChange={(e) => setDeviceFilter(e.target.value)}
                aria-label="Filter by device"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              >
                <option value="">All</option>
                {devices.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </label>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={clearFilters}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </UiSdkButton>
            <span className="text-sm text-slate-500">
              {filteredAdvisors.length} of {summary.totalMembers} advisors
            </span>
          </div>

          {/* ---- Shift-color legend (sheet fills, from the loaded grid) ---- */}
          {legend.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Shift colors as in the roster sheet">
              <span className="text-xs font-semibold text-slate-500">Shift colors:</span>
              {legend.map(({ label, bg }) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700"
                >
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-black/10"
                    style={{ backgroundColor: bg }}
                    aria-hidden="true"
                  />
                  {label}
                </span>
              ))}
            </div>
          )}

          {/* ---- 15-days-per-page toggle ---- */}
          <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Roster day range">
            {([
              { page: 1 as const, label: `1\u201315 ${shortMonth}` },
              { page: 2 as const, label: `16\u2013${lastDayOfMonth} ${shortMonth}` },
            ]).map(({ page, label }) => (
              <UiSdkButton
                key={page}
                variant="unstyled"
                size="unstyled"
                onClick={() => setDayPage(page)}
                aria-pressed={dayPage === page}
                className={
                  dayPage === page
                    ? 'rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-700'
                    : 'rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50'
                }
              >
                {label}
              </UiSdkButton>
            ))}
            <span className="text-xs text-slate-400">
              Showing {dayPage === 1 ? '1-15' : `16-${lastDayOfMonth}`} {monthYearLabel} {'\u00b7'} summary cards cover the full month
            </span>
          </div>

          {/* ---- Monthly roster table ---- */}
          {filteredAdvisors.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
              <p className="text-sm font-semibold text-slate-900">No advisors match these filters.</p>
              <p className="mt-1 text-sm text-slate-500">Try clearing the search or filters.</p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[880px] table-fixed text-left text-sm">
                <colgroup>
                  <col style={{ width: '13.5%' }} />
                  {visibleDateIndexes.map(({ date }) => (
                    <col key={date} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th scope="col" className="sticky left-0 z-20 bg-slate-50 px-2 py-3 font-medium">
                      Employee Name
                    </th>
                    {visibleDateIndexes.map(({ date, weekday }) => {
                      const { day, shortWeekday } = dateHeader(date, weekday);
                      const isToday = isCurrentMonth && date === todayIso;
                      return (
                        <th
                          key={date}
                          scope="col"
                          className={`whitespace-nowrap px-0.5 py-3 text-center font-medium ${
                            isToday ? 'bg-amber-100 text-amber-900' : ''
                          }`}
                        >
                          <span className="block text-sm font-bold normal-case">{day}</span>
                          <span className="block text-[11px] font-medium normal-case">{shortWeekday}</span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {filteredAdvisors.map((adv) => (
                    <tr key={adv.iHelpId || adv.name} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="sticky left-0 z-10 overflow-hidden bg-white px-2 py-2.5 font-medium text-slate-900">
                        {adv.iHelpId ? (
                          <Link
                            href={`/roster/my?advisor=${encodeURIComponent(adv.iHelpId)}&year=${year}&month=${month}`}
                            className="block truncate text-[13px] text-blue-700 hover:text-blue-900 hover:underline"
                            title={`Open ${adv.name}'s individual roster`}
                          >
                            {adv.name}
                          </Link>
                        ) : (
                          <span className="block truncate text-[13px]" title={adv.name}>{adv.name}</span>
                        )}
                        <span className="block truncate text-[10px] font-normal leading-tight text-slate-500">
                          {[adv.iHelpId ? `ID ${adv.iHelpId}` : '', adv.designation, adv.device ? `Device ${adv.device}` : '', adv.gender]
                            .filter(Boolean)
                            .join(' \u00b7 ')}
                        </span>
                      </td>
                      {visibleDateIndexes.map(({ date, index }) => {
                        const cell = adv.cells[index];
                        const isToday = isCurrentMonth && date === todayIso;
                        return (
                          <td
                            key={date}
                            className={`whitespace-nowrap px-0.5 py-2 text-center ${isToday ? 'bg-amber-50' : ''}`}
                          >
                            {cell ? <RosterCell cell={cell} /> : <span className="text-slate-400">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </>
      )}
    </div>
  );
}
