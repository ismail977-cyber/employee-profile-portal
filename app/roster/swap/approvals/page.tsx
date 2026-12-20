// Swap Approval Management — Team Leader actions, reviewers read-only.
// Advisors landing here see a "Team Leader only" notice. KPI cards come
// from GET /api/roster/swap/stats; the table is filtered by date range,
// advisor name, swap partner and status. Approving writes both shifts
// to Google Sheets immediately — the dialog warns about that. Sync
// Failed rows show the sync error plus a Retry Sync button (TL only).
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { DatePicker, Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle, Input, Select, Textarea } from '@/components/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import SwapRequestDetail, { type SwapAuditEntry } from '@/components/SwapRequestDetail';
import KpiCard, { IconAlert, IconCalendar, IconCheck, IconClock, IconUsers } from '@/components/KpiCard';
import { swapApi, type SwapRequest, type SwapStatus } from '@/lib/swap';
import { dhakaTodayIso, formatDhakaDate } from '@/lib/activity-format';
import { ConfirmBox, StatusBadge } from '@/components/swap-helpers';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

interface SwapStats {
  total: number;
  pendingPartner: number;
  pendingTl: number;
  approved: number;
  rejected: number;
  completed: number;
  syncFailed: number;
}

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

export default function SwapApprovalsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const isReviewer = isReviewerRole(role);
  const canView = isTeamLeader || isReviewer;

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // ---- Filters ----
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [advisorQ, setAdvisorQ] = useState('');
  const [partnerQ, setPartnerQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [applied, setApplied] = useState({ from: '', to: '', advisorQ: '', partnerQ: '', status: '' });

  // ---- Data ----
  const [requests, setRequests] = useState<SwapRequest[]>([]);
  const [stats, setStats] = useState<SwapStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [statsLoading, setStatsLoading] = useState(true);
  const [error, setError] = useState('');
  const [statsError, setStatsError] = useState('');

  const loadList = useCallback(async (f: typeof applied) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (f.status) qs.set('status', f.status);
      if (f.from) qs.set('from', f.from);
      if (f.to) qs.set('to', f.to);
      // The list endpoint takes a single `q` — advisor name is sent
      // server-side; the partner filter is applied client-side below.
      if (f.advisorQ.trim()) qs.set('q', f.advisorQ.trim());
      const json = await swapApi<{ data: { requests: SwapRequest[] } }>(
        `/api/roster/swap/requests${qs.toString() ? `?${qs.toString()}` : ''}`,
      );
      setRequests(json.data.requests ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load swap requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      const json = await swapApi<{ data: SwapStats }>('/api/roster/swap/stats');
      setStats(json.data);
    } catch (e) {
      setStatsError(e instanceof Error ? e.message : 'Could not load swap statistics.');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) {
      loadList(applied);
      loadStats();
    } else if (sessionStatus === 'authenticated') {
      setLoading(false);
      setStatsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionStatus, canView]);

  const reloadAll = useCallback(() => {
    loadList(applied);
    loadStats();
  }, [applied, loadList, loadStats]);

  const applyFilters = () => {
    const f = { from, to, advisorQ, partnerQ, status: statusFilter };
    setApplied(f);
    loadList(f);
  };
  const clearFilters = () => {
    setFrom('');
    setTo('');
    setAdvisorQ('');
    setPartnerQ('');
    setStatusFilter('');
    const f = { from: '', to: '', advisorQ: '', partnerQ: '', status: '' };
    setApplied(f);
    loadList(f);
  };

  // Partner filter is client-side (the list endpoint has one `q`).
  const filtered = useMemo(() => {
    const q = partnerQ.trim().toLowerCase();
    if (!q) return requests;
    return requests.filter((r) => r.partnerName.toLowerCase().includes(q));
  }, [requests, partnerQ]);

  // ---- Detail drawer + TL decisions ----
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SwapRequest | null>(null);
  const [audit, setAudit] = useState<SwapAuditEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const json = await swapApi<{ data: { request: SwapRequest; audit: SwapAuditEntry[] } }>(
        `/api/roster/swap/requests/${encodeURIComponent(id)}`,
      );
      setDetail(json.data.request);
      setAudit(json.data.audit ?? []);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : 'Could not load this request.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const openDetail = (id: string) => {
    setSelectedId(id);
    setDetail(null);
    setAudit([]);
    loadDetail(id);
  };
  const closeDetail = () => {
    setSelectedId(null);
    setDetail(null);
    setAudit([]);
    setConfirmDecision(null);
    setTlRemarks('');
    setActionError('');
  };

  const [confirmDecision, setConfirmDecision] = useState<'approved' | 'rejected' | null>(null);
  const [tlRemarks, setTlRemarks] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [retryBusy, setRetryBusy] = useState(false);

  async function runDecision() {
    if (!detail || !confirmDecision) return;
    if (confirmDecision === 'rejected' && !tlRemarks.trim()) {
      setActionError('Remarks are required to reject a swap request.');
      return;
    }
    setActionBusy(true);
    setActionError('');
    try {
      await swapApi<{ data: { request: SwapRequest } }>(`/api/roster/swap/requests/${encodeURIComponent(detail.id)}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: confirmDecision,
          remarks: tlRemarks.trim() || undefined,
        }),
      });
      setConfirmDecision(null);
      setTlRemarks('');
      reloadAll();
      await loadDetail(detail.id);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not record that decision.');
    } finally {
      setActionBusy(false);
    }
  }

  async function retrySync(id: string) {
    setRetryBusy(true);
    setActionError('');
    try {
      await swapApi<{ data: { request: SwapRequest } }>(`/api/roster/swap/requests/${encodeURIComponent(id)}/retry-sync`, {
        method: 'POST',
      });
      reloadAll();
      await loadDetail(id);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not retry the sync.');
    } finally {
      setRetryBusy(false);
    }
  }

  // Close on Escape.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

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
        <h1 className="text-2xl font-bold text-slate-900">Swap Approval Management</h1>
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

  if (role === 'advisor') {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Swap Approval Management</h1>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Team Leader only</h2>
          <p className="mt-1 text-sm text-slate-500">
            Only the Team Leader approves swap requests. Your own requests live in{' '}
            <a href="/roster/swap/requests" className="font-medium text-brand-700 hover:underline">
              My Swap Requests
            </a>
            .
          </p>
        </div>
      </div>
    );
  }

  const selected = detail ?? requests.find((r) => r.id === selectedId) ?? null;
  const canDecide = isTeamLeader && !!selected && selected.status === 'pending_tl';
  const showRetry = isTeamLeader && !!selected && selected.status === 'sync_failed';

  return (
    <div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Swap Approval Management</h1>
          <p className="mt-1 text-sm text-slate-500">
            Review swap requests and approve or reject them. Approval writes both shifts to
            Google Sheets immediately.
          </p>
        </div>
        <p className="text-xs text-slate-400">Today: {formatDhakaDate(dhakaTodayIso())}</p>
      </div>

      {isReviewer && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
          <p className="text-sm font-semibold text-slate-800">You have read-only access</p>
          <p className="mt-0.5 text-sm text-slate-500">
            Reviewer accounts can review every swap request but cannot approve, reject or retry a sync.
          </p>
        </div>
      )}

      {/* ---- KPI cards ---- */}
      {statsError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {statsError}
        </div>
      )}
      {statsLoading || !stats ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Total Swap Requests" value={String(stats.total)} icon={<IconUsers />} iconClass="bg-indigo-100 text-indigo-700" rows={[{ label: 'All swap requests', value: '' }]} info="All roster swap requests ever submitted." />
          <KpiCard label="Pending Partner Confirmation" value={String(stats.pendingPartner)} icon={<IconClock />} iconClass="bg-amber-100 text-amber-800" rows={[{ label: 'Waiting on the swap partner', value: '' }]} info="Requests waiting for the swap partner to accept or reject." />
          <KpiCard label="Pending Team Leader Approval" value={String(stats.pendingTl)} icon={<IconClock />} iconClass="bg-sky-100 text-sky-700" rows={[{ label: 'Awaiting TL decision', value: '' }]} info="Swap requests waiting for the Team Leader decision." />
          <KpiCard label="Approved Requests" value={String(stats.approved)} icon={<IconCheck />} iconClass="bg-emerald-100 text-emerald-700" rows={[{ label: 'Approved by the Team Leader', value: '' }]} info="Requests the Team Leader approved." />
          <KpiCard label="Rejected Requests" value={String(stats.rejected)} icon={<IconAlert />} iconClass="bg-red-100 text-red-700" rows={[{ label: 'Rejected by partner or TL', value: '' }]} info="Requests rejected by the swap partner or the Team Leader." />
          <KpiCard label="Completed Swaps" value={String(stats.completed)} icon={<IconCalendar />} iconClass="bg-emerald-100 text-emerald-700" rows={[{ label: 'Shifts written to the sheet', value: '' }]} info="Approved swaps whose shifts were written to Google Sheets." />
          <KpiCard label="Synchronization Failures" value={String(stats.syncFailed)} icon={<IconAlert />} iconClass="bg-red-100 text-red-700" rows={[{ label: 'Approved but sheet sync failed', value: '' }]} info="Approved swaps where writing to Google Sheets failed — retry from the request detail." />
        </div>
      )}

      {/* ---- Filters ---- */}
      <div className="mt-8 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="text-xs font-medium text-slate-500">From</span>
          <DatePicker value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">To</span>
          <DatePicker value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Advisor name</span>
          <Input type="search" value={advisorQ} onChange={(e) => setAdvisorQ(e.target.value)} placeholder="Search advisor…" aria-label="Filter by advisor name" className="mt-1 w-48 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Swap partner</span>
          <Input type="search" value={partnerQ} onChange={(e) => setPartnerQ(e.target.value)} placeholder="Search partner…" aria-label="Filter by swap partner" className="mt-1 w-48 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Status</span>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status" className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800">
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </label>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={applyFilters} className="rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">
          Apply filters
        </UiSdkButton>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={clearFilters} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Clear
        </UiSdkButton>
        <span className="text-sm text-slate-500">{filtered.length} request{filtered.length === 1 ? '' : 's'}</span>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-4 space-y-4">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">No swap requests match these filters.</p>
          <p className="mt-1 text-sm text-slate-500">Try clearing the search or filters.</p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="px-4 py-3 font-medium">Request ID</th>
                <th scope="col" className="px-4 py-3 font-medium">Advisor</th>
                <th scope="col" className="px-4 py-3 font-medium">Swap Partner</th>
                <th scope="col" className="px-4 py-3 font-medium">Date</th>
                <th scope="col" className="px-4 py-3 font-medium">Before Swap</th>
                <th scope="col" className="px-4 py-3 font-medium">After Swap</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-800">{r.requestCode}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-800">{r.requesterName}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-800">{r.partnerName}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{formatDhakaDate(r.effectiveDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                    {r.requesterCurrentLabel} / {r.partnerCurrentLabel}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                    {r.requesterProposedRaw} / {r.partnerProposedRaw}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <StatusBadge status={r.status as SwapStatus} />
                    {r.status === 'sync_failed' && r.syncError && (
                      <span className="mt-1 block max-w-56 whitespace-normal text-xs text-red-700">{r.syncError}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <div className="flex gap-2">
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => openDetail(r.id)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      >
                        View Details
                      </UiSdkButton>
                      {isTeamLeader && r.status === 'pending_tl' && (
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => openDetail(r.id)}
                          className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"
                        >
                          Decide
                        </UiSdkButton>
                      )}
                      {isTeamLeader && r.status === 'sync_failed' && (
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => retrySync(r.id)}
                          disabled={retryBusy}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {retryBusy ? 'Retrying…' : 'Retry Sync'}
                        </UiSdkButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ---- Detail drawer ---- */}
      {selectedId && (
        <Drawer side="right" open onOpenChange={(open) => { if (!open) closeDetail(); }}>
          <DrawerBackdrop />
          <DrawerContent className="flex h-full w-full max-w-lg flex-col rounded-none border-l p-0">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <DrawerTitle className="text-lg font-bold text-slate-900">{selected?.requestCode || selectedId}</DrawerTitle>
                <DrawerDescription className="mt-0.5 text-xs text-slate-500">
                  {selected ? `Swap effective ${formatDhakaDate(selected.effectiveDate)}` : ''}
                </DrawerDescription>
              </div>
              <DrawerClose
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ✕
              </DrawerClose>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {detailLoading ? (
                <p className="mt-4 text-center text-sm text-slate-500">Loading request…</p>
              ) : detailError || !selected ? (
                <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {detailError || 'Request not found.'}
                </p>
              ) : (
                <SwapRequestDetail request={selected} audit={audit} auditLoading={detailLoading} auditError={detailError}>
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    {canDecide && (
                      <div className="space-y-3">
                        <label className="block">
                          <span className="text-xs font-medium text-slate-500">
                            Team Leader remarks {confirmDecision === 'rejected' ? <span className="text-red-600">*</span> : '(optional)'}
                          </span>
                          <Textarea
                            value={tlRemarks}
                            onChange={(e) => setTlRemarks(e.target.value)}
                            rows={3}
                            maxLength={1000}
                            placeholder="Remarks for the advisors (required if you reject)"
                            aria-label="Team Leader remarks"
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => setConfirmDecision('approved')}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                          >
                            Approve
                          </UiSdkButton>
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => setConfirmDecision('rejected')}
                            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                          >
                            Reject
                          </UiSdkButton>
                        </div>
                      </div>
                    )}
                    {showRetry && (
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => retrySync(selected.id)}
                        disabled={retryBusy}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {retryBusy ? 'Retrying sync…' : 'Retry Sync'}
                      </UiSdkButton>
                    )}
                    {isReviewer && (
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                        You are viewing this request as {roleLabel(role)} — read-only. Only the Team Leader can approve, reject
                        or retry a sync.
                      </p>
                    )}

                    {actionError && (
                      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                        {actionError}
                      </p>
                    )}

                    {confirmDecision === 'approved' && (
                      <ConfirmBox
                        title="Approve this swap?"
                        body={
                          <>
                            <p>
                              Approving immediately writes both shifts to Google Sheets for{' '}
                              {formatDhakaDate(selected.effectiveDate)}: {selected.requesterName} takes{' '}
                              {selected.requesterProposedRaw}, {selected.partnerName} takes{' '}
                              {selected.partnerProposedRaw}. This cannot be undone from here.
                            </p>
                          </>
                        }
                        confirmLabel="Yes, approve and write to Sheets"
                        onConfirm={runDecision}
                        onCancel={() => setConfirmDecision(null)}
                        busy={actionBusy}
                      />
                    )}
                    {confirmDecision === 'rejected' && (
                      <ConfirmBox
                        title="Reject this swap?"
                        body="The requester and partner will be notified with your remarks. Remarks are required to reject."
                        confirmLabel="Yes, reject"
                        onConfirm={runDecision}
                        onCancel={() => setConfirmDecision(null)}
                        busy={actionBusy}
                        danger
                      />
                    )}
                  </div>
                </SwapRequestDetail>
              )}
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}
