'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { Select, Textarea } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import {
  formatDate,
  type Lead,
  type LeadHistoryEntry,
  type LeadHistoryResponse,
  type LeadUpdateResponse,
} from '@/lib/types';

const EDIT_STATUS_OPTIONS = [
  'Pending',
  'Interested',
  'Highly Interested',
  'Payment Pending',
  'Purchased',
  'Not Interested',
];

const CALLING_STATUS_OPTIONS = [
  'Not Called',
  '1st Call Done',
  '2nd Call Done',
  'Not Reachable',
  'Not Interested',
  'Switched Off',
  'Purchased',
];

// The lead last called from this tab, kept outside the component so Hang Up
// is still there if the drawer is closed and reopened during the call.
let lastCalledLeadId = '';

function changedFields(entry: LeadHistoryEntry): { label: string; from: string; to: string }[] {
  const out: { label: string; from: string; to: string }[] = [];
  if (entry.oldStatus !== entry.newStatus)
    out.push({ label: 'Lead Status', from: entry.oldStatus || '—', to: entry.newStatus });
  if (entry.oldCallingStatus !== entry.newCallingStatus)
    out.push({ label: 'Calling Status', from: entry.oldCallingStatus || '—', to: entry.newCallingStatus });
  if (entry.oldRemarks !== entry.newRemarks)
    out.push({ label: 'Remarks', from: entry.oldRemarks || '—', to: entry.newRemarks });
  if (entry.oldFollowUpNote !== entry.newFollowUpNote)
    out.push({ label: 'Follow-up Note', from: entry.oldFollowUpNote || '—', to: entry.newFollowUpNote });
  if (entry.newExpiry === 'Removed')
    out.push({ label: 'Lead', from: 'Active', to: 'Removed from portal' });
  else if (entry.newExpiry)
    out.push({ label: 'Next follow-up expiry', from: '—', to: formatDate(entry.newExpiry) });
  return out;
}

function formatTimestamp(ts: string): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// The leads list already holds every field this drawer shows, so the page
// passes the clicked row as `initialLead` and the drawer opens instantly —
// it never waits on a lead fetch to render. Only the follow-up history is
// fetched after open, in the background, and it never blocks the drawer.
// `initialLead` is optional: when it is missing (e.g. a deep link), the
// drawer falls back to fetching the lead first.
export default function LeadDetailDrawer({
  leadId,
  initialLead,
  onClose,
  onSaved,
  onDeleted,
  onHealed,
  readOnly,
}: {
  leadId: string;
  initialLead?: Lead | null;
  onClose: () => void;
  onSaved: (updated: Lead) => void;
  /** QA accounts open the drawer read-only: every field is disabled and
   *  there is no Save button. The API routes and Apps Script also block
   *  QA writes server-side — this only hides the controls. */
  readOnly?: boolean;
  /** Called when a save trashed the lead (both statuses Not Interested
   *  — soft delete, the sheet row stays). The parent drops the row from
   *  the list, refetches the list + stats at once, and closes the
   *  drawer. mirrorError reports whether the portal mirror PATCH failed
   *  — when set the parent warns instead of silently showing the lead
   *  in the main list. */
  onDeleted: (leadId: string, mirrorError?: string) => void;
  /** Called when a save healed a drifted lead (the row this drawer
   *  opened no longer held it, so the server saved it at its correct
   *  row and the lead's id changed). The parent swaps the old row for
   *  the corrected one and refetches the list + stats at once, so no
   *  stale row stays in the list. */
  onHealed: (oldLeadId: string, updated: Lead) => void;
}) {
  const [lead, setLead] = useState<Lead | null>(initialLead || null);
  const [history, setHistory] = useState<LeadHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [loading, setLoading] = useState(!initialLead);
  const [error, setError] = useState('');

  const [status, setStatus] = useState(initialLead ? initialLead.status : '');
  const [callingStatus, setCallingStatus] = useState(initialLead ? initialLead.callingStatus : '');
  const [remarks, setRemarks] = useState(initialLead ? initialLead.remarks || '' : '');
  const [followUpNote, setFollowUpNote] = useState(initialLead ? initialLead.followUpNote || '' : '');
  const [touched, setTouched] = useState({ status: false, callingStatus: false, remarks: false, followUpNote: false });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCall, setConfirmCall] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callMsg, setCallMsg] = useState('');
  const [callError, setCallError] = useState('');
  const [callPlaced, setCallPlaced] = useState(() => lastCalledLeadId === leadId);
  const [hangingUp, setHangingUp] = useState(false);

  async function placeCall() {
    setCalling(true); setCallMsg(''); setCallError('');
    try {
      const res = await fetch('/api/leads/call', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `Call failed: the server sent an unexpected reply (HTTP ${res.status}). Please try again.`);
      setCallMsg(json.message || 'Calling…');
      setConfirmCall(false);
      lastCalledLeadId = leadId;
      setCallPlaced(true);
      loadHistory();
    } catch (e) {
      setCallError(e instanceof Error ? e.message : 'Call failed. Please try again.');
    } finally { setCalling(false); }
  }

  async function hangUp() {
    setHangingUp(true); setCallMsg(''); setCallError('');
    try {
      const res = await fetch('/api/leads/call/hangup', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `Hang up failed: the server sent an unexpected reply (HTTP ${res.status}). If the call is still active, end it in i-help.`);
      setCallMsg(json.message || 'Call ended.');
      lastCalledLeadId = '';
      setCallPlaced(false);
    } catch (e) {
      setCallError(e instanceof Error ? e.message : 'Hang up failed. Please end the call in i-help.');
    } finally { setHangingUp(false); }
  }

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await clientFetch(`/api/lead/${encodeURIComponent(leadId)}/history`);
      const json = (await res.json()) as LeadHistoryResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || `History sync failed (HTTP ${res.status}).`);
      setHistory(json.data || []);
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : 'Could not load follow-up history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    let cancelled = false;
    // History loads in the background; it never blocks the drawer.
    loadHistory();
    // Only fetch the lead itself when the list row was not passed in.
    if (!initialLead) {
      (async () => {
        setLoading(true);
        setError('');
        try {
          const res = await clientFetch(`/api/lead/${encodeURIComponent(leadId)}`);
          const json = (await res.json()) as { ok: boolean; data?: Lead; error?: string };
          if (cancelled) return;
          if (!res.ok || !json.ok || !json.data) throw new Error(json.error || `Lead sync failed (HTTP ${res.status}).`);
          const l = json.data;
          setLead(l);
          setStatus(l.status);
          setCallingStatus(l.callingStatus);
          setRemarks(l.remarks || '');
          setFollowUpNote(l.followUpNote || '');
          setTouched({ status: false, callingStatus: false, remarks: false, followUpNote: false });
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load this lead.');
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [leadId, initialLead, loadHistory]);

  // Only the fields the advisor actually touched are sent — untouched
  // fields keep their sheet values. The expected* fields are the identity
  // fingerprint of the lead the advisor opened (see the server comment in
  // updateLead_): they prove the sheet row is still the SAME lead, so a
  // save can never land on the wrong row if rows shifted meanwhile.
  function buildBody(): Record<string, string> {
    const body: Record<string, string> = {};
    if (touched.status) body.status = status;
    if (touched.callingStatus) body.callingStatus = callingStatus;
    if (touched.remarks) body.remarks = remarks;
    if (touched.followUpNote) body.followUpNote = followUpNote;
    if (lead) {
      body.expectedPhoneDigits = lead.phoneDigits || '';
      body.expectedUserName = lead.userName || '';
      body.expectedSubmittedDate = lead.submittedDate || '';
    }
    return body;
  }

  async function save() {
    if (!lead) return;
    if (readOnly) return;
    const body = buildBody();
    if (Object.keys(body).length === 0) {
      setSaveSuccess('No changes to save.');
      return;
    }
    // Not Interested trash needs an explicit confirm first: when the
    // save leaves BOTH statuses Not Interested, the lead is removed from
    // the portal view and moved to the Not Interested Leads trash bin
    // (only the Team Leader can see it there and permanently delete it).
    // The Google Sheet row stays until the Team Leader deletes it.
    const effStatus = touched.status ? status : lead.status;
    const effCalling = touched.callingStatus ? callingStatus : lead.callingStatus;
    if (
      effStatus === 'Not Interested' &&
      effCalling === 'Not Interested' &&
      (touched.status || touched.callingStatus)
    ) {
      setConfirmDelete(true);
      return;
    }
    await doSave();
  }

  async function doSave() {
    if (!lead) return;
    const body = buildBody();
    if (Object.keys(body).length === 0) {
      setSaveSuccess('No changes to save.');
      return;
    }
    setSaving(true);
    setSaveError('');
    setSaveSuccess('');
    setConfirmDelete(false);
    try {
      const res = await clientFetch(`/api/lead/${encodeURIComponent(leadId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as LeadUpdateResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || `Save failed (HTTP ${res.status}).`);
      if (json.trashed) {
        // The lead is trashed (soft delete — the sheet row stays) and
        // gone from the main list: the parent removes the row, refetches
        // the list + stats at once, and closes this drawer. The mirror
        // status rides along so the parent can warn when the portal copy
        // did not update.
        onDeleted(leadId, json.mirrorError);
        return;
      }
      if (!json.data) throw new Error('Save succeeded but no lead was returned.');
      // Self-healed save: the row this drawer opened no longer held
      // the lead, so the server found it at its correct row and saved
      // it there. The lead's id changed — surface that in the success
      // message and let the parent swap the row + refetch, instead of
      // leaving the stale id in the list.
      const healed = json.healed === true && Boolean(json.oldLeadId) && json.data.leadId !== leadId;
      const healedNote = healed
        ? ` This lead had moved in the sheet — it is now ${json.data.leadId} (was ${json.oldLeadId}).`
        : '';
      setLead(json.data);
      setStatus(json.data.status);
      setCallingStatus(json.data.callingStatus);
      setRemarks(json.data.remarks || '');
      setFollowUpNote(json.data.followUpNote || '');
      setTouched({ status: false, callingStatus: false, remarks: false, followUpNote: false });
      const closedLabel =
        json.data.status === 'Purchased' || json.data.callingStatus === 'Purchased'
          ? 'purchased'
          : json.data.status === 'Not Interested'
            ? 'not interested'
            : '';
      setSaveSuccess(
        !json.changed
          ? `No changes to save.${healedNote}`
          : closedLabel
            ? `Saved. This lead is ${closedLabel} — no further follow-up needed.${healedNote}`
            : `Saved. Next follow-up expiry: ${formatDate(json.data.nextFollowUpExpiry)}.${healedNote}`,
      );
      await loadHistory();
      if (healed && json.oldLeadId) onHealed(json.oldLeadId, json.data);
      else onSaved(json.data);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save this lead.');
    } finally {
      setSaving(false);
    }
  }

  const selectClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 disabled:opacity-60';
  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500';

  // A closed lead (Purchased / Not Interested, or Purchased calling status)
  // needs no further follow-up — the drawer shows that instead of a
  // next follow-up date, and a save reports it instead of an expiry.
  const leadClosed =
    lead?.status === 'Purchased' ||
    lead?.status === 'Not Interested' ||
    lead?.callingStatus === 'Purchased';

  return (
    <Drawer side="right" open onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DrawerBackdrop />
      <DrawerContent className="flex h-full w-full max-w-md flex-col rounded-none border-l p-0">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <DrawerTitle className="text-lg font-bold text-slate-900">{lead ? lead.userName || lead.leadId : leadId}</DrawerTitle>
            <DrawerDescription className="mt-0.5 text-xs text-slate-500">
              {leadId}
              {lead?.submittedDate ? ` · Submitted ${formatDate(lead.submittedDate)}` : ''}
            </DrawerDescription>
          </div>
          <DrawerClose
            className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ✕
          </DrawerClose>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="mt-4 text-center text-sm text-slate-500">Loading lead…</p>
          ) : error || !lead ? (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error || 'Lead not found.'}
            </p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Advisor</dt>
                  <dd className="mt-0.5 text-slate-800">{lead.advisorName || 'Unassigned'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Course</dt>
                  <dd className="mt-0.5 text-slate-800">{lead.courseName || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Phone</dt>
                  <dd className="mt-0.5 text-slate-800">{lead.phoneNumber || '—'}</dd>
                  {lead.phoneNumber && !confirmCall && (
                    <UiSdkButton type="button" variant="success" className="mt-2 w-full" disabled={hangingUp}
                      onClick={() => { setConfirmCall(true); setCallMsg(''); setCallError(''); }}>
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      Call Now
                    </UiSdkButton>
                  )}
                  {lead.phoneNumber && confirmCall && (
                    <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5">
                      <p className="text-xs text-slate-700">Call <b>{lead.phoneNumber}</b> now via i-help?</p>
                      <div className="mt-2 flex gap-2">
                        <UiSdkButton type="button" variant="success" size="sm" className="flex-1" disabled={calling} onClick={placeCall}>
                          {calling ? 'Calling…' : 'Yes, Call'}
                        </UiSdkButton>
                        <UiSdkButton type="button" variant="outline" size="sm" className="flex-1" disabled={calling} onClick={() => setConfirmCall(false)}>
                          Cancel
                        </UiSdkButton>
                      </div>
                    </div>
                  )}
                  {callPlaced && !confirmCall && (
                    <UiSdkButton type="button" variant="destructive" className="mt-2 w-full" disabled={hangingUp} onClick={hangUp}>
                      <PhoneOff className="h-4 w-4" aria-hidden="true" />
                      {hangingUp ? 'Hanging up…' : 'Hang Up'}
                    </UiSdkButton>
                  )}
                  {callMsg && <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800">{callMsg}</p>}
                  {callError && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">{callError}</p>}
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Channel</dt>
                  <dd className="mt-0.5 text-slate-800">{lead.channel || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    {leadClosed ? 'Follow-up' : 'Next Follow-up Expiry'}
                  </dt>
                  <dd className="mt-0.5 text-slate-800">
                    {leadClosed ? (
                      'Closed — no follow-up needed'
                    ) : (
                      <>
                        {lead.deadline ? formatDate(lead.deadline) : '—'}
                        {lead.isOverdue ? ` · ${lead.daysOverdue}d overdue` : lead.isDueToday ? ' · Due today' : ''}
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Lead ID</dt>
                  <dd className="mt-0.5 text-slate-800">{lead.leadId}</dd>
                </div>
              </dl>

              <div className="mt-6 space-y-4 border-t border-slate-200 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">{readOnly ? 'Follow-up details' : 'Update follow-up'}</h3>
                <label className="block">
                  <span className="text-xs font-medium text-slate-500">Lead Status</span>
                  <Select
                    value={status}
                    disabled={saving || readOnly}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setTouched((t) => ({ ...t, status: true }));
                    }}
                    className={selectClass}
                  >
                    {lead.status === 'Not Set' && (
                      <option value="Not Set" disabled>
                        Not Set — choose a status
                      </option>
                    )}
                    {lead.status === 'Busy' && (
                      <option value="Busy" disabled>
                        Busy
                      </option>
                    )}
                    {EDIT_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-500">Calling Status</span>
                  <Select
                    value={callingStatus}
                    disabled={saving || readOnly}
                    onChange={(e) => {
                      setCallingStatus(e.target.value);
                      setTouched((t) => ({ ...t, callingStatus: true }));
                    }}
                    className={selectClass}
                  >
                    {lead.callingStatus === 'Not Set' && (
                      <option value="Not Set" disabled>
                        Not Set — choose a calling status
                      </option>
                    )}
                    {CALLING_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-500">Remarks</span>
                  <Textarea
                    value={remarks}
                    rows={3}
                    disabled={saving || readOnly}
                    onChange={(e) => {
                      setRemarks(e.target.value);
                      setTouched((t) => ({ ...t, remarks: true }));
                    }}
                    placeholder="Add a remark for this lead…"
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-500">Follow-up Calls Note</span>
                  <Textarea
                    value={followUpNote}
                    rows={3}
                    disabled={saving || readOnly}
                    onChange={(e) => {
                      setFollowUpNote(e.target.value);
                      setTouched((t) => ({ ...t, followUpNote: true }));
                    }}
                    placeholder="What happened on the call…"
                    className={inputClass}
                  />
                </label>
                {saveError && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    {saveError}
                  </p>
                )}
                {saveSuccess && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    {saveSuccess}
                  </p>
                )}
                {confirmDelete && (
                  <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    <p className="font-semibold">Move this lead to the Not Interested trash bin?</p>
                    <p className="mt-1">
                      Both Lead Status and Calling Status are Not Interested. Saving will remove this lead from the
                      portal and move it to the Not Interested Leads trash bin. The Google Sheet row stays until the
                      Team Leader permanently deletes it from there. Only the Team Leader can see the trash bin.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => doSave()}
                        disabled={saving}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {saving ? 'Moving…' : 'Move to trash bin'}
                      </UiSdkButton>
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => setConfirmDelete(false)}
                        disabled={saving}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </UiSdkButton>
                    </div>
                  </div>
                )}
                {readOnly ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                    You are viewing this lead as QA — read-only. QA accounts can check follow-up activity but
                    cannot change lead status.
                  </p>
                ) : (
                  <>
                    <UiSdkButton variant="unstyled" size="unstyled"
                      onClick={save}
                      disabled={saving}
                      className="w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      {saving ? 'Saving…' : 'Save'}
                    </UiSdkButton>
                    <p className="text-xs text-slate-500">
                      Saving writes to the Google Sheet straight away and adds one entry to the follow-up history below.
                      Every successful save renews the lead&apos;s validity for 5 more days. Setting both statuses to
                      Not Interested moves the lead to the Not Interested Leads trash bin.
                    </p>
                  </>
                )}
              </div>

              <div className="mt-6 border-t border-slate-200 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">Follow-up history</h3>
                {historyLoading ? (
                  <p className="mt-2 text-sm text-slate-500">Loading history…</p>
                ) : historyError ? (
                  <p className="mt-2 text-sm text-slate-500">{historyError}</p>
                ) : history.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">No follow-up updates yet for this lead.</p>
                ) : (
                  <ol className="mt-3 space-y-4">
                    {history.map((entry, i) => {
                      const changes = changedFields(entry);
                      return (
                        <li key={`${entry.timestamp}-${i}`} className="border-l-2 border-brand-200 pl-3">
                          <p className="text-xs text-slate-500">
                            {formatTimestamp(entry.timestamp)} · {entry.updatedByName || entry.updatedByEmail}
                            {entry.role === 'team-leader' ? ' · Team Leader' : ''}
                          </p>
                          {changes.length === 0 ? (
                            <p className="mt-1 text-sm text-slate-600">Saved with no changes.</p>
                          ) : (
                            <ul className="mt-1 space-y-1 text-sm text-slate-700">
                              {changes.map((c) => (
                                <li key={c.label}>
                                  <span className="font-medium">{c.label}:</span>{' '}
                                  <span className="text-slate-500">{c.from}</span> →{' '}
                                  <span className="font-medium">{c.to}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
