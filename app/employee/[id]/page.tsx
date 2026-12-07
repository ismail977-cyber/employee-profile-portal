'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Avatar from '@/components/Avatar';
import { formatDate, type Employee, type EmployeePerformanceResponse } from '@/lib/types';

/** Category badge colours — same as the KPI page (A green, B sky,
 *  C violet, D rose so the lowest band reads as needing attention). */
function categoryClass(band: string): string {
  if (band === 'A') return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  if (band === 'B') return 'bg-sky-50 text-sky-700 border border-sky-200';
  if (band === 'C') return 'bg-violet-50 text-violet-700 border border-violet-200';
  return 'bg-rose-50 text-rose-700 border border-rose-200';
}

function fmtBDT(n: number): string {
  return `৳ ${Math.round(n).toLocaleString('en-US')}`;
}

function score(v: number | null, max: number): string {
  return v == null ? '—' : `${v} / ${max}`;
}

export default function EmployeeDetailPage() {
  const params = useParams();
  const id = String(params.id || '');
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [perf, setPerf] = useState<EmployeePerformanceResponse | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [perfError, setPerfError] = useState('');

  const loadPerf = useCallback(async (employeeId: string) => {
    setPerfLoading(true);
    setPerfError('');
    try {
      const res = await fetch(`/api/employees/${encodeURIComponent(employeeId)}/performance`);
      const json = (await res.json()) as EmployeePerformanceResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || 'Performance could not be loaded.');
      setPerf(json);
    } catch (e) {
      setPerfError(e instanceof Error ? e.message : 'Performance could not be loaded.');
    } finally {
      setPerfLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/employees/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || `Employee not found: ${id}`);
      setEmployee(json.data as Employee);
      setLastSyncedAt(json.lastSyncedAt || '');
      void loadPerf(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this employee.');
    } finally {
      setLoading(false);
    }
  }, [id, loadPerf]);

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

  const kpi = perf?.visible ? perf.kpi ?? null : null;
  const sales = perf?.visible ? perf.sales ?? null : null;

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
        {perfLoading ? (
          <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
            Loading performance…
          </p>
        ) : perfError ? (
          <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">{perfError}</p>
        ) : !perf || !perf.visible ? (
          <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
            Performance details are visible only to the employee, the Team Leader, and QA.
          </p>
        ) : (
          <div className="mt-3 space-y-6">
            {/* KPI Performance */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                KPI Performance
                {perf.kpiPeriod ? <span className="ml-2 font-normal text-slate-500">· {perf.kpiPeriod}</span> : null}
              </h3>
              {perf.kpiError ? (
                <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">{perf.kpiError}</p>
              ) : !kpi ? (
                <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  No KPI data for this period.
                </p>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <span className="text-3xl font-bold text-slate-900">
                      {kpi.totalScore ?? '—'}
                      <span className="text-base font-medium text-slate-400"> / 100</span>
                    </span>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${categoryClass(kpi.category)}`}
                    >
                      Category {kpi.category || '—'}
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {[
                      { label: 'Lag Frequency', value: score(kpi.lagScore, 30) },
                      { label: 'Quality', value: score(kpi.qualityScore, 40) },
                      { label: 'Login', value: score(kpi.loginScore, 10) },
                      { label: 'Logout', value: score(kpi.logoutScore, 10) },
                      { label: 'Exam', value: score(kpi.examScore, 10) },
                    ].map((s) => (
                      <div key={s.label} className="rounded-lg bg-slate-50 px-3 py-2">
                        <dt className="text-xs text-slate-500">{s.label}</dt>
                        <dd className="mt-0.5 text-sm font-semibold text-slate-900">{s.value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </div>

            {/* Sales Performance */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Sales Performance
                {perf.salesDateFrom && perf.salesDateTo ? (
                  <span className="ml-2 font-normal text-slate-500">
                    · {formatDate(perf.salesDateFrom)} – {formatDate(perf.salesDateTo)}
                  </span>
                ) : null}
              </h3>
              {perf.salesError ? (
                <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">{perf.salesError}</p>
              ) : !sales ? (
                <p className="mt-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  No sales data for this period.
                </p>
              ) : (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Units Sold</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-slate-900">{sales.units}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Revenue</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-slate-900">{fmtBDT(sales.revenue)}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Unit Target</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-slate-900">{sales.target}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Zone</dt>
                      <dd className="mt-0.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            sales.zone === 'safe' ? 'bg-[#d9ead3] text-[#264d10]' : 'bg-[#f4cccc] text-[#660000]'
                          }`}
                        >
                          {sales.zone === 'safe' ? 'Safe Zone' : 'Red Zone'}
                        </span>
                      </dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">Rank</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-slate-900">
                        #{sales.rank} of {perf.salesTotalAdvisors || '—'}
                      </dd>
                    </div>
                  </dl>
                  {perf.salesLastSyncedAt && (
                    <p className="mt-2 text-xs text-slate-400">
                      Sales last synced: {new Date(perf.salesLastSyncedAt).toLocaleString('en-GB')}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {lastSyncedAt && (
          <p className="mt-6 text-xs text-slate-400">
            Last synced: {new Date(lastSyncedAt).toLocaleString('en-GB')}
          </p>
        )}
      </div>
    </div>
  );
}
