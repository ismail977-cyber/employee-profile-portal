'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select } from '@/components/ui';
/**
 * Role Management (Admin only) — assign portal roles from inside the
 * portal. Assigned roles are stored in Supabase and take effect within
 * about a minute. People without an assignment keep the default rules:
 * active employee -> Advisor, company account -> Viewer.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ArrowLeft, ShieldCheck, Trash2, UserPlus } from 'lucide-react';

interface RolePerson {
  email: string;
  name: string;
  employeeId: string;
  assignedRole: string;
  effectiveRole: string;
  isEmployee: boolean;
  employmentStatus: string;
}

const ROLE_OPTIONS: { value: string; label: string; hint: string }[] = [
  { value: 'team-leader', label: 'Admin', hint: 'Full access to everything' },
  { value: 'advisor', label: 'Advisor', hint: 'Own leads, activity, KPI' },
  { value: 'qa', label: 'QA', hint: 'Read everything, change nothing' },
  { value: 'trainer', label: 'Trainer', hint: 'Read everything, change nothing' },
  { value: 'assistant-manager', label: 'Assistant Manager', hint: 'Read everything, change nothing' },
  { value: 'viewer', label: 'Viewer', hint: 'Lead Analytics only' },
];

function roleLabelOf(value: string): string {
  if (value === 'none') return 'No access';
  return ROLE_OPTIONS.find((r) => r.value === value)?.label || value;
}

export default function RoleManagementPage() {
  const { data: session, status } = useSession();
  const [people, setPeople] = useState<RolePerson[]>([]);
  const [actorEmail, setActorEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingEmail, setSavingEmail] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('qa');
  const [adding, setAdding] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    message: string;
    action: () => void;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await clientFetch('/api/roles');
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || `Could not load roles (HTTP ${res.status}).`);
      setPeople(json.data || []);
      setActorEmail(json.actorEmail || '');
      const d: Record<string, string> = {};
      (json.data || []).forEach((p: RolePerson) => {
        d[p.email] = p.assignedRole || p.effectiveRole;
      });
      setDrafts(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load roles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated') load();
  }, [status, load]);

  async function saveRole(person: RolePerson) {
    const role = drafts[person.email];
    if (!role || role === person.assignedRole) return;
    if (role === 'team-leader') {
      setPendingConfirm({
        message: `Make ${person.name} an Admin? An Admin has full access to everything, including role management.`,
        action: () => void doSaveRole(person, role),
      });
      return;
    }
    await doSaveRole(person, role);
  }

  async function doSaveRole(person: RolePerson, role: string) {
    setSavingEmail(person.email);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch('/api/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email, role, name: person.name }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Could not save the role.');
      setNotice(`${person.name} is now ${roleLabelOf(role)}. It takes effect within about a minute.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the role.');
    } finally {
      setSavingEmail('');
    }
  }

  function removeRole(person: RolePerson) {
    setPendingConfirm({
      message: `Remove ${person.name}'s assigned role? They go back to the default access (${person.isEmployee ? 'Advisor' : 'Viewer if company account'}).`,
      action: () => void doRemoveRole(person),
    });
  }

  async function doRemoveRole(person: RolePerson) {
    setSavingEmail(person.email);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch('/api/roles', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Could not remove the role.');
      setNotice(`${person.name}'s assigned role was removed.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove the role.');
    } finally {
      setSavingEmail('');
    }
  }

  function addPerson() {
    if (newRole === 'team-leader') {
      setPendingConfirm({
        message: `Make ${newEmail} an Admin? An Admin has full access to everything, including role management.`,
        action: () => void doAddPerson(),
      });
      return;
    }
    void doAddPerson();
  }

  async function doAddPerson() {
    setAdding(true);
    setError('');
    setNotice('');
    try {
      const res = await clientFetch('/api/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail, role: newRole, name: newName }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Could not add the role.');
      setNotice(`${newEmail} is now ${roleLabelOf(newRole)}. They can sign in with this Google account.`);
      setNewEmail('');
      setNewName('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the role.');
    } finally {
      setAdding(false);
    }
  }

  if (status === 'loading' || loading) {
    return <p className="text-sm text-slate-500">Loading role management…</p>;
  }
  if (!session?.user) {
    return <p className="text-sm text-slate-600">Sign in to manage roles.</p>;
  }
  if (session.user.role !== 'team-leader') {
    return (
      <div className="max-w-2xl">
        <h1 className="text-xl font-bold text-slate-900">Role Management</h1>
        <p className="mt-2 text-sm text-slate-600">Only an Admin can manage roles.</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Settings
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-bold text-slate-900">
          <ShieldCheck className="h-5 w-5 text-brand-600" aria-hidden="true" /> Role Management
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Give each person a role. <strong>Admin</strong> has full access to everything. Changes take
          effect within about a minute. People without an assigned role keep the default access:
          active employees are Advisors, other company accounts are Viewers.
        </p>
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}
      {pendingConfirm && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="flex-1">{pendingConfirm.message}</span>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={() => {
              const action = pendingConfirm.action;
              setPendingConfirm(null);
              action();
            }}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
          >
            Confirm
          </UiSdkButton>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={() => setPendingConfirm(null)}
            className="rounded-lg border border-amber-300 px-3 py-1.5 font-medium hover:bg-amber-100"
          >
            Cancel
          </UiSdkButton>
        </div>
      )}
      {notice && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <UserPlus className="h-4 w-4 text-slate-500" aria-hidden="true" /> Add a person
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          For someone who is not an employee profile yet — a new QA, Trainer, or another Admin. They
          sign in with this Google account.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Email</span>
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@10minuteschool.com"
              className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Name</span>
            <Input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name"
              className="w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Role</span>
            <Select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </label>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={addPerson}
            disabled={adding || !newEmail.trim()}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {adding ? 'Adding…' : 'Add'}
          </UiSdkButton>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">People &amp; roles</h2>
          <p className="mt-1 text-sm text-slate-500">
            {ROLE_OPTIONS.map((r) => `${r.label}: ${r.hint}`).join(' · ')}
          </p>
        </div>
        <ul className="divide-y divide-slate-100">
          {people.map((p) => {
            const isSelf = p.email === actorEmail;
            const draft = drafts[p.email] || p.effectiveRole;
            const dirty = draft !== (p.assignedRole || p.effectiveRole) || (!p.assignedRole && draft !== p.effectiveRole);
            return (
              <li key={p.email} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {p.name}
                    {p.employeeId && <span className="ml-2 text-xs text-slate-400">{p.employeeId}</span>}
                    {isSelf && <span className="ml-2 text-xs font-semibold text-brand-600">You</span>}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {p.email}
                    {!p.isEmployee && ' · not an employee profile'}
                    {p.employmentStatus && p.employmentStatus !== 'Active' && ` · ${p.employmentStatus}`}
                    {!p.assignedRole && ' · default access'}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {roleLabelOf(p.effectiveRole)}
                </span>
                <Select
                  value={draft}
                  disabled={isSelf || savingEmail === p.email}
                  onChange={(e) => setDrafts((d) => ({ ...d, [p.email]: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm disabled:opacity-50"
                  aria-label={`Role for ${p.name}`}
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
                <UiSdkButton variant="unstyled" size="unstyled"
                  type="button"
                  onClick={() => saveRole(p)}
                  disabled={isSelf || !dirty || savingEmail === p.email}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
                >
                  {savingEmail === p.email ? 'Saving…' : 'Save'}
                </UiSdkButton>
                {p.assignedRole && !isSelf && (
                  <UiSdkButton variant="unstyled" size="unstyled"
                    type="button"
                    onClick={() => removeRole(p)}
                    disabled={savingEmail === p.email}
                    title="Remove assigned role (back to default access)"
                    className="rounded-lg border border-slate-300 px-2 py-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </UiSdkButton>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
