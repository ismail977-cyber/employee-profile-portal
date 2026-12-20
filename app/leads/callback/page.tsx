'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Input as UiSdkInput } from '@/components/ui/input';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Call Back Request — helpline form requests synced instant to portal.
// Advisor: own requests only. TL/reviewers: all. Status updates save
// to Supabase (portal_* columns, never overwritten by sheet sync).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DatePicker } from '@/components/ui';

interface CallbackRow {
  source_row: number;
  submitted_at: string | null;
  inbound_advisor: string;
  digital_advisor: string;
  student_name: string;
  student_phone: string;
  reason: string;
  preferred_time: string;
  remark: string;
  call_status: string;
  sales_status: string;
  portal_call_status: string | null;
  portal_sales_status: string | null;
  portal_remark: string | null;
  updated_by: string | null;
}

const CALL_STATUSES = ['Pending', 'Received', 'No Answer', 'Not Reachable', 'Others'];
const SALES_STATUSES = ['Pending', 'Purchased', 'Follow-up Required', 'Not Interested'];
const selectCls =
  'rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700';

function effectiveCall(r: CallbackRow): string {
  return r.portal_call_status || r.call_status || 'Pending';
}
function effectiveSales(r: CallbackRow): string {
  return r.portal_sales_status || r.sales_status || 'Pending';
}

export default function CallbackRequestPage() {
  const [rows, setRows] = useState<CallbackRow[]>([]);
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [datePreset, setDatePreset] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/callback-requests');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setRows(json.rows || []);
      setRole(json.role || '');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const update = async (row: CallbackRow, patch: Partial<CallbackRow>) => {
    setRows((prev) => prev.map((r) =>
      r.source_row === row.source_row ? { ...r, ...patch } : r));
    await fetch('/api/callback-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_row: row.source_row, ...patch }),
    });
  };

  const dateFiltered = rows.filter((r) => {
    if (!dateFrom && !dateTo) return true;
    if (!r.submitted_at) return false;
    const d = new Date(r.submitted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
  });
  const pending = dateFiltered.filter((r) => effectiveCall(r) === 'Pending').length;
  const received = dateFiltered.filter((r) => effectiveCall(r) === 'Received').length;
  const purchased = dateFiltered.filter((r) => effectiveSales(r) === 'Purchased').length;

  const visible = useMemo(() => {
    let out = rows;
    if (filter !== 'All') out = out.filter((r) => effectiveCall(r) === filter);
    if (dateFrom || dateTo) {
      out = out.filter((r) => {
        if (!r.submitted_at) return false;
        const d = new Date(r.submitted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
      });
    }
    const s = search.trim().toLowerCase();
    if (s) {
      out = out.filter((r) =>
        [r.student_name, r.student_phone, r.digital_advisor, r.inbound_advisor]
          .some((v) => String(v || '').toLowerCase().includes(s)));
    }
    return out;
  }, [rows, filter, search, dateFrom, dateTo]);

  return (
    <div className="mx-auto max-w-7xl p-4">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Call Back Request</h1>
          <p className="text-sm text-slate-500">
            Helpline theke asha call back request — form submit holei portal e ashe.
            {role === 'advisor' ? ' Shudhu apnar name asha request dekhacche.' : ''}
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={load}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Refresh
        </UiSdkButton>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Total Requests', dateFiltered.length],
          ['Pending', pending],
          ['Received', received],
          ['Purchased', purchased],
        ].map(([label, value]) => (
          <div key={String(label)}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[
          ['Today', 0, 0], ['Yesterday', 1, 1],
          ['Last 7 Days', 6, 0], ['Last 30 Days', 29, 0],
        ].map(([label, fromAgo, toAgo]) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={String(label)}
            onClick={() => {
              const fmt = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
              const now = new Date();
              const from = new Date(now); from.setDate(now.getDate() - Number(fromAgo));
              const to = new Date(now); to.setDate(now.getDate() - Number(toAgo));
              setDateFrom(fmt(from)); setDateTo(fmt(to)); setDatePreset(String(label));
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
            {label}
          </UiSdkButton>
        ))}
        {['This Month', 'Previous Month'].map((label) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={label}
            onClick={() => {
              const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
              const offset = label === 'This Month' ? 0 : 1;
              const first = new Date(now.getFullYear(), now.getMonth() - offset, 1);
              const last = offset === 0 ? now : new Date(now.getFullYear(), now.getMonth(), 0);
              const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              setDateFrom(fmt(first)); setDateTo(fmt(last)); setDatePreset(label);
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
            {label}
          </UiSdkButton>
        ))}
        <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setDatePreset('Custom')}
          className={`rounded-full px-4 py-1.5 text-sm font-medium ${datePreset === 'Custom' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
          Custom
        </UiSdkButton>
        <DatePicker value={dateFrom}
          onChange={(e) => { setDateFrom(e.target.value); setDatePreset('Custom'); }}
          className={selectCls} />
        <span className="text-slate-400">→</span>
        <DatePicker value={dateTo}
          onChange={(e) => { setDateTo(e.target.value); setDatePreset('Custom'); }}
          className={selectCls} />
        {dateFrom || dateTo ? (
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => { setDateFrom(''); setDateTo(''); setDatePreset(''); }}
            className="rounded-full bg-red-50 px-4 py-1.5 text-sm font-medium text-red-600 hover:bg-red-100">
            Clear
          </UiSdkButton>
        ) : null}
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {['All', ...CALL_STATUSES].map((f) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={f} onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${filter === f ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {f}
          </UiSdkButton>
        ))}
        <UiSdkInput value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name / phone / advisor…"
          className={`${selectCls} min-w-[240px]`} />
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading ? <p className="text-sm text-slate-500">Loading call back requests…</p> : null}
      {!loading && visible.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          Kono call back request nai ekhane.
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Student</th>
              <th className="px-3 py-2 font-medium">Phone</th>
              <th className="px-3 py-2 font-medium">Digital Advisor</th>
              <th className="px-3 py-2 font-medium">Inbound Advisor</th>
              <th className="px-3 py-2 font-medium">Reason</th>
              <th className="px-3 py-2 font-medium">Preferred</th>
              <th className="px-3 py-2 font-medium">Remark</th>
              <th className="px-3 py-2 font-medium">Call Status</th>
              <th className="px-3 py-2 font-medium">Sales Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.source_row}
                className={`border-b border-slate-100 last:border-0 hover:bg-slate-50 ${effectiveCall(r) === 'Pending' ? 'bg-amber-50/60' : ''}`}>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.submitted_at
                    ? new Date(r.submitted_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })
                    : '—'}
                </td>
                <td className="px-3 py-2 font-medium">{r.student_name || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{r.student_phone || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{r.digital_advisor || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{r.inbound_advisor || '—'}</td>
                <td className="px-3 py-2">{r.reason || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{r.preferred_time || '—'}</td>
                <td className="max-w-[200px] truncate px-3 py-2" title={r.remark || ''}>
                  {r.remark || '—'}
                </td>
                <td className="px-3 py-2">
                  <UiSdkSelect value={effectiveCall(r)} className={selectCls}
                    onChange={(e) => update(r, { portal_call_status: e.target.value })}>
                    {CALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </UiSdkSelect>
                </td>
                <td className="px-3 py-2">
                  <UiSdkSelect value={effectiveSales(r)} className={selectCls}
                    onChange={(e) => update(r, { portal_sales_status: e.target.value })}>
                    {SALES_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    {!SALES_STATUSES.includes(effectiveSales(r)) ? (
                      <option value={effectiveSales(r)}>{effectiveSales(r)}</option>
                    ) : null}
                  </UiSdkSelect>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
