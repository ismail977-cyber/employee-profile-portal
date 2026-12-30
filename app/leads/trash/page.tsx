'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Select } from '@/components/ui';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import type { Lead, LeadsResponse } from '@/lib/types';

/** Not Interested Leads trash bin — Team Leader ONLY.
 *  Leads removed with Not Interested (both statuses) land here: the
 *  removal is a soft delete — the sheet row stays, and the portal hides
 *  the lead from the main views. Only the Team Leader can see this bin
 *  and permanently delete leads from it — one by one, or all at once
 *  (which deletes the sheet rows too). Advisors, reviewers, and viewers
 *  never see this page's data: the page shows them a "Team Leader only"
 *  notice (the same treatment as Swap Approval Management), and the API
 *  routes reject non-TL callers with 403. This page never fetches live
 *  (non-trashed) leads. */

// Removed-on dates arrive as ISO timestamptz; formatDate in lib/types
// expects yyyy-MM-dd, so format them locally in Dhaka time.
function formatRemovedAt(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });
}

export default function TrashPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';

  // Sign-in is enforced by middleware too; this keeps the page from
  // flashing data (or an error) if the session ends mid-visit.
  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [advisors, setAdvisors] = useState<{ name: string; email: string }[]>([]);
  const [assignChoice, setAssignChoice] = useState<Record<string, string>>({});
  const [confirmAssignId, setConfirmAssignId] = useState('');
  const [assigningId, setAssigningId] = useState('');

  const loadTrash = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) clearClientFetchCache();
    setLoading(true);
    setError('');
    try {
      const res = await clientFetch('/api/leads/trash');
      const json = (await res.json()) as LeadsResponse & { advisors?: { name: string; email: string }[] };
      if (!res.ok || !json.ok) throw new Error(json.error || `Trash sync failed (HTTP ${res.status}).`);
      setLeads(json.data || []);
      setAdvisors(json.advisors || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the trash bin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isTeamLeader) loadTrash();
    else if (sessionStatus === 'authenticated') setLoading(false);
  }, [isTeamLeader, sessionStatus, loadTrash]);

  async function deleteOne(lead: Lead) {
    const id = lead.leadId;
    setDeletingId(id);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch(`/api/leads/trash/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `Delete failed (HTTP ${res.status}).`);
      setLeads((prev) => prev.filter((l) => l.leadId !== id));
      setNotice(`Trashed lead ${id} permanently deleted.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete this lead.');
    } finally {
      setDeletingId('');
      setConfirmDeleteId('');
    }
  }

  async function assignOne(lead: Lead) {
    const id = lead.leadId;
    const advisorEmail = assignChoice[id] || '';
    if (!advisorEmail) return;
    setAssigningId(id);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch(`/api/leads/trash/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advisorEmail }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; advisorName?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `Assign failed (HTTP ${res.status}).`);
      setLeads((prev) => prev.filter((l) => l.leadId !== id));
      setNotice(`Lead ${id} assigned to ${json.advisorName || 'the advisor'} — it is back in their lead list as Pending.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not assign this lead.');
    } finally {
      setAssigningId('');
      setConfirmAssignId('');
    }
  }

  async function deleteAll() {
    setDeletingAll(true);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch('/api/leads/trash', { method: 'DELETE' });
      const json = (await res.json()) as { ok?: boolean; error?: string; deleted?: number };
      if (!res.ok || !json.ok) throw new Error(json.error || `Delete failed (HTTP ${res.status}).`);
      const count = json.deleted ?? leads.length;
      setLeads([]);
      setNotice(`${count} trashed lead${count === 1 ? '' : 's'} permanently deleted.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the trashed leads.');
    } finally {
      setDeletingAll(false);
      setConfirmDeleteAll(false);
    }
  }

  if (sessionStatus === 'loading' || (loading && isTeamLeader)) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Not Interested Leads</h1>
        <p className="mt-6 text-sm text-slate-500">Loading the trash bin…</p>
      </div>
    );
  }

  // Non-TL roles never see the bin's contents — same treatment as Swap
  // Approval Management's "Team Leader only" notice.
  if (!isTeamLeader) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Not Interested Leads</h1>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Team Leader only</h2>
          <p className="mt-1 text-sm text-slate-500">
            Only the Team Leader can see the Not Interested Leads trash bin and permanently delete leads from it.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Not Interested Leads</h1>
          <p className="mt-1 text-sm text-slate-500">
            Leads removed with Not Interested land here — only you can see this bin. Assign a lead back to an
            advisor to give it another chance, or permanently delete it, one by one or all at once.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">
            {leads.length} trashed lead{leads.length === 1 ? '' : 's'}
          </span>
          {leads.length > 0 && (
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setConfirmDeleteAll(true)}
              disabled={deletingAll}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deletingAll ? 'Deleting…' : 'Delete All'}
            </UiSdkButton>
          )}
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => loadTrash(true)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </UiSdkButton>
        </div>
      </div>

      {notice && (
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {confirmDeleteAll && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-semibold">Delete all {leads.length} trashed leads permanently?</p>
          <p className="mt-1">
            This will permanently delete every lead in the trash bin from the Google Sheet and the portal, and the
            rows below them will be renumbered. This cannot be undone.
          </p>
          <div className="mt-3 flex gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => deleteAll()}
              disabled={deletingAll}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deletingAll ? 'Deleting…' : 'Delete all'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setConfirmDeleteAll(false)}
              disabled={deletingAll}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </UiSdkButton>
          </div>
        </div>
      )}

      {leads.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-500">
            No leads in the trash bin yet. Leads removed with Not Interested will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full table-fixed text-left text-xs">
            <colgroup>
              <col className="w-[11%]" />
              <col className="w-[17%]" />
              <col className="w-[16%]" />
              <col className="w-[13%]" />
              <col className="w-[16%]" />
              <col className="w-[19%]" />
              <col className="w-[8%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 uppercase tracking-wide text-slate-400">
                <th className="px-2 py-2 font-medium">Lead / Removed</th>
                <th className="px-2 py-2 font-medium">Student</th>
                <th className="px-2 py-2 font-medium">Course</th>
                <th className="px-2 py-2 font-medium">Previous Advisor</th>
                <th className="px-2 py-2 font-medium">Remarks</th>
                <th className="px-2 py-2 font-medium">Assign to Advisor</th>
                <th className="px-2 py-2 font-medium">Delete</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const chosen = advisors.find((a) => a.email === (assignChoice[lead.leadId] || ''));
                return (
                <tr key={lead.leadId} className="border-b border-slate-100 align-top last:border-0 hover:bg-slate-50">
                  <td className="break-words px-2 py-2">
                    <span className="font-medium text-slate-900">{lead.leadId || '—'}</span>
                    <span className="block text-slate-500">{formatRemovedAt(lead.updatedAt)}</span>
                  </td>
                  <td className="break-words px-2 py-2 text-slate-700">
                    {lead.userName || '—'}
                    <span className="block text-slate-500">{lead.phoneNumber || '—'}</span>
                  </td>
                  <td className="break-words px-2 py-2 text-slate-700">
                    {lead.courseName || '—'}
                    {lead.channel && <span className="block text-slate-500">{lead.channel}</span>}
                  </td>
                  <td className="break-words px-2 py-2 text-slate-700">{lead.advisorName || '—'}</td>
                  <td className="break-words px-2 py-2 text-slate-600">
                    <span className="line-clamp-3">{lead.remarks || lead.followUpNote || '—'}</span>
                  </td>
                  <td className="px-2 py-2">
                    {confirmAssignId === lead.leadId ? (
                      <span className="block">
                        <span className="block text-slate-700">
                          Assign {lead.leadId} to <strong>{chosen?.name}</strong>?
                        </span>
                        <span className="mt-1 flex flex-wrap gap-1">
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => assignOne(lead)}
                            disabled={assigningId === lead.leadId}
                            className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {assigningId === lead.leadId ? 'Assigning…' : 'Confirm assign'}
                          </UiSdkButton>
                          <UiSdkButton variant="unstyled" size="unstyled"
                            onClick={() => setConfirmAssignId('')}
                            disabled={assigningId === lead.leadId}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Cancel
                          </UiSdkButton>
                        </span>
                      </span>
                    ) : (
                      <span className="flex items-center gap-1">
                        <Select
                          value={assignChoice[lead.leadId] || ''}
                          onChange={(e) => setAssignChoice((prev) => ({ ...prev, [lead.leadId]: e.target.value }))}
                          aria-label={`Assign ${lead.leadId} to advisor`}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-800"
                        >
                          <option value="">Select advisor</option>
                          {advisors.map((a) => (
                            <option key={a.email} value={a.email}>{a.name}</option>
                          ))}
                        </Select>
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => setConfirmAssignId(lead.leadId)}
                          disabled={!assignChoice[lead.leadId]}
                          className="shrink-0 rounded-lg bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          Assign
                        </UiSdkButton>
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    {confirmDeleteId === lead.leadId ? (
                      <span className="flex flex-wrap gap-1">
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => deleteOne(lead)}
                          disabled={deletingId === lead.leadId}
                          className="rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deletingId === lead.leadId ? 'Deleting…' : 'Confirm'}
                        </UiSdkButton>
                        <UiSdkButton variant="unstyled" size="unstyled"
                          onClick={() => setConfirmDeleteId('')}
                          disabled={deletingId === lead.leadId}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </UiSdkButton>
                      </span>
                    ) : (
                      <UiSdkButton variant="unstyled" size="unstyled"
                        onClick={() => setConfirmDeleteId(lead.leadId)}
                        className="rounded-lg border border-red-200 bg-white px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        Delete
                      </UiSdkButton>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
