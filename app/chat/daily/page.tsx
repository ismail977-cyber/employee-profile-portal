'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Chat Performance — Daily Chat Reports (Phase 5).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LineChart, shortDate } from '@/components/charts';

const fmt = (n: any) => (n == null ? '—' : Number(n).toLocaleString('en-GB'));
function fmtDuration(sec: any): string {
  if (sec == null) return '—';
  const s = Math.round(Number(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const cardCls = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const selectCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';

export default function DailyChatReportsPage() {
  const [from, setFrom] = useState(() => today().slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [agent, setAgent] = useState('');
  const [department, setDepartment] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const qs = new URLSearchParams({ from, to });
    if (agent) qs.set('agent', agent);
    if (department) qs.set('department', department);
    try {
      const res = await fetch(`/api/chat-channels?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load.');
      setData(json.data);
    } catch (e) { setError(String((e as Error)?.message || e)); }
    finally { setLoading(false); }
  }, [from, to, agent, department]);

  useEffect(() => { load(); }, [load]);

  const daily: any[] = data?.daily ?? [];
  const channelByDate = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const r of data?.daily_channel ?? []) {
      if (!map.has(r.date)) map.set(r.date, {});
      map.get(r.date)![r.channel] = r.sessions;
    }
    return map;
  }, [data]);
  const channelNames: string[] = useMemo(
    () => [...new Set<string>((data?.daily_channel ?? []).map((r: any) => r.channel))].sort(),
    [data],
  );

  const totals = useMemo(() => ({
    sessions: daily.reduce((s, d) => s + d.sessions, 0),
    user: daily.reduce((s, d) => s + d.user_messages, 0),
    advisor: daily.reduce((s, d) => s + d.advisor_messages, 0),
  }), [daily]);

  const exportCsv = () => {
    const rows = [
      ['Date', 'Total Sessions', 'Unique Visitors', 'User Messages', 'Advisor Messages',
       'Avg Chat Duration (sec)', 'Avg Wait (sec)', 'Avg First Response (sec)'],
      ...daily.map((d) => [d.date, d.sessions, d.unique_visitors, d.user_messages,
        d.advisor_messages, d.avg_duration_sec ?? '', d.avg_wait_sec ?? '', d.avg_frt_sec ?? '']),
    ];
    const csv = rows.map((r: any[]) => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `daily-chat-report-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Daily Chat Reports</h1>
          <p className="text-sm text-slate-500">
            {from} to {to} (Asia/Dhaka) · {fmt(totals.sessions)} sessions ·{' '}
            {fmt(totals.user)} user messages · {fmt(totals.advisor)} advisor messages
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={exportCsv}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Export CSV
        </UiSdkButton>
      </div>

      <div className={`flex flex-wrap items-center gap-2 ${cardCls}`}>
        <UiSdkDatePicker value={from} min="2026-12-01" className={selectCls}
          onChange={(e) => setFrom(e.target.value)} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} className={selectCls}
          onChange={(e) => setTo(e.target.value)} />
        <UiSdkSelect value={agent} onChange={(e) => setAgent(e.target.value)} className={selectCls}>
          <option value="">All Advisors</option>
          {(data?.options?.agents ?? []).map((a: string) => <option key={a} value={a}>{a}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={department} onChange={(e) => setDepartment(e.target.value)} className={selectCls}>
          <option value="">All Departments</option>
          {(data?.options?.departments ?? []).map((d: string) => <option key={d} value={d}>{d}</option>)}
        </UiSdkSelect>
      </div>

      {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Performance Trend</h2>
        <LineChart points={daily.map((d) => ({ label: shortDate(d.date), value: d.sessions }))} />
      </section>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Report</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3 text-right">vs Prev Day</th>
                <th className="py-2 pr-3 text-right">Unique Visitors</th>
                <th className="py-2 pr-3 text-right">User Msg</th>
                <th className="py-2 pr-3 text-right">Advisor Msg</th>
                {channelNames.map((c) => (
                  <th key={c} className="py-2 pr-3 text-right">{c}</th>
                ))}
                <th className="py-2 pr-3 text-right">Avg Duration</th>
                <th className="py-2 pr-3 text-right">Avg Wait</th>
                <th className="py-2 text-right">Avg First Response</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d, i) => {
                const prev = daily[i - 1];
                const diff = prev ? d.sessions - prev.sessions : null;
                return (
                  <tr key={d.date} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium text-slate-800">{d.date}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{fmt(d.sessions)}</td>
                    <td className={`py-2 pr-3 text-right ${diff == null ? 'text-slate-400' : diff >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {diff == null ? '—' : `${diff >= 0 ? '+' : ''}${fmt(diff)}`}
                    </td>
                    <td className="py-2 pr-3 text-right">{fmt(d.unique_visitors)}</td>
                    <td className="py-2 pr-3 text-right">{fmt(d.user_messages)}</td>
                    <td className="py-2 pr-3 text-right">{fmt(d.advisor_messages)}</td>
                    {channelNames.map((c) => (
                      <td key={c} className="py-2 pr-3 text-right">
                        {fmt(channelByDate.get(d.date)?.[c] ?? 0)}
                      </td>
                    ))}
                    <td className="py-2 pr-3 text-right">{fmtDuration(d.avg_duration_sec)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(d.avg_wait_sec)}</td>
                    <td className="py-2 text-right">{fmtDuration(d.avg_frt_sec)}</td>
                  </tr>
                );
              })}
              {daily.length === 0 && !loading && (
                <tr><td colSpan={10} className="py-6 text-center text-slate-500">
                  No data in this period. Data starts from 1 Dec 2026.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
