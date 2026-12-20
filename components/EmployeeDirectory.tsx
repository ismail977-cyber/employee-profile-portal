// Employee directory UI (client component).
// The server page (app/page.tsx) renders the first paint with the initial
// employee list already loaded, so this component initialises its state
// from the props and SKIPS the first client fetch — no "Loading
// employees…" flash, and the nav is usable from the first moment.
// Refresh (bypassCache) and the 5-minute auto-refresh still fetch via
// /api/employees exactly as before, as does a sort change.
// Profiles live in Supabase since 2026-12-13; the Team Leader creates
// them here (+ Add Employee) and edits them on the profile page.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import EmployeeCard from '@/components/EmployeeCard';
import EmployeeForm from '@/components/EmployeeForm';
import { DESIGNATIONS, type Employee, type EmployeesResponse } from '@/lib/types';

type SortKey = 'name_asc' | 'name_desc' | 'id_asc' | 'joining_new' | 'joining_old';

interface EmployeeDirectoryProps {
  initialEmployees: Employee[];
  initialTotal: number;
  initialLastSyncedAt: string;
  initialError?: string;
}

export default function EmployeeDirectory({
  initialEmployees,
  initialTotal,
  initialLastSyncedAt,
  initialError = '',
}: EmployeeDirectoryProps) {
  // Server data was provided (or the server fetch failed and reported an
  // error) — either way there is no "no data yet" state on first paint.
  const hasInitial = initialEmployees.length > 0 || initialError !== '';

  const [employees, setEmployees] = useState<Employee[]>(initialEmployees);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(!hasInitial);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(initialError);
  const [lastSyncedAt, setLastSyncedAt] = useState(initialLastSyncedAt);

  const { data: session } = useSession();
  const isTeamLeader = session?.user?.role === 'team-leader';
  const [addOpen, setAddOpen] = useState(false);
  const [savedNote, setSavedNote] = useState('');

  const [search, setSearch] = useState('');
  const [designation, setDesignation] = useState('');
  const [status, setStatus] = useState('');
  const [team, setTeam] = useState('');
  const [sort, setSort] = useState<SortKey>('name_asc');

  const load = useCallback(async (bypassCache: boolean) => {
    if (bypassCache) clearClientFetchCache();
    if (bypassCache) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: '1', pageSize: '50', sort });
      if (bypassCache) qs.set('refresh', '1');
      const res = await clientFetch(`/api/employees?${qs.toString()}`);
      const json = (await res.json()) as EmployeesResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || `Sync failed (HTTP ${res.status}).`);
      setEmployees(json.data || []);
      setTotal(json.pagination?.total ?? json.data?.length ?? 0);
      setLastSyncedAt(json.lastSyncedAt || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load employees.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sort]);

  // First run of this effect is the mount: skip it when the server already
  // provided data (or an error). Later runs — a sort change re-creates
  // load() — refetch exactly as before.
  const skipFirstFetch = useRef(hasInitial);
  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    load(false);
  }, [load]);

  // Auto-refresh every 5 minutes.
  useEffect(() => {
    const t = setInterval(() => load(true), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (q && !e.employeeName.toLowerCase().includes(q) && !e.employeeId.toLowerCase().includes(q)) return false;
      if (designation && e.designation !== designation) return false;
      if (status && e.employmentStatus !== status) return false;
      if (team && e.teamName !== team) return false;
      return true;
    });
  }, [employees, search, designation, status, team]);

  const teams = useMemo(() => [...new Set(employees.map((e) => e.teamName).filter(Boolean))].sort(), [employees]);
  const statuses = useMemo(
    () => [...new Set(employees.map((e) => e.employmentStatus).filter(Boolean))].sort(),
    [employees],
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Employee Profile</h1>
          <p className="mt-1 text-sm text-slate-500">
            {total ? `${total} advisors` : 'Customer Experience Digital Team'} · Managed in the portal
          </p>
        </div>
        <div className="flex items-center gap-3">
          {lastSyncedAt && (
            <span className="text-xs text-slate-500">
              Last updated: {new Date(lastSyncedAt).toLocaleString('en-GB')}
            </span>
          )}
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => load(true)}
            disabled={refreshing}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </UiSdkButton>
          {isTeamLeader && (
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={() => {
                setSavedNote('');
                setAddOpen(true);
              }}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              + Add Employee
            </UiSdkButton>
          )}
        </div>
      </div>

      {savedNote && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {savedNote}
        </div>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Sync error: {error} Please try Refresh again.
        </div>
      )}

      <div className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Search by name / ID</span>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Tanvir or TE225"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Designation</span>
          <Select
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All designations</option>
            {DESIGNATIONS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Status</span>
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Team</span>
          <Select
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="">All teams</option>
            {teams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Sort</span>
          <Select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value="name_asc">Name A–Z</option>
            <option value="name_desc">Name Z–A</option>
            <option value="id_asc">Employee ID</option>
            <option value="joining_new">Joining date (newest)</option>
            <option value="joining_old">Joining date (oldest)</option>
          </Select>
        </label>
      </div>

      {loading ? (
        <p className="mt-8 text-center text-sm text-slate-500">Loading employees…</p>
      ) : filtered.length === 0 ? (
        <p className="mt-8 text-center text-sm text-slate-500">No employees match these filters.</p>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate-500">
            Showing {filtered.length} of {total} employees
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((e) => (
              <EmployeeCard key={e.employeeId} employee={e} />
            ))}
          </div>
        </>
      )}

      {addOpen && (
        <EmployeeForm
          employee={null}
          teams={teams}
          onClose={() => setAddOpen(false)}
          onSaved={(created) => {
            setAddOpen(false);
            setSavedNote(
              `${created.employeeName} (${created.employeeId}) created. The profile is live in the directory.`,
            );
            load(true);
          }}
        />
      )}
    </div>
  );
}
