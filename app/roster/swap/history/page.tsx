// Swap History — the full record of swap requests. Advisors see only
// their own requests (submitted + received); Team Leader and reviewers see the
// whole team's history. Read-only: no actions and no delete UI anywhere
// — swap records are never deleted.
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { swapApi, type SwapRequest } from '@/lib/swap';
import { formatDhakaDate } from '@/lib/activity-format';
import { StatusBadge, useOwnIHelpId } from '@/components/swap-helpers';
import RosterSubNav from '@/components/RosterSubNav';
import { isReviewerRole } from '@/lib/roles';

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending_partner', label: 'Pending Partner Confirmation' },
  { value: 'partner_rejected', label: 'Partner Rejected' },
  { value: 'pending_tl', label: 'Pending Team Leader Approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'processing', label: 'Processing' },
  { value: 'completed', label: 'Completed' },
  { value: 'sync_failed', label: 'Sync Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function SwapHistoryPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const canView = role === 'advisor' || role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const { iHelpId: ownIHelpId, loading: ownLoading, error: ownError } = useOwnIHelpId();

  const [statusFilter, setStatusFilter] = useState('');
  const [requests, setRequests] = useState<SwapRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadList = useCallback(async (status: string) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      const json = await swapApi<{ data: { requests: SwapRequest[] } }>(
        `/api/roster/swap/requests${qs.toString() ? `?${qs.toString()}` : ''}`,
      );
      setRequests(json.data.requests ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load swap history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadList(statusFilter);
    else if (sessionStatus === 'authenticated') setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionStatus, canView]);

  // Advisors see only their own requests (submitted + received); the
  // list endpoint is already role-scoped server-side, this is the
  // client-side own-history filter.
  const shown = useMemo(() => {
    if (!isAdvisor) return requests;
    return requests.filter(
      (r) => r.requesterIHelpId === ownIHelpId || r.partnerIHelpId === ownIHelpId,
    );
  }, [requests, isAdvisor, ownIHelpId]);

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
        <h1 className="text-2xl font-bold text-slate-900">Swap History</h1>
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

  return (
    <div>
      <RosterSubNav />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Swap History</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isAdvisor
              ? 'Every swap request you submitted or were asked to confirm — records are kept permanently.'
              : 'Every swap request across the team — records are kept permanently.'}
          </p>
        </div>
      </div>

      {ownError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {ownError}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Status
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              loadList(e.target.value);
            }}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <span className="text-sm text-slate-500">
          {shown.length} request{shown.length === 1 ? '' : 's'}
        </span>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || (isAdvisor && ownLoading) ? (
        <div className="mt-4 space-y-4">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No swap requests found.</p>
          <p className="mt-1 text-sm text-slate-500">
            {isAdvisor
              ? 'You have no swap requests yet.'
              : 'No swap requests match this status yet.'}
          </p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="px-4 py-3 font-medium">Request ID</th>
                <th scope="col" className="px-4 py-3 font-medium">Swap Date</th>
                <th scope="col" className="px-4 py-3 font-medium">Previous Shift</th>
                <th scope="col" className="px-4 py-3 font-medium">New Shift</th>
                <th scope="col" className="px-4 py-3 font-medium">Swap Partner</th>
                <th scope="col" className="px-4 py-3 font-medium">Approval Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Team Leader Remarks</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-800">{r.requestCode}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{formatDhakaDate(r.effectiveDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{r.requesterCurrentLabel}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-800">{r.requesterProposedRaw}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-800">{r.partnerName}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="max-w-64 px-4 py-2.5 text-slate-700">{r.tlRemarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
