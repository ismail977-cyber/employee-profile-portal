// Activity Settings — Team Leader manages activity categories (Phase 4).
// Reviewers see the same list read-only. Add, rename, change icon/description,
// activate/deactivate, reorder (move up/down swaps display order).
// Categories are never deleted: deactivated ones stay in historical
// records, and renaming shows the new name on past sessions by design
// (sessions join by category id).
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio';


import { clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import ActivityIcon from '@/components/ActivityIcon';
import {
  ACTIVITY_ICON_KEYS,
  type ActivityCategoryDto,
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

export default function ActivitySettingsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const canView = role === 'team-leader' || isReviewerRole(role);

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const [categories, setCategories] = useState<ActivityCategoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Add form
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addIcon, setAddIcon] = useState('briefcase');
  const [addDescription, setAddDescription] = useState('');
  const [addError, setAddError] = useState('');
  const [addSaving, setAddSaving] = useState(false);

  // Edit form (one row at a time)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('briefcase');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      const json = await api<{ data: ActivityCategoryDto[] }>('/api/activity/categories?all=1');
      setCategories(json.data);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load activity categories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && canView) loadCategories();
  }, [sessionStatus, canView, loadCategories]);

  async function patchCategory(id: string, patch: Record<string, unknown>, doneMessage: string) {
    setBusyId(id);
    setError('');
    try {
      await api<{ data: ActivityCategoryDto }>(`/api/activity/categories/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      setNotice(doneMessage);
      await loadCategories();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the change.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdd() {
    const name = addName.trim();
    if (!name) {
      setAddError('A category name is required.');
      return;
    }
    setAddSaving(true);
    setAddError('');
    try {
      await api<{ data: ActivityCategoryDto }>('/api/activity/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, icon: addIcon, description: addDescription.trim() }),
      });
      setNotice(`Added “${name}”.`);
      setAddName('');
      setAddIcon('briefcase');
      setAddDescription('');
      setAddOpen(false);
      await loadCategories();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Could not add the category.');
    } finally {
      setAddSaving(false);
    }
  }

  function startEdit(c: ActivityCategoryDto) {
    setEditingId(c.id);
    setEditName(c.name);
    setEditIcon(c.icon);
    setEditDescription(c.description);
    setEditError('');
  }

  async function handleEditSave(c: ActivityCategoryDto) {
    const name = editName.trim();
    if (!name) {
      setEditError('A category name is required.');
      return;
    }
    setEditSaving(true);
    setEditError('');
    try {
      await api<{ data: ActivityCategoryDto }>(`/api/activity/categories/${encodeURIComponent(c.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, icon: editIcon, description: editDescription.trim() }),
      });
      setNotice(`Updated “${name}”.`);
      setEditingId(null);
      await loadCategories();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Could not save the change.');
    } finally {
      setEditSaving(false);
    }
  }

  function move(c: ActivityCategoryDto, direction: -1 | 1) {
    const sorted = [...categories].sort((a, b) => a.displayOrder - b.displayOrder);
    const idx = sorted.findIndex((x) => x.id === c.id);
    const neighbor = sorted[idx + direction];
    if (!neighbor) return;
    // The server swaps the two display orders when the target is taken.
    patchCategory(c.id, { displayOrder: neighbor.displayOrder }, `Moved “${c.name}” ${direction < 0 ? 'up' : 'down'}.`);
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
        <h1 className="text-2xl font-bold text-slate-900">Activity Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Activity categories advisors can track · Live data from Supabase
        </p>
      </div>
      {isTeamLeader && (
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={() => {
            setAddOpen((o) => !o);
            setAddError('');
          }}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {addOpen ? 'Close' : 'Add Activity'}
        </UiSdkButton>
      )}
    </div>
  );

  if (!canView) {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Not available for your role</h2>
          <p className="mt-1 text-sm text-slate-500">
            Activity Settings are managed by the Team Leader (reviewers can view the list).
          </p>
        </div>
      </div>
    );
  }

  const sorted = [...categories].sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <div>
      {header}

      {notice && (
        <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {!isTeamLeader && (
        <p className="mt-4 rounded-lg bg-slate-50 px-4 py-2.5 text-sm text-slate-500">
          Reviewers are read-only — only the Team Leader can add, edit, deactivate or reorder activities.
        </p>
      )}

      {/* ---- Add form ---- */}
      {isTeamLeader && addOpen && (
        <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Add activity">
          <h2 className="text-base font-semibold text-slate-900">Add Activity</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Name *</span>
              <Input
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                maxLength={100}
                placeholder="e.g. Parent Meeting"
                aria-label="New activity name"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">Description (optional)</span>
              <Input
                value={addDescription}
                onChange={(e) => setAddDescription(e.target.value)}
                maxLength={500}
                placeholder="What this activity covers"
                aria-label="New activity description"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              />
            </label>
            <div className="sm:col-span-2">
              <span className="text-xs font-medium text-slate-500">Icon</span>
              <RadioGroup
                value={addIcon}
                onValueChange={(value) => setAddIcon(value as typeof addIcon)}
                aria-label="New activity icon"
                className="mt-1 flex flex-wrap gap-2"
              >
                {ACTIVITY_ICON_KEYS.map((key) => (
                  <Radio
                    key={key}
                    value={key}
                    aria-label={key}
                    title={key}
                    className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 data-[checked]:border-brand-600 data-[checked]:bg-brand-50 data-[checked]:text-brand-600"
                  >
                    <ActivityIcon icon={key} size={20} />
                    <RadioIndicator className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-brand-600 ring-2 ring-white" />
                  </Radio>
                ))}
              </RadioGroup>
            </div>
          </div>
          {addError && (
            <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {addError}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={handleAdd}
              disabled={addSaving}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {addSaving ? 'Adding…' : 'Add Activity'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => setAddOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </UiSdkButton>
          </div>
        </section>
      )}

      {/* ---- Category list ---- */}
      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Activity</th>
              <th className="px-4 py-3 font-medium">Description</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {isTeamLeader && <th className="px-4 py-3 font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {loading && categories.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td colSpan={5} className="px-4 py-3">
                    <div className="h-4 animate-pulse rounded bg-slate-100" />
                  </td>
                </tr>
              ))
            ) : sorted.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                  No activities yet.
                </td>
              </tr>
            ) : (
              sorted.map((c, idx) => {
                const editing = editingId === c.id;
                const busy = busyId === c.id;
                return (
                  <tr key={c.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-500">#{c.displayOrder}</td>
                    <td className="px-4 py-3">
                      {editing ? (
                        <span className="flex items-center gap-2">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                            <ActivityIcon icon={editIcon} size={18} />
                          </span>
                          <Input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            maxLength={100}
                            aria-label="Edit activity name"
                            className="w-full min-w-[140px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
                          />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <ActivityIcon icon={c.icon} size={18} />
                          </span>
                          {c.name}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {editing ? (
                        <Input
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          maxLength={500}
                          placeholder="Description"
                          aria-label="Edit activity description"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
                        />
                      ) : (
                        c.description || <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {c.isActive ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                          Inactive
                        </span>
                      )}
                    </td>
                    {isTeamLeader && (
                      <td className="px-4 py-3">
                        {editing ? (
                          <span className="flex flex-wrap items-center gap-2">
                            <Select
                              value={editIcon}
                              onChange={(e) => setEditIcon(e.target.value)}
                              aria-label="Edit activity icon"
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
                            >
                              {ACTIVITY_ICON_KEYS.map((key) => (
                                <option key={key} value={key}>
                                  {key}
                                </option>
                              ))}
                            </Select>
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() => handleEditSave(c)}
                              disabled={editSaving}
                              className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                            >
                              {editSaving ? 'Saving…' : 'Save'}
                            </UiSdkButton>
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Cancel
                            </UiSdkButton>
                            {editError && <span className="w-full text-xs text-red-600">{editError}</span>}
                          </span>
                        ) : (
                          <span className="flex flex-wrap items-center gap-1">
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() => move(c, -1)}
                              disabled={idx === 0 || busy}
                              title="Move up"
                              aria-label={`Move ${c.name} up`}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              ↑
                            </UiSdkButton>
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() => move(c, 1)}
                              disabled={idx === sorted.length - 1 || busy}
                              title="Move down"
                              aria-label={`Move ${c.name} down`}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              ↓
                            </UiSdkButton>
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() => startEdit(c)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Edit
                            </UiSdkButton>
                            <UiSdkButton variant="unstyled" size="unstyled"
                              onClick={() =>
                                patchCategory(
                                  c.id,
                                  { isActive: !c.isActive },
                                  c.isActive ? `Deactivated “${c.name}”.` : `Activated “${c.name}”.`,
                                )
                              }
                              disabled={busy}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {c.isActive ? 'Deactivate' : 'Activate'}
                            </UiSdkButton>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-6 text-xs text-slate-400">
        Deactivated activities disappear from the advisor dropdown but stay in history. Renaming an activity
        shows the new name on past sessions too — sessions are linked by activity, not by name.
      </p>
    </div>
  );
}
