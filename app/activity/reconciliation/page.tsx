// Time Reconciliation — Team Leader + reviewers management page (Phase 4).
// Advisors submit correction requests from My Activity; the Team Leader
// approves or rejects them here. Reviewers see everything read-only.
// Approving an existing session corrects its times in place (original
// times stay in the request + audit log); approving a missed activity
// creates the completed session. Nothing changes silently.
'use client';

import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select, Textarea } from '@/components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import ActivityIcon from '@/components/ActivityIcon';
import {
  dhakaTodayIso,
  formatDhakaDate,
  formatDhakaDateTime,
  formatDhakaTime,
  formatDuration,
  type ReconciliationPageDto,
  type ReconciliationRequestDto,
} from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';

// Activity data fetches time out after 15s: a hung request shows a clear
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
      throw new Error('Request took too long — please try Refresh.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

function reconStatusPill(status: string) {
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Pending
      </span>
    );
  }
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
        Approved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
      Rejected
    </span>
  );
}

function timesRange(start: string | null, end: string | null): string {
  if (!start) return '—';
  return end ? `${formatDhakaDateTime(start)} – ${formatDhakaTime(end)}` : formatDhakaDateTime(start);
}

export default function ReconciliationPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const canView = role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [requests, setRequests] = useState<ReconciliationRequestDto[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10, total: 0, totalPages: 0 });
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  // Detail drawer + review dialog
  const [selected, setSelected] = useState<ReconciliationRequestDto | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected' | null>(null);

  // Focus management: move focus into the drawer when it opens and hand
  // it back to the row that opened it when it closes, so keyboard users
  // are never stranded.
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerPrevFocus = useRef<Element | null>(null);
  const reviewRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!selected) return;
    drawerPrevFocus.current = document.activeElement;
    drawerRef.current?.focus();
    return () => {
      (drawerPrevFocus.current as HTMLElement | null)?.focus?.();
    };
  }, [selected]);
  // When the Approve/Reject panel opens, focus its remarks field.
  useEffect(() => {
    if (reviewDecision) reviewRef.current?.focus();
  }, [reviewDecision]);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);

  // Debounce the advisor search box (500ms).
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 500);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadRequests = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) clearClientFetchCache();
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '10' });
      if (statusFilter) qs.set('status', statusFilter);
      if (search) qs.set('search', search);
      const json = await api<{
        data: ReconciliationRequestDto[];
        pagination: ReconciliationPageDto['pagination'];
        pendingCount?: number;
      }>(`/api/activity/reconciliation?${qs.toString()}`);
      setRequests(json.data);
      setPagination(json.pagination);
      if (typeof json.pendingCount === 'number') setPendingCount(json.pendingCount);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load correction requests.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadRequests();
  }, [sessionStatus, canView, loadRequests]);

  // Escape closes the drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelected(null);
        setReviewDecision(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function openReview(decision: 'approved' | 'rejected') {
    setReviewDecision(decision);
    setReviewRemarks('');
    setReviewError('');
  }

  async function handleReview() {
    if (!selected || !reviewDecision) return;
    const clean = reviewRemarks.trim();
    if (reviewDecision === 'rejected' && !clean) {
      setReviewError('A reason is required to reject a correction request.');
      return;
    }
    if (clean.length > 500) {
      setReviewError('The review remarks must be 500 characters or fewer.');
      return;
    }
    setReviewSaving(true);
    setReviewError('');
    try {
      const json = await api<{ data: ReconciliationRequestDto }>(
        `/api/activity/reconciliation/${encodeURIComponent(selected.id)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: reviewDecision, reviewRemarks: clean }),
        },
      );
      setNotice(
        reviewDecision === 'approved'
          ? `Approved — ${json.data.advisorName}'s ${json.data.activityName} entry was corrected.`
          : `Rejected — ${json.data.advisorName} will see your reason on their My Activity page.`,
      );
      setSelected(null);
      setReviewDecision(null);
      await loadRequests();
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'Could not save the review.');
    } finally {
      setReviewSaving(false);
    }
  }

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

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Time Reconciliation</h1>
        <p className="mt-1 text-sm text-slate-500">
          Correction requests from advisors · Live data from Supabase
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {formatDhakaDate(dhakaTodayIso())} · Bangladesh Time (Asia/Dhaka)
        </p>
      </div>
      <div className="flex items-center gap-2">
        {pendingCount > 0 && (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">
            {pendingCount} pending
          </span>
        )}
        <button
          onClick={() => loadRequests(true)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>
    </div>
  );

  if (!canView) {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Not available for your role</h2>
          <p className="mt-1 text-sm text-slate-500">
            {role === 'advisor'
              ? 'Correction requests are reviewed by the Team Leader. Your own requests are on your My Activity page.'
              : 'Time Reconciliation is for the Team Leader and reviewers.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {header}

      {notice && (
        <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </Select>
        <Input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search by advisor name…"
          aria-label="Search by advisor name"
          className="min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        />
        <span className="text-sm text-slate-500">
          {pagination.total === 0 ? 'No requests' : `${pagination.total} request(s)`}
        </span>
      </div>

      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3 font-medium">Advisor</th>
              <th className="px-4 py-3 font-medium">Activity</th>
              <th className="px-4 py-3 font-medium">Original</th>
              <th className="px-4 py-3 font-medium">Requested</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Submitted</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && requests.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td colSpan={7} className="px-4 py-3">
                    <div className="h-4 animate-pulse rounded bg-slate-100" />
                  </td>
                </tr>
              ))
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                  No correction requests match these filters.
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => {
                    setSelected(r);
                    setReviewDecision(null);
                    setNotice('');
                  }}
                  className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50"
                >
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {r.advisorName}
                    <div className="text-xs font-normal text-slate-400">{r.employeeId}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <span className="inline-flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                        <ActivityIcon icon={r.icon} size={16} />
                      </span>
                      {r.activityName}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {r.originalSession ? (
                      timesRange(r.originalSession.startTime, r.originalSession.endTime)
                    ) : (
                      <span className="text-slate-500">Missed activity</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{timesRange(r.requestedStart, r.requestedEnd)}</td>
                  <td className="px-4 py-3 text-slate-700">{r.reason}</td>
                  <td className="px-4 py-3 text-slate-700">{formatDhakaDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{reconStatusPill(r.status)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
        <span>
          {pagination.total === 0
            ? 'No requests'
            : `Showing ${(pagination.page - 1) * pagination.pageSize + 1}–${Math.min(
                pagination.page * pagination.pageSize,
                pagination.total,
              )} of ${pagination.total} requests`}
        </span>
        <span className="flex items-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Previous
          </button>
          <span>
            Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            disabled={page >= pagination.totalPages || loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Next
          </button>
        </span>
      </div>
      <p className="mt-6 text-xs text-slate-400">
        Approving corrects the entry&apos;s times (or creates the missed activity) and records the original times
        in the audit log. Rejecting leaves the entry untouched. Click a row to see the full request.
      </p>

      {/* ---- Detail drawer ---- */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="Correction request details">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => {
              setSelected(null);
              setReviewDecision(null);
            }}
          />
          <div ref={drawerRef} tabIndex={-1} className="relative h-full w-full max-w-lg overflow-y-auto bg-white p-5 shadow-xl focus:outline-none">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Correction request</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {selected.advisorName} · {selected.employeeId}
                </p>
              </div>
              <button
                onClick={() => {
                  setSelected(null);
                  setReviewDecision(null);
                }}
                aria-label="Close"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Activity</dt>
                <dd className="mt-0.5 flex items-center gap-2 font-medium text-slate-900">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <ActivityIcon icon={selected.icon} size={16} />
                  </span>
                  {selected.activityName}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Original entry</dt>
                <dd className="mt-0.5 text-slate-700">
                  {selected.originalSession ? (
                    <>
                      {timesRange(selected.originalSession.startTime, selected.originalSession.endTime)}
                      {' · '}
                      {formatDuration(selected.originalSession.durationSeconds)}
                    </>
                  ) : (
                    'Missed activity — no entry yet'
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Requested times</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {timesRange(selected.requestedStart, selected.requestedEnd)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Reason</dt>
                <dd className="mt-0.5 text-slate-700">{selected.reason}</dd>
              </div>
              {selected.remarks && (
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Remarks</dt>
                  <dd className="mt-0.5 text-slate-700">{selected.remarks}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Submitted</dt>
                <dd className="mt-0.5 text-slate-700">{formatDhakaDateTime(selected.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Status</dt>
                <dd className="mt-0.5">{reconStatusPill(selected.status)}</dd>
              </div>
              {selected.status !== 'pending' && (
                <>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Reviewed by</dt>
                    <dd className="mt-0.5 text-slate-700">
                      {selected.reviewedBy || '—'}
                      {selected.reviewedAt && ` · ${formatDhakaDateTime(selected.reviewedAt)}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Team Leader&apos;s remarks
                    </dt>
                    <dd className="mt-0.5 text-slate-700">{selected.reviewRemarks || '—'}</dd>
                  </div>
                </>
              )}
            </dl>

            {isTeamLeader && selected.status === 'pending' && !reviewDecision && (
              <div className="mt-6 flex gap-2">
                <button
                  onClick={() => openReview('approved')}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Approve
                </button>
                <button
                  onClick={() => openReview('rejected')}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                >
                  Reject
                </button>
              </div>
            )}
            {isTeamLeader && selected.status === 'pending' && reviewDecision && (
              <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  {reviewDecision === 'approved' ? 'Approve this correction?' : 'Reject this correction?'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {reviewDecision === 'approved'
                    ? 'The entry’s times will be corrected (or the missed activity created). The original times stay in the audit log.'
                    : 'The entry stays exactly as it is. The advisor will see your reason.'}
                </p>
                <label className="mt-3 block">
                  <span className="text-xs font-medium text-slate-500">
                    Remarks {reviewDecision === 'rejected' ? <span className="text-red-600">*</span> : '(optional)'}{' '}
                    ({reviewRemarks.length}/500)
                  </span>
                  <Textarea
                    ref={reviewRef}
                    value={reviewRemarks}
                    onChange={(e) => setReviewRemarks(e.target.value)}
                    maxLength={500}
                    rows={3}
                    placeholder={
                      reviewDecision === 'rejected'
                        ? 'Why is this correction rejected?'
                        : 'Optional note for the advisor'
                    }
                    aria-label="Review remarks"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  />
                </label>
                {reviewError && (
                  <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    {reviewError}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={handleReview}
                    disabled={reviewSaving}
                    className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                      reviewDecision === 'approved'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-red-600 hover:bg-red-700'
                    }`}
                  >
                    {reviewSaving ? 'Saving…' : reviewDecision === 'approved' ? 'Confirm Approve' : 'Confirm Reject'}
                  </button>
                  <button
                    onClick={() => setReviewDecision(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {!isTeamLeader && selected.status === 'pending' && (
              <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500">
                Reviewers are read-only — only the Team Leader can approve or reject.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
