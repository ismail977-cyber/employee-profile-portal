// The official Roster Swap Request format, rendered identically wherever
// a request is shown in full (My Swap Requests detail, Approval
// Management detail). Every name / ID / shift comes from the request
// object — nothing is invented here. Spelling note: the sheet value is
// "Regine".
'use client';

import type { ReactNode } from 'react';
import type { SwapAuditEntry, SwapRequest } from '@/lib/swap';
import { formatDhakaDate, formatDhakaDateTime } from '@/lib/activity-format';
import { StatusBadge } from '@/components/swap-helpers';

export type { SwapAuditEntry } from '@/lib/swap';

function auditDetailsText(details: SwapAuditEntry['details']): string {
  if (details === null || details === undefined) return '';
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
}

function PersonBlock({
  title,
  name,
  iHelpId,
  designation,
  shift,
}: {
  title: string;
  name: string;
  iHelpId: string;
  designation: string;
  shift: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h4>
      <p className="mt-2 text-sm font-semibold text-slate-900">{name || '—'}</p>
      <dl className="mt-2 space-y-1 text-sm text-slate-700">
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">I-help ID</dt>
          <dd className="font-mono">{iHelpId || '—'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">Designation</dt>
          <dd>{designation || '—'}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">Current shift</dt>
          <dd className="font-medium">{shift || '—'}</dd>
        </div>
      </dl>
    </div>
  );
}

function SwapLine({ who, shift }: { who: string; shift: string }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
      <span className="text-slate-700">{who}</span>
      <span className="font-semibold text-slate-900">{shift || '—'}</span>
    </li>
  );
}

export default function SwapRequestDetail({
  request,
  audit,
  auditLoading,
  auditError,
  children,
}: {
  request: SwapRequest;
  audit?: SwapAuditEntry[];
  auditLoading?: boolean;
  auditError?: string;
  /** Action buttons rendered below the format (Approve / Reject /
   *  Accept / Cancel / Submit …), supplied by the hosting page. */
  children?: ReactNode;
}) {
  const partnerState =
    request.partnerDecision === 'accepted'
      ? 'Accepted'
      : request.partnerDecision === 'rejected'
        ? 'Rejected'
        : 'Pending';
  const tlState =
    request.tlDecision === 'approved'
      ? 'Approved'
      : request.tlDecision === 'rejected'
        ? 'Rejected'
        : 'Pending';
  const syncState = request.syncStatus ? String(request.syncStatus) : '—';

  return (
    <div className="space-y-5">
      {/* ---- Header: ID + status ---- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">ROSTER SWAP REQUEST</h3>
          <p className="mt-0.5 text-sm text-slate-500">
            Request ID: <span className="font-mono font-semibold text-slate-800">{request.requestCode}</span>
          </p>
          <p className="mt-0.5 text-sm text-slate-500">
            Request Submission Date: {formatDhakaDate(request.createdAt)}
          </p>
          <p className="mt-0.5 text-sm text-slate-500">
            Swap Effective Date: <span className="font-semibold text-slate-800">{formatDhakaDate(request.effectiveDate)}</span>
          </p>
        </div>
        <StatusBadge status={request.status} />
      </div>

      {/* ---- People ---- */}
      <div className="grid gap-3 sm:grid-cols-2">
        <PersonBlock
          title="Requested by"
          name={request.requesterName}
          iHelpId={request.requesterIHelpId}
          designation={request.requesterDesignation}
          shift={request.requesterCurrentLabel}
        />
        <PersonBlock
          title="Swap partner"
          name={request.partnerName}
          iHelpId={request.partnerIHelpId}
          designation={request.partnerDesignation}
          shift={request.partnerCurrentLabel}
        />
      </div>

      {/* ---- Before / After ---- */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Before Swap</h4>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            <SwapLine who={request.requesterName} shift={request.requesterCurrentLabel} />
            <SwapLine who={request.partnerName} shift={request.partnerCurrentLabel} />
          </ol>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">After Swap</h4>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            <SwapLine who={request.requesterName} shift={request.requesterProposedRaw} />
            <SwapLine who={request.partnerName} shift={request.partnerProposedRaw} />
          </ol>
        </div>
      </div>

      {/* ---- Reason / remarks ---- */}
      <div className="space-y-3 text-sm">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Swap Reason</h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-800">{request.reason || '—'}</p>
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Additional Remarks</h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-800">{request.remarks || '—'}</p>
        </div>
      </div>

      {/* ---- Confirmations ---- */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-4 text-sm">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Partner Confirmation</h4>
          <p className="mt-2 font-semibold text-slate-900">{partnerState}</p>
          {request.partnerDecisionAt && (
            <p className="mt-0.5 text-slate-500">{formatDhakaDateTime(request.partnerDecisionAt)}</p>
          )}
          {request.partnerRemarks && (
            <p className="mt-1 whitespace-pre-wrap text-slate-700">{request.partnerRemarks}</p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 p-4 text-sm">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Team Leader Approval</h4>
          <p className="mt-2 font-semibold text-slate-900">{tlState}</p>
          {request.tlRemarks && (
            <p className="mt-1 whitespace-pre-wrap text-slate-700">{request.tlRemarks}</p>
          )}
        </div>
      </div>

      {/* ---- Meta: submitted / approved / sync ---- */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-200 pt-4 text-sm">
        <div>
          <dt className="text-xs font-medium text-slate-500">Submitted by</dt>
          <dd className="mt-0.5 text-slate-800">
            {request.requesterName || request.createdByEmail || '—'}
            {request.createdByEmail && request.createdByEmail !== request.requesterName && (
              <span className="block text-xs text-slate-500">{request.createdByEmail}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Approved by</dt>
          <dd className="mt-0.5 text-slate-800">{request.tlDecidedBy || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Approval Date &amp; Time</dt>
          <dd className="mt-0.5 text-slate-800">
            {request.tlDecidedAt ? formatDhakaDateTime(request.tlDecidedAt) : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Sheet Sync</dt>
          <dd className="mt-0.5 text-slate-800">
            {syncState}
            {typeof request.syncAttempts === 'number' && request.syncAttempts > 0
              ? ` · ${request.syncAttempts} attempt${request.syncAttempts === 1 ? '' : 's'}`
              : ''}
            {request.syncCompletedAt ? ` · ${formatDhakaDateTime(request.syncCompletedAt)}` : ''}
          </dd>
        </div>
      </dl>
      {request.syncError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          Sync failed: {request.syncError}
        </p>
      )}

      {/* ---- Actions supplied by the hosting page ---- */}
      {children}

      {/* ---- Audit timeline ---- */}
      <div className="border-t border-slate-200 pt-4">
        <h4 className="text-sm font-semibold text-slate-900">Request history</h4>
        {auditLoading ? (
          <p className="mt-2 text-sm text-slate-500">Loading history…</p>
        ) : auditError ? (
          <p className="mt-2 text-sm text-slate-500">{auditError}</p>
        ) : !audit || audit.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No history entries yet for this request.</p>
        ) : (
          <ol className="mt-3 space-y-4">
            {audit.map((entry) => (
              <li key={entry.id} className="border-l-2 border-brand-200 pl-3">
                <p className="text-xs text-slate-500">
                  {formatDhakaDateTime(entry.createdAt)} · {entry.actorEmail}
                  {entry.actorRole ? ` · ${entry.actorRole}` : ''}
                </p>
                <p className="mt-1 text-sm font-medium text-slate-800">{entry.event}</p>
                {auditDetailsText(entry.details) && (
                  <p className="mt-0.5 text-sm text-slate-600">{auditDetailsText(entry.details)}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
