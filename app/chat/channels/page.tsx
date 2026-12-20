'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Chat Performance — Channel Analytics (Phase 5).
import { useCallback, useEffect, useState } from 'react';
import { BarChart, DonutChart, LineChart, shortDate } from '@/components/charts';

const CHANNEL_COLORS: Record<string, string> = {
  WHATSAPP: '#25d366', FACEBOOK: '#1877f2', WEB: '#f59e0b',
};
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

export default function ChannelAnalyticsPage() {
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

  const channels = data?.channels ?? [];
  const subs = data?.sub_channels ?? [];
  const daily = data?.daily ?? [];
  const exportCsv = () => {
    const rows = [
      ['Channel', 'Sessions', 'Unique Visitors', 'User Messages', 'Advisor Messages',
       'Avg Duration (sec)', 'Avg Wait (sec)', 'Avg First Response (sec)'],
      ...channels.map((c: any) => [c.channel, c.sessions, c.unique_visitors,
        c.user_messages, c.advisor_messages, c.avg_duration_sec ?? '',
        c.avg_wait_sec ?? '', c.avg_frt_sec ?? '']),
    ];
    const csv = rows.map((r: any[]) => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `channel-analytics-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Channel Analytics</h1>
          <p className="text-sm text-slate-500">{from} to {to} (Asia/Dhaka)</p>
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

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Channel-wise Chat Distribution</h2>
          <DonutChart centerLabel="sessions" segments={channels.map((c: any) => ({
            label: c.channel, value: c.sessions,
            color: CHANNEL_COLORS[c.channel] ?? '#64748b',
          }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Chat Sessions</h2>
          <LineChart points={daily.map((d: any) => ({ label: shortDate(d.date), value: d.sessions }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Channel-wise Sessions</h2>
          <BarChart points={channels.map((c: any) => ({ label: c.channel, value: c.sessions }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Avg First Response by Channel</h2>
          <BarChart formatValue={(v) => fmtDuration(v)}
            points={channels.map((c: any) => ({ label: c.channel, value: c.avg_frt_sec }))} />
        </section>
      </div>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Channel Comparison</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Channel</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3 text-right">Unique Visitors</th>
                <th className="py-2 pr-3 text-right">User Msg</th>
                <th className="py-2 pr-3 text-right">Advisor Msg</th>
                <th className="py-2 pr-3 text-right">Avg Duration</th>
                <th className="py-2 pr-3 text-right">Avg Wait</th>
                <th className="py-2 text-right">Avg First Response</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c: any) => (
                <tr key={c.channel} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-medium text-slate-800">{c.channel}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{fmt(c.sessions)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(c.unique_visitors)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(c.user_messages)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(c.advisor_messages)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(c.avg_duration_sec)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(c.avg_wait_sec)}</td>
                  <td className="py-2 text-right">{fmtDuration(c.avg_frt_sec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Sub-Channel Performance</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Sub-Channel</th>
                <th className="py-2 pr-3">Channel</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3 text-right">Unique Visitors</th>
                <th className="py-2 pr-3 text-right">Avg Duration</th>
                <th className="py-2 pr-3 text-right">Avg Wait</th>
                <th className="py-2 text-right">Avg First Response</th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s: any, i: number) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="max-w-xs truncate py-2 pr-3" title={s.sub_channel}>{s.sub_channel}</td>
                  <td className="py-2 pr-3">{s.channel}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{fmt(s.sessions)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(s.unique_visitors)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(s.avg_duration_sec)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(s.avg_wait_sec)}</td>
                  <td className="py-2 text-right">{fmtDuration(s.avg_frt_sec)}</td>
                </tr>
              ))}
              {subs.length === 0 && !loading && (
                <tr><td colSpan={7} className="py-6 text-center text-slate-500">No data in this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
