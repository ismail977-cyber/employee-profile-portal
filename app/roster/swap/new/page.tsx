// Submit Roster Swap Request — advisors only.
//
// Flow: pick a Swap Effective Date (loads that month's grid), pick a
// Swap Partner, review the auto-filled current shifts, choose the
// proposed shifts (prefilled with each other's current shift), give a
// reason, then Review the official request format and either Save Draft
// or Submit Request. Original shifts are read-only — the user can never
// edit them. Spelling note: the sheet value is "Regine".
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { DatePicker, Select, Textarea } from '@/components/ui';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { swapApi, type SwapRequest } from '@/lib/swap';
import {
  dhakaTodayIso,
  formatDhakaDate,
  type RosterMonthAdvisor,
  type RosterMonthResponse,
} from '@/lib/activity-format';
import { rosterApi, shiftLabel, useOwnIHelpId } from '@/components/swap-helpers';
import { isReviewerRole } from '@/lib/roles';

type Step = 'form' | 'review' | 'done';

export default function NewSwapRequestPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdvisor = role === 'advisor';
  const canView = role === 'advisor' || role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const todayIso = dhakaTodayIso();
  const { iHelpId: ownIHelpId, loading: ownLoading, error: ownError } = useOwnIHelpId();

  const [effectiveDate, setEffectiveDate] = useState(todayIso);
  const [partnerIHelpId, setPartnerIHelpId] = useState('');
  const [requesterProposed, setRequesterProposed] = useState('');
  const [partnerProposed, setPartnerProposed] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<SwapRequest | null>(null);

  // ---- Month grids, cached per month ----
  const [grids, setGrids] = useState<Record<string, RosterMonthResponse>>({});
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState('');

  const loadGrid = async (year: number, month: number) => {
    const key = `${year}-${month}`;
    if (grids[key]) return;
    setGridLoading(true);
    setGridError('');
    try {
      const json = await rosterApi<{ data: RosterMonthResponse }>(
        `/api/roster/month?year=${year}&month=${month}`,
      );
      setGrids((prev) => ({ ...prev, [key]: json.data }));
    } catch (e) {
      setGridError(e instanceof Error ? e.message : 'Could not load the roster.');
    } finally {
      setGridLoading(false);
    }
  };

  // Load the effective date's month whenever the date changes.
  useEffect(() => {
    if (!canView || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return;
    loadGrid(+effectiveDate.slice(0, 4), +effectiveDate.slice(5, 7));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveDate, canView]);

  const grid = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
    return grids[`${+effectiveDate.slice(0, 4)}-${+effectiveDate.slice(5, 7)}`] ?? null;
  }, [grids, effectiveDate]);

  const selfRow: RosterMonthAdvisor | undefined = useMemo(
    () => (ownIHelpId ? grid?.advisors.find((a) => a.iHelpId === ownIHelpId) : undefined),
    [grid, ownIHelpId],
  );
  const partnerRow: RosterMonthAdvisor | undefined = useMemo(
    () => (partnerIHelpId ? grid?.advisors.find((a) => a.iHelpId === partnerIHelpId) : undefined),
    [grid, partnerIHelpId],
  );

  const dateIndex = useMemo(
    () => grid?.dates.findIndex((d) => d.date === effectiveDate) ?? -1,
    [grid, effectiveDate],
  );
  const requesterCell = dateIndex >= 0 ? selfRow?.cells[dateIndex] : undefined;
  const partnerCell = dateIndex >= 0 ? partnerRow?.cells[dateIndex] : undefined;
  const requesterCurrent = shiftLabel(requesterCell);
  const partnerCurrent = shiftLabel(partnerCell);

  // Valid proposed shifts: every on-shift label present in the loaded
  // month grid, plus OFF.
  const proposedOptions = useMemo(() => {
    const set = new Set<string>();
    for (const adv of grid?.advisors ?? []) {
      for (const cell of adv.cells ?? []) {
        if (cell?.status === 'on-shift' && cell.label) set.add(cell.label);
      }
    }
    set.add('OFF');
    return [...set].sort();
  }, [grid]);

  // Prefill the proposed shifts with each other's current shift (a
  // straight swap) whenever the partner or the date changes.
  useEffect(() => {
    if (!partnerRow || !requesterCell || !partnerCell) return;
    setRequesterProposed(partnerCurrent);
    setPartnerProposed(requesterCurrent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerIHelpId, effectiveDate, grid]);

  const partnerOptions = useMemo(
    () => (grid?.advisors ?? []).filter((a) => a.iHelpId !== ownIHelpId),
    [grid, ownIHelpId],
  );

  function validate(): string {
    if (!effectiveDate) return 'Please choose a Swap Effective Date.';
    if (!grid) return 'The roster for that month is still loading — please wait a moment and try again.';
    if (dateIndex < 0) return 'That date is not in the roster. Please pick a date shown in the roster month.';
    if (!selfRow) return 'Your roster row could not be found for this month. Please check with the Team Leader.';
    if (!partnerIHelpId || !partnerRow) return 'Please choose a Swap Partner.';
    if (!requesterCell || requesterCell.status === 'no-roster' || !requesterCell.raw) {
      return 'You have no shift recorded on that date, so there is nothing to swap. Please pick another date.';
    }
    if (requesterCell.status === 'regine') {
      return 'You are on Regine that day — a Regine day cannot be swapped. Please pick another date.';
    }
    if (!partnerCell || partnerCell.status === 'no-roster' || !partnerCell.raw) {
      return `${partnerRow.name} has no shift recorded on that date. Please pick another date or partner.`;
    }
    if (partnerCell.status === 'regine') {
      return `${partnerRow.name} is on Regine that day — a Regine day cannot be swapped. Please pick another date or partner.`;
    }
    if (!requesterProposed || !proposedOptions.includes(requesterProposed)) {
      return 'Please choose a valid proposed shift for yourself (a shift from the roster, or OFF).';
    }
    if (!partnerProposed || !proposedOptions.includes(partnerProposed)) {
      return 'Please choose a valid proposed shift for your partner (a shift from the roster, or OFF).';
    }
    if (!reason.trim()) return 'Please write a Swap Reason — it is required.';
    if (reason.trim().length > 1000) return 'The Swap Reason must be 1000 characters or fewer.';
    if (remarks.trim().length > 1000) return 'Additional Remarks must be 1000 characters or fewer.';
    return '';
  }

  function handleReview() {
    setError('');
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setStep('review');
  }

  async function handleSubmit(submit: boolean) {
    setError('');
    const problem = validate();
    if (problem) {
      setError(problem);
      setStep('form');
      return;
    }
    setSaving(true);
    try {
      const json = await swapApi<{ data: { request: SwapRequest } }>('/api/roster/swap/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerIHelpId,
          effectiveDate,
          requesterProposedRaw: requesterProposed,
          partnerProposedRaw: partnerProposed,
          reason: reason.trim(),
          remarks: remarks.trim(),
          submit,
        }),
      });
      setCreated(json.data.request);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the request.');
    } finally {
      setSaving(false);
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

  if (role === 'viewer') {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Roster Swap Request</h1>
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

  if (!isAdvisor) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Roster Swap Request</h1>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Only advisors submit swap requests</h2>
          <p className="mt-1 text-sm text-slate-500">
            Swap requests are submitted by advisors. Team Leader and reviewer accounts review them in{' '}
            <Link href="/roster/swap/approvals" className="font-medium text-brand-700 hover:underline">
              Swap Approval Management
            </Link>
            .
          </p>
        </div>
      </div>
    );
  }

  const myName = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';

  // ---- Done state ----
  if (step === 'done' && created) {
    return (
      <div>
        <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm">
          <h1 className="text-xl font-bold text-emerald-900">
            {created.status === 'draft' ? 'Draft saved' : 'Swap request submitted'}
          </h1>
          <p className="mt-2 text-sm text-emerald-800">
            Request ID: <span className="font-mono font-semibold">{created.requestCode}</span>
          </p>
          <p className="mt-1 text-sm text-emerald-800">
            {created.status === 'draft'
              ? 'Your draft is saved. You can submit it later from My Swap Requests.'
              : `It is now waiting for Team Leader approval. You will be notified once the Team Leader decides.`}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/roster/swap/requests"
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              View My Swap Requests
            </Link>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => {
                setCreated(null);
                setStep('form');
                setReason('');
                setRemarks('');
                setPartnerIHelpId('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Submit another request
            </UiSdkButton>
          </div>
        </div>
      </div>
    );
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-brand-500 disabled:opacity-60';

  return (
    <div>

      <h1 className="text-2xl font-bold text-slate-900">Roster Swap Request</h1>
      <p className="mt-1 text-sm text-slate-500">
        Swap one day’s shift with another advisor. The Team Leader approves directly —
        only then are the shifts written to Google Sheets.
      </p>

      {ownError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {ownError}
        </div>
      )}
      {gridError && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {gridError}
        </div>
      )}

      {step === 'form' && (
        <div className="mt-6 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {/* (1) Swap Effective Date */}
          <label className="block max-w-xs">
            <span className="text-xs font-medium text-slate-500">
              Swap Effective Date <span className="text-red-600">*</span>
            </span>
            <DatePicker
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              aria-label="Swap Effective Date"
              className={inputClass}
            />
            {gridLoading && <span className="mt-1 block text-xs text-slate-400">Loading that month’s roster…</span>}
            {grid && grid.title && <span className="mt-1 block text-xs text-slate-400">{grid.title}</span>}
          </label>

          {/* (2) Swap Partner */}
          <label className="block max-w-md">
            <span className="text-xs font-medium text-slate-500">
              Swap Partner <span className="text-red-600">*</span>
            </span>
            <Select
              value={partnerIHelpId}
              onChange={(e) => setPartnerIHelpId(e.target.value)}
              disabled={ownLoading || !grid}
              aria-label="Swap Partner"
              className={inputClass}
            >
              <option value="">Select an advisor…</option>
              {partnerOptions.map((a) => (
                <option key={a.iHelpId || a.name} value={a.iHelpId}>
                  {a.name} ({a.iHelpId || 'no I-help ID'}){a.designation ? ` — ${a.designation}` : ''}
                </option>
              ))}
            </Select>
          </label>

          {/* (3) Read-only current shifts */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Requested by (you)</h2>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Name</dt><dd className="font-medium text-slate-900">{selfRow?.name || myName}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">I-help ID</dt><dd className="font-mono text-slate-800">{ownIHelpId || '—'}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Designation</dt><dd className="text-slate-800">{selfRow?.designation || '—'}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Current shift on {formatDhakaDate(effectiveDate)}</dt><dd className="font-semibold text-slate-900">{partnerIHelpId ? requesterCurrent : '—'}</dd></div>
              </dl>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Swap Partner</h2>
              {partnerRow ? (
                <dl className="mt-2 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Name</dt><dd className="font-medium text-slate-900">{partnerRow.name}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">I-help ID</dt><dd className="font-mono text-slate-800">{partnerRow.iHelpId || '—'}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Designation</dt><dd className="text-slate-800">{partnerRow.designation || '—'}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-slate-500">Current shift on {formatDhakaDate(effectiveDate)}</dt><dd className="font-semibold text-slate-900">{partnerCurrent}</dd></div>
                </dl>
              ) : (
                <p className="mt-2 text-sm text-slate-500">Choose a Swap Partner above to see their current shift.</p>
              )}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Original shifts are shown read-only — they come from the roster sheet and cannot be edited here.
          </p>

          {/* (4) Proposed shifts */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-500">
                Your proposed shift <span className="text-red-600">*</span>
              </span>
              <Select
                value={requesterProposed}
                onChange={(e) => setRequesterProposed(e.target.value)}
                disabled={!partnerRow}
                aria-label="Your proposed shift"
                className={inputClass}
              >
                <option value="">Select a shift…</option>
                {proposedOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
              <span className="mt-1 block text-xs text-slate-400">Prefilled with your partner’s current shift.</span>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">
                Partner’s proposed shift <span className="text-red-600">*</span>
              </span>
              <Select
                value={partnerProposed}
                onChange={(e) => setPartnerProposed(e.target.value)}
                disabled={!partnerRow}
                aria-label="Partner’s proposed shift"
                className={inputClass}
              >
                <option value="">Select a shift…</option>
                {proposedOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
              <span className="mt-1 block text-xs text-slate-400">Prefilled with your current shift.</span>
            </label>
          </div>

          {/* (5) Reason / remarks */}
          <label className="block">
            <span className="text-xs font-medium text-slate-500">
              Swap Reason <span className="text-red-600">*</span> ({reason.length}/1000)
            </span>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Why do you need this swap?"
              aria-label="Swap Reason"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Additional Remarks (optional, {remarks.length}/1000)</span>
            <Textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="Anything else your partner or the Team Leader should know"
              aria-label="Additional Remarks"
              className={inputClass}
            />
          </label>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={handleReview}
              disabled={ownLoading || gridLoading}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Review
            </UiSdkButton>
          </div>
        </div>
      )}

      {step === 'review' && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">Review your request</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Check everything below. Saving as a draft keeps it private until you submit it; submitting sends it
            to the Team Leader for approval.
          </p>

          {/* Official request format (preview — Request ID is assigned on submit) */}
          <div className="mt-5 space-y-5 border-t border-slate-200 pt-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">ROSTER SWAP REQUEST</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Request ID: <span className="font-semibold text-slate-800">Assigned on submit</span>
              </p>
              <p className="mt-0.5 text-sm text-slate-500">Request Submission Date: {formatDhakaDate(todayIso)}</p>
              <p className="mt-0.5 text-sm text-slate-500">
                Swap Effective Date: <span className="font-semibold text-slate-800">{formatDhakaDate(effectiveDate)}</span>
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Requested by</h4>
                <p className="mt-2 font-semibold text-slate-900">{selfRow?.name || myName}</p>
                <p className="mt-1 text-slate-700">I-help ID: <span className="font-mono">{ownIHelpId || '—'}</span></p>
                <p className="mt-1 text-slate-700">Designation: {selfRow?.designation || '—'}</p>
                <p className="mt-1 text-slate-700">Current shift: <span className="font-medium">{requesterCurrent}</span></p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Swap Partner</h4>
                <p className="mt-2 font-semibold text-slate-900">{partnerRow?.name || '—'}</p>
                <p className="mt-1 text-slate-700">I-help ID: <span className="font-mono">{partnerRow?.iHelpId || '—'}</span></p>
                <p className="mt-1 text-slate-700">Designation: {partnerRow?.designation || '—'}</p>
                <p className="mt-1 text-slate-700">Current shift: <span className="font-medium">{partnerCurrent}</span></p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 text-sm">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Before Swap</h4>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                  <li className="flex flex-wrap justify-between gap-2"><span>{selfRow?.name || myName}</span><span className="font-semibold">{requesterCurrent}</span></li>
                  <li className="flex flex-wrap justify-between gap-2"><span>{partnerRow?.name}</span><span className="font-semibold">{partnerCurrent}</span></li>
                </ol>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">After Swap</h4>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                  <li className="flex flex-wrap justify-between gap-2"><span>{selfRow?.name || myName}</span><span className="font-semibold">{requesterProposed}</span></li>
                  <li className="flex flex-wrap justify-between gap-2"><span>{partnerRow?.name}</span><span className="font-semibold">{partnerProposed}</span></li>
                </ol>
              </div>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Swap Reason</h4>
                <p className="mt-1 whitespace-pre-wrap text-slate-800">{reason.trim()}</p>
              </div>
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Additional Remarks</h4>
                <p className="mt-1 whitespace-pre-wrap text-slate-800">{remarks.trim() || '—'}</p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-200 pt-4 text-sm">
              <div><dt className="text-xs font-medium text-slate-500">Partner Confirmation</dt><dd className="mt-0.5 font-semibold text-slate-800">Pending</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">Team Leader Approval</dt><dd className="mt-0.5 font-semibold text-slate-800">Pending</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">Request Status</dt><dd className="mt-0.5 font-semibold text-slate-800">Pending Partner Confirmation (or Draft)</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">Submitted by</dt><dd className="mt-0.5 text-slate-800">{selfRow?.name || myName}</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">Approved by</dt><dd className="mt-0.5 text-slate-800">—</dd></div>
              <div><dt className="text-xs font-medium text-slate-500">Approval Date &amp; Time</dt><dd className="mt-0.5 text-slate-800">—</dd></div>
            </dl>
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => handleSubmit(true)}
              disabled={saving}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? 'Submitting…' : 'Submit Request'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => handleSubmit(false)}
              disabled={saving}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Draft'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setStep('form')}
              disabled={saving}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to edit
            </UiSdkButton>
          </div>
        </div>
      )}

    </div>
  );
}
