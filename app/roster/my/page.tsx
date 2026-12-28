// My Individual Roster — one advisor's shifts for a month, day by day.
//
// Advisors see their own row (matched by their own I-help ID, learned
// from GET /api/roster — the session JWT does not carry it). Team Leader
// and reviewers pick any advisor from a dropdown. Viewers get the standard
// roster role notice. Spelling note: the sheet value is "Regine",
// 
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { Select } from '@/components/ui';
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { swapApi, type SwapRequest } from '@/lib/swap';
import {
  dhakaTodayIso,
  formatDhakaDate,
  type RosterMonthAdvisor,
} from '@/lib/activity-format';
import { sheetCellStyle } from '@/lib/roster-colors';
import {
  cellPillClass,
  shiftLabel,
  useOwnIHelpId,
  useRosterMonth,
} from '@/components/swap-helpers';
import { isReviewerRole } from '@/lib/roles';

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

function MyRosterPageInner() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const isTeamLeader = role === 'team-leader';
  const isReviewer = isReviewerRole(role);
  const canView = isAdvisor || isTeamLeader || isReviewer;

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const todayIso = dhakaTodayIso();
  const currentYear = +todayIso.slice(0, 4);
  const currentMonth = +todayIso.slice(5, 7);
  const searchParams = useSearchParams();
  const paramYear = Number(searchParams.get('year'));
  const paramMonth = Number(searchParams.get('month'));
  const paramAdvisor = (searchParams.get('advisor') || '').trim();
  const [year, setYear] = useState(
    Number.isInteger(paramYear) && paramYear >= 2020 && paramYear <= 2100 ? paramYear : currentYear,
  );
  const [month, setMonth] = useState(
    Number.isInteger(paramMonth) && paramMonth >= 1 && paramMonth <= 12 ? paramMonth : currentMonth,
  ); // 1–12
  const isCurrentMonth = year === currentYear && month === currentMonth;
  const monthYearLabel = `${MONTH_NAMES[month - 1]} ${year}`;

  const { roster, loading, error } = useRosterMonth(year, month, sessionStatus === 'authenticated' && canView);
  const { iHelpId: ownIHelpId, loading: ownLoading, error: ownError } = useOwnIHelpId();

  // TL/reviewers advisor picker — defaults to the first advisor in the grid.
  const [pickedIHelpId, setPickedIHelpId] = useState(paramAdvisor);
  useEffect(() => {
    if ((isTeamLeader || isReviewer) && roster && roster.advisors.length > 0) {
      setPickedIHelpId((prev) =>
        prev && roster.advisors.some((a) => a.iHelpId === prev) ? prev : roster.advisors[0].iHelpId,
      );
    }
  }, [roster, isTeamLeader, isReviewer]);

  const viewedIHelpId = isAdvisor ? ownIHelpId : pickedIHelpId;
  const advisor: RosterMonthAdvisor | undefined = useMemo(
    () => roster?.advisors.find((a) => a.iHelpId === viewedIHelpId),
    [roster, viewedIHelpId],
  );

  // Valid date columns (date '' = unparseable header — skip entirely).
  const validDateIndexes = useMemo(() => {
    if (!roster) return [];
    return roster.dates.map((d, i) => ({ ...d, index: i })).filter((d) => d.date !== '');
  }, [roster]);

  const summary = useMemo(() => {
    let onShift = 0;
    let off = 0;
    let regine = 0;
    if (advisor) {
      for (const { index } of validDateIndexes) {
        const cell = advisor.cells[index];
        if (cell?.status === 'on-shift') onShift += 1;
        else if (cell?.status === 'off') off += 1;
        else if (cell?.status === 'regine') regine += 1;
      }
    }
    return { onShift, off, regine };
  }, [advisor, validDateIndexes]);

  // Pending-partner banner: requests waiting on ME as the partner.
  const [pendingPartner, setPendingPartner] = useState<SwapRequest[]>([]);
  const [pendingError, setPendingError] = useState('');
  useEffect(() => {
    if (!isAdvisor || !ownIHelpId) return;
    let cancelled = false;
    swapApi<{ data: { requests: SwapRequest[] } }>('/api/roster/swap/requests?status=pending_partner')
      .then((json) => {
        if (cancelled) return;
        setPendingPartner((json.data.requests ?? []).filter((r) => r.partnerIHelpId === ownIHelpId));
      })
      .catch((e) => {
        if (!cancelled) setPendingError(e instanceof Error ? e.message : 'Could not check pending swap requests.');
      });
    return () => {
      cancelled = true;
    };
  }, [isAdvisor, ownIHelpId]);

  const goToMonth = (y: number, m: number) => {
    const d = new Date(Date.UTC(y, m - 1, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth() + 1);
  };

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
        <h1 className="text-2xl font-bold text-slate-900">My Individual Roster</h1>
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

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Individual Roster</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isAdvisor
              ? 'Your shifts for the month, day by day · Live from Google Sheets'
              : 'View any advisor’s shifts for the month · Live from Google Sheets'}
          </p>
          {roster?.title && <p className="mt-1 text-sm font-medium text-slate-700">{roster.title}</p>}
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-slate-800">{monthYearLabel}</p>
        </div>
      </div>

      {/* ---- Pending-partner banner (advisors only) ---- */}
      {isAdvisor && pendingPartner.length > 0 && (
        <div role="alert" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm sm:p-5">
          <h2 className="text-base font-semibold text-amber-900">
            {pendingPartner.length === 1
              ? 'A swap request is waiting for your confirmation'
              : `${pendingPartner.length} swap requests are waiting for your confirmation`}
          </h2>
          <ul className="mt-2 space-y-1 text-sm text-amber-800">
            {pendingPartner.map((r) => (
              <li key={r.id}>
                {r.requesterName} wants to swap shifts on {formatDhakaDate(r.effectiveDate)} ({r.requestCode}).
              </li>
            ))}
          </ul>
          <Link
            href="/roster/swap/requests"
            className="mt-3 inline-block rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
          >
            Review in My Swap Requests
          </Link>
        </div>
      )}
      {isAdvisor && pendingError && (
        <p className="mt-4 text-sm text-slate-500">{pendingError}</p>
      )}

      {/* ---- Month navigation + advisor picker ---- */}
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
        {(isTeamLeader || isReviewer) && (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            Advisor
            <Select
              value={pickedIHelpId}
              onChange={(e) => setPickedIHelpId(e.target.value)}
              aria-label="Advisor"
              className="max-w-64 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
            >
              {(roster?.advisors ?? []).map((a) => (
                <option key={a.iHelpId || a.name} value={a.iHelpId}>
                  {a.name} ({a.iHelpId || 'no I-help ID'})
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {isAdvisor && ownError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {ownError}
        </div>
      )}

      {loading || (isAdvisor && ownLoading) ? (
        <div className="mt-6 space-y-4">
          <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : !roster || roster.advisors.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No roster found for {monthYearLabel}</p>
          <p className="mt-1 text-sm text-slate-500">
            There is no roster file for this month yet. Pick another month, or check back once the roster
            sheet is published.
          </p>
        </div>
      ) : !advisor ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No roster row found for this advisor</p>
          <p className="mt-1 text-sm text-slate-500">
            {isAdvisor
              ? 'Your I-help ID does not match any row in this month’s roster. Please check with the Team Leader.'
              : 'Pick an advisor from the dropdown above.'}
          </p>
        </div>
      ) : (
        <>
          {/* ---- Advisor header + summary ---- */}
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{advisor.name}</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  I-help ID <span className="font-mono font-medium text-slate-700">{advisor.iHelpId || '—'}</span>
                  {advisor.designation ? ` · ${advisor.designation}` : ''}
                  {advisor.device ? ` · Device: ${advisor.device}` : ''}
                </p>
              </div>
              <div className="flex gap-2 text-center">
                <div className="rounded-xl bg-sky-50 px-3 py-2">
                  <p className="text-lg font-bold text-sky-700">{summary.onShift}</p>
                  <p className="text-xs font-medium text-sky-700">On-shift days</p>
                </div>
                <div className="rounded-xl bg-amber-100 px-3 py-2">
                  <p className="text-lg font-bold text-amber-800">{summary.off}</p>
                  <p className="text-xs font-medium text-amber-800">OFF days</p>
                </div>
                <div className="rounded-xl bg-red-50 px-3 py-2">
                  <p className="text-lg font-bold text-red-700">{summary.regine}</p>
                  <p className="text-xs font-medium text-red-700">Regine days</p>
                </div>
              </div>
            </div>
          </div>

          {/* ---- Day-by-day table ---- */}
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-4 py-3 font-medium">Date</th>
                  <th scope="col" className="px-4 py-3 font-medium">Day</th>
                  <th scope="col" className="px-4 py-3 font-medium">Shift</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {validDateIndexes.map(({ date, weekday, index }) => {
                  const cell = advisor.cells[index];
                  const isToday = isCurrentMonth && date === todayIso;
                  // Sheet fill when the sheet colored this cell, else
                  // the existing status pill (same rule as the monthly grid).
                  const sheetStyle = sheetCellStyle(cell);
                  return (
                    <tr
                      key={date}
                      className={`border-b border-slate-100 last:border-0 hover:bg-slate-50 ${isToday ? 'bg-amber-50' : ''}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                        {formatDhakaDate(date)}
                        {isToday && (
                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{weekday || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {cell && cell.status !== 'no-roster' ? (
                          <span
                            style={sheetStyle ?? undefined}
                            className={`inline-block rounded-md px-2 py-1 text-xs font-semibold ${sheetStyle ? '' : cellPillClass(cell.status)}`}
                          >
                            {shiftLabel(cell)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                        {cell?.status === 'on-shift'
                          ? 'On Shift'
                          : cell?.status === 'off'
                            ? 'OFF'
                            : cell?.status === 'regine'
                              ? 'Regine'
                              : 'No roster'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function MyRosterPage() {
  return (
    <Suspense fallback={<div className="mt-16 h-40 animate-pulse rounded-2xl bg-slate-100" />}>
      <MyRosterPageInner />
    </Suspense>
  );
}
