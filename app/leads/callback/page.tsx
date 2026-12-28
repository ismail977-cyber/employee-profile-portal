'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Input as UiSdkInput } from '@/components/ui/input';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Call Back Request — helpline form requests synced instant to portal.
// Advisor: own requests only. TL/reviewers: all. Status updates save
// to Supabase (portal_* columns, never overwritten by sheet sync).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Phone, PhoneCall, UserPlus } from 'lucide-react';
import { DateRangePicker } from '@/components/ui';
import CallbackCallDialog, { formatCallTime, type CallbackCall } from '@/components/CallbackCallDialog';
import CallbackLeadDialog from '@/components/CallbackLeadDialog';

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
  /** Newest Potential Lead with the same mobile number, if any. */
  lead_id: string | null;
  /** Calls placed from the portal, newest first. */
  calls: CallbackCall[];
}

const CALL_STATUSES = ['Pending', 'Received', 'Purchased', 'No Answer', 'Not Reachable', 'Others'];
const SALES_STATUSES = ['Pending', 'Purchased', 'Follow-up Required', 'Not Interested'];
const selectCls =
  'w-full rounded-md border border-slate-300 bg-white px-1 py-0.5 text-xs text-slate-700';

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
  const [advisorFilter, setAdvisorFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [datePreset, setDatePreset] = useState('');
  const [callRow, setCallRow] = useState<CallbackRow | null>(null);
  const [inCallRow, setInCallRow] = useState<number | null>(null);
  const [leadRow, setLeadRow] = useState<CallbackRow | null>(null);
  const [notice, setNotice] = useState('');
  // Reviewers read everything but cannot call or add leads.
  const canAct = role === 'advisor' || role === 'team-leader';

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

  const update = async (row: CallbackRow, patchIn: Partial<CallbackRow>) => {
    const patch = { ...patchIn };
    if (patch.portal_call_status === 'Purchased') patch.portal_sales_status = 'Purchased';
    if (patch.portal_sales_status === 'Purchased') patch.portal_call_status = 'Purchased';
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
    if (advisorFilter) out = out.filter((r) => (r.digital_advisor || '').trim() === advisorFilter);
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
  }, [rows, filter, search, dateFrom, dateTo, advisorFilter]);

  // ---- Charts (from date-filtered rows) ----
  const callCounts = CALL_STATUSES.map((st) => ({
    label: st,
    value: dateFiltered.filter((r) => effectiveCall(r) === st).length,
  }));
  const salesCounts = SALES_STATUSES.map((st) => ({
    label: st,
    value: dateFiltered.filter((r) => effectiveSales(r) === st).length,
  }));
  const dailyMap = new Map<string, number>();
  dateFiltered.forEach((r) => {
    if (!r.submitted_at) return;
    const d = new Date(r.submitted_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    dailyMap.set(d, (dailyMap.get(d) || 0) + 1);
  });
  const daily = Array.from(dailyMap.entries()).sort().slice(-14)
    .map(([date, value]) => ({ date, value }));
  const advisorMap = new Map<string, { total: number; pending: number; done: number; purchased: number }>();
  dateFiltered.forEach((r) => {
    const name = (r.digital_advisor || 'Unknown').trim();
    const cur = advisorMap.get(name) || { total: 0, pending: 0, done: 0, purchased: 0 };
    cur.total += 1;
    if (effectiveCall(r) === 'Pending') cur.pending += 1; else cur.done += 1;
    if (effectiveSales(r) === 'Purchased' || effectiveCall(r) === 'Purchased') cur.purchased += 1;
    advisorMap.set(name, cur);
  });
  const advisorRows = Array.from(advisorMap.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.total - a.total);
  const maxDaily = Math.max(1, ...daily.map((d) => d.value));
  const maxCall = Math.max(1, ...callCounts.map((c) => c.value));
  const maxSales = Math.max(1, ...salesCounts.map((c) => c.value));
  const barColors: Record<string, string> = {
    Pending: 'bg-amber-500', Received: 'bg-sky-500', Purchased: 'bg-emerald-500',
    'No Answer': 'bg-rose-500', 'Not Reachable': 'bg-orange-500', Others: 'bg-slate-400',
    'Follow-up Required': 'bg-violet-500', 'Not Interested': 'bg-slate-400',
  };

  return (
    <div className="mx-auto max-w-full p-3">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Call Back Request</h1>
          <p className="text-xs text-slate-500">
            Helpline theke asha call back request — form submit holei portal e ashe.
            {role === 'advisor' ? ' Shudhu apnar name asha request dekhacche.' : ''}
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={load}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Refresh
        </UiSdkButton>
      </div>

      <div className="mb-2 grid grid-cols-4 gap-2">
        {[
          ['Total Requests', dateFiltered.length],
          ['Pending', pending],
          ['Received', received],
          ['Purchased', purchased],
        ].map(([label, value]) => (
          <div key={String(label)}
            className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="text-lg font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>


      <div className="mb-2 grid gap-2 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Daily Requests (last 14 days)</p>
          {daily.length === 0 ? <p className="text-xs text-slate-400">No data</p> : (
            <div className="flex h-28 items-end gap-1">
              {daily.map((d) => (
                <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${d.date}: ${d.value}`}>
                  <span className="text-[10px] font-medium text-slate-600">{d.value}</span>
                  <div className="w-full rounded-t bg-brand-500 bg-sky-500" style={{ height: `${Math.max(6, (d.value / maxDaily) * 72)}px` }} />
                  <span className="text-[9px] text-slate-400">{d.date.slice(8)}/{d.date.slice(5, 7)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Call Status</p>
          <div className="space-y-1.5">
            {callCounts.map((c) => (
              <div key={c.label} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 text-slate-600">{c.label}</span>
                <div className="h-3 flex-1 rounded bg-slate-100">
                  <div className={`h-3 rounded ${barColors[c.label] || 'bg-slate-400'}`} style={{ width: `${(c.value / maxCall) * 100}%` }} />
                </div>
                <span className="w-8 text-right font-semibold text-slate-800">{c.value}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Sales Status</p>
          <div className="space-y-1.5">
            {salesCounts.map((c) => (
              <div key={c.label} className="flex items-center gap-2 text-xs">
                <span className="w-28 shrink-0 text-slate-600">{c.label}</span>
                <div className="h-3 flex-1 rounded bg-slate-100">
                  <div className={`h-3 rounded ${barColors[c.label] || 'bg-slate-400'}`} style={{ width: `${(c.value / maxSales) * 100}%` }} />
                </div>
                <span className="w-8 text-right font-semibold text-slate-800">{c.value}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Response rate: <span className="font-semibold text-slate-800">{dateFiltered.length ? Math.round(((dateFiltered.length - pending) / dateFiltered.length) * 100) : 0}%</span>
            {' '}({dateFiltered.length - pending}/{dateFiltered.length} handled)
          </p>
        </div>
      </div>

      <div className="mb-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Advisor-wise Call Back Performance</p>
        <div className="grid gap-x-6 gap-y-1 md:grid-cols-2 xl:grid-cols-3">
          {advisorRows.map((a) => (
            <div key={a.name} className="flex items-center gap-2 text-xs">
              <UiSdkButton variant="unstyled" size="unstyled"
                onClick={() => setAdvisorFilter(advisorFilter === a.name ? '' : a.name)}
                className={`w-36 shrink-0 truncate text-left hover:underline ${advisorFilter === a.name ? 'font-bold text-sky-700' : 'text-slate-700'}`}
                title={`Show ${a.name} call back data`}>{a.name}</UiSdkButton>
              <div className="flex h-3 flex-1 overflow-hidden rounded bg-slate-100" title={`Total ${a.total}, Done ${a.done}, Pending ${a.pending}`}>
                <div className="h-3 bg-emerald-500" style={{ width: `${a.total ? (a.done / a.total) * 100 : 0}%` }} />
                <div className="h-3 bg-amber-500" style={{ width: `${a.total ? (a.pending / a.total) * 100 : 0}%` }} />
              </div>
              <span className="w-24 shrink-0 text-right text-slate-600">{a.done}/{a.total} done{a.pending ? ` · ${a.pending} pend` : ''}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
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
            className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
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
            className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === label ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
            {label}
          </UiSdkButton>
        ))}
        <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setDatePreset('Custom')}
          className={`rounded-full px-3 py-1 text-xs font-medium ${datePreset === 'Custom' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
          Custom
        </UiSdkButton>
        <DateRangePicker from={dateFrom} to={dateTo}
          fromLabel="Submission start date" toLabel="Submission end date"
          onChange={(range) => { setDateFrom(range.from); setDateTo(range.to); setDatePreset(range.from || range.to ? 'Custom' : ''); }} />
        {dateFrom || dateTo ? (
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => { setDateFrom(''); setDateTo(''); setDatePreset(''); }}
            className="rounded-full bg-red-50 px-4 py-1.5 text-sm font-medium text-red-600 hover:bg-red-100">
            Clear
          </UiSdkButton>
        ) : null}
      </div>

      <div className="mb-2 flex flex-wrap gap-1.5">
        {['All', ...CALL_STATUSES].map((f) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={f} onClick={() => setFilter(f)}
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${filter === f ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {f}
          </UiSdkButton>
        ))}
        {advisorFilter ? (
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setAdvisorFilter('')}
            className="rounded-full bg-sky-600 px-2.5 py-0.5 text-xs font-medium text-white">
            {advisorFilter} ✕
          </UiSdkButton>
        ) : null}
        <UiSdkInput value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name / phone / advisor…"
          className={`${selectCls} min-w-[200px]`} />
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {notice ? (
        <div role="status" className="mb-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>
      ) : null}
      {loading ? <p className="text-xs text-slate-500">Loading call back requests…</p> : null}
      {!loading && visible.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          Kono call back request nai ekhane.
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full table-fixed text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <th className="w-[8%] px-2 py-1.5 font-medium">Time</th>
              <th className="w-[14%] px-2 py-1.5 font-medium">Student</th>
              <th className="w-[14%] px-2 py-1.5 font-medium">Advisor</th>
              <th className="px-2 py-1.5 font-medium">Reason / Preferred / Remark</th>
              <th className="w-[13%] px-2 py-1.5 font-medium">Call Status</th>
              <th className="w-[13%] px-2 py-1.5 font-medium">Sales Status</th>
              {canAct ? <th className="w-[17%] px-2 py-1.5 font-medium">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.source_row}
                className={`border-b border-slate-100 align-top last:border-0 hover:bg-slate-50 ${effectiveCall(r) === 'Pending' ? 'bg-amber-50/60' : ''}`}>
                <td className="px-2 py-1.5 text-slate-600">
                  {r.submitted_at
                    ? new Date(r.submitted_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
                    : '—'}
                </td>
                <td className="break-words px-2 py-1.5">
                  <span className="font-medium text-slate-900">{r.student_name || '—'}</span>
                  <span className="block text-slate-500">{r.student_phone || ''}</span>
                </td>
                <td className="break-words px-2 py-1.5">
                  <span className="font-medium text-slate-800">{r.digital_advisor || '—'}</span>
                  <span className="block text-slate-500">via {r.inbound_advisor || '—'}</span>
                </td>
                <td className="break-words px-2 py-1.5 text-slate-600">
                  {r.reason || '—'}
                  {r.preferred_time ? <span className="block text-slate-500">Preferred: {r.preferred_time}</span> : null}
                  {r.remark ? <span className="block text-slate-500">{r.remark}</span> : null}
                </td>
                <td className="px-2 py-1.5">
                  <UiSdkSelect value={effectiveCall(r)} className={selectCls}
                    onChange={(e) => update(r, { portal_call_status: e.target.value })}>
                    {CALL_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </UiSdkSelect>
                  {r.calls[0] ? (
                    <span className="mt-1 block break-words text-[11px] text-slate-500">
                      Called {r.calls.length === 1 ? 'once' : `${r.calls.length} times`} · {formatCallTime(r.calls[0].at)} by {r.calls[0].by || 'Unknown'}
                    </span>
                  ) : null}
                </td>
                <td className="px-2 py-1.5">
                  <UiSdkSelect value={effectiveSales(r)} className={selectCls}
                    onChange={(e) => update(r, { portal_sales_status: e.target.value })}>
                    {SALES_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                    {!SALES_STATUSES.includes(effectiveSales(r)) ? (
                      <option value={effectiveSales(r)}>{effectiveSales(r)}</option>
                    ) : null}
                  </UiSdkSelect>
                </td>
                {canAct ? (
                  <td className="px-2 py-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      <UiSdkButton type="button" size="sm" className="px-2.5 text-xs"
                        variant={inCallRow === r.source_row ? 'destructive' : 'success'}
                        disabled={!r.student_phone}
                        aria-label={`${inCallRow === r.source_row ? 'Manage call with' : 'Call'} ${r.student_name || r.student_phone}`}
                        onClick={() => setCallRow(r)}>
                        {inCallRow === r.source_row
                          ? <><PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />In call</>
                          : <><Phone className="h-3.5 w-3.5" aria-hidden="true" />Call</>}
                      </UiSdkButton>
                      <UiSdkButton type="button" size="sm" variant="outline" className="px-2.5 text-xs"
                        aria-label={`Add ${r.student_name || r.student_phone} to Potential Leads`}
                        onClick={() => { setNotice(''); setLeadRow(r); }}>
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />Add Lead
                      </UiSdkButton>
                    </div>
                    {r.lead_id ? <span className="mt-1 block text-[11px] font-medium text-emerald-700">In leads: {r.lead_id}</span> : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {callRow ? (
        <CallbackCallDialog
          request={callRow}
          calls={rows.find((r) => r.source_row === callRow.source_row)?.calls ?? []}
          onCalled={(call) => setRows((prev) => prev.map((r) => (
            r.source_row === callRow.source_row ? { ...r, calls: [call, ...r.calls] } : r)))}
          inCall={inCallRow === callRow.source_row}
          onInCallChange={(active) => setInCallRow(active ? callRow.source_row : null)}
          onClose={() => setCallRow(null)}
        />
      ) : null}
      {leadRow ? (
        <CallbackLeadDialog
          request={leadRow}
          onClose={() => setLeadRow(null)}
          onAdded={(leadId) => {
            setRows((prev) => prev.map((x) => (x.source_row === leadRow.source_row ? { ...x, lead_id: leadId } : x)));
            setNotice(`${leadRow.student_name || leadRow.student_phone} was added to Potential Leads as ${leadId}.`);
            setLeadRow(null);
          }}
        />
      ) : null}
    </div>
  );
}
