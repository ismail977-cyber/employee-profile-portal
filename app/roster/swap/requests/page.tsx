// My Swap Requests — advisors only. Two tabs: "Submitted by me" and
// "Received" (where I am the partner). Detail opens in a drawer with
// the full official request format, the audit timeline, and action
// buttons by state and role. Team Leader / reviewers land here only to be
// guided to Swap Approval Management (they have no advisor identity).
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle, Tabs, TabsList, TabsPanel, TabsTab, Textarea } from '@/components/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import SwapRequestDetail, { type SwapAuditEntry } from '@/components/SwapRequestDetail';
import { swapApi, type SwapRequest } from '@/lib/swap';
import { formatDhakaDate } from '@/lib/activity-format';
import { ConfirmBox, StatusBadge, useOwnIHelpId } from '@/components/swap-helpers';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

type Tab = 'submitted' | 'received';

export default function MySwapRequestsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const isTlOrReviewer = role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const { iHelpId: ownIHelpId, loading: ownLoading, error: ownError } = useOwnIHelpId();

  const [requests, setRequests] = useState<SwapRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('submitted');

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const json = await swapApi<{ data: { requests: SwapRequest[] } }>('/api/roster/swap/requests');
      setRequests(json.data.requests ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your swap requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && isAdvisor) loadList();
    else if (sessionStatus === 'authenticated') setLoading(false);
  }, [sessionStatus, isAdvisor, loadList]);

  const submitted = useMemo(
    () => requests.filter((r) => r.requesterIHelpId === ownIHelpId),
    [requests, ownIHelpId],
  );
  const received = useMemo(
    () => requests.filter((r) => r.partnerIHelpId === ownIHelpId),
    [requests, ownIHelpId],
  );
  const shown = tab === 'submitted' ? submitted : received;

  // ---- Detail drawer ----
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
    setConfirmAction(null);
    setActionRemarks('');
    setActionError('');
  };

  // ---- Actions (inline confirm step, ReconciliationForm pattern) ----
  const [confirmAction, setConfirmAction] = useState<'accept' | 'reject' | 'cancel' | 'submit' | null>(null);
  const [actionRemarks, setActionRemarks] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function runAction() {
    if (!detail || !confirmAction) return;
    setActionBusy(true);
    setActionError('');
    try {
      let url = '';
      let body: Record<string, unknown> = {};
      if (confirmAction === 'accept' || confirmAction === 'reject') {
        url = `/api/roster/swap/requests/${encodeURIComponent(detail.id)}/partner`;
        body = { decision: confirmAction === 'accept' ? 'accepted' : 'rejected', remarks: actionRemarks.trim() || undefined };
      } else if (confirmAction === 'cancel') {
        url = `/api/roster/swap/requests/${encodeURIComponent(detail.id)}/cancel`;
      } else {
        url = `/api/roster/swap/requests/${encodeURIComponent(detail.id)}/submit`;
      }
      await swapApi<{ data: { request: SwapRequest } }>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setConfirmAction(null);
      setActionRemarks('');
      await loadList();
      await loadDetail(detail.id);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not complete that action.');
    } finally {
      setActionBusy(false);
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
        <h1 className="text-2xl font-bold text-slate-900">My Swap Requests</h1>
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

  if (isTlOrReviewer) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Swap Requests</h1>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Swap requests are managed in Swap Approval Management</h2>
          <p className="mt-1 text-sm text-slate-500">
            This page is for advisors’ own requests. As {roleLabel(role)} you
            review every request in Swap Approval Management.
          </p>
          <Link
            href="/roster/swap/approvals"
            className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Go to Swap Approval Management
          </Link>
        </div>
      </div>
    );
  }

  const selected = detail ?? requests.find((r) => r.id === selectedId) ?? null;
  const iAmPartner = !!selected && selected.partnerIHelpId === ownIHelpId;
  const iAmRequester = !!selected && selected.requesterIHelpId === ownIHelpId;
  const canPartnerDecide = !!selected && selected.status === 'pending_partner' && iAmPartner;
  const canCancel =
    !!selected && iAmRequester && ['draft', 'pending_partner', 'pending_tl'].includes(selected.status);
  const canSubmit = !!selected && iAmRequester && selected.status === 'draft';

  return (
    <div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Swap Requests</h1>
          <p className="mt-1 text-sm text-slate-500">
            Requests you submitted, and requests where another advisor asked you to swap.
          </p>
        </div>
        <Link
          href="/roster/swap/new"
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          New Swap Request
        </Link>
      </div>

      {ownError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {ownError}
        </div>
      )}

      {/* ---- Tabs ---- */}
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList aria-label="Swap requests" className="mt-6 flex gap-1 text-sm">
          <TabsTab value="submitted" className="rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 data-[selected]:bg-brand-50 data-[selected]:font-semibold data-[selected]:text-brand-700">
            Submitted by me ({submitted.length})
          </TabsTab>
          <TabsTab value="received" className="rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 data-[selected]:bg-brand-50 data-[selected]:font-semibold data-[selected]:text-brand-700">
            Received ({received.length})
          </TabsTab>
        </TabsList>

        <TabsPanel value={tab}>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || ownLoading ? (
        <div className="mt-4 space-y-4">
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-sm font-semibold text-slate-900">
            {tab === 'submitted' ? 'You have not submitted any swap requests yet.' : 'No advisor has asked you to swap yet.'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {tab === 'submitted' ? (
              <>
                <Link href="/roster/swap/new" className="font-medium text-brand-700 hover:underline">
                  Submit a roster swap request
                </Link>{' '}
                to swap one day’s shift with another advisor.
              </>
            ) : (
              'When another advisor picks you as their swap partner, their request will appear here.'
            )}
          </p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="px-4 py-3 font-medium">Request ID</th>
                <th scope="col" className="px-4 py-3 font-medium">{tab === 'submitted' ? 'Swap Partner' : 'Requested By'}</th>
                <th scope="col" className="px-4 py-3 font-medium">Date</th>
                <th scope="col" className="px-4 py-3 font-medium">Before → After</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-800">{r.requestCode}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-800">
                    {tab === 'submitted' ? r.partnerName : r.requesterName}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{formatDhakaDate(r.effectiveDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                    {r.requesterCurrentLabel} → {r.requesterProposedRaw}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5"><StatusBadge status={r.status} /></td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <UiSdkButton variant="unstyled" size="unstyled"
                      onClick={() => openDetail(r.id)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      View
                    </UiSdkButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      </TabsPanel>
      </Tabs>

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
                  {/* ---- Action buttons by state and role ---- */}
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    {canPartnerDecide && (
                      <div className="space-y-3">
                        <p className="text-sm font-semibold text-slate-900">
                          {selected.requesterName} asked you to swap — please confirm or reject.
                        </p>
                        <label className="block">
                          <span className="text-xs font-medium text-slate-500">Remarks (optional)</span>
                          <Textarea
                            value={actionRemarks}
                            onChange={(e) => setActionRemarks(e.target.value)}
                            rows={2}
                            maxLength={1000}
                            placeholder="Anything to add for the requester or the Team Leader"
                            aria-label="Partner remarks"
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => setConfirmAction('accept')}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                          >
                            Accept swap
                          </UiSdkButton>
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => setConfirmAction('reject')}
                            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                          >
                            Reject swap
                          </UiSdkButton>
                        </div>
                      </div>
                    )}
                    {canSubmit && (
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => setConfirmAction('submit')}
                        className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
                      >
                        Submit Request
                      </UiSdkButton>
                    )}
                    {canCancel && (
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => setConfirmAction('cancel')}
                        className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                      >
                        Cancel Request
                      </UiSdkButton>
                    )}
                    {!canPartnerDecide && !canSubmit && !canCancel && (
                      <p className="text-sm text-slate-500">
                        No actions are available for this request in its current state.
                      </p>
                    )}

                    {actionError && (
                      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                        {actionError}
                      </p>
                    )}

                    {confirmAction === 'accept' && (
                      <ConfirmBox
                        title="Accept this swap?"
                        body="Your partner and the Team Leader will be notified, and the request moves to Team Leader approval."
                        confirmLabel="Yes, accept"
                        onConfirm={runAction}
                        onCancel={() => setConfirmAction(null)}
                        busy={actionBusy}
                      />
                    )}
                    {confirmAction === 'reject' && (
                      <ConfirmBox
                        title="Reject this swap?"
                        body="The requester will be notified. This cannot be undone."
                        confirmLabel="Yes, reject"
                        onConfirm={runAction}
                        onCancel={() => setConfirmAction(null)}
                        busy={actionBusy}
                        danger
                      />
                    )}
                    {confirmAction === 'submit' && (
                      <ConfirmBox
                        title="Submit this request?"
                        body="It will go straight to the Team Leader for approval."
                        confirmLabel="Yes, submit"
                        onConfirm={runAction}
                        onCancel={() => setConfirmAction(null)}
                        busy={actionBusy}
                      />
                    )}
                    {confirmAction === 'cancel' && (
                      <ConfirmBox
                        title="Cancel this request?"
                        body="The request will be cancelled. This cannot be undone."
                        confirmLabel="Yes, cancel"
                        onConfirm={runAction}
                        onCancel={() => setConfirmAction(null)}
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
