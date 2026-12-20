'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Chat Performance — Visitor Analytics (Phase 6).
import { useCallback, useEffect, useState } from 'react';
import { BarChart, LineChart, shortDate } from '@/components/charts';

const fmt = (n: any) => (n == null ? '—' : Number(n).toLocaleString('en-GB'));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const cardCls = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const selectCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';

export default function VisitorAnalyticsPage() {
  const [from, setFrom] = useState(() => today().slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [agent, setAgent] = useState('');
  const [channel, setChannel] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const qs = new URLSearchParams({ from, to });
    if (agent) qs.set('agent', agent);
    if (channel) qs.set('channel', channel);
    try {
      const res = await fetch(`/api/chat-insights?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load.');
      setData(json.data);
    } catch (e) { setError(String((e as Error)?.message || e)); }
    finally { setLoading(false); }
  }, [from, to, agent, channel]);

  useEffect(() => { load(); }, [load]);

  const kpi = data?.kpi ?? {};
  const freq: any[] = data?.frequency ?? [];
  const top: any[] = data?.top_visitors ?? [];
  const daily: any[] = data?.daily_visitors ?? [];
  const exportCsv = () => {
    const rows: any[][] = [
      ['Visitor', 'Contact', 'Sessions', 'Last Chat Date', 'User Messages', 'Advisor Messages'],
      ...top.map((v) => [v.visitor_name ?? '', v.visitor_contact ?? '', v.sessions,
        v.last_date ?? '', v.user_messages, v.advisor_messages]),
    ];
    const csv = rows.map((r: any[]) => r.map((c: any) =>
      `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `visitor-analytics-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Visitor Analytics</h1>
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
        <UiSdkSelect value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
          <option value="">All Channels</option>
          {(data?.options?.channels ?? []).map((c: string) => <option key={c} value={c}>{c}</option>)}
        </UiSdkSelect>
      </div>

      {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Unique Visitors', fmt(kpi.unique_visitors)],
          ['Repeat Visitors (2+)', fmt(kpi.repeat_visitors)],
          ['Repeat Rate', kpi.repeat_rate_pct == null ? '—' : `${kpi.repeat_rate_pct}%`],
          ['Total Sessions', fmt(kpi.total_sessions)],
        ].map(([label, value]) => (
          <div key={label} className={cardCls}>
            <p className="text-xs uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">
            Visit Frequency (sessions per visitor)
          </h2>
          <BarChart points={freq.map((f) => ({
            label: f.sessions_bucket >= 5 ? '5+' : String(f.sessions_bucket),
            value: f.visitors,
          }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Unique Visitors</h2>
          <LineChart points={daily.map((d) => ({
            label: shortDate(d.date), value: d.unique_visitors,
          }))} />
        </section>
      </div>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">
          Most Frequent Visitors (top {top.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Visitor</th>
                <th className="py-2 pr-3">Contact</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3">Last Chat</th>
                <th className="py-2 pr-3 text-right">User Msg</th>
                <th className="py-2 text-right">Advisor Msg</th>
              </tr>
            </thead>
            <tbody>
              {top.map((v, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-medium text-slate-800">{v.visitor_name || '—'}</td>
                  <td className="py-2 pr-3">{v.visitor_contact || '—'}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{fmt(v.sessions)}</td>
                  <td className="py-2 pr-3">{v.last_date || '—'}</td>
                  <td className="py-2 pr-3 text-right">{fmt(v.user_messages)}</td>
                  <td className="py-2 text-right">{fmt(v.advisor_messages)}</td>
                </tr>
              ))}
              {top.length === 0 && !loading && (
                <tr><td colSpan={6} className="py-6 text-center text-slate-500">No visitors in this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
