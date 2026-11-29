'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Avatar from '@/components/Avatar';
import { formatDate, type Employee } from '@/lib/types';

export default function EmployeeDetailPage() {
  const params = useParams();
  const id = String(params.id || '');
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/employees/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || `Employee not found: ${id}`);
      setEmployee(json.data as Employee);
      setLastSyncedAt(json.lastSyncedAt || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this employee.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <p className="mt-8 text-center text-sm text-slate-500">Loading employee…</p>;

  if (error || !employee) {
    return (
      <div>
        <Link href="/" className="text-sm font-medium text-brand-600 hover:underline">← Back to directory</Link>
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error || 'Employee not found.'}
        </div>
      </div>
    );
  }

  const rows: [string, string][] = [
    ['Employee ID', employee.employeeId],
    ['Full name', employee.employeeName],
    ['Designation', employee.designation],
    ['Team', employee.teamName],
    ['Contact number', employee.contactNumber],
    ['Email', employee.email],
    ['Joining date', formatDate(employee.joiningDate)],
    ['Employment status', employee.employmentStatus],
    ['Reporting manager', employee.reportingManager],
    ['Blood group', employee.bloodGroup],
  ];

  return (
    <div>
      <Link href="/" className="text-sm font-medium text-brand-600 hover:underline">← Back to directory</Link>

      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar name={employee.employeeName} photoUrl={employee.photoUrl} size="lg" />
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{employee.employeeName}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {employee.employeeId} · {employee.designation} · {employee.teamName}
            </p>
            <span className="mt-2 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              {employee.employmentStatus}
            </span>
          </div>
        </div>

        <h2 className="mt-8 text-lg font-semibold text-slate-900">Personal &amp; Employment Information</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="border-b border-slate-100 pb-2">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</dt>
              <dd className="mt-0.5 text-sm font-medium text-slate-800">{value || '—'}</dd>
            </div>
          ))}
        </dl>

        <h2 className="mt-8 text-lg font-semibold text-slate-900">Performance Overview</h2>
        <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
          Coming Soon — KPI and sales performance will be added as the next module. No performance
          numbers are shown here yet.
        </p>

        {lastSyncedAt && (
          <p className="mt-6 text-xs text-slate-400">
            Last synced: {new Date(lastSyncedAt).toLocaleString('en-GB')}
          </p>
        )}
      </div>
    </div>
  );
}
